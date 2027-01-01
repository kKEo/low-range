// The server's side of the game mods. A mod's server.js is loaded when the first driver who uses the mod joins
// a track, and gets a room: the drivers on that track who have the mod on, and nobody else.
//
//   export default (room) => ({ join(driver), leave(driver), message(driver, m), run(driver, run), event(driver, data), close() })   (may be async)
//
//   run(driver, run)      a timed run of that driver ended, as a server that drives the trucks measured it: { zone, lane, outcome, time, recoveries }, with the start's
//                         place among the starts, its name, 'cleared' or 'failed', and seconds. The dev server drives nothing, and never calls it
//   event(driver, data)   what the mod's rules noted of that driver's truck (world.note), where a server drives the trucks and so has the rules on them. Never on the dev server
//
//   room.name             'lab-steps', or 'world'
//   room.server           'dev' on the dev server, where every page drives its own truck, and 'game' on the game server, which drives them all and has the mod's rules on each
//   room.drivers          a Set of { id, key, name, car, kit, pose, account }: `key` stays the same when a driver reloads the page,
//                         `pose` is the newest one (see together.js), or null. `account` is a name for a signed-in player that is the same each time they come
//                         and says nothing else, once they agreed that mods keep their results and show them with their name; '' for everyone else, and on the dev server
//   room.lab()            the lab as its file has it, or null in the open world and for a lab that is only in a browser (a promise)
//   room.lanes()          the timed lanes of that lab, as plain data (src/lanes.js); none where room.lab() is null (a promise)
//   room.send(driver, m)  to one driver;   room.tell(m, except)   to all of them, or all but one
//   room.rule(driver, m)  to the mod's rules on that driver's world, as their message(m), where the server drives the trucks: plain data. It does nothing on the dev server
//   room.store            what the mod keeps on this track, on a server that has a database (src: server/store.mjs). get(key, driver), set(key, value, driver) for one driver,
//                         without the driver for the track as a whole; all(key) for everybody's as [{ account, value }]; drop(key, account). On the dev server nothing is kept
//   room.every(ms, fn)    a timer that ends with the room
//   room.note(what, data) something for the server's record of activity, where it keeps one. A list `table` in the data may name
//                         drivers by their `key`; the record gets the drive of each in its place. No names: they are known from the drive
//
// The room outlives its last driver for a minute, so that a reloaded page finds everything as it was. A part
// that throws is switched off for its track until the server is started again, and its drivers are told. On a
// server that drives the trucks the mod's rules come off that track with it, and the part ends when they fail. That
// holds for what its functions throw, for the timers of room.every, and for the promises they return. An error
// that nobody caught, as from a timer of the part's own or a promise it did not return, comes to guard() below:
// when its lines name the folder of a mod this server has loaded, that mod is switched off on all its tracks.
// An error that names no mod ends the server, once it has been said: what is broken then is not known. A part
// that never gives the thread back cannot be stopped from in here.
import fs from 'node:fs/promises';
import path from 'node:path';
import { readMod, load } from './mods.mjs';
import { readLab } from './labs.mjs';
import { buildLab } from '../src/lab.js';
import { lanesOf as lanesOn } from '../src/lanes.js';

/** The first lines of an error, set in under a message. */
const lines = (e) => (e && e.stack ? String(e.stack).split('\n').slice(0, 3).join('\n  ') : String(e));

const guarded = [];   // the rooms of every server of this process that is up: the tests have several at once
function stray(error) {
  let owned = false;
  for (const rooms of [...guarded]) { const id = rooms.owner(error); if (id) { owned = true; try { rooms.failed(id, error); } catch { /* switched off as far as it got: what is thrown in here would end the server */ } } }
  if (owned) return;
  // Each server says why it stops and what to do, in its own way: `say` is read now, for it may have been replaced since. The lines of the error are
  // printed here, once, whatever any `say` does with its words: as before there was a guard, no process ends for an error without them on the terminal.
  for (const rooms of [...guarded]) try { rooms.say('An error that nobody caught names no game mod, so it is not known what is broken, and the server stops. Start it again. The lines below say where the error came from: if it comes again, that is where to look.'); } catch { /* the server ends all the same */ }
  console.error(error);
  process.exit(1);
}

