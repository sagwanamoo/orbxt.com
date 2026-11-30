import { bodies, elementsAt, planetPosition, pointOnOrbit, surfaceFrameAt, turn } from "./astronomy.js";
import { planetFrames, satellites, satelliteElements, satelliteSurfaceFrame } from "./satellites.js";
import { createGlobeRenderer, globeDrawRadius, saturnRingRadius } from "./globes.js";
import { createAsciiRenderer, createAsciiSky } from "./ascii.js";

const outerViewRadius = 11.85;
const orbitReference = [0, .387, .723, 1, 1.524, 5.203, 9.537, 19.189, 30.070, 42];
const chartReference = [0, 2.76, 4.23, 5.58, 6.78, 7.75, 8.55, 10.02, 11.62, 12.8];
const relativeRadii = [.075, .015, .024, .028, .018, .070, .051, .045, .045];
const trackInk = ["#ff934b", "#a1a4b5", "#e2c184", "#6eb4fa", "#dd6946", "#e6b482", "#ead690", "#79e0c8", "#7f83ef"];
const sceneOrigin = [0, 0, 0];
const satelliteMaterial = 9;
const north = [0, 0, 1];
const systemEntries = Object.entries(satellites).map(([planet, moons]) => [Number(planet), moons]);
const interpolate = (from, to, part) => from + (to - from) * part;
const orbitKey = (planet, moon) => `${planet}:${moon}`;

function normalize(vector) {
  const length = Math.hypot(...vector) || 1;
  return vector.map((value) => value / length);
}

// Spread the inner orbits while keeping each body's radius continuous and
// applying the same map to both the animated position and its orbit.
function landscapePoint(position) {
  const distance = Math.hypot(...position);
  if (!distance) return position;
  let upper = 1;
  while (upper < orbitReference.length - 1 && distance > orbitReference[upper]) upper++;
  const lower = upper - 1;
  const fraction = (distance - orbitReference[lower]) / (orbitReference[upper] - orbitReference[lower]);
  const displayRadius = interpolate(chartReference[lower], chartReference[upper], fraction);
  return position.map((value) => value * displayRadius / distance);
}

function moonDirection([x, y, z], outerDistance) {
  const distance = Math.hypot(x, y, z);
  return [x / distance, y / distance, z / distance, (distance / outerDistance) ** .48];
}

function sampleOrbit(element, samples, transform) {
  return Array.from({ length: samples }, (_, index) => transform(pointOnOrbit(element, index * turn / samples)));
}

function cameraTransform(yaw, elevation, cosRoll, sinRoll) {
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const cosElevation = Math.cos(elevation);
  const sinElevation = Math.sin(elevation);

  return ([x, y, z]) => {
    const depthInPlane = x * sinYaw + y * cosYaw;
    const right = y * sinYaw - x * cosYaw;
    const up = z * cosElevation - depthInPlane * sinElevation;
    // Roll around the line of sight to fit the chart in a portrait viewport.
    return [
      right * cosRoll - up * sinRoll,
      right * sinRoll + up * cosRoll,
      depthInPlane * cosElevation + z * sinElevation,
    ];
  };
}

function bodyFootprint(type, ringNormal, dx, dy) {
  if (type === 0) return 1.32; // Include the visible solar halo.
  if (type !== 6) return 1;
  if (!ringNormal) return saturnRingRadius;
  const distance = Math.hypot(dx, dy) || 1;
  const alongPole = (ringNormal[0] * dx - ringNormal[1] * dy) / distance;
  return Math.max(1, saturnRingRadius * Math.sqrt(Math.max(0, 1 - alongPole ** 2)));
}

function moonOverlap(moon, occluders, ringNormal) {
  let overlap;
  for (const body of occluders) {
    if (body === moon) continue;
    const dx = moon.point[0] - body.point[0];
    const dy = moon.point[1] - body.point[1];
    const reach = body.radius + moon.radius;
    const distance = Math.hypot(dx, dy);
    if (distance > reach) {
      if (body.type !== 6 || !ringNormal || Math.abs(ringNormal[2]) <= .006) continue;
      if (distance > body.radius * bodyFootprint(6, ringNormal, dx, dy) + moon.radius) continue;
      const ringRadius = Math.hypot(dx, dy, (ringNormal[0] * dx - ringNormal[1] * dy) / ringNormal[2]);
      const margin = moon.radius / Math.abs(ringNormal[2]);
      if (ringRadius - margin > body.radius * saturnRingRadius || ringRadius + margin < body.radius * 1.24) continue;
    }
    if (body.point[2] + body.priority > moon.point[2] + moon.priority) return "behind";
    overlap = "front";
  }
  return overlap;
}

