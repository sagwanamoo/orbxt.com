import { createSpaceplane } from "./spaceplane.js";
import { createFlightControls } from "./flight-controls.js";
import { voyagerNearFade, voyagerPosition } from "./voyager.js";

const departureDuration = 5.8;
const ignitionProgress = .055;
const cameraFollowStart = .18;
const cameraFollowReady = .87;
const rearViewStart = .42;
const rearViewReady = .94;
const chaseTilt = 23 * Math.PI / 180;
const hullTurnTime = .10;
const maneuverCameraTurnTime = .24;
const diagonalCameraLag = .45;
const maximumDiagonalLag = .8;
const lookMinElevation = -75 * Math.PI / 180;
const lookMaxElevation = 60 * Math.PI / 180;
const departureElevation = .66;
const departureAzimuth = 91 * Math.PI / 180;
// Keep the flight lens fit independent of the takeoff composition.
const departureFitPan = .12;
const overviewRadius = 13.8;
const pilotSpeed = 5.8;
const throttleRampTime = .16;
const maxTurnRate = 1.28;
const mouseTurnSensitivity = .0025;
const minFlightViewScale = .48;
const maxFlightViewScale = 9;
const minimumTap = .065;
const flightClamp = (value, low, high) => Math.max(low, Math.min(high, value));
const flightBlend = (amount) => amount * amount * (3 - 2 * amount);
const flightSmoothstep = (value, start, end) => flightBlend(flightClamp((value - start) / (end - start), 0, 1));
const departureCameraBlend = (progress, start, end) => {
  const amount = flightClamp((progress - start) / (end - start), 0, 1);
  return amount ** 3 * (10 + amount * (-15 + 6 * amount));
};
const flightCross = ([ax, ay, az], [bx, by, bz]) => [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
const flightUnit = (vector) => {
  const length = Math.hypot(...vector);
  return vector.map((part) => part / length);
};
const flightDot = (a, b) => a.reduce((sum, part, axis) => sum + part * b[axis], 0);
const shortAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const chaseElevation = (elevation, weight = 1) => elevation + chaseTilt * Math.cos(elevation) * weight;
const forwardAt = ({ yaw, elevation }) => {
  const horizontal = Math.cos(elevation);
  return [-Math.sin(yaw) * horizontal, -Math.cos(yaw) * horizontal, -Math.sin(elevation)];
};
const rightAt = (yaw) => [-Math.cos(yaw), Math.sin(yaw), 0];
const overviewOrigin = (yaw) => [overviewRadius * Math.sin(yaw), overviewRadius * Math.cos(yaw), .9];
const rearPose = ([x, y, z]) => ({
  yaw: Math.atan2(-x, -y),
  elevation: -Math.asin(flightClamp(z, -1, 1)),
});

function steerAxis(input, rate, dt) {
  const target = input * maxTurnRate;
  const response = input ? .075 : .035;
  const blend = 1 - Math.exp(-dt / response);
  const angle = target * dt + (rate - target) * response * blend;
  const nextRate = rate + (target - rate) * blend;
  return { angle, rate: !input && Math.abs(nextRate) < .005 ? 0 : nextRate };
}

const blendFlightVector = (from, to, amount) => from.map((part, axis) => part + (to[axis] - part) * amount);

export function createFlight(viewport, scene, invalidate, modeChanged, preferences, openSettings, destruction) {
  const canvas = viewport.querySelector("#spaceplane");
  const spaceplane = createSpaceplane(canvas);
  const flight = { active: false, maxSpeed: 3.8 };
  const held = new Set();
  const lookTouches = new Map();
  const controls = viewport.querySelector("#flight-controls");
  const portraitTouch = matchMedia("(any-pointer: coarse) and (orientation: portrait)");
  const mouseAvailable = matchMedia("(any-pointer: fine)");
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const fireKeys = new Set();
  let touchFiring = false;
  let pendingShot = false;
  const fireHeld = () => touchFiring || fireKeys.size > 0;
  const aiming = () => pendingShot || fireHeld();

  function updateFire() {
    if (fireHeld()) {
      pendingShot = true;
      // Stop camera easing at the direction visible when FIRE was pressed.
      headingTarget = undefined;
    } else {
      destruction.fire(false);
    }
    invalidate();
  }

  const touchControls = createFlightControls(controls, updateTouch, (pressed) => {
    touchFiring = pressed;
    updateFire();
  }, (right, up) => {
    if (!flight.active || intro) return;
    advance(performance.now());
    touchYaw = right;
    touchPitch = -up;
    invalidate();
  });
  let touchYaw = 0, touchPitch = 0;
  const turning = () => Boolean(touchYaw || touchPitch);
  let touchRight = 0;
  let touchForward = 0;
  let keyboardRight = 0;
  let keyboardForward = 0;
  let keyboardTurnRate = 0;
  let movementAim;
  let backingStraight = false;
  let lastTime;
  let intro;
  let lensPlan;
  let overview;
  let course;
  let hullPose;
  let freeLook = false;
  let keyboardMoving = false;
  let mouseLockPending = false;
  let mouseUnlockPending = false;
  let hadMouseLock = false;
  let requestedMouseUnlock = false;
  let mouseLooking = false;
  let mouseLookHeld = false;
  let mouseYaw = 0;
  let mousePitch = 0;
  let drag;
  let headingTarget;
  let throttle = 0;
  let keyboardStart;
  let pilotView;
  let follow;
  let viewScale = 1;
  let targetViewScale = 1;
  let launchCameraPosition;
  let bank = 0;
  let dust = 0;
  let lastHull;

  const hasTouchInput = () => Boolean(touchRight || touchForward);
  const mouseLocked = () => document.pointerLockElement === viewport;

  function keyboardAxes() {
    const directions = new Set([...held].map((key) => preferences.actionKeys.get(key)));
    return [
      Number(directions.has("right")) - Number(directions.has("left")),
      Number(directions.has("forward")) - Number(directions.has("reverse")),
    ];
  }

  function chaseTarget() {
    return {
      yaw: overview.yaw + shortAngle(course.yaw - overview.yaw),
      elevation: flightClamp(course.elevation, lookMinElevation, lookMaxElevation),
    };
  }

  function returnToChaseView() {
    headingTarget = chaseTarget();
    freeLook = false;
    mouseLooking = false;
  }

  function setMouseLookHeld(held) {
    if (mouseLookHeld === held) return;
    advance(performance.now());
    mouseLookHeld = held;
    invalidate();
  }

  function beginMouseLook() {
    mouseLooking = true;
    freeLook = false;
    headingTarget = undefined;
  }

  function clearMouseLockPending() {
    mouseLockPending = false;
  }

  function lockMouse() {
    if (mouseLocked() || mouseLockPending || mouseUnlockPending || !viewport.requestPointerLock) return;
    mouseLockPending = true;
    try {
      viewport.requestPointerLock()?.catch(clearMouseLockPending);
    } catch {
      clearMouseLockPending();
    }
  }

  function unlockMouse() {
    if (!mouseLocked()) return;
    requestedMouseUnlock = true;
    document.exitPointerLock();
  }

  function endDrag() {
    const previous = drag;
    drag = undefined;
    if (previous && viewport.hasPointerCapture(previous.id)) viewport.releasePointerCapture(previous.id);
  }

  function updateKeyboardMouseMode(time) {
    const [right, forward] = keyboardAxes();
    if (right === keyboardRight && forward === keyboardForward) return;
    const wasActive = Boolean(keyboardRight || keyboardForward);
    const active = Boolean(right || forward);
    keyboardRight = right;
    keyboardForward = forward;
    // A new key combination is relative to the view at the time it is pressed.
    if (active && !hasTouchInput()) movementAim = undefined;
    if (!active) keyboardStart = undefined;
    else if (!wasActive && !hasTouchInput()) keyboardStart = time;
    const moving = Boolean(forward);
    if (keyboardMoving === moving) return;
    keyboardMoving = moving;
    if (moving) {
      if (mouseAvailable.matches) lockMouse();
    } else {
      mouseLookHeld = false;
      if (mouseLocked()) {
        mouseUnlockPending = true;
        unlockMouse();
      }
    }
  }

  function resetInput() {
    pendingShot = false;
    fireKeys.clear();
    touchFiring = false;
    destruction.stop();
    held.clear();
    keyboardRight = 0;
    keyboardForward = 0;
    keyboardTurnRate = 0;
    keyboardMoving = false;
    mouseUnlockPending = false;
    touchControls.reset();
    touchYaw = touchPitch = 0;
    touchRight = 0;
    touchForward = 0;
    movementAim = undefined;
    mouseYaw = 0;
    mousePitch = 0;
    mouseLookHeld = false;
    if (mouseLooking && !backingStraight) returnToChaseView();
    mouseLooking = false;
    backingStraight = false;
    flight.reversing = false;
    unlockMouse();
    endDrag();
    for (const id of lookTouches.keys()) {
      if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id);
    }
    lookTouches.clear();
    lastTime = undefined;
    throttle = 0;
    keyboardStart = undefined;
  }

  function updateTouch(right, forward) {
    if (!flight.active || intro) return;
    advance(performance.now());
    const wasMoving = hasTouchInput();
    touchRight = right;
    touchForward = forward;
    const moving = hasTouchInput();
    if (moving) keyboardStart = undefined;
    // Commit the visible heading when the stick leaves its dead zone.
    if (moving && !wasMoving && !drag?.moved) {
      freeLook = false;
      headingTarget = undefined;
      course = overview;
    }
    if (moving !== wasMoving) movementAim = undefined;
    invalidate();
  }

  function turnToward(pose, target, dt, duration) {
    const yaw = target.yaw - pose.yaw;
    const elevation = target.elevation - pose.elevation;
    if (Math.hypot(yaw, elevation) < .0005) return target;
    const blend = 1 - Math.exp(-dt / duration);
    return { yaw: pose.yaw + yaw * blend, elevation: pose.elevation + elevation * blend };
  }

  function frameDeparture({ earth, cameraAt, shipAt, chasePose }, progress) {
    const poweredFlight = flightClamp((progress - ignitionProgress) / (1 - ignitionProgress), 0, 1);
    // Ease into and out of the cosine path without delaying the middle of the climb.
    const edgeTime = Math.min(poweredFlight, 1 - poweredFlight);
    const edgeBlend = Math.min(1, edgeTime / .12);
    const edgeRemaining = 1 - edgeBlend;
    const correction = edgeTime * edgeRemaining ** 3;
    const easedTime = poweredFlight + (poweredFlight < .5 ? -correction : correction);
    const phase = Math.PI * easedTime;
    const travel = (1 - Math.cos(phase)) / 2;
    flight.position = shipAt(travel);
    launchCameraPosition = travel < 1 ? cameraAt(travel) : undefined;
    const before = Math.max(0, travel - .001);
    const after = Math.min(1, travel + .001);
    const start = shipAt(before);
    const tangent = shipAt(after).map((part, axis) => part - start[axis]);
    const travelPose = rearPose(flightUnit(tangent));
    pilotView = flightSmoothstep(progress, rearViewStart, rearViewReady);
    const handoffPose = (pose, referenceYaw = chasePose.yaw) => {
      const yaw = referenceYaw + shortAngle(pose.yaw - referenceYaw);
      return {
        yaw: yaw + (chasePose.yaw - yaw) * pilotView,
        elevation: pose.elevation + (chasePose.elevation - pose.elevation) * pilotView,
      };
    };
    // Unwrap around the outbound bearing so the hull's half-turn stays on one side.
    course = hullPose = pilotView < 1 ? handoffPose(travelPose, chasePose.yaw - Math.PI) : chasePose;
    overview = chasePose;
    if (launchCameraPosition && pilotView < 1) {
      // Track between the launch site and the ship, then turn toward the pilot's view.
      const earthBearing = flightUnit(earth.map((part, axis) => part - launchCameraPosition[axis]));
      const toShip = flight.position.map((part, axis) => part - launchCameraPosition[axis]);
      const shipBearing = Math.hypot(...toShip) > 1e-5 ? flightUnit(toShip) : earthBearing;
      const separation = Math.acos(flightClamp(flightDot(earthBearing, shipBearing), -1, 1));
      const tracking = Math.min(.75, .26 / Math.max(separation, .26));
      overview = handoffPose(rearPose(flightUnit(blendFlightVector(earthBearing, shipBearing, tracking))));
    }
    flight.departure = Math.min(1, travel / .91);
    follow = departureCameraBlend(progress, cameraFollowStart, cameraFollowReady);
    flight.framing = flightSmoothstep(progress, .17, 1);
    const phaseRate = 1 - edgeRemaining ** 3 + 3 * edgeBlend * edgeRemaining ** 2;
    const travelRate = Math.PI * Math.sin(phase) * phaseRate / (2 * departureDuration * (1 - ignitionProgress));
    const pathSpeed = Math.hypot(...tangent) * travelRate / (after - before);
    flight.speed = progress === 1 ? 0 : 1.5 * pathSpeed / pilotSpeed;
    const ignition = flightSmoothstep(progress, 0, ignitionProgress + .06);
    const throttleBack = flightSmoothstep(progress, .18, .76);
    flight.launchThrust = ignition * (1 - throttleBack);
  }

  function launch({ position: earth, radius }) {
    resetInput();
    touchControls.show(false);
    headingTarget = undefined;
    freeLook = false;
    bank = 0;
    dust = 0;
    viewScale = 1;
    targetViewScale = 1;
    const heading = Math.atan2(earth[0], earth[1]) + .26;
    const departurePose = { yaw: heading + departureAzimuth, elevation: departureElevation };
    // The opening camera's up vector is the surface normal at the top of Earth's silhouette.
    const launchNormal = [
      -Math.sin(departurePose.yaw) * Math.sin(departurePose.elevation),
      -Math.cos(departurePose.yaw) * Math.sin(departurePose.elevation),
      Math.cos(departurePose.elevation),
    ];
    const openingForward = forwardAt(departurePose);
    const openingOffset = launchNormal.map((part, axis) => radius * (.75 * part - 2.8 * openingForward[axis]));
    const end = overviewOrigin(heading);
    const endOffset = end.map((part, axis) => part - earth[axis]);
    const openingDistance = Math.hypot(...openingOffset);
    const endDistance = Math.hypot(...endOffset);
    const openingDirection = flightUnit(openingOffset);
    const endDirection = flightUnit(endOffset);
    const cameraDirection = (travel) => flightUnit(blendFlightVector(openingDirection, endDirection, travel));
    // Increase both distances from Earth as the ship lifts and joins the camera's path.
    const positionAt = (direction, distance, travel) => travel === 1 ? end :
      earth.map((part, axis) => part + direction[axis] * (distance + (endDistance - distance) * travel));
    const cameraAt = (travel) => positionAt(cameraDirection(travel), openingDistance, travel);
    const shipAt = (travel) => {
      const direction = flightUnit(blendFlightVector(cameraDirection(travel), launchNormal, (1 - travel) ** 5));
      return positionAt(direction, radius, travel);
    };
    const chasePose = rearPose(flightUnit(end.map((part) => -part)));
    const path = { earth, cameraAt, shipAt, chasePose, elapsed: 0 };
    lensPlan = { position: end, poses: [
      { ...departurePose, pan: departureFitPan, rollFactor: 1 },
      { ...chasePose, pan: 0, rollFactor: 0 },
    ] };
    intro = reduceMotion.matches ? undefined : path;
    frameDeparture(path, intro ? 0 : 1);
    resume();
  }

  function pause() {
    resetInput();
    touchControls.show(false);
    if (!intro) {
      flight.speed = 0;
      dust = 0;
    }
    flight.active = false;
    canvas.hidden = true;
    modeChanged(false);
    invalidate();
  }

  function resume() {
    flight.active = true;
    canvas.hidden = false;
    touchControls.show(!intro);
    resize();
    modeChanged(true);
    invalidate();
  }

  window.addEventListener("keydown", (event) => {
    if (!flight.active || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey
      || !preferences.actionKeys.has(event.code)
      || (event.code === "Space" && document.activeElement !== viewport && document.activeElement !== document.body)) return;
    event.preventDefault();
    if (preferences.actionKeys.get(event.code) === "fire") {
      if (!intro && !event.repeat) {
        fireKeys.add(event.code);
        updateFire();
      }
      return;
    }
    if (!intro && !held.has(event.code)) {
      const now = performance.now();
      advance(now);
      held.add(event.code);
      updateKeyboardMouseMode(now);
      invalidate();
    }
  });

  window.addEventListener("keyup", (event) => {
    if (fireKeys.delete(event.code)) {
      updateFire();
      return;
    }
    if (!held.has(event.code)) return;
    const now = performance.now();
    advance(now);
    if (keyboardStart !== undefined) {
      const extra = minimumTap - (now - keyboardStart) / 1000;
      if (extra > 0) movePilot(extra);
    }
    held.delete(event.code);
    keyboardStart = undefined;
    updateKeyboardMouseMode(now);
    invalidate();
  });
  window.addEventListener("blur", () => {
    resetInput();
    if (flight.active) invalidate();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) resetInput();
    if (flight.active) invalidate();
  });

  document.addEventListener("pointerlockchange", () => {
    mouseLockPending = false;
    mouseYaw = 0;
    mousePitch = 0;
    const ready = flight.active && !intro && !document.hidden && keyboardMoving;
    const locked = mouseLocked();

    // Browsers can consume Escape themselves and report only the lock change.
    const escaped = hadMouseLock && !locked && !requestedMouseUnlock && ready && document.hasFocus();
    hadMouseLock = locked;
    requestedMouseUnlock = false;
    if (escaped) {
      openSettings();
      return;
    }
    const relock = mouseUnlockPending && ready && !mouseLocked();
    mouseUnlockPending = false;
    if (!mouseLocked()) {
      const wasBackingStraight = backingStraight;
      if (mouseLooking) advance(performance.now());
      mouseLookHeld = false;
      if (mouseLooking && !wasBackingStraight) returnToChaseView();
      else mouseLooking = false;
    } else if (!ready) unlockMouse();
    else if (drag?.mouse) endDrag();
    if (relock) lockMouse();
    invalidate();
  });
  document.addEventListener("pointerlockerror", clearMouseLockPending);

  viewport.addEventListener("mousedown", (event) => {
    if (event.button === 2 && flight.active && !intro && mouseLocked()) setMouseLookHeld(true);
  });
  window.addEventListener("mouseup", (event) => {
    if (event.button === 2) setMouseLookHeld(false);
  });
  viewport.addEventListener("contextmenu", (event) => {
    if (mouseLocked()) event.preventDefault();
  });
  viewport.addEventListener("mousemove", (event) => {
    if (!flight.active || intro || drag || !keyboardMoving || !mouseLocked()) return;
    setMouseLookHeld(Boolean(event.buttons & 2));
    if (!event.movementX && !event.movementY) return;
    mouseYaw += event.movementX * mouseTurnSensitivity;
    mousePitch += event.movementY * mouseTurnSensitivity;
    invalidate();
  });

  function lookBy(dx, dy, mouse) {
    freeLook = true;
    headingTarget ??= { ...overview };
    headingTarget.yaw += dx * (mouse ? .008 : .0045);
    headingTarget.elevation = flightClamp(headingTarget.elevation + dy * (mouse ? .008 : .0043),
      lookMinElevation, lookMaxElevation);
    invalidate();
  }

  function pinchSpan() {
    const [first, second] = lookTouches.values();
    return second ? Math.hypot(second.x - first.x, second.y - first.y) : 0;
  }

  viewport.addEventListener("pointerdown", (event) => {
    if (!flight.active || intro || event.button !== 0 || controls.contains(event.target)) return;
    const { pointerId: id, clientX: x, clientY: y } = event;
    const touch = event.pointerType === "touch";
    if (touch) {
      if ((drag && !lookTouches.has(drag.id)) || lookTouches.size >= 2) return;
      viewport.setPointerCapture(id);
      lookTouches.set(id, { x, y });
      if (lookTouches.size === 1) {
        drag = { id, x, y, moved: false, mouse: false };
      } else {
        drag = undefined;
        headingTarget = undefined;
      }
      return;
    }
    if (lookTouches.size) return;
    if (drag) return;
    const mouse = event.pointerType === "mouse";
    if (mouse && mouseLocked()) return;
    if (mouse && keyboardMoving) lockMouse();
    viewport.setPointerCapture(id);
    drag = { id, x, y, moved: false, mouse };
  });
  viewport.addEventListener("pointermove", (event) => {
    const { pointerId: id, clientX: x, clientY: y } = event;
    if (lookTouches.has(id)) {
      const before = pinchSpan();
      lookTouches.set(id, { x, y });
      const after = pinchSpan();
      if (before && after) zoomBy(after / before, true);
    }
    if (drag?.id !== id) return;
    const dx = x - drag.x;
    const dy = y - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) headingTarget = undefined;
    lookBy(dx, dy, drag.mouse);
    drag.moved = true;
    drag.x = x;
    drag.y = y;
  });
  for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"]) {
    viewport.addEventListener(eventName, (event) => {
      if (lookTouches.delete(event.pointerId) && lookTouches.size === 1) {
        const [[id, point]] = lookTouches;
        drag = { id, ...point, moved: false, mouse: false };
        return;
      }
      if (drag?.id !== event.pointerId) return;
      endDrag();
      invalidate();
    });
  }

  function zoomBy(factor, immediate) {
    if (!flight.active || intro) return;
    const next = flightClamp(targetViewScale * factor, minFlightViewScale, maxFlightViewScale);
    if (next === targetViewScale) return;
    if (viewScale === targetViewScale) advance(performance.now());
    targetViewScale = next;
    if (immediate) viewScale = next;
    invalidate();
  }

  function advance(time) {
    const dt = Math.min(.10, Math.max(0, (time - (lastTime ?? time)) / 1000));
    lastTime = Math.max(lastTime ?? time, time);
    if (intro) {
      intro.elapsed += dt;
      const progress = reduceMotion.matches ? 1 : Math.min(1, intro.elapsed / departureDuration);
      frameDeparture(intro, progress);
      if (progress === 1) {
        intro = undefined;
        touchControls.show(true);
      }
      return;
    }
    if (viewScale !== targetViewScale) {
      const difference = targetViewScale - viewScale;
      viewScale = Math.abs(difference) < targetViewScale * .00045 ? targetViewScale
        : viewScale + difference * (1 - Math.exp(-dt / .062));
    }
    if (dt) movePilot(dt);
    if (aiming() || turning()) {
      course = overview;
      const yaw = shortAngle(course.yaw - hullPose.yaw);
      const pitch = course.elevation - hullPose.elevation;
      const angle = Math.hypot(yaw, pitch);
      const step = dt * Math.PI * 3;
      hullPose = reduceMotion.matches || angle <= step ? course : {
        yaw: hullPose.yaw + yaw * step / angle,
        elevation: hullPose.elevation + pitch * step / angle,
      };
    } else if (hullPose !== course) {
      // Ease the hull toward the target heading without delaying translation.
      const yaw = course.yaw - shortAngle(course.yaw - hullPose.yaw);
      hullPose = reduceMotion.matches ? course : turnToward({ yaw, elevation: hullPose.elevation }, course, dt, hullTurnTime);
    }
    const targetDust = flight.speed / 1.5;
    dust += (targetDust - dust) * (1 - Math.exp(-dt / .115));
    if (Math.abs(targetDust - dust) < .005) dust = targetDust;
  }

  function movePilot(dt) {
    if (turning()) {
      freeLook = false;
      headingTarget = undefined;
      course = overview = {
        yaw: overview.yaw + touchYaw * 2.4 * dt,
        elevation: flightClamp(overview.elevation + touchPitch * 1.65 * dt, lookMinElevation, lookMaxElevation),
      };
    }
    const touchMoving = hasTouchInput();
    const steering = !touchMoving && !keyboardForward && !drag ? keyboardRight : 0;
    const keyboardLateral = keyboardForward ? keyboardRight : 0;
    const rightInput = touchMoving ? touchRight : keyboardLateral;
    const forwardInput = touchMoving ? touchForward : keyboardForward;
    const inputLength = Math.hypot(rightInput, forwardInput);
    const moving = inputLength >= 1e-6;
    const axialInput = Math.abs(rightInput) <= inputLength * .025;
    const reversing = moving && forwardInput < 0 && (!touchMoving || axialInput || aiming() || turning());
    const straightAhead = moving && !reversing && axialInput;
    const straightBack = reversing && axialInput;
    const previousAim = overview;
    if (reversing !== flight.reversing) throttle = 0;
    if (moving && (reversing !== flight.reversing || straightBack !== backingStraight)) {
      movementAim = undefined;
    }
    if (straightBack && !backingStraight) {
      course = hullPose;
      if (!freeLook) headingTarget = undefined;
    }
    const independentLook = mouseLookHeld && moving && !straightAhead;
    if (independentLook && !mouseLooking) beginMouseLook();
    if (!independentLook && mouseLooking) {
      mouseLooking = false;
      if (!aiming() && !moving && !backingStraight) returnToChaseView();
    }
    const mouseTurn = !drag && Boolean(mouseYaw || mousePitch);
    if (mouseTurn) {
      headingTarget = undefined;
      freeLook = false;
      overview = {
        yaw: overview.yaw + mouseYaw,
        elevation: flightClamp(overview.elevation + mousePitch, lookMinElevation, lookMaxElevation),
      };
    }
    if (steering) {
      headingTarget = undefined;
      freeLook = false;
    }
    if (!drag && !freeLook) {
      const bankTarget = independentLook ? 0 : -.24 * flightClamp(mouseYaw / (dt * maxTurnRate), -1, 1);
      bank += (bankTarget - bank) * (1 - Math.exp(-dt / .095));
      if (Math.abs(bank - bankTarget) < .001) bank = bankTarget;
    }
    mouseYaw = 0;
    mousePitch = 0;
    const manualLook = Boolean(drag?.moved || headingTarget || mouseTurn);
    if (headingTarget) {
      overview = turnToward(overview, headingTarget, dt, .13);
      if (overview === headingTarget) headingTarget = undefined;
    }
    if (moving || drag) keyboardTurnRate = 0;
    if (!moving) {
      if (steering || keyboardTurnRate) {
        const turn = steerAxis(steering, keyboardTurnRate, dt);
        keyboardTurnRate = turn.rate;
        overview = { ...overview, yaw: overview.yaw + turn.angle };
        course = overview;
      } else if (!aiming() && movementAim && !backingStraight && !drag && !freeLook && !headingTarget) {
        returnToChaseView();
      }
      movementAim = undefined;
      throttle = 0;
      flight.speed = 0;
      flight.reversing = false;
      backingStraight = false;
      return;
    }
    flight.reversing = reversing;
    backingStraight = straightBack;
    if (!headingTarget && !drag?.moved) freeLook = false;
    // Axial movement follows the view each frame. Diagonal movement keeps its reference
    // heading while the chase camera turns to follow it.
    // Keep touch input camera-relative even as the hull turns toward travel.
    if (touchMoving) movementAim = overview;
    else if (!movementAim || axialInput) movementAim = axialInput ? overview : previousAim;
    if (!touchMoving && !axialInput && manualLook && !independentLook) {
      movementAim = {
        yaw: movementAim.yaw + shortAngle(overview.yaw - previousAim.yaw),
        elevation: flightClamp(movementAim.elevation + overview.elevation - previousAim.elevation, lookMinElevation, lookMaxElevation),
      };
    }
    const forward = forwardAt(movementAim);
    const right = rightAt(movementAim.yaw);
    const direction = axialInput ? forward.map((part) => reversing ? -part : part)
      : forward.map((part, axis) => (part * forwardInput + right[axis] * rightInput) / inputLength);
    if (touchMoving) {
      // Straight reverse stays tail-first. Sideways and diagonal travel lead with the nose.
      if (!freeLook) course = axialInput ? overview : rearPose(direction);
    } else if (!straightBack) {
      // Lead a backward maneuver with the tail while keeping the nose in the forward hemisphere.
      course = rearPose(reversing ? direction.map((part) => -part) : direction);
    }
    if (!touchMoving && !aiming() && !axialInput && !manualLook && !independentLook) {
      const target = chaseTarget();
      // Leave some lateral motion visible while both axes are held.
      const diagonal = 2 * Math.abs(rightInput * forwardInput) / inputLength ** 2;
      const yawOffset = shortAngle(movementAim.yaw - target.yaw);
      const elevationOffset = movementAim.elevation - target.elevation;
      const lag = diagonalCameraLag * diagonal * Math.min(1, maximumDiagonalLag / (Math.hypot(yawOffset, elevationOffset) || 1));
      overview = turnToward(overview, {
        yaw: target.yaw + yawOffset * lag,
        elevation: target.elevation + elevationOffset * lag,
      }, dt, maneuverCameraTurnTime);
    }

    const rampTime = Math.min(dt, (1 - throttle) * throttleRampTime);
    const nextThrottle = Math.min(1, throttle + rampTime / throttleRampTime);
    const averageThrottle = (rampTime * (throttle + nextThrottle) / 2 + dt - rampTime) / dt;
    throttle = nextThrottle;
    const speed = pilotSpeed * (preferences.speed / 100) * (.15 + .85 * averageThrottle) * Math.min(1, inputLength);
    const distance = speed * dt;
    flight.position = flight.position.map((part, axis) => part + direction[axis] * distance);
    flight.speed = 1.5 * speed / pilotSpeed;
  }

  function camera() {
    const { yaw, elevation } = overview;
    return {
      yaw, elevation: chaseElevation(elevation, pilotView),
      aimElevation: elevation,
      flightPosition: flight.position, lensPlan, launchCameraPosition, follow,
      zoom: 1, viewScale, panX: 0, panY: 0,
      focus: [{ planet: -1, moon: -1, weight: 1 }],
      departure: flight.departure, flightDust: dust,
    };
  }

  function resize() {
    lastHull = undefined;
    canvas.style.transform = "";
    if (flight.active) spaceplane.resize();
  }

  function drawHull() {
    const view = scene.flightView();
    const modelScale = .065 + .935 * follow ** 1.6;
    const shortSide = Math.min(viewport.clientWidth, viewport.clientHeight);
    const modelPixels = Math.min(77, shortSide * .118) * .8 * modelScale;
    // Sample the actual hull more finely while the opening view shows it at a distance.
    const glyphScale = flightClamp(modelPixels / 16, .30, 1);
    let project;
    if (view?.scale > 0) {
      const forward = forwardAt(hullPose);
      const hullRight = rightAt(hullPose.yaw);
      const unbankedUp = flightCross(hullRight, forward);
      const right = hullRight.map((part, axis) => part * Math.cos(bank) + unbankedUp[axis] * Math.sin(bank));
      const up = flightCross(right, forward);
      const size = modelPixels * viewScale / view.scale;
      const origin = view.origin;
      let foregroundOffset = viewport.clientHeight * (portraitTouch.matches ? .10 : .18) * pilotView;
      if (!intro) {
        const toProbe = voyagerPosition.map((part, axis) => part - origin[axis]);
        const distance = Math.max(.001, Math.hypot(...toProbe));
        const alignment = flightDot(forwardAt(overview), toProbe) / distance;
        // Make room for the antenna in the chase view as the ship comes alongside it.
        const framing = flightSmoothstep(distance, 7.5, 3.5) * flightSmoothstep(alignment, .74, .98);
        foregroundOffset += framing * voyagerNearFade(distance)
          * Math.min(viewport.clientHeight * .32, view.focal * .78 / distance + modelPixels);

        // Move the existing canvas when only the framing changes. At high
        // zoom, project the offset into the hull to avoid clipping its top.
        const translate = modelPixels * viewScale * 6 < viewport.clientHeight;
        const shift = translate ? Math.round(foregroundOffset) : 0;
        flight.canvasShift = shift;
        const transform = shift ? `translateY(${shift}px)` : "";
        if (canvas.style.transform !== transform) canvas.style.transform = transform;
        if (translate) foregroundOffset = 0;

        // Once the chase camera is attached, translation and a shared yaw
        // cancel out. Keep the hull canvas until its appearance changes.
        const pose = [preferences.spaceplane, viewScale, hullPose.yaw - overview.yaw,
          hullPose.elevation, overview.elevation, bank, foregroundOffset, flight.speed, flight.reversing];
        if (lastHull && pose.every((value, index) => value === lastHull[index])) return;
        lastHull = pose;
      }
      project = ([x, y, z]) => {
        const [screenX, screenY, depth] = view.project(origin.map((part, axis) =>
          part + size * (x * right[axis] + y * up[axis] + z * forward[axis])));
        return [screenX, screenY + foregroundOffset, -depth];
      };
    }
    if (intro || !project) lastHull = undefined;
    spaceplane.draw(flight, project, {
      model: preferences.spaceplane, modelScale, glyphScale, viewScale,
      centerWeight: pilotView,
    });
  }

  function draw() {
    drawHull();
    const view = scene.flightView();
    if (!intro && view && flight.pulseOrigin) {
      destruction.setForward(flight.pulseOrigin, flight.canvasShift,
        forwardAt(hullPose), view.projectDirection);
      if (aiming()) {
        if (hullPose === overview) {
          destruction.fire(true);
          pendingShot = false;
          if (!fireHeld()) destruction.fire(false);
        } else {
          destruction.fire(false);
        }
      }
    }
    return Boolean(intro || pendingShot || headingTarget || mouseYaw || mousePitch)
      || viewScale !== targetViewScale || hullPose !== course || keyboardMoving || hasTouchInput() || turning()
      || Boolean(keyboardRight || keyboardTurnRate)
      || Boolean((!drag && !freeLook && bank) || flight.speed || dust);
  }

  return {
    get active() { return flight.active; },
    resize,
    launch, pause, resume, zoomBy, advance, camera, draw,
  };
}
