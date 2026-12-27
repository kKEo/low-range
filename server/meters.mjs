// How the server is doing, kept over time: the machine, the process, the workers, the lines, the requests. The parts of the
// server tell a gauge what something is just now, and a counter how much more of it there was. Every ten seconds it looks at
// what nobody tells it, and once a minute all of it goes on record (activity.mjs) as one sample. Measuring must never be
// what goes wrong: what cannot be measured is missing from the sample, and that is said once.
//
// gauge    [average, highest] of the minute; one that nobody told in a minute is not there
// counter  the sum of the minute; one that is not there is 0
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const MINUTE = 60e3;
const EVERY = 10e3;              // ms between looks
const EARLY = 8e3;               // ms until the first one, which goes on record at once: a dashboard should not wait for a minute
const RESOLUTION = 20;           // ms between the ticks by which lateness is measured
const MB = 1e6;

const minute = (at) => Math.floor(at / MINUTE);

/** The kind of a request, by its path. The path itself goes nowhere: it may name a track, a game or a sign-in. */
export const groupOf = (url) => (/^\/(api|auth|admin)(?=[/?]|$)/.exec(url)?.[1] ?? (/^\/healthz(\?|$)/.test(url) ? 'health' : 'page'));

/** For parts that run without a server around them, as in the tests. */
export const NO_METERS = { on: false, gauge() {}, count() {}, look() {} };

export class Meters {
  /** activity: where it goes; when that keeps no record, nothing is measured. data: the folder with the server's files, or '' to leave the machine alone. */
  constructor({ activity, data = '', say = console.error, now = () => Date.now() }) {
    Object.assign(this, { activity, data, say, now });
    this.on = activity.on; this.looks = []; this.told = new Set(); this.seen = new Map();
    this.g = new Map(); this.c = {};                       // of the minute that runs: gauges as [sum, how many, highest], and counters
    this.first = true;
    this.early = false;                                    // whether what there is of it so far is on record already
    this.due = 0; this.timer = null; this.delay = null; this.measuring = false;
  }

  /** What something is now. high: the highest it was, when the value is an average or the like. */
  gauge(name, value, high = value) {
    if (!this.on || !Number.isFinite(value) || !Number.isFinite(high)) return;
    const had = this.g.get(name);
    if (had) { had[0] += value; had[1]++; if (high > had[2]) had[2] = high; } else this.g.set(name, [value, 1, high]);
  }

  /** So much more of something. */
  count(name, n = 1) { if (this.on && n > 0) this.c[name] = (this.c[name] || 0) + n; }

  /** The same for what is only known as a sum since the start. */
  total(name, sum) { this.count(name, sum - (this.seen.get(name) ?? 0)); this.seen.set(name, sum); }

  /** Have fn called at every look, to tell the gauges. what: what it measures, in case it fails. */
  look(what, fn) { if (this.on) this.looks.push([what, fn]); }

  /** A request is over. status: 0 when whoever asked went away before there was an answer; that counts as their doing (4xx). */
  request(group, status, ms) {
    if (group !== 'health') this.gauge('request ms', ms);   // those come from the container itself, all day long, and would hide the others
    this.gauge(`request ms ${group}`, ms); this.count(`requests ${group} ${Math.floor((status || 499) / 100)}xx`);
  }

  // --- the clock. Looks fall on the full ten seconds, so the one that ends a minute has all of that minute and nothing of the next.

  start() {
    if (!this.on || this.due) return;
    if (this.data) this._machine();
    this._wait(this.now() + EARLY);
  }

