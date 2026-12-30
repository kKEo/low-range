// The world: a 1024 m square heightfield on a 0.5 m grid, generated from a seed.
// Physics samples the exact triangles the renderer draws, so tyres sit on what you see.
// Besides natural hills, a river valley and boundary mountains, a flat proving ground at the
// origin carries purpose-built obstacles (see `zones`).

import { RUT } from './physics/config.js';
import { SURF, FLUID, RUTS } from './surfaces.js';
import { mudBelow, mudHole, mudThin } from './rutMud.js';
import { PROP, PROPS } from './props.js';
import { layDown, over, HEAP } from './lying.js';
import { flood, POOLS } from './pools.js';
import { ruts, lying, carveRoads, digPool, layMudAlong } from './terrainEdit.js';

const { GRASS, DIRT, GRAVEL, ROCK, MUD, SAND, ASPHALT } = SURF;
const DEG = Math.PI / 180;
const NONE = [];
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };

// Let the page breathe during generation. A message channel is not slowed down in background tabs the way timers are.
export const pause = () => new Promise((resolve) => {
  if (typeof MessageChannel === 'undefined') { setTimeout(resolve, 0); return; }
  const ch = new MessageChannel();
  ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
  ch.port2.postMessage(0);
});

export const WORLD = { size: 1024, cell: 0.5, waterY: 0, campY: 10, campR: 105, fords: [20, 250] };
const TRAIL_WEAR = 0.45;   // how worn the generated trails are, 0 .. 1
export const riverX = (z) => 260 + 45 * Math.sin(z * 0.011) + 18 * Math.sin(z * 0.027 + 1.3);

/** A stream of random numbers, 0 .. 1, that is the same every time for the same seed. */
export function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// 2D simplex noise, roughly in [-1, 1].
export function simplex(seed) {
  const rnd = mulberry32(seed), perm = new Uint8Array(256), p = new Uint8Array(512);
  for (let i = 0; i < 256; i++) perm[i] = i;
  for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0, t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const d = Math.SQRT1_2, G = [d, d, -d, d, d, -d, -d, -d, 1, 0, -1, 0, 0, 1, 0, -1];
  const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
  return (x, y) => {
    const s = (x + y) * F2, i = Math.floor(x + s), j = Math.floor(y + s), t = (i + j) * G2;
    const x0 = x - (i - t), y0 = y - (j - t), i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n = 0, a = 0.5 - x0 * x0 - y0 * y0;
    if (a > 0) { const g = (p[ii + p[jj]] & 7) * 2; a *= a; n += a * a * (G[g] * x0 + G[g + 1] * y0); }
    a = 0.5 - x1 * x1 - y1 * y1;
    if (a > 0) { const g = (p[ii + i1 + p[jj + j1]] & 7) * 2; a *= a; n += a * a * (G[g] * x1 + G[g + 1] * y1); }
    a = 0.5 - x2 * x2 - y2 * y2;
    if (a > 0) { const g = (p[ii + 1 + p[jj + 1]] & 7) * 2; a *= a; n += a * a * (G[g] * x2 + G[g + 1] * y2); }
    return 70 * n;
  };
}
/** Octaves of such noise on top of each other, each half as large and half as high as the one before. */
export const fbm = (n, x, y, oct) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * n(x * f, y * f); a *= 0.5; f *= 2; } return s * 2 / (2 - Math.pow(0.5, oct - 1)); };
export const ridged = (n, x, y, oct) => { let s = 0, a = 0.5, f = 1, w = 0; for (let i = 0; i < oct; i++) { const v = 1 - Math.abs(n(x * f, y * f)); s += a * v * v; w += a; a *= 0.5; f *= 2; } return s / w; };

export class Terrain {
  constructor(opts = {}) {
    this.size = opts.size ?? WORLD.size; this.cell = opts.cell ?? WORLD.cell; this.seed = opts.seed ?? 4104;
    this.n = Math.round(this.size / this.cell); this.nv = this.n + 1;
    this.half = this.size / 2; this.inv = 1 / this.cell;
    this.heights = new Float32Array(this.nv * this.nv);
    this.surf = new Uint8Array(this.nv * this.nv);
    this.mud = new Uint16Array(this.nv * this.nv);   // the mud in the ruts (see rutMud.js)
    this.waterY = WORLD.waterY;
    this.h = 0; this.gx = 0; this.gz = 0; this.fluidY = 0; this.thin = -1; this.rut = 0;
    this._out = new Float64Array(3); this._at = new Float64Array(2); this._top = new Float64Array(3);
    this.laid = null;           // what lies on the ground (lying.js), by squares of 4 x 4 grid cells: a list for each, or null. null when nothing lies anywhere
    this.laidN = Math.ceil(this.n / 4);
    this.heaped = null;         // the first thing for which a square was full (HEAP in lying.js), or null
    this.pools = [];            // water that stands at any height, { x, z, y } each: a point and the level asked for (pools.js). What becomes of it on this ground is in the next three
    this.pooled = null;         // for each ground point the pool whose water covers it, its place in `pools` plus one, or 0; null when no pool holds water
    this.poolY = new Float64Array(POOLS + 1).fill(-Infinity);   // by the same number the level it stands at, -Infinity for none
    this.poolWet = [];          // the ground points that are covered
    this.poolWork = 0;          // how many ground points were looked at to find that
    // roads: the centre lines [[x, z], ...] of the rutted tracks, the generated trails and those laid in the editor
    this.mudPits = []; this.trees = []; this.roads = [];
    this.byways = [];           // the same for the ways round the pools on the generated trails: nothing is worn there, but no bush grows on them (habitat.js)
    this.treesEdited = false;   // set once trees are planted or removed by hand; then the whole list is saved
    this.changes = 0;           // goes up when the ground, or what is on it, has changed (rebuildFluid, indexTrees): what was worked out from it before is out of date
    this.lab = null;            // on a lab pad: its name, starts and pad (see lab.js); null in the open world
    this.gridN = Math.ceil(this.size / 8);
    this.fmask = new Uint8Array(this.gridN * this.gridN);
    this.treeCells = new Array(this.gridN * this.gridN);
    const Y = WORLD.campY;
    // x, z, heading: where a jump puts the truck. at: centre and radius of the obstacle itself, for the name on the dash.
    this.zones = [
      { name: 'Base camp', x: 0, z: -6, heading: 0, at: [0, -6, 14], tip: 'Flat ground. Try the controls, then pick an obstacle.' },
      { name: 'Twist course', x: -16, z: 6, heading: 0, at: [-16, 27, 20], tip: 'Offset bumps lift opposite corners. Open differentials spin a hanging wheel: lock them.' },
      { name: 'Rock garden', x: 26, z: 5, heading: 0, at: [26, 29, 22], tip: 'Low range, first gear, light throttle. Put tyres on top of the rocks, not the diff.' },
      { name: 'Ledges', x: -32.5, z: 6, heading: 0, at: [-32.5, 28, 19], tip: 'Three steps up, 25 to 45 cm, then two drops. Square up and keep the wheels turning slowly.' },
      { name: 'Hill climbs', x: 0, z: 40, heading: 0, at: [0, 74, 34], tip: '20° dirt on the left, 30° gravel in the middle, 40° rock on the right.' },
      { name: 'Side slope', x: -64.5, z: 6, heading: 0, at: [-60, 40, 30], tip: 'The bank steepens to 35°. Watch the roll gauge and steer downhill if it starts to go.' },
      { name: 'Mud pit', x: 20, z: -30, heading: Math.PI / 2, at: [45, -30, 24], tip: 'Momentum and wheel speed. Air down for a longer footprint.' },
      { name: 'Sand', x: -50, z: -8, heading: Math.PI, at: [-50, -38, 26], tip: 'Soft dunes sap power. Air down and keep moving.' },
      { name: 'Asphalt strip', x: -160, z: -80, heading: Math.PI / 2, at: [0, -80, 0], tip: '340 m of tarmac for acceleration and braking runs. Use 2H here.' },
      { name: 'River ford', x: 244, z: 19, heading: Math.PI / 2, at: [riverX(20), 20, 40], tip: 'About 40 cm deep at the ford. Elsewhere the river is deep enough to float the truck.' },
    ];
    this.spawnY = Y;
  }

