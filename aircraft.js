import { importedBirdOfPreyMesh, importedDcxMesh, importedSr71Mesh } from "./aircraft-assets.js";

// Display geometry uses span, height, and noseward length.
const aircraftDifference = (a, b) => a.map((component, axis) => component - b[axis]);
const aircraftDistance = (a, b) => Math.hypot(...aircraftDifference(a, b));

export function addAircraftFace(mesh, skin, ...points) {
  const material = typeof skin === "string" ? { color: skin } : skin;
  mesh.push({ ...material, points });
}

// Shape-preserving Hermite interpolation keeps close stations, such as a
// window frame or a lip, from producing bumps in the longer adjoining panel.
function aircraftCurve(before, start, end, after, t) {
  if (!t) return start;
  const length = aircraftDistance(start, end);
  if (length < 1e-8) return start;
  const previousLength = Math.max(1e-8, aircraftDistance(before, start));
  const nextLength = Math.max(1e-8, aircraftDistance(end, after));
  const tangent = (a, b) => a * b > 0 ? 2 * a * b / (a + b) : 0;
  const fromWeight = t * (1 - t) ** 2;
  const toWeight = -(t ** 2) * (1 - t);
  const mix = t ** 2 * (3 - 2 * t);
  return start.map((value, axis) => {
    const slope = (end[axis] - value) / length;
    const from = before === start ? slope : tangent((value - before[axis]) / previousLength, slope);
    const to = end === after ? slope : tangent(slope, (after[axis] - end[axis]) / nextLength);
    return value + (end[axis] - value) * mix + length * (fromWeight * from + toWeight * to);
  });
}

function aircraftRingNormal(rings, centers, row, edge, creaseSide, inward) {
  const ring = rings[row];
  const point = ring[edge];
  const behind = creaseSide > 0 ? point : ring[(edge + ring.length - 1) % ring.length];
  const ahead = creaseSide < 0 ? point : ring[(edge + 1) % ring.length];
  const [ax, ay, az] = aircraftDifference(ahead, behind);
  const [bx, by, bz] = aircraftDifference(rings[Math.min(row + 1, rings.length - 1)][edge],
    rings[Math.max(0, row - 1)][edge]);
  const normal = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  const radial = aircraftDifference(point, centers[row]);
  const direction = normal.reduce((sum, component, axis) => sum + component * radial[axis], 0);
  return (direction < 0) !== inward ? normal.map((component) => -component) : normal;
}

export function addAircraftLoft(mesh, rings, skin, {
  caps = ["#9da4a8", "#353b42"], around = 1, along = 1, creases = [], smooth = false, inward = false,
} = {}) {
  const baseRings = rings.map((ring) => ring.flatMap((point, edge) => {
    const at = (offset) => ring[(edge + offset + ring.length) % ring.length];
    const left = creases.includes(edge) ? point : at(-1);
    const right = creases.includes((edge + 1) % ring.length) ? at(1) : at(2);
    return Array.from({ length: around }, (_, step) => aircraftCurve(left, point, at(1), right, step / around));
  }));
  const samples = [];
  const stations = [];
  for (let row = 1; row < baseRings.length; row++) {
    const start = baseRings[row - 1];
    const end = baseRings[row];
    const before = baseRings[Math.max(0, row - 2)];
    const after = baseRings[Math.min(baseRings.length - 1, row + 1)];
    for (let step = 0; step < along; step++) {
      samples.push(start.map((point, edge) => aircraftCurve(before[edge], point, end[edge], after[edge], step / along)));
      stations.push(row);
    }
  }
  samples.push(baseRings.at(-1));

  const hard = new Set(creases.map((edge) => edge * around));
  const centers = smooth && samples.map((ring) =>
    [0, 1, 2].map((axis) => ring.reduce((sum, point) => sum + point[axis], 0) / ring.length));
  const surfaceNormals = smooth && samples.map((ring, row) => ring.map((_, edge) =>
    aircraftRingNormal(samples, centers, row, edge, 0, inward)));
  const normalAt = (row, edge, side) => hard.has(edge)
    ? aircraftRingNormal(samples, centers, row, edge, side, inward) : surfaceNormals[row][edge];
  for (let row = 0; row < stations.length; row++) {
    const front = samples[row];
    const back = samples[row + 1];
    for (let edge = 0; edge < front.length; edge++) {
      const next = (edge + 1) % front.length;
      const material = skin(stations[row], Math.floor(edge / around), edge % around);
      const points = [front[edge], back[edge], back[next], front[next]];
      addAircraftFace(mesh, material, ...points);
      if (smooth) mesh.at(-1).normals = [
        normalAt(row, edge, 1), normalAt(row + 1, edge, 1),
        normalAt(row + 1, next, -1), normalAt(row, next, -1),
      ];
    }
  }
  if (caps[0]) addAircraftFace(mesh, caps[0], ...samples[0]);
  if (caps[1]) addAircraftFace(mesh, caps[1], ...samples.at(-1));
}

