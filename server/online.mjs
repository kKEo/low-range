// The games there are and the pages in them. The connections live here, on the main thread; the driving is in the
// workers, a core each (worker.mjs). What goes on is put on record (activity.mjs) from here: who came, went and drove what.
import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { checkHello, CODE, MAX_DRIVERS } from '../src/online.js';
import { code as newCode } from './store.mjs';
import { ModRooms } from '../tools/modRooms.mjs';
import { place } from './limits.mjs';
import { fingerprint } from './activity.mjs';
import { NO_METERS } from './meters.mjs';

const EMPTY = 5 * 60e3;          // a game nobody is in stays this long, for a reload or a friend who is late
const HELLO = 10e3;              // a page has to say what it wants within this time
const SLOW = 96 * 1024;          // bytes waiting for a page from which it gets no more snapshots, and
const STUCK = 1024 * 1024;       // from which it is hung up on
const MESSAGES = 120;            // messages a second from one page; it sends sixty at most
const LATE = 60;                 // ms by which rounds may be late on a core that still takes games
const FAREWELL = 1000;           // ms the workers get to say how the last games ended, when the server closes
const NOTED = 200;               // things the mods may put on record in one game
const DEG = 180 / Math.PI;

const newId = () => crypto.randomBytes(12).toString('base64url');
const NOBODY = { on: false, note() {} };   // keeps no record

/**
 * A tab as the record knows it, by its key. The robots of load.mjs, whose keys say so, are marked. ours: whoever runs the server
 * asks. Nobody else is believed, for what robots do is left out of the lists.
 */
export const tabOf = (key, ours) => ({ visit: fingerprint('tab', key), robot: ours && key.startsWith('robot') });

export class Online {
  /**
   * config: from config.mjs. mods: ids of the game mods a game may have. ran({ game, driver, run }): a timed run ended.
   * may(game): false for a game that has to end, for example since its track was taken down or is private again. activity: where it is all put on record. meters: how it goes, see meters.mjs.
   * tuning(): the numbers a new game is played with (src/tuning.js).
   * store: where mods keep things, and by which name they know a player (store.mjs); left out, they keep nothing.
   * limits: how much of it one address may have there (limits.mjs, 'come' and 'did'); left out, there is no limit.
   */
  constructor({ config, root, mods = [], count = () => {}, ran = () => {}, may = () => true, say = console.error, activity = NOBODY, meters = NO_METERS, limits = null, tuning = () => undefined, store = null }) {
    Object.assign(this, { config, root, count, ran, may, say, activity, meters, limits, tuning, store, offered: mods });
    this.games = new Map(); this.lines = new Set(); this.nextId = 1; this.draining = false; this.closed = false;
    this.contact = true;
    this.ending = new Map(); this.ended = null;   // games that are over, but whose worker has yet to say how the drives in them ended
    this.mods = new ModRooms({ root, allowed: mods, say, labOf: async (name) => this.games.get(name)?.def ?? null, lanesOf: async (name) => this.games.get(name)?.lanes ?? [], note: (name, mod, what, data) => this._noted(name, what, data), called: (code) => this._called(code),
      keeps: (code, mod) => { const g = this.games.get(code); return g && this.store ? this.store.keeps(mod, `${g.track.kind}:${g.track.id}`) : null; },
      server: 'game', toRules: (code, mod, me, m) => this._toRules(code, mod, me, m), dropped: (code, mod) => { const g = this.games.get(code); if (g?.worker.up) g.worker.thread.postMessage({ unrule: code, mod }); } });
    this.workers = [];
    this.ready = Promise.all(Array.from({ length: config.workers }, (_, i) => this._hire(i)));
    this.sweeper = setInterval(() => this.sweep(), 20000); this.sweeper.unref();
    meters.look('How many are here', () => { meters.gauge('games', this.games.size); meters.gauge('drivers', this.drivers); meters.gauge('lines', this.lines.size); for (const me of this.lines) this._traffic(me); });
  }

