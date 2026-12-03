export function createFlightControls(container, onInput, onAltitudeTap) {
  const stick = container.querySelector("#flight-stick");
  const altitudeButtons = [...container.querySelectorAll("[data-altitude]")];
  const altitudePointers = new Map();
  let stickPointer;
  let stickAxis;
  let steering = 0;
  let thrust = 0;

  function updateInput() {
    const pressed = new Set(altitudePointers.values());
    let vertical = 0;
    for (const button of altitudeButtons) {
      const active = pressed.has(button);
      button.toggleAttribute("data-active", active);
      if (active) vertical += Number(button.dataset.altitude);
    }
    onInput(steering, thrust, vertical);
  }

  function moveStick(event) {
    if (event.pointerId !== stickPointer) return;
    const { left, top, width, height } = stick.getBoundingClientRect();
    const radius = Math.min(width, height) * .32;
    if (!radius) return;
    const x = (event.clientX - left - width / 2) / radius;
    const y = (event.clientY - top - height / 2) / radius;
    const reach = Math.hypot(x, y);
    if (reach <= .12) stickAxis = undefined;
    if (reach > .18 && (!stickAxis || stickAxis === "diagonal")) {
      const dominance = stickAxis === "diagonal" ? 1.55 : 1.25;
      if (Math.abs(x) > Math.abs(y) * dominance) stickAxis = "horizontal";
      else if (Math.abs(y) > Math.abs(x) * dominance) stickAxis = "vertical";
      else stickAxis = "diagonal";
    }
    // A gesture started on one axis keeps it until the stick returns to neutral.
    const axisX = stickAxis && stickAxis !== "vertical" ? x : 0;
    const axisY = stickAxis && stickAxis !== "horizontal" ? y : 0;
    const distance = Math.hypot(axisX, axisY);
    const travel = Math.min(1, distance);
    const directionX = axisX / (distance || 1);
    const directionY = axisY / (distance || 1);
    const strength = Math.min(1, Math.max(0, (travel - .12) / .80)) ** 1.35;
    stick.style.setProperty("--stick-x", `${directionX * travel * radius}px`);
    stick.style.setProperty("--stick-y", `${directionY * travel * radius}px`);
    steering = directionX * strength;
    thrust = -directionY * strength;
    updateInput();
  }

  function centerStick() {
    stickPointer = undefined;
    stickAxis = undefined;
    steering = 0;
    thrust = 0;
    stick.style.removeProperty("--stick-x");
    stick.style.removeProperty("--stick-y");
  }

  stick.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || stickPointer !== undefined) return;
    event.preventDefault();
    stick.setPointerCapture(event.pointerId);
    stickPointer = event.pointerId;
    moveStick(event);
  });
  stick.addEventListener("pointermove", moveStick);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    stick.addEventListener(type, (event) => {
      if (event.pointerId !== stickPointer) return;
      centerStick();
      updateInput();
    });
    container.addEventListener(type, (event) => {
      if (altitudePointers.delete(event.pointerId)) updateInput();
    });
  }

  for (const button of altitudeButtons) {
    button.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      altitudePointers.set(event.pointerId, button);
      updateInput();
    });
    button.addEventListener("click", (event) => {
      if (event.detail === 0) onAltitudeTap(Number(button.dataset.altitude));
    });
  }

  function release(element, pointer) {
    if (pointer !== undefined && element.hasPointerCapture(pointer)) element.releasePointerCapture(pointer);
  }

  return {
    show(visible) { container.hidden = !visible; },
    reset() {
      const pointer = stickPointer;
      const altitude = [...altitudePointers];
      centerStick();
      altitudePointers.clear();
      release(stick, pointer);
      for (const [id, button] of altitude) release(button, id);
      for (const button of altitudeButtons) button.removeAttribute("data-active");
    },
  };
}
