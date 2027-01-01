// Wheels that came off: where each rolls, bounces and comes to rest, until the truck is repaired. For the eye only. No truck feels
// them, so they are no part of the world or of a vehicle's state, and every page may have its own. (No drawing, runs under Node.)

import { Body } from './physics/body.js';
import { SURFACES, FLUIDS } from './surfaces.js';

const MASS = 38;                    // kg, tyre and rim
const STEP = 1 / 500, MOST = 0.1;   // seconds: one step of it, and the most that one frame moves it on
const G = 9.81;
const K = 7e4, C = 420;             // how hard the tyre is, N/m, and how much of a bounce it swallows, N s/m
const FREE = 4.5;                   // m/s: nothing throws it off faster than this, however deep it went in
const HOLD = 700;                   // N s/m: how fast the friction catches what slides slowly
const MU = 0.6, ROLLS = 2.2, SLOWS = 0.2;   // grip; its rolling resistance against that of a wheel under a truck; and the share of its speed it loses in a second besides
const TREAD = 0.15, WALL = 0.86;    // the tread is round: it stands on this much of its width, and at the sidewalls it is this much of its radius
const TREE = 4e4;                   // N/m against a trunk
const KICK = 1.8, UP = 1.2;         // m/s by which it leaves its hub, to the side and up
const STILL = 0.06, SOON = 0.5;     // slower than this (m/s, and rad/s at the rim) for this many seconds, it lies still

const _g = new Float64Array(3), _v = new Float64Array(3), _s = new Float64Array(3);

/** One wheel by itself: a cylinder with its axle along its own X, as the wheels are drawn. */
export class LooseWheel extends Body {
  constructor(ground, radius, width) {
    super(MASS, 0.75 * MASS * radius * radius, 0.42 * MASS * radius * radius, 0.42 * MASS * radius * radius);
    this.ground = ground; this.radius = radius; this.half = width / 2; this.left = 0; this.rested = 0; this.still = false; this.gone = false;
  }

  /** Off the hub of wheel w of vehicle v, just as it turned there. */
  leave(v, w) {
    const b = v.axles[w.axle].body, s = Math.sin(w.steer / 2), c = Math.cos(w.steer / 2), a = Math.sin(w.angle / 2), d = Math.cos(w.angle / 2);
    b.toWorld(w.lx, 0, 0, _v); this.px = _v[0]; this.py = _v[1]; this.pz = _v[2];
    // The hub's own turn, then the steering about Y, then the roll about X.
    const mul = (x, y, z, q) => { const { qx, qy, qz, qw } = this; this.qx = qw * x + qx * q + qy * z - qz * y; this.qy = qw * y - qx * z + qy * q + qz * x; this.qz = qw * z + qx * y - qy * x + qz * q; this.qw = qw * q - qx * x - qy * y - qz * z; };
    this.qx = b.qx; this.qy = b.qy; this.qz = b.qz; this.qw = b.qw; mul(0, s, 0, c); mul(a, 0, 0, d); this.updateR();
    b.velAt(this.px, this.py, this.pz, _v);
    this.vx = _v[0] + w.side * KICK * this.r00; this.vy = _v[1] + w.side * KICK * this.r10 + UP; this.vz = _v[2] + w.side * KICK * this.r20;
    this.wx = b.wx + w.omega * this.r00; this.wy = b.wy + w.omega * this.r10; this.wz = b.wz + w.omega * this.r20;
    return this;
  }

  /** Move it on by dt seconds. */
  update(dt) {
    if (this.still || this.gone) return;
    for (this.left = Math.min(MOST, this.left + dt); this.left >= STEP; this.left -= STEP) this.step(STEP);
    const fast = Math.hypot(this.vx, this.vy, this.vz) + this.radius * Math.hypot(this.wx, this.wy, this.wz);
    this.rested = fast < STILL ? this.rested + dt : 0;
    if (this.rested > SOON) { this.still = true; this.stop(); }
    if (!Number.isFinite(this.px + this.py + this.pz) || Math.max(Math.abs(this.px), Math.abs(this.pz)) > (this.ground.half || Infinity) - 2) this.gone = true;   // over the edge of the map
  }

