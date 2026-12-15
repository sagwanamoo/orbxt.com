import { turn } from "./astronomy.js";
import { addAircraftFace, addAircraftLoft } from "./aircraft.js";
import { createSpaceplane } from "./spaceplane.js";

const voyagerDistance = 34;

// Fade out the dish and restore chase framing as the camera crosses the mesh.
export function voyagerNearFade(distance) {
  const t = Math.max(0, Math.min(1, (distance - .35) / .85));
  return t * t * (3 - 2 * t);
}

function voyagerUnit(vector) {
  const length = Math.hypot(...vector);
  return vector.map((part) => part / length);
}

function voyagerCross([x, y, z], [a, b, c]) {
  return [y * c - z * b, z * a - x * c, x * b - y * a];
}

// JPL Horizons, Voyager 1 from the Sun on 2026-11-18, J2000 ecliptic.
// Keep the measured bearing and use the simulator's compressed distances.
const voyagerHeading = voyagerUnit([-32.2204, -137.2019, 99.2678]);
export const voyagerPosition = voyagerHeading.map((part) => part * voyagerDistance);
export const voyagerStarlight = {
  position: voyagerPosition, gold: "#e8c17d", rim: "#fff4db",
  opacity: (range) => Math.max(0, Math.min(1, (range - 5) / 3)),
};

const earthward = voyagerHeading.map((part) => -part);
const side = voyagerUnit(voyagerCross([0, 0, 1], earthward));
const vertical = voyagerCross(earthward, side);
const dishAxis = voyagerUnit(earthward.map((part, axis) => .84 * part + .47 * side[axis] + .25 * vertical[axis]));
const dishRight = voyagerUnit(voyagerCross(vertical, dishAxis));
const dishUp = voyagerCross(dishAxis, dishRight);
const voyagerMesh = [];
const voyagerModel = { mesh: voyagerMesh, exhaust: "rocket", nozzles: [] };
const voyagerStill = { speed: 0, maxSpeed: 1, launchThrust: 0 };

function dishRing(radius, height, count) {
  return Array.from({ length: count }, (_, index) => {
    const angle = index * turn / count;
    return [radius * Math.cos(angle), radius * Math.sin(angle), height];
  });
}

const dishRadius = .59;
const dishDepth = .235;
const dishProfile = [0, .27, .54, .77, .94, 1];
const dishRings = dishProfile.map((r) => dishRing(dishRadius * r, dishDepth * r ** 2, 40));
const dishBack = dishProfile.map((r) => dishRing(dishRadius * r, dishDepth * r ** 2 - .035, 40));
for (let edge = 0; edge < dishRings[0].length; edge++) {
  const next = (edge + 1) % dishRings[0].length;
  for (let ring = 1; ring < dishRings.length; ring++) {
    const inner = dishRings[ring - 1];
    const outer = dishRings[ring];
    const points = ring === 1 ? [inner[edge], outer[edge], outer[next]]
      : [inner[edge], outer[edge], outer[next], inner[next]];
    const normals = points.map(([x, y]) => [-2 * dishDepth * x / dishRadius ** 2, -2 * dishDepth * y / dishRadius ** 2, 1]);
    const color = ring === dishRings.length - 1 ? voyagerStarlight.rim : edge % 8 === 0 ? "#a9b4ba" : "#c5cdcb";
    addAircraftFace(voyagerMesh, { color, normals }, ...points);
    const backInner = dishBack[ring - 1];
    const backOuter = dishBack[ring];
    const backPoints = ring === 1 ? [backInner[edge], backOuter[next], backOuter[edge]]
      : [backInner[edge], backInner[next], backOuter[next], backOuter[edge]];
    addAircraftFace(voyagerMesh, "#697582", ...backPoints);
  }
  const rim = dishRings.at(-1);
  const backRim = dishBack.at(-1);
  addAircraftFace(voyagerMesh, "#a9a28f", rim[edge], backRim[edge], backRim[next], rim[next]);
}

