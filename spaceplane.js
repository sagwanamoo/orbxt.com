import { asciiGrid, luminance, surfaceGlyphs } from "./ascii.js";

// X-33 F-Loft Rev-F geometry with the 1997 VentureStar concept's unmarked livery.
// Coordinates are span, height and noseward length. The 2.5-unit body length
// sets the 23.2:19.3 span-to-length ratio; the small body flaps reach farther aft.
const x33Mesh = [];
const x33HalfSpan = 2.5 * 23.2 / (2 * 19.3);
const x33Nozzle = { halfWidth: .264, height: .01, aft: -1.254 };
const exhaustEnvelope = [[0, 1], [.08, 1.34], [.26, 1.66], [.55, 1.94], [.82, 2.17], [1, 2.27]];
const exhaustCore = [[0, 1], [.08, 1.18], [.26, 1.43], [.55, 1.59], [.82, 1.70], [1, 1.76]];
const exhaustEnvelopeStops = [
  [0, "#66c9edb0"], [.16, "#67c6efa0"], [.38, "#65b7e466"], [.63, "#61aadd2e"], [.84, "#5a9ed711"], [1, "#5699d300"],
];
const exhaustCoreStops = [
  [0, "#a8f6ff"], [.13, "#a4eaffef"], [.33, "#91d8f7b8"], [.56, "#81c8ef68"], [.76, "#73b9e42e"], [.91, "#6aacdc0d"], [1, "#65a4d800"],
];

function x33Face(color, ...points) {
  x33Mesh.push({ color, points });
}

// Hull stations from the rounded nose cap to the aft bulkhead.
const x33Stations = [
  // z, half-width, crown, keel
  [ 1.25, .052, .063, -.077],
  [ 1.21, .143, .127, -.143],
  [ 1.10, .203, .179, -.176],
  [  .78, .340, .264, -.211],
  [  .40, .486, .329, -.234],
  [ -.04, .651, .356, -.244],
  [ -.48, .813, .354, -.244],
  [ -.89, .880, .338, -.244],
  [-1.08, .818, .301, -.241],
];
const ventureStarSkin = ["#e8e8e6", "#e4e4e2", "#d5d6d6", "#c5c6c6", "#404040", "#333333", "#272727"];
const ventureStarNoseSkin = ["#555659", "#515255", "#494b4f", "#414348", "#373737", "#2d2d2d", "#242424"];
const ventureStarBayDoors = "#c9cacc";

