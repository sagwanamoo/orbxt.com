import { dayMs } from "./astronomy.js";
import { satellites } from "./satellites.js";
import { createScene } from "./scene.js";
import { createFlight } from "./flight.js";

const viewport = document.getElementById("viewport");
const bodyPicker = document.getElementById("body-picker");
const bodySelect = document.getElementById("body-select");
const selectionStatus = document.getElementById("selection-status");
const planetNames = ["태양", "수성", "금성", "지구", "화성", "목성", "토성", "천왕성", "해왕성"];
const moonNames = {
  Moon: "달", Phobos: "포보스", Deimos: "데이모스", Io: "이오", Europa: "유로파",
  Ganymede: "가니메데", Callisto: "칼리스토", Mimas: "미마스", Enceladus: "엔셀라두스",
  Tethys: "테티스", Dione: "디오네", Rhea: "레아", Titan: "타이탄", Iapetus: "이아페투스",
  Miranda: "미란다", Ariel: "아리엘", Umbriel: "움브리엘", Titania: "티타니아",
  Oberon: "오베론", Proteus: "프로테우스", Triton: "트리톤",
};
bodySelect.add(new Option("태양계 전체", "-1:-1"));
for (const [planet, name] of planetNames.entries()) {
  const group = document.createElement("optgroup");
  group.label = name;
  group.append(new Option(name, `${planet}:-1`));
  for (const [index, moon] of (satellites[planet] ?? []).entries()) {
    group.append(new Option(moonNames[moon.name] ?? moon.name, `${planet}:${index}`));
  }
  bodySelect.append(group);
}
const scene = createScene(viewport, invalidate);
const defaultCamera = {
  yaw: .6, elevation: .76, zoom: 1, viewScale: 1, panX: 0, panY: 0,
  target: -1, moon: -1, focus: [{ planet: -1, moon: -1, weight: 1 }],
};
const camera = { ...defaultCamera };
const curve = (from, to, amount) => from + (to - from) * amount;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const minViewScale = .42;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const flight = createFlight(viewport, scene, invalidate, (active) => {
  bodyPicker.hidden = active;
  viewport.classList.toggle("in-flight", active);
  viewport.setAttribute("aria-describedby", active ? "flight-help" : "keyboard-help");
  pointers.clear();
  setHover();
});
let pendingFrame = 0;
let openingPreparation;
let openingPaintTime;
let transition;
let headingInput;
let framingInput;

async function startEarthFlyby() {
  const day = Date.now() / dayMs;
  flight.launch(scene.earthAt(day));
  const preparation = {};
  openingPreparation = preparation;
  const earthReady = scene.prepareEarth();
  if (earthReady) await earthReady;
  if (openingPreparation !== preparation) return;
  openingPreparation = undefined;
  if (!flight.active) return;

  // Prepare the static opening image and its GPU resources before starting the intro clock.
  scene.draw(day, flight.camera(), performance.now(), reducedMotion.matches);
  flight.draw();
  openingPaintTime = performance.now();
  invalidate();
}

function invalidate() {
  if (pendingFrame) return;
  pendingFrame = requestAnimationFrame((time) => {
    pendingFrame = 0;
    if (flight.active) {
      if (openingPreparation) return;
      // A queued frame can carry a timestamp from before the opening image was drawn.
      if (openingPaintTime !== undefined) {
        if (time < openingPaintTime) {
          invalidate();
          return;
        }
        openingPaintTime = undefined;
      }
      flight.advance(time);
      scene.draw(Date.now() / dayMs, flight.camera(), time, reducedMotion.matches);
      if (flight.draw()) invalidate();
      return;
    }
    advanceTransition(time);
    advanceCameraInput(time);
    const sceneMoving = scene.draw(Date.now() / dayMs, camera, time, reducedMotion.matches);
    if (transition || headingInput || framingInput || sceneMoving) invalidate();
  });
}

function animateView(planet, moon, zoom, { heading, keepZoom = false } = {}) {
  headingInput = undefined;
  framingInput = undefined;
  const duration = keepZoom ? 780 : planet < 0 ? 690 : 860;
  transition = {
    start: performance.now(),
    duration: reducedMotion.matches ? 0 : duration,
    fromFocus: camera.focus,
    fromZoom: camera.zoom,
    zoom,
    heading: heading && { from: [camera.yaw, camera.elevation], to: heading },
    framing: [camera.viewScale, camera.panX, camera.panY],
    keepZoom,
  };
  camera.target = planet;
  camera.moon = moon;
  bodySelect.value = `${planet}:${moon}`;
  selectionStatus.textContent = planet < 0 ? "태양계 전체 보기" : `${bodySelect.selectedOptions[0].text} 확대`;
  invalidate();
}

