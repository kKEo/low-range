// The dashboard's page: signing in and leaving, the menu, the time looked at, and one page at a time out of pages/. For whoever writes
// a page, here is all there is.
//
// The address says everything that can be seen, so that it can be kept, sent and gone back to:
//   #games?id=Xy…&range=7d&robots=1      the page, its own params, and what holds for all pages: range and robots
//
// A page is pages/<name>.js:
//   export default { title, range, show(root, ctx) }
//     title   its heading
//     range   may the time be picked? true when left out; false; or (params) => either, for a page that also shows a single game or player
//     show    puts the page into root, an empty element. It is called anew each time anything in the address changes, with a new root and a
//             new ctx. It may return a function, which is called when the page is left. It should not wait for answers: ctx.load() does
//
// ctx, what a page gets:
//   ctx.params                   its own params out of the address, as texts: ctx.params.id
//   ctx.range, ctx.robots        '1h' '24h' '7d' '30d' '90d' or 'all'; true when robots are to be shown too
//   ctx.span(most)               { from, to } in ms for the questions, up to this moment. most: days that 'all' means at most; the days
//                                activity is kept when left out. The measurements are kept for 400
//   ctx.status                   the last answer to `status`: { on, trouble, days, dropped, site, slot, version, now }
//   ctx.ask(question, params)    a promise of the answer (activityStore.mjs lists the questions and answers). `robots` is added by itself; from and to are not:
//                                ctx.ask('games', { ...ctx.span(), track: 'lab:steps' }). What is '', null or undefined is left out. It rejects with
//                                an Error whose message can be shown as it is, with `code` (0: no answer at all). When the page is left it neither resolves nor rejects.
//                                Also: ctx.ask('ground', { kind, id, version }) for the lab file of a track
//   ctx.load(get, draw, { every })
//                                an element that fills itself: get() is a promise of an answer, draw(answer) returns what to show (a node, or a list of them).
//                                It says when it waits, shows an error with "Try again", keeps what is there while it asks again, and keeps the focus and
//                                how far a table was scrolled. every: seconds until it asks again, only while the page can be seen. The element has reload()
//   ctx.table(columns, question, params, options)
//                                an element with a table of all pages of `games`, `players` or `events`, as table() in kit.js makes it, with its button for more.
//                                Nobody and nothing is in it twice, though the order of the players changes while one reads
//   ctx.go(page, params), ctx.set(params)      go to a page; change some of this page's own params (null takes one away). Both keep range and robots
//   ctx.href(page, params)       the address for a link that does the same as ctx.go. A range among the params is taken instead: { player, range: 'all' }
//   ctx.here(params)             the same for ctx.set
//   ctx.toGame(id, text), ctx.toPlayer(player, name), ctx.toTrack(row)
//                                links. toTrack takes any row with a track in it (drive, run, game, row of `tracks`). Without an id they are plain text
//   ctx.pick(name, label, options)             a <select> for one of the page's params: options [[value, text], …], the first one with value '' for no filter
//   ctx.search(name, label, hint)              the same with a text to type
//   ctx.heading(text, back)      another heading than `title`, once it is known. back: { href, text }, a link above it
//   ctx.signal                   an AbortSignal: it is aborted when the page is left
//   ctx.every(seconds, fn)       call fn now and then, while the page can be seen, until the page is left
//
// Everything else comes from modules that a page imports itself. Not from this one, which waits for the page:
//   ../kit.js       el, table, tiles, section, choice, fold and words for numbers, times, tracks, vehicles, events and reasons
//   ../charts.js    lineChart, timeBars, bars, spread, meter, spark
//   ../map.js       routeMap(ctx, { routes, track, mode })
//   ../rows.js      what several pages show alike: columns for drives, runs and events, charts by the hour or day, the filter by player, the map of drives
//   ../faults.js    the list of errors
import { el, notice, refreshTimes, setNow, now, learn, trackName, playerName, number, table, SPANS } from './kit.js';

