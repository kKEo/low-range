// What the page tells the game server for its record of activity: how it runs here (frame rate, graphics, errors), and the
// drive of somebody who drives alone, whom the server does not see otherwise. In an online game the server sees the driving
// itself, so there the page tells only the first of the two. main.js loads this file only when a game server that keeps such
// a record handed the page out; on GitHub Pages and with the dev server nothing of it is there.
//
//   const report = new Report({ post, drive, facts });
//   report.step(dt, here)    after the world moved on by dt seconds. here: the driver is at the wheel. The drive begins with the first such step
//   report.command(cmd, result), report.event(e)     as for a Tally (tally.js); events also of type 'run'
//   report.frame(ms, level)  a frame at the wheel took so long, drawn at this level of graphics
//   report.ground()          the driver is back from the editor. On other ground, or with other starts, another drive begins
//   report.error(e, file, line)     something went wrong on the page
//   report.send()            every half a minute; send(true) when the page is hidden, send(true, true) when it is left
//
// The numbers of a drive are sums since it began, so one that got lost does no harm. The way driven, the events and the timed
// runs are told once: they go out in pieces numbered 1, 2, 3 ..., and a piece is sent again, the same as before, until the server
// has said that it has it. The record keeps the number of the last piece with the drive and leaves out what it had already
// (activityStore.mjs); the server's memory would not do, for another server may have taken over between two reports.
//
// Nothing here draws, opens a connection or reads the page, so the tests run it under Node. And nothing here may stop the
// driving: what fails is given up without a word.
import { Tally } from './tally.js';

export const EVERY = 30e3;       // ms between reports
const LIVELY = 5e3;              // ms after a report in which hiding the page is not worth another one
const STILL = 15 * 60;           // seconds a truck may stand before its driver counts as gone, as in a game (IDLE in server/game.mjs)
// In a piece. Half a minute has 15 points; more come together only when the server was gone. The server takes no more than these
// (server/visit.mjs), and pages of the version before go on telling it: so they may only ever grow.
export const PIECES = 8, POINTS = 200, EVENTS = 16, RUNS = 8;
const MOST = 14000;              // bytes of a report with several pieces in it. The server takes 16 kB, and one piece always fits
const ERRORS = 5;                // of one page
const QUIET = [60e3, 600e3];     // ms without reports when the server has had too many: the first time, and at most
const REFUSED = 3;               // reports in a row that the server could make nothing of, after which no more come
const DEG = 180 / Math.PI;

const r1 = (x) => Math.round(x * 10) / 10;
const bytes = (text) => new TextEncoder().encode(text).length;
/** Two numbers that say much the same. Frame rates and delays always differ by a little, which is no news. */
const near = (a, b, by) => a === b || (a !== null && b !== null && Math.abs(a - b) <= Math.max(by, 0.15 * b));

