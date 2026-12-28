// The sides of a lane. A lab's pad is level round its obstacles, so without sides a driver could go round them.

const WIDEST = 3, NARROWEST = 1.25, SLANTED = 6;

/** The line from a start to its finish: where it begins, its direction and its length. */
export function lineOf(zone) {
  const dx = zone.goal[0] - zone.x, dz = zone.goal[1] - zone.z, length = Math.hypot(dx, dz) || 1;
  return { x: zone.x, z: zone.z, ux: dx / length, uz: dz / length, length };
}

/**
 * How far the middle of the truck may stray from that line, metres. The obstacle decides: it is measured how far
 * to one side the way is level pad from end to end, and the truck is kept well inside that. Where the finish is
 * off to one side (steering out of ruts), the way there is the driver's to find, so there is more room.
 * The ground is asked as the tyres ask it (src/physics/ground.js), and not read off its grid, so that what is
 * not in its grid counts too.
 */
export function laneSide(terrain, zone) {
  const { x, z, ux, uz, length } = lineOf(zone), { level, surface, size } = terrain.lab, out = new Float64Array(3);
  const turn = Math.atan2(ux, uz) - zone.heading;
  if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 0.1) return SLANTED;
  const plain = (side) => {
    for (let s = 0; s <= length; s += 0.25) {
      const px = x + ux * s + uz * side, pz = z + uz * s - ux * side;
      if (Math.abs(px) > size / 2 || Math.abs(pz) > size / 2) return false;   // off the pad: out there the ground answers for the pad's edge
      if (terrain.surfaceAt(px, pz, out) !== surface || out[0] !== 0) return false;   // another surface, or the pad's own worn into ruts
      terrain.probe(px, pz, out);
      if (Math.abs(out[0] - level) > 0.05) return false;
    }
    return true;
  };
  for (let side = 0; side <= WIDEST + 1.5; side += 0.5) if (plain(side) || plain(-side)) return side === 0 ? WIDEST : Math.max(NARROWEST, side - 1.5);
  return WIDEST;
}
