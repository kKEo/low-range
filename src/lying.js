// The shapes of what lies on the ground: rocks, slabs, logs, stumps and roots (the kinds in props.js with `lies`). Each
// kind has a recipe, baked once into a fine grid of heights, a stamp. Where such a thing lies, the ground is the higher of
// the bare ground and the stamp (Terrain.probe), so the tyres, the body and the camera meet it with no code of their own.
// Plain data and no drawing; what is drawn is made from the same stamp.
//
// A stamp is in the thing's own measure: across it in units of its radius r, up in units of its height h, 0 the ground
// and 1 its top. There are two forms:
//   dome   a square of heights: { n, reach, H }. The square goes from -reach to reach both ways, in n cells
//   beam   a cross-section along a straight line, with ends: { n, reach, H }. It is in units of h across, from -reach
//          to reach, and as long as 2 r on the ground. Its ends fall off at the steepest slope there is, STEEP
// A dome may be narrower across than it is long (slimOf in props.js): then its measure across is r times that.
// A stamp goes on under the ground at its rim, so there is no edge to it where the ground is a little uneven.
import { PROPS, STEEP, lookOf, slimOf } from './props.js';
import { SURF } from './surfaces.js';

/**
 * How many things may lie on one square of the ground (Terrain.laid). Every query there goes through all of them, so without
 * an end to it a heap of thousands would hold up everybody on the track. What is laid on a full square is not felt there.
 */
export const HEAP = 32;
const RIM = 0.25;                  // how far a stamp goes on below the ground, in units of h: at least this much
const FINE = 1 << 14;              // heights are rounded to this share of h: two browsers need not agree on the last bits of a sine
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const random = (seed) => { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };

// --- the recipes: each gives the height at (u, v) for one look ------------------------------------------

/** A stone cut by planes: `sides` round it, each as steep as `side` says, and `tops` that slant across it. */
function stone(rnd, { sides, side, tops, slant }) {
  const planes = [], turn = rnd() * 6.28;
  for (let i = 0; i < sides; i++) { const a = turn + (i + 0.7 * rnd()) / sides * 2 * Math.PI, g = side[0] + rnd() * (side[1] - side[0]); planes.push([Math.cos(a) * g, Math.sin(a) * g, g * (0.78 + 0.2 * rnd())]); }
  for (let i = 0; i < tops; i++) { const a = turn + (i + rnd()) / tops * 2 * Math.PI, g = slant * (0.4 + 0.6 * rnd()); planes.push([Math.cos(a) * g, Math.sin(a) * g, 1]); }
  return (u, v) => { let h = Math.min(1, side[1] * (1.02 - Math.hypot(u, v))); for (const [a, b, c] of planes) h = Math.min(h, c - a * u - b * v); return h; };   // and no corner sticks out beyond r
}