  get drivers() { let n = 0; for (const g of this.games.values()) n += g.drivers.size; return n; }

  _hire(i) {
    const w = { i, thread: new Worker(fileURLToPath(new URL('./worker.mjs', import.meta.url)), { workerData: { root: this.root } }), up: false, why: '', load: { games: 0, drivers: 0, busy: 0, late: 0, lost: 0 }, slowUntil: 0 };
    this.workers[i] = w;
    return new Promise((ready, not) => {
      w.thread.on('message', (m) => {
        if (m.ready) { w.up = true; ready(); } else if (m.load) {
          w.load = m.load; this._load(i + 1, m.load);
          if (m.load.late > LATE || m.load.lost > 0.5) { w.slowUntil = Date.now() + 30e3; this.count('slow'); }
        } else this._back(m);
      });
      w.thread.on('error', (e) => { w.why = String(e?.message ?? e); this.say('A worker failed. Its games end, and a new one takes its place.', e); });
      w.thread.on('exit', () => {
        const was = w.up; w.up = false;
        for (const g of [...this.games.values()]) if (g.worker === w) this.end(g, 'failed');
        for (const g of [...this.ending.values()]) if (g.worker === w) this._over(g);
        if (this.closed) return;
        this.count('worker lost'); this.meters.count('worker lost'); this._event('worker lost', { data: { text: w.why || 'It stopped without a word.' } });
        if (!was) { not(new Error('A worker stopped before it was ready.')); return; }
        setTimeout(() => { if (!this.closed) this._hire(i).catch((e) => this.say(e)); }, 1000);
      });
    });
  }

  /** How worker n does, every five seconds. Of all of them together, the average is that of the workers and the highest that of the one worst off. */
  _load(n, { drivers, busy, late, lost }) {
    const { meters } = this;
    meters.gauge('worker busy', busy); meters.gauge('worker late', late); meters.count('time lost', lost);
    meters.gauge(`worker ${n} busy`, busy); meters.gauge(`worker ${n} late`, late); meters.gauge(`worker ${n} drivers`, drivers);
  }

  /** What went over a line since the last time this was asked. The socket keeps the sums, also when it is closed. */
  _traffic(me) {
    const { bytesRead, bytesWritten } = me.conn.socket;
    if (bytesRead > me.read) { this.meters.count('bytes in', bytesRead - me.read); me.read = bytesRead; }
    if (bytesWritten > me.written) { this.meters.count('bytes out', bytesWritten - me.written); me.written = bytesWritten; }
  }

