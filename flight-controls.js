export function createFlightControls(container, onInput, onFire, onTurn) {
  const stick = container.querySelector("#flight-stick");
  const aim = document.getElementById("flight-aim");
  const turn = container.querySelector("#flight-turn");

  const fire = container.querySelector("#flight-fire");

  // Lay out the ASCII dial once so its shape is independent of font metrics.
  const rim = document.createElement("span");
  rim.className = "stick-rim";
  rim.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 32; i++) {
    const tick = document.createElement("span");
    const angle = Math.PI * i / 16;
    tick.style.left = (50 + 47 * Math.cos(angle)) + "%";
    tick.style.top = (50 + 47 * Math.sin(angle)) + "%";
    tick.textContent = i % 8 === 0 ? "+" : "·";
    rim.append(tick);
  }
  stick.prepend(rim);
  turn.prepend(rim.cloneNode(true));
  fire.prepend(rim.cloneNode(true));

  function bindStick(stick, send, onPress) {
    let stickPointer, originX, originY, radius;
    const isAim = stick === turn || stick === fire;
    function moveStick(event) {
      if (event.pointerId !== stickPointer) return;
      const x = event.clientX - originX;
      const y = event.clientY - originY;
      const distance = Math.hypot(x, y);
      const scale = radius / Math.max(radius, distance);
      const dx = x * scale, dy = y * scale;
      const visualScale = stick === fire ? .65 : 1;
      stick.style.setProperty("--stick-x", `${dx * visualScale}px`);
      stick.style.setProperty("--stick-y", `${dy * visualScale}px`);

      const deadZone = isAim ? 5 : 3;
      const travel = Math.max(0, (Math.min(distance, radius) - deadZone) / (radius - deadZone));
      const strength = isAim ? travel ** 1.65 : travel;
      // Suppress small cross-axis drift, fading continuously into diagonals.
      const trim = isAim ? .05 : .1;
      const horizontal = Math.sign(dx) * Math.max(0, Math.abs(dx) - trim * Math.abs(dy));
      const vertical = Math.sign(dy) * Math.max(0, Math.abs(dy) - trim * Math.abs(dx));
      const gain = strength / (Math.hypot(horizontal, vertical) || 1);
      send(horizontal * gain || 0, -vertical * gain || 0);
    }

    function centerStick() {
      stickPointer = undefined;
      stick.removeAttribute("data-active");
      stick.style.removeProperty("--stick-x");
      stick.style.removeProperty("--stick-y");
    }

    stick.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || stickPointer !== undefined) return;
      // Give the smaller fire button the same aiming sensitivity as the right stick.
      const { width, height } = (isAim ? turn : stick).getBoundingClientRect();
      radius = Math.min(width, height) * .32;
      if (radius <= 5) return;
      originX = event.clientX;
      originY = event.clientY;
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
  // A stationary fire press leaves steering intact. A fire drag temporarily takes over.
  let turnX = 0, turnY = 0, fireX = 0, fireY = 0;
  function updateAim() {
    if (fireX || fireY) onTurn(fireX, fireY);
    else onTurn(turnX, turnY);
  }
  const resetTurn = bindStick(turn, (x, y) => {
    turnX = x;
    turnY = y;
    updateAim();
  });
  const resetFire = bindStick(fire, (x, y) => {
    fireX = x;
    fireY = y;
    updateAim();
  }, onFire);

  return {
    show(visible) { aim.hidden = container.hidden = !visible; },
    reset() {
      resetMove();
      resetTurn();
      resetFire();
      turnX = turnY = fireX = fireY = 0;
    },
  };
}
