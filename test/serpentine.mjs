// A ground and a driver for the checks of lanes that are not straight (src/lanes.js). The ground is a level pad with a road in a serpentine: six legs
// 20 m apart with hairpins between them, of which the third and the fourth come within 8 m of each other halfway. The road begins before the start and
// runs on past the finish, and a second road leaves it on the second leg and joins it again.
import { newLab, buildLab, checkLab, labDef } from '../src/lab.js';
import { addRoad, ruts, settle } from '../src/terrainEdit.js';

/** The road, its points about a metre apart, as the Ruts tool lays them. */
export const ROAD = [];
for (let z = -62; z < -50; z++) ROAD.push([-50, z]);
for (let k = 0; k < 6; k++) {
  const up = k % 2 ? -1 : 1, x = -50 + 20 * k, bend = k === 2 ? 6 : k === 3 ? -6 : 0;
  for (let z = -50; z <= 50; z++) ROAD.push([x + (Math.abs(z) < 30 ? bend * Math.cos(Math.PI * z / 60) ** 2 : 0), up * z]);
  if (k < 5) for (let j = 1; j < 31; j++) ROAD.push([x + 10 - 10 * Math.cos(Math.PI * j / 31), up * (50 + 10 * Math.sin(Math.PI * j / 31))]);
}
for (let z = -51; z >= -62; z--) ROAD.push([50, z]);
/** The one that leaves it and joins it again, 6 m to one side in between. */
export const FORK = Array.from({ length: 61 }, (_, i) => [-30 - 6 * Math.sin(Math.PI * i / 60), 30 - i]);
export const START = { name: 'Serpentine', x: -50, z: -50, heading: 0, goal: [50, -45, 3], side: 3, follow: true };

/** The lab, built from its file as any other. start: what its start has otherwise; roads: the roads on it, in this order. */
export async function serpentine(start = {}, roads = [ROAD, FORK]) {
  const { terrain, base } = await buildLab({ ...newLab('serpentine', 'Serpentine', { size: 192, cell: 0.5 }), starts: [{ ...START, ...start }] });
  for (const P of roads) { ruts(terrain, P, 0.4); addRoad(terrain, P); }
  settle(terrain);
  const def = checkLab(await labDef(terrain, base));
  return { def, terrain: (await buildLab(def)).terrain };
}

/** How long a line of points is, metres. */
export const lengthOf = (line) => line.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0);

/** Drive the first truck of `world` along a line of points at up to `cap` km/h, always steering at the next one that is 5 m away or more, until it is at the last one or done() says so. each(): called on every step. */
export function driveAlong(world, line, { cap = 16, done = () => false, each = () => {} } = {}) {
  const v = world.vehicles[0], c = v.chassis, last = line[line.length - 1]; let next = 0;
  for (let i = 0, most = 1000 * (20 + 2 * lengthOf(line) / (cap / 3.6)); i < most && !done() && Math.hypot(last[0] - c.px, last[1] - c.pz) > 1; i++) {
    if (i % 16 === 0) {
      while (next < line.length - 1 && Math.hypot(line[next][0] - c.px, line[next][1] - c.pz) < 5) next++;
      const turn = Math.atan2(line[next][0] - c.px, line[next][1] - c.pz) - v.heading;
      world.send({ type: 'drive', fwd: i < 1000 || v.kmh > cap ? 0 : 0.5, back: 0, steer: Math.max(-1, Math.min(1, 2.2 * Math.atan2(Math.sin(turn), Math.cos(turn)))), hand: 0, dt: 0.016 });
    }
    world.tick(); each();
  }
}
