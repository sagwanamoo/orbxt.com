export const dayMs = 86_400_000;
export const j2000 = Date.UTC(2000, 0, 1, 12) / dayMs;
const radians = Math.PI / 180;
export const turn = 2 * Math.PI;

const obliquity = 23.43928 * radians;

function eclipticFromEquatorial([x, y, z]) {
  return [
    x,
    y * Math.cos(obliquity) + z * Math.sin(obliquity),
    z * Math.cos(obliquity) - y * Math.sin(obliquity),
  ];
}

// Axes of a plane given its pole in ICRF. X is the ascending intersection
// with the ICRF equator, as used for the nodes in JPL's satellite tables.
export function frameFromPole(ra, dec) {
  const a = ra * radians;
  const d = dec * radians;
  const cosA = Math.cos(a);
  const sinA = Math.sin(a);
  const cosD = Math.cos(d);
  const sinD = Math.sin(d);

  return [
    [-sinA, cosA, 0],
    [-cosA * sinD, -sinA * sinD, cosD],
    [cosA * cosD, sinA * cosD, sinD],
  ].map(eclipticFromEquatorial);
}

export const saturnAxes = frameFromPole(40.6, 83.5);

// Mean poles and spin rates for display textures. These omit the periodic
// terms in the NAIF PCK and do not predict the motion of individual clouds.
// https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/pck00011.tpc
const surfaceRotations = [
  [frameFromPole(286.13, 63.87), 84.176, 14.1844],
  [frameFromPole(281.0103, 61.4155), 329.5988, 6.1385108],
  [frameFromPole(272.76, 67.16), 160.20, -1.4813688],
  [frameFromPole(0, 90), 190.147, 360.9856235],
  [frameFromPole(317.68143, 52.8865), 176.630, 350.89198226],
  [frameFromPole(268.056595, 64.495303), 284.95, 870.536],
  [saturnAxes, 38.9, 810.7939024],
  [frameFromPole(257.311, -15.175), 203.81, -501.1600928],
  [frameFromPole(299.36, 43.46), 249.978, 541.1397757],
];

export function surfaceFrameAt(body, day) {
  const [[x, y, pole], meridian, degreesPerDay] = surfaceRotations[body];
  const phase = ((meridian + degreesPerDay * (day - j2000)) % 360) * radians;
  const cosine = Math.cos(phase);
  const sine = Math.sin(phase);
  return [
    x.map((part, i) => part * cosine + y[i] * sine),
    x.map((part, i) => y[i] * cosine - part * sine),
    pole,
  ];
}

// NASA JPL Table 1: semi-major axis, eccentricity, inclination, mean longitude,
// longitude of perihelion, and longitude of the ascending node, with century rates.
export const bodies = [
  { name: "Sun", color: "#ffc26e", rgb: [1, .58, .19], size: 28 },
  { name: "Mercury", color: "#ab9d8b", rgb: [.64, .55, .46], size: 5,
    elements: [.38709927, .20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593],
    rates: [.00000037, .00001906, -.00594749, 149472.67411175, .16047689, -.12534081] },
  { name: "Venus", color: "#dfb275", rgb: [.88, .66, .37], size: 7,
    elements: [.72333566, .00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255],
    rates: [.00000390, -.00004107, -.00078890, 58517.81538729, .00268329, -.27769418] },
  { name: "Earth", color: "#79b8f2", rgb: [.20, .54, .85], size: 8.5,
    elements: [1.00000261, .01671123, -.00001531, 100.46457166, 102.93768193, 0],
    rates: [.00000562, -.00004392, -.01294668, 35999.37244981, .32327364, 0] },
  { name: "Mars", color: "#d88563", rgb: [.83, .40, .25], size: 6,
    elements: [1.52371034, .09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
    rates: [.00001847, .00007882, -.00813131, 19140.30268499, .44441088, -.29257343] },
  { name: "Jupiter", color: "#dab291", rgb: [.82, .62, .47], size: 20,
    elements: [5.20288700, .04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
    rates: [-.00011607, -.00013253, -.00183714, 3034.74612775, .21252668, .20469106] },
  { name: "Saturn", color: "#dcc28b", rgb: [.85, .71, .47], size: 16,
    elements: [9.53667594, .05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
    rates: [-.00125060, -.00050991, .00193609, 1222.49362201, -.41897216, -.28867794] },
  { name: "Uranus", color: "#99d5d2", rgb: [.53, .82, .83], size: 11,
    elements: [19.18916464, .04725744, .77263783, 313.23810451, 170.95427630, 74.01692503],
    rates: [-.00196176, -.00004397, -.00242939, 428.48202785, .40805281, .04240589] },
  { name: "Neptune", color: "#6f9de6", rgb: [.26, .46, .87], size: 10,
    elements: [30.06992276, .00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574],
    rates: [.00026291, .00005105, .00035372, 218.45945325, -.32241464, -.00508664] },
];

export function elementsAt(body, day) {
  const centuries = (day - j2000) / 36525;
  const [a, e, inclination, longitude, perihelion, node] = body.elements.map(
    (value, index) => value + body.rates[index] * centuries,
  );

  return orbitalElements(a, e, inclination, longitude - perihelion, perihelion - node, node);
}

export function orbitalElements(a, e, inclination, anomaly, periapsis, node) {
  const i = inclination * radians;
  const omega = periapsis * radians;
  const ascending = node * radians;
  const cosineI = Math.cos(i);
  const sineI = Math.sin(i);
  const cosineNode = Math.cos(ascending);
  const sineNode = Math.sin(ascending);
  const cosinePeri = Math.cos(omega);
  const sinePeri = Math.sin(omega);

  return {
    a,
    e,
    minor: a * Math.sqrt(1 - e * e),
    meanAnomaly: ((anomaly % 360 + 540) % 360 - 180) * radians,
    // Columns of the rotation from the orbital plane to the reference frame.
    axisX: [
      cosinePeri * cosineNode - sinePeri * cosineI * sineNode,
      cosinePeri * sineNode + sinePeri * cosineI * cosineNode,
      sinePeri * sineI,
    ],
    axisY: [
      -sinePeri * cosineNode - cosinePeri * cosineI * sineNode,
      -sinePeri * sineNode + cosinePeri * cosineI * cosineNode,
      cosinePeri * sineI,
    ],
  };
}

export function pointOnOrbit(elements, eccentricAnomaly) {
  const x = elements.a * (Math.cos(eccentricAnomaly) - elements.e);
  const y = elements.minor * Math.sin(eccentricAnomaly);
  return elements.axisX.map((axis, index) => axis * x + elements.axisY[index] * y);
}

export function planetPosition(elements) {
  let anomaly = elements.meanAnomaly;
  for (let step = 0; step < 6; step++) {
    anomaly -= (anomaly - elements.e * Math.sin(anomaly) - elements.meanAnomaly) / (1 - elements.e * Math.cos(anomaly));
  }
  return pointOnOrbit(elements, anomaly);
}
