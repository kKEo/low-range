// Lab tracks: small pads that hold one obstacle or a short track, for finding out what the truck can do on
// one kind of ground. A lab is a level pad plus the same record of edits the world editor saves, with a
// name, its starts (where the number keys put the truck) and, for a timed run, a finish for each start.
//
// Labs are kept as small modules in the project's labs/ folder, so they are permanent and travel with the
// project, and each one is loaded only when it is picked. Nothing here draws or touches browser storage,
// so the tools and the tests run it under Node.

import { Terrain } from './terrain.js';
import { SURF, FILE_VERSION, surfaceTable, surfaceMap } from './surfaces.js';
import { snapshotBase, applyEdits, collectEdits, isEmpty, encode, decode, MUD_VERSION, POOL_VERSION } from './terrainEdit.js';

export const FORMAT = 'low-range-lab';
export const SIZES = [64, 96, 128, 192, 256, 384, 512];   // pad edge, metres
export const CELLS = [0.25, 0.5];                // grid, metres: the finer one gives steeper steps and ledges
const MOST = 1024;                               // squares along an edge: more ground than that is too much to draw and to send
/** The grids a pad of this size can have. One over 256 m has the coarser one only. */
export const cellsFor = (size) => CELLS.filter((cell) => size / cell <= MOST);
export const NEW_LAB = { size: 128, cell: 0.25, level: 10, surface: SURF.DIRT };
export const MAX_STARTS = 10;
export const EDGE = 6;                           // the truck is put back this far from the pad's edge

/** Whether a lab of the project is offered to players: a trail map is. Every other one is a test lab, which opens by its link (#lab=steps) and is listed with "make dev" only. */
export const forPlayers = (lab) => !!lab.trail;
/** What a list of labs says of a lab under `trail`: its kind of track (KINDS in trail.js), true for a trail, false for a lab that is not a trail map. */
export const trailMark = (lab) => !!lab.trail && (lab.trail.kind ?? true);

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** What to do about a pad there cannot be. */
export const PADS = `Use a pad of ${SIZES.join(', ')} m with a grid of ${CELLS[1]} m, or one of up to ${MOST * CELLS[0]} m with a grid of ${CELLS[0]} m.`;
const NOT_LAB = 'This is not a Low Range lab file. Pick a file made with Save lab or Export in the lab editor.';
const DAMAGED = 'is cut short or damaged. Save or export the lab again from the editor.';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clean = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '');
const fail = (text) => { throw new Error(text); };

/** A lab id made from a name: lower-case letters, digits and hyphens. */
export function slug(name) {
  return clean(String(name), 80).toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'lab';
}

const RUN_MODES = ['2H', '4H', '4L'];
export const MAX_LAPS = 50;   // the most laps a start may say
function checkStart(raw, i, half) {
  if (!raw || typeof raw !== 'object' || ![raw.x, raw.z].every(Number.isFinite)) fail(`Start ${i + 1} of the lab has no position. Give it numbers for "x" and "z", in metres from the middle of the pad.`);
  const lim = half - EDGE - 2, s = { name: clean(raw.name, 40) || `Start ${i + 1}`, x: clamp(raw.x, -lim, lim), z: clamp(raw.z, -lim, lim), heading: Number.isFinite(raw.heading) ? raw.heading : 0, tip: clean(raw.tip, 200) };
  const g = raw.goal;
  if (Array.isArray(g) && g.length === 3 && g.every(Number.isFinite)) s.goal = [clamp(g[0], -lim, lim), clamp(g[1], -lim, lim), clamp(g[2], 1, 20)];
  // How far the truck may stray from the way to that finish, metres, and whether the way is a road that leads there (lanes.js). A start without them has the straight line, as wide as the ground suggests.
  if (Number.isFinite(raw.side)) s.side = clamp(raw.side, 1, 10);
  if (raw.follow === true) s.follow = true;
  // How many laps its timed run has, where it follows a closed road. Left out, the run is over at the finish, however the truck got there.
  if (Number.isInteger(raw.laps) && raw.laps >= 1) s.laps = Math.min(raw.laps, MAX_LAPS);
  const r = raw.run;
  if (r && typeof r === 'object') {
    s.run = {};
    if (RUN_MODES.includes(r.mode)) s.run.mode = r.mode;
    for (const k of ['locks', 'aired']) if (typeof r[k] === 'boolean') s.run[k] = r[k];
    for (const [k, lo, hi] of [['throttle', 0.05, 1], ['cap', 1, 300], ['seconds', 2, 120]]) if (Number.isFinite(r[k])) s.run[k] = clamp(r[k], lo, hi);
  }
  // What the bench should find: true or false for the stock truck, or one answer per vehicle, { stock: true, swb: false }.
  if (typeof raw.expect === 'boolean') s.expect = raw.expect;
  else if (raw.expect && typeof raw.expect === 'object' && !Array.isArray(raw.expect)) {
    const e = {};
    for (const [car, v] of Object.entries(raw.expect).slice(0, 32)) if (ID.test(car) && typeof v === 'boolean') e[car] = v;
    if (Object.keys(e).length) s.expect = e;
  }
  return s;
}

