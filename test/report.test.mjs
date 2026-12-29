// Checks what a page tells the game server for its record (src/report.js), from the truck to the record and without a network:
// that each thing arrives once whatever gets lost, that nothing is sent when nothing happened, what the server believes of it,
// and that the driving is the same to the last bit with and without it.
// Run: node test/report.test.mjs
import { Readable } from 'node:stream';
import { World } from '../src/world.js';
import { Terrain } from '../src/terrain.js';
import { buildLab, labZones } from '../src/lab.js';
import { Tally } from '../src/tally.js';
import { Report, readFault, EVERY } from '../src/report.js';
import { Api } from '../server/api.mjs';
import { ActivityStore } from '../server/activityStore.mjs';
import { Limits } from '../server/limits.mjs';
import { readReport, deviceOf } from '../server/visit.mjs';
import { readLab, ROOT } from '../tools/labs.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const DT = 1 / 50, HOUR = 3600e3;
// One clock for the page, the server and the record.
const T0 = Date.UTC(2026, 5, 1, 12); let now = T0; Date.now = () => now;

/** The server's side: the way of a report from the door to the record. */
const kept = new ActivityStore(':memory:', { now: () => now }); kept.begin({ id: 'server-a' });
const labs = { list: [] }, activity = { on: true, note(what, fields) { const r = kept.write([{ at: now, ...fields, do: what }]); if (r.bad) throw new Error(r.why); } };
const api = new Api({ config: { activityDays: 90, secure: false }, root: ROOT, store: { who: () => null, track: () => null }, online: {}, limits: new Limits({ visit: [1e6, 1], told: [1e6, 1], note: [1e6, 1], follow: [1e6, 1] }), activity, say: console.error });
const AGENT = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
const door = async (text, key = 'thetabsownkey') => { const req = Object.assign(Readable.from([Buffer.from(text)]), { method: 'POST', headers: { 'x-low-range-tab': key, 'user-agent': AGENT } }); try { return (await api.handle(req, new URL('http://x/api/visit'), { who: 'here' })).code || 200; } catch (e) { return e.code; } };
const driveOf = (id) => kept._drives('d.id = ?', id)[0];

const { terrain } = await buildLab(await readLab(ROOT, 'surfaces'));
const LAB = { kind: 'lab', id: 'surfaces', name: 'Told by the page' };
/** Stands in for a world where hours are driven: a truck that goes round in circles as fast as its throttle says, and clears a lane now and then. */
class Rounds {
  constructor(ground) { this.ground = ground; this.dt = 0.001; this.events = []; this.t = 0; this.a = 0; this.v = { chassis: { px: 0, pz: 30, vx: 0, vz: 0, r11: 1 }, drive: { transfer: 0, lockF: false, lockR: false, manual: false }, aired: false, abs: true, speed: 0, upsideDown: false }; }
  add() { return this.v; }
  send(cmd) { if (cmd.type === 'drive') this.v.speed = cmd.fwd * 10; return null; }
  update(dt) {
    const { v } = this, c = v.chassis; this.t += dt; this.a += v.speed * dt / 30;
    c.px = 30 * Math.sin(this.a); c.pz = 30 * Math.cos(this.a); c.vx = v.speed * Math.cos(this.a); c.vz = -v.speed * Math.sin(this.a);
    if (v.speed && this.t > 17) { this.events.push({ type: 'run', car: 0, outcome: this.t > 17.5 ? 'failed' : 'cleared', run: { zone: this.ground.zones[0], time: 12.3456, recoveries: 1, roll: 0.5, pitch: 0.25 } }); this.t = 0; }
    return Math.round(dt / this.dt);
  }
}
/** A page: a truck, driven for a time, and what it reports. post(text, n): the network. */
function page({ post = (text) => door(text), track = LAB, ground = terrain, name = 'Ann', of = Rounds } = {}) {
  const world = new of(ground), vehicle = world.add(), sent = [];
  const report = new Report({ post: (text) => { sent.push(text); return post(text, sent.length); }, drive: () => ({ vehicle, zones: ground.zones, track, car: 'stock', kit: '' }), facts: () => ({ name, delay: null }), now: () => now - T0 });
  const twin = new Tally(vehicle, ground.zones, { now: () => now }), all = { route: [], events: [], runs: 0 };
  const send = (cmd) => { const r = world.send(cmd); report.command(cmd, r); twin.command(cmd, r); };
  /** Drive for so many seconds, sending a report every half minute. */
  const drive = async (seconds, axes = [0.5, 0, 0.3, 0], { here = true, reports = true } = {}) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      now += DT * 1000; world.send({ type: 'drive', fwd: axes[0], back: axes[1], steer: axes[2], hand: axes[3], dt: DT }); const ran = world.update(DT) * world.dt;
      for (const e of world.events) { report.event(e); if (e.type === 'run') all.runs++; else twin.event(e); }
      world.events.length = 0; report.step(ran, here); if (here) twin.step(ran); report.frame(DT * 1000, 'full');
      if (reports && Math.floor((now - T0) / EVERY) !== Math.floor((now - DT * 1000 - T0) / EVERY)) await report.send();
    }
  };
  const took = () => { const t = twin.take(true); all.route.push(...t.route); all.events.push(...t.events); return { ...all, totals: t.totals }; };
  return { world, vehicle, report, sent, send, drive, took };
}
const newest = () => kept.get('SELECT id FROM drives ORDER BY started DESC LIMIT 1')?.id;
const wayOf = (id) => { const p = kept.ask('routes', { drive: id })[0]?.points ?? []; return p; };
/** The places of a way, without the times between them, which are rounded where a report was sent. */
const places = (p) => { const out = []; for (let i = 0; i < p.length; i += 4) out.push(`${p[i + 1]},${p[i + 2]},${p[i + 3]}`); return out.join(' '); };

