import { bodies, elementsAt, planetPosition, pointOnOrbit, surfaceFrameAt, turn } from "./astronomy.js";
import { planetFrames, satellites, satelliteElements, satelliteSurfaceFrame } from "./satellites.js";
import { createGlobeRenderer, globeDrawRadius, saturnRingRadius } from "./globes.js";
import { asciiGrid, createAsciiRenderer, createAsciiSky, flightProjectionDepth } from "./ascii.js";

const outerViewRadius = 11.85;
const flightGlobeScale = .72;
const flightFocalDistance = 22;
const flightChartScale = .68;
const flightSightDistance = 11;
const flightNearPlane = .0165;
const orbitReference = [0, .387, .723, 1, 1.524, 5.203, 9.537, 19.189, 30.070];
const chartReference = [0, 2.76, 4.23, 5.58, 6.78, 7.75, 8.55, 10.02, 11.62];
const chartOrbitScales = chartReference.map((radius, planet) => radius / (orbitReference[planet] || 1));
const relativeRadii = [.075, .015, .024, .028, .018, .070, .051, .045, .045];
const trackInk = ["#ff934b", "#a1a4b5", "#e2c184", "#6eb4fa", "#dd6946", "#e6b482", "#ead690", "#79e0c8", "#7f83ef"];
const sceneOrigin = [0, 0, 0];
const satelliteMaterial = 9;
const north = [0, 0, 1];
const systemEntries = Object.entries(satellites).map(([planet, moons]) => [Number(planet), moons]);
const interpolate = (from, to, part) => from + (to - from) * part;
const orbitKey = (planet, moon) => `${planet}:${moon}`;

function flightCameraPoint(coordinate, origin, transform) {
  return transform(coordinate.map((part, axis) => part - origin[axis]));
}

function flightForward(depth, perspective) {
  // Move the effective camera toward the ship as the departure view ends.
  return interpolate(flightSightDistance, -depth, perspective);
}

function flightDivisor(x, y, forward, perspective) {
  return flightProjectionDepth(x * perspective, y * perspective, forward, perspective) / flightSightDistance;
}

function globeLimbDenominator(forward, limbSine) {
  return forward + Math.sqrt(1 - limbSine ** 2);
}

function openingLensCorrection([, , depth, , distance], radius, openingDistance, zoom, progress) {
  if (depth >= 0 || distance <= radius) return 1;
  const limb = radius / distance;
  const firstLimb = Math.min(1, radius / openingDistance);
  const apparentRadius = limb / globeLimbDenominator(-depth / distance, limb);
  const firstRadius = firstLimb / globeLimbDenominator(1, firstLimb);
  // Start the pullback on the first animated frame, ahead of the chase camera.
  const targetSize = firstRadius * (1 - .32 * progress + .055 * Math.expm1(-18 * progress));
  const ratio = zoom * apparentRadius / targetSize;
  // Ease out of the correction once the flyby lens pulls back on its own.
  const shoulder = .065;
  const release = Math.max(0, 1 - ratio);
  if (release >= shoulder) return 1;
  const blend = 1 - release / shoulder;
  return (1 - release + shoulder * blend ** 2 * (1 - blend)) / ratio;
}

function normalize(vector) {
  const length = Math.hypot(...vector) || 1;
  return vector.map((value) => value / length);
}

// Space the orbits using one scale per ellipse, shared by its path and body.
function landscapePoint(position, planet) {
  return position.map((value) => value * chartOrbitScales[planet]);
}

