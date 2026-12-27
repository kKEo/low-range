// The server's side of the game mods. A mod's server.js is loaded when the first driver who uses the mod joins
// a track, and gets a room: the drivers on that track who have the mod on, and nobody else.
//
//   export default (room) => ({ join(driver), leave(driver), message(driver, m), close() })   (may be async)
//
//   room.name             'lab-steps', or 'world'
//   room.drivers          a Set of { id, key, name, car, kit, pose }: `key` stays the same when a driver reloads the page,
//                         `pose` is the newest one (see together.js), or null
//   room.lab()            the lab as its file has it, or null in the open world and for a lab that is only in a browser (a promise)
//   room.send(driver, m)  to one driver;   room.tell(m, except)   to all of them, or all but one
//   room.every(ms, fn)    a timer that ends with the room
//   room.note(what, data) something for the server's record of activity, where it keeps one. A list `table` in the data may name
//                         drivers by their `key`; the record gets the drive of each in its place. No names: they are known from the drive
//
// The room outlives its last driver for a minute, so that a reloaded page finds everything as it was. A part
// that throws is switched off for its track until the server is started again, and its drivers are told.
import fs from 'node:fs/promises';
import path from 'node:path';
import { readMod, load } from './mods.mjs';
import { readLab } from './labs.mjs';

export class ModRooms {
  /**
   * allowed: null for every mod in mods/, or a list of ids (an empty one switches them all off). most: how many rooms there may be at once.
   * note(room name, mod id, what, data): something a mod wants on record. labOf(room name): resolves to the lab driven on there, or null; left out, it is read from labs/.
   */
  constructor({ root, allowed = null, linger = 60000, most = 128, say = console.error, labOf = null, note = () => {} }) {
    this.note = note;
    this.labOf = labOf || ((name) => (name.startsWith('lab-') ? readLab(root, name.slice(4)).catch((e) => { if (e.code === 'ENOENT') return null; throw e; }) : Promise.resolve(null)));
    this.root = root; this.allowed = allowed && new Set(allowed); this.linger = linger; this.most = most; this.say = say;
    this.rooms = new Map();   // 'lab-steps horn' -> the room, the oldest first
  }

  /** May drivers use this mod here, and is there one? Ids come from the pages, so they may name anything. */
  async allows(id) { return (!this.allowed || this.allowed.has(id)) && !!(await fs.stat(path.join(this.root, 'mods', id, 'mod.js')).catch(() => null)); }

  /** A driver joined `room` with these mods on. */
  async join(me, room, ground, ids) {
    const mine = me.modded = new Map(), was = me.driver;   // a new list for every join: a late answer to an old one is dropped
    if (!ids.length) return;
    const driver = me.driver = was || { get id() { return me.id; }, get key() { return me.key; }, get name() { return me.name; }, get car() { return me.car; }, get kit() { return me.kit; }, get pose() { return me.pose; }, me };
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
    const make = (await load(path.join(this.root, 'mods', id, 'server.js'))).default;
    at.part = await make({
      name, drivers: at.drivers,
      lab: () => this.labOf(name),
      send: (driver, m) => { if (!at.dead && at.drivers.has(driver)) driver.me.conn.send(JSON.stringify({ t: 'mod', mod: id, m })); },
      tell: (m, except) => { if (at.dead) return; const text = JSON.stringify({ t: 'mod', mod: id, m }); for (const d of at.drivers) if (d !== except) d.me.conn.send(text); },
      note: (what, data) => { try { this.note(name, id, String(what), data); } catch { /* the mod can do nothing about it */ } },
      every: (ms, fn) => { if (at.closed) return; const t = setInterval(() => this._try(at, fn), ms); t.unref?.(); at.timers.push(t); },
    }) || {};
  }

  _call(at, hook, ...args) { if (!at.dead && at.part[hook]) this._try(at, () => at.part[hook](...args)); }

  _try(at, fn) {
    if (at.dead) return;
    try { const r = fn(); if (r && typeof r.catch === 'function') r.catch((e) => this._fail(at, e)); } catch (e) { this._fail(at, e); }
  }

  _fail(at, e) {
    if (at.dead) return;
    at.dead = true; for (const t of at.timers) clearInterval(t);
    this.say(`The mod "${at.id}" failed on the server and is switched off for ${at.name}. The simulator carries on without it. To use it again, correct mods/${at.id}/server.js and start the server afresh.\n  ${e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n  ') : e}`);
    for (const d of at.drivers) { this._off(d.me, at.id, 'failed'); }
    at.drivers.clear();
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
