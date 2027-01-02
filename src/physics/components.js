// The parts of a vehicle's step. Each part adds its forces to the bodies; the vehicle then moves the bodies
// on (see Vehicle.step). A part is a class with:
//   apply(dt)   add this part's forces and torques for one step of dt seconds
//   after(dt)   optional: put something right once the bodies have moved
//   state       optional: a Float64Array of what the part carries from step to step (see Vehicle.getState)
// buildParts gives the parts of a truck on two solid axles, in the order they run. A winch, a trailer hitch or
// another suspension is a new part, added with vehicle.addPart, not an edit to the step.
// The step runs a thousand times a second: no objects or arrays may be made in apply or after.

import { SURFACES, FLUIDS } from '../surfaces.js';
import { TYRE_MODELS } from './tyres.js';
import { Damage, WHEEL, SPRING, STEERING } from './damage.js';
import { Recovery } from './recovery.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const FAN_N = 29, FAN_STEP = 6 * Math.PI / 180;
const fanC = new Float64Array(FAN_N), fanS = new Float64Array(FAN_N);
for (let k = 0; k < FAN_N; k++) { const th = (k - (FAN_N - 1) / 2) * FAN_STEP; fanC[k] = Math.cos(th); fanS[k] = Math.sin(th); }
const ROW_OFF = [-0.085, 0, 0.085], ROW_DR = [0.010, 0, 0.010];   // three probe rows across a crowned tread

const _A = new Float64Array(3), _B = new Float64Array(3), _VA = new Float64Array(3), _VB = new Float64Array(3);
const _G = new Float64Array(3);   // what the ground answers (see ground.js)

/** How strongly a fluid resists being stirred against its row in FLUIDS: 1, but for mud in a rut, which is stiffer or thinner. */
const stir = (F, thin) => (thin >= 0 && F.rut ? F.rut.stir[0] * Math.pow(F.rut.stir[1] / F.rut.stir[0], thin) : 1);

/** Steering: lock is limited at speed to what the tyres could use, with Ackermann geometry on every axle that steers. */
export class Steering {
  constructor(v) { this.v = v; this.wheels = v.wheels.filter((w) => w.steers); }

  apply(dt) {
    const v = this.v, cfg = v.cfg, st = cfg.steer, speed = Math.abs(v.speed), W = this.wheels;
    const target = v.steerIn * Math.min(st.max, st.grip / (speed * speed + 1e-3) + 0.015);
    const rate = st.rate * dt * (v.steerIn === 0 ? 1.6 : 1);
    v.steer += clamp(target - v.steer, -rate, rate);
    const pull = v.damage.pull, tn = Math.tan(pull === 0 ? v.steer : v.steer + pull), L = cfg.wheelbase, ht = cfg.track / 2;
    for (let i = 0; i < W.length; i++) W[i].steer = Math.atan(L * tn / (L - W[i].side * ht * tn));
    if (v.damage.broken >> STEERING & 1) v.wheels[0].steer = v.damage.loose;
  }
}

/**
 * One solid axle and what holds it: every link is a stiff spring-damper between a chassis point and an axle
 * point (its rubber bushings), two coil-over struts carry the weight, and an anti-roll bar ties axle roll to
 * the chassis. Roll centre, anti-squat, axle wrap and articulation come from the link geometry.
 *
 * Past the bump stops the tyres meet the wheel arches. The links and struts alone would also hold an axle that has gone
 * round them, up through the frame, and the truck would be left with its wheels inside the body: the arches stop it on the way.
 */
export class SolidAxle {
  constructor(v, ax) { this.v = v; this.ax = ax; this.at = v.axles.indexOf(ax); this.stretched = false; }

  apply() {
    const ax = this.ax, b = ax.body, links = ax.links, struts = ax.struts;
    this.stretched = false;
    for (let i = 0; i < links.length; i++) this.link(b, links[i]);
    for (let i = 0; i < struts.length; i++) { this.strut(b, struts[i]); this.v.damage.load(SPRING + 2 * this.at + i, struts[i].force); }
    for (let i = 0; i < ax.wheels.length; i++) this.arch(b, ax.wheels[i]);
    ax.dislocated = this.stretched;
    this.antiRoll();
  }

