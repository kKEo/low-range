// Recovery: putting a truck back on its wheels where it got stuck, without a scratch.
//
// Standing where it stood is not always possible: there may be a rock under the floor, a tree in the door, or a wall on one side. So
// the nearest place is looked for where the truck can stand, no further than FAR away, and where there is none the least bad one is
// taken. There the truck is put just above the ground, sinks onto its wheels, and is held for a while. What it touches meanwhile does no damage.
//
// Recovery is a part of the step like any other (see components.js), and the first one. The seconds it still holds the truck are in
// `state`, so they travel with the state of the vehicle. Looking for a place is not for the step: it makes objects, and takes a millisecond or a few.

export const FAR = 3;             // metres from where it is to where it may be put
const RING = 0.5;                 // metres between the places looked at
const ABOVE = 0.02;               // metres over the ground at which it is put down
export const SETTLE = 0.5;        // seconds it is held at least: that long it takes to sink onto its springs
// What a place may be like for a truck to stand there well. Metres, and radians.
const NOSE = 0.55, SIDE = 0.33;   // how steep along the truck, and across it
const SLIP = 0.15, WORSE = 1.35;  // should a wheel slip this far off the edge of a rock, it may get this much steeper
const TWIST = 0.25;               // how much more one axle leans than the other, from wheel to wheel
const LIFT = 0.1;                 // this much too high a rock under the floor is as bad as twice as steep as that
const WAY = 0.05;                 // a metre further away is as bad as a place this much worse, where none is good
const DROP = 1.5;                 // how much higher or lower than where it is now: a step that it did not climb is not climbed by a recovery
const ROOM = 0.15;                // between the body and a tree
const RIM = 15;                   // from the edge of the map, where a recovery does not go further out
// How it is held: the seconds in which its speed falls to a third, and the most it may have up and down.
const STILL = 0.05, LEVEL = 0.2;  // along the ground and round, and in pitch and roll
const SINK = 1, RISE = 0.3;       // m/s, down and up

const _g = new Float64Array(3), _a = new Float64Array(3);

/** Points along the lower half of a tyre, in radii: how far ahead of its middle, and how far below it. */
const TREAD = Array.from({ length: 13 }, (_, i) => [i / 6 - 1, Math.sqrt(1 - (i / 6 - 1) ** 2)]);

/** The lowest the middle of a tyre can be over (x, z), for the ground under its tread. R: its radius. (fx, fz): the way it points, as long as 1. */
export function seat(terrain, x, z, fx, fz, R) {
  let y = -Infinity;
  for (const [ahead, below] of TREAD) { terrain.probe(x + ahead * R * fx, z + ahead * R * fz, _g); y = Math.max(y, _g[0] + below * R); }
  return y;
}

/** How far a wheel of a truck is above its seat. Less than nothing where the ground presses the tyre in. */
export function clear(v, w) {
  const b = v.axles[w.axle].body, [x, y, z] = b.toWorld(w.lx, 0, 0, _a), way = Math.atan2(b.r02, b.r22) + w.steer;
  return y - seat(v.terrain, x, z, Math.sin(way), Math.cos(way), v.cfg.tire.radius);
}

/** How deep the trees at (x, z) would be in the body of a truck that points to (fx, fz), metres, all together. */
function trees(v, x, z, fx, fz) {
  const P = v.cfg.chassis.perimeter, half = Math.max(v.cfg.track / 2 + v.cfg.tire.width / 2, ...P.map((p) => p[0])) + ROOM, front = Math.max(...P.map((p) => p[2])) + ROOM, rear = Math.min(...P.map((p) => p[2])) - ROOM;
  const near = new Set(); let deep = 0;
  for (const a of [-half, 0, half]) for (const l of [rear, 0, front]) for (const t of v.terrain.propsNear(x + a * fz + l * fx, z - a * fx + l * fz)) near.add(t);
  for (const t of near) {
    if (!(t.solid > 0)) continue;   // a bush gives way
    const dx = t.x - x, dz = t.z - z, a = dx * fz - dz * fx, l = dx * fx + dz * fz;
    deep += Math.max(0, Math.min(half + t.r - Math.abs(a), front + t.r - l, l - rear + t.r));
  }
  return deep;
}

/**
 * How the truck would stand with its middle over (x, z), pointing to (fx, fz): { x, y, z, nx, ny, nz, fx, fy, fz, bad }, the place of its middle and the ways its
 * roof and its nose point. bad: 0 where it can stand well, and more the worse it is. Once that is `enough` the rest is not worked out, and null is returned.
 */
