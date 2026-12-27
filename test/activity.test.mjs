// Checks the record of activity: what is written and what comes back, who is taken for whom, what is thrown away and what
// is erased, two servers on one file, and the thread that keeps it: killed, locked out, or without a file it can use. Then what the server measures of itself, and
// what it says went wrong.
// Run: node test/activity.test.mjs
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { ActivityStore } from '../server/activityStore.mjs';
import { Activity, fingerprint } from '../server/activity.mjs';
import { readConfig } from '../server/config.mjs';
import { Store } from '../server/store.mjs';
import { Meters, groupOf } from '../server/meters.mjs';
import { Errors, readError } from '../server/errors.mjs';
import { Limits } from '../server/limits.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const why = async (fn) => { try { await fn(); return ''; } catch (e) { return e.friendly ? e.message : `NOT FRIENDLY ${e.stack}`; } };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (fn, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) { const r = await fn(); if (r) return r; } return null; };
const MINUTE = 60e3, HOUR = 3600e3, DAY = 24 * HOUR, START = Date.UTC(2026, 5, 1, 12);
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'low-range-activity-'));

let now = START;
const open = (more = {}, name = 'server-a') => { const s = new ActivityStore(':memory:', { now: () => now, ...more }); if (name) s.begin({ id: name, slot: 'a', version: 'abc123' }); return s; };
/** Write notes, each at the present moment unless it says otherwise. All of them have to make sense. */
const put = (s, ...notes) => { const r = s.write(notes.map((n) => ({ at: now, ...n }))); if (r.bad) check(false, `a note was refused: ${r.why}`); return r; };
const visit = (id, more) => ({ do: 'visit', id, ...more }), drive = (id, who, more) => ({ do: 'drive', id, visit: who, name: who, car: 'stock', kit: '', kind: 'lab', track: 'steps', version: 1, trackName: 'Steps', ...more });

// The settings.
{
  const c = readConfig({}), set = readConfig({ ACTIVITY_DAYS: '0', ADMIN_TOKEN: 'x'.repeat(24), VERSION: 'abc' }), bad = await Promise.all([{ ACTIVITY_DAYS: '401' }, { ACTIVITY_DAYS: 'ever' }, { ADMIN_TOKEN: 'short' }, { ADMIN_TOKEN: 'long enough but it has spaces' }].map((env) => why(() => readConfig(env))));
  check(c.activityDays === 90 && c.adminToken === '' && c.version === '' && set.activityDays === 0 && set.adminToken.length === 24 && set.version === 'abc' && bad.every((t) => t && !t.startsWith('NOT')) && bad[2].includes('openssl rand -hex 24'), `settings: 90 days and no dashboard unless told otherwise; a weak token is refused (${bad[2]})`);
  const s = new Store(':memory:', () => 1234), { account, token } = s.guest('Ann'); s.forget(account.id); const next = s.guest('Bob').account;
  check(account.who === `${account.id}.1234` && account.made === 1234 && token && next.id === account.id, 'accounts: one is named by its number and the time it was made, since the number alone is given out again'); s.close();
  const f = fingerprint('tab', 'annsbrowser1');
  check(/^[\w-]{22}$/.test(f) && f === fingerprint('tab', 'annsbrowser1') && f !== fingerprint('guest', 'annsbrowser1') && !f.includes('anns'), 'fingerprints: always the same for a key, another for each use, and nothing of the key in them');
}

// A game from its beginning to its end.
{
  const s = open();
  put(s, { do: 'game', id: 'g1', code: 'ABCDEF', kind: 'lab', track: 'steps', version: 2, name: 'Steps', places: 4, contact: true, listed: false, mods: ['horn'], visit: 'ann' },
    visit('ann', { device: 'desktop', browser: 'Chrome 140', fps: 60, loaded: 900 }), drive('d1', 'ann', { game: 'g1', kind: '', track: '', version: 0, trackName: '' }), drive('d2', 'bob', { game: 'g1' }), { do: 'size', game: 'g1', drivers: 2 });
  now += 5000;
  const live = s.ask('now');
  put(s, visit('ann', { fps: 55, device: '', browser: undefined, delay: 40 }), { do: 'size', game: 'g1', drivers: 1 },
    { do: 'tally', drive: 'd1', totals: { seconds: 5, moving: 4, metres: 20.5, top: 18, recoveries: 1, over: 0, edges: 0, starts: 1 }, route: [0, 10, 20, 100, 20, 30, 40, 180], events: [{ type: 'recovery', at: now - 1000, data: { x: 3, z: 4.5 } }] },
    { do: 'tally', drive: 'd1', totals: { seconds: 3, metres: 30 }, route: [20, 50, 60, 170] }, { do: 'run', drive: 'd1', zone: 1, lane: 'Low steps', outcome: 'cleared', time: 12.5, recoveries: 0, roll: 9, pitch: 20, best: true },
    { do: 'event', type: 'page error', visit: 'ann', drive: 'd1', data: { text: 'It broke' } });
  now += 5000; put(s, { do: 'driveover', drive: 'd1', why: 'left' }); now += 1000; put(s, { do: 'gameover', game: 'g1', why: 'empty' });
  const { game, drives, runs, events } = s.ask('game', { id: 'g1' }), [d1, d2] = drives, p = s.ask('player', { id: 'v:ann' }), [r] = s.ask('routes', { game: 'g1' });
  check(live.games.length === 1 && live.games[0].drivers.length === 2 && live.servers[0].slot === 'a' && s.ask('now').games.length === 0 && game.most === 2 && game.why === 'empty' && game.ended === now && game.mods[0] === 'horn' && game.contact && !game.listed && game.player === 'v:ann' && game.drives === 2, 'game: it is there while it goes on, with its drivers, and afterwards with how it ended');
  check(d1.seconds === 5 && d1.metres === 30 && d1.top === 18 && d1.recoveries === 1 && d1.why === 'left' && d2.why === 'empty' && d1.version === 2 && d1.trackName === 'Steps' && runs[0].lane === 'Low steps' && runs[0].best && runs[0].player === 'v:ann' && events.map((e) => e.type).join() === 'recovery,page error', 'drive: totals never go down, the track is that of the game, and runs and events come with it');
  check(r.points.join() === '0,10,20,100,20,30,40,180,20,50,60,170' && r.marks.length === 1 && r.marks[0].x === 3 && r.marks[0].z === 4.5, 'route: its pieces make one line, with the recovery marked on it');
  check(p.visits[0].fps === 55 && p.visits[0].device === 'desktop' && p.visits[0].delay === 40 && p.totals.drives === 1 && p.name === 'ann', 'visit: what a later note does not say leaves what was known');
  // Long routes: in pieces, whole again, and thinned out when there are many.
  put(s, drive('long', 'ann')); for (let i = 0; i < 90; i++) put(s, { do: 'tally', drive: 'long', route: Array.from({ length: 28 }, (_, k) => (k % 4 ? i * 7 + (k >> 2) : 20)) });
  const [l] = s.ask('routes', { drive: 'long' }); put(s, { do: 'tally', drive: 'long', route: [99999, 1e9, -1e9, 5] });
  check(l.points.length === 90 * 28 && l.points.every((x, i) => x === (i % 4 ? i >> 2 : 20)) && s.ask('routes', { drive: 'long' })[0].points.slice(-4).join() === '32767,32767,-32768,5' && s.ask('facts').rows.routes === 4, 'route: a long one is kept in pieces and comes back whole; what is off the map stays at its edge');
  s.close();
}

// Routes that are too long for one answer are thinned out, and where a truck was put its line still begins there. Here x says the how-manieth
// line a point belongs to, so a line drawn to where nobody drove would join two of them.
{
  const s = open(), N = 30000; put(s, visit('ann'));
  const make = (id, every) => { put(s, drive(id, 'ann', { track: id })); for (let from = 0; from < N; from += 10000) put(s, { do: 'tally', drive: id, route: Array.from({ length: 40000 }, (_, k) => { const i = from + (k >> 2), line = Math.floor(i / every); return [20, line, i % 30000, i % every ? 100 : -1][k % 4]; }) }); };
  const seen = (track) => { for (let i = 1; i < 3; i++) make(track + i, track === 'few' ? 101 : 2); s.db.exec(`UPDATE drives SET track = '${track}' WHERE track LIKE '${track}_'`); return s.ask('routes', { kind: 'lab', id: track }); };
  make('few', 101); make('all', 2);
  for (const [track, every] of [['few', 101], ['all', 2]]) {
    const list = seen(track), fours = list.map((r) => Array.from({ length: r.points.length / 4 }, (_, i) => r.points.slice(4 * i, 4 * i + 4)));
    const wrong = fours.flatMap((l) => l.filter((q, i) => (i ? q[3] >= 0 && q[1] !== l[i - 1][1] : q[3] >= 0))).length, puts = fours.map((l) => l.filter((q) => q[3] < 0).length), time = fours.map((l) => l.reduce((n, q) => n + q[0], 0));
    check(list.length === 3 && fours.every((l) => l.length > 5000 && l.length <= 20002) && !wrong && time.every((t) => t === 20 * N) && (track === 'all' || puts.every((n) => n === Math.ceil(N / every))), `route: thinned out, no line goes to where a truck was put${track === 'all' ? ', however often that was' : ', and every such point is there'} (${fours[0].length} of ${N} points)`);
  }
  s.close();
}

