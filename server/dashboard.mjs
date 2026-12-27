// The dashboard at /admin/, for whoever runs the server: who may in, what is handed out, and the questions it asks of the
// record of activity. It only looks: nothing in the record or in the game can be changed from here. The page itself is in
// server/dashboard/. Without ADMIN_TOKEN there is no dashboard, and server.mjs does not ask here at all.
//
// The token goes in once, by a form. For it the browser gets the cookie lr_admin, which holds for twelve hours and says so
// itself: the time it ends, signed with a key made from the token. So it holds with both servers while one takes over from the
// other, and another token ends every session. Only the sessions that were left early have to be known: they are in the
// settings of the store, which both servers read. A script sends the token with each request instead (Authorization: Bearer). Another way of signing in would take the place of _guard() and _enter().
//
//   GET  /admin/               the page, its files, and those of the game's it draws maps with. They hold no secrets, so they need no token
//   POST /admin/enter          { token }: the cookie
//   POST /admin/leave          the session ends, for every copy of the cookie, and the cookie is taken back
//   GET  /admin/data/status    how the record is doing, and which server this is. Works when the record does not
//   GET  /admin/data/ground    ?kind=lab|shared&id=&version=: the lab file of a track, to draw its ground
//   GET  /admin/data/<name>    one of the questions of activityStore.mjs, with its params in the address
//
// What says no is { error }, fit to be shown as it is.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { readFiles } from './files.mjs';
import { Answer, body } from './api.mjs';
import { ASKED } from './activityStore.mjs';
import { labFromText } from '../src/lab.js';

const HOURS = 12;                                          // a session holds
const LEFT = 'admin left';                                 // the setting with the sessions that were left, by the time each would have ended
const GAME = /^\/(src|labs|vendor|vehicles)\//;            // what the page needs of the game: Caddy serves nothing else at the root
const JSON_TYPE = 'application/json; charset=utf-8';
const RULES = ["default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'self' blob:", "img-src 'self' data: blob:", "frame-ancestors 'none'", "form-action 'self'", "base-uri 'none'"].join('; ');   // blob: a lab is unpacked through one
const HEADERS = { 'Content-Security-Policy': RULES, 'Cross-Origin-Resource-Policy': 'same-origin' };

const no = (code, error, more = {}, headers = {}) => { throw Object.assign(new Answer(code, { error, ...more }), { headers }); };
const salt = crypto.randomBytes(32), sum = (text) => crypto.createHmac('sha256', salt).update(text).digest();
/** Are two texts the same? Takes as long for a near miss as for a wild guess, and tells nothing of how long either is. */
const same = (a, b) => crypto.timingSafeEqual(sum(a), sum(b));
const wait = (seconds) => (seconds < 90 ? `${Math.max(10, Math.ceil(seconds / 10) * 10)} seconds` : `${Math.ceil(seconds / 60)} minutes`);

export class Dashboard {
  /** root: the project. files: what the game hands out (files.mjs). limits: needs a rule 'admin' for wrong tries. */
  static async open({ root, files, ...parts }) {
    const dir = path.join(root, 'server', 'dashboard'), own = await readFiles(dir, await fs.readdir(dir));
    for (const [p, f] of files) if (GAME.test(p)) own.set(p, f);
    return new Dashboard({ ...parts, files: own });
  }

  constructor({ config, store, activity, limits, files, now = () => Date.now() }) {
    Object.assign(this, { config, store, activity, limits, files, now });
    this.key = crypto.createHmac('sha256', config.adminToken).update('low-range lr_admin').digest();
  }

  /**
   * Answer a request to /admin or below. who: the address, for the limit on wrong tries. session: the cookie lr_admin.
   * fromPage: it was sent by a page of this very server. Returns { code, body, type, headers }, { file, headers }, or null when there is nothing there.
   */
  async handle(req, { url, who, session, fromPage }) {
    try { return await this._handle(req, url, who, session, fromPage); } catch (e) {
      if (!(e instanceof Answer)) throw e;
      return this._json(e.body, e.code, e.headers);
    }
  }

  async _handle(req, url, who, session, fromPage) {
    const p = url.pathname.slice('/admin'.length), m = req.method;
    if (p === '/enter' || p === '/leave') {
      if (m !== 'POST') no(405, 'This address is for the dashboard\'s own form. Open /admin/ instead.', {}, { Allow: 'POST' });
      if (!fromPage) no(403, 'This can only be done from the dashboard\'s own page. Open /admin/ and try again there.');
      return p === '/enter' ? this._enter((await body(req, 4096)).token, who) : this._leave(session);
    }
    if (p.startsWith('/data/')) {
      this._guard(req, who, session);
      if (m !== 'GET') no(405, 'This address can only be read.', {}, { Allow: 'GET' });
      return this._data(p.slice('/data/'.length), Object.fromEntries(url.searchParams));
    }
    if (m !== 'GET' && m !== 'HEAD') return null;
    // Relative, for the proxy may have taken a folder off the front of the address (/a/, /b/) that the browser has to keep.
    if (!p) return { code: 302, body: 'The dashboard is at /admin/.', type: 'text/plain; charset=utf-8', headers: { ...HEADERS, Location: `admin/${url.search}` } };
    const file = this.files.get(p);
    return file ? { file, headers: HEADERS } : null;
  }