// A drive over a bad line: some reports are lost on the way there, some answers on the way back.
{
  const fate = ['', 'there', 'back', '', 'back', 'back', 'there', '', 'there', 'there', 'back'], p = page({ post: async (text, n) => { const f = fate[(n - 1) % fate.length]; if (f === 'there') return 0; const code = await door(text); return f === 'back' ? 0 : code; } });
  p.report.ready(2345.6, 'full');
  await p.drive(10, [0, 0, 0, 0], { here: false }); const none = p.sent.length; await p.drive(DT);
  for (let i = 0; i < 12; i++) { p.send({ type: 'start', value: i % terrain.zones.length }); p.send({ type: 'lock', axle: 'rear', value: i % 2 === 0 }); await p.drive(45, [0.8, 0, 0, 0]); if (i % 3 === 0) p.send({ type: 'recover' }); await p.drive(10, [0.4, 0, 0.5, 0]); }
  fate.fill(''); await p.report.send(); await p.report.send(); now += 6000; await p.report.send(true, true);
  const { totals, route, events, runs } = p.took(), id = newest(), d = driveOf(id), told = kept.list('SELECT type FROM events WHERE drive = ? ORDER BY at, id', id).map((e) => e.type);
  check(none === 0 && kept.get('SELECT count(*) AS n FROM drives').n === 1 && ['seconds', 'moving', 'metres', 'top', 'recoveries', 'over', 'edges', 'starts'].every((k) => Math.abs(d[k] - totals[k]) < 0.11) && d.metres > 500, `a bad line: the sums are those of the truck (${d.metres} m in ${d.seconds} s, ${p.sent.length} reports)`);
  check(told.join() === events.map((e) => e.type).join() && told.length > 25 && places(wayOf(id)) === places(route) && kept.get('SELECT count(*) AS n FROM runs WHERE drive = ?', id).n === runs && runs > 1, `a bad line: ${told.length} events, ${runs} runs and ${route.length / 4} points of the way are there once each`);
  const v = kept.ask('player', { id: d.player }).visits[0], r = kept._runs('r.drive = ? ORDER BY r.at', id);
  check(d.page && d.ended && d.why === 'left' && d.name === 'Ann' && d.kind === 'lab' && d.track === 'surfaces' && d.trackName !== 'Told by the page' && v.browser === 'Firefox 140' && v.device === 'computer' && v.graphics === 'full' && Math.abs(v.fps - 50) < 1 && v.loaded === 2346 && r[0].roll === 28.6 && r[0].pitch === 14.3 && r.filter((x) => x.best).length === 1 && r.every((x) => x.time > 0 && x.at > T0 && x.at <= now), 'the drive ends when the page is left; it has the driver\'s name, the server\'s name of the track, and what the page runs on');
  check(p.sent.every((t) => t.length < 15000 && !/thetabsownkey/.test(t)), 'no report is too large, and none has the key of the tab in it');
}