// Where it stood: before a long gap, or at the end. Not where it was put.
{
  const s = open(); put(s, visit('ann'), drive('d', 'ann'), { do: 'tally', drive: 'd', totals: { seconds: 6646 }, route: [0, 0, 0, -1, 320, 10, 10, 30, 20, 50, 50, 40, 420, 60, 50, 10, 60, 0, 0, -1, 20, 100, 0, 50, 32767, 100, 0, 0, 32767, 100, 0, 0, 86, 110, 0, 20] });
  check(JSON.stringify(s.ask('routes', { drive: 'd' })[0].stood) === '[[10,0,6560],[5,5,40]]', `stood: how long and where, longest first; neither where it was put nor for less than five seconds (${JSON.stringify(s.ask('routes', { drive: 'd' })[0].stood)})`);
  put(s, drive('e', 'ann', { version: 0 }), { do: 'tally', drive: 'e', totals: { seconds: 34 }, route: [0, 0, 0, -1, 40, 70, 80, 9] });
  check(JSON.stringify(s.ask('routes', { drive: 'e' })[0].stood) === '[[7,8,30]]', 'stood: also at the end, by the seconds of the drive');
  check(s.ask('routes', { kind: 'lab', id: 'steps', version: 0 }).map((r) => r.drive).join() === 'e' && s.ask('track', { kind: 'lab', id: 'steps', version: '0' }).totals.drives === 1 && s.ask('track', { kind: 'lab', id: 'steps' }).totals.drives === 2, 'version: 0 is one too, and without it all of them are meant');
  s.close();
}

// Bad notes, batches that come twice, and names that are not names.
{
  const s = open(), loop = {}; loop.loop = loop;
  const r = s.write([visit('a'), null, { do: 'nonsense' }, { do: 'constructor' }, { do: 'drive', id: 'x' }, { do: 'event', type: 'x', data: loop }, { do: 'tally', drive: 'none' }, drive('d', 'a'), { do: 'tally', drive: 'd', totals: { seconds: 7 }, route: [1, 2, 'x', 4] }, { do: 'tally', drive: 'd', totals: { seconds: NaN, metres: 5 }, route: [1, 2, 3, 4] }, { do: 'event', type: 'big', visit: 'a', data: { a: Array(5000).fill('long') } }], 1);
  const d = s.ask('player', { id: 'v:a' });
  check(r.bad === 6 && r.why && d.drives[0].seconds === 0 && d.drives[0].metres === 5 && d.drives[0].points === 1 && d.events[0].data.tooLong, `writing: a note that makes no sense is left out whole, and the others are written (${r.why})`);
  const batch = [{ do: 'tally', drive: 'd', route: [1, 2, 3, 4], at: now }, { do: 'event', type: 'horn', drive: 'd', at: now }]; s.write(batch, 2); s.write(batch, 2); s.write(batch, 1);
  check(s.ask('routes', { drive: 'd' })[0].points.length === 8 && s.ask('events', { type: 'horn' }).rows.length === 1, 'writing: a batch that is sent again is not written again');
  const asked = await Promise.all([['x'], ['constructor'], ['games', { from: 'soon' }], ['games', { from: 5, to: 5 }], ['games', { track: 'steps' }], ['events', { before: 'x' }], ['routes', {}]].map(([q, p]) => why(() => s.ask(q, p))));
  check(asked.every((t) => t && !t.startsWith('NOT')) && s.ask('game', { id: 'x' }) === null && s.ask('player', { id: 'g:' }) === null && s.ask('player', {}) === null && s.ask('track', { kind: 'lab', id: "'" }) === null, `asking: what makes no sense is refused with a word on what to do (${asked[4]})`);
  s.close();
}

// Lists come a page at a time, also when much happened in the same moment.
{
  const s = open();
  put(s, visit('a'), visit('robot', { robot: true })); for (let i = 0; i < 25; i++) { if (i % 7 === 0) now += 1000; put(s, { do: 'game', id: `g${i}`, kind: 'world', visit: 'a' }, visit(`p${i}`), { do: 'event', type: i % 2 ? 'odd' : 'even', visit: 'a' }); }
  const walk = (q, next, p = {}) => { const got = []; for (let r = s.ask(q, { limit: 4, ...p }), n = 0; n < 20; n++) { got.push(...r.rows.map((x) => x.id ?? x.player)); if (!r.more) break; r = s.ask(q, { limit: '4', ...p, [next]: r.next }); } return got; };
  const all = [walk('games', 'before'), walk('events', 'before'), walk('players', 'before'), walk('events', 'before', { type: 'odd' }), walk('events', 'before', { player: 'v:a', type: 'even,odd' })];
  check(all.map((l) => l.length).join() === '25,25,26,12,25' && all.every((l) => new Set(l).size === l.length), 'lists: every row comes once, page after page');
  s.close();
}

// Who is who.
{
  const s = open(), of = (id) => s.get('SELECT player FROM visits WHERE id = ?', id).player;
  put(s, visit('v1', { guest: 'G' }), visit('v2', { guest: 'G' }), visit('v3'));
  const before = of('v1'); put(s, visit('v2', { account: '1.5' }));
  const joined = [of('v1'), of('v2'), of('v3')].join(); put(s, visit('v4', { guest: 'G' }));
  check(before === 'g:G' && joined === 'a:1.5,a:1.5,v:v3' && of('v4') === 'a:1.5' && s.ask('player', { id: 'v:v1' }).player === 'a:1.5' && s.ask('player', { id: 'g:G' }).totals.visits === 3, 'players: a guest who signs in is the same player, in earlier visits and in later ones');
  put(s, { do: 'event', type: 'track saved', account: '1.5' }, { do: 'event', type: 'track shared', account: '1.5' }, { do: 'event', type: 'signed in', guest: 'G' }, { do: 'moved', from: '1.5', to: '9.9' }, visit('v5', { account: '1.5' }));
  const nine = s.ask('player', { id: 'a:9.9' });
  check(of('v1') === 'a:9.9' && of('v5') === 'a:9.9' && nine.events.length === 3 && nine.totals.visits === 4 && s.ask('player', { id: 'a:1.5' }).player === 'a:9.9' && s.ask('events', { player: 'a:1.5' }).rows.length === 3, 'players: what a guest account did goes to the account it signed in to, also when a note of it comes late, and by its old name it is still found');
  put(s, { do: 'unlink', guest: 'G' }, visit('v6', { guest: 'G' }));
  check(of('v1') === 'v:v1' && of('v2') === 'a:9.9' && of('v4') === 'v:v4' && of('v6') === 'v:v6' && s.get("SELECT count(*) AS n FROM visits WHERE guest <> ''").n === 0, 'players: with the consent taken back, visits that were known by the cookie alone stand for themselves again');
  s.close();
}

// Two people in one tab, and a cookie that two accounts share.
{
  now = START; const s = open(), at = (type) => s.ask('events', { type }).rows[0].player;
  put(s, visit('tab', { account: '1.1', name: 'Ann', device: 'phone' }), { do: 'game', id: 'g', kind: 'world', visit: 'tab' }, drive('d1', 'tab', { name: 'Ann' }), { do: 'event', type: 'horn', visit: 'tab', data: { said: 'ann' } }); now += 1000;
  put(s, visit('tab', { account: '2.2', name: 'Bob' }), drive('d2', 'tab', { name: 'Bob' }), { do: 'tally', drive: 'd1', events: [{ type: 'late' }] });
  const ann = s.ask('player', { id: 'a:1.1' }), bob = s.ask('player', { id: 'a:2.2' }), late = at('late'), r = s.erase('a:1.1'), left = s.ask('player', { id: 'a:2.2' });
  check(ann.drives.length === 1 && ann.name === 'Ann' && bob.drives.length === 1 && bob.drives[0].id === 'd2' && bob.first === now && bob.visits[0].device === 'phone' && late === 'a:1.1' && r.drives === 1 && left.drives.length === 1 && !s.list('SELECT name FROM visits UNION SELECT name FROM drives').some((x) => x.name === 'Ann') && s.ask('events').rows.length === 0, 'players: when somebody else signs in in the same tab, each keeps their own, and one can be erased without the other');
  for (const account of ['3.3', '4.4']) { now += 1000; put(s, { do: 'event', type: 'saved', account, guest: 'G' }); } now += 1000; put(s, { do: 'event', type: 'cookie', guest: 'G' });
  const shared = at('cookie'); put(s, { do: 'unlink', guest: 'G' }, { do: 'event', type: 'unlinked', guest: 'G' });
  check(shared === 'a:4.4' && at('cookie').startsWith('v:') && at('saved') === 'a:4.4' && s.ask('events', { type: 'unlinked' }).rows.length === 0, 'players: what is known by the cookie alone goes to the account last used with it, and is let go of with the consent');
  s.close();
}

