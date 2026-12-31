// The timed lanes of a lab as data: for every start with a finish the way from the one to the other, how long it is, and how far
// the truck may stray from it. To the simulator a timed run is a start and a finish and no more (Run in lab.js): how the truck
// gets there is its own affair. Whoever has to know where the way runs asks here. Game mods are handed the lanes as world.lanes,
// game.lanes and room.lanes() (README.md, "Game mods").
// Nothing here draws or keeps anything, so the page, the game server's workers, the tools and the tests all run it.

import { goesOn } from './terrainEdit.js';

const WIDEST = 3, NARROWEST = 1.25, SLANTED = 6;   // metres to either side of a lane that does not say how wide it is (laneSide)
export const BESIDE = 10;   // how far beside its road a start that follows one may stand, and its finish, metres
const APART = 0.5;     // how close together two points of a way may be, metres
const MOST = 2000;     // how many points of a road a way may have: players share tracks, the roads on one may be of any length, and the lanes go from one thread to another
const SPOTS = 4000;    // how many spots along one line beside a way are looked at, for the same reason
const JOIN = 3;        // a road whose ends are this close is a ring, and two roads whose ends are go on in one another, metres
const GAP = 30;        // how wide a gap a way goes over from one road to the next, metres, where the two point at each other: what a mud pit or a pool dug on a road takes out of it is a little wider than the pit or the pool
const PIECES = 250;    // how many of a ground's roads are looked at for that: every end is held against every other, and a file may have any number of roads
const LOOK = 4;        // how far along the way a truck is looked for, both ways from where it was last: this many times the lane's `side` (where)

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** A line of points [x, z], with how far along it each of them is and how long it is in all. */
function measured(path) {
  const far = [0];
  for (let i = 1; i < path.length; i++) far.push(far[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  return { path, far, length: far[far.length - 1] };
}

/** The same for a road. A ring is gone round twice, so that every way on it is there in one piece; `round` is how far it is once round, 0 for any other road. */
function laid(P, ring = Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < JOIN) {
  const road = measured(ring ? [...P, ...P] : P);
  return { ...road, round: ring ? road.far[P.length] : 0 };
}

/** The end of a road, at its last point: where it is, and which way the road points there, going by its last few metres. */
function tip(P) {
  const [x, z] = P[P.length - 1]; let i = P.length - 2;
  while (i > 0 && Math.hypot(x - P[i][0], z - P[i][1]) < JOIN) i--;
  const dx = x - P[i][0], dz = z - P[i][1], l = Math.hypot(dx, dz) || 1;
  return [x, z, dx / l, dz / l];
}

/**
 * The roads that go on in one another, as one line each: [points, whether it is a ring]. A road comes to be in pieces when a mud pit or a pool is dug on it or some of its ruts are filled in
 * (pruneRoads in terrainEdit.js), and when it is laid from both ends. Two ends belong together when they meet (JOIN), or when each points at the other over a gap (GAP). An end goes on
 * in one other at most: the nearest, and of those as near the one that is most nearly straight on.
 * Beside a fork the nearest may be the fork's: whatever is dug there cuts both roads, and their ends lie side by side. But pruneRoads marks the pieces of a road it cuts (goesOn), so with `cut`
 * two such ends that point at each other belong together, unless something laid between them leads from the one to the other over smaller gaps. Without it the marks are not asked. null when
 * `cut` changes nothing.
 */
function joined(roads, cut = false) {
  const of = roads.slice(0, PIECES), ends = of.flatMap((P) => [tip([...P].reverse()), tip(P)]), pairs = [], next = new Map(), seen = new Set(), lines = [];   // ends 2 i and 2 i + 1 are the first and the last point of road i
  for (let a = 0; a < ends.length; a++) for (let b = a + 1; b < ends.length; b++) {
    const [ax, az, ux, uz] = ends[a], [bx, bz, vx, vz] = ends[b], dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz), own = b === (a ^ 1);   // `own`: the two ends of one road. Where those meet it is a ring as it is (laid)
    const over = d <= GAP && dx * ux + dz * uz > d / 2 && dx * vx + dz * vz < -d / 2;   // each points at the other over a gap
    if (d < JOIN ? !own : over) pairs.push([d + JOIN * (1 + ux * vx + uz * vz), a, b, over]);
  }
  for (const [, a, b] of pairs.sort((p, q) => p[0] - q[0])) if (!next.has(a) && !next.has(b)) { next.set(a, b); next.set(b, a); }
  if (cut) {
    const gap = (e, f) => Math.hypot(ends[f][0] - ends[e][0], ends[f][1] - ends[e][1]); let other = false;
    const gaps = (e, b, k = 0) => { const f = next.get(e); return f === undefined || k > of.length ? Infinity : gap(e, f) + (f === b ? 0 : gaps(f ^ 1, b, k + 1)); };   // all the gaps on the way from end e to end b, metres
    for (const [, a, b, over] of pairs) {
      if (!over || !(a & 1) || b !== a + 1 || !goesOn(of[a >> 1], of[b >> 1]) || next.get(a) === b || gaps(a, b) < gap(a, b)) continue;
      for (const end of [a, b]) { next.delete(next.get(end)); next.delete(end); }
      next.set(a, b); next.set(b, a); other = true;
    }
    if (!other) return null;
  }
  const follow = (end) => {
    let line = [];
    for (let e = end; e !== undefined && !seen.has(e >> 1); e = next.get(e ^ 1)) { seen.add(e >> 1); line = line.concat(e & 1 ? [...of[e >> 1]].reverse() : of[e >> 1]); }
    return line;
  };
  for (let e = 0; e < ends.length; e++) if (!next.has(e) && next.has(e ^ 1) && !seen.has(e >> 1)) lines.push([follow(e), false]);
  for (const e of next.keys()) if (!seen.has(e >> 1)) lines.push([follow(e), true]);   // what is left has no end that goes nowhere
  return lines;
}

/** On which stretch of a way the place `s` metres along it is: the number of the point where that stretch begins. */
function stretch(far, s) {
  let lo = 0, hi = far.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (far[m] <= s) lo = m; else hi = m; }
  return lo;
}

