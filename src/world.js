// The world: the ground, the vehicles on it, the rules and the clock.
//
// It owns the fixed step. Everything that changes a vehicle from outside comes in as a command (commands.js)
// and takes effect at a step boundary, so a run is fully described by the ground, the vehicles and the list
// of commands: record the list and the run can be played again, on this machine or another.
// Nothing here draws or reads a keyboard, so the bench, the tests and, later, a server run it under Node.
// The page (main.js) only picks which vehicle its camera, dash and sound follow.

import { Vehicle } from './physics/vehicle.js';
import { VEHICLE, ENV } from './physics/config.js';
import { applyCommand, REFUSED } from './commands.js';
import { PARTS } from './physics/damage.js';
import { Run, EDGE } from './lab.js';
import { lanesOf, marksOf } from './lanes.js';

const MAP_EDGE = 12;   // metres from the edge of the open world at which a truck is put back at the first start

export class World {
  constructor(ground, env = ENV) {
    this.ground = ground; this.env = env;
    this.dt = env.substep;
    this.step = 0;        // how many fixed steps have run
    this.acc = 0;         // frame time not yet stepped (see update)
    this.vehicles = [];
    this.runs = [];       // per vehicle: the timed run it is on (lab.js), or null
    this.queue = [];      // commands waiting for their step, soonest first
    this.log = null;      // set to [] to record every command as it takes effect
    this.broke = [];      // per vehicle: the parts that were broken after the last step, as Damage.broken has them
    this._damage = false;
    // What happened, for whoever shows it: { type: 'run', car, outcome, run }, { type: 'edge', car, zone }, { type: 'broke', car, part } with a part of PARTS in physics/damage.js, and what the rules of a mod
    // noted of a truck (see note): { type: 'mod', mod, car, data }. The page empties the list every frame. Without a listener it stays
    // short: one entry per run or edge, and what the mods note.
    this.events = [];
    this.mods = [];       // the rules of the game mods that are on: { id, rules, failed }, in the order they were added
    this.said = '';       // what a mod had to say about the last command it refused or replaced
    this._lanes = null;   // the lanes as they were last worked out, and what for (see lanes)
  }

  /**
   * Add the rules of a game mod (see mods.js). They look on and may turn commands down, but add no forces, so
   * a truck drives the same with them. Each function is optional:
   *   step(dt)       after the vehicles have moved, every fixed step: a thousand times a second, so make no objects
   *   event(e)       what happened: 'run', 'edge' and 'broke' as in `events`, 'start' { car, zone } when a truck was put at a start,
   *                  'moved' { car } when one was put somewhere for a reason that is not driving (see moved), and 'ground'
   *                  when the ground, the water on it or its starts were changed under the trucks (see groundChanged)
   *   command(cmd)   before a command is carried out. Return nothing to let it pass, { refuse: 'why' } to turn it
   *                  down, or { instead: cmd, say: 'why' } to carry out another one in its place
   *   message(m)     something for these rules from outside the simulation, between two steps (see tell): on a server that
   *                  drives the trucks, what the mod's part there has for the rules of one driver (room.rule)
   * Rules that throw are taken off, and failed(error) is told. The world carries on without them.
   */
  use(id, rules, failed = () => {}) { this.mods.push({ id, rules, failed }); return rules; }

  /**
   * For the rules of mod `id`: note something of truck `car` for whoever shows or counts it, as that an egg broke. It goes among `events`
   * as { type: 'mod', mod: id, car, data }: the page hands it to that mod's page part, and a server that drives the trucks to its part there.
   * `data` is plain data, and small: on a server it crosses from one thread to another, and may go on to a page.
   */
  note(id, data, car = 0) { this.events.push({ type: 'mod', mod: id, car, data }); }

  /** Say something to the rules of one mod, from outside the simulation: their message(m). Rules that throw there are taken off like any others. */
  tell(id, m) {
    const mod = this.mods.find((x) => x.id === id);
    if (!mod || !mod.rules.message) return;
    try { mod.rules.message(m); } catch (e) { this.drop(id); mod.failed(e); }
  }

