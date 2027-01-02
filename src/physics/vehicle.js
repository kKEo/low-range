// The vehicle: a sprung chassis and two solid axles, each a full rigid body, and the wheels on them.
//
// The vehicle holds the bodies, what they carry from step to step, and the order of the step. What happens in
// a step is done by its parts (components.js): steering, each axle's links and springs, the tyres, the body's
// contacts, trees, air, wading, brakes and the driveline. Each part adds its forces; then the bodies move.
// Which wheels steer, which carry the handbrake and how the brake force is split come from the config, so
// nothing here counts wheels.
//
// Suspension   Every link is a stiff spring-damper between a chassis point and an axle point
//              (its rubber bushings), so roll centre, anti-squat, axle wrap and articulation
//              come from the link geometry instead of from tuning constants.
// Tyres        A fan of radial probes finds the envelope of the ground under each tyre, which gives
//              load, contact normal and contact point over ledges and rocks. Grip is the tyre model's
//              part (tyres.js): by default a transient brush model, in which the tread deflection is a
//              state, so a parked truck is held by real static friction.
// Driveline    See drivetrain.js. Drive and brake torques react on the axle housings, and prop-shaft
//              torque twists axle against chassis, as on a real live axle.

import { Body } from './body.js';
import { Drivetrain, TRANSFER } from './drivetrain.js';
import { VEHICLE, ENV } from './config.js';
import { buildParts } from './components.js';
import { checkGround } from './ground.js';
import { place, SETTLE } from './recovery.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const _A = new Float64Array(3), _G = new Float64Array(3);

// What getState and setState carry, by name. Everything else on a vehicle is worked out again by the next step.
const BODY_STATE = ['px', 'py', 'pz', 'qx', 'qy', 'qz', 'qw', 'vx', 'vy', 'vz', 'wx', 'wy', 'wz'];
const WHEEL_STATE = ['omega', 'angle', 'dx', 'dy', 'psi', 'absK', 'absTarget'];
const OWN_STATE = ['throttle', 'brake', 'handbrake', 'steerIn', 'steer', 'speed', 'time', '_dirT', 'reseats'], OWN_FLAGS = ['hold', 'abs', 'autoHold', 'aired'];
const DRIVE_STATE = ['transfer', 'gear', 'shiftT', 'cooldown', 'lockup', 'idleI'], DRIVE_FLAGS = ['lockF', 'lockR', 'manual', 'lockWanted', 'revCut', 'release'];
const NO_SHIFT = -99;   // stands for "no gear change under way" (drive.pending is null)

