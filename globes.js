// Mercury, Venus (cloud tops), Mars, Saturn, Uranus, Neptune, and Moon textures:
// Solar System Scope / INOVE, licensed under CC BY 4.0.
// https://www.solarsystemscope.com/textures/
// https://creativecommons.org/licenses/by/4.0/
// Resized and re-encoded for the standalone ASCII visualization.
export const surfaceSources = {
  Mercury: "./assets/mercury.jpg",
  Venus: "./assets/venus.jpg",
  // November Blue Marble base map, NASA Earth Observatory.
  // https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-map/
  Earth: "./assets/earth.jpg",
  Mars: "./assets/mars.jpg",
  // Cassini map PIA07782, NASA/JPL/Space Science Institute.
  // https://science.nasa.gov/photojournal/cassinis-best-maps-of-jupiter-cylindrical-map/
  Jupiter: "./assets/jupiter.jpg",
  Saturn: "./assets/saturn.jpg",
  Uranus: "./assets/uranus.jpg",
  Neptune: "./assets/neptune.jpg",
  Moon: "./assets/moons/moon.webp",
  // Viking, Voyager, and Galileo mosaics, NASA/JPL-Caltech/USGS.
  // https://space.jpl.nasa.gov/tmaps/
  Phobos: "./assets/moons/phobos.webp",
  Deimos: "./assets/moons/deimos.webp",
  Io: "./assets/moons/io.webp",
  Europa: "./assets/moons/europa.webp",
  Ganymede: "./assets/moons/ganymede.webp",
  Callisto: "./assets/moons/callisto.webp",
  Miranda: "./assets/moons/miranda.webp",
  Ariel: "./assets/moons/ariel.webp",
  Umbriel: "./assets/moons/umbriel.webp",
  Titania: "./assets/moons/titania.webp",
  Oberon: "./assets/moons/oberon.webp",
  // Cassini mosaics, NASA/JPL-Caltech/SSI/LPI (PIA18434–PIA18439).
  // https://www.jpl.nasa.gov/news/saturns-moons-what-a-difference-a-decade-makes/
  Mimas: "./assets/moons/mimas.webp",
  Enceladus: "./assets/moons/enceladus.webp",
  Tethys: "./assets/moons/tethys.webp",
  Dione: "./assets/moons/dione.webp",
  Rhea: "./assets/moons/rhea.webp",
  Iapetus: "./assets/moons/iapetus.webp",
  // Cassini near-infrared surface map, NASA/JPL-Caltech/Univ. Arizona.
  // https://www.jpl.nasa.gov/images/pia22770-titan-mosaic-the-surface-under-the-haze/
  Titan: "./assets/moons/titan.webp",
  // Voyager 2 color map, NASA/JPL-Caltech/Lunar & Planetary Institute.
  // https://www.jpl.nasa.gov/images/pia18668-map-of-triton/
  Triton: "./assets/moons/triton.webp",
};

export const saturnRingRadius = 2.36;
export const globeDrawRadius = 2.4;

const vertexSource = `
attribute vec2 aCorner;
uniform vec4 uClipBounds;
uniform vec4 uSurfaceBounds;
varying vec2 vPosition;
void main() {
  vec2 corner = aCorner * .5 + .5;
  vPosition = mix(uSurfaceBounds.xy, uSurfaceBounds.zw, corner);
  gl_Position = vec4(mix(uClipBounds.xy, uClipBounds.zw, corner), 0., 1.);
}
`;

const fragmentSource = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vPosition;
uniform vec3 uColor;
uniform vec3 uLight;
uniform vec3 uRingNormal;
uniform vec3 uAxis;
uniform mat3 uSurfaceFrame;
uniform sampler2D uSurfaceMap;
uniform bool uSurfaceReady;
uniform vec4 uMoonTerrain;
uniform float uType;
uniform float uPixel;
uniform float uOpacity;
uniform float uFlatLight;
uniform float uLaunchAir;
uniform bool uInverted;
uniform sampler2D uCutout;
uniform vec2 uInvRaster;
#ifdef SURFACE_DEPTH
uniform vec2 uDepth;
#endif

