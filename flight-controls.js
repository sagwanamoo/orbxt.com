export function createFlightControls(container, onInput, onFire) {
  const stick = container.querySelector("#flight-stick");
  const fire = container.querySelector("#flight-fire");
  const aim = document.getElementById("flight-aim");
  let stickPointer;
  let firePointer;

  fire.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || firePointer !== undefined) return;
    event.preventDefault();
    firePointer = event.pointerId;
    fire.setPointerCapture(firePointer);
    onFire(true);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    fire.addEventListener(type, (event) => {
      if (event.pointerId !== firePointer) return;
      firePointer = undefined;
      onFire(false);
    });
  }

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
    onInput(directionX * strength, -directionY * strength);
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
    show(visible) { aim.hidden = container.hidden = !visible; },
    reset() {
      if (firePointer !== undefined && fire.hasPointerCapture(firePointer)) fire.releasePointerCapture(firePointer);
      firePointer = undefined;
      const pointer = stickPointer;
      centerStick();
      if (pointer !== undefined && stick.hasPointerCapture(pointer)) stick.releasePointerCapture(pointer);
    },
  };
}
