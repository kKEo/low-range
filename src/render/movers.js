// What moves on the body itself: the bonnet, the fan, the steering wheel with its shafts, the levers and the pedals.
// Each is a node of its own, by name, on the body: made here for the built-in truck, found by name in a model, which
// may bring as many of them as it likes. A node stands with +Y along the axis it turns about.

import * as THREE from '../../vendor/three.module.js';

export const MOVING = ['bonnet', 'fan', 'crank_pulley', 'steering_wheel', 'steering_shaft', 'steering_stub', 'gear_lever', 'transfer_lever', 'hand_lever', 'brake_pedal', 'throttle_pedal'];
/** Turns of the steering wheel per turn of the front wheels: two turns from lock to lock. A real box has more, but the keys go to full lock in 0.4 s. */
export const STEERING_RATIO = 10;
/** How long a lever waits for the hand that comes over to it, in seconds. It is for show: the gearbox has shifted by then. */
export const REACH = 0.20;
const Y = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion();

/** The angle the front wheels are steered to, from the wheels: another driver's truck carries only those. */
export function steerOf(v) {
  let cot = 0, n = 0;
  for (const w of v.wheels) if (w.steers) { if (Math.abs(w.steer) < 1e-5) return 0; cot += 1 / Math.tan(w.steer); n++; }
  return n ? Math.atan(n / cot) : 0;
}

export class Movers {
  /** find(name): the node of that name, or nothing. */
  constructor(vehicle, find) {
    this.v = vehicle; this.nodes = new Map(); this.at = {}; this.open = 0; this.turn = 0; this.time = vehicle.time; this.clock = 0; this.dt = 0;
    this.shift = { name: '', since: Infinity }; this.aim = {};   // the lever that was moved last, and how long ago; where each lever is to go
    for (const name of MOVING) { const node = find(name); if (node) this.nodes.set(name, { node, rest: node.quaternion.clone() }); }
  }

  /** Lift the bonnet (1) or shut it (0). */
  bonnet(open) { this.open = open; this._set('bonnet', open * 0.95); }

  _set(name, angle) {
    const m = this.nodes.get(name);
    if (!m || this.at[name] === angle) return;
    this.at[name] = angle; m.node.quaternion.copy(m.rest).multiply(_q.setFromAxisAngle(Y, angle));
  }

  update() {
    const v = this.v, d = v.drive, now = performance.now() / 1000, real = Math.min(0.1, Math.max(0, now - this.clock));
    this.clock = now;
    // A truck driven here goes by its own clock, and rests with it; another driver's has none.
    const dt = v.time > 0 ? Math.min(0.1, Math.max(0, v.time - this.time)) : real;
    this.time = v.time;
    this.turn = (this.turn + d.w[0] * dt) % (Math.PI * 200);
    this._set('fan', this.turn); this._set('crank_pulley', this.turn);
    const s = steerOf(v) * STEERING_RATIO;
    this._set('steering_wheel', s); this._set('steering_shaft', s); this._set('steering_stub', s);
    this.dt = Math.max(dt, real * 0.5);
    const ease = (name, to) => { const a = this.at[name] ?? to, k = 1 - Math.exp(-14 * this.dt); this._set(name, Math.abs(to - a) < 1e-4 ? to : a + (to - a) * k); };
    // A lever that is to go elsewhere waits for the hand.
    this.shift.since += this.dt;
    const lever = (name, to) => { const was = this.aim[name] ?? to; this.aim[name] = to; if (was !== to) { this.shift.name = name; this.shift.since = 0; } if (this.shift.name !== name || this.shift.since >= REACH) ease(name, to); };
    lever('gear_lever', d.gear < 0 ? 0.16 : d.gear === 0 ? 0 : d.manual ? -0.06 - 0.04 * d.gear : -0.16);
    lever('transfer_lever', [0.24, 0, -0.24][d.transfer]);
    ease('hand_lever', -0.42 * v.handbrake);
    ease('brake_pedal', -0.24 * v.brake); ease('throttle_pedal', -0.26 * v.throttle);
  }
}