/** Addresses in a text, down to the file in this project they lead to. */
const short = (text) => text.replace(/\b[a-z-]+-extension:\/\/[^\s"'<>()]+/gi, '(browser extension)').replace(/\b(?:https?|wss?|blob|file):\/\/[^\s"'<>()]+/gi, (address) => (/\/((?:src|mods|vendor|labs|vehicles|models)\/[^?#:]+)[^:]*((?::\d+)*)$/.exec(address) || [0, '(address)', '']).slice(1).join(''));

/** What went wrong and where: { text, where }, where as 'src/main.js:120', or '' when nobody knows. file, line: as the browser names them. */
export function readFault(e, file = '', line = 0) {
  const text = short(e instanceof Error ? `${e.name}: ${e.message}` : String(e)).replace(/\s+/g, ' ').trim().slice(0, 200) || 'Something went wrong, without a word.';
  const at = [file ? `${file}:${line}` : '', ...String(e?.stack ?? '').split('\n')].map((l) => /(?:src|mods|vendor|labs|vehicles|models)\/[\w./-]+:\d+/.exec(short(l))?.[0]).find(Boolean);
  return { text, where: (at || '').slice(0, 100) };
}

export class Report {
  /**
   * post(text): hands a report to the server. Resolves to the number of the answer, or to 0 when none came.
   * drive(): asked when a drive begins: { vehicle, zones, track: { kind, id, version, name }, car, kit }. Without it there is none.
   * facts(): asked for each report: { name, delay }, the driver's name, and ms to the server and back, or null.
   */
  constructor({ post, drive = null, facts = () => ({}), now = () => performance.now(), number = Math.floor(Math.random() * 2 ** 48) + 1 }) {
    Object.assign(this, { post, about: drive, facts, now, number });   // number: of this page, for a tab may load it many times
    this.off = false;            // the server wants none
    this.asking = 0; this.sentAt = -LIVELY; this.quietUntil = 0; this.quiet = 0; this.refused = 0;
    this.loaded = null; this.level = ''; this.frames = 0; this.time = 0; this.delay = null;
    this.errors = [];            // { text, where, told }
    this.told = { loaded: null, graphics: '', fps: null, delay: null };
    this.drive = null; this.drives = 0;
  }

  // --- what goes on

  /** The page is ready to be driven, after ms milliseconds. */
  ready(ms, level) { this.loaded = Math.round(ms); this.level = level; }

  frame(ms, level) {
    if (level !== this.level) { this.level = level; this.frames = 0; this.time = 0; }
    if (ms > 0 && ms < 1000) { this.frames++; this.time += ms; }   // longer: the page was not shown
  }

  error(e, file, line) {
    try {
      if (this.errors.length >= ERRORS) return;
      const { text, where } = readFault(e, file, line);
      if (!this.errors.some((x) => x.text === text && x.where === where)) this.errors.push({ text, where, told: false });
    } catch { /* it is an error already */ }
  }

  /** This runs in every frame, so it makes no objects once the drive has begun. */
  step(dt, here) {
    if (this.off || !this.about) return;
    try {
      if (!this.drive) { if (!here) return; this._begin(); }
      const d = this.drive;
      if (Math.abs(d.vehicle.speed) > 0.2) d.still = 0; else if ((d.still += dt) > STILL) return;
      d.tally.step(dt, here);
    } catch { this._giveUp(); }
  }

  command(cmd, result) { if (this.drive && cmd.type !== 'drive') try { this.drive.still = 0; this.drive.tally.command(cmd, result); } catch { this._giveUp(); } }

  event(e) {
    const d = this.drive;
    if (d) try { if (e.type === 'run') this._ran(d, e); else d.tally.event(e); } catch { this._giveUp(); }
  }

  _begin() {
    const { vehicle, zones, ...what } = this.about();
    this.drive = {
      ...what, vehicle, zones, number: this.number + this.drives++, began: this.now(), still: 0, tally: new Tally(vehicle, zones, { now: this.now }), best: new Map(),
      totals: null, told: null, last: false, over: false, n: 0, pieces: [], route: [], events: [], runs: [],   // pieces: under way or to be sent again; the lists: what is in none yet
    };
  }
  /** What a drive does cannot be followed any more. What is known of it stands. */
  _giveUp() { this.about = null; this.drive = null; }
  /** The driver had everything erased. What comes now is another drive, which knows nothing of the one before. */
  forget() { this.drive = null; }
  /** What was driven on the old ground must not count for the new one. The old drive is told to its end now, as when the page is left: only once. */
  ground() {
    const d = this.drive;
    if (d) try {
      const { zones, track } = this.about();
      if (zones !== d.zones || track.kind !== d.track.kind || track.version !== d.track.version) { this.send(true, true); this.drive = null; }
    } catch { this._giveUp(); }
  }

  _ran(d, { run, outcome }) {
    const zone = d.zones.indexOf(run.zone);
    if (zone < 0) return;   // of a start that is no more
    const best = outcome === 'cleared' && !(d.best.get(zone) <= run.time);
    if (best) d.best.set(zone, run.time);
    if (d.runs.length < 200) d.runs.push({ at: this.now(), zone, lane: run.zone.name, outcome, time: Math.round(run.time * 1000) / 1000, recoveries: run.recoveries, roll: r1(run.roll * DEG), pitch: r1(run.pitch * DEG), best });
  }

  // --- telling

  /** Send a report if there is anything new. hidden: this may be the last chance. left: it is. */
  async send(hidden = false, left = false) {
    try {
      const now = this.now();
      if (this.off || now < this.quietUntil || (this.asking && !hidden) || (hidden && !left && now - this.sentAt < LIVELY)) return;
      const told = this._write(hidden, left);
      if (!told) return;
      this.asking++; this.sentAt = now;
      let code; try { code = await this.post(told.text); } catch { code = 0; } finally { this.asking--; }
      this._answered(code, told, this.now() - now);
    } catch { this.off = true; }
  }

  /** The next report: { text, and what it tells }, or null when nothing happened since the last one. */
  _write(hidden, left) {
    const { told } = this, facts = this.facts(), d = this.drive, errors = this.errors.filter((e) => !e.told).slice(0, 3);
    const health = { loaded: this.loaded, graphics: this.level, fps: this.time > 2000 ? r1(this.frames / this.time * 1000) : null, delay: Math.round(facts.delay ?? this.delay ?? -1) };
    if (health.delay < 0) health.delay = null;
    let news = errors.length > 0 || health.loaded !== told.loaded || health.graphics !== told.graphics || (health.fps !== null && !near(health.fps, told.fps, 3)) || (health.delay !== null && told.delay !== null && !near(health.delay, told.delay, 50));
    if (d) { this._gather(d, hidden); news = this._moved(d, hidden) || (left && !d.over) || news; }
    if (!news) return null;
    let pieces = d ? [...d.pieces] : [], text;
    for (;; pieces.pop()) {
      text = JSON.stringify({ page: this.number, ...health, errors: errors.map(({ text: what, where }) => ({ text: what, where })), ...(d ? { drive: this._drive(d, facts.name, pieces, left) } : {}) });
      if (pieces.length < 2 || bytes(text) <= MOST) break;   // the last one alone always fits
    }
    return { text, health, errors, drive: d, totals: d?.totals, upto: pieces.at(-1)?.n ?? 0, left };
  }

  /** Take what the tally has. A new piece is made when the server has the one before; when this may be the last report, as many as there is need for. */
  _gather(d, hidden) {
    const { totals, route, events } = d.tally.take(hidden);
    d.totals = totals; for (const x of route) d.route.push(x); for (const x of events) d.events.push(x);
    while (d.pieces.length < (hidden ? PIECES : 1) && (d.route.length || d.events.length || d.runs.length)) d.pieces.push({ n: ++d.n, route: d.route.splice(0, 4 * POINTS), events: d.events.splice(0, EVENTS), runs: d.runs.splice(0, RUNS) });
  }

  /** Has the drive anything to tell? That a truck stands there for longer is news only when the page goes. */
  _moved(d, hidden) {
    const { totals: t, told } = d;
    return !told || d.pieces.length > 0 || t.moving !== told.moving || t.metres !== told.metres || t.recoveries !== told.recoveries || t.over !== told.over || t.edges !== told.edges || t.starts !== told.starts || (hidden && t.seconds - told.seconds >= 1);
  }

  /** Times go as seconds before the report: the clock of this device is its own affair. */
  _drive(d, name, pieces, left) {
    const now = this.now(), ago = ({ at, ...x }) => ({ ago: r1((now - at) / 1000), ...x });
    return { number: d.number, age: r1((now - d.began) / 1000), name, car: d.car, kit: d.kit, track: d.track, totals: d.totals, pieces: pieces.map((p) => ({ n: p.n, route: p.route, events: p.events.map(ago), runs: p.runs.map(ago) })), left };
  }

  _answered(code, { health, errors, drive, totals, upto, left }, took) {
    if (code === 429) { this.quiet = Math.min(QUIET[1], this.quiet * 2 || QUIET[0]); this.quietUntil = this.now() + this.quiet; return; }
    if (code === 404) { this.off = true; return; }                        // it keeps no record, or knows nothing of reports
    if (code < 200 || code >= 500) return;                                 // no answer, or trouble there: all of it goes again
    if (code < 300) { this.quiet = 0; this.refused = 0; this.delay = Math.min(this.delay ?? Infinity, took); } else if (++this.refused >= REFUSED) this.off = true;   // what it can make nothing of is not sent twice
    this.told = health; for (const e of errors) e.told = true;
    if (drive) { drive.told = totals; drive.over ||= left; drive.pieces = drive.pieces.filter((p) => p.n > upto); }
  }
}
