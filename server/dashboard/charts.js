// The charts of the dashboard. Each function returns a <figure> to put on a page; it draws itself as wide as it gets room,
// and again when that changes. Colours are the classes s1 … s8 of style.css: eight that can be told apart by nearly everybody,
// in this order, checked in light and dark. A colour belongs to a thing and not to a place in the list, so where the
// series change (a filter, a worker more), give each its `slot`.
//
//   lineChart({ title, series, step, from, to, … })    something measured over time. Where nothing was measured the line has a gap
//   timeBars({ title, series, step, from, to, … })     how many in each hour or day, one series or several on top of each other
//   bars({ title, rows, … })                           one thing beside another: rows of name, bar and value
//   spread({ title, rows, … })                         how numbers are spread: from the 10 % lowest to the 10 % highest, with the middle one
//   meter({ value, … }), spark(points)                 small ones, for tiles and tables
//
// On the first two a line follows the pointer and says what is there; the arrow keys do the same (Home, End, Escape). What
// they show is in a table under them too, for screen readers and for whoever wants the numbers. The other two are tables themselves.
import { el, svg, number, compact, duration, clock, day, moment, SPANS } from './kit.js';

const { minute: MINUTE, hour: HOUR, day: DAY } = SPANS;
const TICKS = [MINUTE, 2 * MINUTE, 5 * MINUTE, 10 * MINUTE, 15 * MINUTE, 30 * MINUTE, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 14 * DAY, 28 * DAY, 56 * DAY, 91 * DAY, 182 * DAY];
const MOST_ROWS = 1000;          // of the table under a chart
const slotOf = (s, i) => s.slot || i + 1, dates = (step) => step >= DAY;

// --- scales

/** Round numbers from 0 to `high`, or a little more. scale: 'whole' for things that are counted, 'seconds' for times. */
function steps(high, scale) {
  if (!(high > 0)) high = 1;
  const rough = high / 4;
  let step;
  if (scale === 'seconds' && high > 60) step = [15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400].find((s) => s >= rough) || Math.ceil(rough / 86400) * 86400;
  else { const ten = 10 ** Math.floor(Math.log10(rough)); step = [1, 2, 2.5, 5, 10].map((m) => m * ten).find((s) => s >= rough * 0.999); }
  if (scale === 'whole') step = Math.max(1, Math.ceil(step));
  const out = [0];
  while (out.at(-1) < high * 0.999) out.push(Number((out.length * step).toPrecision(12)));
  return out;
}

/** Times to write at the axis: full hours and midnights of whoever looks, also when the clocks change. */
function times(from, to, most) {
  const step = TICKS.find((s) => (to - from) / s <= most) || TICKS.at(-1), out = [], t = new Date(from);
  if (step >= DAY) { t.setHours(0, 0, 0, 0); for (; t <= to; t.setDate(t.getDate() + step / DAY)) if (t >= from) out.push(+t); } else {
    t.setMinutes(0, 0, 0); if (step > HOUR) t.setHours(0);
    for (let x = +t; x <= to; x += step) if (x >= from) out.push(x);
  }
  // Midnight says which day begins; the hours after it only what time it is.
  return out.map((x) => ({ at: x, text: step >= DAY || (step >= 10 * MINUTE && clock(x) === '00:00') ? day(x) : clock(x) }));
}

// --- what both charts over time have in common

/**
 * draw(plot, o, width): fills the svg and returns { xs: [where each time is], half: how far to either side one reaches, mark(i) }.
 * at: the times, in order. rows(i): [{ name, value: text, slot }] for the readout.
 */
