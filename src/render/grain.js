// What the ground and the things on it are made of, drawn: textures of soil, stone, bark and moss, reckoned here before they are first needed, the material that lays them on
// rocks and logs (soil.js has the one of the ground), and which stone a rock is of and which tree a log comes from, by the country it lies in. None of it changes a shape: a rock is as large as the ground query says
// (../lying.js), and only the light on it and its colour are other ones. No canvas, so the tests run it under Node.

import * as THREE from '../../vendor/three.module.js';
import { SURFACES, SURF } from '../surfaces.js';
import { PROPS } from '../props.js';
import { KNOTS } from '../lying.js';

const SIZE = 512;
/**
 * The three textures. layers: their pictures, in order; each goes on without a seam. span: how much one picture covers, metres. A large rock shows more of the picture, not a larger one.
 * depth: how strongly the light and dark of the pictures shows. The ground has a picture for each ground surface, in the order of SURFACES, and mud a second one; how it lays them on is in soil.js.
 */
export const SETS = { ground: { layers: ['turf', 'earth', 'gravel', 'crag', 'slop', 'sand', 'asphalt', 'mire'] }, stone: { layers: ['granite', 'sandstone', 'slate', 'cleft', 'moss'], span: 1.25, depth: 1.1 }, wood: { layers: ['scales', 'furrows', 'paper', 'grey', 'moss'], span: 0.8, depth: 1.5 } };

// The stones. side, top: the pictures of the faces that look sideways, and of those that look up, for in layers a stone looks different from there.
// tones: its two colours; each rock has one between them. rough: how dull it is, 0 .. 1.
export const STONES = [
  { id: 'granite', side: 'granite', top: 'granite', tones: [0x74736f, 0x9a9892], rough: 0.88 },
  { id: 'sandstone', side: 'sandstone', top: 'cleft', tones: [0xa67c54, 0xc2a078], rough: 0.95 },
  { id: 'slate', side: 'slate', top: 'cleft', tones: [0x55575a, 0x6d6e6c], rough: 0.7 },
];
// The woods, in the same way. The pictures stand upright, as the bark does on a tree; on a log they lie along it. face: the two tones of wood that was cut.
export const WOODS = [
  { id: 'spruce', side: 'scales', top: 'scales', tones: [0x59463a, 0x77604f], face: [0xc19a66, 0x9c7142], rough: 0.95 },
  { id: 'oak', side: 'furrows', top: 'furrows', tones: [0x574b3d, 0x736552], face: [0xb08a58, 0x86602f], rough: 0.95 },
  { id: 'birch', side: 'paper', top: 'paper', tones: [0xb5b0a4, 0xd2cec4], face: [0xd3b88a, 0xb0905e], rough: 0.8 },
  { id: 'bare', side: 'grey', top: 'grey', tones: [0x837a6d, 0xa0978a], face: [0x9d9080, 0x776a5b], rough: 0.9 },   // old, its bark long gone
];
const STONE = Object.fromEntries(STONES.map((s, i) => [s.id, i]));

// --- the pictures -----------------------------------------------------------------------------------

