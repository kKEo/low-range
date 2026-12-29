// Checks the dashboard at /admin/ through its door: that there is none without a token, who may in and for how long, what is
// handed out, the questions with a game that was played, the ground of tracks, and the words the page uses.
// Run: node test/dashboard.test.mjs
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { start } from '../server/server.mjs';
import { readConfig, ROOT } from '../server/config.mjs';
import { Dashboard } from '../server/dashboard.mjs';
import { ASKED } from '../server/activityStore.mjs';
import { Limits } from '../server/limits.mjs';
import { Robot, newGame } from '../server/load.mjs';
import { readLab } from '../tools/labs.mjs';
import { checkLab, buildLab, newLab, labDef } from '../src/lab.js';
import { OPTIONS, KITS, kitText } from '../src/upgrades.js';
import * as kit from '../server/dashboard/kit.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const free = () => new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });

const TOKEN = 'the-token-of-the-tests-0123456789', data = await fs.mkdtemp(path.join(os.tmpdir(), 'low-range-test-')), servers = [];
/** A server on the same data as the others, as the two slots are. It believes who a request says it comes from. */
async function serve(env = {}) {
  const port = await free(), s = await start(readConfig({ PORT: String(port), PUBLIC_URL: `http://localhost:${port}`, DATA_DIR: data, WORKERS: '1', BEHIND_PROXY: '1', ...env }), { say: () => {} });
  servers.push(s);
  const ask = async (method, at, { body, cookie = '', headers = {}, from = '192.0.2.1' } = {}) => {
    const r = await fetch(`http://localhost:${port}${at}`, { method, redirect: 'manual', headers: { 'X-Forwarded-For': from, ...(method === 'POST' ? { Origin: `http://localhost:${port}`, 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: `lr_admin=${cookie}` } : {}), ...headers }, body: body && JSON.stringify(body) }), text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch { /* not for a program */ }
    return { code: r.status, text, body: j, headers: r.headers, cookie: /lr_admin=([^;]*)/.exec(r.headers.get('set-cookie') || '')?.[1] };
  };
  return { ...s, ask, url: `http://localhost:${port}/`, enter: async (token = TOKEN, more = {}) => ask('POST', '/admin/enter', { body: { token }, ...more }) };
}
const bearer = (token = TOKEN) => ({ Authorization: `Bearer ${token}` });

// Without a token there is nothing, and nothing says that there could be.
{
  const s = await serve(), bare = (r) => [r.code, r.text, [...r.headers].filter(([k]) => k !== 'date').join()].join('\n'), odd = [];
  for (const [method, at] of [['GET', '/admin'], ['GET', '/admin/'], ['GET', '/admin/app.js'], ['GET', '/admin/data/status'], ['GET', '/admin/data/now'], ['HEAD', '/admin/'], ['POST', '/admin/enter'], ['POST', '/admin/data/now']]) {
    if (bare(await s.ask(method, at, { headers: bearer(''), body: method === 'POST' ? { token: '' } : undefined })) !== bare(await s.ask(method, '/nowhere/at/all', { body: method === 'POST' ? {} : undefined }))) odd.push(`${method} ${at}`);
  }
  check(!odd.length && (await s.ask('GET', '/admin/')).code === 404, `no token: /admin is answered to the letter like any address that is not there${odd.length ? ` (but not ${odd.join(', ')})` : ''}`);
  await s.close();
}

const s = await serve({ ADMIN_TOKEN: TOKEN, VERSION: 'abc1234', SLOT: 'b' });

