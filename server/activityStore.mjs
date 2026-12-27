// The record of what goes on: visits, games, drives, runs, routes, events and the server's own measurements, in an SQLite
// file of its own. It runs in a thread of its own too (see the end of this file), so that neither a question from the
// dashboard nor the other server's lock holds a game up; activity.mjs is its other side, on the main thread. Two servers
// have the file open at once while one takes over from the other.
//
// Nobody is named here by an address, a cookie or a tab's key: only by fingerprints of them (activity.mjs) and by accounts.
// Who a visit belongs to is worked out when it is read (visits.player), so what is learned later holds for what was before.
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { DataFile, busy } from './store.mjs';
import { FASTEST, BURST, REFILL, MOST_EVENTS } from '../src/tally.js';

const MINUTE = 60e3, HOUR = 3600e3, DAY = 24 * HOUR;
const LOST = 3 * MINUTE;             // a server silent for this long is gone
const BELIEVED = HOUR;                // for so long at most a page may say it drove before it was first heard of
const SILENT = 10 * MINUTE;          // and so is a page that drives alone and says nothing more
const MINUTES_KEPT = 30 * DAY, HOURS_KEPT = 400 * DAY;
const GONE_KEPT = 7 * DAY;           // for so long late notes of who was erased are recognised; nobody's connection is older
const ALWAYS = 1e14;                 // a time after every other
const PART = 2048;                   // bytes in a piece of a route: 256 points, or 8 minutes
const MOST_POINTS = 45000;           // points kept of one drive: a day
const POINTS = 720;                  // points of a chart, at most, and
const ROUTE_POINTS = 60000;          // of all the routes in one answer
const STOOD = 5;                     // seconds from which a truck stood somewhere, and did not only go slowly
const ERRORS = ['error', 'page error'];
const LOST_WHY = 'server lost', SILENT_WHY = 'page gone';   // ends that were only guessed: a sign of life takes them back
const GUESSED = `('${LOST_WHY}', '${SILENT_WHY}')`;

// Entries are only ever added, and a server of the version before must be able to work with the result (as in store.mjs).
const VERSIONS = [`
  CREATE TABLE servers (id TEXT PRIMARY KEY, slot TEXT NOT NULL, version TEXT NOT NULL, started INTEGER NOT NULL, beat INTEGER NOT NULL, ended INTEGER, batch INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
  -- via: the account is known only through the guest's cookie. bare: stands in for an account or guest of whom no tab is known.
  CREATE TABLE visits (
    id TEXT PRIMARY KEY, account TEXT NOT NULL DEFAULT '', guest TEXT NOT NULL DEFAULT '', via INTEGER NOT NULL DEFAULT 0, bare INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL DEFAULT '',
    device TEXT NOT NULL DEFAULT '', browser TEXT NOT NULL DEFAULT '', graphics TEXT NOT NULL DEFAULT '', fps REAL, delay REAL, loaded REAL, robot INTEGER NOT NULL DEFAULT 0,
    first INTEGER NOT NULL, last INTEGER NOT NULL,
    player TEXT GENERATED ALWAYS AS (CASE WHEN account <> '' THEN 'a:' || account WHEN guest <> '' THEN 'g:' || guest ELSE 'v:' || id END) VIRTUAL) WITHOUT ROWID;
  CREATE INDEX visits_player ON visits(player, first);
  CREATE INDEX visits_guest ON visits(guest);
  CREATE TABLE games (
    id TEXT PRIMARY KEY, server TEXT NOT NULL, code TEXT NOT NULL, kind TEXT NOT NULL, track TEXT NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL, places INTEGER NOT NULL,
    contact INTEGER NOT NULL, listed INTEGER NOT NULL, mods TEXT NOT NULL, visit TEXT, robot INTEGER NOT NULL DEFAULT 0, most INTEGER NOT NULL DEFAULT 0,
    started INTEGER NOT NULL, ended INTEGER, why TEXT NOT NULL DEFAULT '') WITHOUT ROWID;
  CREATE INDEX games_started ON games(started);
  CREATE INDEX games_visit ON games(visit) WHERE visit IS NOT NULL;
  CREATE INDEX games_open ON games(server) WHERE ended IS NULL;
  CREATE TABLE drives (
    id TEXT PRIMARY KEY, server TEXT NOT NULL, game TEXT, visit TEXT NOT NULL, name TEXT NOT NULL, car TEXT NOT NULL, kit TEXT NOT NULL,
    kind TEXT NOT NULL, track TEXT NOT NULL, version INTEGER NOT NULL, trackname TEXT NOT NULL, page INTEGER NOT NULL, robot INTEGER NOT NULL,
    started INTEGER NOT NULL, last INTEGER NOT NULL, ended INTEGER, why TEXT NOT NULL DEFAULT '',
    seconds REAL NOT NULL DEFAULT 0, moving REAL NOT NULL DEFAULT 0, metres REAL NOT NULL DEFAULT 0, top REAL NOT NULL DEFAULT 0,
    recoveries INTEGER NOT NULL DEFAULT 0, over INTEGER NOT NULL DEFAULT 0, edges INTEGER NOT NULL DEFAULT 0, starts INTEGER NOT NULL DEFAULT 0, points INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
  CREATE INDEX drives_started ON drives(started);
  CREATE INDEX drives_game ON drives(game, robot) WHERE game IS NOT NULL;
  CREATE INDEX drives_visit ON drives(visit, started);
  CREATE INDEX drives_track ON drives(kind, track, started);
  CREATE INDEX drives_open ON drives(server) WHERE ended IS NULL;
  CREATE TABLE runs (
    id INTEGER PRIMARY KEY, at INTEGER NOT NULL, drive TEXT NOT NULL, kind TEXT NOT NULL, track TEXT NOT NULL, version INTEGER NOT NULL, robot INTEGER NOT NULL,
    zone INTEGER NOT NULL, lane TEXT NOT NULL, outcome TEXT NOT NULL, time REAL NOT NULL, recoveries INTEGER NOT NULL, roll REAL NOT NULL, pitch REAL NOT NULL, best INTEGER NOT NULL);
  CREATE INDEX runs_at ON runs(at);
  CREATE INDEX runs_drive ON runs(drive);
  CREATE INDEX runs_track ON runs(kind, track, at);
  CREATE TABLE events (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, type TEXT NOT NULL, visit TEXT, game TEXT, drive TEXT, robot INTEGER NOT NULL, data TEXT NOT NULL);
  CREATE INDEX events_at ON events(at);
  CREATE INDEX events_type ON events(type, at);
  CREATE INDEX events_visit ON events(visit, at) WHERE visit IS NOT NULL;
  CREATE INDEX events_game ON events(game, at) WHERE game IS NOT NULL;
  CREATE INDEX events_drive ON events(drive, at) WHERE drive IS NOT NULL;
  CREATE TABLE routes (id INTEGER PRIMARY KEY, drive TEXT NOT NULL, part INTEGER NOT NULL, points BLOB NOT NULL, UNIQUE (drive, part));
  -- step: how much time a row stands for, a minute or an hour. n: the minutes in it.
  CREATE TABLE samples (id INTEGER PRIMARY KEY, step INTEGER NOT NULL, at INTEGER NOT NULL, server TEXT NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, UNIQUE (step, at, server));
  -- Accounts, guests and visits that are no more ('a:...', 'g:...', 'v:...'), and the account they became, if any. A note from
  -- before "until" comes too late. at: when it was put here.
  CREATE TABLE gone (id TEXT PRIMARY KEY, now TEXT NOT NULL, until INTEGER NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;
`, `
  -- told: the number of the last piece of a drive that its page told (src/report.js), by which one that comes again is known.
  ALTER TABLE drives ADD COLUMN told INTEGER NOT NULL DEFAULT 0;
`, `
  -- A page may send the same cookie for as many tabs as it likes. Whatever is looked up for each note must not get slower by that.
  DROP INDEX visits_guest;
  CREATE INDEX visits_guest ON visits(guest, account);
  CREATE INDEX visits_known ON visits(guest, via, last DESC) WHERE account <> '';
  CREATE INDEX visits_bare ON visits(player, via, guest) WHERE bare = 1;
`];

const no = (text) => { throw Object.assign(new Error(text), { friendly: true }); };
const text = (v, most) => (typeof v === 'string' ? v.slice(0, most).toWellFormed() : typeof v === 'number' ? String(v) : '');
/** A number within its limits, or `otherwise` for what is none. */
const number = (v, lo, hi, otherwise = null) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : otherwise);
const whole = (v, hi = 1e9) => Math.round(number(v, 0, hi, 0));
const flag = (v) => (v ? 1 : 0);
/** The name of a thing in a note. A note without it can only be a mistake. */
const id = (v) => { const s = text(v, 64); if (!s) throw new Error('A note does not say what it is about.'); return s; };
const orNull = (v) => text(v, 64) || null;
const round = (x) => Number(x.toPrecision(5));
const newId = () => crypto.randomBytes(12).toString('base64url');

/** What an event says, as JSON of a limited size. */
function json(data) {
  if (!data || typeof data !== 'object') return '{}';
  const s = JSON.stringify(data, (k, v) => (typeof v === 'string' ? v.slice(0, 2000).toWellFormed() : v)) || '{}';
  return s.length > 8000 ? '{"tooLong":true}' : s;
}

/** Trouble with the file, not with what was to be written: busy, locked, no memory, read only, disk error, damaged, full, not to be opened, not a database. */
const troubled = (e) => [5, 6, 7, 8, 10, 11, 13, 14, 26].includes((e?.errcode ?? 0) & 255);