/** Noise from 0 to 1 that repeats: `across` lumps from side to side and `up` from the lower edge to the upper one, both a power of two. */
function noise(seed, across, up = across) {
  let s = (seed * 2654435761) >>> 0; const out = new Float32Array(SIZE * SIZE), P = new Float32Array(across * up);
  for (let i = 0; i < P.length; i++) P[i] = (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const step = SIZE / across, rise = SIZE / up, soft = (n) => Float32Array.from({ length: n }, (_, i) => { const t = i / n; return t * t * (3 - 2 * t); }), U = soft(step), V = soft(rise);
  for (let y = 0; y < SIZE; y++) {
    const j = y / rise | 0, v = V[y % rise], a = j * across, b = (j + 1) % up * across, row = y * SIZE;
    for (let i = 0; i < across; i++) {
      const n = (i + 1) % across, l = P[a + i] + (P[b + i] - P[a + i]) * v, r = P[a + n] + (P[b + n] - P[a + n]) * v;
      for (let x = 0; x < step; x++) out[row + i * step + x] = l + (r - l) * U[x];
    }
  }
  return out;
}
/**
 * Pebbles, `many` from side to side and no two alike: for each point the number of the one it is nearest to, 0 .. 1, and how high that one is there, 0 beside it.
 * from, to: how large they are, of the room each has. some: which share of them there is.
 */
function pebbles(seed, many, from, to, some = 1) {
  let s = (seed * 2654435761) >>> 0; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296, n = many * many, X = new Float32Array(n), Y = new Float32Array(n), R = new Float32Array(n), own = new Float32Array(n);
  for (let i = 0; i < n; i++) { X[i] = 0.2 + 0.6 * rnd(); Y[i] = 0.2 + 0.6 * rnd(); R[i] = rnd() < some ? from + (to - from) * rnd() : 0; own[i] = rnd(); }
  const which = new Float32Array(SIZE * SIZE), high = new Float32Array(SIZE * SIZE), room = SIZE / many;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const u = x / room, v = y / room, i = u | 0, j = v | 0; let most = 0, at = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const c = ((j + b + many) % many) * many + (i + a + many) % many, r = R[c]; if (r === 0) continue;
      const dx = i + a + X[c] - u, dy = (j + b + Y[c] - v) * (0.75 + 0.5 * own[c]), d = (dx * dx + dy * dy) / (r * r); if (d >= 1) continue;
      const h = Math.sqrt(1 - d) * (0.6 + 0.4 * own[c]); if (h > most) { most = h; at = own[c]; }
    }
    which[y * SIZE + x] = at; high[y * SIZE + x] = most;
  }
  return [which, high];
}
/** Blades of grass, `count` of them, laid one over the other every way: for each point the number of the one on top, 0 .. 1, and how high it is there, 0 where the ground shows. */
function blades(seed, count) {
  let s = (seed * 2654435761) >>> 0; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296, which = new Float32Array(SIZE * SIZE), high = new Float32Array(SIZE * SIZE), last = SIZE - 1;
  for (let i = 0; i < count; i++) {
    let x = rnd() * SIZE, y = rnd() * SIZE, a = rnd() * 6.283; const long = 9 + rnd() * 17, turn = (rnd() - 0.5) * 0.09, own = rnd(), up = 0.35 + 0.65 * i / count;
    for (let l = 0; l < long; l++) {
      const q = l / long, h = up * (0.35 + 0.65 * Math.sin(Math.PI * (0.15 + 0.75 * q))), cx = Math.cos(a), cy = Math.sin(a), wide = q > 0.7 ? 0 : 1;
      for (let w = 0; w <= wide; w++) { const k = ((y - w * cx | 0) & last) * SIZE + ((x + w * cy | 0) & last), v = w ? h * 0.82 : h; if (v > high[k]) { high[k] = v; which[k] = own; } }
      x += cx; y += cy; a += turn; if (x < 1) x += SIZE; if (y < 1) y += SIZE;
    }
  }
  return [which, high];
}
/** A noise pulled out of its rows and columns: each point takes what is up to `by` points away, by two other noises. */
function bent(n, a, b, by) {
  const out = new Float32Array(SIZE * SIZE), last = SIZE - 1;
  for (let y = 0, k = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++, k++) {
    const u = x + SIZE + (a[k] - 0.5) * 2 * by, v = y + SIZE + (b[k] - 0.5) * 2 * by, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, p = (j & last) * SIZE, q = (j + 1 & last) * SIZE, r = i & last, s = i + 1 & last;
    out[k] = (n[p + r] * (1 - f) + n[p + s] * f) * (1 - g) + (n[q + r] * (1 - f) + n[q + s] * f) * g;
  }
  return out;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), ramp = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** A crack runs where a noise passes its middle: 1 in it, 0 beside it. */
const crack = (n, wide) => 1 - Math.min(1, Math.abs(n - 0.5) / wide);

