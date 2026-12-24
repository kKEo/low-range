// The shapes of the animals (fauna.js), each one skin over a few bones, so that an animal is a single thing to
// draw however it moves. Made for a shoulder height (or a length, for birds and fish) of 1 and scaled from there.
// Feet at y = 0, +Z forward, +X left, as for everything here. Two makes: a plain one with few faces, and a fine
// one with several times as many. Only geometry in here, so it also runs under Node.

import * as THREE from '../../vendor/three.module.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Collects a skin and its bones. */
class Skin {
  constructor(fine) { this.fine = fine; this.bones = []; this.pos = []; this.col = []; this.uv = []; this.si = []; this.sw = []; this.idx = []; this.seams = []; this.seed = 1; }

  /** A bone that turns about (x, y, z). Returns its number. */
  bone(name, parent, x, y, z) { this.bones.push({ name, parent, at: [x, y, z] }); return this.bones.length - 1; }

  point(p, c, u, v, b) {   // b: a bone, or [bone, bone, share of the second]
    const [i, j, t] = Array.isArray(b) ? b : [b, 0, 0], n = 0.94 + 0.12 * (((this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0) / 4294967296));
    this.pos.push(p[0], p[1], p[2]); this.col.push(c[0] * n, c[1] * n, c[2] * n); this.uv.push(u, v); this.si.push(i, j, 0, 0); this.sw.push(1 - t, t, 0, 0);
    return this.pos.length / 3 - 1;
  }

  /**
   * A closed tube through `rings`: { p: [x, y, z] its middle, w, h: half its width and height, b: bone }.
   * A ring stands square to the way the tube runs, its width along `across`. color(s, up, p): s along the tube 0 .. 1, up from -1 (under) to 1 (top).
   */
  loft(rings, color, { sides = this.fine ? 14 : 7, steps = this.fine ? 3 : 1, across = [1, 0, 0], fur = 5, floor = -Infinity } = {}) {
    const R = [], n = rings.length;
    const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < steps; k++) {
      const t = k / steps, [a, b, c, d] = [rings[Math.max(0, i - 1)], rings[i], rings[i + 1], rings[Math.min(n - 1, i + 2)]];
      R.push({ p: [0, 1, 2].map((x) => cr(a.p[x], b.p[x], c.p[x], d.p[x], t)), w: Math.max(0.001, cr(a.w, b.w, c.w, d.w, t)), h: Math.max(0.001, cr(a.h, b.h, c.h, d.h, t)), b: t === 0 ? b.b : this._between(b.b, c.b, t), s: (i + t) / (n - 1) });
    }
    R.push({ ...rings[n - 1], s: 1 });
    let long = 0, prev = null; const base = [];
    R.forEach((r, i) => {
      const a = R[Math.max(0, i - 1)].p, b = R[Math.min(R.length - 1, i + 1)].p, d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      const x = new THREE.Vector3(...across), y = new THREE.Vector3().crossVectors(d, x).normalize(); x.crossVectors(y, d);
      if (i) long += Math.hypot(r.p[0] - R[i - 1].p[0], r.p[1] - R[i - 1].p[1], r.p[2] - R[i - 1].p[2]);
      const row = [];
      for (let s = 0; s <= sides; s++) {
        const q = s / sides * TAU, c = Math.sin(q) * r.w, e = -Math.cos(q) * r.h;   // the seam runs along the underside
        const p = [r.p[0] + x.x * c + y.x * e, Math.max(floor, r.p[1] + x.y * c + y.y * e), r.p[2] + x.z * c + y.z * e];
        row.push(this.point(p, color(r.s, -Math.cos(q), p), s / sides * fur, long * fur * 0.8, r.b));
      }
      this.seams.push([row[0], row[sides]]); base.push(row);
      if (prev) for (let s = 0; s < sides; s++) this.idx.push(prev[s], prev[s + 1], row[s], prev[s + 1], row[s + 1], row[s]);
      prev = row;
    });
    for (const [row, r, flip] of [[base[0], R[0], true], [base.at(-1), R.at(-1), false]]) {   // close the ends
      const m = this.point(r.p, color(r.s, 0, r.p), 0, 0, r.b);
      for (let s = 0; s < sides; s++) if (flip) this.idx.push(row[s + 1], row[s], m); else this.idx.push(row[s], row[s + 1], m);
    }
  }

  _between(a, b, t) {
    const A = Array.isArray(a) ? a : [a, a, 0], B = Array.isArray(b) ? b : [b, b, 0], w = new Map();
    for (const [k, v] of [[A[0], (1 - A[2]) * (1 - t)], [A[1], A[2] * (1 - t)], [B[0], (1 - B[2]) * t], [B[1], B[2] * t]]) w.set(k, (w.get(k) || 0) + v);
    const [p, q] = [...w].sort((x, y) => y[1] - x[1]);
    return q && q[1] > 0 ? [p[0], q[0], q[1] / (p[1] + q[1])] : p[0];
  }

  /** A ball, for eyes and noses. */
  ball(p, r, color, b, squash = [1, 1, 1]) {
    const g = new THREE.SphereGeometry(r, this.fine ? 8 : 5, this.fine ? 6 : 4), a = g.attributes.position, base = this.pos.length / 3;
    for (let i = 0; i < a.count; i++) this.point([p[0] + a.getX(i) * squash[0], p[1] + a.getY(i) * squash[1], p[2] + a.getZ(i) * squash[2]], color, 0, 0, b);
    for (const k of g.index.array) this.idx.push(base + k);
  }

  /** A thin sheet, seen from both sides: rows of points, each row the same length. color(i, j) by row and place. */
  sheet(rows, color, bone) {
    const at = rows.map((row, i) => row.map((p, j) => this.point(p, color(i / (rows.length - 1 || 1), j / (row.length - 1), p), j / row.length, i, typeof bone === 'function' ? bone(i, j) : bone)));
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < rows[0].length - 1; j++) this.idx.push(at[i][j], at[i][j + 1], at[i + 1][j], at[i][j + 1], at[i + 1][j + 1], at[i + 1][j]);
  }

  done() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx); g.computeVertexNormals();
    const n = g.attributes.normal;
    for (const [a, b] of this.seams) { const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); }
    return { geometry: g, bones: this.bones };
  }
}

