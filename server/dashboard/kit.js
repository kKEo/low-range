// What every part of the dashboard is made with: elements, tables, tiles, and words for numbers, times and what is on record.
// Nothing here knows which page is open or asks the server; that is app.js, whose header says how a page uses all of this.
//
// Much of what is shown was typed by players or sent by their browsers. So text goes in as text, by el(), and there is no
// innerHTML anywhere. Styles go into style.css, by classes: the page's content policy lets no style attribute through.

const NONE = '–';                // for what is not known
const MINUTE = 60e3, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

// --- elements

const fill = (node, children) => { for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false && c !== true) node.append(c instanceof Node ? c : String(c)); return node; };
const isOptions = (x) => x !== null && typeof x === 'object' && !Array.isArray(x) && !(x instanceof Node);

function make(node, rest) {
  const options = isOptions(rest[0]) ? rest.shift() : {};
  for (const [name, v] of Object.entries(options)) {
    if (v === null || v === undefined || v === false) continue;
    if (name === 'style') throw new Error('A style attribute does not get past the content policy. Give the element a class in style.css, or set node.style.width and the like afterwards.');
    if (name.startsWith('on')) node.addEventListener(name.slice(2), v);
    else if (name === 'class') node.classList.add(...String(v).split(' ').filter(Boolean));
    else if (name === 'value') node.value = v;
    else node.setAttribute(name, v === true ? '' : String(v));
  }
  return fill(node, rest);
}
/**
 * An element: el('td.num', { title: 'x', onclick: fn }, 'text', node, [more], null). The options may be left out. Children that are
 * null, undefined or a boolean are left out; everything that is not a node goes in as text.
 */
export function el(name, ...rest) { const [tag, ...classes] = name.split('.'), node = document.createElement(tag || 'div'); node.classList.add(...classes); return make(node, rest); }
/** The same for what is inside an <svg>, and for that itself. */
export function svg(name, ...rest) { const [tag, ...classes] = name.split('.'), node = document.createElementNS('http://www.w3.org/2000/svg', tag); node.classList.add(...classes); return make(node, rest); }

// --- numbers. All of them give '–' for null and undefined, and for what is no number.