/**
 * The timed lanes of a ground, one for every start with a finish, in the order of the starts; none in the open world. They are plain data, and no larger than MOST allows.
 *   index    the start's place among the starts (terrain.zones); name: what it is called
 *   path     the way, as points [x, z] from the start to the finish: the two of them alone, or for a start that says `follow` with the road between them (roadOf)
 *   road     whether the way is a road; a start that says `follow` has the straight line when no road leads to its finish (roadless)
 *   far      for each of those points how far along the way it is, metres; length: the whole way
 *   side     how far the middle of the truck may stray from the way, metres: what the start says, or else what the ground suggests (laneSide)
 *   reach    how near to the finish the timed run ends, metres
 *   laps     for a start that says `laps` and follows a closed road: how many times the way leads to the finish. The first lap is from the start to the finish, and every further one the
 *            whole ring; lap: how long that ring is, metres. Both are left out for any other start, also for one that says `laps` where no closed road leads round (lapless)
 */
export function lanesOf(terrain) {
  const lanes = []; let roads = null;
  if (terrain.lab) terrain.zones.forEach((zone, index) => {
    if (!zone.goal) return;
    const [gx, gz, reach] = zone.goal, all = zone.follow ? roads ??= [...terrain.roads.map((P) => laid(P)), ...[...(joined(terrain.roads, true) || []), ...joined(terrain.roads)].map(([P, ring]) => ({ ...laid(P, ring || undefined), pieces: true }))] : null;
    const race = all && zone.laps ? roadOf(all.filter((road) => road.round), zone, zone.laps) : null, road = race || (all ? roadOf(all, zone) : null), way = measured([[zone.x, zone.z], ...(road ? road.points : []), [gx, gz]]);
    lanes.push({ index, name: zone.name, ...way, road: !!road, side: zone.side ?? laneSide(terrain, zone, way), reach, ...(race ? { laps: zone.laps, lap: race.round } : null) });
  });
  return lanes;
}

/** Those of a ground's lanes (lanesOf) whose start says that it follows a road, though none leads from there to the finish. The editor tells the maker. */
export const roadless = (terrain, lanes) => lanes.filter((l) => terrain.zones[l.index].follow && !l.road);

/** Those of a ground's lanes whose start says `laps`, though it is timed once: it does not say `follow` as well, or no closed road leads round from it to its finish. The editor tells the maker. */
export const lapless = (terrain, lanes) => lanes.filter((l) => terrain.zones[l.index].laps && !l.laps);

const _spot = [0, 0, 0, 0];
/**
 * What the truck has to pass on a lane with laps, for the timed run to count them (Run in lab.js): for every lap three marks [x, z, radius], a quarter, a half and three quarters of its way.
 * The radius is a tenth of the lap, 3 m at the least and 15 m at the most: wide enough for a truck that is beside the road, and too narrow to reach from the mark before or from the finish.
 * null for a lane without laps.
 */
