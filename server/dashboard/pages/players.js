// Who came to drive, and each of them with their visits, drives, runs and events, and what to type to have them erased. See app.js for what a page gets.
import { el, section, grid, tiles, facts, filters, table, robotTag, empty, number, outOf, count, share, duration, distance, millis, time, playerKind, playerName } from '../kit.js';
import { COLUMNS as C, driveColumns, runColumns, eventColumns, paged, overTime, driveMap, inTen, TOLD } from '../rows.js';

const KINDS = {
  a: 'Signed in, or saved a track. All browsers with that account count as one player.',
  g: 'Agreed to be recognised. All visits with that browser count as one player.',
  v: 'One browser tab. Did not agree to be recognised, or was not asked: the next visit counts as somebody else.',
};
const tail = (player) => player.slice(2, 8);

// --- all of them

function all(root, ctx) {
  const { q = '' } = ctx.params;
  // The sums are of everybody, so they are not shown while the list is not.
  if (!q) root.append(overTime(ctx, (t, chart, unit) => (!t.players ? [] : [                       // the list says who was here, if anybody was
    tiles([
      { label: 'Players who drove', value: number(t.players) },
      { label: 'New among them', value: number(t.fresh), note: `${share(t.fresh, t.players)} of those who drove` },
      { label: 'Came back', value: number(t.returning), note: 'were here before this time' },
      { label: 'At the wheel', value: duration(t.seconds / t.players), note: 'each on average, in all this time' },
    ]),
    chart('Players who drove', [['New', 'fresh'], ['Came back', 'returning']], { note: `Whoever drove ${unit === 'day' ? 'on' : 'in'} several ${unit}s is counted in each of them.` }),
  ])));
  const columns = [
    { head: 'Player', cell: (p) => [ctx.toPlayer(p.player, p.name), !p.name && el('span.note', ` ${tail(p.player)}`), p.robot && robotTag()] },
    { head: 'Known as', cell: (p) => playerKind(p.player) },
    { head: 'Last seen', cell: (p) => time(p.last) },
    { head: 'First seen', title: 'Of all that is on record, not only in this time', cell: (p) => time(p.first, 'day') },
    { head: 'Visits', num: true, cell: (p) => number(p.visits) },
    { head: 'Drives in games', num: true, cell: (p) => number(p.online) },
    { head: 'Drives alone', num: true, cell: (p) => number(p.alone) },
    C.wheel, C.distance, C.oftenRecovered, C.cleared,
  ];
  root.append(filters(ctx.search('q', 'Name or id', 'also a part of it'), q && el('a', { href: ctx.href('players') }, 'Show everybody')), section(q ? 'Who was found' : 'Who was here', { note: 'Whoever was seen last comes first. Apart from the first visit, all figures are of the time picked above.' }, ctx.table(columns, 'players', { ...ctx.span(), q }, {
    caption: 'Players, the one seen last first',
    empty: q ? empty(`Nobody seen in this time goes by "${q}".`, 'Pick a longer time, or look for a shorter part of the name.') : empty('Nobody was here in this time.', 'Pick a longer time above. With a server that has just been set up, players are here as soon as they open the game.'),
  })));
}

// --- one of them

/** The line that erases a player. Only a server in containers has a slot, and with it the command that setup.sh installs. */
export const eraseLine = (player, slot) => (slot ? `low-range-admin erase ${player}` : `make admin DO="erase ${player}"`);

/** What the operator types to have a player erased. */
function erase(p, slot) {
  const command = eraseLine(p.player, slot), code = el('code.command', command), said = el('span.note', { role: 'status' });
  const copy = async () => {
    try { await navigator.clipboard.writeText(command); said.textContent = 'Copied.'; } catch {
      getSelection().selectAllChildren(code); said.textContent = 'The browser does not let this page copy. The line is marked: copy it with Ctrl+C or Cmd+C.';
    }
  };
  return section('Erase this player', {}, el('p', `If they ask for it, type this on the server${slot ? '' : ', in the folder of the game'}:`), el('div.copy', code, el('button', { type: 'button', onclick: copy }, 'Copy'), said),
    el('p.note', `It cannot be undone. Their visits, drives, runs, ways and events go; games they made and tables of matches stay, without who it was.${p.known === 'account' ? ' It is about this record only: their account and their tracks stay until they delete them in the game.' : p.known === 'visit' ? ' It is about this one tab only. Other visits of the same person cannot be found, for nothing ties them together.' : ''}`));
}