  // A violent impact can stretch the bushings past where they would pull the axle back to the
  // right side of its links. Put the axle back under the chassis instead of letting it tangle.
  after() {
    const ax = this.ax;
    if (!ax.dislocated) return;
    const c = this.v.chassis, b = ax.body;
    c.toWorld(0, ax.cfg.y, ax.cfg.z, _A);
    b.px = _A[0]; b.py = _A[1]; b.pz = _A[2];
    b.qx = c.qx; b.qy = c.qy; b.qz = c.qz; b.qw = c.qw; b.updateR();
    c.velAt(_A[0], _A[1], _A[2], _VA);
    b.vx = _VA[0]; b.vy = _VA[1]; b.vz = _VA[2]; b.wx = c.wx; b.wy = c.wy; b.wz = c.wz;
    this.v.reseats++; this.v.damage.torn(this.at);
  }

  link(b, l) {
    const c = this.v.chassis;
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
    if (Math.abs(len - l.L0) > 0.07) this.stretched = true;
  }

  // Coil-over strut: spring, digressive two-way damper, progressive bump stop and a droop limit.
  strut(b, s) {
    const c = this.v.chassis, sc = this.v.cfg.strut;
    c.toWorld(s.cx, s.cy, s.cz, _A); b.toWorld(s.bx, s.by, s.bz, _B);
    let dx = _B[0] - _A[0], dy = _B[1] - _A[1], dz = _B[2] - _A[2];
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz), il = 1 / len;
    dx *= il; dy *= il; dz *= il;
    c.velAt(_A[0], _A[1], _A[2], _VA); b.velAt(_B[0], _B[1], _B[2], _VB);
    const rate = (_VB[0] - _VA[0]) * dx + (_VB[1] - _VA[1]) * dy + (_VB[2] - _VA[2]) * dz;   // > 0 extending
    let F = s.k * s.give * (s.free - len);
    if (F < 0) F = 0;
    if (rate < 0) F += s.cBump * s.damps * (rate > -sc.knee ? -rate : sc.knee + (-rate - sc.knee) * sc.highSpeed);
    else F -= s.cReb * s.damps * (rate < sc.rebKnee ? rate : sc.rebKnee + (rate - sc.rebKnee) * sc.rebHighSpeed);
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
    if (len < 0.09 || xd > 0.12) this.stretched = true;
    b.addForceAt(F * dx, F * dy, F * dz, _B[0], _B[1], _B[2]);
    c.addForceAt(-F * dx, -F * dy, -F * dz, _A[0], _A[1], _A[2]);
    s.len = len; s.force = F;
  }

  // The wheel's height is measured along the body's own up, and the arch pushes that way alone: it has no far side for a wheel to get to.
  arch(b, w) {
    const c = this.v.chassis, ux = c.r01, uy = c.r11, uz = c.r21;
    b.toWorld(w.lx, 0, 0, _B);
    const x = (_B[0] - c.px) * ux + (_B[1] - c.py) * uy + (_B[2] - c.pz) * uz - this.ax.cfg.y - this.v.cfg.archRoom;
    if (x <= 0) return;
    const ac = this.v.cfg.arch;
    c.velAt(_B[0], _B[1], _B[2], _VA); b.velAt(_B[0], _B[1], _B[2], _VB);
    const rate = (_VB[0] - _VA[0]) * ux + (_VB[1] - _VA[1]) * uy + (_VB[2] - _VA[2]) * uz;   // > 0 further in
    const F = rate > 0 ? ac.k * x + ac.c * rate : ac.k * x * ac.back;
    b.addForceAt(-F * ux, -F * uy, -F * uz, _B[0], _B[1], _B[2]);
    c.addForceAt(F * ux, F * uy, F * uz, _B[0], _B[1], _B[2]);
    this.v.damage.load(SPRING + w.i, F);   // what a tyre takes in its arch, the spring beside it takes as well
  }

  antiRoll() {
    const ax = this.ax, c = this.v.chassis, b = ax.body;
    const zx = c.r02, zy = c.r12, zz = c.r22;
    const phi = Math.asin(clamp(b.r00 * c.r01 + b.r10 * c.r11 + b.r20 * c.r21, -1, 1));   // axle roll against the chassis
    const rate = (b.wx - c.wx) * zx + (b.wy - c.wy) * zy + (b.wz - c.wz) * zz;
    const tq = -(ax.cfg.kArb * phi + ax.cfg.cArb * rate);
    b.addTorque(tq * zx, tq * zy, tq * zz); c.addTorque(-tq * zx, -tq * zy, -tq * zz);
    ax.roll = phi;
  }
}