void emitGlobe(vec4 color, float surfaceDepth) {
#ifdef SURFACE_DEPTH
  gl_FragDepthEXT = gl_FragCoord.z;
  if (uDepth.y >= 0.) {
    if (color.a < .004) discard;
    gl_FragDepthEXT = clamp(uDepth.x - uDepth.y*surfaceDepth, 0., 1.);
  }
#endif
  gl_FragColor = color;
}

vec4 globeWithAtmosphere(vec3 surface, float radius, float coverage) {
  if (uLaunchAir <= 0.) return vec4(surface, coverage * uOpacity);
  vec3 airColor = vec3(.35, .73, 1.);
  float rim = uLaunchAir * .44 * smoothstep(.966, 1., radius);
  float halo = uLaunchAir * .64 * exp(-max(0., radius - 1.) * 130.)
    * (1. - smoothstep(1.016, 1.045, radius));
  float alpha = coverage + halo * (1. - coverage);
  vec3 color = mix(surface, airColor, rim) * coverage + airColor * halo * (1. - coverage);
  return vec4(color / max(alpha, .0001), alpha * uOpacity);
}

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(hash(cell), hash(cell+vec2(1., 0.)), f.x),
             mix(hash(cell+vec2(0., 1.)), hash(cell+vec2(1.)), f.x), f.y);
}
float fbm(vec2 p) {
  return noise(p)*.54 + noise(p*2.07)*.27 + noise(p*4.13)*.13 + noise(p*8.03)*.06;
}

float impactScars(vec2 p) {
  vec2 tile = floor(p);
  vec2 center = .30 + .40*vec2(hash(tile), hash(tile + 23.));
  float distance = length(fract(p) - center);
  float radius = .13 + .15*hash(tile + 63.);
  float rim = 1.-smoothstep(.02,.06,abs(distance-radius));
  float bowl = 1.-smoothstep(radius*.3,radius,distance);
  return .22*rim - .34*bowl;
}

vec3 moonTerrainColor(vec3 local) {
  // Body-fixed terrain in areas outside the recorded image coverage.
  // Proteus is an illustration based on its dark, heavily cratered profile.
  // https://science.nasa.gov/neptune/moons/proteus/
  float seed = uMoonTerrain.x;
  vec2 p = local.xy + local.z*vec2(.78,-.55) + seed*vec2(2.31,3.37);
  float plains = fbm(p*3.5);
  float grain = fbm(p*15. + plains*1.8);
  float craters = impactScars(p*6.) + .55*impactScars(p*15. + 4.);
  float folds = 1. - smoothstep(.06,.30,abs(sin(dot(p, vec2(19.,-13.)) + 6.*plains)));
  vec3 basinCenter = normalize(vec3(sin(seed*1.47),cos(seed*2.1),.54));
  float basin = smoothstep(.91,.99,dot(local,basinCenter));
  float rim = 1. - smoothstep(.014,.055,abs(dot(local,basinCenter) - .91));
  float relief = .53 + .45*plains + .14*grain + uMoonTerrain.y*craters
    - uMoonTerrain.z*folds*(.07 + .13*plains) + uMoonTerrain.w*(.13*rim - .24*basin);
  return uColor * clamp(relief,.26,1.17);
}

vec4 sampleWrappedMap(vec2 uv) {
  vec4 regular = texture2D(uSurfaceMap, uv);
  // Sampling across the longitude wrap can select a much blurrier mip level.
  // This repeat coordinate is continuous at the seam and samples the same map.
  vec2 unwrapped = vec2(uv.x + 1. - step(.5, uv.x), uv.y);
  vec4 acrossSeam = texture2D(uSurfaceMap, unwrapped);
  float nearSeam = 1. - smoothstep(.12, .23, min(uv.x, 1. - uv.x));
  return mix(regular, acrossSeam, nearSeam);
}