// When there is nothing to tell, and when two reports are under way at once.
{
  let open = null; const p = page({ post: (text) => (open ? open(text) : door(text)) }); p.report.ready(1000, 'full');
  await p.drive(31); const first = p.sent.length; await p.drive(5, [0, 1, 0, 1], { reports: false }); await p.drive(10, [0, 0, 0, 1], { reports: false }); await p.report.send(); const second = p.sent.length;
  await p.drive(120, [0, 0, 0, 1]); const quiet = p.sent.length - second; await p.report.send(true); const hidden = p.sent.length - second; await p.report.send(true); now += 100; await p.report.send(true);
  check(first >= 1 && quiet === 0 && hidden === 1 && p.sent.length === second + 1, 'a truck that stands is no news; when the page is hidden it tells how long, and not again at once');
  // One is under way when the page is left. Whichever comes first, all of it arrives once.
  for (const late of [false, true]) {
    now += 1000; await p.drive(20, [0.6, 0, 0.2, 0], { reports: false }); p.send({ type: 'recover' }); const parts = []; open = (text) => new Promise((r) => { parts.push([text, r]); });
    const one = p.report.send(); await Promise.resolve(); await p.report.send(); const alone = parts.length; await p.drive(6, [0.6, 0, 0, 0], { reports: false }); p.send({ type: 'recover' }); const two = p.report.send(true, late);
    for (const [text, answer] of late ? parts.reverse() : parts) answer(await door(text));
    await Promise.all([one, two]); open = null;
    check(alone === 1 && parts.length === 2 && JSON.parse(parts[late ? 0 : 1][0]).drive.pieces.length === 2, `at most one is under way, but for the one when the page goes (${late ? 'which comes first' : 'which comes second'})`);
  }
  const { totals, events, route } = p.took(), id = newest(), d = driveOf(id);
  check(kept.get('SELECT count(*) AS n FROM events WHERE drive = ?', id).n === events.length && wayOf(id).filter((x, i) => i % 4 === 0).reduce((a, b) => a + b, 0) === route.filter((x, i) => i % 4 === 0).reduce((a, b) => a + b, 0) && Math.abs(d.metres - totals.metres) < 0.11 && d.why === 'left', 'and what both of them told is on record once');
}

// Much happens in the last half minute.
{
  const p = page(); await p.drive(1); for (let i = 0; i < 12; i++) { p.send({ type: 'start', value: i % terrain.zones.length }); await p.drive(1, [0.5, 0, 0, 0], { reports: false }); p.send({ type: 'recover' }); await p.drive(1, [0.5, 0, 0, 0], { reports: false }); }
  await p.report.send(true, true); const { events, route } = p.took(), id = newest(); check(p.sent.length === 1 && events.length === 24 && kept.get('SELECT count(*) AS n FROM events WHERE drive = ?', id).n === 24 && places(wayOf(id)) === places(route), 'the last report takes along all there is, in as many pieces as it needs');
}

