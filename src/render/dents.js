// A truck as hits have left it: dents where the body was struck, and once the body is wrecked a bonnet that has sprung open and no windows.
// The truck drawn from shapes (truck.js) and the one drawn from a model (modelView.js) share this. How deep each of the twelve places is pushed
// in, physics/damage.js says; here the drawn surface follows. How a truck drives, and what it touches, its dents do not change.
//
// The first dent makes the truck a surface of its own: a copy of its shapes with enough corners to bend, for a door is two triangles
// otherwise. A whole truck is drawn from the shapes as they are, which trucks share, and is given them back by a repair.

import * as THREE from '../../vendor/three.module.js';
import { PLACES, BODY } from '../physics/damage.js';

const EDGE = 0.20;                  // metres: no side of a triangle is longer once the surface can bend
const DEEP = 0.75;                  // metres behind the surface up to which a dent reaches, less and less. Well over the deepest dent, or what is behind would come through
const CRUMPLED = 0.22;              // how uneven the bottom of a dent is, as a share of its depth
const SEEN = 0.004;                 // metres: less than this is not drawn
// Of each place: along which axis it is pushed in and which way, and how wide the dent is across that, in metres. In the order of Damage.places.
const NOSE = [2, -1, 0.66], TAIL = [2, 1, 0.66], LEFT = [0, -1, 0.85], RIGHT = [0, 1, 0.85], ROOF = [1, -1, 0.80];
const WAYS = [NOSE, NOSE, NOSE, TAIL, TAIL, TAIL, LEFT, RIGHT, LEFT, RIGHT, ROOF, ROOF];

/** How uneven a dent is at a point of the truck, about 1, and how that changes along x, y and z: into out, from o on. */
function crumple(x, y, z, out, o) {
  const a = x * 13.1 + y * 5.7, b = y * 11.3 - z * 7.9, c = z * 15.7 + x * 6.1, d = x * 9.3 - y * 14.9, sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b), sc = 0.6 * Math.sin(c), cc = 0.6 * Math.cos(c), sd = Math.sin(d), cd = Math.cos(d);
  out[o] = 1 + CRUMPLED * (sa * sb + sc * sd); out[o + 1] = CRUMPLED * (13.1 * ca * sb + 6.1 * cc * sd + 9.3 * sc * cd); out[o + 2] = CRUMPLED * (5.7 * ca * sb + 11.3 * sa * cb - 14.9 * sc * cd); out[o + 3] = CRUMPLED * (-7.9 * sa * cb + 15.7 * cc * sd);
}

let I = new Uint32Array(0), W = new Float32Array(0), G = new Float32Array(0);   // for reach() to write into
/**
 * What a metre of dent at place k, p on the truck, does to its corners: { i: those it moves, w: how far each goes in, 0 .. about 1, g: how that changes along x, y and z }.
 * It goes by where a corner is and by nothing else, so corners that lie together stay together. at: the corners; rough: crumple() of each, worked out when it is first needed.
 */
function reach(k, p, at, rough) {
  const [axis, sign, wide] = WAYS[k], [u, v] = [[1, 2], [0, 2], [0, 1]][axis], count = at.length / 3, R = 1 / (wide * wide); let n = 0;
  if (I.length < count) { I = new Uint32Array(count); W = new Float32Array(count); G = new Float32Array(count * 3); }
  const i = I, w = W, g = G;
  for (let c = 0, o = 0; c < count; c++, o += 3) {
    const du = at[o + u] - p[u], dv = at[o + v] - p[v], r = 1 - (du * du + dv * dv) * R;
    if (r <= 0) continue;
    const s = (at[o + axis] - p[axis]) * sign;   // how far it lies behind the surface
    if (s >= DEEP) continue;
    const q = c * 4; if (rough[q] === 0) crumple(at[o], at[o + 1], at[o + 2], rough, q);
    const e = rough[q], far = r * r, back = s > 0 ? 1 - s / DEEP : 1, all = far * back, slope = -4 * r * R * back * e, j = n * 3;
    i[n] = c; w[n] = all * e; g[j] = all * rough[q + 1]; g[j + 1] = all * rough[q + 2]; g[j + 2] = all * rough[q + 3];
    g[j + u] += slope * du; g[j + v] += slope * dv; if (s > 0) g[j + axis] -= far * e * sign / DEEP;
    n++;
  }
  return { i: i.slice(0, n), w: w.slice(0, n), g: g.slice(0, n * 3) };
}

