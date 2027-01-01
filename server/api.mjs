// What the page can ask the game server for, besides driving. Every answer is JSON; one that says no has an `error` that
// can be shown to the player as it is.
import { SWITCHES, secret, isShared } from './store.mjs';
import { Online, tabOf } from './online.mjs';
import { readLab, rebuildIndex } from '../tools/labs.mjs';
import { MAX_DRIVERS, KEY, clean } from '../src/online.js';
import { LIMITS } from './check.mjs';
import { Room } from './limits.mjs';
import { fingerprint } from './activity.mjs';
import { readReport, weigh, deviceOf } from './visit.mjs';
import { checkLab } from '../src/lab.js';

export class Answer extends Error { constructor(code, body) { super(body.error || String(code)); this.code = code; this.body = body; } }
const TOO_MUCH = 'This page tells the server too much. It goes on later.';
const no = (code, error, more = {}) => { throw new Answer(code, { error, ...more }); };

/**
 * What tracks may take. tracks, bytes: per account, earlier versions included. all: of low-range.db, which is as much as a hundred
 * accounts can have. A copy of it is made every night and kept for two weeks, at three quarters of its size, so the disk needs 13 times as much.
 * coming, leaving: bytes on their way at once, being checked included, and how many of these for one address. Ten players at one address can load the largest track together.
 * taking: ms a page may take to load a track, the largest at half a megabit a second. Without an end, a few pages that read a little now and then would keep every large track from everybody.
 */
export const ROOM = { tracks: 20, bytes: 40e6, all: 4e9, coming: [48e6, 12e6], leaving: [240e6, 60e6], taking: 120e3 };
const PLAIN = 64e3;                      // bytes a track may have besides its ground
const REPORT = 16000;                    // bytes a page may tell of itself at once
const ID = /^[A-HJ-NP-Z2-9]{10}$/;
const YEAR = 180 * 86400;
const NO_TRACK = 'There is no such track, or it is no longer shared.';
const WHY = { copied: 'It is somebody else\'s work', offensive: 'Its name or text is offensive', broken: 'It cannot be driven', illegal: 'It breaks the law', other: 'Something else' };

const tooLarge = (most) => `That is too large. The limit is ${most < 1e6 ? `${Math.round(most / 1e3)} kB` : `${most / 1e6} MB`}.`;
const mega = (n) => `${Math.ceil(n / 1e5) / 10} MB`;
/** The bytes of a track's JSON that are not its packed ground, the one long text in it. To read a long text costs next to nothing; as many bytes of brackets make millions of things, and hold everybody up. */
const besides = (b) => { const at = b.indexOf('"data":"'), end = at < 0 ? -1 : b.indexOf('"', at + 8); return end < 0 ? b.length : b.length - (end - at); };
/** The JSON a request brings, of `most` bytes at most, and of `plain` besides the ground of a track. */
export function body(req, most, plain = Infinity) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0;
    const stop = (code, text) => { reject(new Answer(code, { error: text })); req.removeAllListeners('data'); req.resume(); };
    if (Number(req.headers['content-length']) > most) { stop(413, tooLarge(most)); return; }
    req.on('data', (c) => { size += c.length; if (size > most) stop(413, tooLarge(most)); else parts.push(c); });
    req.on('end', () => { try { const b = Buffer.concat(parts); if (besides(b) > plain) { stop(400, 'This is not a track as the game saves it. Open it in the lab editor, save it there, then send it again.'); return; } const v = JSON.parse(b.toString('utf8')); if (v && typeof v === 'object') resolve(v); else throw new Error(); } catch { reject(new Answer(400, { error: 'The request did not arrive whole. Try again.' })); } });
    req.on('error', () => reject(new Answer(400, { error: 'The request did not arrive whole. Try again.' })));   // whoever sent it is gone, so nobody reads this
  });
}

