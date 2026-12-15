import { asciiGrid, luminance, surfaceGlyphs } from "./ascii.js";
import { addAircraftFace, addAircraftFoil, addAircraftLoft, aircraftModels } from "./aircraft.js";

// X-33 F-Loft Rev-F geometry with the 1997 VentureStar concept's unmarked livery.
// Coordinates are span, height and noseward length. The 2.5-unit body length
// sets the 23.2:19.3 span-to-length ratio; the small body flaps reach farther aft.
const x33Mesh = [];
const x33HalfSpan = 2.5 * 23.2 / (2 * 19.3);
const x33Nozzle = { halfWidth: .264, height: .01, aft: -1.254 };
const exhaustStyles = {
  aerospike: {
    length: 1, roundness: .16,
    envelope: [[0, 1], [.08, 1.34], [.26, 1.66], [.55, 1.94], [1, 2.27]],
    core: [[0, 1], [.08, 1.18], [.26, 1.43], [.55, 1.59], [1, 1.76]],
    envelopeColors: ["#66c9edb0", "#65b7e466", "#5699d300"], coreColors: ["#a8f6ff", "#91d8f7b8", "#65a4d800"],
  },
  turbofan: {
    length: .34, roundness: .25,
    envelope: [[0, 1], [.25, 1.08], [.68, .93], [1, .21]],
    core: [[0, .78], [.25, .83], [.64, .4], [1, 0]],
    envelopeColors: ["#ed9d5bb0", "#9b654438", "#79573d00"], coreColors: ["#ffcd82db", "#d3844f67", "#9f573500"],
  },
  afterburner: {
    length: .87, roundness: 1,
    envelope: [[0, 1], [.16, 1.18], [.32, 1.14], [.58, .95], [1, .26]],
    core: [[0, .85], [.14, 1], [.27, .24], [.4, .78], [.51, .17], [.63, .57], [.74, .12], [.82, .31], [1, 0]],
    envelopeColors: ["#ec603bc4", "#dd603786", "#a9473200"], coreColors: ["#fff0ac", "#ff994bcf", "#ee543800"],
  },
  rocket: {
    length: .83, roundness: 1,
    envelope: [[0, 1], [.18, 1.28], [.42, 1.6], [.73, 1.52], [1, .55]],
    core: [[0, .91], [.2, .98], [.5, .81], [1, .09]],
    envelopeColors: ["#a585fdbc", "#9574ef66", "#6352c100"], coreColors: ["#cdb9ff", "#a691fad6", "#8e71ed00"],
  },
  sabre: {
    length: .68, roundness: 1,
    envelope: [[0, 1], [.15, 1.05], [.46, 1.27], [.74, 1.18], [1, .26]],
    core: [[0, .92], [.14, .97], [.37, .76], [.57, .56], [1, 0]],
    envelopeColors: ["#75c5f0cf", "#568ed588", "#5374db00"], coreColors: ["#bdeaff", "#79b7ffc6", "#6083e000"],
  },
};

// Hull stations from the rounded nose cap to the aft bulkhead.
// The two doors meet at the crown. The dark thermal shell wraps the leading edge.
const x33Stations = [
  // z, half-width, crown, keel
  [1.263, .008, .014, -.025], [1.248, .061, .071, -.087],
  [1.216, .122, .122, -.132], [1.151, .165, .160, -.155],
  [1.10, .203, .179, -.176], [.78, .340, .264, -.211],
  [.596, .406, .303, -.224], [.583, .412, .306, -.224],
  [.17, .576, .348, -.240], [-.32, .759, .356, -.244],
  [-.746, .877, .346, -.244], [-.760, .881, .344, -.244],
  [-.89, .880, .328, -.244], [-1.070, .824, .304, -.241], [-1.080, .818, .301, -.241],
];
const ventureStarSections = x33Stations.map(([z, width, crown, keel]) => {
  const depth = crown - keel;
  const half = [
    [0, crown, z], [width * .014, crown - depth * .0003, z],
    [width * .487, crown - depth * .038, z], [width * .504, crown - depth * .041, z],
    [width * .74, crown - depth * .166, z], [width * .915, crown - depth * .363, z],
    [width, crown - depth * .658, z], [width * .918, keel + depth * .118, z],
    [width * .60, keel + depth * .025, z], [0, keel, z],
  ];
  return [...half, ...half.slice(1, -1).reverse().map(([x, y, z]) => [-x, y, z])];
});
addAircraftLoft(x33Mesh, ventureStarSections, (station, edge) => {
  const strip = Math.min(edge, 17 - edge);
  if (station <= 3) return strip > 5 ? "#45494f" : "#565a60";
  if (strip >= 6) {
    if (station === 14) return "#4c5155";
    return strip === 6 ? "#54585b" : "#4b4e53";
  }
  if (strip < 3 && station >= 7 && station <= 11) {
    const seam = strip === 0 || strip === 2 || station === 7 || station === 11;
    return seam ? "#92999c" : "#dedfdb";
  }
  return "#dedfd9";
}, { around: 2, along: 3, creases: [6, 12], smooth: true, caps: ["#4c5159", "#39414a"] });