// What is handed out, and under which rules.
{
  const to = await s.ask('GET', '/admin'), at = (base) => new URL(to.headers.get('location'), base).pathname;
  check(to.code === 302 && at('https://x.example/admin') === '/admin/' && at('https://x.example/a/admin') === '/a/admin/' && (await s.ask('GET', '/administrator')).code === 404, 'address: /admin leads to /admin/, also where the proxy has taken a folder off the front');
  const yes = ['/', '/app.js', '/kit.js', '/charts.js', '/map.js', '/style.css', '/pages/now.js', '/pages/games.js', '/pages/players.js', '/pages/tracks.js', '/pages/activity.js', '/pages/server.js', '/src/terrain.js', '/src/lab.js', '/src/physics/config.js', '/labs/index.js', '/labs/steps.js', '/vendor/three.module.js', '/vehicles/index.js'], got = await Promise.all(yes.map((p) => s.ask('GET', `/admin${p}`)));
  const no = ['/pages/', '/src/', '/package.json', '/server/server.mjs', '/dashboard.mjs', '/mods/horn/page.js', '/models/truck.glb', '/icons/180.png', '/src/../package.json', '/src/%2e%2e/package.json', '/..%2fserver.mjs', '/data', '/.DS_Store'], not = await Promise.all(no.map((p) => s.ask('GET', `/admin${p}`)));
  check(got.every((r) => r.code === 200) && got[5].headers.get('content-type').startsWith('text/css') && not.every((r) => r.code === 404) && (await s.ask('POST', '/admin/')).code === 405, `files: the page, and of the game what it draws with; nothing else (${[...yes.filter((_, i) => got[i].code !== 200), ...no.filter((_, i) => not[i].code !== 404)].join(', ') || 'as it should be'})`);
  const rules = got.map((r) => r.headers.get('content-security-policy')), again = await s.ask('GET', '/admin/', { headers: { 'If-None-Match': got[0].headers.get('etag') } });
  check(new Set(rules).size === 1 && ["default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'self' blob:", "img-src 'self' data: blob:", "frame-ancestors 'none'", "form-action 'self'", "base-uri 'none'"].every((r) => rules[0].split('; ').includes(r)) && !rules[0].includes('unsafe') && again.code === 304 && (await s.ask('HEAD', '/admin/')).text === '', 'files: under strict rules of their own, and only sent when they are new');
  // What players typed is shown here, so no text may ever become markup.
  const own = path.join(ROOT, 'server', 'dashboard'), names = (await fs.readdir(own, { recursive: true })).filter((f) => /\.(js|html)$/.test(f)), code = await Promise.all(names.map(async (f) => [f, (await fs.readFile(path.join(own, f), 'utf8')).replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')]));
  const risky = code.filter(([, t]) => /\b(innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|parseFromString|setHTMLUnsafe|document\.write|eval|new Function)\b/.test(t) || /<[^>]*\sstyle=|setAttribute\('style|<script(?![^>]*\ssrc=)|\son\w+="/.test(t)).map(([f]) => f);
  check(names.length >= 11 && !risky.length, `files: no text is ever turned into markup, and no style or script stands in the page (${risky.join(', ') || `${names.length} looked through`})`);
}

// Who may in.
const session = (await s.enter()).cookie;
{
  const all = ['status', 'ground', ...ASKED, 'nothing'], refused = await Promise.all(all.map((q) => s.ask('GET', `/admin/data/${q}`))), posted = await s.ask('POST', '/admin/data/now');
  check(ASKED.length >= 12 && [...refused, posted].every((r) => r.code === 401 && Object.keys(r.body).join() === 'error' && r.headers.get('cache-control') === 'no-store'), 'guard: every question is refused to whoever has not signed in, with a word on what to do');
  const strange = await s.enter(TOKEN, { headers: { Origin: 'http://evil.example' } }), plain = await s.enter(TOKEN, { headers: { 'Content-Type': 'text/plain' } }), opened = await s.ask('GET', '/admin/enter'), odd = await Promise.all([null, 7, '', [TOKEN], { a: 1 }].map((t, i) => s.enter(t, { from: `192.0.2.${100 + i}` }))), wrong = await s.enter(`${TOKEN}x`, { from: '192.0.2.99' });
  check([strange, plain].every((r) => r.code === 403 && !r.cookie) && opened.code === 405 && [...odd, wrong].every((r) => r.code === 401 && !r.cookie && /ADMIN_TOKEN/.test(r.body.error)), `guard: only the dashboard's own form gets anywhere, and a wrong token is told what to do ("${wrong.body.error.slice(0, 60)}…")`);
  const good = await s.enter(` ${TOKEN}\n`), set = good.headers.get('set-cookie');
  check(good.code === 200 && /^lr_admin=\d{13}\.[\w-]{43}; Path=\/; Max-Age=43200; HttpOnly; SameSite=Strict$/.test(set) && !set.includes(TOKEN) && (await s.ask('GET', '/admin/data/status', { cookie: good.cookie })).code === 200, 'guard: the token gives a cookie for twelve hours that no script and no other site can use, and the token is not in it');
  await sleep(2); const beside = (await s.enter()).cookie, out = await s.ask('POST', '/admin/leave', { cookie: good.cookie }), copy = await s.ask('GET', '/admin/data/status', { cookie: good.cookie }), foreign = await s.ask('POST', '/admin/leave', { headers: { Origin: 'http://evil.example' } });
  check(out.code === 200 && /^lr_admin=; Path=\/; Max-Age=0; HttpOnly/.test(out.headers.get('set-cookie')) && foreign.code === 403, 'guard: leaving takes the cookie back');
  check(copy.code === 401 && (await s.ask('POST', '/admin/leave', { cookie: `${Date.now() + 1e6}.${'x'.repeat(43)}` })).code === 200 && s.store.setting('admin left').split(',').length === 1 && (await Promise.all([beside, session].map((cookie) => s.ask('GET', '/admin/data/status', { cookie })))).every((r) => r.code === 200), 'guard: and ends the session, so that a copy of the cookie is worth nothing any more; other sessions go on');

  const [until, sign] = session.split('.'), flip = (t) => (t[0] === 'A' ? 'B' : 'A') + t.slice(1), bad = [`${until}.${flip(sign)}`, `${Number(until) + 1}.${sign}`, `9999999999999.${sign}`, `${until}.`, `${until}.${sign}x`, `.${sign}`, 'x', `${until}`, `${until}.${sign}.${sign}`, TOKEN];
  const codes = await Promise.all(bad.map(async (cookie) => (await s.ask('GET', '/admin/data/status', { cookie })).code));
  check(codes.every((c) => c === 401), `guard: a cookie that was tampered with is worth nothing (${codes.join(', ')})`);
  // The other slot runs with the same token; after a change of the token nobody is in any more.
  const slot = await serve({ ADMIN_TOKEN: TOKEN }), later = await serve({ ADMIN_TOKEN: 'another-token-for-the-tests-987' }), there = (await slot.ask('GET', '/admin/data/status', { cookie: session })).code, gone = (await slot.ask('GET', '/admin/data/status', { cookie: good.cookie })).code, after = await later.ask('GET', '/admin/data/status', { cookie: session }), old = (await later.enter()).code;
  check(there === 200 && gone === 401 && after.code === 401 && /Sign in again/.test(after.body.error) && old === 401, 'guard: a session holds on both servers during an update, one that was left on neither, and each ends with the token it was made with');
  await slot.close(); await later.close();
}

// A clock and a network of its own: sessions run out, and guessing gets nobody anywhere.
{
  let now = Date.now(), hits = 0; const limits = new Limits({ admin: [10, 600] }, () => now); limits.hit = () => { hits++; };
  const parts = { config: { adminToken: TOKEN, secure: true, site: 'https://x.example', slot: 'a', version: 'v' }, store: { setting: () => '' }, activity: { on: true, trouble: '', days: 90, dropped: 0 }, limits, files: new Map(), now: () => now }, d = new Dashboard(parts);
  const status = (more, who = 'a') => d.handle({ method: 'GET', ...more, headers: { authorization: more.headers?.Authorization } }, { url: new URL('https://x.example/admin/data/status'), who, session: more.session || '', fromPage: false });
  const enter = async (token, who = 'a') => { const req = Object.assign((await import('node:stream')).Readable.from([Buffer.from(JSON.stringify({ token }))], { objectMode: false }), { method: 'POST', headers: {} }); return d.handle(req, { url: new URL('https://x.example/admin/enter'), who, session: '', fromPage: true }); };
  const mine = (await enter(TOKEN)).headers['Set-Cookie'], cookie = /lr_admin=([^;]*)/.exec(mine)[1], at = async (hours) => { const was = now; now += hours * 3600e3; const { code } = await status({ session: cookie }); now = was; return code; };
  check(/; Secure$/.test(mine) && await at(0) === 200 && await at(11.99) === 200 && await at(12.01) === 401, 'guard: a session is over after twelve hours whatever the browser does with the cookie; over https it is only sent there');

  let well = 0; for (let i = 0; i < 30; i++) well += (await status({ headers: bearer() })).code === 200;
  const tries = []; for (let i = 0; i < 12; i++) tries.push((await (i % 2 ? enter('wrong') : status({ headers: bearer('wrong') }))).code);
  const right = await enter(TOKEN), script = await status({ headers: bearer() }), inside = await status({ session: cookie }), both = await status({ session: cookie, headers: bearer('wrong') }), next = await enter(TOKEN, 'b');
  check(tries.join() === `${Array(10).fill(401).join()},429,429` && right.code === 429 && script.code === 429 && Number(right.headers['Retry-After']) === 60 && /Wait 60 seconds, then try again/.test(right.body) && hits >= 4, `limits: ten wrong tries, whichever way, then not even the right token is looked at (${JSON.parse(right.body).error})`);
  check(well === 30 && inside.code === 200 && both.code === 200 && next.code === 200, 'limits: whoever is signed in goes on, and so does everybody at another address; right tokens use up no tries');
  now += 61e3; const again = [(await enter(TOKEN)).code, (await enter('wrong')).code, (await enter(TOKEN)).code]; now += 600e3;
  check(again.join() === '200,401,429' && (await enter(TOKEN)).code === 200, 'limits: after a minute there is one more try, and in ten all is as before');
}
{
  const from = '198.51.100.7', codes = []; for (let i = 0; i < 11; i++) codes.push((await s.enter(`guess number ${i} of a long list`, { from })).code);
  const right = await s.enter(TOKEN, { from }), script = await s.ask('GET', '/admin/data/now', { from, headers: bearer() });
  check(codes.lastIndexOf(401) === 9 && codes[10] === 429 && right.code === 429 && Number(right.headers.get('retry-after')) > 0 && script.code === 429 && (await s.ask('GET', '/admin/data/now', { from, cookie: session })).code === 200 && s.meters.c['limited admin'] >= 3, 'limits: the same through the door, and it is among the measurements');
}

// The questions, with a game that was played.
const get = (q) => s.ask('GET', `/admin/data/${q}`, { cookie: session });
{
  const g = await newGame(s.url, { kind: 'lab', id: 'surfaces', drivers: 4 }, { 'X-Low-Range-Tab': 'annstabannstab' }), ann = new Robot(s.url, { game: g.code, name: 'Ann <b>', key: 'annstabannstab', drive: () => [1, 0, 0, 0] });
  await ann.hear((m) => m.t === 'welcome'); await sleep(2500); ann.say({ t: 'leave' }); await ann.closed;
  const until = async (q, fits) => { for (let i = 0; ; i++) { const r = await get(q); if ((r.code === 200 && fits(r.body)) || i > 80) return r; await sleep(150); } };
  const list = await until('games?limit=5&track=lab:surfaces', (x) => x.rows[0]?.metres > 0), id = list.body.rows[0].id, one = (await until(`game?id=${id}`, (x) => x?.drives[0]?.ended)).body, ways = (await get(`routes?game=${id}`)).body, who = (await get(`player?id=${encodeURIComponent(one.drives[0].player)}`)).body;
  check(list.headers.get('cache-control') === 'no-store' && one.game.code === g.code && one.drives.length === 1 && one.drives[0].name === 'Ann <b>' && one.drives[0].metres > 1 && one.events.some((e) => e.type === 'joined') && ways.length === 1 && ways[0].points.length >= 8 && who.drives[0].id === one.drives[0].id && one.events.every((e) => kit.eventName(e.type) !== e.type), 'questions: a game that was just played is there, with its driver, events and way');
  const status = (await s.ask('GET', '/admin/data/status', { headers: bearer() })).body, now = (await get('now')).body;
  check(status.on && status.trouble === '' && status.days === 90 && status.dropped === 0 && status.site === `http://localhost:${s.port}` && status.slot === 'b' && status.version === 'abc1234' && Math.abs(status.now - Date.now()) < 5000 && now.servers.some((x) => x.id === s.activity.id && x.version === 'abc1234'), 'questions: how the record is doing, and which server this is; a script asks with the token itself');
  const none = await get('nothing'), proto = await get('constructor'), wrong = await get('games?from=yesterday'), nobody = await get('game?id=nobody'), post = await s.ask('POST', '/admin/data/games', { cookie: session }), head = await s.ask('HEAD', '/admin/data/games', { cookie: session });
  check(none.code === 404 && proto.code === 404 && wrong.code === 400 && wrong.body.error === '"from" has to be a number.' && nobody.code === 200 && nobody.body === null && post.code === 405 && head.code === 405 && (await Promise.all(ASKED.map((q) => get(`${q}?kind=lab&id=steps`)))).every((r) => r.code === 200), 'questions: only those there are, only to be read, and one that makes no sense is told why');
}

// The ground.
{
  const def = await readLab(ROOT, 'surfaces'), maker = s.store.guest('Bo').account.id, t = s.store.saveTrack(maker, 'Bo', { ...def, id: 'mine', name: 'First' }, {}); s.store.saveTrack(maker, 'Bo', { ...def, id: 'mine', name: 'Second' }, {}, t.id);
  s.store.run("UPDATE tracks SET hidden = 'It was reported' WHERE id = ?", t.id);
  const ground = (q) => get(`ground?${q}`), first = await ground(`kind=shared&id=${t.id}&version=1`), last = await ground(`kind=shared&id=${t.id}`), lab = await ground('kind=lab&id=surfaces'), { terrain } = await buildLab(checkLab(first.body));
  check(first.body.name === 'First' && last.body.name === 'Second' && lab.body.id === 'surfaces' && lab.body.data === def.data && terrain.zones.length === def.starts.length && first.headers.get('cache-control') === 'no-store', 'ground: of a lab, and of the version of a track that was driven, also when it is private and taken down');
  const no = [await ground(`kind=shared&id=${t.id}&version=9`), await ground('kind=shared&id=AAAAAAAAAA'), await ground('kind=lab&id=../src/lab'), await ground('kind=lab&id=index'), await ground('kind=own&id='), await ground('kind=world')], bad = await ground(`kind=shared&id=${t.id}&version=x`);
  check(no.every((r) => r.code === 404 && r.body.error.length > 40) && new Set(no.map((r) => r.body.error)).size === 5 && bad.code === 400, `ground: where there is none, it says why ("${no[1].body.error}")`);
}

// When the record is in trouble, or there is none.
{
  s.activity._trouble({ code: 13, text: 'disk full' }); const thread = s.activity.thread; s.activity.thread = null;
  const r = await get('now'), st = await get('status'); s.activity.thread = thread; s.activity.trouble = '';
  check(r.code === 503 && /disk is full/.test(r.body.error) && r.body.trouble === r.body.error && st.code === 200 && /disk is full/.test(st.body.trouble), 'trouble: a question gets what is wrong and what to do; how the record is doing can still be asked');
  await s.close();
  const off = await serve({ ADMIN_TOKEN: TOKEN, ACTIVITY_DAYS: '0' }), { cookie } = await off.enter(), none = await off.ask('GET', '/admin/data/now', { cookie }), state = await off.ask('GET', '/admin/data/status', { cookie }), lab = await off.ask('GET', '/admin/data/ground?kind=lab&id=steps', { cookie });
  check(none.code === 503 && /set ACTIVITY_DAYS/.test(none.body.error) && state.code === 200 && state.body.on === false && lab.code === 200, 'off: without a record the dashboard is there, and says how to get one');
  await off.close();
}

// The words of the page. They have to know all that can come.
{
  const parts = OPTIONS.flatMap((o) => o.choices.slice(1).map((c) => `${o.id}-${c.id}`)), rough = parts.filter((p) => kit.kitWords(p) === p || /undefined|NaN/.test(kit.kitWords(p)));
  check(!rough.length && kit.vehicle({ car: 'stock', kit: kitText(KITS[1].pick) }) === 'Stock truck, 5 cm lift, long travel dampers, 33 inch tyres' && kit.vehicle({ car: 'gone', kit: 'odd' }) === 'gone, odd', `words: every upgrade has some (${rough.join(', ') || kit.kitWords(kitText(KITS[2].pick))})`);
  const code = (await Promise.all(['server/online.mjs', 'server/api.mjs', 'server/server.mjs', 'server/errors.mjs', 'src/tally.js', 'mods/challenges/server.js'].map((f) => fs.readFile(path.join(ROOT, f), 'utf8')))).join('\n');
  const told = new Set([...code.matchAll(/(?:_event\(|_did\([^']*|_refusing\([^']*|set\(|room\.note\(|type: )'([a-z][a-z ]+)'/g)].map((m) => m[1]).filter((t) => !['did', 'run', 'edge', 'tally', 'trouble', 'transfer', 'lock', 'air', 'message', 'note'].includes(t))), known = new Set(kit.EVENT_TYPES.map((t) => t.type)), strange = [...told].filter((t) => !known.has(t));
  check(told.size > 25 && !strange.length && kit.EVENT_GROUPS.every((x) => x.types.split(',').length <= 20), `words: every kind of event has some, and a filter asks for no more kinds than may be asked for (${strange.join(', ') || `${told.size} found in the code`})`);
  // Why a track, a game or a driver was refused, and which limits there are: each has words of its own.
  const api = await fs.readFile(path.join(ROOT, 'server/api.mjs'), 'utf8'), server = await fs.readFile(path.join(ROOT, 'server/server.mjs'), 'utf8'), shown = await fs.readFile(path.join(ROOT, 'server/dashboard/pages/server.js'), 'utf8');
  const whys = [...new Set([...api.matchAll(/(?:\bno|_refusing\([^)]*\))\('([a-z ]+)', \d{3}/g)].map((m) => m[1]))], kinds = [...(/const LIMITS = \{(.*?)\};/.exec(server) || ['', ''])[1].matchAll(/(\w+): \[/g), ...api.matchAll(/limits\.hit\('(\w+)'/g)].map((m) => m[1]), named = (/const LIMITED = \{([\s\S]*?)\n\};/.exec(shown) || ['', ''])[1];
  const mute = [...whys.filter((w) => kit.whyWords(w) === w && !['not signed in'].includes(w)), ...kinds.filter((k) => !new RegExp(`\\b${k}: '`).test(named))];
  check(whys.length > 12 && kinds.length > 15 && !mute.length, `words: every reason for a refusal and every limit has some (${mute.join(', ') || `${whys.length} reasons, ${kinds.length} limits`})`);
  const empty = kit.EVENT_TYPES.filter(({ type }) => { try { return !/\S/.test(kit.eventWords({ type, data: {} })); } catch { return true; } });
  check(!empty.length && kit.eventWords({ type: 'refused', data: { why: 'full' } }) === 'was not let into a game: the game was full' && kit.eventWords({ type: 'new here', data: null }) === 'new here' && kit.whyWords('constructor') === 'constructor' && kit.trackName({ kind: 'world', version: 1 }) === 'Open world, changed in the browser' && kit.trackName({ kind: 'lab', track: 'x', trackName: 'Lab X', name: 'Ann' }) === 'Lab X', 'words: an event without its data, or one that is not known, breaks nothing');
  const said = [[kit.duration(45), '45 s'], [kit.duration(59.7), '1 min'], [kit.duration(12000), '3 h 20 min'], [kit.duration(187200), '2 d 4 h'], [kit.lap(34.24), '34.2 s'], [kit.lap(59.97), '1:00.0'], [kit.lap(83.4), '1:23.4'], [kit.distance(999.7), '1.0 km'], [kit.distance(340), '340 m'], [kit.distance(1204e3), '1,204 km'], [kit.bytes(999), '999 B'], [kit.bytes(1.25e6), '1.3 MB'], [kit.compact(12900), '12.9K'], [kit.compact(1284), '1,284'], [kit.compact(0.45), '0.45'], [kit.percent(0.42), '42 %'], [kit.share(1, 0), '–'], [kit.millis(1300), '1.3 s'], [kit.number(null), '–'], [kit.duration(NaN), '–'], [kit.count(1, 'run'), '1 run'], [kit.ago(Date.now() - 125e3), '2 min ago']].filter(([a, b]) => a !== b);
  check(!said.length, `words: numbers and times (${said.map((x) => x.join(' is not ')).join('; ') || 'as they should be'})`);
  const rows = [{ at: 60e3, server: 'a', minutes: 1, g: { drivers: [2, 3] }, c: { x: 5 } }, { at: 60e3, server: 'b', minutes: 1, g: { drivers: [1, 1] }, c: {} }, { at: 120e3, server: 'a', minutes: 5, g: {}, c: { x: 10 } }];
  check(JSON.stringify([kit.gauge({ rows, together: [{ at: 60e3, g: { drivers: 4 } }] }, 'drivers', { over: 'sum', high: true }), kit.gauge({ rows }, 'drivers', { server: 'b' }), kit.rate({ rows }, 'x')]) === '[[[60000,4],[120000,null]],[[60000,1]],[[60000,5],[120000,2]]]', 'measurements: two servers at once are put together, what was not measured stays a gap, and sums become rates');
}

// Now and Server: what they make of the measurements.
{
  const { keepsUp } = await import('../server/dashboard/pages/now.js'), { ending } = await import('../server/dashboard/pages/server.js'), { alike } = await import('../server/dashboard/faults.js'), { eraseLine } = await import('../server/dashboard/pages/players.js');
  check(eraseLine('v:abc', 'a') === 'low-range-admin erase v:abc' && eraseLine('v:abc', '') === 'make admin DO="erase v:abc"', 'players: the line that erases one is a command there is, in containers and without');
  const at = 1e12, server = (late, c = {}, more = {}) => ({ id: 's', slot: 'a', version: 'x', started: at - 3600e3, sample: { at: at - 60e3, g: Object.fromEntries(late.flatMap(([a, b], i) => [[`worker ${i + 1} busy`, [0.5, 0.6]], [`worker ${i + 1} late`, [a, b]]])), c }, ...more }), said = (...servers) => keepsUp({ at, servers });
  const tones = [said(server([[2, 60]])), said(server([[2, 61], [2, 5]])), said(server([[80, 90], [2, 5]])), said(server([[80, 90], [70, 75]])), said(server([[2, 5]], { 'time lost': 3 })), said(server([[2, 5]], {}, { sample: null, started: at - 5e3 })), said(server([[2, 5]], {}, { sample: null })), said()].map((x) => x.tone || '-').join(' ');
  check(tones === 'good warn warn bad warn - warn bad' && /Worker 1 came up to 61 ms late/.test(said(server([[2, 61], [2, 5]])).more), `now: whether the server keeps up is said by its own limit of 60 ms (${tones})`);
  const quiet = (s, seconds) => ({ ...s, beat: at - seconds * 1000 }), alone = said(quiet(server([[2, 5]]), 100)), beside = said(quiet(server([[80, 90]]), 100), quiet(server([[2, 5]]), 10));
  check(alone.tone === 'bad' && /sign of life for 2 min/.test(alone.text) && beside.tone === 'good' && said(quiet(server([[2, 5]]), 40)).tone === 'good', 'now: a server that has been silent for longer than 45 s says nothing about whether it keeps up any more');
  check(kit.LATE === 60 && /const LATE = 60;/.test(await fs.readFile(path.join(ROOT, 'server/online.mjs'), 'utf8')), 'now: and that is still the limit it goes by');
  const e = (text, stack, more = {}) => ({ type: 'error', at, player: '', data: { text, stack, times: 2 }, ...more }), list = alike([e('A', 'at node:x\nat one.mjs:1'), e('A', 'at node:y\nat one.mjs:1', { at: at + 5 }), e('A', 'at two.mjs:1')]);
  check(list.length === 2 && list[0].times === 4 && list[0].last === at + 5 && list[1].times === 2, 'errors: the same ones from the same place are one, with how often it came');
  const turns = [{ type: 'closing', at }]; check([ending({ ended: null }, turns, 0), ending({ ended: at + 900 }, turns, 0), ending({ ended: at - 9e5 }, turns, 0), ending({ ended: at - 9e5 }, turns, at)].join() === 'running,closed in order,stopped without a word,not known any more', 'server: how a server ended');
  const H = 3600e3, two = (a, b, most) => ({ step: H, together: most ? [{ at: H, g: { drivers: most } }] : [], servers: [{ id: 'a', started: 1, ended: a }, { id: 'b', started: b, ended: null }], rows: [{ at: H, server: 'a', minutes: (a - H) / 60e3, g: { drivers: [4, 6] }, c: { x: 300 } }, { at: H, server: 'b', minutes: (2 * H - b) / 60e3, g: { drivers: [4, 6] }, c: { x: 300 } }] });
  const see = (m) => [kit.gauge(m, 'drivers', { over: 'sum' }), kit.gauge(m, 'drivers', { over: 'sum', high: true }), kit.rate(m, 'x')].map((p) => Math.round(p[0][1] * 10) / 10).join();
  check(see(two(1.5 * H, 1.5 * H, 6)) === '4,6,10' && see(two(2 * H, H, 12)) === '8,12,10' && see(two(2 * H, H)) === '8,6,10', `measurements: two servers that took turns within an hour do not count twice, two side by side do; and the most they had together is what the record found, or at least what one of them had (${see(two(2 * H, H, 12))}; ${see(two(2 * H, H))})`);
}

// The map: the lines of a way, its colours, and the places where trucks got stuck.
{
  const { wayOf, paceOf, placesOf } = await import('../server/dashboard/map.js'), way = wayOf([0, 0, 0, -1, 20, 10, 20, 50, 20, 30, 40, 100, 40, 500, 500, -1, 20, 510, 500, 60]);
  check(way.n === 5 && way.cuts.join() === '0,3' && way.x[2] === 3 && way.z[2] === 4 && way.v[2] === 10 && way.v[3] === 0 && way.t[4] === 10 && wayOf([0, 0, 0, 5]).cuts.join() === '0' && [0, 4.9, 5, 19, 40, 90].map(paceOf).join() === '0,0,1,2,4,4', 'map: a way falls into lines, each beginning where the truck was put');
  const routes = [{ drive: 'a', player: 'v:1', stood: [[1, 1, 60], [1.5, 1, 4000], [50, 50, 90], [0, 30, 100]], marks: [{ type: 'recovered', x: 50, z: 50 }, { type: 'rolled over', x: 50, z: 50 }, { type: 'start', x: 9, z: 9 }] }, { drive: 'b', player: 'v:2', stood: [[1, 2, 10]], marks: [{ type: 'recovered', x: 51, z: 50 }, { type: 'recovered', x: 1, z: 1 }] }];
  const zones = [{ name: 'Lane', x: 0, z: 0, goal: [0, 30, 2] }], stood = placesOf(routes, { zones }), put = placesOf(routes, { zones, by: 'recovered' });
  check(stood.length === 2 && stood[0].seconds === 190 && stood[0].times === 3 && stood[0].drivers === 2 && stood[1].seconds === 90 && stood[1].recovered === 2 && Math.abs(stood[0].x - 1.24) < 0.1, `map: standing is added up by place, two minutes at most each time, and not in a finish (${stood.map((p) => p.seconds).join()})`);
  check(put.map((p) => `${p.recovered} ${p.over} ${p.drivers}`).join() === '2 1 2,1 0 1' && !placesOf([]).length, 'map: and so are recoveries, by how many drivers too');
}

// The ground under the ways, as the page paints it in a thread of its own: run here with stand-ins for what only a browser has. Water is painted, and named, at whatever height it stands.
{
  const file = path.join(data, 'ground.mjs'), { terrain: t, base } = await buildLab(newLab('wet', 'Wet', { size: 64, cell: 0.5 }));
  for (let k = 0; k < t.heights.length; k++) if (Math.hypot((k % t.nv) / 2 - 32, Math.floor(k / t.nv) / 2 - 32) < 5) t.heights[k] = 9;
  t.pools = [{ x: 0, z: 0, y: 9.6 }];
  await fs.writeFile(file, (await fs.readFile(path.join(ROOT, 'server/dashboard/ground.js'), 'utf8')).replaceAll("from './src/", `from '${pathToFileURL(ROOT)}/src/`));
  const painted = new Promise((ok) => { globalThis.self = { postMessage: (m) => { if (m.ground || m.error) ok(m); } }; }); globalThis.ImageData ??= class { constructor(pixels) { this.pixels = pixels; } }; globalThis.createImageBitmap ??= async (image) => image;
  await import(pathToFileURL(file)); await self.onmessage({ data: { def: await labDef(t, base) } }); delete globalThis.self;
  const { ground, error } = await painted, spot = (x, z) => { const ix = 2 * (x + 32), iz = 2 * (z + 32), o = 4 * ((127 - iz) * 128 + 127 - ix); return `${ground.floors[ground.floor[iz * 128 + ix]]} ${[...ground.image.pixels.slice(o, o + 3)]}`; };
  const [wet, dry] = error ? [error, error] : [spot(1, 2), spot(10, 2)];
  check(/^Water /.test(wet) && /^Dirt /.test(dry), `map: a pool at 9.6 m on a pad at 10 m is painted and named as water (${wet}), the ground beside it is not (${dry})`);
}

for (const x of servers) await x.close();
await fs.rm(data, { recursive: true, force: true });
process.exit();