/** A stone cut by planes round a middle of its own: `sides` as steep as `side` says, `near` how near the nearest of them may come, and `tops` that slant by up to `slant`, each about its own spot. */
function cut(rnd, { sides, side, near, tops, slant, off }) {
  const planes = [], turn = rnd() * 6.28, cu = (rnd() - 0.5) * off, cv = (rnd() - 0.5) * off;
  for (let i = 0; i < sides; i++) { const a = turn + (i + 0.9 * rnd()) / sides * 2 * Math.PI, g = side[0] + rnd() * (side[1] - side[0]); planes.push([Math.cos(a) * g, Math.sin(a) * g, g * (near + (1 - near) * rnd())]); }
  for (let i = 0; i < tops; i++) { const a = rnd() * 6.28, g = slant * (0.3 + 0.7 * rnd()); planes.push([Math.cos(a) * g, Math.sin(a) * g, 1 + g * (rnd() - 0.5) * 0.8]); }
  return (u, v) => { let h = 1; for (const [a, b, c] of planes) h = Math.min(h, c - a * (u - cu) - b * (v - cv)); return h; };
}
/** Low waves from every side, for what water and frost have rounded. */
function waves(rnd) {
  const list = Array.from({ length: 7 }, () => [(rnd() - 0.5) * 7, (rnd() - 0.5) * 7, rnd() * 6.28, 0.07 + 0.1 * rnd()]);
  return (u, v) => { let h = 0; for (const [a, b, c, d] of list) h += d * Math.sin(a * u + b * v + c); return h; };
}
/** The sorts of rock, which take turns: a block, a wedge that leans, a boulder, a ridge, one that has split, and one with a step. */
const ROCKS = [
  (rnd) => cut(rnd, { sides: 4 + Math.floor(rnd() * 2), side: [2.2, 3.6], near: 0.7, tops: 2, slant: 0.35, off: 0.3 }),
  (rnd) => cut(rnd, { sides: 5, side: [1.6, 3], near: 0.7, tops: 1, slant: 1.1, off: 0.5 }),
  (rnd) => { const w = waves(rnd); return (u, v) => 1 - 1.05 * (u * u + v * v) + w(u, v); },
  (rnd) => { const f = cut(rnd, { sides: 6, side: [1.4, 2.6], near: 0.8, tops: 1, slant: 0.4, off: 0.4 }), k = 1.2 + rnd(), bow = 0.5 * (rnd() - 0.5); return (u, v) => Math.min(f(u, v), 1 - k * Math.abs(v + bow * Math.sin(2 * u))); },
  (rnd) => { const f = cut(rnd, { sides: 6, side: [2, 3.2], near: 0.8, tops: 2, slant: 0.4, off: 0.2 }), g = cut(rnd, { sides: 5, side: [2, 3.2], near: 0.6, tops: 1, slant: 0.5, off: 0.2 }), at = (rnd() - 0.5) * 0.6; return (u, v) => Math.min(u < at ? f(u, v) : 0.75 * g(u, v), 4 * Math.abs(u - at) + 0.2); },
  (rnd) => { const f = cut(rnd, { sides: 5, side: [2, 3.4], near: 0.75, tops: 1, slant: 0.25, off: 0.2 }), at = (rnd() - 0.5) * 0.5, low = 0.4 + 0.25 * rnd(), lean = 0.4 * (rnd() - 0.5); return (u, v) => Math.min(f(u, v), u > at ? 1 : low + lean * v); },
];
/** The sorts of slab: one with few corners, one that has tipped, one that broke, and one in layers. */
const SLABS = [
  (rnd) => cut(rnd, { sides: 3 + Math.floor(rnd() * 3), side: [3.4, 5.5], near: 0.62, tops: 1, slant: 0.1, off: 0.2 }),
  (rnd) => cut(rnd, { sides: 5, side: [3, 5], near: 0.7, tops: 1, slant: 0.75, off: 0.2 }),
  (rnd) => { const f = cut(rnd, { sides: 6, side: [3.4, 5.5], near: 0.75, tops: 1, slant: 0.2, off: 0.2 }), at = (rnd() - 0.5) * 0.7, bend = rnd() - 0.5, drop = 0.55 + 0.3 * rnd(); return (u, v) => { const d = u - at - bend * v; return Math.min(d < 0 ? f(u, v) : drop * f(u, v), 5 * Math.abs(d) - 0.05); }; },
  (rnd) => { const f = cut(rnd, { sides: 5, side: [3.4, 5], near: 0.75, tops: 1, slant: 0.12, off: 0.2 }), g = cut(rnd, { sides: 4, side: [3.4, 5], near: 0.4, tops: 0, slant: 0, off: 0.7 }), low = 0.45 + 0.2 * rnd(); return (u, v) => Math.min(f(u, v), g(u, v) > 0 ? Math.min(1, low + g(u, v)) : low); },
];
/** The same shape, made to reach about as far as r from its middle at its furthest, so that it fills its stamp. What smoothing and wearing take from it bake gives back. */
function fitted(f) {
  let far = 0.1; for (let i = 0; i < 48; i++) { const a = i / 48 * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a); for (let d = 4; d > far; d -= 0.1) if (f(d * c, d * s) > 0) { far = d + 0.1; while (far > d && !(f(far * c, far * s) > 0)) far -= 0.02; break; } }
  return (u, v) => Math.min(f(u * far, v * far), 5 * (1.02 - Math.hypot(u, v)));   // a corner between two of the directions looked at
}