// Robots are left out of everything, unless asked for.
{
  const s = open();
  put(s, { do: 'game', id: 'g', kind: 'lab', track: 'steps' }, visit('r', { robot: true }), drive('dr', 'r', { game: 'g' }), { do: 'run', drive: 'dr', outcome: 'cleared', time: 3 }, { do: 'event', type: 'horn', drive: 'dr' });
  const none = s.ask('games').rows.length + s.ask('players').rows.length + s.ask('tracks').rows.length + s.ask('events').rows.length + s.ask('now').games.length + s.ask('overview').totals.runs, some = s.ask('games', { robots: '1' }).rows.length + s.ask('players', { robots: true }).rows.length + s.ask('tracks', { robots: true }).rows[0].cleared + s.ask('events', { robots: true }).rows.length;
  put(s, visit('p'), drive('dp', 'p', { game: 'g' })); const mixed = s.ask('games').rows.length; put(s, visit('p', { robot: true }));
  check(none === 0 && some === 4 && mixed === 1 && s.ask('games').rows.length === 0, 'robots: they and the games they have to themselves show only when asked for');
  put(s, { do: 'game', id: 'made', kind: 'lab', visit: 'r' }, { do: 'game', id: 'both', kind: 'lab', track: 'mud' }, visit('q', { account: '5.5' }), visit('r2', { account: '5.5', robot: true }), drive('dq', 'q', { game: 'both', track: 'mud' }), drive('dr2', 'r2', { game: 'both', track: 'mud', version: 9, trackName: 'Robots' }), { do: 'tally', drive: 'dq', totals: { seconds: 10 } }, { do: 'tally', drive: 'dr2', totals: { seconds: 1000 } });
  const [g] = s.ask('games').rows, [l] = s.ask('now').games, [p] = s.ask('players', { q: '5.5' }).rows, t = s.ask('track', { kind: 'lab', id: 'mud' }), all = s.ask('games', { robots: true }).rows;
  check(s.ask('games').rows.length === 1 && g.drives === 1 && g.seconds === 10 && l.drives === l.drivers.length && p.visits === 1 && p.drives === 1 && p.seconds === 10 && t.version === 1 && t.name === 'Steps' && t.versions.length === 1 && all.length === 3 && all.find((x) => x.id === 'both').seconds === 1010, 'robots: nor do they count in the figures of a game, a player or a track they share with people');
  s.close();
}

// Tracks, days, pages.
{
  now = START; const s = open();
  put(s, visit('old', { guest: 'O' })); now += 3 * DAY;
  put(s, visit('old2', { guest: 'O', device: 'phone', browser: 'Safari 26', fps: 30, loaded: 3000 }), visit('new', { device: 'phone', browser: 'Safari 26', fps: 50 }), drive('d1', 'old2', { page: 1 }), drive('d2', 'new', { page: 1, version: 2 }), { do: 'tally', drive: 'd1', totals: { seconds: 60, metres: 100 } });
  for (const [t, o] of [[10, 'cleared'], [30, 'cleared'], [20, 'cleared'], [40, 'cleared'], [5, 'stopped']]) put(s, { do: 'run', drive: 'd1', zone: 2, lane: 'High', outcome: o, time: t, recoveries: 1 });
  put(s, { do: 'event', type: 'page error', visit: 'new', data: { text: 'A' } }, { do: 'event', type: 'page error', visit: 'old2', data: { text: 'A' } }, { do: 'event', type: 'page error', visit: 'new', data: { text: 'B' } }); now += HOUR;
  const { rows: [t] } = s.ask('tracks'), one = s.ask('track', { kind: 'lab', id: 'steps' }), [lane] = one.lanes, o = s.ask('overview', { from: now - 7 * DAY }), h = s.ask('overview', { from: now - DAY }), g = s.ask('pages');
  check(t.key === 'lab:steps' && t.drives === 2 && t.drivers === 2 && t.alone === 2 && t.runs === 5 && t.cleared === 4 && lane.attempts === 5 && lane.cleared === 4 && lane.best === 10 && lane.median === 25 && lane.recoveries === 5 && one.versions.length === 2 && s.ask('track', { kind: 'lab', id: 'steps', version: 2 }).lanes.length === 0, 'tracks: drives, drivers and runs, and for each lane the share cleared, the best and the middle time');
  check(o.step === DAY && o.totals.players === 2 && o.totals.drives === 2 && o.totals.seconds === 60 && h.step === HOUR && h.series.length >= 24 && h.totals.fresh === 1 && h.totals.returning === 1 && h.series.reduce((n, b) => n + b.drives, 0) === 2, 'overview: totals and a row for every day, or hour, with new players and those who came back');
  check(g.rows.length === 1 && g.rows[0].visits === 2 && g.rows[0].fps.low === 30 && g.rows[0].fps.high === 50 && g.rows[0].loaded.n === 1 && g.rows[0].delay === null && g.errors[0].text === 'A' && g.errors[0].count === 2 && g.errors[0].players === 2, 'pages: how fast they are by device and browser, and their errors by what they say');
  s.close();
}

// Figures over a time that begins in the middle of things.
{
  now = START; const s = open(), sum = (o, k) => o.series.reduce((n, b) => n + b[k], 0);
  put(s, visit('new')); now += 58 * MINUTE; put(s, drive('d', 'new', { track: 'mud' })); now += 5 * MINUTE; put(s, drive('d2', 'new', { track: 'mud' }));
  const o = s.ask('overview', { from: START - 5 * HOUR }); check(o.totals.fresh === 1 && sum(o, 'fresh') === 1 && sum(o, 'returning') === 1 && o.series.find((b) => b.fresh).drives === 1, 'overview: a new player is new once, in the hour of the first drive');
  now += 2 * HOUR; put(s, { do: 'run', drive: 'd', zone: 1, outcome: 'cleared', time: 5 }); now += 1000; const { rows } = s.ask('tracks', { from: now - HOUR }), long = s.ask('overview', { from: 0 });
  check(rows.length === 1 && rows[0].key === 'lab:mud' && rows[0].cleared === 1 && rows[0].drives === 0 && rows[0].seconds === 0 && rows[0].name === 'Steps' && long.series.every((b) => b.at % DAY === 0) && long.totals.drives === 2, 'tracks: one with runs in that time is there, though the drive began before it; and days begin at midnight however far back they go');
  // Only what was asked for counts, also in the hour or day that it begins in the middle of; and days begin when they do for whoever looks.
  now += 6 * DAY; for (const [i, m] of [-70, -50, -10].entries()) s.write([{ ...drive(`e${i}`, 'new'), at: now + m * MINUTE }, { ...visit(`o${i}`), at: now - 80 * MINUTE }]);
  const hour = s.ask('overview', { from: now - HOUR, to: now }), wide = (zone) => s.ask('overview', { from: now - 300 * DAY, zone }), dates = (zone) => { const f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }), { series } = wide(zone); return { n: series.length, whole: series.every((b, i) => f.format(b.at - 1).slice(0, 10) < f.format(b.at).slice(0, 10) && (!i || f.format(series[i - 1].at).slice(0, 10) === f.format(b.at - 1).slice(0, 10))), drives: sum({ series }, 'drives') }; };
  const zones = ['UTC', 'Europe/Warsaw', 'Asia/Kolkata', 'America/Los_Angeles', 'Australia/Sydney', 'Africa/Cairo', 'America/Santiago'].map((z) => [z, dates(z)]);
  check(hour.totals.drives === 2 && sum(hour, 'drives') === 2 && hour.from === now - HOUR && hour.series[0].at <= hour.from && hour.series[0].at % HOUR === 0 && hour.totals.returning === 1, `overview: an hour is an hour, and not from the full one before it (${hour.totals.drives} drives)`);
  check(zones.every(([, z]) => z.whole && z.drives === 5 && z.n >= 301) && s.ask('overview', { from: now - HOUR, zone: 'Asia/Kolkata' }).series[0].at % HOUR === HOUR / 2 && /time zone/.test(await why(() => wide('Mars/Base'))), `overview: days begin at midnight where the operator is, also where the clocks change (${zones.filter(([, z]) => !z.whole || z.drives !== 5).map(([z]) => z).join(', ') || `${zones.length} time zones`})`);
  put(s, ...[10, 20, 30, 60].map((fps, i) => visit(`f${i}`, { device: 'phone', fps }))); const { fps } = s.ask('pages').all; check(fps.low === 10 && fps.mid === 25 && fps.high === 60, 'pages: the middle of an even number of values lies between two');
  const no = await Promise.all([['events', { player: {} }], ['games', { player: [] }], ['events', { player: ' ' }], ['events', { type: ',' }], ['events', { type: {} }]].map(([q, p]) => why(() => s.ask(q, p)))); check(no.every((t) => t && !t.startsWith('NOT')), `asking: a filter that says nothing is refused, instead of showing everybody (${no[0]})`);
  for (let i = 0; i < 30; i++) put(s, { do: 'event', type: ['a', 'b', 'error', 'page error'][i % 4], visit: i % 3 ? 'new' : 'f1', at: now - 30 + i });
  const ids = (p) => s.ask('events', p).rows.map((e) => e.id).join(), want = (fn) => s.list("SELECT id, type, visit FROM events ORDER BY at DESC, id DESC").filter(fn).map((e) => e.id).join();
  check(ids({ type: 'a, b,a' }) === want((e) => 'ab'.includes(e.type)) && ids({ type: 'a,b', player: 'v:f1' }) === want((e) => 'ab'.includes(e.type) && e.visit === 'f1') && s.ask('now').errors.map((e) => e.id).join() === want((e) => e.type.endsWith('error')), 'events: several types at once, newest first, of all or of one player');
  s.close();
}