// --- measurements: averages with their highest, and sums. Several rows can be made into one.

function tidySample(d) {
  const g = {}, c = {}, names = (o) => Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 300);
  for (const [k, v] of names(d.g)) if (Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1])) g[k.slice(0, 60)] = [round(v[0]), round(v[1])];
  for (const [k, v] of names(d.c)) if (Number.isFinite(v)) c[k.slice(0, 60)] = v;
  return { g, c };
}
class Merged {
  constructor() { this.g = new Map(); this.c = {}; this.n = 0; }
  add({ g, c }, n = 1) {
    this.n += n;
    for (const k in g) { const had = this.g.get(k), [mean, high, of = n] = g[k]; if (had) { had[0] += mean * of; had[1] += of; if (high > had[2]) had[2] = high; } else this.g.set(k, [mean * of, of, high]); }
    for (const k in c) this.c[k] = (this.c[k] || 0) + c[k];
    return this;
  }
  get data() { return this._data(() => []); }
  /** To be added up again: what was not measured in every minute says in how many it was, or a single one would count for all. */
  get hour() { return this._data((n) => (n === this.n ? [] : [n])); }
  _data(more) { return { g: Object.fromEntries([...this.g].map(([k, [sum, n, high]]) => [k, [round(sum / n), high, ...more(n)]])), c: this.c }; }
}

// --- what can be noted: s is the store, n the note, at its time. Each is done whole or not at all. What belongs to a drive
// that is not there is left out without a word: its player was erased, or it is older than what is kept.

const NOTES = {
  visit(s, n, at) { s._see({ ...n, id: id(n.id) }, at); },

  game(s, n, at) {
    const visit = s._whose(n, at);
    s.run('INSERT INTO games (id, server, code, kind, track, version, name, places, contact, listed, mods, visit, started) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING',
      id(n.id), s.id, text(n.code, 20), text(n.kind, 20), text(n.track, 64), whole(n.version), text(n.name, 80), whole(n.places), flag(n.contact), flag(n.listed), JSON.stringify((Array.isArray(n.mods) ? n.mods : []).slice(0, 20).map((m) => text(m, 40))), visit, at);
    s._robotGame(n.id);
  },
  size(s, n) { s.run('UPDATE games SET most = max(most, ?) WHERE id = ?', whole(n.drivers), id(n.game)); },
  gameover(s, n, at) {
    const why = text(n.why, 80);
    s.run(`UPDATE games SET ended = max(started, ?), why = ? WHERE id = ? AND (ended IS NULL OR why IN ${GUESSED})`, at, why, id(n.game));
    s.run('UPDATE drives SET ended = max(started, ?), why = ? WHERE game = ? AND ended IS NULL', at, why, n.game);
  },

  /** began: when the page says it was, for a drive the server did not see from its beginning. */
  drive(s, n, at) {
    const began = n.began === undefined ? at : Math.min(at, s._time(n.began));
    if (s._until(`v:${text(n.visit, 64)}`) >= began) return;   // all of that was erased, and its sums must not come back with what was driven since
    const visit = id(n.visit), name = text(n.name, 40), game = orNull(n.game), g = game && s.get('SELECT kind, track, version, name FROM games WHERE id = ?', game);
    const seen = s._see({ id: visit, name }, at);
    if (!seen) return;
    // The same drive once more: its page is back.
    s.run(`INSERT INTO drives (id, server, game, visit, name, car, kit, kind, track, version, trackname, page, robot, started, last) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET name = CASE excluded.name WHEN '' THEN name ELSE excluded.name END, last = max(last, excluded.last), ended = CASE WHEN why IN ${GUESSED} THEN NULL ELSE ended END, why = CASE WHEN why IN ${GUESSED} THEN '' ELSE why END`,
    id(n.id), s.id, game, visit, name, text(n.car, 40), text(n.kit, 200), text(n.kind, 20) || g?.kind || '', text(n.track, 64) || g?.track || '', whole(n.version) || g?.version || 0, text(n.trackName, 80) || g?.name || '', flag(n.page), seen.robot, Math.max(began, at - BELIEVED), at);
    if (game) s._robotGame(game);
  },
  driveover(s, n, at) {
    const d = s.get(`UPDATE drives SET ended = max(started, ?), last = max(last, ?), why = ? WHERE id = ? AND (ended IS NULL OR why IN ${GUESSED}) RETURNING visit`, at, at, text(n.why, 80), id(n.drive));
    if (d) s._seen(d.visit, at);
  },
  /** n: the number of the piece the page told it in. One that is here already adds nothing but its sums, which are for the whole drive. */
  tally(s, n, at) {
    const t = n.totals || {}, d = s.get('SELECT visit, points, why, page, started, told FROM drives WHERE id = ?', id(n.drive));
    if (!d) return;
    // What only the page saw cannot have taken longer than the drive has been known, give or take a minute. In that time a truck
    // gets only so far, and keys can be pressed only so often.
    const long = d.page ? (Math.max(0, at - d.started) + MINUTE) / 1000 : 1e7, far = d.page ? long * FASTEST : 1e8, often = d.page ? 5 * long : 1e9;
    s.run('UPDATE drives SET last = max(last, ?), seconds = max(seconds, ?), moving = max(moving, ?), metres = max(metres, ?), top = max(top, ?), recoveries = max(recoveries, ?), over = max(over, ?), edges = max(edges, ?), starts = max(starts, ?) WHERE id = ?',
      at, number(t.seconds, 0, long, 0), number(t.moving, 0, long, 0), number(t.metres, 0, far, 0), number(t.top, 0, 1e4, 0), whole(t.recoveries, often), whole(t.over, often), whole(t.edges, often), whole(t.starts, often), n.drive);
    if (d.why === SILENT_WHY) s.run("UPDATE drives SET ended = NULL, why = '' WHERE id = ?", n.drive);
    s._seen(d.visit, at);
    if (n.n !== undefined) { if (whole(n.n, Number.MAX_SAFE_INTEGER) <= d.told) return; s.run('UPDATE drives SET told = ? WHERE id = ?', whole(n.n, Number.MAX_SAFE_INTEGER), n.drive); }
    // Nor is there more to tell of it than a Tally tells (tally.js): two points a second, and after the first few events one every five seconds. The same goes for timed runs.
    const some = (list, table, most) => (Array.isArray(list) ? list.slice(0, d.page ? Math.max(0, Math.floor(Math.min(MOST_EVENTS, BURST + long * REFILL)) - s.get(`SELECT count(*) AS n FROM ${table} WHERE drive = ?`, n.drive).n) : most) : []);
    if (n.route?.length) s._route(n.drive, d.points, n.route, d.page ? Math.min(MOST_POINTS, Math.floor(2 * long)) : MOST_POINTS);
    for (const e of some(n.events, 'events', 500)) if (e && typeof e === 'object') NOTES.event(s, { type: e.type, data: e.data, drive: n.drive }, s._time(e.at ?? at));
    for (const r of some(n.runs, 'runs', 100)) if (r && typeof r === 'object') NOTES.run(s, { ...r, drive: n.drive }, s._time(r.at ?? at));
  },
  run(s, n, at) {
    s.run('INSERT INTO runs (at, drive, kind, track, version, robot, zone, lane, outcome, time, recoveries, roll, pitch, best) SELECT ?, id, kind, track, version, robot, ?, ?, ?, ?, ?, ?, ?, ? FROM drives WHERE id = ?',
      at, whole(n.zone), text(n.lane, 60), text(n.outcome, 30), number(n.time, 0, 1e7, 0), whole(n.recoveries), number(n.roll, -360, 360, 0), number(n.pitch, -360, 360, 0), flag(n.best), id(n.drive));
  },
  /** once: the visit has this very event only once, however often it is told. */
  event(s, n, at) {
    const drive = orNull(n.drive), d = drive && s.get('SELECT game, visit, robot FROM drives WHERE id = ?', drive);
    if (drive && !d) return;
    const visit = d ? d.visit : s._whose(n, at), game = orNull(n.game) || d?.game || null;
    if (!visit && (n.visit || n.account || n.guest)) return;   // of somebody who was erased, or is not to be recognised any more
    if (n.once && s.get('SELECT 1 FROM events WHERE visit = ? AND type = ? AND data = ? LIMIT 1', visit, id(n.type), json(n.data))) return;
    if (d && n.visit) s._seen(visit, at);
    const robot = d?.robot ?? (visit ? s.get('SELECT robot FROM visits WHERE id = ?', visit)?.robot : game && s.get('SELECT robot FROM games WHERE id = ?', game)?.robot) ?? 0;
    s.run('INSERT INTO events (at, type, visit, game, drive, robot, data) VALUES (?, ?, ?, ?, ?, ?, ?)', at, id(n.type), visit, game, drive, robot, json(n.data));
  },

  /** whole: it takes the place of what was noted for the same minute before it was over. */
  sample(s, n, at) {
    const minute = Math.floor(at / MINUTE) * MINUTE, had = s.get('SELECT data FROM samples WHERE step = ? AND at = ? AND server = ?', MINUTE, minute, s.id);
    let data = tidySample(n.data || {});
    if (had && !n.whole) data = new Merged().add(JSON.parse(had.data)).add(data).data;   // the clock of a minute may tick twice in one
    s.run('INSERT INTO samples (step, at, server, n, data) VALUES (?, ?, ?, 1, ?) ON CONFLICT (step, at, server) DO UPDATE SET data = excluded.data', MINUTE, minute, s.id, JSON.stringify(data));
  },

  moved(s, n, at) {
    const from = id(n.from), to = s._account(id(n.to), at);
    if (from === to) return;
    if (!to) { s._erase(`a:${from}`, at, ALWAYS); return; }   // it went to an account that has been deleted since
    s._gone(`a:${from}`, to);
    s.run('UPDATE visits SET account = ? WHERE player = ?', to, `a:${from}`);
  },
  unlink(s, n) {
    const guest = id(n.guest);
    s._gone(`g:${guest}`, '');
    s.run("UPDATE visits SET guest = '', account = CASE via WHEN 1 THEN '' ELSE account END, via = 0 WHERE guest = ?", guest); s.wipe = true;
  },
  /** Somebody deleted their account: whatever still names it comes too late. */
  erase(s, n, at) { s._erase(id(n.player), at, ALWAYS); },
};

