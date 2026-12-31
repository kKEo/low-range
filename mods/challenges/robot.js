// A robot in a match: it joins every one that is opened on its track, takes the lane slowly at first, and then at
// about the pace that was measured to be best, so that it can be beaten. A road too long to be taken slowly it takes at that pace from the first.
import { Rules } from './rules.js';
import { paceOf, roadSpeed } from './pace.js';
import { SECONDS, needs, paceOn } from './match.js';
import gold from './gold.js';
import { driverFor, secondsFor } from '../../src/driver.js';
import { levelOf } from '../../src/trail.js';

export default (bot) => {
  const { world, truck, terrain } = bot, rules = world.use('challenges', new Rules(world)), measured = terrain.lab ? gold[terrain.lab.id]?.lanes || {} : {};
  const most = levelOf(terrain.lab?.trail)?.pace ?? 40;   // a robot steers round nothing: on a trail with rocks and logs on it, it goes about as fast as they allow, or as the lab itself says
  let view = null, round = 0, tries = 0, how = null, zone = null, steer = null, t = 0, rest = 0, slid = -1, ended = null;   // ended: how the attempt it was on ended, until it is reported; slid: the road it slid off, by its place in the starts

  /** Is there time in a round to drive this lane as the lab itself says, with a fifth of the round to spare? Asked on a road only: a lab without run settings is driven at 8 km/h, and a round has time for 12. Any other lane is given up after how.seconds, and tried again faster. */
  const fits = (best) => {
    const lane = zone.follow && world.lanes.find((l) => l.road && l.index === view.lane);
    return !lane || lane.length * 3.6 / paceOf(zone, 'own').cap < 0.8 * SECONDS.drive * needs({ length: lane.length, best, pace: paceOn(terrain.lab?.trail) });
  };

  const set = () => {   // back to the start, with the truck set up for this attempt
    const { best = null, pace = 25 } = measured[zone.name] || {}, p = tries === 0 && fits(best) ? 'own' : slid === view.lane ? 10 : best !== null ? pace : zone.run && zone.follow ? 'own' : 25;   // a road that says how to take it, and nobody measured, such as a rock crawl from the form, is taken that way every time
    how = paceOf(zone, p); if (p !== 'own') how = { ...how, cap: zone.follow ? roadSpeed(Math.min(how.cap, Math.max(most, zone.run?.cap || 0)), Math.random()) : how.cap * (0.8 + Math.random() * 0.4) };   // flat out on a road the bends set the pace, the same for every robot: at 48 km/h and less the cap does
    how.seconds = secondsFor(world, zone, how); steer = driverFor(world, zone);
    tries++; t = 0; rest = 0;
    world.send({ type: 'start', value: view.lane });
    world.send({ type: 'transfer', value: how.mode }); world.send({ type: 'air', value: how.aired });
    for (const axle of ['front', 'rear']) world.send({ type: 'lock', axle, value: how.locks });
    ended = null;
  };

  const report = (end) => { if (end) bot.send({ do: 'attempt', round, cleared: end.cleared, time: end.time, eggs: end.eggs, along: end.along }); };

  return {
    message(m) {
      if (!m.view) return;
      view = m.view;
      if (view.phase === 'lobby' && !view.me) bot.send({ do: 'join', robot: true });
      if (round && view.phase === 'pick' && !rest) { report(rules.close(0) || ended); ended = null; }   // the bell: what the attempt got counts, or the one that ended a moment ago
      const playing = view.me && (view.phase === 'count' || view.phase === 'drive');
      if (playing && view.round !== round) { round = view.round; tries = 0; zone = terrain.zones[view.lane]; rules.only = view.lane; set(); }
      if (!view.me || view.phase === 'idle' || view.phase === 'podium') { round = 0; rules.only = null; }
      rules.held = !!view.me && (view.phase === 'count' || view.phase === 'pick');
    },
    /** What the rules noted of the truck. An attempt that the robot left for a fresh start is not one to report, and one that it closed itself it has from where it closed it. */
    event(e) { if (e.type === 'mod' && e.data.type === 'end' && e.data.how !== 'left' && e.data.how !== 'bell') ended = e.data; },
    /** Drive for one frame. Returns false when there is no match, and the robot may do as it likes. */
    drive(dt) {
      if (!round) return false;
      if (view.phase !== 'drive') { world.send({ type: 'drive', fwd: 0, back: 0, steer: 0, hand: 1, dt }); return true; }
      t += dt;
      const end = ended; ended = null;
      if (end) { report(end); rest = 1.5; if (end.how === 'out' && zone.follow) slid = view.lane; }   // it slid off in the mud at that pace: from now on it takes this road slowly
      if (rest > 0) { world.send({ type: 'drive', fwd: 0, back: 0, steer: 0, hand: 1, dt }); if ((rest -= dt) <= 0) set(); return true; }
      if (t > how.seconds || (t > 12 && Math.abs(truck.speed) < 0.05)) ended = rules.close(0) || ended;   // stuck: what it got counts, and it tries again
      world.send({ ...steer(truck, how, t), dt });
      return true;
    },
  };
};