/**
 * The tyres. A fan of radial probes finds the envelope of the ground under each tyre, which gives load,
 * contact normal and contact point over ledges and rocks. What the tread then does with the slip is the
 * tyre model's part (tyres.js). Wading drag and buoyancy on the wheel are here too.
 */
export class Tyres {
  constructor(v) {
    this.v = v; this.hub = { r: 0.165, mu: 1 };   // the brake disc, which is the lowest part of a hub without a wheel, and how it drags
    this.model = new TYRE_MODELS[v.cfg.tire.model](v.cfg.tire);
    this.k = { N: 0, Vx: 0, vsx: 0, vsy: 0, vs: 0, re: 0, grip: 0, S: null, aired: false, Fx: 0, Fy: 0 };   // the contact, for the model
  }

  apply(dt) {
    const W = this.v.wheels;
    for (let i = 0; i < W.length; i++) this.wheel(W[i], dt);
  }

  wheel(w, dt) {
    const v = this.v, b = v.axles[w.axle].body, T = v.terrain, tc = v.cfg.tire, R0 = tc.radius, model = this.model;
    const cx = b.px + b.r00 * w.lx, cy = b.py + b.r10 * w.lx, cz = b.pz + b.r20 * w.lx;
    const cd = Math.cos(w.steer), sd = Math.sin(w.steer);
    const sx = b.r00 * cd - b.r02 * sd, sy = b.r10 * cd - b.r12 * sd, sz = b.r20 * cd - b.r22 * sd;   // spin axis
    w.cx = cx; w.cy = cy; w.cz = cz; w.sx = sx; w.sy = sy; w.sz = sz;
    w.contact = false; w.N = 0; w.Fx = 0; w.Fy = 0; w.defl = 0; w.slide = 0; w.slip = 0;
    w.vLong = v.speed;
    w.tq = -0.4 * w.omega;   // bearing and seal drag
    if (w.off) { this.bare(w); return; }

    // Wading: drag on the wheel, buoyancy of the air-filled tyre in water, churning losses.
    _G[1] = -1;
    const ft = T.fluidAt(cx, cz, _G);
    w.fluid = 0; w.sub = 0; w.mud = 0; w.thin = -1;
    if (ft !== 0) {
      const sub = clamp((_G[0] - (cy - R0)) / (2 * R0), 0, 1);
      if (sub > 0) {
        const F = FLUIDS[ft];
        const st = stir(F, _G[1]);
        w.fluid = ft; w.sub = sub; w.level = _G[0]; w.thin = _G[1];
        b.velAt(cx, cy, cz, _VA);
        const vx = _VA[0], vy = _VA[1], vz = _VA[2], sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
        // (drag + dragV * speed) * sub either way. A fluid without the constant part is multiplied in the order the
        // first water model used, so that its runs still match the recorded baseline to the last bit.
        const k = F.drag === 0 ? F.dragV * sub * sp : (F.drag + F.dragV * sp) * sub * st;
        b.addForceAt(-k * vx, -k * vy + F.tyreLift * sub, -k * vz, cx, cy, cz);
        w.tq -= F.churn * sub * st * w.omega;
        if (sub > v.wading) v.wading = sub;
      }
    }

    // "Down" inside the wheel plane, and the matching forward direction.
    let dnx = sy * sx, dny = sy * sy - 1, dnz = sy * sz;
    let dl = Math.sqrt(dnx * dnx + dny * dny + dnz * dnz);
    if (dl < 0.25) { model.free(w); return; }             // wheel lying on its side: the sidewall points carry it
    const lean = dl < 0.5 ? (dl - 0.25) * 4 : 1;          // fade the tread out as the wheel goes over
    dl = 1 / dl; dnx *= dl; dny *= dl; dnz *= dl;
    T.probe(cx, cz, _G);
    if (cy - _G[0] > R0 + 1.0) { model.free(w); return; }   // well clear of the ground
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
        T.probe(bx + R * ux, bz + R * uz, _G);
        const pen = _G[0] - ty;
        if (pen > 0) {
          const gx = _G[1], gz = _G[2], nl = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
          if (gx * nl * ux - nl * uy + gz * nl * uz > 0.1) {   // the probe meets the face from outside
            const dd = pen * nl;
            sw += dd; snx -= dd * gx * nl; sny += dd * nl; snz -= dd * gz * nl; sa += dd * o;
            if (dd > dmax) dmax = dd;
          }
        }
      }
    }
    if (sw <= 0) { model.free(w); return; }

    const nl = 1 / Math.sqrt(snx * snx + sny * sny + snz * snz);
    const nx = snx * nl, ny = sny * nl, nz = snz * nl;
    const defl = dmax < 0.35 ? dmax : 0.35;
    // Contact point: where the ground normal, taken inside the wheel plane, meets the tread.
    const ns = nx * sx + ny * sy + nz * sz;
    let qx = nx - ns * sx, qy = ny - ns * sy, qz = nz - ns * sz;
    const ql = Math.sqrt(qx * qx + qy * qy + qz * qz);
    if (ql < 0.2) { model.free(w); return; }
    qx /= ql; qy /= ql; qz /= ql;
    const a = sa / sw, rl = R0 - defl, re = R0 - defl / 3;
    const px = cx + a * sx - rl * qx, py = cy + a * sy - rl * qy, pz = cz + a * sz - rl * qz;

    const rx = px - b.px, ry = py - b.py, rz = pz - b.pz;
    const vx = b.vx + b.wy * rz - b.wz * ry, vy = b.vy + b.wz * rx - b.wx * rz, vz = b.vz + b.wx * ry - b.wy * rx;
    const aired = v.aired;
    const vn = vx * nx + vy * ny + vz * nz;
    let N = tc.k * (aired ? tc.airedK : 1) * defl - tc.c * vn;
    if (defl > tc.rimAt) N += tc.kRim * (defl - tc.rimAt) - (vn < 0 ? tc.cRim * vn : 0);
    N *= lean * lean * (3 - 2 * lean);
    if (N <= 0) { model.free(w); return; }
    if (N > 200000) N = 200000;

    // Rolling direction f = axis x normal, sideways direction l = normal x f.
    const fx = sy * qz - sz * qy, fy = sz * qx - sx * qz, fz = sx * qy - sy * qx;
    const lx = ny * fz - nz * fy, ly = nz * fx - nx * fz, lz = nx * fy - ny * fx;
    const Vx = vx * fx + vy * fy + vz * fz, Vy = vx * lx + vy * ly + vz * lz;
    const vsx = w.omega * re - Vx, vsy = -Vy;
    const vs = Math.sqrt(vsx * vsx + vsy * vsy);

    // The shape of a rut is in the ground the probes found. What the wheels before did to the surface is here.
    const si = T.surfaceAt(px, pz, _G), S = SURFACES[si], rut = _G[0], RS = S.rut;
    let grip = clamp(1 - 0.14 * (N / tc.N0 - 1), 0.66, 1.12);          // load sensitivity
    if (aired) grip *= 1 + S.air;
    if (rut > 0) grip *= 1 + (RS.mu - 1) * rut;
    if (w.fluid !== 0 && S.wets) grip *= FLUIDS[w.fluid].grip;          // wet

    // Mud in the rut keeps the tread off the ground under it, the more the deeper it is.
    if (ft !== 0 && w.thin >= 0) {
      T.probe(px, pz, _G);
      const floor = _G[0];
      if (T.fluidAt(px, pz, _G) === ft && _G[1] >= 0 && _G[0] > floor) {   // not on a log or a rock that comes up out of it
        const RM = FLUIDS[ft].rut, mud = _G[0] - floor, q = mud < RM.film ? mud / RM.film : 1;
        const mu = RM.mu[0] * Math.pow(RM.mu[1] / RM.mu[0], _G[1]), own = S.muS * (1 + (RS.mu - 1) * rut);
        if (mu < own) grip *= 1 + (mu / own - 1) * q * q * (3 - 2 * q);
        w.mud = mud; w.thin = _G[1];
      }
    }

    // What the tread makes of that is the tyre model's part.
    const k = this.k;
    k.N = N; k.Vx = Vx; k.vsx = vsx; k.vsy = vsy; k.vs = vs; k.re = re; k.grip = grip; k.S = S; k.aired = aired;
    model.forces(w, k, dt);
    const Fx = k.Fx, Fy = k.Fy, psi = w.psi;

    // Load, grip and side force act at the contact point; the longitudinal force reaches the housing
    // at hub height, because its moment about the spin axis goes into the wheel instead.
    b.addForceAt(N * nx + Fx * fx + Fy * lx, N * ny + Fx * fy + Fy * ly, N * nz + Fx * fz + Fy * lz, px, py, pz);
    b.addTorque(sx * rl * Fx, sy * rl * Fx, sz * rl * Fx);
    const crr = S.crr * (aired ? 1.3 - 0.65 * S.soft : 1) * (1 + (RS.crr - 1) * rut);
    w.tq += -rl * Fx - crr * N * rl * Math.tanh(w.omega * 4);

    const D = v.damage;
    if (D.on) {
      D.load(WHEEL + w.i, N);
      if (w.steers) { const hx = N * nx + Fx * fx + Fy * lx, hz = N * nz + Fx * fz + Fy * lz; D.knock(w.side, Math.sqrt(hx * hx + hz * hz)); }
    }

    w.contact = true; w.N = N; w.Fx = Fx; w.Fy = Fy; w.defl = defl; w.surf = si; w.rut = rut; w.vLong = Vx;
    w.slip = vsx / Math.max(Math.abs(Vx), 1); w.slide = vs * psi * psi;
    w.px = px; w.py = py; w.pz = pz; w.nx = nx; w.ny = ny; w.nz = nz;
  }

  // A hub that has lost its wheel: its disc digs into the ground and is dragged along. It turns freely, whatever drives it.
  bare(w) {
    const v = this.v, b = v.axles[w.axle].body, bc = v.cfg.body, { r, mu } = this.hub, flat = Math.sqrt(Math.max(1e-6, 1 - w.sy * w.sy));
    w.fluid = 0; w.sub = 0; w.mud = 0; w.thin = -1; w.surf = 0; w.rut = 0;
    this.model.free(w);
    const x = w.cx + r * w.sy * w.sx / flat, y = w.cy - r * flat, z = w.cz + r * w.sy * w.sz / flat;   // the lowest point of the disc
    v.terrain.probe(x, z, _G);
    const pen = _G[0] - y;
    if (pen <= 0) return;
    const nl = 1 / Math.sqrt(_G[1] * _G[1] + 1 + _G[2] * _G[2]), nx = -_G[1] * nl, ny = nl, nz = -_G[2] * nl;
    b.velAt(x, y, z, _VA);
    const vn = _VA[0] * nx + _VA[1] * ny + _VA[2] * nz, N = Math.min(2e5, bc.k * Math.min(pen * nl, 0.3) - bc.c * vn);
    if (N <= 0) return;
    const tx = _VA[0] - vn * nx, ty = _VA[1] - vn * ny, tz = _VA[2] - vn * nz, sp = Math.sqrt(tx * tx + ty * ty + tz * tz), f = mu * N / (sp + 0.05);
    b.addForceAt(N * nx - f * tx, N * ny - f * ty, N * nz - f * tz, x, y, z);
    v.scrape += sp * N * 1e-4;
  }
}

