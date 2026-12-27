// The record of what goes on, as the main thread sees it: note() something and forget about it, ask() and wait. The file
// belongs to a thread (activityStore.mjs). Whatever happens to that thread or its file, the games go on: notes wait here,
// up to a limit, until it is back.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

const EVERY = 2000;              // ms between batches, and
const BATCH = 500;               // notes with which one goes at once
const MOST = 20000;              // notes that wait at most
const ANSWER = 10e3;             // ms to wait for an answer
const ASKED = 50;                // questions that wait at most
const FAREWELL = 3000;           // ms to write the rest when the server closes
const TRIES = 3;                 // threads a batch may end before it is given up
const HELD = 30e3;               // ms another program may hold the file before that is called trouble
const AGAIN = 10 * 60e3;         // ms until the same trouble is said once more
const OWED = new Set(['erase', 'unlink', 'moved']);                    // what somebody was promised, and
const KEPT = new Set([...OWED, 'gameover', 'driveover', 'sample']);              // what nothing later makes up for: not dropped with the others

/** How the record knows a tab ('tab'), or a browser that agreed to be recognised ('guest'), without keeping its key. */
export const fingerprint = (kind, text) => crypto.createHash('sha256').update(`${kind} ${text}`).digest('base64url').slice(0, 22);

const sorry = (text) => Object.assign(new Error(text), { friendly: true });

/** What is wrong with the file, and what to do about it. */
function advice(file, { code, text, thread }) {
  if (code === 'moved') return `The record of activity, ${file}, was moved away or replaced. The games go on, and a new one is begun. Nothing needs to be done.`;
  if (thread) return `The part of the server that records activity stopped. The games go on, and it is started again by itself. If this comes back, look into the server's log and start the server again. (${text})`;
  const what = code === 13 ? 'The disk is full, so activity is not recorded. Free some space.'
    : code === 11 || code === 26 ? `The record of activity, ${file}, is damaged. Move it away, together with the files beside it that end in -wal and -shm; a new one is then begun. deploy/README.md has the command for a server in containers. Delete the old one when you no longer need it: it still holds what players did, and nobody is erased from it any more.`
      : code === 5 || code === 6 ? `The record of activity, ${file}, is held by another program. Close whatever else has it open; only the server's own two slots may.`
        : code === 8 ? `The record of activity, ${file}, can only be read. Let the server's user write to it and to its folder.`
          : `The record of activity, ${file}, cannot be used. See that its folder is there and that the server's user may write to it.`;
  return `${what} The games go on, and it is tried again within a minute. (${text})`;
}

export class Activity {
  /** file: where. days: how long activity is kept; with 0 nothing is recorded, and what was is deleted. slot, version: of this server. say(text): for its log. */
  constructor({ file, days = 90, slot = '', version = '', say = console.error }) {
    Object.assign(this, { file, days, slot, version, say });
    this.on = days > 0; this.id = crypto.randomBytes(9).toString('base64url');
    this.trouble = ''; this.told = ''; this.toldAt = 0; this.dropped = 0;
    this.waiting = [];            // notes not yet sent
    this.sent = null;             // the batch that is out: { n, notes, tries }. Only one at a time, so that they stay in order
    this.batches = 0; this.asked = new Map(); this.asks = 0;
    this.owed = false;            // whether something is written down in the file beside the record (_owe)
    this.thread = null; this.up = false; this.fell = false; this.pause = 1000; this.complained = 0; this.closing = null; this.closed = null;
    if (!this.on) { this._clear(); this.timer = setInterval(() => this._clear(), 10 * 60e3); this.timer.unref(); return; }
    this._takeOver(); this._start();
    this.timer = setInterval(() => this._send(), EVERY); this.timer.unref();
  }

  /** Put something on record (activityStore.mjs lists what there is). Costs next to nothing and never throws. What is handed over must not be changed afterwards. */
  note(what, fields) {
    const owed = OWED.has(what);
    if (!this.on || (this.closing && !owed)) return;
    if (this.waiting.length >= MOST && !KEPT.has(what)) { this.dropped++; if (!this.trouble) this._complain(`More goes on than can be written into the record of activity, so some of it is left out. The games go on. If this comes back, look whether the disk is slow or full.`); return; }
    try { const note = { at: Date.now(), ...fields, do: what }; if (owed) this._owe(note); this.waiting.push(note); } catch { this.dropped++; return; }
    if (this.waiting.length >= BATCH && !this.sent) this._send();
  }

  // --- what is owed. When somebody deletes their account, their activity has to go even if this server ends before it could
  // see to that. So it is written down beside the record too, until it is done; the next server does what it finds there.
  // Doing it twice does no harm.

