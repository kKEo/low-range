// What several pages show alike: who it was, drives, runs and events as columns of a table, charts of what went on by the hour or
// day, the filter by player, and the map of a game or a drive. For ctx see app.js.
import { el, section, tag, robotTag, kindTag, number, outOf, share, duration, distance, speed, lap, time, ago, vehicle, trackName, laneName, playerKind, playerName, whyWords, outcomeWords, eventName, eventWords, eventTone, ZONE, SPANS } from './kit.js';
import { timeBars } from './charts.js';
import { routeMap } from './map.js';

const LIMIT = 200;               // of the latest players, to pick one from

// --- who, and who says so

/** The player of a drive, run or event, with a link. '–' when nobody is named: it happened to a game or to the server. */
export const who = (ctx, row) => (row.player || row.name ? [ctx.toPlayer(row.player, row.name), row.robot && robotTag()] : null);

/** Did only the player's page tell this? Then no server saw it. That is so for every drive outside a game and all that belongs to it, and for errors in pages. */
const pageTold = (row) => (row.type === undefined ? !row.game : row.type === 'page error' || (!!row.drive && !row.game));
export const TOLD = 'Marked "told by the page": only the player\'s own page said so, and no server saw it. Pages can be made to say anything within what a truck can do.';
const toldTag = () => el('span.tag', { title: 'Only the player\'s own page said so; no server saw it.' }, 'told by the page');
/** The game something happened in, or that it was driven alone. */
export const place = (ctx, row) => [row.game ? ctx.toGame(row.game, 'in a game') : row.drive || row.seconds !== undefined ? 'alone ' : null, pageTold(row) && toldTag()].filter(Boolean);
/** A track with what sort it is. */
export const track = (ctx, row) => [ctx.toTrack(row), kindTag(row)];

/** Why a game or drive ended, for a column that is about nothing else. */
export const ends = ({ ended, why }) => (ended === null ? tag('going on', 'good') : whyWords(why) || 'not on record');

/** How often in ten minutes, or null when there were too few of them to say: three recoveries in one minute are not thirty in ten. */
const FEW = 300;
export const inTen = (n, seconds) => (seconds >= FEW ? number(n / seconds * 600, 1) : null);

// --- columns for table()

/** What there is to say of a drive, or of several added up: the same words and units wherever they are listed. A page may give one another title. */
const TEN = 'In ten minutes at the wheel, so that those who drove for different lengths of time can be compared. Not where it was less than five';
export const COLUMNS = {
  wheel: { head: 'At the wheel', num: true, title: 'Standing still included, but not the time the page was away', cell: (d) => duration(d.seconds) },
  moving: { head: 'Moving', num: true, title: 'Which part of that time the truck was moving', cell: (d) => share(d.moving, d.seconds) },
  distance: { head: 'Distance', num: true, cell: (d) => distance(d.metres) },
  top: { head: 'Top speed', num: true, cell: (d) => speed(d.top) },
  recoveries: { head: 'Recoveries', num: true, title: 'How often the driver had the truck put on its wheels', cell: (d) => number(d.recoveries) },
  over: { head: 'Rolled over', num: true, cell: (d) => number(d.over) },
  oftenRecovered: { head: 'Recoveries in 10 min', num: true, title: TEN, cell: (d) => inTen(d.recoveries, d.seconds) },
  oftenOver: { head: 'Rolled over in 10 min', num: true, title: TEN, cell: (d) => inTen(d.over, d.seconds) },
  cleared: { head: 'Runs cleared', num: true, title: 'Of the timed runs that came to an end', cell: (d) => (d.runs ? outOf(d.cleared, d.runs) : null) },
  vehicle: { head: 'Vehicle', wide: true, cell: vehicle },
  ends: { head: 'Why it ended', wide: true, cell: ends },
};
const C = COLUMNS;

/** Drives, one a row. person: with the driver, or named: with the name used in each. where: with the track. how: whether in a game. mapped: with a link to the map of each, see driveMap(). */
export const driveColumns = (ctx, { person = false, named = false, mapped = false, where = true, how = true } = {}) => [
  person && { head: 'Driver', cell: (d) => who(ctx, d) },
  { head: 'Began', cell: (d) => time(d.started, 'moment') },
  mapped && { head: 'Map', cell: (d) => (d.points < 2 ? el('span.note', 'none') : d.id === ctx.params.drive ? tag('on the map') : el('a', { href: ctx.here({ drive: d.id }), onclick: () => { jump = true; } }, 'Show')) },
  named && { head: 'As', cell: (d) => playerName(d.name) },
  where && { head: 'Where', cell: (d) => track(ctx, d) },
  how && { head: 'How', cell: (d) => place(ctx, d) },
  C.wheel, C.moving, C.distance, C.top, C.recoveries, C.over, C.vehicle, C.ends,
].filter(Boolean);

/** Timed runs, one a row. */
export const runColumns = (ctx, { person = true, where = true } = {}) => [
  { head: 'At', cell: (r) => time(r.at, 'moment') },
  person && { head: 'Driver', cell: (r) => who(ctx, r) },
  { head: 'Lane', wide: true, cell: laneName },
  { head: 'Outcome', cell: (r) => [tag(outcomeWords(r.outcome), r.outcome === 'cleared' ? 'good' : r.outcome === 'failed' ? 'warn' : ''), r.best && el('span.tag', { title: 'The driver\'s fastest in this lane so far, in this drive or game' }, 'own best')] },
  { head: 'Time', num: true, title: 'From the start to the finish, or to where it went over', cell: (r) => lap(r.time) },
  { head: 'Recoveries', num: true, title: 'How often the driver had the truck put on its wheels in this run', cell: (r) => number(r.recoveries) },
  { head: 'Leaned', num: true, title: 'The furthest it leaned to a side', cell: (r) => `${number(Math.abs(r.roll))}°` },
  { head: 'Pitched', num: true, title: 'The furthest its nose went up or down', cell: (r) => `${number(Math.abs(r.pitch))}°` },
  where && { head: 'Where', cell: (r) => track(ctx, r) },
  where && { head: 'How', cell: (r) => place(ctx, r) },
  C.vehicle,
].filter(Boolean);

