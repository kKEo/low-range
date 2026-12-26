// Checks the game server through its door: what it hands out and what not, games over real connections, players' tracks
// from saving to the library, signing in with a stand-in for Google, the operator's tool, and closing down.
// Run: node test/server.test.mjs
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { start } from '../server/server.mjs';
import { readConfig, ROOT } from '../server/config.mjs';
import { Store } from '../server/store.mjs';
import { Limits, place } from '../server/limits.mjs';
import { Checker, LIMITS } from '../server/check.mjs';
import { Robot, newGame } from '../server/load.mjs';
import { admin } from '../server/admin.mjs';
import { readLab } from '../tools/labs.mjs';
import { newLab, pack, checkLab } from '../src/lab.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const why = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const free = () => new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });

// The settings, and the limits on one address.
{
  const bad = await Promise.all([{ PORT: 'x' }, { PUBLIC_URL: 'nonsense' }, { PUBLIC_URL: 'https://a.example/b' }, { GOOGLE_CLIENT_ID: 'x' }, { WORKERS: '0' }, { BEHIND_PROXY: 'yes' }].map((env) => why(() => readConfig(env))));
  const c = readConfig({ PUBLIC_URL: 'https://play.example.com', INVITE_CODES: 'a, b' }), near = readConfig({ BEHIND_PROXY: '1' }), apart = readConfig({ BEHIND_PROXY: '10.77.0.2, fd00::2' });
  check(bad.every(Boolean) && c.secure && c.site === 'https://play.example.com' && c.invites.length === 2 && c.proxies.size === 0 && near.proxies.has('127.0.0.1') && near.proxies.has('::1') && apart.proxies.has('::ffff:10.77.0.2') && apart.proxies.has('fd00::2') && !apart.proxies.has('127.0.0.1'), `settings: what makes no sense is refused with a word on what to set (${bad[0]})`);
  let now = 0; const l = new Limits({ x: [3, 30] }, () => now), four = [1, 2, 3, 4].map(() => l.take('x', 'a')); now = 10000;
  const again = [l.take('x', 'a'), l.take('x', 'a'), l.take('x', 'b')]; now = 1e6; l.tidy();
  check(four.join() === 'true,true,true,false' && again.join() === 'true,false,true' && l.seen.size === 0 && place('::ffff:10.0.0.1') === '10.0.0.1' && place('2001:db8:1:2:3:4:5:6') === place('2001:db8:1:2::9') && place('2001:db8:1:2::9') !== place('2001:db8:1:3::9'), 'limits: three at once, then one every ten seconds; an IPv6 network counts as one address; nothing is kept for long');
}

// A stand-in for a sign-in service, which checks what it is told as the real ones do.
const given = new Map(); let subject = 'player-1';
const provider = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), say = (code, v) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
  if (url.pathname === '/token') {
    let text = ''; for await (const c of req) text += c;
    const q = new URLSearchParams(text), was = given.get(q.get('code')); given.delete(q.get('code'));
    if (!was || q.get('client_secret') !== 'hush' || q.get('redirect_uri') !== was.back || crypto.createHash('sha256').update(q.get('code_verifier')).digest('base64url') !== was.challenge) return say(400, { error: 'invalid_grant' });
    return say(200, { access_token: 'token-1' });
  }
  return req.headers.authorization === 'Bearer token-1' ? say(200, { sub: subject }) : say(401, {});
});
await new Promise((r) => { provider.listen(0, '127.0.0.1', r); });
const service = `http://127.0.0.1:${provider.address().port}`;

const data = await fs.mkdtemp(path.join(os.tmpdir(), 'low-range-test-')), port = await free();
const config = { ...readConfig({ PORT: String(port), PUBLIC_URL: `http://localhost:${port}`, DATA_DIR: data, WORKERS: '1', CONTACT: 'help@example.com', OPERATOR: 'A <b>Tester</b>', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'hush' }), endpoints: { google: { token: `${service}/token`, who: `${service}/who` } } };
const s = await start(config, { say: () => {} }), url = `http://localhost:${port}/`;