// --- on four legs ---------------------------------------------------------------------------------------

/**
 * o: long      length of the trunk
 *    back      height of the back over the hips, the middle and the shoulders
 *    belly     height of the underside at the loin and the chest
 *    wide      half the width at the hips, the loin and the chest
 *    neck      [length, angle above level, thickness at the chest, behind the head]
 *    head      [length of the skull, of the muzzle, height of the skull, of the nose, angle below level]
 *    leg       [thickness, how far apart, bend of the hind leg, length of the foot]
 *    ear       [length, width, how upright 0 .. 1, how far apart]
 *    tail      [length, thickness, angle below level, thickness at its middle]
 *    coat      the colours: (part, s, up, p) => [r, g, b]
 *    more      (skin, places) adds horns, tusks and the like
 */
function fourLegs(fine, o) {
  const k = new Skin(fine), L = o.long, zh = -L / 2, zs = L / 2, [bh, bm, bs] = o.back, [gl, gc] = o.belly, [wh, wl, wc] = o.wide;
  const midY = (a, b) => (a + b) / 2, half = (a, b) => (a - b) / 2;
  const hip = k.bone('hip', -1, 0, bh * 0.82, zh + L * 0.18), chest = k.bone('chest', hip, 0, midY(bm, gl), zh + L * 0.5);
  const [nl, na, n0, n1] = o.neck, nx = zs - L * 0.05, ny = midY(bs, gc) + half(bs, gc) * 0.45, ez = nx + Math.cos(na) * nl, ey = ny + Math.sin(na) * nl;
  const neck = k.bone('neck', chest, 0, ny, nx - n0 * 0.3), head = k.bone('head', neck, 0, ey, ez);
  const [sl, ml, sh, mh, ha] = o.head, hx = (d, up = 0) => [0, ey - Math.sin(ha) * d + Math.cos(ha) * up, ez + Math.cos(ha) * d + Math.sin(ha) * up];
  const sw = sh * (o.broad || 0.92), mw = mh * (o.snout || 0.95), join = [chest, neck, 0.5];
  const body = [
    { p: [0, midY(bh, gl) + half(bh, gl) * 0.35, zh - L * 0.02], w: wh * 0.25, h: half(bh, gl) * 0.3, b: hip },
    { p: [0, midY(bh, gl) + half(bh, gl) * 0.12, zh + L * 0.035], w: wh * 0.82, h: half(bh, gl) * 0.80, b: hip },
    { p: [0, midY(bh, gl), zh + L * 0.18], w: wh, h: half(bh, gl), b: hip },
    { p: [0, midY(bm, gl), zh + L * 0.42], w: wl, h: half(bm, gl), b: [hip, chest, 0.45] },
    { p: [0, midY(bs, gc), zh + L * 0.70], w: wc, h: half(bs, gc), b: chest },
    { p: [0, midY(bs, gc) + half(bs, gc) * 0.08, zh + L * 0.88], w: wc * 0.86, h: half(bs, gc) * 0.94, b: chest },
    { p: [0, lerp(ny, ey, 0.12), lerp(nx, ez, 0.12)], w: lerp(wc * 0.75, n0, 0.6), h: lerp(half(bs, gc), n0, 0.75), b: join },
    { p: [0, lerp(ny, ey, 0.5), lerp(nx, ez, 0.5)], w: lerp(n0, n1, 0.55) * 0.9, h: lerp(n0, n1, 0.6), b: neck },
    { p: [0, lerp(ny, ey, 0.86), lerp(nx, ez, 0.86)], w: n1 * 0.92, h: n1, b: [neck, head, 0.4] },
    { p: hx(sl * 0.35, sh * 0.12), w: sw * 0.98, h: sh, b: head },
    { p: hx(sl * 0.75, sh * 0.10), w: sw * 0.88, h: sh * 0.88, b: head },
    { p: hx(sl + ml * 0.12, -sh * 0.10), w: lerp(sw, mw, 0.62), h: lerp(sh, mh, 0.6), b: head },
    { p: hx(sl + ml * 0.6, -sh * 0.20), w: mw, h: mh, b: head },
    { p: hx(sl + ml * 0.96, -sh * 0.22), w: mw * 0.78, h: mh * 0.8, b: head },
    { p: hx(sl + ml, -sh * 0.20), w: mw * 0.4, h: mh * 0.45, b: head },
  ];
  const zone = (s) => { const i = s * (body.length - 1); return i < 6 ? 'trunk' : i < 8.6 ? 'neck' : i < 11 ? 'skull' : 'muzzle'; };
  k.loft(body, (s, up, p) => o.coat(zone(s), s, up, p));
  k.ball(hx(sl + ml * 1.0, -sh * 0.14), mh * 0.42, rgb(o.nose ?? 0x1a1614), head, [1.1, 0.8, 0.7]);
  for (const side of [1, -1]) {
    const e = hx(sl * 0.78, sh * 0.36); k.ball([side * sw * 0.80, e[1], e[2]], sh * (o.eye || 0.17), [0.012, 0.010, 0.008], head);
    // Ears: flat cones, open to the front.
    const [el, ew, eu, ea] = o.ear, f = hx(sl * 0.22, sh * 0.72), out = ea * side, tip = [side * sw * 0.55 + out * el * 0.8, f[1] + el * lerp(0.35, 1, eu), f[2] - el * lerp(0.75, 0.15, eu)], base = [side * sw * 0.55, f[1], f[2]];
    const at = (t, w, d) => ({ p: [0, 1, 2].map((x) => lerp(base[x], tip[x], t)), w, h: d, b: head });
    k.loft([at(-0.08, ew * 0.5, ew * 0.3), at(0.35, ew * 0.95, ew * 0.26), at(0.72, ew * 0.7, ew * 0.18), at(1, ew * 0.08, ew * 0.05)], (s, up, p) => o.coat('ear', s, up, p), { sides: fine ? 8 : 5, steps: fine ? 2 : 1 });
  }
  const [lt, apart, bend, foot] = o.leg;
  for (const [name, front, side] of [['fl', 1, 1], ['fr', 1, -1], ['bl', 0, 1], ['br', 0, -1]]) {
    const x = side * apart * (front ? wc : wh), z = front ? zs - L * 0.17 : zh + L * 0.16, top = front ? midY(bs, gc) + half(bs, gc) * 0.05 : midY(bh, gl) + half(bh, gl) * 0.1, g = front ? gc : gl;
    const J = front ? [[z, top], [z - 0.05, g * 0.98], [z + 0.01, g * 0.50], [z, 0.085]] : [[z, top], [z + 0.04 + bend * 0.10, g * 0.98], [z - 0.09 * bend - 0.02, g * 0.56], [z + 0.005, 0.085]];
    const b0 = k.bone(name + '0', front ? chest : hip, x, J[0][1], J[0][0]), b1 = k.bone(name + '1', b0, x, J[1][1], J[1][0]), b2 = k.bone(name + '2', b1, x, J[2][1], J[2][0]);
    const meat = front ? 1 : 1.25, ring = (z0, y, w, h, b, dx = 0) => ({ p: [x + side * dx, y, z0], w, h, b });
    k.loft([
      ring(J[0][0], J[0][1] + lt * 0.5, lt * 0.6, lt * 1.5 * meat, b0, -lt * 0.9),
      ring(lerp(J[0][0], J[1][0], 0.6), lerp(J[0][1], J[1][1], 0.6), lt * 1.1, lt * 1.8 * meat, b0, -lt * 0.25),
      ring(J[1][0], J[1][1], lt * 0.95, lt * 1.35 * meat, [b0, b1, 0.5]),
      ring(lerp(J[1][0], J[2][0], 0.55), lerp(J[1][1], J[2][1], 0.55), lt * 0.72, lt * 0.88, b1),
      ring(J[2][0], J[2][1], lt * 0.66, lt * 0.78, [b1, b2, 0.5]),
      ring(lerp(J[2][0], J[3][0], 0.5), lerp(J[2][1], J[3][1], 0.5), lt * 0.5, lt * 0.56, b2),
      ring(J[3][0], J[3][1], lt * 0.56, lt * 0.62, b2),
      ring(J[3][0] + foot * 0.35, 0.04, lt * (o.paw || 0.7), lt * 0.55 + foot * 0.42, b2),
      ring(J[3][0] + foot * 0.45, 0.0, lt * (o.paw || 0.7), lt * 0.55 + foot * 0.45, b2),
    ], (s, up, p) => o.coat('leg', s, up, p), { sides: fine ? 9 : 5, steps: fine ? 2 : 1, floor: 0 });
  }
  const [tl, tt, ta, tm] = o.tail, tb = k.bone('tail', hip, 0, bh - 0.05, zh + 0.02), tp = (s, sag = 0) => [0, bh - 0.06 - Math.sin(ta) * tl * s - sag, zh + 0.03 - Math.cos(ta) * tl * s];
  k.loft([{ p: tp(0), w: tt * 0.7, h: tt * 0.7, b: tb }, { p: tp(0.35), w: tm * 0.85, h: tm * 0.85, b: tb }, { p: tp(0.72), w: tm, h: tm, b: tb }, { p: tp(1), w: tm * 0.15, h: tm * 0.15, b: tb }], (s, up, p) => o.coat('tail', s, up, p), { sides: fine ? 9 : 5 });
  if (o.more) o.more(k, { head, chest, hip, hx, sl, ml, sh, sw, mh, mw, bs, bm, zs, zh, L });
  const made = k.done();
  // How far to bend the neck down for the nose to reach the ground, the head turning level with it.
  const nose = hx(sl + ml, -sh * 0.2), nz = nx - n0 * 0.3;
  let best = 9, feed = 0;
  for (let t = 0; t < 2.3; t += 0.02) {
    const h = -t * 0.35, y1 = nose[1] - ey, z1 = nose[2] - ez, y2 = y1 * Math.cos(h) - z1 * Math.sin(h) + ey - ny, z2 = y1 * Math.sin(h) + z1 * Math.cos(h) + ez - nz, y = ny + y2 * Math.cos(t) - z2 * Math.sin(t);
    if (Math.abs(y - 0.05) < best) { best = Math.abs(y - 0.05); feed = t; }
  }
  return { ...made, feed, short: best > 0.06 ? best : 0, legs: true };
}

