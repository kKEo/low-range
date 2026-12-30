// What the ground is made of, laid on: each ground surface has a picture of its own (the set `ground` in grain.js), which gives it grain, relief and, where it is
// wet, water in its hollows. Every point of the ground's mesh says how much of which surface it is; the shader takes the strongest two of them, so one runs over into the
// next. It is for the eye only: the wheels find the ground as smooth as its mesh is, and mud and water show no more of how deep they are than before.

import * as THREE from '../../vendor/three.module.js';
import { GROUND_SURFACES, SURF } from '../surfaces.js';
import { SETS, textureOf } from './grain.js';
import { SUN_DIR } from './world.js';

// How each surface's picture is laid on. size: metres that it covers. depth: how strongly its light and dark show; lean: how strongly its relief does. dull: 0 .. 1, a mirror to none at all.
export const SOILS = {
  grass: { size: 1.5, depth: 1.3, lean: 0.55, dull: 0.97 },
  dirt: { size: 2.4, depth: 0.9, lean: 0.9, dull: 0.96 },
  gravel: { size: 1.1, depth: 1.0, lean: 0.8, dull: 0.93 },
  rock: { size: 3.5, depth: 1.1, lean: 1.1, dull: 0.9 },
  mud: { size: 2.1, depth: 0.8, lean: 1.0, dull: 0.9 },
  sand: { size: 2.4, depth: 0.55, lean: 0.9, dull: 0.96 },
  asphalt: { size: 1.6, depth: 0.7, lean: 0.5, dull: 0.96 },
};
const BRIGHT = 0.595;  // what a picture leaves of the colour under it, on average
const FAR = 4.7;       // each picture is laid on a second time this much larger, or one would see it repeat
const PIT = 0.3;       // how thin the mud of a pit is, 0 stiff .. 1 thin (see rutMud.js)
// Mud has two pictures: its clods, and the ridges and basins they lie on, which is MIRE metres large. DEEP: metres from the top of a ridge to the bottom of a basin, as it is drawn.
const MIRE = 7.3, DEEP = 0.16, LOOKS = 12;   // LOOKS: steps in which the eye's ray goes down through it

if (GROUND_SURFACES.length !== 7 || SETS.ground.layers.length !== 8) throw new Error('src/render/soil.js draws seven ground surfaces. For another one, add a picture to PAINT and SETS.ground in src/render/grain.js, a line to SOILS, and room for it in KINDS.');

/** How much of each surface a point of the mesh is: seven shares, and how wet it is. Two attributes of four bytes. */
export class Kinds {
  constructor(count) { this.a = new Uint8Array(count * 4); this.b = new Uint8Array(count * 4); this.w = new Float64Array(7); }
  /**
   * Point v is of `surface`. worn: how much of a rut shows there, 0 .. 1; mud: how much of it the mud in that rut covers; snow: how much lies there; wet: 0 .. 1, for mud how thin it is.
   */
  set(v, surface, worn = 0, mud = 0, snow = 0, wet = 0) {
    const w = this.w, { GRASS, DIRT, GRAVEL, MUD, SAND } = SURF; w.fill(0); w[surface] = 1;
    // What the wheels leave: bare soil in grass, gravel with the fines showing, sand that no longer lies in ripples.
    const gone = surface === GRASS ? worn : surface === GRAVEL || surface === SAND ? 0.6 * worn : 0; w[surface] -= gone; w[DIRT] += gone;
    for (const [to, share] of [[MUD, mud], [SAND, snow]]) if (share > 0) { for (let i = 0; i < 7; i++) w[i] *= 1 - share; w[to] += share; }   // snow lies as sand does
    const a = this.a, b = this.b, o = v * 4;
    for (let i = 0; i < 4; i++) a[o + i] = Math.round(w[i] * 255);
    for (let i = 0; i < 3; i++) b[o + i] = Math.round(w[i + 4] * 255);
    b[o + 3] = Math.round(Math.min(1, Math.max(0, wet)) * 255);
  }
  copy(from, to) { for (const l of [this.a, this.b]) l.copyWithin(to * 4, from * 4, from * 4 + 4); }
  on(geo) { geo.setAttribute('aSoilA', new THREE.BufferAttribute(this.a, 4, true)); geo.setAttribute('aSoilB', new THREE.BufferAttribute(this.b, 4, true)); }
}

