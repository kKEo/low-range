// Errors as Now and Server show them: the same ones together, each to fold out to where it came from. Their text comes from
// the server's code or from a player's browser, so it is shown as text and nothing else.
import { el, facts, tag, time, number } from './kit.js';

/** Errors that say the same from the same place, as one: [{ key, type, text, stack, times, first, last, … }], the latest first. */
export function alike(events) {
  const by = new Map();
  for (const e of events) {
    const { text = '', stack = '', where = '', page = '', times = 1 } = e.data || {}, key = [e.type, text, where, stack.split('\n').find((l) => !/node:|<anonymous>/.test(l)) || ''].join('\n'), had = by.get(key);
    if (had) { had.times += Number(times) || 1; had.first = Math.min(had.first, e.at); had.last = Math.max(had.last, e.at); if (e.player && !had.who.some((w) => w.player === e.player)) had.who.push(e); } else by.set(key, { key, type: e.type, text, stack, where, page, times: Number(times) || 1, first: e.at, last: e.at, who: e.player ? [e] : [] });
  }
  return [...by.values()].sort((a, b) => b.last - a.last);
}

/** One error, or one that came many times, to fold out. */
function fault(ctx, f) {
  const page = f.type === 'page error', some = f.who.slice(0, 5);
  return el('li', { 'data-key': f.key }, el('details.fault', el('summary', { 'data-key': `fault ${f.key}` }, el('span.what', f.text || 'An error without a word', ' ', tag(page ? 'in a page' : 'on the server')), el('span.when', f.times > 1 && `${number(f.times)} times, latest `, time(f.last))),
    el('div.inside', f.stack ? el('pre', { tabindex: 0 }, f.stack) : !page && el('p.note', 'It came without a trace of where it happened.'),
      facts([page ? ['In the code at', f.where || 'the browser did not say'] : null, f.page ? ['Page', f.page] : null, f.times > 1 ? ['First in this list', time(f.first, 'moment')] : null, ['Latest', time(f.last, 'full')], some.length ? ['Whose page', some.map((e, i) => [i > 0 && ', ', ctx.toPlayer(e.player, e.name)]), f.who.length > some.length && ` and ${number(f.who.length - some.length)} more`] : null]))));
}

/** A list of them. list: from alike(). most: how many are shown at once; a button shows the others. */
export function faultList(ctx, list, most = 30) {
  const ul = el('ul.faults', list.slice(0, most).map((f) => fault(ctx, f))), left = list.length - most;
  const button = left > 0 && el('button', { type: 'button', onclick: () => { ul.append(...list.slice(most).map((f) => fault(ctx, f))); button.remove(); } }, `Show ${number(left)} more`);
  return [ul, button];
}