const COAT = {
  bear: { back: rgb(0x523622), side: rgb(0x60422c), low: rgb(0x3f2a1c), face: rgb(0x86654a) },
  wolf: { back: rgb(0x5a534b), side: rgb(0x978c7b), low: rgb(0xc9bda9), legs: rgb(0xa08f78), dark: rgb(0x2c2925) },
  fox: { back: rgb(0x9c4a20), side: rgb(0xb4602c), low: rgb(0xe9e0d2), black: rgb(0x1e1815) },
  boar: { back: rgb(0x4a3d32), side: rgb(0x685645), low: rgb(0x43372c), face: rgb(0x7d6a56) },
  roe: { back: rgb(0x80502c), side: rgb(0x9a683e), low: rgb(0xc9a67c), white: rgb(0xeee6d6), dark: rgb(0x33241a) },
  rabbit: { back: rgb(0x6f5c46), side: rgb(0x8c765b), low: rgb(0xd6cbb8), white: rgb(0xf0ece2), dark: rgb(0x3a2e24) },
  chamois: { back: rgb(0x5a3f2b), side: rgb(0x8f6a45), low: rgb(0xb39470), dark: rgb(0x2a1d15), white: rgb(0xe8dcc6) },
};
/** Back, flank and belly, one into the other. */
const shaded = (c, up) => (up > 0.1 ? mix(c.side, c.back, smooth(0.1, 0.85, up)) : mix(c.side, c.low, smooth(0.15, 0.85, -up)));

