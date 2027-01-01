// Trucks against trucks. The points of one truck's shell that lie inside another's body are pushed out through
// the nearest side, and the other truck is pushed back as hard. A body is two boxes: the tub from the sills to
// the bonnet, and the cab on top of it.
//
// It works on chassis bodies alone, so it does not mind whose truck is simulated: the server gives it every
// truck in a game, a page its own truck and where it expects the others to be (see online.js, predict.js).
// Call solve() before every fixed step, then step the trucks. A truck feels it through a part (see components.js).
// solve() runs a thousand times a second: no objects or arrays may be made there.

export const PUSH = {
  k: 2e5, c: 5000,      // stiffness and damping of one point, N/m and N s/m
  back: 0.35,           // crushed bodywork gives this much of its push back
  most: 2.5e5,          // N, at one point
  mu: 0.4,              // friction of paint on paint
};
const NEAR = 7;         // metres between the middles of two trucks from which they can touch
const APART = 5.4;      // and from which they surely do not
const JUMP = 1;         // a truck that moves this far in one step was put there, not driven

const _p = new Float64Array(3), _va = new Float64Array(3), _vb = new Float64Array(3);

/** The two boxes of a body, [x, y, z] of the low corner and the high one, from the points of its shell. */
function boxesOf(hull) {
  const box = (pts) => { const lo = [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))), hi = [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]))); return [...lo, ...hi]; };
  const top = hull.filter((p) => p[1] > 0.6), low = hull.filter((p) => p[1] <= 0.6), tub = box(low);
  tub[4] = Math.max(tub[4], 0.45);   // as high as the bonnet, so that a lifted truck's bumper still meets it
  if (!top.length) return [Float64Array.from(tub)];
  const cab = box(top); cab[1] = tub[4];
  return [Float64Array.from(tub), Float64Array.from(cab)];
}

/** The part of a vehicle through which it feels the others. */
class Pushed {
  constructor(entry) { this.e = entry; }
  apply() {
    const e = this.e, c = e.body, f = e.f;
    c.fx += f[0]; c.fy += f[1]; c.fz += f[2]; c.tx += f[3]; c.ty += f[4]; c.tz += f[5];
  }
}

export class TruckContacts {
  constructor() { this.list = []; this.on = true; }

  /** Take on a truck. body: its chassis. cfg: the vehicle's config. vehicle: the vehicle that is to feel it, or null for one that is not simulated here. */
  add(body, cfg, vehicle = null) {
    const e = { body, points: [...cfg.chassis.perimeter, ...cfg.chassis.hull], boxes: boxesOf(cfg.chassis.hull), f: new Float64Array(6), x: body.px, y: body.py, z: body.pz, through: new Set(), hits: 0, damage: vehicle ? vehicle.damage : null };
    if (vehicle) vehicle.addPart(new Pushed(e));
    this.list.push(e);
    this._placed(e);
    return e;
  }

  remove(e) { this.list = this.list.filter((o) => o !== e); for (const o of this.list) o.through.delete(e); }

  /** The truck was moved for a reason of the network's: that is not the same as being put somewhere. */
  moved(e) { e.x = e.body.px; e.y = e.body.py; e.z = e.body.pz; }

  // A truck put down where another stands passes through it until they are apart, or the two would burst from each other.
  _placed(e) {
    for (let i = 0; i < this.list.length; i++) {
      const o = this.list[i];
      if (o !== e && this._far(e, o) < APART) { e.through.add(o); o.through.add(e); }
    }
  }

  _far(a, b) { const x = a.body.px - b.body.px, y = a.body.py - b.body.py, z = a.body.pz - b.body.pz; return Math.sqrt(x * x + y * y + z * z); }

  /** Work out what every truck feels from the others, where they are now. */
  solve() {
    const L = this.list, n = L.length;
    for (let i = 0; i < n; i++) {
      const e = L[i], b = e.body;
      e.f.fill(0); e.hits = 0;
      if (Math.abs(b.px - e.x) + Math.abs(b.py - e.y) + Math.abs(b.pz - e.z) > JUMP) this._placed(e);
      e.x = b.px; e.y = b.py; e.z = b.pz;
    }
    if (!this.on) return;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = L[i], b = L[j], d = this._far(a, b);
        if (!(d < NEAR)) continue;
        if (a.through.size !== 0 && a.through.has(b)) { if (d > APART) { a.through.delete(b); b.through.delete(a); } continue; }
        this._points(a, b); this._points(b, a);
      }
    }
  }

  // The points of a inside the boxes of b.
  _points(a, b) {
    const A = a.body, B = b.body, P = a.points, X = b.boxes;
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      A.toWorld(p[0], p[1], p[2], _p);
      const dx = _p[0] - B.px, dy = _p[1] - B.py, dz = _p[2] - B.pz;
      const lx = B.r00 * dx + B.r10 * dy + B.r20 * dz, ly = B.r01 * dx + B.r11 * dy + B.r21 * dz, lz = B.r02 * dx + B.r12 * dy + B.r22 * dz;
      for (let k = 0; k < X.length; k++) {
        const o = X[k];
        if (lx <= o[0] || lx >= o[3] || ly <= o[1] || ly >= o[4] || lz <= o[2] || lz >= o[5]) continue;
        // The way out is through the nearest side; down is no way out.
        let depth = o[3] - lx, nx = 1, ny = 0, nz = 0;
        if (lx - o[0] < depth) { depth = lx - o[0]; nx = -1; }
        if (o[5] - lz < depth) { depth = o[5] - lz; nx = 0; nz = 1; }
        if (lz - o[2] < depth) { depth = lz - o[2]; nx = 0; nz = -1; }
        if (o[4] - ly < depth) { depth = o[4] - ly; nx = 0; nz = 0; ny = 1; }
        const wx = B.r00 * nx + B.r01 * ny + B.r02 * nz, wy = B.r10 * nx + B.r11 * ny + B.r12 * nz, wz = B.r20 * nx + B.r21 * ny + B.r22 * nz;
        A.velAt(_p[0], _p[1], _p[2], _va); B.velAt(_p[0], _p[1], _p[2], _vb);
        const vx = _va[0] - _vb[0], vy = _va[1] - _vb[1], vz = _va[2] - _vb[2], vn = vx * wx + vy * wy + vz * wz;
        let N = PUSH.k * depth * (vn < 0 ? 1 : PUSH.back) - (vn < 0 ? PUSH.c * vn : 0);
        if (N > PUSH.most) N = PUSH.most;
        const tx = vx - vn * wx, ty = vy - vn * wy, tz = vz - vn * wz, f = PUSH.mu * N / (Math.sqrt(tx * tx + ty * ty + tz * tz) + 0.05);
        this._force(a, A, N * wx - f * tx, N * wy - f * ty, N * wz - f * tz);
        this._force(b, B, f * tx - N * wx, f * ty - N * wy, f * tz - N * wz);
        if (a.damage) a.damage.hit(p[0], p[1], p[2], N);
        if (b.damage) b.damage.hit(lx, ly, lz, N);
        break;
      }
    }
  }

  _force(e, b, fx, fy, fz) {
    const rx = _p[0] - b.px, ry = _p[1] - b.py, rz = _p[2] - b.pz, f = e.f;
    f[0] += fx; f[1] += fy; f[2] += fz;
    f[3] += ry * fz - rz * fy; f[4] += rz * fx - rx * fz; f[5] += rx * fy - ry * fx;
    e.hits++;
  }
}
