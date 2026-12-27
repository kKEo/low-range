// What the page can ask the game server for, besides driving. Every answer is JSON; one that says no has an `error` that
// can be shown to the player as it is.
import { SWITCHES } from './store.mjs';
import { Online, tabOf } from './online.mjs';
import { readLab, rebuildIndex } from '../tools/labs.mjs';
import { MAX_DRIVERS, KEY, clean } from '../src/online.js';
import { LIMITS } from './check.mjs';
import { checkLab } from '../src/lab.js';

export class Answer extends Error { constructor(code, body) { super(body.error || String(code)); this.code = code; this.body = body; } }
const no = (code, error, more = {}) => { throw new Answer(code, { error, ...more }); };

const TRACKS = 20;                       // per account
const ID = /^[A-HJ-NP-Z2-9]{10}$/;
const YEAR = 180 * 86400;
const NO_TRACK = 'There is no such track, or it is no longer shared.';
const WHY = { copied: 'It is somebody else\'s work', offensive: 'Its name or text is offensive', broken: 'It cannot be driven', illegal: 'It breaks the law', other: 'Something else' };

function body(req, most) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0;
    const stop = (code, text) => { reject(new Answer(code, { error: text })); req.removeAllListeners('data'); req.resume(); };
    if (Number(req.headers['content-length']) > most) { stop(413, `That is too large. The limit is ${most / 1e6} MB.`); return; }
    req.on('data', (c) => { size += c.length; if (size > most) stop(413, `That is too large. The limit is ${most / 1e6} MB.`); else parts.push(c); });
    req.on('end', () => { try { const v = JSON.parse(Buffer.concat(parts).toString('utf8')); if (v && typeof v === 'object') resolve(v); else throw new Error(); } catch { reject(new Answer(400, { error: 'The request did not arrive whole. Try again.' })); } });
    req.on('error', () => reject(new Answer(400, { error: 'The request did not arrive whole. Try again.' })));   // whoever sent it is gone, so nobody reads this
  });
}

export class Api {
  constructor(parts) {
    Object.assign(this, parts);
    this.labs = rebuildIndex(this.root, false).then((r) => new Map(r.labs.map((l) => [l.id, l])));
  }

  _switch(name) { return this.store.setting(name, SWITCHES[name]); }
  _cookie(name, value, age, path = '/') { return `${name}=${value}; Path=${path}; Max-Age=${age}; HttpOnly; SameSite=Lax${this.config.secure ? '; Secure' : ''}`; }
  /** A no() that also puts on record what was refused, and in a word why. */
  _refusing(ask, type) { return (why, ...answer) => { this._did(ask, type, { why }); no(...answer); }; }
  _limit(what, who, text) { if (!this.limits.take(what, who)) no(429, text); }

  /**
   * Put on record what somebody did here. ask: who asked, from handle(); more: the account when it is another one by now, or the
   * game it is about. One address gets only so much on record: what costs a player nothing must not push out what others did.
   */
  _did({ who, key, me, guest, ours }, type, data = {}, { account = me, game } = {}) {
    if (!this.limits.take('note', who)) return;
    const { visit, robot } = key ? tabOf(key, ours) : {};
    if (robot) this.activity.note('visit', { id: visit, robot });
    this.activity.note('event', { type, visit, account: account?.who, guest, game, data });
  }