for (const side of [-1, 1]) {
  const point = (x, y, z) => [side * x, y, z];
  const sections = x33Stations.map(([z, width, crown, keel]) => {
    const depth = crown - keel;
    return [
      point(0, crown, z),
      point(width * .47, crown - depth * .035, z),
      point(width * .72, crown - depth * .155, z),
      point(width * .92, crown - depth * .37, z),
      point(width, crown - depth * .66, z),
      point(width * .88, keel + depth * .095, z),
      point(width * .53, keel + depth * .015, z),
      point(0, keel, z),
    ];
  });
  for (const [index, front] of sections.slice(0, -1).entries()) {
    const back = sections[index + 1];
    const skin = index < 2 ? ventureStarNoseSkin : ventureStarSkin;
    skin.forEach((color, strip) => {
      const bayDoor = strip === 0 && index >= 3 && index <= 6;
      x33Face(bayDoor ? ventureStarBayDoors : color, front[strip], back[strip], back[strip + 1], front[strip + 1]);
    });
  }
  x33Face("#484a4f", ...sections[0]);
  x33Face("#2d303b", ...sections.at(-1));

  // Short outboard fins, with an upward dihedral and a darker trailing control surface.
  const leadingRoot = point(.78, -.043, -.42);
  const leadingTip = point(x33HalfSpan, .211, -.99);
  const trailingTip = point(x33HalfSpan - .022, .181, -1.17);
  const trailingRoot = point(.84, -.045, -1.10);
  const elevonRoot = point(.85, -.034, -.96);
  const elevonTip = point(x33HalfSpan - .016, .194, -1.09);
  x33Face("#e2e3e4", leadingRoot, leadingTip, elevonTip, elevonRoot);
  x33Face("#66676b", elevonRoot, elevonTip, trailingTip, trailingRoot);
  x33Face("#333333", leadingRoot, trailingRoot, trailingTip, leadingTip);

  // Tall, nearly upright swept tails close to the centerline.
  const tailRootFront = point(.32, .328, -.57);
  const tailRootBack = point(.32, .271, -1.10);
  const tailTipFront = point(.332, .643, -1.02);
  const tailTipBack = point(.332, .632, -1.29);
  const tailHingeTop = point(.332, .639, -1.19);
  const tailHingeBase = point(.32, .285, -.99);
  x33Face("#e6e6e4", tailRootFront, tailTipFront, tailHingeTop, tailHingeBase);
  x33Face("#66676b", tailHingeBase, tailHingeTop, tailTipBack, tailRootBack);
  x33Face("#aaadb1", tailRootFront, tailRootBack, point(.30, .632, -1.29), point(.30, .643, -1.02));
  x33Face("#c1c2c5", point(.30, .643, -1.02), point(.30, .632, -1.29), tailTipBack, tailTipFront);

  // Twin lower body flaps and the recessed external aerospike fairings.
  const flapRoot = point(.60, -.207, -1.04);
  const flapOuterRoot = point(.84, -.164, -1.05);
  const flapOuterTip = point(.94, -.229, -1.43);
  const flapTip = point(.65, -.252, -1.45);
  x33Face("#44464d", flapRoot, flapOuterRoot, flapOuterTip, flapTip);

  const engineTopInner = point(.013, .063, -1.08);
  const engineTopOuter = point(.278, .063, -1.08);
  const engineLipInner = point(.013, .040, -1.25);
  const engineLipOuter = point(.278, .040, -1.25);
  const engineBaseInner = point(.020, -.121, -1.25);
  const engineBaseOuter = point(.272, -.121, -1.25);
  x33Face("#4b4f58", engineTopInner, engineTopOuter, engineLipOuter, engineLipInner);
  x33Face("#272a32", engineLipInner, engineLipOuter, engineBaseOuter, engineBaseInner);
  x33Face("#41434b", engineBaseInner, engineBaseOuter, point(.272, -.160, -1.23), point(.020, -.160, -1.23));
  x33Face("#363a43", engineTopOuter, point(.278, -.145, -1.08), engineBaseOuter, engineLipOuter);
  x33Face("#999b9f", point(.025, .029, -1.253), point(x33Nozzle.halfWidth, .029, -1.253),
    point(x33Nozzle.halfWidth, -.009, -1.253), point(.025, -.009, -1.253));
}

