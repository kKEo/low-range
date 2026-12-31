// The New trail form in the Track sheet: what a trail map can be, a preview that follows every choice, and Create, which keeps the previewed ground as a lab.
//
// The first part needs no page: the choices and their words, the seed, what is said of a map, when a preview is made and when it is thrown away, and what Create does.
// test/trailForm.test.mjs calls it under Node. The class at the end is the form on the page: main.js makes it once the start card is up. The markup and the styles are in
// index.html, the map is drawn as in the terrain editor (render/groundMap.js), and the maps come from trail.js.
//
// A choice is what generateTrail takes, without a name: { kind, size, seed, biome, ground, profile, obstacles }, and for a kind that is raced over laps { laps } as well.

import { KINDS, PROFILES, kindOf, inKm, onTrail, generateTrail } from './trail.js';
import { PROPS } from './props.js';
import { labDef, slug } from './lab.js';
import { segments } from './startCard.js';
import { drawGround, onMap, traceRoad } from './render/groundMap.js';

/** What a player reads of each choice that trail.js has, by its id: what a kind of track is like, what the country looks like, what the ground asks of the driver, where the trail goes. Where a kind needs other words for one of them, they stand under both ids, as in 'trail rough'. */
export const SAY = {
  trail: 'One long way from one edge of the pad to the other, with hairpins, and with forks that join it again.',
  crawl: 'Short, steep and tight: a gully between banks of boulders, with slabs of stone in the way. Low range, and slowly.',
  circuit: 'A closed lap that bulges in and out round the middle of the pad, raced over laps. The poles are the line, and every lap is timed.',
  eight: 'A lap in the shape of an eight, raced over laps. Its two loops meet in a crossing: look out for whoever comes the other way.',
  hill: 'One short run straight up a hillside, or down it, steep all the way and without a hairpin. A sprint against the clock, in low range.',
  trials: 'Several short gullies side by side on one hillside, up and down by turns, each with a start of its own on the number keys. In a match every section is a lane to pick.',
  'trials none': 'Bare sections, without rocks or slabs. The pitches and the bends are enough to do.',
  'trials some': 'Low slabs in every section, up to 18 cm, with room between them. A good way to begin.',
  'trials many': 'Slab after slab in every section, small and large, up to 28 cm. In low range, locked and at a crawl, the truck gets through.',
  'trials rough': 'Slabs upon slabs, up to 42 cm. Too much for most trucks. Fit the Rock crawler upgrades and pick your line: nobody promises that you clear a section.',
  'hill uphill': 'From the foot of the hillside to its top.',
  'hill downhill': 'From the top of the hillside to its foot. Brake early: it is as steep going down.',
  'pine-forest': 'Hills under tall conifers, on grass and earth.',
  'mixed-woodland': 'Rolling hills, dense with leafy trees, conifers and bushes.',
  'rocky-upland': 'Bare rock and gravel with ridges between the bends, and few trees. Without mud, the trail is steeper here.',
  'marsh-meadow': 'Nearly level grass with muddy hollows and bushes. The trail climbs little.',
  hardpack: 'Firm earth with light ruts. The easiest one to start with.',
  rutted: 'Firm earth with deep ruts. They hold the wheels, and it takes a firm turn to get out of them.',
  muddy: 'Mud in the ruts all the way, and mud pits beside them. Take low range and lock both differentials.',
  'gravel-road': 'Loose stones with shallow ruts. The wheels slide sooner, so brake early.',
  uphill: 'From the foot of a hill to its top.',
  downhill: 'From the top of a hill to its foot.',
  mix: 'Up and down by turns, and in the end about as high as at the start.',
  none: 'Nothing lies on the trail. You can drive it fast.',
  some: 'A rock, a log or roots now and then, as on the trails of the open world.',
  many: 'Something to climb over or steer round every few truck lengths. Slow down, and pick a line.',
  rough: 'Large rocks and logs, close together. Take low range and go at a crawl, or you will tip over.',
  'laps 0': 'One run, from the start to the finish.',
  'laps 3': 'Three laps: a sprint.',
  'laps 5': 'Five laps: time enough to find the line.',
  'laps 10': 'Ten laps: a long race, which one mistake does not decide.',
  'crawl none': 'The bare road, without rocks or slabs. The climb and the bends are enough to do.',
  'crawl some': 'Low slabs, up to 18 cm, with room between them. A good way to begin.',
  'crawl many': 'Slab after slab, small and large, up to 28 cm. In low range, locked and at a crawl, the truck gets through as it comes.',
  'crawl rough': 'Slabs upon slabs, up to 42 cm. Too much for most trucks. Fit the Rock crawler upgrades and pick your line: nobody promises that you get through.',
};
/** A kind of track inside a sentence. */
const noun = (kind) => kind.name.toLowerCase();

