// What the server measured of itself over the time asked for, the errors on both sides, how pages ran in browsers, and the record that all of
// this is read from. The measurements are kept for 400 days, by the minute at first and then by the hour; the rest as long as activity
// is. A chart has one axis, so what is counted in different things stands in different charts. See app.js for what a page gets.
import { el, section, grid, filters, tiles, facts, table, tag, empty, time, clock, moment, now, count, number, percent, share, duration, bytes, megabytes, millis, whyWords, gauge, rate, names, compact, SPANS, LATE } from '../kit.js';
import { lineChart, timeBars, bars, spread, meter } from '../charts.js';
import { alike, faultList } from '../faults.js';

const KEPT = 400;                // days the measurements go back
const MOST = 500;                // notes of one kind, asked for at once
const FEW = 5;                   // visits below which their spread says little
const KINDS = 10;                // kinds of browsers in one chart
const GROUPS = [['page', 'Page and its files'], ['api', 'API'], ['auth', 'Sign-in'], ['admin', 'This dashboard']];   // those of server/meters.mjs without 'health', which the container asks itself all day long
const LIMITED = {
  request: 'Requests of any kind', game: 'Games made', upload: 'Tracks saved', sent: 'Megabytes of tracks saved', down: 'Megabytes of tracks loaded', loading: 'Tracks being loaded at once', report: 'Tracks reported', sign: 'Sign-ins', line: 'Connections to games', note: 'Entries for the record (nobody is turned away)',
  visit: 'Reports from pages', told: 'What the reports from pages hold', come: 'Drivers in games, for the record (nobody is turned away)', did: 'What they did there, for the record (nobody is turned away)', follow: 'Answers to being recognised', admin: 'Wrong admin tokens',
};
const FILES = { servers: 'Servers', visits: 'Visits', games: 'Games', drives: 'Drives', runs: 'Timed runs', events: 'Events', routes: 'Pieces of routes', samples: 'Measurements' };

const total = (m, wanted) => m.rows.reduce((n, r) => n + [wanted].flat().reduce((k, name) => k + (r.c[name] || 0), 0), 0);
const peak = (points) => points.reduce((a, [, v]) => (v !== null && (a === null || v > a) ? v : a), null);
const stepWords = (step) => (step < SPANS.hour ? (step === SPANS.minute ? 'a minute' : `${step / SPANS.minute} minutes`) : step === SPANS.hour ? 'an hour' : `${step / SPANS.hour} hours`);
/** How often something was counted within each point: for what is rare, where so many a minute would be a small part of one. */
const each = (m, wanted) => { const at = new Map(); for (const r of m.rows) at.set(r.at, (at.get(r.at) || 0) + [wanted].flat().reduce((n, name) => n + (r.c[name] || 0), 0)); return [...at]; };

/** The errors of the server and what became of servers, as far as they are on record in this time. */
async function noted(ctx) { const [errors, turns] = await Promise.all(['error', 'started,closing,worker lost'].map((type) => ctx.ask('events', { ...ctx.span(), type, limit: MOST }))); return { errors, turns }; }

/** How a server ended: it says 'closing' when it is asked to, and nothing when it is not. since: how far back that can be known. */
export function ending(s, turns, since) {
  if (s.ended === null) return 'running';
  if (s.ended < since) return 'not known any more';
  return turns.some((e) => e.type === 'closing' && Math.abs(e.at - s.ended) < 60e3) ? 'closed in order' : 'stopped without a word';
}

