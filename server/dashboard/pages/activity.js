// Everything that happened, by kind and player, the newest first. It goes on by itself while the page is open. See app.js for what a page gets.
import { el, section, filters, EVENT_GROUPS, EVENT_TYPES } from '../kit.js';
import { eventColumns, playerPick, TOLD } from '../rows.js';

const EVERY = 15, PAGE = 100;

export default {
  title: 'Activity',
  range: true,
  show(root, ctx) {
    const { type = '', player = '' } = ctx.params, group = EVENT_GROUPS.find((g) => g.id === type);
    const kinds = EVENT_GROUPS.flatMap((g) => [[g.id, `${g.name}: all of it`], ...EVENT_TYPES.filter((t) => t.group === g.id).map((t) => [t.type, `${g.name}: ${t.name}`])]);
    if (type && !kinds.some(([v]) => v === type)) kinds.push([type, type]);

    // Without `to`, so that it always goes up to now.
    const list = ctx.table(eventColumns(ctx), 'events', { from: ctx.span().from, type: group ? group.types : type, player, limit: PAGE }, {
      caption: 'What happened, the newest first',
      empty: 'Nothing of this kind is on record for this time. Pick a longer time, or take a filter away.',
    });
    // Whoever has asked for more, or is copying something, keeps what is there and is told that it stands still.
    const still = el('p.note', { role: 'status' });
    ctx.every(EVERY, () => {
      const more = list.querySelectorAll('tbody tr').length > PAGE, busy = more || (!getSelection().isCollapsed && list.contains(getSelection().anchorNode));
      if (!busy) { still.replaceChildren(); return list.reload(); }
      if (more && !still.firstChild) still.append('What is new is not added while more than the first page is open. ', el('button', { type: 'button', onclick: () => { still.replaceChildren(); list.reload(); scrollTo(0, 0); } }, 'Back to the newest'));
    });
    root.append(filters(ctx.pick('type', 'What', [['', 'Everything'], ...kinds]), playerPick(ctx), (type || player) && el('a', { href: ctx.href('activity') }, 'Show everything')), section('', { note: `The newest first; what is new comes in by itself. ${TOLD}` }, still, list));
  },
};