/** A browser: it keeps its cookies. */
class Browser {
  constructor() { this.jar = new Map(); }
  get cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '); }
  async ask(method, at, body, headers = {}) {
    const r = await fetch(new URL(at, url), { method, redirect: 'manual', headers: { Origin: `http://localhost:${port}`, Cookie: this.cookie, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body && (typeof body === 'string' ? body : JSON.stringify(body)) });
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); if (v) this.jar.set(k, v); else this.jar.delete(k); }
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch { /* a page */ }
    return { code: r.status, body: j, text, headers: r.headers };
  }
}
const ann = new Browser(), bob = new Browser();

// Files.
{
  const at = async (p) => (await bob.ask('GET', p)).code, page = await bob.ask('GET', '/'), rules = page.headers.get('content-security-policy');
  const yes = await Promise.all(['/', '/src/main.js', '/labs/steps.js', '/models/truck.glb', '/mods/horn/page.js', '/vendor/three.module.js', '/terms', '/privacy', '/healthz'].map(at));
  const no = await Promise.all(['/package.json', '/server/server.mjs', '/mods/horn/server.js', '/mods/challenges/test.mjs', '/tools/serve.mjs', '/.git/config', '/src/', '/src/%2e%2e/package.json', '/.data/low-range.db', '/api/nothing'].map(at));
  const inline = [...page.text.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)], sum = crypto.createHash('sha256').update(inline[0][1]).digest('base64');
  const again = await bob.ask('GET', '/', null, { 'If-None-Match': page.headers.get('etag') }), other = await new Promise((r) => { http.get({ port, host: '127.0.0.1', path: '/', headers: { Host: 'evil.example' } }, (x) => { x.resume(); r(x.statusCode); }); });
  check(yes.every((c) => c === 200) && no.every((c) => c === 404) && rules.includes(`'sha256-${sum}'`) && inline.length === 1 && !/script-src[^;]*unsafe/.test(rules) && again.code === 304 && other === 421, 'files: the game is handed out and nothing else of the project; only the page\'s own scripts may run; a server name that is not ours is turned away');
  const terms = await bob.ask('GET', '/terms');
  check(terms.text.includes('A &lt;b&gt;Tester&lt;/b&gt;') && terms.text.includes('help@example.com'), 'pages: the terms name who runs the server');
}

// Games.
const robots = [];
const join = (game, more = {}) => { const r = new Robot(url, { game, ...more }); robots.push(r); return r; };
{
  const strange = await bob.ask('POST', '/api/games', { kind: 'lab', id: 'steps' }, { Origin: 'http://evil.example' }), plain = await bob.ask('POST', '/api/games', '{"kind":"lab"}', { 'Content-Type': 'text/plain' }), none = await bob.ask('POST', '/api/games', { kind: 'lab', id: '../server' }), broken = await bob.ask('POST', '/api/games', '{');
  check(strange.code === 403 && plain.code === 403 && none.code === 404 && broken.code === 400, 'games: another site cannot make one, and there has to be such a track');
  const g = await newGame(url, { kind: 'lab', id: 'surfaces', drivers: 2, listed: true, mods: ['horn', 'nothing'] }), quiet = await newGame(url, { kind: 'world' });
  const list = (await bob.ask('GET', '/api/games')).body.games, track = (await bob.ask('GET', `/api/games/${g.code}/track`)).body;
  check(list.length === 1 && list[0].code === g.code && g.mods.join() === 'horn' && track.def.id === 'surfaces' && (await bob.ask('GET', `/api/games/${quiet.code.toLowerCase()}/track`)).body.def === null, 'games: one is made with a code; the list shows only games open to anyone; the track comes with the game');
  const key = 'annsbrowser1', a = join(g.code, { name: 'Ann', key, drive: () => [0.8, 0, 0, 0] }), wa = await a.hear((m) => m.t === 'welcome'), b = join(g.code, { name: 'Bob', car: 'swb', kit: 'lift-5' });
  const wb = await b.hear((m) => m.t === 'welcome'), c = join(g.code), full = await c.hear((m) => m.t === 'refused'), lost = await join('AAAAAA').hear((m) => m.t === 'refused');
  await sleep(1500);
  const moving = Math.hypot(a.state[7], a.state[9]) > 1, seen = b.others.find((o) => o.id === wa.id);
  check(full.why === 'full' && lost.why === 'gone' && wb.peers[0].name === 'Ann' && (await a.hear((m) => m.t === 'peer')).car === 'swb' && moving && seen && Math.abs(seen.motion[2]) > 1 && a.snapshots > 20 && a.others.length === 1 && !a.said.some((m) => m.t === 'peer' && m.id === wa.id), `games: two drivers meet, a third finds it full; Ann drives and Bob sees her go (${a.snapshots} snapshots)`);
  a.close(); await sleep(300);
  const again = join(g.code, { name: 'Ann', key }), back = await again.hear((m) => m.t === 'welcome');
  const ok = await new Promise((r) => { const ws = new WebSocket(`ws://localhost:${port}/api/play`, { headers: { Origin: 'http://evil.example' } }); ws.addEventListener('open', () => r(false)); ws.addEventListener('error', () => r(true)); });
  check(back.id === wa.id && ok, 'games: a page that lost the line gets its truck back; a page of another site gets no line');
  const line = (at) => new Promise((r) => { let t = ''; const x = net.connect(port, '127.0.0.1', () => x.write(`GET ${at} HTTP/1.1\r\nHost: localhost:${port}\r\nOrigin: http://localhost:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`)); x.on('data', (d) => { t += d; if (/^HTTP\/1.1 101/.test(t)) x.destroy(); }); x.on('error', () => {}); x.on('close', () => r(Number(t.split(' ')[1]) || 0)); });
  const odd = [await line('//'), await line('http://['), await line('/elsewhere'), await line('/api/play')];
  check(odd.join() === '400,400,404,101' && (await bob.ask('GET', '/healthz')).code === 200, `games: a line to an address that makes no sense is refused, and the server goes on (${odd.join(', ')})`);
  b.say({ t: 'mod', mod: 'horn', m: { honk: true } });
  for (const r of robots) r.close();
}

