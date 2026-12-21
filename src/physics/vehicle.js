// The vehicle: a sprung chassis and two solid axles, each a full rigid body.
//
// Suspension   Every link is a stiff spring-damper between a chassis point and an axle point
//              (its rubber bushings), so roll centre, anti-squat, axle wrap and articulation
//              come from the link geometry instead of from tuning constants.
// Tyres        A fan of radial probes finds the envelope of the ground under each tyre, which gives
//              load, contact normal and contact point over ledges and rocks. Grip is a transient
//              brush model: the tread deflection is a state, so a parked truck is held by real
//              static friction and the slip curve appears by itself once the wheel rolls.
// Driveline    See drivetrain.js. Drive and brake torques react on the axle housings, and prop-shaft
//              torque twists axle against chassis, as on a real live axle.

import { Body } from './body.js';
import { Drivetrain, TRANSFER } from './drivetrain.js';
import { VEHICLE, ENV } from './config.js';
import { SURFACES, FLUIDS } from '../surfaces.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const FAN_N = 29, FAN_STEP = 6 * Math.PI / 180;
const fanC = new Float64Array(FAN_N), fanS = new Float64Array(FAN_N);
for (let k = 0; k < FAN_N; k++) { const th = (k - (FAN_N - 1) / 2) * FAN_STEP; fanC[k] = Math.cos(th); fanS[k] = Math.sin(th); }
const ROW_OFF = [-0.085, 0, 0.085], ROW_DR = [0.010, 0, 0.010];   // three probe rows across a crowned tread

const _A = new Float64Array(3), _B = new Float64Array(3), _VA = new Float64Array(3), _VB = new Float64Array(3);

// What getState and setState carry, by name. Everything else on a vehicle is worked out again by the next step.
const BODY_STATE = ['px', 'py', 'pz', 'qx', 'qy', 'qz', 'qw', 'vx', 'vy', 'vz', 'wx', 'wy', 'wz'];
const WHEEL_STATE = ['omega', 'angle', 'dx', 'dy', 'psi', 'absK', 'absTarget'];
const OWN_STATE = ['throttle', 'brake', 'handbrake', 'steerIn', 'steer', 'speed', 'time', '_dirT', 'reseats'], OWN_FLAGS = ['hold', 'abs', 'autoHold', 'aired'];
const DRIVE_STATE = ['transfer', 'gear', 'shiftT', 'cooldown', 'lockup', 'idleI'], DRIVE_FLAGS = ['lockF', 'lockR', 'manual', 'lockWanted', 'revCut', 'release'];
const NO_SHIFT = -99;   // stands for "no gear change under way" (drive.pending is null)

