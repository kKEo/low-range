// The shapes of the trees and plants, in two makes: plain ones of a few flat-coloured faces, and realistic ones
// of leaves on twigs, cut from the texture in leaves.js. Trees are made 10 m tall; every other plant is made
// 1 m tall and scaled from there (a fallen branch is 1 m long). Only geometry in here, so it also runs under Node.

import * as THREE from '../../vendor/three.module.js';
import { inPicture } from './leaves.js';

const random = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Collects the faces of one plant: position, normal, tint, place in the texture, and how much each corner sways. */
class Builder {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.uv = []; this.sway = []; this.idx = []; }

  point(p, n, c, uv, sway) { this.pos.push(...p); this.nor.push(...n); this.col.push(...c); this.uv.push(...uv); this.sway.push(sway); return this.sway.length - 1; }

  /**
   * A ribbon along `points` with a picture on it, its foot at the first point. side: which way it is wide.
   * fold: how far the middle stands above the edges, as a share of the width, so that it is not a line from the side.
   */
  ribbon(points, { side, width, picture, normal, tint = () => 1, sway = () => 0, fold = 0, up = [0, 1, 0] }) {
    const n = points.length - 1, w = (i) => (typeof width === 'function' ? width(i / n) : width) / 2, cols = fold ? [-1, 0, 1] : [-1, 1], rows = [];
    for (let i = 0; i <= n; i++) rows.push(cols.map((s) => {
      const p = add(add(points[i], side, s * w(i)), up, fold && s === 0 ? fold * w(i) * 2 : 0), k = tint(i / n, p), c = Array.isArray(k) ? k : [k, k, k];
      return this.point(p, normal(p), c, inPicture(picture, (s + 1) / 2, i / n), sway(p));
    }));
    for (let i = 0; i < n; i++) for (let j = 0; j < cols.length - 1; j++) this.idx.push(rows[i][j], rows[i][j + 1], rows[i + 1][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]);
  }

  /** A trunk, limb or twig along `points`. */
  tube(points, radius, { picture, sides = 6, tint = 1, sway = () => 0 }) {
    const n = points.length - 1;
    for (let i = 0; i < n; i++) {
      const a = points[i], b = points[i + 1], d = unit(add(b, a, -1)), u = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), v = cross(d, u), base = this.sway.length;
      for (const [p, r, t] of [[a, radius(i / n), 0], [b, radius((i + 1) / n), 1]]) for (let s = 0; s <= sides; s++) {
        const q = s / sides * TAU, nor = add([u[0] * Math.cos(q), u[1] * Math.cos(q), u[2] * Math.cos(q)], v, Math.sin(q)), at = add(p, nor, r);
        const k = typeof tint === 'function' ? tint(at) : tint;
        this.point(at, nor, [k, k, k], inPicture(picture, s / sides, i & 1 ? 1 - t : t), sway(at));
      }
      for (let s = 0; s < sides; s++) { const p = base + s, q = base + sides + 1 + s; this.idx.push(p, p + 1, q, p + 1, q + 1, q); }
    }
  }

  /** A ready-made shape with a picture over it. */
  solid(geo, picture, tint = 1) {
    const g = geo, p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, base = this.sway.length, frac = (x) => x - Math.floor(x);
    for (let i = 0; i < p.count; i++) this.point([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], [tint, tint, tint], inPicture(picture, u.getX(i) === 1 ? 1 : frac(u.getX(i)), u.getY(i) === 1 ? 1 : frac(u.getY(i))), 0);
    if (g.index) for (const k of g.index.array) this.idx.push(base + k); else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    for (const [name, list, n] of [['position', this.pos, 3], ['normal', this.nor, 3], ['color', this.col, 3], ['uv', this.uv, 2], ['aSway', this.sway, 1]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, n));
    g.setIndex(this.idx);
    return g;
  }
}

// --- realistic ---------------------------------------------------------------------------------------