/** The recipe a trail map was grown from (trail.js), as a clean copy; null for anything that is not one. It is a note, and nothing is built from it: so it is kept also when it names a biome this version does not have. One without a kind is a trail's. */
const checkTrail = (r) => (r && typeof r === 'object' && Number.isInteger(r.v) && r.v >= 1 && r.v <= 99 && Number.isInteger(r.seed) && r.seed >= 0 && r.seed <= 0xffffffff && [r.kind ?? 'trail', r.biome, r.ground, r.profile, r.obstacles ?? 'none'].every((id) => typeof id === 'string' && ID.test(id)) ? { v: r.v, ...(r.kind != null && { kind: r.kind }), seed: r.seed, biome: r.biome, ground: r.ground, profile: r.profile, ...(r.obstacles != null && { obstacles: r.obstacles }) } : null);

const MODS = 8, MOD_TEXT = 4000;   // how many game mods may keep something in a lab file, and how many characters of JSON each
/** What game mods keep in a lab file, { <mod id>: plain data }, as a clean copy; null for nothing. It is for the mod alone: the simulator builds nothing from it. Throws an Error that says what to do. */
export function checkMods(raw, name = 'lab') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  for (const [id, data] of Object.entries(raw)) {
    if (!ID.test(id) || !data || typeof data !== 'object') continue;
    const text = JSON.stringify(data);
    if (text.length > MOD_TEXT) fail(`The game mod "${id}" keeps ${text.length} characters in the lab file "${name}", and may keep ${MOD_TEXT}. Take some out under "mods" in the file.`);
    out[id] = JSON.parse(text);
  }
  const n = Object.keys(out).length;
  if (n > MODS) fail(`${n} game mods keep something in the lab file "${name}", and ${MODS} may. Take some out under "mods" in the file.`);
  return n ? out : null;
}

/** What a lab start expects of a vehicle: true (it gets to the finish), false, or undefined when the lab does not say. */
export const expected = (zone, car = 'stock') => (typeof zone.expect === 'boolean' ? (car === 'stock' ? zone.expect : undefined) : zone.expect ? zone.expect[car] : undefined);

/** Check a lab as read from a file or sent to the server. Returns a clean copy; throws an Error that says what to do. */
export function checkLab(raw) {
  if (!raw || typeof raw !== 'object' || raw.format !== FORMAT) fail(NOT_LAB);
  if (![1, 2, MUD_VERSION, POOL_VERSION].includes(raw.version)) fail('This lab file was saved by a newer version of the simulator. Update the simulator to open it.');
  const id = String(raw.id ?? '');
  if (!ID.test(id)) fail('The lab file has no usable id. Give it an "id" of lower-case letters, digits and hyphens, 40 characters at most.');
  const name = clean(raw.name, 60) || id, size = Number(raw.size), cell = Number(raw.cell), n = size / cell;
  if (!(cell >= 0.125 && cell <= 1) || !Number.isInteger(n) || n % 64 !== 0 || n < 128 || n > MOST) fail(`The lab "${name}" has a ${raw.size} m pad on a ${raw.cell} m grid, which the simulator cannot draw. ${PADS}`);
  // "surface" counts along the file's own list of surface ids, "surfaces"; a file without the list is in the first order.
  let map;
  try { map = surfaceMap(raw.surfaces); } catch (e) { fail(`The lab "${name}" cannot be opened. ${e.message}`); }
  const level = Number(raw.level), place = Number(raw.surface);
  if (!(level >= -20 && level <= 150)) fail(`The lab "${name}" needs a pad "level" between -20 and 150 m. Water stands at 0 m, so 10 keeps the pad dry.`);
  if (!Number.isInteger(place) || place < 0 || place >= map.length) fail(`The lab "${name}" needs a pad "surface" from 0 to ${map.length - 1}: ${(raw.surfaces || surfaceTable()).join(', ')}.`);
  const surface = map[place];
  if (raw.starts != null && !Array.isArray(raw.starts)) fail(`The "starts" of the lab "${name}" must be a list.`);
  const starts = (raw.starts || []).slice(0, MAX_STARTS).map((s, i) => checkStart(s, i, size / 2));
  if (raw.data != null && (typeof raw.data !== 'string' || !/^[A-Za-z0-9+/=]*$/.test(raw.data))) fail(`The lab file "${name}" ${DAMAGED}`);
  const def = { format: FORMAT, version: raw.version >= MUD_VERSION ? raw.version : FILE_VERSION, id, name, tip: clean(raw.tip, 300) };
  if (Number.isFinite(raw.order)) def.order = raw.order;
  const trail = checkTrail(raw.trail);
  if (trail) def.trail = trail;
  const mods = checkMods(raw.mods, name);
  if (mods) def.mods = mods;
  return Object.assign(def, { size, cell, level, surface, surfaces: surfaceTable(), starts, data: raw.data || '' });
}

