// The marks tyres leave on the ground: a ribbon behind each wheel, pressed in where the ground gives way, with the tread in it, or smeared where the wheel slid.
// For the eye only: grip and ruts are the ground's own. It goes by where the wheels are and how they turn and by nothing else, so it is the same for this page's truck and for those of others.

import * as THREE from '../../vendor/three.module.js';
import { SURFACES, SURF } from '../surfaces.js';
import { markMaterial } from './soil.js';

export const LIFE = 180;          // seconds until a mark is gone
const MOST = 8000, STEP = 0.16;   // so many pieces of ribbon, each this long, metres; the oldest go first
const NEAR = 80;                  // trucks farther off leave none
const FAST = 45, FAR = 3;         // metres a second, and in one go: that was no driving, the truck was put somewhere else
const TOUCH = 0.05;               // a tyre this far over the ground, metres, still marks it: it is not round where it stands
const ACROSS = [-1, 0, 1], ROW = ACROSS.length, POINTS = 2 * ROW;

// How plainly each surface takes a mark, 0 .. 1, and its colour: what the wheels leave in a rut there. Grass is pressed down and not worn through at once.
const TAKES = { grass: 0.5, dirt: 0.6, gravel: 0.4, mud: 0.95, sand: 0.8 };
const MARKS = SURFACES.map((s) => { const [a, b] = s.rutTones.map((h) => new THREE.Color(h)), c = a.lerp(b, 0.5); if (s.id === 'grass') { const [d, e] = s.tones.map((h) => new THREE.Color(h)); c.lerp(d.lerp(e, 0.3).multiplyScalar(0.7), 0.7); } else c.multiplyScalar(0.92); return { takes: TAKES[s.id] || 0, tone: c }; });

const _hub = new Float64Array(3), _g = new Float64Array(3), _o = new Float64Array(3);