export class ActivityStore extends DataFile {
  /** file: where, or ':memory:'. days: how long activity is kept. most: bytes it may take up. */
  constructor(file, { now = () => Date.now(), days = 90, most = 1e9 } = {}) {
    super(file, VERSIONS, 1000);
    Object.assign(this, { file, now, days, most, id: '', server: null });
  }

  // --- the server that writes, and its signs of life

  /** This server is here now. Beginning again (a new thread) goes on where it was. */
  begin({ id: name, slot = '', version = '' }) { this.id = id(name); this.server = { slot: text(slot, 20), version: text(version, 60) }; this.beat(); }
  beat() { if (this.id) this.all(() => this._alive()); }

  /** It ends, and with it all that is still open. What a page drives alone is the page's: it goes on, and tells the next server. */
  end() {
    if (this.id) this.all(() => { const at = this._time(this.now()); this._alive(); this._endAll(this.id, at, 'server closed', '?'); this.run('UPDATE servers SET ended = ? WHERE id = ?', at, this.id); });
    this._wipe();
  }

  /** Returns false when batch n has been written before. */
  _alive(n = 0) {
    const at = this._time(this.now()), s = this.get('SELECT ended, batch FROM servers WHERE id = ?', this.id);
    if (!s) { this.run('INSERT INTO servers (id, slot, version, started, beat, batch) VALUES (?, ?, ?, ?, ?, ?)', this.id, this.server.slot, this.server.version, at, at, n); return true; }
    if (s.ended !== null) for (const t of ['games', 'drives']) this.run(`UPDATE ${t} SET ended = NULL, why = '' WHERE server = ? AND why = '${LOST_WHY}'`, this.id);   // the other server gave it up too soon
    this.run('UPDATE servers SET beat = ?, ended = NULL, batch = max(batch, ?) WHERE id = ?', at, n, this.id);
    return !n || n > s.batch;
  }

  _endAll(server, at, why, lastOfDrive) {
    this.run('UPDATE games SET ended = max(started, ?), why = ? WHERE server = ? AND ended IS NULL', at, why, server);
    this.run(`UPDATE drives SET ended = max(started, ${lastOfDrive}), why = ? WHERE server = ? AND ended IS NULL AND page = 0`, ...(lastOfDrive === '?' ? [at] : []), why, server);
  }

  // --- writing

  /**
   * Write a list of notes, all at once. n: the batch's number (1, 2, 3 ...), by which one that comes a second time is known.
   * Returns { written, bad, why }: a note that makes no sense is left out and counted. Throws when the file cannot be
   * written; then nothing was, and the batch is to be tried again.
   */
  write(batch, n = 0) {
    return this.all(() => {
      let bad = 0, why = '';
      if (this.id && !this._alive(n)) return { written: 0, bad, why };
      for (const note of batch) {
        this.run('SAVEPOINT note');
        try {
          if (!note || !Object.hasOwn(NOTES, note.do)) throw new Error(`There is no note "${text(note?.do, 40)}".`);
          NOTES[note.do](this, note, this._time(note.at));
        } catch (e) {
          if (troubled(e) || !this.db.isTransaction) throw e;
          this.run('ROLLBACK TO note'); bad++; why ||= `${text(note?.do, 40) || 'a note'}: ${e.message}`;
        }
        this.run('RELEASE note');
      }
      return { written: batch.length - bad, bad, why };
    });
  }

  _time(at) { const now = Math.round(this.now()), t = number(at, 0, 1e14); return t === null || t > now + HOUR ? now : Math.round(t); }

  /** The account that this one is by now, or '' when what is noted of it at that time is not to be kept: it was deleted, or erased since. */
  _account(name, at) {
    const g = name && this.get('SELECT now, until FROM gone WHERE id = ?', `a:${name}`);
    if (!g) return name;
    if (g.until === ALWAYS) return g.now && this._account(g.now, at);
    return g.until >= at ? '' : name;
  }
  _until(name) { return this.get('SELECT until FROM gone WHERE id = ?', name)?.until ?? -1; }
  _gone(name, now, until = ALWAYS) {
    this.run('INSERT INTO gone (id, now, until, at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET now = excluded.now, until = max(until, excluded.until), at = excluded.at', name, now, until, this._time(this.now()));
    if (name.startsWith('a:') && until === ALWAYS) this.run('UPDATE gone SET now = ? WHERE now = ?', now, name.slice(2));
  }

  _seen(visit, at) { this.run('UPDATE visits SET last = ? WHERE id = ? AND last < ?', at, visit, at); }

  /** A visit, or something new about one. What is empty or missing leaves what was there. Returns { robot }, or null for one that was erased. */
  _see(n, at) {
    const given = text(n.account, 64), account = this._account(given, at), cookie = text(n.guest, 64), until = cookie ? this._until(`g:${cookie}`) : -1;
    if ((given && !account) || this._until(`v:${n.id}`) >= at || (until >= at && until < ALWAYS)) return null;
    const guest = until === ALWAYS ? '' : cookie, had = this.get('SELECT account, via, robot FROM visits WHERE id = ?', n.id);
    if (account && had?.account && !had.via && had.account !== account) this._part(n.id, at);
    const v = this.get(`INSERT INTO visits (id, account, guest, name, device, browser, graphics, fps, delay, loaded, robot, first, last, bare) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET account = CASE excluded.account WHEN '' THEN account ELSE excluded.account END, via = CASE excluded.account WHEN '' THEN via ELSE 0 END, guest = CASE excluded.guest WHEN '' THEN guest ELSE excluded.guest END,
      name = CASE excluded.name WHEN '' THEN name ELSE excluded.name END, device = CASE excluded.device WHEN '' THEN device ELSE excluded.device END, browser = CASE excluded.browser WHEN '' THEN browser ELSE excluded.browser END,
      graphics = CASE excluded.graphics WHEN '' THEN graphics ELSE excluded.graphics END, fps = coalesce(excluded.fps, fps), delay = coalesce(excluded.delay, delay), loaded = coalesce(excluded.loaded, loaded),
      robot = max(robot, excluded.robot), first = min(first, excluded.first), last = max(last, excluded.last) RETURNING account, guest, robot`,
    n.id, account, guest, text(n.name, 40), text(n.device, 60), text(n.browser, 60), text(n.graphics, 40), number(n.fps, 0, 1000), number(n.delay, 0, 1e6), number(n.loaded, 0, 1e7), flag(n.robot), at, at, flag(n.bare));
    // Whoever comes back with the same cookie is the same player, signed in or not.
    if (v.guest && (account || guest)) {
      if (v.account) this.run("UPDATE visits SET account = ?, via = 1 WHERE guest = ? AND account = ''", v.account, v.guest);
      else { const known = this._known(v.guest); if (known) this.run('UPDATE visits SET account = ?, via = 1 WHERE id = ?', known, n.id); }
    }
    if (had && v.robot > had.robot) {
      for (const t of ['drives', 'events']) this.run(`UPDATE ${t} SET robot = 1 WHERE visit = ?`, n.id);
      this.run('UPDATE runs SET robot = 1 WHERE drive IN (SELECT id FROM drives WHERE visit = ?)', n.id);
      for (const { game } of this.list('SELECT game FROM drives WHERE visit = ? AND game IS NOT NULL UNION SELECT id FROM games WHERE visit = ?', n.id, n.id)) this._robotGame(game);
    }
    return v;
  }

  /** The account of a guest: the last one that was signed in to with that cookie, or ''. */
  _known(guest) { return this.get("SELECT account FROM visits WHERE guest = ? AND account <> '' ORDER BY via, last DESC LIMIT 1", guest)?.account ?? ''; }

  /** Somebody else signed in in this tab. What was done there so far stays with who did it, as a visit of its own. */
  _part(visit, at) {
    const before = newId();
    this.run('INSERT INTO visits (id, account, guest, name, device, browser, graphics, fps, delay, loaded, robot, first, last) SELECT ?, account, guest, name, device, browser, graphics, fps, delay, loaded, robot, first, last FROM visits WHERE id = ?', before, visit);
    for (const t of ['drives', 'events', 'games']) this.run(`UPDATE ${t} SET visit = ? WHERE visit = ?`, before, visit);
    this.run("UPDATE visits SET account = '', guest = '', name = '', fps = NULL, delay = NULL, loaded = NULL, first = ?, last = ? WHERE id = ?", at, at, visit);
  }

