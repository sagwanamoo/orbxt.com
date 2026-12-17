import assert from "node:assert/strict";
import test from "node:test";
import { createFlightControls } from "../flight-controls.js";

function setup(t) {
  class Pad extends EventTarget {
    style = { setProperty() {}, removeProperty() {} };
    append() {}
    prepend() {}
    cloneNode() { return new Pad(); }
    setAttribute() {}
    removeAttribute() {}
    setPointerCapture() {}
    getBoundingClientRect() { return { width: 100, height: 100, left: 0, top: 0 }; }
    input(type, clientX, clientY, pointerId = 1) {
      this.dispatchEvent(Object.assign(new Event(type), { clientX, clientY, pointerId, button: 0 }));
    }
  }
  const move = new Pad(), fire = new Pad(), turn = new Pad(), state = { fire: false };
  globalThis.document = { createElement: () => new Pad(), getElementById: () => new Pad() };
  t.after(() => { delete globalThis.document; });
  createFlightControls({ querySelector: id => ({ "#flight-stick": move, "#flight-fire": fire, "#flight-turn": turn })[id] },
    (x, y) => state.move = [x, y], down => state.fire = down, (x, y) => state.aim = [x, y]);
  return { move, fire, turn, state };
}

test("off-center press fires without turning and ignores thumb jitter", t => {
  const { fire, state } = setup(t);
  fire.input("pointerdown", 76, 36);
  assert.equal(state.fire, true);
  assert.deepEqual(state.aim, [0, 0]);
  fire.input("pointermove", 79, 39);
  assert.deepEqual(state.aim, [0, 0]);
  fire.input("pointermove", 92, 36);
  assert.ok(state.aim[0] > 0 && state.aim[0] < .3);
  fire.input("pointercancel");
  assert.equal(state.fire, false);
  assert.deepEqual(state.aim, [0, 0]);
});

test("sticks operate independently and release without drift", t => {
  const { move, fire, state } = setup(t);
  move.input("pointerdown", 40, 60);
  assert.deepEqual(state.move, [0, 0]);
  move.input("pointermove", 90, 63);
  assert.deepEqual(state.move, [1, 0]);
  fire.input("pointerdown", 44, 55, 2);
  fire.input("pointermove", 12, 23, 2);
  assert.ok(Math.abs(Math.hypot(...state.aim) - 1) < 1e-6);
  move.input("pointermove", 40, 61);
  assert.deepEqual(state.move, [0, 0]);
  move.input("pointerup");
  assert.equal(state.fire, true);
  fire.input("pointerup", 12, 23, 2);
  assert.equal(state.fire, false);
  assert.deepEqual(state.aim, [0, 0]);
});

test("steering alone never fires and resumes after a fire drag", t => {
  const { turn, fire, state } = setup(t);
  turn.input("pointerdown", 50, 50);
  turn.input("pointermove", 85, 50);
  assert.equal(state.fire, false);
  assert.deepEqual(state.aim, [1, 0]);
  fire.input("pointerdown", 50, 50, 2);
  assert.equal(state.fire, true);
  assert.deepEqual(state.aim, [1, 0]);
  fire.input("pointermove", 50, 10, 2);
  assert.deepEqual(state.aim, [0, 1]);
  fire.input("pointerup", 50, 10, 2);
  assert.equal(state.fire, false);
  assert.deepEqual(state.aim, [1, 0]);
  turn.input("pointerup");
  assert.deepEqual(state.aim, [0, 0]);
});
