// The start card: what is about to be driven, where and with whom, and one main button. Every choice is made in a
// sheet that opens beside the card, or in its place on a phone: Track, Game mods, Company, Set-up and Controls. The
// Truck row opens the garage, which lies over the whole page (workshop.js): the vehicles and their upgrades.
// A choice that differs from what is loaded waits: its row turns amber, and the main button says what it will load.
// "Load Climbs and drive" is one press: the page loads itself again, the card shows how far that is, and the driver is
// at the wheel. The card stays up only when there is something to read first.
// On the game server the sheets hold more, which onlineCard.js fills in: the Track sheet has tabs for the tracks players
// share and for one's own, and the Company sheet has the games.
//
// The first part needs no page: which choices wait, the words of the main button and of the rows, the address a
// choice is loaded at, and when the card stays up after a load. test/startCard.test.mjs calls it under Node. The class
// below it is the card on the page: main.js makes it at once, tells it how the loading goes (loading, progress, fail),
// hands it what it shows and what it may do (begin), and, after a load that the main button asked for, asks it whether
// the driver goes straight to the wheel (arrive). The markup and the styles are in index.html.
//
// A choice is { track, car, kit, mods }: track is '' for the open world, a lab's id, or "shared:" and the id of a
// player's track on the game server; car a vehicle's id; kit the upgrades as a text (upgrades.js); mods a list of ids.

import { OPTIONS, KITS, kitText, parseKit } from './upgrades.js';
import { forPlayers } from './lab.js';
import { kindOf } from './trail.js';

const clone = (pick) => ({ ...pick, mods: [...pick.mods] });
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const upper = (text) => text.replace(/^./, (x) => x.toUpperCase());
const sameSet = (a, b) => [...a].sort().join() === [...b].sort().join();

/** The open world, as a track to pick. */
export const WORLD = { id: '', kind: 'world', name: 'Open world', tip: '1 km² of rocks, ledges, hill climbs, mud, sand and a river ford.' };

/** The first sentence of a tip. Rows and lists show no more of it. */
export const first = (tip) => (/^.*?[.!?](?=\s|$)/.exec(tip || '') || [tip || ''])[0];

/** A track by what a choice calls it. One that is not in `tracks` comes back without a name. */
export const trackOf = (id, tracks = []) => tracks.find((t) => t.id === id) || (id ? { id, kind: id.startsWith('shared:') ? 'shared' : 'lab', name: '' } : WORLD);

/** A track's name as the lists have it. A trail map says what kind of track it is (trailMark in lab.js); one of a kind that this version does not know is a trail. */
export const listName = (t) => (t.trail ? `${kindOf({ kind: t.trail })?.name ?? 'Trail'}: ${t.name}` : t.name);

/**
 * The labs in the parts that the Track sheet lists them in. labs: as editor/labs.js lists them. tester: the page is served by "make dev". open: the id of the lab that is open.
 * Gives { open, trails, tests, kept }: the open lab where it is in none of the other parts, the trail maps, the test labs for a tester, and what is kept in this
 * browser. To a player that is also a test lab with changes, for they would be lost to them with the lab.
 */
export function trackLists(labs, { tester = false, open = '' } = {}) {
  const part = (l) => (!l.inProject ? 'kept' : forPlayers(l) ? 'trails' : tester ? 'tests' : l.draft ? 'kept' : l.id === open ? 'open' : ''), of = (name) => labs.filter((l) => part(l) === name);
  return { open: of('open'), trails: of('trails'), tests: of('tests'), kept: of('kept') };
}

/** What stands under a track's name: one line on what it is. A player's track says whose it is; one's own on the game server, how it is shared (state). */
export function aboutTrack(t) {
  if (t.kind === 'shared' && t.mine) return `Yours, ${t.state}`;
  if (t.kind === 'shared' && t.by) return `by ${t.by}${Number.isInteger(t.plays) ? `, ${count(t.plays, 'game', 'games')}` : ''}`;
  return first(t.tip) || (t.size ? `${t.size} m pad on a ${t.cell} m grid${t.starts === 0 ? ', no start yet' : ''}` : '');
}

/** A vehicle's name inside a sentence: "the short wheelbase", "the Low Range from a model". A name that describes loses its capital, a proper name keeps it. */
export const theName = (name) => `the ${String(name || 'truck').replace(/,/g, '').replace(/^[A-Z](?=[a-z]+ [a-z])/, (x) => x.toLowerCase())}`;

// How a fitted part reads in a line, by its option in upgrades.js. c: the name of the choice.
const PART = { lift: (c) => `lift ${c}`, springs: (c) => `${c.toLowerCase()} springs`, dampers: (c) => `${c.toLowerCase()} dampers`, bars: () => 'anti-roll bars disconnected', tyres: (c) => `${c} tyres`, spacers: (c) => `spacers ${c}`, gears: (c) => `${c} axle gears` };

/** The ready-made kit that the upgrades of a text make up, if they are one: "Trail", "Rock crawler". The vehicle as it comes is none. */
const readyKit = (kit) => { const text = kitText(parseKit(kit)); return text ? KITS.find((k) => kitText(k.pick) === text) || null : null; };

/** The upgrades of a kit in words: "Stock", "Trail kit: lift +5 cm, long travel dampers, 33 inch tyres", or the parts alone. */
export function kitLine(kit) {
  const p = parseKit(kit), parts = OPTIONS.filter((o) => p[o.id] !== o.choices[0].id).map((o) => { const c = o.choices.find((x) => x.id === p[o.id]).name; return PART[o.id] ? PART[o.id](c) : `${o.name.toLowerCase()} ${c.toLowerCase()}`; });
  if (!parts.length) return 'Stock';
  const ready = readyKit(kit);
  return ready ? `${ready.name} kit: ${parts.join(', ')}` : upper(parts.join(', '));
}

/**
 * What the main button will do when only the upgrades changed and the vehicle is the loaded one: "Fit the Trail kit and drive" for a
 * ready-made kit, "Fit the upgrades and drive" for a pick of one's own, "Take the upgrades off and drive" for back to the vehicle as it comes.
 */