// --- the surface that can bend: worked out once for each shape, for all trucks that have it

const ready = new WeakMap();        // a geometry -> by where it stands on the truck: what bendable() made of it

/**
 * `geometry` with every long side of a triangle halved until none is longer than EDGE. A side is halved by its own length, whichever triangle asks, so no gaps open between two.
 * to: from the geometry to the truck. Returns { attributes, index, groups, count, at, face, to, back, by }: at and face are the points and normals of its corners on the truck,
 * by[k] what place k does to them, see reach.
 */
function bendable(geometry, to, places) {
  const key = `${to.elements.map((e) => e.toFixed(4))} ${places.map((p) => p.map((e) => e.toFixed(3)))}`; let kept = ready.get(geometry);
  if (!kept) ready.set(geometry, kept = new Map());
  if (kept.has(key)) return kept.get(key);
  // All corners in one list, each with its place on the truck first and then all its numbers, so that one in the middle of a side is the mean of its two ends.
  const names = Object.keys(geometry.attributes), from = names.map((n) => geometry.attributes[n]), wide = from.map((a) => a.itemSize), plain = from.map((a) => (a.isInterleavedBufferAttribute || a.normalized ? null : a.array)), size = 3 + wide.reduce((a, b) => a + b, 0), had = geometry.attributes.position.count, _v = new THREE.Vector3();
  let list = new Float32Array(size * had * 2), count = had, index = new Uint32Array(1024), n = 0;
  for (let i = 0; i < had; i++) {
    let o = i * size; _v.fromBufferAttribute(geometry.attributes.position, i).applyMatrix4(to); list[o++] = _v.x; list[o++] = _v.y; list[o++] = _v.z;
    for (let a = 0; a < from.length; a++) for (let j = 0; j < wide[a]; j++) list[o++] = plain[a] ? plain[a][i * wide[a] + j] : from[a].getComponent(i, j);
  }
  const half = (a, b) => {   // the corner in the middle of this side, or -1 when it is short enough
    a *= size; b *= size; const x = list[a] - list[b], y = list[a + 1] - list[b + 1], z = list[a + 2] - list[b + 2];
    if (x * x + y * y + z * z <= EDGE * EDGE) return -1;
    if ((count + 1) * size > list.length) { const more = new Float32Array(list.length * 2); more.set(list); list = more; }
    for (let j = 0, o = count * size; j < size; j++) list[o + j] = (list[a + j] + list[b + j]) / 2;
    return count++;
  };
  const keep = (a, b, c) => { if (n + 3 > index.length) { const more = new Uint32Array(index.length * 2); more.set(index); index = more; } index[n++] = a; index[n++] = b; index[n++] = c; };
  const cut = (a, b, c) => {
    const ab = half(a, b), bc = half(b, c), ca = half(c, a);
    if (ab < 0 && bc < 0 && ca < 0) keep(a, b, c);
    else if (ab >= 0 && bc >= 0 && ca >= 0) { cut(a, ab, ca); cut(ab, b, bc); cut(ca, bc, c); cut(ab, bc, ca); }
    else if (ab >= 0 && bc >= 0) { cut(b, bc, ab); cut(bc, c, a); cut(bc, a, ab); } else if (bc >= 0 && ca >= 0) { cut(c, ca, bc); cut(ca, a, b); cut(ca, b, bc); } else if (ab >= 0 && ca >= 0) { cut(a, ab, ca); cut(ab, b, c); cut(ab, c, ca); }
    else if (ab >= 0) { cut(a, ab, c); cut(ab, b, c); } else if (bc >= 0) { cut(b, bc, a); cut(bc, c, a); } else { cut(c, ca, b); cut(ca, a, b); }
  };
  const was = geometry.index, total = was ? was.count : had, corner = (i) => (was ? was.getX(i) : i), groups = [];
  for (const g of geometry.groups.length ? geometry.groups : [{ start: 0, count: total }]) {
    const start = n, end = Math.min(total, g.start + g.count);
    for (let i = g.start; i + 2 < end; i += 3) cut(corner(i), corner(i + 1), corner(i + 2));
    if (geometry.groups.length) groups.push([start, n - start, g.materialIndex]);
  }
  const attributes = {}, at = new Float32Array(count * 3), face = new Float32Array(count * 3), t = new THREE.Matrix3().getNormalMatrix(to).elements;
  for (let a = 0, o = 3; a < names.length; o += wide[a++]) { const k = wide[a], all = new Float32Array(count * k); for (let i = 0, from = o, q = 0; i < count; i++, from += size) for (let j = 0; j < k; j++) all[q++] = list[from + j]; attributes[names[a]] = new THREE.BufferAttribute(all, k); }
  for (let i = 0, N = attributes.normal.array, q = 0; i < count; i++, q += 3) {
    for (let j = 0; j < 3; j++) at[q + j] = list[i * size + j];
    const x = t[0] * N[q] + t[3] * N[q + 1] + t[6] * N[q + 2], y = t[1] * N[q] + t[4] * N[q + 1] + t[7] * N[q + 2], z = t[2] * N[q] + t[5] * N[q + 1] + t[8] * N[q + 2], s = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    face[q] = x * s; face[q + 1] = y * s; face[q + 2] = z * s;
  }
  const rough = new Float32Array(count * 4), by = places.map((p, k) => reach(k, p, at, rough));
  const made = { attributes, index: new THREE.BufferAttribute(index.slice(0, n), 1), groups, count, at, face, to, back: to.clone().invert(), by };
  kept.set(key, made);
  return made;
}