// A list by who was seen last, while people go on being seen.
{
  const s = open(); for (let i = 0; i < 10; i++) { put(s, visit(`p${i}`)); now += 1000; }
  const opened = now, one = s.ask('players', { to: opened, limit: 4 }); put(s, visit('p9'), visit('p3'), visit('p0')); now += 1000;
  const ids = (r) => r.rows.map((x) => x.player.slice(2)).join(), two = s.ask('players', { to: opened, since: opened, limit: 4, before: one.next }), all = new Set([one, two].flatMap((r) => r.rows.map((x) => x.player)));
  check(ids(one) === 'p9,p8,p7,p6' && ids(two) === 'p5,p4,p2,p1,p9,p3,p0' && !two.more && all.size === 10, `players: whoever is seen again while the list is read is not lost from it (${ids(two)})`);
  s.close();
}

// Two servers at once, one that crashed, and what robots do to a game's figures.
{
  now = START; const s = open({}, 'one'), sample = (at, n) => ({ do: 'sample', at, data: { g: { drivers: [n, n] }, c: {} } });
  const other = (store, id, slot) => { const had = [store.id, store.server]; store.begin({ id, slot, version: 'x' }); return () => { [store.id, store.server] = had; }; };
  s.write([sample(START - 5 * DAY, 0)]); for (let m = 0; m < 60; m++) s.write([sample(START + m * MINUTE, m === 2 ? 8 : m === 30 ? 5 : 0)]);
  const back = other(s, 'two', 'b'); for (let m = 0; m < 60; m++) s.write([sample(START + m * MINUTE, m === 50 ? 8 : m === 30 ? 4 : 0)]); back();
  now += 61 * MINUTE; s.beat(); s.tidy(); const m = s.ask('metrics', { from: START - 5 * DAY }), t = m.together.find((x) => x.at === START); check(m.step === HOUR && t.g.drivers === 9, `measurements: the most two servers had together is what they had at one time, not the most of each added up (${t.g.drivers})`);
  s.close();
}
{
  now = START; const s = open({}, 'old'); put(s, visit('ann'), { do: 'game', id: 'g', code: 'AB', kind: 'lab', track: 'steps', visit: 'ann' }, drive('d', 'ann', { game: 'g' }), visit('robot', { robot: true }), drive('r', 'robot', { game: 'g' }), { do: 'size', game: 'g', drivers: 2 });
  const [g] = s.ask('games').rows; check(g.maker === 'ann' && g.mixed && g.drives === 1 && g.most === 2 && !s.ask('games', { robots: true }).rows[0].robot, 'games: who made it by name, and whether robots were among the most there were at once');
  s.begin({ id: 'beside', slot: 'b', version: '1' }); now += 25e3; s.tidy(); const both = s.ask('now').servers.length; s.begin({ id: 'new', slot: 'a', version: '1' }); s.tidy(); const n = s.ask('now'), [lost] = s.ask('games').rows;
  check(both === 2 && n.servers.map((x) => x.id).join() === 'beside,new' && n.games.length === 0 && lost.why === 'server lost' && lost.ended === START, 'lost: a server is given up as soon as another one begins in its slot; the one in the other slot is not');
  for (let i = 0; i < 230; i++) put(s, { ...drive(`x${i}`, 'ann', { game: 'g2', name: `n${i}` }), at: now + i }, { do: 'tally', drive: `x${i}`, route: Array.from({ length: i ? 40 : 4 * 9000 }, (_, k) => (k % 4 ? 0 : 20)).slice(0, 36000) });
  now += 1000; const w = s.ask('routes', { game: 'g2', limit: 200 }), long = s.ask('routes', { kind: 'lab', id: 'steps', limit: 200 }); check(w.length === 200 && w[0].name === 'n30' && w[0].trackName === 'Steps' && w.at(-1).name === 'n229' && w.every((r) => !r.rough && r.points.length === 40), `routes: of a game with very many drives the latest, in the order they began (${w[0].name} to ${w.at(-1).name})`);
  put(s, ...Array.from({ length: 20 }, (_, i) => [drive(`y${i}`, 'ann', { track: 'far' }), { do: 'tally', drive: `y${i}`, route: Array.from({ length: i < 15 ? 40 : 4 * 9000 }, (_, k) => (k % 4 ? 0 : 20)) }, { do: 'tally', drive: `y${i}`, route: i < 15 ? [] : Array.from({ length: 4 * 9000 }, (_, k) => (k % 4 ? 0 : 20)) }]).flat());
  const far = s.ask('routes', { kind: 'lab', id: 'far' }); check(long.length === 200 && far.length === 20 && far.filter((r) => r.rough).length === 5 && far.filter((r) => r.rough).every((r) => r.points.length / 4 >= 9000) && far.reduce((n, r) => n + r.points.length / 4, 0) <= 60100, `routes: short ones leave their room to the long ones, and one that is drawn more roughly says so (${far.map((r) => r.points.length / 4).join()})`);
  s.close();
}

// Measurements: minutes, summed up to hours once, and once only.
{
  now = START; const s = open({}, 'one');
  for (let i = 0; i < 180; i++) { put(s, { do: 'sample', data: { g: { cpu: [i % 60, i % 60 + 1], odd: 'x' }, c: { requests: 2 } } }); now += MINUTE; }
  now += 1000; s.tidy(); const hours = () => JSON.stringify(s.list('SELECT at, server, n, data FROM samples WHERE step = 3600000 ORDER BY at')), was = hours(); s.tidy();
  const young = s.ask('metrics', { from: now - 300 * DAY }); s.write([{ do: 'sample', at: START - 5 * DAY, data: { g: {}, c: {} } }]);   // hours are for a record that goes back further
  const day = s.ask('metrics', { from: START, to: START + 3 * HOUR }), week = s.ask('metrics', { from: now - 6 * DAY }); s.run('DELETE FROM samples WHERE at < ?', START); const first = JSON.parse(s.get('SELECT data FROM samples WHERE step = 3600000 ORDER BY at').data);
  check(hours() === was && s.get('SELECT count(*) AS n FROM samples WHERE step = 3600000').n === 3 && first.g.cpu.join() === '29.5,60' && first.c.requests === 120 && !first.g.odd, 'measurements: an hour is the average, the highest and the sum of its minutes, however often it is tidied up');
  check(young.step === MINUTE && young.rows.length === 180, 'measurements: a young record is shown as finely as there is time in it, however long a time is asked for');
  s.write([{ do: 'sample', at: START + 30 * MINUTE + 5, data: { g: { cpu: [30, 90] }, c: { requests: 1 } } }]);
  check(day.step === MINUTE && day.rows.length === 180 && day.servers[0].version === 'abc123' && week.step === HOUR && week.rows.length === 3 && s.get('SELECT count(*) AS n FROM samples WHERE step = 60000').n === 180, 'measurements: minutes for a short time, hours for a long one; two in a minute make one');
  put(s, { do: 'sample', data: { g: {}, c: { requests: 7 } } }); const last = s.ask('metrics', { from: now - 6 * DAY }).rows.at(-1); now += 31 * DAY; s.tidy(); s.tidy();
  check(last.c.requests === 7 && last.minutes === 1 && s.get('SELECT count(*) AS n FROM samples WHERE step = 60000').n === 0 && s.ask('metrics', { from: START, to: START + DAY }).rows.length === 4, 'measurements: the hour that still runs is there too, and after 30 days only the hours are left');
  now += 400 * DAY; s.tidy(); check(s.ask('facts').rows.samples === 0, 'measurements: after 400 days those go as well'); s.close();
  now = START; const m = open(); m.write([{ do: 'sample', at: START - 60 * DAY, data: { g: {}, c: {} } }]); for (let i = 0; i < 240; i++) { put(m, { do: 'sample', data: { g: { cpu: [1, 1], ...(i === 0 ? { wait: [100, 100] } : i < 60 ? {} : { wait: [1, 1] }) } } }); now += MINUTE; } now += 1000; m.tidy();
  const three = m.ask('metrics', { from: START - 60 * DAY, to: now }).rows.find((r) => r.g.cpu); check(three.minutes === 180 && three.g.wait.join() === '1.8182,100' && three.g.cpu.join() === '1,1', 'measurements: what was measured in one minute of an hour counts for one minute, not for the hour'); m.close();
}