export class Api {
  constructor(parts) {
    Object.assign(this, parts);
    this.room = new Room(...ROOM.coming); this.leaving = new Room(...ROOM.leaving); this.weights = new WeakMap();
    this.labs = rebuildIndex(this.root, false).then((r) => new Map(r.labs.map((l) => [l.id, l])));
  }

  _switch(name) { return this.store.setting(name, SWITCHES[name]); }
  _cookie(name, value, age, path = '/') { return `${name}=${value}; Path=${path}; Max-Age=${age}; HttpOnly; SameSite=Lax${this.config.secure ? '; Secure' : ''}`; }
  /** A no() that also puts on record what was refused, and in a word why. */
  _refusing(ask, type) { return (why, ...answer) => { this._did(ask, type, { why }); no(...answer); }; }
  _limit(what, who, text) { if (!this.limits.take(what, who)) no(429, text); }

  /**
   * Put on record what somebody did here. ask: who asked, from handle(); more: the account when it is another one by now, or the
   * game it is about; once: it may be told again, and is to be there once. One address gets only so much on record: what costs a
   * player nothing must not push out what others did.
   */
  _did({ who, key, me, guest, ours }, type, data = {}, { account = me, game, once } = {}) {
    if (!this.limits.take('note', who)) return;
    const { visit, robot } = key ? tabOf(key, ours) : {};
    if (robot) this.activity.note('visit', { id: visit, robot });
    this.activity.note('event', { type, visit, account: account?.who, guest, game, data, once });
  }

  /**
   * guest: the browser as the record knows it by the cookie it sent, or ''. gpc: it asks sites not to follow it (Global Privacy
   * Control), which counts as a no whatever else was said, so then the cookie is not used. ours: see tabOf. The page says in a header which of its tabs asks.
   */
  async handle(req, url, { who, token, browser, guest: cookie = '', gpc = false, ours = false }) {
    const p = url.pathname.split('/').slice(2), m = req.method, me = this.store.who(token), tab = String(req.headers['x-low-range-tab'] || ''), ask = { req, url, who, token, browser, me, guest: gpc ? '' : cookie, cookie, gpc, ours, key: KEY.test(tab) ? tab : '' };
    if (url.pathname.startsWith('/auth/')) return m === 'GET' ? this._auth(p, ask) : no(405, 'This address can only be opened.');
    const at = `${m} ${p[0]}${p.length > 1 ? '/:' : ''}${p[2] ? `/${p[2]}` : ''}`;
    if (p.length <= 3) switch (at) {
      case 'GET online': return this._online(ask);
      case 'GET labs': return { body: { writable: false } };   // the page asks this to find a dev server, which this is not
      case 'GET games': return { body: { games: this.online.list() } };
      case 'POST games': return this._newGame(await body(req, 4096), ask);
      case 'GET games/:': { const g = this._game(p[1]); return { body: { ...Online.card(g), tuning: g.tuning } }; }   // tuning: the numbers this game is played with, for the page to drive by the same
      case 'GET games/:/track': { const g = this._game(p[1]); return this._ground(this._weight(g.def), () => `{"track":${JSON.stringify(g.track)},"def":${JSON.stringify(g.def)}}`, ask); }
      case 'GET library': return this._library(url.searchParams);
      case 'GET tracks': return { body: { tracks: me ? this.store.tracksOf(me.id).map((t) => this._mine(t)) : [] } };
      case 'POST tracks': return this._save(req, ask);
      case 'GET tracks/:': { const t = this._track(p[1], me); const v = this._version(t, me); return { body: { ...this._seen(t, v), version: v } }; }
      case 'GET tracks/:/file': { const t = this._track(p[1], me); const v = this._version(t, me); return this._ground(this.store.bytes(t.id, v), () => this.store.file(t.id, v), ask); }
      case 'POST tracks/:': return this._change(p[1], await body(req, 4096), ask);
      case 'DELETE tracks/:': { const t = this._own(p[1], ask); this.store.deleteTrack(t.id); this._did(ask, 'track deleted', { track: t.id, name: t.name }); this.online.endBarred(); return { body: { ok: true } }; }
      case 'POST tracks/:/report': return this._report(p[1], await body(req, 4096), ask);
      case 'POST leave': if (token) this.store.endSession(token); if (me) this._did(ask, 'signed out'); return { body: { ok: true }, cookies: [this._cookie('lr_session', '', 0)] };
      case 'DELETE account': {   // the cookie goes in any case; but who has no account does not write to the record without a limit
        if (me) this._forget(ask); this.online.endBarred();
        return { body: { ok: true }, cookies: [this._cookie('lr_session', '', 0), ...(me || this.limits.take('follow', who) ? this._unfollow(ask) : [this._cookie('lr_guest', '', 0)])] };
      }
      case 'POST visit': this._limit('visit', who, TOO_MUCH); return this._visit(await body(req, REPORT), ask);
      case 'POST follow': return this._follow(await body(req, 4096), ask);
      case 'POST results': return this._results(await body(req, 4096), ask);
      default:
    }
    return no(404, 'The server has nothing at this address.');
  }