/** Arms that run out from the middle, each a ridge that sinks into the ground: [turn, bend, height, length]. half: half as wide as it is, at the middle. */
function arms(list, half, u, v) {
  const d = Math.hypot(u, v), at = Math.atan2(u, v);
  let h = -RIM;
  for (const [turn, bend, tall, length] of list) {
    let off = at - turn - bend * d * d; off = Math.atan2(Math.sin(off), Math.cos(off));
    if (Math.abs(off) > 1.5) continue;
    const q = d / length, wide = half * (1.15 - 0.55 * Math.min(q, 1)), across = Math.abs(Math.sin(off)) * d / wide;
    h = Math.max(h, tall * (1 - q * q) + 0.12 - tall * across);
  }
  return h;
}
const spread = (rnd, n, tall, length) => { const turn = rnd() * 6.28; return Array.from({ length: n }, (_, i) => [turn + (i + 0.6 * rnd()) / n * 2 * Math.PI, (rnd() - 0.5) * 0.9, tall[0] + rnd() * (tall[1] - tall[0]), length[0] + rnd() * (length[1] - length[0])]); };

const RECIPES = {
  rock: { cells: 32, reach: 1.3, make: (rnd) => stone(rnd, { sides: 7, side: [1.3, 2.4], tops: 3, slant: 0.45 }) },
  slab: { cells: 32, reach: 1.3, make: (rnd) => stone(rnd, { sides: 6, side: [2.6, 4.2], tops: 2, slant: 0.12 }) },
  stone: { cells: 32, reach: 1.3, rounds: 60, soft: 2, make: (rnd, look) => fitted(ROCKS[look % ROCKS.length](rnd)) },
  flagstone: { cells: 32, reach: 1.3, rounds: 60, soft: 2, make: (rnd, look) => fitted(SLABS[look % SLABS.length](rnd)) },
  stump: { cells: 64, reach: 1.3, make: (rnd) => {
    const list = spread(rnd, 5, [0.38, 0.62], [0.85, 1.02]), dx = (rnd() - 0.5) * 0.12, dz = (rnd() - 0.5) * 0.12;
    return (u, v) => Math.max(Math.min(1 - dx * u - dz * v, 1 - 3.2 * (Math.hypot(u, v) - 0.46)), arms(list, 0.24, u, v));
  } },
  roots: { cells: 64, reach: 1.2, make: (rnd) => {
    const list = spread(rnd, 6, [0.72, 1], [0.8, 1.02]);
    return (u, v) => arms(list, 0.13, u, v);
  } },
  // A trunk lying down: the upper half is round, and below that, where it would curl in under itself, it goes straight down.
  log: { cells: 32, reach: 0.72, beam: true, make: (rnd) => {
    const R = 0.5, side = STEEP / Math.hypot(1, STEEP) * R, bark = Array.from({ length: 5 }, () => rnd() * 0.012);
    return (u) => { const a = Math.abs(u); return a <= side ? R + Math.sqrt(R * R - u * u) - bark[Math.round(a * 8) % 5] * (a > 0.05 && a < 0.35 ? 1 : 0) : R + Math.sqrt(R * R - side * side) - STEEP * (a - side); };
  } },
};

// --- baking -----------------------------------------------------------------------------------------