// Each puts the height h of a point and how light it is, both 0 .. 1 and about 0.5 in the middle. bump: how strongly its heights tell on the light.
let _h = 0, _light = 0, _relief = 0;
const put = (h, light, relief = h) => { _h = h; _light = light; _relief = relief; };   // no list for each of a million points
const PAINT = {
  turf: () => {   // short blades, every way, thicker in some places than in others
    const a = noise(101, 8), b = noise(102, 32), c = noise(105, 128), [own, high] = blades(103, 11000);
    return { bump: 2.6, at: (k) => { const h = high[k]; put(0.2 * a[k] + 0.12 * b[k] + 0.68 * h, 0.49 + 0.3 * (a[k] - 0.5) + 0.25 * (b[k] - 0.5) + 0.25 * (c[k] - 0.5) + (h > 0 ? 0.38 * (own[k] - 0.5) + 0.3 * (h - 0.35) : -0.14)); } };
  },
  earth: () => {   // crumbs, trodden down, with a pebble here and there
    const a = noise(111, 4), b = noise(112, 16), c = noise(113, 64), d = noise(114, 256), [own, high] = pebbles(115, 32, 0.12, 0.42, 0.3);
    return { bump: 5, at: (k) => { const h = high[k]; put(0.3 * a[k] + 0.25 * b[k] + 0.22 * c[k] + 0.08 * d[k] + 0.3 * h, 0.48 + 0.25 * (a[k] - 0.5) + 0.4 * (b[k] - 0.5) + 0.45 * (c[k] - 0.5) + 0.3 * (d[k] - 0.5) + (h > 0 ? 0.35 * own[k] - 0.08 : 0)); } };
  },
  gravel: () => {   // broken stone: large ones, and small ones in the gaps between them
    const [own, high] = pebbles(121, 32, 0.4, 0.72, 0.8), [one, low] = pebbles(122, 64, 0.4, 0.7), a = noise(123, 8), b = noise(124, 256);
    return { bump: 3.5, at: (k) => { const big = high[k] > 0, h = big ? 0.35 + 0.6 * high[k] : 0.5 * low[k]; put(h, 0.5 + 0.2 * (a[k] - 0.5) + 0.2 * (b[k] - 0.5) + (big ? 0.5 * (own[k] - 0.4) : 0.35 * (one[k] - 0.6)) - 0.3 * ramp(0.25, 0, h)); } };
  },
  crag: () => {   // bare rock, worn smooth, with ledges and long cracks
    const a = noise(131, 4), b = noise(132, 16), c = noise(133, 64), d = noise(134, 256), e = noise(135, 8);
    return { bump: 6, at: (k) => { const ledge = Math.floor((a[k] * 0.7 + e[k] * 0.3) * 7) / 7, gap = crack(e[k] * 0.6 + b[k] * 0.4, 0.016) * ramp(0.35, 0.55, a[k]); put(0.55 * ledge + 0.25 * b[k] + 0.12 * c[k] + 0.06 * d[k] - 0.2 * gap, 0.52 + 0.35 * (ledge - 0.42) + 0.35 * (b[k] - 0.5) + 0.3 * (c[k] - 0.5) + 0.3 * (d[k] - 0.5) - 0.3 * gap); } };
  },
  slop: () => {   // mud close by: crumbs and clods of every size, stuck to each other
    const u = noise(146, 16), v = noise(147, 16), a = bent(pebbles(141, 16, 0.4, 0.95, 0.7)[1], u, v, 9), b = bent(pebbles(142, 32, 0.4, 0.9, 0.75)[1], v, u, 6), c = bent(pebbles(143, 64, 0.4, 0.8, 0.8)[1], u, v, 4), d = noise(144, 256), e = noise(145, 8), f = noise(148, 128), g = noise(149, 64);
    return { bump: 4.5, at: (k) => { const h = 0.36 * a[k] + 0.2 * b[k] + 0.1 * c[k] + 0.12 * e[k] + 0.1 * Math.abs(2 * g[k] - 1) + 0.08 * f[k] + 0.06 * d[k]; put(h * 1.25 - 0.02, 0.5 + 0.55 * (h - 0.42) + 0.3 * (f[k] - 0.5) + 0.25 * (d[k] - 0.5) + 0.2 * (e[k] - 0.5), h); } };
  },
  mire: () => {   // mud as a whole: the ridges that wheels have pushed up, and the basins between them where water gathers
    const u = noise(171, 8), v = noise(172, 8), a = bent(noise(173, 8), u, v, 34), b = bent(noise(174, 16), v, u, 30), c = bent(noise(175, 8), v, u, 40), d = noise(176, 64), e = noise(177, 32);
    return { bump: 7, at: (k) => { const ridge = 1 - Math.min(1, Math.abs(c[k] - 0.5) / 0.16), h = 0.5 * ramp(0.25, 0.75, a[k]) + 0.18 * b[k] + 0.26 * ridge * ridge + 0.08 * e[k] + 0.03 * d[k]; put(h * 1.15 - 0.02, 0.5 + 0.5 * (h - 0.42) + 0.3 * (b[k] - 0.5) + 0.25 * (d[k] - 0.5), h); } };
  },
  sand: () => {   // blown into ripples, which run out and begin anew
    const a = noise(151, 4), b = noise(152, 8), c = noise(153, 4), d = noise(154, 256), e = noise(155, 32);
    return { bump: 4, at: (k) => { const turn = ((k / SIZE | 0) / SIZE * 18 + (a[k] - 0.5) * 2.4 + (b[k] - 0.5) * 0.9) % 1, up = turn - Math.floor(turn), wave = up < 0.65 ? up / 0.65 : (1 - up) / 0.35, there = ramp(0.2, 0.6, c[k]), r = (wave * wave * (3 - 2 * wave) - 0.5) * there; put(0.5 + 0.28 * r + 0.2 * (e[k] - 0.5) + 0.05 * (d[k] - 0.5), 0.5 + 0.2 * r + 0.35 * (e[k] - 0.5) + 0.42 * (d[k] - 0.5)); } };
  },
  asphalt: () => {   // chippings in tar, and here and there a stain
    const [own, high] = pebbles(161, 128, 0.4, 0.75, 0.9), a = noise(162, 4), b = noise(163, 16), c = noise(164, 256);
    return { bump: 1.6, at: (k) => put(0.25 + 0.4 * high[k] + 0.2 * b[k], 0.5 + 0.3 * (a[k] - 0.5) + 0.25 * (b[k] - 0.5) + 0.55 * (own[k] - 0.42) * (high[k] > 0 ? 1 : 0) + 0.2 * (c[k] - 0.5) - (high[k] > 0 ? 0 : 0.14)) };
  },
  granite: () => {   // grains of three minerals, worn round, with a few cracks
    const a = noise(11, 8), b = noise(12, 32), c = noise(13, 128), d = noise(14, 256), e = noise(15, 4), f = noise(16, 16);
    return { bump: 5, at: (k) => { const gap = crack(e[k] * 0.7 + f[k] * 0.3, 0.012) * ramp(0.4, 0.6, a[k]), grain = c[k] * 0.6 + d[k] * 0.4; put(0.35 * a[k] + 0.35 * b[k] + 0.3 * grain - 0.5 * gap, 0.5 + 0.22 * (a[k] - 0.5) + 0.75 * (grain - 0.5) - 0.3 * ramp(0.66, 0.74, c[k]) + 0.22 * ramp(0.68, 0.8, d[k]) - 0.35 * gap); } };
  },
  sandstone: () => {   // laid down in bands, some harder than others, with holes worn into them
    const a = noise(21, 2, 16), b = noise(22, 4, 64), c = noise(23, 128), d = noise(24, 16), e = noise(25, 256);
    return { bump: 5, at: (k) => { const hole = ramp(0.74, 0.84, d[k]); put(0.45 * a[k] + 0.25 * b[k] + 0.15 * c[k] + 0.08 * e[k] - 0.3 * hole + 0.05, 0.5 + 0.55 * (a[k] - 0.5) + 0.4 * (b[k] - 0.5) + 0.3 * (e[k] - 0.5) - 0.2 * hole); } };
  },
  slate: () => {   // thin sheets, broken off one behind the other
    const a = noise(31, 4, 32), b = noise(32, 8, 128), c = noise(33, 16, 64), d = noise(34, 128), e = noise(35, 2, 8);
    return { bump: 7, at: (k) => { const sheet = Math.floor((a[k] * 0.6 + e[k] * 0.4) * 9) / 9, gap = crack(b[k], 0.06); put(0.55 * sheet + 0.25 * c[k] + 0.12 * b[k] + 0.06 * d[k] - 0.18 * gap, 0.5 + 0.35 * (sheet - 0.45) + 0.35 * (b[k] - 0.5) + 0.16 * (d[k] - 0.5) - 0.18 * gap); } };
  },
  cleft: () => {   // where a stone has come apart along its layers: nearly even, with steps and cracks
    const a = noise(41, 4), b = noise(42, 16), c = noise(43, 128), d = noise(44, 256), e = noise(45, 8);
    return { bump: 5, at: (k) => { const step = Math.floor((a[k] * 0.75 + b[k] * 0.25) * 6) / 6, gap = crack(e[k] * 0.6 + b[k] * 0.4, 0.014) * ramp(0.45, 0.65, a[k]); put(0.6 * step + 0.2 * b[k] + 0.12 * c[k] - 0.12 * gap, 0.5 + 0.25 * (step - 0.45) + 0.3 * (b[k] - 0.5) + 0.35 * (c[k] - 0.5) + 0.25 * (d[k] - 0.5) - 0.16 * gap); } };
  },
  scales: () => {   // spruce: thin scales, one over the other
    const a = noise(61, 32, 16), b = noise(62, 64, 32), c = noise(63, 256, 128), d = noise(64, 8), e = noise(65, 16, 8);
    return { bump: 7, at: (k) => { const n = a[k] * 0.65 + b[k] * 0.35, plate = Math.floor(n * 7) / 7, gap = crack(n * 7 % 1 * 0.5 + 0.25, 0.12); put(0.7 * plate + 0.2 * c[k], 0.5 + 0.5 * (plate - 0.45) + 0.3 * (c[k] - 0.5) + 0.35 * (d[k] - 0.5) + 0.2 * (e[k] - 0.5) - 0.18 * gap); } };
  },
  furrows: () => {   // oak: ridges up the trunk that part and meet again, with deep furrows between them
    const a = noise(71, 32, 4), b = noise(72, 64, 16), c = noise(73, 128, 64), d = noise(74, 8);
    return { bump: 9, at: (k) => { const n = Math.abs(a[k] * 0.75 + b[k] * 0.25 - 0.5) * 2, ridge = ramp(0.02, 0.42, n); put(0.75 * ridge + 0.2 * c[k], 0.24 + 0.42 * ridge + 0.32 * (c[k] - 0.5) + 0.25 * (d[k] - 0.5)); } };
  },
  paper: () => {   // birch: smooth and pale, with dark dashes across and a few rough black places
    const a = noise(81, 16, 128), b = noise(82, 8, 64), c = noise(83, 128), d = noise(84, 4, 8), e = noise(85, 32);
    return { bump: 4, at: (k) => { const dash = Math.max(ramp(0.7, 0.78, a[k]) * ramp(0.35, 0.6, b[k]), 0.45 * ramp(0.8, 0.95, d[k] * 0.6 + e[k] * 0.5)); put(0.6 - 0.35 * dash + 0.15 * c[k], 0.62 - 0.6 * dash + 0.14 * (c[k] - 0.5) + 0.2 * (b[k] - 0.5)); } };
  },
  grey: () => {   // wood without its bark: fine lines all the way, and long cracks
    const a = noise(91, 128, 4), b = noise(92, 256, 16), c = noise(93, 32, 2), d = noise(94, 16, 4);
    return { bump: 6, at: (k) => { const gap = crack(c[k], 0.035) * ramp(0.45, 0.6, d[k]); put(0.5 * a[k] + 0.3 * b[k] + 0.2 * d[k] - 0.4 * gap, 0.5 + 0.5 * (a[k] - 0.5) + 0.35 * (b[k] - 0.5) + 0.3 * (d[k] - 0.5) - 0.42 * gap); } };
  },
  moss: () => {   // cushions
    const a = noise(51, 8), b = noise(52, 32), c = noise(53, 128), d = noise(54, 256), e = noise(55, 16);
    return { bump: 6, at: (k) => put(0.45 * a[k] + 0.35 * e[k] + 0.2 * b[k], 0.5 + 0.35 * (b[k] - 0.5) + 0.7 * (c[k] - 0.5) + 0.5 * (d[k] - 0.5), 0.3 * b[k] + 0.45 * c[k] + 0.25 * d[k]) };
  },
};

