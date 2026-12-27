// The games there were, and each of them with its drivers, runs, matches, events and map. See app.js for what a page gets.
import { el, section, grid, tiles, facts, filters, choice, fold, table, tag, robotTag, empty, notice, number, outOf, sum, count, share, duration, distance, speed, lap, time, full, vehicle, trackKind, trackName, laneName, playerName, whyWords, outcomeWords, eventTone, now } from '../kit.js';
import { COLUMNS as C, who, track, ends, said, sign, driveColumns, runColumns, paged, overTime, playerPick, gameMap } from '../rows.js';

// --- all of them

/** Picks a track that was driven in this time into the param `track`, as 'lab:steps'. */
function trackPick(ctx) {
  const at = ctx.params.track || '', kind = at.slice(0, at.indexOf(':')), id = at.slice(kind.length + 1);
  return ctx.load(() => ctx.ask('tracks', ctx.span()), ({ rows }) => {
    const names = rows.map(trackName), options = rows.map((r, i) => [r.key, `${names[i]}${names.indexOf(names[i]) !== names.lastIndexOf(names[i]) ? ` (${[trackKind(r), r.id].filter(Boolean).join(' ')})` : r.kind === 'shared' ? ' (shared)' : ''}`]).sort((a, b) => a[1].localeCompare(b[1], 'en'));
    if (at && !rows.some((r) => r.key === at)) options.unshift([at, trackName({ kind, id })]);
    return ctx.pick('track', 'Track', [['', 'All tracks'], ...options]);
  });
}

function all(root, ctx) {
  const { track: on = '', player = '' } = ctx.params, some = on || player;
  // The sums are of all games, so they are not shown while the list is of some.
  if (!some) root.append(overTime(ctx, (t, chart) => (!t.games && !t.drives ? [] : [             // the list says so
    tiles([
      { label: 'Games made', value: number(t.games) },
      { label: 'Drives in games', value: number(t.online), note: t.drives > 0 && `${share(t.online, t.drives)} of all drives` },
      { label: 'Drives alone', value: number(t.alone), note: 'without a game' },
    ]),
    grid(chart('Games made', [['Games', 'games']], { empty: 'No game was made in this time.' }),
      chart('Drives', [['In a game', 'online'], ['Alone', 'alone']], { note: 'A drive is one player with one vehicle, from beginning to end. What somebody drives alone counts as told by their page.', empty: 'Nobody drove in this time.' })),
  ])));
  const columns = [
    { head: 'Game', title: 'The code that players join it with', cell: (g) => [ctx.toGame(g.id, g.code || 'game'), g.robot && robotTag()] },
    { head: 'Made', cell: (g) => time(g.started, 'moment') },
    { head: 'Track', cell: (g) => track(ctx, g) },
    { head: 'Made by', cell: (g) => (g.player ? ctx.toPlayer(g.player, g.maker) : null) },
    { head: 'At once', num: true, title: 'The most drivers there were at one time, of the places there were', cell: (g) => [outOf(g.most, g.places), g.mixed && el('span.note', ' with robots')] },
    { head: 'Drives', num: true, title: 'Whoever comes back later or changes the vehicle begins another drive', cell: (g) => number(g.drives) },
    { head: 'Lasted', num: true, cell: (g) => (g.ended === null ? null : duration((g.ended - g.started) / 1000)) },
    { ...C.wheel, title: 'The time of all drivers added up, standing still included' },
    { ...C.distance, title: 'Of all drivers together' },
    { head: 'Why it ended', wide: true, cell: (g) => (g.why === 'failed' ? tag(whyWords(g.why), 'bad') : ends(g)) },
  ];
  root.append(filters(trackPick(ctx), playerPick(ctx, (p) => p.online > 0), some && el('a', { href: ctx.href('games') }, 'Show all games')), section(some ? 'The games that fit' : 'All games', { note: 'The newest first, by when they were made.' }, ctx.table(columns, 'games', { ...ctx.span(), track: on, player }, {
    caption: 'Games, the newest first',
    empty: some ? empty('No game in this time fits.', 'Pick a longer time, or take a filter away.') : empty('No game was made in this time.', 'Pick a longer time above. Whoever drives alone needs no game: they are under Players and Tracks.'),
  })));
}

// --- one of them

const SMALL = ['start', 'transfer', 'lock', 'tyres', 'gearbox', 'abs'];      // what a driver does all the time
const REFRESH = 15;              // seconds between two looks at a game that is going on

