// This page's truck in an online game. It drives at once, on the page's own physics, and tells the server what the
// driver does. When the server says that the truck was elsewhere at some tick, the page goes back to that tick, takes
// over the server's truck, and drives the ticks since then again with the same inputs. The jump that is left is
// taken out of the picture over the next moments, never out of the physics.
//
// Nothing here draws or opens a connection, so the tests run it under Node.

import { TICK, TICK_STEPS, axes as rounded } from './online.js';
import { applyCommand } from './commands.js';
import { Body } from './physics/body.js';
import { TruckContacts } from './physics/contact.js';

const KEPT = 256;               // ticks that can be gone back over
const SAME = { place: 0.01, turn: 0.004, speed: 0.06 };   // closer than this the server's truck is this one
const TOUCH = 12;               // metres within which another truck may be bumped into before the next snapshot
const SNAP = 3;                 // metres from which a jump is shown as one
const FADE = 0.11;              // seconds in which a jump fades to a third
const WANT = [2, 24];           // ticks of input that should always wait at the server: at best, and on a line where they come in bursts
const HURRY = 0.12;             // how much faster than the clock the page may run to catch up
const DRAG = 7;                 // m/s²: how hard a pushed truck's tyres hold it, for the others, which are not simulated here
const CLOSE = [8, 15];          // metres: nearer than the first, another truck is drawn where it is now; beyond the second, where it was a moment ago

/** Turns are lists [x, y, z, w]. */
function mul(a, b) { return [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]; }
const turned = (q, x, y, z) => { const tx = 2 * (q[1] * z - q[2] * y), ty = 2 * (q[2] * x - q[0] * z), tz = 2 * (q[0] * y - q[1] * x); return [x + q[3] * tx + q[1] * tz - q[2] * ty, y + q[3] * ty + q[2] * tx - q[0] * tz, z + q[3] * tz + q[0] * ty - q[1] * tx]; };
const quat = (b) => [b.qx, b.qy, b.qz, b.qw];
const unit = (q) => { const l = 1 / (Math.hypot(...q) || 1), s = q[3] < 0 ? -l : l; return q.map((x) => x * s); };
/** A share k (0 to 1) of a turn. Good for the small ones here, and right at both ends. */
const part = (q, k) => unit([q[0] * k, q[1] * k, q[2] * k, 1 - k + q[3] * k]);

/** Move a vehicle's bodies as one: by d, and round its chassis by the turn q. */
export function displace(v, d, q) {
  const c = v.chassis, cx = c.px, cy = c.py, cz = c.pz;
  for (const b of [c, ...v.axles.map((a) => a.body)]) {
    const [x, y, z] = turned(q, b.px - cx, b.py - cy, b.pz - cz), n = mul(q, quat(b));
    b.px = cx + x + d[0]; b.py = cy + y + d[1]; b.pz = cz + z + d[2];
    [b.qx, b.qy, b.qz, b.qw] = n; b.updateR();
  }
}

export class Predictor {
  /** world: this page's, with its own truck in it as the first vehicle. say(message): to the server. */
  constructor(world, say) {
    this.world = world; this.v = world.vehicles[0]; this.say = say;
    this.contacts = new TruckContacts(); this.me = this.contacts.add(this.v.chassis, this.v.cfg, this.v);
    this.others = new Map();      // id -> { entry, body } where another truck is expected to be now
    this.live = false;
    this.next = 1;                // the tick that comes next
    this.acc = 0; this.rate = 1;
    this.inputs = new Array(KEPT); this.states = Array.from({ length: KEPT }, () => new Float64Array(this.v.stateSize));
    this.axes = [0, 0, 0, 0]; this.commands = [];
    this.now = new Float64Array(this.v.stateSize); this.ahead = false;   // the truck between two ticks, while a frame shows it a bit further
    this.off = [0, 0, 0]; this.offTurn = [0, 0, 0, 1];
    this.want = WANT[0]; this.calm = 0; this.least = Infinity; this.seen = 0; this.lastAck = 0; this.owed = 0;
    this.out = [];
    this.stats = { corrections: 0, visible: 0, most: 0, replayed: 0 };
  }

