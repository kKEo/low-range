// Draws what flora.js scatters: the plants round the eye, each kind as one instanced mesh, plain or realistic.
// Squares are scattered as the eye comes near them and dropped behind it; nothing is made while it stands still.

import * as THREE from '../../vendor/three.module.js';
import { PLANTS, SQUARE, FIELDS, LEVEL, scatter } from '../flora.js';
import { PLAIN, REAL } from './plants.js';
import { LIFE, living, leafMaterial } from './leaves.js';

const SHADED = 48;   // metres: plants further off throw no shadow
const BUDGET = 4;    // milliseconds a frame that may go into scattering
/** Kinds drawn from more than one shape: the plants are shared out between them. */
const SHAPES = { flower: ['flower', 'flower2'] };

export class Undergrowth {
  constructor(scene, habitat) {
    this.scene = scene; this.habitat = habitat; this.level = LEVEL.OFF;
    this.kinds = []; this.left = 0; this.fresh = true; this.geos = new Map(); this.mats = new Map(); this.at = null;
  }

  _geometry(shape, real) {
    const key = `${shape}/${real}`;
    if (!this.geos.has(key)) this.geos.set(key, (real ? REAL : PLAIN)[shape]());
    return this.geos.get(key);
  }

  _material(reach, real) {
    const key = `${reach}/${real}`;
    if (!this.mats.has(key)) this.mats.set(key, real ? leafMaterial({ reach, bends: true })
      : living(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, roughness: 0.92, metalness: 0 }), { reach, bends: true }));
    return this.mats.get(key);
  }

  setLevel(level) {
    if (level === this.level) return;
    for (const k of this.kinds) for (const m of k.meshes) { this.scene.remove(m); m.dispose(); }
    this.level = level; this.at = null; this.fresh = true;   // all of it at once the first time
    const real = level === LEVEL.REALISTIC;
    this.kinds = PLANTS.filter((p) => p.per[level] > 0).map((plant) => ({
      plant, squares: new Map(), changed: true, meshes: [],
      parts: (SHAPES[plant.id] || [plant.id]).map((s) => [this._geometry(s, real), this._material(plant.reach, real)]),
    }));
  }

  /** The ground between two corners changed (metres), or everything (nothing given): scatter it again. */
  forget(x0 = -Infinity, z0 = -Infinity, x1 = Infinity, z1 = Infinity) {
    const pad = 8;
    for (const k of this.kinds) for (const sq of k.squares.values()) if ((sq.i + 1) * SQUARE > x0 - pad && sq.i * SQUARE < x1 + pad && (sq.j + 1) * SQUARE > z0 - pad && sq.j * SQUARE < z1 + pad) sq.stale = true;
    this.at = null;
  }

  /** Bring the plants round `eye` up to date. budget: how many milliseconds to spend at most. Returns how many squares are still to do. */
  update(eye, budget = this.fresh ? Infinity : BUDGET) {
    LIFE.uEye.value.copy(eye);
    if (this.at && Math.hypot(this.at.x - eye.x, this.at.z - eye.z) < 5 && !this.left) return 0;
    const until = performance.now() + budget; let made = 0;
    this.at = { x: eye.x, z: eye.z }; this.left = 0; this.fresh = false;
    const ci = Math.floor(eye.x / SQUARE), cj = Math.floor(eye.z / SQUARE);
    for (const k of this.kinds) {
      const R = k.plant.reach + 5, n = Math.ceil(R / SQUARE), want = [];
      for (let j = cj - n; j <= cj + n; j++) for (let i = ci - n; i <= ci + n; i++) {
        const d = Math.hypot(Math.max(0, i * SQUARE - eye.x, eye.x - (i + 1) * SQUARE), Math.max(0, j * SQUARE - eye.z, eye.z - (j + 1) * SQUARE));
        if (d >= R) continue;
        const sq = k.squares.get(`${i},${j}`);
        if (!sq || sq.stale) want.push([d, i, j]); else sq.seen = this.at;
      }
      want.sort((a, b) => a[0] - b[0]);
      for (const [, i, j] of want) {
        if (made > 0 && (made & 7) === 0 && performance.now() > until) { this.left++; const old = k.squares.get(`${i},${j}`); if (old) old.seen = this.at; continue; }
        k.squares.set(`${i},${j}`, { i, j, seen: this.at, list: scatter(this.habitat, k.plant, i, j, this.level) });
        k.changed = true; made++;
      }
      for (const [key, sq] of k.squares) if (sq.seen !== this.at) { k.squares.delete(key); k.changed = true; }
      if (k.changed) this._fill(k);
    }
    return this.left;
  }

  _fill(k) {
    k.changed = false;
    const N = k.parts.length, count = new Array(N).fill(0);
    let total = 0; for (const sq of k.squares.values()) total += sq.list.length / FIELDS;
    k.parts.forEach(([geo, mat], q) => {   // room for all of them, with some to spare; a mesh that is too small is made anew
      if (k.meshes[q] && k.meshes[q].instanceMatrix.count >= total) return;
      if (k.meshes[q]) { this.scene.remove(k.meshes[q]); k.meshes[q].dispose(); }
      const m = k.meshes[q] = new THREE.InstancedMesh(geo, mat, Math.ceil(total * 1.3) + 16);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(m.instanceMatrix.count * 3), 3);
      m.frustumCulled = false; m.castShadow = k.plant.casts; m.receiveShadow = true; m.matrixAutoUpdate = false;
      m.onBeforeShadow = () => { m.userData.all = m.count; m.count = m.userData.shaded; };
      m.onAfterShadow = () => { m.count = m.userData.all; };
      this.scene.add(m);
    });
    // The squares nearest the eye come first, so that the shadows can stop after them.
    const far = (sq) => Math.max(Math.abs((sq.i + 0.5) * SQUARE - this.at.x), Math.abs((sq.j + 0.5) * SQUARE - this.at.z)) > SHADED;
    const all = [...k.squares.values()], close = all.filter((sq) => !far(sq));
    let shaded = null;
    [...close, ...all.filter(far)].forEach(({ list }, n) => {
      if (n === close.length) shaded = count.slice();
      for (let a = 0; a < list.length; a += FIELDS) {
        const shade = list[a + 5], q = N > 1 ? Math.floor(shade * 97) % N : 0, m = k.meshes[q], o = count[q]++, M = m.instanceMatrix.array, C = m.instanceColor.array;
        const s = list[a + 4], wide = s * (0.85 + ((shade * 7.7) % 1) * 0.35), c = Math.cos(list[a + 3]) * wide, d = Math.sin(list[a + 3]) * wide, e = o * 16;
        M[e] = c; M[e + 1] = 0; M[e + 2] = -d; M[e + 3] = 0; M[e + 4] = 0; M[e + 5] = s; M[e + 6] = 0; M[e + 7] = 0; M[e + 8] = d; M[e + 9] = 0; M[e + 10] = c; M[e + 11] = 0;
        M[e + 12] = list[a]; M[e + 13] = list[a + 1]; M[e + 14] = list[a + 2]; M[e + 15] = 1;
        const v = 0.78 + shade * 0.4, dry = ((shade * 13.3) % 1) * 0.14; C[o * 3] = v * (1 + dry); C[o * 3 + 1] = v; C[o * 3 + 2] = v * (1 - dry);
      }
    });
    shaded ||= count;
    k.meshes.forEach((m, q) => { m.count = count[q]; m.userData.shaded = shaded[q]; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; });
  }

  /** How many plants stand, by kind (for the console and tests). */
  get counts() { return Object.fromEntries(this.kinds.map((k) => [k.plant.id, k.meshes.reduce((s, m) => s + m.count, 0)])); }
}
