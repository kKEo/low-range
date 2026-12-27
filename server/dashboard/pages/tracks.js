// Where was driven, and each track with its lanes, its versions and a map. See app.js for what a page gets.
//   #tracks                          all tracks: ?sort=… ?sorts=lab … ?q=…
//   #tracks?kind=lab&id=steps        one of them: ?version=2 or all, ?drive=… for the way of a single drive
import { el, section, grid, filters, tiles, empty, table, number, sum, percent, share, count, duration, distance, lap, time, compact, trackName, kindTag, laneName } from '../kit.js';
import { bars, meter } from '../charts.js';
import { routeMap } from '../map.js';
import { COLUMNS as C, driveColumns, driveMap, inTen, MOST_WAYS, TOLD } from '../rows.js';

const ENOUGH = 10;               // timed runs from which it says something how many were cleared
const OWN = 'Labs that players have only in the browser';
const nameOf = (r) => (r.kind === 'own' ? OWN : trackName(r));
const RUN = 'A run counts once it is over: in the finish, or on the roof. One that the driver broke off to begin again is not on record.';

const SORTS = [['', 'Most drives', (r) => r.drives], ['time', 'Longest driven', (r) => r.seconds], ['drivers', 'Most drivers', (r) => r.drivers], ['last', 'Driven last', (r) => r.last], ['hard', 'Fewest runs cleared', (r) => (r.runs >= ENOUGH ? 1 - r.cleared / r.runs : -1)], ['recovered', 'Most recoveries for the time', (r) => Number(inTen(r.recoveries, r.seconds) ?? -1)]];
const SORTED = [['', 'All tracks'], ['world', 'The open world'], ['lab', 'Labs of the game'], ['shared', 'Shared tracks'], ['own', 'Only in the browser']];

// --- all of them

function all(root, ctx) {
  const { q = '', sort = '', sorts = '' } = ctx.params;
  root.append(filters(ctx.pick('sorts', 'Which', SORTED), ctx.pick('sort', 'First', SORTS.map(([id, name]) => [id, name])), ctx.search('q', 'Name', 'steps'), (q || sorts) && el('a', { href: ctx.href('tracks', { sort }) }, 'Show all tracks')), ctx.load(() => ctx.ask('tracks', ctx.span()), ({ rows }) => {
    if (!rows.length) return section('', {}, empty('Nobody drove anywhere in this time.', 'Pick a longer time above, or come back once somebody has driven.'));
    const by = (SORTS.find(([id]) => id === sort) || SORTS[0])[2], like = q.toLowerCase(), list = rows.filter((r) => (!sorts || r.kind === sorts) && (!q || nameOf(r).toLowerCase().includes(like))).sort((a, b) => by(b) - by(a));
    const of = (k) => sum(list, k), linked = (r) => ({ name: nameOf(r), href: ctx.href('tracks', { kind: r.kind, id: r.id }) });
    const timed = list.filter((r) => r.runs >= ENOUGH && r.kind !== 'own').sort((a, b) => a.cleared / a.runs - b.cleared / b.runs);
    if (!list.length) return section('', {}, empty('No track fits what you asked for.', 'Take a filter away, or pick a longer time.'));
    return [
      tiles([{ label: 'Tracks driven on', value: number(list.length) }, { label: 'Drives', value: compact(of('drives')), note: `${share(of('online'), of('drives'))} in games` }, { label: 'At the wheel', value: duration(of('seconds')) }, { label: 'Distance', value: distance(of('metres')) }, { label: 'Timed runs', value: compact(of('runs')), note: of('runs') ? `${share(of('cleared'), of('runs'))} cleared` : '' }]),
      grid(section('', {}, bars({ title: 'Time at the wheel', note: 'by track, all drivers together', rows: list.filter((r) => r.seconds > 0).sort((a, b) => b.seconds - a.seconds).map((r) => ({ ...linked(r), value: r.seconds })), format: duration, most: 8 })),
        section('', {}, bars({ title: 'Share of timed runs cleared', note: `hardest first, tracks with ${ENOUGH} runs or more`, rows: timed.map((r) => ({ ...linked(r), value: r.cleared / r.runs, note: `of ${number(r.runs)}` })), format: percent, whole: 1, most: 8, empty: 'No track had enough timed runs in this time. Runs are timed in labs with a finish.' }))),
      section(q || sorts ? count(list.length, 'track') : 'All tracks', { note: `Counted by drives that began in the time picked above. ${RUN}` }, table([
        { head: 'Track', cell: (r) => [el('a', { href: linked(r).href }, nameOf(r)), r.kind !== 'own' && kindTag(r)] },
        { head: 'Drives', num: true, cell: (r) => number(r.drives) }, { head: 'Drivers', num: true, title: 'Different players', cell: (r) => number(r.drivers) },
        C.wheel, C.distance,
        { head: 'Runs', num: true, title: RUN, cell: (r) => (r.runs ? number(r.runs) : null) }, { head: 'Runs cleared', num: true, title: 'Share of the runs that got to the finish', cell: (r) => share(r.cleared, r.runs) },
        C.oftenRecovered, C.oftenOver,
        { head: 'Last driven', cell: (r) => time(r.last) },
      ], list, { caption: 'Tracks' }), el('p.note', '"–" stands where too little was driven to say.')),
    ];
  }));
}