  /** A level pad with nothing on it: the ground a lab track is built on. */
  static flat({ size, cell, level, surface }) {
    const t = new Terrain({ size, cell });
    t.heights.fill(level); t.surf.fill(surface); t.zones = []; t.spawnY = level;
    t.rebuildFluid(); t.indexTrees();
    return t;
  }

  // --- what the physics asks (the contract in physics/ground.js): every answer goes to the caller's array ---

  /**
   * The ground at (x, z), or what lies on it there, whichever is higher: out[0] its height, out[1] and out[2] its slope
   * along x and z. The physics asks this some 400 times a step, so it has to stay small enough for the engine to build
   * it into the tyre loop: 460 bytecodes on V8 (node --trace-turbo-inlining tells). Hence the point goes to over() in an array.
   */
  probe(x, z, out) {
    const n = this.n, nv = this.nv, inv = this.inv, H = this.heights;
    let fx = (x + this.half) * inv, fz = (z + this.half) * inv;
    if (!(fx > 0)) fx = 0; else if (fx > n - 0.001) fx = n - 0.001;
    if (!(fz > 0)) fz = 0; else if (fz > n - 0.001) fz = n - 0.001;
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, i = iz * nv + ix;
    const h10 = H[i + 1], h01 = H[i + nv];
    if (tx + tz <= 1) {
      const h00 = H[i];
      out[1] = (h10 - h00) * inv; out[2] = (h01 - h00) * inv;
      out[0] = h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    } else {
      const h11 = H[i + nv + 1];
      out[1] = (h11 - h01) * inv; out[2] = (h11 - h10) * inv;
      out[0] = h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
    }
    const laid = this.laid;
    if (laid === null) return;
    const list = laid[(iz >> 2) * this.laidN + (ix >> 2)];
    if (list !== null) { const at = this._at; at[0] = fx; at[1] = fz; over(list, at, out); }
  }

  /** As probe, but the bare ground, without what lies on it: for whatever is to be stood or laid on it. */
  bare(x, z, out) {
    const laid = this.laid;
    this.laid = null; this.probe(x, z, out); this.laid = laid;
  }

  /** The same for the surface: what the bare ground at (x, z) is made of, without what lies on it. */
  bareSurface(x, z) {
    const laid = this.laid;
    this.laid = null; const s = this.surface(x, z); this.laid = laid;
    return s;
  }

  /** What lies on the ground at (x, z) and comes out of it there, as an entry of `trees`; null where the ground is bare. */
  lyingAt(x, z) { const l = this._lying(x, z); return l && l.of; }

  _lying(x, z) {
    if (this.laid === null) return null;
    const n = this.n, ix = clamp(((x + this.half) * this.inv) | 0, 0, n - 1), iz = clamp(((z + this.half) * this.inv) | 0, 0, n - 1);
    const list = this.laid[(iz >> 2) * this.laidN + (ix >> 2)];
    if (list === null) return null;
    this.bare(x, z, this._top); this._at[0] = (x + this.half) * this.inv; this._at[1] = (z + this.half) * this.inv;
    return over(list, this._at, this._top);
  }

  /** The surface at (x, z), as a place in SURFACES: of the ground, or of what lies on it there. How worn into ruts it is there, 0 .. 1, goes to out[0]. */
  surfaceAt(x, z, out) {
    if (this.laid !== null) { const l = this._lying(x, z); if (l !== null) { out[0] = 0; return l.surf; } }
    const n = this.n;
    const ix = clamp(Math.round((x + this.half) * this.inv), 0, n), iz = clamp(Math.round((z + this.half) * this.inv), 0, n);
    const s = this.surf[iz * this.nv + ix];
    out[0] = (s >> 3) / RUT.levels;
    return s & 7;
  }

