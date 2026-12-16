export function createFlightControls(container, onInput, onFire, onTurn) {
  const stick = container.querySelector("#flight-stick");
  const aim = document.getElementById("flight-aim");
  const turn = container.querySelector("#flight-turn");
  // Lay out the ASCII dial once so its shape is independent of font metrics.
  const rim = document.createElement("span");
  rim.className = "stick-rim";
  rim.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 48; i++) {
    const tick = document.createElement("span");
    const angle = Math.PI * i / 24;
    tick.style.left = (50 + 47 * Math.cos(angle)) + "%";
    tick.style.top = (50 + 47 * Math.sin(angle)) + "%";
    tick.textContent = i % 12 === 0 ? "+" : i % 3 === 0 ? ":" : "·";
    rim.append(tick);
  }
  stick.prepend(rim);
  turn.prepend(rim.cloneNode(true));

  function bindStick(stick, send, onPress) {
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
      send(directionX * strength, -directionY * strength);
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
      onPress?.(true);
    });
    stick.addEventListener("pointermove", moveStick);
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      stick.addEventListener(type, (event) => {
        if (event.pointerId !== stickPointer) return;
        centerStick();
        send(0, 0);
        onPress?.(false);
      });
    }

    return () => {
      const pointer = stickPointer;
      centerStick();
      if (pointer !== undefined && stick.hasPointerCapture(pointer)) stick.releasePointerCapture(pointer);
    };
  }

  const resetMove = bindStick(stick, onInput);
  const resetTurn = bindStick(turn, onTurn, onFire);

  return {
    show(visible) { aim.hidden = container.hidden = !visible; },
    reset() {
      resetMove();
      resetTurn();
    },
  };
}
