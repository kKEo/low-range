// A robot in a match: it joins every one that is opened on its track, takes the lane slowly at first, and then at
// about the pace that was measured to be best, so that it can be beaten.
import { Rules } from './rules.js';
import { paceOf } from './pace.js';
import gold from './gold.js';
import { steer } from '../../src/driver.js';

export default (bot) => {
  const { world, truck, terrain } = bot, rules = world.use('challenges', new Rules(world)), measured = terrain.lab ? gold[terrain.lab.id]?.lanes || {} : {};
  let view = null, round = 0, tries = 0, how = null, zone = null, t = 0, rest = 0;

  const set = () => {   // back to the start, with the truck set up for this attempt
    const { best = null, pace = 25 } = measured[zone.name] || {}, p = tries === 0 ? 'own' : best === null ? 25 : pace;
    how = paceOf(zone, p); if (p !== 'own') how = { ...how, cap: how.cap * (0.8 + Math.random() * 0.4) };
    tries++; t = 0; rest = 0;
    world.send({ type: 'start', value: view.lane });
    world.send({ type: 'transfer', value: how.mode }); world.send({ type: 'air', value: how.aired });
    for (const axle of ['front', 'rear']) world.send({ type: 'lock', axle, value: how.locks });
    rules.news.length = 0;
  };

  const report = (end) => { if (end) bot.send({ do: 'attempt', round, cleared: end.cleared, time: end.time, eggs: end.eggs, along: end.along }); };

  return {
    message(m) {
      if (!m.view) return;
      view = m.view;
      if (view.phase === 'lobby' && !view.me) bot.send({ do: 'join', robot: true });
      if (round && view.phase === 'pick' && !rest) { rules.close(0); report(rules.news.splice(0).find((n) => n.type === 'end')); }   // the bell
      const playing = view.me && (view.phase === 'count' || view.phase === 'drive');
      if (playing && view.round !== round) { round = view.round; tries = 0; zone = terrain.zones[view.lane]; rules.only = view.lane; set(); }
      if (!view.me || view.phase === 'idle' || view.phase === 'podium') { round = 0; rules.only = null; }
      rules.held = !!view.me && (view.phase === 'count' || view.phase === 'pick');
    },
    /** Drive for one frame. Returns false when there is no match, and the robot may do as it likes. */
    drive(dt) {
      if (!round) return false;
      if (view.phase !== 'drive') { world.send({ type: 'drive', fwd: 0, back: 0, steer: 0, hand: 1, dt }); return true; }
      t += dt;
      const end = rules.news.splice(0).find((n) => n.type === 'end');
      if (end) { report(end); rest = 1.5; }
      if (rest > 0) { world.send({ type: 'drive', fwd: 0, back: 0, steer: 0, hand: 1, dt }); if ((rest -= dt) <= 0) set(); return true; }
      if (t > how.seconds || (t > 12 && Math.abs(truck.speed) < 0.05)) rules.close(0);   // stuck: what it got counts, and it tries again
      world.send({ ...steer(truck, zone, how, t), dt });
      return true;
    },
  };
};