  /** tuning: the numbers a page drives alone with (src/tuning.js). activity: what the page needs to know about the record: how many days it is kept, and whether this browser is recognised when it comes back. null when there is none. */
  _online(ask) {
    const { config, activity } = this, { who, me, guest, gpc, cookie } = ask, useless = cookie && (gpc || !activity.on);
    return { cookies: useless && this.limits.take('follow', who) ? this._unfollow(ask) : undefined, body: { activity: activity.on ? { days: config.activityDays, follow: guest !== '', gpc } : null, online: true, draining: this.online.draining, games: this._switch('games') === 'on', uploads: this._switch('uploads') === 'on', contact: this.online.contact, tuning: this.tuning.numbers, notice: this._switch('notice'), invite: config.invites.length > 0, mods: this.mods, signIn: this.signIn.offered, reasons: WHY, me: me ? { name: me.name, signedIn: me.signedIn, results: me.shown } : null } };
  }

  /** What was done in this tab before signing in is theirs too, and goes with the account. */
  _forget({ me, key, guest }) {
    this.store.forget(me.id); this.online.named(me.id);
    if (key) this.activity.note('visit', { id: tabOf(key).visit, account: me.who, guest });
    this.activity.note('erase', { player: `a:${me.who}` });
  }

  // --- the record of activity: what pages tell for it, and who may be recognised in it

  /**
   * What a page tells of itself and, when somebody drives alone in it, of the drive: src/report.js. It says so again until it has
   * an answer, and nothing is kept here about what came already, for the next report may go to another server: the record sorts it out.
   * One address gets only so much of what adds up, however many tabs and drives it claims to have, or it would push out what others did.
   */
  async _visit(b, ask) {
    const { activity } = this, { who, me, key, guest, ours, req } = ask;
    if (!activity.on) no(404, 'This server keeps no record of activity.');
    const r = key ? readReport(b) : null;
    if (!r) no(400, 'The server can make nothing of this report. Load the page again.');
    if (!this.limits.take('told', who, weigh(r.drive))) no(429, TOO_MUCH);
    const { visit, robot } = tabOf(key, ours), now = Date.now(), d = r.drive;
    activity.note('visit', { id: visit, account: me?.who, guest, robot, ...deviceOf(req.headers['user-agent']), graphics: r.graphics, fps: r.fps, delay: r.delay, loaded: r.loaded, name: d?.name });
    for (const e of r.errors) this._did(ask, 'page error', { ...e, page: r.page }, { once: true });
    if (!d) return { body: { ok: true } };
    // Its name in the record comes from the key of the tab, which only the tab knows: so nobody can write into the drive of another.
    const id = fingerprint('drive', `${key} ${d.number}`), track = await this._driven(d.track, me), when = ({ ago, ...x }) => ({ at: Math.round(now - ago * 1000), ...x });
    if (track) activity.note('drive', { id, visit, name: d.name, car: d.car, kit: d.kit, ...track, page: true, began: Math.round(now - d.age * 1000) });
    for (const p of d.pieces.length ? d.pieces : [{}]) activity.note('tally', { drive: id, totals: d.totals, ...p, events: p.events?.map(when), runs: p.runs?.map(when) });
    if (d.left) activity.note('driveover', { drive: id, why: 'left' });
    return { body: { ok: true } };
  }

