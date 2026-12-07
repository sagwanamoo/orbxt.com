import { createSpaceplane, spaceplaneModels } from "./spaceplane.js";

const flightSettingDefaults = [
  ["forward", "Forward", "KeyW", "ArrowUp"],
  ["reverse", "Reverse", "KeyS", "ArrowDown"],
  ["left", "Turn left", "KeyA", "ArrowLeft"],
  ["right", "Turn right", "KeyD", "ArrowRight"],
];
const flightSettingsStorage = "orbxt-flight-settings";
const previewTurnRate = 2 * Math.PI / 28;
const previewSpinEase = .65;
const previewDistance = 8;
const previewBounds = new Map(spaceplaneModels.map((model) => {
  const points = model.mesh.flatMap(({ points }) => points);
  const [y, z] = [1, 2].map((axis) => {
    const coordinates = points.map((point) => point[axis]);
    return (Math.min(...coordinates) + Math.max(...coordinates)) / 2;
  });
  const radius = Math.max(...points.map(([x, pointY, pointZ]) => Math.hypot(x, pointY - y, pointZ - z)));
  const span = radius * previewDistance / Math.sqrt(previewDistance ** 2 - radius ** 2);
  return [model, { y, z, span }];
}));
const flightKeyNames = {
  ArrowUp: ["^", "Up arrow"], ArrowDown: ["v", "Down arrow"],
  ArrowLeft: ["<", "Left arrow"], ArrowRight: [">", "Right arrow"],
  Space: ["Space"],
};
const isFlightKey = (code) => typeof code === "string" && code !== "KeyR"
  && /^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|Arrow(Up|Down|Left|Right)|Space)$/.test(code);

const settingsLetterGrid = {
  A: '.#./#.#/###/#.#/#.#', B: '##./#.#/##./#.#/##.', C: '.##/#../#../#../.##',
  D: '##./#.#/#.#/#.#/##.', E: '###/#../##./#../###', F: '###/#../##./#../#..',
  G: '.##/#../#.#/#.#/.##', H: '#.#/#.#/###/#.#/#.#', I: '###/.#./.#./.#./###',
  J: '..#/..#/..#/#.#/.#.', K: '#.#/#.#/##./#.#/#.#', L: '#../#../#../#../###',
  M: '#...#/##.##/#.#.#/#...#/#...#', N: '#..#/##.#/#.##/#..#/#..#', O: '.#./#.#/#.#/#.#/.#.',
  P: '##./#.#/##./#../#..', Q: '.##./#..#/#..#/#.##/.###', R: '##./#.#/##./#.#/#.#',
  S: '.##/#../.#./..#/##.', T: '###/.#./.#./.#./.#.', U: '#.#/#.#/#.#/#.#/.#.',
  V: '#...#/#...#/.#.#./.#.#./..#..', W: '#...#/#...#/#.#.#/##.##/.#.#.', X: '#.#/#.#/.#./#.#/#.#',
  Y: '#.#/#.#/.#./.#./.#.', Z: '###/..#/.#./#../###',
  0: '.#./#.#/###/#.#/.#.', 1: '.#./##./.#./.#./###', 2: '##./..#/.#./#../###',
  3: '##./..#/.##/..#/##.', 4: '#.#/#.#/###/..#/..#', 5: '###/#../##./..#/##.',
  6: '.##/#../###/#.#/###', 7: '###/..#/.#./.#./.#.', 8: '###/#.#/###/#.#/###',
  9: '###/#.#/###/..#/##.', '%': '#...#/...#./..#../.#.../#...#',
  '+': '.../.#./###/.#./...', '-': '.../.../###/.../...', '^': '.../.#./#.#/.../...',
  v: '.../.../#.#/.#./...', '<': '..#/.#./#../.#./..#', '>': '#../.#./..#/.#./#..',
  '.': '././././#', ',': '../../../../.#/#.', '(': '.#/#./#./#./.#', ')': '#./.#/.#/.#/#.',
  '?': '##./..#/.#./.../.#.',
};

