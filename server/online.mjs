// The games there are and the pages in them. The connections live here, on the main thread; the driving is in the
// workers, a core each (worker.mjs).
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { checkHello, CODE, MAX_DRIVERS } from '../src/online.js';
import { code as newCode } from './store.mjs';
import { ModRooms } from '../tools/modRooms.mjs';
import { place } from './limits.mjs';

const EMPTY = 5 * 60e3;          // a game nobody is in stays this long, for a reload or a friend who is late
const HELLO = 10e3;              // a page has to say what it wants within this time
const SLOW = 96 * 1024;          // bytes waiting for a page from which it gets no more snapshots, and
const STUCK = 1024 * 1024;       // from which it is hung up on
const MESSAGES = 120;            // messages a second from one page; it sends sixty at most
const LATE = 60;                 // ms by which rounds may be late on a core that still takes games

export class Online {
  /**
   * config: from config.mjs. mods: ids of the game mods a game may have. ran({ game, driver, run }): a timed run ended.
   * may(game): false for a game that has to end, for example since its track was taken down.
   */
  constructor({ config, root, mods = [], count = () => {}, ran = () => {}, may = () => true, say = console.error }) {
    Object.assign(this, { config, root, count, ran, may, say, offered: mods });
    this.games = new Map(); this.lines = new Set(); this.nextId = 1; this.draining = false; this.closed = false;
    this.contact = true;
    this.mods = new ModRooms({ root, allowed: mods, say, labOf: async (name) => this.games.get(name)?.def ?? null });
    this.workers = [];
    this.ready = Promise.all(Array.from({ length: config.workers }, (_, i) => this._hire(i)));
    this.sweeper = setInterval(() => this.sweep(), 20000); this.sweeper.unref();
  }

  get drivers() { let n = 0; for (const g of this.games.values()) n += g.drivers.size; return n; }

  _hire(i) {
    const w = { i, thread: new Worker(fileURLToPath(new URL('./worker.mjs', import.meta.url)), { workerData: { root: this.root } }), up: false, load: { games: 0, drivers: 0, busy: 0, late: 0, lost: 0 }, slowUntil: 0 };
    this.workers[i] = w;
    return new Promise((ready, not) => {
      w.thread.on('message', (m) => {
        if (m.ready) { w.up = true; ready(); } else if (m.load) {
          w.load = m.load;
          if (m.load.late > LATE || m.load.lost > 0.5) { w.slowUntil = Date.now() + 30e3; this.count('slow'); }
        } else this._back(m);
      });
      w.thread.on('error', (e) => { this.say('A worker failed. Its games end, and a new one takes its place.', e); });
      w.thread.on('exit', () => {
        const was = w.up; w.up = false;
        for (const g of [...this.games.values()]) if (g.worker === w) this.end(g, 'failed');
        if (this.closed) return;
        this.count('worker lost');
        if (!was) { not(new Error('A worker stopped before it was ready.')); return; }
        setTimeout(() => { if (!this.closed) this._hire(i).catch((e) => this.say(e)); }, 1000);
      });
    });
  }

  /** What the workers sent back, on to the pages. */
  _back({ out, happened }) {
    for (const e of happened) this._happened(e);
    for (const [code, id, what] of out) {
      const g = this.games.get(code);
      if (!g) continue;
      if (id) { const me = g.drivers.get(id); if (me) this._give(me, what); } else for (const me of g.drivers.values()) this._give(me, what);
    }
  }

  _give(me, what) {
    const { conn } = me, waiting = conn.waiting;
    if (waiting > STUCK) { conn.close(1013, 'too slow'); return; }
    if (typeof what === 'string') conn.send(what); else if (waiting < SLOW) conn.sendBytes(what);
  }

