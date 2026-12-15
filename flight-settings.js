import { createSpaceplane, spaceplaneModels } from "./spaceplane.js";

const flightSettingDefaults = [
  ["forward", "Forward", "KeyW", "ArrowUp"],
  ["reverse", "Reverse", "KeyS", "ArrowDown"],
  ["left", "Turn left", "KeyA", "ArrowLeft"],
  ["right", "Turn right", "KeyD", "ArrowRight"],
  ["fire", "Fire", "Space", "KeyF"],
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
  const palette = {
    Blue: "#67cdff", Mint: "#68ffb5", Gold: "#ffcc55", Red: "#ff605e", Violet: "#be8aff", White: "#ffffff",
  };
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
  const preferences = { speed: 100, power: 100, pulseWidth: 100, pulseColor: palette.Blue, actionKeys: new Map(), spaceplane: spaceplaneModels[0] };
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
    if (Object.values(palette).includes(saved?.pulseColor)) preferences.pulseColor = saved.pulseColor;
    for (const key of ["speed", "power", "pulseWidth"]) {
      const value = saved?.[key];
      if (Number.isInteger(value) && value >= 25 && value <= 300 && value % 25 === 0) preferences[key] = value;
    }
    // Retain existing movement bindings, including a custom use of Space.
    if (Array.isArray(saved?.keys) && saved.keys.length === keys.length - 2) {
      const free = ["Space", "KeyF", ..."QEXZCVBN".split("").map(letter => "Key" + letter)]
        .filter(code => !saved.keys.includes(code));
      saved.keys.push(...free.slice(0, 2));
    }
    if (Array.isArray(saved?.keys) && saved.keys.length === keys.length
      && new Set(saved.keys).size === keys.length && saved.keys.every(isFlightKey)) {
      keys = saved.keys;
    }
  } catch {
    // Settings still work for the current session when storage is unavailable.
  }

  function bindRange(id, key) {
    const input = panel.querySelector("#" + id);
    const label = panel.querySelector("#" + id + "-label");
    const output = panel.querySelector("#" + id + "-value");
    const scale = panel.querySelector("#" + id + "-scale");
    const buttons = input.closest(".settings-speed-controls").querySelectorAll("button");
    setSettingsArt(label, label.textContent, true);
    const min = Number(input.min), max = Number(input.max);
    for (let value = min; value <= max; value += Number(input.step)) scale.append(document.createElement("span"));
    function render() {
      const percent = input.value + "%";
      setSettingsArt(output, percent);
      input.setAttribute("aria-valuetext", percent);
      const progress = (input.valueAsNumber - min) / (max - min);
      scale.parentElement.style.setProperty("--speed-position", 100 * progress + "%");
      buttons[0].disabled = progress === 0;
      buttons[1].disabled = progress === 1;
    }
    function apply() {
      preferences[key] = input.valueAsNumber;
      render();
      save();
    }
    input.value = preferences[key];
    input.addEventListener("input", apply);
    for (const button of buttons) {
      button.addEventListener("click", () => {
        input.stepUp(Number(button.dataset.speedStep));
        apply();
      });
    }
    render();
  }

  function updateKeys() {
    preferences.actionKeys.clear();
    for (const [index, { action, label, button }] of bindings.entries()) {
      const code = keys[index];
      const [symbol, keyName = symbol] = flightKeyNames[code]
        ?? [code.replace(/^(Key|Digit)/, "").replace(/^Numpad/, "Num ")];
      const active = listening === index;
      preferences.actionKeys.set(code, action);
      setSettingsArt(button, active ? "?" : symbol.replace(/^Num /, "N"));
      button.setAttribute("aria-label", `${label}, ${index % 2 ? "alternate key" : "primary key"}, ${keyName}`);
      button.setAttribute("aria-pressed", String(active));
    }
  }

  function save() {
    try {
      localStorage.setItem(flightSettingsStorage, JSON.stringify({
        speed: preferences.speed, power: preferences.power, pulseWidth: preferences.pulseWidth,
        pulseColor: preferences.pulseColor, keys, spaceplane: preferences.spaceplane.id,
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

  bindRange("flight-speed", "speed");
  bindRange("pulse-power", "power");
  bindRange("pulse-width", "pulseWidth");
  setSettingsArt(panel.querySelector("#pulse-label"), "Color", true);
  function applyPulseColor(color) {
    preferences.pulseColor = color;
    const style = document.documentElement.style;
    style.setProperty("--pulse-color", color);
  }
  applyPulseColor(preferences.pulseColor);
  const colors = panel.querySelector("#pulse-colors");
  for (const [name, color] of Object.entries(palette)) {
    const button = document.createElement("button");
    button.type = "button";
    button.title = name;
    button.setAttribute("aria-label", name);
    button.setAttribute("aria-pressed", String(preferences.pulseColor === color));
    button.style.color = color;
    const orb = document.createElement("span");
    orb.setAttribute("aria-hidden", "true");
    orb.textContent = " .:::. \n.:+*+:.\n:+#@#+:\n.:+*+:.\n ':::' ";
    button.append(orb);
    button.addEventListener("click", () => {
      applyPulseColor(color);
      for (const option of colors.children) option.setAttribute("aria-pressed", String(option === button));
      save();
    });
    colors.append(button);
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
