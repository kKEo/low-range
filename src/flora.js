// What grows and lies on the ground besides the trees: bushes, saplings, ferns, grass, reeds, stones and so on,
// and the levels of detail nature is drawn at. One entry per kind says where it grows, how thickly and how large.
// Plain data and the rule that scatters it, no drawing (that is render/flora.js), so the tests run it under Node.
//
// None of this stops or slows the truck, so nothing in it looks as if it would: the stones are small, and the rocks, logs and
// stumps that a wheel feels are in props.js. It is scattered from the place itself, so the same spot always
// carries the same plants, nothing of it is stored, and it follows the ground when the ground is edited.

import { reach } from './habitat.js';

/** How much of nature is drawn. A plant appears from its `level` on; the last level draws everything, trees too, with leaves and bark. */
export const NATURE = [
  { id: 'off', name: 'Trees only', tip: 'Only the trees, as plain shapes. The lightest to draw.' },
  { id: 'bushes', name: 'Bushes', tip: 'Adds bushes, junipers and saplings as plain shapes.' },
  { id: 'undergrowth', name: 'Undergrowth', tip: 'Adds ferns, tall grass, heather, flowers, reeds, stones and dead wood.' },
  { id: 'realistic', name: 'Realistic', tip: 'Leaves, needles, bark and wind, thicker undergrowth and finer animals. Needs a good graphics card.' },
];
export const LEVEL = { OFF: 0, BUSHES: 1, UNDERGROWTH: 2, REALISTIC: 3 };
export const DEFAULT_LEVEL = LEVEL.UNDERGROWTH;

// level   the level it appears from
// per     how many are tried on 100 m² at each level (0 below its own)
// where   the share of those that take, by country (habitat.js). Between trees and the open the two blend.
// clump   0: evenly spread, 1: in thickets with bare ground between them; patch: how wide those are, metres
// size    height, metres: [smallest, how much more at most]
// reach   how far from the eye it is drawn, metres
// steep   the steepest ground it holds on to, rise over run
// casts   whether it throws a shadow
export const PLANTS = [
  { id: 'bush', name: 'Bush', level: 1, per: [0, 3.2, 3.6, 4.6], where: { forest: 0.75, edge: 0.6, meadow: 0.10, dirt: 0.12 }, clump: 0.7, patch: 17, size: [0.8, 1.5], reach: 150, steep: 0.7, casts: true },
  { id: 'juniper', name: 'Juniper', level: 1, per: [0, 1, 1, 1.3], where: { forest: 0.05, edge: 0.25, meadow: 0.07, dirt: 0.16, rock: 0.14, gravel: 0.05 }, clump: 0.6, patch: 25, size: [0.9, 1.6], reach: 150, steep: 0.8, casts: true },
  { id: 'sapling', name: 'Sapling', level: 1, per: [0, 1.6, 2, 2.6], where: { forest: 0.8, edge: 0.4, meadow: 0.02 }, clump: 0.6, patch: 21, size: [0.7, 2.2], reach: 150, steep: 0.7, casts: true },
  { id: 'fern', name: 'Fern', level: 2, per: [0, 0, 14, 26], where: { forest: 0.8, edge: 0.15 }, clump: 0.85, patch: 9, size: [0.4, 0.45], reach: 60, steep: 0.8, casts: false },
  { id: 'grass', name: 'Tall grass', level: 2, per: [0, 0, 110, 420], where: { forest: 0.4, edge: 0.75, meadow: 0.8, dirt: 0.10, shore: 0.4, sand: 0.02 }, clump: 0.45, patch: 7, size: [0.22, 0.36], reach: 44, steep: 0.9, casts: false },
  { id: 'heather', name: 'Heather', level: 2, per: [0, 0, 7, 12], where: { forest: 0.10, edge: 0.3, meadow: 0.12, dirt: 0.5, rock: 0.22 }, clump: 0.9, patch: 13, size: [0.22, 0.26], reach: 65, steep: 0.9, casts: false },
  { id: 'flower', name: 'Wild flowers', level: 2, per: [0, 0, 14, 30], where: { edge: 0.35, meadow: 0.6 }, clump: 0.92, patch: 11, size: [0.28, 0.3], reach: 44, steep: 0.7, casts: false },
  { id: 'reed', name: 'Reeds', level: 2, per: [0, 0, 34, 60], where: { shore: 0.75, mud: 0.05 }, wet: 0.35, clump: 0.8, patch: 10, size: [1.0, 0.9], reach: 90, steep: 0.9, casts: false },
  { id: 'stone', name: 'Stone', level: 2, per: [0, 0, 4, 6], where: { forest: 0.2, edge: 0.15, meadow: 0.08, dirt: 0.4, rock: 0.9, gravel: 0.8, shore: 0.5, sand: 0.06 }, clump: 0.5, patch: 12, size: [0.05, 0.06], reach: 60, steep: 1.2, casts: false },
  { id: 'branch', name: 'Fallen branch', level: 2, per: [0, 0, 1.6, 2.4], where: { forest: 0.7, edge: 0.2 }, clump: 0.3, patch: 9, size: [1.0, 1.4], reach: 70, steep: 0.6, casts: false },
  { id: 'mushroom', name: 'Mushrooms', level: 2, per: [0, 0, 3, 5], where: { forest: 0.5 }, clump: 0.9, patch: 6, size: [0.10, 0.10], reach: 28, steep: 0.6, casts: false },
];