  /** guest: the browser as the record knows it, or ''. ours: see tabOf. The page says in a header which of its tabs asks. */
  async handle(req, url, { who, token, browser, guest = '', ours = false }) {
    const p = url.pathname.split('/').slice(2), m = req.method, me = this.store.who(token), tab = String(req.headers['x-low-range-tab'] || ''), ask = { req, url, who, token, browser, me, guest, ours, key: KEY.test(tab) ? tab : '' };
    if (url.pathname.startsWith('/auth/')) return m === 'GET' ? this._auth(p, ask) : no(405, 'This address can only be opened.');
    const at = `${m} ${p[0]}${p.length > 1 ? '/:' : ''}${p[2] ? `/${p[2]}` : ''}`;
    if (p.length <= 3) switch (at) {
      case 'GET online': return this._online(me);
      case 'GET labs': return { body: { writable: false } };   // the page asks this to find a dev server, which this is not
      case 'GET games': return { body: { games: this.online.list() } };
      case 'POST games': return this._newGame(await body(req, 4096), ask);
      case 'GET games/:': return { body: Online.card(this._game(p[1])) };
      case 'GET games/:/track': { const g = this._game(p[1]); return { body: { track: g.track, def: g.def } }; }
      case 'GET library': return this._library(url.searchParams);
      case 'GET tracks': return { body: { tracks: me ? this.store.tracksOf(me.id).map((t) => this._mine(t)) : [] } };
      case 'POST tracks': return this._save(await body(req, LIMITS.bytes), ask);
      case 'GET tracks/:': { const t = this._track(p[1], me); return { body: this._seen(t, this._version(t, me)) }; }
      case 'GET tracks/:/file': { const t = this._track(p[1], me); return { body: JSON.parse(this.store.version(t.id, this._version(t, me)).def) }; }
      case 'POST tracks/:': return this._change(p[1], await body(req, 4096), ask);
      case 'DELETE tracks/:': { const t = this._own(p[1], ask); this.store.run('DELETE FROM tracks WHERE id = ?', t.id); this._did(ask, 'track deleted', { track: t.id, name: t.name }); this.online.sweep(); return { body: { ok: true } }; }
      case 'POST tracks/:/report': return this._report(p[1], await body(req, 4096), ask);
      case 'POST leave': if (token) this.store.endSession(token); if (me) this._did(ask, 'signed out'); return { body: { ok: true }, cookies: [this._cookie('lr_session', '', 0)] };
      case 'DELETE account': if (me) this._forget(ask); this.online.sweep(); return { body: { ok: true }, cookies: [this._cookie('lr_session', '', 0)] };
      default:
    }
    return no(404, 'The server has nothing at this address.');
  }

  _online(me) {
    const { config } = this;
    return { body: { online: true, draining: this.online.draining, games: this._switch('games') === 'on', uploads: this._switch('uploads') === 'on', contact: this.online.contact, notice: this._switch('notice'), invite: config.invites.length > 0, mods: this.mods, signIn: this.signIn.offered, reasons: WHY, me: me ? { name: me.name, signedIn: me.signedIn } : null } };
  }

  /** What was done in this tab before signing in is theirs too, and goes with the account. */
  _forget({ me, key, guest }) {
    this.store.forget(me.id);
    if (key) this.activity.note('visit', { id: tabOf(key).visit, account: me.who, guest });
    this.activity.note('erase', { player: `a:${me.who}` });
  }

  // --- games

  _game(code) { return this.online.get(String(code).toUpperCase()) || no(404, 'This game has ended, or the code is not right.'); }

  async _newGame(b, ask) {
    const { who, me, key, guest } = ask, no = this._refusing(ask, 'game refused');
    if (this.online.draining) no('moving', 503, 'The server is being updated. Load the page again to make a new game.', { moved: true });
    if (this._switch('games') !== 'on') no('switched off', 503, 'No new games can be made just now. You can still join one.');
    if (me?.banned) no('banned', 403, 'This account may not make games.');
    if (!this.limits.take('game', who)) no('too many', 429, 'You have made many games in a short time. Wait a few minutes.');
    if (this.config.invites.length && !this.config.invites.includes(clean(b.invite, 60))) no('invite', 403, 'Making a game needs an invite code for now. Joining one does not.', { invite: true });
    const [kind, id] = [clean(b.kind, 10), clean(b.id, 40)];
    let track, def = null;
    if (kind === 'world') track = { kind, id: '', name: 'Open world' };
    else if (kind === 'lab') {
      if (!(await this.labs).has(id)) no('no track', 404, 'There is no such track.');
      def = await readLab(this.root, id); track = { kind, id, name: def.name };
    } else if (kind === 'shared') {
      const t = this._find(id, me) || no('no track', 404, NO_TRACK), version = this._version(t, me);
      def = checkLab(JSON.parse(this.store.version(t.id, version).def)); track = { kind, id: t.id, version, name: def.name, author: t.author };
    } else no('no track', 400, 'Pick a track for the game.');
    const drivers = Number.isInteger(b.drivers) ? Math.max(1, Math.min(MAX_DRIVERS, b.drivers)) : MAX_DRIVERS;
    const g = this.online.open({ track, def, drivers, contact: b.contact !== false, listed: b.listed === true, mods: Array.isArray(b.mods) ? b.mods.filter((x) => typeof x === 'string').slice(0, 8) : [], by: who, maker: { visit: key ? tabOf(key).visit : '', account: me?.who, guest } });
    if (!g) { this.store.count('games refused'); no('busy', 503, 'The server is full just now. Try again in a few minutes, or join a game.'); }
    if (kind === 'shared') this.store.run('UPDATE tracks SET plays = plays + 1 WHERE id = ?', id);
    this._did(ask, 'game made', {}, { game: g.id });
    return { code: 201, body: Online.card(g) };
  }