/** Bake one look of a kind. `ratio` is the most its height may be of its radius: no face of the stamp is steeper than STEEP even then, nor when it is made as narrow across as `narrow` says. */
export function bake(id, look, ratio, narrow = 1, roll = 0) {
  const { cells: n, reach, rounds = 400, soft = 0, beam, make } = RECIPES[id], f = make(random(0x51ab + roll * 6151 + look * 7919 + id.length * 104729 + id.charCodeAt(0)), look), at = (i) => (i / n * 2 - 1) * reach, step = 2 * reach / n;
  const w = n + 1, H = new Float32Array(beam ? w : w * w), low = beam ? -Infinity : -2 * RIM;
  if (beam) for (let i = 0; i < w; i++) H[i] = f(at(i));
  else for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
    // The outermost ring is always well under the ground, whatever the recipe says there.
    const edge = Math.max(Math.abs(at(i)), Math.abs(at(j))), out = (reach - edge) / (reach - 1);
    H[j * w + i] = Math.max(low, Math.min(f(at(i), at(j)), out < 1 ? -RIM + out * (1 + RIM) : 1));
  }
  // An edge that runs askew of the grid comes out as a row of teeth, in the recipe and again where it is worn down. Going half way to the mean of the four points beside it takes the teeth and leaves the edge.
  const smooth = () => { const was = H.slice(); for (let j = 1; j < n; j++) for (let i = 1; i < n; i++) { const o = j * w + i; H[o] = was[o] / 2 + (was[o - 1] + was[o + 1] + was[o - w] + was[o + w]) / 8; } };
  // The top is 1 to the digit, and what is too steep is worn down. Returns whether something still is after so many rounds.
  const most = beam ? STEEP : STEEP / ratio * 0.998;
  const flat = (o, a, b) => {
    const g = Math.hypot((H[a] - H[o]) / narrow, H[b] - H[o]) / step;
    if (g <= most) return false;
    const m = Math.min(H[o], H[a], H[b]), s = most / g * 0.999;
    H[o] = m + (H[o] - m) * s; H[a] = m + (H[a] - m) * s; H[b] = m + (H[b] - m) * s;
    return true;
  };
  const wear = () => {
    let worn = true;
    for (let round = 0; round < rounds && worn; round++) {
      let top = 0; for (const h of H) if (h > top) top = h;
      for (let i = 0; i < H.length; i++) if (H[i] > 0) H[i] /= top;
      worn = false;
      if (!beam) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const k = j * w + i;
        if (flat(k, k + 1, k + w)) worn = true;   // the two triangles of a cell: the corner with the right angle, then the one beside it across, and the one along
        if (flat(k + w + 1, k + w, k + 1)) worn = true;
      }
    }
    return worn;
  };
  if (soft) smooth();
  let worn = wear();
  for (let k = 0; k < soft && !worn; k++) { smooth(); worn = wear(); }
  if (worn && roll < 50) return bake(id, look, ratio, narrow, roll + 1);   // too thin to be as high as it should: worn down for ever, it would end as nothing. Another of the same sort
  for (let i = 0; i < H.length; i++) H[i] = Math.round(H[i] * FINE) / FINE;
  if (!soft) return { beam: !!beam, n, reach, H };
  // Smoothed and worn it is smaller than it was. So it is stretched until its rim comes to r at its furthest, which makes no face steeper: a rock is as large as it says.
  let far = 0; const rim = (k, o, i, j, di, dj) => { if (H[k] > 0 && H[o] <= 0) { const q = H[k] / (H[k] - H[o]); far = Math.max(far, Math.hypot(at(i + di * q), at(j + dj * q))); } };
  for (let j = 1; j < n; j++) for (let i = 1; i < n; i++) { const k = j * w + i; rim(k, k + 1, i, j, 1, 0); rim(k, k - 1, i, j, -1, 0); rim(k, k + w, i, j, 0, 1); rim(k, k - w, i, j, 0, -1); }
  return { beam: false, n, reach: Math.round(reach / Math.min(far, 1) * 4096) / 4096, H };
}

const baked = new Map();
/** The stamp of one look of a kind (a place in PROPS). Baked when first asked for. */
export function lookStamp(kind, look) {
  const p = PROPS[kind], key = `${p.id} ${look}`;
  let s = baked.get(key);
  if (!s) baked.set(key, s = bake(p.lies, look, p.ratio, p.narrow));
  return s;
}
/** The stamp of a thing: of its kind, and of its look, which goes by its turn. */
export const stampOf = (kind, rot) => lookStamp(kind, lookOf(PROPS[kind], rot));

// --- lying on the ground -------------------------------------------------------------------------------

const _P = new Float64Array(3), TILT = 1;   // things lie no steeper than 45 degrees
const near = (v) => Math.round(v * 1e9) / 1e9;

/**
 * One thing as the ground query meets it. o: the entry in terrain.trees; bare(x, z, out): the ground without anything on
 * it. It takes its height and its tilt from the ground under it, and both are written back to `o` (y, gx, gz: the ground's
 * height at its middle, and the slope it lies at along x and z), for whoever draws it. grid: { half, cell } of the ground.
 */