function drawGlobeFallback(context, body, index, [x, y], radius, light, opacity, flatLight) {
  context.save();
  context.globalAlpha = opacity;
  if (index === 6) {
    context.globalAlpha = opacity * interpolate(1, .70, flatLight);
    context.strokeStyle = "#bc9a6fc2";
    context.lineWidth = radius * .18;
    context.beginPath();
    context.ellipse(x, y, radius * 2.06, radius * .56, -.38, 0, turn);
    context.stroke();
    context.globalAlpha = opacity;
  }
  let fill = body.color;
  if (index === 0) {
    fill = context.createRadialGradient(x - radius * .15, y - radius * .15, 0, x, y, radius);
    fill.addColorStop(0, "#ffeabc");
    fill.addColorStop(1, "#ff8a33");
    context.shadowBlur = radius * 1.1;
    context.shadowColor = "#ef833f";
  } else {
    const [lightX, lightY, depth] = light;
    const moon = index === satelliteMaterial;
    const tint = (amount) => `rgb(${body.rgb.map(channel => Math.round(255 * channel * amount)).join(", ")})`;
    const dark = tint(interpolate(.24, moon ? .66 : .62, flatLight));
    const bright = flatLight ? tint(interpolate(1, moon ? .82 : .75, flatLight)) : body.color;
    const span = Math.hypot(lightX, lightY);
    if (span < .001) {
      fill = depth > 0 ? bright : dark;
    } else {
      const dx = lightX * radius / span;
      const dy = -lightY * radius / span;
      const terminator = (1 - depth) / 2;
      const feather = interpolate(.055, .24, flatLight);
      fill = context.createLinearGradient(x - dx, y - dy, x + dx, y + dy);
      fill.addColorStop(Math.max(0, terminator - feather), dark);
      fill.addColorStop(Math.min(1, terminator + feather), bright);
    }
  }
  context.fillStyle = fill;
  context.beginPath();
  context.arc(x, y, radius, 0, turn);
  context.fill();
  context.restore();
}