function advanceTransition(time) {
  if (!transition) return;
  const { start, duration, fromFocus, fromZoom, zoom, heading, framing, keepZoom } = transition;
  const t = duration ? clamp((time - start) / duration, 0, 1) : 1;
  const ease = t * t * (3 - 2 * t);
  const lens = t === 1 ? zoom : curve(fromZoom, zoom, ease);
  camera.zoom = lens;
  const destination = { planet: camera.target, moon: camera.moon, weight: zoom * ease / lens };
  // Weight the camera's aim by the lens so the target follows a continuous
  // screen path even when the two views use very different magnifications.
  const carrying = fromZoom * (1 - ease) / lens;
  camera.focus = [];
  for (const { planet, moon, weight } of fromFocus) {
    if (planet === destination.planet && moon === destination.moon) {
      destination.weight += weight * carrying;
    } else if (weight * carrying > 0) {
      camera.focus.push({ planet, moon, weight: weight * carrying });
    }
  }
  camera.focus.push(destination);
  if (framing) {
    const [scale, x, y] = framing;
    camera.viewScale = keepZoom ? scale : scale ** (1 - ease);
    camera.panX = x * (1 - ease);
    camera.panY = y * (1 - ease);
  }
  if (heading) {
    const [yaw, elevation] = heading.from;
    const [nextYaw, nextElevation] = heading.to;
    const turn = Math.atan2(Math.sin(nextYaw - yaw), Math.cos(nextYaw - yaw));
    camera.yaw = yaw + turn * ease;
    camera.elevation = curve(elevation, nextElevation, ease);
  }
  if (t === 1) transition = undefined;
}

function rotate(dx, dy) {
  setHover();
  if (transition?.heading) transition.heading = undefined;
  headingInput ??= { yaw: camera.yaw, elevation: camera.elevation, time: performance.now() };
  const [yaw, elevation] = scene.rotationInput(dx, dy);
  headingInput.yaw += yaw;
  headingInput.elevation = clamp(headingInput.elevation + elevation, -Math.PI / 2, Math.PI / 2);
  invalidate();
}

function zoomView(factor, previous, current = previous) {
  const width = viewport.clientWidth;
  const height = viewport.clientHeight;
  const from = framingInput ?? camera;
  const viewScale = Math.max(minViewScale, from.viewScale * factor);
  // Keep projected coordinates representable as magnification increases.
  if (!Number.isFinite(viewScale * camera.zoom * Math.max(width, height, 1) * 32)) return;
  const step = viewScale / from.viewScale;
  let { panX, panY } = previous ? from : camera;
  // A pinch follows its midpoint. A wheel zoom keeps the scene center fixed.
  if (previous) {
    panX = current.x - width / 2 - (previous.x - width / 2 - panX) * step;
    panY = current.y - height / 2 - (previous.y - height / 2 - panY) * step;
    panX = clamp(panX, -width * viewScale * .72, width * viewScale * .72);
    panY = clamp(panY, -height * viewScale * .72, height * viewScale * .72);
  }
  if (viewScale !== camera.viewScale || panX !== camera.panX || panY !== camera.panY) {
    if (transition) transition.framing = undefined;
    framingInput = { viewScale, panX, panY, time: framingInput?.time ?? performance.now() };
  } else {
    framingInput = undefined;
  }
  invalidate();
}

function inputBlend(input, time, response) {
  const elapsed = Math.min(34, Math.max(0, time - input.time));
  input.time = Math.max(time, input.time);
  return 1 - Math.exp(-elapsed / response);
}

function advanceCameraInput(time) {
  if (headingInput) {
    const { yaw, elevation } = headingInput;
    const settled = Math.hypot(yaw - camera.yaw, elevation - camera.elevation) < .00035;
    if (settled || reducedMotion.matches) {
      camera.yaw = yaw % (2 * Math.PI);
      camera.elevation = elevation;
      headingInput = undefined;
    } else {
      const blend = inputBlend(headingInput, time, 43);
      camera.yaw = curve(camera.yaw, yaw, blend);
      camera.elevation = curve(camera.elevation, elevation, blend);
    }
  }
  if (framingInput) {
    const { viewScale, panX, panY } = framingInput;
    const settled = Math.abs(viewScale / camera.viewScale - 1) < .00045
      && Math.hypot(panX - camera.panX, panY - camera.panY) < .12;
    // Interpolate scale and pan together to keep a fixed pinch anchor fixed.
    const blend = settled || reducedMotion.matches ? 1 : inputBlend(framingInput, time, 62);
    if (blend === 1) {
      Object.assign(camera, { viewScale, panX, panY });
      framingInput = undefined;
    } else {
      camera.viewScale = curve(camera.viewScale, viewScale, blend);
      camera.panX = curve(camera.panX, panX, blend);
      camera.panY = curve(camera.panY, panY, blend);
    }
  }
}

function showOverview(resetView = false) {
  setHover();
  const framed = camera.viewScale === 1 && camera.panX === 0 && camera.panY === 0;
  if (!resetView && !framingInput && camera.target < 0 && (framed || transition)) return;
  const heading = resetView ? [defaultCamera.yaw, defaultCamera.elevation] : undefined;
  animateView(-1, -1, 1, { heading });
}

