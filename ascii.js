import { turn } from "./astronomy.js";
import { saturnRingRadius } from "./globes.js";

export const surfaceGlyphs = ".,:;i1rsh3SXHAMW%@#";

export function flightProjectionDepth(right, up, forward, weight) {
  if (!weight) return forward;
  // Stereographic projection preserves local shape and limits edge stretch.
  const distance = Math.hypot(right, up, forward);
  return forward + weight * (distance - forward) / 2;
}

const saturnGlyphs = " .:+*oO@";
const ringGlyphs = " .:+*o";
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const planetTints = [
  null, [188, 190, 202], [255, 214, 131], [96, 173, 250], [245, 115, 79],
  [224, 178, 139], [242, 206, 144], [117, 234, 204], [112, 135, 255], null,
];
const satelliteType = 9;
const sampleSize = 2;
const maxAlpha = 255 * sampleSize * sampleSize;
const colorCount = 32 ** 3;
const moonMarkerStart = 128 * colorCount;
const shades = [];
const shadeChannel = (value) => Math.min(31, Math.max(0, Math.round(value / 8)));

export function luminance(red, green, blue) {
  return red * .213 + green * .715 + blue * .072;
}

export function asciiGrid(width, height) {
  const fontSize = width < 620 ? 7.7 : width > 1700 ? 11 : 9.7;
  const columns = Math.max(1, Math.floor(width / (fontSize * .62)));
  const rows = Math.max(1, Math.floor(height / (fontSize * 1.12)));
  return {
    font: `650 ${fontSize}px ui-monospace, Menlo, Consolas, monospace`,
    columns, rows, cellWidth: width / columns, cellHeight: height / rows,
  };
}

const tints = planetTints.map((rgb) => rgb && { rgb, light: luminance(...rgb) });

function styleCode(glyph, red, green, blue) {
  const r = shadeChannel(red);
  const g = shadeChannel(green);
  const b = shadeChannel(blue);
  const color = (r * 32 + g) * 32 + b;
  shades[color] ??= `rgb(${r * 8}, ${g * 8}, ${b * 8})`;
  return glyph.charCodeAt(0) * colorCount + color;
}

const moonInk = [195, 245, 253];
const sunCode = styleCode("#", 255, 181, 105);
const moonMarkerColors = { light: [227, 252, 255], shadow: [43, 57, 91] };

function moonMarkerCode([x, y, z], flatLight) {
  const direction = Math.round(Math.atan2(-y, x) * 8 / Math.PI) & 15;
  const phase = Math.round((1 - z) * 7.5);
  const relief = Math.round(flatLight * 15);
  // Store the lighting in the cell code so rotation invalidates its glyph.
  return moonMarkerStart + relief * 256 + phase * 16 + direction;
}

function drawMoonMarker(context, code, x, y, bounds) {
  const marker = code - moonMarkerStart;
  const { light, shadow } = moonMarkerColors;
  const relief = (marker >> 8 & 15) / 15;
  const phase = (marker >> 4 & 15) / 15;
  const angle = (marker & 15) * Math.PI / 8;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const reach = Math.hypot(cosine * bounds.halfWidth, sine * bounds.halfHeight);
  const dx = cosine * reach;
  const dy = sine * reach;
  const centerX = x + bounds.x;
  const centerY = y + bounds.y;
  // Preserve the fully lit and dark phases. Give each side of a partial
  // phase enough of the tiny glyph to survive antialiasing.
  const divider = phase === 0 || phase === 1 ? phase : .2 + .6 * phase;
  const illuminated = light.map(channel => Math.round(channel * (1 - .20 * relief)));
  const dark = shadow.map((channel, index) => Math.round(channel + (.89 * illuminated[index] - channel) * relief));
  const gradient = context.createLinearGradient(centerX - dx, centerY - dy, centerX + dx, centerY + dy);
  gradient.addColorStop(Math.max(0, divider - .04), `rgb(${dark.join(", ")})`);
  gradient.addColorStop(Math.min(1, divider + .04), `rgb(${illuminated.join(", ")})`);
  context.fillStyle = gradient;
  context.fillText("o", x, y);
}