  _happened(e) {
    const g = this.games.get(e.code);
    if (!g) return;
    if (e.type === 'joined') {
      const me = g.coming.get(e.id);
      g.coming.delete(e.id);
      if (!me || me.gone) { if (!g.drivers.has(e.as)) g.worker.thread.postMessage({ lose: g.code, id: e.as }); return; }   // hung up meanwhile
      const old = g.drivers.get(e.as);
      if (old) { this._unmod(old); g.drivers.delete(e.as); old.game = null; old.conn.close(1000, 'opened elsewhere'); }
      me.id = e.as; g.drivers.set(e.as, me); g.emptySince = 0; g.seen++;
      this.count('joined');
      if (g.mods.length) this.mods.join(me, g.code, 'online', g.mods);
    } else if (e.type === 'refused') { const me = g.coming.get(e.id); g.coming.delete(e.id); if (me) this._refuse(me, e.why); }
    else if (e.type === 'left') { const me = g.drivers.get(e.id); if (me) { this._unmod(me); g.drivers.delete(e.id); me.game = null; me.conn.close(1000, 'left'); this._empty(g); } }
    else if (e.type === 'poses') { for (const [id, p] of e.list) { const me = g.drivers.get(id); if (me) me.pose = p; } }
    else if (e.type === 'run') { this.count(`run ${e.outcome}`); const me = g.drivers.get(e.id); if (me) this.ran({ game: g, driver: me, run: e }); }
    else if (e.type === 'failed') { this.say(`The game ${g.code} ended: ${e.why}`); this.count('game failed'); this.end(g, 'failed'); }
  }

  _unmod(me) { if (me.modded) this.mods.leave(me); }

  /** Why no game can be made now, or ''. */
  full() {
    if (this.draining) return 'moving';
    if (this.games.size >= this.config.games) return 'busy';
    return this._pick() ? '' : 'busy';
  }

  // The worker with the fewest places taken. A game counts with every place it has, since they may all be filled.
  _pick() {
    let best = null, least = this.config.driversPerWorker;
    for (const w of this.workers) {
      if (!w.up || w.slowUntil > Date.now()) continue;
      let n = 0;
      for (const g of this.games.values()) if (g.worker === w) n += Math.max(g.drivers.size, g.emptySince ? 1 : g.limit / 2);
      if (n < least) { least = n; best = w; }
    }
    return best;
  }

  /**
   * Make a game. track: { kind: 'world' | 'lab' | 'shared', id, version, name }; def: its lab, or null for the open world.
   * Returns the game, or null when there is no room for one.
   */
  open({ track, def, drivers, contact, listed, mods, by }) {
    const worker = this.full() ? null : this._pick();
    if (!worker) return null;
    let code; do code = newCode(6); while (this.games.has(code));
    const g = {
      code, track, def, worker, limit: Math.max(1, Math.min(MAX_DRIVERS, drivers)), contact: contact && this.contact, wanted: contact, listed, by,
      mods: mods.filter((id) => this.offered.includes(id)), drivers: new Map(), coming: new Map(), made: Date.now(), emptySince: Date.now(), seen: 0,
    };
    this.games.set(code, g);
    worker.thread.postMessage({ open: code, track: def, contact: g.contact, drivers: g.limit, poses: g.mods.length > 0 });
    this.count('games');
    return g;
  }

  /** What a page may know of a game. */
  static card(g) { return { code: g.code, track: g.track, drivers: g.drivers.size, limit: g.limit, contact: g.contact, listed: g.listed, mods: g.mods }; }
  list() { return [...this.games.values()].filter((g) => g.listed && (g.drivers.size || Date.now() - g.made < EMPTY)).sort((a, b) => b.drivers.size - a.drivers.size).slice(0, 50).map(Online.card); }

  /** Trucks may touch, or may not, in every game there is. */
  setContact(on) {
    if (on === this.contact) return;
    this.contact = on;
    for (const g of this.games.values()) { g.contact = on && g.wanted; g.worker.thread.postMessage({ contact: g.code, on: g.contact }); }
  }

  end(g, why) {
    this.games.delete(g.code);
    if (g.worker.up) g.worker.thread.postMessage({ close: g.code });
    for (const me of [...g.drivers.values(), ...g.coming.values()]) { this._unmod(me); me.game = null; me.conn.send(JSON.stringify({ t: 'bye', why })); me.conn.close(1000, why); }
    g.drivers.clear(); g.coming.clear();
  }

