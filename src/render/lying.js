// What lies on the ground, drawn: rocks, slabs, logs, stumps and roots. Each mesh is made from the stamp that the ground
// query reads (../lying.js), cut into the same triangles, so the tyres sit on what you see. Only geometry and where to put
// it, so the tests run it under Node; world.js does the drawing.
//
// A mesh is made in the stamp's own units and placed by placeOf, which gives it the thing's size, its turn and the slope of the ground
// under it. A log is three meshes, for its ends keep their shape whatever its length: a body, and an end put on twice.

import * as THREE from '../../vendor/three.module.js';
import { PROPS, STEEP, slimOf } from '../props.js';
import { lookStamp } from '../lying.js';
import { SURFACES } from '../surfaces.js';

const UNDER = -0.25;   // how far below the ground a mesh goes on, in units of its height, for where the ground is uneven
const CUT = [0xb8976a, 0xa4824f], hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

/** Collects triangles, each in one colour. */
class Faces {
  constructor() { this.pos = []; this.col = []; }

  add(a, b, c, color) { this.pos.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) this.col.push(color.r, color.g, color.b); }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}
const mix = (c, [a, b], t) => c.set(a).lerp(_c2.set(b), t);
const _c = new THREE.Color(), _c2 = new THREE.Color();

/** A dome: across x and z in units of r, up in units of h. every: how many points of the stamp to a step, 1 for all of them. */
function dome(id, look, stamp, tones, every) {
  const stone = PROPS.some((p) => p.lies === id && p.of === 'rock');   // its grain comes with the material (stone.js)
  const { n, H, reach } = stamp, w = n + 1, f = new Faces(), at = (i) => (i / n * 2 - 1) * reach, P = (i, j) => [at(i), H[j * w + i], at(j)];
  const paint = (a, b, c, k) => {
    if (a[1] <= UNDER && b[1] <= UNDER && c[1] <= UNDER) return;
    const y = (a[1] + b[1] + c[1]) / 3, d = Math.hypot(a[0] + b[0] + c[0], a[2] + b[2] + c[2]) / 3;
    if (id === 'stump' && y > 0.85 && d < 0.5) mix(_c, CUT, Math.floor(d * 26) % 2 ? 0.9 : 0.1);   // sawn off, with rings
    else mix(_c, tones, (stone ? 0.05 : 0.22) * hash(k, look + 1) + 0.2 + 0.5 * Math.max(0, y));   // lighter where the weather gets at it
    f.add(a, b, c, _c);
  };
  for (let j = 0; j < n; j += every) for (let i = 0; i < n; i += every) {
    const e = every, k = j * w + i;
    paint(P(i, j), P(i, j + e), P(i + e, j), Math.floor(k / 3)); paint(P(i + e, j + e), P(i + e, j), P(i, j + e), Math.floor(k / 3));
  }
  return f.geometry();
}

/** The body of a log: its cross-section in units of h, from -1 to 1 along z. It ends where the full thickness does. */
function trunk(look, stamp, tones, every) {
  const { n, H, reach } = stamp, f = new Faces(), at = (i) => (i / n * 2 - 1) * reach;
  for (let i = 0; i < n; i += every) {
    const a = at(i), b = at(i + every), p = H[i], q = H[i + every];
    if (p <= UNDER && q <= UNDER) continue;
    mix(_c, tones, 0.9 * hash(i, look));
    f.add([a, p, -1], [a, p, 1], [b, q, 1], _c); f.add([a, p, -1], [b, q, 1], [b, q, -1], _c);
  }
  return f.geometry();
}

/** The end of a log, in units of h, z = 0 where its body ends: what is left of the bark, and the cut face. */
function end(look, stamp, tones, every) {
  const { n, H, reach } = stamp, f = new Faces(), at = (i) => (i / n * 2 - 1) * reach, out = (h) => (1 - h) / STEEP;
  for (let i = 0; i < n; i += every) {
    const a = at(i), b = at(i + every), p = Math.max(UNDER, H[i]), q = Math.max(UNDER, H[i + every]);
    if (H[i] <= UNDER && H[i + every] <= UNDER) continue;
    mix(_c, tones, 0.9 * hash(i, look));
    f.add([a, H[i], 0], [a, H[i], out(H[i])], [b, H[i + every], out(H[i + every])], _c); f.add([a, H[i], 0], [b, H[i + every], out(H[i + every])], [b, H[i + every], 0], _c);
    mix(_c, CUT, Math.floor(Math.hypot((a + b) / 2, 0) * 14) % 2 ? 0.8 : 0.2);
    f.add([a, p, out(p)], [a, UNDER, out(UNDER)], [b, UNDER, out(UNDER)], _c); f.add([a, p, out(p)], [b, UNDER, out(UNDER)], [b, q, out(q)], _c);
  }
  return f.geometry();
}

const made = new Map();
/**
 * The meshes of one look of a kind (a place in PROPS): a list of { near, far, ends }. near has the triangles the ground
 * query reads, far is a coarser one. ends: which ends of a thing it goes on, [0] for a mesh that is put on it once.
 */
export function meshesOf(kind, look) {
  const p = PROPS[kind], key = `${p.id} ${look}`;
  if (!made.has(key)) {
    const stamp = lookStamp(kind, look), tones = SURFACES.find((s) => s.id === p.of).tones, both = (fn) => ({ near: fn(1), far: fn(p.narrow ? 2 : 4) });   // the ones with steps and gaps would lose them
    made.set(key, stamp.beam ? [{ ...both((e) => trunk(look, stamp, tones, e)), ends: [0] }, { ...both((e) => end(look, stamp, tones, e)), ends: [1, -1] }] : [{ ...both((e) => dome(p.lies, look, stamp, tones, e)), ends: [0] }]);
  }
  return made.get(key);
}

const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
/** Where a mesh of thing `o` (an entry of terrain.trees) goes, written to the matrix m. end: 0, or 1 or -1 for the front or the back end of a log. */
export function placeOf(o, end, m) {
  const log = PROPS[o.kind].lies === 'log', sn = Math.sin(o.rot), cs = Math.cos(o.rot), full = o.r - o.h / STEEP;   // full: how far from its middle a log is of its full thickness
  const wide = log ? o.h : o.r * slimOf(PROPS[o.kind], o.rot), long = !log ? o.r : end ? o.h * end : full, off = end * full;
  const side = end < 0 ? -wide : wide;   // the back end is turned round, not mirrored, so its faces still look out
  _x.set(cs * side, (o.gx * cs - o.gz * sn) * side, -sn * side); _y.set(0, o.h, 0); _z.set(sn * long, (o.gx * sn + o.gz * cs) * long, cs * long);   // it leans with the ground: along x and z it stays where the ground query has it
  return m.makeBasis(_x, _y, _z).setPosition(o.x + sn * off, o.y + (o.gx * sn + o.gz * cs) * off, o.z + cs * off);
}
