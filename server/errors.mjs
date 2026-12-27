// What the server says went wrong is printed, for its log, and put on record too, where the dashboard finds it. All parts
// of the server say it through here (server.mjs hands it round), except the record itself, which would go round in circles.
// The record gets the text and where in the code it was, but nothing that names anybody or lets anybody in.
import { pathToFileURL } from 'node:url';
import { Limits } from './limits.mjs';

const MINUTE = 60e3, HOUR = 3600e3;
const KINDS = 100;               // different errors that are remembered
const REST = 'More different errors came at once than can be kept apart here. Each of them is in the server\'s log.';
const LINES = 6;                 // of a stack
const RATE = [30, 3600];         // errors that go on record: thirty at once, then thirty an hour

/** Take out what must not be written down: addresses, and what looks like a token. Node quotes what it could not read, which may be anything. */
export const cleanError = (text) => text
  .replace(/(\.{3})?"[^]*"(\.{3})? is not valid JSON/g, 'what came is not valid JSON')
  .replace(/\b(https?|wss?):\/\/[^\s"'<>]*/gi, '(address)')
  .replace(/(?<![\w.:])(?=[0-9a-f:]*::|(?:[0-9a-f]+:){7})[0-9a-f]*:[0-9a-f:]*(\d{1,3}(\.\d{1,3}){3})?(?!\w|\.\d)/gi, '(address)')
  .replace(/\b\d{1,3}(\.\d{1,3}){3}\b(:\d+)?/g, '(address)')
  .replace(/\bBearer\s+\S+/gi, 'Bearer (secret)')
  .replace(/\b(lr_\w+|\w*token|\w*secret|code|key|state)=[^\s;&,]+/gi, '$1=(secret)')
  .replace(/(?<![\w-])(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{20,}/gi, '(secret)');

/** What was said, as { text, stack }. what: as for console.error, texts and Errors. root: the server's own folder, which is left out of the paths. */
export function readError(what, root = '') {
  const all = what.map((w) => {
    if (!(w instanceof Error)) return String(w);
    return `${w.name}: ${w.message}${typeof w.cause?.code === 'string' ? ` (${w.cause.code})` : ''}\n${String(w.stack ?? '').split('\n').filter((l) => /^\s*at /.test(l)).join('\n')}`;
  }).join(' ').slice(0, 10000);
  const lines = (root ? all.replaceAll(`${pathToFileURL(root).href}/`, '').replaceAll(`${root}/`, '') : all).split('\n').map((l) => l.trim()).filter(Boolean), at = (l) => l.startsWith('at ');
  return { text: cleanError(lines.filter((l) => !at(l)).join(' ')).slice(0, 500) || 'Something went wrong, without a word.', stack: lines.filter(at).slice(0, LINES).map((l) => cleanError(l).slice(0, 200)).join('\n') };
}

/** The first place in the server's own code. Two errors may well say the same, but not from the same place. */
const place = (stack) => stack.split('\n').find((l) => !/node:|<anonymous>/.test(l));

export class Errors {
  /** print: where it is printed. activity: the record. count(): told of each error, also of those the record does not get one by one. */
  constructor({ print = console.error, activity, count = () => {}, root = '', now = () => Date.now() }) {
    Object.assign(this, { print, activity, count, root, now });
    this.heard = new Map();       // by text and place: { text, stack, more: how often since it was last noted, next: when it may be again, hold }
    this.limits = new Limits({ error: RATE }, now);
    this.say = this.say.bind(this);
  }

  /** In place of console.error. Never throws: it is called where something has gone wrong already. */
  say(...what) {
    try { this.print(...what); } catch { /* there is nobody to tell */ }
    if (this.activity.on) try { this._hear(what); } catch { /* it is printed, that has to do */ }
  }

  _hear(what) {
    this.count();
    let { text, stack } = readError(what, this.root), key = `${text}\n${place(stack)}`;
    if (!this.heard.has(key) && this.heard.size >= KINDS) {
      const quiet = [...this.heard].find(([, x]) => !x.more);
      if (quiet) this.heard.delete(quiet[0]); else { key = text = REST; stack = ''; }
    }
    if (!this.heard.has(key)) this.heard.set(key, { text, stack, more: 0, next: 0, hold: MINUTE });
    const e = this.heard.get(key);
    e.more++; if (!e.next) this._note(e);   // one that has been noted before waits for flush(), where new ones go first
  }

  /** The first time at once, then at most once a minute with how often it came. What does not stop is noted less and less, down to once an hour, or it would use up what others need. */
  _note(e, last = false) {
    const now = this.now();
    if (!e.more || (!last && (now < e.next || !this.limits.take('error', '')))) return;
    this.activity.note('event', { type: 'error', data: { text: e.text, stack: e.stack, times: e.more } });
    e.more = 0; e.next = now + e.hold; e.hold = Math.min(HOUR, e.hold * 2);
  }

  /** Note what was held back and may go now, what is new before what goes on and on. Call now and then. last: the server closes, so all of it. */
  flush(last = false) { for (const [key, e] of [...this.heard].sort(([, a], [, b]) => a.hold - b.hold)) { this._note(e, last); if (!e.more && this.now() > e.next + HOUR) this.heard.delete(key); } }
}
