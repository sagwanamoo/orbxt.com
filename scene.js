import { bodies, elementsAt, planetPosition, pointOnOrbit, surfaceFrameAt, turn } from "./astronomy.js";
import { planetFrames, satellites, satelliteElements, satelliteSurfaceFrame } from "./satellites.js";
import { createGlobeRenderer, saturnRingRadius } from "./globes.js";
import { createAsciiRenderer, createAsciiSky, flightProjectionDepth } from "./ascii.js";
import { createVoyager, voyagerStarlight } from "./voyager.js";

const outerViewRadius = 11.85;
const chartReference = [0, 2.76, 4.23, 5.58, 6.78, 7.75, 8.55, 10.02, 11.62];
const chartGlobeScale = .38;
const flightGlobeScale = .72;
const flightFocalDistance = 22;
const flightChartScale = .68;
const flightSightDistance = 11;
const flightNearPlane = .0165;
const orbitReference = [0, .387, .723, 1, 1.524, 5.203, 9.537, 19.189, 30.070];
const chartOrbitScales = chartReference.map((radius, planet) => radius / (orbitReference[planet] || 1));
const relativeRadii = [.075, .015, .024, .028, .018, .070, .051, .045, .045];
const trackInk = ["#ff934b", "#a1a4b5", "#e2c184", "#6eb4fa", "#dd6946", "#e6b482", "#ead690", "#79e0c8", "#7f83ef"];
const sceneOrigin = [0, 0, 0];
const satelliteMaterial = 9;
const fallbackRing = { major: 2.06, minor: .56, angle: -.38, lineWidth: .18 };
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

function bodyExtent({ type, radius, inverted }, ringNormal, dx, dy) {
  if (type === 0 && !ringNormal && !inverted) return radius * 1.8; // Canvas shadow.
  const footprint = bodyFootprint(type, ringNormal, dx, dy);
  // An inverted globe fills the outside of its limb and has no rings.
  return radius * (inverted ? (type === 0 ? 2 - footprint : 1) : footprint);
}

function hitsSaturnRing(x, y, radius, ringNormal) {
  x /= radius;
  y /= radius;
  if (!ringNormal) {
    const { major, minor, angle, lineWidth } = fallbackRing;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const distance = Math.hypot((x * cosine + y * sine) / major, (y * cosine - x * sine) / minor);
    return Math.abs(distance - 1) <= lineWidth / (2 * minor);
  }
  const [nx, ny, nz] = ringNormal;
  if (Math.abs(nz) <= .006) return false;
  const distance = Math.hypot(x, y, (nx * x - ny * y) / nz);
  return distance >= 1.24 && distance <= saturnRingRadius;
}

function arrangeBodies(items, width, height, cellWidth, cellHeight, ringNormal) {
  // Include the pixels that a limb can contribute to a sampled glyph cell.
  const feather = .275 * Math.sqrt(cellWidth * cellHeight);
  const paddingX = Math.max(cellWidth * .55, cellWidth * .25 + feather);
  const paddingY = Math.max(cellHeight * .55, cellHeight * .25 + feather);
  const byDepth = (first, second) => first.point[2] + first.priority - (second.point[2] + second.priority);
  const visible = items.filter((item) => {
    const [x, y] = item.point;
    if (item.inverted) {
      const farthest = Math.hypot(Math.max(Math.abs(x), Math.abs(width - x)), Math.max(Math.abs(y), Math.abs(height - y)));
      return farthest + Math.hypot(paddingX, paddingY) > bodyExtent(item, ringNormal, 1, 0);
    }
    const halfWidth = bodyExtent(item, ringNormal, 1, 0) + paddingX;
    const halfHeight = bodyExtent(item, ringNormal, 0, 1) + paddingY;
    return x + halfWidth >= 0 && x - halfWidth <= width && y + halfHeight >= 0 && y - halfHeight <= height;
  });
  // Keep each center on its projected orbit. Draw the nearer body last
  // instead of moving either body to an empty cell at a conjunction.
  return visible.sort(byDepth);
}

