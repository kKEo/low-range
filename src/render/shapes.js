// The shapes the truck is put together from, and the colours of its metals. A part is a pair [geometry, colour]; a list
// of parts becomes one mesh with merged() or, with dust on what faces up, dusty().
// Axes: +X left, +Y up, +Z forward, metres, from the centre of gravity.

import * as THREE from '../../vendor/three.module.js';
import { merged } from './world.js';

export const FRAME = 0x2d2e31, IRON = 0x36352f, STEEL = 0x8d8d8a, CHROME = 0xd9dbdc, SWIVEL = 0xa3a4a2, UNDERSEAL = 0x3b372f, RUBBER = 0x121212, ALLOY = 0xb4b7b9, DUST = 0x7c6a4e;

export const box = (w, h, d, x, y, z, rx = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); return g.translate(x, y, z); };
export const cylX = (r, len, x, y, z, seg = 14) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, z);
export const cylZ = (r1, r2, len, x, y, z, seg = 14) => new THREE.CylinderGeometry(r1, r2, len, seg).rotateX(Math.PI / 2).translate(x, y, z);
export const cylY = (r1, r2, len, x, y, z, seg = 14) => new THREE.CylinderGeometry(r1, r2, len, seg).translate(x, y, z);
/** A plate standing along the truck: its outline in (z, y), t thick, its middle at x. */
export const plateYZ = (pts, t, x) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), { depth: t, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x + t / 2, 0, 0);
/** A plate standing across the truck: its outline in (x, y), t thick, its middle at z. */
export const plateXY = (pts, t, z) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: t, bevelEnabled: false }).translate(0, 0, z - t / 2);
export const UP = new THREE.Vector3(0, 1, 0);
/** A round bar from p to q. */
export const bar = (p, q, r, seg = 10, r2 = r) => {
  const a = new THREE.Vector3(...p), b = new THREE.Vector3(...q), dir = b.clone().sub(a), len = dir.length();
  return new THREE.CylinderGeometry(r2, r, len, seg).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.divideScalar(len))).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
};
/** A bar bent through several points, smooth between them. */
export const bent = (pts, r, n = 24, seg = 8) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal'), n, r, seg, false);

/** Merge parts and lay dust on what faces up, unevenly, the same at corners that share a place. */
export function dusty(parts, amount = 0.45) {
  const g = merged(parts), p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color, dust = new THREE.Color(DUST);
  for (let i = 0; i < p.count; i++) {
    const h = Math.sin(Math.round(p.getX(i) * 500) * 12.99 + Math.round(p.getY(i) * 500) * 78.23 + Math.round(p.getZ(i) * 500) * 37.72) * 43758.5453, k = amount * (0.35 + 0.65 * (h - Math.floor(h))) * (0.3 + 0.7 * Math.max(0, n.getY(i)));
    c.setXYZ(i, c.getX(i) + (dust.r - c.getX(i)) * k, c.getY(i) + (dust.g - c.getY(i)) * k, c.getZ(i) + (dust.b - c.getZ(i)) * k);
  }
  return g;
}

/** Several coloured shapes as one. */
export function joined(geos) {
  const out = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'color']) { const all = new Float32Array(geos.reduce((n, g) => n + g.attributes[k].array.length, 0)); let o = 0; for (const g of geos) { all.set(g.attributes[k].array, o); o += g.attributes[k].array.length; } out.setAttribute(k, new THREE.BufferAttribute(all, 3)); }
  return out;
}

/** The same shape seen from inside: a lining. */
export function inward(g) {
  const o = g.index ? g.toNonIndexed() : g, p = o.attributes.position.array, n = o.attributes.normal.array;
  for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { let t = p[i + k]; p[i + k] = p[i + 3 + k]; p[i + 3 + k] = t; t = n[i + k]; n[i + k] = n[i + 3 + k]; n[i + 3 + k] = t; }
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  return o;
}

/** The outline round a set of circles [x, y, r], as points: what a casting over several shafts, or a belt, follows. */
export function around(circles, grow = 0, seg = 20) {
  const pts = circles.flatMap(([x, y, r]) => Array.from({ length: seg }, (_, i) => { const a = i / seg * Math.PI * 2; return [x + (r + grow) * Math.cos(a), y + (r + grow) * Math.sin(a)]; }));
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = (list) => { const h = []; for (const p of list) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], p) <= 1e-9) h.pop(); h.push(p); } h.pop(); return h; };
  return [...half(pts), ...half(pts.reverse())];
}

/** A box with rounded edges: cushions, covers, tanks. w across, h up, d along, about its middle. */
export function soft(w, h, d, x, y, z, r = 0.02, rx = 0) {
  const s = new THREE.Shape(), a = w / 2 - r, b = h / 2 - r;
  s.moveTo(-a, -b); s.lineTo(a, -b); s.lineTo(a, b); s.lineTo(-a, b); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 3 }).translate(0, 0, -(d - 2 * r) / 2);
  if (rx) g.rotateX(rx);
  return g.translate(x, y, z);
}

/** The turn that lays +Y along `axis` and keeps X level: how every part that spins is stood in the truck. */
export function alongAxis(axis) {
  const y = new THREE.Vector3(...axis).normalize(), x = Math.abs(y.x) > 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  x.addScaledVector(y, -x.dot(y)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
}