// Tracks.
const lab = async (more = {}) => ({ ...(await readLab(ROOT, 'surfaces')), id: 'mine', name: 'My strips', ...more });
{
  const checker = new Checker(), level = newLab('x', 'X'), tiles = [];
  const trees = new Float32Array(6 * (LIMITS.trees + 1)).fill(0.5), wild = new Float32Array([1e30, 0, 0.2, 5, 0, 0]);
  const edits = (more) => pack({ version: 1, seed: 0, probe: 0, tiles, trees: null, mudPits: null, roads: null, ...more });
  const tall = { id: 0, dh: new Float32Array(4096).map((_, i) => (i % 2 ? 600 : -600)), s: new Uint8Array(4096), m: null };
  const said = [];
  for (const e of [{ trees }, { trees: wild }, { mudPits: Array.from({ length: LIMITS.pits + 1 }, () => ({ x: 0, z: 0, rx: 1, rz: 1, y: 10 })) }, { tiles: [tall] }]) { const def = { ...level, data: await edits(e) }; said.push(await why(() => checker.check(def))); }
  said.push(await why(() => checker.check({ ...level, data: 'AAAA' })), await why(() => checker.check(null)));
  check(said.every(Boolean) && new Set(said).size >= 5, `tracks: too many trees or pits, a tree beyond the pad, a wall of ground and a damaged file are refused, each with a word why (${said[0]})`);
}
let id;
{
  const big = await ann.ask('POST', '/api/tracks', { def: 'x'.repeat(1.1e6) }), sneaky = await lab({ name: '<img src=x onerror=alert(1)>\u202e', starts: (await lab()).starts.slice(0, 1) });
  const saved = await ann.ask('POST', '/api/tracks', { def: await lab(), author: 'Ann' }), cookie = saved.headers.get('set-cookie');
  id = saved.body.id;
  const token = ann.jar.get('lr_session'), kept = s.store.get('SELECT token FROM sessions').token;
  const hidden = (await bob.ask('GET', `/api/tracks/${id}`)).code, not = (await bob.ask('POST', '/api/games', { kind: 'shared', id })).code, steal = (await bob.ask('POST', `/api/tracks/${id}`, { sharing: 'link' })).code, wipe = (await bob.ask('DELETE', `/api/tracks/${id}`)).code;
  check(big.code === 413 && saved.code === 201 && /HttpOnly; SameSite=Lax/.test(cookie) && token && kept !== token && [hidden, not, steal, wipe].every((c) => c === 404), 'tracks: one is saved for its maker alone, in an account made for the browser, whose cookie the server keeps only as a fingerprint');
  await ann.ask('POST', `/api/tracks/${id}`, { sharing: 'link' });
  const file = await bob.ask('GET', `/api/tracks/${id}/file`), same = await ann.ask('POST', '/api/tracks', { def: await lab(), author: 'Ann', id }), v2 = await ann.ask('POST', '/api/tracks', { def: { ...sneaky, id: 'mine' }, author: 'Ann', id });
  check(checkLab(file.body).name === 'My strips' && same.body.version === 1 && v2.body.version === 2 && !/[\u202e]/.test(v2.body.name), 'tracks: whoever has the link gets the track; saving it unchanged makes no new version, a change does');
  await ann.ask('POST', '/api/tracks', { def: await lab(), author: 'Ann', id });
  const early = await ann.ask('POST', `/api/tracks/${id}`, { list: true });
  check(early.code === 403 && early.body.signIn === true, 'tracks: the library takes them from players who are signed in');
}