vec3 surfaceMapColor(vec3 normal) {
  vec3 surface = normal * uSurfaceFrame;
  vec2 uv = vec2(.5 + atan(surface.y, surface.x) / 6.2831853,
                .5 - asin(clamp(surface.z, -1., 1.)) / 3.14159265);
  vec4 texel = sampleWrappedMap(uv);
  vec3 color = texel.rgb;
  float albedo = dot(color, vec3(.213,.715,.072));
  if (uType > 8.5) {
    float tintLuma = dot(uColor, vec3(.213,.715,.072));
    vec3 observed = mix(color, color*uColor/max(.15,tintLuma), .54) + .53*(albedo-.48);
    if (texel.a > .997) return observed;
    return mix(moonTerrainColor(surface), observed, texel.a);
  }
  if (uType < 1.5) {
    return mix(vec3(albedo), color, .25) + .48*(albedo-.49);
  }
  if (uType < 2.5) {
    return mix(vec3(.56,.39,.23), vec3(1.,.94,.76), smoothstep(.53,.91,albedo));
  }
  if (uType < 3.5) {
    float water = smoothstep(.007, .034, color.b - max(color.r, color.g));
    float dry = smoothstep(.015,.14,color.r-color.g);
    float ice = smoothstep(.56,.87,albedo) * (1.-smoothstep(.04,.16,abs(color.r-color.b)));
    vec3 ground = mix(vec3(.15,.46,.22), vec3(.80,.65,.36), dry) * (.75 + albedo*.56);
    ground = mix(ground, vec3(.86,.93,.97), ice);
    vec3 ocean = mix(vec3(.040,.19,.50), vec3(.18,.52,.80), clamp(color.b*1.55,0.,1.));
    return mix(ground, ocean, water);
  }
  if (uType < 4.5) return color + .6*(albedo-.43);
  if (uType < 5.5) {
    // Keep the belts in the Cassini map distinct in the character grid.
    return mix(vec3(albedo), color, 1.23);
  }
  if (uType < 6.5) return color + .36*(albedo-.75);
  if (uType < 7.5) return color + .68*(albedo-.73);
  return color + .45*(albedo-.31) + .025;
}

vec4 atmosphere() {
  if (uType < 1.5 || uType > 8.5) return vec4(0.);
  if (uType < 2.5) return vec4(.99,.70,.40,.85);
  if (uType < 3.5) return vec4(.19,.48,1.,.76);
  if (uType < 4.5) return vec4(.86,.42,.20,.24);
  if (uType < 6.5) return vec4(.86,.68,.48,.48);
  return vec4(.19,.57,.84,.70);
}

vec3 shadeSurface(vec3 color, vec3 normal, float shadow) {
  vec4 air = atmosphere();
  float sunAngle = dot(normal, uLight);
  float width = .025 + .05*air.a + min(.10, uPixel*.32);
  // Smooth the positive cosine around the terminator. Lighting is evaluated
  // in linear light and converted back before the glyph luminance is sampled.
  float penumbra = max(0., width - abs(sunAngle));
  float incidence = max(0., sunAngle) + penumbra*penumbra/(4.*width);
  vec3 albedo = pow(max(color, vec3(0.)), vec3(2.2));
  vec3 energy = albedo * (vec3(.026,.032,.046) + vec3(1.16,1.10,1.03)*incidence*shadow);
  float limb = pow(1. - clamp(normal.z, 0., 1.), 2.6);
  float twilight = smoothstep(-.28,.25,sunAngle);
  energy += air.rgb * (air.a * limb * twilight * (.010 + .042*incidence));
  vec3 lit = pow(max(energy, vec3(0.)), vec3(1./2.2));
  // Lift the cast shadows for inspection while retaining a soft limb and
  // some reflected sunlight. Dim moon maps benefit from a little more fill.
  float fill = (uType > 8.5 ? .39 : .27) + .18*normal.z + .12*incidence;
  vec3 inspection = pow(albedo * fill, vec3(1./2.2));
  return mix(lit, inspection, uFlatLight);
}

float annulus(float r, float inner, float outer, float edge) {
  return smoothstep(inner-edge, inner+edge, r) * (1.-smoothstep(outer-edge, outer+edge, r));
}