// What is too old goes, and what is too much.
{
  now = START; const s = open({ days: 10 });
  const day = (i) => put(s, { do: 'game', id: `g${i}`, kind: 'lab', track: 'steps', visit: `v${i}` }, drive(`d${i}`, `v${i}`, { game: `g${i}` }), { do: 'tally', drive: `d${i}`, route: Array(400).fill(5), events: Array.from({ length: 20 }, () => ({ type: 'horn', data: { said: 'x'.repeat(500) } })) }, { do: 'run', drive: `d${i}` }, { do: 'gameover', game: `g${i}`, why: 'empty' });
  for (let i = 0; i < 20; i++) { day(i); now += DAY; } s.tidy();
  const { rows, oldest } = s.ask('facts');
  check(rows.games === 10 && rows.drives === 10 && rows.visits === 10 && rows.runs === 10 && rows.events === 200 && rows.routes === 10 && oldest >= now - 10 * DAY, 'too old: games, drives, visits, routes and events go together after the days they are kept');
  s.days = 400; for (let i = 20; i < 220; i++) { day(i); now += HOUR; } const big = s.size; s.most = Math.round(big / 2); s.tidy(); const left = s.ask('facts');
  check(s.size <= s.most && s.size > s.most / 2 && left.rows.drives < 210 && left.rows.events === left.rows.drives * 20 && s.ask('games').rows[0].id === 'g219' && !s.ask('game', { id: 'g10' }), `too much: the oldest goes until the file is small enough (${(big / 1e6).toFixed(1)} to ${(s.size / 1e6).toFixed(1)} MB), the newest stays`);
  s.most = 1; s.tidy(); check(s.ask('game', { id: 'g219' }), 'too much: the last hour is never taken away'); s.close();
  now = START; const m = open({ most: 1.5e6 }); m.write(Array.from({ length: 3000 }, (_, i) => ({ do: 'sample', at: now - (i + 1) * MINUTE, data: { g: Object.fromEntries(Array.from({ length: 40 }, (_, k) => [`metric${k}`, [1.234, k]])) } })));
  m.write(Array.from({ length: 50 }, (_, i) => drive(`d${i}`, 'v', { at: now - 3 * HOUR }))); const was = m.size; m.tidy(); const f = m.ask('facts').rows, hours = m.get('SELECT count(*) AS n FROM samples WHERE step = 3600000').n; m.close();
  const v = open({ most: 4e5 }); for (let i = 0; i < 8000; i++) v.write([visit(`visit${i}`, { at: now - 5 * DAY + i * MINUTE, device: 'desktop', browser: 'Chrome 140' })]); v.tidy();
  check(was > 1.5e6 && f.drives === 50 && f.samples < 2000 && hours === 50 && v.size <= 4e5 && v.ask('facts').rows.visits > 500, 'too much: old minutes and old visits go too, not only drives'); v.close();
}

// Two servers on one file: one is lost and comes back, the other has the file for a while.
{
  now = START; const file = path.join(dir, 'two.db'), a = new ActivityStore(file, { now: () => now }), b = new ActivityStore(file, { now: () => now });
  a.begin({ id: 'a1', slot: 'a' }); b.begin({ id: 'b1', slot: 'b' });
  put(a, { do: 'game', id: 'ga', kind: 'world' }, drive('da', 'v1', { game: 'ga' }), drive('over', 'v1', { game: 'ga' }), { do: 'driveover', drive: 'over', why: 'left' }); put(b, { do: 'game', id: 'gb', kind: 'world' }, drive('solo', 'v2', { page: 1 }));
  const both = b.ask('now'); now += 4 * MINUTE; put(b, { do: 'tally', drive: 'solo' }); b.tidy();
  const lost = b.ask('game', { id: 'ga' }), alone = b.ask('now'); put(a, { do: 'tally', drive: 'da', totals: { seconds: 9 } }); const back = b.ask('game', { id: 'ga' });
  check(both.games.length === 2 && both.solo.length === 1 && lost.game.why === 'server lost' && lost.game.ended === START && lost.drives.find((d) => d.id === 'da').why === 'server lost' && alone.servers.length === 1 && alone.games.length === 1, 'two servers: both are seen, and the games of one that stopped without a word are closed');
  check(back.game.ended === null && back.drives.find((d) => d.id === 'da').ended === null && back.drives.find((d) => d.id === 'over').why === 'left' && b.ask('now').games.length === 2, 'two servers: one that was only held up gets its games back');
  now += 11 * MINUTE; b.beat(); b.tidy(); const gone = b.ask('player', { id: 'v:v2' }).drives[0]; put(b, { do: 'tally', drive: 'solo' }); const again = b.ask('player', { id: 'v:v2' }).drives[0];
  check(gone.why === 'page gone' && gone.ended === START + 4 * MINUTE && again.ended === null, 'alone: a page that says nothing for ten minutes is gone, until it says something');
  put(a, drive('mine', 'v3', { page: 1 }), { do: 'drive', id: 'theirs', visit: 'v3', at: now }); a.end(); now += 30e3; put(b, { do: 'tally', drive: 'mine', totals: { seconds: 30 } }); const { solo } = b.ask('now');
  check(solo.some((d) => d.id === 'mine' && d.seconds === 30) && !solo.some((d) => d.id === 'theirs'), 'alone: a page drives on when its server closes, and tells the next one'); a.begin({ id: 'a1' });
  a.db.exec('PRAGMA busy_timeout = 50; BEGIN IMMEDIATE'); b.db.exec('PRAGMA busy_timeout = 50'); let code = 0; const horn = [{ do: 'event', type: 'horn', visit: 'v2', at: now }];
  try { b.write(horn, 1); } catch (e) { code = e.errcode; } const seen = b.ask('events', { type: 'horn' }).rows.length; a.db.exec('ROLLBACK'); b.write(horn, 1); b.write(horn, 1);
  check(code === 5 && seen === 0 && a.ask('events', { type: 'horn' }).rows.length === 1, 'two servers: a batch that meets a locked file is refused whole, and written once when it is tried again');
  b.end(); b.close(); a.close();
}

// One cookie may come with any number of tabs. Whatever is asked for each note must find its row by an index, without going through them all.
{
  const s = open(), seen = new Set(), run = s._do.bind(s); put(s, visit('v1', { guest: 'G' }), visit('v2', { guest: 'G', account: '1.1' }), visit('v3', { guest: 'G' })); s._do = (sql) => { seen.add(sql); return run(sql); };
  put(s, visit('v4', { guest: 'G' }), visit('v5', { guest: 'G', account: '1.1' }), { do: 'event', type: 'horn', guest: 'G' }, { do: 'event', type: 'horn', account: '1.1' }, { do: 'event', type: 'horn', guest: 'H' }); s._do = run;
  const plans = [...seen].filter((sql) => /visits/.test(sql) && !/^INSERT/.test(sql)).map((sql) => [sql, s.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...Array(sql.split('?').length - 1).fill('x')).map((p) => p.detail).join('; ')]), slow = plans.filter(([, p]) => /SCAN|TEMP B-TREE|visits_guest \(guest=\?\)|visits_player/.test(p));
  check(plans.length >= 5 && !slow.length && s.ask('player', { id: 'g:G' }).player === 'a:1.1' && s.ask('player', { id: 'g:H' }).known === 'guest', `guests: many tabs with one cookie do not make a note slower (${slow.map((x) => x.join(' -> ')).join(' | ') || `${plans.length} questions looked at`})`); s.close();
}