const list = (key) => `float[](${GROUND_SURFACES.map((s) => SOILS[s.id][key].toFixed(3)).join(', ')})`;
const PARS = `
  uniform lowp sampler2DArray uSoil; varying vec3 vSpot, vSlope;   // the place in the world, metres, and which way the ground looks there
  const float SIZE[7] = ${list('size')}, DEPTH[7] = ${list('depth')}, LEAN[7] = ${list('lean')}, DULL[7] = ${list('dull')};
  const int MUDDY = ${SURF.MUD};
  struct Soil { float shade, high, dull, gloss, silt, sun, sky; vec3 lean; };   // silt: how much of it is cloudy water; sun, sky: how much of their light gets there
  vec3 spotX, spotY;   // how the place changes from one pixel to the next
  vec4 soilPicture(vec2 at, vec2 dx, vec2 dy, int kind) { vec4 t = textureGrad(uSoil, vec3(at, float(kind)), dx, dy); t.xy = t.xy * 2.0 - 1.0; return t; }
  /** One picture, \`size\` metres large, from above; on a steep face from the side, or it would be drawn out there. */
  void soilLook(int kind, float size, vec3 off, out vec4 g, out vec3 lean) {
    vec3 p = vSpot / size + off, dx = spotX / size, dy = spotY / size;
#ifdef SOIL_PLAIN
    g = soilPicture(p.xz, dx.xz, dy.xz, kind); lean = vec3(g.x, 0.0, g.y);
#else
    vec3 way = abs(normalize(vSlope)); float level = smoothstep(0.55, 0.75, way.y);
    g = vec4(0.0); lean = vec3(0.0);
    if (level > 0.0) { vec4 t = soilPicture(p.xz, dx.xz, dy.xz, kind); g += t * level; lean += vec3(t.x, 0.0, t.y) * level; }
    if (level < 1.0) {
      if (way.x > way.z) { vec4 t = soilPicture(p.zy, dx.zy, dy.zy, kind); g += t * (1.0 - level); lean += vec3(0.0, t.y, t.x) * (1.0 - level); }
      else { vec4 t = soilPicture(p.xy, dx.xy, dy.xy, kind); g += t * (1.0 - level); lean += vec3(t.x, t.y, 0.0) * (1.0 - level); }
    }
#endif
  }
  Soil soilOf(int kind) {
    vec4 g; vec3 lean; soilLook(kind, SIZE[kind], vec3(0.0), g, lean);
#ifndef SOIL_PLAIN
    { vec4 h; vec3 far; soilLook(kind, SIZE[kind] * ${FAR.toFixed(1)}, vec3(0.37, 0.61, 0.13), h, far); g = mix(g, h, 0.36); lean = lean * 0.85 + far * 0.4; }
#endif
    float near = 1.0 - 0.8 * smoothstep(70.0, 260.0, length(vViewPosition));   // far off a whole hillside is in view, and with it how the picture repeats
    return Soil(1.0 + near * DEPTH[kind] * (g.z * 2.0 - 1.0), g.w, DULL[kind], 1.0, 0.0, 1.0, 1.0, near * lean * LEAN[kind]);
  }
  vec4 mudPicture(vec2 p, float size, int kind) { return soilPicture(p / size, spotX.xz / size, spotY.xz / size, kind); }
  float mudHigh(vec2 p) { return 0.55 * mudPicture(p, ${MIRE.toFixed(1)}, 7).w + 0.45 * mudPicture(p, SIZE[MUDDY], MUDDY).w; }
  /**
   * Mud: clods that stand up out of cloudy water. The ray of the eye goes down into it until it meets one, or the water, which lies level. So clods hide what is behind them,
   * and they shade each other. All of that is between the clods: how deep the mud is as a whole cannot be told. The thinner it is, the higher the water stands. From a slope it runs off.
   */
  Soil mudOf(float thin) {
    vec3 n = normalize(vSlope), eye = normalize(cameraPosition - vSpot); float far = distance(cameraPosition, vSpot);
    float line = mix(-0.4, mix(0.30, 0.80, thin), smoothstep(0.90, 0.995, n.y)), sun = 1.0; vec2 at = vSpot.xz;
#ifndef SOIL_PLAIN
    float near = 1.0 - smoothstep(22.0, 45.0, far);
    if (near > 0.0) {
      float up = max(dot(eye, n), 0.2); vec2 go = -(eye - n * dot(eye, n)).xz / up * ${DEEP} * near; at -= 0.3 * go;   // it stands a little over the mesh and goes down below it
      float was = 1.0, over = 1.0;   // the height of the ray, and how far it was over the mud
      for (int i = 1; i <= ${LOOKS}; i++) {
        float ray = 1.0 - float(i) / ${LOOKS.toFixed(1)}, gap = ray - max(mudHigh(at + go * (1.0 - ray)), line);
        if (gap <= 0.0) { was = mix(was, ray, over / (over - gap)); break; }
        was = ray; over = gap;
      }
      at += go * (1.0 - was);
      vec2 to = vec2(${(SUN_DIR.x / SUN_DIR.y).toFixed(4)}, ${(SUN_DIR.z / SUN_DIR.y).toFixed(4)}) * ${DEEP}; float here = max(mudHigh(at), line), most = 0.0;
      for (int i = 1; i <= 5; i++) { float rise = 0.07 * float(i); most = max(most, mudHigh(at + to * rise) - here - rise); }
      sun = 1.0 - 0.85 * near * smoothstep(0.0, 0.07, most);
    }
#endif
    vec4 clod = mudPicture(at, SIZE[MUDDY], MUDDY), whole = mudPicture(at, ${MIRE.toFixed(1)}, 7);
    float high = 0.55 * whole.w + 0.45 * clod.w, water = smoothstep(0.0, 0.012, line - high), silt = smoothstep(0.0, 0.10, line - high), damp = 1.0 - smoothstep(0.0, 0.28, high - line), calm = 1.0 - 0.8 * smoothstep(70.0, 260.0, far);
    float shade = (1.0 + DEPTH[MUDDY] * (0.65 * clod.z + 0.35 * whole.z - 0.5) * 2.0 * calm) * mix(1.12, 0.62, damp);
    vec3 lean = (vec3(clod.x, 0.0, clod.y) + 0.7 * vec3(whole.x, 0.0, whole.y)) * LEAN[MUDDY] * calm;
    return Soil(shade, high, mix(mix(DULL[MUDDY], 0.62, damp * damp), 0.13, water), mix(1.0 - 0.65 * damp, 1.0, water) * (1.0 - 3.0 * water * (1.0 - water)), water * mix(0.45, 1.0, silt), sun, mix(1.0, mix(0.55, 1.0, smoothstep(0.15, 0.7, high)), 1.0 - water), lean * (1.0 - water));
  }`;