for (const side of [-1, 1]) {
  const point = (x, y, z) => [side * x, y, z];
  addAircraftFoil(x33Mesh, side, [
    [[.738, -.033, -.409], [.824, -.042, -1.112], .076],
    [[x33HalfSpan - .040, .198, -.959], [x33HalfSpan - .046, .181, -1.173], .028],
    [[x33HalfSpan, .204, -1.022], [x33HalfSpan - .018, .179, -1.151], .016],
  ], ["#bec0be", "#deded9", "#a1a4a4", "#454951", "#585d61"], undefined, "#72797d");
  addAircraftFoil(x33Mesh, side, [
    [[.32, .287, -.550], [.32, .261, -1.113], .067],
    [[.336, .629, -1.001], [.339, .618, -1.286], .038],
    [[.336, .645, -1.048], [.339, .632, -1.274], .025],
  ], ["#bec1c0", "#d9d9d3", "#92989a", "#93999e", "#b5babb"], [1, 0, 0], "#626b70");
  addAircraftFoil(x33Mesh, side, [
    [[.61, -.199, -1.035], [.65, -.252, -1.45], .030],
    [[.832, -.165, -1.041], [.94, -.225, -1.43], .027],
  ], ["#6f7378", "#6c7178", "#53585f", "#42454b", "#53575e"]);

  // Two cooled ramps frame the glowing injector slots at the aft end of the fuselage.
  const inner = .019;
  const outer = x33Nozzle.halfWidth + .022;
  const topInner = point(inner, .069, -1.067);
  const topOuter = point(outer, .069, -1.067);
  const lipInner = point(inner, .046, -1.25);
  const lipOuter = point(outer, .046, -1.25);
  const baseInner = point(inner, -.027, -1.25);
  const baseOuter = point(outer, -.027, -1.25);
  addAircraftFace(x33Mesh, { color: "#676b70", finish: "metal" }, topInner, topOuter, lipOuter, lipInner);
  addAircraftFace(x33Mesh, { color: "#82847f", finish: "metal" }, lipInner, lipOuter, baseOuter, baseInner);
  addAircraftFace(x33Mesh, "#55575d", baseInner, baseOuter, point(outer, -.149, -1.147), point(inner, -.149, -1.147));
  addAircraftFace(x33Mesh, "#60626b", topOuter, point(outer, -.149, -1.147), baseOuter, lipOuter);
  for (let slot = 0; slot < 7; slot++) {
    const x = .036 + slot * .034;
    addAircraftFace(x33Mesh, { color: "#242832", hot: true },
      point(x, .026, -1.252), point(x + .024, .026, -1.252),
      point(x + .024, -.012, -1.252), point(x, -.012, -1.252));
    addAircraftFace(x33Mesh, "#8d8c84", point(x + .026, -.025, -1.251),
      point(x + .029, -.025, -1.251), point(x + .025, -.143, -1.158), point(x + .022, -.143, -1.158));
  }
}

export const spaceplaneModels = [
  { id: "venturestar", name: "VentureStar", fuel: "LH2 + LOX", mesh: x33Mesh, exhaust: "aerospike",
    nozzles: [-.145, .145].map((x) => ({ x, y: x33Nozzle.height, z: x33Nozzle.aft, width: .12 })) },
  ...aircraftModels,
];

// Compile the display meshes once. Rounded surfaces carry vertex normals, while
// the sharp edges of wings and thermal panels keep their own face normals.
const hullTriangles = new WeakMap();

