import { interiorGlyph } from "../ascii.js";
import assert from "node:assert/strict";
import test from "node:test";
import { createDestruction } from "../destruction.js";

function body(planet, moon = -1) {
  return { body: { color: "#ddd" }, point: [400, 192], planet, moon, radius: 90, opacity: 1 };
}

function simulate(t, items, quiet = false, preferences = {}) {
  let next, time = 0, glyphs = 0;
  const context = { save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, fillRect() {}, createRadialGradient: () => ({ addColorStop() {} }), clearRect() { glyphs = 0; }, fillText() { glyphs++; } };
  const canvas = { getContext: () => context, hidden: true };
  globalThis.requestAnimationFrame = callback => {
    assert.equal(next, undefined, "only one animation loop");
    next = callback;
    return 1;
  };
  globalThis.cancelAnimationFrame = () => { next = undefined; };
  t.after(() => {
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  const game = createDestruction(canvas, preferences);
  game.setView(items, 800, 600, quiet);
  const aim = point => game.setForward([400, 300], 0, point, direction => direction);
  aim({ x: 400, y: 192 });
  function advance(ms) {
    const end = time + ms;
    while (time < end) {
      time += 20;
      const callback = next;
      next = undefined;
      callback?.(time);
      assert.ok(glyphs <= 160 + 21, "bounded particle and pulse count");
    }
  }
  return { game: { ...game, aim }, advance, canvas, context, idle: () => !next };
}

test("sustained fire through an open hole leaves the remaining body intact", t => {
  for (const item of [body(3, 0), body(3), body(5), body(6)]) {
    const { game, advance, canvas, idle } = simulate(t, [item]);
    game.fire(true);
    advance(30000);
    const state = game.damage.get(item.body);
    assert.equal(state.removed(0, 0), 1);
    assert.equal(state.removed(.8, 0), 0);
    const before = structuredClone(state.bores);
    advance(30000);
    assert.deepEqual(state.bores, before);
    game.aim({ x: 472, y: 192 });
    advance(400);
    assert.ok(state.removed(.8, 0));
    game.fire(false);
    advance(1000);
    assert.ok(idle() && canvas.hidden);
  }
});

test("a short tap hits only the visible moon and damage survives a pause", t => {
  const far = body(5, 1), near = body(5, 2);
  const { game, advance, idle } = simulate(t, [far, near]);
  game.fire(true);
  game.fire(false);
  advance(400);
  assert.equal(game.damage.get(near.body).hits, 1);
  assert.ok(!game.damage.has(far.body));
  game.stop();
  assert.ok(idle());
  game.setView([far], 800, 600, false);
  game.fire(true);
  advance(400);
  game.stop();
  assert.equal(game.damage.get(far.body).hits, 2);
  assert.equal(game.damage.get(near.body).hits, 1);
});

test("misses and hits on the Sun leave the system intact", t => {
  const { game, advance } = simulate(t, [body(3), body(0)]);
  game.fire(true);
  advance(1000);
  game.aim({ x: 20, y: 20 });
  advance(1000);
  game.stop();
  assert.equal(game.damage.size, 0);
});

test("reduced motion preserves damage without lingering debris", t => {
  const { game, advance, idle } = simulate(t, [body(3, 0)], true);
  game.fire(true);
  advance(3000);
  game.fire(false);
  advance(100);
  assert.ok(idle());
  assert.equal(game.damage.size, 1);
});

test("fixed aim changes depth without widening the footprint", t => {
  const item = body(3);
  const { game, advance } = simulate(t, [item]);
  game.aim({ x: 355, y: 192 });
  game.fire(true);
  advance(200);
  const state = game.damage.get(item.body);
  assert.ok(state.removed(-.5, 0));
  assert.ok(!state.removed(-.25, 0));
  assert.ok(!state.removed(.5, 0));
  const footprint = () => Array.from({length: 101}, (_, i) => !!state.removed(i / 50 - 1, 0));
  const first = footprint();
  advance(5000);
  assert.equal(state.removed(-.5, 0), 1);
  assert.deepEqual(footprint(), first);
  assert.equal(state.removed(-.25, 0), 0);
  assert.ok(!state.removed(.5, 0));
  game.aim({ x: 445, y: 192 });
  advance(200);
  game.stop();
  assert.ok(state.removed(.5, 0));
  assert.ok(state.removed(-.5, 0));
  assert.ok(!state.removed(0, 0));
});

test("a focused crater deepens before opening and retains its walls", t => {
  const item = body(3);
  const { game, advance } = simulate(t, [item]);
  game.fire(true);
  advance(1000);
  const state = game.damage.get(item.body);
  const shallow = state.removed(0, 0);
  advance(1800);
  assert.ok(state.removed(0, 0) > 1 && state.removed(0, 0) < shallow);
  game.aim({ x: 460, y: 192 });
  advance(2000);
  assert.ok(state.removed(0, 0) > 1);
  game.aim({ x: 400, y: 192 });
  advance(2200);
  assert.equal(state.removed(0, 0), 1);
  assert.equal(state.removed(.25, 0), 0);
  game.stop();
});

test("each pulse stops at the first solid surface behind aligned holes", t => {
  const front = body(3, 0), middle = body(4, 0), back = body(5);
  const { game, advance } = simulate(t, [back, middle, front]);
  game.fire(true);
  advance(1400);
  const first = game.damage.get(front.body);
  assert.equal(first.removed(0, 0), 1);
  assert.equal(game.damage.size, 1);
  advance(200);
  assert.equal(game.damage.get(middle.body).hits, 1);
  assert.ok(!game.damage.has(back.body));
  advance(1400);
  assert.equal(game.damage.get(back.body).hits, 1);
  assert.equal(first.hits, 7);
  game.aim({ x: 450, y: 192 });
  advance(200);
  assert.equal(first.hits, 8);
  assert.equal(game.damage.get(back.body).hits, 1);
  game.stop();
});

test("a clear hole does not divert pulses to a nearby moon", t => {
  const front = body(3, 0), side = body(4, 0);
  side.point[0] += side.radius + 4;
  const { game, advance } = simulate(t, [side, front]);
  game.fire(true);
  advance(4000);
  assert.ok(!game.damage.has(side.body));
  game.stop();
});

test("a bore rotates with its body, and only a completed tunnel has a rear opening", t => {
  const item = body(3);
  const { game, advance } = simulate(t, [item]);
  function rotate(angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    item.axes = [[c,0,-s], [0,1,0], [s,0,c]];
    game.setView([item], 800, 600, false);
  }
  game.fire(true);
  advance(1200);
  const state = game.damage.get(item.body);
  rotate(Math.PI / 4);
  assert.equal(state.removed(0, 0), 0);
  assert.ok(state.removed(Math.SQRT1_2, 0) > 1);
  rotate(Math.PI);
  assert.equal(state.removed(0, 0), 0);
  rotate(0);
  advance(4000);
  game.stop();
  assert.equal(state.removed(0, 0), 1);
  rotate(Math.PI / 4);
  assert.equal(state.removed(0, 0), 0);
  assert.ok(state.removed(Math.SQRT1_2, 0) > 1);
  rotate(Math.PI);
  assert.equal(state.removed(0, 0), 1);
});

test("off-center shots within the entrance open the full original width at once", t => {
  const item = body(3);
  const { game, advance } = simulate(t, [item]);
  game.aim({ x: 445, y: 192 });
  game.fire(true);
  advance(200);
  const state = game.damage.get(item.body);
  const samples = () => [.33, .35, .5, .65, .67].map(x => state.removed(x, 0));
  for (let i = 1; i < 20; i++) {
    const [left, inner, center, outer, right] = samples();
    assert.equal(left, 0);
    assert.equal(right, 0);
    assert.ok(center > 1);
    assert.equal(inner, center);
    assert.equal(outer, center);
    game.aim({ x: 445 + (i % 2 ? 7 : -7), y: 192 });
    advance(200);
  }
  assert.equal(state.bores.length, 1);
  assert.deepEqual(samples(), [0, 1, 1, 1, 0]);
  game.stop();
});

test("pulse width and power are independent and old openings retain their size", t => {
  const item = body(3);
  const preferences = { power: 100, pulseWidth: 50 };
  const { game, advance } = simulate(t, [item], false, preferences);
  game.aim({ x: 355, y: 192 });
  game.fire(true);
  advance(4400);
  const state = game.damage.get(item.body);
  assert.equal(state.removed(-.5, 0), 1);
  assert.equal(state.removed(-.35, 0), 0);
  preferences.pulseWidth = 200;
  game.aim({ x: 445, y: 192 });
  advance(200);
  const progress = state.bores[1].progress;
  assert.ok(Math.abs(state.bores[0].progress / 20 - progress) < 1e-6);
  preferences.power = 200;
  advance(200);
  assert.ok(Math.abs(state.bores[1].progress - 3 * progress) < 1e-6);
  advance(2000);
  game.stop();
  assert.equal(state.removed(.65, 0), 1);
  assert.equal(state.removed(-.35, 0), 0);
});

test("pulse width scales launch, trail and impact without increasing glyph count", t => {
  const preferences = { pulseWidth: 100 };
  const { game, advance, context } = simulate(t, [body(3)], false, preferences);
  const draws = [];
  context.fillText = glyph => draws.push([glyph, context.font]);
  game.fire(true);
  advance(200);
  const normal = draws.splice(0);
  preferences.pulseWidth = 300;
  advance(200);
  assert.ok(draws.length <= normal.length);
  for (const glyph of ["*", "+", "="]) assert.ok(draws.some(d => d[0] === glyph));
  assert.ok(normal.every(d => d[1].includes("11px")));
  assert.ok(draws.every(d => d[1].includes("33px")));
  game.stop();
});

test("launch light fades and the pulse shrinks with distance", t => {
  const { game, advance, context } = simulate(t, []);
  const sizes = [], lights = [];
  context.scale = (x, y) => { if (x === y) sizes.push(x); };
  context.fillRect = () => lights.push(context.globalAlpha);
  game.fire(true);
  advance(60);
  assert.ok(sizes[0] > sizes[1] && sizes[1] > sizes[2]);
  assert.ok(lights[0] > lights[2] && lights[2] > lights[4]);
  game.stop();
});

test("successive pulses launch from the same translated nose", t => {
  const { game, advance, context } = simulate(t, []);
  const starts = [];
  context.translate = (x, y) => { if (y === 340) starts.push(x); };
  game.setForward([388, 300], 40, [0, 1, 0], () => ({ x: 400, y: 192 }));
  game.fire(true);
  advance(420);
  assert.ok(starts.length >= 3);
  assert.ok(starts.every(x => x === 388));
  game.stop();
});

test("turning after launch preserves the original world direction", t => {
  const item = body(3);
  const { game, advance } = simulate(t, [item]);
  const first = [0, 1, 0];
  game.setForward([400, 300], 0, first, () => ({ x: 600, y: 192 }));
  game.fire(true);
  advance(40);
  game.setForward([400, 300], 0, [1, 0, 0], d => ({ x: d === first ? 400 : 600, y: 192 }));
  advance(140);
  assert.equal(game.damage.get(item.body).hits, 1);
  game.stop();
});

test("Earth samples both sides of the core and off-axis paths miss it", t => {
  const earth = body(3);
  const { game, advance } = simulate(t, [earth], false, { pulseWidth: 300 });
  game.fire(true);
  advance(200);
  const state = game.damage.get(earth.body);
  const sample = {};
  for (let i = 1; i < 22; i++) {
    assert.ok(state.removed(0, 0, sample) > 1);
    assert.ok(Math.abs(sample.radius - Math.abs(1 - i / 11)) < 1e-6);
    assert.equal(sample.wall, false);
    state.removed(.4, 0, sample);
    assert.ok(sample.radius >= .4 - 1e-6);
    advance(200);
  }
  assert.equal(state.removed(0, 0, sample), 1);
  game.stop();
  const c = Math.SQRT1_2;
  earth.axes = [[c,0,-c],[0,1,0],[c,0,c]];
  game.setView([earth], 800, 600, false);
  assert.ok(state.removed(c, 0, sample) > 1);
  assert.equal(sample.wall, true);
  assert.ok(sample.radius < 1 && sample.radius > .46);
});

test("Earth layer glyphs distinguish solid floors from open space", () => {
  const at = (item, radius) => interiorGlyph(item, { radius, edge: 0, wall: false }, 0, 0);
  const earth = body(3);
  const layers = [0, .3, .7, .95, .999].map(r => at(earth, r));
  assert.equal(new Set(layers).size, 5);
  assert.ok(layers.every(code => code % 32768 > 0));
  for (let i = 1; i <= 8; i++) assert.notEqual(at(body(i), 0), at(body(i), 1));
  const moon = body(3, 0);
  moon.body.name = "Moon";
  assert.notEqual(at(moon, .3), at(earth, .3));
});

test("the rim casts a directional shadow without hiding the far opening", t => {
  const item = body(3);
  const { game, advance } = simulate(t, [item]);
  game.fire(true);
  advance(200);
  const state = game.damage.get(item.body);
  const sample = {};
  const shade = (x, sunX) => {
    state.removed(x, 0, sample, [sunX, 0, Math.sqrt(1 - sunX*sunX)]);
    return sample.shade;
  };
  assert.ok(shade(.12, .6) < shade(-.12, .6));
  assert.ok(shade(.12, -.6) > shade(-.12, -.6));
  advance(4200);
  game.stop();
  assert.equal(state.removed(0, 0, sample, [.6, 0, .8]), 1);
  const c = Math.SQRT1_2;
  item.axes = [[c,0,-c],[0,1,0],[c,0,c]];
  game.setView([item], 800, 600, false);
  assert.ok(shade(c, 0) > shade(c, .6));
  assert.equal(sample.wall, true);
});