export class Vehicle {
  /** terrain: the ground to drive on (see ground.js). env: the world's gravity, air and tuning (ENV in config.js). */
  constructor(terrain, cfg = VEHICLE, env = ENV) {
    this.terrain = checkGround(terrain); this.cfg = cfg; this.env = env;
    const ch = cfg.chassis;
    this.chassis = new Body(ch.mass, ch.ix, ch.iy, ch.iz);
    this.hullB = new Float64Array(ch.hull.length * 3);

    this.axles = cfg.axles.map((a) => {
      const mk = (cx, cy, cz, bx, by, bz, k, c) => ({ cx, cy, cz, bx, by, bz, k, c, L0: Math.hypot(cx - bx, cy - (a.y + by), cz - (a.z + bz)), len: 0, force: 0 });
      const struts = [1, -1].map((s) => {
        const st = mk(s * a.springX, a.y + a.springBy + a.springLen, a.z, s * a.springX, a.springBy, 0, a.k, 0);
        st.free = a.springLen + a.load / a.k; st.bump = a.springLen - a.bumpTravel; st.max = a.springLen + a.droopTravel;
        st.cBump = a.cBump; st.cReb = a.cReb; st.len = a.springLen;
        st.give = 1; st.damps = 1;   // the share of its stiffness and damping that is left (damage.js)
        return st;
      });
      return {
        cfg: a, body: new Body(a.mass, a.ix, a.iy, a.iz), struts,
        links: a.links.map((l) => mk(l[0], l[1], l[2], l[3], l[4], l[5], cfg.linkK, cfg.linkC)),
        bristle: new Float64Array(a.ground.length * 3), roll: 0, dislocated: false, wheels: [],
      };
    });

    // Two wheels on every axle, left first. Where each one's brake torque comes from: the front axle has the
    // front brakes, every other the rear ones, and the handbrake works on the rear-most axle.
    this.wheels = [];
    const bk = cfg.brakes, last = this.axles.length - 1;
    for (let ai = 0; ai < this.axles.length; ai++) {
      for (const side of [1, -1]) {
        const w = {
          i: this.wheels.length, axle: ai, side, lx: side * cfg.track / 2,
          steers: !!cfg.axles[ai].steer, brakeMax: ai === 0 ? bk.front : bk.rear, handMax: ai === last ? bk.hand : 0,
          omega: 0, angle: 0, steer: 0, tq: 0, off: false,   // off: it has come off (damage.js)
          dx: 0, dy: 0, psi: 0,                 // tread deflection state and its saturation
          N: 0, Fx: 0, Fy: 0, defl: 0, vLong: 0, slip: 0, slide: 0, surf: 1, rut: 0, contact: false,
          fluid: 0, sub: 0, level: 0, mud: 0, thin: -1,   // what it stands in, the share of it under, and the level of that; in a muddy rut how deep that is and how thin
          absK: 1, absTarget: 1,
          cx: 0, cy: 0, cz: 0, sx: 1, sy: 0, sz: 0, px: 0, py: 0, pz: 0, nx: 0, ny: 1, nz: 0,
        };
        this.wheels.push(w); this.axles[ai].wheels.push(w);
      }
    }

    this.drive = new Drivetrain(cfg);
    // What it is fitted with (cfg.features) decides how it starts: in 4H when it has that, and with ABS when it has it.
    const fit = cfg.features;
    if (!fit.transfer.includes(TRANSFER[this.drive.transfer])) this.drive.transfer = TRANSFER.indexOf(fit.transfer[0]);
    this.brakeTq = new Float64Array(this.wheels.length);
    this.throttle = 0; this.brake = 0; this.handbrake = 0; this.steerIn = 0; this.steer = 0;
    this.abs = fit.abs; this.autoHold = true; this.hold = false; this.aired = false;
    this.speed = 0; this.time = 0; this.scrape = 0; this.hullHits = 0; this.wading = 0;
    this._dirT = 0; this.reseats = 0;
    // The parts of the step, in the order they run, and those of them with something to put right after the bodies moved.
    this.parts = []; this.afterParts = [];
    for (const part of buildParts(this)) this.addPart(part);
    this.reset(0, 0, 0);
  }

  /**
   * Add a part to the step: anything with apply(dt), and after(dt) if it needs it (see components.js). It runs
   * after the parts already there. A part that carries something from step to step keeps it in `state`, a
   * Float64Array, and getState and setState then carry it too.
   */
  addPart(part) {
    this.parts.push(part);
    if (typeof part.after === 'function') this.afterParts.push(part);
    return part;
  }

  /** Put the truck on the ground at (x, z), nose towards heading (radians, 0 = +Z), with every part whole. */
  reset(x, z, heading) {
    const T = this.terrain, cfg = this.cfg;
    T.probe(x, z, _G);
    let nx = -_G[1], ny = 1, nz = -_G[2];
    const nl = 1 / Math.hypot(nx, ny, nz); nx *= nl; ny *= nl; nz *= nl;
    let fx = Math.sin(heading), fy = 0, fz = Math.cos(heading);
    const d = fx * nx + fy * ny + fz * nz;
    fx -= d * nx; fy -= d * ny; fz -= d * nz;
    const fl = 1 / Math.hypot(fx, fy, fz); fx *= fl; fy *= fl; fz *= fl;
    const hgt = cfg.rideHeight + 0.03;
    this._put(x + nx * hgt, _G[0] + ny * hgt, z + nz * hgt, nx, ny, nz, fx, fy, fz);
  }

