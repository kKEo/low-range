// The terrain editor under the fingers: which finger does what on the ground, and the words for it. One finger uses the tool in hand; two move the view, by sliding,
// pinching and twisting. Nothing here knows the editor or draws, so the tests use it under Node (test/fingers.test.mjs).

export const WAIT = 0.16;       // seconds a finger rests before the tool begins under it: until then a second one may land, and nothing has happened to the ground
export const SLOP = 7;          // pixels it may move meanwhile
export const EARLY = 0.45;      // a stroke this young is taken back when a second finger lands: it was the first of two
const TWIST = 0.14;             // radians two fingers turn before the view turns with them, or every pinch would

/** What two fingers did from a, b to p, q, each [x, y]: how far their middle went, by what factor they parted, and by how much they turned, clockwise on the screen. */
export function between(a, b, p, q) {
  const from = [b[0] - a[0], b[1] - a[1]], to = [q[0] - p[0], q[1] - p[1]], turn = Math.atan2(from[0] * to[1] - from[1] * to[0], from[0] * to[0] + from[1] * to[1]);
  return { x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2, dx: (p[0] + q[0] - a[0] - b[0]) / 2, dy: (p[1] + q[1] - a[1] - b[1]) / 2, scale: Math.hypot(...to) / Math.max(1, Math.hypot(...from)), turn };
}

export class Fingers {
  /**
   * on: what comes of it. begin(x, y), move(x, y), end(x, y): the tool, with one finger. tap(x, y): one that was lifted before the tool began. stop(early): the tool has to let go, for
   * another finger landed or the browser took this one away; early: what it did is to be taken back. view({ x, y, dx, dy, scale, turn }): two fingers, as in between().
   */
  constructor(on) { this.on = on; this.down = new Map(); this.state = ''; this.at = 0; this.twist = 0; }

  /** Is a finger on the ground? */
  get busy() { return this.down.size > 0; }

  press(id, x, y, now) {
    if (this.down.size >= 2) return;   // a third finger has no say
    this.down.set(id, [x, y]);
    if (this.down.size === 1) { this.state = 'wait'; this.at = now; this.from = [x, y]; return; }
    if (this.state === 'tool') this.on.stop(now - this.at < EARLY);
    this.state = this.state === 'over' ? 'over' : 'view'; this.twist = 0;
  }

  move(id, x, y) {
    const was = this.down.get(id);
    if (!was) return;
    if (this.state === 'view') {
      const a = [...this.down.values()], b = [...this.down].map(([k, p]) => (k === id ? [x, y] : p)), v = between(a[0], a[1], b[0], b[1]);
      this.down.set(id, [x, y]);
      const free = Math.abs(this.twist) >= TWIST; this.twist += v.turn; if (!free) v.turn = 0;
      this.on.view(v); return;
    }
    this.down.set(id, [x, y]);
    if (this.state === 'wait' && Math.hypot(x - this.from[0], y - this.from[1]) > SLOP) this._begin();   // from where the finger landed
    if (this.state === 'tool') this.on.move(x, y);
  }

  /** Call every frame: a finger that rests begins. */
  tick(now) { if (this.state === 'wait' && now - this.at >= WAIT) this._begin(); }
  _begin() { this.state = 'tool'; this.on.begin(...this.from); }

  lift(id) {
    const at = this.down.get(id);
    if (!at) return;
    this.down.delete(id);
    const was = this.state; this.state = this.down.size ? 'over' : '';   // of two fingers the one that stays does nothing any more
    if (was === 'wait') this.on.tap(...this.from); else if (was === 'tool') this.on.end(...at);
  }

  /** The browser took this finger away, or all of them without an id. */
  lose(id) {
    if (id !== undefined && !this.down.delete(id)) return;
    if (id === undefined) this.down.clear();
    const was = this.state; this.state = this.down.size ? 'over' : '';
    if (was === 'tool') this.on.stop(false);
  }
}

/**
 * A hint or a message of the editor for whoever uses the fingers: there is no Shift, no pointer and no key. other: what the button for the opposite says for the tool in hand, or ''.
 */
export function inFingers(text, other) {
  const it = `"${other || 'the opposite'}"`;
  return text
    .replace(/\b([Hh])old Shift (to|and)\b/g, (_, h, w) => `${h === 'H' ? 'Turn' : 'turn'} on ${it} ${w}`)
    .replace(/\bShift-click (?=\w)/g, `With ${it} on, a tap `)
    .replace(/\bShift (?=\w)/g, `${it} `)
    .replace(/\bClick\b/g, 'Tap').replace(/\bclick\b/g, 'tap')
    .replace(/\bthe (pointer|cursor)\b/g, 'your finger')
    .replace(/ \((?:tool )?[-=\d]\)/g, '')
    .replace(/\bKey \d+ puts the truck there\b/g, '"Next" puts the truck there').replace(/\bKeys 1 to \d+ put the truck at them\b/g, '"Next" takes the truck from one to the next');
}