  /** The visit behind { visit, account, guest }, or null. Without a tab, a visit that stands in for one is found or made. */
  _whose({ visit, account, guest }, at) {
    if (text(visit, 64)) return this._see({ id: id(visit), account, guest }, at) && id(visit);
    const a = text(account, 64), g = text(guest, 64);
    if (!a && (!g || this._until(`g:${g}`) === ALWAYS)) return null;
    // One for the account, and one for what is known by the cookie alone, for that may be taken back.
    const known = a ? '' : this._known(g), bare = 'SELECT id FROM visits WHERE bare = 1 AND player = ? AND via = ?';
    const of = a ? this.get(bare, `a:${this._account(a, at)}`, 0) : this.get(`${bare} AND guest = ?`, known ? `a:${known}` : `g:${g}`, known ? 1 : 0, g);
    const name = of?.id || newId();
    return this._see({ id: name, account: a, guest: g, bare: true }, at) && name;
  }

  /** A game in which only robots drove is a robots' game. So is one that a robot made and nobody has driven in. */
  _robotGame(game) { this.run('UPDATE games SET robot = CASE WHEN EXISTS (SELECT 1 FROM drives WHERE game = games.id) THEN NOT EXISTS (SELECT 1 FROM drives WHERE game = games.id AND robot = 0) ELSE coalesce((SELECT robot FROM visits WHERE id = games.visit), 0) END WHERE id = ?', game); }

  /** The next points of a drive's route, of which it may have `most`. They go into pieces, so that a long drive is not written anew each time. */
  _route(drive, had, route, most) {
    if (route.length % 4 || route.length > 40000) throw new Error('A route does not come in fours, or is too long.');
    const list = Int16Array.from(route, (x) => { if (!Number.isFinite(x)) throw new Error('A route has something in it that is not a number.'); return Math.max(-32768, Math.min(32767, Math.round(x))); }).subarray(0, 4 * Math.max(0, most - had));
    if (!list.length) return;
    const bytes = new Uint8Array(list.buffer, 0, list.byteLength), last = this.get('SELECT id, part, points FROM routes WHERE drive = ? ORDER BY part DESC LIMIT 1', drive);
    let part = last ? last.part : -1, from = 0;
    if (last && last.points.length < PART) { from = Math.min(PART - last.points.length, bytes.length); this.run('UPDATE routes SET points = ? WHERE id = ?', Buffer.concat([last.points, bytes.subarray(0, from)]), last.id); }
    for (; from < bytes.length; from += PART) this.run('INSERT INTO routes (drive, part, points) VALUES (?, ?, ?)', drive, ++part, bytes.subarray(from, from + PART));
    this.run('UPDATE drives SET points = points + ? WHERE id = ?', list.length / 4, drive);
  }

  // --- taking away

  /**
   * All that a player ('a:...', 'g:...' or 'v:...') left here, for good. It is overwritten in the file, not only given up; but
   * where SQLite moved rows about, a copy of a fingerprint may stay in an unused corner until that is used again.
   * The fingerprints themselves are remembered for a week (gone), so that late notes are known for what they are.
   * The games stay, without who made them. Returns { player, visits, drives }; player is who they turned out to be, as in ask('player').
   */
  erase(player) { const r = this.all(() => { const at = this._time(this.now()); return this._erase(text(player, 80), at, at); }); this._wipe(); return r; }

  /** until: up to when what is noted of an account comes too late: ALWAYS when it was deleted. One that lives on may be here again, as a tab or a cookie may; what it does from now on is new. */
  _erase(name, at, until) {
    const player = playerNow(this, name), visits = this.list('SELECT id, guest FROM visits WHERE player = ?', player); let drives = 0;
    this._gone(player, '', player.startsWith('a:') ? until : at);
    for (const { id: visit, guest } of visits) {
      this._gone(`v:${visit}`, '', at); if (guest) this._gone(`g:${guest}`, '', at);
      for (const d of this.list('SELECT id FROM drives WHERE visit = ?', visit)) { this._drop(d.id); drives++; }
      this.run('DELETE FROM events WHERE visit = ?', visit);
      this.run('UPDATE games SET visit = NULL WHERE visit = ?', visit);
      this.run('DELETE FROM visits WHERE id = ?', visit);
    }
    this.wipe = true;
    return { player, visits: visits.length, drives };
  }
  _drop(drive) { for (const t of ['routes', 'runs', 'events']) this.run(`DELETE FROM ${t} WHERE drive = ?`, drive); this.run('DELETE FROM drives WHERE id = ?', drive); }

  /** Bytes in use. Pages given up are used again, though the file itself does not get smaller. */
  get size() { return (this.get('PRAGMA page_count').page_count - this.get('PRAGMA freelist_count').freelist_count) * this.get('PRAGMA page_size').page_size; }

  /** Close what was left open, sum the minutes up, and throw away what is too old or too much. Call every few minutes. */
  tidy() { for (const _ of this.slices()) { /* each is done when it is here */ } }

  /** tidy() in slices, so that others get their turn at the file, and at this thread, in between. */
  * slices() {
    const now = this._time(this.now());
    this.all(() => {
      // Lost is a server that has been silent for long, or since whose last sign of life another one has begun in its slot, where there is room for one only.
      for (const s of this.list("SELECT id, beat FROM servers s WHERE ended IS NULL AND id <> ? AND (beat < ? OR (slot <> '' AND EXISTS (SELECT 1 FROM servers WHERE slot = s.slot AND started > s.beat)))", this.id, now - LOST)) { this._endAll(s.id, s.beat, LOST_WHY, 'last'); this.run('UPDATE servers SET ended = beat WHERE id = ?', s.id); this.wipe = true; }
      this.run('UPDATE drives SET ended = last, why = ? WHERE page = 1 AND ended IS NULL AND last < ?', SILENT_WHY, now - SILENT);
      this.run('DELETE FROM gone WHERE at < ?', now - GONE_KEPT);
      this.run('DELETE FROM servers WHERE ended < ?', now - HOURS_KEPT);
    });
    this._wipe();
    yield;
    // An hour that is over is summed up; again only when more of its minutes have come in since.
    const hours = this.list('SELECT server, at / 3600000 * 3600000 AS hour, count(*) AS n FROM samples WHERE step = 60000 AND at < ? GROUP BY 1, 2', Math.floor(now / HOUR) * HOUR);
    for (const h of hours) {
      if ((this.get('SELECT n FROM samples WHERE step = ? AND at = ? AND server = ?', HOUR, h.hour, h.server)?.n ?? 0) >= h.n) continue;
      const m = new Merged();
      for (const r of this.list('SELECT data FROM samples WHERE step = ? AND at >= ? AND at < ? AND server = ?', MINUTE, h.hour, h.hour + HOUR, h.server)) m.add(JSON.parse(r.data));
      this.run('INSERT INTO samples (step, at, server, n, data) VALUES (?, ?, ?, ?, ?) ON CONFLICT (step, at, server) DO UPDATE SET n = excluded.n, data = excluded.data WHERE excluded.n > n', HOUR, h.hour, h.server, m.n, JSON.stringify(m.hour));
      yield;
    }
    yield* this._samples(MINUTE, now - MINUTES_KEPT); yield* this._samples(HOUR, now - HOURS_KEPT);
    yield* this._older(now - this.days * DAY);
    // Too much: the oldest first, minutes as well, which are summed up by now. Each step goes a twentieth of the way to an hour
    // ago; what is younger stays in any case, for it is still being written.
    if (this.size <= this.most) return;
    for (let left = this.days * DAY - HOUR; left > MINUTE && this.size > this.most * 0.95; left *= 0.95) { yield* this._older(now - HOUR - left); yield* this._samples(MINUTE, now - HOUR - left); }
  }

  /** Measurements go by whole hours, or an hour would be summed up again from what is left of it. */
  * _samples(step, cut) { while (this.run('DELETE FROM samples WHERE id IN (SELECT id FROM samples WHERE step = ? AND at < ? LIMIT 500)', step, Math.floor(cut / HOUR) * HOUR).changes) yield; }

  /** Activity from before `cut` goes: whole drives with all that belongs to them, then games and visits nobody is left in. */
  * _older(cut) {
    while (this.run('DELETE FROM events WHERE id IN (SELECT id FROM events WHERE at < ? ORDER BY at LIMIT 1000)', cut).changes) yield;
    for (;;) {
      const old = this.list('SELECT id FROM drives WHERE started < ? AND last < ? LIMIT 50', cut, cut);
      if (!old.length) break;
      this.all(() => { for (const d of old) this._drop(d.id); });
      yield;
    }
    while (this.run('DELETE FROM games WHERE id IN (SELECT id FROM games g WHERE started < ? AND ended < ? AND NOT EXISTS (SELECT 1 FROM drives WHERE game = g.id) AND NOT EXISTS (SELECT 1 FROM events WHERE game = g.id) LIMIT 500)', cut, cut).changes) yield;
    while (this.run('DELETE FROM visits WHERE id IN (SELECT id FROM visits v WHERE last < ? AND NOT EXISTS (SELECT 1 FROM drives WHERE visit = v.id) AND NOT EXISTS (SELECT 1 FROM events WHERE visit = v.id) AND NOT EXISTS (SELECT 1 FROM games WHERE visit = v.id) LIMIT 500)', cut).changes) yield;
  }

  // --- asking

