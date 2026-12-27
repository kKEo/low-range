// What one truck did, for the record of activity: how long and how far it was driven, how fast at most, what happened to
// it, and its way over the ground. It only looks at the truck, so a drive is the same to the last bit with and without it.
// It knows nothing of a server or a network: the game server keeps one for each driver, the page one for who drives alone.
//
//   const tally = new Tally(vehicle, terrain.zones);
//   tally.step(dt, here)         after the world moved on by dt seconds. A tick or a frame at a time will do. here: false while the
//                                driver is away: the truck rolls on, and none of that counts
//   tally.command(cmd, result)   after a command (see commands.js), with what World.send returned for it
//   tally.event(e)               an entry of World.events about this truck, before the step() for the same time
//   tally.take(last)             what there is to tell. last: the drive is over, so the way is told up to where the truck is
//
// take() gives { totals, route, events }. The totals are for the whole drive so far, the other two only what is new since
// the last time:
//   totals   { seconds, moving, metres, top (km/h), recoveries, over, edges, starts }
//   events   [{ type, at (ms, by the clock), data }]
//            'start' { zone, lane, x, z }, 'recovered' { x, z }, 'rolled over' { x, z }, 'edge' { x, z } (where it went over the edge),
//            'transfer' { value } or { value, refused }, 'lock' { axle, value }, 'tyres' { down }, 'gearbox' { value }, 'abs' { value }
//   route    a flat list, four whole numbers a point: tenths of a second since the point before, x and z in tenths of a metre,
//            and tenths of a km/h. There is a point every two seconds in which the truck got anywhere.
//
// A truck that is put somewhere (at the beginning, at a start, back from the edge) did not drive there, nor did one to which
// its driver comes back. The point where it was put has the speed -1, which no other has: a line on a map begins at such a point, and must not be drawn to it.
//
// Distance and speed are measured level, as on a map. A truck that is thrown about, by a push no tyre could give or by a
// slip of the physics, adds nothing to either until it moves like a truck again.
import { TRANSFER } from './physics/drivetrain.js';
import { REFUSED } from './commands.js';

const EVERY = 2;                 // seconds between two points of the way, and
const APART = 0.5;               // metres the truck must have got away from the last one
const PUT = 1;                   // seconds between two points where the truck was put, for that can be asked for many times a second
const MOST_POINTS = 45000;       // of one drive: a day
const STRIDE = 0.25;             // metres. Shorter ways are not added up, or a truck that rocks in place would get far
const CREEP = 0.2;               // m/s from which it counts as moving
export const FASTEST = 70;       // m/s. No truck does that, and
const GAIN = 12;                 // m/s in a second, about what tyres and a slope can give at most
const THROWN = 5;                // m/s beyond that, from which it is no longer driving
const OVER = 1;                  // seconds on its roof or side after which it has rolled over
export const BURST = 40, REFILL = 0.2;  // events told at once, and how many more in a second after that. A page can send hundreds
export const MOST_EVENTS = 2000;        // of one drive

const r1 = (x) => Math.round(x * 10) / 10;

export class Tally {
  /** vehicle: the truck. zones: the starts of its ground, for their names. now(): ms by the clock, for the events. */
  constructor(vehicle, zones = [], { now = Date.now } = {}) {
    this.v = vehicle; this.zones = zones; this.now = now;
    this.seconds = 0; this.moving = 0; this.metres = 0; this.top = 0;
    this.recoveries = 0; this.over = 0; this.edges = 0; this.starts = 0;
    this.route = []; this.events = []; this.points = 0; this.told = 0; this.left = BURST;
    const c = vehicle.chassis, d = vehicle.drive;
    this.x = c.px; this.z = c.pz;             // where the truck was last seen
    this.fromX = this.x; this.fromZ = this.z; // up to where the distance is added up
    this.pace = Math.min(Math.hypot(c.vx, c.vz), FASTEST) || 0;   // m/s: how fast it goes, as far as a truck can have got to that
    this.down = 0; this.lying = false;        // seconds upside down, and whether that has been counted
    this.put = true;                          // it was put somewhere, and the route does not say so yet
    this.sincePut = PUT; this.sincePoint = 0; // seconds since the last such point, and since any
    this.pointX = 0; this.pointZ = 0; this.pointAt = 0;   // the last point; its time in tenths of a second
    this.set = { transfer: TRANSFER[d.transfer], front: d.lockF, rear: d.lockR, tyres: vehicle.aired, abs: vehicle.abs, gearbox: d.manual };
  }

