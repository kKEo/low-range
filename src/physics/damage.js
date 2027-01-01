// Damage: how worn the parts of a truck are, what wears them, and what a worn or broken part does to the driving.
//
// Eleven parts wear, each from 0 (whole) to 1 (broken): the four wheels, the four springs, the steering, the engine and the
// body. Only the part of a load above a limit counts, for as long as it lasts, and it adds up until the truck is repaired:
// wear = (load - from) * seconds / takes, with the numbers of ../tuning.js as the world has them (env.tuning). Driving as the labs are driven stays below the limits.
//
// It is a part of the step like any other (see components.js), and the first one: it sets what the others go by, which is
// a factor of exactly 1 while a thing is whole. The others say what they feel as they work (load, hit, torn). What it carries is in `state`,
// so it travels with the state of the vehicle. It is off unless it is asked for (World.damage); then nothing wears and nothing is carried.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** The parts, by their place in the list of wear. Wheels and springs are in the order of vehicle.wheels. */
export const PARTS = [
  { id: 'wheel-fl', name: 'front left wheel' }, { id: 'wheel-fr', name: 'front right wheel' }, { id: 'wheel-rl', name: 'rear left wheel' }, { id: 'wheel-rr', name: 'rear right wheel' },
  { id: 'spring-fl', name: 'front left spring' }, { id: 'spring-fr', name: 'front right spring' }, { id: 'spring-rl', name: 'rear left spring' }, { id: 'spring-rr', name: 'rear right spring' },
  { id: 'steering', name: 'steering' }, { id: 'engine', name: 'engine' }, { id: 'body', name: 'body' },
];
export const WHEEL = 0, SPRING = 4, STEERING = 8, ENGINE = 9, BODY = 10;
const KINDS = ['wheel', 'wheel', 'wheel', 'wheel', 'spring', 'spring', 'spring', 'spring', 'steering', 'engine', 'body'];

/** The places of the body that take dents: three on the nose, three on the tail, two on each side, two on the roof. */
export const PLACES = 12;
const NOSE = 3;                     // the first three of them

// What is carried: the wear, the depth of every dent in metres, which way the steering is bent (-1 .. 1, above 0 to the left), the angle of a front
// wheel that has come off its tie rod, and the seconds a repair still takes.
const N = PARTS.length, DENTS = N, BENT = N + PLACES, LOOSE = BENT + 1, WAIT = BENT + 2, SIZE = BENT + 3, NOTHING = new Float64Array(0);

const WEAK = { spring: 0.35, damper: 0.15 };   // what is left of a broken spring and its damper
const PULL = 0.07;                  // radians by which the wheels are off when the steering is bent as far as it goes
const DENT = 0.5, DEEPEST = 0.25;   // metres of dent for all the wear a body takes, and the deepest at one place
const FADES = 0.5;                  // from this much wear on the engine loses power, and
const LEAST = 0.4;                  // this share of its torque is left when it is about to stop
const SCRATCH = 0.02;               // less wear than this takes no time

/**
 * Is a truck as worn in state b as in state a? at: where the wear begins in them, which are lists made by vehicle.getState(). What is broken has to be the same,
 * and the rest to within what nobody sees or feels.
 */
export function alike(a, b, at) {
  for (let i = at; i < at + N; i++) if ((a[i] >= 1) !== (b[i] >= 1) || Math.abs(a[i] - b[i]) > 0.02) return false;
  return Math.abs(a[at + WAIT] - b[at + WAIT]) < 0.1;
}

export class Damage {
  constructor(v) {
    const T = v.env.tuning, of = (what) => Float64Array.from(KINDS, (k) => T[`damage.${k}.${what}`]);
    this.v = v; this.dt = v.env.substep;
    this.from = of('from'); this.takes = of('takes');   // by part: newtons from which a load counts, and the newton seconds above that which break it
    this.trees = T['damage.trees'];   // the share of a tree's push that counts
    this.least = T['damage.repair.least']; this.most = T['damage.repair.most'];   // seconds: what a scratch takes, and what a broken part takes
    this._state = new Float64Array(SIZE); this._on = false;
    this.hits = new Float64Array(PLACES); this.struck = false;   // newtons on each place of the body in this step
    this.broken = 0;                // the parts that are broken, as bits by their place in PARTS
    this.power = 1; this.stopped = false;   // the share of its torque the engine gives, and whether it has stopped
    const P = v.cfg.chassis.perimeter, H = v.cfg.chassis.hull, most = (L, k, s) => L.reduce((m, p) => Math.max(m, s * p[k]), -Infinity);
    const x = most(P, 0, 1), front = most(P, 2, 1), rear = -most(P, 2, -1), top = most(H, 1, 1), roof = H.filter((p) => p[1] > top - 0.1), zs = roof.map((p) => p[2]);
    /** Where each of them is, in chassis coordinates. */
    this.places = [[x * 0.75, 0.05, front], [0, 0.05, front], [-x * 0.75, 0.05, front], [x * 0.75, 0.05, rear], [0, 0.05, rear], [-x * 0.75, 0.05, rear],
      [x, 0.1, front * 0.35], [-x, 0.1, front * 0.35], [x, 0.1, rear * 0.4], [-x, 0.1, rear * 0.4], [0, top, Math.max(...zs)], [0, top, Math.min(...zs)]];
    this.floor = -0.25;             // what touches below this, between the bumpers, is the frame: that bears it
    this.ends = [rear + 0.25, front - 0.25];
  }