// Erasing: nothing of the player is left in the file, not even in its unused corners; others are not touched.
{
  now = START; const file = path.join(dir, 'erase.db'), s = new ActivityStore(file, { now: () => now }); s.begin({ id: 'server-a' });
  const lots = Array.from({ length: 300 }, (_, i) => ({ type: 'horn', data: { said: `SECRETWORD${i}` } }));
  put(s, { do: 'game', id: 'g', kind: 'lab', track: 'steps', visit: 'ERASEDVISIT' }, visit('ERASEDVISIT', { account: '7.7', guest: 'ERASEDGUEST', name: 'ERASEDNAME' }), visit('ERASEDTOO', { guest: 'ERASEDGUEST' }), drive('DRIVEGONE', 'ERASEDVISIT', { game: 'g', name: 'ERASEDNAME' }), drive('stays', 'bob', { game: 'g' }), { do: 'tally', drive: 'DRIVEGONE', route: Array(4000).fill(5), events: lots }, { do: 'tally', drive: 'stays', route: [1, 2, 3, 4], events: [{ type: 'horn' }] }, { do: 'run', drive: 'DRIVEGONE' }, { do: 'event', type: 'track saved', account: '7.7', data: { said: 'SECRETWORD' } });
  const r = s.erase('a:7.7'); put(s, { do: 'tally', drive: 'DRIVEGONE', route: [1, 2, 3, 4], events: [{ type: 'horn' }] }, { do: 'run', drive: 'DRIVEGONE' }, { do: 'driveover', drive: 'DRIVEGONE', why: 'left' }, { do: 'event', type: 'horn', visit: 'ERASEDVISIT', drive: 'DRIVEGONE' }, { do: 'event', type: 'track saved', account: '7.7' });
  const { game, drives, events } = s.ask('game', { id: 'g' }), f = s.ask('facts').rows, bytes = async () => (await Promise.all(['', '-wal'].map((x) => fs.readFile(file + x).catch(() => Buffer.alloc(0))))).map((b) => b.toString('latin1')).join(''), raw = await bytes();
  check(r.visits === 3 && r.drives === 1 && game.player === '' && drives.length === 1 && events.length === 1 && f.runs === 0 && f.routes === 1 && f.visits === 1 && s.ask('player', { id: 'a:7.7' }) === null && s.erase('v:nobody').visits === 0, 'erased: visits, drives, runs, routes and events are gone, the game and the others in it stay, and late notes bring nothing back');
  check(raw.includes('stays') && !/ERASEDNAME|SECRETWORD/.test(raw), 'erased: nor is the name or what was said left in the bytes of the file');
  // The operator erased them, and the account lives on: what it does from now on is new, under its name, and goes when the account is deleted.
  const early = now; now += 1000; put(s, { ...visit('later', { account: '7.7' }), at: early }); const none = s.ask('player', { id: 'a:7.7' }); put(s, visit('phone', { account: '6.6', name: 'Carl' }), drive('dp', 'phone', { name: 'Carl' }), visit('later', { account: '7.7', name: 'Carl' }), drive('dl', 'later', { name: 'Carl' }), { do: 'event', type: 'horn', account: '7.7' }); now += 1000;
  put(s, { do: 'moved', from: '6.6', to: '7.7' }); const lives = s.ask('player', { id: 'a:7.7' }), old = s.ask('player', { id: 'a:6.6' }); now += 1000; put(s, { do: 'erase', player: 'a:7.7' }); now += 1000; put(s, visit('later', { account: '7.7', name: 'Carl' }), visit('phone', { account: '6.6', name: 'Carl' }));
  check(none === null && lives.known === 'account' && lives.drives.length === 2 && lives.events.length === 1 && old.player === 'a:7.7' && !s.list("SELECT id FROM visits WHERE name = 'Carl' UNION SELECT id FROM drives WHERE name = 'Carl'").length, 'erased: an account that was only taken off the record goes on it again, with what another one brings along; deleting it leaves nothing');
  // Late notes: of an account that is gone, of a tab and of a cookie. What a tab or a cookie does afterwards is new.
  const before = s.ask('facts').rows, person = { name: 'ERASEDNAME', device: 'phone' }; put(s, visit('ERASEDVISIT', { account: '7.7', ...person }), visit('elsewhere', { account: '7.7', ...person }), { do: 'event', type: 'track saved', account: '7.7', data: { said: 'SECRETWORD' } }, visit('t', { guest: 'G', name: 'Gus' })); const at = now; now += 1000; const g = s.erase('g:G'); now += 1000;
  put(s, { ...visit('t', { guest: 'G', name: 'Gus' }), at }, { ...visit('t2', { guest: 'G', name: 'Gus' }), at }, { ...drive('dt', 't', { name: 'Gus' }), at }, { do: 'event', type: 'x', guest: 'G', at }); const after = s.ask('facts').rows; put(s, visit('t', { guest: 'G' }));
  check(g.visits === 1 && ['visits', 'drives', 'events'].every((k) => after[k] === before[k]) && s.ask('player', { id: 'g:G' }).totals.visits === 1, 'erased: a late note brings back neither the visit nor a name, and what comes from there later is new');
  put(s, visit('was', { name: 'Vic' }), visit('was', { guest: 'H' }), visit('was', { account: '5.5' })); const by = s.erase('v:was'); put(s, visit('w1', { account: '1.1' }), { do: 'moved', from: '1.1', to: '2.2' }); const moved = s.erase('a:1.1'); put(s, visit('w2', { account: '3.3' }), { do: 'moved', from: '3.3', to: '2.2' });
  check(by.player === 'a:5.5' && by.visits === 1 && moved.player === 'a:2.2' && moved.visits === 1 && s.ask('player', { id: 'v:w2' }) === null, 'erased: by an older name of the same player too, and it is said who that turned out to be'); s.close();
  const two = path.join(dir, 'erase2.db'), a = new ActivityStore(two, { now: () => now }), b = new ActivityStore(two, { now: () => now }), left = async () => (await Promise.all(['', '-wal'].map((x) => fs.readFile(two + x)))).some((x) => x.includes('ERASEDNAME')); a.begin({ id: 'a' }); b.begin({ id: 'b' }); a.tidy(); b.tidy();
  const once = () => { put(a, visit('x', { account: '8.8', name: 'ERASEDNAME' })); a.db.exec('PRAGMA wal_checkpoint'); put(a, { do: 'erase', player: 'a:8.8' }); }; once(); const had = await left(); a.end(); const ended = await left(); a.close();
  const c = new ActivityStore(two, { now: () => now }); c.begin({ id: 'c' }); c.write([visit('y', { account: '9.9', name: 'ERASEDNAME' }), { do: 'erase', player: 'a:9.9' }]); c.close(); now += 4 * MINUTE; b.beat(); b.tidy();
  check(had && !ended && !await left(), 'erased: the bytes go as well when the server that erased closes, or is lost, before it came to that'); b.close();
}

// The thread: notes go through it, it is killed in the middle, and nothing is lost or written twice.
// Twice, no more: a batch that has ended three threads is given up on purpose, and on a slow machine it may be the same one each time.
{
  const file = path.join(dir, 'new folder', 'activity.db'), said = [], a = new Activity({ file, slot: 'b', version: 'v9', say: (t) => said.push(t) });
  a.note('visit', { id: 'v' }); a.note('drive', drive('d', 'v')); a.note('nonsense'); a.note('visit', { id: () => {} }); a.note(null, null);
  const got = await until(async () => { const r = await a.ask('player', { id: 'v:v' }); return r?.drives.length && r; }), wrong = await why(() => a.ask('games', { track: 'x' }));
  check(got && a.on && a.trouble === '' && (await a.ask('now')).servers[0].id === a.id && wrong.includes('lab:steps'), 'thread: what is noted can be asked for soon after, and a question asked wrongly is answered with a word on why');
  for (let i = 0; i < 3000; i++) { a.note('event', { type: 'horn', drive: 'd', data: { i } }); if (i === 599 || i === 2999) { a.thread?.terminate(); await sleep(1); } }
  await until(() => !a.thread); const down = await why(() => a.ask('now')); a.note('event', { type: 'later', drive: 'd' });
  const later = await until(async () => { try { return (await a.ask('events', { type: 'later' })).rows.length; } catch { return 0; } }, 20000);
  a.note('event', { type: 'last', drive: 'd' }); const t0 = Date.now(), closing = a.close(); a.note('event', { type: 'too late', drive: 'd' }); await closing; const took = Date.now() - t0;
  const db = new DatabaseSync(file, { readOnly: true }), n = (sql) => db.prepare(sql).get().n;
  check(down.includes('started again') && later === 1 && said.length > 0 && a.dropped === 1, `thread: killed, it is started again by itself, and until then says so (${down.slice(0, 60)}...)`);
  check(n("SELECT count(*) AS n FROM events WHERE type = 'horn'") === 3000 && n("SELECT count(DISTINCT json_extract(data, '$.i')) AS n FROM events WHERE type = 'horn'") === 3000 && n("SELECT count(*) AS n FROM events WHERE type = 'last'") === 1 && n("SELECT count(*) AS n FROM events WHERE type = 'too late'") === 0 && n("SELECT count(*) AS n FROM drives WHERE why = 'server closed'") === 1 && n('SELECT count(*) AS n FROM servers') === 1 && took < 3000, `thread: every note is in the file once, the last ones too when the server closes (${took} ms)`);
  check(await why(() => a.ask('now')) !== '' && a.close() === closing, 'thread: closed, it is asked in vain, and closing twice is no harm'); db.close();
}

// The other server has the file: the thread waits and goes on.
{
  const file = path.join(dir, 'busy.db'), a = new Activity({ file, say: () => {} }); await until(() => a.up);
  const { thread } = a, other = new DatabaseSync(file, { timeout: 5000 }); other.exec('BEGIN IMMEDIATE'); a.note('visit', { id: 'v' }); a._send(); await sleep(1700); const out = a.sent !== null && a.trouble === ''; other.exec('COMMIT'); other.close();
  await until(() => !a.sent); check(out && a.thread === thread && (await a.ask('players')).rows.length === 1, 'locked: a batch waits until the other server is done with the file'); await a.close();
}