function measured(ctx, m, asked) {
  if (!m.rows.length) return section('Measurements', {}, empty('Nothing was measured in this time.', 'The server measures itself once a minute, and for the first time ten seconds after it starts. Pick a longer time, or come back in a moment.'));
  const from = ctx.range === 'all' ? m.rows[0].at : asked.from, all = { step: m.step, from, to: asked.to };
  const marks = m.servers.filter((s) => s.started >= from).map((s) => ({ at: s.started, name: `${s.version ? `Version ${s.version}` : 'A server'} started${s.slot ? ` in slot ${s.slot}` : ''}` }));
  const chart = (title, series, options = {}) => lineChart({ title, series, ...all, marks, marked: '', ...options });
  const often = (title, series, options = {}) => timeBars({ title, series: series.map(([name, wanted, slot]) => ({ name, slot, points: each(m, wanted) })), ...all, marks, marked: '', height: 180, ...options });
  const g = (name, options) => gauge(m, name, options), a = (list, per = 60) => rate(m, list, { per });
  const ids = names(m, 'g', /^worker \d+ busy$/).map((n) => Number(n.split(' ')[1])), of = (what, high) => ids.map((n) => ({ name: `Worker ${n}`, slot: n, points: g(`worker ${n} ${what}`, { high, over: what === 'drivers' ? 'sum' : 'max' }) }));
  const together = (what, high, name) => [{ name, points: g(`worker ${what}`, { high }) }], workers = (what, high, name) => (ids.length > 8 ? together(what, high, name) : of(what, high)), sums = { over: 'sum' };
  const part = stepWords(m.step), one = part.replace(/^an? /, ''), asks = GROUPS.map(([id, name], i) => ({ id, name, slot: i + 1 })), status = (x) => GROUPS.map(([id]) => `requests ${id} ${x}`), limited = names(m, 'c', /^limited /);
  const worst = peak(g('worker late', { high: true })), failed = total(m, status('5xx')), answered = total(m, ['2xx', '3xx', '4xx', '5xx'].flatMap(status)), errors = total(m, 'errors'), came = g('worker late', { high: true }).filter(([, v]) => v !== null), slowest = came.filter(([, v]) => v > LATE).length, lost = total(m, 'time lost'), gone = total(m, 'worker lost');
  return [
    tiles([
      { label: 'Most drivers in games at once', value: number(peak(g('drivers', { ...sums, high: true }))) },
      { label: 'Latest a worker came', value: millis(Math.round(worst ?? NaN)), note: slowest ? `beyond ${LATE} ms at some time in ${number(slowest)} of ${count(came.length, 'point')} of the charts` : `never beyond the ${LATE} ms from which it gets no new games`, tone: slowest ? 'warn' : '' },
      { label: 'Requests the server failed', value: number(failed), note: `of ${number(answered)}`, tone: failed ? 'warn' : '' },
      { label: 'Errors it reported', value: number(errors), note: 'each time counted', tone: errors ? 'warn' : '' },
      { label: 'Time games left out', value: duration(lost), note: 'for a worker fell behind', tone: lost > 1 ? 'warn' : '' },
      { label: 'Workers lost', value: number(gone), note: 'with the games on them', tone: gone ? 'bad' : '' },
    ]),
    el('p.note', `Each point of a chart stands for ${part}. When two servers ran at once, as during an update, what can be added up is added up, and the most of a thing is the most they had together; for the rest the one worse off counts.`, marks.length > 0 && [' ', el('i.key.event'), 'Where a server started, as after an update, there is a line with a flag. The readout of the charts says which version it was, and so does the list under Starts and versions.']),
    section('Processor and load', {}, grid(
      chart('Processor', [{ name: 'Average', points: g('cpu', sums) }, { name: 'Highest', points: g('cpu', { ...sums, high: true }) }], { note: 'cores kept busy by the server; 1.5 is one and a half', format: (v) => number(v, 2), axis: compact, high: 0.2 }),
      chart('Load of the machine', [{ name: 'Load', points: g('load') }], { note: 'programs that run or wait for a core, all of the machine; more than it has cores means waiting', format: (v) => number(v, 2), axis: compact, high: 1, area: true }),
      chart('How busy the workers are', workers('busy', false, 'All workers, average'), { note: 'share of the time in which they had something to work out, average', high: 1, format: percent }),
      chart('Drivers on each worker', ids.length > 8 ? [] : of('drivers', true), { note: 'most at once', scale: 'whole', empty: ids.length > 8 ? 'There are more than eight workers, too many to tell apart in one chart. The page Now lists each.' : undefined }))),
    section('Memory', {}, grid(
      chart('Memory of the server', [{ name: 'All of it', points: g('memory', sums) }, { name: 'Objects of the main thread', points: g('heap', sums) }], { note: 'average. A line that climbs for days without coming down is a leak', format: megabytes }),
      chart('Memory free on the machine', [{ name: 'Free', points: g('machine free') }], { note: 'average. Linux counts what it could give back at once as used here', format: megabytes, area: true }))),
    section('Lateness', { note: 'What should happen every few milliseconds happens a little later when there is too much to do. Players feel it as trucks that stutter.' }, grid(
      chart('How late the workers came', workers('late', true, 'The latest of all workers'), { note: 'the worst five seconds of each point, leaving out the latest 1 in 100', format: (v) => millis(Math.round(v * 10) / 10), limit: { name: 'gets no new games beyond', value: LATE } }),
      chart('How late the main thread came, as a rule', [{ name: 'Late', points: g('loop') }], { note: 'average, leaving out the latest 1 in 100. It passes on all that goes between pages and workers', format: millis }),
      chart('Longest time the main thread was held up', [{ name: 'Held up', points: g('loop', { high: true }) }], { note: 'in one go', format: (v) => millis(Math.round(v)) }),
      often('Time games left out', [['Left out', 'time lost']], { note: `in every ${one}, all workers together. A worker that falls far behind skips time to catch up`, scale: 'seconds', format: (v) => `${number(v, v < 10 ? 1 : 0)} s`, empty: 'None: every game kept up with the clock.' }))),
    section('Drivers, games and connections', {}, grid(
      chart('At once', [{ name: 'Drivers in games', points: g('drivers', { ...sums, high: true }) }, { name: 'Games', points: g('games', { ...sums, high: true }) }, { name: 'Connections', points: g('lines', { ...sums, high: true }) }], { note: 'most in each point. Whoever drives alone is not among them', scale: 'whole', format: (v) => number(v) }))),
    section('Traffic of the games', { note: 'Between the server and pages that are in a game. Files and requests are not in it.' }, grid(
      chart('Bytes', [{ name: 'To the pages', points: a('bytes out', 1) }, { name: 'From the pages', points: a('bytes in', 1) }], { note: 'a second', format: (v) => `${bytes(Math.round(v))}/s`, axis: (v) => bytes(Math.round(v)), high: 1000 }),
      chart('Messages from the pages', [{ name: 'Messages', points: a('messages in', 1) }], { note: 'a second', format: (v) => number(v, v > 0 && v < 10 ? 1 : 0), high: 10, area: true }))),
    section('Requests', { note: 'The health checks of the container itself are left out.' }, grid(
      chart('Answered', [{ name: 'With what was asked for (2xx)', points: a(status('2xx')), slot: 1 }, { name: 'The page has it, or look elsewhere (3xx)', points: a(status('3xx')), slot: 3 }, { name: 'Turned down (4xx)', points: a(status('4xx')), slot: 4 }], { note: 'a minute', format: (v) => number(v, v > 0 && v < 9.95 ? 1 : 0), high: 10 }),
      often('Failed', [['Failed (5xx)', status('5xx')]], { note: `in every ${one}. The fault is the server's (5xx): the errors below say what it was`, empty: 'None: the server had an answer to all that was asked.' }),
      chart('Time to answer', asks.filter(({ id }) => id !== 'auth').map(({ id, name, slot }) => ({ name, slot, points: g(`request ms ${id}`) })), { note: 'average of each kind', format: millis }),
      chart('Time to sign in', [{ name: 'Average', points: g('request ms auth') }, { name: 'Slowest', points: g('request ms auth', { high: true }) }], { note: 'it waits for Google or Discord, so it has a chart of its own', format: (v) => millis(Math.round(v)), empty: 'Nobody signed in in this time.' }),
      chart('Slowest answer', [{ name: 'Slowest', points: g('request ms', { high: true }) }], { note: 'of any kind', format: (v) => millis(Math.round(v)) }),
      chart('Checking a track', [{ name: 'Average', points: g('check ms') }, { name: 'Longest', points: g('check ms', { high: true }) }], { note: 'how long it took to try out a track that somebody saved', format: (v) => millis(Math.round(v)), empty: 'Nobody saved a track in this time.' })),
    table([
      { head: 'Kind', cell: (r) => r.name }, { head: 'Requests', num: true, cell: (r) => number(r.n) }, { head: 'Turned down', num: true, cell: (r) => number(r.down) }, { head: 'Failed', num: true, cell: (r) => number(r.failed) }, { head: 'Of all, failed', num: true, cell: (r) => (r.n ? percent(r.failed / r.n, r.failed ? 2 : 0) : '–') }, { head: 'Slowest answer', num: true, cell: (r) => millis(Math.round(r.slowest ?? NaN)) },
    ], asks.map(({ id, name }) => { const n = (x) => total(m, `requests ${id} ${x}`); return { name, n: ['2xx', '3xx', '4xx', '5xx'].reduce((k, x) => k + n(x), 0), down: n('4xx'), failed: n('5xx'), slowest: peak(g(`request ms ${id}`, { high: true })) }; }), { caption: 'Requests by kind' })),
    section('Refusals and limits', { note: 'Each address may do only so much in a given time. A few refusals are robots of the net; many of one kind may mean that a limit is too tight for players who share an address, as in a school.' }, grid(
      bars({ title: 'Limits that were hit', note: 'times, in all of this time', rows: limited.map((c) => ({ name: LIMITED[c.slice(8)] || c.slice(8), value: total(m, c) })).filter((r) => r.value).sort((x, y) => y.value - x.value), empty: 'Nobody ran into a limit in this time.' }),
      often('Refused', [['Over a limit', limited.filter((c) => !['line', 'note', 'come', 'did'].includes(c.slice(8)))], ['Connections to games turned down', 'lines refused']], { note: `in every ${one}`, empty: 'Nobody was refused in this time.' }))),
    section('Pages that could not keep up', {}, grid(
      often('Snapshots skipped', [['Skipped', 'snapshots skipped']], { note: `in every ${one}. A page whose line is slow is sent fewer of the messages that say where the trucks are`, empty: 'None: every page took what it was sent.' }),
      often('Pages hung up on', [['Hung up on', 'pages hung up on']], { note: `in every ${one}. Too slow, silent, or not speaking as the game does`, empty: 'None in this time.' }))),
    section('Files and disk', {}, grid(
      chart('Size of the files', [{ name: 'Record of activity (activity.db)', points: g('file activity') }, { name: 'Accounts and tracks (low-range.db)', points: g('file store') }], { note: 'with what is waiting to be written into them', format: megabytes }),
      chart('Room left on the disk', [{ name: 'Free', points: g('disk free') }], { format: megabytes, area: true }),
      total(m, 'notes dropped') > 0 && often('Notes left out of the record', [['Left out', 'notes dropped']], { note: `in every ${one}. More went on than could be written down` }))),
  ];
}