export class Vehicle {
  /** env: the world's gravity and air (ENV in config.js). */
  constructor(terrain, cfg = VEHICLE, env = ENV) {
    this.terrain = terrain; this.cfg = cfg; this.env = env;
    const ch = cfg.chassis;
    this.chassis = new Body(ch.mass, ch.ix, ch.iy, ch.iz);
    this.hullB = new Float64Array(ch.hull.length * 3);

    this.axles = cfg.axles.map((a) => {
      const mk = (cx, cy, cz, bx, by, bz, k, c) => ({ cx, cy, cz, bx, by, bz, k, c, L0: Math.hypot(cx - bx, cy - (a.y + by), cz - (a.z + bz)), len: 0, force: 0 });
      const struts = [1, -1].map((s) => {
        const st = mk(s * a.springX, a.y + a.springBy + a.springLen, a.z, s * a.springX, a.springBy, 0, a.k, 0);
        st.free = a.springLen + a.load / a.k; st.bump = a.springLen - a.bumpTravel; st.max = a.springLen + a.droopTravel;
        st.cBump = a.cBump; st.cReb = a.cReb; st.len = a.springLen;
        return st;
      });
      return {
        cfg: a, body: new Body(a.mass, a.ix, a.iy, a.iz), struts,
        links: a.links.map((l) => mk(l[0], l[1], l[2], l[3], l[4], l[5], cfg.linkK, cfg.linkC)),
        bristle: new Float64Array(a.ground.length * 3), roll: 0,
      };
    });

    this.wheels = [];
    for (let ai = 0; ai < 2; ai++) {
      for (const side of [1, -1]) {
        this.wheels.push({
          axle: ai, side, lx: side * cfg.track / 2,
          omega: 0, angle: 0, steer: 0, tq: 0,
          dx: 0, dy: 0, psi: 0,                 // tread deflection state and its saturation
          N: 0, Fx: 0, Fy: 0, defl: 0, vLong: 0, slip: 0, slide: 0, surf: 1, rut: 0, contact: false,
          fluid: 0, sub: 0, absK: 1, absTarget: 1,
          cx: 0, cy: 0, cz: 0, sx: 1, sy: 0, sz: 0, px: 0, py: 0, pz: 0, nx: 0, ny: 1, nz: 0,
        });
      }
    }

    this.drive = new Drivetrain(cfg);
    // What it is fitted with (cfg.features) decides how it starts: in 4H when it has that, and with ABS when it has it.
    const fit = cfg.features;
    if (!fit.transfer.includes(TRANSFER[this.drive.transfer])) this.drive.transfer = TRANSFER.indexOf(fit.transfer[0]);
    this.brakeTq = new Float64Array(4);
    this.throttle = 0; this.brake = 0; this.handbrake = 0; this.steerIn = 0; this.steer = 0;
    this.abs = fit.abs; this.autoHold = true; this.hold = false; this.aired = false;
    this.speed = 0; this.time = 0; this.scrape = 0; this.hullHits = 0; this.wading = 0;
    this._dirT = 0; this.reseats = 0;
    this.reset(0, 0, 0);
  }

  /** Put the truck on the ground at (x, z), nose towards heading (radians, 0 = +Z). */
  reset(x, z, heading) {
    const T = this.terrain, c = this.chassis, cfg = this.cfg;
    T.sample(x, z);
    let nx = -T.gx, ny = 1, nz = -T.gz;
    const nl = 1 / Math.hypot(nx, ny, nz); nx *= nl; ny *= nl; nz *= nl;
    let fx = Math.sin(heading), fy = 0, fz = Math.cos(heading);
    const d = fx * nx + fy * ny + fz * nz;
    fx -= d * nx; fy -= d * ny; fz -= d * nz;
    const fl = 1 / Math.hypot(fx, fy, fz); fx *= fl; fy *= fl; fz *= fl;
    const lx = ny * fz - nz * fy, ly = nz * fx - nx * fz, lz = nx * fy - ny * fx;   // left = up x forward
    const hgt = cfg.rideHeight + 0.03;
    c.px = x + nx * hgt; c.py = T.h + ny * hgt; c.pz = z + nz * hgt;
    c.setBasis(lx, ly, lz, nx, ny, nz, fx, fy, fz); c.stop();
    for (const ax of this.axles) {
      const b = ax.body;
      c.toWorld(0, ax.cfg.y, ax.cfg.z, _A);
      b.px = _A[0]; b.py = _A[1]; b.pz = _A[2];
      b.qx = c.qx; b.qy = c.qy; b.qz = c.qz; b.qw = c.qw; b.updateR(); b.stop();
      ax.bristle.fill(0);
    }
    for (const w of this.wheels) { w.omega = 0; w.dx = 0; w.dy = 0; w.psi = 0; w.absK = 1; w.tq = 0; }
    this.hullB.fill(0);
    this.drive.reset();
    this.throttle = 0; this.brake = 0; this.steer = 0; this.steerIn = 0; this.handbrake = 0;
  }

