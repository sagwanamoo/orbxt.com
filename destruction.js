// Five pulses per second. Each moon has its own entry, even around the same planet.
const pulseInterval = 200;
const travelTime = 140;
const fragmentLimit = 160;
const pulseFont = size => `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
const planetSeconds = [Infinity, 7, 10, 10, 10, 25, 25, 18, 18];

// Each tunnel lives in the rotating body's frame. Screen Y points down.
const defaultBoreRadius = 5 / 32;
const defaultAxes = [[1,0,0], [0,1,0], [0,0,1]];
const boreDot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];

function projectBore(bore, axes) {
  const project = v => [0,1,2].map(i =>
    axes[0][i]*v[0] + axes[1][i]*v[1] + axes[2][i]*v[2]);
  bore.center = project(bore.offset);
  bore.direction = project(bore.axis);
}

function carve(state, x, y, power, widthPercent) {
  const radius = defaultBoreRadius * widthPercent / 100;
  const axes = state.axes;
  const offset = axes.map(a => a[0]*x - a[1]*y);
  const axis = axes.map(a => a[2]);
  // A hit anywhere inside the existing mouth deepens the original cut.
  // Test the actual surface point, so small aim shifts cannot create a fan
  // of overlapping cuts while the body rotates.
  const z = Math.sqrt(Math.max(0, 1 - x*x - y*y));
  let bore = state.bores.find(b => {
    if (b.radius !== radius || b.open || boreDot(b.axis, axis) <= 0) return false;
    const dx = x - b.center[0], dy = -y - b.center[1], dz = z - b.center[2];
    const along = dx*b.direction[0] + dy*b.direction[1] + dz*b.direction[2];
    return along >= 0 && dx*dx + dy*dy + dz*dz - along*along <= b.radius*b.radius;
  });
  if (!bore) {
    bore = { offset, axis, radius, progress: 0, length: Math.max(.01, 2*z), open: false };
    state.bores.push(bore);
    projectBore(bore, axes);
  }
  // The entire cross-section breaks through together, including off-center cuts.
  bore.progress += 2 * (power / 100) / (Math.ceil(.44 * state.resistance) * bore.length);
  bore.open = bore.progress >= 1 - 1e-6;
}

// A ray sees open sky only when both ends of its chord fit inside
// the same excavation. At oblique angles it hits the interior wall.
function removed(x, y, sample, sun) {
  const r2 = x*x + y*y;
  if (r2 > 1) {
    const scale = .99 / Math.sqrt(r2);
    x *= scale;
    y *= scale;
  }
  y = -y;
  const z = Math.sqrt(Math.max(0, 1 - x*x - y*y));
  let deepest = -1, progress = 0;
  for (const bore of this.bores) {
    const c = bore.center, a = bore.direction;
    const dx = x-c[0], dy = y-c[1], dz = z-c[2];
    const along = dx*a[0] + dy*a[1] + dz*a[2];
    const radial = dx*dx + dy*dy + dz*dz - along*along;
    if (radial > bore.radius*bore.radius) continue;
    if (!bore.open && along < 0) continue;
    const exit = along - 2*z*a[2];
    const rear = dx*dx + dy*dy + (dz-2*z)**2 - exit*exit;
    if (bore.open && rear <= bore.radius*bore.radius) return 1;
    progress = Math.max(progress, Math.min(1, bore.progress));
    if (!sample) continue;
    // Intersect the viewing ray with the cylindrical wall, then the
    // excavation floor. Depth is measured along the original bore axis.
    const slope = 1 - a[2]*a[2];
    const dot = dz - along*a[2];
    let travel = 2*z;
    if (slope > 1e-10) {
      travel = Math.min(travel, (dot + Math.sqrt(Math.max(0,
        dot*dot + slope*(bore.radius*bore.radius - radial)))) / slope);
    }
    let wall = true;
    if (!bore.open) {
      const fraction = 1 - 2*bore.progress;
      if (slope <= 1e-10) {
        travel = 2*z*bore.progress;
        wall = false;
      } else {
        // Each parallel column has its own chord length near the limb.
        const atFloor = t => {
          const axial = along - t*a[2];
          const chord = Math.sqrt(Math.max(0, axial*axial + t*(2*z-t)));
          return axial <= fraction*chord;
        };
        if (atFloor(travel)) {
          let lo = 0, hi = travel;
          for (let i = 0; i < 10; i++) {
            const mid = (lo + hi) / 2;
            if (atFloor(mid)) hi = mid;
            else lo = mid;
          }
          travel = hi;
          wall = false;
        }
      }
    }
    if (travel > deepest) {
      deepest = travel;
      sample.radius = Math.sqrt(Math.max(0, 1 - travel*(2*z-travel)));
      sample.wall = wall;
      if (sun) shadeInterior(sample, bore, sun, x, y, z - travel, along - travel*a[2]);
    }
  }
  // Reserve 0 for untouched surface and 1 exclusively for clear sightlines.
  return progress ? 3 - progress : 0;
}

// A sun ray can escape the cylinder only if its exit on the sphere
// lies inside an open mouth. Soften the boundary over a fraction of the rim.
function shadeInterior(sample, bore, sun, x, y, z, axial) {
  const { center: c, direction: a, radius: r } = bore;
  const u = x - c[0] - axial*a[0];
  const v = y - c[1] - axial*a[1];
  const w = z - c[2] - axial*a[2];
  const alongSun = boreDot(a, sun);
  const radialSun = u*sun[0] + v*sun[1] + w*sun[2];
  const facing = sample.wall ? -radialSun/r : alongSun;
  const radial2 = u*u + v*v + w*w;
  const shell = Math.max(0, 1 - sample.radius*sample.radius);
  const end = bore.open ? Math.abs(axial) : axial;
  const depth = Math.max(0, Math.sqrt(shell + axial*axial) - end) / r;
  const edge = Math.min(1, radial2/(r*r));
  const ambient = 1 / (1 + depth*depth);
  sample.shade = .31 + .39*ambient;
  if (!sample.wall) sample.shade *= 1 - .48*edge*edge;
  if (facing <= 0) return;
  const toward = x*sun[0] + y*sun[1] + z*sun[2];
  const t = Math.sqrt(toward*toward + shell) - toward;
  if (!bore.open && axial + t*alongSun <= 0) return;
  const exit2 = radial2 + 2*t*radialSun + t*t*(1 - alongSun*alongSun);
  const exposure = Math.max(0, Math.min(1, (1.10 - exit2/(r*r)) / .26));
  sample.shade += .58 * facing * exposure*exposure*(3 - 2*exposure);
}

export function createDestruction(canvas, preferences = {}) {
  const ink = canvas.getContext("2d");
  const damage = new Map();
  const fragments = [];
  let items = [];
  let erase;
  let width = 0;
  let height = 0;
  let quiet = false;
  let forward;
  let firing = false;
  let queued = false;
  let nextPulse = 0;
  let pulse;
  function setForward([startX, y], shift, direction, project) {
    const target = project(direction);
    forward = { startX, startY: y + shift, direction, project, target };
    return target;
  }
  let frame;

  function setView(visible, w, h, reducedMotion, eraseCells) {
    erase = eraseCells;
    items = visible;
    for (const item of items) {
      const state = damage.get(item.body);
      if (!state) continue;
      state.axes = item.axes ?? defaultAxes;
      for (const bore of state.bores) projectBore(bore, state.axes);
    }
    quiet = reducedMotion;
    width = w;
    height = h;
  }

  function prepareLayer() {
    if (canvas.width !== width || canvas.height !== height) {
      // A single CSS-pixel layer is enough for brief ASCII effects.
      canvas.width = width;
      canvas.height = height;
      ink.font = pulseFont(11);
      ink.textAlign = "center";
      ink.textBaseline = "middle";
    }
  }

  function targetAt(x, y) {
    // Only intersect the forward ray, even for distant moons.
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      if (item.opacity < .32) continue;
      const distance = Math.hypot(x - item.point[0], y - item.point[1]);
      const edge = item.inverted ? item.radius - distance : distance - item.radius;
      if (edge <= 0) {
        const state = damage.get(item.body);
        if (!state || item.inverted || state.removed(
          (x - item.point[0]) / item.radius, (y - item.point[1]) / item.radius
        ) !== 1) return item;
      }
    }
  }

  function scatter(item, time, chips) {
    if (quiet) return;
    const count = chips.length;
    const excess = fragments.length + count - fragmentLimit;
    if (excess > 0) fragments.splice(0, excess);
    for (let i = 0; i < count; i++) {
      const { x, y, glyph, color } = chips[Math.floor(i * chips.length / count)];
      const angle = Math.atan2(y - item.point[1], x - item.point[0]) + (Math.random() - .5) * .7;
      fragments.push({
        cx: x, cy: y, dx: Math.cos(angle), dy: Math.sin(angle), time, glyph, color,
        travel: 32 * (.45 + Math.random()),
        duration: 430 * (.7 + Math.random() * .8),
      });
    }
  }

  function strike(time) {
    const item = targetAt(pulse.x, pulse.y);
    if (!item) return;
    const { body, planet, moon, radius, point } = item;
    if (!item.inverted) {
      const dx = pulse.x - point[0], dy = pulse.y - point[1];
      const distance = Math.hypot(dx, dy);
      const scale = distance > radius ? radius * .99 / distance : 1;
      pulse.x = point[0] + dx * scale;
      pulse.y = point[1] + dy * scale;
    }
    pulse.hit = true;
    if (planet === 0) return;
    let state = damage.get(body);
    if (!state) {
      const seconds = moon >= 0 ? 3 : planetSeconds[planet];
      state = { hits: 0, resistance: seconds * 1000 / pulseInterval };
      state.bores = [];
      state.axes = item.axes ?? defaultAxes;
      state.removed = removed;
      damage.set(body, state);
    }
    if (item.inverted) return;
    const x = (pulse.x - point[0]) / radius;
    const y = (pulse.y - point[1]) / radius;
    // A pulse passing through an open hole removes no more material.
    if (state.removed(x, y) === 1) {
      pulse.hit = false;
      return;
    }
    state.hits++;
    carve(state, x, y, preferences.power ?? 100, pulse.widthPercent);
    scatter(item, time, erase?.(item, state, quiet) ?? []);
  }

  let glow, glowColor;
  function light(x, y, rx, ry, opacity) {
    if (glowColor !== pulse.color) {
      glowColor = pulse.color;
      glow = ink.createRadialGradient(0, 0, 0, 0, 0, 1);
      glow.addColorStop(0, glowColor);
      glow.addColorStop(1, "transparent");
    }
    ink.save();
    ink.translate(x, y);
    ink.scale(rx, ry);
    ink.globalAlpha = opacity;
    ink.fillStyle = glow;
    ink.fillRect(-1, -1, 2, 2);
    ink.restore();
  }

  function paintPulse(age) {
    const { x, y, hit, startX, startY, color, scale } = pulse;
    ink.font = pulse.font;
    ink.globalAlpha = 1;
    ink.fillStyle = color;
    if (quiet) {
      ink.fillText(hit ? "*" : "+", x, y);
      return;
    }
    const dx = x - startX, dy = y - startY;
    const length = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    ink.save();
    ink.translate(startX, startY);
    ink.rotate(angle);
    if (age < 85) {
      const flash = (1 - age / 85) ** 2;
      light(0, 0, 30 * scale, 17 * scale, .65 * flash);
      ink.globalAlpha = flash;
      ink.fillText("*", 0, 0);
    }

    // Project successive moments of the same pulse so the tail stretches
    // near the ship and closes up as the head recedes.
    const t = age / travelTime;
    const depth = 1 / (1 + .85 * Math.min(t, 1));
    const head = length * 1.85 * t * depth;
    const size = scale * depth;
    if (t < 1) light(head, 0, 16 * size, 6 * size, .55);
    const trail = "+===---::...";
    const delay = Math.min(.075, 5.5 * scale / Math.max(1, length));
    ink.scale(depth, depth);
    for (let i = trail.length - 1; i >= 0; i--) {
      const sample = t - i * delay;
      if (sample < 0 || sample > 1 || length < 1) continue;
      const along = length * 1.85 * sample / (1 + .85 * sample);
      ink.globalAlpha = (1 - i / trail.length) ** 1.4 * Math.min(1, (pulseInterval - age) / 60);
      ink.fillStyle = i ? color : "#f2ffff";
      ink.fillText(trail[i], along / depth, 0);
    }
    ink.restore();
    if (hit) {
      const fade = Math.max(0, 1 - (age - travelTime) / (pulseInterval - travelTime));
      light(x, y, 14 * scale, 14 * scale, .45 * fade);
      ink.globalAlpha = fade;
      ink.fillStyle = color;
      ink.fillText("*", x, y);
      const d = scale * (3 + 7 * (1 - fade));
      ink.fillText(".", x - Math.sin(angle) * d, y + Math.cos(angle) * d);
      ink.fillText(".", x + Math.sin(angle) * d, y - Math.cos(angle) * d);
    }
  }

  // Keep pulses and debris independent of the globe renderer and GPU readback.
  function animate(time) {
    frame = undefined;
    prepareLayer();
    ink.clearRect(0, 0, width, height);
    // Keep the launch direction fixed while the camera moves.
    if (pulse && !pulse.arrived) {
      const point = forward.project(pulse.direction);
      if (point) Object.assign(pulse, point);
      else pulse = undefined;
    }
    if (pulse && !pulse.arrived && time >= pulse.start + travelTime) {
      pulse.arrived = true;
      strike(time);
    }
    if ((firing || queued) && forward?.target && time >= nextPulse) {
      // Preserve cadence across frame boundaries without replaying missed shots.
      const start = nextPulse && time - nextPulse < 40 ? nextPulse : time;
      nextPulse = start + pulseInterval;
      queued = false;
      const { startX, startY, direction, target } = forward;
      const widthPercent = preferences.pulseWidth ?? 100;
      // Keep narrow shots legible without increasing the glyph count at large widths.
      const scale = Math.max(.5, widthPercent / 100);
      pulse = { start, widthPercent, scale, font: pulseFont(11 * scale), startX, startY, direction, color: preferences.pulseColor ?? "#67cdff",
        x: target.x, y: target.y };
    }
    if (pulse && time - pulse.start >= pulseInterval) pulse = undefined;
    if (pulse) {
      ink.save();
      paintPulse(time - pulse.start);
      ink.restore();
    }
    if (quiet) fragments.length = 0;
    let live = 0;
    for (const p of fragments) {
      const t = (time - p.time) / p.duration;
      if (t >= 1) continue;
      const distance = p.travel * t * (2 - t);
      ink.globalAlpha = 1 - t * t;
      ink.fillStyle = p.color;
      ink.fillText(p.glyph, p.cx + p.dx * distance, p.cy + p.dy * distance);
      fragments[live++] = p;
    }
    fragments.length = live;
    if (firing || queued || pulse || live) frame = requestAnimationFrame(animate);
    else canvas.hidden = true;
  }

  function fire(active) {
    if (firing === active) return;
    firing = active;
    if (!active) {
      if (!forward?.target) queued = false;
      return;
    }
    queued = true;
    canvas.hidden = false;
    if (!frame) frame = requestAnimationFrame(animate);
  }

  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = pulse = undefined;
    firing = queued = false;
    nextPulse = 0;
    fragments.length = 0;
    if (!canvas.hidden) ink.clearRect(0, 0, width, height);
    canvas.hidden = true;
  }

  return { damage, setView, setForward, fire, stop };
}