  step(dt) {
    const T = this.ground, R = this.radius, H = this.half, ax = this.r00, ay = this.r10, az = this.r20;
    this.clearForces(G);
    T.probe(this.px, this.pz, _g);
    const nl = 1 / Math.sqrt(_g[1] * _g[1] + 1 + _g[2] * _g[2]), nx = -_g[1] * nl, ny = nl, nz = -_g[2] * nl;
    // The way from its middle to the lowest place of its rim. When it lies flat there is none, and any will do.
    const lean = nx * ax + ny * ay + nz * az; let dx = lean * ax - nx, dy = lean * ay - ny, dz = lean * az - nz, l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (l > 0.02) { dx /= l; dy /= l; dz /= l; } else { dx = this.r01; dy = this.r11; dz = this.r21; }
    const ex = ay * dz - az * dy, ey = az * dx - ax * dz, ez = ax * dy - ay * dx;
    let load = 0;
    for (let side = -1; side <= 1; side += 2) for (let k = 0; k < 5; k++) {   // two places it can roll on, and four round each sidewall that it can lie on
      const c = k === 0 || k === 4 ? 1 : k === 2 ? -1 : 0, s = k === 1 ? 1 : k === 3 ? -1 : 0, h = side * (k === 4 ? TREAD * H : H), r = k === 4 ? R : WALL * R;
      load += this.touch(this.px + h * ax + r * (c * dx + s * ex), this.py + h * ay + r * (c * dy + s * ey), this.pz + h * az + r * (c * dz + s * ez));
    }
    // A top loses its wobble. Fast ones need it besides: a step this coarse would feed the wobble, by half the square of the angle it goes round in one.
    const spin = this.wx * ax + this.wy * ay + this.wz * az, p = (this.ix / this.iy - 1) * spin, calm = this.iy * (0.3 + 0.6 * p * p * dt);
    this.addTorque(-calm * (this.wx - spin * ax), -calm * (this.wy - spin * ay), -calm * (this.wz - spin * az));
    this.fx -= SLOWS * MASS * this.vx; this.fz -= SLOWS * MASS * this.vz;
    if (load > 0) {   // what it rolls on slows it
      const surf = SURFACES[T.surfaceAt(this.px, this.pz, _s)], t = -Math.sign(spin) * Math.min(ROLLS * surf.crr * load * R, Math.abs(spin) * this.ix * 0.2 / dt);
      this.addTorque(t * ax, t * ay, t * az);
    }
    const kind = T.fluidAt(this.px, this.pz, _s);
    if (kind) {       // it is full of air, so it floats, and mud holds it
      const sub = Math.max(0, Math.min(1, (_s[0] - this.py) / (2 * H) + 0.5)), F = FLUIDS[kind], d = sub * (F.drag > 0 ? 260 : 45);
      if (sub > 0) { this.fx -= d * this.vx; this.fy += sub * 1.7 * MASS * G - 2 * d * this.vy; this.fz -= d * this.vz; this.addTorque(-d * 0.1 * this.wx, -d * 0.1 * this.wy, -d * 0.1 * this.wz); }
    }
    for (const p of T.propsNear(this.px, this.pz)) {
      const ux = this.px - p.x, uz = this.pz - p.z, far = Math.hypot(ux, uz);
      if (far < 1e-3 || this.py - R > p.y + p.h) continue;
      const along = Math.abs(ux * ax + uz * az) / far, deep = p.r + along * H + Math.sqrt(1 - Math.min(1, along * along)) * R - far;
      if (deep <= 0) continue;
      const vn = (this.vx * ux + this.vz * uz) / far, F = Math.max(0, TREE * Math.min(deep, 0.2) - 300 * vn) / far;
      this.fx += F * ux; this.fz += F * uz;
    }
    this.integrate(dt);
  }

  /** One point of its rim against the ground. Returns the load on it, newtons. */
  touch(x, y, z) {
    this.ground.probe(x, z, _g);
    const nl = 1 / Math.sqrt(_g[1] * _g[1] + 1 + _g[2] * _g[2]), deep = (_g[0] - y) * nl;
    if (deep <= 0) return 0;
    const nx = -_g[1] * nl, ny = nl, nz = -_g[2] * nl;
    this.velAt(x, y, z, _v);
    const vn = _v[0] * nx + _v[1] * ny + _v[2] * nz, N = (K * Math.min(deep, 0.15) - C * vn) * (vn > 0 ? 1 - vn / FREE : 1);
    if (N <= 0 || vn > FREE) return 0;
    const tx = _v[0] - vn * nx, ty = _v[1] - vn * ny, tz = _v[2] - vn * nz, f = Math.min(HOLD, MU * N / (Math.sqrt(tx * tx + ty * ty + tz * tz) + 1e-6));
    this.addForceAt(N * nx - f * tx, N * ny - f * ty, N * nz - f * tz, x, y, z);
    return N;
  }
}

/** The wheels that one truck has lost: list[i] is where wheel i is now, or null while it is on, or gone over the edge of the map. */
export class LooseWheels {
  constructor(vehicle) { this.v = vehicle; this.all = vehicle.wheels.map(() => null); this.list = vehicle.wheels.map(() => null); }

  /** After the truck has moved on by dt seconds. */
  update(dt) {
    const { v, all, list } = this, { radius, width } = v.cfg.tire;
    for (let i = 0; i < all.length; i++) {
      const w = v.wheels[i];
      if (!w.off) { all[i] = list[i] = null; continue; }
      if (!all[i]) all[i] = new LooseWheel(v.terrain, radius, width).leave(v, w); else all[i].update(dt);
      list[i] = all[i].gone ? null : all[i];
    }
  }

  /** The ground is another one now: those that lay still may not any more. */
  wake() { for (const w of this.all) if (w) { w.still = false; w.rested = 0; } }
}