/**
 * What the form asks for a track of this kind (a row of KINDS), besides the name and the seed, in its order: { key: what of a choice it is, items: [{ value, name, tip: a sentence on it }], first: what is picked unless the driver says otherwise }.
 * How long it says a track is on each pad, test/trailForm.test.mjs measures, and of a course how many sections it has. A kind that is not raced over laps has one thing to pick there, 0, which the form does not show.
 */
export function choicesOf(kind) {
  const offer = (rows) => rows.map(({ id, name }) => ({ value: id, name, tip: SAY[`${kind.id} ${id}`] ?? SAY[id] })), ask = (key, items) => ({ key, items, first: kind.first?.[key] ?? items[0].value });
  return [
    { ...ask('kind', offer(KINDS)), first: kind.id },
    ask('size', Object.entries(kind.pads).map(([m, km]) => ({ value: Number(m), name: kind.sections ? `${m} m, ${kind.sections[m]} sections` : `${m} m, ${km} km`, tip: `A square of ${m} by ${m} m, with ${kind.sections ? `${kind.sections[m]} sections, about ${km} km in all` : kind.laps ? `a lap of about ${km} km` : `about ${km} km of ${noun(kind)}`}.` }))),
    ask('biome', offer(kind.biomes)), ask('ground', offer(kind.grounds)), ask('profile', offer(kind.profiles)), ask('laps', (kind.laps ?? [0]).map((n) => ({ value: n, name: String(n), tip: SAY[`laps ${n}`] ?? `A race over ${n} laps.` }))), ask('obstacles', offer(kind.levels)),
  ];
}

/** A seed from the dice: six digits, which are soon typed on another device. Never `not`, the one that is there. random: as Math.random. */
export function newSeed(random = Math.random, not = -1) { let s; do s = 100000 + Math.floor(random() * 900000); while (s === not); return s; }

/** The seed in a text: { seed }, or { why }, which says what to do. */
export function readSeed(text) {
  const t = String(text).trim(), seed = Number(t);
  return /^\d+$/.test(t) && seed <= 0xffffffff ? { seed } : { why: 'The seed is a whole number from 0 to 4294967295. Type one, or roll the dice.' };
}

/** The facts of a map that generateTrail made, in one line: "2.6 km, climbs 150 m, 4 forks, 12 obstacles". An obstacle is all that lies at one spot. Of forks only a kind that has them speaks, and one that is steep all the way says how steep: "0.14 km, climbs 39 m, as steep as 17°". One that is raced over laps: "0.35 km a lap, 3 laps, 12 obstacles". A course: "4 sections of 60 to 110 m, 35 obstacles". */
export function factsOf({ length, climb, forks, obstacles, terrain, laps, walk, sections }) {
  const recipe = terrain.lab.trail, { way } = PROFILES.find((p) => p.id === recipe.profile), things = obstacles ? `, ${obstacles} ${obstacles === 1 ? 'obstacle' : 'obstacles'}` : '';
  if (laps) return `${inKm(length)} a lap, ${laps} laps${things}`;
  if (sections) { const long = sections.map((q) => q.length); return `${long.length} sections of ${Math.min(...long).toFixed(0)} to ${Math.max(...long).toFixed(0)} m${things}`; }
  return `${inKm(length)}, ${way < 0 ? 'drops' : 'climbs'} ${climb.toFixed(0)} m${way ? '' : ' in all'}${kindOf(recipe).forks ? `, ${forks} ${forks === 1 ? 'fork' : 'forks'}` : ''}${kindOf(recipe).even ? `, as steep as ${(Math.atan(walk.grade) * 180 / Math.PI).toFixed(0)}°` : ''}${things}`;
}

