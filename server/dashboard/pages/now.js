// Who is driving at this moment, whether the server keeps up with them, today beside yesterday, and the latest errors. Drivers and games are asked
// for every five seconds; what the server measures of itself is on record once a minute, so the numbers of the workers
// are those of the latest whole minute. See app.js for what a page gets.
//
// It is renewed in place: become() changes only what is different, so that whoever reads, selects or has the focus somewhere is left alone.
import {
  el, section, grid, tiles, facts, notice, headRow, bodyRow, table, tag, robotTag, kindTag, empty, time, clock, now, count, number, outOf, percent, share, duration, distance, megabytes, millis,
  trackName, serverName, gauge, names, SPANS, LATE,
} from '../kit.js';
import { meter, spark } from '../charts.js';
import { alike, faultList } from '../faults.js';
import { COLUMNS as C, who, track } from '../rows.js';

const LOST = 0.5, REST = 30;     // as server/online.mjs has it: a worker that comes later than LATE, or leaves out more than so many seconds, gets no new game for REST seconds
const QUIET = 45e3;              // ms: a server gives a sign of life every twenty seconds, so one that has been silent for longer has most likely stopped. The record gives it up after three minutes
const OLD = 4 * SPANS.minute;    // a measurement older than this says nothing about now. One a minute, each up to two minutes old when it is read

/** The workers of a server, as its latest measurement has them: [{ n, busy, drivers, late, lateMost }]. */
const workersOf = ({ sample }) => (sample ? names({ rows: [sample] }, 'g', /^worker \d+ busy$/).map((name) => {
  const n = Number(name.split(' ')[1]), g = (what) => sample.g[`worker ${n} ${what}`] || [null, null];
  return { n, busy: g('busy')[0], drivers: g('drivers')[0], late: g('late')[0], lateMost: g('late')[1] };
}) : []);

/** Has a server not been heard of for a while? at: when the question was answered. */
const quiet = (at, s) => at - s.beat > QUIET;
const age = (at, s) => duration((at - s.beat) / 1000);

/** Does the server keep up? In words, by the limits it goes by itself. now: the answer to `now`. Returns { tone, text, more }. */
export function keepsUp({ at, servers: known }) {
  const servers = known.filter((s) => !quiet(at, s)), last = Math.max(...known.map((s) => s.beat));
  if (!servers.length) return { tone: 'bad', text: `No server has given a sign of life for ${known.length ? duration((at - last) / 1000) : 'three minutes'}`, more: 'This page is answered all the same, so it is the record that does not get what the server says. Look into the server\'s log for what is wrong with activity.db.' };
  const fresh = servers.filter((s) => s.sample && at - s.sample.at < OLD), all = fresh.flatMap((s) => workersOf(s).map((w) => ({ ...w, name: `Worker ${w.n}${servers.length > 1 && s.slot ? ` of slot ${s.slot}` : ''}` })));
  if (!all.length) return servers.some((s) => s.sample || at - s.started > OLD) ? { tone: 'warn', text: 'Nothing has been measured for some minutes', more: 'So nobody can tell from here whether the server keeps up. Look into its log: it says why it cannot measure or write.' } : { tone: '', text: 'The server has just started', more: 'Its first measurement comes after about ten seconds, and then there is one every minute.' };
  const lost = fresh.reduce((n, s) => n + (s.sample.c['time lost'] || 0), 0), slow = all.filter((w) => w.lateMost > LATE), always = slow.filter((w) => w.late > LATE), worst = Math.max(...all.map((w) => w.lateMost ?? 0));
  const gone = lost > LOST ? ` Games fell behind by ${number(lost, 1)} s in all and left that time out: trucks stood still or jumped.` : '';
  if (!slow.length && !gone) return { tone: 'good', text: 'The server keeps up', more: `In the latest minute measured no worker came more than ${millis(Math.ceil(worst))} late. Beyond ${LATE} ms one gets no new games.` };
  const who = slow.length === all.length && all.length > 1 ? 'Every worker' : slow.length > 3 ? `${number(slow.length)} of ${number(all.length)} workers` : slow.map((w) => w.name).join(' and ');
  if (always.length === all.length) return { tone: 'bad', text: 'The server does not keep up', more: `${who} came more than ${LATE} ms late nearly all the time, up to ${millis(Math.round(worst))}. While that is so nobody can make a new game.${gone} A faster machine helps, or fewer drivers on each worker (DRIVERS_PER_WORKER).` };
  return { tone: 'warn', text: always.length ? 'Part of the server does not keep up' : 'The server fell behind for a moment', more: `${slow.length ? `${who} came up to ${millis(Math.round(worst))} late. After more than ${LATE} ms a worker gets no new games for ${REST} s; the others still do.` : `No worker came more than ${LATE} ms late.`}${gone}${always.length ? '' : ' If this comes back often, look at the page Server.'}` };
}