export function createScene(viewport, assetsReady) {
  const ascii = createAsciiRenderer(viewport.querySelector("#ascii"));
  const sky = createAsciiSky(viewport.querySelector("#stars"));
  const orbits = document.createElement("canvas");
  const world = document.createElement("canvas");
  const fallback = document.createElement("canvas");
  const ink = orbits.getContext("2d", { willReadFrequently: true });
  let globeRenderer;
  let fallbackInk;

  let width = 0;
  let height = 0;
  let rasterX = 1;
  let rasterY = 1;
  let sampleBuffer;
  let shortSide = 0;
  let baseline = 0;
  let bodyScale = 1;
  let portrait = 0;
  let cosRoll = 1;
  let sinRoll = 0;
  let orbitDay = NaN;
  let planetPaths = [];
  const moonPaths = new Map();
  let visibleBodies = [];
  let chartBodies = new Map();
  let chartMoonSystem;
  const orbitHighlights = new Map();
  let lastHighlightFrame;

  function resizeFallback() {
    fallback.width = orbits.width;
    fallback.height = orbits.height;
    fallbackInk.setTransform(rasterX, 0, 0, rasterY, 0, 0);
  }

  function useFallback() {
    globeRenderer?.dispose();
    globeRenderer = undefined;
    if (fallbackInk) return;
    fallbackInk = fallback.getContext("2d", { willReadFrequently: true });
    resizeFallback();
  }

  function startGlobeRenderer() {
    try {
      globeRenderer = createGlobeRenderer(world, assetsReady);
      if (globeRenderer) return;
    } catch (error) {
      console.warn("Globe renderer unavailable:", error);
    }
    useFallback();
  }

  world.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    useFallback();
    assetsReady();
  });
  world.addEventListener("webglcontextrestored", () => {
    startGlobeRenderer();
    assetsReady();
  });
  startGlobeRenderer();

  function resize() {
    width = viewport.clientWidth;
    height = viewport.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    shortSide = Math.min(width, height);
    portrait = width < 620 ? Math.max(0, Math.min(1, (height / Math.max(1, width) - 1.25) / .48)) : 0;
    const roll = portrait * Math.PI * .46;
    cosRoll = Math.cos(roll);
    sinRoll = Math.sin(roll);
    const chartWidth = outerViewRadius * Math.hypot(cosRoll, .76 * sinRoll);
    const chartHeight = outerViewRadius * Math.hypot(.72 * cosRoll, sinRoll);
    baseline = Math.min(width * .44 / chartWidth, height * .42 / chartHeight);
    bodyScale = Math.max(.66, Math.min(1.18, width / 970, height / 620));
    const samples = ascii.resize(width, height, dpr);
    sky.resize(width, height, dpr);
    rasterX = samples.sampleWidth / Math.max(1, width);
    rasterY = samples.sampleHeight / Math.max(1, height);
    sampleBuffer = samples.pixels;
    for (const canvas of [orbits, world]) {
      canvas.width = samples.sampleWidth;
      canvas.height = samples.sampleHeight;
    }
    ink.setTransform(rasterX, 0, 0, rasterY, 0, 0);
    if (fallbackInk) resizeFallback();
  }

  function rotationInput(dx, dy) {
    return [dx * cosRoll - dy * sinRoll, dx * sinRoll + dy * cosRoll];
  }

  function easeOrbitHighlight(hover, time, reducedMotion) {
    const active = hover && orbitKey(hover.planet, hover.moon);
    const elapsed = Math.min(34, Math.max(0, time - (lastHighlightFrame ?? time)));
    const blend = reducedMotion ? 1 : 1 - Math.exp(-elapsed / 80);
    let moving = false;
    if (active && !orbitHighlights.has(active)) orbitHighlights.set(active, 0);
    for (const [key, strength] of orbitHighlights) {
      const target = key === active ? 1 : 0;
      const next = interpolate(strength, target, blend);
      if (Math.abs(next - target) < .012) {
        if (target) orbitHighlights.set(key, 1);
        else orbitHighlights.delete(key);
      } else {
        orbitHighlights.set(key, next);
        moving = true;
      }
    }
    lastHighlightFrame = time;
    return moving;
  }

  function basePlanetRadius(planet) {
    const compact = width < 620 ? .73 : 1;
    return Math.max(bodies[planet].size * bodyScale, relativeRadii[planet] * shortSide * compact);
  }

  function nominalFocusZoom(planet) {
    const detailRadius = shortSide * (planet === 0 ? .146 : planet === 6 ? .112 : .132);
    return Math.max(1.35, detailRadius / basePlanetRadius(planet));
  }

  function trace(path, project, opacity, clipToViewport) {
    ink.globalAlpha = opacity;
    ink.beginPath();
    if (clipToViewport) {
      const bounds = [width + 8, height + 8];
      const clipPoint = (start, end, part) => bounds.map((limit, axis) =>
        Math.min(limit, Math.max(-8, interpolate(start[axis], end[axis], part))));
      let start = project(path.at(-1));
      let connected = false;
      for (const point of path) {
        const end = project(point);
        let first = 0;
        let last = 1;
        for (const [axis, limit] of bounds.entries()) {
          const value = start[axis];
          const delta = end[axis] - value;
          if (delta === 0) {
            if (value < -8 || value > limit) first = Infinity;
            continue;
          }
          const near = (-8 - value) / delta;
          const far = (limit - value) / delta;
          first = Math.max(first, Math.min(near, far));
          last = Math.min(last, Math.max(near, far));
        }
        if (first <= last) {
          if (!connected || first > 0) {
            ink.moveTo(...clipPoint(start, end, first));
          }
          ink.lineTo(...clipPoint(start, end, last));
        }
        connected = first <= last && last === 1;
        start = end;
      }
    } else {
      path.forEach((point, index) => {
        const [x, y] = project(point);
        if (index === 0) ink.moveTo(x, y);
        else ink.lineTo(x, y);
      });
      ink.closePath();
    }
    ink.stroke();
  }

  function layoutMoons(planet, moons, day, parent) {
    const elements = moons.map((moon) => satelliteElements(moon, day));
    const furthest = Math.max(...elements.map(({ a, e }) => a * (1 + e)));
    const direction = (position) => moonDirection(position, furthest);
    if (!moonPaths.has(planet)) {
      moonPaths.set(planet, elements.map((element) => sampleOrbit(element, 96, direction)));
    }

    const clearance = basePlanetRadius(planet) * (planet === 6 ? saturnRingRadius : 1.22);
    const margin = (clearance + 2) / baseline;
    const spread = Math.min(24, shortSide * .047) / baseline;

    function place([x, y, z, fraction]) {
      const radius = margin + spread * fraction;
      return [parent[0] + x * radius, parent[1] + y * radius, parent[2] + z * radius];
    }

    return moons.map((body, moon) => {
      const fraction = Math.sqrt(body.radius / 2631.2);
      const offset = planetPosition(elements[moon]);
      return {
        body,
        moon,
        position: place(direction(offset)),
        frame: satelliteSurfaceFrame(offset, elements[moon]),
        size: 1.15 + (shortSide < 520 ? 1.05 : 1.45) * fraction,
        place,
        path: moonPaths.get(planet)[moon],
      };
    });
  }

  function draw(day, camera, time, reducedMotion) {
    if (width < 1 || height < 1) return;
    ink.clearRect(0, 0, width, height);
    if (globeRenderer?.isLost()) useFallback();
    if (globeRenderer) globeRenderer.clear();
    else fallbackInk.clearRect(0, 0, width, height);

    const elements = bodies.slice(1).map((body) => elementsAt(body, day));
    const positions = [sceneOrigin, ...elements.map(planetPosition)];
    const displayPositions = positions.map(landscapePoint);
    const view = cameraTransform(camera.yaw, camera.elevation, cosRoll, sinRoll);
    sky.draw(view, camera);
    const { focus, viewScale, panX, panY, zoom } = camera;
    const magnification = zoom * viewScale;
    if (!Number.isFinite(magnification * Math.max(width, height) * 32)) return;
    const clipTracks = magnification > 32;
    const focusWeights = new Map(focus.map(({ planet, moon, weight }) => [orbitKey(planet, moon), weight]));
    const families = new Map();
    let moonProgress = 0;
    for (const { planet, moon, weight } of focus) {
      if (planet < 0) continue;
      families.set(planet, (families.get(planet) ?? 0) + weight);
      if (moon >= 0) moonProgress += weight;
    }
    const focusFor = (planet, moon) => focusWeights.get(orbitKey(planet, moon)) ?? 0;
    const familyFocus = (planet) => families.get(planet) ?? 0;
    const progress = 1 - focusFor(-1, -1);
    const moonContext = Math.max(0, 1 - moonProgress);
    const distantMoons = (1 - progress) ** 1.45 * moonContext;
    const solarVisibility = .56 + .44 * moonContext ** 1.65;
    const moonVisibility = (planet) => interpolate(distantMoons, 1, familyFocus(planet));

    const calendarDay = Math.floor(day);
    if (calendarDay !== orbitDay) {
      orbitDay = calendarDay;
      planetPaths = elements.map((element) => sampleOrbit(element, 256, landscapePoint));
      moonPaths.clear();
    }

    const cameraDistance = outerViewRadius * 4.6;
    function chartPoint(coordinate) {
      const [x, y, depth] = view(coordinate);
      const scale = baseline * cameraDistance / (cameraDistance - depth);
      return [x * scale, -y * scale, depth];
    }

    const systems = new Map();
    chartBodies = new Map(displayPositions.map((position, planet) => [
      orbitKey(planet, -1), { point: chartPoint(position), size: basePlanetRadius(planet) },
    ]));
    chartMoonSystem = (planet, moons) => {
      const layout = layoutMoons(planet, moons, day, displayPositions[planet]);
      for (const entry of layout) {
        chartBodies.set(orbitKey(planet, entry.moon), { point: chartPoint(entry.position), size: entry.size });
      }
      return layout;
    };
    for (const [planet, moons] of systemEntries) {
      if (familyFocus(planet) === 0 && moonVisibility(planet) <= .003) continue;
      systems.set(planet, chartMoonSystem(planet, moons));
    }
    let aimX = 0;
    let aimY = 0;
    for (const { planet, moon, weight } of focus) {
      if (planet < 0 || weight === 0) continue;
      const [x, y] = chartBodies.get(orbitKey(planet, moon)).point;
      aimX += x * weight;
      aimY += y * weight;
    }

    // Every disk and orbit shares the same lens and camera center.
    function projectPoint([x, y, depth]) {
      return [
        width / 2 + panX + (x - aimX) * magnification,
        height / 2 + panY + (y - aimY) * magnification,
        depth,
      ];
    }
    const projectOrbit = (position) => projectPoint(chartPoint(position));

    const ringNormal = normalize(view(planetFrames[6][2]));
    const ringForFit = globeRenderer ? ringNormal : undefined;
    const highlightMoving = easeOrbitHighlight(camera.hover, time, reducedMotion);
    const hoverFor = (planet, moonIndex) => orbitHighlights.get(orbitKey(planet, moonIndex)) ?? 0;
    const hoverStrength = Math.min(1, [...orbitHighlights.values()].reduce((sum, strength) => sum + strength, 0)
      - hoverFor(0, -1));

    function emphasis(planet, moonIndex) {
      return interpolate(hoverFor(planet, moonIndex), 1, focusFor(planet, moonIndex) * .23);
    }

    // Give the orbit enough coverage to survive sampling into a character cell.
    ink.lineWidth = 3;
    const dashLength = width < 620 ? 3.9 : 8;
    const dashGap = width < 620 ? 9.8 : 16;
    ink.setLineDash([dashLength, dashGap]);
    const highlightedOrbits = [];
    const trackFade = interpolate(1, .43, hoverStrength);
    function drawOrbit(planet, moonIndex, path, projectOrbit, color, opacity) {
      const strength = emphasis(planet, moonIndex);
      const hover = hoverFor(planet, moonIndex);
      const brightness = interpolate(opacity * trackFade, .84 + .16 * hover, strength);
      if (strength > 0) {
        highlightedOrbits.push({ path, project: projectOrbit, color, brightness, strength, hover });
      } else {
        ink.strokeStyle = color;
        trace(path, projectOrbit, brightness, clipTracks);
      }
    }

    const orbitOpacity = solarVisibility * interpolate(.41 + .06 * portrait,
      interpolate(.23, .17, familyFocus(6)), progress);
    for (const [index, path] of planetPaths.entries()) {
      const planet = index + 1;
      drawOrbit(planet, -1, path, projectOrbit, trackInk[planet], orbitOpacity);
    }

    const sunlight = positions.map((position) => normalize(view(position.map((part) => -part))));
    // Keep the rest of the solar system behind the family being inspected.
    const backgroundDepth = -progress * cameraDistance;
    const items = [];
    for (const [type, body] of bodies.entries()) {
      const focus = familyFocus(type);
      const opacity = interpolate(solarVisibility * interpolate(1, .63, progress),
        interpolate(1, .94, moonProgress), focus);
      if (opacity <= .003) continue;
      const { point, size } = chartBodies.get(orbitKey(type, -1));
      items.push({
        body, type, planet: type, moon: -1, opacity, point: projectPoint(point), radius: size * magnification,
        priority: backgroundDepth * (1 - focus),
        light: sunlight[type], axis: planetFrames[type]?.[2] ?? north,
      });
    }

    for (const [planet, layout] of systems) {
      const focus = familyFocus(planet);
      const familyVisibility = moonVisibility(planet);
      if (familyVisibility <= .003) continue;
      for (const entry of layout) {
        const weight = focusFor(planet, entry.moon);
        const visibility = familyVisibility * (1 - .12 * (moonProgress - weight));
        const orbitDetail = interpolate(planet === 6 ? .29 : .43, .48, moonProgress);
        const lineOpacity = visibility * interpolate(.22, orbitDetail, focus);
        const projectMoonOrbit = (direction) => projectOrbit(entry.place(direction));
        drawOrbit(planet, entry.moon, entry.path, projectMoonOrbit, "#91cbd9", lineOpacity);
        const { point, size } = chartBodies.get(orbitKey(planet, entry.moon));
        items.push({
          body: entry.body, type: satelliteMaterial, planet, moon: entry.moon,
          opacity: visibility * interpolate(.92, 1, focus),
          point: projectPoint(point), radius: size * magnification,
          priority: backgroundDepth * (1 - focus) + weight * cameraDistance,
          light: sunlight[planet], axis: north, frame: entry.frame,
        });
      }
    }
    highlightedOrbits.sort((first, second) => first.hover - second.hover || first.strength - second.strength);
    for (const { path, project: projectOrbit, color, brightness, strength, hover } of highlightedOrbits) {
      ink.strokeStyle = color;
      ink.lineWidth = 3 + strength + 2 * hover;
      ink.setLineDash([dashLength * (1 + hover), dashGap * (1 - .66 * hover)]);
      trace(path, projectOrbit, brightness, clipTracks);
      if (hover > 0) {
        ink.strokeStyle = "#eef6ff";
        ink.globalAlpha = .34 * hover;
        ink.lineWidth *= .63;
        ink.stroke();
      }
    }
    ink.globalAlpha = 1;
    ink.setLineDash([]);

    const occluders = items.filter((item) => item.opacity >= .30
      && (item.moon < 0 || focusFor(item.planet, item.moon) > .25));
    items.sort((first, second) => first.point[2] + first.priority - second.point[2] - second.priority);
    const dimensions = [width, height, Math.sqrt(rasterX * rasterY)];
    visibleBodies = [];
    for (const item of items) {
      const { body, type, planet, moon: moonIndex, opacity, point, radius, light, axis } = item;
      const padding = radius * globeDrawRadius;
      if (point[0] + padding < 0 || point[0] - padding > width || point[1] + padding < 0 || point[1] - padding > height) continue;
      const flatLight = focusFor(planet, moonIndex);
      if (opacity > .32) {
        const contour = moonIndex >= 0 && moonOverlap(item, occluders, ringForFit);
        if (contour) ascii.putMoonContour(point, radius, contour === "behind", light, flatLight);
        visibleBodies.push({ planet, moon: moonIndex, point, radius, contour });
      }
      ascii.putBody(point, radius, type, opacity, light, flatLight);
      const guideStrength = hoverFor(planet, moonIndex) * (1 - flatLight);
      if (guideStrength > 0) {
        ascii.putBodyGuide(point, radius * bodyFootprint(type, ringForFit, 1, 0), type, guideStrength);
      }
      if (globeRenderer) {
        const frame = item.frame ?? surfaceFrameAt(type, day);
        globeRenderer.setSurfaceFrame(frame.map(view));
        globeRenderer.draw(body, type, point, radius, dimensions, light, ringNormal, normalize(view(axis)), opacity, flatLight);
      } else {
        drawGlobeFallback(fallbackInk, body, type, point, radius, light, opacity, flatLight);
      }
    }

    const trackPixels = ink.getImageData(0, 0, orbits.width, orbits.height).data;
    const globePixels = globeRenderer
      ? globeRenderer.readPixels(sampleBuffer)
      : fallbackInk.getImageData(0, 0, fallback.width, fallback.height).data;
    ascii.paint(trackPixels, globePixels, Boolean(globeRenderer));
    return highlightMoving;
  }

  function hitBody(x, y, touch) {
    let moonHit;
    let moonDistance = Infinity;
    for (const { point, planet, moon, radius, contour } of visibleBodies) {
      if (!contour) continue;
      const distance = Math.hypot(x - point[0], y - point[1]);
      if (distance <= Math.max(radius, touch ? 10 : 7) && distance <= moonDistance) {
        moonHit = { planet, moon };
        moonDistance = distance;
      }
    }
    if (moonHit) return moonHit;

    let nearest;
    let nearestDistance = Infinity;
    for (let index = visibleBodies.length - 1; index >= 0; index--) {
      const { point, planet, moon, radius } = visibleBodies[index];
      const distance = Math.hypot(x - point[0], y - point[1]);
      if (distance <= radius) return { planet, moon };
      const reach = moon >= 0 ? (touch ? 15 : 8) : (touch ? 19 : 11);
      if (distance <= Math.max(radius + 4, reach) && distance < nearestDistance) {
        nearest = { planet, moon };
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  function focusZoom(planet, moon, camera, keepZoom) {
    const moons = satellites[planet];
    if (moon >= 0) globeRenderer?.prepareSurface(moons[moon].name);
    if (keepZoom) return camera.zoom;

    const nominal = nominalFocusZoom(planet);
    if (moon < 0) return Math.max(nominal, camera.viewScale * 1.08);
    const key = orbitKey(planet, moon);
    if (!chartBodies.has(key)) chartMoonSystem?.(planet, moons);
    const selected = chartBodies.get(key);
    if (!selected) return nominal;
    const { point: [x, y], size } = selected;
    const fit = ({ point: [otherX, otherY] }, padding) => Math.min(
      width * .45 / Math.max(1, Math.abs(otherX - x) + padding),
      height * .44 / Math.max(1, Math.abs(otherY - y) + padding),
    );
    const parent = chartBodies.get(orbitKey(planet, -1));
    let contextZoom = fit(parent, -parent.size * .40);
    if (moons.length > 1) {
      // Leave a nearby moon within reach for the next click. The parent can
      // sit at the edge when fitting both would make the moons too small.
      let companionZoom = 0;
      for (let index = 0; index < moons.length; index++) {
        if (index === moon) continue;
        const companion = chartBodies.get(orbitKey(planet, index));
        companionZoom = Math.max(companionZoom, fit(companion, companion.size));
      }
      contextZoom = Math.min(companionZoom, Math.max(contextZoom, nominal * 1.6));
    }
    return Math.min(shortSide * .105 / size, contextZoom);
  }

  return { resize, draw, hitBody, focusZoom, rotationInput };
}