function overTime({ title, note = '', series, height = 180, empty: nothing = 'Nothing was measured in this time.', line, at, when: whenAt, rows, draw, legend = [], marks = [], step = 0 }) {
  const told = new Map(), noted = (i) => (told.get(i) || []).join(', '), when = (t, i) => (told.has(i) ? `${whenAt(t)}. ${noted(i)}` : whenAt(t));   // what happened between the point before and this one
  for (const m of marks) { const i = at.findIndex((t) => t + step > m.at); if (i >= 0) told.set(i, [...(told.get(i) || []), m.name]); }
  const plot = svg('svg.plot', { height, 'aria-hidden': 'true' }), over = svg('g.over'), tip = el('div.tip', { hidden: true }), read = el('div.read', { tabindex: 0, role: 'slider', 'aria-label': `${title}. The arrow keys go through the times.`, 'aria-valuemin': 0, 'aria-valuemax': Math.max(0, at.length - 1), 'aria-valuenow': 0, 'aria-valuetext': '' }, plot, tip);
  const figure = el('figure.chart', el('figcaption', el('strong', title), note && el('span.note', note)));
  if (!at.length) { figure.append(el('p.empty', nothing)); return figure; }
  if (series.length > 1 || legend.length) figure.append(el('ul.legend', series.length > 1 && series.map((s, i) => el('li', el(`i.key.${line ? 'line' : 'box'}.s${slotOf(s, i)}`), s.name)), legend));
  figure.append(read, numbers(title, series, at, when, rows));
  let got = null, now = -1;
  const show = (i) => {
    now = i; over.replaceChildren(); tip.hidden = i < 0;
    if (i < 0 || !got) return;
    const list = rows(i), x = got.xs[i];
    got.mark(over, i);
    tip.replaceChildren(el('span.when', whenAt(at[i])), ...(told.get(i) || []).map((name) => el('span.told', name)), ...list.map((r) => el('div', el(`i.key.line${r.slot ? `.s${r.slot}` : '.mark'}`), el('b', r.value), el('span', r.name))));
    // Beside the line, on the side with more room.
    const w = tip.offsetWidth, left = x + 12 + w > got.width ? Math.max(0, x - 12 - w) : x + 12;
    tip.style.transform = `translate(${Math.round(left)}px, 4px)`;
    read.setAttribute('aria-valuenow', i); read.setAttribute('aria-valuetext', `${when(at[i], i)}: ${list.map((r) => `${r.name} ${r.value}`).join(', ')}`);
  };
  const again = (width) => { plot.replaceChildren(); plot.setAttribute('width', width); plot.setAttribute('viewBox', `0 0 ${width} ${height}`); got = { width, ...draw(plot, width, height) }; plot.append(over); if (now >= 0) show(now); };
  const near = (e) => { const x = e.clientX - plot.getBoundingClientRect().left, { xs } = got; let lo = 0, hi = xs.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (xs[m] < x) lo = m + 1; else hi = m; } return lo && x - xs[lo - 1] < xs[lo] - x ? lo - 1 : lo; };
  read.addEventListener('pointermove', (e) => { if (got) show(near(e)); }); read.addEventListener('pointerdown', (e) => { if (got) show(near(e)); });
  read.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') show(-1); }); read.addEventListener('blur', () => show(-1));
  read.addEventListener('keydown', (e) => {
    const last = at.length - 1, to = { ArrowLeft: now < 0 ? last : now - 1, ArrowRight: now + 1, PageUp: now < 0 ? last : now - 10, PageDown: now + 10, Home: 0, End: last, Escape: -1 }[e.key];
    if (to === undefined || (e.key === 'Escape' && now < 0)) return;
    e.preventDefault(); show(e.key === 'Escape' ? -1 : Math.max(0, Math.min(last, to)));
  });
  let had = 0;
  new ResizeObserver(([e]) => { const w = Math.floor(e.contentRect.width); if (w > 0 && w !== had) { had = w; again(w); } }).observe(read);
  return figure;
}