// --- renewing in place

const sort = (n) => (n.nodeType === 1 ? `${n.nodeName} ${n.getAttribute('data-key') ?? ''}` : '#');
/** Make `old` look like `next`, and touch only what is different. What has a data-key is found again by it wherever it has gone. Whether something is folded out stays. */
function become(old, next) {
  if (old.isEqualNode(next)) return;
  if (old.nodeType !== 1) { old.data = next.data; return; }
  for (const { name } of [...old.attributes]) if (name !== 'open' && !next.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of next.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
  const left = [...old.childNodes], list = [...next.childNodes].map((n) => { const i = left.findIndex((o) => sort(o) === sort(n)); if (i < 0) return n; const [o] = left.splice(i, 1); become(o, n); return o; });
  for (const o of left) o.remove();
  list.forEach((n, i) => { if (old.childNodes[i] !== n) old.insertBefore(n, old.childNodes[i] ?? null); });
}
function renew(old, next) { const a = document.activeElement; become(old, next); if (a !== document.activeElement && a?.isConnected) a.focus({ preventScroll: true }); }

// --- the parts

/** Drivers in one table. groups: [{ key, head: nodes or null, rows: [drive], none }]. columns as for table(). */
function drivers(caption, columns, groups) {
  return el('div.table', { 'data-key': caption }, el('div.scroll', { tabindex: 0, role: 'region', 'aria-label': caption, 'data-key': `scroll ${caption}` }, el('table', el('caption', caption), el('thead', headRow(columns)),
    groups.map((g) => el('tbody', { 'data-key': g.key }, g.head && el('tr.group', { 'data-key': 'group' }, el('th', { scope: 'rowgroup', colspan: columns.length }, el('span.name', g.head))), g.rows.length ? g.rows.map((d) => bodyRow(columns, d, { 'data-key': d.id })) : el('tr', el('td', { colspan: columns.length }, el('span.note', g.none))))))));
}

const FAIR = 'Top speed is the highest of the drive so far. It says more about the vehicle and the ground than about the driver, so compare it only where both are the same.';

/** The games of a server that is silent are shown, but nobody can say that they go on: up are the others. */
function playing(ctx, { at, games, solo, servers }, up) {
  const driver = { head: 'Driver', cell: (d) => who(ctx, d) }, columns = [driver, C.wheel, C.top, C.vehicle, C.moving, C.distance, C.recoveries, C.over], told = { head: 'Told by', title: 'Who counts this drive', cell: () => 'the server' }, many = drivingIn(up), of = (g) => servers.find((s) => s.id === g.server);
  const head = (g) => [ctx.toGame(g.id, trackName(g)), g.kind !== 'world' && el('span', kindTag(g)), !up.includes(g) && el('span', tag(`its server was last heard of ${age(at, of(g))} ago`, 'bad')), el('span', `${number(g.drivers.length)} of ${count(g.places, 'place')} taken${g.mixed && !ctx.robots ? ', robots not counted' : ''}`), el('span.note', `open for ${duration((now() - g.started) / 1000)}${servers.length > 1 && of(g)?.slot ? `, in slot ${of(g).slot}` : ''}`), g.robot && el('span', robotTag())];
  return [
    section('In games', { note: many ? FAIR : '', side: up.length > 0 && el('span.note', `${count(many, 'driver')} in ${count(up.length, 'game')}`) }, games.length
      ? drivers('Drivers in games', [...columns, told], games.map((g) => ({ key: g.id, head: head(g), rows: g.drivers, none: 'Nobody is in it at the moment. A game nobody comes back to ends after five minutes.' })))
      : empty('No game is open.', `As soon as somebody makes one it shows up here.${ctx.robots ? '' : ' Robots are not shown: switch on "Robots too" above to see them.'}`)),
    section('Driving alone', { note: solo.length ? 'Counted by the players\' own pages, which tell the server every half minute and only while something moves.' : '', side: solo.length > 0 && el('span.note', count(solo.length, 'driver')) }, solo.length
      ? drivers('Drivers who are alone', [driver, { head: 'Where', wide: true, cell: (d) => track(ctx, d) }, ...columns.slice(1), { ...told, cell: (d) => ['their page, ', time(d.last)] }], [{ key: 'solo', head: null, rows: solo }])
      : empty('Nobody drives alone on this server at the moment.', 'Whoever does shows up within half a minute. Those who play on another address, such as GitHub Pages, are not told here.')),
  ].map((s, i) => { s.dataset.key = `playing ${i}`; return s; });
}

const drivingIn = (games) => games.reduce((n, g) => n + g.drivers.length, 0);

function machine(s, { at, servers }) {
  const { sample } = s, g = (name) => sample?.g[name] || [null, null], workers = workersOf(s), old = sample && at - sample.at >= OLD, lines = g('lines')[0];
  const card = section(servers.length > 1 || s.slot || s.version ? serverName(s).replace(/^s/, 'S').replace(/^v/, 'V') : 'The server', { side: quiet(at, s) ? tag(`last heard of ${age(at, s)} ago`, 'bad') : el('span.note', `running for ${duration((at - s.started) / 1000)}`), note: !sample ? 'Not measured yet. The first measurement comes about ten seconds after the start.' : `Averages of the minute from ${clock(sample.at)}${old ? ', the last one there is' : ''}.` },
    workers.length > 0 && table([
      { head: 'Worker', cell: (w) => number(w.n) },
      { head: 'Busy', title: 'The share of its time in which it had something to work out', cell: (w) => meter({ value: w.busy, text: percent(w.busy) }) },
      { head: 'Drivers', num: true, cell: (w) => number(w.drivers, w.drivers % 1 ? 1 : 0) },
      { head: 'Late, average', num: true, cell: (w) => millis(w.late) },
      { head: 'Late, at most', num: true, title: `Beyond ${LATE} ms it gets no new games for ${REST} seconds`, cell: (w) => [millis(w.lateMost), w.lateMost > LATE && tag('too late', 'warn')] },
    ], workers, { caption: `Workers of ${serverName(s)}` }),
    sample && facts([['Processor', `${number(g('cpu')[0], 2)} cores busy`], ['Main thread', `${millis(g('loop')[0])} late, at most ${millis(g('loop')[1])}`], ['Memory', megabytes(g('memory')[0])], ['Pages connected', number(lines, lines % 1 ? 1 : 0)]]));
  card.dataset.key = `server ${s.id}`; return card;
}

function faults(ctx, errors) {
  const list = alike(errors), latest = errors.length >= 20 ? `The latest ${number(errors.length)} of the last 7 days` : 'All of the last 7 days';
  const card = section('Latest errors', { note: list.length ? `${latest}, the same ones together. Open one to see where it came from.` : '', side: el('a', { href: ctx.href('server') }, 'More on the page Server') }, list.length ? faultList(ctx, list) : empty('No errors in the last 7 days.', 'Neither on the server nor in the players\' pages.'));
  card.dataset.key = 'faults'; return card;
}
/** Midnight here, so many days ago, and the same time of day on that day. */
function daysAgo(n) { const from = new Date(now()), to = new Date(now()); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - n); to.setDate(to.getDate() - n); return { from: +from, to: Math.max(+from + 1, +to) }; }