function fitWords(kit) {
  const ready = readyKit(kit);
  return ready ? `Fit the ${ready.name} kit and drive` : kitText(parseKit(kit)) ? 'Fit the upgrades and drive' : 'Take the upgrades off and drive';
}

/** The names of the mods of a choice, in the order they are offered in. */
export const modNames = (ids, mods = []) => mods.filter((m) => ids.includes(m.id)).map((m) => m.name);

/** Which rows hold a choice that is not loaded yet: 'track', 'truck' and 'mods', in the card's order. */
export function waiting(loaded, picked) {
  const out = [];
  if (picked.track !== loaded.track) out.push('track');
  if (picked.car !== loaded.car || picked.kit !== loaded.kit) out.push('truck');
  if (!sameSet(picked.mods, loaded.mods)) out.push('mods');
  return out;
}

/**
 * What the main button will do, in its own words. known: { tracks, vehicles, mods }, the lists that give the names. The vehicle and its
 * upgrades are one choice, the truck: another vehicle is named, whatever is fitted to it, and upgrades alone are said by fitWords.
 */
export function mainWords(loaded, picked, known = {}) {
  const what = waiting(loaded, picked);
  if (!what.length) return 'Drive';
  if (what.length === 2) return 'Load both and drive';
  if (what.length === 3) return 'Load all three and drive';
  if (what[0] === 'track') return `Load ${picked.track ? trackOf(picked.track, known.tracks).name || 'the track' : 'the open world'} and drive`;
  if (what[0] === 'truck') return picked.car === loaded.car ? fitWords(picked.kit) : `Load ${theName((known.vehicles || []).find((v) => v.id === picked.car)?.name)} and drive`;
  const names = modNames(picked.mods, known.mods);
  return names.length ? `Load ${names.join(' and ')} and drive` : 'Load without game mods and drive';
}

/**
 * The address a choice is loaded at, without its "#": lab=steps&car=swb&kit=lift-5&mods=horn, as main.js reads it. game: the code of
 * the online game the page stays in, whose track and mods are its own. edit: open the editor there.
 */
export function addressOf({ track = '', car = '', kit = '', mods = [] }, { game = '', edit = false } = {}) {
  const where = game ? `game=${game}` : track.startsWith('shared:') ? `track=${track.slice(7)}` : track ? `lab=${track}` : '';
  return [where, car && car !== 'stock' ? `car=${car}` : '', kit ? `kit=${kit}` : '', mods.length && !game ? `mods=${mods.join(',')}` : '', edit ? 'edit' : ''].filter(Boolean).join('&');
}

/**
 * The Company row: { value, sub }, and who: the sentence on who is here, for the Company sheet. game: the code of the online game the
 * page is in, '' otherwise. names: who else is here. text: what there is to say when nobody is. problem: it says that something went
 * wrong, so the row shows its first sentence.
 */
export function companyWords({ game = '', names = [], text = '', problem = false } = {}) {
  const who = names.length ? `With you: ${names.join(', ')}.` : text;
  if (game) return { value: `Game ${game}`, sub: names.length ? `${count(names.length + 1, 'driver', 'drivers')}. ${who}` : problem ? first(text) : text, who };
  return { value: names.length ? `${count(names.length, 'other', 'others')} here` : 'Alone', sub: names.length ? names.join(', ') : problem ? first(text) : '', who };
}

// --- one press: the main button loads the page again, and the driver is at the wheel without pressing Drive there -------

/** The name of the mark in the tab's storage, and for how many ms one counts: over the page loading itself again, and not much longer. */
export const MARK = 'low-range-and-drive', MARK_LASTS = 120e3;

/** The mark that the main button leaves in the tab before the page loads itself again at `address`: this load was asked for with "and drive". */
export const markOf = (address, now) => JSON.stringify({ to: address, at: now });

/**
 * Whether a mark says that the page at `address` was loaded by the main button a moment ago. One for another address says nothing, nor
 * does an old one: a link opened in the same tab, or a tab the browser brought back, shows the card as ever.
 */
export function marked(text, address, now) {
  try { const m = JSON.parse(text); return !!m && m.to === address && Number.isFinite(m.at) && now >= m.at && now - m.at < MARK_LASTS; } catch { return false; }
}

/**
 * Why the card stays up when the page is loaded: 'link', 'stopped', 'loading', 'note' or 'game'. '' when it does not: the main button asked
 * for this load, nothing has to be read first, and the driver goes straight to the wheel.
 *   asked: the main button asked for this load (marked). A link, a bookmark and a reload by hand did not: 'link'.
 *   failed: the simulator cannot go on, and the card says so: 'stopped'.
 *   notes: what went wrong while loading, each saying what to do: a track, a game, a vehicle, upgrades or a game mod that could not be had: 'loading'.
 *   said: what stands in the card's place for notes, { text, wrong }. What went wrong is read first: 'note'. What only tells holds nobody
 *     back: it is said on the dash at the wheel, and stands on the card when H brings it back.
 *   game, line: in an online game, what the line to it said first. Anything but 'welcome' keeps the card: the game is full or has ended,
 *     the server does not have the vehicle, the line dropped, or no word has come yet: 'game'.
 */
export function staysFor({ asked = false, failed = false, notes = [], said = null, game = false, line = '' } = {}) {
  if (!asked) return 'link';
  if (failed) return 'stopped';
  if (notes.length) return 'loading';
  if (said && said.wrong) return 'note';
  if (game && line !== 'welcome') return 'game';
  return '';
}