function selectBody(planet, moon = -1) {
  setHover();
  if (camera.target === planet && camera.moon === moon) return;
  const keepZoom = camera.target >= 0;
  animateView(planet, moon, scene.focusZoom(planet, moon, camera, keepZoom), { keepZoom });
}

bodyPicker.addEventListener("submit", (event) => {
  event.preventDefault();
  const [planet, moon] = bodySelect.value.split(":").map(Number);
  if (planet < 0) showOverview();
  else selectBody(planet, moon);
  viewport.focus({ preventScroll: true });
});

function pointerPoint(event) {
  const rect = viewport.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function bodyAtEvent(event) {
  const { x, y } = pointerPoint(event);
  return scene.hitBody(x, y, event.pointerType === "touch");
}

function setHover(body) {
  viewport.classList.toggle("can-select", Boolean(body && (body.planet !== camera.target || body.moon !== camera.moon)));
  if (body?.planet === camera.hover?.planet && body?.moon === camera.hover?.moon) return;
  camera.hover = body;
  invalidate();
}

const pointers = new Map();
let startPoint;
let gestureMoved = false;
let multiTouch = false;

function pinchGeometry() {
  const [first, second] = pointers.values();
  return {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
    distance: Math.hypot(first.x - second.x, first.y - second.y),
  };
}

viewport.addEventListener("pointerdown", (event) => {
  if (flight.active || event.button !== 0) return;
  setHover();
  viewport.setPointerCapture(event.pointerId);
  const point = pointerPoint(event);
  if (!pointers.size) {
    startPoint = point;
    gestureMoved = false;
    multiTouch = false;
  } else {
    multiTouch = true;
    framingInput = undefined;
  }
  pointers.set(event.pointerId, point);
});

viewport.addEventListener("pointermove", (event) => {
  if (flight.active) return;
  const previous = pointers.get(event.pointerId);
  if (!previous) {
    if (event.pointerType !== "touch") setHover(bodyAtEvent(event));
    return;
  }
  const point = pointerPoint(event);
  if (multiTouch) {
    const before = pointers.size >= 2 ? pinchGeometry() : undefined;
    pointers.set(event.pointerId, point);
    if (before) {
      const after = pinchGeometry();
      if (before.distance > 0 && after.distance > 0) {
        zoomView(after.distance / before.distance, before, after);
      }
    }
    return;
  }
  if (!gestureMoved && Math.hypot(point.x - startPoint.x, point.y - startPoint.y) < 5) return;
  gestureMoved = true;
  pointers.set(event.pointerId, point);
  rotate((point.x - previous.x) * .008, (point.y - previous.y) * .008);
});

viewport.addEventListener("pointerup", (event) => {
  if (!pointers.delete(event.pointerId) || gestureMoved || multiTouch) return;
  const body = bodyAtEvent(event);
  if (body) {
    selectBody(body.planet, body.moon);
  } else if (camera.moon >= 0) {
    selectBody(camera.target);
  } else {
    showOverview();
  }
});

for (const eventName of ["pointercancel", "lostpointercapture"]) {
  viewport.addEventListener(eventName, (event) => pointers.delete(event.pointerId));
}

viewport.addEventListener("pointerleave", () => setHover());

viewport.addEventListener("wheel", (event) => {
  event.preventDefault();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
  const delta = clamp(event.deltaY * unit, -240, 240);
  const factor = Math.exp(-delta * .0026);
  if (flight.active) {
    flight.zoomBy(factor, reducedMotion.matches);
    return;
  }
  setHover();
  // Trackpad pinch can arrive as a Ctrl+wheel event.
  zoomView(factor, event.ctrlKey ? pointerPoint(event) : undefined);
}, { passive: false });

viewport.addEventListener("keydown", (event) => {
  if (flight.active) return;
  const directions = { ArrowLeft: [-.1, 0], ArrowRight: [.1, 0], ArrowUp: [0, -.1], ArrowDown: [0, .1] };
  if (Object.hasOwn(directions, event.key)) rotate(...directions[event.key]);
  else if (event.key === "+" || event.key === "=") zoomView(1.25);
  else if (event.key === "-" || event.key === "_") zoomView(1 / 1.25);
  else if (event.key === "Home") showOverview(true);
  else if (event.key === "Escape") showOverview();
  else return;
  event.preventDefault();
});

window.addEventListener("keydown", (event) => {
  if (event.code !== "KeyR" || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.target === bodySelect) return;
  event.preventDefault();
  startEarthFlyby();
});

const observer = new ResizeObserver(() => {
  if (!scene.resize()) return;
  flight.resize();
  invalidate();
});
observer.observe(viewport);
scene.resize();
startEarthFlyby();

setInterval(() => {
  if (!document.hidden) invalidate();
}, 1000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) invalidate();
});