  /** The server took this driver on; its first tick is `tick`. delay: how long a message takes there and back, seconds. */
  start(tick, delay = 0.1) {
    this.settle();
    this.next = tick + Math.ceil(delay / TICK) + this.want; this.lastAck = 0; this.fresh = true;
    this.acc = 0; this.rate = 1; this.least = Infinity; this.seen = 0; this.owed = 0; this.inputs.fill(undefined); this.commands = []; this.out = [];
    this.live = true;
  }
  stop() { this.settle(); this.live = false; }

  /** A command from the driver, as World.send takes it. It is carried out here at once, and goes along with the next tick. */
  send(cmd) {
    this.settle();
    const { world } = this;
    if (cmd.type === 'place') return 'unknown';
    world.log = [];
    const result = world.send(cmd);
    if (this.live) for (const { step, car, ...c } of world.log) this.commands.push(c);   // what was carried out, which a game mod may have changed
    world.log = null;
    return result;
  }

  /** Put the truck back to the last whole tick, from where the last frame showed it. */
  settle() { if (this.ahead) { this.v.setState(this.now); this.ahead = false; } }

  /** One frame of dt seconds, with the driver at these controls. Leaves the truck where it is to be drawn. */
  frame(dt, controls) {
    this.settle();
    const want = rounded(...controls);
    const extra = this.owed > 0.2 || this.owed < 0 ? this.owed : Math.min(this.owed, dt * HURRY);
    this.owed -= extra; this.acc += Math.min(dt, 0.25) * this.rate + extra;
    while (this.acc >= TICK) { this._tick(want); this.acc -= TICK; }
    if (this.live && this.out.length) this.say({ t: 'in', l: this.out });
    this.out = [];
    this._show(dt, want);
  }

  _tick(want) {
    const { world, v } = this, n = this.next++;
    world.log = [];
    world.send({ type: 'drive', fwd: want[0], back: want[1], steer: want[2], hand: want[3], dt: TICK });
    const did = world.log[world.log.length - 1]; world.log = null;
    this.axes = did ? [did.fwd, did.back, did.steer, did.hand] : [0, 0, 0, 0];
    const input = { n, axes: this.axes, commands: this.commands }; this.commands = [];
    for (let i = 0; i < TICK_STEPS; i++) { this.contacts.solve(); this._drift(); world.tick(); }
    this.inputs[n % KEPT] = input; v.getState(this.states[n % KEPT]);
    if (this.live) this.out.push(input.commands.length ? [n, ...input.axes, input.commands] : [n, ...input.axes]);
  }

  // The others go on as they were going; what this truck does to them shows at once, against the hold of their tyres.
  _drift() {
    for (const o of this.others.values()) {
      const b = o.body, f = o.entry.f, m = o.motion, hold = DRAG * o.mass;
      const x = m[0] - b.vx, z = m[2] - b.vz, l = Math.sqrt(x * x + z * z), k = l < 1e-6 ? 0 : Math.min(hold, l * b.m / 0.001) / l;
      b.fx = (f[0] + k * x) * o.share; b.fy = 0; b.fz = (f[2] + k * z) * o.share; b.tx = 0; b.ty = f[4]; b.tz = 0;
      b.integrate(0.001);
    }
  }

  // Between two ticks the picture runs on by the milliseconds left over, or the truck would move in fits and starts.
  _show(dt, want) {
    const { v } = this, steps = Math.floor(this.acc * 1000), k = Math.exp(-dt / FADE);
    v.getState(this.now); this.ahead = true;
    if (steps > 0) { v.applyDriver(...want, steps / 1000); for (let i = 0; i < steps; i++) { this.contacts.solve(); v.step(0.001); } }
    this.over = steps / 1000;
    for (let i = 0; i < 3; i++) this.off[i] *= k;
    this.offTurn = part(this.offTurn, k);
    if (Math.abs(this.off[0]) + Math.abs(this.off[1]) + Math.abs(this.off[2]) > 1e-4 || this.offTurn[3] < 0.9999999) displace(v, this.off, this.offTurn);
  }