  /** Look at the truck, dt seconds later. This runs all the time, so it makes no objects. */
  step(dt, here = true) {
    const c = this.v.chassis, x = c.px, z = c.pz, speed = Math.sqrt(c.vx * c.vx + c.vz * c.vz), pace = Math.min(speed, this.pace + GAIN * dt, FASTEST);
    if (here) { this.seconds += dt; this.sincePut += dt; this.sincePoint += dt; }
    if (this.left < BURST) this.left += dt * REFILL;
    if (!(Math.abs(x) + Math.abs(z) + speed < Infinity)) return;   // lost: the world puts it back
    if (!here) { this._put(pace); return; }   // its driver takes it up again where it is by then, at the speed it has
    const dx = x - this.x, dz = z - this.z, reach = FASTEST * dt + 0.5;
    if (dx * dx + dz * dz > reach * reach) this._put(); else this.pace = pace;   // put: nobody said so, but it cannot have driven there
    this.x = x; this.z = z;
    if (speed > this.pace + THROWN) { this.fromX = x; this.fromZ = z; } else {
      if (this.pace > this.top) this.top = this.pace;
      if (speed > CREEP) this.moving += dt;
      const ax = x - this.fromX, az = z - this.fromZ, d2 = ax * ax + az * az;
      if (d2 >= STRIDE * STRIDE) { this.metres += Math.sqrt(d2); this.fromX = x; this.fromZ = z; }
    }
    if (this.v.upsideDown) { this.down += dt; if (this.down > OVER && !this.lying) this._over(); } else { this.down = 0; if (c.r11 > 0.5) this.lying = false; }
    if (this.put) { if (this.sincePut >= PUT) { this.put = false; this.sincePut = 0; this._point(-1); } } else if (this.sincePoint >= EVERY) this._reach();
  }

  command(cmd, result) {
    const { v } = this, c = v.chassis;
    if (result !== null) {
      if (cmd.type === 'transfer' && (result === REFUSED.TOO_FAST || result === REFUSED.NOT_FITTED || result === REFUSED.MOD)) this._event('transfer', { value: cmd.value, refused: result });
      return;
    }
    switch (cmd.type) {
      case 'recover': this._righted(); this.recoveries++; this._event('recovered', { x: r1(c.px), z: r1(c.pz) }); break;
      case 'start': this._righted(); this.starts++; this._put(); this._event('start', { zone: cmd.value, lane: this.zones[cmd.value]?.name ?? '', x: r1(c.px), z: r1(c.pz) }); break;
      case 'place': this._righted(); this._put(); break;
      case 'transfer': this._switch('transfer', cmd.value, 'transfer', { value: cmd.value }); break;
      case 'lock': this._switch(cmd.axle, !!cmd.value, 'lock', { axle: cmd.axle, value: !!cmd.value }); break;
      case 'air': this._switch('tyres', !!cmd.value, 'tyres', { down: !!cmd.value }); break;
      case 'abs': this._switch('abs', !!cmd.value, 'abs', { value: !!cmd.value }); break;
      case 'gearbox': this._switch('gearbox', cmd.value === 'manual', 'gearbox', { value: cmd.value }); break;
      default:   // the pedals and the gears: too many to be of interest
    }
  }

  event(e) { if (e.type === 'edge') { this.edges++; this._event('edge', { x: r1(this.x), z: r1(this.z) }); this._put(); } }

  take(last = false) {
    if (last && !this.put) this._reach();
    const { route, events } = this;
    this.route = []; this.events = [];
    return { totals: { seconds: r1(this.seconds), moving: r1(this.moving), metres: r1(this.metres), top: r1(this.top * 3.6), recoveries: this.recoveries, over: this.over, edges: this.edges, starts: this.starts }, route, events };
  }

  /** The totals count everything; this list has an end, for a page can send commands without one. */
  _event(type, data) { if (this.left < 1 || this.told >= MOST_EVENTS) return; this.left--; this.told++; this.events.push({ type, at: Math.round(this.now()), data }); }

  /** A switch was set. Set to what it was at already, nothing happened. */
  _switch(name, to, type, data) { if (this.set[name] !== to) { this.set[name] = to; this._event(type, data); } }

  _over() { this.lying = true; this.over++; this._event('rolled over', { x: r1(this.x), z: r1(this.z) }); }
  /** The driver had it put on its wheels. Whoever is quick about it has rolled over all the same. */
  _righted() { if (this.down > 0 && !this.lying) this._over(); this.down = 0; this.lying = false; }

  /** The truck is somewhere else now, without having been driven there. pace: how fast it goes, for it stands when it was put. */
  _put(pace = 0) {
    if (!this.put && this.sincePut >= PUT) this._reach();   // the line ends where it was last
    const c = this.v.chassis;
    this.x = this.fromX = c.px; this.z = this.fromZ = c.pz; this.pace = pace; this.put = true;
  }

  /** A point where the truck was last seen, if that is far enough from the one before. */
  _reach() { const dx = this.x - this.pointX, dz = this.z - this.pointZ; if (dx * dx + dz * dz >= APART * APART) this._point(Math.round(this.pace * 36)); }

  _point(speed) {
    if (this.points >= MOST_POINTS) return;
    const at = Math.round(this.seconds * 10);
    for (; at - this.pointAt > 32767; this.pointAt += 32767, this.points++) this.route.push(32767, Math.round(this.pointX * 10), Math.round(this.pointZ * 10), 0);   // it stood for an hour
    this.route.push(at - this.pointAt, Math.round(this.x * 10), Math.round(this.z * 10), speed);
    this.points++; this.pointAt = at; this.pointX = this.x; this.pointZ = this.z; this.sincePoint = 0;
  }
}