/** The preview in words, for whoever does not see it. */
export function viewWords(made) {
  const { zones } = made.terrain, { x, z, goal } = zones[0], edge = (a, b) => (Math.abs(b) >= Math.abs(a) ? (b > 0 ? 'top' : 'bottom') : a > 0 ? 'left' : 'right');   // as render/groundMap.js lays the map
  return `Map of the ${noun(kindOf(made.terrain.lab.trail))} from above, and how its height changes: ${factsOf(made)}. ${made.laps ? `Its line, where every lap starts and ends, is at the ${edge(goal[0], goal[1])}` : made.sections ? `Its sections lie side by side and are numbered. The first starts at the ${edge(x, z)}, and the last ends at the ${edge(...zones[zones.length - 1].goal)}` : `It starts at the ${edge(x, z)} and ends at the ${edge(goal[0], goal[1])}`}.`;
}

/**
 * The line of a trail's height for a strip of w x h pixels: { points: [[x, y], ...], low, high }. heights: as generateTrail gives them. pad: what stays free all round.
 * A trail that rises less than 30 m does not fill the strip, so that a meadow does not look like a mountain.
 */
export function profileLine(heights, w, h, pad) {
  const all = heights.map((p) => p[1]), low = Math.min(...all), high = Math.max(...all), far = heights[heights.length - 1][0], tall = Math.max(30, high - low);
  return { points: heights.map(([s, y]) => [pad + s / far * (w - 2 * pad), h - pad - (y - low) / tall * (h - 2 * pad)]), low, high };
}

/** What to do when no map came of a choice. e: what was thrown. The generator gives up with a plain Error; anything else is most likely a device short of memory. */
export const whyNot = (e, choice) => (e?.name === 'Error' ? `No ${noun(kindOf(choice))} fits these choices with the seed ${choice.seed}. Roll the dice for another one.` : `The map of ${choice.size} m could not be made on this device. Pick a smaller size, or roll the dice.`);

const LATE = Symbol('a newer choice');
/**
 * Makes a map of the newest choice, and of no other. make(choice, progress) gives a promise of the map, as generateTrail does. show(now) is told where it stands:
 *   { state: 'working', choice }        one is about to be made, or being made
 *   { state: 'ready', choice, made }    here it is
 *   { state: 'failed', choice, text }   there is none, and text says what to do
 * wait: how long a choice has to stand, in ms, before a map is made of it, for whoever types or rolls fast.
 */
export class Previews {
  constructor({ make, show, wait = 250 }) { this.make = make; this.show = show; this.wait = wait; this.now = null; this.turn = 0; this.timer = 0; this.waiting = []; }

  /** Make a map of this choice, after `wait` ms. What was being made for another one stops at its next pause, and never shows. */
  ask(choice, wait = this.wait) { const turn = this._next(); this._say({ state: 'working', choice }); this.timer = setTimeout(() => this._make(turn, choice), wait); }

  /** There can be no map of this choice; text says what to do. */
  refuse(choice, text) { this._next(); this._say({ state: 'failed', choice, text }); }

  /** Nobody looks any more: stop, and let go of the map. Whoever waits gets null. */
  stop() { this._next(); this.now = null; this._tell(); }

