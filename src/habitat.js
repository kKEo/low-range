// What kind of country a spot is: woods, meadow, bank, rock and so on. The undergrowth (flora.js) and the
// animals (fauna.js, wildlife.js) both ask here where they belong. It only reads the terrain: nothing in here
// changes the ground or what the truck meets. No drawing, so the tests run it under Node.

import { SURF, FLUID } from './surfaces.js';

const CELL = 8, FULL = 5;       // the wood grid, metres, and how many trees within 12 m make a full wood
const ROAD = 2;                 // the road grid, metres
const LAB_TREES = 12;           // a lab pad with this many trees counts as country; a bare test pad stays bare
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** The kinds of country, as flora.js and fauna.js name them. 'water' is the water at 0 m, 'pool' the water of a pool (pools.js): no plant or animal is at home in that. */
export const COUNTRY = ['forest', 'edge', 'meadow', 'dirt', 'gravel', 'rock', 'sand', 'mud', 'shore', 'water', 'pool', 'built'];

export class Habitat {
  constructor(terrain) {
    this.t = terrain;
    this._out = new Float64Array(3); this._f = new Float64Array(2);
    this.refresh();
  }

  /** Look at the trees and roads again. Run after trees are planted or removed, or a road is laid. */
  refresh() {
    const t = this.t, n = this.n = Math.ceil(t.size / CELL), count = new Float32Array(n * n);
    let trees = 0;
    for (const o of t.trees) {
      if (o.solid === 0.5) trees++; else continue;   // posts and bushes make no wood
      const gx = Math.floor((o.x + t.half) / CELL), gz = Math.floor((o.z + t.half) / CELL);
      if (gx >= 0 && gz >= 0 && gx < n && gz < n) count[gz * n + gx]++;
    }
    this.wood = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      let s = 0;
      for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1); a++) s += count[b * n + a];
      this.wood[j * n + i] = Math.min(1, s / FULL);
    }
    this.wild = !t.lab || trees >= LAB_TREES;
    const m = this.rn = Math.ceil(t.size / ROAD);
    this.road = new Uint8Array(m * m);
    for (const P of t.roads.concat(t.byways)) for (const [x, z] of P) for (let dz = -3; dz <= 3; dz += 1.5) for (let dx = -3; dx <= 3; dx += 1.5) {
      const a = Math.floor((x + dx + t.half) / ROAD), b = Math.floor((z + dz + t.half) / ROAD);
      if (a >= 0 && b >= 0 && a < m && b < m) this.road[b * m + a] = 1;
    }
  }

  /** How deep in the woods (x, z) is: 0 in the open, 1 among trees on every side. */
  woodAt(x, z) {
    const n = this.n, W = this.wood, fx = clamp((x + this.t.half) / CELL - 0.5, 0, n - 1.001), fz = clamp((z + this.t.half) / CELL - 0.5, 0, n - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * n + i;
    return (W[k] * (1 - u) + W[k + 1] * u) * (1 - v) + (W[k + n] * (1 - u) + W[k + n + 1] * u) * v;
  }

  onRoad(x, z) {
    const m = this.rn, a = Math.floor((x + this.t.half) / ROAD), b = Math.floor((z + this.t.half) / ROAD);
    return a >= 0 && b >= 0 && a < m && b < m && this.road[b * m + a] === 1;
  }

  /** Ground kept clear: the proving ground and its strip, and round the starts of a lab. */
  built(x, z) {
    const t = this.t;
    if (!t.lab) return x * x + z * z < 118 * 118 || (Math.abs(z + 80) < 16 && Math.abs(x) < 190);
    for (const s of t.zones) if ((x - s.x) * (x - s.x) + (z - s.z) * (z - s.z) < 25) return true;
    return false;
  }

  /**
   * The country at (x, z), written to `out` (made when left out):
   *   country   one of COUNTRY
   *   y, slope  the height of the ground, and rise over run
   *   wood      0 .. 1, see woodAt
   *   depth     how deep the water is there, metres (0 when dry)
   */
  at(x, z, out = {}) {
    const t = this.t, p = this._out;
    t.probe(x, z, p);
    out.y = p[0]; out.slope = Math.hypot(p[1], p[2]); out.wood = 0; out.depth = 0;
    const surface = t.surfaceAt(x, z, p);
    out.wear = p[0];
    const pool = t.poolLevel(x, z);
    if (pool > out.y) { out.depth = pool - out.y; out.country = 'pool'; return out; }
    const fluid = t.fluidAt(x, z, this._f);
    if (fluid === FLUID.WATER && this._f[0] > out.y) { out.depth = this._f[0] - out.y; out.country = 'water'; return out; }
    if (this.built(x, z) || surface === SURF.ASPHALT) { out.country = 'built'; return out; }
    out.wood = this.woodAt(x, z);
    if (fluid === FLUID.MUD || surface === SURF.MUD) out.country = 'mud';
    else if (out.y < t.waterY + 1.1 && this.nearWater(x, z)) out.country = 'shore';
    else if (surface === SURF.ROCK) out.country = 'rock';
    else if (surface === SURF.SAND) out.country = 'sand';
    else if (surface === SURF.GRAVEL) out.country = 'gravel';
    else if (out.wood > 0.45) out.country = 'forest';
    else if (surface === SURF.DIRT) out.country = 'dirt';
    else out.country = out.wood > 0.12 ? 'edge' : 'meadow';
    return out;
  }

  /** Is there water at 0 m within about 6 m? A pool has no shore: reeds round every puddle would hide the trail. */
  nearWater(x, z) {
    const t = this.t, f = this._f, h = this._out;
    for (let k = 0; k < 8; k++) {
      const r = k & 1 ? 6 : 3, a = k * Math.PI / 4, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (Math.abs(px) >= t.half || Math.abs(pz) >= t.half) continue;
      if (t.fluidAt(px, pz, f) === FLUID.WATER && f[0] === t.waterY) { t.probe(px, pz, h); if (f[0] > h[0] + 0.05) return true; }
    }
    return false;
  }
}

/** The open world's edge, or a pad's: how far from the middle nature goes. */
export const reach = (t) => t.half - (t.lab ? 7 : 20);
