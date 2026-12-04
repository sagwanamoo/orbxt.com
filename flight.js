import { createSpaceplane } from "./spaceplane.js";
import { createFlightControls } from "./flight-controls.js";

const departureDuration = 5.8;
const ignitionProgress = .055;
const emergenceStart = .12;
const emergenceEnd = .27;
const emergenceLead = .038;
const cameraFollowStart = .15;
const cameraFollowReady = .87;
const rearViewStart = .39;
const rearViewReady = .95;
const levelViewDuration = .45;
const chaseTilt = 23 * Math.PI / 180;
const hullTurnTime = .10;
const maneuverCameraTurnTime = .24;
const diagonalCameraLag = .45;
const maximumDiagonalLag = .8;
const lookMinElevation = -75 * Math.PI / 180;
const lookMaxElevation = 60 * Math.PI / 180;
const departureElevation = .66;
const departurePan = -.04;
const openingCameraDistance = 2.45;
// Keep the flight lens fit independent of the takeoff composition.
const departureFitPan = .12;
const overviewRadius = 13.8;
const flightLimit = 18;
const pilotSpeed = 5.8;
const throttleRampTime = .16;
const maxTurnRate = 1.28;
const mouseTurnSensitivity = .0025;
const minFlightViewScale = .48;
const maxFlightViewScale = 9;
const minimumTap = .065;
const flightClamp = (value, low, high) => Math.max(low, Math.min(high, value));
const flightBlend = (amount) => amount * amount * (3 - 2 * amount);
const departureBlend = (progress, start, end) => flightBlend(flightClamp((progress - start) / (end - start), 0, 1));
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

function flightCurve(points, amount) {
  const segments = points.slice();
  for (let remaining = segments.length - 1; remaining > 0; remaining--) {
    for (let index = 0; index < remaining; index++) {
      const next = segments[index + 1];
      segments[index] = segments[index].map((part, axis) => part + (next[axis] - part) * amount);
    }
  }
  return segments[0];
}