/** A spruce: whorls of drooping branches round a straight trunk. */
function spruce({ H = 10, low = 1.5, whorls = 20, trunk = 0.2, spread = 2.3, sides = 7, most = 7, seed = 5 }) {
  const b = new Builder(), r = random(seed), sway = (p) => 0.014 * (p[1] / H) * H * 0.25 + 0.012 * Math.hypot(p[0], p[2]);
  const spine = []; for (let i = 0; i <= sides - 1; i++) spine.push([0, lerp(-0.03 * H, H * 0.97, i / (sides - 1)), 0]);
  b.tube(spine, (t) => trunk * (1 - t) + 0.02 * trunk, { picture: 'bark', sides, sway: (p) => 0.0035 * p[1] });
  for (let k = 0; k < whorls; k++) {
    const t = k / (whorls - 1), y = lerp(low, H * 0.95, Math.pow(t, 0.92)), len = spread * (Math.pow(1 - t, 0.8) * 0.92 + 0.08), n = Math.max(4, Math.round(lerp(most, 4, t)));
    for (let i = 0; i < n; i++) {
      const a = k * 2.4 + (i + (r() - 0.5) * 0.5) / n * TAU, L = len * (0.82 + r() * 0.32), dir = [Math.cos(a), 0, Math.sin(a)], side = [-dir[2], 0, dir[0]], y0 = y + (r() - 0.5) * 0.03 * H, lift = lerp(0.05, 0.75, t * t), drop = lerp(0.62, 0.15, t);
      const at = (s) => [dir[0] * L * s, y0 + L * (lift * s - drop * s * s), dir[2] * L * s];
      const shade = lerp(0.72, 1.08, t);
      b.ribbon([at(0), at(0.5), at(1)], { side, width: (s) => (0.62 * L + 0.06 * H * 0.4) * (1 - 0.15 * s), picture: 'spray', fold: 0.26,
        normal: (p) => unit([p[0], 0.55 * Math.hypot(p[0], p[2]) + 0.08 * H * 0.5, p[2]]), tint: (s) => shade * lerp(0.42, 1.12, s), sway });
    }
  }
  for (const s of [[1, 0, 0], [0, 0, 1]]) b.ribbon([[0, H * 0.86, 0], [0, H, 0]], { side: s, width: H * 0.075, picture: 'spray', normal: (p) => unit([p[0], 0.3, p[2]]), sway });
  return b.geometry();
}

/** A trunk with limbs, and leaves over a few rounded lobes. lobes: [x, y, z, radius, flatness]. */
function crowned({ seed, trunk, top, bark, lobes, cards, size, picture, tint = [1, 1, 1], droop = 0, lean = 0, sides = 7 }) {
  const b = new Builder(), r = random(seed), sway = (p) => 0.0035 * p[1] + 0.012 * Math.hypot(p[0], p[2]);
  const bend = (y) => [lean * Math.sin(y * 0.45), y, lean * 0.7 * Math.sin(y * 0.6 + 1)], spine = [];
  for (let i = 0; i <= 6; i++) spine.push(bend(lerp(-0.3, top, i / 6)));
  b.tube(spine, (t) => trunk * (1 - 0.82 * t), { picture: bark, sides, sway: (p) => 0.0035 * p[1] });
  let total = 0; for (const l of lobes) total += l[3] * l[3];
  const mid = [0, 0, 0]; for (const l of lobes) for (let k = 0; k < 3; k++) mid[k] += l[k] * l[3] * l[3] / total;
  const bottom = Math.min(...lobes.map((l) => l[1] - l[3] * l[4])), height = Math.max(...lobes.map((l) => l[1] + l[3] * l[4])) - bottom;
  for (const [x, y, z, R, flat] of lobes) {
    const from = bend(Math.min(top * 0.93, Math.max(top * 0.35, y - R * 0.9 - Math.hypot(x, z) * 0.5))), to = [x * 0.9, y + R * flat * 0.1, z * 0.9];
    if (Math.hypot(x, z) > 0.2) b.tube([from, [lerp(from[0], to[0], 0.55), lerp(from[1], to[1], 0.4), lerp(from[2], to[2], 0.55)], to], (t) => trunk * lerp(0.42, 0.1, t), { picture: bark, sides: 5, tint: 0.85, sway });
    const n = Math.round(cards * R * R / total);
    for (let i = 0; i < n; i++) {
      // Evenly over the lobe (a golden spiral), most of them near its surface.
      const v = 1 - 2 * (i + 0.5) / n, a = i * 2.39996 + r() * 0.5, h = Math.sqrt(1 - v * v), out = [Math.cos(a) * h, v, Math.sin(a) * h], d = R * (0.62 + 0.36 * Math.sqrt(r())), s = size * (0.8 + r() * 0.45);
      const p = [x + out[0] * d, y + out[1] * d * flat, z + out[2] * d];
      const grow = unit([out[0] + (r() - 0.5) * 1.1, out[1] * 0.7 + 0.35 - droop + (r() - 0.5) * 0.7, out[2] + (r() - 0.5) * 1.1]), side = unit(cross(grow, unit([r() - 0.5, r() - 0.5, r() - 0.5])));
      const foot = add(p, grow, -s * 0.5), tip = add(p, grow, s * 0.5), up = (p[1] - bottom) / height, deep = Math.min(1, d / R);
      const k = lerp(0.62, 1.12, up) * lerp(0.6, 1, deep) * (0.9 + r() * 0.2), c = [tint[0] * k, tint[1] * k, tint[2] * k];
      b.ribbon([foot, tip], { side, width: s, picture, tint: () => c, sway, normal: (q) => unit([(q[0] - mid[0]) * 0.6 + (q[0] - x) + out[0] * 0.3, (q[1] - mid[1]) * 0.6 + (q[1] - y) + 0.5, (q[2] - mid[2]) * 0.6 + (q[2] - z) + out[2] * 0.3]) });
    }
  }
  return b.geometry();
}

