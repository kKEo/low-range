// This page's truck in an online game. It drives at once, on the page's own physics, and tells the server what the
// driver does. When the server says that the truck was elsewhere at some tick, the page goes back to that tick, takes
// over the server's truck, and drives the ticks since then again with the same inputs. The jump that is left is
// taken out of the picture over the next moments, never out of the physics.
//
// The other trucks near it are not driven here. They are moved on from where the server had them to where they are
// expected to be by now, so that they are drawn where they can be bumped into.
//
// Nothing here draws or opens a connection, so the tests run it under Node.

import { TICK, TICK_STEPS, axes as rounded } from './online.js';
import { applyCommand } from './commands.js';
import { Body } from './physics/body.js';
import { TruckContacts } from './physics/contact.js';
import { alike } from './physics/damage.js';

const KEPT = 256;               // ticks that can be gone back over
const SAME = { place: 0.01, turn: 0.004, speed: 0.06 };   // closer than this the server's truck is this one
const TOUCH = 12;               // metres within which another truck may be bumped into before the next snapshot
const SNAP = 3;                 // metres from which a jump is shown as one
const FADE = 0.11;              // seconds in which a jump fades to a third
const WANT = [2, 24];           // ticks of input that should always wait at the server: at best, and on a line where they come in bursts
const HURRY = 0.12;             // how much faster than the clock the page may run to catch up
const DRAG = 7;                 // m/s²: how hard a pushed truck's tyres hold it, for the others, which are not simulated here
const CLOSE = [8, 15];          // metres: nearer than the first, another truck is drawn where it is now; beyond the second, where it was a moment ago
const SOFT = 0.17;              // seconds in which each spring of such a truck takes up two thirds of what it is off. All four together bring the body along in about 0.12 s
const HANGS = [0.05, 0.15];     // metres between a wheel and the ground: up to the first it stands, from the second on it hangs in the air
const ROUND = 2;                // metres behind and ahead of such a truck's way that count for the slope it is on
const EVEN = 0.1;               // seconds in which a new slope is taken up by two thirds, or the truck would twitch with every rock that comes into that stretch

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

// --- another truck, drawn where it is expected to be: it rides the ground there ----------------------------

const TREAD = Array.from({ length: 13 }, (_, i) => [i / 6 - 1, Math.sqrt(1 - (i / 6 - 1) ** 2)]);   // points along the lower half of a tyre, in radii: how far ahead of its middle, and how far below it
const _g = new Float64Array(3), _a = new Float64Array(3), _b = new Float64Array(3);
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
/** A small turn of a truck with this heading: its nose up by `pitch` and its left side up by `roll`, radians. */
const lean = (heading, pitch, roll) => { const s = Math.sin(heading) / 2, c = Math.cos(heading) / 2; return unit([s * roll - c * pitch, 0, c * roll + s * pitch, 1]); };
/** Raise one body by `up`, and turn it by q about its own middle. */
const nudge = (body, up, q) => displace({ chassis: body, axles: [] }, [0, up, 0], q);

/** Where the middle of a wheel is. The list is used again by the next call. */
const middle = (v, w) => v.axles[w.axle].body.toWorld(w.lx, 0, 0, _a);
/** How far a wheel is above its seat, which is the lowest its middle can be where it is, for the ground under its tread. Less than nothing where the ground presses the tyre in. */
function clear(v, w) {
  const b = v.axles[w.axle].body, [x, y, z] = middle(v, w), R = v.cfg.tire.radius, way = Math.atan2(b.r02, b.r22) + w.steer, fx = R * Math.sin(way), fz = R * Math.cos(way);
  let seat = -Infinity;
  for (const [ahead, below] of TREAD) { v.terrain.probe(x + ahead * fx, z + ahead * fz, _g); seat = Math.max(seat, _g[0] + below * R); }
  return y - seat;
}

/**
 * How steep the ground goes up on the way of a truck that is moved on by x and z: metres a metre, less than nothing for down. It is the mean of the middle
 * half of the slopes between points along that way, so a step, a log or a rock does not count, and a hill does in full.
 */
function slopeOn(v, x, z) {
  const far = Math.hypot(x, z), { px, pz } = v.chassis, step = (far + 2 * ROUND) / 16, slopes = [];
  if (far < 1e-6) return 0;
  for (let i = 0, was = 0; i <= 16; i++) { const d = (i * step - ROUND) / far; v.terrain.probe(px + x * d, pz + z * d, _g); if (i) slopes.push(clamp((_g[0] - was) / step, -1, 1)); was = _g[0]; }
  return slopes.sort((a, b) => a - b).slice(4, 12).reduce((sum, m) => sum + m, 0) / 8;
}

/**
 * Does a bank stop a wheel that is moved on from x0, z0? 0 .. 1: not at all where the ground on its way, and a diameter further on, nowhere rises by more than
 * the wheel's radius within that length, which is all a tyre can climb; and for certain from one and a half times that much on.
 */