export function marksOf(lane) {
  if (!lane.laps) return null;
  const first = lane.length - (lane.laps - 1) * lane.lap;
  return Array.from({ length: lane.laps }, (_, k) => { const long = k ? lane.lap : first, from = k ? first + (k - 1) * lane.lap : 0; return [0.25, 0.5, 0.75].map((part) => { spot(lane, from + part * long, _spot); return [_spot[0], _spot[1], clamp(long / 10, 3, 15)]; }); });
}

/**
 * How far the middle of the truck may stray from the way to a finish, metres, where the start does not say. A lab's pad is level round its obstacles, so without sides a
 * driver could go round them. The obstacle decides: it is measured how far to one side the way is level pad from end to end, and the truck is kept well inside that.
 * Where a straight way leads off to one side of where the start looks (steering out of ruts), the way there is the driver's to find, so there is more room.
 * The ground is asked as the tyres ask it (src/physics/ground.js), and not read off its grid, so that what is not in its grid counts too.
 */
export function laneSide(terrain, zone, way = measured([[zone.x, zone.z], [zone.goal[0], zone.goal[1]]])) {
  const { level, surface, size } = terrain.lab, { path, far, length } = way, step = Math.max(0.25, length / SPOTS), out = new Float64Array(3);
  const turn = Math.atan2(path[1][0] - path[0][0], path[1][1] - path[0][1]) - zone.heading;
  if (path.length === 2 && Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 0.1) return SLANTED;
  const plain = (side) => {
    for (let i = 0, s = 0; i < path.length - 1; i++) {
      const [x, z] = path[i], l = far[i + 1] - far[i] || 1, ux = (path[i + 1][0] - x) / l, uz = (path[i + 1][1] - z) / l;
      for (; s <= far[i + 1]; s += step) {
        const px = x + ux * (s - far[i]) + uz * side, pz = z + uz * (s - far[i]) - ux * side;
        if (Math.abs(px) > size / 2 || Math.abs(pz) > size / 2) return false;   // off the pad: out there the ground answers for the pad's edge
        if (terrain.surfaceAt(px, pz, out) !== surface || out[0] !== 0) return false;   // another surface, or the pad's own worn into ruts
        terrain.probe(px, pz, out);
        if (Math.abs(out[0] - level) > 0.05) return false;
      }
    }
    return true;
  };
  for (let side = 0; side <= WIDEST + 1.5; side += 0.5) if (plain(side) || plain(-side)) return side === 0 ? WIDEST : Math.max(NARROWEST, side - 1.5);
  return WIDEST;
}

/** The place on stretch i of a road that is nearest to (x, z): how far along the road it is, how far off, and which way the stretch runs. */
function nearest({ path, far }, i, x, z) {
  const [ax, az] = path[i], l = far[i + 1] - far[i] || 1e-9, ux = (path[i + 1][0] - ax) / l, uz = (path[i + 1][1] - az) / l, s = clamp((x - ax) * ux + (z - az) * uz, 0, l);
  return [far[i] + s, Math.hypot(x - ax - s * ux, z - az - s * uz), ux, uz];
}

/**
 * The road that leads from a start to its finish: its points between the two, in the direction of the drive. null when there is no such road.
 * `roads` are those of the ground and after them those that go on in one another (joined, `pieces`), which are not asked where one road alone leads from the start right into the finish.
 * It may begin before the start and run on past the finish, and may have been laid from the finish to the start. Where it comes by the finish more than once the first time counts, for there
 * the timed run ends. Where more than one way leads there, by another road, from another leg close by or round a ring, it is the nearest; of two as near the one that is driven the way the
 * start faces; and of two roads alike the one that was laid first.
 * With `laps` the roads are rings, and the way goes on round the ring from the finish, to the finish again, until it has been there that many times.
 * Returns { points, round }: round is how long that ring is, metres.
 */