  /**
   * The track somebody drives alone on, as the record names it. Of the open world, version 1 is one that was changed in that
   * browser. null for a shared track that is not to be had: a drive that is known goes on without it, a new one is not begun.
   */
  async _driven({ kind, id, version, name }, me) {
    const labs = await this.labs;
    if (kind === 'world') return { kind, track: '', version: Math.min(1, version), trackName: 'Open world' };
    if (kind === 'lab' && labs.has(id)) return { kind, track: id, version: 0, trackName: labs.get(id).name };
    if (kind !== 'shared') return { kind: 'own', track: '', version: 0, trackName: name || 'A lab of their own' };
    const t = this._find(id, me);
    if (!t || !this.store.get('SELECT 1 FROM versions WHERE track = ? AND version = ?', id, version)) return null;
    return { kind, track: id, version, trackName: version === t.version ? t.name : this.store.words(id, version).name };
  }

  /**
   * May this browser be recognised when it comes back? Only a yes sets the cookie, with a new value each time: one that was
   * taken back is never recognised again. A no leaves nothing here but that somebody said it.
   */
  _follow(b, ask) {
    const { who, me, key, gpc, ours } = ask;
    if (typeof b.follow !== 'boolean') no(400, 'The request does not say yes or no. Load the page again.');
    this._limit('follow', who, 'This was changed many times in a short time. Wait a few minutes, then try again.');
    const yes = b.follow && !gpc && this.activity.on, cleared = this._unfollow(ask);
    if (!yes) { this._did({ ...ask, me: null, guest: '' }, 'follow no'); return { body: { follow: false }, cookies: cleared }; }
    const token = secret(), guest = fingerprint('guest', token);
    if (key) this.activity.note('visit', { id: tabOf(key, ours).visit, account: me?.who, guest });
    this._did({ ...ask, guest }, 'follow yes');
    return { body: { follow: true }, cookies: [this._cookie('lr_guest', token, YEAR)] };
  }

  /** May game mods keep this player's results here and show them to others with the driver's name? Only for whoever is signed in, for only they can take it back from anywhere. */
  _results(b, ask) {
    const { who, me } = ask;
    if (typeof b.show !== 'boolean') no(400, 'The request does not say yes or no. Load the page again.');
    if (!me?.signedIn) no(403, 'Sign in first, under Track, My tracks. Only then can your results be yours the next time you come.', { signIn: true });
    if (me.banned || me.shown === 'barred') no(403, 'Whoever runs this server took your results out of the tables. Write to them if that is a mistake: the Terms say how.');
    this._limit('follow', who, 'This was changed many times in a short time. Wait a few minutes, then try again.');
    const answer = b.show ? 'yes' : 'no';
    if (me.shown !== answer) { this.store.show(me.id, answer); this.online.named(me.id); this._did(ask, b.show ? 'results yes' : 'results no'); }
    return { body: { results: answer } };
  }

