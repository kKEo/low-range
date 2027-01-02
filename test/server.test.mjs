// Checks the game server through its door: what it hands out and what not, games over real connections, players' tracks
// from saving to the library and how large they may be, signing in with a stand-in for Google, the operator's tool, what goes on record, what pages
// tell for it and who is recognised,
// what the server measures, how it names a game whose mod failed, and closing down.
// Run: node test/server.test.mjs
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { spawn } from 'node:child_process';
import { start, whereToLook } from '../server/server.mjs';
import { readConfig, ROOT } from '../server/config.mjs';
import { Store, KEEP } from '../server/store.mjs';
import { Limits, Room, place } from '../server/limits.mjs';
import { Checker, LIMITS, checkTrack } from '../server/check.mjs';
import { Measurer } from '../server/measure.mjs';
import { groundHash } from '../src/together.js';
import { ROOM } from '../server/api.mjs';
import { Robot, newGame } from '../server/load.mjs';
import { admin } from '../server/admin.mjs';
import { pages } from '../server/pages.mjs';
import { readLab } from '../tools/labs.mjs';
import { newLab, pack, unpack, checkLab, buildLab, labDef, SHARED_HEADER } from '../src/lab.js';
import { lanesOf } from '../src/lanes.js';
import { newTrailDef, BIOMES, GROUNDS, PROFILES } from '../src/trail.js';
import { simplex } from '../src/terrain.js';
import { settle, encode, decode } from '../src/terrainEdit.js';
import { newPour, fillAlong } from '../src/poolEdit.js';
import { fingerprint } from '../server/activity.mjs';
import { ActivityStore } from '../server/activityStore.mjs';
import { tuningCommand } from '../server/tuning.mjs';
import { BUILT_IN } from '../src/tuning.js';
import { SECONDS } from '../mods/challenges/match.js';
import { serpentine } from './serpentine.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const why = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (fn, ms = 15000) => { for (const end = Date.now() + ms; !fn() && Date.now() < end;) await sleep(20); };
/** Lab data whose header holds `mb` megabytes of one thing under one key: some 15 kB when packed. */
const swollen = (key, thing, mb) => {
  const text = `{"format":"low-range-terrain","version":1,"tile":64,"tiles":[],"${key}":[${`${thing},`.repeat(mb * 1e6 / (thing.length + 1))}${thing}]}`, size = Math.ceil(text.length / 4) * 4, b = Buffer.alloc(8 + size, ' ');
  b.writeUInt32LE(0x3154524c, 0); b.writeUInt32LE(size, 4); b.write(text, 8); return gzipSync(b).toString('base64');
};
const free = () => new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });

// The settings, and the limits on one address.
{
  const bad = await Promise.all([{ PORT: 'x' }, { PUBLIC_URL: 'nonsense' }, { PUBLIC_URL: 'https://a.example/b' }, { GOOGLE_CLIENT_ID: 'x' }, { WORKERS: '0' }, { BEHIND_PROXY: 'yes' }].map((env) => why(() => readConfig(env))));
  const c = readConfig({ PUBLIC_URL: 'https://play.example.com', INVITE_CODES: 'a, b' }), near = readConfig({ BEHIND_PROXY: '1' }), apart = readConfig({ BEHIND_PROXY: '10.77.0.2, fd00::2' });
  check(bad.every(Boolean) && c.secure && c.site === 'https://play.example.com' && c.invites.length === 2 && c.proxies.size === 0 && near.proxies.has('127.0.0.1') && near.proxies.has('::1') && apart.proxies.has('::ffff:10.77.0.2') && apart.proxies.has('fd00::2') && !apart.proxies.has('127.0.0.1'), `settings: what makes no sense is refused with a word on what to set (${bad[0]})`);
  let now = 0; const l = new Limits({ x: [3, 30] }, () => now), four = [1, 2, 3, 4].map(() => l.take('x', 'a')); now = 10000;
  const days = ['', '0', '1', '400'].map((d) => readConfig({ ACTIVITY_DAYS: d }).activityDays), odd = await Promise.all([{ ACTIVITY_DAYS: '401' }, { ACTIVITY_DAYS: '-1' }, { ACTIVITY_DAYS: 'none' }, { ADMIN_TOKEN: 'too-short' }, { ADMIN_TOKEN: `${'k'.repeat(30)} x` }].map((env) => why(() => readConfig(env))));
  check(days.join() === '90,0,1,400' && readConfig({}).activityDays === 90 && readConfig({ ADMIN_TOKEN: '' }).adminToken === '' && odd.slice(0, 3).every((t) => /ACTIVITY_DAYS.*0 to 400/.test(t)) && odd.slice(3).every((t) => /openssl rand -hex 24/.test(t) && !t.includes('kkk')), `settings: how long the record is kept, and the token of the dashboard (${odd[3]})`);
  check(JSON.stringify([{}, { MODS: '' }, { MODS: 'none' }, { MODS: ' horn, challenges ,horn' }].map((env) => readConfig(env).mods)) === '[null,null,[],["horn","challenges"]]', 'settings: MODS left out or left empty is every game mod, none is none of them, and of a list each name is taken once');
  // The example of the settings names those there are, and is itself one the server can start with.
  const example = Object.fromEntries((await fs.readFile(path.join(ROOT, 'deploy', 'low-range.env.example'), 'utf8')).split('\n').filter((l) => /^\w/.test(l)).map((l) => l.split(/=(.*)/).slice(0, 2))), known = await fs.readFile(path.join(ROOT, 'server', 'config.mjs'), 'utf8'), c1 = readConfig(example);
  check(Object.keys(example).every((k) => known.includes(k.replace(/^(GOOGLE|DISCORD)/, ''))) && 'ADMIN_TOKEN' in example && c1.activityDays === 90 && c1.adminToken === '' && c1.signIn.google === null, 'settings: the example for a server names only settings there are, and holds as it is');
  const again = [l.take('x', 'a'), l.take('x', 'a'), l.take('x', 'b')]; now = 1e6; l.tidy();
  check(four.join() === 'true,true,true,false' && again.join() === 'true,false,true' && l.seen.size === 0 && place('::ffff:10.0.0.1') === '10.0.0.1' && place('2001:db8:1:2:3:4:5:6') === place('2001:db8:1:2::9') && place('2001:db8:1:2::9') !== place('2001:db8:1:3::9'), 'limits: three at once, then one every ten seconds; an IPv6 network counts as one address; nothing is kept for long');
}

// A stand-in for a sign-in service, which checks what it is told as the real ones do.
const given = new Map(); let subject = 'player-1', meanwhile = null;
const provider = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), say = (code, v) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
  if (url.pathname === '/token') {
    let text = ''; for await (const c of req) text += c;
    const q = new URLSearchParams(text), was = given.get(q.get('code')); given.delete(q.get('code'));
    if (!was || q.get('client_secret') !== 'hush' || q.get('redirect_uri') !== was.back || crypto.createHash('sha256').update(q.get('code_verifier')).digest('base64url') !== was.challenge) return say(400, { error: 'invalid_grant' });
    return say(200, { access_token: 'token-1' });
  }
  await meanwhile?.();
  return req.headers.authorization === 'Bearer token-1' ? say(200, { sub: subject }) : say(401, {});
});
await new Promise((r) => { provider.listen(0, '127.0.0.1', r); });
const service = `http://127.0.0.1:${provider.address().port}`;

const data = await fs.mkdtemp(path.join(os.tmpdir(), 'low-range-test-')), port = await free();
const config = { ...readConfig({ PORT: String(port), PUBLIC_URL: `http://localhost:${port}`, DATA_DIR: data, WORKERS: '1', CONTACT: 'help@example.com', OPERATOR: 'A <b>Tester</b>', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'hush' }), measure: false, endpoints: { google: { token: `${service}/token`, who: `${service}/who` } } };
// Every server listens on the process for errors nobody caught while it is up (guard in tools/modRooms.mjs): what there was before the first one, to compare.
const listeners = () => ['uncaughtException', 'unhandledRejection'].map((e) => process.listenerCount(e)), unheard = listeners();
const printed = [], s = await start(config, { say: (...what) => printed.push(what) }), url = `http://localhost:${port}/`;
// A worker that comes late gets no new games for a while. That is right for players, but here only the machine is busy with something else.
for (const w of s.online.workers) Object.defineProperty(w, 'slowUntil', { get: () => 0, set() {} });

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