/** Plants are scattered square by square, this many metres wide. */
export const SQUARE = 16;
/** Numbers per plant in what scatter returns: x, y, z, how far it is turned, its height, and a shade 0 .. 1. */
export const FIELDS = 6;

const smooth = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
const hash = (a, b, c) => { let h = Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1) ^ Math.imul(c, 0x9e3779b1); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };
const random = (seed) => { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// A slow noise, 0 .. 1, for the thickets: random heights on a square grid, blended between.
function thicket(x, z, salt) {
  const i = Math.floor(x), j = Math.floor(z); let u = x - i, v = z - j;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const h = (a, b) => hash(a, b, salt) / 4294967296;
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}

const _at = {};
/** The share, 0 .. 1, of tries of `plant` that take at (x, z), thickets left out. */
export function chance(plant, c) {
  const w = plant.where;
  if (c.country === 'water') return c.depth < (plant.wet || 0) ? w.shore : 0;
  if (c.country === 'built' || c.slope > plant.steep) return 0;
  if (c.country === 'forest' || c.country === 'edge' || c.country === 'meadow') {   // from the open through the edge into the wood without a seam
    const open = w.meadow || 0, edge = w.edge || 0, deep = w.forest || 0, s = c.wood;
    return s < 0.25 ? open + (edge - open) * s / 0.25 : edge + (deep - edge) * smooth(0.25, 0.7, s);
  }
  return w[c.country] || 0;
}

/** The plants of one kind in square (i, j), counted from the middle of the map: a flat list, FIELDS numbers each. */
export function scatter(habitat, plant, i, j, level) {
  const out = [], per = plant.per[level];
  if (!per || !habitat.wild) return out;
  const k = PLANTS.indexOf(plant), rnd = random(hash(i, j, k + 1)), lim = reach(habitat.t);
  const tries = per * SQUARE * SQUARE / 100, n = Math.floor(tries + (hash(j, i, k + 77) / 4294967296));
  for (let q = 0; q < n; q++) {
    const x = (i + rnd()) * SQUARE, z = (j + rnd()) * SQUARE, take = rnd(), turn = rnd() * Math.PI * 2, tall = rnd(), shade = rnd();
    if (Math.abs(x) > lim || Math.abs(z) > lim) continue;
    const thick = plant.clump ? 1 - plant.clump + plant.clump * 1.6 * smooth(0.35, 0.72, thicket(x / plant.patch, z / plant.patch, k + 1)) : 1;
    if (take > thick || habitat.onRoad(x, z)) continue;   // most tries end here, before the ground is looked at
    const c = habitat.at(x, z, _at);
    if (c.wear > 0 || take >= thick * chance(plant, c) || habitat.t.lyingAt(x, z)) continue;   // nothing grows on a rock or a log
    out.push(x, c.y, z, turn, plant.size[0] + plant.size[1] * tall * tall, shade);
  }
  return out;
}