function servers(m, turns, since) {
  const list = [...m.servers].filter((s) => s.started).sort((a, b) => b.started - a.started), lost = turns.filter((e) => e.type === 'worker lost');
  return section('Starts and versions', { note: 'Every server that measured something in this time, the latest first. An update starts one before the other ends.' }, table([
    { head: 'Version', cell: (s) => s.version || 'not given' }, { head: 'Slot', cell: (s) => s.slot || '–' }, { head: 'Started', cell: (s) => time(s.started, 'moment') }, { head: 'Ran for', num: true, cell: (s) => duration(((s.ended ?? now()) - s.started) / 1000) }, { head: 'Ended', cell: (s) => (s.ended === null ? '–' : time(s.ended, 'moment')) },
    { head: 'How', cell: (s) => { const how = ending(s, turns, since); return tag(how, { running: 'good', 'stopped without a word': 'bad' }[how] || ''); } },
  ], list, { caption: 'Servers of this time', empty: 'No server measured anything in this time.' }),
  lost.length > 0 && table([{ head: 'Worker lost', cell: (e) => time(e.at, 'moment') }, { head: 'Why', wide: true, cell: (e) => whyWords(e.data.text) || 'It did not say.' }], lost, { caption: 'Workers that were lost' }));
}

function serverErrors(ctx, errors) {
  const list = alike(errors.rows).sort((a, b) => b.times - a.times), sum = list.reduce((n, f) => n + f.times, 0);
  return section('Errors on the server', { note: list.length ? `${count(list.length, 'different error')}, ${count(sum, 'time')} in all, the most frequent first.${errors.more ? ` Out of the latest ${number(MOST)} notes; there are older ones, so pick a shorter time to be exact.` : ''} Open one to see where it came from.` : '' }, list.length ? faultList(ctx, list, 12) : empty('The server reported no error in this time.'));
}