// --- the card on the page -----------------------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);
/** Take the mark out of the tab's storage: it is read once, so that the next load, by hand or from a link, shows the card. */
const takeMark = () => { try { const text = sessionStorage.getItem(MARK); sessionStorage.removeItem(MARK); return text; } catch { return null; } };
/** An element with properties and children. */
export const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'class') e.className = v; else if (k === 'data') Object.assign(e.dataset, v); else if (k.startsWith('aria') || k === 'role') e.setAttribute(k, v); else e[k] = v; }
  e.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false && x !== ''));
  return e;
};
/** Fill `root` with segments to pick one from: radio buttons, so the arrow keys move in them. items: [value, text, tip]. */
export const segments = (root, name, items, picked, onPick = () => {}) => root.replaceChildren(...items.map(([value, text, tip]) => {
  const input = h('input', { type: 'radio', name, value: String(value), checked: String(value) === String(picked) });
  input.addEventListener('change', () => onPick(String(value)));
  return h('label', tip ? { title: tip } : {}, input, h('span', {}, text));
}));
const check = (root, name, value) => { for (const i of root.querySelectorAll(`input[name="${name}"]`)) i.checked = i.value === String(value); };
/** A switch with a name and, if there is one, a line about it. It does not flip itself: flip(on) is asked, and whoever owns what it stands for sets it. */
const switchOf = (name, tip, flip) => {
  const b = h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': 'false' }, h('span', {}, h('b', {}, name), tip ? h('small', {}, tip) : null), h('span', { class: 'sw', 'aria-hidden': 'true' }, h('span', {}, 'Off'), h('i')));
  b.addEventListener('click', () => flip(b.getAttribute('aria-checked') !== 'true'));
  return b;
};
const setSwitch = (b, on) => { b.setAttribute('aria-checked', String(on)); b.querySelector('.sw span').textContent = on ? 'On' : 'Off'; };

const TITLES = { track: 'Track', mods: 'Game mods', company: 'Company', setup: 'Set-up', controls: 'Controls' };
const FORMS = { newlab: 'New lab', newtrail: 'New trail', report: 'Report' };   // the forms that open in the place of the Track sheet's lists
const LISTS = ['track', 'track-players', 'track-mine'];   // the lists a track is picked from: each is a group of radio buttons of its own, so that Tab reaches each