export class Tracks {
  constructor(scene, terrain, most = MOST) {
    this.t = terrain; this.most = most; this.next = 0; this.used = 0; this.now = 0; this.wheels = new Map();
    const geo = this.geo = new THREE.BufferGeometry(), put = (name, size) => { const a = new THREE.BufferAttribute(new Float32Array(most * POINTS * size), size); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
    // aMark: across the ribbon, -1 .. 1, along it in metres, how plain it is, when it was made. aWay: which way it runs, x and z, how much of it is smeared, and half its width.
    this.at = { position: put('position', 3), normal: put('normal', 3), color: put('color', 3), aMark: put('aMark', 4), aWay: put('aWay', 4) };
    const idx = new Uint32Array(most * 12);
    for (let s = 0, q = 0; s < most; s++) for (let i = 0; i < ROW - 1; i++) { const a = s * POINTS + i, b = a + 1, c = a + ROW, d = c + 1; for (const v of [a, c, b, b, c, d]) idx[q++] = v; }
    geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.setDrawRange(0, 0);
    this.material = markMaterial(LIFE); this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = -3;   // over the ground, and under the mud and the water that may stand there
    scene.add(this.mesh); this.on = true;
  }

  /** With marks, or without: those there are go. */
  show(on) { if (on === this.on) return; this.on = on; this.mesh.visible = on; if (!on) this.clear(); }

  /** Take away all marks, or those in the grid rectangle rc = [ix0, iz0, ix1, iz1]: the ground there is another one now. */
  clear(rc = null) {
    if (!rc) { this.next = this.used = 0; this.geo.setDrawRange(0, 0); this.wheels.clear(); return; }
    const { cell, half } = this.t, [x0, z0, x1, z1] = rc.map((i) => i * cell - half), P = this.at.position.array, M = this.at.aMark; let any = false;
    for (let s = 0; s < this.used; s++) {
      const x = P[s * POINTS * 3], z = P[s * POINTS * 3 + 2]; if (x < x0 - 1 || x > x1 + 1 || z < z0 - 1 || z > z1 + 1) continue;
      for (let i = 0; i < POINTS; i++) M.array[(s * POINTS + i) * 4 + 2] = 0; any = true;
    }
    if (any) { M.clearUpdateRanges(); M.needsUpdate = true; } this.wheels.clear();
  }

  /** The trucks have moved on by dt seconds. eye: where the camera is. */
  lay(vehicles, dt, eye) {
    if (!this.on || !(dt > 0)) return;
    this.now += dt; this.material.clock.value = this.now;
    for (const v of vehicles) {
      if (Math.hypot(v.chassis.px - eye.x, v.chassis.pz - eye.z) > NEAR) { this.wheels.delete(v); continue; }
      let W = this.wheels.get(v); if (!W) this.wheels.set(v, W = v.wheels.map(() => null));
      v.wheels.forEach((w, i) => { W[i] = w.off ? null : this._roll(v, w, W[i], dt); });
    }
    for (const v of this.wheels.keys()) if (!vehicles.includes(v)) this.wheels.delete(v);
  }

  /** One wheel. was: where its ribbon has got to, or null. Returns that for the next time; null when it does not mark the ground. */
  _roll(v, w, was, dt) {
    const t = this.t, b = v.axles[w.axle].body, R = v.cfg.tire.radius, half = v.cfg.tire.width / 2;
    b.toWorld(w.lx, 0, 0, _hub); t.probe(_hub[0], _hub[2], _g);
    const il = 1 / Math.hypot(_g[1], 1, _g[2]);
    if ((_hub[1] - _g[0]) * il > R + TOUCH || b.r11 < 0.5) return null;   // in the air, or the truck lies on its side
    const x = _hub[0] + _g[1] * il * R, z = _hub[2] + _g[2] * il * R;     // where it stands on the slope
    const kind = MARKS[t.surfaceAt(x, z, _o)], worn = _o[0]; if (kind.takes === 0 || t.fluidAt(x, z, _o) !== 0) return null;
    if (!was) return { x, z, angle: w.angle, along: 0, row: null };
    const dx = x - was.x, dz = z - was.z, far = Math.hypot(dx, dz);
    if (far > FAR || far > FAST * dt) return { x, z, angle: w.angle, along: 0, row: null };
    // How far the tread went over the ground instead of with it, ahead or to the side.
    const c = Math.cos(w.steer), s = Math.sin(w.steer), fx = b.r02 * c + b.r00 * s, fz = b.r22 * c + b.r20 * s, l = Math.hypot(fx, fz) || 1, ahead = (dx * fx + dz * fz) / l, side = (dx * fz - dz * fx) / l;
    const slid = Math.abs((w.angle - was.angle) * R - ahead) + Math.abs(side);
    if (far < STEP) return was;   // not a piece yet: reckoned from where the last one ended
    const n = Math.max(1, Math.round(far / STEP)), ux = dx / far, uz = dz / far, smear = Math.min(1, Math.max(0, (slid / far - 0.12) * 1.6)), plain = kind.takes * (1 - 0.35 * worn);
    let row = was.row;
    for (let i = 1; i <= n; i++) {
      const px = was.x + dx * i / n, pz = was.z + dz * i / n, along = was.along + far * i / n, to = { x: px, z: pz, ux, uz, along, half, smear, plain, tone: kind.tone };
      if (row) this._piece(row, to); row = to;
    }
    return { x, z, angle: w.angle, along: was.along + far, row };
  }

  /** One piece of ribbon, from one row of points to the next. */
  _piece(a, b) {
    const s = this.next, first = s * POINTS, { position: P, normal: N, color: C, aMark: M, aWay: W } = this.at; this.next = (s + 1) % this.most; this.used = Math.max(this.used, s + 1);
    [a, b].forEach((r, k) => ACROSS.forEach((u, i) => {
      const v = first + k * ROW + i, x = r.x + r.uz * u * r.half, z = r.z - r.ux * u * r.half; this.t.probe(x, z, _g); const il = 1 / Math.hypot(_g[1], 1, _g[2]);
      P.setXYZ(v, x, _g[0] + 0.004, z); N.setXYZ(v, -_g[1] * il, il, -_g[2] * il); C.setXYZ(v, r.tone.r, r.tone.g, r.tone.b); M.setXYZW(v, u, r.along, r.plain, this.now); W.setXYZW(v, r.ux, r.uz, r.smear, r.half);
    }));
    for (const q of Object.values(this.at)) { q.addUpdateRange(first * q.itemSize, POINTS * q.itemSize); q.needsUpdate = true; }
    this.geo.setDrawRange(0, this.used * 12);
  }
}