let work = new Float32Array(0);     // while a shape is bent: of each corner the way it goes, and how that changes along x, y and z
/** Bend `geometry`, a copy made by Wreck, as deep as `depths` has it at each place. */
function bend(geometry, { attributes, count, at, face, to, back, by }, depths) {
  const P = geometry.attributes.position, N = geometry.attributes.normal, p = P.array, n = N.array, m = back.elements, t = to.elements;
  p.set(attributes.position.array); n.set(attributes.normal.array);
  if (work.length < count * 12) work = new Float32Array(count * 12); else work.fill(0, 0, count * 12);
  const touched = new Uint8Array(count);
  for (let k = 0; k < PLACES; k++) {
    if (!(depths[k] > 0)) continue;
    const { i, w, g } = by[k], [axis, sign] = WAYS[k], d = depths[k] * sign;
    for (let j = 0; j < i.length; j++) { const o = i[j] * 12; touched[i[j]] = 1; work[o + axis] += d * w[j]; const r = o + 3 + axis * 3; work[r] += d * g[j * 3]; work[r + 1] += d * g[j * 3 + 1]; work[r + 2] += d * g[j * 3 + 2]; }
  }
  for (let i = 0; i < count; i++) {
    if (!touched[i]) continue;
    const o = i * 12, q = i * 3, x = at[q] + work[o], y = at[q + 1] + work[o + 1], z = at[q + 2] + work[o + 2];
    p[q] = m[0] * x + m[4] * y + m[8] * z + m[12]; p[q + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; p[q + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    // The surface turns with the slope of the dent: its normal goes by the cofactors of what the bending does to directions.
    const a = 1 + work[o + 3], b = work[o + 4], c = work[o + 5], d = work[o + 6], e = 1 + work[o + 7], f = work[o + 8], g = work[o + 9], h = work[o + 10], l = 1 + work[o + 11], u = face[q], v = face[q + 1], w = face[q + 2];
    const nx = (e * l - f * h) * u + (f * g - d * l) * v + (d * h - e * g) * w, ny = (c * h - b * l) * u + (a * l - c * g) * v + (b * g - a * h) * w, nz = (b * f - c * e) * u + (c * d - a * f) * v + (a * e - b * d) * w;
    const lx = t[0] * nx + t[1] * ny + t[2] * nz, ly = t[4] * nx + t[5] * ny + t[6] * nz, lz = t[8] * nx + t[9] * ny + t[10] * nz, s = 1 / (Math.sqrt(lx * lx + ly * ly + lz * lz) || 1);
    n[q] = lx * s; n[q + 1] = ly * s; n[q + 2] = lz * s;
  }
  P.needsUpdate = N.needsUpdate = true;
}

/**
 * The shapes of a truck's body that take dents: [{ mesh, to }], to: from the mesh to the truck. Asked for while all stands as at rest. root: the node that goes with the chassis;
 * rest: how it is turned there; skip(node): true for what is left as it is, with all that hangs on it.
 */
export function shellOf(root, rest, skip) {
  root.updateWorldMatrix(true, true);
  const on = new THREE.Matrix4().compose(new THREE.Vector3(), rest, root.scale).multiply(new THREE.Matrix4().copy(root.matrixWorld).invert()), list = [];
  const look = (o) => { if (skip(o)) return; if (o.isMesh && !o.isSkinnedMesh && o.geometry.attributes.normal) list.push({ mesh: o, to: new THREE.Matrix4().multiplyMatrices(on, o.matrixWorld) }); for (const c of o.children) look(c); };
  look(root);
  return list;
}

export class Wreck {
  /** shell: from shellOf. movers: the truck's Movers, for its bonnet. glass(): the materials of its windows. */
  constructor(vehicle, shell, movers, glass) {
    this.v = vehicle; this.shell = shell; this.movers = movers; this.glass = glass;
    this.shown = new Float64Array(PLACES); this.now = new Float64Array(PLACES);   // the dents as they are drawn, and as they are
    this.own = [];                  // once it had a dent: of each shape the one it came with, its own copy, and how that bends
    this.hood = movers.nodes.get('bonnet')?.node || null; this.broken = false; this.lift = 0; this.speed = 0; this.clock = 0;
  }

  /** Seen from a camera on the bonnet, one that has sprung open is not drawn: there would be nothing else to see. */
  onBonnet(on) { if (this.hood) this.hood.visible = !(on && this.broken); }

  /** Draw it as worn as it is. dt: seconds since the last time; left out, they are counted here. */
  update(dt) {
    const D = this.v.damage, { shown, now } = this, t = performance.now() / 1000; let worse = false, any = false;
    const step = dt ?? Math.min(0.05, t - this.clock); this.clock = t;
    for (let k = 0; k < PLACES; k++) { const d = now[k] = D.dent(k); if (d >= SEEN) any = true; if (Math.abs(d - shown[k]) >= SEEN || (d === 0 && shown[k] > 0)) worse = true; }
    if (worse) this._dent(any); else if (any && this.own.length < this.shell.length) this._next();
    const broken = (D.broken >> BODY & 1) === 1;
    if (broken !== this.broken) {
      this.broken = broken; for (const m of this.glass()) m.visible = !broken;
      if (!broken) { this.lift = this.speed = 0; this.movers.bonnet(0); } else this.speed = 7;
    }
    if (broken && (this.lift !== 1 || this.speed !== 0)) {   // it springs up, swings and stays
      this.speed += (120 * (1 - this.lift) - 7 * this.speed) * step; this.lift += this.speed * step;
      if (Math.abs(this.speed) < 0.01 && Math.abs(1 - this.lift) < 0.002) { this.lift = 1; this.speed = 0; }
      this.movers.bonnet(Math.max(0, this.lift));
    }
  }

  _dent(any) {
    this.shown.set(this.now);
    for (const o of this.own) if (any) { bend(o.copy, o.how, this.now); o.mesh.geometry = o.copy; } else o.mesh.geometry = o.whole;
    if (any && this.own.length < this.shell.length) this._next();
  }

  /** One more shape gets a surface that can bend. One in a frame, or the first hit would stop the picture. */
  _next() {
    const { mesh, to } = this.shell[this.own.length], how = bendable(mesh.geometry, to, this.v.damage.places), copy = new THREE.BufferGeometry(), whole = mesh.geometry;
    for (const [name, a] of Object.entries(how.attributes)) copy.setAttribute(name, name === 'position' || name === 'normal' ? a.clone() : a);
    copy.setIndex(how.index); for (const g of how.groups) copy.addGroup(...g);
    if (!whole.boundingSphere) whole.computeBoundingSphere(); copy.boundingSphere = whole.boundingSphere;   // a dent only goes in
    bend(copy, how, this.now); mesh.geometry = copy; this.own.push({ mesh, whole, copy, how });
  }
}