function makeStars() {
  let seed = 19182;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const stars = [];
  for (let index = 0; index < 5300; index++) {
    const z = random() * 2 - 1;
    const angle = random() * turn;
    const radial = Math.sqrt(1 - z * z);
    const x = Math.cos(angle) * radial;
    const y = Math.sin(angle) * radial;
    // Vary density across the sphere, with broad sparse areas between clusters.
    const band = Math.max(0, 1 - Math.abs(.36 * x + .48 * y + .80 * z) / .40);
    const variation = .5 + .5 * Math.sin(5 * x - 3 * z) * Math.sin(3 * y + 6 * z);
    if (random() > .35 + .33 * band ** 2 + .32 * variation) continue;
    const light = random();
    const spark = light > .982;
    const hue = random();
    const color = hue < .16 ? "220,207,188" : hue > .72 ? "185,200,232" : "207,213,230";
    const opacity = spark ? .57 : .14 + .26 * light ** 2;
    const extra = index >= 2800;
    const wideOpacity = Math.min(.84, opacity * (extra ? 1.05 : 1.65));
    stars.push({ direction: [x, y, z],
      ink: `rgba(${color},${opacity.toFixed(3)})`,
      wideInk: `rgba(${color},${wideOpacity.toFixed(3)})`, extra, glyph: spark ? "+" : light > .944 ? "*" : "." });
  }
  return stars;
}

export function createAsciiSky(canvas, starlight) {
  const sky = canvas.getContext("2d");
  const stars = makeStars();
  let width = 0;
  let height = 0;
  let dpr = 1;
  let lastYaw;
  let lastElevation;
  let lastRoll;
  let lastFocal;
  let lastPerspective;
  let lastWide;
  let lastPanX;
  let lastPanY;
  let lastDustOrigin;
  let lastSkyOrigin;
  let lastDust = 0;

  function resize(viewWidth, viewHeight, pixelRatio) {
    if (width === viewWidth && height === viewHeight && dpr === pixelRatio) return false;
    width = viewWidth;
    height = viewHeight;
    dpr = pixelRatio;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    sky.setTransform(dpr, 0, 0, dpr, 0, 0);
    sky.font = "500 7.5px ui-monospace, Menlo, Consolas, monospace";
    sky.textBaseline = "middle";
    sky.textAlign = "center";
    sky.shadowColor = "#cbd9ff53";
    lastYaw = undefined;
    return true;
  }

  function draw(view, camera, roll, reducedMotion, focal, perspective, wide) {
    const { yaw, elevation, panX, panY, flightPosition, flightDust = 0 } = camera;
    const dust = reducedMotion ? 0 : flightDust;
    const dustOrigin = dust > 0 ? flightPosition : undefined;
    const centerX = width / 2 + panX;
    const centerY = height / 2 + panY;
    const skyOrigin = camera.launchCameraPosition ?? flightPosition;
    if (yaw === lastYaw && elevation === lastElevation && roll === lastRoll && focal === lastFocal
      && perspective === lastPerspective && wide === lastWide && panX === lastPanX && panY === lastPanY
      && skyOrigin === lastSkyOrigin && dustOrigin === lastDustOrigin && dust === lastDust) return;
    lastYaw = yaw;
    lastElevation = elevation;
    lastRoll = roll;
    lastFocal = focal;
    lastPerspective = perspective;
    lastWide = wide;
    lastPanX = panX;
    lastPanY = panY;
    lastDustOrigin = dustOrigin;
    lastSkyOrigin = skyOrigin;
    lastDust = dust;
    sky.clearRect(0, 0, width, height);
    for (const { direction, ink, wideInk, extra, glyph } of stars) {
      if (extra && !wide) break;
      const [right, up, depth] = view(direction);
      const forward = flightProjectionDepth(right, up, -depth, perspective);
      if (forward <= 0) continue;
      const x = centerX + right * focal / forward;
      const y = centerY - up * focal / forward;
      if (x < -4 || x > width + 4 || y < -4 || y > height + 4) continue;
      sky.fillStyle = wide ? wideInk : ink;
      sky.shadowBlur = glyph === "+" ? 2 * dpr : 0;
      sky.fillText(glyph, x, y);
    }
    if (skyOrigin && starlight) tintStarlight(view, skyOrigin, focal, centerX, centerY);
    if (dustOrigin) drawDust(view, dustOrigin, dust, focal, perspective);
  }

  function tintStarlight(view, origin, focal, centerX, centerY) {
    const { position, gold, rim } = starlight;
    const [right, up, depth] = view(position.map((part, axis) => part - origin[axis]));
    const range = Math.hypot(right, up, depth);
    const opacity = starlight.opacity(range);
    if (!opacity || depth >= 0) return;
    const scale = 2 * focal / (range - depth);
    const x = centerX + right * scale;
    const y = centerY - up * scale;
    const radius = Math.min(focal * .34, Math.min(width, height) * .32);
    if (x < -radius || x > width + radius || y < -radius || y > height + radius) return;

    // Recolour only existing star pixels. Leave empty space transparent.
    const tint = sky.createRadialGradient(x, y, 0, x, y, radius);
    tint.addColorStop(0, rim);
    tint.addColorStop(.35, gold);
    tint.addColorStop(1, gold + "00");
    sky.save();
    sky.shadowBlur = 0;
    sky.globalAlpha = opacity;
    sky.globalCompositeOperation = "source-atop";
    sky.fillStyle = tint;
    sky.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    // At long range the dish itself resolves to a single star.
    sky.globalCompositeOperation = "source-over";
    sky.shadowColor = gold;
    sky.shadowBlur = 3 * dpr;
    sky.fillStyle = gold;
    sky.fillText("*", x, y);
    sky.restore();
  }

  function drawDust(view, origin, strength, focal, perspective) {
    const spacing = 2.65;
    const [cellX, cellY, cellZ] = origin.map((part) => Math.floor(part / spacing));
    sky.shadowBlur = 0;
    sky.fillStyle = "#b8d8e9";
    for (let x = cellX - 4; x <= cellX + 4; x++) {
      for (let y = cellY - 4; y <= cellY + 4; y++) {
        for (let z = cellZ - 4; z <= cellZ + 4; z++) {
          const seed = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
          const offset = [x, y, z].map((part, axis) =>
            (part + (((seed >>> (axis * 10)) & 1023) + .5) / 1024) * spacing - origin[axis]);
          const distance = Math.hypot(...offset);
          if (distance > 10) continue;
          const [right, up, depth] = view(offset);
          const forward = flightProjectionDepth(right, up, -depth, perspective);
          if (forward <= .55) continue;
          const screenX = width / 2 + right * focal / forward;
          const screenY = height / 2 - up * focal / forward;
          if (screenX < 0 || screenX > width || screenY < 0 || screenY > height) continue;
          const near = Math.min(1, (forward - .55) / 1.1);
          const far = Math.min(1, (10 - distance) / 3.5);
          sky.globalAlpha = Math.min(1, strength * near * far * .48);
          sky.fillText(distance < 3 ? "+" : distance < 6 ? ":" : ".", screenX, screenY);
        }
      }
    }
    sky.globalAlpha = 1;
  }

  return { resize, draw };
}