function compileHull(mesh) {
  const indices = new Map();
  const vertices = [];
  const triangles = [];
  for (const { color, colors, points, normals, hot, finish } of mesh) {
    const [origin, second, third] = points;
    const [ax, ay, az] = second.map((value, axis) => value - origin[axis]);
    const [bx, by, bz] = third.map((value, axis) => value - origin[axis]);
    const normal = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    const rgb = color && hexColorChannels(color);
    const shades = points.map((_, index) => {
      const [nx, ny, nz] = normals?.[index] ?? normal;
      const length = Math.hypot(nx, ny, nz) || 1;
      const key = (-.42 * nx + .80 * ny + .43 * nz) / length;
      const bounce = (.70 * nx - .16 * ny - .68 * nz) / length;
      const reflection = Math.max(0, (-.39 * nx + .85 * ny + .35 * nz) / length);
      const light = normals
        ? .60 + .43 * Math.max(0, key) + .17 * Math.max(0, bounce)
        : .76 + .25 * Math.abs(key);
      const shine = finish === "metal" ? 32 * reflection ** 12 + 8 * reflection ** 3
        : normals ? 9 * reflection ** 7 : 0;
      return (colors?.[index] ?? rgb).map((channel, axis) =>
        Math.min(255, channel * light + shine * [.86, .94, 1][axis]));
    });
    const corners = points.map((point, index) => {
      const key = point.join(",");
      if (!indices.has(key)) {
        indices.set(key, vertices.length);
        vertices.push(point);
      }
      return { index: indices.get(key), shade: shades[index] };
    });
    for (let corner = 2; corner < corners.length; corner++) {
      triangles.push({ corners: [corners[0], corners[corner - 1], corners[corner]], hot });
    }
  }
  // Model-local +Z points toward the nose.
  const nose = vertices.reduce((best, point, i) =>
    point[2] > vertices[best][2] ? i : best, 0);
  const hull = { vertices, triangles, nose };
  hullTriangles.set(mesh, hull);
  return hull;
}

for (const { mesh } of spaceplaneModels) compileHull(mesh);

function hexColorChannels(color) {
  return color.slice(1, 7).match(/../g).map((part) => parseInt(part, 16));
}

function paintHullTriangle(pixels, depths, width, height, a, b, c, shadeA, shadeB, shadeC) {
  const [ax, ay, az] = a;
  const [bx, by, bz] = b;
  const [cx, cy, cz] = c;
  const area = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (!Number.isFinite(area) || Math.abs(area) < 1e-8) return;
  const startX = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - .5));
  const endX = Math.min(width - 1, Math.floor(Math.max(ax, bx, cx) - .5));
  const startY = Math.max(0, Math.ceil(Math.min(ay, by, cy) - .5));
  const endY = Math.min(height - 1, Math.floor(Math.max(ay, by, cy) - .5));
  const stepA = (by - cy) / area;
  const stepB = (cy - ay) / area;
  const [red, green, blue] = shadeC;
  for (let y = startY; y <= endY; y++) {
    const dx = startX + .5 - cx;
    const dy = y + .5 - cy;
    let wa = stepA * dx + (cx - bx) / area * dy;
    let wb = stepB * dx + (ax - cx) / area * dy;
    for (let x = startX, index = y * width + startX; x <= endX; x++, index++, wa += stepA, wb += stepB) {
      const wc = 1 - wa - wb;
      if (Math.min(wa, wb, wc) < -1e-8) continue;
      const depth = az * wa + bz * wb + cz * wc;
      if (depth > depths[index]) continue;
      depths[index] = depth;
      const pixel = index * 4;
      pixels[pixel] = shadeA[0] * wa + shadeB[0] * wb + red * wc;
      pixels[pixel + 1] = shadeA[1] * wa + shadeB[1] * wb + green * wc;
      pixels[pixel + 2] = shadeA[2] * wa + shadeB[2] * wb + blue * wc;
      pixels[pixel + 3] = 255;
    }
  }
}

for (const style of Object.values(exhaustStyles)) {
  style.hotColor = hexColorChannels(style.coreColors[0]);
}