// Signing in.
const signIn = async (who, browser, change = (u) => u) => {
  subject = who;
  const off = await browser.ask('GET', '/auth/google'), to = new URL(off.headers.get('location')), q = to.searchParams, code = crypto.randomUUID();
  given.set(code, { back: q.get('redirect_uri'), challenge: q.get('code_challenge') });
  const back = change(new URL(`/auth/google/callback?code=${code}&state=${q.get('state')}`, url));
  return { to, back, r: await browser.ask('GET', back.href) };
};
{
  const { to, back, r } = await signIn('player-1', ann), once = await ann.ask('GET', back.href), me = (await ann.ask('GET', '/api/online')).body.me;
  const forged = (await signIn('player-1', new Browser(), (u) => { u.searchParams.set('state', 'made-up'); return u; })).r.headers.get('location');
  const other = new Browser(); const start1 = await other.ask('GET', '/auth/google'), fixed = await new Browser().ask('GET', `/auth/google/callback?code=x&state=${new URL(start1.headers.get('location')).searchParams.get('state')}`);
  check(to.searchParams.get('scope') === 'openid' && to.searchParams.get('code_challenge_method') === 'S256' && /signin=yes/.test(r.headers.get('location')) && /failed/.test(once.headers.get('location')) && me.signedIn && /failed/.test(forged) && /failed/.test(fixed.headers.get('location')), 'sign-in: works once; a made-up answer, and one begun in another browser, are turned away');
  const second = new Browser(); await second.ask('POST', '/api/tracks', { def: await lab({ id: 'other', name: 'From the phone' }), author: 'Ann' }); await signIn('player-1', second);
  const mine = (await second.ask('GET', '/api/tracks')).body.tracks.map((t) => t.name).sort();
  check(mine.join() === 'From the phone,My strips', 'sign-in: on a second device the tracks of both come together');
}