  _empty(g) { if (!g.drivers.size) g.emptySince = Date.now(); }
  _refuse(me, why) { me.conn.send(JSON.stringify({ t: 'refused', why })); me.game = null; me.conn.close(1000, why); }

  /** A page connected. account: the id of whoever is behind it, or 0. */
  attach(conn, address, account = 0) {
    const from = place(address);
    let same = 0;
    for (const l of this.lines) if (l.from === from) same++;
    if (same >= 24 || this.lines.size >= this.config.workers * this.config.driversPerWorker * 2) { conn.send(JSON.stringify({ t: 'refused', why: 'busy' })); conn.close(1013, 'busy'); return; }
    const me = { conn, from, account, id: 0, game: null, name: '', car: '', kit: '', key: '', pose: null, modded: null, driver: null, gone: false, second: 0, sent: 0 };
    this.lines.add(me);
    const waiting = setTimeout(() => { if (!me.game && !me.gone) conn.close(1008, 'no hello'); }, HELLO); waiting.unref();
    conn.on('message', (text) => {
      if (me.gone) return;
      const second = Math.floor(Date.now() / 1000);
      if (second !== me.second) { me.second = second; me.sent = 0; }
      if (++me.sent > MESSAGES) { if (me.sent > MESSAGES * 4) conn.close(1008, 'too many messages'); return; }
      let m; try { m = JSON.parse(text); } catch { return; }
      if (!m || typeof m !== 'object') return;
      try { this._take(me, m); } catch (e) { this.say('A message could not be handled, so that page was disconnected.', e); conn.close(1008, 'message not understood'); }
    });
    conn.on('close', () => {
      clearTimeout(waiting); me.gone = true; this.lines.delete(me);
      const g = me.game;
      if (!g) return;
      me.game = null; this._unmod(me);
      if (g.drivers.get(me.id) === me) { g.drivers.delete(me.id); if (this.games.has(g.code)) g.worker.thread.postMessage({ lose: g.code, id: me.id }); this._empty(g); }
    });
  }

  _take(me, m) {
    const g = me.game;
    if (m.t === 'in') { if (g && me.id && Array.isArray(m.l)) g.worker.thread.postMessage({ input: g.code, id: me.id, l: m.l }); }
    else if (m.t === 'ping') me.conn.send(JSON.stringify({ t: 'pong', at: Number(m.at) || 0 }));
    else if (m.t === 'mod') { if (g && me.modded) this.mods.message(me, m.mod, m.m); }
    else if (m.t === 'leave') { if (g && me.id) g.worker.thread.postMessage({ leave: g.code, id: me.id }); }
    else if (m.t === 'hello' && !g) {
      const h = checkHello(m), game = h && this.games.get(h.game);
      if (!h) { this._refuse(me, 'malformed'); return; }
      if (!game) { this._refuse(me, 'gone'); return; }
      if (game.coming.size > 16) { this._refuse(me, 'busy'); return; }
      Object.assign(me, { game, name: h.name, car: h.car, kit: h.kit, key: h.key });
      const id = this.nextId++;
      game.coming.set(id, me);
      game.worker.thread.postMessage({ join: game.code, id, hello: { name: h.name, car: h.car, kit: h.kit, key: h.key } });
    }
  }

  get(code) { return (CODE.test(code) && this.games.get(code)) || null; }

  /** Hang up on pages that are gone, end games nobody is in or that may not go on. */
  sweep() {
    const now = Date.now();
    for (const me of [...this.lines]) if (!me.conn.alive) me.conn.close(1001, 'no answer'); else me.conn.ping();
    for (const g of [...this.games.values()]) {
      if (!this.may(g)) this.end(g, 'taken down');
      else if (!g.drivers.size && !g.coming.size && now - g.emptySince > (this.draining ? 45e3 : EMPTY)) this.end(g, 'empty');
    }
  }

  async close() {
    this.closed = true; clearInterval(this.sweeper);
    for (const g of [...this.games.values()]) this.end(g, 'closing');
    for (const me of [...this.lines]) me.conn.close(1001, 'closing');
    this.mods.close();
    await Promise.all(this.workers.map((w) => w.thread.terminate()));
  }
}