  get on() { return this._on; }
  /** Switched either way, the truck is whole. The state of a vehicle is longer with it on. */
  set on(on) { if (this._on === !!on) return; this._on = !!on; this._state.fill(0); this.hits.fill(0); this.struck = false; this.refresh(); }
  get state() { return this._on ? this._state : NOTHING; }

  /** How worn part i is, 0 .. 1. */
  wear(i) { return this._state[i]; }
  /** How deep the dent at place i is, metres. */
  dent(i) { return this._state[DENTS + i]; }
  /** How worn the most worn part is. */
  get worst() { let w = 0; for (let i = 0; i < N; i++) if (this._state[i] > w) w = this._state[i]; return w; }
  /** How worn all of them are together. */
  get sum() { let w = 0; for (let i = 0; i < N; i++) w += this._state[i]; return w; }
  /** Seconds until the truck may drive on after a repair. */
  get wait() { return this._state[WAIT]; }
  set wait(s) { if (this._on) this._state[WAIT] = s; }
  /** How long it takes to repair what is worn now. */
  get repair() { const w = this.worst; return w < SCRATCH ? 0 : this.least + (this.most - this.least) * w; }

  /** Work out what the wear means for the rest of the truck. After anything else than a step has changed it. */
  refresh() {
    const v = this.v, S = this._state; let bits = 0;
    for (let i = 0; i < N; i++) if (S[i] >= 1) bits |= 1 << i;
    this.broken = bits;
    for (let i = 0; i < v.wheels.length; i++) v.wheels[i].off = (bits >> (WHEEL + i) & 1) === 1;
    for (let a = 0, i = SPRING; a < v.axles.length; a++) for (let k = 0; k < v.axles[a].struts.length; k++, i++) { const s = v.axles[a].struts[k], gone = (bits >> i & 1) === 1; s.give = gone ? WEAK.spring : 1; s.damps = gone ? WEAK.damper : 1; }
    const e = S[ENGINE];
    this.stopped = e >= 1; this.power = e > FADES ? 1 - (1 - LEAST) * (e - FADES) / (1 - FADES) : 1;
  }

  apply(dt) {
    if (!this._on) return;
    const S = this._state;
    if (S[WAIT] > 0) S[WAIT] = Math.max(0, S[WAIT] - dt);
    this.refresh();
    if (this.broken >> STEERING & 1) this.trail(dt);
  }

  // --- what the other parts of the step say ---

  /** A load of F newtons on part i during this step. */
  load(i, F) {
    if (!this._on) return;
    const from = this.from[i], S = this._state;
    if (F > from) S[i] = Math.min(1, S[i] + (F - from) * this.dt / this.takes[i]);
  }

  /** A front wheel is pushed across or back with F newtons. side: 1 for the left one, -1 for the right one. The wheels then point to the side that was hit. */
  knock(side, F) {
    if (!this._on) return;
    const S = this._state, was = S[STEERING];
    this.load(STEERING, F);
    S[BENT] = clamp(S[BENT] + side * (S[STEERING] - was), -1, 1);
  }

  /** The body is hit at (x, y, z) in chassis coordinates with F newtons. A hit is spread over many of its points, so what one place gets is added up over the step (after). */
  hit(x, y, z, F) {
    if (!this._on || (y < this.floor && z > this.ends[0] && z < this.ends[1])) return;
    const P = this.places; let at = 0, least = Infinity;
    for (let i = 0; i < PLACES; i++) { const p = P[i], d = (x - p[0]) * (x - p[0]) + (y - p[1]) * (y - p[1]) + (z - p[2]) * (z - p[2]); if (d < least) { least = d; at = i; } }
    this.hits[at] += F; this.struck = true;
  }

  after() {
    if (!this.struck) return;
    const S = this._state, H = this.hits, from = this.from[BODY], takes = this.takes[BODY]; let nose = 0;
    for (let i = 0; i < PLACES; i++) {
      const F = H[i]; H[i] = 0;
      if (i < NOSE) nose += F;
      if (F <= from) continue;
      const worn = (F - from) * this.dt / takes;
      S[BODY] = Math.min(1, S[BODY] + worn); S[DENTS + i] = Math.min(DEEPEST, S[DENTS + i] + worn * DENT);
    }
    this.struck = false; this.load(ENGINE, nose);
  }

  /** Axle a was torn off its links and had to be put back under the truck: that breaks both its springs. */
  torn(a) { if (this._on) { this._state[SPRING + 2 * a] = 1; this._state[SPRING + 2 * a + 1] = 1; } }

  // --- the steering ---

  /** Radians by which bent steering turns the front wheels from where the driver has them. */
  get pull() { return this._on ? PULL * this._state[BENT] : 0; }
  /** The angle of the front left wheel once the tie rod is broken: the drag link still holds the right one. */
  get loose() { return this._state[LOOSE]; }
  // It goes where it rolls, as a castor does, and backwards it is turned to its stop.
  trail(dt) {
    const v = this.v, w = v.wheels[0], b = v.axles[w.axle].body, S = this._state, max = v.cfg.steer.max;
    const x = b.vx * b.r00 + b.vy * b.r10 + b.vz * b.r20, z = b.vx * b.r02 + b.vy * b.r12 + b.vz * b.r22;
    if (Math.abs(z) < 0.3) return;
    const to = z > 0 ? clamp(Math.atan2(x, z), -max, max) : S[LOOSE] < 0 ? -max : max;
    S[LOOSE] += clamp(to - S[LOOSE], -3 * dt, 3 * dt);
  }
}