// The ground is changed in the editor in the middle of a drive, and so are its starts.
{
  let track = { kind: 'lab', id: 'surfaces', name: 'x' }; const p = page(); p.report.about = () => ({ vehicle: p.vehicle, zones: terrain.zones, track, car: 'stock', kit: '' });
  const was = terrain.zones, run = (zone) => p.report.event({ type: 'run', outcome: 'cleared', run: { zone, time: 0.1, recoveries: 0, roll: 0, pitch: 0 } });
  await p.drive(20, [0.5, 0, 0, 0], { reports: false }); const first = p.report.drive; p.report.ground(); const same = p.report.drive === first && p.sent.length === 0; p.send({ type: 'recover' });
  terrain.zones = [...labZones(terrain.lab), { ...was[0], name: 'New lane' }]; run(terrain.zones.at(-1)); track = { kind: 'own', name: 'Mine' };
  p.report.ground(); const parted = p.report.drive === null; now += 1000; await p.drive(20, [0.5, 0, 0, 0], { reports: false }); run(terrain.zones.at(-1)); await p.report.send(true, true);
  const [a, b] = p.sent.map((t) => JSON.parse(t).drive.number).map((n) => kept.list('SELECT id FROM drives ORDER BY started DESC LIMIT 2').map((r) => driveOf(r.id)).find((d) => (d.kind === 'lab') === (n === first.number))), lanes = (d) => kept._runs('r.drive = ?', d.id).map((r) => `${r.zone} ${r.lane}`);
  check(same && parted && p.sent.length === 2 && a.why === 'left' && a.track === 'surfaces' && a.recoveries === 1 && lanes(a).join() === `0 ${was[0].name}` && b.kind === 'own' && Math.abs(b.seconds - 20) < 1 && lanes(b).includes(`${was.length} New lane`), 'back from the editor on other ground, another drive begins; what was driven before stays with the track it was driven on');
  terrain.zones = was;
}

// The server is gone for an hour, has too much, or wants nothing.
{
  let up = false, most = 0; const p = page({ post: (text) => { most = Math.max(most, JSON.parse(text).drive.pieces.length); return up ? door(text) : 0; } }); await p.drive(DT);
  for (let i = 0; i < 40; i++) { p.send({ type: 'start', value: 0 }); await p.drive(80, [0.4, 0, 0.6, 0]); }
  const tried = p.sent.length, sizes = p.sent.map((t) => t.length); up = true; for (let i = 0; i < 60; i++) { now += EVERY; await p.report.send(); } await p.report.send(true, true);
  const { route, events } = p.took(), id = newest(), used = p.sent.length - tried;
  check(tried > 100 && Math.max(...sizes) < 9000 && most === 1 && used < 30 && used > 2 && places(wayOf(id)) === places(route) && kept.get('SELECT count(*) AS n FROM events WHERE drive = ?', id).n === events.length, `an hour without the server: the reports stay small (${Math.max(...sizes)} bytes at most), and ${used} of them bring what it missed`);

  const codes = [429, 429, 200], q = page({ post: () => codes.shift() ?? 200 }); await q.drive(31); const after = []; for (let i = 0; i < 8; i++) { await q.drive(30); after.push(q.sent.length); }
  check(after[0] === 1 && after.at(-1) >= 3 && after.filter((n) => n === 2).length >= 3 && !q.report.off, `told that it is too much, the page waits a minute, then two, and goes on (${after.join(' ')})`);
  const gone = page({ post: () => 404 }); await gone.drive(200); const odd = page({ post: () => 400 }); await odd.drive(300); const broken = page({ post: () => { throw new Error('no network'); } }); await broken.drive(65);
  check(gone.sent.length === 1 && gone.report.off && odd.sent.length === 3 && odd.report.off && broken.sent.length === 2, 'where there is no record the page falls silent at once, and where nobody understands it after three tries; a network that fails ends nothing');
  const away = page({ post: () => 200 }); await away.drive(20 * 60, [0, 0, 0, 1]); check(Math.abs(away.report.drive.tally.seconds - 900) < 1 && away.sent.length === 1, 'whoever does nothing for a quarter of an hour is no longer at the wheel'); await away.drive(20); check(away.report.drive.tally.seconds > 910, 'until the truck moves again');
}