export class StartCard {
  constructor() {
    this.el = $('card'); this.go = $('go'); this.box = $('sheet');
    this.page = null; this.loaded = null; this.picked = null; this.game = null; this.lab = null;
    this.known = { tracks: [WORLD], vehicles: [], mods: [] };          // what gives the choices their names
    this.busy = { text: 'Starting', p: 0 };                            // while the page loads: what is being done, and how far it is
    this.asked = marked(takeMark(), location.hash.slice(1), Date.now());   // the main button asked for this load, "... and drive": see arrive
    this.failed = false; this.leaving = false; this.said = null;       // said: the one note under the title, { text, wrong, keep }
    this.standing = '';                                                // what the game server says to everyone: it shows when nothing else is said
    this.sheet = ''; this.sub = ''; this.opener = null;                // the open sheet, the form open in its place, and what opened it
    this.tab = 'labs'; this.back = null;                               // the tab of the Track sheet, and what gets the keyboard back from a form
    this.onShow = null; this.onDraw = null;                            // for the game server's parts: onShow(sheet, tab) when a sheet or a tab comes up, onDraw() after each drawing
    this.onLeave = null;                                               // onLeave(sub) when a form is left, with Cancel, with Escape or with its sheet
    this.server = ''; this.here = { names: [], text: '', problem: false };
    this.switches = new Map(); this.level = 0; this.animalsOn = true;
    this.phone = window.matchMedia('(max-height: 500px)'); this.narrow = window.matchMedia('(max-width: 880px)');

    for (const b of this.el.querySelectorAll('[data-sheet]')) b.addEventListener('click', () => { if (this.sheet === b.dataset.sheet) this.close(); else this.open(b.dataset.sheet, b); });
    $('row-truck').addEventListener('click', () => this.garage());
    $('sheet-close').addEventListener('click', () => this.close());
    this.go.addEventListener('click', () => this.act());
    $('keep').addEventListener('click', () => this.keep());
    $('edit').addEventListener('click', () => { if (this.page) this.page.edit(); });
    // Escape closes the sheet, also from a field in it, where the page's own keys rest. Enter in a list takes the pick to the main button.
    // Tab goes from the end of the sheet on to the main button, and back from its beginning to the row that opened it.
    this.box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.escape(); return; }
      if (e.key === 'Enter' && e.target.matches?.('input[type="radio"][name^="track"]')) { e.preventDefault(); this.close(false); this.go.focus(); return; }
      if (e.key !== 'Tab') return;
      const list = this._tabbable(), at = document.activeElement, row = this.opener && getComputedStyle(this.opener).visibility !== 'hidden' ? this.opener : this.go;   // on a phone the rows are under the sheet
      if (!e.shiftKey && at === list[list.length - 1]) { e.preventDefault(); (this.go.disabled ? row : this.go).focus(); }
      else if (e.shiftKey && at === list[0]) { e.preventDefault(); row.focus(); }
    });
    // The tabs of the Track sheet: a press shows one, and the arrow keys, Home and End move between them.
    const tabs = $('track-tabs');
    for (const b of tabs.children) b.addEventListener('click', () => this.showTab(b.dataset.tab));
    tabs.addEventListener('keydown', (e) => {
      const all = [...tabs.children], i = all.indexOf(document.activeElement), to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -9;
      if (to === -9 || i < 0) return;
      e.preventDefault(); const b = all[(to + all.length) % all.length]; this.showTab(b.dataset.tab); b.focus();
    });
    this.go.addEventListener('keydown', (e) => { if (e.key === 'Tab' && e.shiftKey && this.sheet) { const list = this._tabbable(); if (list.length) { e.preventDefault(); list[list.length - 1].focus(); } } });
    window.addEventListener('resize', () => this.refresh());
    if (window.ResizeObserver) { const ro = new ResizeObserver(() => this.place()); for (const el of [this.el, $('bottom'), this.box]) ro.observe(el); }
    this.refresh();
  }

  // --- while the page loads, and when it cannot

  /** What is being done just now, for the main button to say. */
  loading(text) { if (this.busy) { this.busy.text = text; this.refresh(); } }

  /** How far the loading is, from 0 to 1. */
  progress(f) { if (this.busy) { this.busy.p = Math.max(0, Math.min(1, f)); this._bar(); } }

  /** The simulator cannot go on: the card says so and shows nothing else. text says what to do; detail is the error as it came. */
  fail(text, detail = '') {
    this.failed = true; this.busy = null; this.leaving = false; this.close(false);
    this.said = { text, wrong: true, keep: true }; $('detail').textContent = detail; $('detail').hidden = !detail;
    this.el.classList.remove('hidden'); this.el.classList.add('error'); document.body.classList.add('card-up');
    this.refresh();
  }

  /** What is being loaded is known: show it in the rows, while the world is still being built. what: loaded, track, truck, lab, game, server and mods, as begin takes them. */
  expect(what) { this._know(what); this.refresh(); }

  _know(page) {
    this.loaded = clone(page.loaded); this.picked = clone(page.loaded); this.server = page.server || this.server; this.game = page.game || null; this.lab = page.lab || null;
    this.mark = page.track.kind === 'world' ? page.track.mark || '' : '';
    this.known = { tracks: [page.track.kind === 'world' ? { ...WORLD, mark: this.mark } : { ...page.track, id: page.loaded.track }, ...(page.track.kind === 'world' ? [] : [WORLD])], vehicles: [page.truck], mods: page.mods };
  }

  /**
   * The world is built: show it, and take choices. page holds what the card shows
   *   loaded: the choice this page was loaded with, and track: { kind, name, tip, by, mark } of it
   *   truck: { id, name } of the vehicle; lab: the open lab, or null; starts: how many starts the ground has
   *   game: the online game the page is in, or null; server: 'game' on the game server, '' otherwise (see serve)
   *   mods: the game mods there are to pick; notes: what went wrong while loading, each saying what to do
   *   tracks(): the labs as listLabs of editor/labs.js gives them; vehicles(): the vehicles as garage.js lists them, for their names
   *   nature, graphics: the levels to pick from; effects: what may be switched on besides; sizes, cells, cellsFor(size), surfaces, newLab: what a new lab can be, and what it is unless told
   * and what it may do
   *   drive(); load(choice): load the page again at the choice's address, and call depart() just before; edit(); garage(): show the garage on the picked truck (the card has covered itself before, see cover)
   *   makeLab({ name, size, cell, surface, copy }): keep a new lab and open it in the editor, or throw an Error that says what to do
   *   setNature(level, animals), setGraphics(id), setEffect(id, on), setDamage(on), setFull(on), rename(name): each answered through nature(), graphics(), effects(), damage(), full(), and by the name as it was taken
   */
  begin(page) {
    this.page = page; this._know(page);
    this._mods(); this._setup(); this._labForm(); this._company();
    if (this.tabbed) { $('track-labs').setAttribute('role', 'tabpanel'); $('track-labs').setAttribute('aria-labelledby', 'tab-labs'); }
    if (page.lab) {
      const n = page.starts;
      $('help-next').textContent = n > 1 ? 'Go to the next start. A run from a start to its green poles is timed.' : 'Back to the start';
      $('help-jump').textContent = n > 1 ? `Jump to one of the ${n} starts. A run from a start to its green poles is timed.` : 'Back to the start';
    }
    $('driver-note').hidden = !page.game;
    $('driver-name').addEventListener('change', (e) => { e.target.value = page.rename(e.target.value); this._tell(`Your name is ${e.target.value}.`); });
    page.vehicles().then((list) => { this.known.vehicles = list; this.refresh(); }).catch((e) => console.warn('Vehicle list not loaded:', e));
    this.tracks();
    if (page.notes.length) this.said = { text: page.notes.join(' '), wrong: true };
    if (this.asked) this.refresh(); else this._ready();   // after "... and drive" the card goes on saying that it loads, until the page is set up (arrive)
  }

  /** The loading is over: the card takes choices. */
  _ready() { this.busy = null; this.refresh(); this.go.focus(); }

  /**
   * The main button asked for this load, and the page is set up. Returns whether the driver goes straight to the wheel: main.js takes them there.
   * If there is something to read first (staysFor), the card comes up as after any other load. line: in an online game, what the line to it said first.
   */
  arrive(line = '') {
    const stays = staysFor({ asked: this.asked, failed: this.failed, notes: this.page ? this.page.notes : [], said: this.noted, game: !!this.game, line });
    this.asked = false;
    if (stays) this._ready(); else { this.busy = null; this.refresh(); }
    return !stays;
  }

  /** The page is about to load itself again because the main button said so: leave the mark that takes the driver straight to the wheel there. */
  depart() { try { sessionStorage.setItem(MARK, markOf(location.hash.slice(1), Date.now())); } catch { /* no storage: the card comes up there, and Drive is pressed on it */ } }

  // --- what the page tells the card afterwards

  get shown() { return !this.el.classList.contains('hidden'); }
  show() { this.el.classList.remove('hidden'); document.body.classList.add('card-up'); this.refresh(); this.go.focus(); }
  hide() { this.close(false); this.el.classList.add('hidden'); document.body.classList.remove('card-up'); }

  /** The garage lies over the card, or no longer. back: it was left by "Back", so the keyboard is on the Truck row again, which opened it. */
  cover(on, back = false) { this.el.inert = this.box.inert = on; if (!on && back && this.shown) $('row-truck').focus(); }

  /** Say something in the one place for notes, under the title: amber for a note, the signal colour for what went wrong. '' takes it away. */
  note(text, wrong = false) { this.said = text ? { text, wrong } : null; this._note(); }

  /** A note that was read goes when the driver turns to something else: a sheet opened or closed. Nothing moves on the card by itself. */
  settle() { if (this.said && !this.said.keep) { this.said = null; this._note(); } }

  /** What the game server says to everyone, for as long as it says it: it stands in the place for notes whenever nothing else does. */
  notice(text) { this.standing = text || ''; this._note(); }

  /** The page is served by something to drive together on: 'dev' the dev server, 'game' the game server. The Company row shows from then on. */
  serve(kind) { this.server = kind; this._company(); this.refresh(); }

  /** Who else is here. names: the other drivers. text: what to say when there are none, or what went wrong (problem), saying what to do.
   *  What went wrong stands in the place for notes as well, in full and for as long as it lasts; the Company row has its first sentence. */
  together(names, text = '', problem = false) { this.here = { names, text, problem }; this._company(); this._note(); this.refresh(); }

  /** The driver's name, for its field. */
  driver(name) { $('driver-name').value = name; }

  /** How much of nature is drawn now. */
  nature(level, animals) { this.level = level; this.animalsOn = animals; check($('nature-pick'), 'nature', level); setSwitch(this.animals, animals); $('nature-note').textContent = this.page.nature[level].tip; }

  /** Which graphics are picked, and the line about what is drawn now. */
  graphics(id, tip) { check($('graphics-pick'), 'graphics', id); $('graphics-note').textContent = tip; }

  /** Which effects are drawn, { id: on }, and why none can be switched on, if so. */
  effects(on, why = '') { for (const [id, b] of this.effectsOf) { setSwitch(b, on[id]); b.disabled = !!why; } $('effects-note').textContent = why; }

  /** The page fills the screen, or no longer. */
  full(on) { setSwitch(this.fills, on); }
  /** Does this page's truck take damage? why: why that cannot be switched here, if so. */
  damage(on, why = '') { setSwitch(this.harm, on); this.harm.disabled = !!why; $('damage-note').textContent = why || (on ? 'Hard hits wear the parts of the truck, until they break. Recover repairs them.' : 'Nothing on the truck wears or breaks.'); }

  /** can: this browser has full screen for a page. hint: it has none, and is a phone that can put the game on its home screen instead. */
  screen(can, hint) { this.fills.hidden = !can; $('full-note').hidden = !hint; $('full-sec').hidden = !can && !hint; }

  // --- the choices

  /** The rows that hold a choice that is not loaded yet. */
  get waits() { return this.page ? waiting(this.loaded, this.picked) : []; }

  /** What the main button says for the choice as it now stands. The garage's main button says the same (workshop.js). */
  get words() { return this.page && !this.failed ? mainWords(this.loaded, this.picked, this.known) : 'Drive'; }

  /** Change the choice: { track }, { car }, { kit } or { mods }. */
  pick(patch) { if (!this.picked) return; Object.assign(this.picked, patch); this.refresh(); }

  /** Put the choices back to what is loaded. */
  keep() { this.picked = clone(this.loaded); this.refresh(); this.go.focus(); this._tell('The choices are back to what is loaded.'); }

  /** The main button was pressed. */
  act() { if (!this.page || this.busy || this.failed || this.leaving) return; if (this.waits.length) this.load(); else this.page.drive(); }

  /** Load what is picked, and drive. The page does it by loading itself again at the choice's address, with a mark for the card there (depart, arrive). */
  load() {
    if (!this.page || this.leaving) return;
    this.close(false); this.leave();
    Promise.resolve().then(() => this.page.load(clone(this.picked))).catch((e) => { console.warn(e); this.leave(false); this.note('That could not be loaded. Reload the page, then pick it again.', true); });
  }

  /**
   * The page goes to another track, or writes the lab that it goes to next: from here on nothing on the card can be picked, closed or cancelled, for the lab would be there all the same.
   * on: false when nothing came of it.
   */
  leave(on = true) { this.leaving = on; for (const b of [$('sheet-close'), $('lab-cancel'), $('trail-cancel')]) b.disabled = on; this.refresh(); }

  /** Fetch the labs and list the tracks afresh: the one that is open if it is in no other part, the open world, the trail maps, with "make dev" the test labs, then what is kept in this browser. */
  async tracks() {
    const { page } = this, list = $('track-list');
    try {
      const { labs: found, writable, unread } = await page.tracks(), at = page.loaded.track, world = { ...WORLD, mark: this.mark };
      // An online game is on the server's version of its lab, so what this browser holds of that lab is not what is open.
      const labs = page.game ? found.filter((l) => l.inProject || l.id !== at).map((l) => (l.id === at ? { ...l, draft: false } : l)) : found;
      const all = labs.map((l) => ({ ...l, kind: 'lab', mark: !l.inProject ? 'This browser only' : l.draft ? 'Unsaved changes' : '' })), { open, trails, tests, kept } = trackLists(all, { tester: writable, open: at });
      const here = at && !labs.some((l) => l.id === at) ? [{ ...(this.known.tracks.find((t) => t.id === at) || {}), ...page.track, id: at }] : [];   // a player's track, or a game's lab that is not among the labs
      this.known.tracks = [...here, world, ...all, ...this.known.tracks.filter((t) => t.kind === 'shared' && t.id !== at)];   // the tracks of the game server stay known (see know)
      const option = (t) => this.option('track', t, t.kind === 'shared' ? [aboutTrack(t), first(t.tip)].filter(Boolean).join('. ') : aboutTrack(t));
      list.replaceChildren(...[...here, ...open, world, ...trails].map(option),
        ...(unread ? [h('p', { class: 'say' }, 'The list of trail maps could not be loaded. Check your connection, then reload the page.')] : []),
        ...(tests.length ? [h('div', { role: 'group', 'aria-labelledby': 'tests-head', 'aria-describedby': 'tests-note' }, h('p', { class: 'legend', id: 'tests-head' }, 'Test labs'), h('p', { class: 'hint', id: 'tests-note' }, 'Players do not see these in their list, but a link to one opens it for them.'), tests.map(option))] : []),
        ...(kept.length ? [h('p', { class: 'legend' }, 'Kept in this browser')] : []), ...kept.map(option),
        ...(unread || trails.length || tests.length || kept.length ? [] : [h('p', { class: 'say' }, writable ? 'No lab tracks yet. Run "make starter-labs" in the project folder for the starter set, or make your own with New lab.' : 'There are no trail maps here yet. Make your own with New trail.')]));
      // Under New lab: where a lab made here is kept. The dev server writes it into the project, so there is nothing to say; a driver on the game server has no project to save into, but can put it on the server.
      $('lab-hint').textContent = writable ? '' : this.server === 'game' ? 'A lab you make here is kept in this browser. "Save this track" under My tracks puts it on the server.' : 'Labs you make here are kept in this browser. Run the simulator with "make dev" to save them into the project.';
      this.refresh();
    } catch (e) { console.warn('Lab list not loaded:', e); }
  }

  /**
   * Tracks from elsewhere than the list of labs: those that players share on the game server, and one's own there. Each is
   * { id: 'shared:' and its id, kind: 'shared', name, tip, by, plays } or { ..., mine: true, state }. The rows and the main button name them from here.
   */
  know(tracks) {
    for (const t of tracks) { const i = this.known.tracks.findIndex((x) => x.id === t.id); if (i < 0) this.known.tracks.push(t); else this.known.tracks[i] = { ...this.known.tracks[i], ...t }; }
    this.refresh();
  }

  // --- the sheets

  /** On the game server, outside a game, the Track sheet has tabs: the open world with the trail maps, the tracks players share, and one's own. */
  get tabbed() { return this.server === 'game' && !this.game; }

  /** Show one of the Track sheet's tabs: 'labs', 'players' or 'mine'. */
  showTab(tab) { this.tab = tab; this.sub = ''; this.back = null; this._parts(); this.place(); if (this.onShow) this.onShow('track', tab); }

  /** The Truck row was pressed: the garage opens over the card, on the picked truck. What is picked there is the card's choice from then on (pick). */
  garage() { if (!this.page || this.busy || this.failed || this.leaving) return; this.close(false); this.settle(); this.cover(true); this.page.garage(); }

  /** Open a sheet by its name: track, mods, company, setup or controls. opener: what gets the keyboard back when it closes. */
  open(name, opener = null) {
    if (this.failed || this.leaving || !TITLES[name] || ((!this.page || this.busy) && name !== 'controls')) return;   // the keys can be read while the page loads
    if (this.sheet) this.close(false);
    this.settle();
    this.sheet = name; this.sub = ''; this.opener = opener || this.el.querySelector(`[data-sheet="${name}"]`);
    for (const p of this.box.querySelectorAll('.pane')) p.hidden = p.id !== `pane-${name}`;
    this._parts();
    this.box.hidden = false; document.body.classList.add('sheet-open');
    for (const s of this.box.querySelectorAll('.sheet-scroll, #sheet-body')) s.scrollTop = 0;
    this.refresh();
    (this._first() || $('sheet-close')).focus();
    if (this.onShow) this.onShow(name, name === 'track' && this.tabbed ? this.tab : '');
  }

  /** Close the sheet. back: the keyboard goes back to what opened it. Returns whether one was open. */
  close(back = true) {
    if (!this.sheet || this.leaving) return false;
    const { opener } = this;
    if (back) this.settle();
    this._leave(); this.sheet = ''; this.sub = ''; this.back = null; this.box.hidden = true; document.body.classList.remove('sheet-open');
    this.refresh();
    if (back && opener && !opener.hidden && !opener.disabled) opener.focus();
    return true;
  }

  /** Escape was pressed: a form in a sheet goes first, then the sheet. Returns false when there was neither, and the key is the page's. While the page leaves it does nothing. */
  escape() { if (this.leaving) return true; if (this.sub) { this.form(''); return true; } return this.close(); }

  /**
   * Open a form in the place of the Track sheet's lists: 'newlab' for a new lab, 'newtrail' for a trail map (trailForm.js), 'report' for what is wrong with a player's track. '' goes
   * back to the lists. to: what takes the keyboard in the form. back: what takes it when the form is left.
   */
  form(sub, to = null, back = null) {
    if (this.leaving) return;
    const was = this.back;
    this._leave(); this.sub = sub; this.back = sub ? back : null; this._parts(); this.place();
    (sub ? to || $('sheet-close') : was && was.isConnected && was.offsetParent !== null ? was : this._first() || $('sheet-close')).focus();
  }

  /** Whatever form is open is left. */
  _leave() { if (this.sub && this.onLeave) this.onLeave(this.sub); }

  /** The title of the sheet, and which of its parts show. */
  _parts() {
    const { sheet, sub } = this, tab = this.tabbed ? this.tab : 'labs'; let any = false;
    $('sheet-title').textContent = FORMS[sub] || TITLES[sheet] || '';
    $('track-tabs').hidden = !this.tabbed || !!sub;
    for (const b of $('track-tabs').children) { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; $(`track-${b.dataset.tab}`).hidden = !on || !!sub; }
    $('lab-form').hidden = sub !== 'newlab'; $('trail-form').hidden = sub !== 'newtrail'; $('report-form').hidden = sub !== 'report';
    for (const f of $('sheet-foot').children) { f.hidden = f.dataset.foot !== sheet || !!sub || (sheet === 'track' && tab !== 'labs'); any = any || !f.hidden; }
    $('sheet-foot').hidden = !any;
  }

  /** What takes the keyboard when the sheet opens. */
  _first() {
    const q = (s) => this.box.querySelector(s);
    return { track: () => (this.tabbed ? q('#track-tabs [aria-selected="true"]') : q('input[name="track"]:checked') || q('input[name="track"]')), mods: () => q('#pane-mods [role="switch"]'), setup: () => q('input[name="graphics"]:checked') }[this.sheet]?.() || null;
  }

  /** What Tab stops at in the sheet, in order. Of a group of radio buttons that is the picked one, as in a browser, and of the tabs the one that shows. */
  _tabbable() {
    const all = [...this.box.querySelectorAll('button, a[href], input, select, summary')].filter((e) => !e.disabled && e.tabIndex >= 0 && e.offsetParent !== null);
    return all.filter((e) => e.type !== 'radio' || e.checked || (!all.some((o) => o.type === 'radio' && o.name === e.name && o.checked) && all.find((o) => o.type === 'radio' && o.name === e.name) === e));
  }

  /**
   * One line of a list to pick from. kind: what of the choice it picks, 'track'. t: { id, name, tip, mark, off }, where off is why it cannot be picked.
   * line: what stands under the name. list: the name of the list it stands in, if that is not the first of its kind (see LISTS).
   */
  option(kind, t, line, list = kind) {
    const input = h('input', { type: 'radio', name: list, value: t.id, disabled: !!t.off });
    input.addEventListener('change', () => { this.pick({ [kind]: t.id }); this._tell(`${listName(t)}${this.picked[kind] === this.loaded[kind] ? ', which is loaded' : ', not loaded yet'}. The main button says: ${mainWords(this.loaded, this.picked, this.known)}.`); });
    return h('label', { class: 'opt', title: t.tip || '' }, input, h('span', { class: 'opt-text' }, h('span', { class: 'opt-name' }, listName(t), t.mark ? h('span', { class: 'mark' }, t.mark) : null, h('span', { class: 'mark', data: { loaded: kind, id: t.id }, hidden: true }, 'Loaded')), line ? h('small', {}, line) : null));
  }

  /** The game mods: a line with a switch for each. What a mod puts on the card (.mod-card, see modHost.js) stands under its line, whenever it comes. */
  _mods() {
    const { page } = this, root = $('mods-cards');
    $('mods-game').hidden = !page.game;
    for (const m of page.mods) {
      const line = page.game ? h('div', { class: 'switch' }, h('span', {}, h('b', {}, m.name), h('small', {}, m.tip)))   // in an online game the mods are the game's
        : switchOf(m.name, m.tip, (on) => { this.pick({ mods: page.mods.filter((x) => (x.id === m.id ? on : this.picked.mods.includes(x.id))).map((x) => x.id) }); this._tell(`${m.name} ${on ? 'on' : 'off'}${this.waits.includes('mods') ? ', not loaded yet' : ''}. The main button says: ${mainWords(this.loaded, this.picked, this.known)}.`); });
      line.dataset.line = m.id; root.append(line);
      if (!page.game) this.switches.set(m.id, line);
    }
    const arrange = () => { for (const c of root.querySelectorAll('.mod-card')) { const line = root.querySelector(`[data-line="${c.dataset.mod}"]`); if (line && line.nextElementSibling !== c) line.after(c); } };
    new MutationObserver(arrange).observe(root, { childList: true }); arrange();
  }

  /** Set-up: graphics and nature as segments, the effects, the animals and full screen as switches. */
  _setup() {
    const { page } = this;
    segments($('graphics-pick'), 'graphics', page.graphics.map((g) => [g.id, g.name]), '', (v) => page.setGraphics(v));
    segments($('nature-pick'), 'nature', page.nature.map((n, i) => [i, n.name, n.tip]), '', (v) => page.setNature(Number(v), this.animalsOn));
    this.effectsOf = new Map(page.effects.map((e) => [e.id, switchOf(e.name, '', (on) => page.setEffect(e.id, on))])); $('effects-row').prepend(...this.effectsOf.values());
    this.animals = switchOf('Animals', '', (on) => page.setNature(this.level, on)); $('animals-row').append(this.animals);
    this.harm = switchOf('Damage', '', (on) => page.setDamage(on)); $('damage-row').prepend(this.harm);
    this.fills = switchOf('Full screen', '', (on) => page.setFull(on)); $('full-sec').prepend(this.fills);
  }

  /** The form for a new lab, which opens in the Track sheet. */
  _labForm() {
    const { page } = this, form = $('lab-form'), d = page.newLab;
    const sets = [['lab-size', page.sizes.map((m) => [m, `${m} m`]), d.size], ['lab-cell', page.cells.map((c) => [c, `${c} m`]), d.cell], ['lab-surface', page.surfaces.map((s, i) => [i, s]), d.surface]];
    for (const [id, items, picked] of sets) segments($(id), id, items, picked);
    // A large pad has no fine grid. One that was picked comes back with a smaller pad.
    let fine = d.cell;
    $('lab-cell').addEventListener('change', (e) => { fine = Number(e.target.value); });
    $('lab-size').addEventListener('change', (e) => {
      const can = page.cellsFor(Number(e.target.value)), cell = can.includes(fine) ? fine : can[0];
      for (const x of form.querySelectorAll('input[name="lab-cell"]')) { x.disabled = !can.includes(Number(x.value)); x.checked = Number(x.value) === cell; }
      $('lab-why').textContent = can.length < page.cells.length ? `A pad of ${e.target.value} m has the ${can.join(' or ')} m grid only, for a finer one would be more ground than can be drawn. For the finer grid, pick a smaller pad.` : '';
    });
    $('lab-copy-row').hidden = !page.lab;
    $('lab-copy').addEventListener('change', (e) => { for (const [id] of sets) $(id).closest('fieldset').disabled = e.target.checked; });
    $('lab-new').addEventListener('click', () => this.form('newlab', $('lab-name'), $('lab-new')));
    $('lab-cancel').addEventListener('click', () => this.form(''));
    form.addEventListener('input', () => this.settle());   // what was wrong is being put right
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('lab-name').value.trim(), of = (id) => Number(form.querySelector(`input[name="${id}"]:checked`).value);
      if (!name) { this.note('Give the new lab a name first, for example "Logs, 30 cm".', true); $('lab-name').focus(); return; }
      $('lab-create').disabled = true; this.leave();
      try { await page.makeLab({ name, size: of('lab-size'), cell: of('lab-cell'), surface: of('lab-surface'), copy: !!page.lab && $('lab-copy').checked }); }
      catch (err) { console.warn(err); this.note(err instanceof Error ? err.message : 'The lab could not be created. Reload the page and try again.', true); $('lab-create').disabled = false; this.leave(false); $('lab-create').focus(); }
    });
  }

  /**
   * Who else is here, in the Company sheet: on the dev server a list of who is on this track, in an online game a sentence.
   * The rest of the game server's parts there are its own (onlineCard.js).
   */
  _company() {
    const { names, text } = this.here, game = this.game ? this.game.code : '', list = !game && names.length > 0, say = game ? companyWords({ game, ...this.here }).who : list ? '' : text;
    $('together-sec').hidden = (this.server !== 'dev' && !game) || (!list && !say); $('together-head').hidden = !list;
    $('together-list').replaceChildren(...(list ? names.map((n) => h('li', {}, h('span', {}, n))) : []));
    $('together').textContent = say; $('together').hidden = !say;
  }

  // --- drawing

  /** Say something to whoever does not see the card. */
  _tell(text) { const s = $('said'); s.textContent = ''; setTimeout(() => { s.textContent = text; }, 30); }

  /** What stands in the place for notes, { text, wrong }, or null: what was said last, else what went wrong with the line to the server or the game, else what the game server says to everyone. */
  get noted() {
    const { text, problem } = this.here, lost = problem && text && this.server ? { text, wrong: true } : null;
    return this.said || lost || (this.standing && !this.failed ? { text: this.standing } : null);
  }

  /** Whether the driver has this before them in the place for notes: then the dash does not say it a second time (main.js). */
  says(text) { return this.shown && this.noted?.text === text; }

  _note() {
    const n = this.noted;
    for (const el of [$('note'), $('sheet-note')]) { el.hidden = !n; el.textContent = n ? n.text : ''; el.classList.toggle('wrong', !!n?.wrong); }
  }

  /** The bar in the main button, and the figure beside it. The figure moves in steps of five, so that it is not read out all the time. */
  _bar() {
    const { busy } = this, text = busy ? `${Math.round(busy.p * 20) * 5} %` : 'Ready', s = $('status');
    this.go.style.setProperty('--p', `${Math.round((busy ? busy.p : 0) * 100)}%`);
    if (s.textContent !== text) s.textContent = text;
  }

  _row(id, { label, value, sub = '', mark = '', waits = false, locked = false, hidden = false }) {
    const r = $(id), at = (k) => r.querySelector(`[data-r="${k}"]`);
    r.hidden = hidden;
    if (hidden) return;
    at('label').textContent = label; at('value').textContent = value;
    at('mark').hidden = !mark; at('mark').textContent = mark;
    at('sub').replaceChildren(...(waits ? [h('b', {}, 'Not loaded yet.'), sub ? ` ${upper(sub)}` : ''] : [sub]));
    at('sub').hidden = !waits && !sub;
    r.classList.toggle('pending', waits); r.classList.toggle('locked', locked);
    r.disabled = locked || !!this.busy || this.leaving;
    if (r.dataset.sheet) r.setAttribute('aria-expanded', String(this.sheet === r.dataset.sheet));   // the Truck row opens no sheet, but the garage
  }

  /** Draw the card from what it holds. */
  refresh() {
    const { page, busy, known, game } = this, ready = !!page && !this.failed, l = this.loaded, p = this.picked, what = ready ? waiting(l, p) : [];
    this._note();
    $('rows').hidden = !l || this.failed;
    if (l && !this.failed) {
      const t = trackOf(p.track, known.tracks), car = known.vehicles.find((v) => v.id === p.car);
      this._row('row-track', { label: game ? 'This game\'s track' : 'Track', value: t.name || p.track, sub: aboutTrack(t), mark: t.mark || '', waits: what.includes('track'), locked: !!game });
      this._row('row-truck', { label: 'Truck', value: car ? car.name : p.car, sub: kitLine(p.kit), waits: what.includes('truck') });
      this._row('row-mods', { label: game ? 'This game\'s mods' : 'Game mods', value: modNames(p.mods, known.mods).join(', ') || 'Off', waits: what.includes('mods'), locked: !!game && !l.mods.length, hidden: !game && !known.mods.length });
      this._row('row-company', { label: 'Company', hidden: !this.server, ...companyWords({ game: game ? game.code : '', ...this.here }) });
      $('rows').dataset.n = this.el.querySelectorAll('.row:not([hidden])').length;   // how many rows show: on a phone they stand two by two, and an odd last one takes the whole width (index.html)
    }
    // the main button, and what stands beside it
    const text = busy ? busy.text : this.words;
    this.go.querySelector('.go-text').textContent = this.go.querySelector('.go-fill').textContent = text;
    this.go.classList.toggle('loading', !!busy); this.go.classList.toggle('long', text.length > (this.phone.matches ? 30 : 36));
    this.go.disabled = !ready || !!busy || this.leaving;   // shot.mjs and the tests take a main button that can be pressed for a page that is ready
    this._bar();
    $('status').hidden = !busy && what.length > 0; $('keep').hidden = !!busy || !what.length || this.leaving;
    // the foot
    const edit = $('edit');
    edit.textContent = this.lab ? 'Edit lab' : 'Edit terrain'; edit.hidden = !!game; edit.disabled = !ready || !!busy || this.leaving;
    for (const b of [$('open-controls'), $('open-setup')]) { b.disabled = this.failed || this.leaving || ((!ready || !!busy) && b.dataset.sheet !== 'controls'); b.setAttribute('aria-expanded', String(this.sheet === b.dataset.sheet)); }
    // the sheets: what is picked, what is loaded
    if (ready) {
      for (const list of LISTS) check(this.box, list, p.track);
      for (const m of this.box.querySelectorAll('[data-loaded]')) m.hidden = m.dataset.id !== l[m.dataset.loaded];
      for (const [id, b] of this.switches) setSwitch(b, p.mods.includes(id));
    }
    this._fitGo(); this.place();
    if (this.onDraw) this.onDraw();
  }

  /** A main button whose words take two lines is as wide as the longer of them, not as the card. */
  _fitGo() {
    const { go } = this;
    go.style.width = '';
    if (!this.shown) return;
    const r = document.createRange(); r.selectNodeContents(go.querySelector('.go-text'));
    const lines = [...r.getClientRects()].filter((x) => x.width > 0);
    if (new Set(lines.map((x) => Math.round(x.top))).size < 2) return;
    const cs = getComputedStyle(go);
    go.style.width = `${Math.ceil(Math.max(...lines.map((x) => x.width)) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)) + 1}px`;
  }

  /** Put the card a little above the middle, and the sheet beside it: its top at the card's, or higher when it needs the room. On a phone the sheet stands over the rows. */
  place() {
    const { el, box } = this, H = window.innerHeight;
    if (!this.shown) return;
    if (this.phone.matches) el.style.top = el.style.maxHeight = '';
    else { el.style.maxHeight = `${H - 48}px`; el.style.top = `${Math.round(Math.max(24, Math.min(Math.max(24, H / 2 - 320), H - 24 - el.offsetHeight)))}px`; }
    if (box.hidden) return;
    if (this.phone.matches) { box.style.left = box.style.top = ''; document.documentElement.style.setProperty('--act-h', `${Math.max(0, Math.round(H - $('bottom').getBoundingClientRect().top))}px`); return; }
    if (this.narrow.matches) { box.style.left = box.style.top = ''; return; }
    const c = el.getBoundingClientRect();
    box.style.left = `${Math.round(c.right + 8)}px`;
    box.style.top = `${Math.round(Math.max(24, Math.min(c.top, H - 24 - box.offsetHeight)))}px`;
  }
}