  /** One of the QUESTIONS below. Throws an Error that can be shown as it is when it is asked wrongly. */
  ask(name, params = {}) {
    if (!Object.hasOwn(QUESTIONS, name)) no(`The record cannot be asked for "${text(name, 40)}". It can be asked for ${Object.keys(QUESTIONS).join(', ')}.`);
    return QUESTIONS[name](this, params && typeof params === 'object' ? params : {});
  }
  _drives(where, ...a) { return this.list(`SELECT ${DRIVE} WHERE ${where}`, ...a).map(driveOf); }
  _runs(where, ...a) { return this.list(`SELECT ${RUN} WHERE ${where}`, ...a).map((r) => ({ ...r, best: !!r.best })); }
  _events(where, ...a) { return this.list(`SELECT ${EVENT} WHERE ${where}`, ...a).map(eventOf); }
  /** The latest events of some types. Each type is looked up by itself, or SQLite would sort all there ever were of them. */
  _latest(types, where, args, limit) {
    const each = types.map(() => `SELECT id FROM (SELECT e.id FROM events e WHERE e.type = ? AND ${where} ORDER BY e.at DESC, e.id DESC LIMIT ?)`).join(' UNION ALL ');
    return this._events(`e.id IN (${each}) ORDER BY e.at DESC, e.id DESC LIMIT ?`, ...types.flatMap((type) => [type, ...args, limit]), limit);
  }
}

// --- the questions. Every answer has a limit. Times are ms; robots are left out unless `robots` is set.

const DRIVE = `d.id, d.server, coalesce(d.game, '') AS game, d.visit, coalesce(v.player, '') AS player, d.name, d.car, d.kit, d.kind, d.track, d.version, d.trackname AS trackName, d.page, d.robot, d.started, d.last, d.ended, d.why,
  d.seconds, d.moving, d.metres, d.top, d.recoveries, d.over, d.edges, d.starts, d.points FROM drives d LEFT JOIN visits v ON v.id = d.visit`;
const RUN = `r.id, r.at, r.drive, coalesce(d.game, '') AS game, coalesce(v.player, '') AS player, d.name, d.car, d.kit, r.kind, r.track, r.version, d.trackname AS trackName, r.zone, r.lane, r.outcome, r.time, r.recoveries, r.roll, r.pitch, r.best
  FROM runs r JOIN drives d ON d.id = r.drive LEFT JOIN visits v ON v.id = d.visit`;
const EVENT = `e.id, e.at, e.type, coalesce(v.player, '') AS player, coalesce(nullif(d.name, ''), v.name, '') AS name, coalesce(e.visit, '') AS visit, coalesce(e.game, '') AS game, coalesce(e.drive, '') AS drive, e.data
  FROM events e LEFT JOIN visits v ON v.id = e.visit LEFT JOIN drives d ON d.id = e.drive`;
// What robots drove counts for a game when it is a robots' game, or when robots are asked for. mixed: robots drove in it beside
// players. They took places too, so they are among the `most` there were at once, whether they are asked for or not.
const GAME = (all) => {
  const of = `FROM drives WHERE game = g.id${all ? '' : ' AND robot <= g.robot'}`;
  return `g.id, g.server, g.code, g.kind, g.track, g.version, g.name, g.places, g.contact, g.listed, g.mods, coalesce(v.player, '') AS player, coalesce(v.name, '') AS maker, g.robot, g.most, g.started, g.ended, g.why,
  EXISTS (SELECT 1 FROM drives WHERE game = g.id AND robot > g.robot) AS mixed,
  (SELECT count(*) ${of}) AS drives, (SELECT coalesce(sum(seconds), 0) ${of}) AS seconds, (SELECT coalesce(sum(metres), 0) ${of}) AS metres
  FROM games g LEFT JOIN visits v ON v.id = g.visit`;
};
const SUMS = 'count(*) AS drives, coalesce(sum(d.game IS NOT NULL), 0) AS online, coalesce(sum(d.game IS NULL), 0) AS alone, coalesce(sum(d.seconds), 0) AS seconds, coalesce(sum(d.metres), 0) AS metres, coalesce(sum(d.recoveries), 0) AS recoveries, coalesce(sum(d.over), 0) AS over';
const driveOf = (d) => ({ ...d, page: !!d.page, robot: !!d.robot });
const eventOf = (e) => ({ ...e, data: JSON.parse(e.data) });
const gameOf = (g) => ({ ...g, contact: !!g.contact, listed: !!g.listed, robot: !!g.robot, mixed: !!g.mixed, mods: JSON.parse(g.mods) });

/** A whole number out of a question; it may come as text, straight from an address. */
function int(p, name, otherwise, lo, hi) {
  if (p[name] === undefined || p[name] === null || p[name] === '') return otherwise;
  const n = Number(p[name]);
  if (!Number.isFinite(n)) no(`"${name}" has to be a number.`);
  return Math.min(hi, Math.max(lo, Math.round(n)));
}
/** from (it counts) and to (it does not). Without `from`: the time before `to`, or all there is when `before` is 0. */
function span(s, p, before = 7 * DAY) {
  const to = int(p, 'to', s._time(s.now()) + 1, 0, 1e14), from = int(p, 'from', before ? Math.max(0, to - before) : 0, 0, 1e14);
  if (from >= to) no('The time asked for ends before it begins. Set "from" to an earlier time than "to".');
  return { from, to };
}
const withRobots = (p) => p.robots === true || p.robots === '1' || p.robots === 'true', robots = (p, col) => (withRobots(p) ? '' : ` AND ${col} = 0`);
/** A filter that is text, or ''. What is given and says nothing must not pass for no filter, or the answer would be everybody's. */
function word(p, name, most) {
  const w = text(p[name], most).trim();
  if (!w && p[name] !== undefined && p[name] !== null && p[name] !== '') no(`"${name}" does not say anything. Leave it out to see everything.`);
  return w;
}
const LIKE = "LIKE ? ESCAPE '\\'", like = (q) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;
/** 'lab:steps' as { kind, id }. The id may be empty, as it is for the open world ('world:'). */
function trackOf(p) {
  const t = text(p.track, 90), i = t.indexOf(':');
  if (i < 1) no('Name the track with its kind, for example lab:steps or world:');
  return { kind: t.slice(0, i), id: t.slice(i + 1) };
}
/** Where the next page of a list begins: the time and the id of the last row of the one before. A time alone will do. */
function cursor(p, col, id) {
  const b = text(p.before, 100);
  if (!b) return ['', []];
  const [, at, , last] = /^(\d{1,14})(\.(.+))?$/.exec(b) || no('"before" has to be the "next" of the page before, or a time.');
  return last === undefined ? [` AND ${col} < ?`, [Number(at)]] : [` AND (${col}, ${id}) < (?, ?)`, [Number(at), id === 'e.id' ? Number(last) : last]];
}
const page = (rows, limit, next) => { const more = rows.length > limit; if (more) rows.length = limit; return { rows, more, next: more ? String(next(rows.at(-1))) : '' }; };
/** Who goes by this name now: a visit may have turned out to be a guest's or an account's since, and a guest's account may have become another. */
function playerNow(s, name) {
  const player = text(name, 80), known = player.startsWith('v:') ? s.get('SELECT player FROM visits WHERE id = ?', player.slice(2)) : player.startsWith('g:') ? s.get('SELECT player FROM visits WHERE guest = ? ORDER BY last DESC LIMIT 1', player.slice(2) || '-') : null;
  return known?.player || (player.startsWith('a:') && `a:${s._account(player.slice(2), ALWAYS) || player.slice(2)}`) || player;
}
/** How a list of numbers is spread, or null when there are none. */
function spread(list) {
  const v = list.filter((x) => x !== null).sort((a, b) => a - b), at = (q) => v[Math.ceil(q * v.length) - 1];
  return v.length ? { n: v.length, low: at(0.1), mid: middle(v), high: at(0.9) } : null;
}
/** (time) => how many ms the clocks of a time zone are ahead of UTC then. */
function clocks(zone) {
  let f; try { f = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }); } catch { no('"zone" has to be the name of a time zone, for example Europe/Warsaw. Leave it out for UTC.'); }
  return (t) => { const [, sign, h, m] = /GMT([+-])(\d\d):(\d\d)/.exec(f.format(t)) || []; return sign ? (sign === '-' ? -1 : 1) * (h * HOUR + m * MINUTE) : 0; };
}
/** When each hour or day of a time zone begins, from the one that `from` is in up to `to`. Days are not all of the same length, and where the clocks change at midnight a day may begin at one. */
function beginnings(zone, step, from, to) {
  const ahead = clocks(zone), out = [], here = ahead(from); let wall = Math.floor((from + here) / step) * step, at = wall - here;
  if (step === HOUR) { for (; at < to; at += HOUR) out.push(at); return out; }
  for (at = from; ; wall += DAY) {
    const as = wall - ahead(at), then = wall - ahead(as); at = ahead(then) === ahead(as) ? then : as;
    if (at >= to) return out;
    out.push(at);
  }
}
const middle = (v) => (v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : null);
/**
 * Of a route, every so many points, so that about `most` are left. The time between them adds up. Where the truck was put (speed -1) a line begins,
 * so those points stay; and if there are too many even of them, the next one that stays takes over the -1: a line may lose its beginning, but none is drawn to where nobody drove.
 */