function shadedGlyph(glyph, red, green, blue, brightness, coverage, type) {
  const mapped = type === 3 || type === 5;
  const brightnessLift = type > 0 ? 24 + brightness * 1.12 : 62 + brightness;
  const edge = .55 + .45 * Math.min(1, coverage * 1.85);
  const tint = tints[type];
  if (!tint) {
    return styleCode(glyph, (brightnessLift + (red - brightness) * 1.24) * edge,
      (brightnessLift + (green - brightness) * 1.24) * edge,
      (brightnessLift + (blue - brightness) * 1.24) * edge);
  }
  const [r, g, b] = tint.rgb;
  const source = mapped ? 1.12 : .76;
  const guide = (type === 3 ? .10 : mapped ? .31 : .67) * Math.min(1, brightness / 100);
  return styleCode(glyph,
    (brightnessLift + (red - brightness) * source + (r - tint.light) * guide) * edge,
    (brightnessLift + (green - brightness) * source + (g - tint.light) * guide) * edge,
    (brightnessLift + (blue - brightness) * source + (b - tint.light) * guide) * edge);
}

// Outer radius, ASCII density, illustrative RGB. Boundaries are fractions
// of body radius, not fractions of shot count. NASA Science planet facts,
// lunar core estimates and Mars inner core: doi:10.1038/s41586-025-09361-9.
// Giant-planet transitions and poorly constrained moons are schematic.
const planetLayers = [
  null,
  [[.85,"M",255,187,103],[.98,"X",198,97,50],[1,"s",168,153,140]],
  [[.53,"@",255,220,138],[.88,"M",250,121,44],[.994,"X",201,86,52],[1,"s",164,121,85]],
  [[1221/6371,"@",255,250,218],[3480/6371,"W",255,185,54],
    [5711/6371,"M",253,104,31],[.995,"X",201,69,39],[1,"s",161,137,110]],
  [[.18,"@",255,235,178],[.5,"W",255,165,59],[.98,"X",201,77,37],[1,"s",173,95,61]],
  [[.43,"M",253,202,152],[.81,"H",167,202,255],[.96,"h",238,179,135],[1,"s",229,211,180]],
  [[.3,"M",236,178,101],[.62,"H",177,198,248],[.94,"h",247,207,137],[1,"s",235,221,175]],
  [[.22,"M",213,149,100],[.81,"H",58,184,170],[1,"h",149,234,245]],
  [[.2,"M",215,147,108],[.8,"H",65,146,209],[1,"h",108,155,251]],
];
const icyLayers = [[.65,"X",142,134,129],[1,"h",157,199,215]];
const rubbleLayers = [[1,"X",152,132,114]];
const moonLayers = {
  Moon: [[240/1737,"@",255,227,154],[330/1737,"W",245,153,58],[.28,"H",206,89,47],[.97,"X",134,99,81],[1,"s",172,163,154]],
  Phobos: rubbleLayers, Deimos: rubbleLayers,
  Io: [[.48,"W",255,193,67],[.98,"M",234,96,27],[1,"s",193,139,54]],
  Europa: [[.38,"M",227,153,81],[.92,"X",145,118,98],[.985,"h",45,143,213],[1,"S",184,235,255]],
  Ganymede: [[.28,"M",224,156,89],[.68,"X",153,124,106],[.89,"h",52,136,204],[1,"S",181,221,241]],
  Enceladus: [[.76,"X",152,132,111],[.92,"h",49,150,202],[1,"S",202,241,255]],
};