  /** Driver inputs, once per frame (the 'drive' command). fwd / back are the two pedals of a keyboard or pad (0..1). */
  applyDriver(fwd, back, steer, handbrake, dt) {
    const d = this.drive, v = this.speed;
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
    const c = this.chassis, cfg = this.cfg, g = this.env.gravity, W = this.wheels;
    this.speed = c.vx * c.r02 + c.vy * c.r12 + c.vz * c.r22;

    // Steering: lock is limited at speed to what the tyres could use, with Ackermann geometry.
    const v = Math.abs(this.speed), st = cfg.steer;
    const target = this.steerIn * Math.min(st.max, st.grip / (v * v + 1e-3) + 0.015);
    const rate = st.rate * dt * (this.steerIn === 0 ? 1.6 : 1);
    this.steer += clamp(target - this.steer, -rate, rate);
    const tn = Math.tan(this.steer), L = cfg.wheelbase, ht = cfg.track / 2;
    W[0].steer = Math.atan(L * tn / (L - ht * tn));
    W[1].steer = Math.atan(L * tn / (L + ht * tn));

    c.clearForces(g);
    this.scrape = 0; this.hullHits = 0; this.wading = 0;
    for (const ax of this.axles) {
      ax.body.clearForces(g);
      this._dislocated = false;
      for (const l of ax.links) this._link(ax.body, l);
      for (const s of ax.struts) this._strut(ax.body, s);
      ax.dislocated = this._dislocated;
      this._antiRoll(ax);
    }
    for (let i = 0; i < 4; i++) this._tyre(W[i], dt);

    const bc = cfg.body;
    this._contacts(c, cfg.chassis.hull, this.hullB, bc, dt);
    for (const ax of this.axles) this._contacts(ax.body, ax.cfg.ground, ax.bristle, bc, dt);
    this._trees();
    this._aeroAndWading();

    // Brakes with ABS, then the driveline.
    const bk = cfg.brakes, pedal = this.hold ? Math.max(this.brake, 0.5) : this.brake;
    const absOn = this.abs && this.drive.transfer !== 2 && pedal > 0.02 && !this.hold;
    for (let i = 0; i < 4; i++) {
      const w = W[i];
      let tq = pedal * (i < 2 ? bk.front : bk.rear);
      if (absOn) {
        const vl = Math.abs(w.vLong);
        if (vl > 2.5) {
          const s = (vl - Math.abs(w.omega) * cfg.tire.radius) / vl;
          if (s > 0.22) w.absTarget = 0.1; else if (s < 0.10) w.absTarget = 1;
        } else w.absTarget = 1;
        w.absK += (w.absTarget - w.absK) * Math.min(1, dt * (w.absTarget < w.absK ? 70 : 14));
        tq *= w.absK;
      } else { w.absK = 1; w.absTarget = 1; }
      if (i >= 2) tq += this.handbrake * bk.hand;
      this.brakeTq[i] = tq;
    }
    const d = this.drive;
    // In 4H the transfer case ties the rear wheels to the front ones, so a handbrake on the rear axle would have
    // to stop all four and locks none. Pulled on the move it lets the front axle go, as a rally car's does, and
    // the rear wheels lock. In low range, and at a crawl, the axles stay tied: there the handbrake is for holding.
    d.release = d.transfer === 1 && this.handbrake > 0.5 && c.vx * c.vx + c.vz * c.vz > 6;
    d.step(dt, W, this.throttle, this.brakeTq);

    // Reactions. A live axle housing takes the opposite of the torque its wheels receive, plus the
    // prop-shaft torque about the car's length. The chassis takes the opposite prop-shaft torque.
    const zx = c.r02, zy = c.r12, zz = c.r22;
    for (let ai = 0; ai < 2; ai++) {
      const b = this.axles[ai].body, Tc = d.carrier[ai], Tp = Tc / cfg.final;
      b.addTorque(-Tc * b.r00 - Tp * zx, -Tc * b.r10 - Tp * zy, -Tc * b.r20 - Tp * zz);
      c.addTorque(Tp * zx, Tp * zy, Tp * zz);
      for (let k = 0; k < 2; k++) { const w = W[ai * 2 + k], tb = d.brakeOut[ai * 2 + k]; b.addTorque(-tb * w.sx, -tb * w.sy, -tb * w.sz); }
    }
    const er = cfg.engine.inertia * d.dwe;   // the block rocks against a revving crankshaft
    c.addTorque(er * zx, er * zy, er * zz);

    c.integrate(dt);
    for (const ax of this.axles) { ax.body.integrate(dt); if (ax.dislocated) { this._reseat(ax); this.reseats++; } }
    for (let i = 0; i < 4; i++) W[i].angle += W[i].omega * dt;
    this.time += dt;
  }

