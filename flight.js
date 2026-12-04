import { createSpaceplane } from "./spaceplane.js";
import { createFlightControls } from "./flight-controls.js";

const departureDuration = 5.8;
const ignitionProgress = .055;
const emergenceStart = .12;
const emergenceEnd = .27;
const emergenceLead = .072;
const cameraFollowStart = .15;
const cameraFollowReady = .87;
const rearViewStart = .39;
const rearViewReady = .95;
const levelViewDuration = .45;
const chaseTilt = 23 * Math.PI / 180;
const chaseTurnTime = .11;
const hullTurnTime = .10;
const touchCameraTurnTime = .24;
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
// Keep the viewport corners inside the projected forward hemisphere at the widest setting.
const minFlightViewScale = .78;
const maxFlightViewScale = 6;
const minimumTap = .065;
const movementKeys = {
  KeyW: "forward", ArrowUp: "forward", KeyS: "reverse", ArrowDown: "reverse",
  KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right",
};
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

function chaseOffset(offset, angle, dt) {
  const target = -angle * chaseTurnTime / dt;
  const next = offset + (target - offset) * (1 - Math.exp(-dt / chaseTurnTime));
  return !angle && Math.abs(next) < .0003 ? 0 : next;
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

export function createFlight(viewport, scene, invalidate, modeChanged) {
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
  let touchAim;
  let turnRate = 0;
  let cameraYawOffset = 0;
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
  let mouseLooking = false;
  let mouseLookHeld = false;
  let mouseYaw = 0;
  let mousePitch = 0;
  let drag;
  let headingTarget;
  let throttle = 0;
  let singleKeyStart;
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
  const keyboardDirections = () => new Set([...held].map((key) => movementKeys[key]));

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
    overview = { ...overview, yaw: overview.yaw + cameraYawOffset };
    cameraYawOffset = 0;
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

  function endDrag() {
    const previous = drag;
    drag = undefined;
    if (previous && viewport.hasPointerCapture(previous.id)) viewport.releasePointerCapture(previous.id);
  }

  function updateKeyboardMouseMode() {
    const directions = keyboardDirections();
    const moving = directions.has("forward") !== directions.has("reverse");
    if (keyboardMoving === moving) return;
    keyboardMoving = moving;
    if (moving) {
      if (mouseAvailable.matches) lockMouse();
    } else {
      mouseLookHeld = false;
      if (mouseLocked()) {
        mouseUnlockPending = true;
        document.exitPointerLock();
      }
    }
  }

  function resetInput() {
    held.clear();
    keyboardMoving = false;
    mouseUnlockPending = false;
    touchControls.reset();
    touchRight = 0;
    touchForward = 0;
    touchAim = undefined;
    turnRate = 0;
    cameraYawOffset = 0;
    mouseYaw = 0;
    mousePitch = 0;
    mouseLookHeld = false;
    if (mouseLooking) returnToChaseView();
    if (mouseLocked()) document.exitPointerLock();
    endDrag();
    for (const id of lookTouches.keys()) {
      if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id);
    }
    lookTouches.clear();
    lastTime = undefined;
    throttle = 0;
    singleKeyStart = undefined;
  }

  function updateTouch(right, forward) {
    if (!flight.active || intro) return;
    advance(performance.now());
    const wasMoving = hasTouchInput();
    touchRight = right;
    touchForward = forward;
    if (hasTouchInput()) {
      touchAim ??= viewAim();
      singleKeyStart = undefined;
    } else if (wasMoving) {
      touchAim = undefined;
      if (!drag && !freeLook && !headingTarget) returnToChaseView();
    }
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
    const trackShip = closeup * departureCameraBlend(progress, .26, .49) * .62;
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
    flight.reversing = false;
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
    lensPlan = { position: end, poses: [
      { ...departurePose, position: start, pan: departurePan, rollFactor: 1 },
      { ...departurePose, pan: departureFitPan, rollFactor: 1 },
      { ...chasePose, pan: 0, rollFactor: 0 },
    ] };
    flight.active = true;
    intro = path;
    frameDeparture(path, 0);
    canvas.hidden = false;
    spaceplane.resize();
    modeChanged(true);
    invalidate();
  }

  window.addEventListener("keydown", (event) => {
    if (!flight.active || event.metaKey || event.ctrlKey || event.altKey) return;
    if (Object.hasOwn(movementKeys, event.code)) {
      event.preventDefault();
      if (!intro && !held.has(event.code)) {
        const now = performance.now();
        advance(now);
        singleKeyStart = !held.size && !hasTouchInput() ? now : undefined;
        held.add(event.code);
        updateKeyboardMouseMode();
        invalidate();
      }
      return;
    }
    if (event.code !== "Escape" || event.repeat) return;
    event.preventDefault();
    if (mouseLocked()) {
      mouseUnlockPending = false;
      document.exitPointerLock();
      return;
    }
    resetInput();
    touchControls.show(false);
    headingTarget = undefined;
    intro = undefined;
    flight.active = false;
    canvas.hidden = true;
    modeChanged(false);
    viewport.focus({ preventScroll: true });
    invalidate();
  });

  window.addEventListener("keyup", (event) => {
    if (!held.has(event.code)) return;
    const now = performance.now();
    advance(now);
    if (singleKeyStart !== undefined) {
      const extra = minimumTap - (now - singleKeyStart) / 1000;
      if (extra > 0) movePilot(extra);
    }
    held.delete(event.code);
    updateKeyboardMouseMode();
    singleKeyStart = undefined;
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
    const relock = mouseUnlockPending && ready && !mouseLocked();
    mouseUnlockPending = false;
    if (!mouseLocked()) {
      if (mouseLooking) advance(performance.now());
      mouseLookHeld = false;
      if (mouseLooking) returnToChaseView();
    } else if (!ready) document.exitPointerLock();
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
    // Preserve the portrait overview until the pilot starts moving or looking around.
    if (rollFactor && (levelViewTime !== undefined || held.size || hasTouchInput() || drag?.moved)) {
      levelViewTime = (levelViewTime ?? 0) + dt;
      rollFactor = reduceMotion.matches ? 0 : 1 - departureCameraBlend(levelViewTime, 0, levelViewDuration);
    }
    if (viewScale !== targetViewScale) {
      const difference = targetViewScale - viewScale;
      viewScale = Math.abs(difference) < targetViewScale * .00045 ? targetViewScale
        : viewScale + difference * (1 - Math.exp(-dt / .062));
    }
    movePilot(dt);
    if (hullPose !== course) {
      // Ease the hull toward the flight direction without delaying the controls.
      const yaw = course.yaw - shortAngle(course.yaw - hullPose.yaw);
      hullPose = reduceMotion.matches ? course : turnToward({ yaw, elevation: hullPose.elevation }, course, dt, hullTurnTime);
    }
    const targetDust = flight.speed / 1.5;
    if (turnRate && !flight.speed) {
      dust = 0;
    } else {
      dust += (targetDust - dust) * (1 - Math.exp(-dt / .115));
      if (Math.abs(targetDust - dust) < .005) dust = targetDust;
    }
  }

  function movePilot(dt) {
    if (!dt) return;
    const directions = keyboardDirections();
    const touchMoving = hasTouchInput();
    const previousAim = touchMoving ? viewAim() : undefined;
    const thrust = Number(directions.has("forward")) - Number(directions.has("reverse"));
    const movesWithView = touchMoving || thrust > 0;
    const steering = movesWithView ? 0 : Number(directions.has("right")) - Number(directions.has("left"));
    let yaw = mouseYaw;
    let pitch = mousePitch;
    mouseYaw = 0;
    mousePitch = 0;
    if (movesWithView) {
      if (!freeLook || yaw || pitch) {
        headingTarget = undefined;
        freeLook = false;
      }
      if (cameraYawOffset) {
        overview = { ...overview, yaw: overview.yaw + cameraYawOffset };
        cameraYawOffset = 0;
      }
      mouseLooking = false;
      turnRate = 0;
    } else if (mouseLookHeld) {
      if (!mouseLooking) beginMouseLook();
      if (yaw || pitch) {
        overview = {
          yaw: overview.yaw + yaw,
          elevation: flightClamp(overview.elevation + pitch, lookMinElevation, lookMaxElevation),
        };
        yaw = 0;
        pitch = 0;
      }
    } else if (mouseLooking && thrust) {
      returnToChaseView();
    }
    if (!movesWithView && freeLook && !drag) {
      if (!thrust && steering) {
        headingTarget = undefined;
        freeLook = false;
        course = overview;
      } else if (thrust || yaw || pitch) returnToChaseView();
    }
    if (!drag && !freeLook) {
      const bankInput = flightClamp(steering + yaw / (dt * maxTurnRate), -1, 1);
      const bankTarget = thrust || yaw ? -bankInput * .24 : 0;
      bank += (bankTarget - bank) * (1 - Math.exp(-dt / .095));
      if (Math.abs(bank - bankTarget) < .001) bank = bankTarget;
    }
    const manualLook = Boolean(drag?.moved || headingTarget || yaw || pitch);
    if (headingTarget) {
      overview = turnToward(overview, headingTarget, dt, .13);
      if (overview === headingTarget) headingTarget = undefined;
    }
    if (movesWithView) {
      course = overview;
      if (!headingTarget) freeLook = false;
    }
    const keyTurn = steerPilot(steering, yaw, pitch, dt);
    cameraYawOffset = movesWithView ? 0 : chaseOffset(cameraYawOffset, mouseLooking ? 0 : keyTurn, dt);
    const reversing = !touchMoving && thrust < 0;
    if (reversing !== flight.reversing) throttle = 0;
    flight.reversing = reversing;
    const intensity = touchMoving ? Math.hypot(touchRight, touchForward) : Math.abs(thrust);
    if (intensity < 1e-6) {
      throttle = 0;
      flight.speed = 0;
      return;
    }
    let direction;
    if (touchMoving) {
      const aim = viewAim();
      const straightAhead = touchForward > 0 && Math.abs(touchRight) <= intensity * .025;
      // Keep the gesture's heading fixed while the camera rotates to follow it.
      if (straightAhead) touchAim = aim;
      else if (manualLook) {
        touchAim = {
          yaw: touchAim.yaw + shortAngle(aim.yaw - previousAim.yaw),
          elevation: flightClamp(touchAim.elevation + aim.elevation - previousAim.elevation, lookMinElevation, lookMaxElevation),
        };
      }
      const forward = forwardAt(touchAim);
      const roll = scene.cameraRoll(rollFactor);
      const unrolledRight = rightAt(touchAim.yaw);
      const up = flightCross(unrolledRight, forward);
      const right = unrolledRight.map((part, axis) => part * Math.cos(roll) - up[axis] * Math.sin(roll));
      direction = straightAhead ? forward
        : forward.map((part, axis) => (part * touchForward + right[axis] * touchRight) / intensity);
      course = rearPose(direction);
      if (!manualLook && !straightAhead) overview = turnToward(overview, chaseTarget(), dt, touchCameraTurnTime);
    } else {
      direction = thrust > 0 ? forwardAt(viewAim()) : forwardAt(course).map((part) => -part);
    }
    const rampTime = Math.min(dt, (1 - throttle) * throttleRampTime);
    const nextThrottle = Math.min(1, throttle + rampTime / throttleRampTime);
    const averageThrottle = (rampTime * (throttle + nextThrottle) / 2 + dt - rampTime) / dt;
    throttle = nextThrottle;
    const speed = pilotSpeed * (.15 + .85 * averageThrottle) * intensity;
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

  function steerPilot(steering, yaw, pitch, dt) {
    if (drag || freeLook) {
      turnRate = 0;
      return 0;
    }
    if (!steering && !yaw && !pitch && !turnRate) return 0;
    const keyboard = steerAxis(steering, turnRate, dt);
    const yawTurn = keyboard.angle + yaw;
    const elevation = flightClamp(course.elevation + pitch, lookMinElevation, lookMaxElevation);
    const pitchTurn = elevation - course.elevation;
    turnRate = keyboard.rate;
    course = { yaw: course.yaw + yawTurn, elevation };
    if (!mouseLooking) {
      overview = { yaw: overview.yaw + yawTurn, elevation: overview.elevation + pitchTurn };
      if (headingTarget) {
        headingTarget.yaw += yawTurn;
        headingTarget.elevation += pitchTurn;
      }
    }
    return keyboard.angle;
  }

  function viewAim() {
    return { yaw: overview.yaw + cameraYawOffset, elevation: overview.elevation };
  }

  function camera() {
    const { yaw, elevation } = viewAim();
    return {
      yaw, elevation: chaseElevation(elevation, pilotView),
      aimElevation: elevation,
      flightPosition: flight.position, lensPlan, launchCameraPosition, follow, rollFactor, closeup,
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
      modelScale, glyphScale, viewScale, centerWeight: pilotView, launchTime: intro?.elapsed ?? 0, occluder: view?.occluder,
    });
    return Boolean(intro || headingTarget || mouseYaw || mousePitch || (levelViewTime !== undefined && rollFactor))
      || viewScale !== targetViewScale || hullPose !== course
      || (!drag && !freeLook && bank !== 0) || held.size > 0 || hasTouchInput()
      || Boolean(turnRate || cameraYawOffset || flight.speed || dust);
  }

  return {
    get active() { return flight.active; },
    resize() { if (flight.active) spaceplane.resize(); },
    launch, zoomBy, advance, camera, draw,
  };
}
