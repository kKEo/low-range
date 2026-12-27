// The bench driver: it takes a truck from a start to its finish, and all it does is say which command to send next.
// It is not the driver who sits in the cab (render/driver.js). Nothing here draws, so it runs under Node.
//
// Three drive with it: the bench (tools/bench.mjs), which says what each lab expects of a truck; the gold times of
// the challenges mod (mods/challenges/measure.mjs); and that mod's robots in a match (mods/challenges/robot.js).
// So the result to beat for gold is one that the bench driver drove, and the robots steer as it does.
// A driver that follows a path belongs here too, so that all three get it.
//
// It is in src/ and not in tools/ so that a mod's files for the page may import it: what the page imports has to
// be published with the page.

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