function today([a, b], until) {
  const by = `yesterday by ${clock(until)}`, one = (label, of, show = number) => ({ label, value: show(of(a.totals)), note: `${show(of(b.totals))} ${by}` });
  return section('Today beside yesterday', { note: `Since midnight, against the same hours of yesterday, up to ${clock(until)}. Time and distance are those of the drives begun in them.` }, tiles([
    one('Players who drove', (t) => t.players), one('New among them', (t) => t.fresh), one('Drives in games', (t) => t.online), one('Drives alone', (t) => t.alone), one('Games made', (t) => t.games),
    one('At the wheel', (t) => t.seconds, duration), one('Distance', (t) => t.metres, distance),
    { label: 'Timed runs cleared', value: share(a.totals.cleared, a.totals.runs), note: `${outOf(a.totals.cleared, a.totals.runs)}; ${b.totals.runs ? `${share(b.totals.cleared, b.totals.runs)} of ${number(b.totals.runs)} ` : 'no runs '}${by}` },
  ]));
}

export default {
  title: 'Now',
  range: false,
  show(root, ctx) {
    let kept = null, hour = null, asked = 0, heard = 0;
    // What was true a minute ago must not go on saying that all is well.
    const silent = () => el('div.verdict', { 'data-key': 'verdict' }, el('strong', { role: 'status' }, 'How the server is doing is not known at the moment'), el('p', `Nothing has come from it since ${clock(heard)}. What stands below is how it was then.`));
    // The last hour, for the small lines in the tiles. It changes once a minute, and the page does without it when it is not to be had.
    const lately = async () => { if (now() - asked > SPANS.minute) { asked = now(); hour = await ctx.ask('metrics', { from: now() - SPANS.hour, to: now() }).catch(() => hour); } return hour; };
    const draw = ([r, m]) => {
      const running = r.servers.filter((s) => !quiet(r.at, s)), stopped = r.servers.filter((s) => !running.includes(s)), up = r.games.filter((g) => running.some((s) => s.id === g.server));
      const said = keepsUp(r), latest = r.errors[0], late = running.flatMap(workersOf).map((w) => w.lateMost).filter((x) => x !== null), lines = m?.rows.length > 2 && [spark(gauge(m, 'drivers', { over: 'sum' })), spark(gauge(m, 'worker late', { high: true }))];
      const next = el('div.page',
        running.length > 0 && stopped.map((s) => { const n = notice(`A server has stopped without a word: ${serverName(s)}, last heard of at ${clock(s.beat)}. Its games are over, and their drivers are not counted here. Look into the server's log for why. If it is heard of again, this goes away by itself.`, { tone: 'bad' }); n.dataset.key = `silent ${s.id}`; return n; }),
        el(`div.verdict${said.tone ? `.${said.tone}` : ''}`, { 'data-key': 'verdict' }, el('strong', { role: 'status' }, said.text), el('p', said.more)),
        running.length > 1 && el('p.note', { 'data-key': 'two' }, `${number(running.length)} servers are running, as they do after an update: the one started last takes the new games, and the other goes on until its own are over.`),
        el('div', { 'data-key': 'tiles' }, tiles([
          { label: 'Drivers in games', value: number(drivingIn(up)), note: `in ${count(up.length, 'game')}${lines ? '; the last hour:' : ''}`, trend: lines?.[0] },
          { label: 'Driving alone', value: number(r.solo.length), note: 'told by their pages' },
          { label: 'Latest a worker came', value: late.length ? millis(Math.round(Math.max(...late))) : '–', note: `too late beyond ${LATE} ms${lines ? '; the last hour:' : ''}`, tone: late.some((x) => x > LATE) ? 'warn' : '', trend: lines?.[1] },
          { label: 'Latest error', value: latest ? time(latest.at) : 'none', note: latest ? (latest.type === 'page error' ? 'in a page' : 'on the server') : 'in the last 7 days' },
        ])),
        playing(ctx, r, up), r.servers.length > 0 && el('div', { 'data-key': 'servers' }, grid(r.servers.map((s) => machine(s, r)))), faults(ctx, r.errors));
      if (kept) renew(kept, next); else kept = next;
      return kept;
    };
    root.append(
      ctx.load(() => Promise.all([ctx.ask('now'), lately()]).then((r) => { heard = now(); return r; }, (e) => { if (kept) renew(kept.querySelector('.verdict'), silent()); throw e; }), draw, { every: 5 }),
      ctx.load(async () => { const a = daysAgo(0); return { until: a.to, days: await Promise.all([a, daysAgo(1)].map((s) => ctx.ask('overview', s))) }; }, (r) => today(r.days, r.until), { every: 60 }),
    );
  },
};
