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
// A beam may have a line as well: how thick it is and how far it is off to a side, at KNOTS + 1 points from one end to the other, and straight in between
// (lineOf). So every face of it is flat, and what is drawn meets the ground query wherever it is looked at.
// A stamp goes on under the ground at its rim, so there is no edge to it where the ground is a little uneven.
import { PROPS, STEEP, lookOf, partOf, slimOf } from './props.js';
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

// --- logs ---

/** How many straight pieces a log is made of from end to end. */
export const KNOTS = 8;
const LEAN = 3.7;   // no side of a cross-section is steeper: what taper and bend add stays within STEEP
const bulge = (u, w) => Math.sqrt(Math.max(0, 1 - (u / w) ** 2)), skirt = (u, w) => LEAN * Math.max(0, Math.abs(u) - 0.97 * w);   // where it would curl in under itself it goes straight down
/** The cross-sections of logs, which take turns: a round one, one that lies flattened, one that was split, with its flat side up, and one hollowed by rot. */
const SECTIONS = [
  (rnd) => { const w = 0.46 + 0.1 * rnd(), a = (rnd() - 0.5) * 0.16; return (u) => 0.5 + a * u + 0.5 * bulge(u, w) - skirt(u, w); },
  (rnd) => { const w = 0.66 + 0.14 * rnd(), a = (rnd() - 0.5) * 0.5; return (u) => 0.3 + a * u + 0.7 * bulge(u, w) - skirt(u, w); },
  (rnd) => { const w = 0.56 + 0.12 * rnd(), slant = (rnd() < 0.5 ? -1 : 1) * (0.35 + 0.5 * rnd()), at = 0.72 + 0.1 * rnd(); return (u) => Math.min(at + slant * u, 0.45 + 0.8 * bulge(u, w)) - skirt(u, w); },
  (rnd) => { const w = 0.52 + 0.12 * rnd(), at = (rnd() - 0.5) * 0.3, wide = 0.16 + 0.1 * rnd(), deep = 0.35 + 0.25 * rnd(); return (u) => 0.4 + 0.6 * bulge(u, w) - deep * Math.max(0, 1 - Math.abs(u - at) / wide) - skirt(u, w); },
];
/** A cross-section that is nowhere steeper than LEAN, goes well under the ground at both ends, and is 1 high. */
function section(f) {
  const reach = 1, n = 32, step = 2 * reach / n, most = LEAN * step * 0.998, at = (i) => (i / n * 2 - 1) * reach, H = Array.from({ length: n + 1 }, (_, i) => Math.min(f(at(i)), LEAN * (reach - Math.abs(at(i))) - RIM - 0.05));
  for (let round = 0; round < 60; round++) {
    const top = Math.max(...H); for (let i = 0; i <= n; i++) if (H[i] > 0) H[i] /= top;
    for (let i = 1; i <= n; i++) H[i] = Math.min(H[i], H[i - 1] + most);
    for (let i = n - 1; i >= 0; i--) H[i] = Math.min(H[i], H[i + 1] + most);
  }
  return (u) => H[Math.round((u / reach + 1) / 2 * n)];
}
const fine = (v) => Math.round(v * 4096) / 4096;
const lines = new Map();
/**
 * The line of one look of a log. thin: by how much of its thickness it is thinner at each knot than where it is thickest, by knots, a foot where the roots began, and the dents between them.
 * sway: how far it is off to a side, -1 .. 1. ends: how steeply it ends at the back and at the front, rise over run: sawn off, or broken, which is a long slope.
 */
