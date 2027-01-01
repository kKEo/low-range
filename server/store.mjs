// What the server keeps: accounts, tracks and reports, in one SQLite file. Two servers may have it open at once while
// one takes over from the other. Names of things here are the server's own; what a page may see is picked in tracks.mjs.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { CODE_LETTERS } from '../src/online.js';

export const secret = () => crypto.randomBytes(24).toString('base64url');
export const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');
/** A random name of n letters. */
export function code(n) { let s = ''; for (let i = 0; i < n; i++) s += CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)]; return s; }

/** The other server, or another program, has the file just now. */
export const busy = (e) => [5, 6].includes((e?.errcode ?? 0) & 255);

const DAY = 86400e3;
const SESSION_DAYS = 180;
/** What game mods may keep: characters of a key and of a value as JSON, entries under one key, and entries of one mod on one track. */
export const KEEP = { key: 80, value: 1000, entries: 500, all: 5000 };
const AT_ONCE = 20e6;                    // bytes of earlier versions that one save drops at most: to overwrite them holds everybody up, about 5 ms a megabyte

// Each entry brings the file one version on. Entries are only ever added: a file made by an older server gets the new ones.
// A server of the version before must still be able to work with the result, since it finishes its games on it.
const VERSIONS = [`
  CREATE TABLE accounts (id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT '', made INTEGER NOT NULL, banned INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE identities (provider TEXT NOT NULL, subject TEXT NOT NULL, account INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, PRIMARY KEY (provider, subject)) WITHOUT ROWID;
  CREATE TABLE sessions (token TEXT PRIMARY KEY, account INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, seen INTEGER NOT NULL) WITHOUT ROWID;
  CREATE TABLE signins (state TEXT PRIMARY KEY, browser TEXT NOT NULL, provider TEXT NOT NULL, verifier TEXT NOT NULL, back TEXT NOT NULL, made INTEGER NOT NULL) WITHOUT ROWID;
  CREATE TABLE tracks (
    id TEXT PRIMARY KEY, account INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, name TEXT NOT NULL, tip TEXT NOT NULL, author TEXT NOT NULL,
    version INTEGER NOT NULL, sharing TEXT NOT NULL DEFAULT 'private', listing TEXT NOT NULL DEFAULT 'none', listed INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '', hidden TEXT NOT NULL DEFAULT '', plays INTEGER NOT NULL DEFAULT 0, made INTEGER NOT NULL, changed INTEGER NOT NULL) WITHOUT ROWID;
  CREATE INDEX tracks_account ON tracks(account);
  CREATE INDEX tracks_listing ON tracks(listing, changed);
  CREATE TABLE versions (
    track TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE, version INTEGER NOT NULL, hash TEXT NOT NULL, def TEXT NOT NULL, facts TEXT NOT NULL,
    proof REAL, proof_car TEXT, made INTEGER NOT NULL, PRIMARY KEY (track, version));
  CREATE TABLE reports (id INTEGER PRIMARY KEY, track TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE, why TEXT NOT NULL, said TEXT NOT NULL, made INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE numbers (day TEXT NOT NULL, what TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, what)) WITHOUT ROWID;
`, `
  ALTER TABLE versions ADD COLUMN mods TEXT;
  ALTER TABLE versions ADD COLUMN mods_by TEXT;
`, `
  ALTER TABLE accounts ADD COLUMN shown TEXT NOT NULL DEFAULT '';
  CREATE TABLE modkeeps (id INTEGER PRIMARY KEY, mod TEXT NOT NULL, track TEXT NOT NULL, key TEXT NOT NULL, account INTEGER REFERENCES accounts(id) ON DELETE CASCADE, value TEXT NOT NULL, changed INTEGER NOT NULL);
  CREATE INDEX modkeeps_key ON modkeeps(mod, track, key);
  CREATE INDEX modkeeps_account ON modkeeps(account);
`];