  /** Hang up on a page that does not keep to the rules, or cannot keep up. */
  _hangUp({ conn }, code, why) { if (conn.open) this.meters.count('pages hung up on'); conn.close(code, why); }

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
    if (waiting > STUCK) { this._hangUp(me, 1013, 'too slow'); return; }
    if (typeof what === 'string') conn.send(what); else if (waiting < SLOW) conn.sendBytes(what); else this.meters.count('snapshots skipped');
  }

  _happened(e) {
    const g = this.games.get(e.code);
    if (e.type === 'tally') { const d = (g || this.ending.get(e.code))?.drives.get(e.id); if (d?.drive) this.activity.note('tally', { drive: d.drive, totals: e.totals, route: e.route, events: e.events.filter(() => this._may('did', d.from)) }); return; }
    if (e.type === 'closed') { const over = this.ending.get(e.code); if (over) this._over(over); return; }
    if (e.type === 'failed') this.say('A game ended, for something in it failed:', e.stack);   // also when it is over by now. Without its code, which lets people in; 'game failed' tells which it was
    if (e.type === 'trouble') { this.say(e.why, e.stack); return; }
    if (!g) return;
    if (e.type === 'joined') {
      const me = g.coming.get(e.id);
      g.coming.delete(e.id);
      if (!me || me.gone) { const here = g.drivers.get(e.as); if (here) here.line = e.id; else g.worker.thread.postMessage({ lose: g.code, id: e.as, line: e.id }); return; }   // hung up meanwhile
      const old = g.drivers.get(e.as);
      if (old) { this._unmod(old); g.drivers.delete(e.as); old.game = null; old.conn.close(1000, 'opened elsewhere'); }
      me.id = e.as; me.line = e.id; g.drivers.set(e.as, me); g.emptySince = 0; g.seen++;
      this._arrived(g, me);
      this.count('joined');
      if (g.mods.length) this.mods.join(me, g.code, 'online', g.mods);
    } else if (e.type === 'refused') { const me = g.coming.get(e.id); g.coming.delete(e.id); if (me) this._refuse(me, e.why, g); }
    else if (e.type === 'left') {
      const d = g.drives.get(e.id), me = g.drivers.get(e.id); if (me) { this._unmod(me); g.drivers.delete(e.id); me.game = null; me.conn.close(1000, 'left'); this._empty(g); }
      g.drives.delete(e.id);
      if (d?.drive) { this._event('left', { drive: d.drive, data: { why: e.why } }); this.activity.note('driveover', { drive: d.drive, why: e.why }); }
    }
    else if (e.type === 'lanes') g.lanes = e.lanes;
    else if (e.type === 'note') { const me = g.drivers.get(e.id); if (me) this.mods.event(me, e.mod, e.data); }
    else if (e.type === 'rules failed') this.mods.rulesFailed(g.code, e.mod, e, [...g.drivers.values()]);
    else if (e.type === 'poses') { for (const [id, p] of e.list) { const me = g.drivers.get(id); if (me) me.pose = p; } }
    else if (e.type === 'run') {
      this.count(`run ${e.outcome}`); const me = g.drivers.get(e.id), d = g.drives.get(e.id);
      if (d?.drive && this._may('did', d.from)) this.activity.note('run', { drive: d.drive, zone: e.zone, lane: e.lane, outcome: e.outcome, time: e.time, recoveries: e.recoveries, roll: Math.round(e.roll * DEG * 10) / 10, pitch: Math.round(e.pitch * DEG * 10) / 10, best: e.best });
      if (me) { this.ran({ game: g, driver: me, run: e }); this.mods.run(me, { zone: e.zone, lane: e.lane, outcome: e.outcome, time: e.time, recoveries: e.recoveries }); }
    }
    else if (e.type === 'failed') { this.count('game failed'); this._event('game failed', { game: g.id, data: { text: e.why } }); this.end(g, 'failed'); }
  }

  // --- on record. A drive is one driver in one truck in one game: it goes on when the page was reloaded or lost the line for
  // a moment, and ends when the truck goes. The worker's 'left' is what ends it, whatever became of the line meanwhile.
  // One address gets only so much on record, however many lines and drives it begins, or it would push out what others did: so
  // many drives, and so much that happens in them. Beyond that the game goes on as ever, and a drive keeps its sums and its way.

  _event(type, fields) { this.activity.note('event', { type, ...fields }); }
  _may(what, from) { return !this.limits || !from || this.limits.take(what, from); }
  /** Something a page can bring about as often as it likes. */
  _did(from, type, fields) { if (this._may('did', from)) this._event(type, fields); }

  /** A page got a truck: a new one, or the one it had. Who hung up before that was never here, and is not told of. */
  _arrived(g, me) {
    const had = g.drives.get(me.id)?.drive, drive = had || (me.known ? newId() : '');
    g.drives.set(me.id, { drive, from: me.from });
    if (had) this._did(me.from, 'came back', { drive });
    else if (drive) {
      this.activity.note('drive', { id: drive, game: g.id, visit: me.visit, name: me.name, car: me.car, kit: me.kit, kind: g.track.kind, track: g.track.id, version: g.track.version, trackName: g.track.name });
      this._event('joined', { drive, data: { car: me.car, kit: me.kit } });
    }
    g.keys.set(me.key, { drive, who: me.who || g.keys.get(me.key)?.who || '' });
    if (g.drivers.size > g.most) { g.most = g.drivers.size; this.activity.note('size', { game: g.id, drivers: g.most }); }
  }

  /** A guest account went into another one: who drives under it is still the same player. */
  moved(from, to) { for (const g of this.games.values()) for (const k of g.keys.values()) if (k.who === from) k.who = to; }

  /** A mod has something for the record (room.note in modRooms.mjs). Its table names drivers by their keys, which are not written down. */
  _noted(code, what, data) {
    const g = this.games.get(code);
    if (!g || g.noted++ >= NOTED || !this._may('did', g.drivers.values().next().value?.from)) return;   // whoever is in it for longest stands for all
    this._event(what, { game: g.id, data: Array.isArray(data?.table) ? { ...data, table: data.table.map(({ key, ...row }) => ({ drive: g.keys.get(key)?.drive || '', ...row })) } : data });
  }

  /**
   * A mod's room in what the server says of it (called in modRooms.mjs). The room goes by the game's code, which lets people in and is printed nowhere: the game is
   * named as the record knows it, as in 'game failed', with the place in the dashboard's address that shows it. A game that is over is not looked up: it is said to be over.
   */
  _called(code) { const g = this.games.get(code); return !g ? 'a game that is over by now' : this.activity.on ? `the game ${g.id} (on the dashboard: #games?id=${g.id})` : `the game ${g.id}`; }

  /** A mod's part has something for its rules on one driver's world, which is in the worker (room.rule in modRooms.mjs). */
  _toRules(code, mod, me, m) { const g = this.games.get(code); if (g && me.id && g.drivers.get(me.id) === me) g.worker.thread.postMessage({ rule: code, id: me.id, mod, m }); }

  /** The worker has told all there was of a game. */
  _over(g) { this.ending.delete(g.code); if (!this.ending.size) this.ended?.(); }

  _unmod(me) { if (me.modded) this.mods.leave(me); }

  /** Why no game can be made now, or ''. */
  full() {
    if (this.draining) return 'moving';
    if (this.games.size >= this.config.games) return 'busy';
    return this._pick() ? '' : 'busy';
  }

  // The worker with the fewest drivers. A game counts for half its places at least, since more may come.
  _pick() {
    let best = null, least = this.config.driversPerWorker;
    for (const w of this.workers) {
      if (!w.up || w.slowUntil > Date.now()) continue;
      let n = 0;
      for (const g of this.games.values()) if (g.worker === w) n += Math.max(g.drivers.size, g.limit / 2);
      if (n < least) { least = n; best = w; }
    }
    return best;
  }

  /**
   * Make a game. track: { kind: 'world' | 'lab' | 'shared', id, version, name }; def: its lab, or null for the open world. own: it is a player's track, and its maker makes the game.
   * maker: { visit, account, guest }, who made it, for the record. Returns the game, or null when there is no room for one.
   */
  open({ track, def, own = false, drivers, contact, damage = false, listed, mods, maker = {} }) {
    const worker = this.full() ? null : this._pick();
    if (!worker) return null;
    let code; do code = newCode(6); while (this.games.has(code) || this.ending.has(code));
    const g = {
      code, track, def, own, worker, limit: Math.max(1, Math.min(MAX_DRIVERS, drivers)), contact: contact && this.contact, wanted: contact, damage, tuning: this.tuning(), listed,
      mods: mods.filter((id) => this.offered.includes(id)), lanes: [], drivers: new Map(), coming: new Map(), made: Date.now(), emptySince: Date.now(), seen: 0,
      id: newId(), drives: new Map(), keys: new Map(), most: 0, noted: 0,   // for the record: its name there, the drives by driver, each with the address it comes from ('' for one that is not on record), and by the key of the tab with the account
    };
    this.games.set(code, g);
    worker.thread.postMessage({ open: code, track: def, shared: track.kind === 'shared', contact: g.contact, damage, tuning: g.tuning, drivers: g.limit, mods: g.mods, record: this.activity.on });
    this.activity.note('game', { id: g.id, code, kind: track.kind, track: track.id, version: track.version, name: track.name, places: g.limit, contact: g.contact, listed: g.listed, mods: g.mods, visit: maker.visit, account: maker.account, guest: maker.guest });
    this.count('games');
    return g;
  }

  /** What a page may know of a game. */
  static card(g) { return { code: g.code, track: g.track, drivers: g.drivers.size, limit: g.limit, contact: g.contact, damage: g.damage, listed: g.listed, mods: g.mods }; }
  list() { return [...this.games.values()].filter((g) => g.listed && (g.drivers.size || Date.now() - g.made < EMPTY)).sort((a, b) => b.drivers.size - a.drivers.size).slice(0, 50).map(Online.card); }

  /** Trucks may touch, or may not, in every game there is. */
  setContact(on) {
    if (on === this.contact) return;
    this.contact = on;
    for (const g of this.games.values()) { g.contact = on && g.wanted; g.worker.thread.postMessage({ contact: g.code, on: g.contact }); }
  }

  end(g, why) {
    this.games.delete(g.code);
    this.activity.note('gameover', { game: g.id, why });
    if (g.worker.up) { this.ending.set(g.code, g); g.worker.thread.postMessage({ close: g.code }); }
    for (const me of [...g.drivers.values(), ...g.coming.values()]) { this._unmod(me); me.game = null; me.conn.send(JSON.stringify({ t: 'bye', why })); me.conn.close(1000, why); }
    g.drivers.clear(); g.coming.clear();
  }

  _empty(g) { if (!g.drivers.size) g.emptySince = Date.now(); }
  _refuse(me, why, g = null) {
    if (me.known) this._did(me.from, 'refused', { visit: me.visit, account: me.who, guest: me.guest, game: g?.id, data: { why, code: g?.code || me.wanted } });
    me.conn.send(JSON.stringify({ t: 'refused', why })); me.game = null; me.conn.close(1000, why);
  }

  /** A page connected. account: the id of whoever is behind it, or 0. who, guest: that account and the browser as the record knows them, or ''. ours: see tabOf. */
  attach(conn, address, account = 0, { who = '', guest = '', ours = false } = {}) {
    if (this.closed) { conn.close(1001, 'closing'); return; }
    const from = place(address);
    let same = 0;
    for (const l of this.lines) if (l.from === from) same++;
    if (same >= 24 || this.lines.size >= this.config.workers * this.config.driversPerWorker * 2) { this._did(from, 'refused', { account: who, guest, data: { why: 'busy' } }); this.meters.count('lines refused'); conn.send(JSON.stringify({ t: 'refused', why: 'busy' })); conn.close(1013, 'busy'); return; }
    const me = { conn, from, account, modName: this.store ? this.store.modName(account) : '', who, guest, ours, known: true, visit: '', wanted: '', line: 0, leaving: false, id: 0, game: null, name: '', car: '', kit: '', key: '', pose: null, modded: null, driver: null, gone: false, second: 0, sent: 0, read: conn.socket.bytesRead, written: conn.socket.bytesWritten };   // the connection may have brought files before
    this.lines.add(me);
    const waiting = setTimeout(() => { if (!me.game && !me.gone) this._hangUp(me, 1008, 'no hello'); }, HELLO); waiting.unref();
    conn.on('message', (text) => {
      if (me.gone) return;
      this.meters.count('messages in');
      const second = Math.floor(Date.now() / 1000);
      if (second !== me.second) { me.second = second; me.sent = 0; }
      if (++me.sent > MESSAGES) { if (me.sent > MESSAGES * 4) this._hangUp(me, 1008, 'too many messages'); return; }
      let m; try { m = JSON.parse(text); } catch { return; }
      if (!m || typeof m !== 'object') return;
      try { this._take(me, m); } catch (e) { this.say('A message could not be handled, so that page was disconnected.', e); this._hangUp(me, 1008, 'message not understood'); }
    });
    conn.on('fault', () => this.meters.count('pages hung up on'));
    conn.on('close', () => {
      clearTimeout(waiting); me.gone = true; this.lines.delete(me); this._traffic(me);
      const g = me.game;
      if (!g) return;
      me.game = null; this._unmod(me);
      if (g.drivers.get(me.id) === me) {
        g.drivers.delete(me.id); if (this.games.has(g.code)) g.worker.thread.postMessage({ lose: g.code, id: me.id, line: me.line });
        const d = g.drives.get(me.id); if (d?.drive && !me.leaving) this._did(d.from, 'line lost', { drive: d.drive });
        this._empty(g);
      }
    });
  }

  _take(me, m) {
    const g = me.game;
    if (m.t === 'in') { if (g && me.id && Array.isArray(m.l)) g.worker.thread.postMessage({ input: g.code, id: me.id, l: m.l }); }
    else if (m.t === 'ping') me.conn.send(JSON.stringify({ t: 'pong', at: Number(m.at) || 0 }));
    else if (m.t === 'mod') { if (g && me.modded) this.mods.message(me, m.mod, m.m); }
    else if (m.t === 'leave') { if (g && me.id) { me.leaving = true; g.worker.thread.postMessage({ leave: g.code, id: me.id }); } }
    else if (m.t === 'hello' && !g) {
      const h = checkHello(m), game = h && this.games.get(h.game);
      if (!h) { this._refuse(me, 'malformed'); return; }
      const { visit, robot } = tabOf(h.key, me.ours), had = game?.keys.get(h.key)?.who;
      me.visit = visit; me.wanted = h.game; me.known = this._may('come', me.from);   // one that comes too often is let in, but not put on record
      if (me.known) this.activity.note('visit', { id: visit, account: me.who, guest: me.guest, name: h.name, robot });
      if (!game) { this._refuse(me, 'gone'); return; }
      if (game.coming.size > 16) { this._refuse(me, 'busy', game); return; }
      Object.assign(me, { game, name: h.name, car: h.car, kit: h.kit, key: h.key });
      const id = this.nextId++;
      game.coming.set(id, me);
      game.worker.thread.postMessage({ join: game.code, id, hello: { name: h.name, car: h.car, kit: h.kit, key: h.key, other: !!me.who && !!had && had !== me.who } });
    }
  }

  get(code) { return (CODE.test(code) && this.games.get(code)) || null; }

  /** A player answered whether mods may keep their results, or has no account any more: it holds from now on, in the games they are in too. */
  named(account) { for (const me of this.lines) if (me.account === account) me.modName = this.store.modName(account); }

  /** End the games that may not go on, for example since a track was deleted. Whoever is in another game notices nothing: a player can bring this about as often as they like. */
  endBarred() { for (const g of [...this.games.values()]) if (!this.may(g)) this.end(g, 'taken down'); }

  /** Hang up on pages that are gone, end games nobody is in or that may not go on. For the timer alone: a page that has not answered since the last time counts as gone, so twice in a row would hang up on everybody. */
  sweep() {
    const now = Date.now();
    for (const me of [...this.lines]) if (!me.conn.alive) this._hangUp(me, 1001, 'no answer'); else me.conn.ping();
    this.endBarred();
    for (const g of [...this.games.values()]) {
      if (!g.drivers.size && !g.coming.size && now - g.emptySince > (this.draining ? 45e3 : EMPTY)) this.end(g, 'empty');
    }
  }

  async close() {
    this.closed = this.draining = true; clearInterval(this.sweeper);
    for (const g of [...this.games.values()]) this.end(g, 'closing');
    for (const me of [...this.lines]) me.conn.close(1001, 'closing');
    this.mods.close();
    if (this.ending.size) await new Promise((done) => { const t = setTimeout(done, FAREWELL); this.ended = () => { clearTimeout(t); done(); }; });
    await Promise.all(this.workers.map((w) => w.thread.terminate()));
  }
}