const OAK = [[0, 7.7, 0, 2.0, 0.85], [1.55, 6.3, 0.5, 1.6, 0.8], [-1.3, 6.5, -1.0, 1.6, 0.8], [-0.7, 6.1, 1.5, 1.5, 0.8], [0.7, 5.9, -1.6, 1.4, 0.8]];
const BIRCH = [[0.1, 8.6, 0, 1.0, 1.3], [0.55, 7.0, 0.35, 1.25, 1.2], [-0.6, 6.4, -0.4, 1.25, 1.2], [0.3, 5.2, -0.6, 1.2, 1.05], [-0.2, 4.8, 0.75, 1.1, 1.0]];
const PINE = [[0.1, 8.9, 0, 1.35, 0.62], [1.3, 7.8, 0.4, 1.05, 0.5], [-1.2, 7.5, -0.6, 1.1, 0.5], [0.2, 7.2, -1.3, 0.95, 0.5], [-0.4, 6.7, 1.3, 0.95, 0.5]];
const DOME = [[0, 0.56, 0, 0.42, 0.95], [0.30, 0.42, 0.12, 0.30, 0.95], [-0.24, 0.40, 0.22, 0.30, 0.95], [-0.05, 0.38, -0.32, 0.29, 0.95]];

/** Several ribbons standing round a point, leaning outward: grass, heather, reeds, flowers. */
function tuft(picture, { n, width, lean, seed, tint = [1, 1, 1], sway = 0.12 }) {
  const b = new Builder(), r = random(seed);
  for (let i = 0; i < n; i++) {
    const a = (i + r() * 0.4) / n * Math.PI + (i & 1 ? Math.PI : 0), side = [Math.cos(a), 0, Math.sin(a)], out = [-side[2], 0, side[0]], off = (r() - 0.3) * 0.2, h = 0.82 + r() * 0.25;
    const at = (s) => [out[0] * (off + lean * s * s), h * s - 0.04, out[2] * (off + lean * s * s)];
    b.ribbon([at(0), at(0.5), at(1)], { side, width, picture, normal: () => unit([out[0] * 0.25, 1, out[2] * 0.25]), tint: (s) => tint.map((c) => c * lerp(0.78, 1.12, s)), sway: (p) => sway * Math.max(0, p[1]) ** 2 });
  }
  return b.geometry();
}

function fern() {
  const b = new Builder(), r = random(31);
  for (let i = 0; i < 9; i++) {
    const a = (i + r() * 0.5) / 9 * TAU, dir = [Math.cos(a), 0, Math.sin(a)], L = 1.05 + r() * 0.3, up = 0.95 + r() * 0.4, at = (s) => [dir[0] * L * s, L * (up * s - 0.82 * s * s) * 1.7, dir[2] * L * s];
    b.ribbon([at(0), at(0.33), at(0.67), at(1)], { side: [-dir[2], 0, dir[0]], width: 0.5, picture: 'fern', fold: 0.12, normal: (p) => unit([p[0] * 0.5, 1, p[2] * 0.5]), tint: (s) => lerp(0.5, 1.15, s), sway: (p) => 0.05 * Math.hypot(p[0], p[2]) });
  }
  return b.geometry();
}