export function lineOf(look) {
  if (!lines.has(look)) {
    const rnd = random(0x6b21 + look * 7919), at = (k) => k / KNOTS * 2 - 1, foot = look % 3 === 1, knots = new Set([1 + Math.floor(rnd() * 3), 4 + Math.floor(rnd() * 3)]), way = rnd() < 0.5 ? -1 : 1, bow = look % 4, turn = (rnd() - 0.5) * 0.8;
    const thin = Array.from({ length: KNOTS + 1 }, (_, k) => fine(k === KNOTS && foot ? 0 : (foot ? (k === KNOTS - 1 ? 0.06 : 0.1) : 0) + (knots.has(k) ? 0 : 0.03 + 0.05 * rnd())));
    const sway = Array.from({ length: KNOTS + 1 }, (_, k) => { const u = at(k); return fine(way * (bow === 0 ? u * u - 0.4 : bow === 1 ? 0.8 * (u * u * u - 0.6 * u) : bow === 2 ? 0.9 * Math.abs(u - turn) - 0.45 : 0.55 * u * u + 0.4 * u * u * u - 0.2)); });
    lines.set(look, { thin, sway, ends: [look % 3 === 0 ? 3.9 : fine(1.6 + rnd()), look % 2 === 0 ? 3.9 : fine(1.8 + 1.2 * rnd())] });
  }
  return lines.get(look);
}
const PLAIN = { thin: new Array(KNOTS + 1).fill(0), sway: new Array(KNOTS + 1).fill(0), ends: [STEEP, STEEP] };
/**
 * The shape of one log along its length, from the entry `o` in terrain.trees: { back, front: where its full thickness ends, metres from its middle; ends; look: its line;
 * and three numbers that the drawing works from as well: less (how much it tapers), much (how strongly its line shows), bend (metres) }. At a place u along it, -1 .. 1, it is
 *   h * (1 - less * (1 - u) / 2 - much * thin + most)   thick,   and   bend * sway   off to a side.
 * The front end is the thick one, and its thickest place is as thick as the size says. A short thick one tapers less: its faces would be too steep.
 */
export function formOf(o) {
  const p = PROPS[o.kind], line = p.varies ? lineOf(lookOf(p, o.rot)) : PLAIN, part = p.varies ? partOf(p, o.rot) : 0, taper = p.varies ? 0.05 + 0.22 * part : 0, wave = part * 1.6 % 1;
  const raw = (k) => taper * (1 - k / KNOTS) + line.thin[k]; let least = Infinity, step = 0;
  for (let k = 0; k <= KNOTS; k++) { least = Math.min(least, raw(k)); if (k) step = Math.max(step, Math.abs(raw(k) - raw(k - 1))); }
  const reach = 1.2 * o.r / KNOTS, much = p.varies ? Math.min(1, 0.1 * reach / (step * o.h)) : 0, less = much * taper, most = much * least, bend = p.varies ? 0.1 * (1 - 4 * Math.abs(wave - 0.5)) * o.r : 0;
  const thick = (k) => o.h * (1 - less * (1 - k / KNOTS) - much * line.thin[k] + most);
  return { line, less, much, most, bend, ends: line.ends, back: thick(0) / line.ends[0] - o.r, front: o.r - thick(KNOTS) / line.ends[1], thick };
}