const PAGES = [['now', 'Now'], ['games', 'Games'], ['players', 'Players'], ['tracks', 'Tracks'], ['activity', 'Activity'], ['server', 'Server']];
const RANGES = [['1h', '1 h', 1 / 24], ['24h', '24 h', 1], ['7d', '7 d', 7], ['30d', '30 d', 30], ['90d', '90 d', 90], ['all', 'All', Infinity]], RANGE = '7d';
const LOOK = 10;                 // seconds between two looks at how the record is doing while something is wrong with it. When all is well, every third is enough
const PATIENCE = 20e3;           // ms to wait for an answer; the server gives up sooner
const AWAY = 'The game server does not answer. It may be starting again, or this computer may be offline. This page tries again by itself; if it stays like this, look into the server\'s log.';

const main = document.querySelector('main'), $ = (id) => document.getElementById(id);
let status = null, shown = null, version = null;    // shown: { page, leave } of the page that is open
const scrolled = new Map(); let place = 0;          // how far down each place in the history was looked at

// --- asking the server

class Trouble extends Error { constructor(message, code, trouble = '') { super(message); this.name = 'Trouble'; this.code = code; this.trouble = trouble; } }
const never = new Promise(() => {});
const stuck = new Set();           // what could not be loaded because the server did not answer: it is loaded once that does again

async function send(at, options = {}, signal = null) {
  let r, answer;
  try {
    r = await fetch(at, { cache: 'no-store', ...options, signal: AbortSignal.any([AbortSignal.timeout(PATIENCE), ...(signal ? [signal] : [])]) });
    answer = /^application\/json/.test(r.headers.get('content-type') || '') ? await r.json() : undefined;
  } catch { if (signal?.aborted) return never; throw new Trouble(AWAY, 0); }
  if (signal?.aborted) return never;
  if (answer === undefined) throw new Trouble(r.status === 404 ? 'There is no dashboard at this address any more. The server may have been started without ADMIN_TOKEN: set it again and start the server again.' : AWAY, r.status === 404 ? 404 : 0);
  if (r.ok) return answer;
  throw new Trouble(answer.error || 'The server said no without a reason. Load the page again.', r.status, answer.trouble);
}

/** Put a question. When the session has run out the form takes the page's place, and once the token is in, the page comes back. */
async function ask(question, params = {}, signal = null) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== '' && v !== false) q.set(k, v === true ? '1' : v);
  try { return await send(`data/${encodeURIComponent(question)}${q.size ? `?${q}` : ''}`, {}, signal); } catch (e) {
    if (e.code !== 401) throw e;
    signIn(status ? e.message : '');
    return never;
  }
}
const post = (at, value) => send(at, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });

// --- how the record is doing

function banner() {
  const list = [];
  if (status?.away) list.push(notice(status.away, { tone: 'bad' }));
  else if (status && !status.on) list.push(notice('This server keeps no record of activity, so there is nothing to show here. To have one, set ACTIVITY_DAYS to the days it is to be kept, for example 90, and start the server again.'));
  else if (status?.trouble) list.push(notice(status.trouble, { tone: 'bad' }));
  else if (status?.dropped) list.push(notice(`${number(status.dropped)} notes for the record were left out since the server started, for more went on than could be written down. The figures here may be a little low. If the number grows, look whether the disk is slow or full.`));
  if (version !== null && status && !status.away && status.version !== version) list.push(notice('The server has been updated since this page was opened. Load it again, so that both speak the same language.', { action: { text: 'Load again', onclick: () => location.reload() } }));
  const box = $('banner'), text = (nodes) => nodes.map((n) => n.textContent).join('\n');
  if (text(list) !== text([...box.children])) box.replaceChildren(...list);   // left alone when it says the same, or it would be read out each time
}
async function look() {
  try { status = await send('data/status'); setNow(status.now); version ??= status.version; $('where').textContent = [new URL(status.site).host, status.slot && `slot ${status.slot}`].filter(Boolean).join(', '); } catch (e) {
    if (e.code === 401) { signIn(status ? e.message : ''); return; }
    status = { ...status, away: e.message };
  }
  if (!form) banner();
  if (!status.away && stuck.size) { const list = [...stuck]; stuck.clear(); for (const again of list) again(); }
}

