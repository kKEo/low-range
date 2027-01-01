// A core's share of the games. The main thread has the connections; it passes on what the pages send, and sends on
// what comes back from here. Everything that happened in one round goes over in one message.
//
//   in    { open, track, shared, contact, damage, tuning, drivers, mods, record }    track: a lab's def, or null for the open world; shared: whether a player shares it; mods: the ids of its game mods, whose rules go on every
//                                                                    truck's world here, and which are to know the lanes and where everyone is
//         { join, id, hello }, { lose, id, line }, { leave, id }, { input, id, l }, { contact, on }, { close }   each names its game by its code
//         { rule, id, mod, m }    something for the rules of that mod on that driver's world;   { unrule, mod }    its rules come off the game
//   out   { ready }, { out: [[code, id, text or bytes], ...], happened: [{ code, type, ... }] }, { load: { games, drivers, busy, late, lost } }
// What happened: lanes (once, before anybody is in), joined, refused, left, run, tally, poses, note (what the rules of a mod noted of a truck), rules failed (those of one mod, which are
// taken off that game), trouble, failed, and closed, the answer to { close }, after which nothing more comes of a game.
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { Game } from './game.mjs';
import { Vehicles } from './vehicles.mjs';
import { Terrain } from '../src/terrain.js';
import { buildLab, SHARED_HEADER } from '../src/lab.js';
import { lanesOf } from '../src/lanes.js';
import { TICK } from '../src/online.js';
import { packPose } from '../src/together.js';
import { readMod, load } from '../tools/mods.mjs';

const games = new Map(), vehicles = new Vehicles(workerData.root);
let out = [], happened = [];

// The open world takes seconds to make, in which no truck would move. So it is made before the first game.
const world = new Terrain();
await world.generate();

const flush = () => { if (!out.length && !happened.length) return; parentPort.postMessage({ out, happened }, out.flatMap((m) => (typeof m[2] === 'string' ? [] : [m[2].buffer]))); out = []; happened = []; };

/** The rules of a game's mods: [[id, make], ...], of those that have some. Rules that cannot be loaded are told of as failed, and the game is made without them. */
async function rulesOf(code, ids) {
  const rules = [];
  for (const id of ids) {
    try { if ((await readMod(workerData.root, id)).parts.includes('rules')) rules.push([id, (await load(path.join(workerData.root, 'mods', id, 'rules.js'))).default]); }
    catch (e) { happened.push({ code, type: 'rules failed', mod: id, why: String(e?.message ?? e), stack: String(e?.stack ?? e) }); }
  }
  return rules;
}

async function open(m) {
  const code = m.open, slot = { game: null, waiting: [], poses: m.mods.length > 0, sent: 0 };
  games.set(code, slot);
  try {
    const terrain = m.track ? (await buildLab(m.track, m.shared ? SHARED_HEADER : undefined)).terrain : world, rules = await rulesOf(code, m.mods);
    if (games.get(code) !== slot) return;
    slot.game = new Game({
      code, terrain, contact: m.contact, damage: m.damage, tuning: m.tuning, drivers: m.drivers, record: m.record, rules,
      say: (id, message) => out.push([code, id, JSON.stringify(message)]),
      sendBytes: (id, bytes) => out.push([code, id, bytes]),
      happened: (e) => happened.push({ code, ...e }),
    });
    if (m.mods.length) happened.push({ code, type: 'lanes', lanes: lanesOf(terrain) });   // here, where the ground is: to build it once more on the main thread would hold up every connection
    for (const w of slot.waiting) await take(slot, w);
    slot.waiting = null;
  } catch (e) { failed(code, e); }
}

async function take(slot, m) {
  const { game } = slot;
  if (m.join) {
    const code = m.join, { hello } = m;
    let cfg;
    try { cfg = await vehicles.cfg(hello.car, hello.kit); } catch { happened.push({ code, type: 'refused', id: m.id, why: 'vehicle' }); return; }
    if (games.get(code) !== slot) return;
    const id = game.join(m.id, { ...hello, cfg });
    happened.push(id === null ? { code, type: 'refused', id: m.id, why: 'full' } : { code, type: 'joined', id: m.id, as: id });
  } else if (m.input) game.input(m.id, m.l);
  else if (m.lose) game.lose(m.id, m.line);
  else if (m.leave) game.leave(m.id);
  else if (m.contact) game.setContact(m.on);
  else if (m.rule) game.rule(m.id, m.mod, m.m);
  else if (m.unrule) game.dropRules(m.mod);
}

parentPort.on('message', (m) => {
  if (m.open) { open(m).then(flush); return; }
  const code = m.join || m.input || m.lose || m.leave || m.contact || m.rule || m.unrule || m.close, slot = games.get(code);
  if (m.close) { slot?.game?.tell(true); games.delete(code); happened.push({ code, type: 'closed' }); flush(); return; }
  if (!slot) { if (m.join) { happened.push({ code, type: 'refused', id: m.id, why: 'gone' }); flush(); } return; }
  if (slot.waiting) { if (slot.waiting.length < 1000) slot.waiting.push(m); return; }
  take(slot, m).then(m.input ? undefined : flush).catch((e) => failed(code, e));
});

/** A game that goes wrong ends, and the others go on. */
function failed(code, e) { games.get(code)?.game?.tell(true); games.delete(code); happened.push({ code, type: 'failed', why: String(e?.message ?? e), stack: String(e?.stack ?? e) }); }

// How well this core keeps up: the share of the time it was busy, and by how much rounds came late (99 of 100 came no later).
// The pause a core without games takes on purpose (50 ms) does not count as late.
let busy = 0, since = performance.now(), last = since, idle = 0, gaps = [];

function round() {
  const t0 = performance.now();
  gaps.push(Math.max(0, t0 - last - idle)); last = t0;
  for (const [code, slot] of games) {
    if (!slot.game) continue;
    try {
      const n = slot.game.advance(t0 / 1000);
      if (n && slot.poses && t0 - slot.sent > 45) {
        slot.sent = t0;
        happened.push({ code, type: 'poses', list: [...slot.game.drivers.values()].map((d) => [d.id, packPose(d.vehicle, slot.game.tick * TICK)]) });
      }
    } catch (e) { failed(code, e); }
  }
  flush();
  const now = performance.now();
  busy += now - t0;
  if (now - since > 5000) {
    gaps.sort((a, b) => a - b);
    let drivers = 0, lost = 0;
    for (const { game } of games.values()) if (game) { drivers += game.size; lost += game.lost; game.lost = 0; game.tell(); }
    flush();
    parentPort.postMessage({ load: { games: games.size, drivers, busy: busy / (now - since), late: gaps[Math.floor(gaps.length * 0.99)] || 0, lost } });
    busy = 0; since = now; gaps = [];
  }
  idle = games.size ? 0 : 50;
  setTimeout(round, games.size ? Math.max(0, 8 - (now - t0)) : idle);
}
round();
parentPort.postMessage({ ready: true });
