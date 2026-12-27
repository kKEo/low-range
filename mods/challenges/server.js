// The server's part: one match a track. It keeps the referee's clock going and tells every page what to show.
import { Match } from './match.js';
import { lineOf } from './lane.js';

export default async (room) => {
  const lab = await room.lab(), starts = lab ? lab.starts : [];
  const lanes = starts.map((s, index) => ({ index, name: s.name, goal: s.goal, length: s.goal ? lineOf(s).length : 0 })).filter((l) => l.goal);
  if (!lanes.length) return {};
  const find = (key) => { for (const d of room.drivers) if (d.key === key) return d; return null; };
  let due = false;
  const show = (driver) => room.send(driver, { view: match.view(driver.key) });
  const match = new Match({
    lanes, now: () => performance.now() / 1000, changed: () => { due = true; },
    // The last place the page told of has to be near the finish: a pose is up to a twentieth of a second old, and may be late.
    at: (key, lane) => { const p = find(key)?.pose; return !!p && Math.hypot(p[1] - lane.goal[0], p[3] - lane.goal[1]) < lane.goal[2] + 12; },
  });
  // For the record of whoever runs the server: a match began, and how it ended.
  let phase = match.phase;
  const note = () => {
    const was = phase; phase = match.phase;
    if (was === phase) return;
    if (was === 'lobby' && phase === 'count') room.note('match begun', { rounds: match.rounds, lane: match.lane, players: match.players.size });
    else if (phase === 'podium') room.note('match over', { rounds: match.rounds, table: [...match.players.values()].sort((a, b) => b.points - a.points).map((p) => ({ key: p.key, points: p.points, tried: p.tried, whole: p.whole, robot: p.robot })) });
  };
  const flush = () => { if (!due) return; note(); due = false; for (const d of room.drivers) show(d); };
  room.every(200, () => { match.tick(); flush(); });
  return {
    join(driver) { if (match.players.has(driver.key)) match.join(driver.key, driver.name, match.players.get(driver.key).robot); show(driver); flush(); },
    leave(driver) { match.leave(driver.key); flush(); },
    message(driver, m) {
      const { key, name } = driver;
      if (m.do === 'open') match.open(key, name, m.rounds, m.lane);
      else if (m.do === 'join') match.join(key, name, m.robot === true);
      else if (m.do === 'quit') match.leave(key, true);
      else if (m.do === 'begin') match.begin(key);
      else if (m.do === 'pick') match.pick(key, m.lane);
      else if (m.do === 'attempt') match.report(key, m);
      flush();
    },
  };
};