function aircraftEllipse(x, y, z, width, height, count = 16) {
  return Array.from({ length: count }, (_, edge) => {
    const angle = edge * 2 * Math.PI / count;
    return [x + width * Math.cos(angle), y + height * Math.sin(angle), z];
  });
}

function addAircraftPod(mesh, x, y, stations, colorAt, caps) {
  const rings = stations.map(([z, width, height]) => aircraftEllipse(x, y, z, width, height, 32));
  addAircraftLoft(mesh, rings, colorAt, { caps, along: 2, smooth: true });
}

function addAircraftRim(mesh, x, y, z, width, height, depth, hot = false) {
  const ring = (scale, offset) => aircraftEllipse(x, y, z + depth * offset, width * scale, height * scale, 32);
  const outside = ring(1, .08);
  const shoulder = ring(.985, -.06);
  const lip = ring(.91, -.10);
  const inner = ring(.835, 0);
  const throat = ring(.57, 1);
  const metal = (color) => ({ color, finish: "metal" });
  addAircraftLoft(mesh, [outside, shoulder, lip, inner], (station) =>
    metal(station === 1 ? "#82888b" : "#b0b6b6"), { caps: [null, null], smooth: true });
  addAircraftLoft(mesh, [inner, ring(.799, .21), ring(.68, .47), throat], (station, edge) => {
    const fluted = hot && Math.floor(edge / 2) % 2 === 0;
    return metal(fluted ? (station === 1 ? "#746861" : "#464146") : "#373d43");
  }, { caps: [null, null], smooth: true, inward: true });
  addAircraftFace(mesh, { color: "#21272e", hot }, ...throat);
}

// Each section is a leading point, a trailing point, and a thickness.
// A spanwise section can also change the colors outboard of a hinge or break.
export function addAircraftFoil(mesh, side, sections, skin, thicknessAxis = [0, 1, 0], seams = false) {
  const profile = [
    [0, 0, 0], [.017, .24, 0], [.058, .43, 0], [.14, .58, 0],
    [.28, .62, 1], [.47, .53, 1], [.69, .37, 1], [.754, .29, 1], [.766, .28, 2],
    [.88, .145, 2], [.98, .022, 2], [1, 0, 3], [.91, -.064, 3],
    [.71, -.190, 3], [.47, -.340, 4], [.27, -.380, 4], [.10, -.307, 4], [.027, -.173, 4],
  ];
  const rings = sections.map(([leading, trailing, thickness]) =>
    profile.map(([chord, camber]) => leading.map((value, axis) => {
      const part = value + (trailing[axis] - value) * chord + thicknessAxis[axis] * thickness * camber;
      return axis === 0 ? side * part : part;
    })));
  addAircraftLoft(mesh, rings, (station, edge) => {
    if (seams && edge === 7) return seams;
    return (sections[station][3] ?? skin)[profile[edge][2]];
  }, { smooth: true, creases: [11], caps: [skin[3], skin[3]] });
}

// The imported Bird of Prey has its nozzle between the swept rear surfaces.
const birdOfPreyMesh = importedBirdOfPreyMesh;
const birdOfPreyNozzle = { x: 0, y: .027, z: -1.082, width: .077 };
addAircraftFace(birdOfPreyMesh, { color: "#22272b", hot: true },
  ...aircraftEllipse(birdOfPreyNozzle.x, birdOfPreyNozzle.y, -1.066, .055, .032));

// SR-71A flight exhausts sit inside the two ejectors of the imported mesh.
const sr71Mesh = importedSr71Mesh;
const sr71EngineSpan = .423;
const sr71EngineHeight = .017;
const sr71Nozzles = [-sr71EngineSpan, sr71EngineSpan].map((x) => ({
  x, y: sr71EngineHeight, z: -1.402, width: .072,
}));
for (const { x, y } of sr71Nozzles) {
  addAircraftFace(sr71Mesh, { color: "#202326", hot: true }, ...aircraftEllipse(x, y, -1.367, .060, .059));
}

// The imported DC-X airframe leaves four mounts for the display engine bells.
const dcxMesh = importedDcxMesh;
const dcxNozzles = [];
for (const side of [-1, 1]) {
  for (const vertical of [-1, 1]) {
    const x = side * .195;
    const y = vertical * .195;
    addAircraftPod(dcxMesh, x, y, [
      [-1.254, .052, .052], [-1.332, .065, .065], [-1.359, .079, .079],
      [-1.437, .092, .092], [-1.51, .108, .108],
    ], (station, edge) => ({
      color: station === 2 ? "#a18b6d" : Math.floor(edge / 2) % 2 ? "#827a6f" : "#75736e",
      finish: "metal",
    }), [null, null]);
    addAircraftRim(dcxMesh, x, y, -1.51, .108, .108, .055, true);
    dcxNozzles.push({ x, y, z: -1.513, width: .087 });
  }
}