  // --- tracks

  /** A track this player may see: their own, or one that is shared. null for any other. */
  _find(id, me) {
    const t = ID.test(String(id)) ? this.store.track(id) : null;
    return t && ((me && t.account === me.id) || (!t.hidden && (t.sharing === 'link' || t.listed))) ? t : null;
  }
  _track(id, me) { return this._find(id, me) || no(404, NO_TRACK); }

  /** The version of it to drive: the newest for its maker. Everyone else gets the approved one, once there is one. */
  _version(t, me) { return (me && t.account === me.id) || !t.listed ? t.version : t.listed; }

  _own(id, ask) { const { me } = ask, t = ID.test(String(id)) ? this.store.track(id) : null; return t && me && t.account === me.id ? t : this._refusing(ask, 'track refused')('not theirs', 404, 'This track is not yours, or it is gone. Tracks belong to the browser they were saved in, until you sign in.'); }

  /** What anyone may know of a track. Its name is that of the version they get, too: a new name has yet to be approved. */
  _seen(t, version = t.version) {
    const { name, tip } = version === t.version ? t : JSON.parse(this.store.version(t.id, version).def);
    return { id: t.id, name, tip, author: t.author, plays: t.plays, listed: t.listed > 0 };
  }
  _mine(t) {
    const v = t.facts ? t : { ...t, ...this.store.get('SELECT facts, proof FROM versions WHERE track = ? AND version = ?', t.id, t.version) }, facts = JSON.parse(v.facts);
    return { ...this._seen(t), version: t.version, sharing: t.sharing, listing: t.listing, inLibrary: t.listed, note: t.note, hidden: t.hidden, lanes: facts.lanes, proof: v.proof };
  }

  async _save(b, ask) {
    const { who, me } = ask, no = this._refusing(ask, 'track refused');
    if (this._switch('uploads') !== 'on') no('switched off', 503, 'No tracks can be saved on the server just now. Yours is kept in this browser.');
    if (me?.banned) no('banned', 403, 'This account may not save tracks.');
    if (!this.limits.take('upload', who)) no('too many', 429, 'You have saved many tracks in a short time. Try again in an hour.');
    const id = b.id ? this._own(b.id, ask).id : null;
    if (!id && me && this.store.get('SELECT count(*) AS n FROM tracks WHERE account = ?', me.id).n >= TRACKS) no('has the most there can be', 409, `You have ${TRACKS} tracks on the server, which is the most there can be. Delete one first.`);
    let got;
    try { got = await this.checker.check(b.def); } catch (e) { if (!e.friendly) throw e; this.store.count('tracks refused'); no(e.message.slice(0, 200), e.busy ? 503 : 422, e.message); }
    let account = me, cookies;
    if (!account) { const g = this.store.guest(''); account = g.account; cookies = [this._cookie('lr_session', g.token, YEAR)]; }
    // The track may have been deleted while it was checked.
    const had = id && this._own(id, ask), t = this.store.saveTrack(account.id, clean(b.author, 24) || 'Somebody', got.def, got.facts, id);
    this.store.count('tracks saved'); if (t.version !== had?.version) this._did(ask, 'track saved', { track: t.id, name: t.name, version: t.version }, { account });
    return { code: 201, body: this._mine(t), cookies };
  }