/** The body shell and the axle housings against the ground: penalty normal force, bristle friction (true stick-slip). */
export class BodyContacts {
  constructor(v) { this.v = v; }

  apply(dt) {
    const v = this.v, cfg = v.cfg, bc = cfg.body, axles = v.axles;
    this.contacts(v.chassis, cfg.chassis.hull, v.hullB, bc, dt, null);
    for (let i = 0; i < axles.length; i++) { const ax = axles[i]; this.contacts(ax.body, ax.cfg.ground, ax.bristle, bc, dt, ax); }
  }

  // ax: the axle these points belong to, or null for the body. The last eight of an axle's are on the sidewalls of its tyres, four on the left and four on the right (buildVehicle).
  contacts(b, pts, bristle, bc, dt, ax) {
    const v = this.v, T = v.terrain, walls = ax ? pts.length - 8 : Infinity;
    for (let i = 0, j = 0; i < pts.length; i++, j += 3) {
      const p = pts[i];
      if (i >= walls && ax.wheels[i - walls >> 2].off) { bristle[j] = 0; bristle[j + 1] = 0; bristle[j + 2] = 0; continue; }
      b.toWorld(p[0], p[1], p[2], _A);
      T.probe(_A[0], _A[2], _G);
      const pen = _G[0] - _A[1];
      if (pen <= 0) { bristle[j] = 0; bristle[j + 1] = 0; bristle[j + 2] = 0; continue; }
      const gx = _G[1], gz = _G[2], nl = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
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
        v.scrape += Math.sqrt(tx * tx + ty * ty + tz * tz) * N * 1e-4;
      }
      bristle[j] = ux; bristle[j + 1] = uy; bristle[j + 2] = uz;
      b.addForceAt(N * nx + fx, N * ny + fy, N * nz + fz, _A[0], _A[1], _A[2]);
      v.hullHits++;
      if (!ax) v.damage.hit(p[0], p[1], p[2], N);
    }
  }
}