/** The same numbers as a table, the latest first. It is made when somebody opens it. */
function numbers(title, series, at, when, rows) {
  const box = el('details.numbers', { ontoggle: () => {
    if (!box.open || box.children.length > 1) return;
    const list = at.map((_, i) => i).reverse().slice(0, MOST_ROWS), heads = rows(at.length - 1).map((r) => r.name);
    box.append(el('div.scroll', { tabindex: 0, role: 'region', 'aria-label': `${title}, as a table` }, el('table', el('thead', el('tr', el('th', { scope: 'col' }, 'Time'), heads.map((h) => el('th.num', { scope: 'col' }, h)))), el('tbody', list.map((i) => el('tr', el('th', { scope: 'row' }, when(at[i], i)), rows(i).map((r) => el('td.num', r.value))))))),
      ...(at.length > MOST_ROWS ? [el('p.note', `The latest ${number(MOST_ROWS)} of ${number(at.length)}. Pick a shorter time to see the others.`)] : []));
  } }, el('summary', 'The numbers'));
  return box;
}

/** The frame: lines across with their numbers at the left, the times below. Returns the room inside and where a value goes. */
function frame(plot, width, height, high, { scale, axis, right = 8, ticks }) {
  const ys = steps(high, scale), top = ys.at(-1), labels = ys.map((y) => axis(y)), left = 10 + 6.6 * Math.max(...labels.map((t) => t.length)), bottom = height - 22, roof = 8;
  const y = (v) => bottom - Math.max(0, Math.min(top, v)) / top * (bottom - roof);
  ys.forEach((v, i) => plot.append(svg(v ? 'line.rule' : 'line.base', { x1: left, x2: width - right, y1: Math.round(y(v)) + 0.5, y2: Math.round(y(v)) + 0.5 }), svg('text.axis.end', { x: left - 6, y: y(v) + 4 }, labels[i])));
  const inside = { left, right: width - right, roof, bottom, y };
  let free = -Infinity;
  for (const t of ticks(inside)) { const half = 3.4 * t.text.length, x = Math.max(left + half - 10, Math.min(width - half, t.x)); if (x - half < free) continue; free = x + half + 10; plot.append(svg('text.axis.mid', { x, y: height - 5 }, t.text)); }
  return inside;
}
/** What happened at one moment: a line down with a small flag on it. x: where a time is. */
function flags(plot, { roof, bottom }, marks, x) { for (const m of marks) { const a = Math.round(x(m.at)) + 0.5; plot.append(svg('path.event', { d: `M${a} ${roof}V${bottom}` }), svg('path.flag', { d: `M${a - 4} ${roof - 6}h8l-4 6z` })); } }
/** The entry of the legend for them, when there are any. */
const flagged = (marks, at, text) => text && marks.length > 0 && at.length > 0 && el('li', el('i.key.event'), text);
const plain = (scale) => (scale === 'seconds' ? duration : compact);

// --- the charts

/**
 * Lines over time.
 *   series   [{ name, points: [[ms, number or null], …] in order, slot }]. Eight at most: more cannot be told apart, so put the rest together, or draw several charts
 *   step     ms between two points: from one that is missing the line begins anew
 *   from, to the time it covers, ms
 *   format   (value) => text, for the readout and the table. axis: the same for the numbers at the side, if they are to be shorter
 *   scale    'whole' for things that are counted, 'seconds' for times
 *   high     how far up it goes at least, for example 1 for a share
 *   area     true: the ground under a single line is tinted
 *   limit    { name, value }: a dashed line across, such as the most there can be
 *   marks    [{ at: ms, name }]: what happened at one moment, such as a new version. A line down, and its name in the readout and the table. marked: what they are called in the legend; '' when the page says it once for all its charts
 */