const RECIPES = {
  timber: { cells: 32, reach: 1, beam: true, make: (rnd, look) => section(SECTIONS[look % SECTIONS.length](rnd)) },
  // What is left of a tree: cut low or high above its roots, level, slanting or in two steps, or broken off, with a splintered edge. Three to seven roots.
  stub: { cells: 40, reach: 1.3, rounds: 60, soft: 1, make: (rnd, look) => {
    const sort = look % 4, list = spread(rnd, 3 + look % 5, [0.3, 0.7], [0.8, 1.05]), wide = 0.36 + 0.16 * rnd(), a = rnd() * 6.28, slant = [0.12, 0.7 + 0.5 * rnd(), 0.15, 0.4][sort], ca = Math.cos(a), sa = Math.sin(a), step = 0.3 + 0.2 * rnd(), jag = Array.from({ length: 9 }, () => rnd() * 0.45);
    const top = (u, v) => { const s = u * ca + v * sa, t = v * ca - u * sa; return 1 - slant * (s + wide) - (sort === 2 && s > 0 ? step : 0) - (sort === 3 ? jag[Math.min(8, Math.max(0, Math.floor((t / wide + 1) * 4.5)))] : 0); };
    return Object.assign((u, v) => Math.max(Math.min(top(u, v), 1.02 - 3.2 * (Math.hypot(u, v) - wide)), arms(list, 0.24, u, v)), { cut: (u, v) => top(u, v) < 1.02 - 3.2 * (Math.hypot(u, v) - wide) && top(u, v) > arms(list, 0.24, u, v) });
  } },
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
  // Where wood was cut or broken, by points: that is drawn without bark. A stamp without it says nothing of that.
  const cut = f.cut ? Uint8Array.from(H, (_, k) => (f.cut(at(k % w), at(Math.floor(k / w))) ? 1 : 0)) : null;
  if (!soft) return { beam: !!beam, n, reach, H, cut };
  // Smoothed and worn it is smaller than it was. So it is stretched until its rim comes to r at its furthest, which makes no face steeper: a rock is as large as it says.
  let far = 0; const rim = (k, o, i, j, di, dj) => { if (H[k] > 0 && H[o] <= 0) { const q = H[k] / (H[k] - H[o]); far = Math.max(far, Math.hypot(at(i + di * q), at(j + dj * q))); } };
  for (let j = 1; j < n; j++) for (let i = 1; i < n; i++) { const k = j * w + i; rim(k, k + 1, i, j, 1, 0); rim(k, k - 1, i, j, -1, 0); rim(k, k + w, i, j, 0, 1); rim(k, k - w, i, j, 0, -1); }
  return { beam: false, n, reach: Math.round(reach / Math.min(far, 1) * 4096) / 4096, H, cut };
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
  const form = stamp.beam && p.varies ? formOf(o) : null;
  const l = {
    of: o, surf: SURF[p.of.toUpperCase()], beam: stamp.beam, H: stamp.H, n: stamp.n, w: stamp.n + 1,
    fx: (o.x + half) / cell, fz: (o.z + half) / cell, cell, y: o.y, gx: o.gx, gz: o.gz, sn, cs, h: o.h, r: o.r,
    reach: stamp.reach, inv: stamp.n / (2 * stamp.reach), per: 1 / (stamp.beam ? o.h : o.r), perB: 1 / (stamp.beam ? o.h : o.r * slim),   // inv: cells per unit of the stamp; per, perB: units per metre, along it and across it
    // Of a log with a line: its thickness and how far it is off to a side at each knot, metres, where its full thickness begins and ends, knots per metre, and how steep its two ends are.
    T: form && Float64Array.from({ length: KNOTS + 1 }, (_, k) => form.thick(k)), C: form && Float64Array.from({ length: KNOTS + 1 }, (_, k) => form.bend * form.line.sway[k]),
    back: form ? form.back : 0, front: form ? form.front : 0, knots: form ? KNOTS / (form.front - form.back) : 0, end0: form ? form.ends[0] : 0, end1: form ? form.ends[1] : 0,
    ex: 0.5, ez: 0.5,   // how far it goes from its middle along x and z, grid cells
  };
  const a = l.beam ? l.r + 0.1 * l.h : l.reach * l.r, b = l.beam ? l.reach * l.h + (form ? 1.3 * Math.abs(form.bend) : 0) : a * slim;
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
    const dx = ox * l.cell, dz = oz * l.cell;
    if (l.T !== null) {   // a log that tapers and bends: all in metres
      const a = dx * l.sn + dz * l.cs, T = l.T, C = l.C, s = (a - l.back) * l.knots, k = s <= 0 ? 0 : s >= KNOTS ? KNOTS - 1 : s | 0, on = s - k;
      const dc = (C[k + 1] - C[k]) * l.knots, c = C[k] + (C[k + 1] - C[k]) * on, inside = s > 0 && s < KNOTS, dt = inside ? (T[k + 1] - T[k]) * l.knots : 0, t = s <= 0 ? T[0] : s >= KNOTS ? T[KNOTS] : T[k] + (T[k + 1] - T[k]) * on;
      const q = (dx * l.cs - dz * l.sn - c) / t;
      if (q <= -l.reach || q >= l.reach) continue;
      const H = l.H, fb = (q + l.reach) * l.inv, ib = fb | 0, slope = (H[ib + 1] - H[ib]) * l.inv, f = H[ib] + (H[ib + 1] - H[ib]) * (fb - ib), end = a < 0 ? (l.r + a) * l.end0 : (l.r - a) * l.end1;
      if (end <= -RIM * t) continue;
      const cut = end < t * f, y = l.y + l.gx * dx + l.gz * dz + (cut ? end : t * f);
      if (!(y > out[0])) continue;
      const fa = cut ? (a < 0 ? l.end0 : -l.end1) : dt * (f - q * slope) - dc * slope, fbb = cut ? 0 : slope;
      out[0] = y; out[1] = l.gx + fa * l.sn + fbb * l.cs; out[2] = l.gz + fa * l.cs - fbb * l.sn;
      top = l; continue;
    }
    const a = (dx * l.sn + dz * l.cs) * l.per, b = (dx * l.cs - dz * l.sn) * l.perB, reach = l.reach;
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