const START = '#include <color_fragment>\nspotX = dFdx(vSpot); spotY = dFdy(vSpot);';
// Water in mud is full of it: the same colour, but paler, for the light comes back out of it.
const DONE = `vec3 bare = diffuseColor.rgb; diffuseColor.rgb = mix(bare * ${BRIGHT} * soil.shade, bare * 1.5 + vec3(0.066, 0.047, 0.020), soil.silt);`;

/** Give a material the picture of the ground. here: GLSL that makes \`Soil soil\` for a point; vary: what that needs from the corners. */
function soiled(name, material, here, { vertex = ['', ''], pars = '', then = '' } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSoil = { value: textureOf('ground') };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSpot, vSlope;${vertex[0]}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvSpot = (modelMatrix * vec4(transformed, 1.0)).xyz; vSlope = mat3(modelMatrix) * objectNormal;${vertex[1]}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}${pars}`)
      .replace('#include <color_fragment>', `${START}\n${here}\n${DONE}\n${then}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = soil.dull;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= soil.gloss; material.specularColorBlended *= soil.gloss; material.specularF90 *= soil.gloss;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= soil.sun; reflectedLight.directSpecular *= soil.sun; reflectedLight.indirectDiffuse *= soil.sky; reflectedLight.indirectSpecular *= soil.sky;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + mat3(viewMatrix) * soil.lean);');
  };
  material.customProgramCacheKey = () => `soil ${name}`;
  return material;
}