function stopped(v, w, x0, z0) {
  const R = v.cfg.tire.radius, [x1, , z1] = middle(v, w), x = x1 - x0, z = z1 - z0, far = Math.hypot(x, z), n = Math.min(60, Math.ceil(2 * far / R) + 4), rises = [];
  if (far < 1e-6) return 0;
  for (let i = 0, a = 0, b = 0; i <= n; i++) { const d = i / n * (1 + 2 * R / far); v.terrain.probe(x0 + x * d, z0 + z * d, _g); if (i > 1) rises.push(_g[0] - b); b = a; a = _g[0]; }
  return clamp(2 * Math.max(...rises) / R - 2, 0, 1);
}

/**
 * The lowest an axle can lie: by how much its left and its right wheel go up, less than nothing for down. need: what the ground under each asks for at least.
 * reach: how much longer the strut on each side can still get. own: the share of a wheel's way that the strut on its side goes along; the rest it has from the other wheel.
 */
function lie([left, right], reach, own) {
  const off = 1 - own, hang = (i, other) => -(reach[i] + off * other) / own;
  let l = (off * reach[1] - own * reach[0]) / (own - off), r = (off * reach[0] - own * reach[1]) / (own - off);   // both wheels hang
  if (left > l) { l = left; r = Math.max(right, hang(1, l)); } else if (right > r) { r = right; l = Math.max(left, hang(0, r)); }
  return [l, r];
}

/**
 * Move a truck that is only drawn on by x and z, turn it by `turn` about the vertical, and let it ride the ground there. Its poses put its wheels as high as
 * the ground was where they come from: moved on as one stiff piece, they would float over the ruts and sink into the rocks.
 * - It goes up or down with the slope of the ground on that way. On a descent the ground is a metre lower where a fast truck is by now, and its body would be
 *   far too slow to get down there on its springs.
 * - Its wheels go to the ground there at once, pressed in as far as they were. An axle that finds none in reach hangs on its struts, as low as they let it,
 *   and one that hung before no lower than it did. So a truck that drives off a ledge comes down once, and one in the air flies on. A wheel does not go up
 *   a sheer bank, which stops the real one: it stays as high as it was and is drawn in the bank for a moment, until the poses say what became of it.
 * - Its body goes after its axles softly, on its springs, but at once where a bump stop is flat or a tyre meets its arch, or the springs would be drawn past their ends.
 * - A truck that no wheel holds, in the air or afloat, goes back to the height its poses give it, or as far below that as it fell since. One on its side or
 *   roof is only moved on.
 * near: 0 .. 1, how much of the way to where it is expected this is; a wheel in the air keeps that much less of its height. fell: how far it is expected to
 * have come down since its poses, metres, 0 or less. dt: seconds since the truck was last drawn. ride: what this returned the last time, or null: how far its
 * body is from where the poses have it, [up, nose up, left side up], then how much of the first is for the slope, and that slope.
 */