  /** Take the rules of a mod off again. */
  drop(id) { this.mods = this.mods.filter((m) => m.id !== id); }

  /** Call a function of every mod's rules. The first answer to `command` ends the round. */
  _mods(hook, arg) {
    const M = this.mods;   // drop() makes a new list, so this one can be walked to its end
    for (let i = 0; i < M.length; i++) {
      const rules = M[i].rules;
      if (!rules[hook]) continue;
      try { const answer = rules[hook](arg); if (answer && hook === 'command') return answer; } catch (e) { this.drop(M[i].id); M[i].failed(e); }
    }
    return null;
  }

  _happened(e) { this.events.push(e); if (this.mods.length) this._mods('event', e); }

  /** Do hard hits wear the trucks out, and break their parts? Off unless it is switched on, and then for every truck here. Switched either way, they are whole. */
  get damage() { return this._damage; }
  set damage(on) { this._damage = !!on; for (const v of this.vehicles) v.damage.on = this._damage; this.broke.fill(0); }

  /** The lab track this ground is, or null in the open world. */
  get lab() { return this.ground.lab || null; }
  get time() { return this.step * this.dt; }

  /**
   * The timed lanes of the ground as it is now, one for every start with a finish: { index, name, path, road, far, length, side, reach }, and for a race over laps { laps, lap }, see lanes.js. They are worked out
   * when they are asked for, and it is the same list until the ground or its starts are others, as after a stroke in the editor.
   */
  get lanes() {
    const { ground, _lanes: had } = this;
    if (!had || had.zones !== ground.zones || had.changes !== ground.changes) this._lanes = { zones: ground.zones, changes: ground.changes, list: lanesOf(ground) };
    return this._lanes.list;
  }

  /** Put a new vehicle on the ground at a start (the first one by default). Its place in `vehicles` is its `id`. */
  add(cfg = VEHICLE, zone = this.ground.zones[0]) {
    const v = new Vehicle(this.ground, cfg, this.env);
    v.id = this.vehicles.length;
    v.damage.on = this._damage;
    this.vehicles.push(v); this.runs.push(null); this.broke.push(0);
    if (zone) { v.reset(zone.x, zone.z, zone.heading); this._arm(v.id, zone); }
    return v;
  }

  /**
   * Send a command. `car` defaults to the first vehicle and `step` to now. A command for now is carried out
   * at once, since the world is always between two steps when it is called, and its result is returned:
   * null when done, or why not (REFUSED in commands.js). A command for a later step waits in the queue and
   * returns undefined.
   */
  send(cmd) {
    if (cmd.car === undefined) cmd.car = 0;
    if (cmd.step === undefined || cmd.step <= this.step) { cmd.step = this.step; return this._apply(cmd); }
    let i = this.queue.length;
    while (i > 0 && this.queue[i - 1].step > cmd.step) i--;
    this.queue.splice(i, 0, cmd);
    return undefined;
  }

  /** Advance by a frame of dt seconds in fixed steps. A slow frame is cut short rather than caught up. Returns the steps run. */
  update(dt) {
    this.acc += Math.min(dt, 0.05);
    let n = 0;
    while (this.acc >= this.dt && n < 60) { this.tick(); this.acc -= this.dt; n++; }
    return n;
  }

  /** One fixed step: the commands that are due, then every vehicle, then the rules. */
  tick() {
    const q = this.queue, V = this.vehicles, dt = this.dt;
    while (q.length && q[0].step <= this.step) this._apply(q.shift());
    for (let i = 0; i < V.length; i++) V[i].step(dt);
    if (this.mods.length) this._mods('step', dt);
    const lim = this.ground.half - (this.lab ? EDGE : MAP_EDGE);
    for (let i = 0; i < V.length; i++) {
      const c = V[i].chassis, run = this.runs[i];
      if (lim > 0 && (!Number.isFinite(c.px + c.py + c.pz) || Math.abs(c.px) > lim || Math.abs(c.pz) > lim || c.py < -30)) {   // off the map, or lost
        const zone = this.ground.zones[0];
        if (zone) { this._start(i, zone); this._happened({ type: 'edge', car: i, zone }); continue; }
      }
      if (this._damage && V[i].damage.broken !== this.broke[i]) this._broken(i);
      if (run) { const outcome = run.update(V[i], dt); if (outcome) this._happened({ type: 'run', car: i, outcome, run }); }
    }
    this.step++;
  }

