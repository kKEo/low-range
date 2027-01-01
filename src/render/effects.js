// What the wheels throw up: dust, spray and clods, by the surface or the fluid each wheel is in; and the steam and the smoke of a broken engine.

import { SURFACES, FLUIDS } from '../surfaces.js';
import { Particles } from './world.js';

const MUD_SPRAY = [0.24, 0.17, 0.11];   // the colour of thin mud in the air
const rnd = (a) => (Math.random() - 0.5) * a, _A = new Float64Array(3);

export class Effects {
  constructor(scene) {
    this.fx = new Particles(scene);
    this.share = 1;         // how much of it all is thrown up: less with light graphics
    this.acc = new Map();   // per vehicle: the share of a particle each wheel has saved up
    this.puff = new WeakMap(); // per vehicle: the share of a puff from under the bonnet
    this.slide = 0;         // after emit: how much the tyres of that vehicle slide, summed over its wheels
    this.rough = 0;         // and how rough the ground under them is, 0 .. 1 (both are for the sound)
  }

  /** Throw up what the wheels of one vehicle raise in dt seconds. */
  emit(vehicle, dt) {
    const fx = this.fx, R = vehicle.cfg.tire.radius, c = vehicle.chassis, fwdX = c.r02, fwdZ = c.r22, W = vehicle.wheels;
    let acc = this.acc.get(vehicle);
    if (!acc) this.acc.set(vehicle, acc = new Float64Array(W.length));
    let slide = 0, rough = 0;
    for (let i = 0; i < W.length; i++) {
      const w = W[i], spin = Math.abs(w.omega) * R, v = Math.abs(w.vLong);
      slide += w.slide; if (w.contact) rough += SURFACES[w.surf].dust * 0.25;
      let rate = 0, kind = 0;   // kind: 1 a splash, 2 clods of what the wheel is sunk in, 3 clods of soft ground, 4 spray of thin mud
      const F = w.sub > 0.04 || w.mud > 0.01 ? FLUIDS[w.fluid] : null, wet = w.thin >= 0;   // wet: in the mud of a rut
      if (F && F.spray === 'splash') { rate = (v + spin * 0.4) * 9 * Math.min(1, w.sub * 3); kind = 1; }
      else if (F && wet && w.thin > 0.5) { rate = (v * 0.5 + spin) * 6 * Math.min(1, 0.3 + w.mud * 6); kind = 4; }
      else if (F) { rate = spin * (wet ? 7 * Math.min(1, 0.2 + w.mud * 8) : 7); kind = 2; }
      else if (w.contact) { const S = SURFACES[w.surf]; rate = S.dust * (w.slide * 9 + v * 0.9); if (S.soft > 0.5 && w.slide > 1.2) { rate += w.slide * 5; kind = 3; } }
      acc[i] = Math.min(acc[i] + rate * this.share * dt, 6);
      while (acc[i] >= 1) {
        acc[i] -= 1;
        const back = -Math.sign(w.omega || 1) * Math.min(spin, 9);
        if (kind === 1) fx.emit(w.cx + rnd(0.4), w.level + 0.05, w.cz + rnd(0.4), rnd(2.5) + fwdX * back * 0.3, 1.8 + Math.random() * 2.6 + v * 0.25, rnd(2.5) + fwdZ * back * 0.3, F.tone[0], F.tone[1], F.tone[2], 0.5, 0.22, 0.8, 0.9, 9.8);
        else if (kind === 4) { const d = MUD_SPRAY, up = 1 + Math.random() * (0.6 + 0.3 * spin); fx.emit(w.cx + rnd(0.4), w.cy - R + w.mud, w.cz + rnd(0.4), fwdX * back * 0.45 + rnd(2.2), up, fwdZ * back * 0.45 + rnd(2.2), d[0], d[1], d[2], 0.7, 0.07 + Math.random() * 0.1, 0.7, 0.45, 9.8); }
        else if (kind === 2 || (kind === 3 && Math.random() < 0.5)) { const d = kind === 2 ? F.tone : SURFACES[w.surf].dustTone; fx.emit(w.cx + rnd(0.3), w.cy - R * 0.6, w.cz + rnd(0.3), fwdX * back * 0.5 + rnd(1.5), 1.5 + Math.random() * 0.45 * spin, fwdZ * back * 0.5 + rnd(1.5), d[0] * 0.8, d[1] * 0.8, d[2] * 0.8, 0.95, 0.10 + Math.random() * 0.1, 1.1, 0, 9.8); }
        else { const d = SURFACES[w.surf].dustTone; fx.emit(w.px + rnd(0.3), w.py + 0.1, w.pz + rnd(0.3), fwdX * back * 0.12 + rnd(0.8), 0.4 + Math.random() * 0.7, fwdZ * back * 0.12 + rnd(0.8), d[0], d[1], d[2], 0.2, 0.5, 1.5 + Math.random(), 1.5, -0.25); }
      }
    }
    this.slide = slide; this.rough = rough < 0 ? 0 : rough > 1 ? 1 : rough;
  }

  /** What comes out under the bonnet of a vehicle in dt seconds: steam once its engine has lost power, the more the less it has left, and dark smoke when it has stopped. */
  steam(vehicle, dt) {
    const { power, stopped, places } = vehicle.damage;
    if (power === 1 && !stopped) { this.puff.delete(vehicle); return; }
    const c = vehicle.chassis, [, , front] = places[1]; let due = (this.puff.get(vehicle) || 0) + (stopped ? 22 : 8 + 34 * (1 - power)) * this.share * dt;
    for (; due >= 1; due--) {
      c.toWorld(rnd(0.9), 0.26 + rnd(0.1), front - 0.15 - Math.random() * 0.45, _A);
      const vx = c.vx * 0.55 + rnd(0.5), vz = c.vz * 0.55 + rnd(0.5), up = 0.7 + Math.random() * 0.6, g = stopped ? 0.035 + Math.random() * 0.03 : 0.75 + Math.random() * 0.15;
      if (stopped) this.fx.emit(_A[0], _A[1], _A[2], vx, up, vz, g, g, g, 0.62, 0.34, 3 + Math.random() * 1.5, 0.75, -1.7);
      else this.fx.emit(_A[0], _A[1], _A[2], vx, up, vz, g, g, g, 0.42, 0.26, 1.6 + Math.random() * 0.9, 0.9, -1.6);
    }
    this.puff.set(vehicle, due);
  }

  /** Move the particles on by dt seconds. sun: the light that they are seen in. */
  update(dt, viewHeight, sun) { this.fx.update(dt, viewHeight, sun); }
}