const _T = new Float64Array(5);   // where a trunk meets a box: the way out for the box (x, z), how deep it is in, and the place (x, z)

/**
 * A box seen from above against the trunk t. cx, cz: its middle; ax, az: the way across it, level; half, long: half its width and half its length, which goes
 * along (-az, ax). Where the trunk's middle is inside the box, the way out is through the nearest side. Returns false when they do not touch.
 */
function meets(t, cx, cz, ax, az, half, long) {
  const dx = t.x - cx, dz = t.z - cz, a = dx * ax + dz * az, l = dz * ax - dx * az;   // the trunk's middle, across and along
  const pa = clamp(a, -half, half), pl = clamp(l, -long, long);
  let na = pa - a, nl = pl - l, deep;
  const d = Math.sqrt(na * na + nl * nl);
  if (d >= t.r) return false;
  if (d > 1e-6) { deep = t.r - d; na /= d; nl /= d; } else if (half - Math.abs(a) < long - Math.abs(l)) { deep = t.r + half - Math.abs(a); na = a > 0 ? -1 : 1; nl = 0; } else { deep = t.r + long - Math.abs(l); na = 0; nl = l > 0 ? -1 : 1; }
  _T[0] = na * ax - nl * az; _T[1] = na * az + nl * ax; _T[2] = deep; _T[3] = cx + pa * ax - pl * az; _T[4] = cz + pa * az + pl * ax;
  return true;
}