const painted = new Map(), byte = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : v * 255 + 0.5 | 0);
/** One picture: for each point how its face leans across and up (127.5: not at all), how light it is, and its height. */
function picture(name) {
  if (painted.has(name)) return painted.get(name);
  const { at, bump } = PAINT[name](), data = new Uint8Array(SIZE * SIZE * 4), H = new Float32Array(SIZE * SIZE), last = SIZE - 1;
  for (let k = 0; k < H.length; k++) { at(k); H[k] = _relief; data[k * 4 + 2] = byte(_light); data[k * 4 + 3] = byte(_h); }
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const row = y * SIZE, i = (row + x) * 4, dx = (H[row + (x + 1 & last)] - H[row + (x - 1 & last)]) * bump, dy = (H[(y + 1 & last) * SIZE + x] - H[(y - 1 & last) * SIZE + x]) * bump, long = Math.sqrt(1 + dx * dx + dy * dy);
    data[i] = byte(0.5 - 0.5 * dx / long); data[i + 1] = byte(0.5 - 0.5 * dy / long);
  }
  painted.set(name, data);
  return data;
}
const pictures = {};
/** The pictures of a set ('ground', 'stone' or 'wood'), one after the other. It takes a moment, so ask for them before they are to be seen. */
export function picturesOf(set) {
  if (!pictures[set]) { const { layers } = SETS[set], one = SIZE * SIZE * 4, data = new Uint8Array(one * layers.length); layers.forEach((name, l) => data.set(picture(name), l * one)); pictures[set] = { data, size: SIZE, layers: layers.length }; }
  return pictures[set];
}