// What the server says first, and what the privacy page promises, as far as it can be checked here. What the page says of yes, no,
// Global Privacy Control and deleting the account is checked further down, where it is done ("consent", "record", "erase").
{
  const token = 'k'.repeat(24), look = [{}, { ADMIN_TOKEN: token }, { ADMIN_TOKEN: token, ACTIVITY_DAYS: '0' }].map((env) => whereToLook(readConfig({ PORT: '8470', ...env })));
  check(/no dashboard/.test(look[0]) && /openssl rand -hex 24/.test(look[0]) && look[1].includes('http://127.0.0.1:8470/admin/') && /ACTIVITY_DAYS is 0/.test(look[2]) && !/ACTIVITY_DAYS/.test(look[1]) && !look.join().includes(token), 'settings: the server says where the dashboard is or how to get one, and never the token');

  const page = (await bob.ask('GET', '/privacy')).text, text = page.replace(/<[^>]+>/g, ''), off = pages({ ...config, activityDays: 0 })['/privacy'], [one, few] = [1, 30].map((activityDays) => pages({ ...config, activityDays })['/privacy']), read = (f) => fs.readFile(path.join(ROOT, f), 'utf8');
  check(page.includes('A &lt;b&gt;Tester&lt;/b&gt;') && page.split('help@example.com').length === 4 && (page.match(/90 days/g) || []).length === 2 && few.includes('deleted when it is 30 days old') && !/90 days/.test(few) && one.includes('when it is one day old'), 'privacy: it names who runs the server, and the days that are set');
  // Everything the record has room for is on the page, in words of its own. A new column has no words here: write them there first.
  const words = {
    visits: { account: 'knows your visits by it', guest: 'lr_guest', name: "the driver's name", device: 'a phone or a computer', browser: 'which browser with its main version', graphics: 'the level of graphics', fps: 'frames a second', delay: 'the delay to the server', loaded: 'how long loading took', first: 'when you came', last: 'and left', id: 'a fingerprint of the key' },
    drives: { name: "the driver's name", car: 'your vehicle', kit: 'with its upgrades', track: 'and the track', kind: 'and the track', version: 'and the track', trackname: 'the server gets the name, not the lab', started: 'drove and left', last: 'drove and left', ended: 'drove and left', why: 'drove and left', seconds: 'how long and how far you drove', moving: 'how long and how far you drove', metres: 'how long and how far you drove', top: 'your top speed', recoveries: 'how often you recovered', over: 'rolled over', edges: 'over the edge of the map', starts: 'starts', points: 'a point every two seconds' },
    runs: { lane: 'your timed runs', zone: 'your timed runs', outcome: 'with their results', time: 'with their results', recoveries: 'with their results', roll: 'with their results', pitch: 'with their results', best: 'with their results' },
  }, inner = new Set(['id', 'via', 'bare', 'robot', 'player', 'server', 'game', 'visit', 'page', 'told', 'at', 'drive', 'kind', 'track', 'version']);   // how it hangs together, and nothing more about anybody
  const record = new ActivityStore(':memory:'), bare = Object.entries(words).flatMap(([t, w]) => record.list(`PRAGMA table_xinfo(${t})`).map((c) => c.name).filter((c) => (w[c] ? !text.includes(w[c]) : !inner.has(c))).map((c) => `${t}.${c}`)), tables = record.list("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").map((t) => t.name).join(); record.close();
  check(!bare.length && tables === 'drives,events,games,gone,routes,runs,samples,servers,visits', `privacy: what is on record of a player is on the page (${bare.join(', ') || 'all of it'})`);
  // Cookies and what the browser keeps: those on the page are those there are.
  const code = (await Promise.all(['server/api.mjs', 'server/server.mjs', 'src/online.js', 'src/onlineCard.js'].map(read))).join('\n'), cookies = new Set([...code.matchAll(/_cookie\('(\w+)'/g)].map((m) => m[1])), named = new Set([...page.matchAll(/<code>([\w-]+)<\/code>/g)].map((m) => m[1]));
  check([...cookies].sort().join() === 'lr_guest,lr_session,lr_signin' && [...cookies].every((c) => named.has(c)) && named.size === 5 && code.includes("'low-range-tab'") && code.includes('`low-range-${k}`') && code.includes("store.set('follow'"), `privacy: the cookies and keys on the page are those there are (${[...named].join(', ')})`);
  const s1 = await bob.ask('GET', '/auth/google'), signin = s1.headers.get('set-cookie'); bob.jar.clear();
  check(/^lr_signin=.*Max-Age=600;/.test(signin) && text.includes('holds for ten minutes'), 'privacy: the cookie for signing in holds for ten minutes');
  // What is kept longer, and the copies.
  let now = 1.8e12; const long = new Store(':memory:', () => now); long.count('games'); const n = () => long.get('SELECT count(*) AS n FROM numbers').n; now += 399 * 86400e3; long.tidy(); const early = n(); now += 2 * 86400e3; long.tidy(); const late = n(), acc = long.guest('').account.id, t = long.saveTrack(acc, 'Ann', { name: '0', tip: '' }, {}).id; long.run('UPDATE tracks SET listed = 1'); for (let i = 1; i < 20; i++) long.saveTrack(acc, 'Ann', { name: String(i), tip: '' }, {}, t); const before = long.get('SELECT count(*) AS n FROM versions').n - 1; long.close();
  check(before === 10 && [text, off].every((p) => p.includes('up to ten earlier versions of each')), 'privacy: ten versions of a track before the newest are kept, the one in the library among them');
  check(early === 1 && late === 0 && text.includes('up to 400 days') && /-mtime \+14 -delete/.test(await read('deploy/backup.sh')) && !/activity/.test(await read('deploy/backup.sh')) && text.includes('about two weeks'), 'privacy: the counts of a day go after 400 days, and copies after two weeks; the record is in none');
  const proxy = await read('deploy/caddy/Caddyfile');
  check(/^\tlog \{\n\t\tformat filter \{[^}]*\brequest delete\n/m.test(proxy) && !/^\t+log\b/m.test(proxy.slice(proxy.indexOf('{$DOMAIN}'))) && /@active path .*\/api\/visit \/admin \/admin\/\* /.test(proxy), 'privacy: the proxy is told not to write down who visits; and it knows the way to the dashboard');
  check(!/record|lr_guest|low-range|recognis|GDPR/.test(off) && /and not stored/.test(off) && /no tracking/.test(off) && /lr_session/.test(off) && !/no tracking|not stored/.test(text), 'privacy: where nothing is recorded, the page speaks of no record');
}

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

// Damage: the server says what broke, by the numbers the game was made with.
{
  const numbers = path.join(data, 'tuning.json'); await fs.writeFile(numbers, '{ "damage.wheel.from": 9000, "damage.wheel.takes": 10 }'); await s.tuning.look();
  const g = await newGame(url, { kind: 'lab', id: 'steps', listed: true }); await fs.rm(numbers); await s.tuning.look();
  const plain = await newGame(url, { kind: 'lab', id: 'steps', damage: false, listed: true }), cards = (await bob.ask('GET', '/api/games')).body.games, [one, other] = [await bob.ask('GET', `/api/games/${g.code}`), await bob.ask('GET', `/api/games/${plain.code}`)].map((r) => r.body);
  check(g.damage && !plain.damage && cards.find((x) => x.code === g.code).damage && cards.find((x) => x.code === plain.code).damage === false && one.tuning['damage.wheel.takes'] === 10 && other.tuning['damage.wheel.takes'] === BUILT_IN['damage.wheel.takes'] && !cards[0].tuning, 'damage: a game has it unless its maker says no, which the list of open games tells; and it keeps the numbers it was made with when the server gets others');
  const fast = () => [1, 0, 0, 0], a = join(g.code, { name: 'Ann', drive: fast }), b = join(g.code, { name: 'Bob', drive: () => [0, 0, 0, 1] }), x = join(plain.code, { drive: fast }), y = join(plain.code, { drive: () => [0, 0, 0, 1] }), wa = await a.hear((m) => m.t === 'welcome'); await Promise.all([b, x, y].map((r) => r.hear((m) => m.t === 'welcome')));
  b.say({ t: 'damage', d: new Array(23).fill(100) }); b.say({ t: 'damage', id: wa.id, d: new Array(23).fill(100) });   // a page is not believed
  const broke = await b.hear((m) => m.t === 'damage' && m.d.slice(0, 4).includes(100), 20000); await sleep(300); const c = join(g.code, { name: 'Cy' }), late = (await c.hear((m) => m.t === 'welcome')).peers, hers = late.find((p) => p.id === wa.id), his = late.find((p) => p.id === b.id);
  const from = b.said.length; a.drive = () => [0, 0, 0, 1]; await sleep(1500); a.commands.push({ type: 'start', value: 0 }); await until(() => b.said.slice(from).some((m) => m.t === 'damage' && !m.d.length)); const mended = b.said.slice(from).some((m) => m.t === 'damage' && m.id === wa.id && !m.d.length), texts = b.said.filter((m) => m.t === 'damage').map((m) => JSON.stringify(m.d));
  check(broke.id === wa.id && hers.d.slice(0, 4).includes(100) && !his.d && !a.said.some((m) => m.t === 'damage') && mended && texts.every((t, i) => t !== texts[i - 1]), `damage: the others are told once per change (${texts.length} times), whoever comes later sees what is broken, a start makes it whole for all, and what a page says of damage nobody hears`);
  check(![...x.said, ...y.said].some((m) => m.t === 'damage') && x.state.length === a.state.length - 25 && x.snapshots > 20, 'damage: a game without it says nothing of it, and its snapshots are as they were');
  for (const r of [a, b, c, x, y]) r.close();
  for (const { code } of [g, plain]) s.online.end(s.online.games.get(code), 'empty');   // or the checks below find the server full
}

// What mods keep of players: only with their yes, which they can take back. Here it is the best results in Challenges, over all games on a track.
{
  const eve = new Browser(), { token, account } = s.store.guest(''), flat = () => [1, 0, 0, 0], rows = () => s.store.list('SELECT * FROM modkeeps'); eve.jar.set('lr_session', token);
  const nobody = (await bob.ask('POST', '/api/results', { show: true })).code, guest = (await eve.ask('POST', '/api/results', { show: true })).code; s.store.signIn('google', 'eve', 'Eve', account); const asked = (await eve.ask('GET', '/api/online')).body.me, odd = (await eve.ask('POST', '/api/results', { show: 'yes' })).code;
  const open = async () => (await newGame(url, { kind: 'lab', id: 'surfaces', drivers: 2, mods: ['challenges'] })).code, code = await open(), told = (r, test) => r.said.filter((m) => m.t === 'mod' && m.mod === 'challenges' && test(m.m)).map((m) => m.m);
  const e = join(code, { name: 'Eve', headers: { Cookie: eve.cookie }, drive: flat }), b = join(code, { name: 'Bob', drive: () => [0, 0, 0, 1] }); await Promise.all([e, b].map((r) => until(() => told(r, (m) => m.tables).length)));
  const go = async (r, lane = 0) => { const n = told(r, (m) => m.note?.type === 'end').length; r.commands.push({ type: 'start', value: lane }); await until(() => told(r, (m) => m.note?.type === 'end').length > n, 25000); return told(r, (m) => m.note?.type === 'end').at(-1).note; };
  const one = await go(e), before = rows().length, yes = await eve.ask('POST', '/api/results', { show: true }), two = await go(e); await sleep(100); const [row] = rows(), seen = told(b, (m) => m.tables).at(-1).tables, mine = told(e, (m) => m.tables).at(-1).tables;
  check(nobody === 403 && guest === 403 && asked.results === '' && odd === 400 && one.cleared && before === 0 && yes.body.results === 'yes' && two.cleared && rows().length === 1 && row.account === account.id && row.track === 'lab:surfaces' && Object.keys(JSON.parse(row.value)).sort().join() === 'eggs,mark,name,total' && told(e, (m) => m.place).at(-1).place === 1
    && seen.lanes[0].top[0].name === 'Eve' && seen.lanes[0].own === 0 && !seen.in && mine.in && mine.lanes[0].own === 1 && !JSON.stringify(b.said).includes(s.store.modName(account.id)),
    `results: of a player who was not signed in, or not asked yet, nothing is kept. After a yes the next attempt counts (${two.total.toFixed(1)} s), the others in the game see the name and the result, and nobody is told the account`);
  // Another game on the same track has the same table. Then the yes is taken back, while the player is in both.
  const other = await open(), c = join(other, { name: 'Cy' }); await until(() => told(c, (m) => m.tables).length); const there = told(c, (m) => m.tables)[0].tables.lanes[0]?.top[0].name, list = await admin(s.store, ['results', 'surfaces']);
  const no = await eve.ask('POST', '/api/results', { show: false }), gone = rows().length, three = await go(e), after = rows().length;
  check(there === 'Eve' && /best\/0 {2}Eve {2}\d/.test(list) && no.body.results === 'no' && gone === 0 && three.cleared && after === 0 && !(await fs.readFile(path.join(data, 'low-range.db'))).toString('latin1').includes('"name":"Eve"'), 'results: another game on the track shows the same table; a yes that is taken back deletes them at once, and nothing more is kept');
  // The operator takes a player out, and the player cannot get back in. The limits, a track that is deleted, an account that is, and a database that does not answer.
  await eve.ask('POST', '/api/results', { show: true }); await go(e); const number = String(rows()[0].id), struck = await admin(s.store, ['strike', number]), back = await eve.ask('POST', '/api/results', { show: true }), none = await why(() => admin(s.store, ['strike', number])); s.online.named(account.id);
  const state = (await eve.ask('GET', '/api/online')).body.me.results; check(/"Eve" is out/.test(struck) && rows().length === 0 && back.code === 403 && /Write to them/.test(back.body.error) && /no such result/.test(none) && state === 'barred', 'results: the operator can take a player out of all tables, who cannot come back by another yes and is told where to write');
  for (const r of [e, b, c]) r.close(); for (const x of [code, other]) s.online.end(s.online.get(x), 'over');
  const st = s.store, [p, q] = ['p', 'q'].map((n) => { const a = st.guest('').account; st.signIn('google', n, '', a); st.show(a.id, 'yes'); return a.id; }), t = st.saveTrack(p, 'P', { name: 'K', tip: '' }, {}), k = st.keeps('m', `shared:${t.id}`), lk = st.keeps('m', 'lab:x');
  const fits = [k.set('a', { n: 1 }, q), k.set('a', { n: 2 }, q), k.set('a', { n: 3 }), k.set('a', 'x'.repeat(1000), p), k.set('', 1, p), k.set('k'.repeat(81), 1, p), k.set('a', undefined, p), k.set('a', 1, 999999), lk.set('a', 7, p)], got = [k.get('a', q)?.n, k.get('a')?.n, k.get('a', p), k.all('a').length, st.keeps('other', `shared:${t.id}`).all('a').length], name = k.all('a')[0].account, same = name === st.modName(q) && name.length === 20 && !st.keeps('m', 'y').drop('a', name);
  st.deleteTrack(t.id); const left = rows().map((r) => r.track).join(); st.forget(p); const end = rows().length; for (let i = 0; i < KEEP.entries; i++) st.run("INSERT INTO modkeeps (mod, track, key, account, value, changed) VALUES ('m', 'lab:full', 'a', ?, '1', 0)", q); const full = st.keeps('m', 'lab:full').set('a', 1, null); st.forget(q);
  check(fits.join() === 'true,true,true,false,false,false,false,false,true' && got.join() === '2,3,,1,0' && same && left === 'lab:x' && end === 0 && full === false && rows().length === 0, 'results: what is kept is by mod, track, key and player, within its limits; a track that is deleted and an account that is take theirs along');
  const rooms = s.online.mods, had = rooms.keeps, at = printed.length; rooms.keeps = () => { throw new Error('disk'); }; let lost; try { lost = rooms._store({ id: 'x', name: 'y' }); } finally { rooms.keeps = had; }
  const broken = { get: () => { throw new Error('disk'); } }; rooms.keeps = () => broken; const answer = rooms._store({ id: 'x', name: 'y' }).get('a'); rooms.keeps = had; const said = printed.slice(at).flat().join(' ');
  check(answer === null && !!lost && /could not reach what it keeps.*The game goes on.*disk is not full/s.test(said), 'results: when the database does not answer, the mod goes on without, and the log says what to look at');
  await eve.ask('DELETE', '/api/account'); s.online.limits.seen.clear();   // or the games below are too many for ten minutes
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
  // A road goes no further than the pad, not even by a little: one point far out makes a lane so long that the numbers run out. Up to the edge itself the editor lays them.
  const far = []; for (const x of [1.5e16, 1e200, level.size / 2 + 0.01, -level.size / 2]) { const def = { ...level, data: await edits({ roads: [[[0, -20], [x, 0], [0, 20]]] }) }; far.push(await why(() => checker.check(def))); }
  check(far.slice(0, 3).every((w) => /road of the track runs off the pad.*lab editor/.test(w)) && !/road/.test(far[3]), `tracks: a road with a point off the pad is refused, with a word what to do (${far[0]}); one that comes to its edge is not${/road/.test(far[3]) ? `. It was: ${far[3]}` : ''}`);
  // What a start says of its lane goes through the check like the rest of it.
  const lane = (x, o) => ({ name: 'Lane', x, z: -20, goal: [x, 20, 3], ...o }), { def } = await checker.check({ ...level, starts: [lane(0, { side: 1.5 }), lane(9, { side: 40, follow: true }), lane(18, {})] });
  check(def.starts.map((x) => `${x.side ?? '-'} ${x.follow ?? '-'}`).join() === '1.5 -,10 true,- -', `tracks: a start that says how wide its lane is, or that it follows a road, still says so after the check (${def.starts.map((x) => `${x.side ?? '-'} ${x.follow ?? '-'}`).join(', ')})`);
  // Pools: one beside the pad, one out of all heights, too many, and more water than may be looked for while other games wait. One in a hollow is taken.
  const pools = async (list) => why(async () => checker.check({ ...level, version: 4, data: await edits({ pools: list }) })), one = { x: 0, z: 0, y: 10 }, { terrain: t, base } = await buildLab(newLab('bowls', 'Bowls', { size: 256, cell: 0.25 })), bowl = 256.5 / 16;
  const off = await pools([one, { x: 90, z: 3, y: 10 }]), near = [await pools([{ ...one, x: 64.04 }]), await pools([{ ...one, y: 400.3 }])], high = await pools([{ ...one, y: -1e300 }]), many = await pools(Array.from({ length: LIMITS.pools + 1 }, () => one));
  for (let k = 0; k < t.heights.length; k++) t.heights[k] = 10 + 4 * Math.hypot(((k % t.nv) / 4 / bowl) % 1 - 0.5, (Math.floor(k / t.nv) / 4 / bowl) % 1 - 0.5);
  t.pools = Array.from({ length: LIMITS.pools }, (_, i) => ({ x: (i % 16 + 0.5) * bowl - 128, z: ((i >> 4) + 0.5) * bowl - 128, y: 100 }));
  const deep = await why(async () => checker.check(await labDef(t, base))); t.pools = t.pools.slice(0, 20); const taken = await checker.check(await labDef(t, base)).catch((e) => ({ error: e.message }));
  check(/x 90 m, z 3 m, with its water at 10 m\. Take it out, or move it onto the pad: x and z go from -64 to 64 m/.test(off) && /at x 64\.04 m, /.test(near[0]) && /with its water at 400\.3 m\./.test(near[1]) && /out of place/.test(high) && /has 256 pools\. Take some out: a shared track may have 255/.test(many) && /runs off over too much ground\. Take some pools out, or make them smaller/.test(deep) && taken.def?.version === 4,
    `tracks: a pool off the pad, 256 of them and too much water are refused ("${off}", "${deep}"), and one a little outside is not told a number that looks allowed ("${near[0].slice(0, 90)}"); a track with 20 full bowls is taken${taken.error ? `, but: ${taken.error}` : ''}`);
  // A header of 12 MB packs into 15 kB. Whoever reads it is held up for up to half a second, so it is refused unread, with a word what to do. The longest honest one goes through: as many roads, pools and pits as a shared track may have, on the largest pad.
  {
    const parse = JSON.parse; let read = 0; JSON.parse = (t, ...a) => { read = Math.max(read, t.length); return parse(t, ...a); };
    const lists = { 'a key nobody reads': ['x', '[]'], 'empty mud pits': ['mudPits', '{}'], 'empty pools': ['pools', '{}'] }, sizes = []; let words;
    try {
      words = await Promise.all(Object.values(lists).map(([key, thing]) => { const data = swollen(key, thing, 11.9); sizes.push(data.length); return why(() => checkTrack({ ...level, data })); }));
    } finally { JSON.parse = parse; }
    // The page opens a shared track on the visitor's machine, and knows that it is shared, or that could be held up as well.
    const page = await fs.readFile(path.join(ROOT, 'src/main.js'), 'utf8'), knows = /buildLab\(checkLab\(got\.def\), got\.track \|\| got\.game\.track\.kind === 'shared' \? SHARED_HEADER : undefined\)/.test(page);
    check(knows, `tracks: read as text, src/main.js opens a shared track, alone or in a game, ${knows ? 'with the limit' : 'without the limit'} on its header (SHARED_HEADER)`);
    const v = (i) => -255.97 + (i * 0.61) % 500, far = (i) => v(i) + 1 / 3, all = 17 * 17, honest = encode({ seed: 4104, probe: Array.from({ length: 12 }, (_, i) => far(i)), tiles: Array.from({ length: all }, (_, id) => ({ id, dh: new Float32Array(4096), s: new Uint8Array(4096), m: new Uint16Array(4096) })), trees: null,
      mudPits: Array.from({ length: LIMITS.pits }, (_, i) => ({ x: far(i), z: far(3 * i), rx: 8 + 1 / 3, rz: 8 + 1 / 3, y: far(i) })), pools: Array.from({ length: LIMITS.pools }, (_, i) => ({ x: far(i), z: far(2 * i), y: far(i) })),
      roads: Array.from({ length: LIMITS.roads }, () => Array.from({ length: LIMITS.roadPoints / LIMITS.roads }, (_, i) => [v(i), v(7 * i)])) });
    const longest = new DataView(honest).getUint32(4, true); const opens = await why(async () => { if (decode(honest, SHARED_HEADER).roads.length !== LIMITS.roads) throw new Error('its roads are gone'); });
    check(words.every((w) => /list of roads, mud pits and pools is 11\.9 MB long, and 0\.5 MB is the most\. If it is yours, take some of them out in the editor and save it again/.test(w)) && read < 1e6 && !opens && longest > 3e5 && longest < SHARED_HEADER * 0.8,
      opens ? `tracks: the longest honest header, ${longest} bytes, is refused: "${opens}" See SHARED_HEADER in src/lab.js` : read >= 1e6 ? `tracks: ${Object.keys(lists).join(', ')}: a header of ${read} characters is read, which holds up all games on a core. See decode in src/terrainEdit.js` : `tracks: ${Object.keys(lists).join(', ')}, 11.9 MB in ${sizes.map((n) => (n / 1000).toFixed(0)).join(', ')} kB, are refused before they are read (${read} characters were, at most): "${words[0]}" The longest honest header has ${longest} bytes, of ${SHARED_HEADER} it may have`);
  }
  // A trail map with all that lies on it is taken as it was grown, also a large one: whoever made it put none of that down, and could not put it right.
  { const told = []; for (const [size, biome, kind] of [[256, 'rocky-upland'], [256, 'marsh-meadow'], [512, 'rocky-upland'], [192, 'rocky-upland', 'crawl']]) told.push(await why(async () => { await checkTrack(await newTrailDef({ name: 'Loaded', kind, size, seed: 4242, biome, obstacles: 'rough' })); })); check(told.every((w) => !w), `tracks: trail maps with rough obstacles are taken as they were grown${told.some((w) => w) ? `, but one is refused: "${told.find((w) => w)}"` : ''}`); }
  // The proxy in front of the server lets through what the server takes, or a large track is turned away by something that cannot say why.
  const caddy = await fs.readFile(path.join(ROOT, 'deploy/caddy/Caddyfile'), 'utf8'), most = Number(/^\s*max_size (\d+)MB$/m.exec(caddy)?.[1]);
  check(most * 1e6 > LIMITS.bytes && /handle_errors 413 \{/.test(caddy), `tracks: the proxy lets through ${most} MB, and a track may have ${LIMITS.bytes / 1e6}${most * 1e6 > LIMITS.bytes ? '' : '. See max_size in deploy/caddy/Caddyfile'}`);
  // The largest pad, all hollows, filled with the lab editor's own tool until it has as many pools as it can: that is an honest track. And its water is found so fast that the games beside it do not notice.
  const { terrain: wide, base: flat } = await buildLab(newLab('hollows', 'Hollows', { size: 512, cell: 0.5, level: 20 })), lumps = simplex(5); for (let k = 0; k < wide.heights.length; k++) wide.heights[k] += 2 * lumps(k % wide.nv / 20, Math.floor(k / wide.nv) / 20);
  settle(wide); const pour = newPour(wide); for (let z = -236; z < 256; z += 40) fillAlong(wide, -256, z, 256, z, 21, Infinity, pour);
  const filled = await checker.check(await labDef(wide, flat)).catch((e) => ({ error: e.message })); let held = Infinity; for (let i = 0; i < 8; i++) { const t0 = performance.now(); wide.rebuildPools(); held = Math.min(held, performance.now() - t0); }
  check(filled.def && wide.pools.length === LIMITS.pools && wide.poolWork > 280e3 && held < 100, `tracks: a pad of 512 m with ${wide.pools.length} hollows filled in the editor takes ${wide.poolWork} looks at the ground and ${held.toFixed(0)} ms, and is ${filled.error ? `refused, though it is an honest one: "${filled.error}" See LIMITS.flood in server/check.mjs` : `taken: ${LIMITS.flood} are allowed`}`);
}
let id;
{
  const big = await ann.ask('POST', '/api/tracks', { def: 'x'.repeat(LIMITS.bytes) }), sneaky = await lab({ name: '<img src=x onerror=alert(1)>\u202e', starts: (await lab()).starts.slice(0, 1) });
  const saved = await ann.ask('POST', '/api/tracks', { def: await lab(), author: 'Ann' }), cookie = saved.headers.get('set-cookie');
  if (saved.code !== 201) throw new Error(`The first track was not saved, and nothing after this can be checked without it: ${saved.code} ${saved.body?.error}`);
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

// A track that goes private again: the games that others made on it end at once, as the terms say, and one that its maker made goes on, also through the next sweep.
{
  const maker = new Browser(), t = (await maker.ask('POST', '/api/tracks', { def: await lab({ id: 'back', name: 'Taken back' }), author: 'Dee' })).body.id, share = (sharing) => maker.ask('POST', `/api/tracks/${t}`, { sharing }), game = async (who) => (await who.ask('POST', '/api/games', { kind: 'shared', id: t })).body.code;
  await share('link'); const [theirs, own] = [await game(bob), await game(maker)], there = async (code) => (await bob.ask('GET', `/api/games/${code}`)).code, r = join(theirs, { name: 'Bob' }); await r.hear((m) => m.t === 'welcome');
  const before = [await there(theirs), await there(own)], other = await game(maker), near = join(other, { name: 'Eve' }); await near.hear((m) => m.t === 'welcome');
  await share('private'); const bye = await r.hear((m) => m.t === 'bye', 2000).catch(() => null), after = [await there(theirs), await there(own)]; s.online.sweep(); const later = await there(own), again = (await bob.ask('POST', '/api/games', { kind: 'shared', id: t })).code;
  check(before.join() === '200,200' && bye?.why === 'taken down' && after.join() === '404,200' && later === 200 && again === 404 && /games that others made on it then end/.test(pages(config)['/terms']), `tracks: when one goes private again, the game that somebody else made on it ends for whoever is in it (${bye?.why || 'it goes on'}; ${after[0]}), its maker's own goes on (${after[1]}), and nobody else can make another (${again})`);
  // Whoever is in another game notices nothing of it, however often somebody does that, or deletes an account they do not have: no page is hung up on because it had no time to answer.
  { const lost = near.hear((m) => m.t === 'bye', 1500).then(() => 'bye', () => ''); let closed = false; near.ws.addEventListener('close', () => { closed = true; }); await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? share('private') : new Browser().ask('DELETE', '/api/account')))); check(await lost === '' && !closed && await there(other) === 200, 'tracks: twelve such requests at once hang up on nobody in another game'); }
  await maker.ask('DELETE', `/api/tracks/${t}`); check(await there(own) === 404, 'tracks: when one is deleted, its maker\'s own game on it ends too');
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
  // What the game mods want to know of a published track is measured once, and comes with it. Its maker cannot write it.
  {
    const wait = async () => { await s.measurer.look(); return (await bob.ask('GET', `/api/tracks/${id}/file`)).body.mods; }, was = (await bob.ask('GET', `/api/tracks/${id}/file`)).body.mods, v = s.store.track(id).listed, made = []; const one = s.measurer._one.bind(s.measurer); s.measurer._one = (def) => { made.push(def.name); return one(def); };
    const got = await wait(), { terrain } = await buildLab((await bob.ask('GET', `/api/tracks/${id}/file`)).body), lanes = Object.keys(got?.challenges?.lanes || {}), twice = (await wait(), made.length), on = (await bob.ask('POST', '/api/games', { kind: 'shared', id })).body, there = s.online.get(on.code).def.mods?.challenges;
    check(was === undefined && lanes.length === terrain.zones.filter((z) => z.goal).length && lanes.every((n) => got.challenges.lanes[n].best > 1) && got.challenges.ground === groundHash(terrain) && JSON.stringify(terrain.lab.mods) === JSON.stringify(got) && twice === 1 && made.join() === 'My strips' && JSON.stringify(there) === JSON.stringify(got.challenges) && /not yet measured/.test(await admin(s.store, ['show', id])),
      `measured: a track in the library has its results to beat (${lanes.map((n) => `${n} ${got.challenges.lanes[n].best} s`).join(', ')}). They were measured once, come with its file and into a game on it, and the newer version nobody has let in yet has none`);
    s.online.end(s.online.get(on.code), 'over');
    const fake = { challenges: { ground: got.challenges.ground, lanes: { [lanes[0]]: { best: 999, pace: 5 } } }, tours: { stops: [1, 2] } };
    await ann.ask('POST', '/api/tracks', { def: await lab({ mods: fake }), author: 'Ann', id }); const mine = (await ann.ask('GET', `/api/tracks/${id}/file`)).body.mods, big = await ann.ask('POST', '/api/tracks', { def: await lab({ mods: { tours: { text: 'x'.repeat(5000) } } }), author: 'Ann', id });
    check(JSON.stringify(mine) === '{"tours":{"stops":[1,2]}}' && big.code === 422 && /tours.*may keep 4000/.test(big.body.error), `measured: what a maker writes into a track for a mod stays, but for what the server measures itself, and too much is refused (${big.body.error})`);
    const { mods } = s.store.version(id, v), mark = await s.measurer.mark; s.measurer._one = async () => { throw new Error('No such luck.'); }; s.store.run("UPDATE versions SET mods_by = 'older' WHERE track = ? AND version = ?", id, v); const at = printed.length; await s.measurer.look(); await s.measurer.look(); s.measurer._one = one; const after = s.store.version(id, v), said = printed.slice(at).flat().map(String).filter((t) => /No such luck/.test(t));
    check(after.mods === mods && after.mods_by === mark && said.length === 1 && /can be driven all the same/.test(said[0]), 'measured: when the trucks drive otherwise than they did it is measured anew; where that fails the old results stay, and it is said once');
    const slow = await new Measurer({ store: s.store, mods: [{ id: 'challenges', parts: ['track'] }], computing: 0 })._one(await lab()), none = await new Measurer({ store: s.store, mods: [{ id: 'challenges', parts: ['track'] }], longest: 30 })._one(await lab()).catch((e) => e.message);
    check(Object.keys(slow.challenges.lanes).length === 0 && none === 'It took too long.' && (await bob.ask('GET', '/mods/challenges/track.js')).code === 404, 'measured: when the time is up, a lane of which nothing is known has no result; a process that does not end is ended; and the part is not handed to pages');
    await ann.ask('POST', '/api/tracks', { def: await lab({ name: 'Something rude' }), author: 'Ann', id }); s.online.limits.seen.clear();   // or the uploads below are too many for an hour
  }
  await bob.ask('POST', `/api/tracks/${id}/report`, { why: 'offensive', said: 'look at this' });
  const reports = await admin(s.store, ['reports']); await admin(s.store, ['hide', id, 'Rude name']); s.online.sweep();
  const bye = await r.hear((m) => m.t === 'bye'), gone = (await bob.ask('GET', `/api/tracks/${id}`)).code, told = (await ann.ask('GET', '/api/tracks')).body.tracks.find((t) => t.id === id);
  check(/look at this/.test(reports) && bye.why === 'taken down' && gone === 404 && (await bob.ask('GET', '/api/library')).body.tracks.length === 0 && told.hidden === 'Rude name', 'library: a reported track is taken down everywhere, its games end, and its maker is told why');
  await admin(s.store, ['switch', 'games', 'off']); const off = await bob.ask('POST', '/api/games', { kind: 'lab', id: 'steps' }); await admin(s.store, ['switch', 'games', 'on']);
  const copy = path.join(data, 'copy.db'); await admin(s.store, ['backup', copy]); const c = new Store(copy), there = !!c.track(id); c.close();
  check(off.code === 503 && there && /games/.test(await admin(s.store, ['numbers'])) && /no track/.test(await why(() => admin(s.store, ['show', 'nope']))), 'operator: new games can be switched off, the numbers read, and the file copied while the server runs');
  // How tough the trucks are, from tuning.json in the data folder, which the server looks at while it runs.
  {
    const file = path.join(data, 'tuning.json'), tune = (...args) => admin(s.store, ['tuning', ...args], {}, file), numbers = async () => { await s.tuning.look(); return (await bob.ask('GET', '/api/online')).body.tuning; }, at = printed.length, said = () => printed.slice(at).flat().map(String);
    const plain = await numbers(), word = await tune('set', 'damage.trees', '0.6'), one = await numbers(), shown = await tune(), two = (await tune('set', 'damage.wheel.takes', '6400'), await numbers()), kept = JSON.parse(await fs.readFile(file, 'utf8'));
    check(JSON.stringify(plain) === JSON.stringify(BUILT_IN) && /0\.6, and was 1\./.test(word) && one['damage.trees'] === 0.6 && two['damage.trees'] === 0.6 && two['damage.wheel.takes'] === 6400 && Object.keys(kept).length === 2 && shown.split('\n').filter((l) => l.startsWith('* damage')).length === 1 && Object.keys(BUILT_IN).every((n) => shown.includes(n)) && !said().length,
      'tuning: what is set reaches the pages loaded after it, while the server runs, and "tuning" shows all there is and what is changed');
    const no = await Promise.all([['set'], ['set', 'damage.tree', '1'], ['set', 'damage.trees'], ['set', 'damage.trees', '0,5'], ['set', 'damage.trees', '-1'], ['set', 'damage.repair.least', '9'], ['reset', 'nope'], ['more']].map((args) => why(() => tune(...args)))), same = JSON.stringify(await numbers()) === JSON.stringify(two);
    check(no.every(Boolean) && /The names are/.test(no[1]) && /without a unit/.test(no[3]) && /from 0 to 10.*Nothing was changed/.test(no[4]) && /or less.*Nothing was changed/.test(no[5]) && same, `tuning: what makes no sense is refused with what to say instead (${no[4]})`);
    await fs.writeFile(file, '{ "damage.trees": 0.7, "damage.tree": 1 }'); const slip = await numbers(); await s.tuning.look(); const told = said().length; await fs.writeFile(file, '{ "damage.trees": 0.8, }'); const torn = await numbers(), stuck = await why(() => tune('set', 'damage.trees', '1')), look = await tune(), well = (await bob.ask('GET', '/healthz')).code;
    check(slip['damage.trees'] === 0.7 && slip['damage.wheel.takes'] === BUILT_IN['damage.wheel.takes'] && told === 1 && /damage\.tree".*Correct the name/.test(said()[0]) && torn['damage.trees'] === 0.7 && said().length === 2 && /missing comma/.test(said()[1]) && /put right first/.test(stuck) && /WRONG IN THE FILE/.test(look) && well === 200,
      'tuning: a mistake in the file is said once, with what to do, and the server goes on: a wrong name is left out, and of a file that is torn nothing is taken');
    const back = await tune('reset'), old = await fs.readFile(`${file}.old`, 'utf8'), end = await numbers(), twice = await tune('reset'), nowhere = path.join(data, 'not', 'yet', 'tuning.json'); await tuningCommand(nowhere, ['set', 'damage.trees', '2']); await tuningCommand(nowhere, ['set', 'damage.repair.most', '9']); await tuningCommand(nowhere, ['reset', 'damage.trees']);
    check(/\.old/.test(back) && /0\.8/.test(old) && JSON.stringify(end) === JSON.stringify(BUILT_IN) && /already/.test(twice) && await fs.readFile(nowhere, 'utf8') === '{\n  "damage.repair.most": 9\n}\n', 'tuning: reset takes one back, or all of them and keeps what was set beside it; a folder that is not there yet is made');
  }
  await ann.ask('DELETE', '/api/account');
  check(s.store.track(id) === null && s.store.get('SELECT count(*) AS n FROM identities').n === 0 && (await ann.ask('GET', '/api/tracks')).body.tracks.length === 0, 'account: deleting it takes its tracks and sign-ins with it at once');
  const raw = async (file) => (await Promise.all(['', '-wal'].map((x) => fs.readFile(file + x).catch(() => Buffer.alloc(0))))).map((b) => b.toString('latin1')).join(''), here = await raw(path.join(data, 'low-range.db'));
  check(here.includes('sessions') && !/look at this|From the phone|Something rude/.test(here), 'account: nor are its tracks, or what was said in a report about one, left in the bytes of the file');
  // A file from a server that did not overwrite what it deleted is written anew, once.
  const was = path.join(data, 'older.db'), o1 = new Store(was); o1.db.exec('PRAGMA secure_delete = OFF'); const o = o1.guest('Otto').account.id, kept1 = o1.saveTrack(o, 'Otto', { name: 'DELETEDTRACK', tip: 'x'.repeat(9000) }, {}).id; o1.saveTrack(o1.guest('Pat').account.id, 'Pat', { name: 'KEPTTRACK', tip: '' }, {}); o1.run('DELETE FROM tracks WHERE id = ?', kept1); o1.close();
  const had = (await raw(was)).includes('DELETEDTRACK'), o2 = new Store(was); o2.renew(); o2.tidy(); const now2 = await raw(was); o2.run = () => { throw new Error('once more'); }; o2.renew(); o2.close();
  check(had && !now2.includes('DELETEDTRACK') && now2.includes('KEPTTRACK'), 'account: nor what servers before this one deleted, once the file has been written anew');
  const eve = new Browser(), save = async (b) => b.ask('POST', '/api/tracks', { def: await lab(), author: 'Eve' }), first = await save(eve); await signIn('player-9', eve);
  await admin(s.store, ['ban', first.body.id]); await eve.ask('DELETE', '/api/account');
  const wiped = s.store.track(first.body.id) === null && eve.jar.size === 0; await signIn('player-9', eve);
  const barred = (await save(eve)).code, left = s.store.get('SELECT name, banned, (SELECT count(*) FROM sessions WHERE account = accounts.id) AS lines FROM accounts WHERE banned = 1');
  check(wiped && barred === 403 && left.name === '' && left.lines === 1, 'account: who is kept out stays so after deleting the account and signing in again, though the tracks are gone');
}

// Large tracks: what the server takes and what not, and what they may take of its memory, its line and its disk.
{
  const { limits } = s.online, dan = new Browser(), eli = new Browser(), send = (b, def, more = {}) => { limits.seen.clear(); return b.ask('POST', '/api/tracks', { def, author: 'Dan', ...more }); };
  const maps = []; for (const [i, { id }] of BIOMES.entries()) maps.push(await newTrailDef({ name: `Trail ${i}`, size: 512, seed: 7 + i, biome: id, ground: GROUNDS[i % GROUNDS.length].id, profile: PROFILES[i % PROFILES.length].id }));
  const most = { trees: 0, pits: 0, roads: 0, roadPoints: 0, height: 0 }, take = (k, n) => { most[k] = Math.max(most[k], n); };
  for (const m of maps) { const e = await unpack(m.data), H = (await buildLab(m)).terrain.heights; let lo = Infinity, hi = -Infinity; for (const h of H) { lo = Math.min(lo, h); hi = Math.max(hi, h); } take('trees', e.trees.length / 6); take('pits', e.mudPits?.length || 0); take('roads', e.roads.length); take('roadPoints', e.roads.reduce((n, P) => n + P.length, 0)); take('height', Math.round(hi - lo)); }
  check(maps.length > 3 && Object.entries(most).every(([k, n]) => n <= LIMITS[k]), `large: a trail map of 512 m of each country is under every limit of a shared track (${Object.entries(most).map(([k, n]) => `${k} ${n} of ${LIMITS[k]}`).join(', ')})`);
  const heavy = maps.reduce((a, b) => (b.data.length > a.data.length ? b : a)), bytes = JSON.stringify(heavy).length;
  const trail = await send(dan, heavy), plain = await send(dan, newLab('plain', 'Plain', { size: 512, cell: 0.5 })), list = (await dan.ask('GET', '/api/tracks')).body.tracks.map((t) => t.name).sort(), back = (await dan.ask('GET', `/api/tracks/${trail.body.id}/file`)).body;
  check(trail.code === 201 && plain.code === 201 && list.join() === `Plain,${heavy.name}` && back.data === heavy.data && JSON.stringify(back.trail) === JSON.stringify(heavy.trail), `large: a trail map of 512 m as it was grown, ${(bytes / 1e6).toFixed(1)} MB, and a bare pad of 512 m are taken, listed, and come back as they were${trail.code === 201 ? '' : `. The first was refused: ${trail.body?.error}`}`);
  const fine = await send(dan, { ...newLab('fine', 'Fine', { size: 256, cell: 0.25 }), size: 512 }), over = await send(dan, { ...heavy, data: 'A'.repeat(LIMITS.bytes) });
  check(fine.code === 422 && /grid of 0\.5 m, or one of up to 256 m with a grid of 0\.25 m/.test(fine.body.error) && over.code === 413 && /may have 6 MB.*use a smaller pad, or shape less of it/.test(over.body.error), `large: 512 m on the 0.25 m grid is refused ("${fine.body.error}"), and so is what is over the limit ("${over.body.error}")`);
  const g = await dan.ask('POST', '/api/games', { kind: 'shared', id: trail.body.id }), r = join(g.body.code), there = await r.hear((m) => m.t === 'welcome'), ground = (await dan.ask('GET', `/api/games/${g.body.code}/track`)).body; r.close();
  check(g.code === 201 && there && ground.def.data === heavy.data && ground.track.name === heavy.name, 'large: a game on such a map is made like any other, and whoever joins gets its ground');

  // As many bytes of brackets as of ground would make millions of things on the thread that has everybody's connections.
  const parse = JSON.parse; let parsed = 0; JSON.parse = (t, ...a) => { parsed = Math.max(parsed, t.length); return parse(t, ...a); };
  let junk; try { junk = await Promise.all([`{"def":[${'{},'.repeat(1e6)}0]}`, `{"def":{"data":"AAAA","x":[${'[],'.repeat(1e6)}0]}}`].map((b) => send(eli, null, {}) && eli.ask('POST', '/api/tracks', b))); } finally { JSON.parse = parse; }
  check(junk.every((a) => a.code === 400 && /lab editor/.test(a.body.error)) && parsed < 1e5, `large: three megabytes of brackets are turned away before they are read (${parsed} letters at most were), with a word what to do ("${junk[0].body.error}")`);

  // Bytes on their way. A page that sends slowly, or not at all, holds what it said it would send.
  const room = new Room(10, 6), held = [room.take('a', 6), room.take('a', 1), room.take('b', 5), room.take('b', 4), room.take('c', 1)]; room.give('a', 6); const later = room.take('c', 1); room.give('b', 4); room.give('c', 1);
  const slow = () => new Promise((ok) => { const x = net.connect(port, '127.0.0.1', () => { x.write(`POST /api/tracks HTTP/1.1\r\nHost: localhost:${port}\r\nOrigin: http://localhost:${port}\r\nContent-Type: application/json\r\nContent-Length: ${LIMITS.bytes}\r\n\r\n{`); setTimeout(ok, 200, x); }); x.on('error', () => {}); });
  limits.seen.clear(); const lines = [await slow(), await slow()], third = await send(eli, await lab()); for (const x of lines) x.destroy(); await sleep(300); const after = await send(eli, await lab());
  check(held.join() === 'true,false,false,true,false' && later && room.held === 0 && room.by.size === 0 && third.code === 503 && /Try again in a minute/.test(third.body.error) && after.code === 201, `large: two tracks that never quite arrive hold up a third from the same address, and no longer than they last (${third.code}, then ${after.code})`);

  // Bytes on the disk. Earlier versions make room first; when that is not enough, the answer says what to delete.
  let plays; const was = { ...ROOM }, own = s.store.who(dan.jar.get('lr_session')).id, has = () => s.store.get('SELECT total(octet_length(v.def)) AS n, count(*) AS v FROM tracks t JOIN versions v ON v.track = t.id WHERE t.account = ?', own);
  try {
    ROOM.bytes = Math.round(bytes * 2.5);
    for (let i = 1; i < 5; i++) await send(dan, { ...heavy, name: `Trail, try ${i}` }, { id: trail.body.id });
    const kept = has(), full = await send(dan, maps.find((m) => m !== heavy)), more = await send(dan, { ...maps.find((m) => m !== heavy), name: 'One more' }), t = s.store.track(trail.body.id);
    check(kept.n <= ROOM.bytes && kept.v === 3 && t.version === 5 && t.name === 'Trail, try 4' && s.store.version(t.id, 5) && has().n <= ROOM.bytes && full.code === 201 && more.code === 409 && /MB.*Delete one first/.test(more.body.error), `large: an account keeps to its megabytes: earlier versions go first (${(kept.n / 1e6).toFixed(1)} MB in ${kept.v} versions after five saves), and then a new track is refused ("${more.body.error}")`);
    ROOM.bytes = was.bytes; ROOM.all = s.store.size(); const no = await send(dan, await lab()); plays = await dan.ask('POST', '/api/games', { kind: 'lab', id: 'steps' });
    check(no.code === 503 && /no room.*Yours is kept in this browser/.test(no.body.error) && plays.code === 201, `large: when the file is full no track is taken, and games go on ("${no.body.error}")`);
  } finally { Object.assign(ROOM, was); }
  check(ROOM.bytes * 100 <= ROOM.all && LIMITS.bytes * 2 <= ROOM.coming[1] && 10 * LIMITS.bytes <= ROOM.leaving[1], 'large: the limits fit each other: a hundred full accounts into the file, two of the largest tracks on their way from one address, and ten to one');
  const rules = { ...limits.rules }; let spent; limits.seen.clear();
  try { limits.rules.sent = [1000, 3600]; const sent = await dan.ask('POST', '/api/tracks', { def: await lab() }); limits.rules.down = [1000, 600]; const down = await dan.ask('GET', `/api/tracks/${trail.body.id}/file`); spent = [sent, down]; } finally { limits.rules = rules; limits.seen.clear(); }
  check(spent[0].code === 429 && /large tracks in a short time.*in an hour/.test(spent[0].body.error) && spent[1].code === 429 && /Wait a few minutes/.test(spent[1].body.error), 'large: what one address may send and load is counted in bytes, and the answers say how long to wait');

  // The name of a version is read from beside it. One that a server before this one saved has it only in its file.
  s.store.run('UPDATE versions SET facts = ? WHERE track = ? AND version = 1', '{"lanes":1}', plain.body.id); const old = s.store.words(plain.body.id, 1); let read = 0; const whole = s.store.version; s.store.version = (...a) => { read++; return whole.apply(s.store, a); }; const now = s.store.words(trail.body.id, 5); s.store.version = whole;
  check(old.name === 'Plain' && now.name === 'Trail, try 4' && read === 0, 'large: the name of a version is known without its megabytes, also one that an earlier server saved');

  // Loading. What is on its way is given back when it has arrived, when whoever asked is gone, and when they take their time: here a second, by a page that reads a little now and then. The track is larger than what the system takes off the server's hands by itself.
  const room2 = s.api.leaving, bulk = 12e6, wide = s.store.saveTrack(own, '', { name: 'Bulk', tip: '', data: 'A'.repeat(bulk) }, {}).id, idle = await (async () => { for (let i = 0; i < 100 && room2.held; i++) await sleep(20); return room2.held; })();
  const load = (drip) => new Promise((ok) => { const x = net.connect(port, '127.0.0.1', () => x.write(`GET /api/tracks/${wide}/file HTTP/1.1\r\nHost: localhost:${port}\r\nCookie: ${dan.cookie}\r\n\r\n`)); let got = 0, timer; x.on('error', () => {}); x.on('data', (c) => { got += c.length; x.pause(); if (drip) timer = setTimeout(() => x.resume(), 100); }); x.on('close', () => clearTimeout(timer)); setTimeout(() => ok({ x, got: () => got }), 300); });
  limits.seen.clear(); const left = await load(false), during = room2.held; left.x.destroy(); await sleep(200); const broken = room2.held; let drip, holding, cut;
  try { ROOM.taking = 1000; drip = await load(true); holding = room2.held; await until(() => !room2.held, 5000); cut = [room2.held, drip.got()]; } finally { ROOM.taking = was.taking; drip?.x.destroy(); }
  check(idle === 0 && during > bulk && broken === 0 && holding === during && cut[0] === 0 && cut[1] < bulk && was.taking <= 180e3, `large: the room for loading is free again after a load, after one that was broken off, and after a second when a page takes a second too long (${[idle, broken, cut[0]].join(', ')} bytes held; it had ${(cut[1] / 1e6).toFixed(1)} of ${bulk / 1e6} MB)`); s.store.deleteTrack(wide);
  let whole2 = 0; const ver = s.store.version; s.store.version = (...a) => { whole2++; return ver.apply(s.store, a); }; const stringify = JSON.stringify; let wrote = 0;
  const seat = await dan.ask('POST', '/api/games', { kind: 'shared', id: trail.body.id }); await dan.ask('GET', `/api/games/${seat.body.code}/track`); whole2 = 0;
  JSON.stringify = (v, ...a) => { const t = stringify(v, ...a); wrote = Math.max(wrote, t?.length || 0); return t; }; let turned;
  try { limits.seen.clear(); limits.rules.down = [1000, 600]; turned = [await dan.ask('GET', `/api/tracks/${trail.body.id}/file`), await dan.ask('GET', `/api/games/${seat.body.code}/track`)]; } finally { s.store.version = ver; JSON.stringify = stringify; limits.rules = rules; limits.seen.clear(); s.online.end(s.online.get(seat.body.code), 'over'); }
  check(turned.every((a) => a.code === 429) && whole2 === 0 && wrote < 1e5 && room2.held === 0, `large: a load that is refused costs nothing: neither the track nor the game's ground is read for it (${whole2} reads, ${wrote} letters written)`);

  // A new version takes the place of the one before, not a place beside it. What an account has too much of goes in pieces.
  try {
    ROOM.bytes = Math.round(s.store.held(own) + bytes * 0.5); const instead = await send(dan, { ...heavy, name: 'Trail, instead' }, { id: trail.body.id });
    check(instead.code === 201, `large: an account that is nearly full can still save a new version of a track (${instead.code}${instead.code === 201 ? '' : `: ${instead.body.error}`})`);
  } finally { Object.assign(ROOM, was); }
  { const st = new Store(':memory:'), who = st.guest('').account.id, data = 'A'.repeat(5e6), n = () => st.get('SELECT total(octet_length(def)) AS n FROM versions').n, t = st.saveTrack(who, '', { name: '0', tip: '', data }, {}).id; for (let i = 1; i < 11; i++) st.saveTrack(who, '', { name: String(i), tip: '', data }, {}, t);
    const steps = [n()]; for (let i = 11; i < 16; i++) { st.saveTrack(who, '', { name: String(i), tip: '', data }, {}, t, 12e6); steps.push(n()); } st.close();
    check(steps[0] > 5e7 && steps.every((x, i) => !i || steps[i - 1] - x < 2.6e7) && steps.at(-1) <= 12e6, `large: an account from before there was a limit gets under it in a few saves, none of which drops everything at once (${steps.map((x) => (x / 1e6).toFixed(0)).join(', ')} MB)`); }

  // The operator makes room: hiding and banning do not, deleting does.
  { const junk = [new Browser(), new Browser()], ids = []; for (const b of [junk[0], junk[0], junk[1]]) ids.push((await send(b, { ...heavy, name: 'Junk' })).body.id);
    const full = s.store.size(); await admin(s.store, ['hide', ids[0], 'Junk']); await admin(s.store, ['ban', ids[2]]); const still = s.store.size(); ROOM.all = full; const [no1, table, slip, none] = [await send(eli, await lab()), await admin(s.store, ['room', '3']), await why(() => admin(s.store, ['delete', ids[2], 'nope'])), await why(() => admin(s.store, ['delete']))], safe = !!s.store.track(ids[2]);
    const said = [await admin(s.store, ['delete', ids[2].toLowerCase()]), await admin(s.store, ['delete', ids[0], 'all'])], yes = await send(eli, await lab()); ROOM.all = was.all;
    check(full - still < 1e5 && no1.code === 503 && ids.every((id) => table.includes(id) || table.includes(trail.body.id)) && /MB of .* MB are in use/.test(table) && /no track "nope"/.test(slip) && /Say which tracks/.test(none) && safe && said.every((t) => /Deleted .*Junk[\s\S]*room for \d/.test(t)) && ids.every((id) => !s.store.track(id)) && s.store.track(trail.body.id) && full - s.store.size() > bytes * 2.5 && yes.code === 201, `operator: hiding and banning free no room in the file, deleting a track or all of its maker does, and then tracks are taken again (${no1.code}, then ${yes.code}; "${said[1].split('\n').at(-1)}")`); }
  for (const code of [g.body.code, plays.body.code]) s.online.end(s.online.get(code), 'over');   // their seats are for the games of the checks below
  await dan.ask('DELETE', '/api/account'); await eli.ask('DELETE', '/api/account');
}

// What went on, as the record has it.
/** Ask the record until the answer is as it should be; the answer as it is after 10 s. */
const recorded = async (name, params, fits = (x) => x) => { for (let i = 0; ; i++) { s.activity._send(); const r = await s.activity.ask(name, params); if (fits(r) || i > 100) return r; await sleep(100); } };
const guestOf = (browser, name) => { const { account, token } = s.store.guest(name); browser.jar.set('lr_session', token); return account; };
{
  const cy = new Browser(), key = 'cystabcystab', visit = fingerprint('tab', key), account = guestOf(cy, 'Cy'), cookie = 'cysguestcookie0123456789', tab = { 'X-Low-Range-Tab': key }; cy.jar.set('lr_guest', cookie);
  const line = (game, more = {}) => join(game, { name: 'Cy', key, headers: { Cookie: cy.cookie }, ...more }), there = (r) => r.hear((m) => m.t === 'welcome');
  const g = (await cy.ask('POST', '/api/games', { kind: 'lab', id: 'surfaces', drivers: 3 }, tab)).body, id = s.online.get(g.code).id;
  const a = line(g.code, { drive: () => [1, 0, 0, 0] }); a.commands.push({ type: 'start', value: 1 }, { type: 'lock', axle: 'rear', value: true }); await there(a);
  const bot = join(g.code, { name: 'Robot' }); await there(bot);
  await a.hear((m) => m.t === 'run' && m.name === 'Cy', 30000); a.close(); await sleep(200);
  const b = line(g.code); await there(b); const c = line(g.code); await there(c); await b.closed; b.close();      // back, and then once more in another tab line
  const gone = line(g.code); gone.ws.addEventListener('open', () => gone.close()); await gone.closed; await sleep(300);   // and one that hangs up before it is in
  const back = line(g.code); await there(back); await sleep(300); const moving = back.snapshots > 2;
  const d = line(g.code, { car: 'swb', kit: 'lift-5' }), other = await there(d); await sleep(500); d.say({ t: 'leave' }); await d.closed;
  const r = await recorded('game', { id }, (x) => x?.drives.length === 3 && x.drives.filter((y) => y.ended).length === 2), [d1, d2] = r.drives.filter((x) => !x.robot), robot = r.drives.find((x) => x.robot), who = `a:${account.who}`;
  const of = (x) => r.events.filter((e) => e.drive === x.id).map((e) => e.type), types = of(d1), one = (t) => types.filter((x) => x === t).length;
  check(r.drives.length === 3 && moving && other.id && d1.why === 'other vehicle' && d2.why === 'left' && d2.car === 'swb' && d2.kit === 'lift-5' && [d1, d2].every((x) => x.visit === visit && x.player === who && x.name === 'Cy' && x.ended && x.seconds > 0) && !robot.ended && r.game.most === 2 && r.game.player === who && r.game.name === g.track.name && r.game.places === 3,
    'record: a game with its drivers. Coming back, and a second tab, go on with the drive; another vehicle is another drive; a robot is marked as one');
  check(d1.metres > 95 && d1.metres < 400 && d1.top > 30 && d1.starts === 1 && r.runs.length === 1 && r.runs[0].drive === d1.id && r.runs[0].lane === s.online.get(g.code).def.starts[1].name && r.runs[0].outcome === 'cleared' && r.runs[0].best && r.runs[0].pitch < 45 && one('joined') === 1 && one('left') === 1 && one('line lost') >= 1 && one('came back') >= 3 && one('start') === 1 && one('lock') === 1 && of(d2).join() === 'joined,left',
    `record: what was driven, ${d1.metres} m and one run on ${r.runs[0]?.lane}, told once, and what happened: ${types.join(', ')}`);
  const [route, ...rest] = await recorded('routes', { drive: d1.id }), p = route.points, lab1 = s.online.get(g.code).def.starts[1]; let from = -1; for (let i = 0; i < p.length; i += 4) if (p[i + 3] === -1) from = i;
  check(!rest.length && p[3] === -1 && from >= 0 && p.length >= 16 && p.some((x, i) => i % 4 === 3 && x > 200) && route.marks.some((m) => m.type === 'start' && Math.abs(m.x - lab1.x) < 0.1), `record: the way, in ${p.length / 4} points, from where the truck was put`);

  // What goes through the API, by whom, and for whom it stays.
  await cy.ask('POST', '/api/games', { kind: 'lab', id: 'nothing' }, tab); await line('AAAAAA').closed; await cy.ask('POST', `/api/tracks`, { def: 'x' }, tab); await cy.ask('POST', '/api/leave', {}, { 'X-Low-Range-Tab': 'Not A Key!' });
  const { rows } = await recorded('events', { player: who, type: 'game made,game refused,refused,track refused,signed out' }, (x) => x.rows.length === 5), had = rows.map((e) => `${e.type} ${e.data.why || ''}`.trim());
  check(had.slice(1).join() === 'track refused This is not a Low Range lab file. Pick a file made with Save lab or Export in the lab editor.,refused gone,game refused no track,game made' && had[0] === 'signed out' && rows.at(-1).game === id && rows.slice(1).every((e) => e.visit === visit), 'record: what is asked of the server is known for the tab and the account that asked');
  const fay = new Browser(), hers = guestOf(fay, 'Fay'), t = s.store.saveTrack(hers.id, 'Fay', checkLab(await lab()), { lanes: 1 }).id, change = (b) => fay.ask('POST', `/api/tracks/${t}`, b, { 'X-Low-Range-Tab': 'faysfaysfays' });
  await change({ sharing: 'link' }); await change({ sharing: 'link' }); await change({ list: false }); await cy.ask('POST', `/api/tracks/${t}/report`, { why: 'offensive', said: 'words of anger' });
  await change({ list: true }); s.store.signIn('google', 'fay', '', hers); s.store.prove(t, 1, 5, 'stock'); await change({ list: true }); await change({ list: true }); await change({ sharing: 'private' });
  const save = async () => (await fay.ask('POST', '/api/tracks', { def: JSON.parse(s.store.version(t, 1).def), id: t })).code, saves = [await save(), await save(), (await fay.ask('POST', '/api/tracks/AAAAAAAAAA', { list: true })).code]; await fay.ask('DELETE', `/api/tracks/${t}`);
  const did = await recorded('events', { player: `a:${hers.who}` }, (x) => x.rows.length === 8), told = (await recorded('events', { type: 'track reported' })).rows.find((e) => e.data.track === t);
  check(saves.join() === '201,201,404' && did.rows.map((e) => e.data.why || e.type).join() === 'track deleted,not theirs,track saved,track withdrawn,track private,track sent in,not signed in,track shared' && did.rows.every((e) => e.type === 'track refused' || (e.data.track === t && e.data.name === 'My strips')) && told.data.why === 'offensive' && !JSON.stringify(told).includes('anger'), 'record: what becomes of a track, told only when it changes, and what was refused; a report with the reason that was picked, not with what was written');

  // Signing in: a guest account that goes takes its past along; one that only gets a name keeps it.
  const eve = new Browser(), early = guestOf(eve, 'Eve'), dee = new Browser(), late = guestOf(dee, 'Dee');
  await eve.ask('POST', '/api/games', { kind: 'world' }); await signIn('player-7', eve); const same = s.store.who(eve.jar.get('lr_session')).who === early.who;
  const deesTab = 'deestabdeestab', dg = (await dee.ask('POST', '/api/games', { kind: 'lab', id: 'surfaces' })).body, dees = async (b = dee) => { const r = join(dg.code, { name: 'Dee', key: deesTab, headers: { Cookie: b.cookie } }); await there(r); return r; }, d3 = await dees(); d3.close(); await signIn('player-7', dee); const d4 = await dees();
  const p7 = await recorded('player', { id: `a:${late.who}` }, (x) => x?.events.filter((e) => e.type === 'signed in').length === 2 && x.events.some((e) => e.type === 'came back'));
  check(same && s.store.account(late.id) === null && p7.player === `a:${early.who}` && p7.events.filter((e) => e.type === 'game made').length === 2 && p7.drives.length === 1 && !p7.drives[0].ended, 'record: signing in brings what the guest account did to the account signed in to, and a drive goes on over it');
  // Somebody else signs in in that tab while the truck waits, and one account is deleted while another is being signed in to.
  const flo = new Browser(), hisWho = guestOf(flo, 'Flo').who; d4.close(); await d4.closed; const d5 = await dees(flo), two = await recorded('game', { id: s.online.get(dg.code).id }, (x) => x?.drives.length === 2), of2 = (w) => two.drives.find((x) => x.player === `a:${w}`);
  check(of2(early.who)?.why === 'other account' && of2(hisWho) && !of2(hisWho).ended && d5.id === d3.id, 'record: with another account in the same tab the truck stays, and another drive begins');
  const gus = new Browser(), gone2 = guestOf(gus, 'Gus'), again2 = new Browser(); again2.jar.set('lr_session', gus.jar.get('lr_session')); d5.close();
  meanwhile = async () => { meanwhile = null; await again2.ask('DELETE', '/api/account'); }; const { r: in7 } = await signIn('player-7', gus); await recorded('facts');
  check(/signin=yes/.test(in7.headers.get('location')) && await recorded('player', { id: `a:${gone2.who}` }, (x) => x === null) === null, 'record: an account deleted while another is being signed in to is not taken for a part of that one');

  // Who claims to be a robot.
  const claim = async (key, headers) => { const r = join(dg.code, { name: 'Claims', key, headers }); await there(r); r.close(); return (await recorded('player', { id: `v:${fingerprint('tab', key)}` })).robot; };
  const afar = { 'X-Forwarded-For': '192.0.2.7' }; config.adminToken = 'k'.repeat(24);
  const claims = [await claim('robotclaims1', {}), await claim('robotclaims2', afar), await claim('robotclaims3', { ...afar, Authorization: `Bearer ${config.adminToken}` }), await claim('robotclaims4', { ...afar, Authorization: 'Bearer ' })]; config.adminToken = '';
  check(claims.join() === 'true,false,true,false' && await claim('robotclaims5', { ...afar, Authorization: 'Bearer ' }) === false, 'record: a robot is believed to be one when it comes from the server itself or with the admin token, and nobody else is');

  // Nothing that names anybody, and nothing left of who deletes the account.
  const files = (await fs.readdir(data)).filter((f) => f.startsWith('activity.db')), bytes = async () => Buffer.concat(await Promise.all(files.map((f) => fs.readFile(path.join(data, f)).catch(() => Buffer.alloc(0))))), all = await bytes();
  check([key, cookie, eve.jar.get('lr_session'), '127.0.0.1', '::1'].every((x) => !all.includes(x)) && all.includes(visit), 'record: no key, cookie or address is in the file');
  const again = new Browser(); again.jar.set('lr_session', s.store.session(account.id)); await again.ask('DELETE', '/api/account');
  const none = await recorded('player', { id: who }, (x) => x === null), left = await recorded('game', { id });
  check(none === null && left.drives.length === 1 && left.drives[0].robot && left.runs.length === 0 && left.game.player === '' && left.events.every((e) => e.drive === robot.id || !e.drive), 'record: deleting the account erases its drives, runs and events; the game stays, without who made it');
  bot.close();
  // Whoever has no account writes to the operator, who types "erase" while the server goes on writing.
  {
    const file = path.join(data, 'activity.db'), rec = { file, days: 90 }, type = (id, more = {}) => admin(s.store, ['erase', id], { ...rec, ...more }), nobody = `v:${fingerprint('tab', 'nobody')}`;
    const drive = (name, number, age, left = false) => ({ number, age, left, name, car: 'swb', kit: '', track: { kind: 'lab', id: 'steps' }, totals: { seconds: age, moving: age, metres: 5 * age, top: 30, recoveries: 0, over: 0, edges: 0, starts: 0 }, pieces: [{ n: number, route: [0, 1, 1, -1, 20, 90, 9, 90], events: [{ type: 'recovered', ago: 1, data: { x: 1, z: 1 } }], runs: [] }] });
    const olga = new Browser(), tell = (key, d, b = olga) => b.ask('POST', '/api/visit', { page: 1, errors: [], drive: d }, { 'X-Low-Range-Tab': key }), of = (key) => `v:${fingerprint('tab', key)}`;
    await tell('olgastabolga', drive('Olga Unmistakable', 1, 30)); await tell('otherstabother', drive('Pia', 1, 30), new Browser());
    const had = await recorded('player', { id: of('olgastabolga') }, (x) => x?.drives.length), said = await type(of('olgastabolga')), raw = await bytes();
    check(had.events.length === 1 && /Erased "Olga Unmistakable", one browser tab/.test(said) && /1 visit with 1 drive/.test(said) && /games they made/.test(said) && !/account/.test(said) && await recorded('player', { id: of('olgastabolga') }) === null && (await recorded('player', { id: of('otherstabother') })).drives.length === 1 && !raw.includes('Olga Unmistakable') && raw.includes('Pia'), `erase: one tab goes while the server runs, is said by name, and is gone from the file as well; others stay\n${said}`);
    await tell('olgastabolga', drive('Olga Unmistakable', 1, 40)); await tell('olgastabolga', drive('Olga again', 2, 0.1, true)); const after = await recorded('player', { id: of('olgastabolga') }, (x) => x?.name === 'Olga again');
    check(after.drives.length <= 1 && !after.names.some((n) => n.name === 'Olga Unmistakable'), 'erase: a page that is still open does not bring back what was erased');

    // By the cookie, and then an account: both ids lead to the same player.
    const rosa = new Browser(), hers = 'rosastabrosa'; await rosa.ask('POST', '/api/follow', { follow: true }, { 'X-Low-Range-Tab': hers }); const g = `g:${fingerprint('guest', rosa.jar.get('lr_guest'))}`; await tell(hers, drive('Rosa', 1, 30), rosa); await tell('rosasothertab', drive('Rosa', 1, 30), rosa);
    const account2 = guestOf(rosa, 'Rosa'), t = s.store.saveTrack(account2.id, 'Rosa', checkLab(await lab({ name: 'Hers' })), { lanes: 1 }).id; await tell(hers, null, rosa); await recorded('player', { id: g }, (x) => x?.known === 'account' && x.drives.length === 2);
    const told = await type(g);
    check(told.includes(`a:${account2.who}`) && /known by an account/.test(told) && /2 visits with 2 drives/.test(told) && /1 track\b.*Delete my account.*ban <track>/.test(told) && !!s.store.account(account2.id) && !!s.store.track(t) && await recorded('player', { id: `a:${account2.who}` }) === null, `erase: whoever was found by the cookie goes with the account's visits; the account and its track stay, and it says who can delete them\n${told}`);
    s.store.forget(account2.id);

    // What can go wrong, in words that help.
    const locked = new Store(':memory:'); locked.db.exec(`ATTACH '${file}' AS r; BEGIN IMMEDIATE; UPDATE r.servers SET slot = slot`); const held = await why(() => type(of('otherstabother'), { patience: 100 })); locked.db.exec('ROLLBACK'); locked.close();
    const broken = path.join(data, 'broken.db'); await fs.writeFile(broken, 'this is no database, whatever its name says. '.repeat(200)); const [none0, wrong, missing, off, bad] = await Promise.all([type(nobody), type('Olga'), type(nobody, { file: path.join(data, 'nowhere.db') }), type(nobody, { file: path.join(data, 'nowhere.db'), days: 0 }), type(nobody, { file: broken })].map((p) => why(() => p)));
    check(/held by another program, so nothing was erased/.test(held) && (await recorded('player', { id: of('otherstabother') })).drives.length === 1 && /Nobody on record/.test(none0) && /erase <player>/.test(wrong) && /DATA_DIR/.test(missing) && /ACTIVITY_DAYS is 0/.test(off) && /nothing was erased. See that/.test(bad) && !(await fs.readdir(data)).includes('nowhere.db'), `erase: a file that is held, damaged or not there, and an id that is not one, are told with what to do\n${[held, none0, wrong, missing, off, bad].join('\n')}`);
    // As deploy/admin.sh starts it: a program of its own, with the settings of the server.
    const run = (...args) => new Promise((done) => { const p = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server', 'admin.mjs'), ...args], { env: { ...process.env, DATA_DIR: data }, cwd: data }); let out = ''; for (const o of [p.stdout, p.stderr]) o.on('data', (d) => { out += d; }); p.on('close', (c) => done([c, out])); });
    const done = await run('erase', of('otherstabother')), twice = await run('erase', of('otherstabother')), help = await run();
    check(done[0] === 0 && /Erased "Pia"/.test(done[1]) && twice[0] === 1 && /^Nobody on record[^\n]*\n$/.test(twice[1]) && /erase <player>/.test(help[1]) && /numbers \[days\]/.test(help[1]) && !s.activity.trouble, 'erase: also as a program beside the server, which says so when it could not');
  }
  // One address gets only so much on record. The games know nothing of that, and a drive that is on record keeps its sums.
  {
    const all = s.online.limits, g = (await cy.ask('POST', '/api/games', { kind: 'lab', id: 'surfaces' })).body, id = s.online.get(g.code).id; s.online.limits = new Limits({ come: [2, 1e9], did: [3, 1e9] });
    // A whole truck waits 1 s after a recovery, so the six presses come one after another, each after that wait.
    const busy = (key) => { const r = join(g.code, { name: key, key, drive: () => [1, 0, 0, 0] }); r.done = (async () => { for (let i = 0; i < 6; i++) { r.commands.push({ type: 'recover' }); await sleep(1100); } })(); return r; };
    const [one, two] = [busy('manydrives11'), busy('manydrives22')]; await there(one); await there(two); await sleep(1000); const three = busy('manydrives33'), in3 = await there(three); await sleep(500); const lost = join('AAAAAA', { key: 'manydrives44' }); await lost.closed;
    three.close(); await sleep(200); const again = busy('manydrives33'), back = await there(again); await Promise.all([one.done, two.done, again.done]); for (const r of [one, two, again]) r.say({ t: 'leave' }); await Promise.all([one, two, again].map((r) => r.closed));
    const r = await recorded('game', { id }, (x) => x?.drives.length === 2 && x.drives.every((d) => d.ended)), did = r.events.filter((e) => !['joined', 'left', 'game made'].includes(e.type)), strangers = await Promise.all(['manydrives33', 'manydrives44'].map((k) => recorded('player', { id: `v:${fingerprint('tab', k)}` }, () => true)));
    check(in3.id && back.id === in3.id && r.drives.length === 2 && r.drives.every((d) => d.why === 'left' && d.recoveries === 6 && d.metres > 0) && did.length === 3 && did.every((e) => e.type === 'recovered') && strangers.join() === ',', `record: an address that begins many drives and does much in them is let in as ever, but not all of it goes on record (${r.drives.length} drives, ${did.length} events)`);
    s.online.limits = all;
  }
  // What was done in the tab before signing in goes too.
  const nora = new Browser(), hers2 = { 'X-Low-Range-Tab': 'norastabnora' }, ng = (await nora.ask('POST', '/api/games', { kind: 'lab', id: 'steps' }, hers2)).body, nid = s.online.get(ng.code).id, n = join(ng.code, { name: 'Nora', key: 'norastabnora' }); await there(n); n.say({ t: 'leave' }); await n.closed;
  const had3 = (await recorded('game', { id: nid }, (x) => x?.drives[0]?.ended)).drives.length; guestOf(nora, 'Nora'); await nora.ask('DELETE', '/api/account', null, hers2);
  const bare = await recorded('game', { id: nid }, (x) => !x.drives.length); check(had3 === 1 && !bare.drives.length && bare.game.player === '', 'record: deleting the account takes along what the tab did before signing in');
}
{
  // A mod puts a match on record, with the drives in its table.
  const was = { ...SECONDS }; Object.assign(SECONDS, { count: 0.1, drive: 0.2, pick: 0.1, last: 0.1 });
  const g = await newGame(url, { kind: 'lab', id: 'steps', mods: ['challenges'] }), a = join(g.code, { key: 'matchmatch01' }), b = join(g.code, { key: 'matchmatch02' }), say = (r, m) => r.say({ t: 'mod', mod: 'challenges', m });
  await Promise.all([a, b].map((r) => r.hear((m) => m.t === 'mod'))); say(a, { do: 'open', rounds: 3, lane: 0 }); await sleep(300); say(b, { do: 'join' }); await sleep(300); say(a, { do: 'begin' });
  const id = s.online.get(g.code).id, r = await recorded('game', { id }, (x) => x?.events.some((e) => e.type === 'match over')), begun = r.events.find((e) => e.type === 'match begun'), over = r.events.find((e) => e.type === 'match over');
  check(begun?.data.players === 2 && over?.data.rounds === 3 && over.data.table.length === 2 && over.data.table.every((x) => r.drives.some((y) => y.id === x.drive) && x.key === undefined), 'record: a match that began and its table, which names the drives');
  Object.assign(SECONDS, was); a.close(); b.close();
}
{
  // The lanes of a game's track are worked out in the worker, which has the ground, and handed over once. A match on a start that follows a road gets its time by the road.
  const was = SECONDS.count; SECONDS.count = 0.1;
  const { def } = await serpentine(), here = lanesOf((await buildLab(def)).terrain), track = { kind: 'lab', id: def.id, name: def.name }, g = s.online.open({ track, def, drivers: 2, contact: true, listed: false, mods: ['challenges'] }), a = join(g.code, { key: 'windingroad1' }), b = join(g.code, { key: 'windingroad2' }), say = (r, m) => r.say({ t: 'mod', mod: 'challenges', m });
  await Promise.all([a, b].map((r) => r.hear((m) => m.t === 'mod'))); const given = await s.online.mods.lanesOf(g.code); say(a, { do: 'open', rounds: 3, lane: 0 }); await sleep(300); say(b, { do: 'join' }); await sleep(300); say(a, { do: 'begin' });
  const { left } = (await a.hear((m) => m.t === 'mod' && m.m.view?.phase === 'drive')).m.view, none = s.online.open({ track, def, drivers: 2, contact: true, listed: false, mods: [] }), c = join(none.code); await c.hear((m) => m.t === 'welcome');
  check(JSON.stringify(given) === JSON.stringify(here) && given[0].path.length > 700 && left > 200 && left < 400 && (await s.online.mods.lanesOf(none.code)).length === 0, `lanes: the server part of a mod gets them from the worker, the same as a page works out (${given.length} lane, ${given[0]?.length.toFixed(0)} m along its road); a round of a match on it lasts ${left?.toFixed(0)} s; for a game without mods none are worked out`);
  SECONDS.count = was; for (const r of [a, b, c]) r.close();
}

// What a page tells of itself and of a drive the server did not see (its side of it: test/report.test.mjs).
{
  const hal = new Browser(), tab = { 'X-Low-Range-Tab': 'halstabhalstab', 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36' }, visit = fingerprint('tab', 'halstabhalstab'), number = 4711;
  const tell = (more = {}, own = {}, headers = {}) => hal.ask('POST', '/api/visit', { page: 5, graphics: 'light', fps: 41.5, delay: 33, loaded: 4100, errors: [], ...own, ...(more ? { drive: { number, age: 40, name: 'Hal', car: 'swb', kit: 'lift-5', track: { kind: 'lab', id: 'steps' }, totals: { seconds: 31, moving: 20, metres: 90, top: 22, recoveries: 0, over: 0, edges: 0, starts: 1 }, pieces: [{ n: 1, route: [0, 10, 10, -1, 20, 90, 10, 150], events: [{ type: 'start', ago: 20, data: { zone: 0, lane: 'Low', x: 1, z: 1 } }], runs: [{ ago: 5, zone: 0, lane: 'Low', outcome: 'cleared', time: 15, recoveries: 0, roll: 4, pitch: 9, best: true }] }], ...more } } : {}) }, { ...tab, ...headers });
  const first = await tell({}, { errors: [{ text: 'TypeError: x', where: 'src/hud.js:3' }] }), again = await tell({ totals: { seconds: 38, moving: 25, metres: 120, top: 23, recoveries: 0, over: 0, edges: 0, starts: 1 } }, { errors: [{ text: 'TypeError: x', where: 'src/hud.js:3' }] }), next = await tell({ left: true, pieces: [{ n: 2, route: [20, 170, 10, 150], events: [], runs: [] }] });
  const h = await recorded('player', { id: `v:${visit}` }, (x) => x?.drives[0]?.ended), d = h.drives[0], ways = await recorded('routes', { drive: d.id }), v = h.visits[0];
  check([first, again, next].every((r) => r.code === 200 && !r.headers.get('set-cookie')) && h.drives.length === 1 && d.page && d.id === fingerprint('drive', `halstabhalstab ${number}`) && d.why === 'left' && d.metres === 120 && d.seconds === 38 && d.car === 'swb' && d.kit === 'lift-5' && d.track === 'steps' && d.trackName === (await readLab(ROOT, 'steps')).name && d.points === 3 && ways[0].points.length === 12 && h.runs.length === 1 && h.events.map((e) => e.type).sort().join() === 'page error,start' && v.device === 'phone' && v.browser === 'Chrome 143' && v.fps === 41.5 && v.loaded === 4100 && v.graphics === 'light' && !h.robot,
    'reports: a drive alone is on record as the page\'s word, each thing in it once, though it was told twice; no cookie for it');
  const codes = [await tell({ number: 0 }), await tell(null, { page: 'x' }), await tell(null, {}, { 'X-Low-Range-Tab': 'no' }), await tell(null, { errors: [], x: 'x'.repeat(17000) }), await tell(null, {}, { Origin: 'http://evil.example' })].map((r) => r.code);
  check(codes.join() === '400,400,400,413,403', `reports: what makes no sense, is too large or comes from another site is refused (${codes.join(', ')})`);
  const t = s.store.saveTrack(guestOf(new Browser(), 'Ivy').id, 'Ivy', checkLab(await lab({ name: 'Ivy\'s lab' })), { lanes: 1 }).id, on = (id, n, version = 1, left = false) => tell({ number: n, left, track: { kind: 'shared', id, version, name: 'A lie' } });
  await on(t, 21); s.store.run("UPDATE tracks SET sharing = 'link' WHERE id = ?", t); await on(t, 22, 2); await on(t, 23); const shown = (await hal.ask('GET', `/api/tracks/${t}`)).body;
  const theirs = (await recorded('player', { id: `v:${visit}` }, (x) => x.drives.length === 2)).drives.filter((x) => x.kind === 'shared'); await admin(s.store, ['hide', t, 'Rude']); await on(t, 23, 1, true); s.store.forget(s.store.track(t).account);
  check(shown.version === 1 && theirs.length === 1 && theirs[0].track === t && theirs[0].version === 1 && theirs[0].trackName === 'Ivy\'s lab', 'reports: a shared track goes by the name it has here, and one that is private or in no such version is not driven on');
}

// May the server recognise a browser that comes back?
{
  const own = (browser, key) => (method, at, body, headers = {}) => browser.ask(method, at, body, { 'X-Low-Range-Tab': key, ...headers }), hears = (key) => `v:${fingerprint('tab', key)}`;
  const kim = new Browser(), k1 = own(kim, 'kimsfirsttab'), before = await k1('GET', '/api/online'), report = await k1('POST', '/api/visit', { page: 1, errors: [] }), clean = kim.jar.size === 0;
  const no = await k1('POST', '/api/follow', { follow: false }), odd = await k1('POST', '/api/follow', { follow: 'yes' }), none = kim.jar.size === 0;
  const yes = await k1('POST', '/api/follow', { follow: true }), cookie = yes.headers.get('set-cookie'), value = kim.jar.get('lr_guest'), guest = `g:${fingerprint('guest', value)}`, now = await k1('GET', '/api/online');
  check(before.body.activity.days === 90 && before.body.activity.follow === false && before.body.activity.gpc === false && report.code === 200 && clean && no.body.follow === false && !no.headers.get('set-cookie') && odd.code === 400 && none && yes.body.follow === true && /^lr_guest=[\w-]{32}; Path=\/; Max-Age=15552000; HttpOnly; SameSite=Lax$/.test(cookie) && now.body.activity.follow === true, `consent: no cookie before a yes, and none after a no (${cookie.replace(value, '...')})`);
  const k2 = own(kim, 'kimssecondtab'); await k2('POST', '/api/visit', { page: 2, errors: [] }); const both = await recorded('player', { id: guest }, (x) => x?.visits.length === 2 && x.events.length === 2);
  check(both.known === 'guest' && both.events.map((e) => e.type).sort().join() === 'follow no,follow yes' && JSON.stringify(both.events.map((e) => e.data)) === '[{},{}]', 'consent: after a yes, two visits are one player');
  const back = await k2('POST', '/api/follow', { follow: false }), stray = new Browser(); stray.jar.set('lr_guest', value); await own(stray, 'kimsthirdtab')('POST', '/api/visit', { page: 3, errors: [] });
  const apart = [await recorded('player', { id: hears('kimsfirsttab') }, (x) => x.known === 'visit'), await recorded('player', { id: hears('kimssecondtab') }), await recorded('player', { id: hears('kimsthirdtab') }, (x) => x)];
  check(back.body.follow === false && /lr_guest=; .*Max-Age=0/.test(back.headers.get('set-cookie')) && !kim.jar.has('lr_guest') && apart.every((x) => x.known === 'visit' && x.visits.length === 1) && await recorded('player', { id: guest }) === null, 'consent: taking it back deletes the cookie and parts the visits; its value is worth nothing any more');
  await k1('POST', '/api/follow', { follow: true }); const fresh = kim.jar.get('lr_guest'); await k1('POST', '/api/follow', { follow: true }); const third = kim.jar.get('lr_guest');
  check(new Set([value, fresh, third]).size === 3 && !!await recorded('player', { id: `g:${fingerprint('guest', third)}` }, (x) => x) && await recorded('player', { id: `g:${fingerprint('guest', fresh)}` }, (x) => x === null) === null, 'consent: every yes gets a value of its own, and recognises again');
  // A browser that says no to every site.
  const gpc = { 'Sec-GPC': '1' }, held = await k1('GET', '/api/online', null, gpc), lee = new Browser(), l1 = own(lee, 'leesfirsttab'), refused = await l1('POST', '/api/follow', { follow: true }, gpc);
  check(held.body.activity.gpc && !held.body.activity.follow && /Max-Age=0/.test(held.headers.get('set-cookie')) && refused.body.follow === false && !refused.headers.get('set-cookie') && lee.jar.size === 0 && await recorded('player', { id: `g:${fingerprint('guest', third)}` }, (x) => x === null) === null, 'consent: Global Privacy Control is a no, whatever is posted, and takes an earlier yes back');
  // Signing out keeps the cookie, which is about the browser; deleting the account takes it back.
  await l1('POST', '/api/follow', { follow: true }); const his = guestOf(lee, 'Lee'); await l1('POST', '/api/visit', { page: 1, errors: [] }); await l1('POST', '/api/leave', {}); const still = lee.jar.has('lr_guest'), l2 = own(lee, 'leessecondtab'); await l2('POST', '/api/visit', { page: 2, errors: [] });
  const same = await recorded('player', { id: `a:${his.who}` }, (x) => x?.visits.length === 2); lee.jar.set('lr_session', s.store.session(his.id)); const g = lee.jar.get('lr_guest'), gone = await l2('DELETE', '/api/account');
  await sleep(5);   // what comes in the same millisecond counts as from before
  await l2('POST', '/api/visit', { page: 2, errors: [] }); const left = await recorded('player', { id: hears('leessecondtab') }, (x) => x);
  check(still && same.known === 'account' && gone.headers.getSetCookie().length === 2 && lee.jar.size === 0 && await recorded('player', { id: `a:${his.who}` }, (x) => x === null) === null && await recorded('player', { id: `g:${fingerprint('guest', g)}` }) === null && left.known === 'visit' && !left.name && !left.events.length, 'consent: it outlives signing out, and goes with the account when that is deleted');
}

{
  const tell = () => new Browser().ask('POST', '/api/visit', { page: 1, errors: [] }, { 'X-Low-Range-Tab': 'manytabsmany' }); const hal = new Browser();
  let n = 0; for (; n < 60 && (await tell()).code === 200;) n++; const said = await tell(); await sleep(3100);
  check(n >= 5 && n < 45 && said.code === 429 && (await hal.ask('GET', '/api/games')).code === 200 && (await tell()).code === 200, `reports: one address may send only so many, and nothing else suffers from it (${n} more)`);
}

// How the server is doing, and what went wrong.
{
  const open = (def) => s.online.open({ track: { kind: 'lab', id: 'steps', name: 'Steps' }, def, drivers: 2, contact: true, listed: false, mods: [] }), since = Date.now();
  const g = open(await readLab(ROOT, 'steps')), r = join(g.code); await r.hear((m) => m.t === 'welcome');
  await until(() => s.meters.g.has('worker 1 drivers') && s.meters.g.has('disk free') && s.meters.g.has('file activity')); await bob.ask('GET', '/admin/'); await fetch(new URL('/src/main.js?token=mine', url)).then((x) => x.body.cancel());
  await sleep(50); s.meters._note(Date.now(), true);   // not to wait for the end of the minute
  const { rows } = await recorded('metrics', { from: 0 }, (x) => x.rows.some((y) => y.c['requests auth 3xx'])), names = new Set(rows.flatMap((x) => [...Object.keys(x.g), ...Object.keys(x.c)]));
  const [one] = rows, wanted = ['cpu', 'memory', 'heap', 'loop', 'load', 'machine free', 'disk free', 'file store', 'file activity', 'games', 'drivers', 'lines', 'worker busy', 'worker late', 'worker 1 busy', 'worker 1 late', 'worker 1 drivers', 'request ms', 'request ms page', 'request ms api', 'check ms', 'bytes in', 'bytes out', 'messages in', 'requests page 2xx', 'requests page 4xx', 'requests api 2xx', 'requests api 4xx', 'requests auth 3xx', 'requests health 2xx', 'errors'];
  check(wanted.every((n) => names.has(n)) && one.c['bytes out'] > 1e4 && one.g.memory[0] > 30 && rows.every((x, i) => !i || x.at > rows[i - 1].at) && ![...names].some((n) => /[/?.:]/.test(n)), `measured: ${names.size} things in ${rows.length} minutes; missing: ${wanted.filter((n) => !names.has(n)).join(', ') || 'none'}`);
  s.meters._note = () => {};   // the counters begin anew when a minute ends, and it may end during any of the next checks: till they are through it does not
  const line = [...s.online.lines].find((l) => l.name && l.game?.code === g.code), had = { ...s.meters.c };
  Object.defineProperty(line.conn, 'waiting', { configurable: true, value: 200 * 1024 }); await until(() => (s.meters.c['snapshots skipped'] || 0) > (had['snapshots skipped'] || 0)); Object.defineProperty(line.conn, 'waiting', { configurable: true, value: 2e6 }); await r.closed;
  check(line.written === line.conn.socket.bytesWritten && s.meters.c['pages hung up on'] > (had['pages hung up on'] || 0), 'measured: snapshots a slow page does not get, pages hung up on, and the bytes of a line up to its end');
  // Whoever goes away in the middle of a request is no error of the server's.
  const was = s.meters.c['requests api 4xx'] || 0, words = printed.length, cut = net.connect(port, '127.0.0.1', () => cut.write(`POST /api/games HTTP/1.1\r\nHost: localhost:${port}\r\nOrigin: http://localhost:${port}\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{"kind"`)); await sleep(200); cut.destroy();
  await until(() => s.meters.c['requests api 4xx'] === was + 1); check(s.meters.c['requests api 4xx'] === was + 1 && printed.length === words, 'measured: a request that is broken off counts, and is not said to be an error');
  // A connection that brought files before it became a line of a game, and pages that are turned down or break the rules.
  {
    const c0 = { ...s.meters.c }, more = (n) => (s.meters.c[n] || 0) - (c0[n] || 0), head = `Host: localhost:${port}\r\nOrigin: http://localhost:${port}\r\n`, wish = (p, h = head) => `GET ${p} HTTP/1.1\r\n${h}Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\n\r\n`;
    const raw = () => { const k = net.connect(port, '127.0.0.1'); k.got = 0; k.on('data', (d) => { k.got += d.length; }); k.on('error', () => {}); return k; }, k = raw(), lines = s.online.lines.size;
    k.write(`GET /src/main.js HTTP/1.1\r\n${head}\r\n`); await until(() => k.got > 1e4); await sleep(100); k.write(wish('/api/play')); await until(() => s.online.lines.size > lines); const me = [...s.online.lines].at(-1), start0 = me.written;
    k.write(Buffer.concat([Buffer.from([0x81, 0xfe, 0xff, 0xff, 0, 0, 0, 0]), Buffer.alloc(2000)])); await until(() => me.gone); await sleep(50); k.write(Buffer.alloc(2000)); await sleep(50);
    check(start0 > 1e4 && more('bytes out') < 1000 && more('bytes in') >= 2008 && more('bytes in') < 5000 && more('pages hung up on') === 1, `measured: what a connection brought before it was a line is no traffic of a game, and a page that sends too much is hung up on, once (${more('bytes in')} bytes in, ${more('bytes out')} out)`);
    for (const x of [wish('/nope'), wish('/api/play', `Host: localhost:${port}\r\nOrigin: http://elsewhere\r\n`), wish('/api/play').replace('Version: 13', 'Version: 8')]) { const q = raw(); q.write(x); await until(() => q.got); q.destroy(); }
    check(more('lines refused') === 3, 'measured: connections of pages that were refused');
  }
  delete s.meters._note;
  // Errors: a sign-in, a game that breaks, and a request that does.
  const at = printed.length; await new Browser().ask('GET', '/auth/google/callback?state=nonsense&code=hush'); const bad = open({ data: 7 }), bad2 = open({ data: 7 }); await until(() => !s.online.get(bad.code) && !s.online.get(bad2.code));
  s.online.list = () => { throw new TypeError('no list, says 192.0.2.7'); }; const broken = await bob.ask('GET', '/api/games'); delete s.online.list;
  const { rows: log } = await recorded('events', { type: 'error' }, (x) => x.rows.filter((e) => e.at >= since).length >= 2), of = (t) => log.find((e) => e.data.text.includes(t))?.data;
  check(broken.code === 500 && log.filter((e) => e.data.text.startsWith('A game ended, for something in it failed: TypeError: ')).length === 1 && !JSON.stringify(log).includes(bad.code) && /src\/lab\.js:\d/.test(of('A game ended').stack) && !JSON.stringify(log).includes(`${ROOT}/`) && of('no list').text === 'A request failed: TypeError: no list, says (address)' && /^at .*server\.test\.mjs/.test(of('no list').stack) && of('Sign-in failed: The sign-in was not begun here.').times >= 1 && !JSON.stringify(log).includes('hush') && printed.length === at + 4, `errors: printed, and on record with where in the code it was (${log.map((e) => e.data.text).join(' | ')})`);
  const events = (await recorded('game', { id: bad.id }, (x) => x?.game.ended)).events; check(s.online.get(g.code) && events.some((e) => e.type === 'game failed'), 'errors: the game that broke has it among its events as well');
  // A track that was stored before the server looked at the header. It is between what a shared track may have and what any file may have (decode), so whoever opens it has to know that it is shared. A game on it is over as soon as it is opened; the one beside it on the same core goes on, and is hardly held up.
  const old = await bob.ask('POST', '/api/tracks', { def: newLab('old', 'Old one', { size: 128, cell: 0.5 }), author: 'Bob' }), stored = s.store.version(old.body.id, 1).def; s.store.run('UPDATE versions SET def = ? WHERE track = ?', JSON.stringify({ ...JSON.parse(stored), data: swollen('mudPits', '{}', 5) }), old.body.id);
  s.online.end(g, 'empty'); const other = open(await readLab(ROOT, 'steps')), sees = join(other.code); await sees.hear((m) => m.t === 'welcome'); await sleep(300);
  const lines = printed.length, had1 = sees.snapshots, made = []; for (let i = 0; i < 2; i++) { made.push(await bob.ask('POST', '/api/games', { kind: 'shared', id: old.body.id })); await until(() => made[i].body.code && !s.online.get(made[i].body.code), 5000); } await sleep(500);
  const over = made.every((m) => m.code === 201 && !s.online.get(m.body.code)), told = printed.slice(lines).filter((l) => /list of roads, mud pits and pools is 5\.0 MB long, and 0\.5 MB is the most/.test(l.join?.(' ') ?? l)).length;
  check(over && told > 0 && s.online.get(other.code) && sees.snapshots > had1 + 5, `errors: ${made.length} games on a stored track whose header is 5 MB long are ${over ? 'ended when they are opened' : 'open, though such a track may not be read. See buildLab in server/worker.mjs and "shared" in server/online.mjs'}, and the one beside them goes on (${sees.snapshots - had1} more snapshots)`);
  s.online.end(other, 'empty');
}

// A game mod that fails on the game server. There a mod's room goes by the game's code (the join in server/online.mjs), and the code lets people in: what the server
// says, which is printed and put on record, names the game as the record knows it. Both ways a mod can fail: a function of its part throws, and an error of its
// own that nobody caught, as the guard hands it on (tools/modRooms.mjs). The horn fails in the games of this check alone; in the last of them after the game is over.
{
  const at = printed.length, rooms = s.online.mods, roomOf = (g) => rooms.rooms.get(`${g.code} horn`), since = () => printed.slice(at).flat().map((w) => (w instanceof Error ? `${w.message}\n${w.stack}` : String(w)));
  await until(() => ![...rooms.rooms.values()].some((x) => x.id === 'horn' && !x.dead), 65000);   // the horn's room of a game further up closes a minute after its last driver left: it is not to fail with these
  const games = [], def = await readLab(ROOT, 'steps'), driven = async () => { const g = s.online.open({ track: { kind: 'lab', id: 'steps', name: 'Steps' }, def, drivers: 2, contact: true, listed: false, mods: ['horn'] }), r = join(g.code); games.push(g); await r.hear((m) => m.t === 'welcome'); await until(() => roomOf(g)?.drivers.size === 1); return { g, r, id: g.id }; };
  const one = await driven(), two = await driven(), three = await driven(), told = (x) => x.r.hear((m) => m.t === 'mod-off' && m.mod === 'horn' && m.why === 'failed').then(() => true, () => false);
  const mine = [...rooms.rooms.values()].filter((x) => x.id === 'horn' && !x.dead).map((x) => x.name).sort().join() === games.map((g) => g.code).sort().join();
  roomOf(one.g).part.message = () => { throw new Error('the horn is stuck'); }; one.r.say({ t: 'mod', mod: 'horn', m: { honk: true } }); const off1 = await told(one), thrown = since().filter((t) => t.includes('the horn is stuck'));
  s.online.end(s.online.get(three.g.code), 'empty'); await three.r.closed; const lingers = !!roomOf(three.g) && !roomOf(three.g).dead;
  rooms.failed('horn', new Error('the horn broke loose')); const off2 = await told(two), stray = since().filter((t) => t.includes('the horn broke loose')), all = since().join('\n'), codes = [...new Set([...games.map((g) => g.code), ...s.online.games.keys()])].filter((c) => all.includes(c));
  const helps = (t) => t.includes('The mod "horn" failed on the server') && t.includes('mods/horn/server.js') && /To use it again, correct mods\/horn\/server\.js and start the server afresh\./.test(t);
  check(mine && off1 && off2 && thrown.length === 1 && stray.length === 1 && helps(thrown[0]) && helps(stray[0]) && thrown[0].includes(one.id) && !thrown[0].includes(two.id) && stray[0].includes(two.id) && !stray[0].includes(one.id) && !codes.length,
    `mods: when a game mod fails on the game server, by a function of its part that throws and by an error of its own that nobody caught, its drivers are told and the server says which mod, which file and what to do, and names the game by its name in the record, never by its code, which lets people in (${thrown.length && stray.length ? [thrown[0], stray[0]].map((t) => t.split('\n')[0].replaceAll(one.id, '<id>').replaceAll(two.id, '<id>')).join(' | ') : 'it said nothing'}${codes.length ? `; ${codes.length} of the codes of its games are in what it said` : ''})`);
  check(lingers && stray.length === 1 && /a game that is over/.test(stray[0]) && !stray[0].includes(three.id) && !all.includes(three.g.code), `mods: of a game that is over when its mod fails, the server says that it is over, and not its code (${(stray[0] || 'it said nothing').split('\n')[0].replaceAll(two.id, '<id>')})`);
  for (const x of [one, two]) { x.r.say({ t: 'leave' }); await x.r.closed; }
}

// The server times every run itself, and a mod's part on the server is told of each as it was measured: the page has no say in it.
// The games of these checks are small, are made past the door, which lets one address make only so many, and are ended when they are done: the one worker of this server has room for only so many.
const small = async (id, mods) => s.online.open({ track: { kind: 'lab', id, name: id }, def: await readLab(ROOT, id), drivers: 2, contact: true, listed: false, mods });
{
  const g = await small('surfaces', ['horn']), seen = [], r = join(g.code, { key: 'hornhornhorn', drive: () => [1, 0, 0, 0] }); r.commands.push({ type: 'start', value: 1 }, { type: 'lock', axle: 'rear', value: true });
  await r.hear((m) => m.t === 'welcome'); await until(() => s.online.mods.rooms.get(`${g.code} horn`)?.drivers.size === 1);
  s.online.mods.rooms.get(`${g.code} horn`).part.run = (driver, run) => { seen.push({ key: driver.key, ...run }); };
  const run = await r.hear((m) => m.t === 'run', 30000); await until(() => seen.length > 0, 2000);
  check(seen.length === 1 && seen[0].key === 'hornhornhorn' && seen[0].outcome === 'cleared' && run.outcome === 'cleared' && seen[0].time === run.time && seen[0].zone === 1 && seen[0].lane === 'Gravel, 100 m' && seen[0].recoveries === 0 && Object.keys(seen[0]).sort().join() === 'key,lane,outcome,recoveries,time,zone',
    `mods: the server part of a mod is told of a run as the server timed it (${seen[0] ? `${seen[0].lane}, ${seen[0].outcome} in ${seen[0].time} s` : 'it was told nothing'})`);
  r.say({ t: 'leave' }); await r.closed; s.online.end(g, 'empty');
}

// A match of Challenges in an online game is refereed: the server has the mod's rules on every truck it drives. It holds the trucks through the countdown, and counts the attempts
// that those rules ended, at its own time. Ann's page reports a lane that her truck never drove; Ben's floors it from the countdown on.
{
  const was = { ...SECONDS }; Object.assign(SECONDS, { count: 3, drive: 14, pick: 1, last: 1 });
  const g = await small('surfaces', ['challenges']), start = g.def.starts[0], say = (r, m) => r.say({ t: 'mod', mod: 'challenges', m }); let floored = false;
  const a = join(g.code, { key: 'reportsalone', name: 'Ann', drive: () => [0, 0, 0, 1] }), b = join(g.code, { key: 'drivesthere1', name: 'Ben', drive: () => (floored ? [1, 0, 0, 0] : [0, 0, 0, 1]) });
  const view = (r, phase) => r.hear((m) => m.t === 'mod' && m.m.view?.phase === phase && m.m.view.round === 1, 30000).then((m) => m.m.view, () => null), far = () => Math.hypot(b.state[0] - start.x, b.state[2] - start.z);
  await Promise.all([a, b].map((r) => r.hear((m) => m.t === 'mod'))); say(a, { do: 'open', rounds: 3, lane: 0 }); await sleep(300); say(b, { do: 'join' }); await sleep(300); say(a, { do: 'begin' });
  await view(b, 'count'); b.commands.push({ type: 'start', value: 0 }, { type: 'lock', axle: 'rear', value: true }); floored = true;   // to the start of the round's lane, as a page does, and then the pedal to the floor
  await view(b, 'drive'); const held = far(); say(a, { do: 'attempt', round: 1, cleared: true, time: 1, eggs: 10, along: 1 });
  const run = await b.hear((m) => m.t === 'run' && m.id === b.id, 20000).catch(() => null), table = (await view(a, 'pick'))?.table || [], [ann, ben] = ['Ann', 'Ben'].map((name) => table.find((p) => p.name === name));
  await until(() => table.length && b.said.some((m) => m.t === 'mod' && m.m.note?.type === 'end'), 3000); const noted = b.said.find((m) => m.t === 'mod' && m.m.note?.type === 'end')?.m.note;
  check(held < 0.3 && run?.outcome === 'cleared', `match: a page that sends full throttle through the countdown stays at the start on the server (${(held * 100).toFixed(0)} cm from it after ${SECONDS.count} s), and drives when the round begins`);
  check(ann?.best === null && ann.points === 0 && ben?.best?.cleared === true && Math.abs(ben.best.time - run?.time) < 0.002 && ben.points === 5 && noted?.cleared === true && noted.round === 1 && noted.eggs === ben.best.eggs,
    `match: a page that reports a cleared lane which the server did not see cleared gets no points (${ann?.points}), and one whose truck the server saw clear it gets them at the server's time (${ben?.points} points, ${ben?.best?.time?.toFixed(3)} s against a run of ${run?.time} s, ${ben?.best?.eggs} eggs left); its page is told what the server counted`);
  Object.assign(SECONDS, was); for (const r of [a, b]) { r.say({ t: 'leave' }); await r.closed; } s.online.end(g, 'empty');
}

// Rules that throw where the server has them end for that game alone: its pages are told, whoever joins it later too, and the other games go on.
{
  const at = printed.length, open = async (key) => { const g = await small('steps', ['challenges']), r = join(g.code, { key }); await r.hear((m) => m.t === 'mod'); return { g, r }; };
  const one = await open('brokenrules1'), two = await open('soundrules02');
  one.g.worker.thread.postMessage({ rule: one.g.code, id: one.r.id, mod: 'challenges', m: null });   // what no part of the mod sends: its rules throw on it
  const off = await one.r.hear((m) => m.t === 'mod-off' && m.mod === 'challenges', 5000).catch(() => null), before = one.r.snapshots;
  two.r.say({ t: 'mod', mod: 'challenges', m: { do: 'open', rounds: 3, lane: 0 } }); const lobby = await two.r.hear((m) => m.t === 'mod' && m.m.view?.phase === 'lobby', 5000).catch(() => null);
  const late = join(one.g.code, { key: 'latecomer003' }), told = await late.hear((m) => m.t === 'mod-off' && m.mod === 'challenges', 5000).catch(() => null);
  await until(() => one.r.snapshots > before + 5, 3000);   // snapshots keep coming: the game goes on
  const said = printed.slice(at).flat().map((w) => (w instanceof Error ? `${w.message}\n${w.stack}` : String(w))).filter((t) => t.includes('The rules of the mod "challenges" failed on the server'));
  check(off?.why === 'failed' && told?.why === 'failed' && !!lobby && !two.r.said.some((m) => m.t === 'mod-off') && one.r.snapshots > before + 5 && said.length === 1 && /To use it again, correct mods\/challenges\/rules\.js and start the server afresh\./.test(said[0]) && said[0].includes(one.g.id) && !said[0].includes(two.g.id) && !said[0].includes(one.g.code),
    `mods: rules that throw in a worker end for their game alone. Its pages are told, and whoever joins it later; its trucks drive on; the other game has its match; and the server says which file to correct, and names the game as the record knows it (${(said[0] || 'it said nothing').split('\n')[0].replaceAll(one.g.id, '<id>')})`);
  for (const r of [one.r, two.r, late]) { r.say({ t: 'leave' }); await r.closed; } for (const x of [one, two]) s.online.end(x.g, 'empty');
}

// Whoever runs the server says with MODS which game mods it offers. A second server each time, with a folder of its own.
{
  const another = async (MODS) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'low-range-test-mods-')), p = await free(), at = `http://localhost:${p}/`;
    try {
      const x = await start(readConfig({ PORT: String(p), PUBLIC_URL: `http://localhost:${p}`, DATA_DIR: dir, WORKERS: '1', MODS }), { say: () => {} }).catch((e) => e);
      if (x instanceof Error) return { stopped: x, left: await fs.readdir(dir), pairs: listeners() };
      try { return { offered: (await (await fetch(`${at}api/online`)).json()).mods.map((m) => m.id).join(), game: (await newGame(at, { kind: 'world', mods: ['challenges', 'horn'] })).mods.join(), pairs: listeners() }; } finally { await x.close(); }
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  };
  const all = (await bob.ask('GET', '/api/online')).body.mods.map((m) => m.id).join(), horn = await another('horn'), none = await another('none'), hron = await another('hron'), told = hron.stopped?.message || '', one = unheard.map((n) => n + 1).join();
  check(all === 'challenges,horn' && horn.offered === 'horn' && horn.game === 'horn', `mods: with MODS=horn the server lists the horn alone, and a game that asked for Challenges and the horn is made with the horn only (it lists ${horn.offered || 'none'}, and the game has ${horn.game || 'none'})`);
  check(none.offered === '' && none.game === '', `mods: with MODS=none the server offers no mod, and such a game has none (it lists ${none.offered || 'none'}, and the game has ${none.game || 'none'})`);
  check(hron.stopped?.friendly === true && /MODS/.test(told) && told.includes('"hron"') && told.includes('challenges, horn') && /\bnone\b/.test(told) && /leave it out/.test(told) && hron.left?.length === 0 && hron.pairs.join() === one, `mods: MODS=hron stops the start before anything is opened, with nothing in the data folder, and says which mods there are (${told || 'it started'})`);
  check(listeners().join() === one && horn.pairs.join() === one && none.pairs.join() === one, `listeners: with one server up, and with two, the process has one pair of listeners more than before the first (${unheard.join(' and ')} before, ${horn.pairs.join(' and ')} with two up, ${listeners().join(' and ')} with one)`);
}

// Closing down for a new version.
let ending;
{
  const g = await newGame(url, { kind: 'lab', id: 'steps' }), r = join(g.code); await r.hear((m) => m.t === 'welcome'); ending = s.online.get(g.code).id; await sleep(1200);
  const done = s.drain(1); await sleep(50);
  // The minute may end between the request that is refused and the end of the server. So that one is looked for from its minute on, and the last sample goes by a count of its own, made as the meters close.
  const from = Math.floor(Date.now() / 60e3) * 60e3, shutMeters = s.meters.close; s.meters.close = function () { this.count('at the end'); shutMeters.call(this); };
  const refused = await bob.ask('POST', '/api/games', { kind: 'lab', id: 'steps' }), still = (await bob.ask('GET', '/api/online')).body.draining && s.online.games.size > 0, late = join(g.code), in2 = await late.hear((m) => m.t === 'welcome');
  for (const x of [...s.online.games.values()]) s.online.end(x, 'closing');
  await done; let shut = 0; s.online.attach({ close(code) { shut = code; } }, '192.0.2.1');
  check(shut === 1001 && refused.code === 503 && refused.body.moved && still && in2.id && r.said.some((m) => m.t === 'bye') && await why(() => fetch(url)) !== '', 'closing: no new games, those there are go on and can still be joined, and with the last one the server ends');
  const kept = new ActivityStore(path.join(data, 'activity.db')), end = kept.ask('game', { id: ending }), log = kept.ask('events', { type: 'started,closing' }).rows.map((e) => e.type), still2 = kept.list('SELECT id FROM drives WHERE ended IS NULL').length + kept.list('SELECT id FROM games WHERE ended IS NULL').length; kept.close();
  const kept2 = new ActivityStore(path.join(data, 'activity.db')), rows = kept2.ask('metrics', { from: 0 }).rows; kept2.close();
  check(rows.every((r) => r.at % 60e3 === 0) && rows.at(-1).c['at the end'] === 1 && rows.some((r) => r.at >= from && r.c['requests api 5xx'] >= 1) && !s.meters.on, 'closing: the last measurements are on record too');
  check(end.game.why === 'closing' && end.drives.length === 2 && end.drives.every((d) => d.why === 'closing') && end.drives.some((d) => d.seconds >= 1 && d.points > 0) && still2 === 0 && log.join() === 'closing,started', 'closing: the ends of the last games are on record, up to where the trucks were');
  // The same server when it is to keep no record.
  const o = await start({ ...config, activityDays: 0 }, { say: () => {} }), well = (await bob.ask('GET', '/healthz')).code, g0 = await newGame(url, { kind: 'lab', id: 'steps' }), r0 = join(g0.code), in0 = await r0.hear((m) => m.t === 'welcome');
  const max = new Browser(); max.jar.set('lr_guest', 'maxsguestcookie0123456789'); const tab0 = { 'X-Low-Range-Tab': 'maxstabmaxstab' }, info = await max.ask('GET', '/api/online', null, tab0), kept0 = max.jar.size, codes0 = [await max.ask('POST', '/api/visit', { page: 1, errors: [] }, tab0), await max.ask('POST', '/api/follow', { follow: true }, tab0)]; await o.close();
  check(info.body.activity === null && kept0 === 0 && codes0[0].code === 404 && codes0[1].body.follow === false && max.jar.size === 0, 'off: pages are told that nothing is recorded, their reports find nobody, and no cookie is set; an old one goes');
  check(well === 200 && in0.id && !o.meters.on && !o.meters.timer && !o.meters.delay && !Object.keys(o.meters.c).length && !(await fs.readdir(data)).some((f) => f.startsWith('activity.db')), 'off: without a record the server runs as ever, and measures nothing');
}
check(listeners().join() === unheard.join(), `listeners: after the last server has closed, the process listens for what nobody caught as before the first (${listeners().join(' and ')}, and ${unheard.join(' and ')} before)`);
provider.close();
await fs.rm(data, { recursive: true, force: true });
process.exit();