/**
 * Tree trunks and posts, upright cylinders (see props.js), against the body and the wheels. Seen from above each of them is a box: the body as far as its
 * bumper-height points reach (perimeter), a wheel as wide as its tyre and as long as that is high. So no trunk, however thin, gets in between two points.
 * A body on its side or roof is not that box, and meets them with the points alone.
 */
export class Trunks {
  constructor(v) {
    this.v = v;
    const P = v.cfg.chassis.perimeter, x = P.map((p) => p[0]), z = P.map((p) => p[2]);
    this.half = (Math.max(...x) - Math.min(...x)) / 2; this.long = (Math.max(...z) - Math.min(...z)) / 2; this.mid = (Math.max(...z) + Math.min(...z)) / 2;
    this.lists = new Array(16); this.n = 0;   // what the ground answered round the box that is looked at now
  }

  // A ground tells the trees of the square a place is in, so a box asks at more than one place round it.
  near(x, z) {
    const list = this.v.terrain.propsNear(x, z), L = this.lists;
    if (!list.length || this.n === L.length) return;
    for (let i = 0; i < this.n; i++) if (L[i] === list) return;
    L[this.n++] = list;
  }
  /** Is the k-th tree of list i in one of the lists before it as well? */
  again(i, k) { const L = this.lists, t = L[i][k]; for (let j = 0; j < i; j++) if (L[j].includes(t)) return true; return false; }

  apply() {
    const v = this.v, c = v.chassis, W = v.wheels, cfg = v.cfg, L = this.lists;
    if (c.r11 > 0.5) {
      const P = cfg.chassis.perimeter;
      this.n = 0;
      for (let i = 0; i < P.length; i++) { const p = P[i]; c.toWorld(p[0], p[1], p[2], _A); this.near(_A[0], _A[2]); }
      if (this.n !== 0) {
        const flat = Math.sqrt(c.r00 * c.r00 + c.r20 * c.r20), ax = c.r00 / flat, az = c.r20 / flat;
        c.toWorld(0, 0, this.mid, _A);
        const x = _A[0], y = _A[1], z = _A[2];
        for (let i = 0; i < this.n; i++) for (let k = 0; k < L[i].length; k++) {
          const t = L[i][k];
          if (!meets(t, x, z, ax, az, this.half, this.long) || this.again(i, k)) continue;
          // As high there as the box is: on a slope the nose is higher or lower than its middle.
          const h = y - (c.r01 * (_T[3] - x) + c.r21 * (_T[4] - z)) / c.r11;
          if (h <= t.y + t.h * t.solid) this.push(c, h, cfg.trees, null);   // above the trunk there are only branches
        }
      }
    } else this.points();
    const R = cfg.tire.radius, half = cfg.tire.width / 2;
    for (let i = 0; i < W.length; i++) {
      const w = W[i], flat = Math.sqrt(w.sx * w.sx + w.sz * w.sz);
      if (flat < 0.5 || w.off) continue;                   // the wheel lies on its side, or is not there
      const ax = w.sx / flat, az = w.sz / flat;
      this.n = 0; this.near(w.cx - R * az, w.cz + R * ax); this.near(w.cx + R * az, w.cz - R * ax);
      for (let j = 0; j < this.n; j++) for (let k = 0; k < L[j].length; k++) {
        const t = L[j][k];
        if (w.cy - R * 0.5 <= t.y + t.h * t.solid && meets(t, w.cx, w.cz, ax, az, half, R) && !this.again(j, k)) this.push(v.axles[w.axle].body, w.cy, cfg.wheelTrees, w);
      }
    }
  }

