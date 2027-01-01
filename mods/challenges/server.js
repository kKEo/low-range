// The server's part: one match a track. It keeps the referee's clock going and tells every page what to show.
// On the dev server the pages report their attempts. The game server drives the trucks and has the rules of this mod on each: there the match holds
// a truck at the start and names the lane of a round through those rules, and counts the attempts that they ended. What a page reports there is not read.
import { createHash } from 'node:crypto';
import { Match, paceOn } from './match.js';
import { Tables } from './tables.js';
import gold from './gold.js';
import { sent } from './said.js';

export default async (room) => {
  // The result to beat goes by the lab's id and the lane's name. A player's track may have those of one of the project's labs and be another: such a result makes a round longer at most (ROUND in match.js).
  const lab = await room.lab(), id = lab?.id, pace = paceOn(lab?.trail), lanes = (await room.lanes()).map((l) => ({ ...l, best: (sent(lab) || gold[id])?.lanes?.[l.name]?.best, pace }));
  if (!lanes.length) return {};
  const find = (key) => { for (const d of room.drivers) if (d.key === key) return d; return null; };
  const refereed = room.server === 'game';
  // The best results on this track, over all games. A new name or tip does not make it another track, but anything that is driven on does.
  const { name, tip, order, mods, ...ground } = lab, tables = refereed ? new Tables({ store: room.store, lanes, mark: createHash('sha256').update(JSON.stringify(ground)).digest('hex').slice(0, 16) }) : null;
  const post = (to = room.drivers) => { if (tables) for (const d of to) room.send(d, { tables: tables.view(d) }); };
  let due = false;
  const show = (driver) => room.send(driver, { view: match.view(driver.key) });
  const match = new Match({
    lanes, now: () => performance.now() / 1000, changed: () => { due = true; },
    // The last place the page told of has to be near the finish: a pose is up to a twentieth of a second old, and may be late.
    at: (key, { path, reach }) => { const p = find(key)?.pose, [x, z] = path.at(-1); return !!p && Math.hypot(p[1] - x, p[3] - z) < reach + 12; },
  });
  // For the record of whoever runs the server: a match began, and how it ended.
  let phase = match.phase;
  const note = () => {
    const was = phase; phase = match.phase;
    if (was === phase) return;
    if (was === 'lobby' && phase === 'count') room.note('match begun', { rounds: match.rounds, lane: match.lane, players: match.players.size });
    else if (phase === 'podium') room.note('match over', { rounds: match.rounds, table: [...match.players.values()].sort((a, b) => b.points - a.points).map((p) => ({ key: p.key, points: p.points, tried: p.tried, whole: p.whole, robot: p.robot })) });
  };
  // What the rules on each driver's truck were told last: the round, its lane and the hold at the start. They are told before the page is, so that the start
  // which the page then asks for falls into the round. A truck that leaves a round, at the bell or when its driver leaves the match, has its attempt closed first.
  const told = new Map();
  const rule = (driver) => {
    if (!refereed) return;
    const racing = match.players.has(driver.key) && (match.phase === 'count' || match.phase === 'drive'), was = told.get(driver);
    const now = racing ? { round: match.round, only: match.lane, held: match.phase === 'count' } : { round: 0, only: null, held: false };
    if (was && was.round === now.round && was.only === now.only && was.held === now.held) return;
    told.set(driver, now);
    room.rule(driver, was?.round && !now.round ? { close: true, ...now } : now);
  };
  const flush = () => { if (!due) return; note(); due = false; for (const d of room.drivers) { rule(d); show(d); } };
  room.every(200, () => { match.tick(); flush(); });
  if (tables) room.every(20000, () => { if (tables.read()) post(); });   // what came in from other games on this track
  return {
    join(driver) { if (match.players.has(driver.key)) match.join(driver.key, driver.name, match.players.get(driver.key).robot); rule(driver); show(driver); post([driver]); flush(); },
    leave(driver) { told.delete(driver); match.leave(driver.key); flush(); },
    /**
     * What the rules noted of this driver's truck, on the server that drives it. The end of an attempt counts, unless the truck hardly left the start. The page is
     * told all of it: it shows the server's count where its own differs.
     */
    event(driver, n) { if (n.type === 'end' && (n.cleared || n.along > 0.02)) match.report(driver.key, n, true); room.send(driver, { note: n }); const place = n.type === 'end' && tables ? tables.offer(driver, n) : 0; if (place) { room.send(driver, { place, lane: n.lane }); post(); } flush(); },
    message(driver, m) {
      const { key, name } = driver;
      if (m.do === 'open') match.open(key, name, m.rounds, m.lane);
      else if (m.do === 'join') match.join(key, name, m.robot === true);
      else if (m.do === 'quit') match.leave(key, true);
      else if (m.do === 'begin') match.begin(key);
      else if (m.do === 'pick') match.pick(key, m.lane);
      else if (m.do === 'attempt' && !refereed) match.report(key, m);
      flush();
    },
  };
};