// The library: proof by driving, a person's approval, reports, taking down.
{
  const early = await ann.ask('POST', `/api/tracks/${id}`, { list: true });
  const g = (await ann.ask('POST', '/api/games', { kind: 'shared', id })).body, r = join(g.code, { name: 'Ann', headers: { Cookie: ann.cookie }, drive: () => [1, 0, 0, 0] });
  const run = await r.hear((m) => m.t === 'run', 20000); await sleep(50);
  const sent = await ann.ask('POST', `/api/tracks/${id}`, { list: true });
  check(early.code === 409 && /drive one lane/.test(early.body.error) && run.outcome === 'cleared' && sent.body.listing === 'waiting' && sent.body.proof === run.time, `library: a track is taken once its maker has driven it to a finish here (${run.time} s)`);
  const before = (await bob.ask('GET', '/api/library')).body.tracks.length, queue = await admin(s.store, ['queue']), seen = s.store.track(id).version;
  // Its maker swaps it for another while it is being looked at, and sends that in.
  await ann.ask('POST', '/api/tracks', { def: await lab({ name: 'Swapped' }), author: 'Ann', id }); await ann.ask('POST', `/api/tracks/${id}`, { list: true });
  const swapped = await why(() => admin(s.store, ['approve', id, String(seen)])), unsaid = await why(() => admin(s.store, ['approve', id])), kept = s.store.track(id).listed;
  check(/sent in version/.test(swapped) && /which version/.test(unsaid) && kept === 0 && s.store.track(id).listing === 'waiting', 'library: only the version that was looked at can be let in');
  await ann.ask('POST', '/api/tracks', { def: await lab(), author: 'Ann', id }); await ann.ask('POST', `/api/tracks/${id}`, { list: true });
  await admin(s.store, ['approve', id, String(s.store.track(id).version)]);
  const listed = (await bob.ask('GET', '/api/library?q=STRIP')).body.tracks, wild = (await bob.ask('GET', '/api/library?q=%25')).body.tracks.length;
  await ann.ask('POST', '/api/tracks', { def: await lab({ name: 'Something rude' }), author: 'Ann', id });
  const now = (await bob.ask('GET', '/api/library')).body.tracks[0], file = (await bob.ask('GET', `/api/tracks/${id}/file`)).body;
  check(before === 0 && queue.includes(id) && listed.length === 1 && wild === 0 && now.name === 'My strips' && file.name === 'My strips' && (await bob.ask('GET', `/api/tracks/${id}`)).body.name === 'My strips', 'library: a person lets it in, and a change made afterwards does not show there until it has been looked at too');
  await bob.ask('POST', `/api/tracks/${id}/report`, { why: 'offensive', said: 'look at this' });
  const reports = await admin(s.store, ['reports']); await admin(s.store, ['hide', id, 'Rude name']); s.online.sweep();
  const bye = await r.hear((m) => m.t === 'bye'), gone = (await bob.ask('GET', `/api/tracks/${id}`)).code, told = (await ann.ask('GET', '/api/tracks')).body.tracks.find((t) => t.id === id);
  check(/look at this/.test(reports) && bye.why === 'taken down' && gone === 404 && (await bob.ask('GET', '/api/library')).body.tracks.length === 0 && told.hidden === 'Rude name', 'library: a reported track is taken down everywhere, its games end, and its maker is told why');
  await admin(s.store, ['switch', 'games', 'off']); const off = await bob.ask('POST', '/api/games', { kind: 'lab', id: 'steps' }); await admin(s.store, ['switch', 'games', 'on']);
  const copy = path.join(data, 'copy.db'); await admin(s.store, ['backup', copy]); const c = new Store(copy), there = !!c.track(id); c.close();
  check(off.code === 503 && there && /games/.test(await admin(s.store, ['numbers'])) && /no track/.test(await why(() => admin(s.store, ['show', 'nope']))), 'operator: new games can be switched off, the numbers read, and the file copied while the server runs');
  await ann.ask('DELETE', '/api/account');
  check(s.store.track(id) === null && s.store.get('SELECT count(*) AS n FROM identities').n === 0 && (await ann.ask('GET', '/api/tracks')).body.tracks.length === 0, 'account: deleting it takes its tracks and sign-ins with it at once');
  const eve = new Browser(), save = async (b) => b.ask('POST', '/api/tracks', { def: await lab(), author: 'Eve' }), first = await save(eve); await signIn('player-9', eve);
  await admin(s.store, ['ban', first.body.id]); await eve.ask('DELETE', '/api/account');
  const wiped = s.store.track(first.body.id) === null && eve.jar.size === 0; await signIn('player-9', eve);
  const barred = (await save(eve)).code, left = s.store.get('SELECT name, banned, (SELECT count(*) FROM sessions WHERE account = accounts.id) AS lines FROM accounts WHERE banned = 1');
  check(wiped && barred === 403 && left.name === '' && left.lines === 1, 'account: who is kept out stays so after deleting the account and signing in again, though the tracks are gone');
}

// Closing down for a new version.
{
  const g = await newGame(url, { kind: 'lab', id: 'steps' }), r = join(g.code); await r.hear((m) => m.t === 'welcome');
  const done = s.drain(1); await sleep(50);
  const refused = await bob.ask('POST', '/api/games', { kind: 'lab', id: 'steps' }), still = (await bob.ask('GET', '/api/online')).body.draining && s.online.games.size > 0, late = join(g.code), in2 = await late.hear((m) => m.t === 'welcome');
  for (const x of [...s.online.games.values()]) s.online.end(x, 'closing');
  await done;
  check(refused.code === 503 && refused.body.moved && still && in2.id && r.said.some((m) => m.t === 'bye') && await why(() => fetch(url)) !== '', 'closing: no new games, those there are go on and can still be joined, and with the last one the server ends');
}
provider.close();
await fs.rm(data, { recursive: true, force: true });
process.exit();