const some = (x) => typeof x === 'number' && Number.isFinite(x);
const grouped = (n, digits) => n.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** 1,284 */
export const number = (n, digits = 0) => (some(n) ? grouped(n, digits) : NONE);
/** 1,284, 12.9K, 4.2M: for tiles and axes. */
export const compact = (n) => (!some(n) ? NONE : Math.abs(n) < 1e4 ? grouped(n, Number.isInteger(n) || Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 10 ? 1 : 2) : Math.abs(n) < 999.5e3 ? `${grouped(n / 1e3, Math.abs(n) < 1e5 ? 1 : 0)}K` : `${grouped(n / 1e6, 1)}M`);
/** 0.42 is 42 %. */
export const percent = (x, digits = 0) => (some(x) ? `${grouped(x * 100, digits)} %` : NONE);
/** One part of a whole: share(3, 4) is 75 %. '–' when there is no whole. */
export const share = (part, whole) => (whole ? percent(part / whole) : NONE);
/** 3 of 4 */
export const outOf = (part, whole) => `${number(part)} of ${number(whole)}`;
/** What the rows of a list have of one thing, added up. */
export const sum = (list, name) => list.reduce((n, x) => n + x[name], 0);
/** 1 run, 2 runs: count(n, 'run'). Another plural goes third. */
export const count = (n, one, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
/** How long something took or lasted, from seconds: 45 s, 12 min, 3 h 20 min, 2 d 4 h. */
export function duration(s) {
  if (!some(s)) return NONE;
  if (s < 59.5) return `${Math.round(s)} s`;
  const m = Math.round(s / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (m < 60) return `${m} min`;
  if (h < 48) return `${h} h${m % 60 ? ` ${m % 60} min` : ''}`;
  return `${number(d)} d${h % 24 ? ` ${h % 24} h` : ''}`;
}
/** The time of a run, from seconds: 34.2 s, 1:23.4. */
export const lap = (s) => { if (!some(s)) return NONE; const t = Math.round(s * 10); return t < 600 ? `${(t / 10).toFixed(1)} s` : `${Math.floor(t / 600)}:${((t % 600) / 10).toFixed(1).padStart(4, '0')}`; };
/** From metres: 340 m, 12.3 km, 1,204 km. */
export const distance = (m) => (!some(m) ? NONE : m < 999.5 ? `${Math.round(m)} m` : `${grouped(m / 1000, m < 99950 ? 1 : 0)} km`);
export const speed = (kmh) => (some(kmh) ? `${Math.round(kmh)} km/h` : NONE);
export const bytes = (b) => { if (!some(b)) return NONE; let i = 0; for (; b >= 999.5 && i < 4; i++) b /= 1000; return `${grouped(b, i && b < 10 ? 1 : 0)} ${['B', 'kB', 'MB', 'GB', 'TB'][i]}`; };
/** The measurements give sizes in MB. */
export const megabytes = (mb) => bytes(some(mb) ? mb * 1e6 : null);
/** From milliseconds: 0.4 ms, 12 ms, 1.3 s. */
export const millis = (ms) => (!some(ms) ? NONE : ms < 1000 ? `${grouped(ms, ms < 10 && !Number.isInteger(ms) ? 1 : 0)} ms` : `${grouped(ms / 1000, 1)} s`);

// --- times. The server's clock counts, and is shown in the time of whoever looks.

let ahead = 0;                   // ms the server's clock is ahead of this one
/** The time by the server's clock. */
export const now = () => Date.now() + ahead;
export const setNow = (server) => { ahead = server - Date.now(); };
/** The time zone of whoever looks, for questions about days. */
export const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const as = (options) => { const f = new Intl.DateTimeFormat('en-GB', options); return (ms) => (some(ms) ? f.format(ms) : NONE); };
/** 14:05 */
export const clock = as({ hour: '2-digit', minute: '2-digit' });
/** 27 Dec */
export const day = as({ day: 'numeric', month: 'short' });
/** Sat 27 Dec 2026, 14:05:09 */
export const full = as({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
/** 27 Dec, 14:05 */
export const moment = as({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** just now, 40 s ago, 5 min ago, 3 h ago, 2 d ago */
export function ago(ms) {
  if (!some(ms)) return NONE;
  const s = Math.max(0, now() - ms) / 1000;
  return s < 10 ? 'just now' : s < 60 ? `${Math.floor(s)} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 48 * 3600 ? `${Math.floor(s / 3600)} h ago` : `${number(Math.floor(s / 86400))} d ago`;
}
const HOWS = { ago, clock, day, full, moment };
/** A time as an element; pointing at it shows it in full. how: 'ago' (it is kept up to date), 'moment', 'clock', 'day' or 'full'. */
export function time(ms, how = 'ago') { return some(ms) && ms > 0 ? el('time', { datetime: new Date(ms).toISOString(), title: full(ms), 'data-ago': how === 'ago' && ms }, HOWS[how](ms)) : el('span', NONE); }
/** Bring all "… ago" on the page up to date. app.js calls it. */
export function refreshTimes(root = document) { for (const t of root.querySelectorAll('time[data-ago]')) { const text = ago(Number(t.dataset.ago)); if (t.textContent !== text) t.textContent = text; } }

// --- words for what is on record

const CARS = new Map([['stock', 'Stock truck']]), LABS = new Map();
/** The names of the game's vehicles and labs. app.js reads them from the game's own lists. */
export function learn({ cars = [], labs = [] }) { for (const c of cars) CARS.set(c.id, c.name); for (const l of labs) LABS.set(l.id, l.name); }

const PARTS = { lift: (v) => `${v} cm lift`, springs: (v) => ({ soft: 'soft springs', heavy: 'heavy duty springs' })[v], dampers: () => 'long travel dampers', bars: () => 'anti-roll bars off', tyres: (v) => `${v} inch tyres`, spacers: (v) => `${v} cm spacers`, gears: (v) => `${(v / 100).toFixed(2)} gears` };
/** The upgrades a text like 'lift-5.tyres-35' stands for: 5 cm lift, 35 inch tyres. '' for none. */
export const kitWords = (kit) => String(kit || '').split('.').filter(Boolean).map((p) => { const [, part, v] = /^([a-z]+)-(\w+)$/.exec(p) || []; return (Object.hasOwn(PARTS, part) && PARTS[part](v)) || p; }).join(', ');
export const carName = (car) => CARS.get(car) || car || NONE;
/** The vehicle of a drive or a run, with its upgrades. */
export const vehicle = ({ car, kit }) => `${carName(car)}${kit ? `, ${kitWords(kit)}` : ''}`;

/** What sort of track it is, for a tag beside its name. */
export const trackKind = ({ kind, version }) => ({ world: version ? 'changed in the browser' : 'open world', lab: 'lab', shared: 'shared track', own: 'only in the browser' })[kind] || kind || 'unknown';
/** The name of the track of a drive, run, game or row of `tracks`. */
export function trackName(t) {
  const id = t.track ?? t.id ?? '', name = 'trackName' in t ? t.trackName : t.name;
  if (t.kind === 'world') return t.version ? 'Open world, changed in the browser' : 'Open world';
  if (t.kind === 'lab') return LABS.get(id) || name || id || NONE;
  if (t.kind === 'own') return name || 'A lab of the player\'s own';
  return name || id || 'Unnamed track';
}
export const laneName = (r) => r.lane || `Lane ${r.zone + 1}`;
/** 'a:…' an account, 'g:…' a returning guest (the browser agreed to be recognised), 'v:…' one browser tab. */
export const playerKind = (player) => ({ a: 'account', g: 'returning guest', v: 'single visit' })[String(player)[0]] || 'unknown';
export const playerName = (name) => name || 'Unnamed';
/** The server of a sample or a row of `now`: slot a, version 7e9538b. */
export const serverName = ({ slot, version, id }) => [slot && `slot ${slot}`, version && `version ${version}`].filter(Boolean).join(', ') || `server ${String(id || '').slice(0, 6)}`;

// Why a game or a drive ended, why somebody was refused, why something could not be made.
const WHY = {
  left: 'left', 'line lost': 'the line was lost and the player did not come back', idle: 'stood still too long', 'other vehicle': 'changed the vehicle', 'other account': 'somebody else signed in',
  'page gone': 'the page went silent', 'server lost': 'the server stopped without a word', 'server closed': 'the server was closed', closing: 'the server closed for an update', empty: 'everybody had left',
  failed: 'the game broke', 'taken down': 'its track was taken down or is no longer shared',
  full: 'the game was full', gone: 'there was no such game any more', busy: 'the server was full', vehicle: 'the vehicle is not known here', malformed: 'the page and the server did not understand each other',
  'no track': 'there is no such track', moving: 'the server was being updated', 'switched off': 'the operator has switched it off', banned: 'the account is kept out', 'too many': 'too many in a short time', invite: 'the invite code was missing or wrong',
  'not theirs': 'the track is not theirs', 'taken down here': 'the track was taken down', 'not signed in': 'not signed in', 'no timed lane': 'the track has no timed lane', 'not driven yet': 'its maker has not driven it to a finish yet', 'has the most there can be': 'they have as many tracks as there can be',
  'has the most bytes there can be': 'their tracks have as many megabytes as there can be', 'too large': 'the track is too large', 'too much': 'too many megabytes in a short time', 'many at once': 'too many tracks were on their way at once', 'no room': 'the server has no room for more tracks',
  copied: 'it is somebody else\'s work', offensive: 'its name or text is offensive', broken: 'it cannot be driven', illegal: 'it breaks the law', other: 'something else',
};
/** A reason in words. One that is not known here is shown as it is; '' stays ''. */
export const whyWords = (why) => (Object.hasOwn(WHY, why) ? WHY[why] : String(why ?? ''));
export const outcomeWords = (outcome) => ({ cleared: 'cleared', failed: 'went over' })[outcome] || outcome || NONE;

const at = (d) => (d.lane ? ` at ${d.lane}` : ''), on = (v) => (v ? 'on' : 'off'), because = (why) => (why ? `: ${whyWords(why)}` : ''), named = (d) => (d.name ? ` "${d.name}"` : d.track ? ` ${d.track}` : '');
const REFUSED = { 'too-fast': 'too fast for that', 'not-fitted': 'the vehicle has none', mod: 'a game mod did not allow it' };
/** Every type of event there is: [group, its name in a list, what happened in words from its data, tone]. */
const EVENTS = {
  joined: ['games', 'Joined', (d) => `joined with the ${vehicle(d)}`], 'line lost': ['games', 'Line lost', () => 'lost the line', 'warn'], 'came back': ['games', 'Came back', () => 'came back'], left: ['games', 'Left', (d) => `left the game${d.why && d.why !== 'left' ? because(d.why) : ''}`],
  refused: ['games', 'Not let in', (d) => `was not let into a game${because(d.why)}`, 'warn'], 'match begun': ['games', 'Match begun', (d) => `a match of ${count(d.rounds, 'round')} began`], 'match over': ['games', 'Match over', (d) => `a match of ${count(d.rounds, 'round')} was driven to its end`],
  'game made': ['games', 'Game made', () => 'made a game'], 'game refused': ['games', 'Game refused', (d) => `could not make a game${because(d.why)}`, 'warn'], 'game failed': ['server', 'Game broke', (d) => `the game broke: ${d.text || 'no reason was given'}`, 'bad'],
  start: ['driving', 'At a start', (d) => `was put${at(d) || ' at a start'}`], recovered: ['driving', 'Recovered', () => 'had the truck put on its wheels'], 'rolled over': ['driving', 'Rolled over', () => 'rolled over', 'warn'], edge: ['driving', 'Over the edge', () => 'drove over the edge', 'warn'],
  transfer: ['driving', 'Transfer case', (d) => (d.refused ? `could not switch to ${d.value}: ${REFUSED[d.refused] || d.refused}` : `switched to ${d.value}`)], lock: ['driving', 'Locker', (d) => `${d.axle} locker ${on(d.value)}`], tyres: ['driving', 'Tyres', (d) => (d.down ? 'let air out of the tyres' : 'pumped the tyres up')],
  gearbox: ['driving', 'Gearbox', (d) => `${d.value === 'manual' ? 'manual' : 'automatic'} gearbox`], abs: ['driving', 'ABS', (d) => `ABS ${on(d.value)}`],
  'track saved': ['tracks', 'Track saved', (d) => `saved the track${named(d)}${d.version ? `, version ${d.version}` : ''}`], 'track refused': ['tracks', 'Track refused', (d) => `the track was refused${because(d.why === 'taken down' ? 'taken down here' : d.why)}`, 'warn'], 'track shared': ['tracks', 'Track shared', (d) => `shared the track${named(d)}`],
  'track private': ['tracks', 'Track made private', (d) => `made the track${named(d)} private`], 'track sent in': ['tracks', 'Sent in for the library', (d) => `sent the track${named(d)} in for the library`], 'track withdrawn': ['tracks', 'Withdrawn from the library', (d) => `took the track${named(d)} back from the library`],
  'track deleted': ['tracks', 'Track deleted', (d) => `deleted the track${named(d)}`], 'track reported': ['tracks', 'Track reported', (d) => `reported the track ${d.track}${because(d.why)}`, 'warn'],
  'signed in': ['accounts', 'Signed in', (d) => `signed in${d.provider ? ` with ${d.provider[0].toUpperCase()}${d.provider.slice(1)}` : ''}`], 'signed out': ['accounts', 'Signed out', () => 'signed out'], 'results yes': ['accounts', 'Agreed to be in the tables', () => 'agreed that their results are shown'], 'results no': ['accounts', 'Not in the tables', () => 'does not want their results shown'], 'follow yes': ['accounts', 'Agreed to be recognised', () => 'agreed that this browser is recognised'], 'follow no': ['accounts', 'Not to be recognised', () => 'does not want this browser to be recognised'],
  'page error': ['server', 'Error in a page', (d) => `${d.text || 'an error without a word'}${d.where ? ` (${d.where})` : ''}`, 'bad'], error: ['server', 'Error on the server', (d) => `${d.text || 'an error without a word'}${d.times > 1 ? ` (${number(d.times)} times)` : ''}`, 'bad'], 'worker lost': ['server', 'Worker lost', (d) => `a worker stopped and its games ended: ${d.text || 'no reason was given'}`, 'bad'],
  started: ['server', 'Server started', (d) => `the server started${d.version ? `, version ${d.version}` : ''}${d.slot ? `, in slot ${d.slot}` : ''}`], closing: ['server', 'Server closed', (d) => `the server closed${d.games ? `, with ${count(d.games, 'game')} still open` : ''}`],
};
/** The kinds of events, for a filter: [{ id, name, types: 'joined,left,…' }]. `types` is what the question `events` wants as its type. */
export const EVENT_GROUPS = [['games', 'Games'], ['driving', 'Driving'], ['tracks', 'Tracks'], ['accounts', 'Accounts'], ['server', 'Server and errors']].map(([id, name]) => ({ id, name, types: Object.keys(EVENTS).filter((t) => EVENTS[t][0] === id).join() }));
/** Every type of event: [{ type, name, group }]. */
export const EVENT_TYPES = Object.entries(EVENTS).map(([type, [group, name]]) => ({ type, name, group }));
export const eventName = (type) => (Object.hasOwn(EVENTS, type) ? EVENTS[type][1] : type);
/** What happened, in words that go on after the player's name; what happens to a game or the server stands by itself. */
export const eventWords = ({ type, data }) => (Object.hasOwn(EVENTS, type) ? EVENTS[type][2](data || {}) : type);
/** '', 'warn' or 'bad', as the tone of a tag. */
export const eventTone = (type) => (Object.hasOwn(EVENTS, type) && EVENTS[type][3]) || '';

// --- parts of a page

/** A small word beside a name. tone: '', 'good', 'warn' or 'bad', which also puts a sign before it: colour alone says nothing. */
export const tag = (text, tone = '') => el(`span.tag${tone ? `.${tone}` : ''}`, text);
export const robotTag = () => tag('robot');
/** What sort of track it is, beside its name. Nothing for the open world, whose name says it. */
export const kindTag = (t) => t.kind !== 'world' && tag(t.kind === 'shared' && t.version ? `shared, version ${t.version}` : trackKind(t));
/** A part of a page, with a heading. note: a line under it. side: what stands at its right, such as a link. */
export const section = (title, { note = '', side = null } = {}, ...children) => el('section.card', (title || side) && el('header', title && el('h2', title), side && el('div.side', side)), note && el('p.note', note), ...children);
/** Several cards beside each other where there is room. */
export const grid = (...children) => el('div.grid', ...children);
/** Numbers to lead with. list: [{ label, value, note, href, tone, trend }]. value: text. trend: a node, such as spark() of charts.js. */
export const tiles = (list) => el('dl.tiles', list.filter(Boolean).map((t) => el(`div.tile${t.tone ? `.${t.tone}` : ''}`, el('dt', t.label), el('dd', t.href ? el('a.value', { href: t.href }, t.value) : el('span.value', t.value), t.note && el('span.note', t.note), t.trend))));
/** Names and values of one thing: facts([['Vehicle', 'Stock truck'], …]). A row whose value is null is left out. */
export const facts = (rows) => el('dl.facts', rows.filter((r) => r && r[1] !== null && r[1] !== undefined).map(([name, ...value]) => el('div', el('dt', name), el('dd', ...value))));
/** Why there is nothing to see here, and what could be done about it. */
export const empty = (text, more = '') => el('p.empty', el('strong', text), more && ` ${more}`);
/** Something the operator has to know. tone: 'warn' or 'bad'. action: { text, onclick } or a node. */
export const notice = (text, { tone = 'warn', detail = '', action = null } = {}) => el(`div.notice.${tone}`, { role: tone === 'bad' ? 'alert' : 'status' }, el('p', text), detail && el('p.note', detail), action && (action instanceof Node ? action : el('button', { type: 'button', onclick: action.onclick }, action.text)));
/** Filters stand in one row above what they are for. */
export const filters = (...children) => el('div.filters', ...children);
/** A <select> that is not in the address, for what one looks at within a page. ctx.pick() is the one that is. options: [[value, text], …]. */
export function choice(name, label, options, value, onchange) {
  const s = el('select', { 'data-key': `choice ${name}`, onchange: () => onchange(s.value) }, options.map(([v, text]) => el('option', { value: v, selected: v === value }, text)));
  return el('label', el('span', label), s);
}
/** A part that is opened by whoever wants it. keep: an object that remembers whether it was, for when the page is drawn again. */
export const fold = (keep, name, title, ...children) => el('details.numbers', { open: !!keep[`open ${name}`], ontoggle: (e) => { keep[`open ${name}`] = e.target.open; } }, el('summary', title), ...children);

/** The head of a table, and one of its rows: for a table that table() cannot make. Columns as there; options for the <tr>. */
export const headRow = (columns) => el('tr', columns.map((c) => el('th', { scope: 'col', class: c.num ? 'num' : null, title: c.title }, c.head)));
export const bodyRow = (columns, r, options = {}) => el('tr', options, columns.map((c, i) => el(i ? 'td' : 'th', { class: [c.num && 'num', c.wide && 'long'].filter(Boolean).join(' ') || null, scope: i ? null : 'row' }, c.cell(r) ?? NONE)));
/**
 * A table that scrolls sideways by itself where it is too wide.
 *   columns   [{ head, cell: (row) => text or node, num: true for numbers, wide: true for text that may wrap, title: more about the head }]. The first column names the row
 *   more      null, or () => a promise of { rows, more }: a button gets the next rows, for as long as there is `more`
 *   empty     what to show when there are no rows: text or a node
 *   mark      (row) => a class for the row, or ''
 * The element has add(rows, first): put rows at its end, or at its beginning.
 */
export function table(columns, rows, { caption = '', more = null, empty: nothing = 'There is nothing here.', mark = null } = {}) {
  const body = el('tbody'), line = (r) => bodyRow(columns, r, { class: mark?.(r) || null });
  const scroll = el('div.scroll', { tabindex: 0, role: 'region', 'aria-label': caption || 'Table' }, el('table', caption && el('caption', caption), el('thead', headRow(columns)), body));
  const said = el('p.note', { role: 'status' }), foot = el('div.more'), box = el('div.table', scroll, foot);
  let next = more;
  const button = el('button', { type: 'button', onclick: async () => {
    button.disabled = true; said.textContent = '';
    try { const r = await next(); next = r.more; box.add(r.rows); if (!next) said.textContent = 'That is all.'; } catch (e) { if (e.name !== 'AbortError') said.textContent = e.message; }
    button.disabled = false; button.hidden = !next;
  } }, 'Show more');
  if (more) foot.append(button, said);
  box.add = (list, first = false) => {
    if (list.length && scroll.hidden) { scroll.hidden = false; box.querySelector('.empty')?.remove(); }
    const made = list.map(line); if (first) body.prepend(...made); else body.append(...made);
    return box;
  };
  if (!rows.length) { scroll.hidden = true; box.prepend(nothing instanceof Node ? nothing : empty(nothing)); }
  return box.add(rows);
}

// --- measurements, out of the answer to `metrics`. A gauge that is not there was not measured; a counter that is not there is 0.

/** The rows of the answer by their time, of one server or of all. value(row): a number or null. join: makes one number of those of several servers at one time. */
function together(answer, server, value, join) {
  const at = new Map();
  for (const r of answer.rows) { if (server && r.server !== server) continue; if (!at.has(r.at)) at.set(r.at, []); const v = value(r); if (v !== null) at.get(r.at).push([v, r]); }
  return [...at].map(([t, list]) => [t, list.length > 1 ? join(list) : list[0]?.[0] ?? null]);
}
/** How long each of these servers ran within one step, and all of them put together: less than the sum when some ran side by side, as during an update. null when it is not known. */
function lived(answer, list) {
  const spans = list.map(([, r]) => { const s = answer.servers?.find((x) => x.id === r.server); return s?.started ? [Math.max(s.started, r.at), Math.min(s.ended ?? Infinity, r.at + answer.step)] : null; });
  if (spans.some((s) => !s || s[1] <= s[0])) return null;
  let all = 0, end = -Infinity; for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) { all += Math.max(0, b - Math.max(a, end)); end = Math.max(end, b); }
  const each = spans.map(([a, b]) => b - a); return { all, each, sum: each.reduce((a, b) => a + b, 0) };
}
const adding = (answer, name, high) => (list) => {
  // The most they had together has been added up minute by minute. Where the minutes are no longer kept, only what one of them had is certain.
  if (high) return Math.max(...list.map(([v]) => v), answer.together?.find((x) => x.at === list[0][1].at)?.g[name] ?? 0);
  const t = lived(answer, list);
  return t ? list.reduce((n, [v], i) => n + v * t.each[i], 0) / t.all : list.reduce((n, [v]) => n + v, 0);
};
/** The points of a gauge for a chart: [[ms, number or null], …]. high: the highest instead of the average. over: what becomes of two servers at one time, 'max' or 'sum'. */
export const gauge = (answer, name, { server = '', high = false, over = 'max' } = {}) => together(answer, server, (r) => r.g[name]?.[high ? 1 : 0] ?? null, over === 'sum' ? adding(answer, name, high) : (list) => Math.max(...list.map(([v]) => v)));
/** The points of a counter, or of several added up, as so many a `per` seconds: 60 a minute, 1 a second. */
export const rate = (answer, names, { server = '', per = 60 } = {}) => together(answer, server, (r) => [names].flat().reduce((n, name) => n + (r.c[name] || 0), 0) / r.minutes / 60 * per, (list) => {
  // All there was, by the minutes in which there was a server: two that took turns within an hour did not do twice as much in it.
  const m = list.map(([, r]) => r.minutes), t = lived(answer, list), sum = m.reduce((a, b) => a + b, 0);
  return list.reduce((n, [v], i) => n + v * m[i], 0) / Math.max(...m, t ? sum * t.all / t.sum : 0);
});
/** All names there are, of 'g' (gauges) or 'c' (counters), that match: names(answer, 'g', /^worker (\d+) busy$/). */
export const names = (answer, sort, like = /./) => [...new Set(answer.rows.flatMap((r) => Object.keys(r[sort])))].filter((n) => like.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

export const SPANS = { minute: MINUTE, hour: HOUR, day: DAY };
/** ms: a worker that comes later than this gets no new games for a while (server/online.mjs has the same). */
export const LATE = 60;