const browser = (r) => [r.browser || 'Browser unknown', r.device && `on a ${r.device}`].filter(Boolean).join(' ');
function pages(ctx, { all, rows, errors }) {
  const LEVELS = [['light', 'light'], ['medium', 'medium'], ['high', 'high']], levels = (g) => { const n = Object.values(g).reduce((a, b) => a + b, 0), known = LEVELS.map(([id]) => id); return n ? [...known, ...Object.keys(g).filter((k) => !known.includes(k))].filter((k) => g[k]).map((k) => `${k} ${share(g[k], n)}`).join(', ') : '–'; };
  const enough = rows.filter((r) => r.visits >= FEW), shown = enough.slice(0, KINDS), of = (what) => [{ name: 'All visits', spread: all[what] }, ...shown.map((r) => ({ name: browser(r), spread: r[what] }))], hidden = rows.length - shown.length;
  const about = 'The bar goes from the lowest tenth of the visits to the highest, the dot is the middle one.';
  return [
    section('How the game ran in browsers', { note: rows.length ? `From ${count(all.visits, 'visit')} in this time. ${about} The graphics level differs from one kind of device to another, and with it the work: see the table before comparing.${hidden > 0 ? ` The charts leave out ${count(hidden, 'kind')} with fewer than ${FEW} visits or beyond the ${KINDS} most common.` : ''}` : '' }, rows.length ? [grid(
      spread({ title: 'Frame rate', note: 'pictures a second; more is better, 60 is smooth', rows: of('fps'), format: (v) => number(v) }),
      spread({ title: 'Loading', note: 'until the game could be driven; less is better', rows: of('loaded'), format: millis }),
      spread({ title: 'Delay to the server', note: 'there and back; less is better', rows: of('delay'), format: (v) => millis(Math.round(v)) })),
    table([{ head: 'Browser', cell: browser }, { head: 'Visits', num: true, cell: (r) => number(r.visits) }, { head: 'Of all', num: true, cell: (r) => share(r.visits, all.visits) }, { head: 'Frame rate, middle', num: true, cell: (r) => number(r.fps?.mid) }, { head: 'Loading, middle', num: true, cell: (r) => millis(r.loaded?.mid) }, { head: 'Delay, middle', num: true, cell: (r) => millis(Math.round(r.delay?.mid ?? NaN)) }, { head: 'Graphics level', cell: (r) => levels(r.graphics) }], rows, { caption: 'Visits by browser and device' })] : empty('No page told how it ran in this time.', 'Pages tell it by themselves while somebody has the game open.')),
    section('Errors in pages', { note: errors.length ? 'What went wrong in the players\' browsers, the most frequent first. Players counts who had it, not how often.' : '' }, table([
      { head: 'What it said', wide: true, cell: (e) => e.text || 'An error without a word' }, { head: 'Times', num: true, cell: (e) => number(e.count) }, { head: 'Players', num: true, cell: (e) => number(e.players) }, { head: 'First', cell: (e) => time(e.first, 'moment') }, { head: 'Latest', cell: (e) => time(e.last) },
    ], errors, { caption: 'Errors in pages', empty: 'No page reported an error in this time.' })),
  ];
}