export function layDown(o, bare, { half, cell }) {
  const p = PROPS[o.kind], stamp = stampOf(o.kind, o.rot), sn = near(Math.sin(o.rot)), cs = near(Math.cos(o.rot));   // it lies along (sn, cs): the way a truck with that heading looks
  const h = (a, b) => { bare(o.x + a * sn + b * cs, o.z + a * cs - b * sn, _P); return _P[0]; };
  const slim = slimOf(p, o.rot), far = 0.7 * o.r, wide = stamp.beam ? Math.max(o.h, 0.25) : far * slim;
  const mid = h(0, 0), front = h(far, 0), back = h(-far, 0), left = h(0, wide), right = h(0, -wide);
  const along = clamp((front - back) / (2 * far), -TILT, TILT), across = clamp((left - right) / (2 * wide), -TILT, TILT);
  o.y = stamp.beam ? (mid + front + back) / 3 : (mid + front + back + left + right) / 5;
  o.gx = along * sn + across * cs; o.gz = along * cs - across * sn;
  const l = {
    of: o, surf: SURF[p.of.toUpperCase()], beam: stamp.beam, H: stamp.H, n: stamp.n, w: stamp.n + 1,
    fx: (o.x + half) / cell, fz: (o.z + half) / cell, cell, y: o.y, gx: o.gx, gz: o.gz, sn, cs, h: o.h, r: o.r,
    reach: stamp.reach, inv: stamp.n / (2 * stamp.reach), per: 1 / (stamp.beam ? o.h : o.r), perB: 1 / (stamp.beam ? o.h : o.r * slim),   // inv: cells per unit of the stamp; per, perB: units per metre, along it and across it
    ex: 0.5, ez: 0.5,   // how far it goes from its middle along x and z, grid cells
  };
  const a = l.beam ? l.r + 0.1 * l.h : l.reach * l.r, b = l.beam ? l.reach * l.h : a * slim;
  l.ex = (a * Math.abs(sn) + b * Math.abs(cs)) / cell; l.ez = (a * Math.abs(cs) + b * Math.abs(sn)) / cell;
  return l;
}

/**
 * What lies at at[0], at[1] (x and z, in grid cells from the corner of the map), of the things in `list`: where one is higher than out[0], its height and slopes go to
 * out, as Terrain.probe gives them. Returns the thing on top, or null where the ground is bare. This runs some 400 times
 * a step for each truck near such a thing, so it makes no objects; the point comes in an array because the engine would
 * box numbers handed over as arguments.
 */
export function over(list, at, out) {
  const x = at[0], z = at[1];
  let top = null;
  for (let i = 0; i < list.length; i++) {
    const l = list[i], ox = x - l.fx, oz = z - l.fz;
    if (ox > l.ex || ox < -l.ex || oz > l.ez || oz < -l.ez) continue;
    const dx = ox * l.cell, dz = oz * l.cell, a = (dx * l.sn + dz * l.cs) * l.per, b = (dx * l.cs - dz * l.sn) * l.perB, reach = l.reach;
    if (b <= -reach || b >= reach) continue;
    const H = l.H, fb = (b + reach) * l.inv, ib = fb | 0, tb = fb - ib;
    let f, fa = 0, fbb;   // its height here, and the slopes along it and across it, all in the stamp's units
    if (l.beam) {
      const end = (l.r * l.per - (a < 0 ? -a : a)) * STEEP;
      if (end <= -RIM) continue;
      fbb = (H[ib + 1] - H[ib]) * l.inv; f = H[ib] + (H[ib + 1] - H[ib]) * tb;
      if (end < f) { f = end; fbb = 0; fa = a < 0 ? STEEP : -STEEP; }
    } else {
      if (a <= -reach || a >= reach) continue;
      const g = (a + reach) * l.inv, ia = g | 0, ta = g - ia, k = ia * l.w + ib, h1 = H[k + 1], h2 = H[k + l.w];
      if (ta + tb <= 1) { const h0 = H[k]; fbb = (h1 - h0) * l.inv; fa = (h2 - h0) * l.inv; f = h0 + (h1 - h0) * tb + (h2 - h0) * ta; } else {
        const h3 = H[k + l.w + 1]; fbb = (h3 - h2) * l.inv; fa = (h3 - h1) * l.inv; f = h3 + (h2 - h3) * (1 - tb) + (h1 - h3) * (1 - ta);
      }
    }
    const y = l.y + l.gx * dx + l.gz * dz + l.h * f;
    if (!(y > out[0])) continue;   // written so that a height that is no number, should rounding ever give one, is passed over
    fa *= l.h * l.per; fbb *= l.h * l.perB;
    out[0] = y; out[1] = l.gx + fa * l.sn + fbb * l.cs; out[2] = l.gz + fa * l.cs - fbb * l.sn;
    top = l;
  }
  return top;
}