function sampleOrbit(element, samples, scale = 1) {
  const sample = (index) => pointOnOrbit(element, index * turn / samples).map((part) => part * scale);
  return { points: Array.from({ length: samples }, (_, index) => sample(index)), sample };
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

function distantMoonVisibility(planet, { point: [x, y], radius }, disks, glyphPadding) {
  // Small moons round to a character cell, which can make them look like
  // surface marks when another planet passes beneath them on screen.
  const markerWeight = Math.min(1, Math.max(0, (2 - radius / glyphPadding) / .75));
  if (!markerWeight) return 1;
  let visibility = 1;
  for (const disk of disks) {
    if (disk.planet === planet) continue;
    const distance = Math.hypot(x - disk.point[0], y - disk.point[1]);
    const clearance = (distance - disk.radius) * (disk.inverted ? -1 : 1) - radius;
    const fade = Math.max(0, Math.min(1, clearance / glyphPadding));
    visibility = Math.min(visibility, fade * fade * (3 - 2 * fade));
  }
  return interpolate(1, visibility, markerWeight);
}

function separateFlightMoon(globe, planet, disks, glyphPadding, width, height) {
  const { point, radius } = globe;
  const weight = Math.max(0, Math.min(1, 3 - radius / glyphPadding));
  if (!weight || globe.inverted) return globe;

  const [x, y, depth] = point;
  const gap = radius + 2 * glyphPadding;
  if (x < gap || x > width - gap || y < gap || y > height - gap) return globe;
  const parent = disks.find((disk) => disk.planet === planet);
  const limit = Math.min(width, height) * .15;
  let nextX = x;
  let nextY = y;

  function clearDisk({ point: [cx, cy], radius: diskRadius }) {
    const offsetX = nextX - cx;
    const offsetY = nextY - cy;
    const reach = diskRadius + gap;
    const inside = reach ** 2 - offsetX ** 2 - offsetY ** 2;
    if (inside <= 0) return;
    // Keep the projected bearing so pushing past one disk does not flip
    // which side of the next disk the moon is drawn on.
    const dx = x - cx;
    const dy = y - cy;
    const distance = Math.hypot(dx, dy);
    const ux = distance ? dx / distance : 0;
    const uy = distance ? dy / distance : -1;
    const along = offsetX * ux + offsetY * uy;
    const shift = Math.sqrt(along ** 2 + inside) - along;
    nextX += ux * shift;
    nextY += uy * shift;
  }

  // A shift away from one disk can reach another disk. Resolve in a stable
  // order so the markers follow the same edges as the camera moves.
  for (let pass = 0; pass < 6; pass++) {
    const lastX = nextX;
    const lastY = nextY;
    if (parent) clearDisk(parent);
    for (const disk of disks) if (disk !== parent) clearDisk(disk);
    const dx = nextX - x;
    const dy = nextY - y;
    const scale = Math.min(1, limit / (Math.hypot(dx, dy) || 1));
    nextX = Math.max(gap, Math.min(width - gap, x + dx * scale));
    nextY = Math.max(gap, Math.min(height - gap, y + dy * scale));
    if (Math.hypot(nextX - lastX, nextY - lastY) < .01) break;
  }
  if (nextX === x && nextY === y) return globe;
  return { ...globe, point: [interpolate(x, nextX, weight), interpolate(y, nextY, weight), depth] };
}

function drawGlobeFallback(context, body, index, [x, y], radius, light, opacity, flatLight, inverted, [width, height]) {
  context.save();
  context.globalAlpha = opacity;
  if (index === 6 && !inverted) {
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
    context.shadowBlur = inverted ? 0 : Math.min(radius * 1.1, Math.min(width, height) * .25);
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
  if (inverted) {
    context.rect(0, 0, width, height);
    context.moveTo(x + radius, y);
  }
  context.arc(x, y, radius, 0, turn);
  context.fill(inverted ? "evenodd" : "nonzero");
  context.restore();
}

export function createScene(viewport, starsCanvas, assetsReady) {
  const chartCanvas = viewport.querySelector("#ascii");
  const ascii = createAsciiRenderer(chartCanvas);
  const sky = createAsciiSky(starsCanvas);
  const orbits = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
  const world = document.createElement("canvas");
  const fallback = document.createElement("canvas");
  let ink;
  let globeRenderer;
  let fallbackInk;

  let width = 0;
  let height = 0;
  let renderWidth = 0;
  let renderHeight = 0;
  let skyWidth = 0;
  let skyHeight = 0;
  let pixelRatio = 0;
  let rasterX = 1;
  let rasterY = 1;
  let glyphPadding;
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
  let fixedFrame;
  let flightView;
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

  function resize() {
    const nextWidth = viewport.clientWidth;
    const nextHeight = viewport.clientHeight;
    const nextRenderWidth = chartCanvas.clientWidth;
    const nextRenderHeight = chartCanvas.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    skyWidth = starsCanvas.clientWidth;
    skyHeight = starsCanvas.clientHeight;
    const skyResized = sky.resize(skyWidth, skyHeight, dpr);
    if (width === nextWidth && height === nextHeight && renderWidth === nextRenderWidth
      && renderHeight === nextRenderHeight && pixelRatio === dpr) return skyResized;
    width = nextWidth;
    height = nextHeight;
    renderWidth = nextRenderWidth;
    renderHeight = nextRenderHeight;
    pixelRatio = dpr;
    fixedFrame = undefined;
    flightView = undefined;
    shortSide = Math.min(width, height);
    portrait = width < 620 ? Math.max(0, Math.min(1, (height / Math.max(1, width) - 1.25) / .48)) : 0;
    const roll = portrait * Math.PI * .46;
    cosRoll = Math.cos(roll);
    sinRoll = Math.sin(roll);
    const chartWidth = outerViewRadius * Math.hypot(cosRoll, .76 * sinRoll);
    const chartHeight = outerViewRadius * Math.hypot(.72 * cosRoll, sinRoll);
    baseline = Math.min(width * .44 / chartWidth, height * .42 / chartHeight);
    bodyScale = Math.max(.66, Math.min(1.18, width / 970, height / 620));
    // Keep the camera framed in the chart area while drawing past its edge.
    const samples = ascii.resize(renderWidth, renderHeight, dpr);
    const { cellWidth, cellHeight } = asciiGrid(renderWidth, renderHeight);
    glyphPadding = Math.hypot(cellWidth, cellHeight) / 2;
    rasterX = samples.sampleWidth / Math.max(1, renderWidth);
    rasterY = samples.sampleHeight / Math.max(1, renderHeight);
    sampleBuffer = samples.pixels;
    for (const canvas of [orbits, world]) {
      canvas.width = samples.sampleWidth;
      canvas.height = samples.sampleHeight;
    }
    ink ??= orbits.getContext("2d", { willReadFrequently: true });
    ink.setTransform(rasterX, 0, 0, rasterY, 0, 0);
    if (!globeRenderer && !fallbackInk) startGlobeRenderer();
    else if (fallbackInk) resizeFallback();
    return true;
  }

  function cameraRoll(rollFactor) {
    return portrait * Math.PI * .46 * rollFactor;
  }

  function rotationInput(dx, dy, rollFactor = 1) {
    const roll = cameraRoll(rollFactor);
    const cosine = Math.cos(roll);
    const sine = Math.sin(roll);
    return [dx * cosine - dy * sine, dx * sine + dy * cosine];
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

  function flightPlanetRadius(planet) {
    return basePlanetRadius(planet) * flightGlobeScale / (Math.max(1, baseline) * flightChartScale);
  }

  function nominalFocusZoom(planet) {
    const detailRadius = shortSide * (planet === 0 ? .146 : planet === 6 ? .112 : .132);
    return Math.max(1.35, detailRadius / basePlanetRadius(planet));
  }

  function trace({ points, sample }, project, opacity, clipToViewport, projectFlightTrack, wideFlight) {
    ink.globalAlpha = opacity;
    ink.beginPath();
    if (clipToViewport) {
      const bounds = [renderWidth + 8, renderHeight + 8];
      const clipPoint = (start, end, part) => bounds.map((limit, axis) =>
        Math.min(limit, Math.max(-8, interpolate(start[axis], end[axis], part))));
      const atNearPlane = (a, b) => {
        const part = (flightNearPlane - a[2]) / (b[2] - a[2]);
        return [interpolate(a[0], b[0], part), interpolate(a[1], b[1], part), flightNearPlane];
      };
      const nearCamera = ([x, y, forward]) => Math.abs(forward) < 1 && Math.abs(x) < 1 && Math.abs(y) < 1;
      let connected = false;
      function traceSegment(start, end) {
        const clipForward = projectFlightTrack && !wideFlight;
        const endsBehind = clipForward && end[2] < flightNearPlane;
        if (clipForward) {
          if (start[2] < flightNearPlane && endsBehind) {
            connected = false;
            return;
          }
          if (start[2] < flightNearPlane) start = atNearPlane(start, end);
          if (endsBehind) end = atNearPlane(end, start);
        }
        if (projectFlightTrack) {
          start = projectFlightTrack(start);
          end = projectFlightTrack(end);
          if (!start || !end) {
            connected = false;
            return;
          }
        }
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
        connected = first <= last && last === 1 && !endsBehind;
      }
      let previous = project(points.at(-1));
      for (const [index, point] of points.entries()) {
        const end = project(point);
        if (projectFlightTrack && (nearCamera(previous) || nearCamera(end))) {
          // Nearby sections need extra samples of the ellipse before projection.
          for (let step = 1; step < 8; step++) {
            const next = project(sample(index - 1 + step / 8));
            traceSegment(previous, next);
            previous = next;
          }
        }
        traceSegment(previous, end);
        previous = end;
      }
    } else {
      points.forEach((point, index) => {
        const [x, y] = project(point);
        if (index === 0) ink.moveTo(x, y);
        else ink.lineTo(x, y);
      });
      ink.closePath();
    }
    ink.stroke();
  }

  function layoutMoons(planet, moons, day, parent, flight) {
    const elements = moons.map((moon) => satelliteElements(moon, day));
    const furthest = Math.max(...elements.map(({ a, e }) => a * (1 + e)));
    if (!moonPaths.has(planet)) {
      moonPaths.set(planet, elements.map((element) => sampleOrbit(element, 96)));
    }

    const clearance = basePlanetRadius(planet) * (planet === 6 ? saturnRingRadius : 1.22);
    const margin = (clearance + 2) / baseline + (flight ? .30 : 0);
    const spread = Math.min(24, shortSide * .047) / baseline * (flight ? 2.4 : 1);

    return moons.map((body, moon) => {
      const fraction = Math.sqrt(body.radius / 2631.2);
      const element = elements[moon];
      const offset = planetPosition(element);
      const scale = (margin + spread * (element.a / furthest) ** .48) / element.a;
      const place = (position) => position.map((part, axis) => parent[axis] + part * scale);
      return {
        body,
        moon,
        position: place(offset),
        frame: satelliteSurfaceFrame(offset, element),
        size: 1.15 + (shortSide < 520 ? 1.05 : 1.45) * fraction,
        place,
        path: moonPaths.get(planet)[moon],
      };
    });
  }

  function draw(day, camera, time, reducedMotion, showOrbits = false) {
    if (width < 1 || height < 1) return;
    if (showOrbits) ink.clearRect(0, 0, renderWidth, renderHeight);
    if (globeRenderer?.isLost()) useFallback();
    if (globeRenderer) globeRenderer.clear(Boolean(camera.flightPosition));
    else fallbackInk.clearRect(0, 0, renderWidth, renderHeight);

    const elements = bodies.slice(1).map((body) => elementsAt(body, day));
    const positions = [sceneOrigin, ...elements.map(planetPosition)];
    const displayPositions = [sceneOrigin, ...positions.slice(1).map((position, index) => landscapePoint(position, index + 1))];
    const flightOrigin = camera.flightPosition;
    const pilotView = camera.pilotView ?? 0;
    const closeup = camera.closeup ?? 0;
    const flightProjection = Boolean(flightOrigin);
    const approach = (distance, near, far) => {
      const amount = Math.min(1, Math.max(0, (far - distance) / (far - near)));
      return Math.max(pilotView, closeup) * amount ** 2 * (3 - 2 * amount);
    };
    const follow = camera.follow ?? 1;
    const projectionOrigin = camera.launchCameraPosition ?? flightOrigin;
    const roll = cameraRoll(camera.rollFactor ?? 1);
    const worldElevation = interpolate(camera.elevation, camera.aimElevation ?? camera.elevation, pilotView ** 2);
    const view = cameraTransform(camera.yaw, worldElevation, Math.cos(roll), Math.sin(roll));
    const { focus, viewScale, panX, panY, zoom } = camera;
    let magnification = zoom * viewScale;
    if (!Number.isFinite(magnification * Math.max(renderWidth, renderHeight) * 32)) return;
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
      planetPaths = elements.map((element, index) => sampleOrbit(element, 256, chartOrbitScales[index + 1]));
      moonPaths.clear();
    }

    const systems = new Map();
    for (const [planet, moons] of systemEntries) {
      if (familyFocus(planet) === 0 && moonVisibility(planet) <= .003) continue;
      systems.set(planet, layoutMoons(planet, moons, day, displayPositions[planet], Boolean(flightOrigin)));
    }
    const chartScale = baseline * flightChartScale;
    const moonRadius = (size) => size / chartScale;

    const cameraDistance = outerViewRadius * 4.6;
    function flightChartPoint(coordinate, origin, transform, perspective = 0) {
      const [x, y, depth] = flightCameraPoint(coordinate, origin, transform);
      const distance = Math.hypot(x, y, depth);
      const forward = flightForward(depth, perspective);
      const divisor = forward < flightNearPlane ? 0 : flightDivisor(x, y, forward, perspective);
      // Rotation changes where a globe is seen. Distance controls its angular size.
      const angularScale = flightSightDistance / Math.max(distance, flightNearPlane);
      const apparent = interpolate(flightFocalDistance / (flightFocalDistance + distance), angularScale, perspective);
      return [x * chartScale, -y * chartScale, depth, apparent, distance, divisor];
    }

    function chartPoint(coordinate) {
      // Keep the same world projection from the close-up through the handoff.
      if (flightProjection) return flightChartPoint(coordinate, projectionOrigin, view, 1);
      const [x, y, depth] = view(coordinate);
      const scale = baseline * cameraDistance / (cameraDistance - depth);
      return [x * scale, -y * scale, depth];
    }

    chartBodies = new Map(displayPositions.map((position, planet) => [
      orbitKey(planet, -1), { point: chartPoint(position), size: basePlanetRadius(planet) },
    ]));
    function chartMoonLayout(planet, layout) {
      for (const entry of layout) {
        chartBodies.set(orbitKey(planet, entry.moon), { point: chartPoint(entry.position), size: entry.size });
      }
    }
    chartMoonSystem = (planet, moons) =>
      chartMoonLayout(planet, layoutMoons(planet, moons, day, displayPositions[planet], Boolean(flightOrigin)));
    for (const [planet, layout] of systems) chartMoonLayout(planet, layout);
    let aimX = 0;
    let aimY = 0;
    for (const { planet, moon, weight } of focus) {
      if (planet < 0 || weight === 0) continue;
      const [x, y] = chartBodies.get(orbitKey(planet, moon)).point;
      aimX += x * weight;
      aimY += y * weight;
    }
    if (flightOrigin) {
      const plan = camera.lensPlan;
      if (!fixedFrame || fixedFrame.plan !== plan) {
        const scale = Math.min(...plan.poses.map((pose) => {
          const angle = cameraRoll(pose.rollFactor);
          const transform = cameraTransform(pose.yaw, pose.elevation, Math.cos(angle), Math.sin(angle));
          const perspective = (1 - pose.rollFactor) ** 2;
          return fitSystem((coordinate) => flightChartPoint(coordinate, pose.position ?? plan.position, transform, perspective), height * pose.pan);
        }));
        fixedFrame = { plan, scale };
      }
      // Keep even the corners inside the forward hemisphere on wide viewports.
      const minimumScale = Math.hypot(width, height) * .335 / (chartScale * flightSightDistance);
      const flightLens = Math.max(fixedFrame.scale, minimumScale);
      const openingLens = shortSide * .46 / (chartScale * flightSightDistance);
      magnification *= interpolate(flightLens, openingLens, closeup);
      if (closeup > 0) {
        const { point } = chartBodies.get(orbitKey(3, -1));
        magnification *= openingLensCorrection(point, flightPlanetRadius(3), plan.openingEarthDistance,
          magnification / openingLens, camera.departureProgress);
      }
    }
    const flightScale = chartScale * magnification;
    const flightFocal = flightScale * flightSightDistance;
    const wideSky = skyWidth > width || skyHeight > height;
    const skyZoom = wideSky ? Math.min(1.65, magnification) : magnification;
    const skyFocal = flightProjection ? flightFocal : Math.max(skyWidth, skyHeight) * .58 * skyZoom;
    function fitSystem(project, verticalOffset) {
      let left = Infinity;
      let right = -Infinity;
      let top = Infinity;
      let bottom = -Infinity;
      function include([x, y, , , , divisor], radius = 0) {
        if (divisor === 0) return;
        x /= divisor;
        y /= divisor;
        left = Math.min(left, x - radius);
        right = Math.max(right, x + radius);
        top = Math.min(top, y - radius);
        bottom = Math.max(bottom, y + radius);
      }
      for (const position of planetPaths.at(-1).points) include(project(position));
      for (const [planet, position] of displayPositions.entries()) {
        const { size } = chartBodies.get(orbitKey(planet, -1));
        const point = project(position);
        include(point, size * flightGlobeScale * point[3] * bodyFootprint(planet));
      }
      const horizontal = Math.max(-left, right, 1) / (width * .445);
      const upper = Math.max(-top, 1) / (height * .44 + verticalOffset);
      const lower = Math.max(bottom, 1) / (height * .44 - verticalOffset);
      // A smooth upper bound avoids sudden scaling when a different edge controls the fit.
      return .90 * (.87 ** 8 + horizontal ** 8 + upper ** 8 + lower ** 8) ** (-1 / 8);
    }
    const clipTracks = magnification > 32 || flightProjection;

    // Every disk and orbit shares the same lens and camera center.
    function screenPoint(x, y, divisor) {
      return [
        width / 2 + panX + (x / divisor - aimX) * magnification,
        height / 2 + panY + (y / divisor - aimY) * magnification,
      ];
    }
    function projectPoint([x, y, depth, , , divisor = 1]) {
      const [screenX, screenY] = screenPoint(x, y, divisor);
      return [screenX, screenY, depth];
    }
    const projectOrbit = flightProjection ? (position) => {
      const [x, y, depth] = flightCameraPoint(position, projectionOrigin, view);
      return [x, y, -depth];
    } : (position) => projectPoint(chartPoint(position));
    const skyRadius = Math.hypot(width, height) / (4 * flightFocal);
    const wideFlight = flightProjection && skyRadius > 1;
    const projectFlightTrack = flightProjection ? ([x, y, forward]) => {
      // Clip the far rear directions outside the widest frame, away from the projection pole.
      if (wideFlight && forward < -.72 * Math.hypot(x, y, forward)) return;
      const divisor = flightDivisor(x, y, forward, 1);
      if (divisor > 0) return screenPoint(x * chartScale, -y * chartScale, divisor);
    } : undefined;
    const skyEdgeCosine = (1 - skyRadius ** 2) / (1 + skyRadius ** 2);
    const skyEdgeSine = 2 * skyRadius / (1 + skyRadius ** 2);
    function globeProjection(point, size, worldRadius, footprint) {
      const [x, y, depth, , distance] = point;
      if (!flightProjection) return { point: projectPoint(point), radius: size * magnification, opacity: 1 };

      // Keep the limb opaque until the camera reaches the surface, then fade inside it.
      const surfaceFade = Math.min(1, Math.max(0, (distance / worldRadius - .84) / .16));
      if (!surfaceFade) return;
      const opacity = surfaceFade ** 2 * (3 - 2 * surfaceFade);
      const limbSine = Math.min(1, worldRadius / distance);
      const forward = -depth / distance;
      const extent = Math.min(1, limbSine * footprint);
      const viewLimit = Math.sqrt(1 - extent ** 2) * skyEdgeCosine - extent * skyEdgeSine;
      if (forward < viewLimit) return;

      // Stereographic projection maps the horizon of a spherical body to a circle.
      // Its center moves relative to the projected world point as the limb grows.
      const denominator = globeLimbDenominator(forward, limbSine);
      const inverted = denominator < 0;
      const signedScale = 2 * flightFocal / ((inverted ? -1 : 1) * Math.max(1e-5, Math.abs(denominator)));
      const radius = Math.abs(signedScale) * limbSine;
      const centerX = width / 2 + panX + signedScale * x / (chartScale * distance);
      const centerY = height / 2 + panY + signedScale * y / (chartScale * distance);
      return { point: [centerX, centerY, depth], radius, opacity, inverted };
    }
    if (flightOrigin) {
      // Aim the world view along the flight path while keeping the elevated hull view.
      const shipView = cameraTransform(camera.yaw, camera.elevation, Math.cos(roll), Math.sin(roll));
      const projectShip = (position) => flightChartPoint(position, projectionOrigin, shipView, closeup);
      const divisor = projectShip(flightOrigin)[5];
      flightView = {
        project: (position) => projectPoint(projectShip(position)),
        origin: flightOrigin,
        scale: divisor ? flightScale / divisor : 0,
      };
    } else {
      flightView = undefined;
    }
    // Bias the shared sky toward the full screen so it reaches behind the controls.
    sky.draw(view, { ...camera, elevation: worldElevation,
      panX: panX + (width - skyWidth) / 4,
      panY: (flightOrigin ? 0 : panY) + (height - skyHeight) / 4 },
      roll, reducedMotion, skyFocal, Number(flightProjection), wideSky);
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
    if (showOrbits) ink.setLineDash([dashLength, dashGap]);
    const highlightedOrbits = [];
    const trackFade = interpolate(1, .43, hoverStrength);
    function drawOrbit(planet, moonIndex, path, projectOrbit, color, opacity) {
      if (!showOrbits) return;
      const strength = emphasis(planet, moonIndex);
      const hover = hoverFor(planet, moonIndex);
      const brightness = interpolate(opacity * trackFade, .84 + .16 * hover, strength);
      if (strength > 0) {
        highlightedOrbits.push({ path, project: projectOrbit, color, brightness, strength, hover });
      } else {
        ink.strokeStyle = color;
        trace(path, projectOrbit, brightness, clipTracks, projectFlightTrack, wideFlight);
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
      const { point, size } = chartBodies.get(orbitKey(type, -1));
      const depthRadius = flightOrigin ? flightPlanetRadius(type) : undefined;
      const globe = globeProjection(point, size * (flightOrigin ? flightGlobeScale : 1), depthRadius, bodyFootprint(type));
      if (!globe) continue;
      const opacity = interpolate(solarVisibility * interpolate(1, .63, progress),
        interpolate(1, .94, moonProgress), focus) * globe.opacity;
      if (opacity <= .003) continue;
      const { point: projected, radius, inverted } = globe;
      const nearby = flightOrigin ? approach(point[4], 1.2, 6.6) : 0;
      if (type === 3 && flightView && follow < 1 && flightCameraPoint(flightOrigin, displayPositions[3], view)[2] < 0) {
        const [shipX, shipY] = flightView.project(flightOrigin);
        const separation = Math.hypot(shipX - projected[0], shipY - projected[1]);
        const emergence = Math.max(0, Math.min(1, (separation / radius - .55) / .71));
        const visibility = emergence ** 3 * (10 + emergence * (-15 + 6 * emergence));
        flightView.occluder = { x: projected[0], y: projected[1], radius, visibility };
      }
      items.push({
        body, type, planet: type, moon: -1, opacity,
        point: projected, radius, depthRadius, inverted, nearbyFill: nearby * .16,
        priority: backgroundDepth * (1 - focus),
        light: sunlight[type], axis: planetFrames[type]?.[2] ?? north,
      });
    }
    const planetDisks = flightOrigin && items.filter(({ opacity }) => opacity >= .32);
    const solidDisks = planetDisks && planetDisks.filter(({ inverted }) => !inverted);
    for (const [planet, layout] of systems) {
      const focus = familyFocus(planet);
      const familyVisibility = moonVisibility(planet);
      if (familyVisibility <= .003) continue;
      const parentDistance = chartBodies.get(orbitKey(planet, -1)).point[4];
      const nearbyFamily = flightOrigin ? approach(parentDistance, 2.2, 7) : 0;
      for (const entry of layout) {
        const weight = focusFor(planet, entry.moon);
        const visibility = familyVisibility * (1 - .12 * (moonProgress - weight));
        const orbitDetail = interpolate(planet === 6 ? .29 : .43, .48, moonProgress);
        const lineOpacity = visibility * Math.max(interpolate(.22, orbitDetail, focus), nearbyFamily * .55);
        const projectMoonOrbit = (direction) => projectOrbit(entry.place(direction));
        drawOrbit(planet, entry.moon, entry.path, projectMoonOrbit, "#91cbd9", lineOpacity);
        const { point, size } = chartBodies.get(orbitKey(planet, entry.moon));
        const depthRadius = flightOrigin ? moonRadius(size) : undefined;
        const projected = globeProjection(point, size, depthRadius, 1);
        if (!projected) continue;
        const globe = solidDisks ? separateFlightMoon(projected, planet, solidDisks, glyphPadding, renderWidth, renderHeight) : projected;
        const separation = planetDisks ? distantMoonVisibility(planet, globe, planetDisks, glyphPadding) : 1;
        const opacity = visibility * interpolate(.92, 1, focus) * globe.opacity * separation;
        if (opacity <= .003) continue;
        const nearby = flightOrigin ? approach(point[4], .5, 4.5) : 0;
        items.push({
          body: entry.body, type: satelliteMaterial, planet, moon: entry.moon,
          opacity,
          point: globe.point, radius: globe.radius, inverted: globe.inverted, depthRadius, nearbyFill: nearby * .26,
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
      trace(path, projectOrbit, brightness, clipTracks, projectFlightTrack, wideFlight);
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
    const dimensions = [renderWidth, renderHeight, Math.sqrt(rasterX * rasterY)];
    const surfaceDepth = flightOrigin && globeRenderer?.surfaceDepth;
    visibleBodies = [];
    for (const item of items) {
      const { body, type, planet, moon: moonIndex, opacity, point, radius, light, axis, inverted } = item;
      const padding = radius * globeDrawRadius;
      if (!inverted && (point[0] + padding < 0 || point[0] - padding > renderWidth
        || point[1] + padding < 0 || point[1] - padding > renderHeight)) continue;
      const flatLight = Math.max(focusFor(planet, moonIndex), item.nearbyFill ?? 0);
      if (opacity > .32) {
        const contour = !flightOrigin && moonIndex >= 0 && moonOverlap(item, occluders, ringForFit);
        if (contour) ascii.putMoonContour(point, radius, contour === "behind", light, flatLight);
        visibleBodies.push({ planet, moon: moonIndex, point, radius, contour });
      }
      const depth = surfaceDepth ? {
        center: point[2] + item.priority,
        radius: item.depthRadius,
      } : undefined;
      if (!inverted) ascii.putBody(point, radius, type, opacity, light, flatLight, depth);
      const guideStrength = hoverFor(planet, moonIndex) * (1 - flatLight);
      if (guideStrength > 0) {
        ascii.putBodyGuide(point, radius * bodyFootprint(type, ringForFit, 1, 0), type, guideStrength);
      }
      if (globeRenderer) {
        const frame = item.frame ?? surfaceFrameAt(type, day);
        globeRenderer.setSurfaceFrame(frame.map(view));
        globeRenderer.draw(body, type, point, radius, dimensions, light, ringNormal, normalize(view(axis)), opacity, flatLight, depth, inverted);
      } else {
        drawGlobeFallback(fallbackInk, body, type, point, radius, light, opacity, flatLight, inverted, dimensions);
      }
    }

    const trackPixels = showOrbits ? ink.getImageData(0, 0, orbits.width, orbits.height).data : null;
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

  return {
    resize, draw, hitBody, focusZoom, rotationInput, cameraRoll,
    prepareEarth: () => globeRenderer?.prepareSurface(bodies[3].name),
    earthAt(day) {
      return {
        position: landscapePoint(planetPosition(elementsAt(bodies[3], day)), 3),
        radius: flightPlanetRadius(3),
      };
    },
    flightView: () => flightView,
  };
}