  /** Share a track by link or not, or put it forward for the library. */
  _change(id, b, ask) {
    const { me } = ask, t = this._own(id, ask), { store } = this, no = this._refusing(ask, 'track refused');
    const set = (what, sql) => { if (store.run(`UPDATE tracks SET ${sql}`, t.id).changes) this._did(ask, what, { track: t.id, name: t.name }); };   // told only when it changed something
    const withdraw = () => set('track withdrawn', "listing = 'none', listed = 0 WHERE id = ? AND (listed > 0 OR listing <> 'none')");
    if (b.sharing === 'link') set('track shared', "sharing = 'link' WHERE id = ? AND sharing <> 'link'");
    else if (b.sharing === 'private') { set('track private', "sharing = 'private' WHERE id = ? AND sharing <> 'private'"); withdraw(); }
    if (b.list === true) {
      const v = store.version(t.id, t.version), facts = JSON.parse(v.facts);
      if (me.banned) no('banned', 403, 'This account may not publish tracks.');
      if (t.hidden) no('taken down', 403, `This track was taken down: ${t.hidden}`);
      if (!me.signedIn) no('not signed in', 403, 'Sign in first, so that the track stays yours when this browser forgets you.', { signIn: true });
      if (!facts.lanes) no('no timed lane', 409, 'The library takes tracks with a timed lane. Give a start a finish in the lab editor, then save the track again.');
      if (v.proof === null) no('not driven yet', 409, 'Show that it can be done first: make a game on this track and drive one lane to its finish.');
      if (t.listed !== t.version) set('track sent in', "listing = 'waiting', sharing = 'link', note = '' WHERE id = ? AND listing <> 'waiting'");
    } else if (b.list === false) withdraw();
    return { body: this._mine(store.track(t.id)) };
  }

  /** The tracks everyone may see: ?q=, ?sort=new or played, ?from=. */
  _library(q) {
    const text = clean(q.get('q'), 40).replace(/[\\%_]/g, '\\$&'), from = Math.max(0, Math.min(10000, Number.parseInt(q.get('from'), 10) || 0)), n = 24;
    const rows = this.store.list(`SELECT * FROM tracks WHERE listed > 0 AND hidden = '' AND (name LIKE ? ESCAPE '\\' OR author LIKE ? ESCAPE '\\') ORDER BY ${q.get('sort') === 'played' ? 'plays DESC, id' : 'made DESC, id'} LIMIT ? OFFSET ?`, `%${text}%`, `%${text}%`, n + 1, from);
    return { body: { tracks: rows.slice(0, n).map((t) => this._seen(t, t.listed)), more: rows.length > n } };
  }

  _report(id, b, ask) {
    const { who, me } = ask, t = this._track(id, me), why = Object.hasOwn(WHY, b.why) ? b.why : 'other';
    this._limit('report', who, 'You have sent many reports in a short time. Try again in an hour.');
    this.store.run('INSERT INTO reports (track, why, said, made) VALUES (?, ?, ?, ?)', t.id, why, clean(b.said, 1000), this.store.now());
    this.store.count('reports'); this._did(ask, 'track reported', { track: t.id, why });
    return { code: 201, body: { ok: true } };
  }

  // --- signing in: /auth/<provider> goes there, /auth/<provider>/callback comes back

  async _auth(p, ask) {
    const { url, who, token, browser, me } = ask;
    this._limit('sign', who, 'Too many tries to sign in. Wait a few minutes.');
    if (p.length === 1) {
      const s = this.signIn.begin(p[0], this.config.slot ? `/${this.config.slot}/` : '/');
      if (!s) no(404, 'Signing in this way is not set up here.');
      return { to: s.to, cookies: [this._cookie('lr_signin', s.browser, 600, '/auth/')] };
    }
    if (p.length !== 2 || p[1] !== 'callback') no(404, 'The server has nothing at this address.');
    const gone = this._cookie('lr_signin', '', 0, '/auth/');
    try {
      const { account, merged, back } = await this.signIn.end(p[0], url.searchParams, browser, me);
      if (!account) return { to: `${back}#signin=no`, cookies: [gone] };
      if (token) this.store.endSession(token);
      const now = this.store.account(account);
      if (merged) { this.activity.note('moved', { from: merged, to: now.who }); this.online.moved(merged, now.who); }   // what the browser's guest account did goes along, as its tracks do
      this._did(ask, 'signed in', { provider: p[0] }, { account: now });
      return { to: `${back}#signin=yes`, cookies: [gone, this._cookie('lr_session', this.store.session(account), YEAR)] };
    } catch (e) { this.say(`Sign-in failed: ${e.message}${e.cause?.code ? ` (${e.cause.code})` : ''}`); return { to: '/#signin=failed', cookies: [gone] }; }
  }
}