// Skylon D1. A slim uncrewed aeroshell, forward canards and wingtip nacelles.
const skylonMesh = [];
const skylonEngineSpan = .48;
const skylonEngineHeight = -.019;
addAircraftPod(skylonMesh, 0, 0, [
  [1.68, .003, .004], [1.652, .023, .022], [1.56, .055, .054],
  [1.27, .097, .105], [1.156, .105, .115], [1.145, .106, .116],
  [.65, .118, .128], [.305, .122, .131], [.292, .122, .131], [-.241, .123, .130],
  [-.255, .123, .130], [-.742, .118, .122], [-.758, .118, .121],
  [-1.20, .086, .094], [-1.47, .051, .057], [-1.59, .027, .031], [-1.634, .009, .011],
], (station, edge) => {
  const deck = edge >= 3 && edge < 13;
  if (deck && (station === 8 || station === 10 || (station === 9 && [3, 7, 8, 12].includes(edge)))) {
    return "#5d676e";
  }
  if (deck && station === 9) return "#9da7ab";
  if (station <= 5 || station > 12) return "#555e66";
  return edge < 16 ? "#778189" : "#515963";
});
for (const side of [-1, 1]) {
  addAircraftFoil(skylonMesh, side, [
    [[.094, -.023, .285], [.102, -.029, -.559], .089],
    [[.176, -.023, .176], [.174, -.028, -.551], .064],
    [[.474, -.024, -.229], [.474, -.026, -.533], .042],
  ], ["#7d8c94", "#858f95", "#747e85", "#515b64", "#646f79"], undefined, "#444e56");
  addAircraftFoil(skylonMesh, side, [
    [[.088, .008, 1.202], [.100, .006, .920], .033],
    [[.250, .005, 1.074], [.247, .003, .928], .014],
    [[.264, .005, 1.036], [.256, .003, .946], .008],
  ], ["#8a969d", "#909da4", "#78868f", "#535e68", "#66717a"], undefined, "#515b63");
  const x = side * skylonEngineSpan;
  addAircraftPod(skylonMesh, x, skylonEngineHeight, [
    [.05, .087, .086], [.013, .100, .100], [-.022, .107, .107], [-.124, .113, .114],
    [-.34, .112, .114], [-.44, .107, .108], [-.56, .094, .096], [-.641, .077, .078],
    [-.666, .073, .074], [-.73, .069, .070], [-.81, .067, .068],
  ], (station, edge) => {
    if (station <= 2) return { color: "#727b80", finish: "metal" };
    if (station === 3 || station === 8) return "#68747c";
    if (station < 8) return edge < 16 ? "#838e94" : "#676f77";
    return { color: Math.floor(edge / 2) % 2 ? "#777d81" : "#5f686e", finish: "metal" };
  }, [null, null]);
  addAircraftRim(skylonMesh, x, skylonEngineHeight, .05, .087, .086, -.032);
  addAircraftPod(skylonMesh, x, skylonEngineHeight, [[.174, .001, .001], [.161, .011, .011], [.105, .034, .033], [.025, .054, .054]],
    () => ({ color: "#77848b", finish: "metal" }));
  addAircraftRim(skylonMesh, x, skylonEngineHeight, -.81, .067, .068, .051, true);
}
addAircraftFoil(skylonMesh, 1, [
  [[0, .093, -.83], [0, .048, -1.56], .044],
  [[0, .349, -1.298], [0, .344, -1.548], .028],
  [[0, .379, -1.375], [0, .373, -1.521], .014],
], ["#7d8b93", "#899399", "#737f88", "#68747f", "#7c8991"], [1, 0, 0], "#555f67");

export const aircraftModels = [
  { id: "bird-of-prey", name: "Bird of Prey", fuel: "JET FUEL", mesh: birdOfPreyMesh, exhaust: "turbofan",
    nozzles: [birdOfPreyNozzle] },
  { id: "sr-71", name: "SR-71 Blackbird", fuel: "JP-7", mesh: sr71Mesh, exhaust: "afterburner",
    nozzles: sr71Nozzles },
  { id: "dc-x", name: "DC-X Delta Clipper", fuel: "LH2 + LOX", mesh: dcxMesh, exhaust: "rocket", nozzles: dcxNozzles },
  { id: "skylon", name: "Skylon", fuel: "LH2 + LOX", mesh: skylonMesh, exhaust: "sabre",
    nozzles: [-skylonEngineSpan, skylonEngineSpan].map((x) => ({ x, y: skylonEngineHeight, z: -.812, width: .056 })) },
];