/** A lump of rock 1 m tall. */
function lump(seed, detail) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, r = random(seed), f = [r() * 6, r() * 6, r() * 6];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.16 * Math.sin(x * 3.1 + f[0]) + 0.13 * Math.sin(y * 4.3 + f[1]) + 0.13 * Math.sin(z * 3.7 + f[2]);
    p.setXYZ(i, x * k * 0.95, y * k * 0.62 + 0.28, z * k * 0.72);
  }
  g.computeVertexNormals();
  return g;
}

function stumps() {
  const b = new Builder(), r = random(9), ring = [];
  for (let s = 0; s <= 10; s++) ring.push(s === 10 ? ring[0] : 0.9 + r() * 0.25);
  b.tube([[0, -0.3, 0], [0, 0.25, 0], [0, 1, 0]], (t) => 0.56 - 0.14 * Math.min(1, t * 2), { picture: 'bark', sides: 10 });
  b.solid(new THREE.CircleGeometry(0.43, 10).rotateX(-Math.PI / 2).translate(0, 1, 0), 'wood');
  for (let k = 0; k < 4; k++) b.solid(lump(40 + k, 1).scale(0.2, 0.22, 0.2).translate(Math.cos(k * 1.7) * 0.5, 0.02, Math.sin(k * 1.7) * 0.5), 'moss');
  return b.geometry();
}

/** A branch 1 m long on the ground, with a few bare twigs. */
function branch(sides, plain) {
  const b = new Builder(), at = (s) => [(s - 0.5), 0.035 + 0.03 * Math.sin(s * 3), 0.06 * Math.sin(s * 5)];
  b.tube([at(0), at(0.3), at(0.65), at(1)], (t) => lerp(0.035, 0.012, t), { picture: 'bark', sides });
  for (const [s, a, l] of plain ? [[0.5, 0.8, 0.22]] : [[0.35, 0.8, 0.3], [0.55, -0.9, 0.26], [0.72, 0.7, 0.2], [0.85, -0.6, 0.14]]) { const p = at(s); b.tube([p, [p[0] + Math.cos(a) * l, p[1] + 0.07, p[2] + Math.sin(a) * l]], (t) => lerp(0.014, 0.005, t), { picture: 'bark', sides: 4 }); }
  return b.geometry();
}

function mushrooms(seg) {
  const b = new Builder();
  for (const [x, z, h] of [[0, 0, 1], [0.55, 0.25, 0.7], [-0.35, 0.5, 0.55]]) {
    b.solid(new THREE.CylinderGeometry(0.12 * h, 0.17 * h, 0.75 * h, seg).translate(x, 0.33 * h, z), 'birchbark');
    b.solid(new THREE.SphereGeometry(0.46 * h, seg + 2, 4, 0, TAU, 0, Math.PI / 2).scale(1, 0.72, 1).translate(x, 0.66 * h, z), 'cap');
  }
  return b.geometry();
}