  _json(value, code = 200, headers = {}) { return { code, body: JSON.stringify(value), type: JSON_TYPE, headers: { ...HEADERS, ...headers } }; }

  // --- who may in

  _cookie(value, age) { return `lr_admin=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Strict${this.config.secure ? '; Secure' : ''}`; }
  _sign(until) { return crypto.createHmac('sha256', this.key).update(until).digest('base64url'); }

  /** Is this a cookie from _enter(), of a session that is not over? */
  _valid(session) {
    const [, until, signed] = /^(\d{13})\.([\w-]{43})$/.exec(session) || [];
    return !!until && same(signed, this._sign(until)) && Number(until) > this.now() && !this._left().includes(until);
  }
  _left() { return this.store.setting(LEFT).split(',').filter((until) => Number(until) > this.now()); }

  /** Only a session that holds is written down, so nobody else can make the list longer. */
  _leave(session) {
    if (this._valid(session)) this.store.set(LEFT, [...this._left(), session.split('.')[0]].join());
    return this._json({ ok: true }, 200, { 'Set-Cookie': this._cookie('', 0) });
  }

  /** Is it the token? Every wrong one counts, and after some of them nobody at that address gets a try for a while: not with the right one either, or guessing would pay all the same. */
  _token(given, who) {
    const seconds = this.limits.wait('admin', who);
    if (seconds) no(429, `There were too many wrong tries from your address. Wait ${wait(seconds)}, then try again. Whoever is signed in already can go on.`, {}, { 'Retry-After': String(seconds) });
    if (typeof given === 'string' && same(given.trim(), this.config.adminToken)) return;
    this.limits.take('admin', who);
    no(401, 'This is not the admin token. Copy it once more from ADMIN_TOKEN in the server\'s settings, all of it. If it was changed there, the server has to be started again before the new one counts.');
  }

  _enter(token, who) {
    this._token(token, who);
    const until = String(this.now() + HOURS * 3600e3);
    return this._json({ ok: true }, 200, { 'Set-Cookie': this._cookie(`${until}.${this._sign(until)}`, HOURS * 3600) });
  }

  _guard(req, who, session) {
    if (session && this._valid(session)) return;
    const [, token] = /^Bearer +(.+)$/i.exec(req.headers.authorization || '') || [];
    if (token) this._token(token, who);
    else no(401, session ? 'Your session has run out, or the admin token was changed. Sign in again.' : 'Sign in with the admin token first.');
  }

  // --- what may be asked

  async _data(name, params) {
    if (name === 'status') return this._json(this._status());
    if (name === 'ground') return this._ground(params);
    if (!ASKED.includes(name)) no(404, 'The dashboard has nothing at this address. Load the page again: it may be from an older version of the server.');
    try { return this._json(await this.activity.ask(name, params)); } catch (e) {
      if (!e.friendly) throw e;
      return no(e.wrong ? 400 : 503, e.message, e.wrong ? {} : { trouble: this.activity.trouble });
    }
  }

  _status() {
    const { on, trouble, days, dropped } = this.activity, { site, slot, version } = this.config;
    return { on, trouble, days, dropped, site, slot, version, now: this.now() };
  }

  /** The lab file of a track, as buildLab wants it once checkLab has seen it. Also of tracks that are private or taken down: what was driven there has to be looked at all the same. */
  _ground({ kind, id = '', version = '' }) {
    if (kind === 'lab') {
      const f = id !== 'index' && this.files.get(`/labs/${id}.js`);
      if (!f) no(404, 'This lab is no longer part of the game, so its ground cannot be drawn. What was driven there can.');
      return this._json(labFromText(f.body.toString('utf8')));
    }
    if (kind !== 'shared') no(404, kind === 'own' ? 'The ground of a lab that a player has only in the browser never reached the server, so it cannot be drawn. What was driven there can.' : 'Only the ground of a lab or of a shared track is kept on the server. Ask with kind=lab or kind=shared.');
    if (version && !/^\d{1,9}$/.test(version)) no(400, '"version" has to be a whole number. Leave it out for the newest.');
    const t = this.store.track(id);
    if (!t) no(404, 'This track was deleted by its maker, so its ground cannot be drawn. What was driven there can.');
    const v = this.store.version(id, Number(version) || t.version);
    if (!v) no(404, `Version ${version} of this track is no longer kept, for its maker has saved many since. Its ground cannot be drawn, but what was driven there can.`);
    return { ...this._json(null), body: v.def };
  }
}