  /** Recognise this browser no longer, nor what it did before. Returns the cookies to send for that: none when it has none. */
  _unfollow({ cookie }) {
    if (!cookie) return [];
    this.activity.note('unlink', { guest: cookie });
    return [this._cookie('lr_guest', '', 0)];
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
    let track, def = null, own = false;
    if (kind === 'world') track = { kind, id: '', name: 'Open world' };
    else if (kind === 'lab') {
      if (!(await this.labs).has(id)) no('no track', 404, 'There is no such track.');
      def = await readLab(this.root, id); track = { kind, id, name: def.name };
    } else if (kind === 'shared') {
      const t = this._find(id, me) || no('no track', 404, NO_TRACK), version = this._version(t, me);
      def = checkLab(JSON.parse(this.store.file(t.id, version))); track = { kind, id: t.id, version, name: def.name, author: t.author }; own = !!me && t.account === me.id;
    } else no('no track', 400, 'Pick a track for the game.');
    const drivers = Number.isInteger(b.drivers) ? Math.max(1, Math.min(MAX_DRIVERS, b.drivers)) : MAX_DRIVERS;
    const g = this.online.open({ track, def, own, drivers, contact: b.contact !== false, damage: b.damage !== false, listed: b.listed === true, mods: Array.isArray(b.mods) ? b.mods.filter((x) => typeof x === 'string').slice(0, 8) : [], maker: { visit: key ? tabOf(key).visit : '', account: me?.who, guest } });
    if (!g) { this.store.count('games refused'); no('busy', 503, 'The server is full just now. Try again in a few minutes, or join a game.'); }
    if (kind === 'shared') this.store.run('UPDATE tracks SET plays = plays + 1 WHERE id = ?', id);
    this._did(ask, 'game made', {}, { game: g.id });
    return { code: 201, body: Online.card(g) };
  }

  // --- tracks

  /** A track this player may see: their own, or one that is shared. null for any other. */
  _find(id, me) {
    const t = ID.test(String(id)) ? this.store.track(id) : null;
    return t && ((me && t.account === me.id) || (!t.hidden && isShared(t))) ? t : null;
  }
  _track(id, me) { return this._find(id, me) || no(404, NO_TRACK); }

  /** The version of it to drive: the newest for its maker. Everyone else gets the approved one, once there is one. */
  _version(t, me) { return (me && t.account === me.id) || !t.listed ? t.version : t.listed; }

  _own(id, ask) { const { me } = ask, t = ID.test(String(id)) ? this.store.track(id) : null; return t && me && t.account === me.id ? t : this._refusing(ask, 'track refused')('not theirs', 404, 'This track is not yours, or it is gone. Tracks belong to the browser they were saved in, until you sign in.'); }

  /** Bytes of a game's ground as it is sent. Worked out once, for it means writing all of it down. */
  _weight(def) { if (!def) return 0; if (!this.weights.has(def)) this.weights.set(def, Buffer.byteLength(JSON.stringify(def))); return this.weights.get(def); }

  /** The ground of a track or a game, which can be megabytes: as the text it is, and only so much of it for one address. n: its bytes; read(): the text, asked for only when it may be sent. gone: to be called when it has left, or whoever asked has. */
  _ground(n, read, { who }) {
    if (!this.leaving.take(who, n)) { this.limits.hit('loading'); no(503, 'Many tracks are being loaded just now. Load the page again in a minute.'); }
    if (!this.limits.take('down', who, n)) { this.leaving.give(who, n); no(429, 'Many large tracks were loaded from here in a short time. Wait a few minutes, then load the page again.'); }
    const gone = () => this.leaving.give(who, n);
    try { return { text: Buffer.from(read()), gone }; } catch (e) { gone(); throw e; }
  }

  /** What anyone may know of a track. Its name is that of the version they get, too: a new name has yet to be approved. */
  _seen(t, version = t.version) {
    const { name, tip } = version === t.version ? t : this.store.words(t.id, version);
    return { id: t.id, name, tip, author: t.author, plays: t.plays, listed: t.listed > 0 };
  }
  _mine(t) {
    const v = t.facts ? t : { ...t, ...this.store.get('SELECT facts, proof FROM versions WHERE track = ? AND version = ?', t.id, t.version) }, facts = JSON.parse(v.facts);
    return { ...this._seen(t), version: t.version, sharing: t.sharing, listing: t.listing, inLibrary: t.listed, note: t.note, hidden: t.hidden, lanes: facts.lanes, proof: v.proof };
  }