export function lineChart({ title, note, series, step, from, to, format = compact, axis, scale = '', high = 0, area = false, limit = null, marks = [], marked = 'something happened', height = 180, empty }) {
  marks = marks.filter((m) => m.at >= from && m.at <= to);
  if (series.length > 8) { note = `${note ? `${note} ` : ''}Only the first 8 of ${series.length} are drawn.`; series = series.slice(0, 8); }
  const maps = series.map((s) => new Map(s.points)), at = [...new Set(series.flatMap((s) => s.points.filter((p) => p[1] !== null).map((p) => p[0])))].sort((a, b) => a - b);
  const most = Math.max(high, limit?.value ?? 0, ...maps.map((m) => { let h = 0; for (const v of m.values()) if (v > h) h = v; return h; }));
  const value = (i, s) => maps[s].get(at[i]) ?? null, said = (v) => (v === null ? 'not measured' : format(v));
  return overTime({
    title, note, series, height, empty, line: true, at, when: moment, marks, step, legend: [limit && el('li', el('i.key.line.mark'), `${limit.name}: ${format(limit.value)}`), flagged(marks, at, marked)].filter(Boolean),
    rows: (i) => [...series.map((s, n) => ({ name: s.name, value: said(value(i, n)), slot: slotOf(s, n) })), ...(limit ? [{ name: limit.name, value: format(limit.value) }] : [])],
    draw(plot, width) {
      const x = (t) => inside.left + (t - from) / (to - from) * (inside.right - inside.left);
      const inside = frame(plot, width, height, most, { scale, axis: axis || (format === compact ? plain(scale) : format), ticks: (r) => times(from, to, Math.max(2, (r.right - r.left) / 60)).map((t) => ({ text: t.text, x: r.left + (t.at - from) / (to - from) * (r.right - r.left) })) }), { y } = inside;
      flags(plot, inside, marks, x);
      if (limit) plot.append(svg('line.limit', { x1: inside.left, x2: inside.right, y1: y(limit.value), y2: y(limit.value) }));
      series.forEach((s, n) => {
        const slot = `s${slotOf(s, n)}`, parts = []; let last = -Infinity;
        for (const [t, v] of s.points) { if (v === null || t < from - step || t > to) { if (v === null) last = -Infinity; continue; } if (t - last > step * 1.6) parts.push([]); parts.at(-1).push([Math.max(inside.left, x(t)), y(v)]); last = t; }
        const way = (p) => p.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join('');
        for (const p of parts) {
          if (p.length === 1) { plot.append(svg(`circle.dot.${slot}`, { cx: p[0][0], cy: p[0][1], r: 2 })); continue; }
          if (area && series.length === 1) plot.append(svg(`path.area.${slot}`, { d: `${way(p)}L${p.at(-1)[0].toFixed(1)} ${inside.bottom}L${p[0][0].toFixed(1)} ${inside.bottom}Z` }));
          plot.append(svg(`path.line.${slot}`, { d: way(p) }));
        }
      });
      return {
        xs: at.map(x),
        mark(over, i) {
          over.append(svg('line.cross', { x1: x(at[i]), x2: x(at[i]), y1: inside.roof, y2: inside.bottom }));
          series.forEach((s, n) => { const v = value(i, n); if (v !== null) over.append(svg(`circle.dot.ring.s${slotOf(s, n)}`, { cx: x(at[i]), cy: y(v), r: 4 })); });
        },
      };
    },
  });
}

/**
 * Columns over time, one for each `step`, several series on top of each other. Takes what lineChart takes, without high, area and limit. Give each
 * step its point, also those with 0, as `overview` does. Days are those of whoever looks, if that was asked for (ZONE in kit.js).
 */