function thin(list, most) {
  const n = list.length / 4, out = []; let puts = 0, cut = false;
  if (n <= most) return Array.from(list);
  for (let i = 0; i < n; i++) if (list[4 * i + 3] < 0) puts++;
  const all = 2 * puts <= most, every = Math.ceil(n / (all ? most - puts : most));
  for (let i = 0, wait = 0; i < n; i++) {
    const speed = list[4 * i + 3]; wait += list[4 * i];
    if (i % every && i !== n - 1 && !(all && speed < 0)) { cut ||= speed < 0; continue; }
    out.push(wait, list[4 * i + 1], list[4 * i + 2], cut ? -1 : speed); wait = 0; cut = false;
  }
  return out;
}
/**
 * Where the truck stood for STOOD seconds or more, as [x, z, seconds] in metres, the longest first. There is no point while it stands, so it stood where it
 * was before a long gap, or at the end, by the seconds of the whole drive. How long it waited where it was put does not count: it was not stuck there.
 */
function stood(list, seconds) {
  const n = list.length / 4, out = []; let sum = 0, wait = 0, at = 0;
  const add = (tenths) => { const s = tenths / 10; if (s >= STOOD && list[4 * at + 3] >= 0) out.push([list[4 * at + 1] / 10, list[4 * at + 2] / 10, Math.round(s)]); };
  for (let i = 1; i < n; i++) {
    sum += list[4 * i]; wait += list[4 * i];
    if (list[4 * i] === 32767 && list[4 * i + 3] === 0) continue;   // it went on standing for longer than one point can say
    add(wait - 20); wait = 0; at = i;                                // two seconds is what there always is between two points
  }
  if (n) add(seconds * 10 - list[0] - sum + wait);
  return out.sort((a, b) => b[2] - a[2]).slice(0, 100);
}