// Light transmission and the premultiplied colours of the individual rings.
vec4 saturnRings(float r, float edge) {
  float inner = .23 * annulus(r, 1.24, 1.52, edge);
  float bright = .91 * annulus(r, 1.52, 1.94, edge);
  float outside = .65 * annulus(r, 2.035, 2.26, edge);
  outside *= 1.-.68*annulus(r, 2.19, 2.21, edge);
  float thin = .46 * annulus(r, 2.306, 2.335, min(edge, .013));
  float grain = .9 + .06*sin(r*92.) + .04*sin(r*177.);
  vec3 rgb = inner*vec3(.62,.58,.51) + bright*vec3(1.,.85,.64)
    + outside*vec3(.82,.79,.72) + thin*vec3(.86,.85,.79);
  return vec4(rgb, inner+bright+outside+thin) * grain;
}

vec4 renderSaturn(vec2 p, vec3 surface, float coverage, out float surfaceDepth) {
  vec4 ring = vec4(0.);
  float planeZ = -8.;
  float tilt = abs(uRingNormal.z);
  float sunHeight = dot(uLight, uRingNormal);
  if (tilt > .006) {
    planeZ = -dot(p, uRingNormal.xy) / uRingNormal.z;
    vec3 point = vec3(p, planeZ);
    float radius = length(point);
    if (radius < ${saturnRingRadius + .04} && radius > 1.15) {
      float edge = clamp(uPixel*.48/max(tilt,.13), .002, .043);
      ring = saturnRings(radius, edge);
      // Find the nearest point on the ray from this piece of ring to the Sun.
      float towardSun = max(0., -dot(point, uLight));
      float clearance = length(point + towardSun*uLight);
      float penumbra = clamp(.018 + uPixel*.7, .018, .065);
      float visibleSun = smoothstep(1.-penumbra, 1.+penumbra, clearance);
      float incidence = sqrt(abs(sunHeight));
      // The illuminated face reflects sunlight. On the opposite face more
      // light filters through the sparse rings than through the dense B ring.
      float sunSide = smoothstep(-.045, .045, sunHeight);
      float viewSide = smoothstep(-.035, .035, uRingNormal.z);
      float reflected = .22 + .84*incidence;
      float transmitted = .29 + (.20 + .44*(1.-ring.a))*incidence;
      float litFace = mix(transmitted, reflected, mix(1.-sunSide, sunSide, viewSide));
      float brightness = mix(.12, litFace, visibleSun);
      ring.rgb *= mix(brightness, .42 + .22*litFace, uFlatLight);
    }
  }

  vec3 cloud = vec3(0.);
  if (coverage > 0.) {
    vec3 globe = normalize(surface);
    float latitude = dot(globe, uRingNormal);
    vec3 cream;
    if (uSurfaceReady) {
      cream = surfaceMapColor(globe);
    } else {
      vec3 local = globe * uSurfaceFrame;
      float ripple = fbm(vec2(local.x*5. + local.y*3., latitude*16.))-.5;
      float jet = latitude + .033*ripple;
      float belts = .52 + .24*sin(jet*20. + .65*sin(jet*9.)) + .11*sin(jet*47.-.5) + .10*ripple;
      cream = mix(vec3(.49,.33,.21), vec3(1.,.91,.72), clamp(belts, 0., 1.));
      cream = mix(cream, vec3(.61,.67,.68), .79*smoothstep(.63,.97,abs(latitude)));
      cream = mix(cream, vec3(1.,.94,.79), .56*exp(-latitude*latitude*210.));
    }

    float shade = 1.;
    if (dot(globe,uLight) > 0. && latitude*sunHeight < 0. &&
        abs(latitude) < (${saturnRingRadius} + 1.)*abs(sunHeight)) {
      // Intersect the ray with the ring plane only if it can reach the rings.
      // This also lets the shadow narrow continuously near equinox.
      float ray = -latitude/sunHeight;
      float hitRadius = length(globe + ray*uLight);
      shade = 1.-.82*saturnRings(hitRadius, clamp(uPixel*.8,.016,.045)).a;
    }
    cloud = shadeSurface(cream, globe, shade);
  }

  // A foreground arc is translucent. A rear arc is hidden by the globe.
  float alpha = coverage + ring.a*(1.-coverage);
  vec3 color = planeZ > surface.z
    ? ring.rgb + cloud*coverage*(1.-ring.a)
    : cloud*coverage + ring.rgb*(1.-coverage);
  surfaceDepth = ring.a > .04 && (coverage < .04 || planeZ > surface.z) ? planeZ : surface.z;
  return vec4(color/max(alpha,.0001), alpha*uOpacity);
}