  /**
   * What stands on the ground at (x, z): a place in FLUIDS (surfaces.js), 0 for dry. The level it stands at goes to out[0]; out[1] says how thin the mud in a rut is, -1 for any other fluid.
   * A mud pit answers before all else, then the highest of a pool, the mud in a rut and the water at 0 m.
   */
  fluidAt(x, z, out) {
    const m = this.fmask[((z + this.half) >> 3) * this.gridN + ((x + this.half) >> 3)];
    if (!m) return FLUID.NONE;
    out[1] = -1;
    if (m & 2) {
      for (const p of this.mudPits) { const a = (x - p.x) / p.rx, b = (z - p.z) / p.rz; if (a * a + b * b < 1) { out[0] = p.y; return FLUID.MUD; } }
    }
    if (m & 16) { const f = this._inPool(m, x, z, out); if (f !== 0) return f; }
    if (m & 8 && this._rutMud(x, z, out) && !(m & 1 && out[0] < this.waterY)) return FLUID.MUD;
    if (m & 1) { out[0] = this.waterY; out[1] = -1; return FLUID.WATER; }
    return FLUID.NONE;
  }

  /** What fluidAt answers under the water of a pool: that water, or the mud in a rut that stands higher. NONE beside it. (A function of its own, or fluidAt would be too long for the engine to build it into the step.) */
  _inPool(m, x, z, out) {
    const level = this.poolLevel(x, z);
    if (level === -Infinity) return FLUID.NONE;
    if (m & 8 && this._rutMud(x, z, out) && out[0] >= level) return FLUID.MUD;
    out[0] = level; out[1] = -1;
    return FLUID.WATER;
  }

  /**
   * Which pool has its water at (x, z), as its place in `pools` plus one; 0 for none. It is there where it covers a corner of the ground's
   * triangle: as with the water at 0 m, the ground may still come out of it at the point itself.
   */
  poolAt(x, z) {
    const P = this.pooled;
    if (P === null) return 0;
    const n = this.n, nv = this.nv, fx = clamp((x + this.half) * this.inv, 0, n - 0.001), fz = clamp((z + this.half) * this.inv, 0, n - 0.001), ix = fx | 0, iz = fz | 0, i = iz * nv + ix;
    return P[fx - ix + fz - iz <= 1 ? i : i + nv + 1] || P[i + 1] || P[i + nv];
  }

  /** The level of the pool water at (x, z), also over a mud pit; -Infinity where there is none. */
  poolLevel(x, z) { return this.poolY[this.poolAt(x, z)]; }

  /**
   * The mud standing in a rut at (x, z): its level to out[0], how thin it is to out[1]. False where the ground is dry
   * or comes up through it. The level is taken from the corners of the ground triangle that hold mud.
   */
  _rutMud(x, z, out) {
    const n = this.n, nv = this.nv, H = this.heights, S = this.surf, M = this.mud;
    const fx = clamp((x + this.half) * this.inv, 0, n - 0.001), fz = clamp((z + this.half) * this.inv, 0, n - 0.001);
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, i = iz * nv + ix, low = tx + tz <= 1;
    let sum = 0, level = 0, thin = 0, ground = 0;
    for (let c = 0; c < 3; c++) {
      const k = c === 0 ? (low ? i : i + nv + 1) : c === 1 ? i + 1 : i + nv;
      const w = c === 0 ? Math.abs(1 - tx - tz) : c === 1 ? (low ? tx : 1 - tz) : (low ? tz : 1 - tx);
      const m = M[k], s = S[k];
      ground += w * H[k];
      if (m === 0) continue;
      sum += w; thin += w * mudThin(m);
      level += w * (H[k] + RUTS[s & 7].depth * (s >> 3) / RUT.levels + mudHole(m) - mudBelow(m));
    }
    if (sum < 1e-6 || level <= ground * sum) return false;
    out[0] = level / sum; out[1] = thin / sum;
    return true;
  }

  /** The trees and posts near (x, z): what stops the bumper. What lies on the ground is in probe. */
  propsNear(x, z) {
    return this.treeCells[((z + this.half) >> 3) * this.gridN + ((x + this.half) >> 3)] || NONE;
  }

  // --- the same for the editor, the tools and the tests, which find it handier to read the answer off the terrain ---

  /** Height and gradient at (x, z), written to this.h, this.gx, this.gz. */
  sample(x, z) { const o = this._out; this.probe(x, z, o); this.h = o[0]; this.gx = o[1]; this.gz = o[2]; }

  heightAt(x, z) { this.sample(x, z); return this.h; }

  /** Surface type at (x, z). How worn into ruts it is there, 0 .. 1, goes to this.rut. */
  surface(x, z) { const s = this.surfaceAt(x, z, this._out); this.rut = this._out[0]; return s; }

  /** What stands on the ground at (x, z), as fluidAt gives it. The level it stands at goes to this.fluidY, how thin the mud in a rut is to this.thin. */
  fluid(x, z) { const f = this.fluidAt(x, z, this._out); if (f) { this.fluidY = this._out[0]; this.thin = this._out[1]; } return f; }

  /** Name of the place the truck is in. */
  placeName(x, z) {
    if (this.lab) return this.lab.name;
    let best = null, bd = 1;
    for (const q of this.zones) { const d = Math.hypot(x - q.at[0], z - q.at[1]) / (q.at[2] || 1e-9); if (d < bd) { bd = d; best = q.name; } }
    if (best) return best;
    if (Math.abs(z + 80) < 8 && Math.abs(x) < 175) return 'Asphalt strip';
    if (Math.hypot(x, z) < WORLD.campR + 20) return 'Proving ground';
    if (Math.abs(x - riverX(z)) < 9) return 'River';
    return 'Open country';
  }

  treesNear(x, z) { return this.propsNear(x, z); }