function roadOf(roads, { x, z, heading, goal }, laps = 1) {
  const hx = Math.sin(heading), hz = Math.cos(heading); let best = null;
  for (const road of roads) {
    if (road.pieces && best && best.off < JOIN && best.short < goal[2]) break;
    // Where the road passes the start, for a drive forward along it and for one back: how far off, and how ill that suits: those metres, and up to 2 more the further the start faces away from the drive.
    const feet = [1, -1].map((way) => ({ way, from: 0, off: Infinity, bad: Infinity }));
    for (let i = 0; i < road.path.length - 1; i++) {
      const [at, d, ux, uz] = nearest(road, i, x, z), facing = ux * hx + uz * hz;
      for (const f of feet) { const bad = d + 1 - f.way * facing; if (bad < f.bad - 1e-6) { f.from = at; f.off = d; f.bad = bad; } }   // on a ring the first time round: the second suits as well, but for the rounding
    }
    for (const { way, from, off, bad } of feet) {
      if (off > BESIDE) continue;
      const at = way > 0 ? from : from + road.round, [to, short] = toFinish(road, at, way, goal), all = bad + short;
      if (short <= Math.max(BESIDE, goal[2]) && (!best || all < best.all - (best.road === road ? 0 : 0.5))) best = { road, way, all, off, short, from: at + way * off, to: to - way * short };   // it is joined and left at a slant, not at a right angle
    }
  }
  if (!best) return null;
  const { road: { path, far, round }, way, from, to } = best, more = (laps - 1) * round, gap = Math.max(APART, (Math.abs(to - from) + more) / MOST), points = [];
  let [lx, lz] = [x, z];
  const take = ([px, pz]) => { if (Math.hypot(px - lx, pz - lz) >= gap && Math.hypot(px - goal[0], pz - goal[1]) >= gap) { points.push([px, pz]); lx = px; lz = pz; } };
  for (let i = way > 0 ? 0 : path.length - 1; i >= 0 && i < path.length; i += way) if ((far[i] - from) * way > 0 && (to - far[i]) * way > 0) take(path[i]);
  if (more) {   // the further laps: the points of the ring in their order from where the way came to the finish, as often as it takes. The ring is in `path` twice (laid)
    const n = path.length / 2, at = ((to % round) + round) % round;
    for (let i = way > 0 ? stretch(far, at) + 1 : stretch(far, at), gone = 0; ; i += way) {
      if (i >= n) { i -= n; gone += round; } else if (i < 0) { i += n; gone += round; }
      if ((far[i] - at) * way + gone >= more) break;
      if ((far[i] - at) * way + gone > 0) take(path[i]);
    }
  }
  return { points, round };
}

/** Along a road from the place `from`, forward (way 1) or back (-1), to where it comes to a finish: how far along the road that is, and how far from the middle of the finish. */
function toFinish(road, from, way, [gx, gz, reach]) {
  let to = from, off = Infinity;
  for (let i = stretch(road.far, from); i >= 0 && i < road.path.length - 1; i += way) {
    const [at, d] = nearest(road, i, gx, gz);
    if ((at - from) * way < 0) continue;   // on the stretch it begins on, but behind it
    if (d < off) { off = d; to = at; } else if (off < reach && d >= reach) break;   // it was there, and leads away again
  }
  return [to, off];
}

/** The place `s` metres along a lane: out[0] and out[1] its x and z, out[2] and out[3] which way the lane runs there. Before its start and past its finish it goes straight on. */
export function spot({ path, far }, s, out) {
  const i = stretch(far, s), a = path[i], b = path[i + 1], l = far[i + 1] - far[i] || 1, ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
  out[0] = a[0] + ux * (s - far[i]); out[1] = a[1] + uz * (s - far[i]); out[2] = ux; out[3] = uz;
}

/**
 * Where a truck at (x, z) is on a lane: out[0] how far along it, metres, and out[1] how far off its way. Before the start and past the finish the way goes straight on.
 * It is looked for near `from`, how far along it was last, and not on the whole way. So two legs of a serpentine that run side by side are not mixed up, and it costs the same however
 * long the way is: the rules of a mod ask this for every truck on every step. `look` is how far from there, both ways. A truck that keeps to its lane can cut off a hairpin whose radius
 * is no more than `side`, and that is up to half a circle, a little over three times `side`: hence four times. That is for the bend itself. Where the two legs before it are nearer to each
 * other than twice `side`, a truck that crosses from one to the other some way before the bend has skipped more than that: it is told that it is off its way, or where it was on the first
 * leg. To look further would not tell it from one that cuts a piece of the way short.
 * Infinity looks at the whole way, for what was not driven to where it is. The way then ends at the start and at the finish: a line without an end would run across its other legs.
 */
export function where(lane, x, z, from, out, look = LOOK * lane.side) {
  const { path, far } = lane, last = path.length - 2, ends = look === Infinity;
  let i = stretch(far, from - look), least = Infinity;
  do {
    const a = path[i], b = path[i + 1], l = far[i + 1] - far[i] || 1, ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l, px = x - a[0], pz = z - a[1];
    let s = px * ux + pz * uz;
    if (s < 0 && (i > 0 || ends)) s = 0; else if (s > l && (i < last || ends)) s = l;
    const dx = px - s * ux, dz = pz - s * uz, d = dx * dx + dz * dz;
    if (!(d >= least)) { least = d; out[0] = far[i] + s; }
    i++;
  } while (i <= last && far[i] <= from + look);
  out[1] = Math.sqrt(least);
}