  // Put the truck down, whole and at rest: its middle at (x, y, z), its roof towards n and its nose towards f, which are 1 long and square to each other.
  _put(x, y, z, nx, ny, nz, fx, fy, fz) {
    const c = this.chassis;
    const lx = ny * fz - nz * fy, ly = nz * fx - nx * fz, lz = nx * fy - ny * fx;   // left = up x forward
    c.px = x; c.py = y; c.pz = z;
    c.setBasis(lx, ly, lz, nx, ny, nz, fx, fy, fz); c.stop();
    for (const ax of this.axles) {
      const b = ax.body;
      c.toWorld(0, ax.cfg.y, ax.cfg.z, _A);
      b.px = _A[0]; b.py = _A[1]; b.pz = _A[2];
      b.qx = c.qx; b.qy = c.qy; b.qz = c.qz; b.qw = c.qw; b.updateR(); b.stop();
      ax.bristle.fill(0);
    }
    for (const w of this.wheels) { w.omega = 0; w.dx = 0; w.dy = 0; w.psi = 0; w.absK = 1; w.tq = 0; }
    for (const part of this.parts) if (part.state) part.state.fill(0);
    this.damage.refresh();
    this.hullB.fill(0);
    this.drive.reset();
    this.throttle = 0; this.brake = 0; this.steer = 0; this.steerIn = 0; this.handbrake = 0;
  }

  /**
   * Back on its wheels, whole again, and unhurt by it: where it is, or at the nearest place where it can stand (recovery.js). It is held there for
   * as long as the repair takes, and a whole truck for as long as a scratch does. Returns false while it is held already: asked for twice, nothing is faster.
   */
  recover() {
    const R = this.recovery;
    if (R.wait > 0) return false;
    const wait = Math.max(SETTLE, this.damage.repair), p = place(this);
    this._put(p.x, p.y, p.z, p.nx, p.ny, p.nz, p.fx, p.fy, p.fz);
    R.wait = wait;
    return true;
  }

  /** Driver inputs, once per frame (the 'drive' command). fwd / back are the two pedals of a keyboard or pad (0..1). */
  applyDriver(fwd, back, steer, handbrake, dt) {
    const d = this.drive, v = this.speed;
    if (this.recovery.wait > 0) { fwd = 0; back = 0; steer = 0; handbrake = 1; }   // it is being repaired
    let thr = fwd, brk = back;
    if (!d.manual) {
      // Automatic: holding "back" at a standstill selects reverse, holding "forward" selects drive.
      if (d.gear === -1) { thr = back; brk = fwd; }
      const want = d.gear >= 1 ? (back > 0.1 && fwd < 0.1 && v < 0.5 ? -1 : 0) : (fwd > 0.1 && back < 0.1 && v > -0.5 ? 1 : 0);
      if (want !== 0) { this._dirT += dt; if (this._dirT > 0.25) { d.select(want); this._dirT = 0; } } else this._dirT = 0;
    }
    this.throttle += clamp(thr - this.throttle, -dt * 6, dt * 3.5);
    this.brake += clamp(brk - this.brake, -dt * 8, dt * 5);
    this.steerIn = clamp(steer, -1, 1);
    this.handbrake = handbrake;
    this.hold = this.autoHold && thr < 0.02 && Math.abs(v) < 0.35;
  }

  /** One fixed step of dt seconds (ENV.substep). The world calls this; see World.update for the frame clock. */
  step(dt) {
    const c = this.chassis, g = this.env.gravity, axles = this.axles, W = this.wheels, parts = this.parts, after = this.afterParts;
    this.speed = c.vx * c.r02 + c.vy * c.r12 + c.vz * c.r22;
    c.clearForces(g);
    for (let i = 0; i < axles.length; i++) axles[i].body.clearForces(g);
    this.scrape = 0; this.hullHits = 0; this.wading = 0;

    for (let i = 0; i < parts.length; i++) parts[i].apply(dt);

    c.integrate(dt);
    for (let i = 0; i < axles.length; i++) axles[i].body.integrate(dt);
    for (let i = 0; i < after.length; i++) after[i].after(dt);
    for (let i = 0; i < W.length; i++) W[i].angle += W[i].omega * dt;
    this.time += dt;
  }

