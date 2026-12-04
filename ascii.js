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
const hiddenMoonFlag = 4096;
const outlinedMoonFlag = 8192;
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
const hiddenMoonInk = [120, 207, 253];
const moonCode = styleCode("o", ...moonInk);
const moonRimInk = [229, 252, 255];
const hiddenMoonRimInk = [156, 233, 255];
const moonMarkerColors = { light: [227, 252, 255], shadow: [43, 57, 91] };
const hiddenMarkerColors = { light: hiddenMoonInk, shadow: [38, 65, 106] };

function moonMarkerCode([x, y, z], flatLight, hidden, outlined = false) {
  const direction = Math.round(Math.atan2(-y, x) * 8 / Math.PI) & 15;
  const phase = Math.round((1 - z) * 7.5);
  const relief = Math.round(flatLight * 15);
  // Store the lighting in the cell code so rotation invalidates its glyph.
  return moonMarkerStart + Number(outlined) * outlinedMoonFlag + Number(hidden) * hiddenMoonFlag
    + relief * 256 + phase * 16 + direction;
}

function drawMoonMarker(context, code, x, y, bounds) {
  const marker = code - moonMarkerStart;
  const hidden = (marker & hiddenMoonFlag) !== 0;
  const { light, shadow } = hidden ? hiddenMarkerColors : moonMarkerColors;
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
  if (marker & outlinedMoonFlag) {
    // Keep the new stroke inside the original glyph's bounds and leave the
    // phase gradient over it so the interior shadow keeps its original ink.
    context.save();
    context.beginPath();
    context.rect(centerX - bounds.halfWidth, centerY - bounds.halfHeight,
      bounds.halfWidth * 2, bounds.halfHeight * 2);
    context.clip();
    context.lineWidth = .9;
    context.globalAlpha *= 1 - .22 * relief;
    context.strokeStyle = hidden ? "#91dafe" : "#c0f8ff";
    context.strokeText("o", x, y);
    context.restore();
  }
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
    stars.push({ direction: [x, y, z], ink: `rgba(${color},${opacity.toFixed(3)})`,
      wideInk: `rgba(${color},${wideOpacity.toFixed(3)})`, extra, glyph: spark ? "+" : light > .944 ? "*" : "." });
  }
  return stars;
}