  /** How the newest choice came out, once it has: ready or failed, or null after stop. */
  settled() { return this.now?.state === 'working' ? new Promise((ok) => { this.waiting.push(ok); }) : Promise.resolve(this.now); }

  _next() { clearTimeout(this.timer); return ++this.turn; }
  _tell() { for (const ok of this.waiting.splice(0)) ok(this.now); }
  _say(now) { this.now = now; this.show(now); if (now.state !== 'working') this._tell(); }

  async _make(turn, choice) {
    try {
      const made = await this.make(choice, () => { if (turn !== this.turn) throw LATE; });
      if (turn === this.turn) this._say({ state: 'ready', choice, made });
    } catch (e) {
      if (turn !== this.turn) return;
      console.warn('No trail map:', e); this._say({ state: 'failed', choice, text: whyNot(e, choice) });
    }
  }
}

/**
 * Create was pressed: wait for the map of the newest choice, bake that very ground into a lab file (as newTrailDef does with a map of its own), and keep it. Returns the lab, or null when the form was left meanwhile.
 * free(id) gives an id that no lab has yet; keep(def) keeps the lab, or throws an Error that says what to do; still(): is the form still open? say(text): what is being done.
 * seal() is called right before the lab is written: from then on the form must not be left, for the lab would be there although it was cancelled.
 * Throws an Error that says what to do. The preview is as it was then, so the driver can press Create again.
 */
export async function create(previews, name, { free, keep, still = () => true, say = () => {}, seal = () => {} }) {
  say('Making the map');
  const got = await previews.settled();
  if (!got || !still()) return null;
  if (got.state === 'failed') throw new Error(got.text);
  say('Packing the map');
  const { terrain, base } = got.made, id = await free(slug(name));
  terrain.lab.id = id; terrain.lab.name = name;
  const def = await labDef(terrain, base);
  if (!still()) return null;
  say('Saving the lab'); seal();
  try { await keep(def); } catch (e) { throw new Error(`${e.message} The seed ${got.choice.seed} with the same choices makes this map again.`, { cause: e }); }
  return def;
}

// --- the form on the page ------------------------------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);
const AMBER = '#ffb320', BONE = '#ece5d0', GREEN = '#6fd16a', SOOT = '#14140f';
/** The two ends of the trail, on the map and on its profile: a dot where it starts, a square where it finishes. A lap has one mark, the square of its line: without the first of the two places, none is drawn there. */
const ends = (g, a, [bx, by], r) => {
  g.lineWidth = r / 2.5; g.strokeStyle = SOOT;
  if (a) { g.fillStyle = BONE; g.beginPath(); g.arc(a[0], a[1], r, 0, 6.3); g.stroke(); g.fill(); }
  g.fillStyle = GREEN; g.beginPath(); g.rect(bx - r, by - r, 2 * r, 2 * r); g.stroke(); g.fill();
};