/** Call fn every so many seconds while the page can be seen; when it is seen again after longer, at once. Returns how to stop it. */
function repeat(seconds, fn, signal) {
  let last = Date.now(), timer = 0, running = false;
  const due = async () => { clearTimeout(timer); if (document.hidden || running || signal?.aborted) return; running = true; last = Date.now(); try { await fn(); } finally { running = false; } next(); };
  const next = () => { clearTimeout(timer); if (!signal?.aborted && !document.hidden) timer = setTimeout(due, Math.max(0, last + seconds * 1000 - Date.now())); };
  document.addEventListener('visibilitychange', next, { signal });
  signal?.addEventListener('abort', () => clearTimeout(timer));
  next();
}

// --- signing in and leaving

let form = false;
function signIn(why = '') {
  if (form) return;
  form = true; leave(); main.classList.remove('busy'); document.body.classList.add('out'); document.title = 'Sign in · Low Range'; $('banner').replaceChildren();
  const said = el('p.said', { role: 'alert' }), token = el('input', { type: 'password', name: 'token', id: 'token', autocomplete: 'current-password', required: true, spellcheck: 'false', 'aria-describedby': 'token-help' }), go = el('button.main', { type: 'submit' }, 'Sign in');
  main.replaceChildren(el('form.enter', { method: 'post', action: 'enter', onsubmit: async (e) => {
    e.preventDefault(); said.textContent = ''; go.disabled = true;
    try { await post('enter', { token: token.value }); token.value = ''; form = false; document.body.classList.remove('out'); await begin(); } catch (x) {
      said.textContent = x.code === 0 ? 'The game server does not answer, so the token could not be checked. See that it runs, then try again.' : x.message;
      go.disabled = false; token.select(); token.focus();
    }
  } }, el('h1', 'Dashboard'), el('p', { role: 'status' }, why || 'What is happening on this game server, and what has happened. For whoever runs it.'),
  el('input', { type: 'text', name: 'username', value: 'admin', autocomplete: 'username', hidden: true }),
  el('label', { for: 'token' }, 'Admin token'), token, el('p.note', { id: 'token-help' }, 'It is ADMIN_TOKEN in the server\'s settings. You stay signed in for 12 hours.'), said, go));
  token.focus();
}
$('leave').addEventListener('click', async () => {
  try { await post('leave', {}); signIn('You are signed out. To come back, sign in again.'); } catch (e) { $('banner').replaceChildren(notice(`You are still signed in. ${e.message}`, { tone: 'bad' })); }
});

// --- the address

function read(hash = location.hash) {
  const [, name, q] = /^#?([^?]*)\??(.*)$/.exec(hash), { range, robots, ...params } = Object.fromEntries(new URLSearchParams(q));
  return { page: PAGES.some(([p]) => p === name) ? name : PAGES[0][0], params, range: RANGES.some(([r]) => r === range) ? range : RANGE, robots: robots === '1' };
}
function address({ page, params = {}, range, robots }) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== '') q.set(k, v);
  if (range !== RANGE) q.set('range', range);
  if (robots) q.set('robots', '1');
  return `#${page}${q.size ? `?${q}` : ''}`;
}

/** The menu and the row above the page, for where we are. */
function bar(at, page) {
  $('menu').replaceChildren(...PAGES.map(([id, name]) => el('a', { href: address({ ...at, page: id, params: {} }), 'aria-current': id === at.page && 'page' }, name)));
  const ranged = typeof page.range === 'function' ? page.range(at.params) : page.range !== false;
  $('range').hidden = !ranged;
  $('range').replaceChildren(...RANGES.map(([id, name]) => el('a', { href: address({ ...at, range: id }), 'aria-current': id === at.range && 'true', 'data-key': `range ${id}` }, name)));
  $('robots').checked = at.robots;
}
$('robots').addEventListener('change', (e) => { location.hash = address({ ...read(), robots: e.target.checked }); });

// --- pages