  /** due: when to look next; otherwise at the next full ten seconds. A timer may be some ms early, which must not make it look twice. */
  _wait(due = (Math.floor((this.now() + 500) / EVERY) + 1) * EVERY) {
    this.due = due; clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick(), due - this.now()); this.timer.unref();
  }

  tick() {
    if (!this.on) return;
    const { first, due } = this;
    this.first = false; this._read(); this._wait();
    // What a look finds belongs to the time before it. It may come late, when the server was held up: then to when it should have been.
    const over = minute(this.due - 1) !== minute(due - 1);
    if (over || first) this._note(due - 1, over);
  }

  _read() { for (const [what, fn] of this.looks) try { fn(); } catch (e) { this._fail(what, e); } }
  _fail(what, e) {
    if (this.told.has(what)) return;
    this.told.add(what);
    try { this.say(`${what} cannot be measured on this machine, so the dashboard does not show it. All else goes on, and nothing needs to be done.`, e); } catch { /* then nobody hears it */ }
  }

  /** Put the minute on record. over: it has ended, so begin the next. Until then it is noted as far as it has got, and once more as a whole. */
  _note(at, over) {
    this.activity.note('sample', { at, whole: this.early, data: { g: Object.fromEntries([...this.g].map(([k, [sum, n, high]]) => [k, [sum / n, high]])), c: { ...this.c } } });
    this.early = !over;
    if (over) { this.g.clear(); this.c = {}; }
  }

  /** The server begins to close: a last look at how things are, before there is nothing left to look at. What is counted still counts. */
  stop() { clearTimeout(this.timer); if (this.on && this.due) this._read(); clearInterval(this.delay); this.looks = []; }

  /** All else is closed: the last sample, of a minute that is cut short. */
  close() { this.stop(); if (this.on && this.due) this._note(Math.min(this.now(), this.due - 1), true); this.on = false; }

  // --- the machine and the process

  _machine() {
    let cpu = process.cpuUsage(), since = performance.now();
    this.look('How busy the processor is', () => {
      const used = process.cpuUsage(cpu), t = performance.now(), ms = t - since;
      if (ms > 0) this.gauge('cpu', (used.user + used.system) / 1000 / ms);   // of the whole process, its workers too: 1.5 is a core and a half
      cpu = process.cpuUsage(); since = t;
    });
    this.look('How much memory is in use', () => { const m = process.memoryUsage(); this.gauge('memory', m.rss / MB); this.gauge('heap', m.heapUsed / MB); });
    this.look('How busy the machine is', () => { this.gauge('load', os.loadavg()[0]); this.gauge('machine free', os.freemem() / MB); });
    // By a timer of our own: the one of Node.js (monitorEventLoopDelay) forgets the tick before when it is reset, and with it a hold-up that has just begun.
    let last = performance.now(), late = [];
    this.delay = setInterval(() => { const t = performance.now(); late.push(Math.max(0, t - last - RESOLUTION)); last = t; }, RESOLUTION); this.delay.unref();
    this.look('How late the main thread is', () => {
      if (!late.length) return;
      late.sort((a, b) => a - b); this.gauge('loop', late[Math.floor(late.length * 0.99)], late.at(-1)); late = [];
    });
    this.look('How many notes were left out', () => this.total('notes dropped', this.activity.dropped));
    this.look('How large the files are', () => { this._disk(); });
    this._disk();
  }

  /** The disk may take its time, and nobody waits for it: what it says counts for the minute in which it says it. */
  async _disk() {
    if (this.measuring) return;
    this.measuring = true;
    const size = async (name) => { let n = 0; for (const end of ['', '-wal', '-shm']) n += await fs.stat(path.join(this.data, name + end)).then((s) => s.size, (e) => { if (e.code === 'ENOENT') return 0; throw e; }); return n; };
    for (const [name, what, fn] of [
      ['disk free', 'How much room the disk has', async () => { const s = await fs.statfs(this.data); return s.bavail * s.bsize; }],
      ['file store', 'How large low-range.db is', () => size('low-range.db')],
      ['file activity', 'How large activity.db is', () => size('activity.db')],
    ]) try { const n = await fn(); if (n || name === 'disk free') this.gauge(name, n / MB); } catch (e) { this._fail(what, e); }   // a file that is not there yet has no size
    this.measuring = false;
  }
}