// --- one of them

function one(root, ctx) {
  const { kind, id = '', version = '', drive = '' } = ctx.params, own = kind === 'own', world = kind === 'world', back = { href: ctx.href('tracks'), text: 'All tracks' };
  ctx.heading(own ? OWN : trackName({ kind, id }), back);
  root.append(ctx.load(async () => {
    const time = ctx.span(), first = await ctx.ask('track', { kind, id, ...time });
    if (!first || own) return { t: first, of: null, first };
    if (first.versions.length < 2) return { t: first, of: world ? first.version : null, first };      // players may all have driven a world of their own making
    if (version === 'all') return { t: first, of: null, first };
    // Each version is ground of its own. So it is one of them unless all are asked for: the open world as it was made, or else the newest that was driven.
    const of = /^\d+$/.test(version) ? Number(version) : world ? Math.min(...first.versions.map((v) => v.version)) : Math.max(...first.versions.map((v) => v.version));
    return { t: await ctx.ask('track', { kind, id, ...time, version: of }), of, first };
  }, ({ t, of, first }) => {
    if (!t) return section('', {}, empty('Nobody drove here, as far as the record goes back.', 'The address may be wrong, or it is longer ago than activity is kept.'));
    if (!own) ctx.heading(trackName({ ...t, version: 0 }), back);
    const { totals: s } = t, called = (v) => (world ? (v ? 'Changed in the browser' : 'As it was made') : `Version ${v}`), runs = t.lanes.reduce((n, l) => n + l.attempts, 0), cleared = t.lanes.reduce((n, l) => n + l.cleared, 0), laned = !own && t.lanes.length > 0;
    const newest = Math.max(...first.versions.map((v) => v.version)), usual = world ? 0 : newest, drives = `${of === null ? '' : world ? `in the world ${of ? 'as players changed it' : 'as it was made'}, ` : `on version ${of}, `}in the time picked above`;
    const where = own ? 'Each of these labs is another one, and the server has none of them. So the drives are listed, but there are no lanes and no common map.' : of === null && first.versions.length > 1 ? (world ? 'The world as it was made and as players changed it, together. The map shows it as it was made.' : `All versions together. The ground and the lanes may differ from one to the next; the map shows the ground of version ${t.version}.`) : '';
    const pick = !own && first.versions.length > 1 && filters(ctx.pick('version', world ? 'Which' : 'Version', [['', `${called(usual)}${world ? '' : ' (newest)'}`], ...first.versions.filter((v) => v.version !== usual).map((v) => [String(v.version), called(v.version)]), ['all', world ? 'Both together' : 'All versions together']]));
    return [
      pick, (where || pick || (world && of > 0)) && el('p.note', where || `Everything below is of ${world ? `the open world ${of ? 'as players changed it' : 'as it was made'}` : `version ${of}`}: ${number(s.drives)} of ${count(first.totals.drives, 'drive')} here in this time.`),
      tiles([{ label: 'Drives', value: compact(s.drives), note: s.drives ? `${number(s.online)} in games, ${number(s.alone)} alone` : '' }, { label: 'Drivers', value: number(s.drivers), note: 'different players' }, { label: 'At the wheel', value: duration(s.seconds), note: s.drives ? `${duration(s.seconds / s.drives)} a drive` : '' }, { label: 'Distance', value: distance(s.metres) },
        laned && { label: 'Runs cleared', value: share(cleared, runs), note: `of ${count(runs, 'timed run')}` }, { label: 'Recoveries in 10 min', value: inTen(s.recoveries, s.seconds) ?? '–', note: 'at the wheel' }, { label: 'Rolled over in 10 min', value: inTen(s.over, s.seconds) ?? '–', note: 'at the wheel' }]),
      drive ? driveMap(ctx) : !own && s.drives > 0 && map(ctx, t, of, drives),
      !own && !world && lanes(t, drives),
      section('Latest drives', { note: `${s.drives > t.drives.length ? `The latest ${number(t.drives.length)} of ${number(s.drives)}` : 'All of them'}, ${drives}. ${TOLD}` }, table(driveColumns(ctx, { person: true, where: false, mapped: true }), t.drives, { caption: 'Latest drives', empty: 'Nobody drove here in this time. Pick a longer time above.', mark: (d) => (d.id === drive ? 'chosen' : '') })),
      !own && first.versions.length > 1 && section(world ? 'The world as it was made, and changed' : 'Versions', { note: 'All drives that are on record, whatever time is picked above.' }, table([{ head: world ? 'Which' : 'Version', cell: (v) => el('a', { href: ctx.href('tracks', { kind, id, version: v.version === usual ? '' : v.version }) }, called(v.version)) }, { head: 'Drives', num: true, cell: (v) => number(v.drives) }, { head: 'Last driven', cell: (v) => time(v.last) }], first.versions, { caption: 'Versions' })),
    ];
  }));
}

