// What a page tells of itself, and of a drive the server did not see (src/report.js), read and cut down to what can be. It
// stays the page's word, and goes on record as that; but no more of it than a truck can do. When a drive began is the page's
// word as well, so the record checks the sums once more against what it has seen of the drive itself (activityStore.mjs).
import { FASTEST } from '../src/tally.js';
import { GRAPHICS } from '../src/graphics.js';
import { REFUSED } from '../src/commands.js';
import { PIECES, POINTS, EVENTS, RUNS } from '../src/report.js';
import { TRANSFER } from '../src/physics/drivetrain.js';
import { clean } from '../src/online.js';
import { kitText, parseKit } from '../src/upgrades.js';
import { cleanError } from './errors.mjs';

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/, SHARED = /^[A-HJ-NP-Z2-9]{10}$/;
const AGE = 7 * 86400;           // seconds, the longest a page is believed to have been open
const ERRORS = 5;                // of one report
const KEYS = 5;                  // presses of a key a second

/** Is it a text of this form? A pattern alone would take a list with one such text in it for that text. */
const like = (v, form) => typeof v === 'string' && form.test(v);
const number = (v, hi, lo = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
const whole = (v, hi) => Math.round(number(v, hi) ?? 0);
const list = (v, most) => (Array.isArray(v) ? v.slice(0, most).filter((x) => x && typeof x === 'object') : []);
/** The number of a page, of its drive or of a piece: what makes none makes the report worthless. */
const count = (v) => { if (!Number.isSafeInteger(v) || v < 1) throw new Error('A number is missing.'); return v; };

const place = (d) => ({ x: number(d.x, 3276, -3276) ?? 0, z: number(d.z, 3276, -3276) ?? 0 });
/** What happened on a drive, by its type: what may be said with it (see tally.js). null for what cannot be. */
const EVENT = {
  start: (d) => ({ zone: whole(d.zone, 99), lane: clean(d.lane, 60), ...place(d) }),
  recovered: place, 'rolled over': place, edge: place,
  transfer: (d) => (TRANSFER.includes(d.value) ? { value: d.value, ...(Object.values(REFUSED).includes(d.refused) ? { refused: d.refused } : {}) } : null),
  lock: (d) => ({ axle: d.axle === 'front' ? 'front' : 'rear', value: d.value === true }),
  tyres: (d) => ({ down: d.down === true }), abs: (d) => ({ value: d.value === true }), gearbox: (d) => ({ value: d.value === 'manual' ? 'manual' : 'auto' }),
};

/** A way in fours of numbers (see tally.js). A point no truck can have driven to from the one before begins a line of its own. */
function way(route) {
  if (!Array.isArray(route) || route.length % 4 || route.length > 4 * POINTS || !route.every(Number.isFinite)) throw new Error('The way makes no sense.');
  const out = [];
  for (let i = 0; i < route.length; i += 4) {
    const dt = whole(route[i], 32767), [x, z] = [1, 2].map((k) => Math.round(number(route[i + k], 32767, -32767))), far = i ? Math.hypot(x - out[i - 3], z - out[i - 2]) / 10 : 0;
    out.push(dt, x, z, route[i + 3] < 0 || far > FASTEST * dt / 10 + FASTEST ? -1 : whole(route[i + 3], FASTEST * 36));
  }
  return out;
}

function readDrive(d) {
  const age = number(d.age, AGE) ?? 0, t = d.totals || {}, seconds = number(t.seconds, age + 1) ?? 0, moving = number(t.moving, seconds) ?? 0, keys = Math.ceil(seconds * KEYS) + 5;
  const ago = (x) => number(x.ago, age) ?? 0, track = d.track && typeof d.track === 'object' ? d.track : {}, kind = ['world', 'lab', 'shared', 'own'].includes(track.kind) ? track.kind : null;
  if (!kind || (kind === 'lab' && !like(track.id, ID)) || (kind === 'shared' && !like(track.id, SHARED))) throw new Error('It does not say which track.');
  return {
    number: count(d.number), age, left: d.left === true, name: clean(d.name, 24) || 'Driver', car: like(d.car, ID) ? d.car : 'stock', kit: kitText(parseKit(d.kit)),
    track: { kind, id: kind === 'lab' || kind === 'shared' ? track.id : '', version: whole(track.version, 1e6), name: clean(track.name, 60) },
    totals: { seconds, moving, metres: number(t.metres, seconds * FASTEST) ?? 0, top: number(t.top, seconds ? FASTEST * 3.6 : 0) ?? 0, recoveries: whole(t.recoveries, keys), over: whole(t.over, keys), edges: whole(t.edges, keys), starts: whole(t.starts, keys) },
    pieces: list(d.pieces, PIECES).map((p) => ({
      n: count(p.n), route: way(p.route ?? []),
      events: list(p.events, EVENTS).flatMap((e) => { const data = typeof e.type === 'string' && Object.hasOwn(EVENT, e.type) ? EVENT[e.type](e.data && typeof e.data === 'object' ? e.data : {}) : null; return data ? [{ type: e.type, ago: ago(e), data }] : []; }),
      runs: list(p.runs, RUNS).filter((r) => r.outcome === 'cleared' || r.outcome === 'failed').map((r) => ({ ago: ago(r), zone: whole(r.zone, 99), lane: clean(r.lane, 60), outcome: r.outcome, time: number(r.time, seconds + 1) ?? 0, recoveries: whole(r.recoveries, keys), roll: number(r.roll, 180) ?? 0, pitch: number(r.pitch, 90) ?? 0, best: r.best === true && r.outcome === 'cleared' })),
    })),
  };
}

/** How much of the record a report takes up: the events and timed runs in it, and its points, of which thirty take the room of an event. */
export const weigh = (d) => (d ? d.pieces.reduce((n, p) => n + p.events.length + p.runs.length + p.route.length / 120, 0) : 0);

/** A report, checked: { page, graphics, fps, delay, loaded, errors: [{ text, where }], drive or null }. null for one that makes no sense. */
export function readReport(b) {
  try {
    return {
      page: count(b.page), graphics: GRAPHICS.some((g) => g.id === b.graphics) ? b.graphics : '', fps: number(b.fps, 500), delay: number(b.delay, 60e3), loaded: number(b.loaded, 600e3),
      errors: list(b.errors, ERRORS).map((e) => ({ text: cleanError(clean(e.text, 300)), where: like(e.where, /^[\w./-]{1,100}:\d{1,7}$/) ? e.where : '' })).filter((e) => e.text),
      drive: b.drive ? readDrive(b.drive) : null,
    };
  } catch { return null; }
}

// Of Chrome's kind nearly all call themselves Chrome too, and Chrome calls itself Safari: so in this order.
const BROWSERS = [['Edge', /\bEdg(?:A|iOS)?\/(\d+)/], ['Opera', /\bOPR\/(\d+)/], ['Samsung Internet', /\bSamsungBrowser\/(\d+)/], ['Firefox', /\b(?:Firefox|FxiOS)\/(\d+)/], ['Chrome', /\b(?:Headless)?(?:Chrome|CriOS)\/(\d+)/], ['Safari', /\bVersion\/(\d+)[\d.]* (?:Mobile\/\w+ )?Safari\//]];
/** What a page runs on, from the header User-Agent: { device: 'phone' or 'computer', browser: 'Firefox 128' }. Nothing finer, for that would single people out. */
export function deviceOf(agent) {
  const text = String(agent || '').slice(0, 500), found = BROWSERS.map(([name, re]) => [name, re.exec(text)?.[1]]).find(([, v]) => v);
  return { device: /\bMobi|\bAndroid\b|\biP(hone|ad|od)\b/.test(text) ? 'phone' : 'computer', browser: found ? `${found[0]} ${found[1].slice(0, 4)}` : 'Other' };
}