const textures = {};
/** The same as a texture. */
export function textureOf(set) {
  if (textures[set]) return textures[set];
  const { data, size, layers } = picturesOf(set), t = textures[set] = new THREE.DataArrayTexture(data, size, size, layers);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = set === 'ground' ? 8 : 4; t.needsUpdate = true;   // the ground is seen at a flat angle; three.js takes less where a graphics card has less
  return t;
}

export const CLOUD = 32;
let clouds = null;
/** Noise in space, for what does not go by a side: where moss settles, the cracks in cut wood. A number for each of 32 x 32 x 32 points, over and over; looked up, for to reckon it anew for each pixel took longer than all else. */
export function cloud() {
  if (clouds) return clouds;
  let s = 20261230; const data = Uint8Array.from({ length: CLOUD ** 3 }, () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) >>> 24);
  clouds = new THREE.Data3DTexture(data, CLOUD, CLOUD, CLOUD); clouds.format = THREE.RedFormat; clouds.wrapS = clouds.wrapT = clouds.wrapR = THREE.RepeatWrapping; clouds.magFilter = clouds.minFilter = THREE.LinearFilter; clouds.unpackAlignment = 1; clouds.needsUpdate = true;
  return clouds;
}

/** Looks it up: lumps(p), 0 .. 1, a lump to a unit of p. Its texture goes to uLumps. */
export const LUMPS = `uniform lowp sampler3D uLumps;
        float lumps(vec3 p) { vec3 i = floor(p), f = fract(p); return texture(uLumps, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${CLOUD.toFixed(1)}).r; }`;

// --- the material -----------------------------------------------------------------------------------

const list = (values) => `(${values.join(', ')})`, floats = (values) => list(values.map((v) => v.toFixed(3)));
const HEAD = `
  varying vec3 vStone, vSoil; varying vec4 vKind; varying mat3 vTurn;   // vStone: the place on the thing, metres, in its own directions; vTurn: from those to the camera's`;

/**
 * Where a point of a log's mesh goes, from its place on the straight log and the numbers of formOf (lying.js). One text for the shader and for the test, which runs it as
 * JavaScript: so it is sums of single numbers only. q, high: its place in the cross-section, u: along the log, -1 .. 1; thin, sway: of the line there; out: how far it is beyond where the full thickness ends,
 * by the end it is on; steep: how that ends; steer: how the line goes on there.
 */
export const BEND = `
  float thick = tall * (1.0 - less * (1.0 - u) * 0.5 - much * thin + most);
  float beyond = out1 * thick / steep;
  float alongIt = back + (front - back) * (u + 1.0) * 0.5 + beyond;
  float acrossIt = bend * (sway + steer * beyond * ${KNOTS.toFixed(1)} / (front - back)) + q1 * thick;
  float highIt = high * thick;`;
const NAMES = `
  float q1 = position.x, high = position.y, u = position.z, thin = aKnot.x, sway = aKnot.y, out1 = aKnot.z, steer = aKnot.w, steep = aCut.z;
  float tall = aForm.x, less = aForm.y, much = aForm.z, most = aForm.w, bend = aSpan.x, back = aSpan.y, front = aSpan.z;`;
const LOG = 'attribute vec4 aKnot, aForm; attribute vec3 aCut, aSpan;';

