// The results to beat for gold on every timed lane of a track: the best the bench driver manages with the stock truck, over its own careful drive and seven steady speeds,
// or along a road every whole speed from 8 to 48 km/h. The game server runs this on the tracks that players publish and hands the result out with the track (server/measure.mjs),
// and "make gold" runs it on the labs of the project (measure.mjs), so that both measure the same way.
import { World } from '../../src/world.js';
import { driverFor, secondsFor } from '../../src/driver.js';
import { groundHash } from '../../src/together.js';
import { ENV } from '../../src/physics/config.js';
import { Rules } from './rules.js';
import { PACES, ROAD_PACES, paceOf } from './pace.js';
import { saidOf } from './said.js';

const DT = ENV.substep;

/** Drive one start at one pace. Returns the attempt as the rules saw it: { cleared, how, time, eggs, total, along }. */
export function attempt(terrain, zone, pace) {
  const world = new World(terrain), v = world.add(undefined, zone), rules = world.use('challenges', new Rules(world)), how = paceOf(zone, pace), drive = driverFor(world, zone);
  world.send({ type: 'transfer', value: how.mode });
  for (const axle of ['front', 'rear']) world.send({ type: 'lock', axle, value: how.locks });
  world.send({ type: 'air', value: how.aired });
  for (let i = 0, n = secondsFor(world, zone, how) / DT; i < n; i++) {
    if (i % 16 === 0) world.send({ ...drive(v, how, i * DT), dt: 0.016 });
    world.tick();
    const end = world.events.find((e) => e.type === 'mod' && e.data.type === 'end');
    world.events.length = 0;
    if (end) return end.data;
  }
  return rules.close(0) || { cleared: false, how: 'stuck', along: 0 };
}

/**
 * { ground, said, lanes: { '20 cm step': { best, pace } } }, or null for a track without a timed lane. best: null when no pace clears it. ground and said mark what the
 * results were measured on (said.js). When over() says that the time is up, the best so far is the result, and a lane that nobody cleared by then and that was not tried at
 * every pace of the short list is left out: whether it can be cleared is not known.
 */
export default ({ terrain, over }) => {
  const todo = terrain.zones.filter((z) => z.goal).map((zone) => ({ zone, paces: zone.follow ? ROAD_PACES : PACES, tried: 0, best: null, pace: 'own' }));
  if (!todo.length) return null;
  // Pace by pace and not lane by lane, so that each lane has its share when the time does not do for all.
  for (let i = 0; i < ROAD_PACES.length && !over(); i++) for (const t of todo) {
    if (i >= t.paces.length || over()) continue;
    const a = attempt(terrain, t.zone, t.paces[i]); t.tried++;
    if (a.cleared && (t.best === null || a.total < t.best)) { t.best = a.total; t.pace = t.paces[i]; }
  }
  const said = saidOf(terrain), lanes = {};
  for (const { zone, best, pace, tried } of todo) if (best !== null || tried >= PACES.length) lanes[zone.name] = { best: best === null ? null : Math.round(best * 10) / 10, pace };
  return { ground: groundHash(terrain), ...(said && { said }), lanes };
};