  _link(b, l) {
    const c = this.chassis;
    c.toWorld(l.cx, l.cy, l.cz, _A); b.toWorld(l.bx, l.by, l.bz, _B);
    let dx = _B[0] - _A[0], dy = _B[1] - _A[1], dz = _B[2] - _A[2];
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz), il = 1 / len;
    dx *= il; dy *= il; dz *= il;
    c.velAt(_A[0], _A[1], _A[2], _VA); b.velAt(_B[0], _B[1], _B[2], _VB);
    const rate = (_VB[0] - _VA[0]) * dx + (_VB[1] - _VA[1]) * dy + (_VB[2] - _VA[2]) * dz;
    const F = -l.k * (len - l.L0) - l.c * rate;
    b.addForceAt(F * dx, F * dy, F * dz, _B[0], _B[1], _B[2]);
    c.addForceAt(-F * dx, -F * dy, -F * dz, _A[0], _A[1], _A[2]);
    l.len = len; l.force = F;
    if (Math.abs(len - l.L0) > 0.07) this._dislocated = true;
  }

  // A violent impact can stretch the bushings past where they would pull the axle back to the
  // right side of its links. Put the axle back under the chassis instead of letting it tangle.
  _reseat(ax) {
    const c = this.chassis, b = ax.body;
    c.toWorld(0, ax.cfg.y, ax.cfg.z, _A);
    b.px = _A[0]; b.py = _A[1]; b.pz = _A[2];
    b.qx = c.qx; b.qy = c.qy; b.qz = c.qz; b.qw = c.qw; b.updateR();
    c.velAt(_A[0], _A[1], _A[2], _VA);
    b.vx = _VA[0]; b.vy = _VA[1]; b.vz = _VA[2]; b.wx = c.wx; b.wy = c.wy; b.wz = c.wz;
  }

  // Coil-over strut: spring, digressive two-way damper, progressive bump stop and a droop limit.
  _strut(b, s) {
    const c = this.chassis, sc = this.cfg.strut;
    c.toWorld(s.cx, s.cy, s.cz, _A); b.toWorld(s.bx, s.by, s.bz, _B);
    let dx = _B[0] - _A[0], dy = _B[1] - _A[1], dz = _B[2] - _A[2];
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz), il = 1 / len;
    dx *= il; dy *= il; dz *= il;
    c.velAt(_A[0], _A[1], _A[2], _VA); b.velAt(_B[0], _B[1], _B[2], _VB);
    const rate = (_VB[0] - _VA[0]) * dx + (_VB[1] - _VA[1]) * dy + (_VB[2] - _VA[2]) * dz;   // > 0 extending
    let F = s.k * (s.free - len);
    if (F < 0) F = 0;
    if (rate < 0) F += s.cBump * (rate > -sc.knee ? -rate : sc.knee + (-rate - sc.knee) * sc.highSpeed);
    else F -= s.cReb * (rate < sc.rebKnee ? rate : sc.rebKnee + (rate - sc.rebKnee) * sc.rebHighSpeed);
    const xb = s.bump - len;
    if (xb > 0) {
      let stop = sc.kBump * xb + sc.kBump2 * xb * xb;
      const xh = xb - sc.hardAt;   // bump stop crushed flat: axle on the frame
      if (xh > 0) stop += sc.kHard * xh;
      if (rate < 0) stop -= (xh > 0 ? sc.cBumpStop + sc.cHard : sc.cBumpStop) * rate;
      else stop *= 1 - (1 - sc.stopReturn) * (rate < 0.1 ? rate * 10 : 1);   // a crushed stop pushes back weaker than it resisted
      F += stop;
    }
    const xd = len - s.max;
    if (xd > 0) F -= sc.kDroop * xd + (rate > 0 ? sc.cDroop * rate : 0);
    if (len < 0.09 || xd > 0.12) this._dislocated = true;
    b.addForceAt(F * dx, F * dy, F * dz, _B[0], _B[1], _B[2]);
    c.addForceAt(-F * dx, -F * dy, -F * dz, _A[0], _A[1], _A[2]);
    s.len = len; s.force = F;
  }

  _antiRoll(ax) {
    const c = this.chassis, b = ax.body;
    const zx = c.r02, zy = c.r12, zz = c.r22;
    const phi = Math.asin(clamp(b.r00 * c.r01 + b.r10 * c.r11 + b.r20 * c.r21, -1, 1));   // axle roll against the chassis
    const rate = (b.wx - c.wx) * zx + (b.wy - c.wy) * zy + (b.wz - c.wz) * zz;
    const tq = -(ax.cfg.kArb * phi + ax.cfg.cArb * rate);
    b.addTorque(tq * zx, tq * zy, tq * zz); c.addTorque(-tq * zx, -tq * zy, -tq * zz);
    ax.roll = phi;
  }

  _tyre(w, dt) {
    const b = this.axles[w.axle].body, T = this.terrain, tc = this.cfg.tire, R0 = tc.radius;
    const cx = b.px + b.r00 * w.lx, cy = b.py + b.r10 * w.lx, cz = b.pz + b.r20 * w.lx;
    const cd = Math.cos(w.steer), sd = Math.sin(w.steer);
    const sx = b.r00 * cd - b.r02 * sd, sy = b.r10 * cd - b.r12 * sd, sz = b.r20 * cd - b.r22 * sd;   // spin axis
    w.cx = cx; w.cy = cy; w.cz = cz; w.sx = sx; w.sy = sy; w.sz = sz;
    w.contact = false; w.N = 0; w.Fx = 0; w.Fy = 0; w.defl = 0; w.slide = 0; w.slip = 0;
    w.vLong = this.speed;
    w.tq = -0.4 * w.omega;   // bearing and seal drag

    // Wading: drag on the wheel, buoyancy of the air-filled tyre in water, churning losses.
    const ft = T.fluid(cx, cz);
    w.fluid = 0; w.sub = 0;
    if (ft !== 0) {
      const sub = clamp((T.fluidY - (cy - R0)) / (2 * R0), 0, 1);
      if (sub > 0) {
        const F = FLUIDS[ft];
        w.fluid = ft; w.sub = sub;
        b.velAt(cx, cy, cz, _VA);
        const vx = _VA[0], vy = _VA[1], vz = _VA[2], sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
        // (drag + dragV * speed) * sub either way. A fluid without the constant part is multiplied in the order the
        // first water model used, so that its runs still match the recorded baseline to the last bit.
        const k = F.drag === 0 ? F.dragV * sub * sp : (F.drag + F.dragV * sp) * sub;
        b.addForceAt(-k * vx, -k * vy + F.tyreLift * sub, -k * vz, cx, cy, cz);
        w.tq -= F.churn * sub * w.omega;
        if (sub > this.wading) this.wading = sub;
      }
    }

    // "Down" inside the wheel plane, and the matching forward direction.
    let dnx = sy * sx, dny = sy * sy - 1, dnz = sy * sz;
    let dl = Math.sqrt(dnx * dnx + dny * dny + dnz * dnz);
    if (dl < 0.25) { w.dx *= 0.9; w.dy *= 0.9; return; }   // wheel lying on its side: the sidewall points carry it
    const lean = dl < 0.5 ? (dl - 0.25) * 4 : 1;             // fade the tread out as the wheel goes over
    dl = 1 / dl; dnx *= dl; dny *= dl; dnz *= dl;
    T.sample(cx, cz);
    if (cy - T.h > R0 + 1.0) { w.dx *= 0.9; w.dy *= 0.9; return; }   // well clear of the ground
    const f0x = dny * sz - dnz * sy, f0y = dnz * sx - dnx * sz, f0z = dnx * sy - dny * sx;

    // Probe fan: every probe tip below the surface adds to the contact normal and contact point.
    let sw = 0, snx = 0, sny = 0, snz = 0, sa = 0, dmax = 0;
    for (let j = 0; j < 3; j++) {
      const o = ROW_OFF[j], R = R0 - ROW_DR[j];
      const bx = cx + o * sx, by = cy + o * sy, bz = cz + o * sz;
      for (let k = 0; k < FAN_N; k++) {
        const fc = fanC[k], fs = fanS[k];
        const ux = fc * dnx + fs * f0x, uy = fc * dny + fs * f0y, uz = fc * dnz + fs * f0z;
        const ty = by + R * uy;
        T.sample(bx + R * ux, bz + R * uz);
        const pen = T.h - ty;
        if (pen > 0) {
          const gx = T.gx, gz = T.gz, nl = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
          if (gx * nl * ux - nl * uy + gz * nl * uz > 0.1) {   // the probe meets the face from outside
            const dd = pen * nl;
            sw += dd; snx -= dd * gx * nl; sny += dd * nl; snz -= dd * gz * nl; sa += dd * o;
            if (dd > dmax) dmax = dd;
          }
        }
      }
    }
    if (sw <= 0) { w.dx *= 0.9; w.dy *= 0.9; return; }

    let nl = 1 / Math.sqrt(snx * snx + sny * sny + snz * snz);
    const nx = snx * nl, ny = sny * nl, nz = snz * nl;
    const defl = dmax < 0.35 ? dmax : 0.35;
    // Contact point: where the ground normal, taken inside the wheel plane, meets the tread.
    const ns = nx * sx + ny * sy + nz * sz;
    let qx = nx - ns * sx, qy = ny - ns * sy, qz = nz - ns * sz;
    const ql = Math.sqrt(qx * qx + qy * qy + qz * qz);
    if (ql < 0.2) { w.dx *= 0.9; w.dy *= 0.9; return; }
    qx /= ql; qy /= ql; qz /= ql;
    const a = sa / sw, rl = R0 - defl, re = R0 - defl / 3;
    const px = cx + a * sx - rl * qx, py = cy + a * sy - rl * qy, pz = cz + a * sz - rl * qz;

    const rx = px - b.px, ry = py - b.py, rz = pz - b.pz;
    const vx = b.vx + b.wy * rz - b.wz * ry, vy = b.vy + b.wz * rx - b.wx * rz, vz = b.vz + b.wx * ry - b.wy * rx;
    const aired = this.aired;
    const vn = vx * nx + vy * ny + vz * nz;
    let N = tc.k * (aired ? tc.airedK : 1) * defl - tc.c * vn;
    if (defl > tc.rimAt) N += tc.kRim * (defl - tc.rimAt) - (vn < 0 ? tc.cRim * vn : 0);
    N *= lean * lean * (3 - 2 * lean);
    if (N <= 0) { w.dx *= 0.9; w.dy *= 0.9; return; }
    if (N > 200000) N = 200000;

    // Rolling direction f = axis x normal, sideways direction l = normal x f.
    const fx = sy * qz - sz * qy, fy = sz * qx - sx * qz, fz = sx * qy - sy * qx;
    const lx = ny * fz - nz * fy, ly = nz * fx - nx * fz, lz = nx * fy - ny * fx;
    const Vx = vx * fx + vy * fy + vz * fz, Vy = vx * lx + vy * ly + vz * lz;
    const vsx = w.omega * re - Vx, vsy = -Vy;
    const vs = Math.sqrt(vsx * vsx + vsy * vsy);

    // The shape of a rut is in the ground the probes found. What the wheels before did to the surface is here.
    const si = T.surface(px, pz), S = SURFACES[si], rut = T.rut || 0, RS = S.rut;
    let grip = clamp(1 - 0.14 * (N / tc.N0 - 1), 0.66, 1.12);          // load sensitivity
    if (aired) grip *= 1 + S.air;
    if (rut > 0) grip *= 1 + (RS.mu - 1) * rut;
    if (w.fluid !== 0 && S.wets) grip *= FLUIDS[w.fluid].grip;          // wet
    const mu = (S.muK + (S.muS - S.muK) * Math.exp(-vs * w.psi * w.psi / S.vSt)) * grip;
    const Ck = S.ck * N, Ca = S.ca * N * (aired ? tc.airedCa : 1);

    // Tread deflection: fed by the slip velocity, washed out as fresh tread rolls into the patch.
    const roll = Math.abs(w.omega) * re * dt;
    w.dx = (w.dx + vsx * dt) / (1 + roll / tc.relaxX);
    w.dy = (w.dy + vsy * dt) / (1 + roll / tc.relaxY);
    let ex = Ck * w.dx / tc.relaxX, ey = Ca * w.dy / tc.relaxY, em = Math.sqrt(ex * ex + ey * ey);
    const lim = 3 * mu * N;
    let psi = em / lim;
    if (psi > 1) { const k = 1 / psi; w.dx *= k; w.dy *= k; ex *= k; ey *= k; em = lim; psi = 1; }   // whole patch slides
    w.psi = psi;
    let Fx = 0, Fy = 0;
    if (em > 1e-9) { const k = mu * N * psi * (3 - 3 * psi + psi * psi) / em; Fx = ex * k; Fy = ey * k; }   // brush model
    const vr = w.omega * re, cdm = Math.min(tc.shearDamp * N, 15000) / (1 + vr * vr * 0.16);
    Fx += cdm * vsx; Fy += cdm * vsy;
    const Fm = Math.sqrt(Fx * Fx + Fy * Fy), Fmax = mu * N;
    if (Fm > Fmax) { const k = Fmax / Fm; Fx *= k; Fy *= k; }

    // Load, grip and side force act at the contact point; the longitudinal force reaches the housing
    // at hub height, because its moment about the spin axis goes into the wheel instead.
    b.addForceAt(N * nx + Fx * fx + Fy * lx, N * ny + Fx * fy + Fy * ly, N * nz + Fx * fz + Fy * lz, px, py, pz);
    b.addTorque(sx * rl * Fx, sy * rl * Fx, sz * rl * Fx);
    const crr = S.crr * (aired ? 1.3 - 0.65 * S.soft : 1) * (1 + (RS.crr - 1) * rut);
    w.tq += -rl * Fx - crr * N * rl * Math.tanh(w.omega * 4);

    w.contact = true; w.N = N; w.Fx = Fx; w.Fy = Fy; w.defl = defl; w.surf = si; w.rut = rut; w.vLong = Vx;
    w.slip = vsx / Math.max(Math.abs(Vx), 1); w.slide = vs * psi * psi;
    w.px = px; w.py = py; w.pz = pz; w.nx = nx; w.ny = ny; w.nz = nz;
  }

  // Shell and axle housings against the ground: penalty normal force, bristle friction (true stick-slip).
  _contacts(b, pts, bristle, bc, dt) {
    const T = this.terrain;
    for (let i = 0, j = 0; i < pts.length; i++, j += 3) {
      const p = pts[i];
      b.toWorld(p[0], p[1], p[2], _A);
      T.sample(_A[0], _A[2]);
      const pen = T.h - _A[1];
      if (pen <= 0) { bristle[j] = 0; bristle[j + 1] = 0; bristle[j + 2] = 0; continue; }
      const gx = T.gx, gz = T.gz, nl = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
      const nx = -gx * nl, ny = nl, nz = -gz * nl;
      b.velAt(_A[0], _A[1], _A[2], _VA);
      const vn = _VA[0] * nx + _VA[1] * ny + _VA[2] * nz;
      let N = bc.k * Math.min(pen * nl, 0.5) - bc.c * vn;
      if (N <= 0) continue;
      if (N > 2.5e5) N = 2.5e5;
      const tx = _VA[0] - vn * nx, ty = _VA[1] - vn * ny, tz = _VA[2] - vn * nz;
      let ux = bristle[j] + tx * dt, uy = bristle[j + 1] + ty * dt, uz = bristle[j + 2] + tz * dt;
      const un = ux * nx + uy * ny + uz * nz;
      ux -= un * nx; uy -= un * ny; uz -= un * nz;
      let fx = -bc.kt * ux - bc.ct * tx, fy = -bc.kt * uy - bc.ct * ty, fz = -bc.kt * uz - bc.ct * tz;
      const fm = Math.sqrt(fx * fx + fy * fy + fz * fz), fmax = bc.mu * N;
      if (fm > fmax) {
        const k = fmax / fm; fx *= k; fy *= k; fz *= k; ux *= k; uy *= k; uz *= k;
        this.scrape += Math.sqrt(tx * tx + ty * ty + tz * tz) * N * 1e-4;
      }
      bristle[j] = ux; bristle[j + 1] = uy; bristle[j + 2] = uz;
      b.addForceAt(N * nx + fx, N * ny + fy, N * nz + fz, _A[0], _A[1], _A[2]);
      this.hullHits++;
    }
  }

  _trees() {
    const T = this.terrain, c = this.chassis, pts = this.cfg.chassis.perimeter, tr = this.cfg.trees;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      c.toWorld(p[0], p[1], p[2], _A);
      const list = T.treesNear(_A[0], _A[2]);
      for (let k = 0; k < list.length; k++) {
        const t = list[k], dx = _A[0] - t.x, dz = _A[2] - t.z, d2 = dx * dx + dz * dz;
        if (d2 >= t.r * t.r || d2 < 1e-6 || _A[1] > t.y + t.h * t.solid) continue;   // above the trunk: only branches there
        const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
        c.velAt(_A[0], _A[1], _A[2], _VA);
        const vn = _VA[0] * nx + _VA[2] * nz;
        const N = Math.max(0, tr.k * (t.r - d) - tr.c * vn);
        const tx = _VA[0] - vn * nx, tz = _VA[2] - vn * nz, tl = Math.sqrt(tx * tx + tz * tz) + 0.05, f = tr.mu * N / tl;
        c.addForceAt(N * nx - f * tx, 0, N * nz - f * tz, _A[0], _A[1], _A[2]);
        this.scrape += Math.abs(vn) * N * 2e-4;
      }
    }
  }

  _aeroAndWading() {
    const c = this.chassis, ch = this.cfg.chassis, T = this.terrain, env = this.env;
    const sp = Math.sqrt(c.vx * c.vx + c.vy * c.vy + c.vz * c.vz), k = 0.5 * env.airDensity * ch.cdA * sp;
    c.fx -= k * c.vx; c.fy -= k * c.vy; c.fz -= k * c.vz;
    for (let i = 0; i < ch.floats.length; i++) {
      const p = ch.floats[i];
      c.toWorld(p[0], p[1], p[2], _A);
      const ft = T.fluid(_A[0], _A[2]);
      if (ft === 0) continue;
      const hs = clamp(T.fluidY - _A[1], 0, ch.floatHeight);
      if (hs <= 0) continue;
      c.velAt(_A[0], _A[1], _A[2], _VA);
      const v = Math.sqrt(_VA[0] * _VA[0] + _VA[1] * _VA[1] + _VA[2] * _VA[2]);
      const F = FLUIDS[ft];
      const lift = F.hullLift * env.gravity * ch.floatArea * hs * ch.floatLeak;
      const kd = (F.hullDrag + F.hullDragV * v) * hs;
      c.addForceAt(-kd * _VA[0], lift - kd * _VA[1], -kd * _VA[2], _A[0], _A[1], _A[2]);
      this.wading = 1;
    }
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
      + OWN_STATE.length + OWN_FLAGS.length + this.drive.w.length + this.drive.lam.length + DRIVE_STATE.length + DRIVE_FLAGS.length + 1;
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
  }

  // --- readouts ------------------------------------------------------------------------------

  get kmh() { return this.speed * 3.6; }
  /** Pitch (nose up positive) and roll (left side up positive) in radians. */
  get pitch() { return Math.asin(clamp(this.chassis.r12, -1, 1)); }
  get roll() { return Math.asin(clamp(this.chassis.r10, -1, 1)); }
  get heading() { return Math.atan2(this.chassis.r02, this.chassis.r22); }
  get upsideDown() { return this.chassis.r11 < 0.15; }
}