/** An SQLite file that two servers may have open at once, brought up to date when it is opened. activityStore.mjs has one too. */
export class DataFile {
  /** file: where, or ':memory:'. versions: a list like the one above. timeout: ms to wait for the other server's lock. */
  constructor(file, versions, timeout = 5000) {
    this.kept = new Map(); this.timeout = timeout;
    this.wipe = true;             // something was deleted that is still in the journal. At first too, for the server before may have ended before it came to that
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const db = this.db = new DatabaseSync(file, { timeout });
    // Changing the journal does not wait for another server that does the same, as everything else here does.
    try {
      for (let i = 0; db.prepare('PRAGMA journal_mode').get().journal_mode === 'delete'; i++) {
        try { db.exec('PRAGMA journal_mode = WAL'); } catch (e) { if (e.errcode !== 5 || i > 50) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); }
      }
      db.exec('PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;');   // the last: what is deleted is overwritten, for much of it was deleted because somebody asked
      this.all((d) => {
        const at = d.prepare('PRAGMA user_version').get().user_version;
        for (let v = at; v < versions.length; v++) d.exec(versions[v]);
        if (at < versions.length) d.exec(`PRAGMA user_version = ${versions.length}`);
      });
    } catch (e) { db.close(); throw e; }
  }

  _do(sql) { let s = this.kept.get(sql); if (!s) this.kept.set(sql, s = this.db.prepare(sql)); return s; }
  get(sql, ...a) { return this._do(sql).get(...a); }
  run(sql, ...a) { return this._do(sql).run(...a); }
  list(sql, ...a) { return this._do(sql).all(...a); }
  /** Do all of fn, or none of it. */
  all(fn) { this.db.exec('BEGIN IMMEDIATE'); try { const r = fn(this.db); this.db.exec('COMMIT'); return r; } catch (e) { if (this.db.isTransaction) this.db.exec('ROLLBACK'); throw e; } }
  /** What was deleted is still in the journal beside the file, until that begins afresh. The other server may hold that up for longer than `wait` ms: then later. */
  _wipe(wait = this.timeout) {
    if (!this.wipe) return;
    this.db.exec(`PRAGMA busy_timeout = ${wait}`);
    try { this.wipe = this.get('PRAGMA wal_checkpoint(TRUNCATE)').busy !== 0; } catch (e) { if (!busy(e)) throw e; } finally { this.db.exec(`PRAGMA busy_timeout = ${this.timeout}`); }
  }
  close() { this.db.close(); }
}

/** Is this track, a row of `tracks`, open to others than its maker: by its link, or in the library? */
export const isShared = (t) => t.sharing === 'link' || t.listed > 0;

export class Store extends DataFile {
  constructor(file, now = () => Date.now()) { super(file, VERSIONS); this.now = now; }

  /** Somebody deleted something: out of the journal with it as well, without waiting for the other server, for games run in this thread. tidy() does what is left. */
  _deleted() { this.wipe = true; try { this._wipe(0); } catch { /* tidy() tries again, and is heard */ } }

  /** Write the file anew, once. Servers before this one did not overwrite what they deleted, so it may still be in there. */
  renew() { if (this.setting('renewed')) return; this.run('VACUUM'); this.set('renewed', 'yes'); this.wipe = true; }

  // --- accounts and sessions. Of a session only a fingerprint is kept, so that a copy of the file lets nobody in.

  /** Make a guest account. Returns { account, token }; the token goes into the browser's cookie. */
  guest(name) { return this.all(() => { const id = Number(this.run('INSERT INTO accounts (name, made) VALUES (?, ?)', name, this.now()).lastInsertRowid); return { account: this.account(id), token: this.session(id) }; }); }
  session(account) { const token = secret(); this.run('INSERT INTO sessions (token, account, seen) VALUES (?, ?, ?)', hash(token), account, this.now()); return token; }
  endSession(token) { this.run('DELETE FROM sessions WHERE token = ?', hash(token)); }

  /** who: its name in the record of activity. The number alone will not do, for SQLite may give that of a deleted account to a new one. */
  account(id) {
    const a = this.get('SELECT id, name, made, banned, shown FROM accounts WHERE id = ?', id);
    return a ? { ...a, who: `${a.id}.${a.made}`, signedIn: !!this.get('SELECT 1 FROM identities WHERE account = ? LIMIT 1', id) } : null;
  }

  /** The account behind a cookie, or null. */
  who(token) {
    if (!token || token.length > 100) return null;
    const key = hash(token), s = this.get('SELECT account, seen FROM sessions WHERE token = ?', key), now = this.now();
    if (!s || now - s.seen > SESSION_DAYS * DAY) return null;
    if (now - s.seen > DAY) this.run('UPDATE sessions SET seen = ? WHERE token = ?', now, key);
    return this.account(s.account);
  }