/** The ground itself. */
export const soilMaterial = () => soiled('ground', new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0 }), `
  float share[7] = float[](vSoilA.x, vSoilA.y, vSoilA.z, vSoilA.w, vSoilB.x, vSoilB.y, vSoilB.z), most = 0.0, next = 0.0; int one = 0, two = 0;
  for (int i = 0; i < 7; i++) { if (share[i] > most) { next = most; two = one; most = share[i]; one = i; } else if (share[i] > next) { next = share[i]; two = i; } }
  Soil soil; if (one == MUDDY) soil = mudOf(vSoilB.w); else soil = soilOf(one);
  #ifndef SOIL_PLAIN
  if (next > 0.02) {   // the higher parts of one come through the other: pebbles out of the grass, and not a line between them
    Soil other; if (two == MUDDY) other = mudOf(vSoilB.w); else other = soilOf(two);
    float k = smoothstep(-0.3, 0.3, (next - most) + 0.6 * (other.high - soil.high) * min(1.0, 4.0 * next));
    soil = Soil(mix(soil.shade, other.shade, k), mix(soil.high, other.high, k), mix(soil.dull, other.dull, k), mix(soil.gloss, other.gloss, k), mix(soil.silt, other.silt, k), mix(soil.sun, other.sun, k), mix(soil.sky, other.sky, k), mix(soil.lean, other.lean, k));
  }
  #endif
  if (one != MUDDY) soil.dull = mix(soil.dull, 0.72, vSoilB.w * (1.0 - 0.5 * soil.high));   // at the edge of water`,
{ vertex: ['\nattribute vec4 aSoilA, aSoilB; varying vec4 vSoilA, vSoilB;', '\nvSoilA = aSoilA; vSoilB = aSoilB;'], pars: 'varying vec4 vSoilA, vSoilB;' });

/**
 * The mud in ruts. It fades in over the first centimetres and is opaque from there on, so it does not show how deep it is. It hides what is drawn after it and
 * lies behind or under it: the water of a pool. aMud of its mesh: its depth in metres, and how thin it is.
 */
export const rutMudMaterial = () => soiled('rut', new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  'if (vMud.x <= 0.0) discard;\nSoil soil = mudOf(vMud.y);',
  { vertex: ['\nattribute vec2 aMud; varying vec2 vMud;', '\nvMud = aMud;'], pars: 'varying vec2 vMud;', then: 'diffuseColor.a *= smoothstep(0.0, 0.025, vMud.x);' });

/** The mud in a pit. */
export const pitMudMaterial = () => soiled('pit', new THREE.MeshStandardMaterial({ color: 0x4a3320, metalness: 0 }), `Soil soil = mudOf(${PIT});`);

/** Light graphics: one look into the pictures for a pixel. */
export function plainSoil(material, on) {
  if (!!material.defines.SOIL_PLAIN === on) return;
  if (on) material.defines.SOIL_PLAIN = 1; else delete material.defines.SOIL_PLAIN;
  material.needsUpdate = true;
}