/** How far into the game: 0:34, 12:05, 1:02:09. */
const into = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), two = (n) => String(n).padStart(2, '0'), h = Math.floor(s / 3600); return `${h ? `${h}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${two(s % 60)}`; };
const cleared = (runs) => runs.filter((r) => r.outcome === 'cleared').length;
/** Lists of what has the same key, in the order they come. */
const by = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); if (m.has(k)) m.get(k).push(x); else m.set(k, [x]); } return [...m.values()]; };

/** Each driver with all their drives in this game added up. */
function drivers(ctx, { drives, runs }, state) {
  const rows = by(drives, (d) => d.player || d.id).map((list) => {
    const mine = new Set(list.map((d) => d.id)), last = list.at(-1);
    const theirs = runs.filter((r) => mine.has(r.drive));
    return { ...last, started: list[0].started, list, runs: theirs.length, cleared: cleared(theirs), ...Object.fromEntries(['seconds', 'moving', 'metres', 'recoveries', 'over', 'edges'].map((k) => [k, sum(list, k)])), top: Math.max(...list.map((d) => d.top)) };
  });
  const several = rows.some((d) => d.list.length > 1);
  return [table([
    { head: 'Driver', cell: (d) => who(ctx, d) },
    several && { head: 'Drives', num: true, title: 'Whoever comes back later or changes the vehicle begins another drive', cell: (d) => number(d.list.length) },
    C.wheel, C.moving, C.distance,
    { head: 'Speed', num: true, title: 'On average, while the truck was moving', cell: (d) => (d.moving >= 10 ? speed(d.metres / d.moving * 3.6) : null) },
    C.top, C.recoveries, C.oftenRecovered, C.over,
    { head: 'Over the edge', num: true, cell: (d) => number(d.edges) },
    C.cleared,
    { ...C.vehicle, cell: (d) => [...new Set(d.list.map(vehicle))].join('; then ') },
    C.ends,
  ].filter(Boolean), rows, { caption: 'Drivers with their totals', empty: 'Nobody drove in this game.' }), several && fold(state, 'drives', 'Each drive by itself', table(driveColumns(ctx, { person: true, where: false, how: false }), drives, { caption: 'Drives, in the order they began' }))];
}

/** Lane by lane: who was how fast there, and with what. Only times in the same lane say anything about each other. */
function lanes(ctx, runs) {
  const rows = by([...runs].sort((a, b) => a.zone - b.zone), (r) => r.zone).flatMap((lane) => {
    const list = by(lane, (r) => `${r.player || r.drive} ${r.car} ${r.kit}`).map((mine) => ({ ...mine[0], mine, best: mine.filter((r) => r.outcome === 'cleared').sort((a, b) => a.time - b.time)[0] || null })).sort((a, b) => (a.best?.time ?? Infinity) - (b.best?.time ?? Infinity) || b.mine.length - a.mine.length), first = list[0].best;
    return list.map((r, i) => ({ ...r, first, top: !i }));
  });
  return table([
    { head: 'Lane', wide: true, cell: laneName },
    { head: 'Driver', cell: (r) => who(ctx, r) },
    { head: 'Best time', num: true, title: 'Of the runs that were cleared', cell: (r) => lap(r.best?.time) },
    { head: 'Behind the first', num: true, title: 'Behind the fastest of this lane in this game', cell: (r) => (!r.best ? null : r.best === r.first ? 'fastest' : `+${lap(r.best.time - r.first.time)}`) },
    { head: 'Cleared', num: true, title: 'Of the runs that came to an end', cell: (r) => outOf(cleared(r.mine), r.mine.length) },
    { head: 'Recoveries in best', num: true, title: 'In the run with the best time', cell: (r) => (r.best ? number(r.best.recoveries) : null) },
    C.vehicle,
  ], rows, { caption: 'Best times by lane, the fastest first', mark: (r) => (r.top ? 'begins' : '') });
}

/** Every match: what it was, and its table with names in place of drives. */
function matches(ctx, { game, drives, runs, events }) {
  const drive = new Map(drives.map((d) => [d.id, d])), list = [];
  for (const e of events) if (e.type === 'match begun') list.push({ begun: e, over: null }); else if (e.type === 'match over') { const open = list.at(-1); if (open && !open.over) open.over = e; else list.push({ begun: null, over: e }); }
  return list.map(({ begun, over }, i) => {
    const d = begun?.data || {}, rounds = d.rounds ?? over?.data.rounds;
    const about = [rounds && count(rounds, 'round'), d.players && count(d.players, 'player'), begun && `began ${into(begun.at - game.started)} into the game`, Number.isInteger(d.lane) && d.lane >= 0 && `first lane: ${laneName(runs.find((r) => r.zone === d.lane) || { zone: d.lane })}`].filter(Boolean).join(', ');
    // Who has as many points stands on the same place.
    const rows = (Array.isArray(over?.data.table) ? over.data.table : []).map((r) => ({ ...r, place: 1 + over.data.table.filter((x) => x.points > r.points).length, by: drive.get(r.drive) }));
    return el('div.match', list.length > 1 && el('h3', `Match ${number(i + 1)}`), about && el('p.note', `${about}.`), over ? table([
      { head: 'Driver', cell: (r) => (r.by ? who(ctx, { ...r.by, robot: r.by.robot || r.robot }) : r.robot ? 'A robot' : 'Somebody not on record') },
      { head: 'Place', num: true, cell: (r) => number(r.place) },
      { head: 'Points', num: true, title: '5, 3 and 2 for the first three of a round, 1 for whoever else tried', cell: (r) => number(r.points) },
      { head: 'Tries', num: true, title: 'In all rounds', cell: (r) => number(r.tried) },
      { head: 'Whole eggs', num: true, title: 'Eggs that were still whole at the finish, from the best run of each round', cell: (r) => number(r.whole) },
      { head: 'Vehicle', wide: true, cell: (r) => (r.by ? vehicle(r.by) : null) },
    ], rows, { caption: `Match ${i + 1}, the winner first`, empty: 'The table of this match is not on record.' }) : el('p.empty', game.ended === null && i === list.length - 1 ? 'It has not come to an end yet.' : 'It was broken off: there is no result.'));
  });
}

/** A timed run in words. */
const ran = (r) => sign(`${r.outcome === 'cleared' ? `cleared ${laneName(r)} in ${lap(r.time)}` : `${outcomeWords(r.outcome)} in ${laneName(r)} after ${lap(r.time)}`}${r.recoveries ? `, with ${count(r.recoveries, 'recovery', 'recoveries')}` : ''}`, r.outcome === 'cleared' ? 'good' : 'warn');

/** What happened, one thing after another, with the runs among it. state: what is picked, kept while the page draws itself again. */
function timeline(ctx, { game, drives, runs, events, more }, state) {
  const people = by(drives, (d) => d.player || d.id).map((l) => l.at(-1)), of = new Map(drives.map((d) => [d.id, d.player || d.id]));
  const list = [...events, ...runs.map((r) => ({ ...r, type: 'run' }))].sort((a, b) => a.at - b.at), box = el('div');
  const draw = () => {
    const fit = list.filter((e) => (state.what === 'all' || (state.what === 'bad' ? e.type === 'run' ? e.outcome !== 'cleared' : eventTone(e.type) || e.type === 'recovered' : !SMALL.includes(e.type))) && (!state.who || of.get(e.drive) === state.who)), { rows, more: next } = paged(fit, state, `rows ${state.what} ${state.who}`);
    box.replaceChildren(table([
      { head: 'Into the game', cell: (e) => el('time', { datetime: new Date(e.at).toISOString(), title: full(e.at) }, into(e.at - game.started)) },
      { head: 'Who', cell: (e) => who(ctx, e) },
      { head: 'What happened', wide: true, cell: (e) => (e.type === 'run' ? ran(e) : said(e)) },
    ], rows, { caption: 'What happened, from the beginning on', more: next, empty: list.length ? 'Nothing like that happened. Pick something else above.' : 'Nothing has happened yet.' }));
  };
  draw();
  return [filters(
    choice('what', 'What', [['main', 'What matters'], ['bad', 'Only what went wrong'], ['all', 'Everything, also switches and starts']], state.what, (v) => { state.what = v; draw(); }),
    people.length > 1 && choice('who', 'Driver', [['', 'All'], ...people.map((d) => [d.player || d.id, playerName(d.name)])], state.who, (v) => { state.who = v; draw(); }),
  ), more && el('p.note', 'The game has more events than are shown here: these are the first 1,000.'), runs.length >= 1000 && el('p.note', 'Of the timed runs, the first 1,000 are shown.'), box];
}

/** The map. It stays while the page draws itself again, or whoever looks closely at something would lose the place. So it is as old as it says, until the game is over and it is made for good. */
function ways(ctx, game) {
  const box = el('div'), until = el('span'), draw = () => { until.replaceChildren('Up to ', time(now(), 'full')); box.replaceChildren(gameMap(ctx, game)); };
  draw();
  return section('Where they drove', { note: game.ended === null && until, side: game.ended === null && el('button', { type: 'button', onclick: draw }, 'Draw it again, up to now') }, box);
}

/** Why it is over, in a sentence, and what to make of it. */
function ending(ctx, game, events) {
  if (game.ended === null) return null;
  const broke = events.find((e) => e.type === 'game failed');
  if (game.why === 'failed' || broke) return notice('This game ended because something in it broke. Its drivers were sent out. Look at the errors of that time, and report the fault with what is written there.', { tone: 'bad', detail: broke?.data.text || '', action: el('a', { href: ctx.href('activity', { type: 'error', range: 'all' }) }, 'Errors on the server') });
  if (game.why === 'server lost') return notice('This game ended because the server stopped without a word: it crashed, or the machine went down. When it stopped is known to about twenty seconds only. The server\'s log says more.');
  return null;
}

function one(root, ctx) {
  const { id } = ctx.params, state = { what: 'main', who: '' }, back = { href: ctx.href('games'), text: 'All games' }; let open = false, map = null;
  ctx.heading('Game', back);
  const box = ctx.load(() => ctx.ask('game', { id }), (a) => {
    if (!a) return section('', {}, empty('This game is not on record.', `It was more than ${ctx.status?.days || 90} days ago, or the link is not whole. Look for it under Games.`));
    const { game: g, drives, runs, events } = a, people = drives.filter((d) => g.robot || ctx.robots || !d.robot), robots = drives.length - people.length, mine = new Set(people.map((d) => d.id)), theirs = runs.filter((r) => mine.has(r.drive)), over = open && g.ended !== null;
    open = g.ended === null; if (!map || over) map = ways(ctx, g);
    ctx.heading(`Game ${g.code} on ${trackName(g)}`, back);
    const games = matches(ctx, a);
    return [
      ending(ctx, g, events),
      tiles([
        { label: open ? 'Going on for' : 'Lasted', value: duration(((g.ended ?? now()) - g.started) / 1000), note: open ? 'it is still open' : whyWords(g.why) },
        { label: 'Drivers', value: number(new Set(people.map((d) => d.player || d.id)).size), note: `${number(g.most)} at once${g.mixed ? ', robots included' : ''}, of ${count(g.places, 'place')}` },
        { label: 'At the wheel', value: duration(sum(people, 'seconds')), note: 'all drivers added up' },
        { label: 'Distance', value: distance(sum(people, 'metres')), note: 'all drivers added up' },
        { label: 'Timed runs cleared', value: share(cleared(theirs), theirs.length), note: theirs.length ? outOf(cleared(theirs), theirs.length) : 'none was driven to an end' },
      ]),
      section('About the game', { note: robots > 0 && `Without the ${count(robots, 'drive')} of robots. That holds for the figures above, but not for how many were there at once; the tables below have them all.` }, facts([
        ['Track', track(ctx, g)], ['Made by', g.player ? ctx.toPlayer(g.player, g.maker) : 'nobody on record', g.robot && robotTag()],
        ['Began', time(g.started, 'full')], ['Ended', g.ended === null ? 'going on' : time(g.ended, 'full')], !open && ['Why it ended', whyWords(g.why) || 'not on record'],
        ['Who could come', g.listed ? 'everybody: it was in the list of open games' : 'only who had the code'], ['Contact', g.contact ? 'trucks can touch' : 'trucks go through each other'], ['Game mods', g.mods.length ? g.mods.join(', ') : 'none'],
      ])),
      section('Drivers', { note: `They were there for different lengths of time: to compare them, look at the shares and at what is given for 10 minutes.${g.drives > drives.length ? ` Of ${number(g.drives)} drives, the first ${number(drives.length)} are here.` : ''}` }, drivers(ctx, a, state)),
      games.length > 0 && section(games.length > 1 ? 'Matches' : 'Match', {}, games),
      runs.length > 0 && section('Best times by lane', { note: 'Only times in the same lane can be compared, and another vehicle or upgrade makes a difference.' }, lanes(ctx, runs), fold(state, 'runs', 'Each run by itself', (({ rows, more }) => table(runColumns(ctx, { where: false }), rows, { more, caption: 'Timed runs, in the order they were driven' }))(paged(runs, state, 'runs')))),
      map,
      section('What happened', {}, timeline(ctx, a, state)),
    ];
  });
  root.append(box);
  ctx.every(REFRESH, () => { if (open && getSelection().isCollapsed) return box.reload(); });
}

export default {
  title: 'Games',
  range: (params) => !params.id,
  show(root, ctx) { if (ctx.params.id) one(root, ctx); else all(root, ctx); },
};
