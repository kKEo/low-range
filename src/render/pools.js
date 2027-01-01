// The water of puddles and pools, drawn (what they are is in ../pools.js). Only geometry and the material, so the tests run it
// under Node; terrainMesh.js puts it into the scene, chunk by chunk.
//
// The water is murky: a few centimetres down nothing can be made out, neither ruts nor holes nor rocks. So it shows where water
// is and not how deep it is, and the driver has to find that out.

import * as THREE from '../../vendor/three.module.js';
import { mudAt, poolDepth } from '../terrainEdit.js';
import { FLUID } from '../surfaces.js';

/** From this depth on, metres, nothing under the water is seen. Up to there it fades in, which makes its edge soft. */
export const MURKY = 0.045;

/**
 * The water over the ground cells from (ix0, iz0) on, `size` of them each way, or null when there is none. It is cut into the same
 * triangles as the ground, and off where the ground comes out of it, or the mud in a rut: so its edge is where the wheels find it, and next
 * to another piece it ends in the same points as that one does. Each corner carries how deep the ground lies under it, or that mud.
 */
export function poolMesh(t, ix0, iz0, size) {
  const { pooled: P, poolY: Y, heights: H, mud: M, nv, cell, half } = t;
  if (P === null) return null;
  const pos = [], depth = [], idx = [], at = new Map();
  // A point of the water: [what tells it from others, x, z, how high the water stands over the ground there, and how high over the mud].
  const corner = (k, y, muddy) => [k, (k % nv) * cell - half, Math.floor(k / nv) * cell - half, y - H[k], muddy ? y - mudAt(t, k)[0] : 0];
  /** What is left of a ring of points where number f of theirs is over 0. A new point is reckoned from the wet end of its side, so that the triangle beyond that side, maybe in another piece, comes to the same one. */
  const cut = (ring, f) => {
    const out = [];
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length], wet = p[f] > 0;
      if (wet) out.push(p);
      if (wet !== q[f] > 0) { const [w, d] = wet ? [p, q] : [q, p], u = w[f] / (w[f] - d[f]), on = (n) => w[n] + (d[n] - w[n]) * u; out.push([`${w[0]} ${d[0]}`, on(1), on(2), on(3), on(4)]); }
    }
    return out;
  };
  const put = ([key, x, z], y) => { let v = at.get(key); if (v === undefined) { at.set(key, v = depth.length); pos.push(x, y, z); depth.push(typeof key === 'number' ? poolDepth(t, key) : 0); } return v; };   // where it was cut it has no depth
  const triangle = (a, b, c) => {
    const of = P[a] || P[b] || P[c];
    if (of === 0) return;
    const y = Y[of], muddy = M[a] !== 0 || M[b] !== 0 || M[c] !== 0;
    let ring = cut([corner(a, y, muddy), corner(b, y, muddy), corner(c, y, muddy)], 3);
    if (muddy) ring = cut(ring, 4);
    for (let i = 2; i < ring.length; i++) idx.push(put(ring[0], y), put(ring[i - 1], y), put(ring[i], y));
  };
  for (let j = iz0; j < iz0 + size; j++) for (let k = j * nv + ix0, e = k + size; k < e; k++) { triangle(k, k + nv, k + 1); triangle(k + 1, k + nv, k + nv + 1); }
  return idx.length ? sheet(new THREE.Float32BufferAttribute(pos, 3), depth, idx) : null;
}

/**
 * The same far off, where the ground is drawn coarser and takes the level of the water it is under: a layer on that ground. at: the corners
 * of the ground, `w` to a row. share: how much of what each corner stands for the water hides, 0 .. 1, where shallow water
 * counts for as much as it hides close by; the layer is as thick as that says, so a puddle smaller than a cell is a faint spot, and so is a film.
 */
export function farPools(at, w, share) {
  const idx = [];
  for (let j = 0; j < w - 1; j++) for (let k = j * w, e = k + w - 1; k < e; k++) for (const T of [[k, k + w, k + 1], [k + 1, k + w, k + w + 1]]) if (share[T[0]] + share[T[1]] + share[T[2]] > 0) idx.push(...T);
  return sheet(at, share.map((q) => q * MURKY), idx);
}

function sheet(at, depth, idx) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', at); geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
  geo.setIndex(idx); geo.computeBoundingSphere();
  return geo;
}

const RINGS = 16, SOON = 0.24, GONE = 3.2;   // so many rings at once; a wheel makes one every so many seconds, and after this long it has died away
/** Shared by all water: the time, and the rings that run out from the wheels in it: where, x and z, when they began, and how strong they are. */
const MOVES = { uTime: { value: 0 }, uRings: { value: Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, -1e3, 0)) } };

