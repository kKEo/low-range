// What lies on the ground, drawn: rocks, slabs, logs, stumps and roots. Each mesh is made from the stamp that the ground
// query reads (../lying.js), cut into the same triangles, so the tyres sit on what you see. Only geometry and where to put
// it, so the tests run it under Node; world.js does the drawing.
//
// A mesh is made in the stamp's own units and placed by placeOf, which gives it the thing's size, its turn and the slope of the ground
// under it. The mesh of a log is straight, with a row of points at each knot of its line (lineOf in lying.js): the graphics card bends
// it to the log it is for (BEND in grain.js), and placeOf only says where that lies.

import * as THREE from '../../vendor/three.module.js';
import { PROPS, STEEP, slimOf } from '../props.js';
import { lookStamp, lineOf, KNOTS } from '../lying.js';
import { SURFACES } from '../surfaces.js';

const UNDER = -0.25;   // how far below the ground a mesh goes on, in units of its height, for where the ground is uneven
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

/** Collects triangles, each in one colour. */
class Faces {
  constructor() { this.pos = []; this.col = []; this.cut = []; }

  /** cut: for each corner 1 where it is wood without bark. In between the material draws the edge. */
  add(a, b, c, color, cut) { this.pos.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) this.col.push(color.r, color.g, color.b); this.cut.push(...cut); }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('aCut', new THREE.Float32BufferAttribute(this.cut, 1));
    g.computeVertexNormals();
    return g;
  }
}
const mix = (c, [a, b], t) => c.set(a).lerp(_c2.set(b), t);
const _c = new THREE.Color(), _c2 = new THREE.Color();

/** A dome: across x and z in units of r, up in units of h. every: how many points of the stamp to a step, 1 for all of them. */
function dome(id, look, stamp, tones, every) {
  const { n, H, reach, cut } = stamp, w = n + 1, f = new Faces(), at = (i) => (i / n * 2 - 1) * reach, P = (i, j) => [at(i), H[j * w + i], at(j)];
  const paint = (i, j, i2, j2, i3, j3, k) => {
    const a = P(i, j), b = P(i2, j2), c = P(i3, j3);
    if (a[1] <= UNDER && b[1] <= UNDER && c[1] <= UNDER) return;
    const y = (a[1] + b[1] + c[1]) / 3, sawn = (p, k) => ((cut ? cut[k] : id === 'stump' && p[1] > 0.85 && Math.hypot(p[0], p[2]) < 0.5) ? 1 : 0);
    mix(_c, tones, 0.05 * hash(k, look + 1) + 0.2 + 0.5 * Math.max(0, y));   // lighter where the weather gets at it; its grain comes with the material (grain.js)
    f.add(a, b, c, _c, [sawn(a, j * w + i), sawn(b, j2 * w + i2), sawn(c, j3 * w + i3)]);
  };
  for (let j = 0; j < n; j += every) for (let i = 0; i < n; i += every) {
    const e = every, k = Math.floor((j * w + i) / 3);
    paint(i, j, i, j + e, i + e, j, k); paint(i + e, j + e, i + e, j, i, j + e, k);
  }
  return f.geometry();
}

/**
 * A log, straight, with all its knots far off as well, or it would jump to a side as one comes near: across it and up in units of its thickness, along it from -1 to 1, a row of points at each knot. aKnot: how much thinner it is there, how far off to a side, how far this point is
 * beyond where the full thickness ends, and how the line goes on there. aCut: 1 on the two cut faces, how deep below the bark, and how steep that end is.
 */
function log(stamp, line, every) {
  const { n, H, reach } = stamp, at = (i) => (i / n * 2 - 1) * reach, rows = !line ? [0, KNOTS] : Array.from({ length: KNOTS + 1 }, (_, k) => k), pos = [], nor = [], knot = [], cut = [];
  const point = (i, high, k, out, [nx, ny, nz], sawn) => {
    const front = k > 0, steer = !line || !out ? 0 : front ? line.sway[KNOTS] - line.sway[KNOTS - 1] : line.sway[1] - line.sway[0];
    pos.push(at(i), high, k / KNOTS * 2 - 1); nor.push(nx, ny, nz); knot.push(line ? line.thin[k] : 0, line ? line.sway[k] : 0, out, steer); cut.push(sawn ? 1 : 0, sawn ? H[i] - high : 0, line ? line.ends[front ? 1 : 0] : STEEP);
  };
  for (let i = 0; i < n; i += every) {
    const j = i + every, slope = (H[j] - H[i]) / (at(j) - at(i)), l = Math.hypot(1, slope), up = [-slope / l, 1 / l, 0];
    if (H[i] <= UNDER && H[j] <= UNDER) continue;
    for (let r = 1; r < rows.length; r++) { const a = rows[r - 1], b = rows[r]; point(i, H[i], a, 0, up); point(i, H[i], b, 0, up); point(j, H[j], b, 0, up); point(i, H[i], a, 0, up); point(j, H[j], b, 0, up); point(j, H[j], a, 0, up); }
    for (const e of [-1, 1]) {   // the end: what is left of the bark, and the cut face
      const k = e > 0 ? KNOTS : 0, face = [0, 0.24, 0.97 * e], out = (h) => e * (1 - h), p = Math.max(UNDER, H[i]), q = Math.max(UNDER, H[j]), low = Math.min(UNDER, H[i], H[j]);
      const put = (list) => { for (const c of e > 0 ? list : [list[0], list[2], list[1]]) point(...c); };
      put([[i, H[i], k, 0, up], [i, H[i], k, out(H[i]), up], [j, H[j], k, out(H[j]), up]]); put([[i, H[i], k, 0, up], [j, H[j], k, out(H[j]), up], [j, H[j], k, 0, up]]);
      put([[i, p, k, out(p), face, true], [i, low, k, out(low), face, true], [j, low, k, out(low), face, true]]); put([[i, p, k, out(p), face, true], [j, low, k, out(low), face, true], [j, q, k, out(q), face, true]]);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, list, size] of [['position', pos, 3], ['normal', nor, 3], ['aKnot', knot, 4], ['aCut', cut, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
  return g;
}

const made = new Map();
/** The mesh of one look of a kind (a place in PROPS): { near, far }. near has the triangles the ground query reads, far is a coarser one. */
export function meshOf(kind, look) {
  const p = PROPS[kind], key = `${p.id} ${look}`;
  if (!made.has(key)) {
    const stamp = lookStamp(kind, look), tones = SURFACES.find((s) => s.id === p.of).tones, every = p.long ? 4 : p.narrow ? 2 : 4;   // the ones with steps and gaps would lose them
    const of = (e) => (p.long ? log(stamp, p.varies ? lineOf(look) : null, e) : dome(p.lies, look, stamp, tones, e));
    made.set(key, { near: of(1), far: of(every) });
  }
  return made.get(key);
}

const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
/** Where the mesh of thing `o` (an entry of terrain.trees) goes, written to the matrix m. That of a log has its size already when it comes to this. */
export function placeOf(o, m) {
  const p = PROPS[o.kind], sn = Math.sin(o.rot), cs = Math.cos(o.rot), wide = p.long ? 1 : o.r * slimOf(p, o.rot), long = p.long ? 1 : o.r;
  _x.set(cs * wide, (o.gx * cs - o.gz * sn) * wide, -sn * wide); _y.set(0, p.long ? 1 : o.h, 0); _z.set(sn * long, (o.gx * sn + o.gz * cs) * long, cs * long);   // it leans with the ground: along x and z it stays where the ground query has it
  return m.makeBasis(_x, _y, _z).setPosition(o.x, o.y, o.z);
}