  /** Another truck came, with this config. */
  meet(id, cfg) {
    this.part(id);
    const body = new Body(cfg.chassis.mass, cfg.chassis.ix, cfg.chassis.iy, cfg.chassis.iz); body.py = -1e4;
    const mass = cfg.axles.reduce((m, a) => m + a.mass, cfg.chassis.mass);
    this.others.set(id, { body, entry: this.contacts.add(body, cfg), motion: [0, 0, 0, 0, 0, 0], mass, share: cfg.chassis.mass / mass, known: false });
  }
  part(id) { const o = this.others.get(id); if (o) { this.contacts.remove(o.entry); this.others.delete(id); } }
  clear() { for (const id of [...this.others.keys()]) this.part(id); }

  /** A snapshot came from the server (see readSnapshot). */
  snapshot(s) {
    if (!this.live || !s.state || s.state.length !== this.v.stateSize || s.ack < this.lastAck) return;
    this.lastAck = s.ack;
    this._keepAhead(s);
    const shownPlace = [this.v.chassis.px, this.v.chassis.py, this.v.chassis.pz], shownTurn = quat(this.v.chassis), wasShown = this.ahead;
    this.settle();
    for (const o of s.others) {
      const k = this.others.get(o.id);
      if (!k) continue;
      const b = k.body, p = o.pose;
      b.px = p[1]; b.py = p[2]; b.pz = p[3]; b.qx = p[4]; b.qy = p[5]; b.qz = p[6]; b.qw = p[7]; b.updateR();
      [b.vx, b.vy, b.vz, b.wx, b.wy, b.wz] = k.motion = o.motion;
      if (k.known) this.contacts.moved(k.entry);
      k.known = true;
    }
    const since = this.next - 1 - s.ack, mine = s.ack > 0 && since >= 0 && since < KEPT - 1 && this.inputs[s.ack % KEPT]?.n === s.ack ? this.states[s.ack % KEPT] : null;
    if (mine && !this.fresh && !this._touching() && this._same(mine, s.state)) {
      for (const o of this.others.values()) { this._carry(o.body, since * TICK); this.contacts.moved(o.entry); }
      return;
    }

    // Back to the server's tick, and forward again from there.
    const { v } = this, before = [v.chassis.px, v.chassis.py, v.chassis.pz], turnBefore = quat(v.chassis);
    v.setState(s.state); this.contacts.moved(this.me);
    if (since >= KEPT - 1 || since < 0) this.next = s.ack + 1 + Math.max(this.want, 6);   // too far apart: start over from here
    else {
      for (let n = s.ack + 1; n < this.next; n++) {
        const input = this.inputs[n % KEPT];
        if (input && input.n === n) this._again(input);
        for (let i = 0; i < TICK_STEPS; i++) { this.contacts.solve(); this._drift(); v.step(0.001); }
        if (input && input.n === n) v.getState(this.states[n % KEPT]);
        this.stats.replayed++;
      }
    }
    // The rules of a game mod did not see those ticks: to them the truck is elsewhere, and at another speed, from one step to the next. So they are told.
    this.world.moved(v.id);
    // What the picture showed, against what it will show now.
    const c = v.chassis, gap = [before[0] - c.px, before[1] - c.py, before[2] - c.pz], far = Math.hypot(...gap), fresh = this.fresh;
    this.fresh = false;
    if (!fresh) { this.stats.corrections++; this.stats.most = Math.max(this.stats.most, far); if (far > 0.1) this.stats.visible++; }
    if (fresh || far > SNAP) { this.off = [0, 0, 0]; this.offTurn = [0, 0, 0, 1]; this.jumped?.(far); } else {
      for (let i = 0; i < 3; i++) this.off[i] += gap[i];
      const q = quat(c), back = [-q[0], -q[1], -q[2], q[3]];
      this.offTurn = unit(mul(this.offTurn, mul(turnBefore, back)));
    }
    if (wasShown) {   // the frame that shows the truck may come before the next call of frame()
      v.getState(this.now); this.ahead = true;
      if (!fresh && far <= SNAP) { const q = quat(c); displace(v, [shownPlace[0] - c.px, shownPlace[1] - c.py, shownPlace[2] - c.pz], unit(mul(shownTurn, [-q[0], -q[1], -q[2], q[3]]))); }
    }
  }