/** The realistic makes. Trees come in two, near and far; `solid` says that nothing on the plant is a leaf. */
export const REAL = {
  spruce: { near: () => spruce({}), far: () => spruce({ whorls: 8, most: 5, sides: 4, seed: 8 }) },
  pine: { near: () => crowned({ seed: 21, trunk: 0.21, top: 8.8, bark: 'bark', lobes: PINE, cards: 210, size: 1.0, picture: 'needles', lean: 0.12 }), far: () => crowned({ seed: 21, trunk: 0.21, top: 8.8, bark: 'bark', lobes: PINE, cards: 60, size: 1.65, picture: 'needles', lean: 0.12, sides: 4 }) },
  oak: { near: () => crowned({ seed: 12, trunk: 0.23, top: 7.4, bark: 'bark', lobes: OAK, cards: 300, size: 1.35, picture: 'leaves', lean: 0.1 }), far: () => crowned({ seed: 12, trunk: 0.23, top: 7.4, bark: 'bark', lobes: OAK, cards: 80, size: 2.2, picture: 'leaves', lean: 0.1, sides: 4 }) },
  birch: { near: () => crowned({ seed: 17, trunk: 0.15, top: 9.2, bark: 'birchbark', lobes: BIRCH, cards: 230, size: 1.1, picture: 'birch', droop: 0.75, lean: 0.14 }), far: () => crowned({ seed: 17, trunk: 0.15, top: 9.2, bark: 'birchbark', lobes: BIRCH, cards: 66, size: 1.8, picture: 'birch', droop: 0.75, lean: 0.14, sides: 4 }) },
  bush: () => crowned({ seed: 3, trunk: 0.03, top: 0.5, bark: 'bark', lobes: DOME, cards: 100, size: 0.33, picture: 'leaves', tint: [0.98, 1.06, 0.92], sides: 4 }),
  juniper: () => crowned({ seed: 6, trunk: 0.04, top: 0.6, bark: 'bark', lobes: [[0, 0.62, 0, 0.23, 1.6], [0.12, 0.34, 0.06, 0.22, 1.4], [-0.1, 0.36, -0.08, 0.22, 1.4]], cards: 80, size: 0.26, picture: 'needles', tint: [0.95, 1.2, 1.15], droop: -0.8, sides: 4 }),
  sapling: () => spruce({ H: 1, low: 0.08, whorls: 8, trunk: 0.022, spread: 0.36, sides: 4, most: 6, seed: 4 }),
  fern,
  grass: () => tuft('grass', { n: 3, width: 1.5, lean: 0.25, seed: 2 }),
  heather: () => tuft('heather', { n: 4, width: 1.7, lean: 0.3, seed: 5, sway: 0.03 }),
  flower: () => tuft('daisies', { n: 3, width: 1.1, lean: 0.12, seed: 7 }),
  flower2: () => tuft('bluebells', { n: 3, width: 1.1, lean: 0.12, seed: 8 }),
  reed: () => tuft('reed', { n: 4, width: 0.7, lean: 0.12, seed: 9, sway: 0.07 }),
  stone: () => { const b = new Builder(); b.solid(lump(3, 2), 'stone'); return b.geometry(); },
  stump: stumps,
  branch: () => branch(6, false),
  mushroom: () => mushrooms(8),
};

// --- plain -------------------------------------------------------------------------------------------

/** Merge shapes into one, each with a colour of its own. The parts sway by their height, up to `sway`. */
function plain(parts, sway = 0) {
  const pos = [], nor = [], col = [], sw = [];
  for (const [g0, color] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position, n = g.attributes.normal, c = new THREE.Color(color);
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(c.r, c.g, c.b); sw.push(sway * Math.max(0, p.getY(i)) ** 2); }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, list, k] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['aSway', sw, 1]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, k));
  return g;
}
const cone = (r, h, y, n = 7) => new THREE.ConeGeometry(r, h, n).translate(0, y + h / 2, 0);
const ball = (r, x, y, z, flat = 1, d = 1) => new THREE.IcosahedronGeometry(r, d).scale(1, flat, 1).translate(x, y, z);
/** A pointed blade: n of them stand round the middle. */
function plainBlades(n, { w, lean, colors, seed, tall = 1, arch = 0 }) {
  const r = random(seed), out = [];
  for (let i = 0; i < n; i++) {
    const a = (i + r() * 0.6) / n * TAU, h = tall * (0.7 + r() * 0.35), c = Math.cos(a), s = Math.sin(a), o = 0.05 + r() * 0.16, tip = o + lean * (0.6 + r() * 0.8), mid = o + lean * 0.35;
    const P = (k, y, side) => [c * k - s * side, y, s * k + c * side], y1 = h * (0.55 + arch), v = [P(o, -0.03, -w), P(o, -0.03, w), P(mid, y1, -w * 0.8), P(mid, y1, w * 0.8), P(tip, h, 0)];
    const g = new THREE.BufferGeometry(), q = [0, 1, 2, 1, 3, 2, 2, 3, 4].flatMap((k) => v[k]);
    g.setAttribute('position', new THREE.Float32BufferAttribute(q, 3)); g.computeVertexNormals();
    out.push([g, colors[i % colors.length]]);
  }
  return out;
}
const flowers = (petals) => plain([...plainBlades(4, { w: 0.03, lean: 0.25, colors: [0x5f7a2e], seed: 3, tall: 0.55 }), ...[[0, 0, 1], [0.25, 0.12, 0.8], [-0.2, 0.2, 0.88], [0.02, -0.26, 0.75]].flatMap(([x, z, h], i) => [[new THREE.CylinderGeometry(0.012, 0.016, h, 3).translate(x, h / 2, z), 0x5d7430], [new THREE.OctahedronGeometry(0.085, 0).scale(1, 0.45, 1).translate(x, h, z), petals[i % petals.length]]])], 0.12);