function setSettingsArt(element, text, announce = false) {
  element.classList.add("settings-art");
  element.replaceChildren();
  if (announce) {
    const plainText = document.createElement("span");
    plainText.className = "screen-reader-only";
    plainText.textContent = text;
    element.append(plainText);
  }
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const letters = [...(word === "v" ? word : word.toUpperCase())]
      .map((letter) => (settingsLetterGrid[letter] ?? settingsLetterGrid["?"]).split("/"));
    const art = document.createElement("span");
    art.setAttribute("aria-hidden", "true");
    art.textContent = Array.from({ length: 5 }, (_, row) =>
      letters.map((letter) => letter[row].replaceAll(".", " ")).join(" ")).join("\n");
    element.append(art);
  }
}

export function createFlightSettings(panel, close) {
  const speed = panel.querySelector("#flight-speed");
  const speedLabel = panel.querySelector("#flight-speed-label");
  const speedButtons = panel.querySelectorAll("[data-speed-step]");
  const speedValue = panel.querySelector("#flight-speed-value");
  const speedScale = panel.querySelector("#flight-speed-scale");
  const speedTrack = speedScale.parentElement;
  setSettingsArt(speedLabel, speedLabel.textContent, true);
  const speedMin = Number(speed.min);
  const speedMax = Number(speed.max);
  const speedStep = Number(speed.step);
  const speedMarks = Array.from({ length: (speedMax - speedMin) / speedStep + 1 },
    () => document.createElement("span"));
  speedScale.append(...speedMarks);
  const keyList = panel.querySelector("#flight-keys");
  const status = panel.querySelector("#flight-key-status");
  const closeButton = panel.querySelector("#settings-close");
  const previewSurface = panel.querySelector("#settings-preview");
  const shipName = panel.querySelector("#settings-ship-name");
  const shipFuel = panel.querySelector("#settings-ship-fuel");
  const preview = panel.querySelector("#settings-spaceplane");
  const spaceplane = createSpaceplane(preview);
  const compactSettings = matchMedia("(pointer: coarse), (max-width: 760px)");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const parkedShip = { launchThrust: 0, speed: 0, maxSpeed: 1, framing: 0 };
  const previewFraming = { modelScale: 1, glyphScale: .61, centerWeight: 0, fitHull: true };
  const bindings = [];
  const preferences = { speed: 100, movementKeys: new Map(), spaceplane: spaceplaneModels[0] };
  let keys = flightSettingDefaults.flatMap((row) => row.slice(2));
  let listening;
  let previewFrame;
  let previewYaw = -.53;
  let previewPitch = .78;
  let previewSpinSpeed = 0;
  let previewTime;
  let previewDrag;

  try {
    const saved = JSON.parse(localStorage.getItem(flightSettingsStorage));
    preferences.spaceplane = spaceplaneModels.find(({ id }) => id === saved?.spaceplane) ?? spaceplaneModels[0];
    if (Number.isInteger(saved?.speed) && saved.speed >= speedMin && saved.speed <= speedMax
      && (saved.speed - speedMin) % speedStep === 0) {
      preferences.speed = saved.speed;
    }
    if (Array.isArray(saved?.keys) && saved.keys.length === keys.length
      && new Set(saved.keys).size === keys.length && saved.keys.every(isFlightKey)) {
      keys = saved.keys;
    }
  } catch {
    // Settings still work for the current session when storage is unavailable.
  }

  function updateSpeed() {
    speed.value = preferences.speed;
    const percent = `${preferences.speed}%`;
    setSettingsArt(speedValue, percent);
    speed.setAttribute("aria-valuetext", percent);
    for (const button of speedButtons) {
      const limit = Number(button.dataset.speedStep) < 0 ? speedMin : speedMax;
      button.disabled = preferences.speed === limit;
    }
    const progress = (preferences.speed - speedMin) / (speedMax - speedMin);
    speedTrack.style.setProperty("--speed-position", `${100 * progress}%`);
  }

  function updateKeys() {
    preferences.movementKeys.clear();
    for (const [index, { action, label, button }] of bindings.entries()) {
      const code = keys[index];
      const [symbol, keyName = symbol] = flightKeyNames[code]
        ?? [code.replace(/^(Key|Digit)/, "").replace(/^Numpad/, "Num ")];
      const active = listening === index;
      preferences.movementKeys.set(code, action);
      setSettingsArt(button, active ? "?" : symbol.replace(/^Num /, "N"));
      button.setAttribute("aria-label", `${label}, ${index % 2 ? "alternate key" : "primary key"}, ${keyName}`);
      button.setAttribute("aria-pressed", String(active));
    }
  }

  function save() {
    try {
      localStorage.setItem(flightSettingsStorage, JSON.stringify({
        speed: preferences.speed, keys, spaceplane: preferences.spaceplane.id,
      }));
    } catch {
      // Keep using the in-memory settings.
    }
  }

  function stopListening(message = "") {
    if (listening === undefined) return;
    listening = undefined;
    setSettingsArt(status, message, Boolean(message));
    updateKeys();
  }

  for (const [action, label] of flightSettingDefaults) {
    const row = document.createElement("div");
    row.className = "flight-key-row";
    const name = document.createElement("span");
    setSettingsArt(name, label, true);
    row.append(name);
    for (let slot = 0; slot < 2; slot++) {
      const index = bindings.length;
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-describedby", status.id);
      button.addEventListener("click", () => {
        if (listening === index) return stopListening();
        listening = index;
        setSettingsArt(status, "Press a new key. Esc cancels.", true);
        updateKeys();
      });
      button.addEventListener("blur", () => { if (listening === index) stopListening(); });
      row.append(button);
      bindings.push({ action, label, button });
    }
    keyList.append(row);
  }

  window.addEventListener("keydown", (event) => {
    if (listening === undefined || event.code === "Tab" || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (event.code === "Escape") return stopListening("Key change canceled.");
    if (!isFlightKey(event.code)) {
      setSettingsArt(status, "Use letters (except R), numbers, arrows, or Space.", true);
      return;
    }
    if (keys.includes(event.code) && keys[listening] !== event.code) {
      setSettingsArt(status, "Key already assigned. Press another.", true);
      return;
    }
    keys[listening] = event.code;
    stopListening("Key binding updated.");
    save();
  }, { capture: true });

  function applySpeed() {
    preferences.speed = speed.valueAsNumber;
    updateSpeed();
    save();
  }

  speed.addEventListener("input", applySpeed);
  for (const button of speedButtons) {
    button.addEventListener("click", () => {
      speed.stepUp(Number(button.dataset.speedStep));
      applySpeed();
    });
  }
  for (const button of panel.querySelectorAll("[data-ship-step]")) {
    button.addEventListener("click", () => {
      const index = spaceplaneModels.indexOf(preferences.spaceplane);
      const step = Number(button.dataset.shipStep);
      preferences.spaceplane = spaceplaneModels.at((index + step) % spaceplaneModels.length);
      updateShip();
      save();
      requestPreview();
    });
  }
  closeButton.addEventListener("click", close);
  updateSpeed();
  updateKeys();
  updateShip();

  function updateShip() {
    const { name, fuel } = preferences.spaceplane;
    setSettingsArt(shipName, name, true);
    setSettingsArt(shipFuel, fuel, true);
    previewSurface.setAttribute("aria-label", name);
  }

  function turnPreview(yaw, pitch) {
    previewYaw = (previewYaw + yaw) % (2 * Math.PI);
    previewPitch = Math.max(-1.35, Math.min(1.35, previewPitch + pitch));
    requestPreview();
  }

  function pausePreviewSpin() {
    previewSpinSpeed = 0;
    previewTime = undefined;
  }

  function endPreviewDrag() {
    if (!previewDrag) return;
    const { id } = previewDrag;
    previewDrag = undefined;
    previewTime = undefined;
    if (previewSurface.hasPointerCapture(id)) previewSurface.releasePointerCapture(id);
    requestPreview();
  }

  previewSurface.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary || previewDrag) return;
    pausePreviewSpin();
    previewSurface.focus({ preventScroll: true });
    previewSurface.setPointerCapture(event.pointerId);
    previewDrag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });

  previewSurface.addEventListener("pointermove", (event) => {
    if (previewDrag?.id !== event.pointerId) return;
    turnPreview((event.clientX - previewDrag.x) * .012, (event.clientY - previewDrag.y) * .009);
    previewDrag.x = event.clientX;
    previewDrag.y = event.clientY;
  });

  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    previewSurface.addEventListener(type, (event) => {
      if (previewDrag?.id === event.pointerId) endPreviewDrag();
    });
  }

  previewSurface.addEventListener("keydown", (event) => {
    const directions = { ArrowLeft: [-.15, 0], ArrowRight: [.15, 0], ArrowUp: [0, -.15], ArrowDown: [0, .15] };
    if (!Object.hasOwn(directions, event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    pausePreviewSpin();
    turnPreview(...directions[event.key]);
  });

  function drawPreview(time) {
    previewFrame = undefined;
    if (panel.hidden || document.hidden) return;
    spaceplane.resize();
    if (!reducedMotion.matches && !previewDrag && previewTime !== undefined) {
      const dt = Math.min(70, time - previewTime) / 1000;
      const blend = -Math.expm1(-dt / previewSpinEase);
      const nextSpeed = previewSpinSpeed + (previewTurnRate - previewSpinSpeed) * blend;
      previewYaw = (previewYaw + (previewSpinSpeed + nextSpeed) * dt / 2) % (2 * Math.PI);
      previewSpinSpeed = nextSpeed;
    }
    previewTime = time;
    const { clientWidth: width, clientHeight: height } = preview;
    const model = preferences.spaceplane;
    const bounds = previewBounds.get(model);
    // Reserve space for the entire rotating hull, independent of its current silhouette.
    const margin = Math.min(width, height) / 2 - 8;
    const fitScale = Math.min(margin / bounds.span, 165);
    const scale = compactSettings.matches ? fitScale : Math.min(width * .23, height * .35, fitScale);
    const yawCosine = Math.cos(previewYaw);
    const yawSine = Math.sin(previewYaw);
    const pitchCosine = Math.cos(previewPitch);
    const pitchSine = Math.sin(previewPitch);
    const project = ([x, hullY, hullZ]) => {
      // Rotate around the center of the hull rather than the changing silhouette.
      const y = hullY - bounds.y;
      const z = hullZ - bounds.z;
      const foreAft = z * yawCosine - x * yawSine;
      const depth = -foreAft * pitchCosine - y * pitchSine;
      const size = scale * previewDistance / (previewDistance + depth);
      return [width / 2 + size * (x * yawCosine + z * yawSine),
        height / 2 + size * (foreAft * pitchSine - y * pitchCosine),
        depth / (previewDistance + depth)];
    };
    if (scale > 0) spaceplane.draw(parkedShip, project, { ...previewFraming, model });
    if (!reducedMotion.matches) requestPreview();
  }

  function requestPreview() {
    if (!panel.hidden && !document.hidden && previewFrame === undefined) {
      previewFrame = requestAnimationFrame(drawPreview);
    }
  }

  new ResizeObserver(requestPreview).observe(preview);
  compactSettings.addEventListener("change", () => {
    if (compactSettings.matches) stopListening();
    requestPreview();
  });
  reducedMotion.addEventListener("change", () => {
    pausePreviewSpin();
    requestPreview();
  });
  document.addEventListener("visibilitychange", () => {
    previewTime = undefined;
    requestPreview();
  });

  return {
    preferences,
    get open() { return !panel.hidden; },
    show(inFlight) {
      closeButton.setAttribute("aria-label", inFlight ? "Resume Flight" : "Close Settings");
      panel.hidden = false;
      panel.scrollTop = 0;
      closeButton.focus({ preventScroll: true });
      requestPreview();
    },
    hide() {
      stopListening();
      status.textContent = "";
      panel.hidden = true;
      endPreviewDrag();
      if (previewFrame !== undefined) cancelAnimationFrame(previewFrame);
      previewFrame = undefined;
      pausePreviewSpin();
    },
  };
}