/** The rings that wheels make in water. */
export class Rings {
  constructor() { this.next = 0; this.waits = new Map(); this.on = true; this.now = 0; for (const r of MOVES.uRings.value) r.set(0, 0, -1e3, 0); }
  /** The water moves on by dt seconds. vehicles: every truck there is, on ground t; eye: where the camera is. */
  update(t, vehicles, dt, eye) {
    this.now += dt; MOVES.uTime.value = this.now; if (!this.on || !(dt > 0)) return;
    for (const v of this.waits.keys()) if (!vehicles.includes(v)) this.waits.delete(v);
    for (const v of vehicles) {
      if (Math.hypot(v.chassis.px - eye.x, v.chassis.pz - eye.z) > 50) continue;
      let W = this.waits.get(v); if (!W) this.waits.set(v, W = v.wheels.map((_, i) => ({ left: i * SOON / 4, angle: 0, x: NaN, z: NaN })));
      v.wheels.forEach((w, i) => {
        const q = W[i]; v.axles[w.axle].body.toWorld(w.lx, 0, 0, _hub); const R = v.cfg.tire.radius, moves = Math.hypot(_hub[0] - q.x, _hub[2] - q.z) + 0.6 * Math.abs(w.angle - q.angle) * R; q.angle = w.angle; q.x = _hub[0]; q.z = _hub[2];
        if ((q.left -= dt) > 0 || w.off || !(moves < 3) || t.fluidAt(_hub[0], _hub[2], _g) !== FLUID.WATER || _g[0] < _hub[1] - R || _g[0] > _hub[1] + R + 0.4) return;
        const strong = Math.min(1, moves / dt / 2.5); if (strong < 0.08) return;
        q.left = SOON; MOVES.uRings.value[this.next].set(_hub[0], _hub[2], this.now, strong); this.next = (this.next + 1) % RINGS;
      });
    }
  }
}
const _hub = new Float64Array(3), _g = new Float64Array(3);

/** How the water leans at a place: the ruffles that the air makes, `big` times as large as on a puddle, and the rings. */
const LEAN = `
  uniform float uTime; uniform vec4 uRings[${RINGS}]; varying vec2 vPlace;
  vec2 waterLean(float big, float strong) {
    vec2 p = vPlace / big; float t = uTime / sqrt(big), fine = 1.0 - smoothstep(0.02, 0.12, length(fwidth(p)));
    vec2 lean = vec2(sin(p.x * 9.0 + t * 2.1 + 2.0 * sin(p.y * 3.1 - t * 0.8)), sin(p.y * 8.0 - t * 1.7 + 2.0 * sin(p.x * 2.7 + t * 0.6))) * strong * fine;
    lean += vec2(sin(p.x * 3.7 - p.y * 2.3 + t * 1.2), sin(p.y * 4.1 + p.x * 1.9 - t * 1.0)) * strong * 0.6 * (1.0 - smoothstep(0.05, 0.3, length(fwidth(p))));
    for (int i = 0; i < ${RINGS}; i++) {
      float age = uTime - uRings[i].z; if (age > ${GONE.toFixed(1)}) continue;
      vec2 off = vPlace - uRings[i].xy; float d = length(off) + 1e-3, at = d - 0.4 - 0.85 * age, there = exp(-at * at * 9.0);
      lean += off / d * sin(at * 19.0) * there * uRings[i].w * 0.26 * (1.0 - age / ${GONE.toFixed(1)}) * (1.0 - smoothstep(0.03, 0.15, fwidth(d)));
    }
    return lean;
  }`;
/** Let water move. big, strong: of its ruffles, see LEAN. place: what gives its x and z in the world. */
function moving(shader, place, big, strong) {
  Object.assign(shader.uniforms, MOVES);
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPlace;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvPlace = ${place};`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${LEAN}`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\nvec2 ripple = waterLean(${big.toFixed(1)}, ${strong.toFixed(3)}); normal = normalize(normal + (viewMatrix * vec4(ripple.x, 0.0, ripple.y, 0.0)).xyz);`);
}

/** The water at 0 m: the lakes and the fords. One can see a little way into it. */
export function lakeMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x2c6a70, roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.78, depthWrite: false });
  m.onBeforeCompile = (shader) => moving(shader, '(modelMatrix * vec4(transformed, 1.0)).xz', 5, 0.018);
  m.customProgramCacheKey = () => 'lake';
  return m;
}

/**
 * The look of it. sky: the texture it mirrors, or null. The air ruffles it, by the place and not by the depth. It mirrors more from above than
 * water does (specularColor: 0.16, for 0.02), or it would be a brown patch from there.
 * It hides what is under it also from what is drawn later, such as the clods that a wheel throws up down there.
 */
export function poolMaterial(sky) {
  const m = new THREE.MeshStandardMaterial({ color: 0x5b5341, roughness: 0.1, metalness: 0, envMap: sky, envMapIntensity: 0.8, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aDepth; varying float vDepth;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDepth = aDepth;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');   // water is level
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vDepth;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.a *= smoothstep(0.0, ${MURKY}, vDepth);`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.16);');
    moving(shader, 'position.xz', 1, 0.009);
  };
  m.customProgramCacheKey = () => 'pool';
  return m;
}