  /** Someone signed in with a provider. What the browser's guest account had comes along. Returns { account, merged }: its id, and who the guest account was if it is gone now, or ''. */
  signIn(provider, subject, name, guest) {
    return this.all(() => {
      const known = this.get('SELECT account FROM identities WHERE provider = ? AND subject = ?', provider, subject);
      const now = guest && this.account(guest.id), take = now && now.who === guest.who && !now.signedIn && !now.banned ? now.id : 0;   // it may have been deleted since
      if (known) {
        if (take) { this.run('UPDATE tracks SET account = ? WHERE account = ?', known.account, take); this.run('DELETE FROM accounts WHERE id = ?', take); }
        return { account: known.account, merged: take ? now.who : '' };
      }
      const id = take || Number(this.run('INSERT INTO accounts (name, made) VALUES (?, ?)', name, this.now()).lastInsertRowid);
      this.run('INSERT INTO identities (provider, subject, account) VALUES (?, ?, ?)', provider, subject, id);
      return { account: id, merged: '' };
    });
  }

  /**
   * The account with its tracks, sessions and reports about them: gone for good. Of one that is kept out, the ban and the
   * sign-ins it holds for stay, or signing in again would lift it. The privacy page says so.
   */
  forget(account) {
    this.all(() => {
      if (!this.run("UPDATE accounts SET name = '' WHERE id = ? AND banned = 1 AND EXISTS (SELECT 1 FROM identities WHERE account = accounts.id)", account).changes) { this.run('DELETE FROM accounts WHERE id = ?', account); return; }
      this.run('DELETE FROM tracks WHERE account = ?', account); this.run('DELETE FROM sessions WHERE account = ?', account); this.run('DELETE FROM modkeeps WHERE account = ?', account);
    });
    this._deleted();
  }

  // --- tracks

  track(id) { return this.get('SELECT * FROM tracks WHERE id = ?', id) || null; }
  version(track, version) { return this.get('SELECT * FROM versions WHERE track = ? AND version = ?', track, version) || null; }
  tracksOf(account) { return this.list('SELECT t.*, v.proof, v.facts FROM tracks t JOIN versions v ON v.track = t.id AND v.version = t.version WHERE account = ? ORDER BY changed DESC', account); }

  /** The name and the tip a version has. They are kept beside it, for the whole of it may be megabytes; servers before this one did not do that. */
  words(track, version) { const f = JSON.parse(this.get('SELECT facts FROM versions WHERE track = ? AND version = ?', track, version).facts), { name, tip } = f.name === undefined ? JSON.parse(this.version(track, version).def) : f; return { name, tip }; }
  /** Bytes of the account's tracks that have to stay: of each the newest version, but for the track `but`, and the one in the library. */
  held(account, but = null) { return this.get('SELECT total(octet_length(v.def)) AS n FROM tracks t JOIN versions v ON v.track = t.id WHERE t.account = ? AND (v.version = t.listed OR (v.version = t.version AND t.id IS NOT ?))', account, but).n; }
  /** Bytes of one version, without reading it. */
  bytes(track, version) { return this.get('SELECT octet_length(def) AS n FROM versions WHERE track = ? AND version = ?', track, version).n; }
  /** Bytes in use in the file. */
  size() { const p = (what) => Object.values(this.get(`PRAGMA ${what}`))[0]; return (p('page_count') - p('freelist_count')) * p('page_size'); }

  /** The n tracks that take the most room, all their versions counted, as { ...track, bytes, others: how many more tracks their maker has }. */
  largest(n) { return this.list('SELECT t.*, sum(octet_length(v.def)) AS bytes, (SELECT count(*) FROM tracks o WHERE o.account = t.account) - 1 AS others FROM tracks t JOIN versions v ON v.track = t.id GROUP BY t.id ORDER BY bytes DESC, t.id LIMIT ?', n); }

  /** Drop earlier versions of the account's tracks, the oldest first, until all it has takes `most` bytes. One with far too much, from before there was a limit, gets there in a few saves. */
  _trim(account, most) {
    const all = this.list('SELECT v.track, v.version, octet_length(v.def) AS n, v.version IN (t.version, t.listed) AS stays FROM tracks t JOIN versions v ON v.track = t.id WHERE t.account = ? ORDER BY v.made, v.version', account);
    let over = Math.min(AT_ONCE, all.reduce((sum, v) => sum + v.n, -most));
    for (const v of all) if (over > 0 && !v.stays) { this.run('DELETE FROM versions WHERE track = ? AND version = ?', v.track, v.version); over -= v.n; }
  }