export function timeBars({ title, note, series, step, from, to, format = number, axis, scale = 'whole', marks = [], marked = 'something happened', height = 160, empty }) {
  const at = [...new Set(series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b), maps = series.map((s) => new Map(s.points)), value = (i, n) => maps[n].get(at[i]) ?? 0;
  marks = marks.filter((m) => m.at >= from && m.at <= to);
  const sums = at.map((_, i) => series.reduce((sum, _s, n) => sum + value(i, n), 0)), begin = at.length ? Math.min(from ?? at[0], at[0]) : from, end = at.length ? Math.max(to ?? 0, at.at(-1) + step) : to;
  return overTime({
    title, note, series, height, empty: empty || 'Nothing happened in this time.', line: false, marks, step, legend: [flagged(marks, at, marked)].filter(Boolean), at: sums.some((s) => s > 0) ? at : [], when: (t) => (dates(step) ? `${day(t)}${step > DAY ? ` to ${day(t + step - DAY)}` : ''}` : `${moment(t)} to ${clock(t + step)}`),
    rows: (i) => [...series.map((s, n) => ({ name: s.name, value: format(value(i, n)), slot: slotOf(s, n) })), ...(series.length > 1 ? [{ name: 'together', value: format(sums[i]) }] : [])],
    draw(plot, width) {
      const place = (r, t) => r.left + (t - begin) / (end - begin) * (r.right - r.left);
      const inside = frame(plot, width, height, Math.max(...sums), { scale, axis: axis || (format === number ? plain(scale) : format), ticks: (r) => {
        const most = Math.max(2, (r.right - r.left) / 60);
        if (!dates(step)) return times(begin, end, most).map((t) => ({ text: t.text, x: place(r, t.at) }));
        const every = Math.ceil(at.length / most); return at.filter((_, i) => i % every === 0).map((t) => ({ text: day(t), x: place(r, t + step / 2) }));
      } });
      const { y, bottom } = inside, room = place(inside, begin + step) - inside.left, gap = room > 6 ? 2 : room > 3 ? 1 : 0, thick = Math.max(1, Math.min(24, room - gap)), mid = (i) => place(inside, at[i] + step / 2);
      flags(plot, inside, marks, (t) => place(inside, t));
      at.forEach((_, i) => {
        let sum = 0; const tops = series.map((s, n) => value(i, n)).findLastIndex((v) => v > 0);
        series.forEach((s, n) => {
          const v = value(i, n); if (!v) return;
          const low = y(sum) - (sum ? 2 : 0), up = Math.min(low - 1, y(sum += v)), left = mid(i) - thick / 2, h = low - up, r = n === tops ? Math.min(4, thick / 2, h) : 0;
          plot.append(svg(`path.bar.s${slotOf(s, n)}`, { d: `M${left} ${low}v${-(h - r)}q0 ${-r} ${r} ${-r}h${thick - 2 * r}q${r} 0 ${r} ${r}v${h - r}z` }));
        });
      });
      return { xs: at.map((_, i) => mid(i)), mark(over, i) { over.append(svg('rect.band', { x: mid(i) - Math.max(room, 3) / 2, y: inside.roof, width: Math.max(room, 3), height: bottom - inside.roof })); } };
    },
  });
}

const framed = (title, note, nothing, rows, table) => el('figure.chart', el('figcaption', el('strong', title), note && el('span.note', note)), rows.length ? table() : el('p.empty', nothing));
/** A bar as long as its share of the room. The width is set by script: the content policy lets no style attribute through. */
const filled = (part, slot) => { const b = el(`div.fill.${slot}`); b.style.width = `${(Math.max(0, Math.min(1, part)) * 100).toFixed(2)}%`; return b; };
const named = (r) => (r.href ? el('a', { href: r.href }, r.name) : r.name);

/**
 * Rows of name, bar and value, in the order given: put the largest first, unless they have an order of their own.
 *   rows     [{ name, value, href, note, slot }]. note: a word after the value. slot: only where the colour means something
 *   most     how many are shown at once; a button shows the others
 *   whole    what a full bar stands for; left out, it is the largest value. 1 for shares
 */
export function bars({ title, note, rows, format = number, most = 12, whole = 0, empty = 'Nothing happened in this time.' }) {
  const full = whole || Math.max(...rows.map((r) => r.value), 0) || 1;
  const line = (r) => el('tr', el('th', { scope: 'row' }, named(r)), el('td.bar', filled(r.value / full, `s${r.slot || 1}`)), el('td.num', format(r.value), r.note && el('span.note', ` ${r.note}`)));
  return framed(title, note, empty, rows, () => {
    const body = el('tbody', rows.slice(0, most).map(line)), left = rows.length - most;
    const button = left > 0 && el('button', { type: 'button', onclick: () => { body.append(...rows.slice(most).map(line)); button.remove(); } }, `Show ${number(left)} more`);
    return [el('table.bars', body), button];
  });
}

/**
 * How numbers are spread, a row for each kind: a bar from the lowest tenth to the highest, and a dot at the middle one.
 *   rows     [{ name, spread: { n, low, mid, high } or null, href }], as `pages` gives them
 */
export function spread({ title, note, rows, format = number, empty = 'Nothing was measured in this time.' }) {
  const list = rows.filter((r) => r.spread), full = Math.max(...list.map((r) => r.spread.high), 0) || 1, at = (v) => `${(Math.min(1, v / full) * 96 + 2).toFixed(2)}%`;
  return framed(title, note, empty, list, () => el('div.scroll', { tabindex: 0, role: 'region', 'aria-label': title }, el('table.bars', el('thead', el('tr', ['', '', 'middle', 'lowest 10 %', 'highest 10 %', 'measured'].map((h, i) => el(h ? 'th' : 'td', { scope: h ? 'col' : null, class: i > 1 ? 'num' : null }, h)))), el('tbody', list.map(({ spread: s, ...r }) => el('tr', el('th', { scope: 'row' }, named(r)),
    el('td.bar', svg('svg', { height: 14, 'aria-hidden': 'true' }, svg('line.track', { x1: '2%', x2: '98%', y1: 7, y2: 7 }), svg('line.reach.s1', { x1: at(s.low), x2: at(s.high), y1: 7, y2: 7 }), svg('circle.dot.ring.s1', { cx: at(s.mid), cy: 7, r: 5 }))),
    [s.mid, s.low, s.high].map((v) => el('td.num', format(v))), el('td.num', number(s.n))))))));
}

/** How full something is. value: 0 … 1, or null. text: what is written beside it. From `warn` and `bad` on it changes its colour and says so. */
export function meter({ value, label = '', text = '', warn = 0.7, bad = 0.9 }) {
  const known = typeof value === 'number', tone = !known ? '' : value >= bad ? 'bad' : value >= warn ? 'warn' : '';
  return el(`div.meter${tone ? `.${tone}` : ''}`, { role: 'meter', 'aria-label': label || null, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': known ? Math.round(Math.min(1, value) * 100) : 0, 'aria-valuetext': `${text || (known ? `${Math.round(value * 100)} %` : 'not measured')}${{ warn: ', high', bad: ', very high' }[tone] || ''}` },
    label && el('span.name', label), svg('svg', { height: 8, 'aria-hidden': 'true' }, svg('rect.track', { width: '100%', height: 8, rx: 4 }), known && value > 0 && svg('rect.fill', { width: `${Math.max(2, Math.min(100, value * 100)).toFixed(1)}%`, height: 8, rx: 4 })), el('span.value', text || (known ? `${Math.round(value * 100)} %` : '–'), tone && el('em', tone === 'bad' ? ' very high' : ' high')));
}

/** A small line without numbers, for a tile. points: numbers, or [[ms, number or null], …]. */
export function spark(points) {
  const v = points.map((p) => (Array.isArray(p) ? p[1] : p)), high = Math.max(...v.map((x) => x ?? 0), 0) || 1; let pen = false;
  const d = v.map((x, i) => { if (x === null) { pen = false; return ''; } const s = `${pen ? 'L' : 'M'}${(i / Math.max(1, v.length - 1) * 100).toFixed(1)} ${(22 - x / high * 20).toFixed(1)}`; pen = true; return s; }).join('');
  return svg('svg.spark', { viewBox: '0 0 100 24', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, svg('path', { d }));
}
