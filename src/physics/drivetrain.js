// Engine, torque converter, gearbox, part-time transfer case, lockable axle differentials and brakes.
//
// Six rotating masses: engine, converter turbine (with the gear train), and the four wheels.
// Everything that ties them together rigidly, or by friction, is a velocity constraint solved by
// projected Gauss-Seidel on impulses:
//   row 0  gearbox + transfer case + final drives: turbine speed = ratio * weighted mean wheel speed.
//          The weights carry the open-differential behaviour: equal torque to both sides.
//   row 1  transfer case locked (4H / 4L): front and rear prop shafts turn together.
//   row 2  front differential lock, row 3 rear differential lock.
//   row 4  converter lock-up clutch (friction, limited torque).
//   row 5-8 brakes (friction, limited torque): a brake can stop a wheel but never reverse it.
// Rows 0-3 are orthogonal for equal wheel inertias, so the solve is exact after one sweep;
// the friction rows need the extra sweeps.

const RPM = 30 / Math.PI;
const ITER = 16;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const TRANSFER = ['2H', '4H', '4L'];

export class Drivetrain {
  constructor(cfg) {
    this.cfg = cfg;
    const e = cfg.engine, cv = cfg.converter, t = cfg.tire;
    this.w = new Float64Array(6);
    this.iI = new Float64Array([1 / e.inertia, 1 / cv.inertia, 1 / t.inertia, 1 / t.inertia, 1 / t.inertia, 1 / t.inertia]);
    this.lam = new Float64Array(9);
    this.carrier = new Float64Array(2);   // torque each differential sends to its two wheels
    this.brakeOut = new Float64Array(4);  // brake torque actually applied to each wheel
    this.wheelTq = new Float64Array(4);   // half-shaft torque at each wheel
    this.transfer = 1;
    this.release = false;   // the transfer case lets go of the front axle for a moment (see Vehicle.step: the handbrake)
    this.lockF = false; this.lockR = false;
    this.manual = false;
    this.power = 1; this.stopped = false;   // how much of its torque the engine gives, and whether it has stopped (damage.js)
    this.reset();
  }

  reset() {
    this.w.fill(0); this.w[0] = this.cfg.engine.idle / RPM;
    this.lam.fill(0);
    this.gear = 1; this.pending = null;
    this.shiftT = 0; this.cooldown = 0;
    this.lockup = 0; this.lockWanted = false;
    this.idleI = 0.1; this.revCut = false;
    this.engineTq = 0; this.dwe = 0; this.throttleOut = 0;
  }

  get rpm() { return this.w[0] * RPM; }
  get turbineRpm() { return this.w[1] * RPM; }
  get gearLabel() { return this.gear < 0 ? 'R' : this.gear === 0 ? 'N' : String(this.gear); }

  gearRatio(g = this.gear) { return g === 0 ? 0 : g < 0 ? -this.cfg.reverse : this.cfg.gears[g - 1]; }
  totalRatio() { return this.gearRatio() * (this.transfer === 2 ? this.cfg.low : 1) * this.cfg.final; }

  torqueAt(rpm) {
    const c = this.cfg.engine.curve;
    if (rpm <= c[0][0]) return c[0][1];
    for (let i = 1; i < c.length; i++) {
      if (rpm <= c[i][0]) { const a = c[i - 1], b = c[i]; return a[1] + (b[1] - a[1]) * (rpm - a[0]) / (b[0] - a[0]); }
    }
    return 0;
  }

  /** Engage a gear right away (used for D, R, N and for manual shifts). */
  select(g) {
    this.gear = clamp(g, -1, this.cfg.gears.length);
    this.pending = null; this.shiftT = 0.2; this.cooldown = 0.5;
  }

  shiftTo(g) { this.pending = g; this.shiftT = 0.28; this.cooldown = 0.85; }