export function createAsciiSky(canvas) {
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

  function draw(view, { yaw, elevation, panX, panY, flightPosition, flightDust = 0 }, roll, reducedMotion, focal, perspective, wide) {
    const dust = reducedMotion ? 0 : flightDust;
    const dustOrigin = dust > 0 ? flightPosition : undefined;
    if (yaw === lastYaw && elevation === lastElevation && roll === lastRoll && focal === lastFocal
      && perspective === lastPerspective && wide === lastWide && panX === lastPanX && panY === lastPanY
      && dustOrigin === lastDustOrigin && dust === lastDust) return;
    lastYaw = yaw;
    lastElevation = elevation;
    lastRoll = roll;
    lastFocal = focal;
    lastPerspective = perspective;
    lastWide = wide;
    lastPanX = panX;
    lastPanY = panY;
    lastDustOrigin = dustOrigin;
    lastDust = dust;
    sky.clearRect(0, 0, width, height);
    for (const { direction, ink, wideInk, extra, glyph } of stars) {
      if (extra && !wide) break;
      const [right, up, depth] = view(direction);
      const forward = flightProjectionDepth(right, up, -depth, perspective);
      if (forward <= 0) continue;
      const x = width / 2 + panX + right * focal / forward;
      const y = height / 2 + panY - up * focal / forward;
      if (x < -4 || x > width + 4 || y < -4 || y > height + 4) continue;
      sky.fillStyle = wide ? wideInk : ink;
      sky.shadowBlur = glyph === "+" ? 2 * dpr : 0;
      sky.fillText(glyph, x, y);
    }
    if (dustOrigin) drawDust(view, dustOrigin, dust, focal, perspective);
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
          sky.globalAlpha = strength * near * far * .48;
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

export function createAsciiRenderer(canvas) {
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
  let moonContours;
  let bodyGuides;
  let orbitGaps;
  let bodyTypes;
  let bodyDepths;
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
    moonContours = new Uint32Array(cellCount);
    bodyGuides = new Uint32Array(cellCount);
    orbitGaps = new Uint8Array(cellCount);
    bodyTypes = new Uint8Array(cellCount);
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

  function putBody([x, y], radius, type, opacity, light, flatLight, depth) {
    if (opacity < .30) return;
    const isMoon = type === satelliteType;
    const gap = radius + cellWidth * (isMoon ? 1.05 : 1.75);
    const gapSquared = gap * gap;
    const diskSquared = (radius + cellWidth * .4) ** 2;
    const ringsSquared = type === 6 ? (radius * saturnRingRadius) ** 2 : 0;
    const reach = Math.max(gap, Math.sqrt(ringsSquared));
    const left = Math.max(0, Math.floor((x - reach) / cellWidth));
    const right = Math.min(columns - 1, Math.floor((x + reach) / cellWidth));
    const top = Math.max(0, Math.floor((y - reach) / cellHeight));
    const bottom = Math.min(rows - 1, Math.floor((y + reach) / cellHeight));
    for (let row = top; row <= bottom; row++) {
      const dy = (row + .5) * cellHeight - y;
      for (let col = left; col <= right; col++) {
        const dx = (col + .5) * cellWidth - x;
        const distance = dx * dx + dy * dy;
        const index = row * columns + col;
        if (distance <= gapSquared) orbitGaps[index] = 1;
        if (distance <= diskSquared) {
          const surface = depth ? depth.center + depth.radius * Math.sqrt(Math.max(0, 1 - distance / diskSquared)) : Infinity;
          if (surface >= bodyDepths[index]) {
            bodyTypes[index] = type + 1;
            bodyDepths[index] = surface;
          }
        }
        else if (distance <= ringsSquared) saturnRings[index] = 1;
      }
    }

    if ((depth && !isMoon) || radius > cellWidth * (isMoon ? 1.18 : .90) || opacity < .42) return;
    const col = Math.floor(x / cellWidth);
    const row = Math.floor(y / cellHeight);
    if (col >= 0 && col < columns && row >= 0 && row < rows) {
      const tint = tints[type];
      marks[row * columns + col] = isMoon ? moonMarkerCode(light, flatLight, false)
        : tint ? styleCode("#", ...tint.rgb) : moonCode;
    }
  }

  function putMoonContour([x, y], radius, hidden, light, flatLight) {
    if (radius <= cellWidth * 1.18) {
      const col = Math.floor(x / cellWidth);
      const row = Math.floor(y / cellHeight);
      if (col >= 0 && col < columns && row >= 0 && row < rows) {
        moonContours[row * columns + col] = moonMarkerCode(light, flatLight, hidden, true);
      }
      return;
    }

    // Trace the original silhouette on the same character grid as the globe.
    const halfCell = Math.hypot(cellWidth, cellHeight) / 2;
    const outer = radius + halfCell * .35;
    const innerSquared = Math.max(0, radius - halfCell) ** 2;
    const outerSquared = outer * outer;
    const left = Math.max(0, Math.floor((x - outer) / cellWidth));
    const right = Math.min(columns - 1, Math.floor((x + outer) / cellWidth));
    const top = Math.max(0, Math.floor((y - outer) / cellHeight));
    const bottom = Math.min(rows - 1, Math.floor((y + outer) / cellHeight));
    const rim = hidden ? hiddenMoonRimInk : moonRimInk;
    const code = styleCode(hidden ? ":" : "+", ...rim.map(channel => channel * (1 - .22 * flatLight)));
    for (let row = top; row <= bottom; row++) {
      const dy = (row + .5) * cellHeight - y;
      for (let col = left; col <= right; col++) {
        const dx = (col + .5) * cellWidth - x;
        const distance = dx * dx + dy * dy;
        if (distance >= innerSquared && distance <= outerSquared) {
          moonContours[row * columns + col] = code;
        }
      }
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

        // The contour stays legible over the depth-sorted planet pixels.
        if (moonContours[cell]) {
          code = moonContours[cell];
        } else if (mark && coverage < (mark >= moonMarkerStart ? .53 : .40)) {
          code = mark;
        } else if (bodyGuides[cell]) {
          code = bodyGuides[cell];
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

        next[cell] = code;
        if (code) glyphCount++;
        if (code !== previous[cell]) changed[dirtyCount++] = cell;
      }
    }

    repaint(dirtyCount, glyphCount);
    [previous, next] = [next, previous];
    lastGlyphCount = glyphCount;
    marks.fill(0);
    moonContours.fill(0);
    bodyGuides.fill(0);
    orbitGaps.fill(0);
    bodyTypes.fill(0);
    bodyDepths.fill(-Infinity);
    saturnRings.fill(0);
  }

  return { resize, putBody, putMoonContour, putBodyGuide, paint };
}