const QUESTIONS = {
  now(s, p) {
    const at = s._time(s.now()), alive = at - LOST, no0 = robots(p, 'd.robot');
    const servers = s.list('SELECT id, slot, version, started, beat FROM servers WHERE ended IS NULL AND beat >= ? ORDER BY started LIMIT 20', alive).map((x) => {
      const m = s.get('SELECT at, data FROM samples WHERE step = ? AND at >= ? AND server = ? ORDER BY at DESC LIMIT 1', MINUTE, at - 10 * MINUTE, x.id);
      return { ...x, sample: m ? { at: m.at, ...JSON.parse(m.data) } : null };
    });
    const here = '(SELECT id FROM servers WHERE ended IS NULL AND beat >= ?)';
    const games = s.list(`SELECT ${GAME(withRobots(p))} WHERE g.ended IS NULL AND g.server IN ${here}${robots(p, 'g.robot')} ORDER BY g.started DESC LIMIT 200`, alive).map((g) => ({ ...gameOf(g), drivers: [] })), by = new Map(games.map((g) => [g.id, g]));
    for (const d of s._drives(`d.ended IS NULL AND d.game IS NOT NULL AND d.server IN ${here}${no0} ORDER BY d.started LIMIT 1000`, alive)) by.get(d.game)?.drivers.push(d);
    return {
      at, servers, games,
      solo: s._drives(`d.ended IS NULL AND d.game IS NULL AND d.last >= ?${no0} ORDER BY +d.started DESC LIMIT 200`, alive),   // whichever server they began on. The plus: from the open ones, not from all
      errors: s._latest(ERRORS, `e.at >= ?${robots(p, 'e.robot')}`, [at - 7 * DAY], 20),
    };
  },

  games(s, p) {
    const { from, to } = span(s, p, 0), limit = int(p, 'limit', 50, 1, 200), [after, at] = cursor(p, 'g.started', 'g.id'), who = playerNow(s, word(p, 'player', 80)), t = p.track ? trackOf(p) : null;
    const rows = s.list(`SELECT ${GAME(withRobots(p))} WHERE g.started >= ? AND g.started < ?${after}${robots(p, 'g.robot')}${t ? ' AND g.kind = ? AND g.track = ?' : ''}${who ? ` AND g.id IN (
      SELECT game FROM drives WHERE game IS NOT NULL AND visit IN (SELECT id FROM visits WHERE player = ?) UNION SELECT id FROM games WHERE visit IN (SELECT id FROM visits WHERE player = ?))` : ''} ORDER BY g.started DESC, g.id DESC LIMIT ?`,
    from, to, ...at, ...(t ? [t.kind, t.id] : []), ...(who ? [who, who] : []), limit + 1);
    return page(rows.map(gameOf), limit, (g) => `${g.started}.${g.id}`);
  },
  /** All of a game, what robots did in it too. null when there is no such game (any more). */
  game(s, p) {
    const g = s.get(`SELECT ${GAME(true)} WHERE g.id = ?`, text(p.id, 64));
    if (!g) return null;
    const events = s._events('e.game = ? ORDER BY e.at, e.id LIMIT 1001', g.id), more = events.length > 1000;
    return { game: gameOf(g), drives: s._drives('d.game = ? ORDER BY d.started LIMIT 500', g.id), runs: s._runs('d.game = ? ORDER BY r.at LIMIT 1000', g.id), events: events.slice(0, 1000), more };
  },

  /**
   * Whoever was seen last comes first, and that changes while somebody reads the list. since: the time its first page was asked for. The pages after it then bring
   * whoever was seen again since as well, for they have gone to the front, where nobody asks any more. Some of them were on a page before.
   */
  players(s, p) {
    const { from, to } = span(s, p, 0), limit = int(p, 'limit', 50, 1, 200), since = int(p, 'since', 0, 0, 1e14), [after, at] = cursor(p, 'max(last)', 'player'), q = text(p.q, 80).trim();
    const found = (having, args, most) => s.list(`SELECT player, sum(bare = 0) AS visits, max(last) AS last, min(robot) AS robot FROM visits WHERE last >= ? AND first < ?${robots(p, 'robot')}${q ? ` AND player IN (
      SELECT player FROM visits WHERE name ${LIKE} OR player ${LIKE} UNION SELECT v.player FROM drives d JOIN visits v ON v.id = d.visit WHERE d.name ${LIKE})` : ''} GROUP BY player HAVING 1${having} ORDER BY max(last) DESC, player DESC LIMIT ?`,
    from, to, ...(q ? [like(q), like(q), like(q)] : []), ...args, most);
    const out = page(found(after, at, limit + 1), limit, (r) => `${r.last}.${r.player}`);
    if (after && since) out.rows.push(...found(' AND max(last) >= ?', [since], 200).filter((r) => !out.rows.some((x) => x.player === r.player)));
    out.rows = out.rows.map((r) => ({
      player: r.player, name: s.get(`SELECT name FROM visits WHERE player = ? AND name <> ''${robots(p, 'robot')} ORDER BY last DESC LIMIT 1`, r.player)?.name ?? '', robot: !!r.robot, visits: r.visits,
      first: s.get(`SELECT min(first) AS at FROM visits WHERE player = ?${robots(p, 'robot')}`, r.player).at, last: r.last,
      ...s.get(`SELECT ${SUMS} FROM drives d WHERE d.visit IN (SELECT id FROM visits WHERE player = ?) AND d.started >= ? AND d.started < ?${robots(p, 'd.robot')}`, r.player, from, to),
      ...s.get(`SELECT count(*) AS runs, coalesce(sum(r.outcome = 'cleared'), 0) AS cleared FROM drives d JOIN runs r ON r.drive = d.id WHERE d.visit IN (SELECT id FROM visits WHERE player = ?) AND r.at >= ? AND r.at < ?${robots(p, 'd.robot')}`, r.player, from, to),
    }));
    return out;
  },
  /** All of a player, robot or not. null when nothing is known of them (any more). */
  player(s, p) {
    const player = playerNow(s, p.id), facts = s.get('SELECT min(first) AS first, max(last) AS last, min(robot) AS robot, sum(bare = 0) AS visits FROM visits WHERE player = ?', player);
    if (facts.first === null) return null;
    const theirs = 'IN (SELECT id FROM visits WHERE player = ?)';
    const names = s.list(`SELECT name, sum(n) AS drives, max(last) AS last FROM (SELECT name, count(*) AS n, max(last) AS last FROM drives WHERE visit ${theirs} GROUP BY name UNION ALL SELECT name, 0, max(last) FROM visits WHERE player = ? GROUP BY name) WHERE name <> '' GROUP BY name ORDER BY max(last) DESC LIMIT 50`, player, player);
    return {
      player, known: { a: 'account', g: 'guest', v: 'visit' }[player[0]], name: names[0]?.name ?? '', robot: !!facts.robot, first: facts.first, last: facts.last,
      totals: { visits: facts.visits, ...s.get(`SELECT ${SUMS} FROM drives d WHERE d.visit ${theirs}`, player), ...s.get(`SELECT count(*) AS runs, coalesce(sum(r.outcome = 'cleared'), 0) AS cleared FROM drives d JOIN runs r ON r.drive = d.id WHERE d.visit ${theirs}`, player) },
      names,
      visits: s.list('SELECT id, name, device, browser, graphics, fps, delay, loaded, first, last FROM visits WHERE player = ? AND bare = 0 ORDER BY last DESC LIMIT 50', player),
      drives: s._drives(`d.visit ${theirs} ORDER BY d.started DESC LIMIT 100`, player),
      runs: s._runs(`d.visit ${theirs} ORDER BY r.at DESC LIMIT 100`, player),
      events: s._events(`e.visit ${theirs} ORDER BY e.at DESC, e.id DESC LIMIT 200`, player),
    };
  },

  tracks(s, p) {
    const { from, to } = span(s, p), key = (r) => `${r.kind}:${r.id}`;
    const runs = new Map(s.list(`SELECT kind, track AS id, count(*) AS runs, sum(outcome = 'cleared') AS cleared FROM runs WHERE at >= ? AND at < ?${robots(p, 'robot')} GROUP BY kind, track`, from, to).map((r) => [key(r), r]));
    const rows = s.list(`SELECT d.kind, d.track AS id, d.trackname AS name, max(d.started) AS last, count(DISTINCT v.player) AS drivers, ${SUMS} FROM drives d LEFT JOIN visits v ON v.id = d.visit WHERE d.started >= ? AND d.started < ?${robots(p, 'd.robot')} GROUP BY d.kind, d.track ORDER BY count(*) DESC, d.kind, d.track LIMIT 500`, from, to), there = new Set(rows.map(key));
    // A drive may have begun before the time asked for, and its runs come within it.
    if (rows.length < 500) for (const [k, r] of runs) if (!there.has(k)) rows.push({ kind: r.kind, id: r.id, ...s.get(`SELECT trackname AS name, started AS last FROM drives WHERE kind = ? AND track = ?${robots(p, 'robot')} ORDER BY started DESC LIMIT 1`, r.kind, r.id), drivers: 0, ...s.get(`SELECT ${SUMS} FROM drives d WHERE 0`) });
    return { rows: rows.slice(0, 500).map((r) => ({ key: key(r), ...r, runs: runs.get(key(r))?.runs ?? 0, cleared: runs.get(key(r))?.cleared ?? 0 })) };
  },
  /** null when nobody ever drove there, as far as is known. */
  track(s, p) {
    const { from, to } = span(s, p), kind = text(p.kind, 20), track = text(p.id, 64), version = int(p, 'version', -1, 0, 1e9), of = version >= 0 ? ' AND d.version = ?' : '', args = version >= 0 ? [version] : [];   // 0 is a version too: the open world as it was made
    const last = s.get(`SELECT trackname AS name, version FROM drives WHERE kind = ? AND track = ?${robots(p, 'robot')} ORDER BY started DESC LIMIT 1`, kind, track);
    if (!last) return null;
    const lanes = new Map();
    for (const r of s.list(`SELECT zone, lane, outcome, time, recoveries FROM runs d WHERE kind = ? AND track = ? AND at >= ? AND at < ?${of}${robots(p, 'robot')} ORDER BY at DESC LIMIT 100000`, kind, track, from, to, ...args)) {
      let l = lanes.get(r.zone);
      if (!l) lanes.set(r.zone, l = { zone: r.zone, lane: r.lane, attempts: 0, recoveries: 0, times: [] });
      l.attempts++; l.recoveries += r.recoveries;
      if (r.outcome === 'cleared') l.times.push(r.time);
    }
    const { drivers, ...totals } = s.get(`SELECT count(DISTINCT v.player) AS drivers, ${SUMS} FROM drives d LEFT JOIN visits v ON v.id = d.visit WHERE d.kind = ? AND d.track = ? AND d.started >= ? AND d.started < ?${of}${robots(p, 'd.robot')}`, kind, track, from, to, ...args);
    return {
      key: `${kind}:${track}`, kind, id: track, name: last.name, version: last.version, totals: { drivers, ...totals },
      versions: s.list(`SELECT version, count(*) AS drives, max(started) AS last FROM drives WHERE kind = ? AND track = ?${robots(p, 'robot')} GROUP BY version ORDER BY version DESC LIMIT 50`, kind, track),
      lanes: [...lanes.values()].sort((a, b) => a.zone - b.zone).slice(0, 200).map(({ times, ...l }) => { times.sort((a, b) => a - b); return { ...l, cleared: times.length, best: times[0] ?? null, median: middle(times) }; }),
      drives: s._drives(`d.kind = ? AND d.track = ? AND d.started >= ? AND d.started < ?${of}${robots(p, 'd.robot')} ORDER BY d.started DESC LIMIT 50`, kind, track, from, to, ...args),
    };
  },

  routes(s, p) {
    const limit = int(p, 'limit', 50, 1, 200), version = int(p, 'version', -1, 0, 1e9);
    let drives;
    if (p.drive) drives = s._drives('d.id = ? AND d.points > 0', text(p.drive, 64));
    else if (p.game) drives = s._drives('d.game = ? AND d.points > 0 ORDER BY d.started DESC LIMIT ?', text(p.game, 64), limit).reverse();   // the latest of them, in the order they began
    else if (p.kind) { const { from, to } = span(s, p, 0); drives = s._drives(`d.kind = ? AND d.track = ? AND d.started >= ? AND d.started < ? AND d.points > 0${version >= 0 ? ' AND d.version = ?' : ''}${robots(p, 'd.robot')} ORDER BY d.started DESC LIMIT ?`, text(p.kind, 20), text(p.id, 64), from, to, ...(version >= 0 ? [version] : []), limit); }
    else no('Say whose routes: name a drive, a game, or a track with its kind and id.');
    // As many points for each as there can be, where those with fewer leave the rest to the longer ones.
    let most = 0, left = ROUTE_POINTS; drives.map((d) => d.points).sort((a, b) => a - b).forEach((n, i) => { most = Math.floor(left / (drives.length - i)); left -= Math.min(n, most); });
    return drives.map((d) => {
      const all = Buffer.concat(s.list('SELECT points FROM routes WHERE drive = ? ORDER BY part', d.id).map((r) => r.points)), list = new Int16Array(all.buffer.slice(all.byteOffset, all.byteOffset + all.length));
      return {
        drive: d.id, game: d.game, player: d.player, name: d.name, car: d.car, kit: d.kit, kind: d.kind, track: d.track, version: d.version, trackName: d.trackName, started: d.started, points: thin(list, most), rough: list.length > 4 * most, stood: stood(list, d.seconds),
        marks: s.list("SELECT at, type, json_extract(data, '$.x') AS x, json_extract(data, '$.z') AS z FROM events WHERE drive = ? AND json_type(data, '$.x') IN ('integer', 'real') AND json_type(data, '$.z') IN ('integer', 'real') ORDER BY at LIMIT 200", d.id),
      };
    });
  },

  events(s, p) {
    const { from, to } = span(s, p, 0), limit = int(p, 'limit', 100, 1, 500), [after, at] = cursor(p, 'e.at', 'e.id'), who = playerNow(s, word(p, 'player', 80)), types = word(p, 'type', 400).split(',').map((x) => x.trim()).filter((x, i, l) => x && l.indexOf(x) === i).slice(0, 20);
    if (p.type && !types.length) no('"type" has to name types of events, with commas between them. Leave it out to see all.');
    const where = `e.at >= ? AND e.at < ?${after}${robots(p, 'e.robot')}`, args = [from, to, ...at];
    // The plus keeps SQLite from going through everybody's events in search of one player's.
    const rows = who ? s._events(`+${where}${types.length ? ` AND +e.type IN (${types.map(() => '?').join()})` : ''} AND e.visit IN (SELECT id FROM visits WHERE player = ?) ORDER BY e.at DESC, e.id DESC LIMIT ?`, ...args, ...types, who, limit + 1)
      : types.length ? s._latest(types, where, args, limit + 1) : s._events(`${where} ORDER BY e.at DESC, e.id DESC LIMIT ?`, ...args, limit + 1);
    return page(rows, limit, (e) => `${e.at}.${e.id}`);
  },

  /** Minutes for up to two days of the last month, or else hours. Several of them are made one when there are too many for a chart. together: where several servers ran, the most they had of each gauge at one time. */
  metrics(s, p) {
    // From the first measurement on, if that came later: the steps go by the time there is, and not by all that was asked for.
    const asked = span(s, p, DAY), { to } = asked, now = s._time(s.now()), oldest = s.get('SELECT min(at) AS at FROM (SELECT min(at) AS at FROM samples WHERE step = 60000 UNION ALL SELECT min(at) FROM samples WHERE step = 3600000)').at ?? 0, from = Math.min(Math.max(asked.from, oldest), to - 1), fine = to - from <= 2 * DAY + HOUR && from >= now - MINUTES_KEPT + HOUR, unit = fine ? MINUTE : HOUR, step = unit * Math.max(1, Math.ceil((Math.min(to, now) - from) / unit / POINTS));
    const rows = new Map(), first = Math.floor(from / step) * step;
    const add = (r) => { const at = Math.floor(r.at / step) * step, key = `${r.server} ${at}`; let row = rows.get(key); if (!row) rows.set(key, row = { at, server: r.server, m: new Merged() }); row.m.add(JSON.parse(r.data), r.n); };
    for (const r of s.db.prepare('SELECT at, server, n, data FROM samples WHERE step = ? AND at >= ? AND at < ? ORDER BY at LIMIT 50000').iterate(unit, first, to)) add(r);
    // The hour that is not over yet is there by the minute only.
    if (!fine) for (const r of s.list('SELECT at, server, n, data FROM samples m WHERE step = 60000 AND at >= ? AND at < ? AND NOT EXISTS (SELECT 1 FROM samples WHERE step = 3600000 AND server = m.server AND at = m.at / 3600000 * 3600000)', Math.max(first, now - 3 * HOUR), to)) add(r);
    // The most that two servers had together is not what each of them had at most, for that may have been at different times. Minute by minute it can be added up, while the minutes are kept.
    const at = new Map(), together = []; for (const r of rows.values()) at.set(r.at, (at.get(r.at) || 0) + 1);
    for (const [t, n] of at) {
      if (n < 2 || t < now - MINUTES_KEPT) continue;
      const minutes = new Map(), g = {};
      for (const r of s.list('SELECT at, data FROM samples WHERE step = ? AND at >= ? AND at < ?', MINUTE, t, t + step)) { const sum = minutes.get(r.at) || {}; minutes.set(r.at, sum); for (const [k, [, high]] of Object.entries(JSON.parse(r.data).g)) sum[k] = (sum[k] || 0) + high; }
      for (const m of minutes.values()) for (const k in m) g[k] = Math.max(g[k] ?? 0, round(m[k]));
      together.push({ at: t, g });
    }
    const names = [...new Set([...rows.values()].map((r) => r.server))];
    return { step, together, servers: names.map((name) => s.get('SELECT id, slot, version, started, ended FROM servers WHERE id = ?', name) || { id: name, slot: '', version: '', started: 0, ended: null }), rows: [...rows.values()].sort((a, b) => a.at - b.at).map((r) => ({ at: r.at, server: r.server, minutes: r.m.n, ...r.m.data })) };
  },

  pages(s, p) {
    const { from, to } = span(s, p), kinds = new Map(), all = [];
    for (const v of s.list(`SELECT device, browser, graphics, fps, delay, loaded FROM visits WHERE last >= ? AND first < ? AND bare = 0${robots(p, 'robot')} AND (device <> '' OR browser <> '') ORDER BY last DESC LIMIT 100000`, from, to)) {
      const key = `${v.device}\n${v.browser}`; let k = kinds.get(key);
      if (!k) kinds.set(key, k = { device: v.device, browser: v.browser, list: [] });
      k.list.push(v); all.push(v);
    }
    const facts = (list) => { const graphics = {}; for (const v of list) if (v.graphics) graphics[v.graphics] = (graphics[v.graphics] || 0) + 1; return { visits: list.length, fps: spread(list.map((v) => v.fps)), loaded: spread(list.map((v) => v.loaded)), delay: spread(list.map((v) => v.delay)), graphics }; };
    return {
      all: facts(all), rows: [...kinds.values()].sort((a, b) => b.list.length - a.list.length).slice(0, 100).map((k) => ({ device: k.device, browser: k.browser, ...facts(k.list) })),
      errors: s.list(`SELECT coalesce(json_extract(e.data, '$.text'), '') AS text, count(*) AS count, count(DISTINCT v.player) AS players, min(e.at) AS first, max(e.at) AS last FROM events e LEFT JOIN visits v ON v.id = e.visit WHERE e.type = 'page error' AND e.at >= ? AND e.at < ?${robots(p, 'e.robot')} GROUP BY 1 ORDER BY count(*) DESC LIMIT 100`, from, to),
    };
  },

  /** By the hour or by the day, which begin when they do in the time zone that is asked for (`zone`: Europe/Warsaw), or in UTC. Players are those who drove. New ones were never seen before the time asked for, as far back as is kept; they are new in the hour or day of their first drive in it, and come back in the later ones. */
  overview(s, p) {
    const span0 = span(s, p), step = span0.to - span0.from <= 3 * DAY + HOUR ? HOUR : DAY, to = span0.to, from = Math.max(span0.from, to - 400 * DAY), begins = beginnings(word(p, 'zone', 60) || 'UTC', step, from, to);
    const blank = () => ({ games: 0, drives: 0, online: 0, alone: 0, players: 0, fresh: 0, returning: 0, seconds: 0, metres: 0, runs: 0, cleared: 0 }), series = begins.map((at) => ({ at, ...blank() })), totals = blank(), seen = new Set();
    // The first hour or day is there as a whole, but what counts in it is only what was asked for.
    const bucket = (what) => `WITH b AS (SELECT key AS i, value AS a, lead(value, 1, ?) OVER (ORDER BY key) AS z FROM json_each(?)) SELECT i, ${what} FROM b CROSS JOIN`, args = [to, JSON.stringify([from, ...begins.slice(1)])], within = (col) => `ON ${col} >= a AND ${col} < z`;
    for (const r of s.list(`${bucket('count(*) AS n')} games ${within('started')}${robots(p, 'robot')} GROUP BY i`, ...args)) { series[r.i].games = r.n; totals.games += r.n; }
    for (const r of s.list(`${bucket("count(*) AS n, sum(outcome = 'cleared') AS cleared")} runs ${within('at')}${robots(p, 'robot')} GROUP BY i`, ...args)) { series[r.i].runs = r.n; series[r.i].cleared = r.cleared; totals.runs += r.n; totals.cleared += r.cleared; }
    for (const r of s.list(`${bucket(`v.player, ${SUMS}`)} drives d ${within('d.started')} JOIN visits v ON v.id = d.visit WHERE 1${robots(p, 'd.robot')} GROUP BY i, v.player ORDER BY i`, ...args)) {
      const b = series[r.i], again = seen.has(r.player), as = !again && s.get('SELECT min(first) AS first FROM visits WHERE player = ?', r.player).first >= from ? 'fresh' : 'returning';
      if (!again) { seen.add(r.player); totals.players++; totals[as]++; }
      b.players++; b[as]++;
      for (const k of ['drives', 'online', 'alone', 'seconds', 'metres']) { b[k] += r[k]; totals[k] += r[k]; }
    }
    return { step, from, to, totals, series };
  },

  facts(s) {
    const first = (sql) => s.get(sql).at ?? Infinity, oldest = Math.min(first('SELECT min(at) AS at FROM events'), first('SELECT min(started) AS at FROM drives'), first('SELECT min(started) AS at FROM games'));
    return {
      size: s.size, most: s.most, days: s.days, oldest: oldest === Infinity ? null : oldest,
      rows: Object.fromEntries(['servers', 'visits', 'games', 'drives', 'runs', 'events', 'routes', 'samples'].map((t) => [t, s.get(`SELECT count(*) AS n FROM ${t}`).n])),
      types: s.list('WITH RECURSIVE t(type) AS (SELECT min(type) FROM events UNION ALL SELECT (SELECT min(type) FROM events WHERE type > t.type) FROM t WHERE t.type IS NOT NULL) SELECT type FROM t WHERE type IS NOT NULL LIMIT 500').map((r) => r.type),
    };
  },
};