  // What meets() found, as a push on the body b at the height y. w: the wheel that met it, or null for the truck's body.
  push(b, y, s, w) {
    const nx = _T[0], nz = _T[1], x = _T[3], z = _T[4];
    b.velAt(x, y, z, _VA);
    const vn = _VA[0] * nx + _VA[2] * nz;                 // < 0 further in
    if (vn >= s.free) return;
    let N = vn < 0 ? s.k * _T[2] - s.c * vn : s.k * _T[2] * s.back * (1 - vn / s.free);   // nothing springs back from a tree, nor bursts away from one it was put down on
    if (N > s.most) N = s.most;
    const tx = _VA[0] - vn * nx, tz = _VA[2] - vn * nz, f = s.mu * N / (Math.sqrt(tx * tx + tz * tz) + 0.05);
    b.addForceAt(N * nx - f * tx, 0, N * nz - f * tz, x, y, z);
    this.v.scrape += Math.abs(vn) * N * 2e-4;
    const D = this.v.damage;
    if (!D.on) return;
    const felt = N * D.trees;
    if (w) { D.load(WHEEL + w.i, felt); if (w.steers) D.knock(w.side, felt); return; }
    const dx = x - b.px, dy = y - b.py, dz = z - b.pz;
    D.hit(b.r00 * dx + b.r10 * dy + b.r20 * dz, b.r01 * dx + b.r11 * dy + b.r21 * dz, b.r02 * dx + b.r12 * dy + b.r22 * dz, felt);
  }

  points() {
    const v = this.v, T = v.terrain, c = v.chassis, pts = v.cfg.chassis.perimeter, tr = v.cfg.trees;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      c.toWorld(p[0], p[1], p[2], _A);
      const list = T.propsNear(_A[0], _A[2]);
      for (let k = 0; k < list.length; k++) {
        const t = list[k], dx = _A[0] - t.x, dz = _A[2] - t.z, d2 = dx * dx + dz * dz;
        if (d2 >= t.r * t.r || d2 < 1e-6 || _A[1] > t.y + t.h * t.solid) continue;
        const d = Math.sqrt(d2);
        _T[0] = dx / d; _T[1] = dz / d; _T[2] = t.r - d; _T[3] = _A[0]; _T[4] = _A[2];
        this.push(c, _A[1], tr, null);
      }
    }
  }
}

/** Air drag on the body. */
export class Aero {
  constructor(v) { this.v = v; }

  apply() {
    const v = this.v, c = v.chassis;
    const sp = Math.sqrt(c.vx * c.vx + c.vy * c.vy + c.vz * c.vz), k = 0.5 * v.env.airDensity * v.cfg.chassis.cdA * sp;
    c.fx -= k * c.vx; c.fy -= k * c.vy; c.fz -= k * c.vz;
  }
}

/** Wading: the body's float columns are lifted and dragged by what they stand in (the wheels' share is with the tyres). */
export class Wading {
  constructor(v) { this.v = v; }