  _stamp(x0, x1, z0, z1, fn) {
    const nv = this.nv, inv = this.inv, half = this.half, c = this.cell;
    const ix0 = Math.max(0, Math.floor((x0 + half) * inv)), ix1 = Math.min(nv - 1, Math.ceil((x1 + half) * inv));
    const iz0 = Math.max(0, Math.floor((z0 + half) * inv)), iz1 = Math.min(nv - 1, Math.ceil((z1 + half) * inv));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) fn(ix * c - half, iz * c - half, iz * nv + ix);
  }

  async generate(progress) {
    const nv = this.nv, c = this.cell, half = this.half, H = this.heights, S = this.surf;
    const nA = simplex(this.seed), nB = simplex(this.seed + 101), nC = simplex(this.seed + 202);
    const rand = mulberry32(this.seed + 7);
    const Y = WORLD.campY, fords = WORLD.fords;
    const tick = async (f) => { if (progress) progress(f); await pause(); };

    // 1. Natural ground.
    for (let iz = 0; iz < nv; iz++) {
      const z = iz * c - half, rx = riverX(z);
      let fordW = 0;
      for (const f of fords) fordW = Math.max(fordW, 1 - smooth(8, 20, Math.abs(z - f)));
      for (let ix = 0; ix < nv; ix++) {
        const x = ix * c - half, dR = Math.abs(x - rx);
        let hills = 16 + 17 * fbm(nA, x * 0.0022, z * 0.0022, 4) + 6 * fbm(nB, x * 0.009 + 40, z * 0.009 - 70, 3);
        if (hills < 3) hills = 3 + (hills - 3) * 0.2;
        const am = Math.max(Math.abs(x), Math.abs(z));
        let edge = 0, mount = 0;
        if (am > 365) { edge = smooth(365, 500, am); const w = smooth(466, 508, am); mount = edge * (20 + 60 * ridged(nC, x * 0.007, z * 0.007, 3)) + w * w * 110; }
        let h = 1.5 + (hills - 1.5) * Math.pow(smooth(9, 190, dR), 1.2) + mount * smooth(8, 60, dR);
        const rk = smooth(0.30, 0.62, nA(x * 0.006 + 90, z * 0.006 - 40));
        // Ground roughness: gentle swells some 13 m long plus small lumps. Shorter, taller waves than this
        // sit on the truck's pitch resonance at 30 to 50 km/h and throw it into the air every few metres.
        const rough = 0.13 * fbm(nB, x * 0.075 + 31, z * 0.075 - 17, 2) + 0.03 * nC(x * 0.6, z * 0.6);
        const rr = smooth(0.45, 0.9, rk);   // broken ground only where the surface is visibly rock
        let r = rough * (1 + 1.5 * rr);
        if (rr > 0) r += rr * 0.26 * ridged(nC, x * 0.19 + 5, z * 0.19, 2);
        let s = edge > 0.8 || rk > 0.55 ? ROCK : nB(x * 0.02 + 7, z * 0.02 + 3) > 0.36 ? DIRT : GRASS;
        const rc = Math.sqrt(x * x + z * z);
        if (rc < 155) { const bf = 1 - smooth(WORLD.campR, 155, rc); h = lerp(h, Y, bf); r *= 1 - 0.8 * bf; if (bf > 0.5) s = DIRT; }
        h += r;
        if (dR < 28) {
          const depth = lerp(1.05, 0.40, fordW);
          const prof = dR < 6.5 ? -depth * (1 - (dR / 6.5) * (dR / 6.5)) : lerp(1.5 * smooth(6.5, 13, dR), Math.min(1.5, 0.085 * (dR - 6.5)), fordW);
          const w = lerp(1 - smooth(13, 26, dR), 1 - smooth(22, 28, dR), fordW);
          h = lerp(h, prof + rough * 0.25, w);
          if (dR < 8) s = GRAVEL; else if (dR < 16) s = fordW > 0.5 ? GRAVEL : SAND;
        }
        H[iz * nv + ix] = h; S[iz * nv + ix] = s;
      }
      if ((iz & 63) === 0) await tick(0.75 * iz / nv);
    }

    // 2. Steep natural ground is bare rock.
    for (let iz = 1; iz < nv - 1; iz++) {
      for (let ix = 1; ix < nv - 1; ix++) {
        const k = iz * nv + ix, gx = (H[k + 1] - H[k - 1]) * this.inv * 0.5, gz = (H[k + nv] - H[k - nv]) * this.inv * 0.5;
        if (gx * gx + gz * gz > 0.40 && S[k] !== GRAVEL) S[k] = ROCK;
      }
    }
    await tick(0.8);

    // 3. Trails, then the proving ground.
    this._roads([
      [[100, 8], [150, 16], [205, 20], [244, 19], [riverX(20), 20], [riverX(20) + 45, 24], [352, 80], [345, 160], [riverX(250) + 40, 235], [riverX(250), 250], [250, 258], [150, 244], [40, 222], [-60, 232], [-170, 200], [-252, 120], [-272, 0], [-232, -110], [-140, -172], [-30, -162], [40, -126], [64, -98]],
      [[0, 100], [6, 140], [30, 180], [40, 222]],
    ]);
    await tick(0.86);
    this._provingGround(rand);
    // Traffic has worn ruts into the trails. The first trail runs out at both ends; the second ends on the first.
    this.roads.forEach((P, i) => ruts(this, P, TRAIL_WEAR, { fade: [true, i === 0] }));
    await tick(0.9);

    this._plantTrees(rand, nA);
    this._strew(mulberry32(this.seed + 909));   // a stream of its own, so the trees stay where they are
    this._puddles(mulberry32(this.seed + 1313));   // another, and last of all: it looks for places where nothing stands or lies, so all that stays where it is
    await tick(1);
    return this;
  }

  /** Where there is water at 0 m (1), a mud pit (2), mud in ruts (8) or a pool (16), on an 8 m grid. Run again after the ground, the mud pits, that mud or the pools change. */
  rebuildFluid() {
    const nv = this.nv, c = this.cell, half = this.half, H = this.heights, M = this.mud, gn = this.gridN, level = this.waterY + 0.02;
    this.changes++; this.fmask.fill(0);
    for (let iz = 0; iz < nv; iz++) {
      const row = Math.min(gn - 1, (iz * c) >> 3) * gn;
      for (let ix = 0, k = iz * nv; ix < nv; ix++, k++) {
        if (H[k] < level) this.fmask[row + Math.min(gn - 1, (ix * c) >> 3)] |= 1;
        if (M[k] !== 0) for (let a = -1; a <= 1; a += 2) for (let b = -1; b <= 1; b += 2) {   // the ground cells round the point, which may lie in the next square
          const gx = ((ix + a * 0.5) * c) >> 3, gz = ((iz + b * 0.5) * c) >> 3;
          if (gx >= 0 && gz >= 0 && gx < gn && gz < gn) this.fmask[gz * gn + gx] |= 8;
        }
      }
    }
    for (let k = 0; k < this.fmask.length; k++) {   // grow by one cell so the bank next to the water is covered
      if (this.fmask[k] & 1) for (const o of [-1, 1, -gn, gn]) { const j = k + o; if (j >= 0 && j < this.fmask.length && !(this.fmask[j] & 1)) this.fmask[j] |= 4; }
    }
    for (let k = 0; k < this.fmask.length; k++) if (this.fmask[k] & 4) this.fmask[k] = (this.fmask[k] & ~4) | 1;
    for (const p of this.mudPits) {
      for (let z = p.z - p.rz; z <= p.z + p.rz + 8; z += 8) for (let x = p.x - p.rx; x <= p.x + p.rx + 8; x += 8) {
        const gx = (x + half) >> 3, gz = (z + half) >> 3;
        if (gx >= 0 && gz >= 0 && gx < gn && gz < gn) this.fmask[gz * gn + gx] |= 2;
      }
    }
    this.rebuildPools();
  }

  /** The water of the pools alone: enough when only `pools` changed. */
  rebuildPools() {
    const { fmask: F, nv, cell: c, gridN: gn } = this, { on, levels, wet, looked } = flood(this, this.pools);
    this.pooled = on; this.poolY = levels; this.poolWet = wet; this.poolWork = looked;
    for (let i = 0; i < F.length; i++) F[i] &= ~16;
    for (const k of wet) {   // as with the mud: the cells round a ground point, which may lie in the next square
      const ix = k % nv, iz = (k - ix) / nv;
      for (let a = -0.5; a < 1; a++) for (let b = -0.5; b < 1; b++) F[(((iz + b) * c) >> 3) * gn + (((ix + a) * c) >> 3)] |= 16;
    }
  }

  /** The 8 m grid the truck uses to find trunks near it, and the squares of what lies on the ground. Run again after `trees` has changed. */
  indexTrees() {
    const half = this.half, gn = this.gridN;
    this.changes++; this.treeCells = new Array(gn * gn);
    for (const t of this.trees) {
      t.solid = (PROPS[t.kind] || PROPS[0]).solid;   // how much of its height stops the truck
      if (!t.solid) continue;   // a bush gives way
      const rr = t.r + 0.1;
      for (const [ox, oz] of [[-rr, -rr], [rr, -rr], [-rr, rr], [rr, rr]]) {
        const gx = (t.x + ox + half) >> 3, gz = (t.z + oz + half) >> 3;
        if (gx < 0 || gz < 0 || gx >= gn || gz >= gn) continue;
        const k = gz * gn + gx, list = this.treeCells[k] || (this.treeCells[k] = []);
        if (!list.includes(t)) list.push(t);
      }
    }
    this.layAll();
  }

  /** Lay the rocks, logs and the like down on the ground as it is now, and sort them into the squares that probe looks in. */
  layAll() {
    const n = this.laidN, bare = (x, z, out) => this.bare(x, z, out);
    let laid = null; this.heaped = null;
    for (const t of this.trees) {
      if (!PROPS[t.kind]?.lies) continue;
      if (laid === null) laid = new Array(n * n).fill(null);
      const l = layDown(t, bare, this);
      const x0 = Math.max(0, Math.floor((l.fx - l.ex) / 4)), x1 = Math.min(n - 1, Math.floor((l.fx + l.ex) / 4));
      const z0 = Math.max(0, Math.floor((l.fz - l.ez) / 4)), z1 = Math.min(n - 1, Math.floor((l.fz + l.ez) / 4));
      for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) { const k = iz * n + ix; if (laid[k] === null) laid[k] = [l]; else if (laid[k].length < HEAP) laid[k].push(l); else if (this.heaped === null) this.heaped = t; }
    }
    this.laid = laid;
  }

  // Trails: a spline through each list of points, and the ground carved along it. A trail that ends on one laid before it meets it at its height.
  _roads(lines) {
    carveRoads(this, lines.map((pts) => {
      const P = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, pts.length - 1)];
        const n = Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 2);
        for (let j = 0; j < n; j++) {
          const t = j / n, t2 = t * t, t3 = t2 * t;
          P.push([0, 1].map((a) => 0.5 * (2 * p1[a] + (p2[a] - p0[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * t3)));
        }
      }
      P.push(pts[pts.length - 1]);
      return P;
    }), { natural: (x, z) => 1 - smooth(26, 44, Math.abs(x - riverX(z))) });   // keep the natural profile where a trail dips into the river
  }

  _provingGround(rand) {
    const H = this.heights, S = this.surf, Y = WORLD.campY;
    const pad = (x0, x1, z0, z1, s) => this._stamp(x0 - 2, x1 + 2, z0 - 2, z1 + 2, (x, z, k) => {
      const d = Math.max(x0 - x, x - x1, z0 - z, z - z1, 0);
      H[k] = lerp(H[k], Y, 1 - smooth(0, 2, d));
      if (d === 0) S[k] = s;
    });

    // Asphalt strip.
    this._stamp(-190, 190, -102, -58, (x, z, k) => {
      const d = Math.hypot(Math.max(Math.abs(x) - 170, 0), Math.max(Math.abs(z + 80) - 4, 0));
      H[k] = lerp(H[k], Y, 1 - smooth(0.5, 18, d));
      if (d < 0.01) S[k] = ASPHALT; else if (d < 1.6) S[k] = GRAVEL;
    });

    // Twist course: offset bumps, one wheel track apart.
    pad(-19.5, -12.5, 9, 46, DIRT);
    for (let i = 0; i < 12; i++) {
      const cz = 15 + i * 2.3, cx = -16 + (i % 2 ? 0.8 : -0.8);
      this._stamp(cx - 1.3, cx + 1.3, cz - 1.3, cz + 1.3, (x, z, k) => { const r = Math.hypot(x - cx, z - cz) / 1.25; if (r < 1) H[k] = Math.max(H[k], Y + 0.29 * (1 + Math.cos(Math.PI * r))); });
    }

    // Rock garden.
    pad(10, 42, 9, 49, ROCK);
    for (let i = 0; i < 170; i++) {
      const cx = 12 + rand() * 28, cz = 15 + rand() * 31, R = 0.7 + rand(), hgt = (0.16 + rand() * 0.42) * (rand() < 0.15 ? 1.5 : 1), e = 0.6 + rand() * 0.5;
      this._stamp(cx - R, cx + R, cz - R, cz + R, (x, z, k) => { const q = 1 - ((x - cx) * (x - cx) + (z - cz) * (z - cz)) / (R * R); if (q > 0) H[k] = Math.max(H[k], Y + hgt * Math.pow(q, e)); });
    }

    // Ledges: three steps up, two drops down.
    pad(-36, -29, 9, 48, ROCK);
    this._stamp(-35.5, -29.5, 12, 44, (_x, z, k) => {
      const st = (z0, hgt) => hgt * clamp((z - z0) / 0.5, 0, 1);
      H[k] = Y + st(16, 0.25) + st(21, 0.35) + st(26, 0.45) - st(31, 0.45) - st(36, 0.6);
    });

    // Hill climbs: 20, 30 and 40 degrees up, 22 degrees down the back.
    const HH = 7.5, back = Math.tan(22 * DEG);
    this._stamp(-31, 31, 50, 103, (x, z, k) => {
      const tn = Math.tan((20 + 10 * smooth(-12, -7, x) + 10 * smooth(7, 12, x)) * DEG);
      const p = Math.min((z - (76 - HH / tn)) * tn, HH, (82 + HH / back - z) * back) * (1 - smooth(26, 30, Math.abs(x)));
      if (p <= 0) return;
      H[k] = Math.max(H[k], Y + p);
      S[k] = x < -9.5 ? DIRT : x < 9.5 ? GRAVEL : ROCK;
    });

    // Side slope: a bank that steepens from 0 to 35 degrees.
    this._stamp(-68, -52, 14, 70, (x, z, k) => {
      const t = Math.tan(35 * DEG * smooth(18, 58, z) * (1 - smooth(62, 69, z)));
      const p = x < -61 ? (x + 68) * t : (-52 - x) * 7 * t / 9;
      if (p > 0) { H[k] = Y + p; S[k] = DIRT; }
    });

    // Mud pit.
    const mud = { x: 45, z: -30, rx: 17, rz: 8, y: Y - 0.07 };
    this.mudPits.push(mud);
    this._stamp(mud.x - 21, mud.x + 21, mud.z - 11, mud.z + 11, (x, z, k) => {
      const q = ((x - mud.x) / mud.rx) ** 2 + ((z - mud.z) / mud.rz) ** 2;
      if (q < 1) H[k] = Y - 0.5 * Math.pow(1 - q, 0.7);
      if (q < 1.4) S[k] = MUD;
    });

    // Sand dunes.
    this._stamp(-76, -24, -64, -12, (x, z, k) => {
      const w = 1 - smooth(18, 25, Math.hypot(x + 50, z + 38));
      if (w <= 0) return;
      H[k] += w * (0.5 * Math.sin(x * 0.5 + 1.3 * Math.sin(z * 0.21)) + 0.22 * Math.sin(z * 0.9 + x * 0.2));
      if (w > 0.25) S[k] = SAND;
    });
  }

  _plantTrees(rand, noise) {
    const half = this.half, gn = this.gridN, step = 8;
    const road = new Uint8Array(gn * gn);
    for (const P of this.roads) for (const [x, z] of P) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const gx = ((x + half) >> 3) + a, gz = ((z + half) >> 3) + b;
      if (gx >= 0 && gz >= 0 && gx < gn && gz < gn) road[gz * gn + gx] = 1;
    }
    for (let z = -half + 24; z < half - 24; z += step) {
      for (let x = -half + 24; x < half - 24; x += step) {
        const tx = x + (rand() - 0.5) * step * 0.9, tz = z + (rand() - 0.5) * step * 0.9, r1 = rand(), r2 = rand(), r3 = rand(), r4 = rand();
        const dens = noise(tx * 0.004 + 300, tz * 0.004 - 200) * 0.5 + 0.5;
        if (r1 > dens * 1.3 - 0.15) continue;
        if (Math.hypot(tx, tz) < 168 || (Math.abs(tz + 80) < 30 && Math.abs(tx) < 200)) continue;
        if (road[((tz + half) >> 3) * gn + ((tx + half) >> 3)]) continue;
        if (this.surface(tx, tz) !== GRASS) continue;
        this.sample(tx, tz);
        if (this.h < 1.9 || this.gx * this.gx + this.gz * this.gz > 0.17) continue;
        const t = { x: tx, z: tz, y: this.h - 0.3, r: 0.17 + r2 * 0.14, h: 7 + r3 * 8, kind: r4 < 0.78 ? 0 : 1, rot: r4 * 40 };
        this.trees.push(t);
      }
    }
    this.indexTrees();
  }

  /** Lay logs, roots, stumps and rocks on the trails, each small enough for the stock truck in low range, and larger ones beside them. Run after the trees. */
  _strew(rand) {
    const things = [], gn = this.gridN, half = this.half, lim = half - 40, b = new Float64Array(3);
    const ends = this.roads.flatMap((P) => [P[0], P[P.length - 1]]);
    /** Kept clear: the proving ground, the asphalt strip, the fords, and where a trail ends or meets another. room: how far the thing itself reaches. */
    const clear = (x, z, room) => Math.hypot(x, z) > 172 + room && !(Math.abs(z + 80) < 14 + room && Math.abs(x) < 185 + room) && WORLD.fords.every((f) => Math.hypot(x - riverX(f), z - f) > 32 + room) && ends.every(([a, c]) => Math.hypot(a - x, c - z) > 24 + room) && Math.max(Math.abs(x), Math.abs(z)) < lim;
    const put = (kind, x, z, turn, r, h) => { if (clear(x, z, r)) things.push(lying(kind, x, z, turn, r, h)); };
    /** The trees within about 20 m. None stand within 8 m of a trail, so by a trail 3 of them are a wood; in the thick of one there are 14 and more. */
    const wood = (x, z) => {
      const gx = (x + half) >> 3, gz = (z + half) >> 3; let n = 0;
      for (let j = Math.max(0, gz - 2); j <= Math.min(gn - 1, gz + 2); j++) for (let i = Math.max(0, gx - 2); i <= Math.min(gn - 1, gx + 2); i++) n += (this.treeCells[j * gn + i] || NONE).length;
      return n;
    };
    const stony = (x, z) => { const s = this.surface(x, z); return s === ROCK || s === GRAVEL; };

    // 1. On the trails: something every 45 to 110 m, as the country beside it has it.
    for (const P of this.roads) {
      let next = 30 + rand() * 40, gone = 0;
      for (let i = 1; i < P.length; i++) {
        const [x, z] = P[i], dx = x - P[i - 1][0], dz = z - P[i - 1][1], l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
        gone += l;
        if (gone < next) continue;
        next = gone + 45 + rand() * 65;
        const way = Math.atan2(ux, uz), side = rand() < 0.5 ? 1 : -1, pick = rand(), at = (s, o) => [x + ux * s + uz * o, z + uz * s - ux * o];   // s along the trail, o across it
        const beside = [9, -9, 13, -13].filter((o) => stony(...at(0, o))).length;
        if (wood(x, z) >= 3) {
          if (pick < 0.6) put(PROP.TIMBER, ...at(0, (rand() - 0.5) * 1.6), way + Math.PI / 2 + (rand() - 0.5) * 0.7, 3 + rand() * 1.5, 0.16 + rand() * 0.14);
          else {   // where a tree was cut at the edge of the trail: its stump, and for some of them the roots, which run out under the wheels
            const spot = at(0, side * (2.7 + rand() * 0.4));
            put(PROP.STUB, ...spot, rand() * 40, 0.4 + rand() * 0.2, 0.25 + rand() * 0.15);
            if (pick < 0.9) put(PROP.ROOTS, ...spot, rand() * 40, 2.3 + rand() * 0.2, 0.12 + rand() * 0.09);
          }
        } else if (beside >= 2) {
          const n = 8 + Math.floor(rand() * 13);
          for (let k = 0; k < n; k++) { const h = 0.07 + 0.15 * rand() * rand(); put(PROP.STONE, ...at((rand() - 0.5) * 12, (rand() - 0.5) * 5), rand() * 40, Math.max(0.1, h * (1 + 0.6 * rand())), h); }
        } else for (let k = pick < 0.5 ? 1 : 2; k > 0; k--) { const h = 0.18 + rand() * 0.1; put(PROP.STONE, ...at(k * 3 - 4, side * (0.7 + rand() * 0.9) * (k > 1 ? -1 : 1)), rand() * 40, h * (1 + 0.4 * rand()), h); }
      }
    }

    // 2. Beside them: boulders where the ground is rock, and fallen logs in thick woods.
    const road = (x, z) => this.roads.some((P) => P.some(([a, c]) => Math.abs(a - x) < 11 && Math.abs(c - z) < 11));
    for (let i = 0, rocks = 0, logs = 0; i < 6000 && (rocks < 90 || logs < 110); i++) {
      const x = (rand() - 0.5) * 2 * lim, z = (rand() - 0.5) * 2 * lim, turn = rand() * 40, big = rand(), tall = rand();
      this.bare(x, z, b);
      if (b[0] < 2.2 || b[1] * b[1] + b[2] * b[2] > 0.2 || road(x, z)) continue;
      if (rocks < 90 && this.surface(x, z) === ROCK) { rocks++; put(big < 0.3 ? PROP.FLAGSTONE : PROP.STONE, x, z, turn, 0.7 + big * 0.8, 0.35 + tall * 0.65); } else if (logs < 110 && wood(x, z) >= 14) {
        const r = 1.6 + big * 2.6, sn = Math.sin(turn), cs = Math.cos(turn);
        let free = true; for (let s = -r; s <= r && free; s += 0.7) free = !this.propsNear(x + sn * s, z + cs * s).some((o) => Math.hypot(o.x - x - sn * s, o.z - z - cs * s) < 1);
        if (free) { logs++; put(PROP.TIMBER, x, z, turn, r, 0.2 + tall * 0.35); }
      }
    }
    this.trees = this.trees.concat(things); this.indexTrees();
  }

  /**
   * Lay puddles and pools along the trails: puddles where a trail sags and here and there where it is level, and every few hundred metres a
   * pool over soft mud, with a way round it. Run after all else, for the water keeps clear of whatever stands or lies on the ground.
   * That comes to some 20 of the 255 waters a ground can hold (POOLS): the rest is for the player.
   */
  _puddles(rand) {
    const H = this.heights, o = new Float64Array(3), bare = (x, z) => { this.bare(x, z, o); return o[0]; };
    const ends = this.roads.flatMap((P) => [P[0], P[P.length - 1]]), hollows = [];
    /** Kept clear: the proving ground, the asphalt strip, the river, and where a trail ends or meets another. room: how far the ground is changed. */
    const open = (x, z, room) => Math.hypot(x, z) > 170 + room && !(Math.abs(z + 80) < 8 + room && Math.abs(x) < 175 + room) && Math.abs(x - riverX(z)) > 45 + room && ends.every(([a, c]) => Math.hypot(a - x, c - z) > 24);
    /** Is nothing within `room` metres of (x, z), neither a trunk nor what lies there? */
    const free = (near, x, z, room) => near.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + room);

    /** Dig a hollow under the ruts at (x, z), which stay: `deep` metres in the middle, `long` to either end along the trail (ux, uz), with more of it under one rut than the other when `lean` is not 0. */
    const hollow = (x, z, ux, uz, deep, long, lean) => {
      const was = [], from = [null, null];   // the heights before, and for each rut the ground point that went down the most
      this._stamp(x - long - 3, x + long + 3, z - long - 3, z + long + 3, (px, pz, k) => {
        const s = (px - x) * ux + (pz - z) * uz, u = (px - x) * uz - (pz - z) * ux, side = u < 0 ? 0 : 1;
        if (Math.abs(s) >= long || Math.abs(u) >= 2.6) return;
        const dug = deep * Math.cos(Math.PI / 2 * s / long) ** 2 * (1 - smooth(1.4, 2.6, Math.abs(u))) * (1 - Math.max(0, lean * clamp(u, -1, 1)));
        was.push([k, H[k]]); H[k] -= dug;
        if (Math.abs(Math.abs(u) - RUT.gauge / 2) < 0.4 && !(from[side]?.dug >= dug)) from[side] = { x: px, z: pz, k, dug };
      });
      hollows.push({ was, pools: from.filter(Boolean).map((p) => ({ x: p.x, z: p.z, y: H[p.k] + p.dug })) });
    };

    /** The way past a pool of radius r at P[i], on that side (-1 or 1), as a list of points, or null when the truck cannot drive there. It leaves the trail some metres before the water and comes back behind it, over ground that leans little and has nothing on it. */
    const wayRound = (P, i, r, side, near) => {
      const n = Math.ceil((r + 9) / 2), way = [];
      let last = null;
      for (let j = i - n; j <= i + n; j++) {
        const [ax, az] = P[j], l = Math.hypot(P[j + 1][0] - ax, P[j + 1][1] - az) || 1, ux = (P[j + 1][0] - ax) / l, uz = (P[j + 1][1] - az) / l;
        for (let s = 0; s < l; s += 0.5) {
          const off = side * (r + 1.9) * (1 - smooth(r * 0.9, r + 9, Math.hypot(ax + ux * s - P[i][0], az + uz * s - P[i][1]))), at = (u) => [ax + ux * s + uz * (off + u), az + uz * s - ux * (off + u)];
          const a = bare(...at(-0.8)), b = bare(...at(0.8));
          if (Math.abs(a - b) > 0.36 || (last && Math.max(Math.abs(a - last[0]), Math.abs(b - last[1])) > 0.17) || !free(near, ...at(0), 1.5)) return null;   // 13 degrees across, some 18 along
          last = [a, b]; way.push(at(0));
        }
      }
      return way;
    };

    for (const P of this.roads) {
      const y = P.map(([x, z]) => bare(x, z));
      let gone = 0, puddle = 20 + rand() * 30, pool = 40 + rand() * 60, dry = 0;   // how far along the trail the next of each is due, and up to where there is none, for the last one is near
      for (let i = 12; i < P.length - 12; i++) {
        const [x, z] = P[i], dx = P[i + 1][0] - P[i - 1][0], dz = P[i + 1][1] - P[i - 1][1], l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
        gone += l / 2;
        const slope = Math.abs(y[i + 2] - y[i - 2]) / Math.hypot(P[i + 2][0] - P[i - 2][0], P[i + 2][1] - P[i - 2][1]), sags = y[i] <= Math.min(...y.slice(i - 5, i + 6));
        if (gone < dry || slope > 0.055 || !open(x, z, 6)) continue;
        const near = this.trees.filter((t) => Math.abs(t.x - x) < 24 && Math.abs(t.z - z) < 24);
        if (gone >= pool && slope < 0.035 && open(x, z, 14)) {
          const r = 3.5 + rand() * 0.8, water = 0.2 + rand() * 0.2, mud = Math.min(0.15 + rand() * 0.15, 0.55 - water), had = [this.pools, this.mudPits], was = [];
          if (free(near, x, z, r * 1.5 + 1) && P.slice(i - 7, i + 8).every(([a, c]) => free(near, a, c, 2))) {
            this._stamp(x - 9, x + 9, z - 9, z + 9, (_x, _z, k) => was.push([k, H[k], this.surf[k]]));
            digPool(this, x, z, r, water, mud);
            const past = wayRound(P, i, r, 1, near) || wayRound(P, i, r, -1, near);
            if (past) {
              this.byways.push(past);
              for (const way of [P.slice(i + 2, i + 7), P.slice(i - 6, i - 1)]) layMudAlong(this, way, { depth: 0.07, thin: 0.8 });   // the trail is driven both ways
              pool = gone + 130 + rand() * 90; dry = gone + 25; continue;
            }
            for (const [k, h, s] of was) { H[k] = h; this.surf[k] = s; }
            [this.pools, this.mudPits] = had;
          }
        }
        const deep = 0.07 + rand() * 0.08, long = 2 + rand() * 2.2, lean = rand() < 0.6 ? 0 : rand() * 1.6 - 0.8;
        if ((gone >= puddle || sags) && deep - slope * long > 0.05 && free(near, x, z, long + 1)) { hollow(x, z, ux, uz, deep, long, lean); puddle = gone + 12 + rand() * 24; dry = gone + 9; }
      }
    }

    // What holds in the hollows? The water of a rut runs off along it, down to where the hollow ends, and only a deep hollow makes one water of both ruts. A hollow with less than 5 cm in it is filled in again, and so is one with more than 16: there the trail runs through a dip in the land, and the water would fill that too.
    const basins = this.pools, asked = hollows.flatMap((h) => h.pools);
    this.pools = basins.concat(asked); this.rebuildPools();
    const deepest = new Float64Array(POOLS + 1); for (const k of this.poolWet) { const i = this.pooled[k]; deepest[i] = Math.max(deepest[i], this.poolY[i] - H[k]); }
    const holds = new Set(asked.filter((p, j) => { const i = basins.length + j + 1; return deepest[i] >= 0.05 && deepest[i] <= 0.16 && this.poolAt(p.x, p.z) === i; }));
    asked.forEach((p, j) => { if (holds.has(p)) p.y = Math.floor(this.poolY[basins.length + j + 1] * 1000) / 1000; });
    for (const h of hollows) if (!h.pools.some((p) => holds.has(p))) for (const [k, was] of h.was) H[k] = was;
    this.pools = basins.concat(asked.filter((p) => holds.has(p))); this.rebuildFluid();
  }
}
