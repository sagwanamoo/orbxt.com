export function createFlightControls(container, onInput) {
  const stick = container.querySelector("#flight-stick");
  let stickPointer;

  function moveStick(event) {
    if (event.pointerId !== stickPointer) return;
    const { left, top, width, height } = stick.getBoundingClientRect();
    const radius = Math.min(width, height) * .32;
    if (!radius) return;
    const x = (event.clientX - left - width / 2) / radius;
    const y = (event.clientY - top - height / 2) / radius;
    const distance = Math.hypot(x, y);
    const travel = Math.min(1, distance);
    const directionX = x / (distance || 1);
    const directionY = y / (distance || 1);
    const strength = Math.min(1, Math.max(0, (travel - .12) / .80)) ** 1.35;
    stick.style.setProperty("--stick-x", `${directionX * travel * radius}px`);
    stick.style.setProperty("--stick-y", `${directionY * travel * radius}px`);
    // Ease toward neutral around the diagonal where steering and thrust meet.
    const verticalBias = Math.abs(directionY) - Math.abs(directionX);
    const blend = Math.min(1, Math.abs(verticalBias) / .40);
    const input = strength * blend ** 2 * (3 - 2 * blend);
    onInput(verticalBias < 0 ? directionX * input : 0, verticalBias > 0 ? -directionY * input : 0);
  }

  function centerStick() {
    stickPointer = undefined;
    stick.removeAttribute("data-active");
    stick.style.removeProperty("--stick-x");
    stick.style.removeProperty("--stick-y");
  }

  stick.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || stickPointer !== undefined) return;
    event.preventDefault();
    stick.setPointerCapture(event.pointerId);
    stickPointer = event.pointerId;
    stick.setAttribute("data-active", "");
    moveStick(event);
  });
  stick.addEventListener("pointermove", moveStick);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    stick.addEventListener(type, (event) => {
      if (event.pointerId !== stickPointer) return;
      centerStick();
      onInput(0, 0);
    });
  }

  return {
    show(visible) { container.hidden = !visible; },
    reset() {
      const pointer = stickPointer;
      centerStick();
      if (pointer !== undefined && stick.hasPointerCapture(pointer)) stick.releasePointerCapture(pointer);
    },
  };
}