  // With another truck this near, both have to be driven forward again from the same tick, or they meet at two different times.
  _touching() {
    const c = this.v.chassis;
    for (const o of this.others.values()) if (this.contacts.on && Math.hypot(o.body.px - c.px, o.body.py - c.py, o.body.pz - c.pz) < TOUCH) return true;
    return false;
  }

  // The state begins with the chassis: place (3), turn (4), speed (3), spin (3).
  _same(a, b) {
    const place = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), speed = Math.hypot(a[7] - b[7], a[8] - b[8], a[9] - b[9]);
    const turn = 1 - Math.abs(a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6]);
    return place < SAME.place && speed < SAME.speed && turn < SAME.turn * SAME.turn / 8;
  }

  _again(input) {
    const { v, world } = this;
    for (const c of input.commands) {
      if (c.type === 'start') { const z = world.ground.zones[c.value]; if (z) v.reset(z.x, z.z, z.heading); } else applyCommand(v, c);
    }
    v.applyDriver(...input.axes, TICK);
  }

  // Straight on and round at the same rate: near enough for a tenth of a second.
  _carry(b, t) { b.px += b.vx * t; b.py += b.vy * t; b.pz += b.vz * t; const h = t / 2, q = unit(mul([b.wx * h, b.wy * h, b.wz * h, 1], quat(b))); [b.qx, b.qy, b.qz, b.qw] = q; b.updateR(); }

  // The inputs have to reach the server before it needs them. Run a little faster while too few wait there, a little slower while too many do.
  _keepAhead(s) {
    this.least = Math.min(this.least, s.lead);
    if (s.lead <= 0 && !this.fresh) { if (this.owed < TICK) this.want = Math.min(WANT[1], this.want + (s.lead < -4 ? 3 : 1)); this.calm = 0; this.owed = Math.min(30, this.want - s.lead) * TICK; this.least = Infinity; this.seen = -8; this.rate = 1; return; }   // what is under way now is late already, so wait before judging again
    if (++this.seen < 20) return;
    if (++this.calm > 20 && this.want > WANT[0]) { this.want--; this.calm = 0; }   // twenty seconds without one coming late: try with fewer
    const off = this.want - this.least;
    this.rate = 1 + Math.max(-0.04, Math.min(0.04, off * 0.01));
    if (off < -25) { this.owed += (off + 4) * TICK; this.rate = 1; }
    this.seen = 0; this.least = Infinity;
  }

  /**
   * Another truck near this one is drawn where it is expected to be now, since that is where it can be bumped into.
   * ghost: the vehicle as together.js placed it, a moment ago; it is moved on.
   */
  bring(id, ghost) {
    const o = this.others.get(id);
    if (!o || !o.known) return;
    const c = this.v.chassis, b = o.body, far = Math.hypot(b.px - c.px, b.py - c.py, b.pz - c.pz), k = Math.max(0, Math.min(1, (CLOSE[1] - far) / (CLOSE[1] - CLOSE[0])));
    if (k === 0) return;
    const g = ghost.chassis, t = this.over || 0, back = [-g.qx, -g.qy, -g.qz, g.qw];
    displace(ghost, [(b.px + b.vx * t - g.px) * k, (b.py + b.vy * t - g.py) * k, (b.pz + b.vz * t - g.pz) * k], part(unit(mul(quat(b), back)), k));
  }
}
