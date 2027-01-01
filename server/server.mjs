// The game server: hands out the page, runs the games, keeps the tracks. For the public internet, behind a proxy that
// does the encryption (see deploy/README.md). The dev server is another one (tools/serve.mjs), and must stay at home.
// Run: node server/server.mjs      settings come from the environment, see config.mjs
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readConfig, ROOT } from './config.mjs';
import { Store, SWITCHES, isShared } from './store.mjs';
import { Online } from './online.mjs';
import { Checker } from './check.mjs';
import { Measurer } from './measure.mjs';
import { SignIn } from './signin.mjs';
import { Limits, place } from './limits.mjs';
import { readFiles, policy } from './files.mjs';
import { pages } from './pages.mjs';
import { Api, Answer, ROOM } from './api.mjs';
import { Activity, fingerprint } from './activity.mjs';
import { Meters, groupOf } from './meters.mjs';
import { Errors } from './errors.mjs';
import { Dashboard } from './dashboard.mjs';
import { Tuning, FILE as TUNING } from './tuning.mjs';
import { upgrade, refuse } from '../tools/ws.mjs';
import { rebuildIndex as readMods } from '../tools/mods.mjs';
import { guard } from '../tools/modRooms.mjs';

// How many in how many seconds, for one address. Of what it sends as tracks (sent) and loads as ground (down), how many bytes.
const LIMITS = { request: [600, 60], game: [12, 600], upload: [12, 3600], sent: [40e6, 3600], down: [150e6, 600], report: [10, 3600], sign: [20, 600], line: [60, 60], note: [120, 1200], visit: [40, 120], told: [600, 1200], come: [120, 1200], did: [1800, 1200], follow: [30, 600], admin: [10, 600] };
const JSON_TYPE = 'application/json; charset=utf-8';
const SENDING = 90e3;                    // ms a request may take to arrive: the largest track at half a megabit a second
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** say: where the server prints what goes wrong. It goes on record as well. */
export async function start(config, { root = ROOT, say: print = console.error } = {}) {
  // Which game mods are offered (MODS, see config.mjs; a config without `mods` offers all). A name that is no mod stops the start, before anything is opened:
  // a slip of the pen would otherwise switch off a mod that was meant to be on, and nobody would be told.
  const there = (await readMods(root, false)).mods, unknown = (config.mods || []).filter((id) => !there.some((m) => m.id === id));
  if (unknown.length) throw Object.assign(new Error(`MODS is "${config.mods.join(',')}", but there is no game mod called ${unknown.map((id) => `"${id}"`).join(' or ')}. The game mods are: ${there.map((m) => m.id).join(', ') || 'none'}. Set MODS to names from that list with commas between them, or to none for a server without game mods, or leave it out to offer them all. Then start the server again.`), { friendly: true });
  const mods = there.filter((m) => !config.mods || config.mods.includes(m.id)), limits = new Limits(LIMITS);
  const store = new Store(path.join(config.data, 'low-range.db'));
  const files = await readFiles(root), rules = policy(files.get('/index.html').body.toString('utf8'), config.site), texts = pages(config);
  const activity = new Activity({ file: path.join(config.data, 'activity.db'), days: config.activityDays, slot: config.slot, version: config.version, say: (text) => print(text) });   // not on record: what is wrong with the record cannot go into it
  const errors = new Errors({ print, activity, root, count: () => meters.count('errors') }), { say } = errors;
  const meters = new Meters({ activity, data: config.data, say });
  limits.hit = (what) => meters.count(`limited ${what}`);
  meters.look('What went wrong', () => errors.flush());
  const online = new Online({
    config, root, mods: mods.map((m) => m.id), say, activity, meters, limits, store, tuning: () => tuning.numbers,
    count: (what, n) => { try { store.count(what, n); } catch (e) { say('Not counted:', e.message); } },
    // A track may be offered to everyone once its maker has driven it to a finish here.
    ran({ game, driver, run }) { if (run.outcome === 'cleared' && game.track.kind === 'shared' && driver.account && store.track(game.track.id)?.account === driver.account) store.prove(game.track.id, game.track.version, run.time, driver.car); },
    // A game on a player's track goes on for as long as the track is shared. One that its own maker made does so in any case: a track that is private is driven there, to prove it for the library.
    may: (g) => { if (g.track.kind !== 'shared') return true; const t = store.track(g.track.id); return !!t && !t.hidden && (g.own || isShared(t)); },
  });
  const tuning = new Tuning(path.join(config.data, TUNING), say); await tuning.look();
  const checker = new Checker({ say, took: (ms) => meters.gauge('check ms', ms) }), signIn = new SignIn({ config, store });
  const measurer = new Measurer({ store, mods, root, say, may: () => !online.draining });   // a server that is replaced leaves it to the new one
  const api = new Api({ config, root, store, online, checker, measurer, signIn, limits, mods, activity, tuning, say });
  const dashboard = config.adminToken ? await Dashboard.open({ root, config, store, activity, limits, files }) : null;   // none is as good as an address that is not there
  const own = new Set([new URL(config.site).host, `localhost:${config.port}`, `127.0.0.1:${config.port}`]);

  /** The address a request comes from. Only the proxy named in BEHIND_PROXY is believed when it names another. */
  const from = (req) => {
    const near = req.socket.remoteAddress || '';
    if (!config.proxies.has(near)) return near;
    return String(req.headers['x-forwarded-for'] || near).split(',').pop().trim();
  };
  const cookie = (req, name) => { for (const c of String(req.headers.cookie || '').split(';')) { const i = c.indexOf('='); if (i > 0 && c.slice(0, i).trim() === name) return c.slice(i + 1).trim(); } return ''; };
  /** A browser that asks sites not to follow it (Global Privacy Control). */
  const gpc = (req) => req.headers['sec-gpc'] === '1';
  /** A browser that agreed to be recognised, as the record of activity knows it, or ''. */
  const guest = (req) => { const g = cookie(req, 'lr_guest'); return /^[\w-]{16,100}$/.test(g) ? fingerprint('guest', g) : ''; };
  /** From this very computer, and not through a proxy on it. */
  const near = (req) => LOOPBACK.has(req.socket.remoteAddress) && !req.headers['x-forwarded-for'];
  /** Whoever runs the server, who is believed when robots drive (load.mjs): from here, or from afar with the admin token. */
  const ours = (req) => near(req) || (config.adminToken !== '' && fingerprint('token', String(req.headers.authorization || '')) === fingerprint('token', `Bearer ${config.adminToken}`));
  const sameOrigin = (req) => { try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; } };

  /** A request that changes something, sent by a page of ours. */
  const fromPage = (req) => sameOrigin(req) && (req.method === 'DELETE' || /^application\/json\b/.test(req.headers['content-type'] || ''));

  const headers = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', ...(config.secure ? { 'Strict-Transport-Security': 'max-age=15552000' } : {}) };
  const answer = (req, res, code, body, type, more = {}) => {
    if (res.headersSent) return;
    res.writeHead(code, { ...headers, 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', ...more });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
  /** One of the files read at the start, or word that the browser has it already. */
  const hand = (req, res, f, more = {}) => {
    const all = { ...more, 'Cache-Control': 'no-cache', ETag: f.etag };
    if (String(req.headers['if-none-match'] || '').replace(/W\/|-(gzip|zstd|br)/g, '') === f.etag) { res.writeHead(304, { ...headers, ...all }); return res.end(); }
    return answer(req, res, 200, f.body, f.type, all);
  };
  const json = (req, res, code, value, more) => answer(req, res, code, JSON.stringify(value), JSON_TYPE, more);

  const server = http.createServer({ requestTimeout: SENDING, headersTimeout: 15000, maxHeaderSize: 16384 }, async (req, res) => {
    // 'close' comes after the whole answer, and also when whoever asked does not wait for it.
    if (meters.on) { const t0 = performance.now(), group = groupOf(req.url); res.once('close', () => meters.request(group, res.headersSent ? res.statusCode : 0, performance.now() - t0)); }
    const who = place(from(req));
    try {
      if (!own.has(req.headers.host)) return answer(req, res, 421, 'This server does not answer at this address.', 'text/plain; charset=utf-8');
      let url; try { url = new URL(req.url, config.site); } catch { return answer(req, res, 400, 'That address is not valid.', 'text/plain; charset=utf-8'); }
      const p = url.pathname;
      if (p === '/healthz') {
        const well = online.workers.every((w) => w.up);
        return json(req, res, well ? 200 : 503, { ok: well, ...(near(req) ? { draining: online.draining, games: online.games.size, drivers: online.drivers, workers: online.workers.map((w) => w.load), memory: Math.round(process.memoryUsage.rss() / 1e6) } : {}) });
      }
      if (!limits.take('request', who)) return json(req, res, 429, { error: 'Too many requests. Wait a minute, then try again.' }, { 'Retry-After': '30' });
      if (p.startsWith('/api/') || p.startsWith('/auth/')) {
        if (req.method !== 'GET' && !fromPage(req)) throw new Answer(403, { error: 'This can only be done from the game\'s own page.' });
        const r = await api.handle(req, url, { who, token: cookie(req, 'lr_session'), browser: cookie(req, 'lr_signin'), guest: guest(req), gpc: gpc(req), ours: ours(req) });
        if (r.to) { res.writeHead(303, { ...headers, Location: r.to, 'Cache-Control': 'no-store', ...(r.cookies ? { 'Set-Cookie': r.cookies } : {}) }); return res.end(); }
        if (r.text) { if (res.closed) r.gone(); else { const late = setTimeout(() => res.destroy(), ROOM.taking); res.once('close', () => { clearTimeout(late); r.gone(); }); } }
        return answer(req, res, r.code || 200, r.text ?? JSON.stringify(r.body), JSON_TYPE, r.cookies?.length ? { 'Set-Cookie': r.cookies } : {});
      }
      if (dashboard && /^\/admin(\/|$)/.test(p)) {
        const r = await dashboard.handle(req, { url, who, session: cookie(req, 'lr_admin'), fromPage: fromPage(req) });
        if (r) return r.file ? hand(req, res, r.file, r.headers) : answer(req, res, r.code, r.body, r.type, r.headers);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return answer(req, res, 405, 'This address can only be read.', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' });
      if (texts[p]) return answer(req, res, 200, texts[p], 'text/html; charset=utf-8', { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" });
      const f = files.get(p);
      if (!f) return answer(req, res, 404, 'There is nothing at this address.', 'text/plain; charset=utf-8');
      return hand(req, res, f, f.type.startsWith('text/html') ? { 'Content-Security-Policy': rules } : {});
    } catch (e) {
      if (e instanceof Answer) return json(req, res, e.code, e.body);
      say('A request failed:', e);
      return json(req, res, 500, { error: 'Something went wrong on the server. Try again in a minute.' });
    }
  });

  server.on('upgrade', (req, socket) => {
    socket.on('error', () => socket.destroy());
    const no = (code, text) => { meters.count('lines refused'); refuse(socket, code, text); };
    // Nothing above this catches what goes wrong here: it would end the server, and with it everyone's game.
    try {
      const address = from(req);
      if (!own.has(req.headers.host) || !sameOrigin(req)) return no(403, 'Only the game\'s own page may connect here.');
      if (!limits.take('line', place(address))) return no(403, 'Too many connections. Wait a minute.');
      let url; try { url = new URL(req.url, config.site); } catch { return no(400, 'That address is not valid.'); }
      if (url.pathname !== '/api/play') return no(404, 'Pages in a game connect at /api/play.');
      const account = store.who(cookie(req, 'lr_session')), conn = upgrade(req, socket);
      if (conn) online.attach(conn, address, account?.id || 0, { who: account?.who, guest: gpc(req) ? '' : guest(req), ours: ours(req) }); else meters.count('lines refused');
    } catch (e) { say('A page could not be connected:', e); socket.destroy(); }
    return undefined;
  });

  const switches = () => online.setContact(store.setting('contact', SWITCHES.contact) === 'on');
  const minute = setInterval(() => { try { limits.tidy(); switches(); } catch (e) { say(e); } tuning.look().catch(say); if (config.measure !== false) measurer.look(); }, 20e3), hour = setInterval(() => { try { store.tidy(); } catch (e) { say(e); } }, 3600e3);
  try { await online.ready; } catch (e) { await online.close(); await activity.close(); store.close(); throw e; }
  try { store.renew(); } catch (e) { say('What was deleted from low-range.db by the servers before this one may still be found in that file, for it could not be written anew. This is tried again at the next start: see that the disk has room for the file twice.', e); }
  switches(); store.tidy();
  await new Promise((ok, not) => { server.once('error', not); server.listen(config.port, config.host, ok); });
  // From here on an error nobody caught that comes from a mod's server part switches that mod off; any other ends the server, once it has been said (guard in tools/modRooms.mjs).
  const unguard = guard(online.mods);
  activity.note('event', { type: 'started', data: { slot: config.slot, version: config.version, workers: config.workers } });

  meters.start();

  let closing = null;
  const close = () => closing || (closing = (async () => {
    clearInterval(minute); clearInterval(hour); meters.stop();
    activity.note('event', { type: 'closing', data: { games: online.games.size, drivers: online.drivers } });
    await measurer.close(); await online.close(); unguard();
    server.closeAllConnections();
    await new Promise((done) => { server.close(done); });
    errors.flush(true); meters.close();
    await activity.close();   // after the games, whose ends are to be in it
    store.close();
  })());
  /** Take no new games, and close when the last one has ended, or when the time is up. */
  const drain = async (minutes = config.drainMinutes) => {
    online.draining = true;
    const until = Date.now() + minutes * 60e3;
    while (!closing && online.games.size && Date.now() < until) await new Promise((r) => { setTimeout(r, 1000); });
    return close();
  };
  return { server, store, api, online, activity, meters, tuning, measurer, close, drain, config, port: server.address().port };
}

/** Where to look at what goes on, for the first words of the server. The token is never among them: they stay in the log. */
export function whereToLook({ adminToken, activityDays, site }) {
  if (!adminToken) return 'There is no dashboard. To see who plays what and how the server does, make a token (openssl rand -hex 24), set ADMIN_TOKEN to it, and start the server again.';
  return `The dashboard is at ${site}/admin/ and opens with the ADMIN_TOKEN you set.${activityDays ? '' : ' There is nothing to see, though, for ACTIVITY_DAYS is 0: set it to 90, for example, to keep a record.'}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const config = readConfig(), s = await start(config);
    console.log(`The game server is at ${config.site}/ (port ${config.port}), with ${config.workers} worker${config.workers === 1 ? '' : 's'}.`);
    console.log(whereToLook(config));
    process.on('SIGTERM', () => { console.log(`Taking no new games. ${s.online.games.size} still run${s.online.games.size === 1 ? 's' : ''}.`); s.drain().then(() => process.exit(0)); });
    process.on('SIGINT', () => { s.close().then(() => process.exit(0)); });
  } catch (e) {
    console.error(e.friendly ? e.message : e.code === 'EADDRINUSE' ? `The port is already in use. Set PORT to a free one.` : e);
    process.exit(1);
  }
}
