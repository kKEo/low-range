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
import { Run, EDGE } from './lab.js';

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
    // What happened, for whoever shows it: { type: 'run', car, outcome, run }, { type: 'edge', car, zone }.
    // The page empties the list every frame. Without a listener it stays short: one entry per run or edge.
    this.events = [];
  }

  /** The lab track this ground is, or null in the open world. */
  get lab() { return this.ground.lab || null; }
  get time() { return this.step * this.dt; }

  /** Put a new vehicle on the ground at a start (the first one by default). Its place in `vehicles` is its `id`. */
  add(cfg = VEHICLE, zone = this.ground.zones[0]) {
    const v = new Vehicle(this.ground, cfg, this.env);
    v.id = this.vehicles.length;
    this.vehicles.push(v); this.runs.push(null);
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
    const lim = this.ground.half - (this.lab ? EDGE : MAP_EDGE);
    for (let i = 0; i < V.length; i++) {
      const c = V[i].chassis, run = this.runs[i];
      if (lim > 0 && (!Number.isFinite(c.px + c.py + c.pz) || Math.abs(c.px) > lim || Math.abs(c.pz) > lim || c.py < -30)) {   // off the map, or lost
        const zone = this.ground.zones[0];
        if (zone) { this._start(i, zone); this.events.push({ type: 'edge', car: i, zone }); continue; }
      }
      if (run) { const outcome = run.update(V[i], dt); if (outcome) this.events.push({ type: 'run', car: i, outcome, run }); }
    }
    this.step++;
  }

  // The world's own commands, which touch its rules as well as a vehicle:
  //   { type: 'start', value: n }            to start n of the ground (terrain.zones); on a lab the timed run is set up afresh
  //   { type: 'place', x, z, heading }       put the truck down there, or where it stands when x is left out; ends its timed run
  // 'recover' is the vehicle's own, but a recovery during a timed run is counted against it here.
  _apply(cmd) {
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
  }

  // On a lab, driving from a start to its finish is a timed run.
  _arm(car, zone) { this.runs[car] = this.lab && zone && zone.goal ? new Run(zone) : null; }
}