// --- the record of the ground, packed into text -------------------------------------------------

const gz = (buf) => new Response(new Blob([buf]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();

export async function pack(edits) {
  const raw = encode(edits), bytes = new Uint8Array(typeof CompressionStream === 'function' ? await gz(raw) : raw);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** The most a packed record may unpack to. The largest pad there can be takes 8.3 MB, and its trees a little more. */
export const MAX_UNPACKED = 12e6;

/**
 * The longest header (decode in terrainEdit.js) of a track that players share, bytes: the game server opens it while the games on the same core wait. The most a shared track may have
 * (LIMITS in server/check.mjs) comes to 350 kB: 20,000 points of roads with 16 characters each, 255 pools, 64 mud pits and the numbers of the pieces of the largest pad.
 */
export const SHARED_HEADER = 500e3;

/** Unpack gzip, but stop as soon as it gets larger than a lab can be: a small file can be made to unpack to gigabytes. */
async function gunzip(buf, max) {
  const reader = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { reader.cancel().catch(() => {}); throw new Error('too large'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out.buffer;
}

/** What a lab file holds in "data", as the record it was packed from. header: the longest header it may have, where that is not what any file may have (decode). */
export async function unpack(text, name = 'lab', header = undefined) {
  let buf;
  try { const bin = atob(text), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); buf = bytes.buffer; } catch { fail(`The lab file "${name}" ${DAMAGED}`); }
  const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (head[0] === 0x1f && head[1] === 0x8b) {
    if (typeof DecompressionStream !== 'function') fail('This browser cannot unpack lab files. Open the simulator in a current Chrome, Edge, Firefox or Safari.');
    try { buf = await gunzip(buf, MAX_UNPACKED); } catch { fail(`The lab file "${name}" ${DAMAGED}`); }
  }
  try { return decode(buf, header); } catch (e) { fail(e && e.named ? `The lab "${name}" cannot be opened. ${e.message}` : `The lab file "${name}" ${DAMAGED}`); }
}

// --- building and saving --------------------------------------------------------------------------

/** Where the number keys put the truck: the lab's starts, or one near the pad's edge when it has none. */
export function labZones(lab) {
  const half = lab.size / 2;
  const list = lab.starts.length ? lab.starts : [{ name: 'Start', x: 0, z: -Math.max(half - 20, half / 2), heading: 0, tip: '' }];
  return list.map((s) => ({ name: s.name, x: s.x, z: s.z, heading: s.heading, at: [s.x, s.z, 0], tip: s.tip || '', goal: s.goal || null, side: s.side ?? null, follow: !!s.follow, laps: s.laps || 0, run: s.run || null, expect: s.expect }));
}

/**
 * The ground of a lab. Returns the terrain and `base`, the bare pad its edits are measured against.
 * `def` must have passed checkLab. header: SHARED_HEADER for a track that a player shares.
 */
export async function buildLab(def, header = undefined) {
  const terrain = Terrain.flat(def);
  const { id, name, tip, order, trail, mods, size, cell, level, surface } = def;
  terrain.lab = { id, name, tip, order, trail, mods, size, cell, level, surface, starts: def.starts.map((s) => ({ ...s })) };
  terrain.zones = labZones(terrain.lab);
  const base = snapshotBase(terrain);
  if (def.data) {
    const edits = await unpack(def.data, name, header);
    if (edits.tiles.some((x) => !(x.id >= 0 && x.id < Math.ceil(terrain.nv / 64) ** 2))) fail(`The lab file "${name}" holds ground for a pad of another size. Check its "size" and "cell", or save the lab again from the editor.`);
    applyEdits(terrain, edits);
  }
  return { terrain, base };
}

/** The lab as it stands, in the shape of its file. */
export async function labDef(terrain, base) {
  const lab = terrain.lab, edits = collectEdits(terrain, base);
  return checkLab({ format: FORMAT, version: edits.pools?.length ? POOL_VERSION : edits.tiles.some((x) => x.m) ? MUD_VERSION : FILE_VERSION, ...lab, surfaces: surfaceTable(), data: isEmpty(edits) ? '' : await pack(edits) });
}

/** An empty lab. */
export function newLab(id, name, opts = {}) {
  return checkLab({ format: FORMAT, version: FILE_VERSION, id, name, tip: '', ...NEW_LAB, ...opts, surfaces: surfaceTable(), starts: [], data: '' });
}

/** A lab file is a module with one default export, so the page can load it on demand like any other script. */
export function labToText(def) {
  return `// A Low Range lab track. Written by Save lab in the lab editor. The name, the tip and the starts may be edited by hand; leave "data" alone.\nexport default ${JSON.stringify(def, null, 2)};\n`;
}

/** Read the text of a lab file (or the plain JSON the hosted page exports). Throws an Error that says what to do. */
export function labFromText(text) {
  let raw;
  try { raw = JSON.parse(String(text).replace(/^\uFEFF?(\s*\/\/[^\n]*\n)*\s*export\s+default\s+/, '').replace(/;\s*$/, '')); } catch { fail(NOT_LAB); }
  return checkLab(raw);
}

// --- a timed run from a start to its finish ---------------------------------------------------------

const DEG = 180 / Math.PI;

export class Run {
  /**
   * @param zone one of terrain.zones, with a goal [x, z, radius]
   * @param marks for a race over laps: what the truck has to pass on each lap before the finish counts, three marks [x, z, radius] in their order (marksOf in lanes.js). Left out, the run is
   *   over as soon as the truck is at the finish.
   */
  constructor(zone, marks = null) {
    this.zone = zone; this.state = 'ready'; this.time = 0; this.roll = 0; this.pitch = 0; this.down = 0; this.recoveries = 0;
    this.marks = marks; this.mark = 0;   // how many marks of the lap it is on are passed
    this.laps = [];                      // how long each lap took that is over, seconds
  }

  /** How many laps the run has, 0 for one that is not a race over laps; lap: which one the truck is on, from 1. */
  get of() { return this.marks ? this.marks.length : 0; }
  get lap() { return Math.min(this.laps.length + 1, this.of); }

  /** Advance by dt seconds. Returns 'cleared' or 'failed' once, when the run ends; otherwise null. */
  update(v, dt) {
    if (this.state === 'done') return null;
    const c = v.chassis, z = this.zone, g = z.goal;
    if (this.state === 'ready') {
      if (Math.hypot(c.px - z.x, c.pz - z.z) < 0.6 && Math.abs(v.speed) < 0.3) return null;
      this.state = 'running';
    }
    this.time += dt;
    const roll = Math.abs(v.roll), pitch = Math.abs(v.pitch);
    if (roll > this.roll) this.roll = roll;
    if (pitch > this.pitch) this.pitch = pitch;
    this.down = v.upsideDown ? this.down + dt : 0;
    if (this.down > 2) { this.state = 'done'; return 'failed'; }
    if (this.marks) {   // a lap counts when the truck has gone round: backing into the finish, or standing on it, counts for nothing
      const m = this.marks[this.laps.length][this.mark];
      if (m) { if (Math.hypot(c.px - m[0], c.pz - m[1]) < m[2]) this.mark++; return null; }
    }
    if (!v.upsideDown && Math.hypot(c.px - g[0], c.pz - g[1]) < g[2]) {
      if (this.marks) { this.laps.push(this.time - this.laps.reduce((sum, t) => sum + t, 0)); this.mark = 0; if (this.laps.length < this.marks.length) return null; }
      this.state = 'done'; return 'cleared';
    }
    return null;
  }

  /** For the name plate on the dash. */
  get label() { return this.state === 'ready' ? this.zone.name : `${this.zone.name} · ${this.of > 1 ? `Lap ${this.lap} of ${this.of} · ` : ''}${this.time.toFixed(1)} s`; }

  /** One sentence for the driver when a lap of a race is over that is not its last: its number, from 1. */
  lapSummary(n) { return `${this.zone.name}: lap ${n} of ${this.of} in ${this.laps[n - 1].toFixed(1)} s.`; }

  /** One sentence for the driver when the run ends. */
  summary(outcome) {
    const lean = `Most roll ${(this.roll * DEG).toFixed(0)}°, most pitch ${(this.pitch * DEG).toFixed(0)}°`, race = this.of > 1;
    if (outcome === 'cleared') return `${this.zone.name}: ${race ? `${this.of} laps` : 'cleared'} in ${this.time.toFixed(1)} s${race ? `, the best of them in ${Math.min(...this.laps).toFixed(1)} s` : ''}${this.recoveries ? `, with ${this.recoveries} ${this.recoveries === 1 ? 'recovery' : 'recoveries'}` : ''}. ${lean}.`;
    return `${this.zone.name}: not cleared, the truck went over ${race ? `on lap ${this.lap} of ${this.of}, ` : ''}after ${this.time.toFixed(1)} s. Press R to recover, or the start's number key to try again.`;
  }
}