  // --- state ---------------------------------------------------------------------------------
  // The whole vehicle as a flat list of numbers: the three bodies, the wheels, the tyre tread, the contact
  // bristles, the pedals and switches, and the driveline. A vehicle given the state of another, on the same
  // ground and with the same inputs, drives on exactly as that one does. This is what a replay, a network
  // correction or a hot reload needs. Not for the step itself: these two make closures, so call them per
  // frame at most.

  /** How many numbers the state of this vehicle takes. It depends on its body and axles, not on where it is. */
  get stateSize() {
    return BODY_STATE.length * (1 + this.axles.length) + this.axles.reduce((n, a) => n + a.bristle.length, 0) + this.hullB.length + WHEEL_STATE.length * this.wheels.length
      + OWN_STATE.length + OWN_FLAGS.length + this.drive.w.length + this.drive.lam.length + DRIVE_STATE.length + DRIVE_FLAGS.length + 1
      + this.parts.reduce((n, p) => n + (p.state ? p.state.length : 0), 0);
  }

  /** The state, written into `out` (a Float64Array of stateSize numbers) or into a new one. */
  getState(out = new Float64Array(this.stateSize)) {
    this._state(out, false);
    return out;
  }

  /** Take over a state made by getState on a vehicle of the same build. Throws an Error that says what to do when it does not fit. */
  setState(s) {
    const n = s ? s.length : 0;
    if (n !== this.stateSize) throw new Error(`This vehicle state holds ${n} numbers, but this vehicle takes ${this.stateSize}: it was saved from a vehicle with another body or driveline. Put the truck down with reset(x, z, heading) instead.`);
    this._state(s, true);
    this.chassis.updateR();
    for (const ax of this.axles) ax.body.updateR();
    this.damage.refresh();
  }

  _state(s, put) {
    let n = 0;
    const num = (o, keys) => { for (const k of keys) { if (put) o[k] = s[n]; else s[n] = o[k]; n++; } };
    const flag = (o, keys) => { for (const k of keys) { if (put) o[k] = s[n] !== 0; else s[n] = o[k] ? 1 : 0; n++; } };
    const list = (a) => { for (let i = 0; i < a.length; i++, n++) { if (put) a[i] = s[n]; else s[n] = a[i]; } };
    const d = this.drive;
    num(this.chassis, BODY_STATE);
    for (const ax of this.axles) { num(ax.body, BODY_STATE); list(ax.bristle); }
    list(this.hullB);
    for (const w of this.wheels) num(w, WHEEL_STATE);
    num(this, OWN_STATE); flag(this, OWN_FLAGS);
    list(d.w); list(d.lam); num(d, DRIVE_STATE); flag(d, DRIVE_FLAGS);
    if (put) d.pending = s[n] === NO_SHIFT ? null : s[n]; else s[n] = d.pending === null ? NO_SHIFT : d.pending;
    n++;
    for (const part of this.parts) if (part.state) list(part.state);   // what added parts carry
  }

  // --- readouts ------------------------------------------------------------------------------

  get kmh() { return this.speed * 3.6; }
  /** Pitch (nose up positive) and roll (left side up positive) in radians. */
  get pitch() { return Math.asin(clamp(this.chassis.r12, -1, 1)); }
  get roll() { return Math.asin(clamp(this.chassis.r10, -1, 1)); }
  get heading() { return Math.atan2(this.chassis.r02, this.chassis.r22); }
  get upsideDown() { return this.chassis.r11 < 0.15; }
}
