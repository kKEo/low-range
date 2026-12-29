// The water of puddles and pools, drawn (what they are is in ../pools.js). Only geometry and the material, so the tests run it
// under Node; terrainMesh.js puts it into the scene, chunk by chunk.
//
// The water is murky: a few centimetres down nothing can be made out, neither ruts nor holes nor rocks. So it shows where water
// is and not how deep it is, and the driver has to find that out.

import * as THREE from '../../vendor/three.module.js';
import { mudAt, poolDepth } from '../terrainEdit.js';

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

/**
 * The look of it. sky: the texture it mirrors, or null. The air ruffles it, by the place and not by the depth. It mirrors more from above than
 * water does (specularColor: 0.16, for 0.02), or it would be a brown patch from there.
 * It hides what is under it also from what is drawn later, such as the clods that a wheel throws up down there.
 */
export function poolMaterial(sky) {
  const m = new THREE.MeshStandardMaterial({ color: 0x5b5341, roughness: 0.1, metalness: 0, envMap: sky, envMapIntensity: 0.8, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aDepth; varying float vDepth; varying vec2 vPlace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDepth = aDepth; vPlace = position.xz;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');   // water is level
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vDepth; varying vec2 vPlace;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.a *= smoothstep(0.0, ${MURKY}, vDepth);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 ruffle = vec2(sin(vPlace.x * 9.0 + 2.0 * sin(vPlace.y * 3.1)), sin(vPlace.y * 8.0 + 2.0 * sin(vPlace.x * 2.7)));
        normal = normalize(normal + (viewMatrix * vec4(ruffle.x, 0.0, ruffle.y, 0.0)).xyz * 0.008 * (1.0 - smoothstep(0.02, 0.12, length(fwidth(vPlace)))));`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.16);');
  };
  m.customProgramCacheKey = () => 'pool';
  return m;
}