function rideOn(v, x, z, turn, near, fell, ride, dt) {
  const { chassis: c, axles, cfg } = v, heading = v.heading + turn, upright = clamp(5 * c.r11 - 2.5, 0, 1), R = cfg.tire.radius;
  const from = v.wheels.map((w) => [...middle(v, w)]), gap = v.wheels.map((w) => clear(v, w)), hangs = gap.map((d) => clamp((d - HANGS[0]) / (HANGS[1] - HANGS[0]), 0, 1)), aloft = Math.min(...hangs);
  const long = axles.map((ax) => ax.struts.map((s) => { c.toWorld(s.cx, s.cy, s.cz, _a); ax.body.toWorld(s.bx, s.by, s.bz, _b); return Math.hypot(_a[0] - _b[0], _a[1] - _b[1], _a[2] - _b[2]); }));
  const under = v.wheels.map((w) => { const [x, y, z] = middle(v, w); return Math.max(0, cfg.archRoom + axles[w.axle].cfg.y - (x - c.px) * c.r01 - (y - c.py) * c.r11 - (z - c.pz) * c.r21); });   // how far each wheel can still come up under its arch
  // As one piece first, with the body as it rode on the last frame, so that the axles stay where they belong under it. In the air it does not go with the
  // slope but back to where the poses have it, and down by what it fell since.
  let slope = slopeOn(v, x, z); if (ride) slope = ride[4] + (slope - ride[4]) * (1 - Math.exp(-dt / EVEN));
  const along = slope * Math.hypot(x, z), ease = 1 - Math.exp(-dt / SOFT), rode = ride ? ride.slice(0, 3) : [0, 0, 0];
  rode[0] += (along - (ride ? ride[3] : 0)) * (1 - aloft);
  for (let i = 0; i < 3; i++) rode[i] = (rode[i] + ((i ? 0 : fell) - rode[i]) * ease * aloft) * upright;
  displace(v, [x, rode[0], z], mul(lean(heading, rode[1], rode[2]), [0, Math.sin(turn / 2), 0, Math.cos(turn / 2)]));
  const springs = axles.flatMap((ax, i) => {
    const own = 0.5 + ax.cfg.springX / cfg.track, need = ax.wheels.map((w) => {
      const [x0, y0, z0] = from[w.i], on = y0 + along - middle(v, w)[1], up = Math.min(gap[w.i], gap[w.i] * (1 - near)) - clear(v, w) - on, meets = clamp(4 * up / R - 0.5, 0, 1);   // on: to where the slope alone takes it. up: from there to the ground
      return (on + up * (meets ? 1 - meets * stopped(v, w, x0, z0) : 1)) * upright;
    });
    const up = lie(need, ax.struts.map((s, j) => Math.max(0, s.max - long[i][j]) * (1 - hangs[ax.wheels[j].i])), own);
    nudge(ax.body, (up[0] + up[1]) / 2, lean(heading, 0, (up[0] - up[1]) / cfg.track));
    // up: by how much its lower end went up. free: the wheel on its side hangs. room: by how much it can still get shorter.
    // A wheel under its arch is no spring: it pushes only once there is no room left.
    return [...ax.struts.map((s, j) => ({ x: s.cx, z: s.cz, up: up[j] * own + up[1 - j] * (1 - own), free: up[j] > need[j], room: Math.max(0, long[i][j] - s.bump + cfg.strut.hardAt) })),
      ...ax.wheels.map((w, j) => ({ x: w.lx, z: ax.cfg.z, up: up[j], stop: true, room: under[w.i] }))];
  });
  // Then the body. Every spring moves it as a push at its upper end would, by the body's weight and how that is spread: to where the spring is as long as it
  // was, or, as far as no wheel holds the truck, only up.
  const { mass, ix, iz } = cfg.chassis, go = [0, 0, 0], at = (m, s) => m[0] + m[1] * s.z + m[2] * s.x;
  // In the second round only what is at its end pushes: a spring further on in the list may have taken some of its room back.
  for (const soft of [ease, 0]) for (const s of springs) {
    const gone = at(go, s), to = s.up + aloft * ((s.free ? 0 : Math.max(0, s.up)) - s.up);
    const push = Math.max(s.up - s.room - gone, s.stop ? 0 : soft * (to - gone)) / (1 / mass + s.z * s.z / ix + s.x * s.x / iz);
    go[0] += push / mass; go[1] += push * s.z / ix; go[2] += push * s.x / iz;
  }
  nudge(c, go[0], lean(heading, go[1], go[2]));
  return [...rode.map((r, i) => r + go[i]), along, slope];
}

export class Predictor {
  /** world: this page's, with its own truck in it as the first vehicle. say(message): to the server. */
  constructor(world, say) {
    this.world = world; this.v = world.vehicles[0]; this.say = say;
    this.contacts = new TruckContacts(); this.me = this.contacts.add(this.v.chassis, this.v.cfg, this.v);
    this.wearAt = this.v.stateSize - this.v.parts.reduce((n, p) => n + (p.state ? p.state.length : 0), 0);   // where in its state the damage begins: what its parts carry comes last, and damage is the first of them
    this.others = new Map();      // id -> { entry, body } where another truck is expected to be now; ride: how its body rides where it is drawn (see bring)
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
    this.others.set(id, { body, entry: this.contacts.add(body, cfg), motion: [0, 0, 0, 0, 0, 0], mass, share: cfg.chassis.mass / mass, known: false, ride: null });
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
    return place < SAME.place && speed < SAME.speed && turn < SAME.turn * SAME.turn / 8 && (!this.v.damage.on || alike(a, b, this.wearAt));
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
   * Another truck near this one is drawn where it is expected to be now, since that is where it can be bumped into. ghost: the vehicle as together.js placed
   * it, a moment ago. It is moved on in the plane alone, to the place and the heading of the body that contacts use, and rides the ground there (rideOn):
   * that body's height and tilt go on in a straight line, which is no way to cross rocks, but tells how far a truck in the air has fallen. Further away it is moved less, and from CLOSE[1] on not at all.
   * dt: seconds since that truck was last drawn; Infinity when it is new here or was put somewhere else, so that nothing is left of how it rode before.
   */
  bring(id, ghost, dt) {
    const o = this.others.get(id);
    if (!o || !o.known) return;
    const c = this.v.chassis, b = o.body, far = Math.hypot(b.px - c.px, b.py - c.py, b.pz - c.pz), k = clamp((CLOSE[1] - far) / (CLOSE[1] - CLOSE[0]), 0, 1);
    if (k === 0) { o.ride = null; return; }
    const g = ghost.chassis, t = this.over || 0, q = unit(mul(quat(b), [-g.qx, -g.qy, -g.qz, g.qw]));
    o.ride = rideOn(ghost, (b.px + b.vx * t - g.px) * k, (b.pz + b.vz * t - g.pz) * k, 2 * Math.atan2(q[1], q[3]) * k, k, Math.min(0, b.py + b.vy * t - g.py) * k, dt < 1 ? o.ride : null, dt);   // after a while away, or put somewhere else, how it rode before means nothing
  }
}
