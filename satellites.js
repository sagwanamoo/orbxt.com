import { frameFromPole, j2000, orbitalElements, saturnAxes } from "./astronomy.js";

export const planetFrames = {
  4: frameFromPole(317.7, 52.9),
  5: frameFromPole(268.1, 64.5),
  6: saturnAxes,
  7: frameFromPole(77.31, 15.18),
  8: frameFromPole(299.36, 43.46),
};

// JPL approximate mean orbit geometry at J2000 and mean physical radii.
// https://ssd.jpl.nasa.gov/sats/elem/sep.html
// https://ssd.jpl.nasa.gov/sats/phys_par/
// These propagate a mean model, not the high-precision Horizons ephemerides.
// Name, km, eccentricity, ω, M, inclination, node, days, radius in km, tint,
// and optional Laplace pole when it differs from the planet's default pole.
const moonTable = {
  3: [
    ["Moon", 384400, .0554, 318.15, 135.27, 5.16, 125.08, 27.55455, 1737.4, "#a5a39d"],
  ],
  4: [
    ["Phobos", 9375, .015, 216.3, 189.7, 1.1, 169.2, .3187, 11.08, "#afa196"],
    ["Deimos", 23457, 0, 0, 205, 1.8, 54.3, 1.2625, 6.2, "#b5aa9a", [316.6, 53.5]],
  ],
  5: [
    ["Io", 421800, .004, 49.1, 330.9, 0, 0, 1.762732, 1821.49, "#d9b66a"],
    ["Europa", 671100, .009, 45, 345.4, .5, 184, 3.525463, 1560.8, "#d9c9ae"],
    ["Ganymede", 1070400, .001, 198.3, 324.8, .2, 58.5, 7.155588, 2631.2, "#a79e90", [268.2, 64.6]],
    ["Callisto", 1882700, .007, 43.8, 87.4, .3, 309.1, 16.690440, 2410.3, "#8e8176", [268.7, 64.8]],
  ],
  6: [
    ["Mimas", 186000, .020, 160.4, 275.3, 1.6, 66.2, .942422, 198.2, "#a8a39c"],
    ["Enceladus", 238400, .005, 119.5, 57, 0, 0, 1.370218, 252.1, "#cedde6"],
    ["Tethys", 295000, .001, 335.3, 0, 1.1, 273, 1.887802, 531.1, "#c0c4c8"],
    ["Dione", 377700, .002, 116, 212, 0, 0, 2.736916, 561.4, "#bbbec4"],
    ["Rhea", 527200, .001, 44.3, 31.5, .3, 133.7, 4.517503, 763.8, "#c5c0b8"],
    ["Titan", 1221900, .029, 78.3, 11.7, .3, 78.6, 15.945448, 2574.76, "#c7a064", [36.4, 84]],
    ["Iapetus", 3561700, .028, 254.5, 74.8, 7.6, 86.5, 79.331002, 734.3, "#ab9a86", [288.7, 78.9]],
  ],
  7: [
    ["Miranda", 129846, .001, 154.8, 73, 4.4, 100.9, 1.413479, 235.8, "#b8babf"],
    ["Ariel", 190929, .001, 9.6, 193.5, 0, 0, 2.520379, 578.9, "#bdc4cb"],
    ["Umbriel", 265986, .004, 183.4, 253, .1, 174.8, 4.144177, 584.7, "#9d9da5"],
    ["Titania", 436298, .002, 184, 68.1, .1, 29.5, 8.705869, 788.9, "#b6adb2"],
    ["Oberon", 583511, .002, 132.2, 143.6, .1, 76.8, 13.463237, 761.4, "#ada5aa"],
  ],
  8: [
    ["Proteus", 117700, .001, 357.2, 297.4, .6, 355.5, 1.1229, 210, "#9c9391"],
    ["Triton", 354800, 0, 0, 63, 157.3, 177.7, 5.8792, 1352.6, "#cfb7ae"],
  ],
};

// Seed, impact density, fractures, and large-basin strength for the
// illustrative terrain used where the available mosaics have gaps.
const moonTerrain = {
  Moon: [1, .75, .09, .41],
  Phobos: [2, .95, .24, .78],
  Deimos: [3, .35, .06, .17],
  Io: [4, .21, .04, .32],
  Europa: [5, .17, .94, .07],
  Ganymede: [6, .61, .62, .27],
  Callisto: [7, .98, .11, .56],
  Mimas: [8, .85, .10, .94],
  Enceladus: [9, .23, .73, .08],
  Tethys: [10, .59, .50, .53],
  Dione: [11, .47, .78, .19],
  Rhea: [12, .84, .17, .35],
  Titan: [13, .06, .13, .22],
  Iapetus: [14, .79, .19, .58],
  Miranda: [15, .49, .95, .16],
  Ariel: [16, .33, .83, .20],
  Umbriel: [17, .88, .09, .45],
  Titania: [18, .74, .61, .30],
  Oberon: [19, .97, .24, .38],
  Proteus: [20, 1, .05, 1],
  Triton: [21, .24, .58, .39],
};

export const satellites = Object.fromEntries(Object.entries(moonTable).map(([parent, rows]) => [
  parent,
  rows.map(([name, a, e, periapsis, anomaly, inclination, node, period, radius, color, pole]) => ({
    name, a, e, periapsis, anomaly, inclination, node, period, radius, color, terrain: moonTerrain[name],
    frame: pole ? frameFromPole(...pole) : planetFrames[parent],
    rgb: color.slice(1).match(/../g).map((value) => parseInt(value, 16) / 255),
  })),
]));

function fromSatelliteFrame(vector, frame) {
  return vector.map((_, index) => (
    frame[0][index] * vector[0] + frame[1][index] * vector[1] + frame[2][index] * vector[2]
  ));
}

function satelliteCross([x, y, z], [a, b, c]) {
  return [y*c - z*b, z*a - x*c, x*b - y*a];
}

export function satelliteSurfaceFrame(position, elements) {
  // The prime meridian faces the parent in this approximate synchronous frame.
  const distance = Math.hypot(...position);
  const towardParent = position.map(value => -value / distance);
  const pole = satelliteCross(elements.axisX, elements.axisY);
  return [towardParent, satelliteCross(pole, towardParent), pole];
}

export function satelliteElements(satellite, day) {
  const days = day - j2000;
  const lunarYears = satellite.name === "Moon" ? days / 365.25 : 0;
  const elements = orbitalElements(
    satellite.a, satellite.e, satellite.inclination,
    satellite.anomaly + 360 * days / satellite.period,
    satellite.periapsis + 360 * lunarYears / 5.997,
    satellite.node - 360 * lunarYears / 18.6,
  );

  if (satellite.frame) {
    elements.axisX = fromSatelliteFrame(elements.axisX, satellite.frame);
    elements.axisY = fromSatelliteFrame(elements.axisY, satellite.frame);
  }
  return elements;
}