const goldFoil = ["#b58d52", voyagerStarlight.gold, "#977044", "#c8a05d"];
addAircraftLoft(voyagerMesh, [dishRing(.23, -.07, 10), dishRing(.25, -.25, 10), dishRing(.20, -.32, 10)],
  (station, edge) => goldFoil[(edge + station) % goldFoil.length], { caps: ["#9c744c", "#bd9a62"] });

function addVoyagerRod(start, end, startRadius, endRadius, color) {
  const axis = voyagerUnit(end.map((part, index) => part - start[index]));
  const right = voyagerUnit(voyagerCross(Math.abs(axis[2]) > .85 ? [0, 1, 0] : [0, 0, 1], axis));
  const up = voyagerCross(axis, right);
  const ring = (center, radius) => dishRing(radius, 0, 6).map(([x, y]) =>
    center.map((part, index) => part + x * right[index] + y * up[index]));
  addAircraftLoft(voyagerMesh, [ring(start, startRadius), ring(end, endRadius)], () => color, { caps: [color, color] });
}

for (const foot of dishRing(.46, .15, 3)) addVoyagerRod(foot, [0, 0, .49], .018, .022, "#68727e");
addVoyagerRod([0, 0, .46], [0, 0, .60], .067, .036, "#aa7a43");
addVoyagerRod([0, 0, .60], [0, 0, .64], .037, .029, "#f2d9a1");
addVoyagerRod([-.15, 0, -.21], [-1.24, .42, -.28], .030, .012, "#aebdc6");
addVoyagerRod([-1.16, .40, -.28], [-1.29, .44, -.28], .030, .022, "#c7c9bd");
addVoyagerRod([.14, -.11, -.24], [.99, -.53, -.24], .035, .024, "#d7b579");
for (let index = 0; index < 3; index++) {
  const x = .78 + index * .135;
  const y = -.44 - index * .071;
  addVoyagerRod([x, y, -.24], [x + .122, y - .063, -.24], .069, .059, goldFoil[index]);
}
addVoyagerRod([.04, -.18, -.27], [.49, -1.06, -.48], .020, .008, "#aebdc6");

export function createVoyager(viewport) {
  const canvas = viewport.querySelector("#voyager");
  // Bound the temporary transparent layer on large Retina displays.
  const model = createSpaceplane(canvas, { batchRows: true, maxPixels: 2500000 });

  function draw(toCamera, project, focal, width, height) {
    if (!project) {
      if (!canvas.hidden) canvas.hidden = true;
      return;
    }

    const [right, up, forward] = toCamera(voyagerPosition);
    const distance = Math.hypot(right, up, forward);
    const opacity = (1 - voyagerStarlight.opacity(distance)) * voyagerNearFade(distance);
    if (!opacity || forward <= distance * .3) {
      if (!canvas.hidden) canvas.hidden = true;
      return;
    }
    const center = project([right, up, forward]);
    const inView = center
      && Math.abs(center[0] - width / 2) < width / 2 + focal * 1.7 / distance
      && Math.abs(center[1] - height / 2) < height / 2 + focal * 1.7 / distance;
    if (canvas.hidden === Boolean(inView)) canvas.hidden = !inView;
    if (!inView) return;
    model.resize();
    const projectMesh = ([x, y, z]) => {
      const point = voyagerPosition.map((part, axis) => part + x * dishRight[axis] + y * dishUp[axis] + z * dishAxis[axis]);
      const cameraPoint = toCamera(point);
      const screen = project(cameraPoint);
      return screen && [screen[0], screen[1], Math.hypot(...cameraPoint)];
    };
    // Keep the fine sampling for distant rods. Once the dish fills most
    // of the view, a depth sample per character preserves the same grid.
    const samples = focal * dishRadius / distance > Math.min(width, height) * .32 ? 1 : 2;
    model.draw(voyagerStill, projectMesh, {
      samples,
      model: voyagerModel, fitHull: true, glyphScale: .73, centerWeight: 0, opacity,
    });
  }

  return { draw };
}