export function createSpaceplane(canvas, { batchRows = false, maxPixels = Infinity } = {}) {
  const context = canvas.getContext("2d");
  const raster = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
  const ink = raster.getContext("2d", { willReadFrequently: true });
  let width;
  let height;
  let size;
  let grid;
  let firstColumn;
  let firstRow;
  let dpr;
  let hullPixels;
  let hullDepths;

  function resize() {
    const nextWidth = canvas.clientWidth;
    const nextHeight = canvas.clientHeight;
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2,
      Math.max(1, Math.sqrt(maxPixels / (nextWidth * nextHeight))));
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

  function paintAscii(launchThrust, glyphScale, opacity, exhaustPixels, samples, origin) {
    // Rows are painted top down. Find the first visible hull cell along the nose.
    let findEdge = Boolean(origin);
    const { cellWidth, cellHeight, font } = grid;
    const pixels = hullPixels;
    const pixelScale = dpr * glyphScale;
    const snap = (value) => Math.round(value * pixelScale) / pixelScale;
    context.save();
    context.globalAlpha = opacity;
    context.scale(glyphScale, glyphScale);
    context.font = font;
    context.textAlign = "center";
    context.textBaseline = "middle";
    // A close dish can cover tens of thousands of cells. Draw contiguous
    // stretches of similar metal in a single run, keeping every ASCII glyph.
    let run = "";
    let start, end, runRed, runGreen, runBlue;
    // Match the font's advance to the grid so long runs do not drift.
    const group = batchRows && !exhaustPixels;
    const advance = group ? context.measureText("M").width : cellWidth;
    const stretch = advance > 0 ? cellWidth / advance : 1;
    if (group) context.scale(stretch, 1);
    function flushRun(line) {
      const x = snap(start * cellWidth);
      const y = snap(line * cellHeight);
      const w = snap(end * cellWidth) - x;
      const h = snap((line + 1) * cellHeight) - y;
      context.fillStyle = "#000";
      context.fillRect(x / stretch, y, w / stretch, h);
      context.fillStyle = `rgb(${runRed}, ${runGreen}, ${runBlue})`;
      context.fillText(run, (x + w * .5) / stretch, y + h * .54);
      run = "";
    }
    for (let row = 0; row < raster.height; row += samples) {
      const line = firstRow + row / samples;
      for (let col = 0; col < raster.width; col += samples) {
        let alpha = 0;
        let red = 0;
        let green = 0;
        let blue = 0;
        let exhaustAlpha = 0;
        let exhaustRed = 0;
        let exhaustGreen = 0;
        let exhaustBlue = 0;
        for (let y = row; y < row + samples; y++) {
          for (let x = col; x < col + samples; x++) {
            const index = (y * raster.width + x) * 4;
            const weight = pixels[index + 3];
            alpha += weight;
            red += pixels[index] * weight;
            green += pixels[index + 1] * weight;
            blue += pixels[index + 2] * weight;
            if (exhaustPixels) {
              const exposed = exhaustPixels[index + 3] * (1 - weight / 255);
              exhaustAlpha += exposed;
              exhaustRed += exhaustPixels[index] * exposed;
              exhaustGreen += exhaustPixels[index + 1] * exposed;
              exhaustBlue += exhaustPixels[index + 2] * exposed;
            }
          }
        }
        const plume = exhaustAlpha > alpha;
        if (plume) {
          alpha = exhaustAlpha;
          red = exhaustRed;
          green = exhaustGreen;
          blue = exhaustBlue;
        }
        const coverage = alpha / (255 * samples ** 2);
        if (coverage < .035) continue;
        red /= alpha;
        green /= alpha;
        blue /= alpha;
        const lit = Math.sqrt(coverage);
        if (!plume && coverage < .055) continue;
        const glyphs = plume ? ".,:;+*" : surfaceGlyphs;
        const column = firstColumn + col / samples;
        if (findEdge && !plume && coverage >= .22 &&
          Math.abs((column + .5) * cellWidth * glyphScale - origin[0]) <= cellWidth * glyphScale) {
          origin[1] = snap(line * cellHeight) * glyphScale;
          findEdge = false;
        }
        // Shade the silhouette with the same coverage-based glyphs as the surface.
        // Use ordered variation in the character grid to break up flat color bands.
        const grain = (((column + 2 * line) % 4) - 1.5) * .023;
        const tone = plume ? lit : Math.max(0, Math.min(1, (.06 + luminance(red, green, blue) / 310) * lit + grain));
        const glyph = glyphs[Math.round(tone * (glyphs.length - 1))];
        if (!plume) {
          const lift = 19 + 25 * lit;
          red = red * lit + lift;
          green = green * lit + lift;
          blue = blue * lit + lift;
        }
        if (group && coverage === 1) {
          if (run && (end !== column || Math.abs(red - runRed) > 5
            || Math.abs(green - runGreen) > 5 || Math.abs(blue - runBlue) > 5)) flushRun(line);
          if (!run) {
            start = column;
            runRed = Math.round(red);
            runGreen = Math.round(green);
            runBlue = Math.round(blue);
          }
          end = column + 1;
          run += glyph;
          continue;
        }
        if (run) flushRun(line);
        const x = snap(column * cellWidth) / stretch;
        const y = snap(line * cellHeight);
        const w = snap((column + 1) * cellWidth) / stretch - x;
        const h = snap((line + 1) * cellHeight) - y;
        if (plume) {
          context.fillStyle = `rgb(${red}, ${green}, ${blue})`;
          const visibility = Math.min(1, (coverage - .035) / .26);
          context.globalAlpha = opacity * visibility * (.35 + .65 * lit);
          context.shadowColor = context.fillStyle;
          context.shadowBlur = lit > .60 ? pixelScale * (.65 + launchThrust) : 0;
          context.fillText(glyph, x + w * .5, y + h * .54);
          context.shadowBlur = 0;
          context.globalAlpha = opacity;
          continue;
        }
        if (coverage >= .36) {
          context.fillStyle = "#000";
          context.fillRect(x, y, w, h);
        }
        context.fillStyle = `rgb(${red}, ${green}, ${blue})`;
        context.fillText(glyph, x + w * .5, y + h * .54);
      }
      if (run) flushRun(line);
    }
    context.restore();
  }

  function paintExhaust(project, { x, y, z, width }, style, thrust, { launchThrust, departure }) {
    const ramp = Math.min(1, thrust / .23);
    const clearance = Math.min(1, departure / .022);
    const expansion = .18 + .82 * clearance * (2 - clearance);
    const length = (.72 + 1.65 * thrust + 3.8 * launchThrust) * ramp * expansion * style.length;
    const [startX, startY] = project([x, y, z]);
    const [endX, endY] = project([x, y, z - length]);
    if (Math.hypot(endX - startX, endY - startY) < .01) return;

    function paintRibbon(profile, colors) {
      const gradient = ink.createLinearGradient(startX, startY, endX, endY);
      gradient.addColorStop(0, colors[0]);
      gradient.addColorStop(.42, colors[1]);
      gradient.addColorStop(1, colors[2]);
      ink.fillStyle = gradient;

      // Crossed ribbons keep a round jet visible as the camera banks.
      for (const [span, rise] of [[width, 0], [0, width * style.roundness]]) {
        const outline = [
          ...profile.map(([step, radius]) => project([x - span * radius, y - rise * radius, z - length * step])),
          ...profile.slice().reverse().map(([step, radius]) => project([x + span * radius, y + rise * radius, z - length * step])),
        ];
        ink.beginPath();
        ink.moveTo(outline[0][0], outline[0][1]);
        for (const [px, py] of outline.slice(1)) ink.lineTo(px, py);
        ink.closePath();
        ink.fill();
      }
    }

    ink.save();
    ink.globalAlpha = Math.min(1, thrust * 1.8);
    paintRibbon(style.envelope, style.envelopeColors);
    paintRibbon(style.core, style.coreColors);
    ink.restore();
  }

  function paintExhaustGlow(launchThrust, modelSize, cellWidth, cellHeight, opacity, samples) {
    context.save();
    context.globalAlpha = opacity * launchThrust * .52;
    context.filter = `blur(${1.25 + Math.min(4, modelSize * .085)}px)`;
    context.drawImage(raster, firstColumn * cellWidth, firstRow * cellHeight,
      cellWidth * raster.width / samples, cellHeight * raster.height / samples);
    context.restore();
  }

  function draw(flight, project, { model = spaceplaneModels[0], modelScale, glyphScale,
    viewScale, centerWeight, occluder, fitHull, samples = 3, opacity = occluder?.visibility ?? 1 }) {
    if (!size) return;
    context.clearRect(0, 0, width, height);
    if (!project || !opacity) return;
    const launchThrust = flight.launchThrust;
    const [centerX, centerY] = project([0, 0, 0]);
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    // Depth testing at each ASCII subsample keeps intersecting parts in order as the camera rotates.
    const { vertices, triangles, nose } = hullTriangles.get(model.mesh) ?? compileHull(model.mesh);
    const projected = vertices.map((point) => {
      const vertex = project(point);
      if (!vertex) return;
      const [x, y] = vertex;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      return vertex;
    });
    if (left === Infinity) return;
    // The asymmetrical hull changes its projected bounds when the camera lags a turn.
    const shiftX = (centerX - (left + right) / 2) * centerWeight;
    let shiftY = (centerY - (top + bottom) / 2) * centerWeight;
    // Leave room between the silhouette and the cross at high zoom.
    if (flight.active && centerWeight === 1) {
      shiftY = Math.max(shiftY, height * .56 - (flight.canvasShift || 0) - top);
    }
    if (flight.active) {
      const [x, y] = projected[nose];
      flight.pulseOrigin = [x + shiftX, y + shiftY];
    }
    const power = flight.reversing ? 0 : flight.speed / flight.maxSpeed;
    const thrust = Math.max(power, launchThrust * .72);
    const cellWidth = grid.cellWidth * glyphScale;
    const cellHeight = grid.cellHeight * glyphScale;
    const columns = Math.ceil(grid.columns / glyphScale);
    const rows = Math.ceil(grid.rows / glyphScale);
    // Follow the apparent size during the intro and reuse each buffer for several frames.
    const rasterSpan = fitHull
      ? (Math.max(right - left, bottom - top) + 2 * Math.max(cellWidth, cellHeight)) / glyphScale
      : 6 * size * viewScale * Math.min(1, Math.max(.25, modelScale * 1.5));
    const cropColumns = Math.min(columns, 16 * Math.ceil(rasterSpan / (16 * grid.cellWidth)));
    const cropRows = Math.min(rows, 16 * Math.ceil(rasterSpan / (16 * grid.cellHeight)));
    if (raster.width !== cropColumns * samples) raster.width = cropColumns * samples;
    if (raster.height !== cropRows * samples) raster.height = cropRows * samples;
    const rasterCenterX = fitHull ? (left + right) / 2 + shiftX : centerX;
    const rasterCenterY = fitHull ? (top + bottom) / 2 + shiftY : centerY;
    firstColumn = Math.max(0, Math.min(columns - cropColumns, Math.floor(rasterCenterX / cellWidth - cropColumns / 2)));
    firstRow = Math.max(0, Math.min(rows - cropRows, Math.floor(rasterCenterY / cellHeight - cropRows / 2)));
    const sampleCount = raster.width * raster.height;
    if (hullDepths?.length !== sampleCount) {
      hullDepths = new Float64Array(sampleCount);
      hullPixels = new Uint8ClampedArray(sampleCount * 4);
    }
    hullDepths.fill(Infinity);
    hullPixels.fill(0);
    const scaleX = samples / cellWidth;
    const scaleY = samples / cellHeight;
    const offsetX = shiftX * scaleX - firstColumn * samples;
    const offsetY = shiftY * scaleY - firstRow * samples;
    const screen = projected.map((vertex) => vertex && [
      vertex[0] * scaleX + offsetX, vertex[1] * scaleY + offsetY, vertex[2],
    ]);

    if (occluder) {
      const { x, y, radius } = occluder;
      context.save();
      context.beginPath();
      context.rect(0, 0, width, height);
      context.moveTo(x + radius, y);
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.clip("evenodd");
    }
    let exhaustPixels;
    const style = exhaustStyles[model.exhaust];
    if (thrust > 0) {
      ink.resetTransform();
      ink.clearRect(0, 0, raster.width, raster.height);
      ink.setTransform(scaleX, 0, 0, scaleY, offsetX, offsetY);
      for (const nozzle of model.nozzles) {
        paintExhaust(project, nozzle, style, thrust, flight);
      }
      if (launchThrust > 0) {
        const modelSize = size * (1 - .32 * flight.framing) * modelScale;
        paintExhaustGlow(launchThrust, modelSize, cellWidth, cellHeight, opacity, samples);
      }
      exhaustPixels = ink.getImageData(0, 0, raster.width, raster.height).data;
    }

    const heat = Math.min(.90, thrust * 1.5);
    const heatShade = (shade) => shade.map((channel, axis) => channel + (style.hotColor[axis] - channel) * heat);
    for (const { corners: [a, b, c], hot } of triangles) {
      // A close fly-through can put a vertex beyond the projection limit.
      if (!screen[a.index] || !screen[b.index] || !screen[c.index]) continue;
      const heated = hot && heat > 0;
      paintHullTriangle(hullPixels, hullDepths, raster.width, raster.height,
        screen[a.index], screen[b.index], screen[c.index],
        heated ? heatShade(a.shade) : a.shade, heated ? heatShade(b.shade) : b.shade, heated ? heatShade(c.shade) : c.shade);
    }
    paintAscii(launchThrust, glyphScale, opacity, exhaustPixels, samples,
      flight.active ? flight.pulseOrigin : undefined);
    if (occluder) context.restore();
  }

  return { resize, draw };
}
