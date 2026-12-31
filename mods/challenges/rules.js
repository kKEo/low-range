// The rules: ten eggs on board, lanes with sides, and R for a fresh start. They follow every truck in the world
// and add nothing to its forces, so the trucks drive as they always do. What happens to a truck they note with the
// world (world.note), for whoever shows or counts it: { type: 'egg', broken, eggs, g }, { type: 'out' }, { type: 'void' } for a
// finish reached after leaving the lane, and { type: 'end', how, lane, cleared, time, eggs, total, along, round } when an attempt is over.

import { EGGS, KNOCK, total } from './score.js';
import { where } from '../../src/lanes.js';

const G = 9.81, SMOOTH = 60;   // the chassis' acceleration is smoothed over 1/60 s: what the load feels, not the solver's noise
const QUIET = 0.2;             // seconds under 1 g that end a knock; what comes after is the next one

export class Rules {
  constructor(world) {
    this.world = world;
    this.cars = [];        // per vehicle: the attempt it is on
    this.only = null;      // the one lane that may be driven, by its place in the starts, during a round
    this.held = false;     // true: everyone is held at the start on the handbrake
    this.round = 0;        // the round of a match that an attempt begun now is driven in, 0 outside one: its end says so
    this._at = new Float64Array(2);   // for where: how far along its lane a truck is, and how far off
  }

  /**
   * The attempt vehicle `car` is on: { lane, way, at, on, eggs, time, along, out, side, ... }. `lane` is the start's place among the starts, -1 off the timed lanes; `way` the lane itself, one
   * of world.lanes; `at` how far along it the truck is, metres; `along` how far it has got at most, as a share of the way to where the run ends.
   */
  attempt(car) { return this.cars[car] || this._fresh(car, this.world.runs[car] ? this.world.ground.zones.indexOf(this.world.runs[car].zone) : -1); }

  _fresh(car, lane) {
    const way = this.world.lanes.find((l) => l.index === lane) || null, c = this.world.vehicles[car].chassis;
    return this.cars[car] = { lane: way ? lane : -1, way, side: way ? way.side : 0, at: 0, round: this.round,
      on: false, eggs: EGGS, time: 0, along: 0, out: false, vx: c.vx, vy: c.vy, vz: c.vz, ax: 0, ay: 0, az: 0, peak: 0, broke: 0, quiet: 0 };
  }

  step(dt) {
    const W = this.world;
    for (let i = 0; i < W.vehicles.length; i++) {
      const run = W.runs[i], a = this.attempt(i), c = W.vehicles[i].chassis;
      if (run && a.lane >= 0 && run.state === 'running') {
        a.on = true; a.time = run.time;
        this._knock(i, a, c, dt);
        where(a.way, c.px, c.pz, a.at, this._at); a.at = this._at[0];
        if (!a.out) {
          const along = a.at / Math.max(1, a.way.length - a.way.reach);
          if (along > a.along) a.along = Math.min(1, along);
          if (this._at[1] > a.side) { a.out = true; this._say(i, { type: 'out' }); this._end(i, a, false, 'out'); }
        }
      }
      a.vx = c.vx; a.vy = c.vy; a.vz = c.vz;
    }
  }

  _knock(car, a, c, dt) {
    const k = Math.min(1, dt * SMOOTH);
    a.ax += ((c.vx - a.vx) / dt - a.ax) * k; a.ay += ((c.vy - a.vy) / dt - a.ay) * k; a.az += ((c.vz - a.vz) / dt - a.az) * k;
    const g = Math.sqrt(a.ax * a.ax + a.ay * a.ay + a.az * a.az) / G;
    if (g <= 1) { if (a.peak && (a.quiet += dt) > QUIET) { a.peak = 0; a.broke = 0; } return; }
    a.quiet = 0;
    if (g <= a.peak) return;
    a.peak = g;
    const due = Math.min(a.eggs + a.broke, Math.max(0, Math.ceil(g - KNOCK)));   // what this one knock breaks in all
    if (due > a.broke) { const n = due - a.broke; a.broke = due; a.eggs -= n; this._say(car, { type: 'egg', broken: n, eggs: a.eggs, g }); }
  }

  event(e) {
    // The ground or its starts were changed under the trucks, as in the editor. That names no truck, so it comes first. The attempts were on lanes of the ground as
    // it was, so they are forgotten, and nothing is noted of it. `only`, `held` and `round` stay: a match keeps the editor closed.
    if (e.type === 'ground') { this.cars.length = 0; return; }
    const a = this.attempt(e.car);
    if (e.type === 'run') { a.time = e.run.time; if (!a.out) this._end(e.car, a, e.outcome === 'cleared', e.outcome === 'cleared' ? 'cleared' : 'over'); else this._say(e.car, { type: 'void' }); } else if (e.type === 'start') {
      this._end(e.car, a, false, 'left');
      this._fresh(e.car, this.world.ground.zones.indexOf(e.zone));
    } else if (e.type === 'moved') {   // put there, not driven: the jump in speed is no knock, so the next step measures from the speed the truck has now. A knock that only the server saw is forgiven with it.
      const c = this.world.vehicles[e.car].chassis; a.vx = c.vx; a.vy = c.vy; a.vz = c.vz;
      if (!a.way) return;
      where(a.way, c.px, c.pz, a.at, this._at);
      if (this._at[1] > a.side) where(a.way, c.px, c.pz, 0, this._at, Infinity);   // not near where it was: after the line of an online game stood still, the server may have it a leg further on, or back
      a.at = this._at[0];
    }
  }

  // An attempt counts once, however it ends. Returns what was noted of its end, or null when it had not begun or was over already.
  _end(car, a, cleared, how) {
    if (!a.on || a.ended) return null;
    a.ended = true;
    return this._say(car, { type: 'end', how, lane: a.lane, cleared, time: a.time, eggs: a.eggs, total: total(a.time, a.eggs), along: cleared ? 1 : Math.min(0.99, a.along), round: a.round });
  }

  /** Close the attempt vehicle `car` is on, as when the bell rings: it counts for how far it got. Returns its end as it was noted, or null when there was none to close. */
  close(car) { return this._end(car, this.attempt(car), false, 'bell'); }

  _say(car, n) { this.world.note('challenges', n, car); return n; }

  /**
   * From the match, where a server drives the trucks and has these rules on each (room.rule in server.js). Such a world has one truck. { round, only, held }: the round that
   * an attempt begun now counts for, the one lane that may be driven, and whether the truck is held at the start. { close: true } rings the bell first, for the attempt it is on.
   */
  message(m) {
    if (m.close) this.close(0);
    if (m.round !== undefined) { this.round = m.round; this.only = m.only ?? null; this.held = m.held === true; }
  }

  command(cmd) {
    if (cmd.type === 'drive') return this.held ? { instead: { ...cmd, fwd: 0, back: 0, hand: 1 } } : undefined;
    const lane = this.only ?? this.attempt(cmd.car ?? 0).lane;
    if (lane < 0) return undefined;
    if (cmd.type === 'recover') return { instead: { type: 'start', value: lane }, say: 'Back at the start with ten fresh eggs.' };
    if (this.only !== null && ((cmd.type === 'start' && cmd.value !== lane) || cmd.type === 'place')) return { instead: { type: 'start', value: lane }, say: `This round is on ${this.world.ground.zones[lane]?.name ?? 'the lane'}.` };   // `only` may name a start this ground does not have: that must not end the rules
    return undefined;
  }
}

export default (world) => new Rules(world);