// What must not be lost: it waits with a full queue, and outlives the server that could not do it.
{
  const file = path.join(dir, 'owed.db'), said = [], quiet = { file, say: (t) => said.push(t) }; let a = new Activity(quiet); await until(() => a.up);
  const slips = async () => (await fs.readdir(dir)).filter((f) => f.startsWith('owed.db-owed-')).length, hold = () => { const db = new DatabaseSync(file, { timeout: 5000 }); db.exec('BEGIN IMMEDIATE'); return () => { db.exec('COMMIT'); db.close(); }; };
  a.note('visit', { id: 'v1', account: '7.7', name: 'Ann' }); a.note('visit', { id: 'v2', guest: 'G' }); a.note('visit', { id: 'v3', account: '8.8' }); a.note('game', { id: 'g', kind: 'world' }); a.note('drive', drive('d', 'v3', { game: 'g' })); a._send(); await until(() => !a.sent && !a.waiting.length);
  let go = hold(); for (let i = 0; i < 21000; i++) a.note('event', { type: 'horn' }); a.note('gameover', { game: 'g', why: 'empty' }); a.note('erase', { player: 'a:7.7' }); a.note('unlink', { guest: 'G' }); const { dropped } = a, slip = await slips(); go();
  await until(() => { a._send(); return !a.sent && !a.waiting.length; }); const n = await a.ask('now'), gone = await a.ask('player', { id: 'a:7.7' }), g = await a.ask('player', { id: 'v:v2' });
  check(dropped === 500 && slip === 1 && gone === null && g.known === 'visit' && !n.games.length && await slips() === 0 && said.length === 1 && said[0].includes('left out'), `owed: with too many notes waiting, ends of games and erasures are not among those left out, and it is said that some are (${dropped})`);
  go = hold(); a.note('erase', { player: 'a:8.8' }); await a.close(); go(); const kept = await slips(), text = said.at(-1); a = new Activity(quiet); const done = await until(async () => { try { return await a.ask('player', { id: 'a:8.8' }) === null; } catch { return false; } });
  check(kept === 1 && done && await until(async () => await slips() === 0) && text.includes('next server'), `owed: what a closing server could not erase the next one does (${text.slice(0, 70)}...)`);
  // Killed three times with the same batch: that is given up, but not what is owed.
  a.note('visit', { id: 'v4', account: '6.6' }); a._send(); await until(() => !a.sent); go = hold(); a.note('event', { type: 'poison' }); a.note('erase', { player: 'a:6.6' }); a._send(); const was = a.dropped; for (let i = 0; i < 3; i++) { a.sent.posted = true; clearInterval(a.timer); a.up = false; const { thread } = a; a.thread = null; a._down({ thread: true, text: 'test' }); a.thread = thread; a.up = true; }
  check(a.dropped === was + 1 && a.sent.notes.length === 1 && a.sent.notes[0].do === 'erase', 'owed: a batch that ends one thread after another is given up without it'); go(); await a.close();
}

// Trouble that lasts, and a file that is moved away as advised.
{
  const file = path.join(dir, 'held.db'), said = [], a = new Activity({ file, say: (t) => said.push(t) }); await until(() => a.up); const db = new DatabaseSync(file, { timeout: 5000 }); db.exec('BEGIN IMMEDIATE');
  a.note('visit', { id: 'v' }); a._send(); await until(() => a.sent.since); a.sent.since -= 31e3; const held = await until(() => a.trouble); db.exec('COMMIT'); db.close(); await until(() => !a.sent);
  check(/held by another program\. Close/.test(held) && said.length === 1 && a.trouble === '', `held: when the file stays locked it is said what to do, and that it is over (${held?.slice(0, 80)}...)`); await a.close();
  const s = new ActivityStore(file); s.write(Array.from({ length: 3000 }, (_, i) => visit(`visit${i}`, { name: `name${i}` }))); const { rootpage } = s.get("SELECT rootpage FROM sqlite_master WHERE name = 'visits'"), { page_size: size } = s.get('PRAGMA page_size'); s.close();
  const f = await fs.open(file, 'r+'); await f.write(Buffer.alloc(100, 0xff), 0, 100, (rootpage - 1) * size); await f.close();
  said.length = 0; const b = new Activity({ file, say: (t) => said.push(t) }); let falls = 0; const feed = setInterval(() => { b.note('sample', { data: { g: {}, c: {} } }); b._send(); }, 50); await until(() => b.trouble); let up = false; await until(() => { if (up && !b.up) falls++; up = b.up; return falls >= 1; }, 15000);
  check(said.length === 1 && /is damaged\. Move it away/.test(b.trouble) && b.pause === 4000, 'damaged: a page that only the tidying meets is said once, and the pauses get longer although notes are written in between'); clearInterval(feed); await b.close();
  const moved = path.join(dir, 'moved.db'), c = new Activity({ file: moved, say: (t) => said.push(t) }); await until(() => c.up); for (const x of ['', '-wal', '-shm']) await fs.rename(moved + x, `${moved}.away${x}`).catch(() => {});
  c.note('visit', { id: 'v' }); c._send(); check(await until(() => fs.stat(moved).catch(() => null)) && said.at(-1).includes('a new one is begun') && await until(async () => { try { return (await c.ask('players')).rows.length; } catch { return 0; } }), 'moved: when the file is moved away while it is in use, a new one is begun, and nothing noted since is lost'); await c.close();
}

// A file that cannot be used: the game is not to notice, and it is said what to do.
{
  await fs.writeFile(path.join(dir, 'wall'), ''); const say = []; const a = new Activity({ file: path.join(dir, 'wall', 'activity.db'), say: (t) => say.push(t) });
  await until(() => a.trouble); for (let i = 0; i < 20100; i++) a.note('event', { type: 'x' });
  const none = await why(() => a.ask('now')), t0 = Date.now(); await a.close();
  check(/cannot be used\. See that its folder/.test(a.trouble) && none === a.trouble && a.dropped === 20100 && say.length === 1 && Date.now() - t0 < 3500, `no file: it is said what to do, notes wait up to a limit, and closing does not hang (${a.trouble.slice(0, 200)})`);
  const file = path.join(dir, 'damaged.db'); await fs.writeFile(file, 'This is not a database. '.repeat(500));
  const b = new Activity({ file, say: () => {} }); b.note('visit', { id: 'v' }); await until(() => b.trouble); const { trouble } = b; await fs.rm(file);
  const well = await until(async () => { try { return (await b.ask('players')).rows.length; } catch { return 0; } }, 20000);
  check(/is damaged\. Move it away/.test(trouble) && well === 1 && b.trouble === '' && b.dropped === 0, 'damaged: once the file is moved away a new one is begun, with what was noted meanwhile'); await b.close();
}