  get _slip() { return `${this.file}-owed-${this.id}`; }
  _owe(note) { this.owed = true; try { fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 }); fs.appendFileSync(this._slip, `${JSON.stringify(note)}\n`, { mode: 0o600 }); } catch { /* then it holds for as long as this server runs */ } }
  _paid() { if (this.owed && !this.waiting.some((n) => OWED.has(n.do))) { this.owed = false; try { fs.rmSync(this._slip, { force: true }); } catch { /* then it is done twice */ } } }

  /** The record and the files beside it, those of them that are there. */
  _files() { const { dir, base } = path.parse(this.file); try { return fs.readdirSync(dir || '.').filter((f) => f.startsWith(base) && /^(-wal|-shm|-owed-.+)?$/.test(f.slice(base.length))).map((f) => path.join(dir, f)); } catch { return []; } }

  /** The other slot may still run and have a file here; it does the same then. */
  _takeOver() {
    for (const f of this._files()) if (f.includes('-owed-')) try {
      for (const line of fs.readFileSync(f, 'utf8').split('\n')) { let n = null; try { n = JSON.parse(line); } catch { /* the last line may be half written */ } if (OWED.has(n?.do)) this.note(n.do, n); }
      fs.rmSync(f, { force: true });
    } catch { /* the next server may */ }
  }

  /** Nothing is to be recorded: then nothing that was stays either. Now and then, for the other slot may still be writing. */
  _clear() {
    const files = this._files();
    if (!files.length) return;
    try { for (const f of files) fs.rmSync(f, { force: true }); this.say(`ACTIVITY_DAYS is 0, so no activity is kept. The record there was, ${this.file}, has been deleted.`); } catch (e) { this._complain(`ACTIVITY_DAYS is 0, but the record of activity there was could not be deleted. Delete ${files.join(', ')} yourself. (${e.message})`); }
  }

  /** Ask one of the questions of activityStore.mjs. Rejects with an Error that can be shown as it is; `wrong` is set on one about a question that makes no sense, which would get the same answer again. */
  ask(name, params = {}) {
    if (!this.on) return Promise.reject(sorry('This server keeps no record of activity. To have one, set ACTIVITY_DAYS to the days it is to be kept, for example 90, and start the server again.'));
    if (this.closing) return Promise.reject(sorry('The server is closing. Try again in a minute.'));
    if (!this.thread) return Promise.reject(sorry(this.trouble || 'The record of activity is being opened again. Try again in a few seconds.'));
    if (this.asked.size >= ASKED) return Promise.reject(sorry('The record of activity is being asked too much at once. Try again in a few seconds.'));
    return new Promise((resolve, reject) => {
      const me = ++this.asks, timer = setTimeout(() => this._answer({ answer: me, friendly: true, error: 'The record of activity took too long to answer. Try again, or ask for a shorter time.' }), ANSWER);
      this.asked.set(me, { resolve, reject, timer });
      try { this.thread.postMessage({ ask: name, params, name: me, until: Date.now() + ANSWER }); } catch { this._answer({ answer: me, friendly: true, error: 'The record of activity cannot be asked that. Load the page again.' }); }
    });
  }

  _answer({ answer, value, error, friendly, wrong = false }) {
    const q = this.asked.get(answer);
    if (!q) return;
    this.asked.delete(answer); clearTimeout(q.timer);
    if (error === undefined) { q.resolve(value); return; }
    if (!friendly) this._complain(`The record of activity could not answer: ${error}`);
    q.reject(Object.assign(sorry(friendly ? error : `The record of activity could not answer that. Try again; if it stays so, look into the server's log. (${error})`), { wrong }));
  }

  _tell(text) { try { this.say(text); } catch { /* then nobody hears it */ } }
  /** To the log, but not more than once a minute: the same thing may go wrong with every batch. */
  _complain(text) { const now = Date.now(); if (now - this.complained < 60e3) return; this.complained = now; this._tell(text); }

  /** Something is wrong with the file or the thread. The same is said again only after a while, for it may come back every few seconds. */
  _trouble(why) {
    const now = Date.now(); this.trouble = advice(this.file, why);
    if (this.told !== this.trouble || now - this.toldAt > AGAIN) { this.told = this.trouble; this.toldAt = now; this._tell(this.trouble); }
  }

  // --- the thread

  _start() {
    let thread;
    try {
      thread = this.thread = new Worker(new URL('./activityStore.mjs', import.meta.url), { workerData: { activity: { file: this.file, days: this.days, id: this.id, slot: this.slot, version: this.version } }, resourceLimits: { maxOldGenerationSizeMb: 512 } });
    } catch (e) { this._down({ code: 0, text: e.message }); return; }
    let said = null, over = false;
    thread.on('message', (m) => {
      if (over) return;
      if (m.ready) { this.up = true; if (!this.fell) this.trouble = ''; this._send(); } else if (m.answer) this._answer({ ...m, wrong: m.friendly });
      // Only a thread that has been through the whole file shows that the one before it fell over nothing lasting.
      else if (m.tidied) { this.fell = false; this.trouble = ''; this.pause = 1000; }
      else if (m.wrote) {
        if (m.wrote !== this.sent?.n) return;
        this.sent = null; if (!this.fell) this.trouble = '';
        this._paid();
        if (m.bad) this._complain(`${m.bad} of the notes for the record of activity made no sense and were left out, the first one: ${m.why}`);
        if (this.waiting.length >= BATCH || this.closing) this._send();
      } else if (m.busy) {   // the other server has the file
        if (m.busy === this.sent?.n && Date.now() - (this.sent.since ??= Date.now()) > HELD) this._trouble({ code: 5, text: 'database is locked' });
        const t = setTimeout(() => { if (!over && m.busy === this.sent?.n) this._post(); }, 250); t.unref();
      } else if (m.trouble) said = m.trouble;
      else if (m.closed) this.closed?.();
    });
    thread.on('error', (e) => { said ||= { thread: true, text: String(e?.message ?? e) }; });
    thread.on('exit', () => { over = true; if (this.thread === thread) this._down(said || { thread: true, text: 'its thread ended' }); });
    if (!this.closing) thread.unref();   // after the listeners: each of them would hold the process again
  }

  /** The thread is gone. What it had not finished is kept, and another one is started, sooner or later. */
  _down(why) {
    this.fell ||= this.up; this.thread = null; this.up = false;
    if (this.closing) { this.closed?.(); return; }
    this._trouble(why);
    for (const answer of [...this.asked.keys()]) this._answer({ answer, friendly: true, error: this.trouble });
    // A batch that ends one thread after another, without the file being to blame, must not keep all the others back.
    if (this.sent && why.thread && this.sent.posted && ++this.sent.tries >= TRIES) {
      const { n, notes } = this.sent, kept = notes.filter((x) => KEPT.has(x.do));
      this.dropped += notes.length - kept.length;
      if (kept.length && kept.length < notes.length) this.sent = { n, notes: kept, tries: 0 };   // by themselves they are hardly to blame
      else { this.dropped += kept.length; this.sent = null; this.owed = false; }                 // what is owed stays written down for the next server
    }
    if (this.sent) this.sent.posted = false;
    const t = setTimeout(() => { if (!this.closing) this._start(); }, this.pause); t.unref();
    this.pause = Math.min(60e3, this.pause * 2);
  }

  _send() {
    if (!this.up) return;
    if (this.sent) { if (!this.sent.posted) this._post(); return; }
    if (!this.waiting.length) { if (this.closing) this.thread.postMessage({ close: true }); return; }
    this.sent = { n: ++this.batches, notes: this.waiting.splice(0, BATCH), tries: 0, posted: false };
    this._post();
  }

  _post() {
    const s = this.sent;
    if (!this.up) return;
    try { this.thread.postMessage({ write: s.notes, n: s.n }); } catch {
      // Something in there cannot be handed to a thread. The others can.
      const good = s.notes.filter((n) => { try { structuredClone(n); return true; } catch { return false; } });
      this._complain(`${s.notes.length - good.length} of the notes for the record of activity cannot be written down and were left out, for example "${s.notes.find((n) => !good.includes(n))?.do}".`);
      this.dropped += s.notes.length - good.length; s.notes = good;
      this.thread.postMessage({ write: good, n: s.n });
    }
    s.posted = true;
  }

  /** Write what is left and let go of the file. Takes 3 s at most, and never fails. */
  close() {
    if (this.closing) return this.closing;
    clearInterval(this.timer);
    if (!this.on) return this.closing = Promise.resolve();
    let done; this.closing = new Promise((r) => { done = r; });
    const timer = setTimeout(() => this.closed?.(), FAREWELL);
    this.closed = () => {
      this.closed = null; clearTimeout(timer);
      for (const answer of [...this.asked.keys()]) this._answer({ answer, friendly: true, error: 'The server is closing. Try again in a minute.' });
      const t = this.thread; this.thread = null; this.up = false;
      const left = this.waiting.length + (this.sent?.notes.length ?? 0); this.dropped += left; this.waiting = []; this.sent = null;
      if (left && !this.trouble) this._tell(`The record of activity could not be finished before the server closed (notes left out: ${left}), for another program holds ${this.file} or the disk is slow. What was to be erased is erased by the next server; nothing needs to be done.`);
      if (t) { t.terminate().then(() => done(), () => done()); setTimeout(done, 500).unref(); } else done();   // one that is deep in SQLite may take a moment
    };
    if (this.thread) this.thread.ref(); else this._start();   // between two threads: one more try
    this._send();
    return this.closing;
  }
}