function one(root, ctx) {
  const { id, drive = '' } = ctx.params, keep = {};
  ctx.heading('Player', { href: ctx.href('players'), text: 'All players' });
  root.append(ctx.load(() => ctx.ask('player', { id }), (p) => {
    if (!p) return section('', {}, empty('This player is not on record.', `They were erased, or were here more than ${ctx.status?.days || 90} days ago, or the link is not whole. Look for the name under Players.`));
    ctx.heading(playerName(p.name), { href: ctx.href('players'), text: 'All players' });
    const t = p.totals, named = p.names.length > 1;
    const latest = (list, all, of) => (all > list.length ? `The latest ${number(list.length)} of ${number(all)} ${of}.` : '');
    const list = (name, columns, rows, caption, nothing) => { const { more, rows: first } = paged(rows, keep, name, 12); return table(columns, first, { caption, more, empty: nothing }); };
    return [
      tiles([
        { label: 'Visits', value: number(t.visits) },
        { label: 'Drives', value: number(t.drives), note: `${number(t.online)} in games, ${number(t.alone)} alone` },
        { label: 'At the wheel', value: duration(t.seconds), note: 'standing still included' },
        { label: 'Distance', value: distance(t.metres) },
        { label: 'Recoveries', value: number(t.recoveries), note: [inTen(t.recoveries, t.seconds) && `${inTen(t.recoveries, t.seconds)} in 10 min`, `rolled over ${count(t.over, 'time')}`].filter(Boolean).join(', ') },
        { label: 'Timed runs cleared', value: share(t.cleared, t.runs), note: t.runs ? outOf(t.cleared, t.runs) : 'drove none' },
      ]),
      section('Who this is', {}, facts([
        ['Known as', playerKind(p.player), p.robot && robotTag(), el('span.note', ` ${KINDS[p.player[0]] || ''}`)],
        ['First seen', time(p.first, 'moment')], ['Last seen', time(p.last)],
        ['Id in the record', el('code', p.player)],
      ]), p.player !== id && el('p.note', 'The link had an older id: this player has been recognised as somebody who was here before.')),
      grid(
        section('Names used', {}, table([{ head: 'Name', cell: (n) => n.name }, { head: 'Drives', num: true, cell: (n) => number(n.drives) }, { head: 'Last used', cell: (n) => time(n.last) }], p.names, { caption: 'Names used', empty: 'They never gave a name.' })),
        erase(p, ctx.status?.slot),
      ),
      section('Visits', { note: [latest(p.visits, t.visits, 'visits'), 'Frame rate, load time and delay are what the page measured itself.'].filter(Boolean).join(' ') }, list('visits', [
        { head: 'Began', cell: (v) => time(v.first, 'moment') },
        { head: 'Lasted', num: true, cell: (v) => duration((v.last - v.first) / 1000) },
        named && { head: 'As', cell: (v) => playerName(v.name) },
        { head: 'Device', cell: (v) => v.device || null }, { head: 'Browser', cell: (v) => v.browser || null }, { head: 'Graphics', cell: (v) => v.graphics || null },
        { head: 'Frames a second', num: true, cell: (v) => number(v.fps) },
        { head: 'Loaded in', num: true, cell: (v) => millis(v.loaded) },
        { head: 'Delay to the server', num: true, cell: (v) => millis(Math.round(v.delay ?? NaN)) },
      ].filter(Boolean), p.visits, 'Visits, the latest first', 'No visit is on record.')),
      drive && driveMap(ctx),
      section('Drives', { note: `${latest(p.drives, t.drives, 'drives')} ${TOLD}`.trim(), side: t.online > 0 && el('a', { href: ctx.href('games', { player: p.player, range: 'all' }) }, 'The games they were in') }, list('drives', driveColumns(ctx, { named, mapped: true }), p.drives, 'Drives, the latest first', 'They looked at the game, but never drove.')),
      section('Timed runs', { note: latest(p.runs, t.runs, 'runs') }, list('runs', runColumns(ctx, { person: false }), p.runs, 'Timed runs, the latest first', 'They drove no timed lane to an end.')),
      section('What happened', { note: p.events.length >= 200 ? 'The latest 200.' : '', side: el('a', { href: ctx.href('activity', { player: p.player, range: 'all' }) }, 'All of it, with filters') }, list('events', eventColumns(ctx, { person: false }), p.events, 'Events, the latest first', 'Nothing is on record.')),
    ];
  }));
}

export default {
  title: 'Players',
  range: (params) => !params.id,
  show(root, ctx) { if (ctx.params.id) one(root, ctx); else all(root, ctx); },
};
