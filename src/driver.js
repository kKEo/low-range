// The bench driver: it takes a truck from a start to its finish, and all it does is say which command to send next.
// It is not the driver who sits in the cab (render/driver.js). Nothing here draws, so it runs under Node.
//
// Three drive with it: the bench (tools/bench.mjs), which says what each lab expects of a truck; the gold times of
// the challenges mod (mods/challenges/measure.mjs); and that mod's robots in a match (mods/challenges/robot.js).
// So the result to beat for gold is one that the bench driver drove, and the robots steer as it does.
// They ask for a driver with driverFor: on a lane that is a road it follows the road, on any other it steers straight at the finish.
//
// It is in src/ and not in tools/ so that a mod's files for the page may import it: what the page imports has to
// be published with the page.
import { spot, where } from './lanes.js';

/**
 * The drive command for truck `v` on its way to the finish of `zone`, `t` seconds into the drive. The caller adds dt.
 * `how` is { throttle, cap (km/h) }: nothing on the pedal for the first second, then the throttle while the truck is
 * no faster than the cap. The wheel is at 2.5 times the angle to the finish.
 * test/baseline.json and the gold times were driven by this arithmetic, to the last bit: leave it, and the order of
 * its operations, as they are, unless the driving is meant to change (then record both again: make baseline, make gold).
 */
export function steer(v, zone, how, t) {
  const c = v.chassis, g = zone.goal, err = Math.atan2(g[0] - c.px, g[1] - c.pz) - v.heading;
  return { type: 'drive', fwd: t < 1 || v.kmh > how.cap ? 0 : how.throttle, back: 0, steer: Math.max(-1, Math.min(1, 2.5 * Math.atan2(Math.sin(err), Math.cos(err)))), hand: 0 };
}

// How the follower drives. With these the stock truck keeps within 1 m of the middle of a trail map's road, whose trees stand 2.4 m from it or more; in mud, at more than about 12 km/h, it can slide off the lane and into the woods, and the bench then says so.
// A driver who brakes and corners harder is quicker: at 4.5 and 3 m/s2 it takes 49 s for the starter trail instead of 61. So the time to beat there is one that a person can beat.
const AHEAD = [4, 0.5];         // how far ahead on the road it aims: metres, and seconds of its speed on top. Further ahead it cuts the bends
const SIDEWAYS = 2.6;           // how hard it corners, m/s2, a third of what dry dirt holds
const SLOWING = 1.5;            // how hard it counts on slowing down before a bend, m/s2
const BEND = 5;                 // a bend is measured over this many metres to either side
const PLACES = 2;               // the speeds are worked out for places this far apart, metres

/**
 * A driver for the start `zone` of `world`: (v, how, t) => the drive command, as steer gives it. Ask for a new one for every attempt, since the follower remembers how far it has come.
 * It follows the road when the start says `follow` and its lane found one (lanes.js), and keeps to that lane where the road forks.
 */
export function driverFor(world, zone) {
  const lane = laneOf(world, zone);
  return lane ? follower(lane) : (v, how, t) => steer(v, zone, how, t);
}

/** How long to give a driver from the start `zone`, seconds: how.seconds, and on a road at least as long as it takes at half the speed cap, or at 7 km/h where half the cap is more: mud makes a trail that slow. */
export function secondsFor(world, zone, how) {
  const lane = laneOf(world, zone);
  return lane ? Math.max(how.seconds, 20 + lane.length * 3.6 / (Math.min(how.cap, 14) / 2)) : how.seconds;
}

/** The lane of the start `zone` of `world` that is a road, one of world.lanes, or undefined. Only a start that follows a road asks for the lanes: to work them out takes a moment. */
export const laneOf = (world, zone) => (zone.follow ? world.lanes.find((l) => l.road && world.ground.zones[l.index] === zone) : undefined);

/** How fast each place along a road may be passed, km/h: as its bend allows, and before a bend as slowly as it takes to be slow enough there. */
function speeds(lane) {
  const n = Math.ceil(lane.length / PLACES) + 1, out = new Float64Array(n), a = [0, 0, 0, 0], b = [0, 0, 0, 0];
  for (let i = n - 1; i >= 0; i--) {
    spot(lane, i * PLACES - BEND, a); spot(lane, i * PLACES + BEND, b);
    const turn = Math.abs(Math.atan2(a[2] * b[3] - a[3] * b[2], a[2] * b[2] + a[3] * b[3])), bend = Math.sqrt(SIDEWAYS * 2 * BEND / Math.max(turn, 0.01));
    out[i] = i === n - 1 ? bend : Math.min(bend, Math.sqrt(out[i + 1] ** 2 + 2 * SLOWING * PLACES));
  }
  return out.map((v) => v * 3.6);
}

/** Pure pursuit: the wheels are turned to the circle that leads from the rear axle to a place on the road some way ahead. The throttle goes by the speed the road allows and by how steep it is, up to how.throttle; well over that speed it brakes. With that place behind the truck the wheels go to the stop: the circle to a place right behind it is a straight line, and would lead away from it. */
function follower(lane) {
  const allowed = speeds(lane), at = new Float64Array(2), aim = new Float64Array(4);
  return (v, how, t) => {
    const c = v.chassis, { wheelbase: L, steer: lock } = v.cfg, speed = Math.abs(v.speed), hx = Math.sin(v.heading), hz = Math.cos(v.heading);
    where(lane, c.px, c.pz, at[0], at);
    spot(lane, at[0] + AHEAD[0] + AHEAD[1] * speed, aim);
    const dx = aim[0] - c.px + hx * L / 2, dz = aim[1] - c.pz + hz * L / 2, side = dx * hz - dz * hx, turn = dx * hx + dz * hz < 0 ? (side < 0 ? -lock.max : lock.max) : Math.atan(2 * L * side / (dx * dx + dz * dz));
    const over = v.kmh - Math.min(how.cap, allowed[Math.min(allowed.length - 1, Math.max(0, Math.round(at[0] / PLACES)))]);
    const gas = 0.2 - 0.2 * over + 3 * c.r12;   // c.r12: how far the nose points up, 0.17 at 10 degrees
    return { type: 'drive', fwd: t < 1 ? 0 : Math.max(0, Math.min(how.throttle, gas)), back: over > 3 && v.speed > 2 ? Math.min(0.6, 0.1 * (over - 3)) : 0,
      steer: Math.max(-1, Math.min(1, turn / Math.min(lock.max, lock.grip / (speed * speed + 1e-3) + 0.015))), hand: 0 };
  };
}