  // Told once for each part, and for one that a server's truck brought along just the same.
  _broken(car) {
    const now = this.vehicles[car].damage.broken, fresh = now & ~this.broke[car];
    this.broke[car] = now;
    for (let i = 0; i < PARTS.length; i++) if (fresh >> i & 1) this._happened({ type: 'broke', car, part: PARTS[i] });
  }

  // The world's own commands, which touch its rules as well as a vehicle:
  //   { type: 'start', value: n }            to start n of the ground (terrain.zones); on a lab the timed run is set up afresh
  //   { type: 'place', x, z, heading }       put the truck down there, or where it stands when x is left out; ends its timed run
  // 'recover' is the vehicle's own, but a recovery during a timed run is counted against it here.
  _apply(cmd) {
    if (this.mods.length) {
      const answer = this._mods('command', cmd);
      this.said = answer ? answer.refuse || answer.say || '' : '';
      if (answer && answer.refuse !== undefined) return REFUSED.MOD;
      if (answer && answer.instead) cmd = { ...answer.instead, car: cmd.car, step: cmd.step };
    }
    const v = this.vehicles[cmd.car];
    let result;
    if (!v) result = REFUSED.UNKNOWN;
    else if (cmd.type === 'start') {
      const zone = this.ground.zones[cmd.value];
      if (zone) { this._start(cmd.car, zone); result = null; } else result = REFUSED.UNKNOWN;
    } else if (cmd.type === 'place') {
      if (cmd.x === undefined) v.reset(v.chassis.px, v.chassis.pz, v.heading);
      else if ([cmd.x, cmd.z, cmd.heading].every(Number.isFinite)) v.reset(cmd.x, cmd.z, cmd.heading);
      else return REFUSED.UNKNOWN;
      this.runs[cmd.car] = null; result = null;
    } else {
      result = applyCommand(v, cmd);
      const run = this.runs[cmd.car];
      if (cmd.type === 'recover' && result === null && run && run.state === 'running') run.recoveries++;
    }
    if (this.log && result === null) this.log.push(cmd);
    return result;
  }

  _start(car, zone) {
    this.vehicles[car].reset(zone.x, zone.z, zone.heading);
    this._arm(car, zone);
    if (this.mods.length) this._mods('event', { type: 'start', car, zone });
  }

  /**
   * For whoever put a truck somewhere for a reason that is not driving, as the page does when it takes over the server's
   * truck in an online game (predict.js): say so once it is there. The rules of every mod are told 'moved' { car }, or they
   * would take the jump for something that happened to the truck. It does not go into `events`: the page has nothing to show.
   */
  moved(car = 0) { if (this.mods.length) this._mods('event', { type: 'moved', car }); }

  /**
   * For whoever changed the ground, the water on it or its starts under the trucks, as the editor does: say so once it is done.
   * The rules of every mod are told 'ground', or they would go on with what they worked out from the ground as it was. It names
   * no truck, and it does not go into `events`: whoever changed the ground knows of it already.
   */
  groundChanged() { this._lanes = null; if (this.mods.length) this._mods('event', { type: 'ground' }); }

  // On a lab, driving from a start to its finish is a timed run.
  // A start that says how many laps has the marks of its lane, where a closed road leads round; where none does it is timed once (lapless in lanes.js). Only such a start asks for the lanes.
  _arm(car, zone) {
    const lane = this.lab && zone && zone.goal && zone.laps ? this.lanes.find((l) => this.ground.zones[l.index] === zone) : null;
    this.runs[car] = this.lab && zone && zone.goal ? new Run(zone, lane ? marksOf(lane) : null) : null;
  }
}