  /** Save a track, or a new version of one the account has. The same ground again makes no new version. most: bytes for all the account has; earlier versions make room. Returns the track. */
  saveTrack(account, author, def, facts, id = null, most = Infinity) {
    const text = JSON.stringify(def), sum = hash(JSON.stringify({ ...def, name: '', tip: '', id: '' })), known = JSON.stringify({ ...facts, name: def.name, tip: def.tip }), now = this.now();
    return this.all(() => {
      const had = id ? this.track(id) : null;
      if (!had) {
        id = code(10);
        this.run('INSERT INTO tracks (id, account, name, tip, author, version, made, changed) VALUES (?, ?, ?, ?, ?, 1, ?, ?)', id, account, def.name, def.tip, author, now, now);
        this.run('INSERT INTO versions (track, version, hash, def, facts, made) VALUES (?, 1, ?, ?, ?, ?)', id, sum, text, known, now); this._trim(account, most);
        return this.track(id);
      }
      const last = this.version(id, had.version), same = last.hash === sum;
      if (last.def === text) return had;
      // A new name is a new version too, for a listed name has been approved. A drive proves the ground, so it is kept with the ground, and so is what was measured on it.
      this.run('INSERT INTO versions (track, version, hash, def, facts, proof, proof_car, mods, mods_by, made) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, had.version + 1, sum, text, known, ...['proof', 'proof_car', 'mods', 'mods_by'].map((k) => (same ? last[k] : null)), now);
      this.run("UPDATE tracks SET name = ?, tip = ?, author = ?, version = version + 1, changed = ?, listing = CASE listing WHEN 'waiting' THEN 'none' WHEN 'declined' THEN 'none' ELSE listing END WHERE id = ?", def.name, def.tip, author, now, id);
      this.run('DELETE FROM versions WHERE track = ? AND version < ? AND version <> ?', id, had.version - 8, had.listed);   // the last ten, and the one in the library
      this._trim(account, most);
      return this.track(id);
    });
  }

  /** A track with its versions and the reports about it, for good. */
  deleteTrack(id) { this.run('DELETE FROM tracks WHERE id = ?', id); this.run('DELETE FROM modkeeps WHERE track = ?', `shared:${id}`); this._deleted(); }

  /**
   * A version that is in the library, or waits for it, and was not measured for the game mods by the means of `mark` (measure.mjs): { track, version, def }, or null. Those
   * that never were come first.
   */
  unmeasured(mark) {
    return this.get(`SELECT v.track, v.version, v.def FROM versions v JOIN tracks t ON t.id = v.track WHERE t.hidden = '' AND (v.version = t.listed OR (t.listing = 'waiting' AND v.version = t.version))
      AND v.mods_by IS NOT ? ORDER BY v.mods_by IS NOT NULL, v.made LIMIT 1`, mark) || null;
  }
  /** mods: what its file holds for the mods from now on, as JSON text; null when it could not be measured: then what there was stays. */
  measured(track, version, mark, mods) { this.run('UPDATE versions SET mods = coalesce(?, mods), mods_by = ? WHERE track = ? AND version = ?', mods, mark, track, version); }
  /** A version's file as it is handed out: with what was measured for the mods, in place of what it holds for them itself. */
  file(track, version) { const v = this.version(track, version); return v.mods ? `${v.def.slice(0, -1)},"mods":${v.mods}}` : v.def; }   // the last of two in JSON counts

  /** Its maker drove this version from a start to its finish, on the server. */
  prove(track, version, time, car) { this.run('UPDATE versions SET proof = ?, proof_car = ? WHERE track = ? AND version = ? AND (proof IS NULL OR proof > ?)', time, car, track, version, time); }

  // --- what game mods keep here (room.store in tools/modRooms.mjs): by mod, by track and by key, for a track as a whole or for a player. Of a player only once they said yes to it,
  // and only until they take that back.

  /** May mods keep something of this player and show it to others, with their name? yes, no, or 'barred' when the operator took them out. Anything but a yes deletes what there is. */
  show(account, answer) {
    this.all(() => { this.run('UPDATE accounts SET shown = ? WHERE id = ?', answer, account); if (answer !== 'yes') this.run('DELETE FROM modkeeps WHERE account = ?', account); });
    if (answer !== 'yes') this._deleted();
  }

  /** The name mods know a player by: the same each time, and nobody can tell from it who it is. '' for whoever did not say yes, or is kept out. */
  modName(account) {
    const a = account ? this.account(account) : null;
    return a && a.signedIn && !a.banned && a.shown === 'yes' ? this._modName(a) : '';
  }
  _modName({ id, made }) {
    if (!this.salt) { this.run("INSERT INTO settings (name, value) VALUES ('mods salt', ?) ON CONFLICT (name) DO NOTHING", secret()); this.salt = this.setting('mods salt'); }
    return hash(`${this.salt} ${id}.${made}`).slice(0, 20);
  }

  /** What mod `mod` keeps on `track`. A player is named by the number of their account; 0 is the track as a whole. */
  keeps(mod, track) {
    const of = (account) => (account ? 'account = ?' : 'account IS ?'), who = (account) => account || null, fits = (key) => typeof key === 'string' && key.length > 0 && key.length <= KEEP.key;
    return {
      get: (key, account = 0) => { const r = fits(key) ? this.get(`SELECT value FROM modkeeps WHERE mod = ? AND track = ? AND key = ? AND ${of(account)}`, mod, track, key, who(account)) : null; return r ? JSON.parse(r.value) : null; },
      set: (key, value, account = 0) => {
        const text = JSON.stringify(value);
        if (!fits(key) || text === undefined || text.length > KEEP.value) return false;
        return this.all(() => {
          if (account && !this.modName(account)) return false;
          if (this.run(`UPDATE modkeeps SET value = ?, changed = ? WHERE mod = ? AND track = ? AND key = ? AND ${of(account)}`, text, this.now(), mod, track, key, who(account)).changes) return true;
          const n = this.get('SELECT count(*) AS everything, count(CASE WHEN key = ? THEN 1 END) AS here FROM modkeeps WHERE mod = ? AND track = ?', key, mod, track);
          if (n.here >= KEEP.entries || n.everything >= KEEP.all) return false;
          this.run('INSERT INTO modkeeps (mod, track, key, account, value, changed) VALUES (?, ?, ?, ?, ?, ?)', mod, track, key, who(account), text, this.now());
          return true;
        });
      },
      all: (key) => this.list('SELECT k.value, a.id, a.made FROM modkeeps k JOIN accounts a ON a.id = k.account WHERE k.mod = ? AND k.track = ? AND k.key = ? AND a.banned = 0 ORDER BY k.changed, k.id', mod, track, key).map((r) => ({ account: this._modName(r), value: JSON.parse(r.value) })),
      drop: (key, name = '') => {
        if (!name) return this.run('DELETE FROM modkeeps WHERE mod = ? AND track = ? AND key = ? AND account IS NULL', mod, track, key).changes > 0;
        const r = this.list('SELECT k.id AS row, a.id, a.made FROM modkeeps k JOIN accounts a ON a.id = k.account WHERE k.mod = ? AND k.track = ? AND k.key = ?', mod, track, key).find((x) => this._modName(x) === name);
        return !!r && this.run('DELETE FROM modkeeps WHERE id = ?', r.row).changes > 0;
      },
    };
  }

  // --- switches an operator can turn while the server runs, and how much goes on

  setting(name, otherwise = '') { return this.get('SELECT value FROM settings WHERE name = ?', name)?.value ?? otherwise; }
  set(name, value) { this.run('INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value', name, String(value)); }
  count(what, n = 1) { this.run('INSERT INTO numbers (day, what, n) VALUES (?, ?, ?) ON CONFLICT (day, what) DO UPDATE SET n = n + excluded.n', new Date(this.now()).toISOString().slice(0, 10), what, n); }

  /** Throw away what nobody comes back for. Call once in a while. */
  tidy() {
    const now = this.now();
    this.run('DELETE FROM sessions WHERE seen < ?', now - SESSION_DAYS * DAY);
    this.run('DELETE FROM signins WHERE made < ?', now - 600e3);
    this.run('DELETE FROM accounts WHERE banned = 0 AND made < ? AND NOT EXISTS (SELECT 1 FROM sessions WHERE account = accounts.id) AND NOT EXISTS (SELECT 1 FROM identities WHERE account = accounts.id) AND NOT EXISTS (SELECT 1 FROM tracks WHERE account = accounts.id)', now - DAY);
    this.run("DELETE FROM modkeeps WHERE track LIKE 'shared:%' AND substr(track, 8) NOT IN (SELECT id FROM tracks)");   // of tracks that went with their maker's account, or that a server before this one deleted
    this.run('DELETE FROM numbers WHERE day < ?', new Date(now - 400 * DAY).toISOString().slice(0, 10));
    this.wipe = true; this._wipe(0);   // also what went without tidy(): old versions of tracks, sessions that were ended
  }
}

/** The switches, and what they stand at when nobody has touched them. */
export const SWITCHES = { games: 'on', uploads: 'on', contact: 'on', notice: '' };