function drawGlobeFallback(context, body, index, [x, y], radius, light, opacity, flatLight, inverted, [width, height], launchAir = 0) {
  context.save();
  context.globalAlpha = opacity;
  if (index === 6 && !inverted) {
    const { major, minor, angle, lineWidth } = fallbackRing;
    context.globalAlpha = opacity * interpolate(1, .70, flatLight);
    context.strokeStyle = "#bc9a6fc2";
    context.lineWidth = radius * lineWidth;
    context.beginPath();
    context.ellipse(x, y, radius * major, radius * minor, angle, 0, turn);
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
  if (launchAir > 0) {
    context.globalAlpha = opacity * launchAir * .45;
    context.strokeStyle = "#72caff";
    context.lineWidth = radius * .017;
    context.stroke();
  }
  context.restore();
}

export function createScene(viewport, starsCanvas, assetsReady, destruction) {
  const { damage } = destruction;
  const chartCanvas = viewport.querySelector("#ascii");
  const ascii = createAsciiRenderer(chartCanvas, assetsReady);
  const sky = createAsciiSky(starsCanvas, voyagerStarlight);
  const voyager = createVoyager(viewport);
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

  function flightPlanetRadius(planet) {
    return basePlanetRadius(planet) * flightGlobeScale / (Math.max(1, baseline) * flightChartScale);
  }

  function nominalFocusZoom(planet) {
    const detailRadius = shortSide * (planet === 0 ? .146 : planet === 6 ? .112 : .132);
    return Math.max(1.35, detailRadius / (basePlanetRadius(planet) * chartGlobeScale));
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

    const parentSize = basePlanetRadius(planet) * (flight ? 1 : chartGlobeScale);
    const clearance = parentSize * (planet === 6 ? saturnRingRadius : 1.22);
    const margin = (clearance + (flight ? 2 : 6)) / baseline + (flight ? .30 : 0);
    const spread = flight ? Math.min(24, shortSide * .047) / baseline * 2.4 : Math.min(10, shortSide * .022) / baseline;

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
    if (globeRenderer?.isLost()) useFallback();

    const elements = bodies.slice(1).map((body) => elementsAt(body, day));
    const positions = [sceneOrigin, ...elements.map(planetPosition)];
    const displayPositions = [sceneOrigin, ...positions.slice(1).map((position, index) => landscapePoint(position, index + 1))];
    const flightOrigin = camera.flightPosition;
    const flightProjection = Boolean(flightOrigin);
    const approach = (distance, near, far) => {
      const amount = Math.min(1, Math.max(0, (far - distance) / (far - near)));
      return amount ** 2 * (3 - 2 * amount);
    };
    const projectionOrigin = camera.launchCameraPosition ?? flightOrigin;
    const roll = flightProjection ? 0 : cameraRoll(1);
    const worldElevation = camera.aimElevation ?? camera.elevation;
    const view = cameraTransform(camera.yaw, worldElevation, Math.cos(roll), Math.sin(roll));
    const drawTracks = showOrbits && !flightProjection;
    if (drawTracks) ink.clearRect(0, 0, renderWidth, renderHeight);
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
      systems.set(planet, layoutMoons(planet, moons, day, displayPositions[planet], flightProjection));
    }
    const chartScale = baseline * flightChartScale;
    const mapBodyScale = flightOrigin ? 1 : chartGlobeScale;
    const moonRadius = (size) => size / chartScale;

    const cameraDistance = outerViewRadius * 4.6;
    function flightChartPoint(coordinate, origin, transform, perspective = 0, clipForward = true) {
      const [x, y, depth] = flightCameraPoint(coordinate, origin, transform);
      const distance = Math.hypot(x, y, depth);
      const forward = flightForward(depth, perspective);
      const projected = flightDivisor(x, y, forward, perspective);
      const divisor = (clipForward && forward < flightNearPlane) || projected < flightNearPlane / flightSightDistance
        ? 0 : projected;
      // Rotation changes where a globe is seen. Distance controls its angular size.
      const angularScale = flightSightDistance / Math.max(distance, flightNearPlane);
      const apparent = interpolate(flightFocalDistance / (flightFocalDistance + distance), angularScale, perspective);
      return [x * chartScale, -y * chartScale, depth, apparent, distance, divisor];
    }

    function chartPoint(coordinate) {
      if (flightProjection) return flightChartPoint(coordinate, projectionOrigin, view, 1);
      const [x, y, depth] = view(coordinate);
      const scale = baseline * cameraDistance / (cameraDistance - depth);
      return [x * scale, -y * scale, depth];
    }

    chartBodies = new Map(displayPositions.map((position, planet) => [
      orbitKey(planet, -1), { point: chartPoint(position), size: basePlanetRadius(planet) * mapBodyScale },
    ]));
    function chartMoonLayout(planet, layout) {
      for (const entry of layout) {
        chartBodies.set(orbitKey(planet, entry.moon), { point: chartPoint(entry.position), size: entry.size * mapBodyScale });
      }
    }
    chartMoonSystem = (planet, moons) =>
      chartMoonLayout(planet, layoutMoons(planet, moons, day, displayPositions[planet], flightProjection));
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
          return fitSystem((coordinate) => flightChartPoint(coordinate, plan.position, transform, perspective), height * pose.pan);
        }));
        fixedFrame = { plan, scale };
      }
      // Keep even the corners inside the forward hemisphere on wide viewports.
      const minimumScale = Math.hypot(width, height) * .335 / (chartScale * flightSightDistance);
      magnification *= Math.max(fixedFrame.scale, minimumScale);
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
    const closeHorizon = Math.max(1.45, Math.hypot(1, skyRadius));
    function globeProjection(point, size, worldRadius, footprint) {
      const [x, y, depth, , distance] = point;
      if (!flightProjection) return { point: projectPoint(point), radius: size * magnification, opacity: 1 };

      // Keep the limb opaque until the camera reaches the surface, then fade inside it.
      const surfaceFade = Math.min(1, Math.max(0, (distance / worldRadius - .84) / .16));
      if (!surfaceFade) return;
      const limbSine = Math.min(1, worldRadius / distance);
      const forward = -depth / distance;
      const extent = Math.min(1, limbSine * footprint);
      const extentCosine = Math.sqrt(1 - extent ** 2);
      const viewLimit = extentCosine * skyEdgeCosine - extent * skyEdgeSine;
      // Once the limb can reach the rear pole, no viewing direction can exclude it here.
      if (skyEdgeCosine >= -extentCosine && forward < viewLimit) return;

      // Stereographic projection maps the horizon of a spherical body to a circle.
      // Its center moves relative to the projected world point as the limb grows.
      const limbCosine = Math.sqrt(1 - limbSine ** 2);
      const denominator = forward + limbCosine;
      const inverted = denominator < 0;
      const signedScale = 2 * flightFocal / ((inverted ? -1 : 1) * Math.max(1e-5, Math.abs(denominator)));
      const centerX = width / 2 + panX + signedScale * x / (chartScale * distance);
      const centerY = height / 2 + panY + signedScale * y / (chartScale * distance);
      // Limit wide-angle stretching without moving the globe or flattening a close horizon.
      const projectedScale = Math.abs(signedScale);
      const centeredScale = 2 * flightFocal / (1 + limbCosine);
      const stretch = Math.max(0, projectedScale / centeredScale - 1);
      const limitedScale = centeredScale * (1 + stretch / (1 + 4 * stretch));
      // A limb visible as it crosses the projection pole must keep its full size on both sides.
      const nearLimb = inverted ? 1 : approach(distance / worldRadius, closeHorizon, 2.5);
      const radius = interpolate(limitedScale, projectedScale, nearLimb) * limbSine;
      const resolution = Math.min(1, Math.max(0, (radius * footprint - .16) / 1.18));
      const opacity = surfaceFade ** 2 * (3 - 2 * surfaceFade) * resolution ** 2 * (3 - 2 * resolution);
      // This lens can see past 90°. Occlusion follows distance along the view ray.
      return { point: [centerX, centerY, -distance], radius, opacity, inverted };
    }
    if (flightOrigin) {
      // Aim the world view along the flight path while keeping the elevated hull view.
      const shipView = cameraTransform(camera.yaw, camera.elevation, Math.cos(roll), Math.sin(roll));
      const shipPerspective = 1 - (camera.follow ?? 1);
      const projectShip = (position) => flightChartPoint(position, projectionOrigin, shipView, shipPerspective, false);
      const divisor = projectShip(flightOrigin)[5];
      flightView = {
        project: (position) => projectPoint(projectShip(position)),
        projectDirection(direction) {
          const [x, y, depth] = view(direction);
          if (depth >= 0) return;
          const scale = 2 * flightFocal / (1 - depth);
          return { x: width / 2 + panX + x * scale, y: height / 2 + panY - y * scale };
        },
        origin: flightOrigin,
        scale: divisor ? flightScale / divisor : 0,
        focal: flightFocal,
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
    if (drawTracks) ink.setLineDash([dashLength, dashGap]);
    const highlightedOrbits = [];
    const trackFade = interpolate(1, .43, hoverStrength);
    function drawOrbit(planet, moonIndex, path, projectOrbit, color, opacity) {
      if (!drawTracks || opacity <= .003) return;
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
      const atmosphere = type === 3 && camera.launchCameraPosition ? approach(point[4] / depthRadius, 2.8, 5) : 0;
      items.push({
        body, type, planet: type, moon: -1, opacity,
        point: projected, radius, depthRadius, inverted, launchAir: atmosphere, nearbyFill: nearby * .16,
        priority: backgroundDepth * (1 - focus),
        light: sunlight[type], axis: planetFrames[type]?.[2] ?? north,
      });
    }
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
        if (drawTracks) drawOrbit(planet, entry.moon, entry.path, projectMoonOrbit, "#91cbd9", lineOpacity);
        const { point, size } = chartBodies.get(orbitKey(planet, entry.moon));
        const depthRadius = flightOrigin ? moonRadius(size) : undefined;
        const globe = globeProjection(point, size, depthRadius, 1);
        if (!globe) continue;
        const isEarthMoon = flightOrigin && entry.body.name === "Moon";
        const opacity = Math.max(.57, visibility)
          * (flightProjection ? 1 : interpolate(.92, 1, focus)) * globe.opacity;
        if (opacity <= .003) continue;
        const nearby = flightOrigin ? approach(point[4], .5, 4.5) : 0;
        items.push({
          body: entry.body, type: satelliteMaterial, planet, moon: entry.moon,
          opacity,
          point: globe.point, radius: globe.radius, inverted: globe.inverted, depthRadius,
          nearbyFill: Math.max(nearby * .26, isEarthMoon ? .64 : 0),
          priority: backgroundDepth * (1 - focus) + weight * cameraDistance,
          light: sunlight[planet], axis: north, frame: entry.frame,
        });
      }
    }
    const renderItems = arrangeBodies(items, renderWidth, renderHeight, 2 / rasterX, 2 / rasterY, ringForFit);
    for (const item of renderItems) {
      const axes = (item.frame ?? surfaceFrameAt(item.type, day)).map(view);
      item.axes = axes;
      if (!flightProjection) continue;
      // Rotate the camera basis to the actual line of sight to this globe.
      // The stereographic tangent basis also accounts for off-axis motion.
      const position = item.moon < 0 ? displayPositions[item.planet] : systems.get(item.planet)[item.moon].position;
      const [x, y, z] = normalize(flightCameraPoint(position, projectionOrigin, view)).map(v => -v);
      if (z <= -.99999) continue;
      item.axes = axes.map(([r, u, d]) => {
        const tilt = (x*r + y*u) / (1+z) + d;
        return [r - x*tilt, u - y*tilt, x*r + y*u + z*d];
      });
    }
    destruction.setView(renderItems, width, height, reducedMotion, ascii.eraseCells);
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

    const dimensions = [renderWidth, renderHeight, Math.sqrt(rasterX * rasterY)];
    voyager.draw(projectOrbit, projectFlightTrack, flightFocal, width, height);
    visibleBodies = [];
    // Avoid synchronizing the GPU for a transparent layer when flying into open space.
    if (!renderItems.length && !drawTracks) {
      ascii.clear();
      return highlightMoving;
    }

    if (globeRenderer) globeRenderer.clear(flightProjection);
    else fallbackInk.clearRect(0, 0, renderWidth, renderHeight);
    const surfaceDepth = flightOrigin && globeRenderer?.surfaceDepth;
    // Fit the depth buffer to the visible bodies, including Saturn's nearer and farther arcs.
    const depthRange = surfaceDepth ? 2.02 * Math.max(1, ...renderItems.map((item) =>
      Math.abs(item.point[2] + item.priority) + item.depthRadius * bodyFootprint(item.type))) : 0;
    for (const item of renderItems) {
      const { body, type, planet, moon: moonIndex, point, radius, light, axis, inverted, opacity } = item;
      const flatLight = Math.max(focusFor(planet, moonIndex), (item.launchAir ?? 0) * .2, item.nearbyFill ?? 0);
      if (opacity > .32) visibleBodies.push({ planet, moon: moonIndex, point, radius, inverted, ringNormal: ringForFit });
      const depth = surfaceDepth ? {
        center: point[2] + item.priority,
        radius: item.depthRadius,
        range: depthRange,
      } : undefined;
      let cutout;
      if (!inverted) {
        const orbitFootprint = drawTracks
          ? [bodyExtent(item, ringForFit, 1, 0), bodyExtent(item, ringForFit, 0, 1)] : undefined;
        cutout = ascii.putBody(point, radius, type, opacity, light, flatLight, depth, orbitFootprint, item, damage.get(body));
      }
      const guideStrength = hoverFor(planet, moonIndex) * (1 - flatLight);
      if (guideStrength > 0) {
        ascii.putBodyGuide(point, radius * bodyFootprint(type, ringForFit, 1, 0), type, guideStrength);
      }
      if (globeRenderer) {
        globeRenderer.setSurfaceFrame(item.axes);
        globeRenderer.draw(body, type, point, radius, dimensions, light, ringNormal, normalize(view(axis)), opacity, flatLight, depth, inverted, item.launchAir, cutout);
      } else {
        if (cutout) {
          fallbackInk.save();
          fallbackInk.beginPath();
          fallbackInk.rect(0, 0, renderWidth, renderHeight);
          const { data, columns, cellWidth, cellHeight } = cutout;
          for (let i = 0; i < data.length; i++) {
            if (data[i]) fallbackInk.rect(i % columns * cellWidth, Math.floor(i / columns) * cellHeight, cellWidth, cellHeight);
          }
          fallbackInk.clip("evenodd");
        }
        drawGlobeFallback(fallbackInk, body, type, point, radius, light, opacity, flatLight, inverted, dimensions, item.launchAir);
        if (cutout) fallbackInk.restore();
      }
    }

    const trackPixels = drawTracks ? ink.getImageData(0, 0, orbits.width, orbits.height).data : null;
    const globePixels = globeRenderer
      ? globeRenderer.readPixels(sampleBuffer)
      : fallbackInk.getImageData(0, 0, fallback.width, fallback.height).data;
    ascii.paint(trackPixels, globePixels, Boolean(globeRenderer));
    return highlightMoving;
  }

  function hitBody(x, y, touch) {
    let nearest;
    let nearestDistance = Infinity;
    for (let index = visibleBodies.length - 1; index >= 0; index--) {
      const { point, planet, moon, radius, inverted, ringNormal } = visibleBodies[index];
      const dx = x - point[0];
      const dy = y - point[1];
      const distance = Math.hypot(dx, dy);
      if (inverted) {
        if (distance >= radius) return { planet, moon };
        continue;
      }
      const body = moon < 0 ? bodies[planet] : satellites[planet][moon];
      if (distance <= radius && damage.get(body)?.removed(dx / radius, dy / radius) === 1) continue;
      if (distance <= radius || (planet === 6 && moon < 0 && hitsSaturnRing(dx, dy, radius, ringNormal))) {
        return { planet, moon };
      }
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
    resize, draw, hitBody, focusZoom, rotationInput,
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