/** Where a section of a course starts: its number, dark on a light disc. */
const numbered = (g, n, x, y, r) => {
  g.lineWidth = r / 2.5; g.strokeStyle = SOOT; g.fillStyle = BONE; g.beginPath(); g.arc(x, y, r, 0, 6.3); g.stroke(); g.fill();
  g.fillStyle = SOOT; g.font = `bold ${Math.round(1.5 * r)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), x, y + r / 12);
};

export class TrailForm {
  /** card: the start card. page: free and keep as create takes them, and open(id): load a lab in the editor. */
  constructor(card, page) {
    this.card = card; this.page = page; this.visit = 0; this.busy = false; this.chosen = {};   // chosen: what the driver picked, by the choice. What was not picked is up to the kind of track
    this.previews = new Previews({ make: generateTrail, show: (now) => this._show(now) });
    this._offer(choicesOf(KINDS[0]));
    $('trail-seed').value = newSeed();
    $('trail-seed').addEventListener('input', () => this._ask(400));
    $('trail-dice').addEventListener('click', () => { $('trail-seed').value = newSeed(Math.random, readSeed($('trail-seed').value).seed); card.settle(); this._ask(); });
    // On a touch screen the field for the name would bring up the keyboard, which covers the preview: there it is the first of the choices.
    $('trail-new').addEventListener('click', () => { card.form('newtrail', window.matchMedia('(pointer: coarse)').matches ? $($('trail-kind-ask').hidden ? 'trail-size' : 'trail-kind').querySelector('input:checked') : $('trail-name'), $('trail-new')); this._ask(0); });
    $('trail-form').addEventListener('input', () => card.settle());   // what was wrong is being put right, and on a phone the note takes the room of the facts
    $('trail-cancel').addEventListener('click', () => card.form(''));
    card.onLeave = (sub) => { if (sub === 'newtrail') { this.visit++; this.previews.stop(); } };
    $('trail-form').addEventListener('submit', (e) => { e.preventDefault(); this._create(); });
  }

  /** Put these choices into the form. What the driver picked stays where it is still among them. One with a single thing to pick is not shown. */
  _offer(choices) {
    for (const { key, items, first } of choices) {
      const mine = items.some((i) => String(i.value) === this.chosen[key]) ? this.chosen[key] : first, tip = () => { $(`trail-${key}-tip`).textContent = items.find((i) => String(i.value) === this._picked(key)).tip; };
      segments($(`trail-${key}`), `trail-${key}`, items.map((i) => [i.value, i.name, i.tip]), mine, (value) => {
        this.chosen[key] = value; tip();
        if (key === 'kind') this._offer(choicesOf(kindOf({ kind: value })).filter((c) => c.key !== 'kind'));   // the kinds themselves stay, and so does the keyboard on them
        this._ask();
      });
      tip(); $(`trail-${key}-ask`).hidden = items.length < 2;
    }
  }

  _picked(key) { return $(`trail-${key}`).querySelector('input:checked').value; }

  /** The choices as they stand go to the preview. */
  _ask(wait) {
    const { seed, why } = readSeed($('trail-seed').value), choice = { kind: this._picked('kind'), size: Number(this._picked('size')), seed, biome: this._picked('biome'), ground: this._picked('ground'), profile: this._picked('profile'), obstacles: this._picked('obstacles'), ...(Number(this._picked('laps')) && { laps: Number(this._picked('laps')) }) };
    $('trail-seed').setAttribute('aria-invalid', String(!!why));
    if (why) this.previews.refuse(choice, why); else this.previews.ask(choice, wait);
  }

  _show({ state, made, text }) {
    const view = $('trail-view'), facts = $('trail-facts');
    view.setAttribute('aria-busy', String(state === 'working')); $('trail-form').dataset.state = state;
    if (state === 'working') return;   // the last map stays, dimmed, until the next one is there
    facts.classList.toggle('wrong', state === 'failed');
    facts.textContent = made ? factsOf(made) : text;
    view.setAttribute('aria-label', made ? viewWords(made) : 'No map');
    if (made) { this._map(made); this._profile(made); }
  }

  /** The map from above, with the woods as dots, the forks as thin lines, the trail as a thick one, what lies on them, and its two ends. Of a course every section is a thick line, with its number where it starts, and the paths between them are thin. */
  _map({ terrain: t, laps, sections, paths = [] }) {
    const c = $('trail-map'), g = c.getContext('2d'), at = onMap(t, c.width), [X, Y] = at, { x, z, goal } = t.zones[0];
    drawGround(c, t);
    g.fillStyle = 'rgba(16, 34, 14, 0.75)'; for (const o of t.trees) if (!PROPS[o.kind].lies) g.fillRect(X(o.x) - 1.5, Y(o.z) - 1.5, 3, 3);
    g.lineJoin = g.lineCap = 'round';
    for (const L of paths) { g.strokeStyle = SOOT; g.lineWidth = 5; traceRoad(g, L, at); }
    t.roads.forEach((P, i) => { g.strokeStyle = SOOT; g.lineWidth = i && !sections ? 5 : 8; traceRoad(g, P, at); });
    for (const L of paths) { g.strokeStyle = BONE; g.lineWidth = 2.5; traceRoad(g, L, at); }
    t.roads.slice().reverse().forEach((P, i, all) => { const trail = sections || i === all.length - 1; g.strokeStyle = trail ? AMBER : BONE; g.lineWidth = trail ? 4.5 : 2.5; traceRoad(g, P, at); });
    this._things(g, t, at);
    if (sections) { t.zones.forEach((q, i) => { ends(g, null, [X(q.goal[0]), Y(q.goal[1])], 6); numbered(g, i + 1, X(q.x), Y(q.z), 10); }); return; }
    ends(g, laps ? null : [X(x), Y(z)], [X(goal[0]), Y(goal[1])], 9);
  }

  /** What lies on the trail and its forks, dark on the light line: a log as a bar across it, anything else as a dot. Larger than life, or none of it would show on a large pad. Not what lies in the woods. */
  _things(g, t, [X, Y]) {
    g.strokeStyle = g.fillStyle = SOOT; g.lineWidth = 3;
    for (const o of onTrail(t)) {
      const x = X(o.x), y = Y(o.z);
      if (!PROPS[o.kind].long) { g.beginPath(); g.arc(x, y, 2.2, 0, 6.3); g.fill(); continue; }
      const dx = X(o.x + Math.sin(o.rot)) - x, dy = Y(o.z + Math.cos(o.rot)) - y, k = Math.max(o.r, 6 / Math.hypot(dx, dy)); g.beginPath(); g.moveTo(x - dx * k, y - dy * k); g.lineTo(x + dx * k, y + dy * k); g.stroke();
    }
  }

  /** How high the trail is from its start to its finish; of a track with laps one lap, from the line to the line; of a course its sections one after the other, each with its number where it starts. */
  _profile({ heights, laps, sections }) {
    const c = $('trail-height'), g = c.getContext('2d'), w = c.width, h = c.height = Math.round(w * c.clientHeight / c.clientWidth) || 112, { points } = profileLine(heights, w, h, 14), last = points[points.length - 1];
    g.lineJoin = 'round'; g.lineWidth = 4.5; g.strokeStyle = AMBER; g.fillStyle = 'rgba(255, 179, 32, 0.22)';
    const line = () => { g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); };
    line(); g.lineTo(last[0], h); g.lineTo(points[0][0], h); g.fill(); line(); g.stroke();
    if (sections) { ends(g, null, last, 7); let k = 0; sections.forEach((q, i) => { numbered(g, i + 1, points[k][0], points[k][1], 10); k += q.heights.length; }); return; }
    ends(g, laps ? null : points[0], last, 9); if (laps) ends(g, null, points[0], 9);
  }

  async _create() {
    if (this.busy) return;
    const name = $('trail-name').value.trim(), go = $('trail-create'), was = go.textContent, { visit } = this;
    if (!name) { this.card.note('Give the new trail a name first, for example "Ridge run".', true); $('trail-name').focus(); return; }
    let sealed = false; const hold = (on) => { this.busy = $('trail-picks').disabled = go.disabled = on; };
    hold(true);
    try {
      const def = await create(this.previews, name, { ...this.page, still: () => visit === this.visit, say: (text) => { go.textContent = text; }, seal: () => { sealed = true; this.card.leave(); } });
      if (def) { await this.page.open(def.id); return; }   // the page loads again
    } catch (err) {
      console.warn(err); if (this.previews.now?.state !== 'failed') this.card.note(err.message, true);   // why there is no map stands where its facts would be
    }
    if (sealed) this.card.leave(false);   // not otherwise: the driver may have left the form with the main button, and then the page is on its way
    hold(false); go.textContent = was;
    if (visit === this.visit) (this.previews.now?.state === 'failed' ? $('trail-seed') : go).focus();
  }
}