export const PLAIN = {
  bush: () => plain([[ball(0.46, 0, 0.5, 0), 0x55742c], [ball(0.34, 0.34, 0.24, 0.12), 0x648535], [ball(0.33, -0.28, 0.22, 0.22), 0x4b6828], [ball(0.30, -0.06, 0.2, -0.34), 0x5d7c30]], 0.03),
  juniper: () => plain([[ball(0.25, 0, 0.5, 0, 1.95), 0x3f5a3c], [ball(0.2, 0.15, 0.22, 0.06, 1.5), 0x47654a], [ball(0.2, -0.12, 0.24, -0.1, 1.5), 0x3a5238]], 0.02),
  sapling: () => plain([[new THREE.CylinderGeometry(0.015, 0.025, 0.4, 5).translate(0, 0.12, 0), 0x4a3524], [cone(0.34, 0.45, 0.10, 6), 0x34552f], [cone(0.26, 0.42, 0.33, 6), 0x3b5f34], [cone(0.17, 0.42, 0.58, 6), 0x436a39]], 0.03),
  fern: () => plain(plainBlades(8, { w: 0.11, lean: 0.95, colors: [0x55782c, 0x618636, 0x4b6b27], seed: 4, tall: 0.75, arch: 0.4 }), 0.08),
  grass: () => plain(plainBlades(9, { w: 0.045, lean: 0.38, colors: [0x7c8c3c, 0x6c8034, 0x929a4a], seed: 6 }), 0.14),
  heather: () => plain([[ball(0.62, 0, 0.25, 0, 0.8), 0x5b5a38], [ball(0.42, 0.28, 0.55, 0.12, 0.8), 0x8b5a78], [ball(0.4, -0.3, 0.5, -0.08, 0.8), 0x9a6687], [ball(0.34, 0, 0.55, 0.32, 0.8), 0x7f5070]], 0.02),
  flower: () => flowers([0xf2eee0, 0xe8bd2c, 0xf2eee0]),
  flower2: () => flowers([0x6f6bc8, 0x8a7ad2, 0xc65f7c]),
  reed: () => plain([...plainBlades(9, { w: 0.02, lean: 0.16, colors: [0x7b8646, 0x8a9150], seed: 8 }), ...[[0.05, 0.03, 0.95], [-0.1, 0.08, 0.85], [0.08, -0.1, 0.78]].flatMap(([x, z, h]) => [[new THREE.CylinderGeometry(0.006, 0.008, h, 3).translate(x, h / 2, z), 0x8a8a4d], [new THREE.CylinderGeometry(0.022, 0.022, 0.13, 5).translate(x, h - 0.05, z), 0x5a3a20]])], 0.07),
  stone: () => plain([[lump(3, 1), 0x8d877d]]),
  stump: () => plain([[new THREE.CylinderGeometry(0.42, 0.55, 1.2, 8).translate(0, 0.4, 0), 0x5b4632], [new THREE.CylinderGeometry(0.4, 0.4, 0.02, 8).translate(0, 1.005, 0), 0xb08d5e]]),
  branch: () => plain([[branch(4, true), 0x5e4a35]]),
  mushroom: () => plain([[0, 0, 1], [0.55, 0.25, 0.7], [-0.35, 0.5, 0.55]].flatMap(([x, z, h]) => [[new THREE.CylinderGeometry(0.12 * h, 0.17 * h, 0.75 * h, 5).translate(x, 0.33 * h, z), 0xd9cfb8], [new THREE.ConeGeometry(0.46 * h, 0.4 * h, 7).translate(x, 0.82 * h, z), 0x8a4f2c]])),
};