/** Words with a sign before them that says how it went: tone 'good' or 'warn'. */
export const sign = (text, tone) => el(`span${tone ? `.sign.${tone}` : ''}`, text);
/** What happened, in words. Of an error it is said where it was, for its words are a program's; what the server noted of the code can be opened. */
export function said(e) {
  const tone = eventTone(e.type), words = eventWords(e);
  return [tone === 'bad' ? [tag(eventName(e.type), 'bad'), ' ', words] : sign(words, tone), e.data?.stack && el('details.numbers', el('summary', 'Where in the code'), el('p.code', e.data.stack))];
}
/** Events, one a row. */
export const eventColumns = (ctx, { person = true } = {}) => [
  { head: 'When', cell: (e) => time(e.at, 'moment') },
  person && { head: 'Player', cell: (e) => who(ctx, e) },
  { head: 'What happened', wide: true, cell: said },
  { head: 'How', cell: (e) => place(ctx, e) },
].filter(Boolean);

// --- lists that are here in full already

/** Options for table(): `list` a hundred at a time. keep[name] remembers how many were asked for, so that they are still there after the page drew itself again. */
export function paged(list, keep, name, step = 100) {
  const next = (from) => (from < list.length ? async () => { keep[name] = from + step; return { rows: list.slice(from, from + step), more: next(from + step) }; } : null), first = Math.max(step, keep[name] || 0);
  return { rows: list.slice(0, first), more: next(first) };
}

// --- what went on, by the hour or day

/**
 * What stands above a list: the sums of the time picked, and charts of them. draw(totals, chart, unit) returns nodes.
 *   chart    (title, [[name, which of the sums], …], options for timeBars()) => a card with how many there were in each hour or day
 *   unit     'hour' or 'day'
 */
export const overTime = (ctx, draw) => ctx.load(() => ctx.ask('overview', { ...ctx.span(), zone: ZONE }), ({ step, from, to, totals, series }) => {
  const unit = step >= SPANS.day ? 'day' : 'hour';
  return draw(totals, (title, list, options) => section('', {}, timeBars({ title: `${title}, by ${unit}`, step, from, to, series: list.map(([name, key], i) => ({ name, slot: i + 1, points: series.map((b) => [b.at, b[key]]) })), ...options })), unit);
});

// --- the filter by player

/** Picks one of the latest players in this time into the param `player`. fits: (row of `players`) => is it one to offer? */
export function playerPick(ctx, fits = () => true) {
  const id = ctx.params.player || '';
  return ctx.load(async () => {
    const [{ rows, more }, one] = await Promise.all([ctx.ask('players', { ...ctx.span(), limit: LIMIT }), id ? ctx.ask('player', { id }) : null]);
    return { rows: rows.filter((r) => fits(r) && r.player !== id && r.player !== one?.player), more, one };
  }, ({ rows, more, one }) => {
    const list = rows.map((r) => [r.player, `${playerName(r.name)} (${playerKind(r.player)}, ${ago(r.last)})`]).sort((a, b) => a[1].localeCompare(b[1], 'en'));
    if (id) list.unshift([id, one ? `${playerName(one.name)} (${playerKind(one.player)})` : 'Somebody who is not on record any more']);
    return ctx.pick('player', more ? `Player, of the latest ${LIMIT}` : 'Player', [['', 'Everybody'], ...list]);
  });
}

// --- the map

export const MOST_WAYS = 200;    // on one map: as many as the record gives
let jump = false;                // somebody asked for a map that stands elsewhere on the page: go to it once it is there
const goTo = (ctx, node, tries = 90) => { if (node.isConnected) node.scrollIntoView({ block: 'start' }); else if (tries && !ctx.signal.aborted) requestAnimationFrame(() => goTo(ctx, node, tries - 1)); };
const ground = (d) => ({ kind: d.kind, id: d.track, version: d.version, name: trackName(d) });

/** The ways of a game. */
export const gameMap = (ctx, game) => ctx.load(() => ctx.ask('routes', { game: game.id, limit: MOST_WAYS }), (routes) => [
  routes.length >= MOST_WAYS && game.drives > routes.length && el('p.note', `There is room for ${number(routes.length)} drives: these are the latest of ${number(game.drives)}.`),
  routeMap(ctx, { routes, track: ground(game), mode: 'drive' }),
]);

/** The way of the drive that the page's param `drive` names, with a word on what it was; and a link that takes the map away. driveColumns() has the links that bring it. */
export function driveMap(ctx) {
  const { drive } = ctx.params, side = el('a', { href: ctx.here({ drive: '' }) }, 'Close the map');
  const box = ctx.load(() => ctx.ask('routes', { drive }), ([r]) => section('Map of a drive', { side, note: r && [ctx.toPlayer(r.player, r.name), r.game ? [' in ', ctx.toGame(r.game, 'a game')] : ' alone', ' on ', ctx.toTrack(r), ', from ', time(r.started, 'moment'), ` on, with the ${vehicle(r)}`] },
    routeMap(ctx, { routes: r ? [r] : [], track: r && ground(r), mode: 'drive' })));
  if (jump) { jump = false; goTo(ctx, box); }
  return box;
}