  /** Everything that can be said without the track is said before it is read. */
  async _save(req, ask) {
    const { who, me } = ask, no = this._refusing(ask, 'track refused'), size = Number(req.headers['content-length'] ?? LIMITS.bytes);   // who does not say how much is coming is taken to send the most
    if (!(size <= LIMITS.bytes)) no('too large', 413, `This track has ${mega(size)}, and a shared track may have ${mega(LIMITS.bytes)}. The more of its ground is shaped, the larger it is: use a smaller pad, or shape less of it.`);
    if (this._switch('uploads') !== 'on') no('switched off', 503, 'No tracks can be saved on the server just now. Yours is kept in this browser.');
    if (me?.banned) no('banned', 403, 'This account may not save tracks.');
    if (this.store.size() + size > ROOM.all) no('no room', 503, 'The server has no room for more tracks just now. Yours is kept in this browser. Tell whoever runs the server, then try again later.');
    if (!this.room.take(who, size)) no('many at once', 503, 'Many tracks are on their way to the server just now. Try again in a minute.');
    try {
      if (!this.limits.take('upload', who)) no('too many', 429, 'You have saved many tracks in a short time. Try again in an hour.');
      if (!this.limits.take('sent', who, size)) no('too much', 429, 'You have saved many large tracks in a short time. Try again in an hour.');
      return await this._take(await body(req, LIMITS.bytes, PLAIN), ask, no);
    } finally { this.room.give(who, size); }
  }

  /** Check a track that has arrived, and keep it. */
  async _take(b, ask, no) {
    const { me } = ask;
    const id = b.id ? this._own(b.id, ask).id : null;
    if (!id && me && this.store.get('SELECT count(*) AS n FROM tracks WHERE account = ?', me.id).n >= ROOM.tracks) no('has the most there can be', 409, `You have ${ROOM.tracks} tracks on the server, which is the most there can be. Delete one first.`);
    /** Is there room for it beside what the account has? Asked before the check, which takes long, and after it. */
    const fits = (account, def) => {
      const has = this.store.held(account.id, id), more = Buffer.byteLength(typeof def?.data === 'string' ? def.data : '');
      if (has + more > ROOM.bytes) no('has the most bytes there can be', 409, `Your other tracks on the server have ${mega(has)} and this one has ${mega(more)}, and together they may have ${mega(ROOM.bytes)}. Delete one first.`);
    };
    if (me) fits(me, b.def);
    let got;
    try { got = await this.checker.check(b.def); } catch (e) { if (!e.friendly) throw e; this.store.count('tracks refused'); no(e.message.slice(0, 200), e.busy ? 503 : 422, e.message); }
    this.measurer.clean(got.def);
    let account = me, cookies;
    if (!account) { const g = this.store.guest(''); account = g.account; cookies = [this._cookie('lr_session', g.token, YEAR)]; }
    // The track may have been deleted while it was checked.
    const had = id && this._own(id, ask); fits(account, got.def);
    const t = this.store.saveTrack(account.id, clean(b.author, 24) || 'Somebody', got.def, got.facts, id, ROOM.bytes);
    this.store.count('tracks saved'); if (t.version !== had?.version) this._did(ask, 'track saved', { track: t.id, name: t.name, version: t.version }, { account });
    return { code: 201, body: this._mine(t), cookies };
  }

  /** Share a track by link or not, or put it forward for the library. */
  _change(id, b, ask) {
    const { me } = ask, t = this._own(id, ask), { store } = this, no = this._refusing(ask, 'track refused');
    const set = (what, sql) => { if (store.run(`UPDATE tracks SET ${sql}`, t.id).changes) this._did(ask, what, { track: t.id, name: t.name }); };   // told only when it changed something
    const withdraw = () => set('track withdrawn', "listing = 'none', listed = 0 WHERE id = ? AND (listed > 0 OR listing <> 'none')");
    if (b.sharing === 'link') set('track shared', "sharing = 'link' WHERE id = ? AND sharing <> 'link'");
    else if (b.sharing === 'private') { set('track private', "sharing = 'private' WHERE id = ? AND sharing <> 'private'"); withdraw(); this.online.endBarred(); }   // the games that others made on it end, as the terms say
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
