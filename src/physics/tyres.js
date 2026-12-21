// Tyre models: how a tyre turns what happens in its contact patch into grip.
//
// The step finds the contact first (load, where the tread meets the ground, how fast the tread slips over
// it) and hands that to the vehicle's tyre model, named by "tire.model" in its spec. So two models can be
// driven over the same bench and compared. A model is a class with:
//   forces(w, k, dt)   w: the wheel (its own state lives there: w.dx, w.dy, w.psi). k: the contact, read-only
//                      apart from the answer: N load, Vx rolling speed over the ground, vsx and vsy slip speed
//                      along and across the tread, vs its size, re rolling radius, S the surface (surfaces.js),
//                      grip what load, pressure, ruts and wet do to it, aired. Write the force along and across
//                      the tread to k.Fx and k.Fy, and how much of the patch slides, 0 .. 1, to w.psi.
//   free(w)            the wheel is off the ground for this step
// Both run a thousand times a second for every wheel: no objects or arrays may be made in them.

/**
 * The transient brush model the truck was tuned on. The tread's deflection is a state, fed by the slip speed
 * and washed out as fresh tread rolls into the patch. So a parked truck is held by true static friction, and
 * the usual slip curve appears by itself once the wheel rolls.
 */
export class BrushTyre {
  constructor(tc) { this.tc = tc; }

  forces(w, k, dt) {
    const tc = this.tc, N = k.N, vsx = k.vsx, vsy = k.vsy, vs = k.vs, re = k.re, S = k.S;
    const mu = (S.muK + (S.muS - S.muK) * Math.exp(-vs * w.psi * w.psi / S.vSt)) * k.grip;
    const Ck = S.ck * N, Ca = S.ca * N * (k.aired ? tc.airedCa : 1);

    // Tread deflection: fed by the slip velocity, washed out as fresh tread rolls into the patch.
    const roll = Math.abs(w.omega) * re * dt;
    w.dx = (w.dx + vsx * dt) / (1 + roll / tc.relaxX);
    w.dy = (w.dy + vsy * dt) / (1 + roll / tc.relaxY);
    let ex = Ck * w.dx / tc.relaxX, ey = Ca * w.dy / tc.relaxY, em = Math.sqrt(ex * ex + ey * ey);
    const lim = 3 * mu * N;
    let psi = em / lim;
    if (psi > 1) { const s = 1 / psi; w.dx *= s; w.dy *= s; ex *= s; ey *= s; em = lim; psi = 1; }   // whole patch slides
    w.psi = psi;
    let Fx = 0, Fy = 0;
    if (em > 1e-9) { const s = mu * N * psi * (3 - 3 * psi + psi * psi) / em; Fx = ex * s; Fy = ey * s; }   // brush model
    const vr = w.omega * re, cdm = Math.min(tc.shearDamp * N, 15000) / (1 + vr * vr * 0.16);
    Fx += cdm * vsx; Fy += cdm * vsy;
    const Fm = Math.sqrt(Fx * Fx + Fy * Fy), Fmax = mu * N;
    if (Fm > Fmax) { const s = Fmax / Fm; Fx *= s; Fy *= s; }
    k.Fx = Fx; k.Fy = Fy;
  }

  free(w) { w.dx *= 0.9; w.dy *= 0.9; }
}

/**
 * A steady-state slip model, for comparison: grip from the slip of this instant alone, with no memory. It has
 * the brush model's stiffness at small slip and the same friction limit, so it drives much the same at speed.
 * At rest it has nothing to hold with, since without slip there is no force: a parked truck creeps downhill.
 */
export class SlipTyre {
  constructor(tc) { this.tc = tc; }

  forces(w, k) {
    const N = k.N, S = k.S, mu = (S.muK + (S.muS - S.muK) * Math.exp(-k.vs / S.vSt)) * k.grip;
    const over = Math.max(Math.abs(k.Vx), 1.5);   // below 1.5 m/s the slip is taken against that speed, or it would have no bound
    const ex = S.ck * k.vsx / over, ey = S.ca * (k.aired ? this.tc.airedCa : 1) * k.vsy / over, em = Math.sqrt(ex * ex + ey * ey);
    const psi = Math.tanh(em / mu), s = em > 1e-9 ? mu * N * psi / em : 0;
    w.dx = 0; w.dy = 0; w.psi = psi;
    k.Fx = ex * s; k.Fy = ey * s;
  }

  free() {}
}

/** The models a vehicle's "tire.model" may name. */
export const TYRE_MODELS = { brush: BrushTyre, slip: SlipTyre };
