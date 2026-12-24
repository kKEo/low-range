// The server's side of the game mods. A mod's server.js is loaded when the first driver who uses the mod joins
// a track, and gets a room: the drivers on that track who have the mod on, and nobody else.
//
//   export default (room) => ({ join(driver), leave(driver), message(driver, m), close() })   (may be async)
//
//   room.name             'lab-steps', or 'world'
//   room.drivers          a Set of { id, key, name, car, kit, pose }: `key` stays the same when a driver reloads the page,
//                         `pose` is the newest one (see together.js), or null
//   room.lab()            the lab as its file has it, or null in the open world (a promise)
//   room.send(driver, m)  to one driver;   room.tell(m, except)   to all of them, or all but one
//   room.every(ms, fn)    a timer that ends with the room
//
// The room outlives its last driver for a minute, so that a reloaded page finds everything as it was. A part
// that throws is switched off for its track until the server is started again, and its drivers are told.
import path from 'node:path';
import { readMod, load } from './mods.mjs';
import { readLab } from './labs.mjs';

export class ModRooms {
  /** allowed: null for every mod in mods/, or a list of ids (an empty one switches them all off). */
  constructor({ root, allowed = null, linger = 60000, say = console.error }) {
    this.root = root; this.allowed = allowed && new Set(allowed); this.linger = linger; this.say = say;
    this.rooms = new Map();   // 'lab-steps horn' -> a promise of the room
  }

  allows(id) { return !this.allowed || this.allowed.has(id); }

  /** A driver joined `room` with these mods on. */
  async join(me, room, ground, ids) {
    const mine = me.modded = new Map(), was = me.driver;   // a new list for every join: a late answer to an old one is dropped
    if (!ids.length) return;
    const driver = me.driver = was || { get id() { return me.id; }, get key() { return me.key; }, get name() { return me.name; }, get car() { return me.car; }, get kit() { return me.kit; }, get pose() { return me.pose; }, me };
    for (const id of ids) {
      if (!this.allows(id)) { this._off(me, id, 'off'); continue; }
      const at = await this._room(room, ground, id);
      if (me.modded !== mine) return;                     // gone, or on another track, meanwhile
      if (at.dead) { this._off(me, id, 'failed'); continue; }
      if (!at.part) continue;                             // this mod has nothing to do on the server
      clearTimeout(at.closing); at.drivers.add(driver); mine.set(id, at);
      this._call(at, 'join', driver);
    }
  }

  leave(me) {
    const mine = me.modded; me.modded = null;
    if (!mine) return;
    for (const at of mine.values()) {
      if (at.dead || !at.drivers.delete(me.driver)) continue;
      this._call(at, 'leave', me.driver);
      if (!at.drivers.size) { at.closing = setTimeout(() => this._close(at), this.linger); at.closing.unref?.(); }
    }
  }

  message(me, id, m) { const at = me.modded && me.modded.get(id); if (at && !at.dead && m && typeof m === 'object') this._call(at, 'message', me.driver, m); }

  async close() { for (const p of [...this.rooms.values()]) this._close(await p); }

  _room(name, ground, id) {
    const key = `${name} ${id}`, there = this.rooms.get(key);
    if (!there) { const p = this._open(name, ground, id, key); this.rooms.set(key, p); return p; }
    // The same track on changed ground is another track.
    return there.then((at) => { if (at.ground === ground || at.drivers.size || at.dead) return at; this._close(at); return this._room(name, ground, id); });
  }

  async _open(name, ground, id, key) {
    const at = { key, id, name, ground, drivers: new Set(), timers: [], part: null, dead: false, closing: null };
    try {
      const def = await readMod(this.root, id);
      if (!def.parts.includes('server')) return at;
      const make = (await load(path.join(this.root, 'mods', id, 'server.js'))).default;
      at.part = await make({
        name, drivers: at.drivers,
        lab: () => (name.startsWith('lab-') ? readLab(this.root, name.slice(4)) : Promise.resolve(null)),
        send: (driver, m) => { if (!at.dead && at.drivers.has(driver)) driver.me.conn.send(JSON.stringify({ t: 'mod', mod: id, m })); },
        tell: (m, except) => { if (at.dead) return; const text = JSON.stringify({ t: 'mod', mod: id, m }); for (const d of at.drivers) if (d !== except) d.me.conn.send(text); },
        every: (ms, fn) => { const t = setInterval(() => this._try(at, fn), ms); t.unref?.(); at.timers.push(t); },
      }) || {};
    } catch (e) { this._fail(at, e); }
    return at;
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
    clearTimeout(at.closing); for (const t of at.timers) clearInterval(t);
    if (at.part && !at.dead) this._call(at, 'close');
    if (!at.dead) this.rooms.delete(at.key);   // one that failed stays, switched off
    at.timers = [];
  }
}