/** Where the focus is and how far tables were scrolled inside `box`, to have it back after it was drawn again. Returns how to. */
function hold(box) {
  const a = box.contains(document.activeElement) ? document.activeElement : null, all = (root) => [...root.querySelectorAll('.scroll')], like = a && [a.dataset.key && `[data-key="${CSS.escape(a.dataset.key)}"]`, a.id && `#${CSS.escape(a.id)}`, a.getAttribute('href') && `a[href="${CSS.escape(a.getAttribute('href'))}"]`].find(Boolean);
  const nth = a && [...box.querySelectorAll(a.tagName)].indexOf(a), caret = a && 'selectionStart' in a ? a.selectionStart : null, far = all(box).map((s) => s.scrollLeft);
  return (next) => {
    all(next).forEach((s, i) => { if (far[i]) s.scrollLeft = far[i]; });
    if (!a || (document.activeElement && document.activeElement !== document.body)) return;
    const b = (like && next.querySelector(like)) || (!like && next.querySelectorAll(a.tagName)[nth]) || null;
    b?.focus({ preventScroll: true }); if (caret !== null && b && 'setSelectionRange' in b) try { b.setSelectionRange(caret, caret); } catch { /* not a field one can do that with */ }
  };
}

function leave() { stuck.clear(); if (!shown) return; const { gone, clean } = shown; shown = null; gone.abort(); try { clean?.(); } catch (e) { console.error(e); } }

function context(at, gone, first) {
  const { signal } = gone;
  const ctx = {
    params: at.params, range: at.range, robots: at.robots, signal,
    get status() { return status; },
    span(most = Math.max(1, status?.days || 90)) { const to = Math.round(now()) + 1, days = Math.min(RANGES.find(([r]) => r === at.range)[2], at.range === 'all' ? most : Infinity); return { from: Math.max(0, Math.round(to - days * SPANS.day)), to }; },
    ask: (question, params = {}) => ask(question, { robots: at.robots, ...params }, signal),
    href: (page, { range = at.range, robots = at.robots, ...params } = {}) => address({ page, params, range, robots }),
    go(page, params = {}) { location.hash = ctx.href(page, params); },
    here: (params) => ctx.href(at.page, { ...at.params, ...params }),
    set(params) { location.hash = ctx.here(params); },
    toGame: (id, text = 'game') => (id ? el('a', { href: ctx.href('games', { id }) }, text) : text),
    toPlayer: (player, name) => (player ? el('a', { href: ctx.href('players', { id: player }) }, playerName(name)) : playerName(name)),
    toTrack(row) { const id = row.track ?? row.id ?? ''; return row.kind ? el('a', { href: ctx.href('tracks', { kind: row.kind, id }) }, trackName(row)) : trackName(row); },
    pick(name, label, options) {
      const s = el('select', { 'data-key': `pick ${name}`, onchange: () => ctx.set({ [name]: s.value }) }, options.map(([value, text]) => el('option', { value, selected: value === (at.params[name] ?? '') }, text)));
      return el('label', el('span', label), s);
    },
    search(name, label, hint = '') {
      const i = el('input', { type: 'search', name, placeholder: hint, value: at.params[name] ?? '', maxlength: 80, 'data-key': `search ${name}` });
      return el('form.search', { role: 'search', onsubmit: (e) => { e.preventDefault(); ctx.set({ [name]: i.value.trim() }); } }, el('label', el('span', label), i), el('button', { type: 'submit' }, 'Find'));
    },
    heading(text, back = null) { const h = $('title'); h.textContent = text; document.title = `${text} · Low Range`; $('back').replaceChildren(...(back ? [el('a', { href: back.href }, `‹ ${back.text}`)] : [])); },
    every: (seconds, fn) => repeat(seconds, fn, signal),
    load(get, draw, { every = 0 } = {}) {
      const box = el('div.load', el('p.wait', { role: 'status' }, 'Loading…')); let drawn = false, asks = 0;
      box.reload = async () => {
        const me = ++asks; box.classList.add('busy');
        let show, bad = null, silent = false;
        try { const answer = await get(); if (me !== asks || signal.aborted) return; show = [draw(answer)].flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false); } catch (e) {
          if (me !== asks || signal.aborted) return;
          if (!(e instanceof Trouble)) console.error(e);
          silent = e.code === 0;
          bad = notice(e instanceof Trouble ? e.message : 'This part of the page could not be drawn. Load the page again; if it stays so, it is a fault in the dashboard.', { tone: 'bad', detail: e instanceof Trouble ? '' : String(e?.message ?? e), action: { text: 'Try again', onclick: () => box.reload() } });
          bad.classList.add('failed');
        }
        box.classList.remove('busy');
        if (silent) stuck.add(box.reload); else stuck.delete(box.reload);
        if (bad) { box.querySelector(':scope > .failed')?.remove(); if (drawn) box.prepend(bad); else box.replaceChildren(bad); return; }
        // A page that keeps its elements and renews what is in them itself gives the same ones again: they stay as they are.
        const same = drawn && show.length === box.childNodes.length && show.every((n, i) => n === box.childNodes[i]); drawn = true;
        if (!same) { const back = hold(box); box.replaceChildren(...show); back(box); }
      };
      const done = box.reload(); first.push(done);
      if (every) repeat(every, () => box.reload(), signal);
      return box;
    },
    table(columns, question, params = {}, { every = 0, ...options } = {}) {
      const get = (next) => ctx.ask(question, { ...params, ...(next ? { before: next, since: params.to } : {}) });
      return ctx.load(() => get(''), (r) => {
        const there = new Set(), fresh = (rows) => rows.filter((x) => { const key = x.id ?? x.player, had = there.has(key); there.add(key); return !had; }), follow = (a) => (a.more ? async () => { const b = await get(a.next); return { rows: fresh(b.rows), more: follow(b) }; } : null);
        return table(columns, fresh(r.rows), { ...options, more: follow(r) });
      }, { every });
    },
  };
  return ctx;
}