const FOUR = {
  bear: { long: 1.55, back: [0.98, 0.98, 1.05], belly: [0.42, 0.40], wide: [0.30, 0.32, 0.30], neck: [0.30, 0.12, 0.30, 0.21], head: [0.26, 0.22, 0.185, 0.085, 0.22], broad: 1.05, eye: 0.085, leg: [0.125, 0.62, 0.25, 0.15], paw: 0.85, ear: [0.10, 0.06, 0.9, 0.5], tail: [0.10, 0.06, 0.9, 0.05],
    coat: (part, s, up, p) => { const c = COAT.bear; return part === 'muzzle' ? mix(c.face, c.side, 0.2) : part === 'leg' ? mix(c.low, c.side, smooth(0.1, 0.7, p[1])) : shaded(c, up); },
    more(k, q) { k.loft([{ p: [0, q.bs - 0.16, q.zs - 0.62], w: 0.10, h: 0.03, b: q.chest }, { p: [0, q.bs - 0.07, q.zs - 0.34], w: 0.17, h: 0.09, b: q.chest }, { p: [0, q.bs - 0.16, q.zs - 0.08], w: 0.10, h: 0.03, b: q.chest }], () => COAT.bear.side); } },   // the hump over its shoulders
  wolf: { long: 1.28, back: [0.94, 0.93, 0.98], belly: [0.56, 0.45], wide: [0.13, 0.12, 0.155], neck: [0.25, 0.42, 0.23, 0.165], head: [0.22, 0.20, 0.135, 0.062, 0.12], broad: 1.05, eye: 0.11, leg: [0.062, 0.62, 0.9, 0.09], paw: 0.95, ear: [0.13, 0.05, 1, 0.25], tail: [0.52, 0.04, 1.15, 0.07],
    coat(part, s, up, p) { const c = COAT.wolf; if (part === 'leg') return mix(c.legs, c.side, smooth(0.35, 0.7, p[1])); if (part === 'tail') return mix(c.side, c.dark, smooth(0.6, 1, s)); if (part === 'ear') return mix(c.side, c.dark, 0.4); if (part === 'muzzle') return up > 0.35 ? mix(c.side, c.back, 0.4) : c.low; return shaded(c, part === 'skull' ? up * 0.8 : up); } },
  fox: { long: 1.45, back: [0.92, 0.91, 0.95], belly: [0.56, 0.48], wide: [0.13, 0.12, 0.14], neck: [0.24, 0.5, 0.20, 0.15], head: [0.22, 0.24, 0.145, 0.048, 0.15], broad: 1.12, eye: 0.12, leg: [0.052, 0.62, 0.8, 0.09], paw: 0.95, ear: [0.21, 0.075, 1, 0.3], tail: [0.98, 0.05, 0.55, 0.125],
    coat(part, s, up, p) { const c = COAT.fox; if (part === 'leg') return mix(c.black, c.side, smooth(0.30, 0.48, p[1])); if (part === 'tail') return s > 0.8 ? c.low : mix(c.side, c.back, 0.3); if (part === 'ear') return s > 0.55 ? c.black : c.back; if (part === 'muzzle') return up > 0.2 ? c.side : c.low; if (part === 'neck' && up < -0.1) return c.low; return shaded(c, up); } },
  boar: { long: 1.42, back: [0.88, 0.98, 1.03], belly: [0.42, 0.38], wide: [0.20, 0.215, 0.215], neck: [0.26, 0.02, 0.29, 0.22], head: [0.26, 0.34, 0.19, 0.062, 0.38], broad: 0.75, eye: 0.075, snout: 1.05, nose: 0x5b463c, leg: [0.066, 0.6, 0.5, 0.05], paw: 0.75, ear: [0.15, 0.07, 0.75, 0.35], tail: [0.25, 0.02, 1.35, 0.022],
    coat(part, s, up, p) { const c = COAT.boar; if (part === 'leg') return mix(rgb(0x1d1814), c.low, smooth(0.2, 0.6, p[1])); if (part === 'muzzle') return mix(c.face, c.side, 0.3); return shaded(c, up); },
    more(k, q) {
      for (const s of [1, -1]) { const a = q.hx(q.sl + q.ml * 0.62, -q.sh * 0.42), b = q.hx(q.sl + q.ml * 0.72, -q.sh * 0.02); k.loft([{ p: [s * q.mw * 0.95, a[1], a[2]], w: 0.014, h: 0.014, b: q.head }, { p: [s * q.mw * 1.35, (a[1] + b[1]) / 2, a[2] + 0.02], w: 0.011, h: 0.011, b: q.head }, { p: [s * q.mw * 1.3, b[1] + 0.02, b[2] - 0.02], w: 0.003, h: 0.003, b: q.head }], () => [0.8, 0.76, 0.64], { sides: 5, steps: 1 }); }
      const mane = []; for (let i = 0; i <= 8; i++) { const t = i / 8, z = lerp(q.zh + q.L * 0.35, q.zs + 0.05, t), y = lerp(0.91, q.bs - 0.04, t); mane.push([[0, y - 0.04, z], [0, y + 0.075 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.85)) + (i & 1 ? 0.015 : 0), z - 0.03]]); }
      k.sheet(mane, () => [0.02, 0.016, 0.012], q.chest);
    } },
  roe: { long: 1.12, back: [1.03, 0.97, 0.98], belly: [0.62, 0.56], wide: [0.13, 0.125, 0.135], neck: [0.46, 1.02, 0.16, 0.078], head: [0.17, 0.18, 0.090, 0.043, 0.42], broad: 0.85, eye: 0.17, leg: [0.044, 0.66, 0.85, 0.035], paw: 0.65, ear: [0.21, 0.055, 0.75, 0.6], tail: [0.05, 0.03, 1.2, 0.03], variants: 2,
    coat(part, s, up, p) { const c = COAT.roe; if (part === 'trunk' && s < 0.10 && p[2] < -0.53 && up < 0.65) return c.white; if (part === 'leg') return p[1] < 0.05 ? c.dark : mix(c.side, c.low, 0.25); if (part === 'tail') return c.white; if (part === 'muzzle') return s > 0.93 ? (up < -0.2 ? c.white : c.dark) : c.side; if (part === 'neck' && up < -0.6) return c.low; return shaded(c, up); },
    more(k, q, v) {
      if (v !== 1) return;   // the buck's antlers: a beam with two tines
      for (const s of [1, -1]) {
        const f = q.hx(q.sl * 0.42, q.sh * 0.85), P = (x, y, z) => [s * (q.sw * 0.42 + x), f[1] + y, f[2] + z], r = (p, w) => ({ p, w, h: w, b: q.head }), horn = () => [0.16, 0.105, 0.06], opt = { sides: 5, steps: k.fine ? 2 : 1 };
        k.loft([r(P(0, -0.03, 0), 0.020), r(P(0.02, 0.09, -0.015), 0.017), r(P(0.045, 0.2, -0.03), 0.013), r(P(0.05, 0.30, 0.0), 0.004)], horn, opt);
        k.loft([r(P(0.025, 0.11, -0.015), 0.012), r(P(0.035, 0.18, 0.055), 0.003)], horn, opt); k.loft([r(P(0.045, 0.2, -0.03), 0.011), r(P(0.065, 0.26, -0.095), 0.003)], horn, opt);
      }
    } },
  rabbit: { long: 1.3, back: [1.12, 1.18, 0.98], belly: [0.28, 0.30], wide: [0.34, 0.33, 0.25], neck: [0.20, 0.8, 0.27, 0.2], head: [0.30, 0.24, 0.23, 0.125, 0.30], broad: 0.88, eye: 0.23, leg: [0.105, 0.62, 1.3, 0.24], paw: 0.75, ear: [0.70, 0.13, 1, 0.2], tail: [0.22, 0.12, -0.2, 0.15], hops: true,
    coat(part, s, up, p) { const c = COAT.rabbit; if (part === 'tail') return up < 0.2 ? c.white : mix(c.side, c.white, 0.4); if (part === 'ear') return s > 0.86 ? c.dark : mix(c.side, c.back, 0.3); if (part === 'leg') return mix(c.low, c.side, smooth(0.05, 0.4, p[1])); if (part === 'muzzle') return up < -0.1 ? c.low : c.side; return shaded(c, up); } },
  chamois: { long: 1.22, back: [1.0, 0.97, 1.0], belly: [0.52, 0.48], wide: [0.16, 0.16, 0.165], neck: [0.36, 0.9, 0.19, 0.10], head: [0.17, 0.18, 0.095, 0.048, 0.5], broad: 0.88, eye: 0.15, leg: [0.056, 0.62, 0.8, 0.045], paw: 0.75, ear: [0.15, 0.04, 0.8, 0.45], tail: [0.10, 0.03, 1.1, 0.03],
    coat(part, s, up, p) { const c = COAT.chamois; if (part === 'leg') return mix(c.dark, c.side, smooth(0.35, 0.62, p[1])); if (part === 'tail') return c.dark; if (part === 'skull' || part === 'muzzle') return Math.abs(p[0]) > 0.045 && up > -0.5 && up < 0.62 ? c.dark : c.white; return shaded(c, up); },
    more(k, q) { for (const s of [1, -1]) { const f = q.hx(q.sl * 0.55, q.sh * 0.85), r = (x, y, z, w) => ({ p: [s * (0.03 + x), f[1] + y, f[2] + z], w, h: w, b: q.head }); k.loft([r(0, -0.02, 0, 0.018), r(0.012, 0.13, 0.005, 0.014), r(0.02, 0.21, -0.02, 0.011), r(0.022, 0.20, -0.075, 0.007), r(0.022, 0.155, -0.085, 0.002)], () => [0.018, 0.015, 0.013], { sides: 6, steps: k.fine ? 2 : 1 }); } } },
};