/** The names of all there is to ask. */
export const ASKED = Object.keys(QUESTIONS);

// --- the thread. It writes and answers what activity.mjs sends, one thing after another, and keeps nothing in memory: a
// batch counts as written only once that has been said. When the file gives trouble the thread says so and ends, and a new
// one opens it afresh later. Only when the other server has the file it stays, for that passes.
//
//   in    { write: [note, ...], n }, { ask, params, name, until }, { close }
//   out   { ready }, { tidied }, { wrote: n, bad, why }, { busy: n }, { answer: name, value } or { answer: name, error, friendly }, { trouble: { code, text } }, { closed }

if (!isMainThread && workerData && workerData.activity) {
  const { file, days, most, id: name, slot, version } = workerData.activity;
  let store = null, inode = 0, tidying = null, over = false;
  const stop = (e) => {
    if (over) return;
    over = true;
    parentPort.postMessage({ trouble: { code: e.moved ? 'moved' : (e.errcode ?? 0) & 255, text: e.message } });
    try { store?.close(); } catch { /* it is done with anyway */ }
    parentPort.close(); clearInterval(beats); clearInterval(tidies);
  };
  /** Do something now and then. When the other server has the file it is left for the next time. */
  const attempt = (fn) => { if (!over) try { fn(); } catch (e) { tidying = null; if (!busy(e)) stop(e); } };
  const slice = () => attempt(() => { if (tidying && !tidying.next().done) setTimeout(slice, 10); else if (tidying) { tidying = null; parentPort.postMessage({ tidied: true }); } });
  const tidy = () => { if (!tidying && store) { tidying = store.slices(); slice(); } };
  /** Whoever moves the file away wants a new one, but the thread would go on in the old one, wherever that is now. */
  const same = () => { if (fs.statSync(file, { throwIfNoEntry: false })?.ino !== inode) throw Object.assign(new Error('it is not the file it was'), { moved: true }); };
  const beats = setInterval(() => attempt(() => { if (store) { same(); store.beat(); } }), 20e3), tidies = setInterval(tidy, 5 * MINUTE);
  const open = (tries = 0) => {
    try { store ??= new ActivityStore(file, { days, most }); inode = fs.statSync(file).ino; store.begin({ id: name, slot, version }); } catch (e) {
      if (busy(e) && tries < 5) return open(tries + 1);
      return stop(e);
    }
    parentPort.postMessage({ ready: true }); setTimeout(tidy, 3000);
    return undefined;
  };
  open();
  parentPort.on('message', (m) => {
    if (over) return;
    if (m.write) {
      try { same(); const { bad, why } = store.write(m.write, m.n); parentPort.postMessage({ wrote: m.n, bad, why }); } catch (e) { if (busy(e)) parentPort.postMessage({ busy: m.n }); else stop(e); }
    } else if (m.ask) {
      if (Date.now() > m.until) return;   // nobody waits for it any more
      try { parentPort.postMessage({ answer: m.name, value: store.ask(m.ask, m.params) }); } catch (e) { parentPort.postMessage({ answer: m.name, error: e.message, friendly: !!e.friendly }); if (troubled(e) && !busy(e)) stop(e); }
    } else if (m.close) {
      over = true; clearInterval(beats); clearInterval(tidies);
      try { store.end(); } catch { /* the other server will find it lost */ }
      try { store.close(); } catch { /* the same */ }
      parentPort.postMessage({ closed: true }); parentPort.close();
    }
  });
}