const modules = new Map();
async function load(name) {
  if (!modules.has(name)) modules.set(name, import(`./pages/${name}.js`).then((m) => m.default));
  try { return await modules.get(name); } catch (e) { modules.delete(name); throw e; }
}

let turn = 0;
async function route() {
  if (form) return;
  const at = read(), me = ++turn, before = shown, same = before?.at.page === at.page && before.at.params.id === at.params.id;
  // How far down it is at the place we leave, to come back to it.
  if (before) scrolled.set(before.place, scrollY);
  const been = history.state?.place; if (been === undefined) history.replaceState({ place: ++place }, ''); else place = Math.max(place, been);
  main.classList.add('busy');
  let page;
  try { page = await load(at.page); } catch (e) {
    if (me !== turn) return;
    console.error(e); leave(); main.classList.remove('busy'); stuck.add(route);
    main.replaceChildren(notice('This page could not be loaded. The server may be starting again: try again in a moment, or load the whole page again.', { tone: 'bad', detail: String(e?.message ?? e), action: { text: 'Load again', onclick: () => location.reload() } })); return;
  }
  if (me !== turn || form) return;
  leave();
  const gone = new AbortController(), first = [], root = el(`div.page.${at.page}`), ctx = context(at, gone, first), back = hold(document.body), mine = shown = { at, gone, clean: null, place: history.state.place };
  bar(at, page); ctx.heading(page.title);
  try { mine.clean = page.show(root, ctx) || null; } catch (e) { console.error(e); root.replaceChildren(notice('This page could not be drawn. Load it again; if it stays so, it is a fault in the dashboard.', { tone: 'bad', detail: String(e?.message ?? e) })); }
  // What was there stays until the first answers are here, or for half a second, so that nothing flickers.
  await Promise.race([Promise.allSettled(first), new Promise((r) => { setTimeout(r, before ? 500 : 0); })]);
  if (shown !== mine) return;
  main.replaceChildren(root); main.classList.remove('busy'); if (same) back(document.body);
  if (been !== undefined) scrollTo(0, scrolled.get(been) || 0); else if (!same) { scrollTo(0, 0); if (before) $('title').focus({ preventScroll: true }); }
}

// --- begin

async function begin() { await look(); if (!form) await route(); }

history.scrollRestoration = 'manual';
addEventListener('hashchange', route);
let looks = 0;
repeat(LOOK, () => (!form && (++looks % 3 === 0 || !status?.on || status.away || status.trouble || stuck.size) ? look() : null));
setInterval(() => { if (!document.hidden) refreshTimes(); }, 10e3);
// The names of the game's own vehicles and labs. Without them their ids are shown.
await Promise.allSettled([import('./vehicles/index.js').then((m) => learn({ cars: m.default })), import('./labs/index.js').then((m) => learn({ labs: m.default }))]);
await begin();