// A page without a drive, errors, and a tally that fails.
{
  const said = [], r = new Report({ post: async (t) => { said.push(JSON.parse(t)); return 200; }, facts: () => ({ delay: 81.4 }), now: () => now - T0 });
  await r.send(); const none = said.length; r.ready(900, 'light'); await r.send(); await r.send();
  const e = new TypeError('x is not a function (https://play.example/a/src/main.js?t=5:12:3)'); e.stack = 'TypeError: x\n    at three (https://play.example/vendor/three.module.js:9:9)';
  r.error(e, 'https://play.example/a/src/hud.js', 120); r.error(e, 'https://play.example/a/src/hud.js', 120); await r.send(); await r.send(); for (let i = 0; i < 9; i++) r.error(`Odd ${i}`); await r.send(); await r.send(); await r.send();
  const errors = said.flatMap((x) => x.errors); r.step(1, true); r.command({ type: 'recover' }, null);
  check(none === 0 && said[0].loaded === 900 && said[0].graphics === 'light' && said[0].delay === 81 && !said[0].drive && r.drive === null && errors.length === 5 && errors[0].text === 'TypeError: x is not a function (src/main.js:12:3)' && errors[0].where === 'src/hud.js:120' && said.length === 4, 'in a game the page tells only how it runs, and each error once, five at most, with its place and without the server\'s address');
  const f = (m, ...a) => readFault(m, ...a), st = new Error('no'); st.stack = 'Error: no\nact@https://play.example/mods/horn/page.js:7:1\n';
  check(f(st).where === 'mods/horn/page.js:7' && f('Script error.').where === '' && f(new Error('Bad'), 'chrome-extension://abcdef/src/content.js', 3).where === '' && f(undefined).text === 'undefined' && !/example/.test(f('Failed to fetch dynamically imported module: https://play.example/src/report.js').text), 'errors: the place is found in the stack of other browsers too, and is not taken from a browser extension');
  const p = page({ post: () => 200 }); await p.drive(1); p.report.drive.tally.step = () => { throw new Error('stumbled'); }; await p.drive(35); check(p.report.drive === null && !p.report.off && p.sent.length <= 2, 'a tally that fails is given up, and the driving goes on');
}

// The same drive with a report and without one.
{
  const p = page({ post: () => 200, of: World }), alone = new World(terrain), v = alone.add();
  for (const cmd of [{ type: 'start', value: 1 }, { type: 'transfer', value: '4L' }]) { p.send({ ...cmd }); alone.send({ ...cmd }); }
  await p.drive(32, [0.7, 0, 0.1, 0]); for (let t = 0; t < 32 - 1e-9; t += DT) { alone.send({ type: 'drive', fwd: 0.7, back: 0, steer: 0.1, hand: 0, dt: DT }); alone.update(DT); }
  const [a, b] = [p.vehicle, v].map((x) => Array.from(x.getState())); check(a.length > 50 && a.every((x, i) => Object.is(x, b[i])) && p.sent.length > 0, 'a truck drives the same to the last bit whether it is reported or not');
}