export function createSpaceplane(canvas) {
  const context = canvas.getContext("2d");
  const raster = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
  const ink = raster.getContext("2d", { willReadFrequently: true });
  const samples = 3;
  let width;
  let height;
  let size;
  let grid;
  let firstColumn;
  let firstRow;
  let dpr;

  function resize() {
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextWidth = canvas.clientWidth;
    const nextHeight = canvas.clientHeight;
    if (dpr === nextDpr && width === nextWidth && height === nextHeight) return;
    dpr = nextDpr;
    width = nextWidth;
    height = nextHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    size = Math.min(94, Math.min(width, height) * .145);
    grid = asciiGrid(width, height);
  }

  function paintAscii(launchThrust, glyphScale, opacity) {
    const { cellWidth, cellHeight, font } = grid;
    const pixels = ink.getImageData(0, 0, raster.width, raster.height).data;
    const pixelScale = dpr * glyphScale;
    const snap = (value) => Math.round(value * pixelScale) / pixelScale;
    context.save();
    context.globalAlpha = opacity;
    context.scale(glyphScale, glyphScale);
    context.font = font;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.shadowColor = "#69c5f280";
    for (let row = 0; row < raster.height; row += samples) {
      for (let col = 0; col < raster.width; col += samples) {
        let alpha = 0;
        let red = 0;
        let green = 0;
        let blue = 0;
        for (let y = row; y < row + samples; y++) {
          for (let x = col; x < col + samples; x++) {
            const index = (y * raster.width + x) * 4;
            const weight = pixels[index + 3];
            alpha += weight;
            red += pixels[index] * weight;
            green += pixels[index + 1] * weight;
            blue += pixels[index + 2] * weight;
          }
        }
        const coverage = alpha / (255 * samples ** 2);
        if (coverage < .035) continue;
        red /= alpha;
        green /= alpha;
        blue /= alpha;
        const lit = Math.sqrt(coverage);
        const plume = green - red > 45 || blue - red > 68;
        if (!plume && coverage < .055) continue;
        const glyphs = plume ? ".,:;+*" : surfaceGlyphs;
        const tone = Math.min(1, plume ? lit : (.08 + luminance(red, green, blue) / 215) * lit);
        const glyph = glyphs[Math.round(tone * (glyphs.length - 1))];
        const lift = 23 + 29 * lit;
        const column = firstColumn + col / samples;
        const line = firstRow + row / samples;
        const x = snap(column * cellWidth);
        const y = snap(line * cellHeight);
        const w = snap((column + 1) * cellWidth) - x;
        const h = snap((line + 1) * cellHeight) - y;
        if (plume) {
          const heat = Math.min(1, Math.max(0, (red - 38) / 112)) * lit;
          context.fillStyle = `rgb(${90 + 151 * heat}, ${171 + 80 * heat}, ${224 + 31 * heat})`;
          const visibility = Math.min(1, (coverage - .035) / .26);
          context.globalAlpha = opacity * visibility * (.35 + .65 * lit);
          context.shadowBlur = heat > .38 ? pixelScale * (.65 + launchThrust) : 0;
          context.fillText(glyph, x + w * .5, y + h * .54);
          context.shadowBlur = 0;
          context.globalAlpha = opacity;
          continue;
        }
        if (coverage >= .36) {
          context.fillStyle = "#090812";
          context.fillRect(x, y, w, h);
        }
        context.fillStyle = `rgb(${red * lit + lift}, ${green * lit + lift}, ${blue * lit + lift})`;
        context.fillText(glyph, x + w * .5, y + h * .54);
      }
    }
    context.restore();
  }

  function paintHull(brush, faces, lineWidth) {
    brush.lineWidth = lineWidth;
    brush.lineJoin = "round";
    brush.strokeStyle = "#454649";
    for (const { color, vertices } of faces) {
      brush.beginPath();
      vertices.forEach(([x, y], index) => index ? brush.lineTo(x, y) : brush.moveTo(x, y));
      brush.closePath();
      brush.fillStyle = color;
      brush.fill();
      brush.stroke();
    }
  }

  function paintExhaustRibbon(project, profile, length, colorStops) {
    const { halfWidth, height, aft } = x33Nozzle;
    const [startX, startY] = project([0, height, aft]);
    const [endX, endY] = project([0, height, aft - length]);
    if (Math.hypot(endX - startX, endY - startY) < .01) return;
    const gradient = ink.createLinearGradient(startX, startY, endX, endY);
    for (const [offset, color] of colorStops) gradient.addColorStop(offset, color);
    const outline = [
      ...profile.map(([step, width]) => project([-halfWidth * width, height, aft - length * step])),
      ...profile.slice().reverse().map(([step, width]) => project([halfWidth * width, height, aft - length * step])),
    ];
    ink.beginPath();
    for (const [index, [x, y]] of outline.entries()) {
      if (index === 0) ink.moveTo(x, y);
      else ink.lineTo(x, y);
    }
    ink.closePath();
    ink.fillStyle = gradient;
    ink.fill();
  }

  function paintAerospikeExhaust(project, thrust, { launchThrust, departure }, modelSize, launchTime) {
    const ramp = Math.min(1, thrust / .23);
    // Ease exhaust expansion at the start of the flyby.
    const clearance = Math.min(1, departure / .022);
    const expansion = .18 + .82 * clearance * (2 - clearance);
    const length = (.72 + 1.65 * thrust + 3.8 * launchThrust) * ramp * expansion;
    const opacity = Math.min(1, thrust * 1.8);
    ink.save();
    ink.globalAlpha = opacity;
    paintExhaustRibbon(project, exhaustEnvelope, length, exhaustEnvelopeStops);
    paintExhaustRibbon(project, exhaustCore, length, exhaustCoreStops);
    if (launchThrust > 0) {
      const { halfWidth, height, aft } = x33Nozzle;
      // Carry the highlights downstream, fading them out before each next pass.
      const jets = 8;
      for (let index = 0; index < jets; index++) {
        const span = halfWidth * (2 * (index + .5) / jets - 1);
        const phase = (launchTime * (.82 + index * .03) + index * .17) % 1;
        const front = .04 + phase * .56;
        const back = front + .16;
        const [startX, startY] = project([span * (1 + front * .68), height, aft - length * front]);
        const [endX, endY] = project([span * (1 + back * .68), height, aft - length * back]);
        const gradient = ink.createLinearGradient(startX, startY, endX, endY);
        gradient.addColorStop(0, "#84e7ff00");
        gradient.addColorStop(.28, "#b5faffde");
        gradient.addColorStop(1, "#6ac6f100");
        ink.globalAlpha = opacity * launchThrust * .36 * Math.sin(Math.PI * phase) ** 2;
        ink.beginPath();
        ink.moveTo(startX, startY);
        ink.lineTo(endX, endY);
        ink.strokeStyle = gradient;
        ink.lineWidth = modelSize * .034;
        ink.stroke();
      }
    }
    ink.restore();
  }

  function paintExhaustGlow(launchThrust, modelSize, cellWidth, cellHeight, opacity) {
    context.save();
    context.globalAlpha = opacity * launchThrust * .52;
    context.filter = `blur(${1.25 + Math.min(4, modelSize * .085)}px)`;
    context.drawImage(raster, firstColumn * cellWidth, firstRow * cellHeight,
      cellWidth * raster.width / samples, cellHeight * raster.height / samples);
    context.restore();
  }

  function draw(flight, project, { modelScale, glyphScale, viewScale, centerWeight, launchTime, occluder }) {
    if (!size) return;
    context.clearRect(0, 0, width, height);
    const opacity = occluder?.visibility ?? 1;
    if (!project || !opacity) return;
    const launchThrust = flight.launchThrust;
    const [centerX, centerY] = project([0, 0, 0]);
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    const faces = x33Mesh.map(({ color, points }) => {
      const vertices = points.map((point) => {
        const projected = project(point);
        const [x, y] = projected;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        return projected;
      });
      const depth = vertices.reduce((sum, vertex) => sum + vertex[2], 0) / vertices.length;
      return { color, vertices, depth };
    }).sort((first, second) => second.depth - first.depth);
    // The asymmetrical hull changes its projected bounds when the camera lags a turn.
    const shiftX = (centerX - (left + right) / 2) * centerWeight;
    const shiftY = (centerY - (top + bottom) / 2) * centerWeight;
    const power = flight.reversing ? 0 : flight.speed / flight.maxSpeed;
    const thrust = Math.max(power, launchThrust * .72);
    const cellWidth = grid.cellWidth * glyphScale;
    const cellHeight = grid.cellHeight * glyphScale;
    const columns = Math.ceil(grid.columns / glyphScale);
    const rows = Math.ceil(grid.rows / glyphScale);
    // Follow the apparent size during the intro and reuse each buffer for several frames.
    const rasterSpan = 6 * size * viewScale * Math.min(1, Math.max(.25, modelScale * 1.5));
    const cropColumns = Math.min(columns, 16 * Math.ceil(rasterSpan / (16 * grid.cellWidth)));
    const cropRows = Math.min(rows, 16 * Math.ceil(rasterSpan / (16 * grid.cellHeight)));
    if (raster.width !== cropColumns * samples) raster.width = cropColumns * samples;
    if (raster.height !== cropRows * samples) raster.height = cropRows * samples;
    firstColumn = Math.max(0, Math.min(columns - cropColumns, Math.floor(centerX / cellWidth - cropColumns / 2)));
    firstRow = Math.max(0, Math.min(rows - cropRows, Math.floor(centerY / cellHeight - cropRows / 2)));
    ink.resetTransform();
    ink.clearRect(0, 0, raster.width, raster.height);
    ink.setTransform(samples / cellWidth, 0, 0, samples / cellHeight,
      (shiftX / cellWidth - firstColumn) * samples, (shiftY / cellHeight - firstRow) * samples);

    if (occluder) {
      const { x, y, radius } = occluder;
      context.save();
      context.beginPath();
      context.rect(0, 0, width, height);
      context.moveTo(x + radius, y);
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.clip("evenodd");
    }
    const modelSize = size * (1 - .32 * flight.framing) * modelScale;
    if (thrust > 0) {
      paintAerospikeExhaust(project, thrust, flight, modelSize, launchTime);
      if (launchThrust > 0) paintExhaustGlow(launchThrust, modelSize, cellWidth, cellHeight, opacity);
    }

    paintHull(ink, faces, .7 * glyphScale);
    paintAscii(launchThrust, glyphScale, opacity);
    if (occluder) context.restore();
  }

  return { resize, draw };
}