/** The latest ways over each other. */
function map(ctx, t, of, drives) {
  const { kind, id } = t, version = of ?? (kind === 'world' ? 0 : t.version);
  return section('Where they drove', { note: `The way of ${t.totals.drives > MOST_WAYS ? `the latest ${MOST_WAYS} drives` : 'each drive'} ${drives}.` }, ctx.load(() => ctx.ask('routes', { kind, id, version: of, ...ctx.span(), limit: MOST_WAYS }), (routes) => routeMap(ctx, { routes, track: { kind, id, version, name: trackName({ ...t, version: 0 }) }, mode: 'track' })));
}
/** Of a track with finishes, which the open world has not. */
function lanes(t, drives) {
  if (!t.lanes.length) return section('Lanes', {}, empty('No timed run was driven to its end in this time.', 'A track has them where a start has a finish. If this one does, pick a longer time above.'));
  return section('Lanes', { note: `Timed runs, ${drives}. ${RUN} Every run counts the same, so somebody who drives a lane often weighs more. Best and median time are of the cleared runs.` }, table([
    { head: 'Lane', wide: true, cell: laneName }, { head: 'Runs', num: true, cell: (l) => number(l.attempts) },
    { head: 'Cleared', cell: (l) => meter({ value: l.cleared / l.attempts, text: `${share(l.cleared, l.attempts)} (${number(l.cleared)})`, warn: 2, bad: 2 }) },
    { head: 'Best', num: true, cell: (l) => lap(l.best) }, { head: 'Median', num: true, title: 'Half of the cleared runs were faster', cell: (l) => lap(l.median) },
    { head: 'Recoveries in 100 runs', num: true, title: 'How often the driver had the truck put on its wheels, so that lanes can be compared', cell: (l) => number(l.recoveries / l.attempts * 100, 1) },
  ], t.lanes, { caption: 'Lanes' }));
}

export default {
  title: 'Tracks',
  range: true,
  show(root, ctx) { if (ctx.params.kind) one(root, ctx); else all(root, ctx); },
};