// --- with wings -------------------------------------------------------------------------------------------

/**
 * o: tilt      how upright it stands, radians
 *    legs      how long its legs are (0: it floats)
 *    body      [length without tail and neck, half width, half height]
 *    neck      points from the shoulders to the head: [z, y], before the tilt
 *    head      radius; beak: [length, thickness, colour]
 *    span      from wing tip to wing tip; chord: how wide a wing is; fingers: feathers standing off at its tip
 *    tail      [length, half its width at the end]
 *    paint     the colours: (part, s, up) => [r, g, b]
 */
function winged(fine, o) {
  const k = new Skin(fine), [bl, bw, bh] = o.body, y0 = o.legs ? o.legs + bh * 0.75 : bh * 0.45, ct = Math.cos(o.tilt), st = Math.sin(o.tilt);
  const T = (x, y, z) => [x, y0 + y * ct + z * st, z * ct - y * st];   // the body's own axes to the animal's
  const root = k.bone('body', -1, 0, y0, 0), n0 = T(0, 0, bl * 0.32), neck = k.bone('neck', root, ...n0), hp = o.neck.at(-1), h0 = T(0, hp[1], hp[0]), head = k.bone('head', neck, ...h0), tb = k.bone('tail', root, ...T(0, 0, -bl * 0.45));
  const N = o.neck, thick = o.nape || o.head * 0.8, rings = [
    { p: T(0, bh * 0.2, -bl * 0.55), w: bw * 0.2, h: bh * 0.2, b: root }, { p: T(0, bh * 0.05, -bl * 0.36), w: bw * 0.68, h: bh * 0.66, b: root }, { p: T(0, 0, -bl * 0.08), w: bw, h: bh, b: root }, { p: T(0, 0, bl * 0.2), w: bw * 0.92, h: bh * 0.95, b: root },
    { p: T(0, N[0][1], N[0][0]), w: lerp(bw * 0.6, thick, 0.4), h: lerp(bh * 0.65, thick, 0.4), b: [root, neck, 0.5] },
    ...N.slice(1, -1).map((q) => ({ p: T(0, q[1], q[0]), w: thick, h: thick, b: neck })),
    { p: T(0, hp[1], hp[0]), w: o.head * 0.95, h: o.head, b: [neck, head, 0.7] },
  ], zone = (s) => { const i = s * (rings.length - 1); return i < 3.6 ? 'body' : 'neck'; };
  k.loft(rings, (s, up) => o.paint(zone(s), s, up), { sides: fine ? 12 : 7, fur: 3 });
  // The head looks level however the body is tilted.
  const H = (x, y, z) => [h0[0] + x, h0[1] + y, h0[2] + z], R = o.head, [kl, kt, kc] = o.beak;
  k.loft([{ p: H(0, 0, -R * 0.95), w: R * 0.35, h: R * 0.4, b: head }, { p: H(0, 0.02 * R, -R * 0.45), w: R * 0.85, h: R * 0.88, b: head }, { p: H(0, 0.05 * R, R * 0.2), w: R * 0.88, h: R * 0.92, b: head }, { p: H(0, -0.05 * R, R * 0.85), w: R * 0.45, h: R * 0.5, b: head }, { p: H(0, -0.08 * R, R * 1.05), w: R * 0.25, h: R * 0.28, b: head }], (s, up) => o.paint('head', s, up), { sides: fine ? 10 : 6 });
  const beak = rgb(kc), hook = o.hook || 0;
  k.loft([{ p: H(0, -0.08 * R, R * 0.8), w: kt * (o.flatBeak ? 1.7 : 1), h: kt, b: head }, { p: H(0, -0.1 * R - hook * 0.2 * kl, R * 0.9 + kl * 0.6), w: kt * (o.flatBeak ? 1.8 : 0.6), h: kt * (o.flatBeak ? 0.4 : 0.6), b: head }, { p: H(0, -0.14 * R - hook * kl, R * 0.9 + kl), w: kt * (o.flatBeak ? 1.2 : 0.1), h: kt * 0.15, b: head }], () => beak, { sides: 6, steps: 1 });
  for (const s of [1, -1]) k.ball(H(s * R * 0.72, R * 0.22, R * 0.42), R * 0.17, o.eye ? rgb(o.eye) : [0.01, 0.01, 0.01], head);
  const [tl, tw] = o.tail, seg = fine ? 5 : 3, fan = [];
  for (let i = 0; i <= 1; i++) { const row = []; for (let j = 0; j <= seg; j++) { const u = j / seg * 2 - 1; row.push(T(u * lerp(bw * 0.35, tw, i), bh * 0.18 - i * 0.02 * tl, -bl * 0.45 - i * tl * (1 - 0.12 * u * u))); } fan.push(row); }
  k.sheet(fan, (s) => o.paint('tail', s, 0), tb);
  // Wings, spread level to each side; folded they are shrunk away, and the folded ones along the body show instead.
  const half = o.span / 2, inner = half * 0.46, c = o.chord, zw = bl * 0.24;
  for (const [name, s] of [['l', 1], ['r', -1]]) {
    const a = k.bone('wing' + name, root, ...T(s * bw * 0.6, bh * 0.45, zw - c * 0.35)), b = k.bone('hand' + name, a, ...add3(T(s * bw * 0.6, bh * 0.45, zw - c * 0.35), [s * inner, 0, 0]));
    const cols = fine ? 9 : 5, rows = fine ? 5 : 3, from = T(s * bw * 0.6, bh * 0.45, zw - c * 0.35), grid = [];
    for (let i = 0; i < rows; i++) {
      const v = i / (rows - 1), row = [];   // v: from the leading edge back
      for (let j = 0; j < cols; j++) { const u = j / (cols - 1), wide = c * (u < 0.46 ? 1 : lerp(1, o.fingers ? 0.72 : 0.28, (u - 0.46) / 0.54)), lead = c * 0.38 + (u < 0.46 ? 0.10 * c * u / 0.46 : lerp(0.10, o.fingers ? -0.05 : -0.42, (u - 0.46) / 0.54) * c); row.push([from[0] + s * half * (o.fingers ? 0.86 : 1) * u, from[1] + c * 0.10 * Math.sin(Math.PI * Math.min(1, v * 1.2)), from[2] + lead - wide * v]); }
      grid.push(row);
    }
    k.sheet(grid, (v, u) => o.paint('wing', u, v), (_i, j) => { const u = j / (cols - 1); return u < 0.4 ? a : u > 0.52 ? b : [a, b, (u - 0.4) / 0.12]; });
    if (o.fingers) for (let f = 0; f < 5; f++) { const v = f / 4, z = from[2] + c * 0.33 - c * 0.72 * v, x = from[0] + s * half * 0.84, L = half * (0.24 - 0.05 * Math.abs(v - 0.25)), w = c * 0.075; k.sheet([[[x, from[1], z + w], [x + s * L, from[1], z + w * 0.4 - v * L * 0.5]], [[x, from[1], z - w], [x + s * L * 0.96, from[1], z - w * 0.5 - v * L * 0.5]]], (_v, u) => o.paint('wing', 0.9 + 0.1 * u, 0.3), b); }
    const fold = k.bone('fold' + name, root, ...T(s * bw * 0.8, bh * 0.3, 0)), F = (z, y, w, h) => ({ p: T(s * bw * (0.86 - 0.35 * Math.max(0, -z / bl - 0.2)), bh * y, z), w, h, b: fold });
    k.loft([F(bl * 0.3, 0.2, bw * 0.10, bh * 0.2), F(bl * 0.1, 0.12, bw * 0.24, bh * 0.62), F(-bl * 0.25, 0.12, bw * 0.2, bh * 0.48), F(-bl * 0.55 - tl * 0.35, 0.18, bw * 0.05, bh * 0.1)], (q, up) => o.paint('wing', 0.2 + q * 0.75, 0.45 - up * 0.4), { sides: fine ? 9 : 5, steps: fine ? 2 : 1 });
  }
  if (o.legs) for (const [name, s] of [['legl', 1], ['legr', -1]]) {
    const x = s * bw * 0.45, y = y0 - bh * 0.5, b = k.bone(name, root, x, y, 0), c0 = rgb(o.shank), r = o.legs * 0.014 + 0.007, ring = (yy, z, w) => ({ p: [x, yy, z], w, h: w, b });
    k.loft([ring(y, 0, r * 2.6), ring(lerp(y, 0, 0.35), -0.015, r * 1.2), ring(y * 0.45, -o.legs * 0.06, r * 1.25), ring(0.012, 0, r)], () => c0, { sides: 5, steps: 1 });
    for (const q of [-0.5, 0, 0.5, Math.PI]) k.loft([{ p: [x, 0.01, 0], w: r * 0.9, h: r * 0.9, b }, { p: [x + Math.sin(q) * o.legs * 0.32, 0.004, Math.cos(q) * o.legs * 0.32], w: r * 0.5, h: r * 0.5, b }], () => c0, { sides: 4, steps: 1 });
  }
  return { ...k.done(), wings: true, legs: false, neckFeed: o.feed ?? 1 };
}
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const C = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, rgb(v)]));
const PLUME = {
  duck: C({ grey: 0x9a958a, breast: 0x5b3220, green: 0x16482f, white: 0xe9e6da, black: 0x1c1a18, brown: 0x8a6d4a, dark: 0x5d4730, blue: 0x3b56a0 }),
  heron: C({ grey: 0x8b949c, light: 0xd9dcda, dark: 0x2c3036 }), crow: C({ grey: 0x8f8c86, black: 0x17171a }),
  finch: C({ blue: 0x5f7486, rust: 0xa65a3c, brown: 0x6d4a34, white: 0xe6e2d6, dark: 0x2a2624, green: 0x7d8440, yellow: 0xc6a83a }),
  buzzard: C({ back: 0x4a3524, mid: 0x6e5238, light: 0xc9b594, dark: 0x2a1f17 }),
};
const WINGED = {
  duck: { tilt: 0.05, legs: 0, body: [0.56, 0.14, 0.13], neck: [[0.20, 0.07], [0.25, 0.16], [0.28, 0.23]], nape: 0.045, head: 0.066, beak: [0.09, 0.022, 0xc2a02c], flatBeak: true, span: 1.5, chord: 0.24, tail: [0.12, 0.07], feed: 0.9, variants: 2,
    paint(part, s, up, v) { const c = PLUME.duck; if (v === 1) { if (part === 'wing') return s > 0.42 && s < 0.6 && up > 0.6 ? c.blue : mix(c.brown, c.dark, 0.4 + 0.3 * up); return part === 'head' && up > 0.4 ? c.dark : mix(c.brown, c.dark, 0.2 + 0.3 * Math.max(0, up)); }
      if (part === 'head') return c.green; if (part === 'neck') return s > 0.82 ? c.green : s > 0.74 ? c.white : c.breast; if (part === 'tail') return c.white; if (part === 'wing') return s > 0.42 && s < 0.6 && up > 0.6 ? c.blue : mix(c.grey, c.dark, 0.35); return s < 0.12 ? c.black : s > 0.46 ? c.breast : c.grey; } },
  heron: { tilt: 0.5, legs: 0.46, shank: 0x8a7d4c, body: [0.40, 0.085, 0.095], neck: [[0.17, 0.0], [0.27, 0.0], [0.30, 0.09], [0.26, 0.18], [0.30, 0.28]], nape: 0.028, head: 0.038, beak: [0.15, 0.015, 0xc9a13c], span: 1.85, chord: 0.36, fingers: true, tail: [0.12, 0.06], feed: 1.7,
    paint(part, s, up) { const c = PLUME.heron; if (part === 'wing') return s > 0.6 || up > 0.75 ? c.dark : c.grey; if (part === 'head') return up > 0.45 ? c.dark : c.light; if (part === 'neck') return up < -0.75 ? c.dark : c.light; if (part === 'tail') return c.grey; return up > -0.2 ? c.grey : c.light; } },
  crow: { tilt: 0.28, legs: 0.13, shank: 0x1c1c1e, body: [0.50, 0.105, 0.105], neck: [[0.21, 0.05], [0.27, 0.09]], nape: 0.07, head: 0.072, beak: [0.11, 0.024, 0x1b1b1d], span: 1.95, chord: 0.36, fingers: true, tail: [0.34, 0.09], feed: 1.2,
    paint(part, s) { const c = PLUME.crow; return part === 'body' ? (s < 0.08 ? c.black : c.grey) : part === 'neck' ? (s > 0.86 ? c.black : c.grey) : c.black; } },
  finch: { tilt: 0.42, legs: 0.10, shank: 0x6b4a3c, body: [0.52, 0.135, 0.14], neck: [[0.20, 0.07], [0.27, 0.11]], nape: 0.10, head: 0.105, beak: [0.08, 0.034, 0x8a8a92], span: 1.55, chord: 0.36, tail: [0.38, 0.09], feed: 1.1, variants: 2,
    paint(part, s, up, v) { const c = PLUME.finch; if (part === 'wing') return s > 0.3 && s < 0.46 ? (v ? c.yellow : c.white) : c.dark; if (part === 'tail') return c.dark; const top = v ? c.green : part === 'body' ? c.brown : c.blue, low = v ? c.yellow : c.rust; return up > 0.15 ? top : low; } },
  buzzard: { tilt: 0.1, legs: 0.12, shank: 0xb0952e, body: [0.50, 0.105, 0.10], neck: [[0.20, 0.03], [0.26, 0.05]], nape: 0.07, head: 0.068, beak: [0.05, 0.022, 0x2a2622], hook: 0.4, span: 2.35, chord: 0.46, fingers: true, tail: [0.32, 0.2], feed: 1,
    paint(part, s, up) { const c = PLUME.buzzard; if (part === 'wing') return s > 0.88 ? c.dark : up > 0.72 ? mix(c.light, c.dark, 0.35) : up < 0.35 ? c.back : mix(c.mid, c.light, 0.45); if (part === 'tail') return s > 0.8 ? c.dark : mix(c.mid, c.light, 0.5); return up > 0 ? c.back : mix(c.mid, c.light, 0.35); } },
};