export function stand(v, x, z, fx, fz, enough = Infinity) {
  const { cfg, terrain: T } = v, { track, tire, chassis } = cfg, [front, rear] = cfg.axles, R = tire.radius, over = (a, most) => Math.max(0, Math.abs(a) - most) / most;
  let along = 0, across = 0, twist = 0, nx = 0, ny = 1, nz = 0;
  // The seat of the wheel on this side of that axle, or what it would be a bit further to the left and to the front.
  const at = (side, ax, left = 0, on = 0) => { const a = side * track / 2 / Math.hypot(1, across) + left, l = ax.z / Math.hypot(1, along) + on; return seat(T, x + a * fz + l * fx + nx * ax.y, z - a * fx + l * fz + nz * ax.y, fx, fz, R); };
  // Its slope from the ground under its four wheels. Leaning, it has them elsewhere, so a second time from there.
  for (let round = 0; round < 2; round++) {
    const fl = at(1, front), fr = at(-1, front), rl = at(1, rear), rr = at(-1, rear);
    along = (fl + fr - rl - rr) / 2 / (front.z - rear.z); across = (fl - fr + rl - rr) / 2 / track; twist = (fl - fr - rl + rr) / 2;
    // The plane goes up by `along` a metre to the front and by `across` to the left, which is (fz, -fx).
    nx = -along * fx - across * fz; nz = -along * fz + across * fx; ny = 1 / Math.hypot(nx, 1, nz); nx *= ny; nz *= ny;
  }
  let bad = over(Math.atan(along), NOSE) + over(Math.atan(across), SIDE) + over(twist, TWIST);
  if (bad >= enough) return null;
  const slips = (side, ax) => { let lo = Infinity, hi = -Infinity; for (const [l, o] of [[0, 0], [SLIP, 0], [-SLIP, 0], [0, SLIP], [0, -SLIP]]) { const y = at(side, ax, l, o); lo = Math.min(lo, y); hi = Math.max(hi, y); } return [lo, hi]; };
  const [a, b, c, e] = [slips(1, front), slips(-1, front), slips(1, rear), slips(-1, rear)], most = (p, q, r, s, far) => Math.max(p[1] + q[1] - r[0] - s[0], r[1] + s[1] - p[0] - q[0]) / 2 / far;
  bad += over(Math.atan(most(a, b, c, e, front.z - rear.z)), NOSE * WORSE) + over(Math.atan(most(a, c, b, e, track)), SIDE * WORSE);
  if (bad >= enough) return null;
  bad += trees(v, x, z, fx, fz);
  if (bad >= enough) return null;
  // The axes of the truck there: u is its nose, l its left side and n its roof. Then the height at which no point of it is in the ground.
  const d = fx * nx + fz * nz, k = 1 / Math.hypot(fx - d * nx, d * ny, fz - d * nz), ux = (fx - d * nx) * k, uy = -d * ny * k, uz = (fz - d * nz) * k;
  const lx = ny * uz - nz * uy, ly = nz * ux - nx * uz, lz = nx * uy - ny * ux;
  const need = (px, py, pz) => { T.probe(x + px * lx + py * nx + pz * ux, z + px * lz + py * nz + pz * uz, _g); return _g[0] - (px * ly + py * ny + pz * uy); };
  let wheels = -Infinity, rest = -Infinity, sum = 0;   // the sum is for where it comes to lie on its springs, which is at the mean of what its wheels need
  for (const ax of cfg.axles) {
    for (const side of [1, -1]) { let w = -Infinity; for (const [ahead, below] of TREAD) w = Math.max(w, need(side * track / 2, ax.y - below * R, ax.z + ahead * R)); wheels = Math.max(wheels, w); sum += w; }
    for (const p of ax.ground) rest = Math.max(rest, need(p[0], ax.y + p[1], ax.z + p[2]));
  }
  for (const p of chassis.hull) rest = Math.max(rest, need(p[0], p[1], p[2]));
  bad += Math.max(0, rest - sum / 4) / LIFT;
  return { x, y: Math.max(wheels, rest) + ABOVE, z, nx, ny, nz, fx: ux, fy: uy, fz: uz, bad };
}

/** Where the truck is put when it is recovered: the nearest place where it can stand (see stand), or the least bad one. Of two as near as each other it is the one further back. */
export function place(v) {
  const { px, pz } = v.chassis, h = v.heading, fx = Math.sin(h), fz = Math.cos(h), { half } = v.terrain, out = Math.max(Math.abs(px), Math.abs(pz));
  let best = stand(v, px, pz, fx, fz);
  const from = best.y; let score = best.bad;
  for (let r = RING; r <= FAR && best.bad > 0; r += RING) {
    const n = 2 * Math.round(Math.PI * r / RING);
    for (let i = 0; i < n && best.bad > 0; i++) {
      const a = h + Math.PI + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 2 * Math.PI / n, x = px + r * Math.sin(a), z = pz + r * Math.cos(a), edge = Math.max(Math.abs(x), Math.abs(z));
      if (half > 0 && edge > half - RIM && edge > out) continue;
      const s = stand(v, x, z, fx, fz, best.bad);
      if (s && (s.bad === 0 || s.bad + WAY * r < score) && Math.abs(s.y - from) < DROP) { best = s; score = s.bad + WAY * r; }
    }
  }
  return best;
}

export class Recovery {
  constructor(v) {
    this.v = v; this.state = new Float64Array(1);
    this.still = Math.exp(-v.env.substep / STILL); this.level = Math.exp(-v.env.substep / LEVEL);
  }

  /** Seconds until the truck may drive on. */
  get wait() { return this.state[0]; }
  set wait(s) { this.state[0] = s; }

  apply(dt) { if (this.state[0] > 0) this.state[0] = Math.max(0, this.state[0] - dt); }

  // It is let down slowly, and neither slides nor rocks.
  after() {
    if (!(this.state[0] > 0)) return;
    const v = this.v; this.calm(v.chassis);
    for (let i = 0; i < v.axles.length; i++) this.calm(v.axles[i].body);
  }

  calm(b) {
    b.vx *= this.still; b.vz *= this.still; b.wy *= this.still; b.wx *= this.level; b.wz *= this.level;
    if (b.vy < -SINK) b.vy = -SINK; else if (b.vy > RISE) b.vy = RISE;
  }
}