/**
 * Listen on behalf of a server, while it is up, for the errors nobody caught: rooms is its ModRooms. Returns the function that ends it.
 * One pair of listeners serves all the servers of the process.
 */
export function guard(rooms) {
  if (!guarded.length) { process.on('uncaughtException', stray); process.on('unhandledRejection', stray); }
  guarded.push(rooms);
  return () => {
    const i = guarded.indexOf(rooms);
    if (i < 0) return;   // ended already
    guarded.splice(i, 1);
    if (!guarded.length) { process.off('uncaughtException', stray); process.off('unhandledRejection', stray); }
  };
}

export class ModRooms {
  /**
   * allowed: null for every mod in mods/, or a list of ids (an empty one switches them all off). most: how many rooms there may be at once.
   * note(room name, mod id, what, data): something a mod wants on record. labOf(room name): resolves to the lab driven on there, or null; left out, it is read from labs/.
   * lanesOf(room name): resolves to its timed lanes; left out, the lab's ground is built here to work them out, which is too much for a server that has games to keep going.
   * called(room name): the words for a room in what the server says; left out, its name. For a server whose rooms go by a name that is not to be printed: on the
   * game server it is the game's code, which lets people in.
   * server: what room.server says. toRules(room name, mod id, me, m): what a part has for its rules on a driver's world, and dropped(room name, mod id): a part has stopped, and its rules are
   * to come off that track. keeps(room name, mod id): where a mod's part keeps things, as Store.keeps in server/store.mjs, or null for nowhere. All three are for a server that drives the trucks, and are left out by one that does not.
   */
  constructor({ root, allowed = null, linger = 60000, most = 128, say = console.error, labOf = null, lanesOf = null, note = () => {}, called = (name) => name, server = 'dev', toRules = () => {}, dropped = () => {}, keeps = () => null }) {
    this.keeps = keeps; this.note = note; this.called = called; this.server = server; this.toRules = toRules; this.dropped = dropped;
    this.labOf = labOf || ((name) => (name.startsWith('lab-') ? readLab(root, name.slice(4)).catch((e) => { if (e.code === 'ENOENT') return null; throw e; }) : Promise.resolve(null)));
    this.lanesOf = lanesOf || (async (name) => { const def = await this.labOf(name); return def ? lanesOn((await buildLab(def)).terrain) : []; });
    this.root = root; this.allowed = allowed && new Set(allowed); this.linger = linger; this.most = most; this.say = say;
    this.rooms = new Map();   // 'lab-steps horn' -> the room, the oldest first
    this.loaded = new Set();  // the mods whose server.js was loaded here. It outlives the rooms: a timer of a mod's own may fire after its last room has closed
    this.adrift = new Set();  // of them, those that were named for failing while they had no room to switch off
  }

  /** May drivers use this mod here, and is there one? Ids come from the pages, so they may name anything. */
  async allows(id) { return (!this.allowed || this.allowed.has(id)) && !!(await fs.stat(path.join(this.root, 'mods', id, 'mod.js')).catch(() => null)); }

  /** A driver joined `room` with these mods on. */
  async join(me, room, ground, ids) {
    const mine = me.modded = new Map(), was = me.driver;   // a new list for every join: a late answer to an old one is dropped
    if (!ids.length) return;
    const driver = me.driver = was || { get id() { return me.id; }, get key() { return me.key; }, get name() { return me.name; }, get car() { return me.car; }, get kit() { return me.kit; }, get pose() { return me.pose; }, get account() { return me.modName || ''; }, me };
    for (const id of ids) {
      const may = await this.allows(id);
      if (me.modded !== mine) return;                     // gone, or on another track, meanwhile
      const at = may ? this._room(room, ground, id) : null;
      if (!at) { this._off(me, id, 'off'); continue; }
      await at.ready;
      if (me.modded !== mine) { this._idle(at); return; }
      if (at.dead) { this._off(me, id, 'failed'); continue; }
      if (!at.part) { this._idle(at); continue; }         // this mod has nothing to do on the server
      clearTimeout(at.closing); at.closing = null; at.drivers.add(driver); mine.set(id, at);
      this._call(at, 'join', driver);
    }
  }

  leave(me) {
    const mine = me.modded; me.modded = null;
    if (!mine) return;
    for (const at of mine.values()) {
      if (at.dead || !at.drivers.delete(me.driver)) continue;
      this._call(at, 'leave', me.driver);
      this._idle(at);
    }
  }