void main() {
  if (uInvRaster.x > 0.) {
    vec2 uv = gl_FragCoord.xy * uInvRaster;
    if (texture2D(uCutout, vec2(uv.x, 1. - uv.y)).a > .5) discard;
  }
  vec2 p = vPosition;
  float r = length(p);
  if (uInverted) {
    // The body covers the outside of the circle when its limb wraps around the rear pole.
    float edge = max(0., 2. - r);
    p *= edge / max(r, .0001);
    r = edge;
  }
  float z = sqrt(max(0., 1.-dot(p,p)));
  vec3 normal = vec3(p, z);
  if (uType < .5) {
    float rim = (1.-smoothstep(.99, 1.12, r)) * exp(-max(r-1., 0.) * 6.);
    vec3 solar = normal * uSurfaceFrame;
    float grain = fbm(solar.xy * 10. + solar.z * vec2(3.4, 1.7));
    float active = smoothstep(.49, .69, fbm(solar.xy * 3.4 + solar.z * vec2(2.1,-4.3)));
    float band = 1. - smoothstep(.49, .86, abs(solar.z));
    float brightness = clamp(grain * .79 + z * .49 - active * band * .24, 0., 1.);
    vec3 surface = mix(vec3(1., .30, .046), vec3(1., .94, .63), brightness);
    float halo = exp(-max(r-.96, 0.)*7.) * (1.-smoothstep(1.02, 1.8, r)) * .27;
    emitGlobe(vec4(mix(vec3(1., .42, .13), surface, rim), max(halo, rim) * uOpacity), z);
    return;
  }

  float coverage = 1.-smoothstep(1.-uPixel*.55, 1.+uPixel*.55, r);
  if (uType > 5.5 && uType < 6.5 && !uInverted) {
    float depth;
    vec4 color = renderSaturn(p, normal, coverage, depth);
    emitGlobe(color, depth);
    return;
  }

  if (coverage <= 0. && (uLaunchAir <= 0. || r > 1.045)) {
    discard;
    return;
  }
  normal = normalize(normal);
  if (uSurfaceReady) {
    emitGlobe(globeWithAtmosphere(shadeSurface(surfaceMapColor(normal), normal, 1.), r, coverage), z);
    return;
  }

  vec3 local = normal * uSurfaceFrame;
  if (uType > 8.5) {
    emitGlobe(vec4(shadeSurface(moonTerrainColor(local), normal, 1.), coverage * uOpacity), z);
    return;
  }
  vec2 seed = local.xy * 5. + local.z * vec2(2.6,-2.4) + vec2(uType*2., uType*4.);
  float latitude = dot(normal, uAxis);
  float field = fbm(seed);
  vec3 color = uColor * (field*.62+.63);

  if (uType > 2.5 && uType < 3.5) {
    float continent = smoothstep(.50, .55, fbm(seed*1.13 + 11.));
    vec3 land = mix(vec3(.25,.39,.17), vec3(.58,.53,.28), smoothstep(.35,.74,field));
    color = mix(vec3(.06,.28,.65) * (.77+field*.5), land, continent);
    float clouds = smoothstep(.57,.71,fbm(seed*1.65+vec2(latitude*2.,7.)));
    color = mix(color, vec3(.82,.91,.97), clouds*.83);
    color = mix(color, vec3(.72,.85,.98), smoothstep(.83,.99,abs(latitude))*.7);
  } else if (uType > 7.5) {
    float band = .50 + .21*sin(latitude*17. + field*2.) + .11*sin(latitude*39. + field);
    color = mix(vec3(.15,.22,.52), vec3(.46,.64,.97), band);
  } else if (uType > 6.5) {
    float haze = .67 + .11*sin(latitude*8.) + .03*sin(latitude*31. + field);
    color = mix(vec3(.34,.66,.63), vec3(.68,.93,.86), haze);
  } else if (uType > 4.5) {
    float band = .55 + .23*sin(latitude*29. + field*2.) + .13*sin(latitude*69.+field*3.);
    color = mix(uColor * .59, mix(uColor, vec3(.97,.92,.83), .49), band);
  } else if (uType > 3.5) {
    float terrain = smoothstep(.24,.79,fbm(seed*.64+vec2(4.,-2.)));
    color = mix(vec3(.39,.14,.075), vec3(.91,.49,.27), terrain);
    float frost = smoothstep(.81,.98,abs(latitude) + (field-.5)*.09);
    color = mix(color, vec3(.96,.88,.80), frost);
  } else if (uType < 1.5) {
    float terrain = smoothstep(.5,.69,noise(seed*1.8));
    float craters = smoothstep(.57,.74,noise(seed*3.6));
    color = mix(vec3(.71,.70,.72), vec3(.34,.34,.37), .15 + terrain*.40 + craters*.39);
  } else if (uType < 2.5) {
    float clouds = .52 + .22*sin(latitude*11. + 3.6*field) + .13*sin(latitude*25. + 7.*field);
    color = mix(vec3(.75,.49,.25), vec3(1.,.91,.65), clouds);
  }

  emitGlobe(globeWithAtmosphere(shadeSurface(color, normal, 1.), r, coverage), z);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

export function createGlobeRenderer(canvas, assetsReady) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!gl) return null;

  const depthExtension = gl.getExtension("EXT_frag_depth");
  const shaderPrefix = depthExtension ? "#extension GL_EXT_frag_depth : require\n#define SURFACE_DEPTH\n" : "";
  const program = gl.createProgram();
  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, shaderPrefix + fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  // Wait once for linking instead of synchronizing after each shader compile.
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const logs = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].filter(Boolean);
    gl.deleteProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    throw new Error(logs.join("\n"));
  }
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "aCorner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const uniforms = Object.fromEntries(
    ["ClipBounds", "SurfaceBounds", "Color", "Light", "RingNormal", "Axis", "SurfaceFrame", "SurfaceMap",
      "SurfaceReady", "MoonTerrain", "Type", "Pixel", "Opacity", "FlatLight", "Depth", "LaunchAir", "Inverted", "Cutout", "InvRaster"].map(
      (name) => [name, gl.getUniformLocation(program, "u" + name)],
    ),
  );

  // One byte per ASCII cell. Discard before depth and color writes so the
  // original surface behind the bore survives without a second scene pass.
  const cutoutTexture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, cutoutTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.ALPHA, 1, 1, 0, gl.ALPHA, gl.UNSIGNED_BYTE, null);
  gl.uniform1i(uniforms.Cutout, 1);
  gl.activeTexture(gl.TEXTURE0);
  const placeholder = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, placeholder);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.uniform1i(uniforms.SurfaceMap, 0);
  const surfaces = new Map();
  const pendingSurfaces = [];
  let surfaceFrame;
  let boundTexture;
  let disposed = false;

  function uploadSurface() {
    surfaceFrame = undefined;
    if (disposed || gl.isContextLost()) return;
    const { surface, photo } = pendingSurfaces.shift();
    if (pendingSurfaces.length) surfaceFrame = requestAnimationFrame(uploadSurface);
    const texture = gl.createTexture();
    if (!texture) {
      surface.finish();
      return;
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo);
    } catch {
      // Some browsers restrict texture uploads when the page is opened from disk.
      gl.deleteTexture(texture);
      boundTexture = undefined;
      surface.finish();
      return;
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    surface.texture = texture;
    boundTexture = texture;
    surface.finish();
    assetsReady();
  }

  function prepareSurface(name) {
    const existing = surfaces.get(name);
    if (existing) return existing.ready;
    const url = surfaceSources[name];
    if (!url || disposed || gl.isContextLost()) return;
    const surface = { texture: null };
    surface.ready = new Promise((resolve) => { surface.finish = resolve; });
    surfaces.set(name, surface);
    const photo = new Image();
    photo.decoding = "async";
    photo.src = url;
    photo.decode().then(() => {
      if (disposed || gl.isContextLost()) {
        surface.finish();
        return;
      }
      // Spread uploads across frames when several planet and moon maps finish loading together.
      pendingSurfaces.push({ surface, photo });
      if (surfaceFrame === undefined) surfaceFrame = requestAnimationFrame(uploadSurface);
    }, surface.finish);
    return surface.ready;
  }

  return {
    prepareSurface,
    surfaceDepth: Boolean(depthExtension),
    isLost: () => gl.isContextLost(),
    dispose() {
      disposed = true;
      gl.deleteTexture(cutoutTexture);
      if (surfaceFrame !== undefined) cancelAnimationFrame(surfaceFrame);
      pendingSurfaces.length = 0;
      for (const surface of surfaces.values()) surface.finish();
    },
    clear(depthTest = false) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (depthTest && depthExtension) gl.enable(gl.DEPTH_TEST);
      else gl.disable(gl.DEPTH_TEST);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    },
    readPixels(buffer) {
      if (gl.isContextLost()) buffer.fill(0);
      else gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, buffer);
      return buffer;
    },
    setSurfaceFrame(axes) {
      gl.uniformMatrix3fv(uniforms.SurfaceFrame, false, axes.flat());
    },
    draw(body, index, point, radius, dimensions, light, ringNormal, axis, opacity, flatLight, depth, inverted = false, launchAir = 0, cutout) {
      const [width, height, dpr] = dimensions;
      const [x, y] = point;
      // Clip the quad in screen space so the GPU receives bounded coordinates
      // even when a globe is much larger than the viewport.
      const padding = radius * globeDrawRadius;
      const left = inverted ? 0 : Math.max(0, x - padding);
      const right = inverted ? width : Math.min(width, x + padding);
      const top = inverted ? 0 : Math.max(0, y - padding);
      const bottom = inverted ? height : Math.min(height, y + padding);
      if (left >= right || top >= bottom) return;
      if (index < 9 || radius >= 5.5 || flatLight > .5) prepareSurface(body.name);
      const atlas = surfaces.get(body.name)?.texture;
      const texture = atlas ?? placeholder;
      if (boundTexture !== texture) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        boundTexture = texture;
      }
      if (cutout) {
        gl.activeTexture(gl.TEXTURE1);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.ALPHA, cutout.columns, cutout.rows, 0, gl.ALPHA, gl.UNSIGNED_BYTE, cutout.data);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.activeTexture(gl.TEXTURE0);
      }
      gl.uniform2f(uniforms.InvRaster, cutout ? 1 / canvas.width : 0, cutout ? 1 / canvas.height : 0);
      gl.uniform1i(uniforms.SurfaceReady, Number(Boolean(atlas)));
      gl.uniform4f(uniforms.ClipBounds, 2 * left / width - 1, 1 - 2 * bottom / height,
        2 * right / width - 1, 1 - 2 * top / height);
      gl.uniform4f(uniforms.SurfaceBounds, (left - x) / radius, (y - bottom) / radius,
        (right - x) / radius, (y - top) / radius);
      gl.uniform3fv(uniforms.Color, body.rgb);
      if (body.terrain) gl.uniform4fv(uniforms.MoonTerrain, body.terrain);
      gl.uniform3fv(uniforms.Light, light);
      gl.uniform3fv(uniforms.RingNormal, ringNormal);
      gl.uniform3fv(uniforms.Axis, axis);
      gl.uniform1f(uniforms.Type, index);
      gl.uniform1f(uniforms.Pixel, Math.max(1e-6, Math.min(1, 1 / (dpr * radius))));
      gl.uniform1f(uniforms.Opacity, opacity);
      gl.uniform1f(uniforms.FlatLight, flatLight);
      gl.uniform1f(uniforms.LaunchAir, launchAir);
      gl.uniform1i(uniforms.Inverted, Number(inverted));
      if (depthExtension) {
        gl.uniform2f(uniforms.Depth, depth ? .5 - depth.center / depth.range : .5, depth ? depth.radius / depth.range : -1);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}