// --- under water ------------------------------------------------------------------------------------------

/** A trout, 1 long, its middle at the origin. */
function fish(fine) {
  const k = new Skin(fine), a = k.bone('front', -1, 0, 0, 0.1), b = k.bone('mid', a, 0, 0, -0.08), c = k.bone('tail', b, 0, 0, -0.28), back = rgb(0x4c5a34), side = rgb(0xb59a5c), low = rgb(0xe4d9ba), spot = rgb(0x2a241c);
  k.loft([[0.5, 0.012, 0.012, 0], [0.46, 0.028, 0.032, 0], [0.36, 0.046, 0.066, 0], [0.2, 0.06, 0.098, 0], [0.02, 0.058, 0.105, 0.3], [-0.16, 0.044, 0.08, 1], [-0.3, 0.024, 0.048, 1.6], [-0.38, 0.012, 0.040, 2]].map(([z, w, h, q]) => ({ p: [0, 0, z], w, h, b: q <= 0 ? a : q < 1 ? [a, b, q] : q === 1 ? b : q < 2 ? [b, c, q - 1] : c })),
    (s, up, p) => { const x = up > 0.25 ? mix(side, back, smooth(0.25, 0.7, up)) : mix(side, low, smooth(0, 0.6, -up)); return up > 0 && Math.sin(p[2] * 71 + up * 9) * Math.sin(p[2] * 37 + up * 23) > 0.45 ? mix(x, spot, 0.7) : x; }, { sides: fine ? 12 : 8 });
  const fin = (rows, bone) => k.sheet(rows, () => mix(back, side, 0.4), bone);
  fin([[[0, 0.03, -0.36], [0, 0.0, -0.37], [0, -0.03, -0.36]], [[0, 0.125, -0.52], [0, 0.0, -0.47], [0, -0.125, -0.52]]], c);
  fin([[[0, 0.095, 0.08], [0, 0.09, -0.08]], [[0, 0.165, 0.0], [0, 0.13, -0.10]]], a); fin([[[0, -0.075, -0.14], [0, -0.05, -0.24]], [[0, -0.13, -0.22], [0, -0.09, -0.27]]], b);
  for (const s of [1, -1]) { fin([[[s * 0.05, -0.05, 0.26], [s * 0.05, -0.07, 0.2]], [[s * 0.12, -0.10, 0.17], [s * 0.10, -0.11, 0.14]]], a); k.ball([s * 0.036, 0.018, 0.42], 0.011, [0.01, 0.01, 0.01], a); }
  return { ...k.done(), fins: true };
}

/** How many looks a kind has (a buck and a doe, a drake and a duck). */
export const variants = (id) => (FOUR[id] || WINGED[id] || {}).variants || 1;

/** Shape an animal. fine: with many faces. Returns { geometry, bones, ... }; what else is in it says how animals.js moves it. */
export function buildCreature(id, fine, variant = 0) {
  if (FOUR[id]) { const o = FOUR[id]; return { ...fourLegs(fine, o.more ? { ...o, more: (k, q) => o.more(k, q, variant) } : o), hops: !!o.hops }; }
  if (WINGED[id]) { const o = WINGED[id]; return winged(fine, { ...o, paint: (p, s, up) => o.paint(p, s, up, variant) }); }
  if (id === 'trout') return fish(fine);
  throw new Error(`There is no shape for the animal "${id}". Add one to src/render/creatures.js.`);
}