  message(me, id, m) { const at = me.modded && me.modded.get(id); if (at && !at.dead && m && typeof m === 'object') this._call(at, 'message', me.driver, m); }

  /** A timed run of this driver ended, as the server measured it: every mod the driver has on is told. */
  run(me, run) { if (me.modded) for (const at of [...me.modded.values()]) if (!at.dead) this._call(at, 'run', me.driver, { ...run }); }

  /** What the rules of mod `id` noted of this driver's truck, on a server that drives the trucks. */
  event(me, id, data) { const at = me.modded && me.modded.get(id); if (at && !at.dead) this._call(at, 'event', me.driver, data); }

  /**
   * The rules of a mod failed where the server drives the trucks, and were taken off one track. The mod's part ends for that track too, and every page on it is told
   * (`all`), also where the mod has no part on the server; so is whoever comes later. error: what the rules threw, with its `stack`.
   */
  rulesFailed(name, id, error, all) {
    const key = `${name} ${id}`; let at = this.rooms.get(key);
    if (at?.dead) return;
    const told = new Set(at ? [...at.drivers].map((d) => d.me) : []);
    if (at) this._end(at); else this.rooms.set(key, at = { key, id, name, ground: 'online', drivers: new Set(), timers: [], part: null, dead: true, closed: true, opening: false, closing: null, ready: Promise.resolve() });
    for (const me of all) if (!told.has(me)) this._off(me, id, 'failed');
    this.say(`The rules of the mod "${id}" failed on the server, and the mod is switched off for ${this._name(at)}. The simulator carries on without it. To use it again, correct mods/${id}/rules.js and start the server afresh.\n  ${lines(error)}`);
  }

  close() { for (const at of [...this.rooms.values()]) this._close(at); }

  /** A room without drivers closes after a while. */
  _idle(at) { if (at.dead || at.closed || at.drivers.size || at.closing) return; at.closing = setTimeout(() => this._close(at), this.linger); at.closing.unref?.(); }

  /** The room of a mod on a track, opened if need be; null when there are too many. */
  _room(name, ground, id) {
    const key = `${name} ${id}`, there = this.rooms.get(key);
    if (there && (there.ground === ground || there.drivers.size || there.dead || there.opening)) return there;
    if (there) this._close(there);   // the same track on changed ground is another track
    if (this.rooms.size >= this.most) {   // make place: the oldest one nobody is in
      const old = [...this.rooms.values()].find((at) => !at.drivers.size && !at.opening);
      if (!old) return null;
      this._close(old); this.rooms.delete(old.key);
    }
    const at = { key, id, name, ground, drivers: new Set(), timers: [], part: null, dead: false, closed: false, opening: true, closing: null };
    this.rooms.set(key, at);
    at.ready = this._open(at).catch((e) => this._fail(at, e)).then(() => { at.opening = false; });
    return at;
  }

  async _open(at) {
    const { id, name } = at, def = await readMod(this.root, id);
    if (!def.parts.includes('server')) return;
    this.loaded.add(id);   // before it runs: what it sets going while it is loaded is its own as well
    const make = (await load(path.join(this.root, 'mods', id, 'server.js'))).default;
    at.part = await make({
      name, server: this.server, drivers: at.drivers,
      lab: () => this.labOf(name), lanes: () => this.lanesOf(name),
      send: (driver, m) => { if (!at.dead && at.drivers.has(driver)) driver.me.conn.send(JSON.stringify({ t: 'mod', mod: id, m })); },
      tell: (m, except) => { if (at.dead) return; const text = JSON.stringify({ t: 'mod', mod: id, m }); for (const d of at.drivers) if (d !== except) d.me.conn.send(text); },
      rule: (driver, m) => { if (!at.dead && at.drivers.has(driver)) this.toRules(name, id, driver.me, m); },
      note: (what, data) => { try { this.note(name, id, String(what), data); } catch { /* the mod can do nothing about it */ } },
      store: this._store(at),
      every: (ms, fn) => { if (at.closed) return; const t = setInterval(() => this._try(at, fn), ms); t.unref?.(); at.timers.push(t); },
    }) || {};
  }