/** What the shadow of a log is drawn with: it has to bend as the log does. */
export function logShadow() {
  const m = new THREE.MeshDepthMaterial();
  m.onBeforeCompile = (shader) => { shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${LOG}`).replace('#include <begin_vertex>', `${NAMES}${BEND}\nvec3 transformed = vec3(acrossIt, highIt, alongIt);`); };
  m.customProgramCacheKey = () => 'log shadow';
  return m;
}

/**
 * The material of everything that lies on the ground; what differs from one thing to the next is told by attributes of the instance (see dress).
 * set: 'stone' or 'wood'. log: for logs, whose mesh is bent on the graphics card, and whose bark lies along them. grown: with moss, lichen, soil at the foot, and dark where it is wet.
 * light: one look into the pictures for a pixel instead of up to four.
 */
export function grainMaterial(set, { log = false, grown = false, light = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: !log, flatShading: true, roughness: 0.9, metalness: 0 }), { layers, span, depth } = SETS[set], wood = set === 'wood', kinds = wood ? WOODS : STONES;
  if (log) m.color.copy(WOOD);   // its mesh has no colours of its own
  const layer = (name) => layers.indexOf(name), row = (of) => `float[]${floats(kinds.map(of))}`, tones = (k) => `vec3[](${kinds.map((w) => { const c = new THREE.Color(w.face[k]); return `vec3${floats([c.r, c.g, c.b])}`; }).join(', ')})`;
  // The picture for a face that looks along x, y or z, and how its lean lies in the thing's own directions. On a log the bark runs along z, elsewhere upwards.
  const X = log ? ['q.yz', 'vec3(0.0, T.x, T.y)'] : ['q.zy', 'vec3(0.0, T.y, T.x)'], Y = ['q.xz', 'vec3(T.x, 0.0, T.y)'], Z = ['q.xy', 'vec3(T.xy, 0.0)'], lean = (side, t) => side[1].replace(/T/g, t);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uStone = { value: textureOf(set) }; if (grown || wood) shader.uniforms.uLumps = { value: cloud() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aStone; attribute vec3 aSoil;   // which stone or wood, a number of its own, moss (over 0) or lichen (under 0), how high the water stands
        ${log ? LOG : wood ? 'attribute float aCut;' : ''}${wood ? ' varying vec3 vCut;' : ''}${HEAD}`)
      .replace('#include <begin_vertex>', `${log ? `${NAMES}${BEND}
        vec3 transformed = vec3(acrossIt, highIt, alongIt);
        vStone = transformed; vTurn = mat3(viewMatrix) * mat3(instanceMatrix); vCut = vec3(q1 * thick, (high - 0.5) * thick, aCut.x > 0.5 ? aCut.y * thick : -1.0);` : `#include <begin_vertex>
        vec3 across = instanceMatrix[0].xyz, up = instanceMatrix[1].xyz, along = instanceMatrix[2].xyz, big = vec3(length(across), length(up), length(along));
        vStone = position * big; vTurn = mat3(viewMatrix) * mat3(across / big.x, up / big.y, along / big.z);${wood ? ' vCut = vec3(vStone.xz, aCut - 0.5);' : ''}`}
        vSoil = aSoil; vKind = vec4(aStone.xyz, (instanceMatrix * vec4(transformed, 1.0)).y - aStone.w);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2DArray uStone;${wood ? ' varying vec3 vCut;' : ''}${HEAD}
const float SIDE[${kinds.length}] = ${row((s) => layer(s.side))}, TOP[${kinds.length}] = ${row((s) => layer(s.top))}, DULL[${kinds.length}] = ${row((s) => s.rough)};${wood ? `
        const vec3 FACE[${kinds.length}] = ${tones(0)}, RING[${kinds.length}] = ${tones(1)};` : ''}
        ${grown || wood ? `${LUMPS}` : ''}
        vec4 stoneAt(vec2 p, float layer) { vec4 t = texture(uStone, vec3(p, layer)); t.xy = t.xy * 2.0 - 1.0; return t; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        int kind = int(vKind.x + 0.5); float own = vKind.y${grown ? ', growth = vKind.z' : ''};
        vec3 face = normalize(cross(dFdx(vStone), dFdy(vStone))), share = abs(face);   // which way this face looks, which is the same all over it
        vec3 q = vStone${wood ? '' : ' + vec3(0.0, vStone.x * (fract(own * 7.13) - 0.5) * 0.5 + vStone.z * (fract(own * 3.71) - 0.5) * 0.5, 0.0)'};   // no two rocks lie with their layers the same way
        q = q / ${span.toFixed(2)} + fract(vec3(own * 17.3, own * 5.9, own * 11.1));
        vec4 grain; vec3 lean;   // lean: how the light falls on it otherwise than on the bare face
        ${light ? `
        if (share.y > max(share.x, share.z)) { grain = stoneAt(${Y[0]}, TOP[kind]); lean = ${lean(Y, 'grain')}; }
        else if (share.x > share.z) { grain = stoneAt(${X[0]}, SIDE[kind]); lean = ${lean(X, 'grain')}; }
        else { grain = stoneAt(${Z[0]}, SIDE[kind]); lean = ${lean(Z, 'grain')}; }` : `
        share *= share; share *= share; ${log ? 'share.z = 0.0; ' : ''}share /= share.x + share.y + share.z + 1e-6;
        { vec4 a = stoneAt(${X[0]}, SIDE[kind]), b = stoneAt(${Y[0]}, TOP[kind]);
          grain = a * share.x + b * share.y; lean = ${lean(X, 'a')} * share.x + ${lean(Y, 'b')} * share.y;
          ${log ? '' : `vec4 c = stoneAt(${Z[0]}, SIDE[kind]); grain += c * share.z; lean += ${lean(Z, 'c')} * share.z;`} }`}
        diffuseColor.rgb *= ${(1 - depth / 2).toFixed(2)} + ${depth.toFixed(2)} * grain.z;
        ${wood ? `
        float cutAt = step(-0.001, vCut.z); vec2 apart = fwidth(vCut.xy);
        if (cutAt > 0.5) {   // sawn or broken: rings round the middle, cracks out from it, and at its edge the bark
          float far = length(vCut.xy) + (lumps(vec3(vCut.xy * 9.0, own * 50.0)) - 0.5) * 0.02, fine = max(apart.x, apart.y) / 0.017, ring = 0.5 + 0.5 * sin(far * 370.0 + own * 6.0) * (1.0 - smoothstep(0.2, 0.55, fine));
          float split = lumps(vec3(normalize(vCut.xy + 1e-4) * 3.4, own * 30.0)), wear = lumps(vec3(vCut.xy * 60.0, own * 20.0));
          vec3 bare = mix(FACE[kind], RING[kind], 0.75 * ring) * (0.78 + 0.3 * wear) * (1.0 - 0.45 * smoothstep(0.80, 0.86, split) * smoothstep(0.02, 0.08, far));
          float rim = 1.0 - smoothstep(0.009, 0.013, vCut.z);
          diffuseColor.rgb = mix(bare, diffuseColor.rgb * 0.8, rim); lean *= 0.3 * rim;
        }` : ''}
        float dull = DULL[kind];
        ${grown ? `
        float settled = lumps(vStone * 3.1 + own * 40.0) * 0.65 + lumps(vStone * 9.0 + own * 90.0) * 0.35;   // where things settle and where not, reckoned in space: laid on from a side it would smear over the others
        { float low = vStone.y - (settled - 0.5) * 0.22 - (grain.w - 0.5) * 0.06;   // soil that rain has thrown up against its foot
          diffuseColor.rgb = mix(diffuseColor.rgb, vSoil * (0.6 + 0.8 * grain.z), 0.7 * (1.0 - smoothstep(-0.02, 0.10, low))); }
        if (growth > 0.0) {   // moss holds on where rain stays: on what looks up, and in the hollows
          float on = smoothstep(0.0, 0.14, 0.75 * face.y + 1.3 * (settled - 0.5) + 0.35 * (0.5 - grain.w) + 0.55 * growth - 0.92)${wood ? ' * (1.0 - 0.8 * cutAt)' : ''};
          ${light ? 'vec4 green = vec4(lean.xz, grain.zw); vec3 soft = lean;' : `vec4 green = stoneAt(${(1.28 * span).toFixed(2)} * (share.y > max(share.x, share.z) ? q.xz : share.x > share.z ? q.zy : q.xy), ${layer('moss').toFixed(1)});
          vec3 soft = share.y > max(share.x, share.z) ? vec3(green.x, 0.0, green.y) : share.x > share.z ? vec3(0.0, green.y, green.x) : vec3(green.xy, 0.0);`}
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.028, 0.044, 0.010), vec3(0.130, 0.165, 0.038), green.z) * (0.8 + 0.4 * settled), on);
          lean = mix(lean, soft, on); dull = mix(dull, 1.0, on);
        } else {   // lichen makes small flat spots, here and there many
          float on = smoothstep(0.66, 0.72, lumps(vStone * 21.0 + own * 70.0) * 0.7 + 0.3 * settled + 0.12 * (grain.w - 0.5) + 0.35 * (settled - 0.62)) * -growth;
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.33, 0.34, 0.27), vec3(0.36, 0.25, 0.07), step(0.72, fract(own * 5.3))) * (0.6 + 0.7 * grain.z), 0.7 * on);
        }
        { float wet = 1.0 - smoothstep(0.0, 0.07, vKind.w + (grain.w - 0.5) * 0.06);
          diffuseColor.rgb *= 1.0 - 0.5 * wet; dull = mix(dull, 0.22, wet); }` : ''}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = dull;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + vTurn * lean);');
  };
  m.customProgramCacheKey = () => `${set}${log ? 1 : 0}${grown ? 1 : 0}${light ? 1 : 0}`;
  return m;
}

// --- which stone or wood, and what grows on it ------------------------------------------------------

const colours = (kinds) => kinds.map((s) => s.tones.map((h) => new THREE.Color(h))), middle = (id) => { const [a, b] = SURFACES[SURF[id]].tones.map((h) => new THREE.Color(h)); return a.lerp(b, 0.5); };
const TONES = colours(STONES), BARKS = colours(WOODS), ROCK = middle('ROCK'), WOOD = middle('WOOD');
const SOILS = SURFACES.map((s) => { const c = new THREE.Color(s.id === 'grass' ? s.rutTones[0] : s.tones[0]); return s.id === 'rock' ? c : c.multiplyScalar(0.8); });   // under grass it is bare soil
const ROUND = Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4) * 10, Math.sin(k * Math.PI / 4) * 10]);

/** A number from 0 to 1 for a place, to the centimetre. By the place and not by the turn: in the editor a rock is turned while it is aimed, and must stay the one it is. */
const place = (x, z) => { let h = Math.imul(Math.round(x * 100), 374761393) + Math.imul(Math.round(z * 100), 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
/** The surface of the bare ground at a place, SURF. */
const under = (t, x, z) => t.surf[clamp(Math.round((z + t.half) / t.cell), 0, t.n) * t.nv + clamp(Math.round((x + t.half) / t.cell), 0, t.n)] & 7;
/** How high water stands at thing o, metres: a pool that reaches it, or the water at 0 m. */
function waterAt(t, o) {
  let water = t.waterY;
  for (const [x, z] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const px = o.x + x * o.r, pz = o.z + z * o.r; if (Math.abs(px) < t.half && Math.abs(pz) < t.half) water = Math.max(water, t.poolLevel(px, pz)); }
  return water;
}
const _tint = new THREE.Color();
const tintOf = ([a, b], base, along, bright) => { _tint.copy(a).lerp(b, along).multiplyScalar(bright); return new THREE.Color(_tint.r / base.r, _tint.g / base.g, _tint.b / base.b); };

/**
 * What the rock `o` (an entry of terrain.trees) is made of and looks like. It goes by the country it lies in, and that by the ground ten metres around it, so
 * that a rock on a trail is of the same stone as those beside it: granite on grass, slate or sandstone on rock and gravel, sandstone on dry soil and sand, slate in mud.
 * wood: how deep in the woods it is, 0 .. 1 (Habitat.woodAt). Returns { stone: its place in STONES, own: a number of its own, by where it lies, growth: moss over 0, lichen under it, both up to 1,
 * water: how high water stands at it, metres, tint: what the colours of its mesh are multiplied by, soil: the colour of the ground at its foot }.
 */
export function stoneOf(t, o, wood) {
  const own = place(o.x, o.z), second = own * 61.7 % 1, third = own * 23.9 % 1;
  let grass = 0, hard = 0, dry = 0, mud = 0;
  for (const [x, z] of ROUND) { const s = under(t, o.x + x, o.z + z); if (s === SURF.GRASS) grass++; else if (s === SURF.ROCK || s === SURF.GRAVEL) hard++; else if (s === SURF.MUD) mud++; else dry++; }
  const most = Math.max(grass, hard, dry, mud), region = Math.sin(o.x * 0.013 + 1.7) + Math.sin(o.z * 0.011 + 0.4 + 0.6 * Math.sin(o.x * 0.007));   // hard country is of one stone here and of the other there
  const stone = wood > 0.3 || grass === most ? STONE.granite : hard === most ? (region > 0 ? STONE.slate : STONE.sandstone) : dry === most ? STONE.sandstone : STONE.slate;
  const growth = wood > 0.15 ? (0.3 + 0.7 * wood) * (0.35 + 0.65 * second) : mud === most ? 0.3 + 0.4 * second : grass === most ? (second < 0.4 ? 0.25 + 0.5 * second : -0.4 - 0.5 * third) : -0.3 - 0.7 * second;
  return { stone, own, growth, water: waterAt(t, o), tint: tintOf(TONES[stone], ROCK, third, 0.88 + 0.24 * second), soil: SOILS[under(t, o.x, o.z)] };
}

/**
 * The same for a log, a stump or roots. It comes from what grows there: spruce among conifers, oak or birch among broadleaves, and one in four is old and grey, without its bark, and in the open two in five.
 * conifers: what share of the trees around it are conifers, 0 .. 1, or NaN where there are none.
 */
export function woodOf(t, o, wood, conifers) {
  const r = PROPS[o.kind].long ? o.r : 0, own = place(o.x - Math.sin(o.rot) * r, o.z - Math.cos(o.rot) * r), second = own * 61.7 % 1, third = own * 23.9 % 1, fourth = own * 97.3 % 1;   // a log by its back end: that is where the stroke began that lays it down
  const kind = second < (wood > 0.15 ? 0.25 : 0.4) ? 3 : fourth < (conifers >= 0 ? conifers : 0.5) ? 0 : third < 0.6 ? 1 : 2;
  return { stone: kind, own, growth: wood > 0.15 ? (0.35 + 0.65 * wood) * (0.4 + 0.6 * third) : -0.5 * third, water: waterAt(t, o), tint: tintOf(BARKS[kind], WOOD, fourth, 0.85 + 0.3 * third), soil: SOILS[under(t, o.x, o.z)] };
}

/** Make room on a mesh's geometry for what tells `n` things apart. A geometry is drawn by one mesh at a time. */
export function dressing(geo, n) {
  const had = geo.attributes.aStone?.count || 0; if (had >= n) return geo;
  n = Math.max(n, 2 * had);   // or each rock that is planted would leave the buffers of the one before
  for (const [name, size] of [['aStone', 4], ['aSoil', 3], ...(geo.attributes.aKnot ? [['aForm', 4], ['aSpan', 3]] : [])]) geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(n * size), size));
  return geo;
}
/** Tell the material what thing number i of a mesh is like. s: from stoneOf or woodOf. form: of a log, from formOf (lying.js), with its thickness h. */
export function dress(mesh, i, s, form = null, h = 0) {
  const { aStone, aSoil, aForm, aSpan } = mesh.geometry.attributes;
  aStone.setXYZW(i, s.stone, s.own, s.growth, s.water); aSoil.setXYZ(i, s.soil.r, s.soil.g, s.soil.b);
  if (form) { aForm.setXYZW(i, h, form.less, form.much, form.most); aSpan.setXYZ(i, form.bend, form.back, form.front); }
  mesh.setColorAt(i, s.tint);
}
/** All that dress wrote goes to the graphics card with the next frame. */
export function dressed(mesh) { for (const name of ['aStone', 'aSoil', 'aForm', 'aSpan']) if (mesh.geometry.attributes[name]) mesh.geometry.attributes[name].needsUpdate = true; }