export function interiorGlyph(item, sample, col, row) {
  const layers = item.moon >= 0 ? moonLayers[item.body.name] ?? icyLayers : planetLayers[item.planet];
  let i = 0;
  while (i < layers.length - 1 && sample.radius > layers[i][0]) i++;
  const [, glyph, r, g, b] = layers[i];
  const grain = bayer[(row & 3)*4 + (col & 3)] / 120;
  // Keep hot layers luminous even when neither mouth admits direct sunlight.
  const glow = glyph === "@" ? .84 : glyph === "W" ? .68 : glyph === "M" ? .42 : .16;
  const light = (glow + (1 - glow)*(sample.shade ?? 1)) * (1 - grain);
  return styleCode(glyph, r*light, g*light, b*light);
}

export function createAsciiRenderer(canvas, invalidate) {
  const output = canvas.getContext("2d");
  let columns = 0;
  let rows = 0;
  let cellWidth = 0;
  let cellHeight = 0;
  let width = 0;
  let height = 0;
  let sampleWidth = 0;
  let sampleHeight = 0;
  let columnEdges;
  let rowEdges;
  let moonGlyphBounds;
  let marks;
  let bodyGuides;
  let orbitGaps;
  let bodyTypes;
  let bodyDepths;
  let cutout;
  let owners;
  const sample = {};
  let holes;
  let saturnRings;
  let previous;
  let next;
  let changed;
  let lastGlyphCount = 0;

  function resize(viewWidth, viewHeight, dpr) {
    width = viewWidth;
    height = viewHeight;
    const grid = asciiGrid(width, height);
    ({ columns, rows, cellWidth, cellHeight } = grid);
    sampleWidth = columns * sampleSize;
    sampleHeight = rows * sampleSize;
    const cellCount = columns * rows;
    marks = new Uint32Array(cellCount);
    bodyGuides = new Uint32Array(cellCount);
    orbitGaps = new Uint8Array(cellCount);
    bodyTypes = new Uint8Array(cellCount);
    cutout = { columns, rows, cellWidth, cellHeight, data: new Uint8Array(cellCount) };
    owners = new Array(cellCount);
    holes = new Uint32Array(cellCount);
    bodyDepths = new Float32Array(cellCount).fill(-Infinity);
    saturnRings = new Uint8Array(cellCount);
    previous = new Uint32Array(cellCount);
    next = new Uint32Array(cellCount);
    changed = new Uint32Array(cellCount);
    lastGlyphCount = 0;
    columnEdges = Array.from({ length: columns + 1 }, (_, index) => Math.round(index * cellWidth * dpr) / dpr);
    rowEdges = Array.from({ length: rows + 1 }, (_, index) => Math.round(index * cellHeight * dpr) / dpr);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    output.setTransform(dpr, 0, 0, dpr, 0, 0);
    output.font = grid.font;
    output.textAlign = "center";
    output.textBaseline = "middle";
    const glyph = output.measureText("o");
    const left = glyph.actualBoundingBoxLeft;
    const right = glyph.actualBoundingBoxRight;
    const ascent = glyph.actualBoundingBoxAscent;
    const descent = glyph.actualBoundingBoxDescent;
    moonGlyphBounds = {
      x: (right - left) / 2,
      y: (descent - ascent) / 2,
      halfWidth: Math.max(1, (left + right) / 2),
      halfHeight: Math.max(1, (ascent + descent) / 2),
    };
    return { sampleWidth, sampleHeight, pixels: new Uint8Array(sampleWidth * sampleHeight * 4) };
  }

  function putBody([x, y], radius, type, opacity, light, flatLight, depth, orbitFootprint, item, state) {
    if (opacity < .30 && !orbitFootprint) return;
    const isMoon = type === satelliteType;
    // Keep single-character bodies visible at distant zoom levels.
    const detailed = state && radius > cellWidth * 1.4;
    let open = false;
    if (detailed) cutout.data.fill(0);
    const diskSquared = (radius + cellWidth * .4) ** 2;
    const ringsSquared = type === 6 ? (radius * saturnRingRadius) ** 2 : 0;
    const diskReach = Math.sqrt(Math.max(diskSquared, ringsSquared));
    const gapX = orbitFootprint ? orbitFootprint[0] + cellWidth * 1.55 : 0;
    const gapY = orbitFootprint ? orbitFootprint[1] + cellHeight * 1.55 : 0;
    const reachX = Math.max(gapX, diskReach);
    const reachY = Math.max(gapY, diskReach);
    const left = Math.max(0, Math.floor((x - reachX) / cellWidth));
    const right = Math.min(columns - 1, Math.floor((x + reachX) / cellWidth));
    const top = Math.max(0, Math.floor((y - reachY) / cellHeight));
    const bottom = Math.min(rows - 1, Math.floor((y + reachY) / cellHeight));
    for (let row = top; row <= bottom; row++) {
      const dy = (row + .5) * cellHeight - y;
      for (let col = left; col <= right; col++) {
        const dx = (col + .5) * cellWidth - x;
        const distance = dx * dx + dy * dy;
        const index = row * columns + col;
        if (orbitFootprint) {
          const alongX = Math.abs(dx) / gapX;
          const alongY = Math.abs(dy) / gapY;
          // Keep tracks out of the ring silhouette even between its brighter arcs.
          if (type === 6 ? Math.max(alongX, alongY) <= 1 : alongX ** 2 + alongY ** 2 <= 1) orbitGaps[index] = 1;
        }
        if (opacity >= .30 && distance <= diskSquared) {
          const cut = detailed ? state.removed(dx / radius, dy / radius, sample, item.light) : 0;
          // Preserve the depth, glyph and owner of the surface behind the opening.
          if (cut === 1) {
            cutout.data[index] = 255;
            open = true;
            continue;
          }
          const surface = depth ? depth.center + depth.radius * Math.sqrt(Math.max(0, 1 - distance / diskSquared)) : Infinity;
          if (surface >= bodyDepths[index]) {
            // A foreground disk also occludes distant single-cell markers.
            if (!depth && distance <= radius * radius) marks[index] = 0;
            bodyTypes[index] = type + 1;
            bodyDepths[index] = surface;
            owners[index] = item.body;
            holes[index] = cut ? interiorGlyph(item, sample, col, row) : 0;
          }
        } else if (distance <= ringsSquared) saturnRings[index] = 1;
      }
    }

    if (radius > cellWidth * (isMoon ? 1.18 : .90) || opacity < .42) return open ? cutout : undefined;
    const col = Math.floor(x / cellWidth);
    const row = Math.floor(y / cellHeight);
    if (col >= 0 && col < columns && row >= 0 && row < rows) {
      const tint = tints[type];
      owners[row * columns + col] = item.body;
      holes[row * columns + col] = 0;
      marks[row * columns + col] = isMoon ? moonMarkerCode(light, flatLight)
        : tint ? styleCode("#", ...tint.rgb) : sunCode;
    }
  }

  function putBodyGuide([x, y], radius, type, strength) {
    if (strength < .04) return;
    const row = Math.floor(y / cellHeight);
    if (row < 0 || row >= rows) return;
    const margin = radius + cellWidth * 1.55;
    const left = Math.floor((x - margin) / cellWidth);
    const right = Math.floor((x + margin) / cellWidth);
    const [red, green, blue] = tints[type]?.rgb ?? (type === 0 ? [255, 178, 105] : moonInk);
    if (left >= 0 && left < columns) {
      bodyGuides[row * columns + left] = styleCode("[", red * strength, green * strength, blue * strength);
    }
    if (right >= 0 && right < columns) {
      bodyGuides[row * columns + right] = styleCode("]", red * strength, green * strength, blue * strength);
    }
  }

  function repaint(dirtyCount, glyphCount) {
    if (!dirtyCount) return;
    const full = dirtyCount > Math.max(100, Math.max(lastGlyphCount, glyphCount) * .54);
    if (full) output.clearRect(0, 0, width, height);
    let activeShade = -1;
    const length = full ? next.length : dirtyCount;
    for (let index = 0; index < length; index++) {
      const cell = full ? index : changed[index];
      const code = next[cell];
      if (!code && (full || !previous[cell])) continue;
      const row = Math.floor(cell / columns);
      const col = cell % columns;
      const x = columnEdges[col];
      const y = rowEdges[row];
      const w = columnEdges[col + 1] - x;
      const h = rowEdges[row + 1] - y;
      if (!full && previous[cell]) output.clearRect(x, y, w, h);
      if (!code) continue;
      if (code >= moonMarkerStart) {
        drawMoonMarker(output, code, x + w / 2, y + h * .54, moonGlyphBounds);
        activeShade = -1;
        continue;
      }
      const shade = code % colorCount;
      if (shade !== activeShade) {
        output.fillStyle = shades[shade];
        activeShade = shade;
      }
      output.fillText(String.fromCharCode(Math.floor(code / colorCount)), x + w / 2, y + h * .54);
    }
  }

  function paint(tracks, globes, bottomUp) {
    const stride = sampleWidth * 4;
    const globeLineStep = bottomUp ? -stride : stride;
    let dirtyCount = 0;
    let glyphCount = 0;

    for (let row = 0; row < rows; row++) {
      const trackStart = row * sampleSize * stride;
      const globeStart = bottomUp ? (sampleHeight - 1 - row * sampleSize) * stride : trackStart;
      for (let col = 0; col < columns; col++) {
        const cell = row * columns + col;
        const mark = marks[cell];
        const type = bodyTypes[cell] - 1;
        const first = globeStart + col * 8;
        const second = first + globeLineStep;
        const a = globes[first + 3];
        const b = globes[first + 7];
        const c = globes[second + 3];
        const d = globes[second + 7];
        const alpha = a + b + c + d;
        const coverage = alpha / maxAlpha;
        let code = 0;

        if (mark && coverage < (mark >= moonMarkerStart ? .53 : .40)) {
          code = mark;
        } else if (coverage >= .025) {
          const scale = 255 / alpha;
          let red, green, blue;
          if (bottomUp) {
            red = (globes[first] + globes[first + 4] + globes[second] + globes[second + 4]) * scale;
            green = (globes[first + 1] + globes[first + 5] + globes[second + 1] + globes[second + 5]) * scale;
            blue = (globes[first + 2] + globes[first + 6] + globes[second + 2] + globes[second + 6]) * scale;
          } else {
            red = (globes[first] * a + globes[first + 4] * b + globes[second] * c + globes[second + 4] * d) / alpha;
            green = (globes[first + 1] * a + globes[first + 5] * b + globes[second + 1] * c + globes[second + 5] * d) / alpha;
            blue = (globes[first + 2] * a + globes[first + 6] * b + globes[second + 2] * c + globes[second + 6] * d) / alpha;
          }

          const brightness = luminance(red, green, blue);
          const ring = type < 0 && saturnRings[cell];
          if (type === 6 || ring) {
            // Vary dot size with light and keep the shader's colour and shadow.
            const glyphs = ring ? ringGlyphs : saturnGlyphs;
            const tone = Math.min(1, (brightness * coverage ** .74 / 205) ** .63);
            const threshold = bayer[(row & 3) * 4 + (col & 3)] / 16 - .47;
            const level = Math.round(tone * (glyphs.length - 1) + threshold);
            if (level > 0) {
              const lift = .62 + .48 * Math.sqrt(coverage);
              code = styleCode(glyphs[level], red * lift, green * lift, blue * lift);
            }
          } else {
            const tone = type === 5 ? Math.max(0, Math.min(1, (brightness - 24) / 162)) : brightness / 255;
            const strength = Math.min(1, (.13 + tone ** .76 * .87) * coverage ** .52);
            code = shadedGlyph(surfaceGlyphs[Math.round(strength * (surfaceGlyphs.length - 1))],
              red, green, blue, brightness, coverage, type);
          }
        } else if (bodyGuides[cell]) {
          code = bodyGuides[cell];
        } else if (tracks && !orbitGaps[cell]) {
          const top = trackStart + col * 8;
          const bottom = top + stride;
          const p = tracks[top + 3];
          const q = tracks[top + 7];
          const r = tracks[bottom + 3];
          const s = tracks[bottom + 7];
          const peak = Math.max(p, q, r, s);
          const intensity = (p + q + r + s) * .5 / maxAlpha + peak * .5 / 255;
          if (intensity >= .032) {
            const pixel = peak === p ? top : peak === q ? top + 4 : peak === r ? bottom : bottom + 4;
            const shade = .24 + intensity * .51;
            const glyph = intensity > .74 ? "+" : intensity > .18 ? ":" : ".";
            code = styleCode(glyph, 10 + tracks[pixel] * shade,
              12 + tracks[pixel + 1] * shade, 16 + tracks[pixel + 2] * shade);
          }
        }

        if (holes[cell] && (mark || coverage >= .025)) code = holes[cell];
        next[cell] = code;
        if (code) glyphCount++;
        if (code !== previous[cell]) changed[dirtyCount++] = cell;
      }
    }

    repaint(dirtyCount, glyphCount);
    [previous, next] = [next, previous];
    lastGlyphCount = glyphCount;
    holes.fill(0);
    marks.fill(0);
    bodyGuides.fill(0);
    orbitGaps.fill(0);
    bodyTypes.fill(0);
    bodyDepths.fill(-Infinity);
    saturnRings.fill(0);
  }

  // Use the last frame's depth winners and glyphs. A hit on a stationary
  // body updates individual cells without a globe draw or pixel readback.
  function eraseCells(item, state, quiet) {
    const chips = [];
    const { point: [x, y], radius } = item;
    if (radius <= cellWidth * 1.4) return chips;
    const left = Math.max(0, Math.floor((x - radius) / cellWidth) - 1);
    const right = Math.min(columns - 1, Math.floor((x + radius) / cellWidth) + 1);
    const top = Math.max(0, Math.floor((y - radius) / cellHeight) - 1);
    const bottom = Math.min(rows - 1, Math.floor((y + radius) / cellHeight) + 1);
    let count = 0;
    const limit = 6;
    let opened = false;
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const cell = row * columns + col;
        const code = previous[cell];
        if (!code || owners[cell] !== item.body) continue;
        const cx = (col + .5) * cellWidth, cy = (row + .5) * cellHeight;
        const cut = state.removed((cx - x) / radius, (cy - y) / radius, sample, item.light);
        if (!cut) continue;
        const replacement = cut === 1 ? 0 : interiorGlyph(item, sample, col, row);
        if (replacement === code) continue;
        output.clearRect(columnEdges[col], rowEdges[row], columnEdges[col + 1] - columnEdges[col],
          rowEdges[row + 1] - rowEdges[row]);
        if (!replacement) opened = true;
        previous[cell] = replacement;
        if (replacement) {
          output.fillStyle = shades[replacement % colorCount];
          output.fillText(String.fromCharCode(Math.floor(replacement / colorCount)), cx, cy + .04 * cellHeight);
        } else lastGlyphCount--;
        if (quiet) continue;
        const slot = count < limit ? count : Math.floor(Math.random() * (count + 1));
        count++;
        if (slot < limit) chips[slot] = {
          x: cx, y: cy, color: shades[code % colorCount] ?? item.body.color,
          glyph: code >= moonMarkerStart ? "o" : String.fromCharCode(Math.floor(code / colorCount)),
        };
      }
    }
    if (opened) invalidate();
    return chips;
  }

  function clear() {
    if (!lastGlyphCount) return;
    output.clearRect(0, 0, width, height);
    previous.fill(0);
    lastGlyphCount = 0;
  }

  return { resize, putBody, putBodyGuide, paint, eraseCells, clear };
}