  _shiftLogic(dt, throttle) {
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.shiftT > 0) {
      this.shiftT -= dt;
      if (this.pending !== null && this.shiftT <= 0.14) { this.gear = this.pending; this.pending = null; }
      return;
    }
    if (this.manual || this.gear < 1 || this.cooldown > 0) return;
    const rpmT = Math.abs(this.w[1]) * RPM, g = this.cfg.gears;
    const up = throttle < 0.05 ? (this.transfer === 2 ? 3600 : 2100) : 2000 + 3100 * throttle;
    const down = 1050 + 1500 * throttle;
    if (rpmT > up && this.gear < g.length) this.shiftTo(this.gear + 1);
    else if (rpmT < down && this.gear > 1 && rpmT * g[this.gear - 2] / g[this.gear - 1] < 4700) this.shiftTo(this.gear - 1);
  }

  /**
   * Advance by dt. wheels[i].omega is the wheel speed and wheels[i].tq the torque the ground
   * puts on that wheel. brakeTq[i] is the torque limit of each brake.
   */
  step(dt, wheels, throttle, brakeTq) {
    const c = this.cfg, e = c.engine, cv = c.converter, w = this.w, iI = this.iI, lam = this.lam;
    this._shiftLogic(dt, throttle);
    for (let i = 0; i < 4; i++) w[2 + i] = wheels[i].omega;
    const we0 = w[0];

    // Engine: full-throttle curve scaled by throttle, pumping and friction drag when closed.
    const rpm = we0 * RPM;
    if (rpm > e.limit) this.revCut = true; else if (rpm < e.limit - 150) this.revCut = false;
    const err = (e.idle - rpm) / RPM;
    this.idleI = clamp(this.idleI + err * e.idleKi * dt, 0, 0.4);
    const idleThr = clamp(err * e.idleKp + this.idleI, 0, 0.6);
    let th = this.shiftT > 0 ? throttle * 0.35 : throttle;
    if (th < idleThr) th = idleThr;
    if (this.revCut || this.stopped) th = 0;
    if (this.power !== 1) th *= this.power;
    const drag = e.fricA + e.fricB * rpm;
    const Te = th * (this.torqueAt(rpm) + drag) - drag;
    this.engineTq = Te; this.throttleOut = th;

    // Torque converter: the impeller absorbs k * we^2, falling to zero as the turbine catches up.
    // Below the coupling point the stator multiplies the torque. Past it, the fluid drives the engine.
    const we = we0 < 20 ? 20 : we0, wt = w[1];
    let nu = wt / we, Ti, Tt;
    if (nu < 1) {
      if (nu < 0) nu = 0;
      const n3 = nu * nu * nu;
      Ti = cv.k0 * we * we * (1 - n3 * n3);
      Tt = Ti * (nu < cv.coupling ? cv.tr0 - (cv.tr0 - 1) * nu / cv.coupling : 1);
    } else {
      const inv = 1 / nu, i3 = inv * inv * inv;
      Ti = -0.55 * cv.k0 * wt * wt * (1 - i3 * i3);
      Tt = Ti;
    }

    // Lock-up clutch: closes once the converter is nearly coupled, or on a closed throttle for engine braking.
    const rpmT = Math.abs(wt) * RPM;
    this.lockWanted = this.gear !== 0 && this.shiftT <= 0 && rpmT > (this.lockWanted ? 1000 : 1350) && (wt / we > 0.82 || throttle < 0.05 || this.lockWanted);
    this.lockup = clamp(this.lockup + (this.lockWanted ? 4 : -10) * dt, 0, 1);

    w[0] += dt * iI[0] * (Te - Ti);
    w[1] += dt * iI[1] * Tt;
    for (let i = 0; i < 4; i++) w[2 + i] += dt * iI[2 + i] * wheels[i].tq;

    // Constraint rows.
    const G = this.totalRatio();
    const four = this.transfer !== 0 && !this.release;
    const wf = four ? 0.25 : 0, wr = four ? 0.25 : 0.5;
    const iw = iI[2];
    const a0 = G !== 0, a2 = this.lockF, a3 = this.lockR;
    const A0 = iI[1] + G * G * iw * 2 * (wf * wf + wr * wr);
    const capL = this.lockup * cv.lockCap * dt, A4 = iI[0] + iI[1];
    if (!a0) lam[0] = 0;
    if (!four) lam[1] = 0;
    if (!a2) lam[2] = 0;
    if (!a3) lam[3] = 0;
    lam[4] = clamp(lam[4], -capL, capL);
    for (let i = 0; i < 4; i++) { const lim = brakeTq[i] * dt; lam[5 + i] = clamp(lam[5 + i], -lim, lim); }

    // Warm start with the impulses of the previous step.
    {
      const k = -G * iw * lam[0], h = 0.5 * iw * lam[1];
      w[1] += iI[1] * lam[0] - iI[1] * lam[4];
      w[0] += iI[0] * lam[4];
      w[2] += k * wf + h + iw * (lam[2] + lam[5]);
      w[3] += k * wf + h + iw * (-lam[2] + lam[6]);
      w[4] += k * wr - h + iw * (lam[3] + lam[7]);
      w[5] += k * wr - h + iw * (-lam[3] + lam[8]);
    }

    for (let it = 0; it < ITER; it++) {
      if (a0) {
        const dl = -(w[1] - G * (wf * (w[2] + w[3]) + wr * (w[4] + w[5]))) / A0;
        lam[0] += dl; w[1] += iI[1] * dl;
        const k = -G * iw * dl;
        w[2] += k * wf; w[3] += k * wf; w[4] += k * wr; w[5] += k * wr;
      }
      if (four) {
        const dl = -0.5 * (w[2] + w[3] - w[4] - w[5]) / iw;
        lam[1] += dl;
        const k = 0.5 * iw * dl;
        w[2] += k; w[3] += k; w[4] -= k; w[5] -= k;
      }
      if (a2) { const dl = -(w[2] - w[3]) / (2 * iw); lam[2] += dl; w[2] += iw * dl; w[3] -= iw * dl; }
      if (a3) { const dl = -(w[4] - w[5]) / (2 * iw); lam[3] += dl; w[4] += iw * dl; w[5] -= iw * dl; }
      if (capL > 0) {
        const nl = clamp(lam[4] - (w[0] - w[1]) / A4, -capL, capL), dl = nl - lam[4];
        lam[4] = nl; w[0] += iI[0] * dl; w[1] -= iI[1] * dl;
      }
      for (let i = 0; i < 4; i++) {
        const lim = brakeTq[i] * dt;
        if (lim > 0) {
          const nl = clamp(lam[5 + i] - w[2 + i] / iw, -lim, lim), dl = nl - lam[5 + i];
          lam[5 + i] = nl; w[2 + i] += iw * dl;
        }
      }
    }

    const idt = 1 / dt, kd = -G * lam[0] * idt, kc = 0.5 * lam[1] * idt;
    this.carrier[0] = 2 * wf * kd + 2 * kc;
    this.carrier[1] = 2 * wr * kd - 2 * kc;
    this.wheelTq[0] = wf * kd + kc + lam[2] * idt;
    this.wheelTq[1] = wf * kd + kc - lam[2] * idt;
    this.wheelTq[2] = wr * kd - kc + lam[3] * idt;
    this.wheelTq[3] = wr * kd - kc - lam[3] * idt;
    for (let i = 0; i < 4; i++) {
      this.brakeOut[i] = lam[5 + i] * idt;
      wheels[i].omega = clamp(w[2 + i], -500, 500);
    }
    if (w[0] < 20) w[0] = 20;
    this.dwe = (w[0] - we0) * idt;
  }
}