export function createFlight(viewport, scene, invalidate, modeChanged, preferences, openSettings) {
  const canvas = viewport.querySelector("#spaceplane");
  const spaceplane = createSpaceplane(canvas);
  const flight = { active: false, maxSpeed: 3.8 };
  const held = new Set();
  const lookTouches = new Map();
  const controls = viewport.querySelector("#flight-controls");
  const mouseAvailable = matchMedia("(any-pointer: fine)");
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const touchControls = createFlightControls(controls, updateTouch);
  let touchRight = 0;
  let touchForward = 0;
  let keyboardRight = 0;
  let keyboardForward = 0;
  let keyboardTurnRate = 0;
  let movementAim;
  let movementRoll;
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
  let closeup;
  let levelViewTime;
  let rollFactor = 1;
  let viewScale = 1;
  let targetViewScale = 1;
  let launchCameraPosition;
  let bank = 0;
  let dust = 0;

  const hasTouchInput = () => Boolean(touchRight || touchForward);
  const mouseLocked = () => document.pointerLockElement === viewport;

  function keyboardAxes() {
    const directions = new Set([...held].map((key) => preferences.movementKeys.get(key)));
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
    held.clear();
    keyboardRight = 0;
    keyboardForward = 0;
    keyboardTurnRate = 0;
    keyboardMoving = false;
    mouseUnlockPending = false;
    touchControls.reset();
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
    if (moving !== wasMoving && keyboardMoving) movementAim = undefined;
    invalidate();
  }

  function turnToward(pose, target, dt, duration) {
    const yaw = target.yaw - pose.yaw;
    const elevation = target.elevation - pose.elevation;
    if (Math.hypot(yaw, elevation) < .0005) return target;
    const blend = 1 - Math.exp(-dt / duration);
    return { yaw: pose.yaw + yaw * blend, elevation: pose.elevation + elevation * blend };
  }

  function frameDeparture({ points, tangents, openingCamera, departurePose, chasePose }, progress) {
    const poweredFlight = flightClamp((progress - ignitionProgress) / (1 - ignitionProgress), 0, 1);
    // Ease into and out of the cosine path without delaying the middle of the climb.
    const edgeTime = Math.min(poweredFlight, 1 - poweredFlight);
    const edgeBlend = Math.min(1, edgeTime / .12);
    const edgeRemaining = 1 - edgeBlend;
    const correction = edgeTime * edgeRemaining ** 3;
    const easedTime = poweredFlight + (poweredFlight < .5 ? -correction : correction);
    // Gain time through the reveal, then give it back over the whole approach.
    const emergenceDuration = emergenceEnd - emergenceStart;
    const emergence = flightClamp((easedTime - emergenceStart) / emergenceDuration, 0, 1);
    const approachDuration = 1 - emergenceEnd;
    const approachTime = flightClamp((easedTime - emergenceEnd) / approachDuration, 0, 1);
    const emergenceEnvelope = (emergence * (1 - emergence)) ** 2;
    const approachEnvelope = (approachTime * (1 - approachTime)) ** 2;
    const gained = departureCameraBlend(easedTime, emergenceStart, emergenceEnd);
    const returned = departureCameraBlend(easedTime, emergenceEnd, 1);
    const phase = Math.PI * (easedTime + emergenceLead * (gained - returned));
    const travel = (1 - Math.cos(phase)) / 2;
    flight.position = flightCurve(points, travel);
    const tangent = flightCurve(tangents, travel);
    course = rearPose(flightUnit(tangent));
    hullPose = course;
    // The camera turns toward the flight handoff while the ship follows the arc underneath it.
    pilotView = departureCameraBlend(progress, rearViewStart, rearViewReady);
    overview = {
      yaw: departurePose.yaw + shortAngle(chasePose.yaw - departurePose.yaw) * pilotView,
      elevation: departurePose.elevation + (chasePose.elevation - departurePose.elevation) * pilotView,
    };
    flight.departure = Math.min(1, travel / .91);
    follow = departureCameraBlend(progress, cameraFollowStart, cameraFollowReady);
    closeup = 1 - departureCameraBlend(progress, .25, .58);
    // Close the gap to the ship directly as the opening frame gives way to the chase view.
    launchCameraPosition = follow < 1
      ? openingCamera.map((part, axis) => part + (flight.position[axis] - part) * follow)
      : undefined;
    const trackShip = closeup * departureCameraBlend(progress, .23, .51) * .62;
    if (trackShip > 0) {
      const target = flight.position.map((part, axis) => part - launchCameraPosition[axis]);
      const trackPose = rearPose(flightUnit(target));
      overview.yaw += shortAngle(trackPose.yaw - overview.yaw) * trackShip;
      overview.elevation += (trackPose.elevation - overview.elevation) * trackShip;
    }
    flight.framing = departureBlend(progress, .17, 1);
    const edgeRate = 1 - edgeRemaining ** 3 + 3 * edgeBlend * edgeRemaining ** 2;
    const burstRate = 1 + 30 * emergenceLead * (emergenceEnvelope / emergenceDuration - approachEnvelope / approachDuration);
    const travelRate = Math.PI * Math.sin(phase) * edgeRate * burstRate / (2 * departureDuration * (1 - ignitionProgress));
    const pathSpeed = Math.hypot(...tangent) * tangents.length * travelRate;
    flight.speed = progress === 1 ? 0 : 1.5 * pathSpeed / pilotSpeed;
    const ignition = departureBlend(progress, 0, ignitionProgress + .06);
    const throttleBack = departureBlend(progress, .18, .76);
    flight.launchThrust = ignition * (1 - throttleBack) + 5.12 * emergenceEnvelope;
  }

  function launch({ position: earth, radius }) {
    resetInput();
    touchControls.show(false);
    headingTarget = undefined;
    freeLook = false;
    bank = 0;
    dust = 0;
    levelViewTime = undefined;
    rollFactor = 1;
    viewScale = 1;
    targetViewScale = 1;
    const heading = Math.atan2(earth[0], earth[1]) + .26;
    const outward = [Math.sin(heading), Math.cos(heading), 0];
    const tangent = [-outward[1], outward[0], 0];
    const departurePose = { yaw: heading + .48, elevation: departureElevation };
    const away = forwardAt(departurePose);
    const openingRight = rightAt(departurePose.yaw);
    const openingUp = flightCross(openingRight, away);
    const aroundEarth = (right, up, depth) => earth.map((part, axis) =>
      part + radius * (right * openingRight[axis] + up * openingUp[axis] + depth * away[axis]));
    const openingCamera = aroundEarth(0, 0, -openingCameraDistance);
    // Start clear of Earth's far side, then arc above its silhouette.
    const start = aroundEarth(-.12, -.18, 2);
    const emerge = aroundEarth(.65, 2.8, 2.6);
    const climb = aroundEarth(1.25, 5, 1.9);
    const end = overviewOrigin(heading);
    // Use a wide arc and straighten toward the Sun before entering manual flight.
    const turn = [14.7 * outward[0] + 6 * tangent[0], 14.7 * outward[1] + 6 * tangent[1], 6.4];
    const approach = end.map((part) => part * 1.25);
    const entry = end.map((part) => part * 1.16);
    const points = [start, emerge, climb, turn, approach, entry, end];
    const tangents = points.slice(1).map((point, index) => point.map((part, axis) => part - points[index][axis]));
    const chasePose = rearPose(flightUnit(tangents.at(-1)));
    const path = { points, tangents, openingCamera, departurePose, chasePose, elapsed: 0 };
    lensPlan = { position: end, openingEarthDistance: radius * openingCameraDistance, poses: [
      { ...departurePose, position: start, pan: departurePan, rollFactor: 1 },
      { ...departurePose, pan: departureFitPan, rollFactor: 1 },
      { ...chasePose, pan: 0, rollFactor: 0 },
    ] };
    intro = path;
    frameDeparture(path, 0);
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
    spaceplane.resize();
    modeChanged(true);
    invalidate();
  }

  window.addEventListener("keydown", (event) => {
    if (!flight.active || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey
      || !preferences.movementKeys.has(event.code)
      || (event.code === "Space" && document.activeElement !== viewport && document.activeElement !== document.body)) return;
    event.preventDefault();
    if (!intro && !held.has(event.code)) {
      const now = performance.now();
      advance(now);
      held.add(event.code);
      updateKeyboardMouseMode(now);
      invalidate();
    }
  });

  window.addEventListener("keyup", (event) => {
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
    const [yaw, pitch] = scene.rotationInput(event.movementX, event.movementY, rollFactor);
    mouseYaw += yaw * mouseTurnSensitivity;
    mousePitch += pitch * mouseTurnSensitivity;
    invalidate();
  });

  function pinchSpan() {
    const [first, second] = lookTouches.values();
    return second ? Math.hypot(second.x - first.x, second.y - first.y) : 0;
  }

  viewport.addEventListener("pointerdown", (event) => {
    if (!flight.active || intro || event.button !== 0 || controls.contains(event.target)) return;
    const { pointerId: id, clientX: x, clientY: y } = event;
    const touch = event.pointerType === "touch";
    if (touch) {
      if (drag && !lookTouches.has(drag.id)) return;
      viewport.setPointerCapture(id);
      lookTouches.set(id, { x, y });
      if (lookTouches.size > 1) {
        // A pinch keeps both captures and ends the one-finger camera drag.
        if (drag?.moved) headingTarget = undefined;
        drag = undefined;
        return;
      }
    } else if (lookTouches.size) return;
    if (drag) return;
    const mouse = event.pointerType === "mouse";
    if (mouse && mouseLocked()) return;
    if (mouse && keyboardMoving) lockMouse();
    if (!touch) viewport.setPointerCapture(id);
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
    freeLook = true;
    headingTarget ??= { ...overview };
    const [yaw, pitch] = scene.rotationInput(dx, dy, rollFactor);
    headingTarget.yaw += yaw * (drag.mouse ? .008 : .0045);
    headingTarget.elevation = flightClamp(headingTarget.elevation + pitch * (drag.mouse ? .008 : .0043),
      lookMinElevation, lookMaxElevation);
    drag.moved = true;
    drag.x = x;
    drag.y = y;
    invalidate();
  });
  for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"]) {
    viewport.addEventListener(eventName, (event) => {
      lookTouches.delete(event.pointerId);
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
      const progress = Math.min(1, intro.elapsed / departureDuration);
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
    movePilot(dt);
    // Preserve the portrait framing during straight reverse.
    const levelView = levelViewTime !== undefined || keyboardRight || keyboardMoving || hasTouchInput();
    if (rollFactor && (drag?.moved || (!backingStraight && levelView))) {
      levelViewTime = (levelViewTime ?? 0) + dt;
      rollFactor = reduceMotion.matches ? 0 : 1 - departureCameraBlend(levelViewTime, 0, levelViewDuration);
    }
    if (hullPose !== course) {
      // Ease the hull toward the target heading without delaying translation.
      const yaw = course.yaw - shortAngle(course.yaw - hullPose.yaw);
      hullPose = reduceMotion.matches ? course : turnToward({ yaw, elevation: hullPose.elevation }, course, dt, hullTurnTime);
    }
    const targetDust = flight.speed / 1.5;
    dust += (targetDust - dust) * (1 - Math.exp(-dt / .115));
    if (Math.abs(targetDust - dust) < .005) dust = targetDust;
  }

  function movePilot(dt) {
    if (!dt) return;
    const touchMoving = hasTouchInput();
    const steering = !touchMoving && !keyboardForward && !drag ? keyboardRight : 0;
    const keyboardLateral = keyboardForward ? keyboardRight : 0;
    const rightInput = touchMoving ? touchRight : keyboardLateral;
    const forwardInput = touchMoving ? touchForward : keyboardForward;
    const inputLength = Math.hypot(rightInput, forwardInput);
    const moving = inputLength >= 1e-6;
    const reversing = moving && forwardInput < 0;
    const axialInput = Math.abs(rightInput) <= inputLength * .025;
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
      if (!moving && !backingStraight) returnToChaseView();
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
      } else if (movementAim && !backingStraight && !drag && !freeLook && !headingTarget) {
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
    if (!movementAim || axialInput) {
      movementAim = axialInput ? overview : previousAim;
      movementRoll = scene.cameraRoll(rollFactor);
    }
    if (!axialInput && manualLook && !independentLook) {
      movementAim = {
        yaw: movementAim.yaw + shortAngle(overview.yaw - previousAim.yaw),
        elevation: flightClamp(movementAim.elevation + overview.elevation - previousAim.elevation, lookMinElevation, lookMaxElevation),
      };
    }
    const forward = forwardAt(movementAim);
    const unrolledRight = rightAt(movementAim.yaw);
    const up = flightCross(unrolledRight, forward);
    const right = unrolledRight.map((part, axis) => part * Math.cos(movementRoll) - up[axis] * Math.sin(movementRoll));
    const direction = axialInput ? forward.map((part) => reversing ? -part : part)
      : forward.map((part, axis) => (part * forwardInput + right[axis] * rightInput) / inputLength);
    if (!straightBack) {
      // Lead a backward maneuver with the tail while keeping the nose in the forward hemisphere.
      course = rearPose(reversing ? direction.map((part) => -part) : direction);
    }
    if (!axialInput && !manualLook && !independentLook) {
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
    const radial = flightDot(flight.position, direction);
    const clearance = flightLimit ** 2 - flightDot(flight.position, flight.position);
    const toBoundary = Math.max(0, Math.sqrt(Math.max(0, radial ** 2 + clearance)) - radial);
    const distance = Math.min(speed * dt, toBoundary);
    if (distance <= 1e-7) {
      throttle = 0;
      flight.speed = 0;
      return;
    }
    flight.position = flight.position.map((part, axis) => part + direction[axis] * distance);
    flight.speed = 1.5 * distance / (dt * pilotSpeed);
  }

  function camera() {
    const { yaw, elevation } = overview;
    return {
      yaw, elevation: chaseElevation(elevation, pilotView),
      aimElevation: elevation,
      flightPosition: flight.position, lensPlan, launchCameraPosition, follow, rollFactor, closeup,
      departureProgress: intro ? intro.elapsed / departureDuration : 1,
      zoom: 1, viewScale, panX: 0, panY: viewport.clientHeight * departurePan * (1 - follow),
      focus: [{ planet: -1, moon: -1, weight: 1 }],
      flightDust: dust, pilotView,
    };
  }

  function draw() {
    const view = scene.flightView();
    const modelScale = .085 + .915 * follow ** 1.5;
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
      project = ([x, y, z]) => {
        const [screenX, screenY, depth] = view.project(origin.map((part, axis) =>
          part + size * (x * right[axis] + y * up[axis] + z * forward[axis])));
        return [screenX, screenY, -depth];
      };
    }
    spaceplane.draw(flight, project, {
      model: preferences.spaceplane, modelScale, glyphScale, viewScale,
      centerWeight: pilotView, occluder: view?.occluder,
    });
    return Boolean(intro || headingTarget || mouseYaw || mousePitch || (levelViewTime !== undefined && rollFactor))
      || viewScale !== targetViewScale || hullPose !== course || keyboardMoving || hasTouchInput()
      || Boolean(keyboardRight || keyboardTurnRate)
      || Boolean((!drag && !freeLook && bank) || flight.speed || dust);
  }

  return {
    get active() { return flight.active; },
    resize() { if (flight.active) spaceplane.resize(); },
    launch, pause, resume, zoomBy, advance, camera, draw,
  };
}