function record({ size, most, days, oldest, rows }, status) {
  return section('The record itself', { note: `All of this is read from activity.db. What is older than ${count(days, 'day')} is deleted by itself (ACTIVITY_DAYS), and the oldest goes sooner when the file reaches ${bytes(most)}. Measurements stay for ${KEPT} days.` },
    meter({ value: size / most, label: 'Size', text: `${bytes(size)} of ${bytes(most)}` }),
    facts([['Goes back to', oldest === null ? 'nothing is on record yet' : time(oldest, 'moment')], ['Kept for', count(days, 'day')], ['Left out since the start', status?.dropped ? `${number(status.dropped)} notes` : 'nothing'], ...Object.entries(rows).map(([k, n]) => [FILES[k] || k, number(n)])]));
}

export default {
  title: 'Server',
  range: true,
  show(root, ctx) {
    // What was asked for goes along with the answer, for the charts have to know how far to reach.
    const measure = async () => { const asked = ctx.span(KEPT), [m, turns, f] = await Promise.all([ctx.ask('metrics', asked), noted(ctx), ctx.ask('facts')]); return { asked, m, ...turns, f }; };
    const short = ctx.range === '1h' || ctx.range === '24h', parts = [];
    const until = el('span.note', { role: 'status' }), jump = el('nav.jump', { 'aria-label': 'Parts of this page' });
    // Not links: the address after the # is that of the page.
    const parted = () => jump.replaceChildren(...[...root.querySelectorAll('.card > header h2')].map((h) => { h.tabIndex = -1; return el('button', { type: 'button', 'data-key': `jump ${h.textContent}`, onclick: () => { h.focus({ preventScroll: true }); h.closest('.card').scrollIntoView({ block: 'start' }); } }, h.textContent); }));
    const load = (get, draw) => { const box = ctx.load(get, (r) => { queueMicrotask(parted); return draw(r); }); parts.push(box); return box; };
    const again = () => { for (const p of parts) p.reload(); };
    root.append(
      filters(el('button', { type: 'button', 'data-key': 'again', onclick: again }, 'Load again'), until), jump,
      load(measure, ({ asked, m, errors, turns, f }) => {
        until.textContent = `Up to ${ctx.range === '1h' || ctx.range === '24h' ? clock(asked.to) : moment(asked.to)}${short ? ', renewed every minute while nobody is reading a chart' : ''}.`;
        return [measured(ctx, m, asked), servers(m, turns.rows, f.oldest ?? Infinity), serverErrors(ctx, errors)];
      }),
      load(() => ctx.ask('pages', ctx.span()), (r) => pages(ctx, r)),
      load(() => ctx.ask('facts'), (f) => record(f, ctx.status)),
    );
    // A chart that is drawn anew forgets where the reader was in it, and what was folded out folds in again: so not while somebody is at it.
    if (short) ctx.every(60, () => { if (!root.querySelector('.read:hover, .read:focus, details[open]') && !String(getSelection())) return Promise.all(parts.map((p) => p.reload())); });
  },
};