// Measurements, by a clock of our own: every 10 s a look, every minute a sample, and nothing lost or counted twice.
{
  const s = open(), t0 = START + 50e3; now = t0; let games = 1;
  const activity = { on: true, dropped: 0, notes: [], note(what, f) { this.notes.push({ do: what, ...f }); s.write([{ do: what, at: now, ...f }]); } }, said = [];
  const m = new Meters({ activity, now: () => now, say: (...t) => said.push(t[0]) }), tick = () => { now = m.due; m.tick(); };
  m.look('games', () => m.gauge('games', games)); m.look('What nobody can measure', () => { throw new Error('no such thing'); });
  m.start(); m.count('messages in', 5); m.request('api', 200, 10); m.request('api', 404, 30); m.request('page', 0, 5); m.request('health', 200, 500); tick();
  const early = activity.notes.length, at0 = now, soon = s.ask('now').servers[0].sample;
  m.count('messages in', 2); games = 4; tick(); const first = s.ask('metrics', { from: START }).rows;                     // 12:01:00: the first minute is over
  games = 2; m.count('messages in', 1); for (let i = 0; i < 5; i++) tick(); const none = activity.notes.length; now = m.due + 3000; m.tick(); m.count('messages in', 10);   // the last look of the minute is late
  tick(); now += 4000; m.gauge('check ms', 70); m.stop(); m.count('messages in', 100); m.close(); m.count('messages in', 1); m.gauge('games', 9); m.close();
  const { rows } = s.ask('metrics', { from: START }), of = (r) => `${(r.at - START) / MINUTE}: ${r.g.games} ${r.c['messages in']}`;
  check(at0 - t0 === 8000 && early === 1 && soon.c['messages in'] === 5 && first.length === 1 && none === 2 && rows.map(of).join() === '0: 2.5,4 7,1: 2,2 1,2: 2,2 110' && activity.notes.length === 4,
    `measurements: the first sample after 8 s, then one a minute, the last one when the server closes; each has its own minute (${rows.map(of).join('; ')})`);
  check(first[0].c['requests api 2xx'] === 1 && first[0].c['requests api 4xx'] === 1 && first[0].c['requests page 4xx'] === 1 && first[0].c['requests health 2xx'] === 1 && first[0].g['request ms'].join() === '15,30' && first[0].g['request ms health'].join() === '500,500' && rows[2].g['check ms'].join() === '70,70' && said.length === 1 && said[0].startsWith('What nobody can measure cannot be measured'),
    'measurements: requests by group and outcome, one that was given up counts too, the health check stays out of the average; what cannot be measured is said once');
  const paths = ['/', '/src/main.js', '/api/games?x=1', '/apis', '/auth/google', '/admin', '/admin/data/now', '/healthz', '/healthz/x', '//api/', 'nonsense'];
  check(paths.map(groupOf).join() === 'page,page,api,page,auth,admin,admin,health,page,page,page', 'measurements: requests are put together by the beginning of their path');
  const off = new Meters({ activity: { on: false, note() { throw new Error(); } }, data: dir }); off.look('x', () => { throw new Error(); }); off.start(); off.count('x'); off.tick(); off.stop(); off.close();
  check(!off.timer && !off.delay && !off.looks.length && !Object.keys(off.c).length, 'measurements: without a record nothing is measured, and no timer runs');
  const l = new Limits({ x: [1, 60] }, () => 0), hit = []; l.take('x', 'a'); l.take('x', 'a'); l.hit = (what) => hit.push(what); l.take('x', 'a'); l.take('x', 'b'); check(hit.join() === 'x', 'measurements: a limit tells when it is hit');
}
{
  // The machine itself.
  const notes = [], m = new Meters({ activity: { on: true, dropped: 3, note: (what, f) => notes.push(f) }, data: dir }); await fs.writeFile(path.join(dir, 'low-range.db'), 'x'.repeat(5000)); await fs.writeFile(path.join(dir, 'low-range.db-wal'), 'x'.repeat(1000));
  m.start(); await sleep(500); const until2 = performance.now() + 200; while (performance.now() < until2) { /* busy */ } await sleep(100); await until(() => m.g.has('file store')); m.close();
  const { g, c } = notes[0].data;
  check(notes.length === 1 && g.cpu[0] > 0.02 && g.cpu[0] < 8 && g.memory[0] > 20 && g.heap[0] > 1 && g['machine free'][0] > 1 && g['disk free'][0] > 1 && g['file store'][0] === 0.006 && !g['file activity'] && g.loop[1] > 150 && g.loop[1] < 1000 && g.loop[0] < 1000 && g.load && c['notes dropped'] === 3,
    `measurements: the machine (${Object.entries(g).map(([k, v]) => `${k} ${v[0].toFixed(3)}`).join(', ')}; the main thread was held up for ${g.loop[1].toFixed(0)} ms)`);
  // A hold-up that begins right after a look shows at the next one.
  const n = new Meters({ activity: { on: true, dropped: 0, note() {} }, data: dir }); n.start(); await sleep(100); n._read(); n.g.clear(); const until3 = performance.now() + 200; while (performance.now() < until3) { /* busy */ } await sleep(60); n._read(); const loop = n.g.get('loop')[2]; n.close();
  check(loop > 150 && loop < 1000, `measurements: the main thread was held up right after a look, for ${loop.toFixed(0)} ms`);
}

// What the server says went wrong: printed as it is, and on record without what is nobody's business.
{
  now = START; const notes = [], printed = []; let count = 0;
  const e = new Errors({ print: (...t) => printed.push(t), activity: { on: true, note: (what, f) => notes.push(f) }, count: () => count++, root: '/app', now: () => now });
  const bad = new TypeError('x is not a function'); bad.stack = `TypeError: x is not a function\n    at a (file:///app/server/online.mjs:12:3)\n${'    at b (node:net:1:2)\n'.repeat(20)}`;
  e.say('A request failed:', bad); for (let i = 0; i < 9; i++) e.say('A request failed:', bad); now += 30e3; e.flush(); const one = notes.length; now += 31e3; e.flush(); e.say('A request failed:', bad); now += 61e3; e.flush(); const two = notes.length; now += 60e3; e.flush();
  check(printed.length === 11 && printed[0][1] === bad && count === 11 && one === 1 && two === 2 && notes.map((n) => n.data.times).join() === '1,9,1' && notes[0].type === 'error' && notes[0].data.text === 'A request failed: TypeError: x is not a function' && notes[0].data.stack.startsWith('at a (server/online.mjs:12:3)\nat b') && notes[0].data.stack.split('\n').length === 6,
    'errors: printed each time; on record the first time, then with how often it came, less and less');
  for (let i = 0; i < 500; i++) e.say(`Another one: ${i}`); const most = notes.length; now += 24 * HOUR; e.flush(); e.flush(); for (let i = 0; i < 30; i++) { now += HOUR; e.flush(); }
  check(most <= 31 && e.heard.size === 0 && count === 511, `errors: ${most - 3} of 500 go on record at once, and none is remembered for ever`);
  // More kinds than go on record at once, and than are remembered: all of them count, and none is lost when the server closes.
  const from = notes.length; for (let i = 0; i < 200; i++) e.say(`Odd thing ${i}`); e.say('The disk is full.'); now += MINUTE; e.flush(true); const late = notes.slice(from).map((n) => n.data), odd = new Set(late.map((d) => d.text));
  check(late.reduce((n, d) => n + d.times, 0) === 201 && odd.size === 131 && late.at(-1).text.startsWith('More different errors') && late.at(-1).times === 71, `errors: what was held back is noted when the server closes, and what there was no room for is noted together (${late.at(-1).text})`);
  now += 100 * HOUR; e.flush(); const same = [new TypeError('no id'), new TypeError('no id')], was = notes.length; same.forEach((x, i) => { x.stack = `TypeError: no id\n    at JSON.parse (<anonymous>)\n    at ${'ab'[i]} (file:///app/server/${'ab'[i]}.mjs:1:1)\n    at c (node:net:1:2)`; e.say(x); e.say(x); });
  check(notes.slice(was).map((n) => n.data.stack.split('\n')[1]).join() === 'at a (server/a.mjs:1:1),at b (server/b.mjs:1:1)', 'errors: the same words from two places in the code are two errors');
  e.print = () => { throw new Error(); }; e.say(Symbol('odd'), Object.create(null)); e.say();
  const fetched = new TypeError('fetch failed'); fetched.cause = Object.assign(new Error('connect ECONNREFUSED 142.250.1.2:443'), { code: 'ECONNREFUSED' }); let json; try { JSON.parse('hunter2 {"access_token"'); } catch (x) { json = x; }
  const text = (...w) => readError(w, '/app').text, secret = 'q8Zr_2Lw-Tt5yVbN0aXcE1fGhJkMnPqR';
  const texts = [text('Sign-in failed:', fetched), text(json), text(`No answer from https://user:pw@example.com/token?code=${secret} in time`), text('::ffff:192.0.2.7 and 192.0.2.7:8400 and 2001:db8:1:2:3:4:5:6 and ::1.'), text(`Cookie lr_session=${secret}; lr_guest=short, Bearer abc, ${secret}`), text('It came at 12:34:56 in /app/server/online.mjs:12:3, class std::map')];
  check(texts[0] === 'Sign-in failed: TypeError: fetch failed (ECONNREFUSED)' && !texts[1].includes('hunter') && texts[2] === 'No answer from (address) in time' && texts[3] === '(address) and (address) and (address) and (address).' && !/q8Zr|short|abc/.test(texts[4]) && texts[5] === 'It came at 12:34:56 in server/online.mjs:12:3, class std::map', `errors: no address, token or cookie goes on record (${texts.join(' | ')})`);
}

// Recording switched off, and a process that has nothing else to do.
{
  const file = path.join(dir, 'none', 'activity.db'), a = new Activity({ file, days: 0 }); a.note('visit', { id: 'v' }); const off = await why(() => a.ask('now')); await a.close();
  check(!a.on && !a.thread && off.includes('ACTIVITY_DAYS') && !a.waiting.length && !await fs.stat(path.dirname(file)).catch(() => null), `off: no thread and no file (${off})`);
  const old = path.join(dir, 'old.db'), was = new Activity({ file: old }), said = []; was.note('visit', { id: 'v', name: 'Ann' }); await was.close(); await fs.writeFile(`${old}-backup`, 'mine'); const b = new Activity({ file: old, days: 0, say: (t) => said.push(t) }); await b.close();
  check((await fs.readdir(dir)).filter((f) => f.startsWith('old.db')).join() === 'old.db-backup' && said.length === 1, `off: a record that is still there is deleted (${said[0]})`);
  const script = path.join(dir, 'idle.mjs');
  await fs.writeFile(script, `import { Activity } from ${JSON.stringify(new URL('../server/activity.mjs', import.meta.url).href)}; const a = new Activity({ file: ${JSON.stringify(path.join(dir, 'idle.db'))} }); a.note('visit', { id: 'v' }); console.log((await a.ask('now')).servers.length);`);
  const r = spawnSync(process.execPath, ['--no-warnings', script], { timeout: 10000, encoding: 'utf8' });
  check(r.status === 0 && r.stdout.trim() === '1', `idle: a process that has nothing else to do ends (${r.stderr.trim().slice(0, 200) || 'without a word'})`);
}
await fs.rm(dir, { recursive: true, force: true });