  apply() {
    const v = this.v, c = v.chassis, ch = v.cfg.chassis, T = v.terrain, env = v.env;
    for (let i = 0; i < ch.floats.length; i++) {
      const p = ch.floats[i];
      c.toWorld(p[0], p[1], p[2], _A);
      _G[1] = -1;
      const ft = T.fluidAt(_A[0], _A[2], _G);
      if (ft === 0) continue;
      const hs = clamp(_G[0] - _A[1], 0, ch.floatHeight);
      if (hs <= 0) continue;
      c.velAt(_A[0], _A[1], _A[2], _VA);
      const sp = Math.sqrt(_VA[0] * _VA[0] + _VA[1] * _VA[1] + _VA[2] * _VA[2]);
      const F = FLUIDS[ft], st = stir(F, _G[1]);
      const lift = F.hullLift * env.gravity * ch.floatArea * hs * ch.floatLeak;
      const kd = (F.hullDrag + F.hullDragV * sp) * hs * st;
      c.addForceAt(-kd * _VA[0], lift - kd * _VA[1], -kd * _VA[2], _A[0], _A[1], _A[2]);
      v.wading = 1;
    }
  }
}

/** The brakes, with ABS: how much torque each brake may hold with this step (v.brakeTq). The handbrake works on the wheels that have one. */
export class Brakes {
  constructor(v) { this.v = v; }

  apply(dt) {
    const v = this.v, W = v.wheels, R = v.cfg.tire.radius, pedal = v.hold ? Math.max(v.brake, 0.5) : v.brake;
    const absOn = v.abs && v.drive.transfer !== 2 && pedal > 0.02 && !v.hold;
    for (let i = 0; i < W.length; i++) {
      const w = W[i];
      let tq = pedal * w.brakeMax;
      if (absOn) {
        const vl = Math.abs(w.vLong);
        if (vl > 2.5) {
          const s = (vl - Math.abs(w.omega) * R) / vl;
          if (s > 0.22) w.absTarget = 0.1; else if (s < 0.10) w.absTarget = 1;
        } else w.absTarget = 1;
        w.absK += (w.absTarget - w.absK) * Math.min(1, dt * (w.absTarget < w.absK ? 70 : 14));
        tq *= w.absK;
      } else { w.absK = 1; w.absTarget = 1; }
      if (w.handMax !== 0) tq += v.handbrake * w.handMax;
      v.brakeTq[i] = tq;
    }
  }
}

/**
 * The driveline (drivetrain.js) and its reactions. A live axle housing takes the opposite of the torque its
 * wheels receive, plus the prop-shaft torque about the car's length; the chassis takes the opposite
 * prop-shaft torque, and the block rocks against a revving crankshaft.
 */
export class Driveline {
  constructor(v) { this.v = v; }

  apply(dt) {
    const v = this.v, c = v.chassis, cfg = v.cfg, d = v.drive, W = v.wheels, axles = v.axles;
    // In 4H the transfer case ties the rear wheels to the front ones, so a handbrake on the rear axle would have
    // to stop all four and locks none. Pulled on the move it lets the front axle go, as a rally car's does, and
    // the rear wheels lock. In low range, and at a crawl, the axles stay tied: there the handbrake is for holding.
    d.release = d.transfer === 1 && v.handbrake > 0.5 && c.vx * c.vx + c.vz * c.vz > 6;
    d.power = v.damage.power; d.stopped = v.damage.stopped;
    d.step(dt, W, v.throttle, v.brakeTq);

    const zx = c.r02, zy = c.r12, zz = c.r22;
    for (let ai = 0; ai < axles.length; ai++) {
      const ax = axles[ai], b = ax.body, Tc = d.carrier[ai], Tp = Tc / cfg.final;
      b.addTorque(-Tc * b.r00 - Tp * zx, -Tc * b.r10 - Tp * zy, -Tc * b.r20 - Tp * zz);
      c.addTorque(Tp * zx, Tp * zy, Tp * zz);
      for (let k = 0; k < ax.wheels.length; k++) { const w = ax.wheels[k], tb = d.brakeOut[w.i]; b.addTorque(-tb * w.sx, -tb * w.sy, -tb * w.sz); }
    }
    const er = cfg.engine.inertia * d.dwe;   // the block rocks against a revving crankshaft
    c.addTorque(er * zx, er * zy, er * zz);
  }
}

/** The parts of a truck on solid axles, in the order they run. Recovery and damage come first: the others go by them. */
export function buildParts(v) {
  v.recovery = new Recovery(v); v.damage = new Damage(v);
  return [v.recovery, v.damage, new Steering(v), ...v.axles.map((ax) => new SolidAxle(v, ax)), new Tyres(v), new BodyContacts(v), new Trunks(v), new Aero(v), new Wading(v), new Brakes(v), new Driveline(v)];
}