  /** room.store: as game.store of a page whose browser keeps nothing, where there is no place for it or the database does not answer. That ends no mod: it is told, and can go on. */
  _store(at) {
    const on = (what, otherwise) => (...args) => {
      const keep = at.dead ? null : this.keeps(at.name, at.id);
      if (!keep) return otherwise;
      try { return what(keep, ...args); } catch (e) { this.say(`The mod "${at.id}" could not reach what it keeps in the database, so a result may be missing. The game goes on. If this comes again, see that the disk is not full and that no other program has the database open.\n  ${lines(e)}`); return otherwise; }
    };
    return {
      get: on((k, key, driver) => (driver && !driver.account ? null : k.get(key, driver?.me.account)), null),
      set: on((k, key, value, driver) => (driver && !driver.account ? false : k.set(key, value, driver?.me.account)), false),
      all: on((k, key) => k.all(key), []),
      drop: on((k, key, account) => k.drop(key, account), false),
    };
  }

  _call(at, hook, ...args) { if (!at.dead && at.part[hook]) this._try(at, () => at.part[hook](...args)); }

  _try(at, fn) {
    if (at.dead) return;
    try { const r = fn(); if (r && typeof r.catch === 'function') r.catch((e) => this._fail(at, e)); } catch (e) { this._fail(at, e); }
  }

  /** A room in what the server says. A `called` that throws costs the name and not the message: this is asked where something has failed already. */
  _name(at) { try { return String(this.called(at.name)); } catch { return 'a track'; } }

  _fail(at, e) {
    if (at.dead) return;
    this._end(at);
    this.say(`The mod "${at.id}" failed on the server and is switched off for ${this._name(at)}. The simulator carries on without it. To use it again, correct mods/${at.id}/server.js and start the server afresh.\n  ${lines(e)}`);
  }

  /** Switch a room off: its timers stop and its drivers are told. It stays, switched off. The mod's rules come off the track where the server has them. */
  _end(at) {
    at.dead = true; for (const t of at.timers) clearInterval(t);
    try { this.dropped(at.name, at.id); } catch { /* the room is off all the same */ }
    for (const d of at.drivers) { this._off(d.me, at.id, 'failed'); }
    at.drivers.clear();
  }

  /**
   * The mod an error came from: the id in the first mods/<id>/ of its lines that is a mod this server has loaded, or ''. A part is loaded from
   * mods/<id>/server.js, so its lines name that path. A folder mods/x/ higher up in the project's own path is no loaded mod, and is passed over.
   */
  owner(error) {
    if (!error || typeof error.stack !== 'string') return '';   // what has no lines is nobody's
    for (const m of error.stack.matchAll(/(?=\/mods\/([a-z0-9][a-z0-9-]*)\/)/g)) if (this.loaded.has(m[1])) return m[1];
    return '';
  }

  /**
   * A mod failed in something nobody caught: it is switched off in every room it has, and the terminal is told once, also when it has no room just now.
   * That it failed with nothing to switch off is said once for a mod, and not at its further errors: there is nothing here to stop what it left running, and a
   * timer of its own that throws again and again would fill the log. With rooms it is said each time: they end with it, so it takes new rooms to come again.
   */
  failed(id, e) {
    const rooms = [...this.rooms.values()].filter((at) => at.id === id && !at.dead);
    if (!rooms.length) { if (this.adrift.has(id)) return; this.adrift.add(id); }
    for (const at of rooms) this._end(at);
    const what = rooms.length ? `and is switched off for ${rooms.map((at) => this._name(at)).join(', ')}. The simulator carries on without it. To use it again,` : 'in something it left running: no track has it on just now, so there was nothing to switch off. The simulator carries on. To stop it failing,';
    this.say(`The mod "${id}" failed on the server ${what} correct mods/${id}/server.js and start the server afresh.\n  ${lines(e)}`);
  }

  _off(me, id, why) { me.conn.send(JSON.stringify({ t: 'mod-off', mod: id, why })); }

  _close(at) {
    if (at.closed) return;
    at.closed = true; clearTimeout(at.closing); for (const t of at.timers) clearInterval(t);
    if (at.part && !at.dead) this._call(at, 'close');
    if (!at.dead) this.rooms.delete(at.key);   // one that failed stays, switched off
    at.timers = [];
  }
}