// What the server believes.
{
  const totals = { seconds: 1e6, moving: 1e6, metres: 1e9, top: 9999, recoveries: 1e6, over: 2, edges: 0, starts: 1 }, piece = { n: 1, route: [20, 0, 0, -1, 20, 100, 0, 50, 20, 30000, 0, 9999], events: [{ ago: 5, type: 'start', data: { zone: 1, lane: 'A <b>', x: 1, z: 1e9, extra: 'x' } }, { ago: 1e9, type: 'transfer', data: { value: '5H' } }, { ago: 1e9, type: 'signed in', data: {} }, { type: 'constructor' }, null], runs: [{ ago: 1, zone: 0, lane: 'B', outcome: 'cleared', time: 1e5, recoveries: 0, roll: 999, pitch: -5, best: true }, { outcome: 'won' }] };
  const lie = (more = {}, own = {}) => ({ page: 7, graphics: 'ultra', fps: 1e9, delay: -4, loaded: 'x', errors: [{ text: 'At https://a.example/?token=abc from 192.0.2.7', where: '/etc/passwd' }, 5], ...own, drive: { number: 7, age: 60, name: 'A\u202eB', car: '../x', kit: 'nonsense', track: { kind: 'lab', id: 'surfaces', version: 3 }, totals, pieces: [piece], ...more } });
  const r = readReport(lie()), d = r.drive;
  check(r.graphics === '' && r.fps === 500 && r.delay === 0 && r.loaded === null && r.errors.length === 1 && r.errors[0].where === '' && !/192|abc/.test(r.errors[0].text) && d.name === 'A B' && d.car === 'stock' && d.kit === '' && d.totals.seconds === 61 && d.totals.metres === 61 * 70 && d.totals.top === 252 && d.totals.recoveries < 400, 'believed: no more seconds than have passed since the drive began, no more metres than those seconds allow, no more speed than a truck has');
  check(d.pieces[0].route.join() === '20,0,0,-1,20,100,0,50,20,30000,0,-1' && d.pieces[0].events.length === 1 && JSON.stringify(d.pieces[0].events[0].data) === '{"zone":1,"lane":"A <b>","x":1,"z":3276}' && d.pieces[0].runs.length === 1 && d.pieces[0].runs[0].time === 62 && d.pieces[0].runs[0].roll === 180 && d.pieces[0].runs[0].pitch === 0, 'believed: only events a truck can have; a jump over the ground is no way that was driven');
  const bad = [null, [], {}, { page: 0 }, { page: 1.5 }, lie({ number: 'x' }), lie({ track: { kind: 'moon' } }), lie({ track: { kind: 'lab', id: '../x' } }), lie({ pieces: [{ n: 1, route: [1, 2, 3] }] }), lie({ pieces: [{ n: 1, route: [1, 2, 3, null] }] }), lie({ pieces: [{ route: [] }] })];
  check(bad.every((b) => readReport(b) === null) && await door('{"page":0}') === 400 && await door('nonsense') === 400 && await door(JSON.stringify(lie()), 'Not a key') === 400 && await door(JSON.stringify({ page: 1, x: 'x'.repeat(17000) })) === 413, 'a report that makes no sense, has no tab or is too large is refused');

  const lists = [lie({ track: { kind: 'shared', id: ['ABCDEFGHJK'], version: 1 } }), lie({ track: { kind: 'lab', id: ['surfaces'] } })], inside = readReport(lie({ pieces: [{ n: 1, events: [{ type: ['start'], ago: 1 }] }] }, { errors: [{ text: 'a', where: ['src/x.js:1'] }] }));
  check(lists.every((b) => readReport(b) === null) && inside.drive.pieces[0].events.length === 0 && inside.errors[0].where === '', 'a list with a text in it does not pass for the text');

  // Somebody makes up as much as fits, first in one drive, then in ever new ones.
  {
    const full = (n) => ({ n, route: Array(200).fill([20, 0, 0, 0]).flat(), events: Array(16).fill({ type: 'abs' }), runs: Array(8).fill({ outcome: 'failed' }) }), flood = (more) => lie({ age: 5, name: 'Flo', pieces: [1, 2, 3, 4].map((i) => full(more.n + i)), ...more }), rows = (id) => ['events', 'runs'].map((t) => kept.get(`SELECT count(*) AS n FROM ${t} WHERE drive = ?`, id).n);
    for (let i = 0; i < 20; i++) { now += 3000; await door(JSON.stringify(flood({ number: 50, n: 4 * i })), 'floodflood'); }
    const id = newest(), [events, runs] = rows(id), points = driveOf(id).points; check(events <= 40 + 0.2 * 130 && events >= 40 && runs === events && points <= 2 * 130 && points > 100, `on record: no more happens in a drive than there is time for (${events} events, ${runs} runs and ${points} points in two minutes)`);
    const { limits } = api, had = kept.get('SELECT count(*) AS n FROM events').n, codes = []; api.limits = new Limits({ visit: [1e6, 1], told: [600, 1200], note: [1e6, 1] }, () => now);
    for (let i = 0; i < 60; i++) { now += 1000; codes.push(await door(JSON.stringify(flood({ number: 1000 + i, n: 0 })), `flood${i}flood`)); } api.limits = limits;
    const more = kept.get('SELECT count(*) AS n FROM events').n - had; check(codes[0] === 200 && codes.at(-1) === 429 && more <= 630, `on record: one address gets only so much, in however many drives and tabs (${more} events, then ${codes.at(-1)})`);
  }
  // Who has no account cannot fill the record with cookies they made up.
  {
    const notes = [], own = new Api({ ...api, online: { endBarred() {} }, activity: { on: true, note: (what) => notes.push(what) }, limits: new Limits({ follow: [3, 600] }, () => now) }), r = [];
    for (let i = 0; i < 9; i++) r.push(await own.handle({ method: 'DELETE', headers: {} }, new URL('http://x/api/account'), { who: 'here', guest: `made up ${i}` })); check(notes.join() === 'unlink,unlink,unlink' && r.every((x) => x.cookies.some((c) => /^lr_guest=;/.test(c))), 'deleting an account that is not there clears the cookie, and writes to the record only so often');
  }

  now += HOUR; await door(JSON.stringify(lie({ age: 1e9 })), 'liarliarliar'); const id = newest(); let x = kept._drives("d.name = 'A B'")[0];
  check(x.seconds === 3660 && x.started === now - HOUR && x.metres === 3660 * 70 && x.kind === 'lab' && x.version === 0 && id !== undefined, 'on record: a page that says it has driven for weeks is believed for an hour at most');
  // Another tab with the same numbers writes a drive of its own.
  await door(JSON.stringify(lie({ name: 'Cy' })), 'anothertabskey'); check(kept._drives("d.name IN ('A B', 'Cy')").length === 2 && kept._drives("d.name = 'A B'")[0].seconds === x.seconds, 'on record: the number of a drive leads nobody into the drive of another tab');
  // Labs that the project does not have, a changed world, and a shared track that is not there.
  for (const [i, track] of [{ kind: 'lab', id: 'mine-alone', name: 'Mine' }, { kind: 'own', id: 'surfaces', name: 'Draft' }, { kind: 'world', version: 1, id: 'x' }, { kind: 'shared', id: 'ABCDEFGHJK', version: 1 }].entries()) await door(JSON.stringify(lie({ track, number: 100 + i, name: `T${i}` })), 'anothertabskey');
  const t = [0, 1, 2, 3].map((i) => kept._drives('d.name = ?', `T${i}`)[0]).map((y) => y && `${y.kind}:${y.track} ${y.version} ${y.trackName}`);
  check(t.join('|') === 'own: 0 Mine|own: 0 Draft|world: 1 Open world|', `on record: which track it was (${t.join('|')})`);

  // Erased, and told once more with all its sums; then a new drive in the same tab.
  x = kept._drives("d.name = 'Cy'")[0]; now += 1000; kept.erase(x.player); now += 1000; await door(JSON.stringify(lie({ name: 'Cy', age: 62 })), 'anothertabskey'); const back = kept._drives("d.name = 'Cy'").length; now += 5 * HOUR; await door(JSON.stringify(lie({ name: 'Cy', age: 62 + 5 * 3600 })), 'anothertabskey'); const later = kept._drives("d.name = 'Cy'").length;
  await door(JSON.stringify(lie({ name: 'Cy', age: 10, number: 900 })), 'anothertabskey'); check(back === 0 && later === 0 && kept._drives("d.name = 'Cy'").length === 1, 'on record: a drive that was erased does not come back with its next report; what is driven afterwards is new');
  const p = page({ post: () => 200 }); await p.drive(31); const was = p.report.drive.number; p.report.forget(); await p.drive(31); check(p.report.drive.number !== was && p.report.drive.tally.seconds < 32 && JSON.parse(p.sent.at(-1)).drive.age < 32, 'and the page begins a new one when its driver had everything erased');
  // The same error twice in one page is one, in two pages two.
  const n = () => kept.get("SELECT count(*) AS n FROM events WHERE type = 'page error'").n, had = n(), err = (pageNo) => JSON.stringify({ page: pageNo, errors: [{ text: 'Error: x', where: 'src/a.js:1' }] }); await door(err(1)); await door(err(1)); await door(err(2)); check(n() - had === 2, 'on record: an error that is told again is there once');
}

// What a page runs on.
{
  const kinds = { 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36': 'computer Chrome 143', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0': 'computer Edge 143', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1': 'phone Safari 18', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1': 'phone Chrome 131', 'Mozilla/5.0 (Linux; Android 14; SM-S901B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36': 'phone Samsung Internet 26', [AGENT]: 'computer Firefox 140', 'curl/8.1': 'computer Other', '': 'computer Other' };
  const got = Object.entries(kinds).filter(([ua, want]) => { const { device, browser } = deviceOf(ua); return `${device} ${browser}` !== want; });
  check(!got.length && deviceOf(undefined).browser === 'Other', `browsers: phone or computer, the family and its version, nothing else (${got.map(([ua]) => ua).join(' | ') || 'all right'})`);
}
kept.close();
