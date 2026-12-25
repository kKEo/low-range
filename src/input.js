// The driver's hands and feet: the keys held down, the first gamepad and the controls on a touch screen, read once per frame.
// It knows nothing of the truck. main.js turns what it reads into commands.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Gamepad buttons that stand for a key: Y transfer case, LB and RB the lockers, X camera, B recover.
const PAD_KEYS = [[3, 'KeyT'], [4, 'KeyF'], [5, 'KeyG'], [2, 'KeyC'], [1, 'KeyR']];

export class Input {
  constructor() {
    this.keys = new Set();
    this.padPrev = [];
    this.touch = null;   // the axes of the touch controls (see touch.js), once there are any
    this.axes = [0, 0, 0, 0];
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  /** A key went down. The page decides which keys count (not while typing a name, not in the editor). */
  down(code) { this.keys.add(code); }

  /**
   * The driving axes now: [forward pedal, back pedal, steering (left positive), handbrake], each 0 .. 1 or -1 .. 1.
   * onKey(code) is called once for each gamepad button that was just pressed and stands for a key.
   */
  read(onKey) {
    const keys = this.keys, k = (a, b) => (keys.has(a) || keys.has(b) ? 1 : 0);
    let fwd = k('KeyW', 'ArrowUp'), back = k('KeyS', 'ArrowDown'), steer = k('KeyA', 'ArrowLeft') - k('KeyD', 'ArrowRight'), hand = keys.has('Space') ? 1 : 0;
    if (keys.has('ShiftLeft') || keys.has('ShiftRight')) { fwd *= 0.35; back *= 0.35; }
    const pad = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p && p.connected) : null;
    if (pad) {
      const ax = pad.axes[0] || 0, b = (i) => pad.buttons[i]?.value || 0;
      if (Math.abs(ax) > 0.08) steer = clamp(steer - Math.sign(ax) * Math.pow(Math.abs(ax), 1.5), -1, 1);
      fwd = Math.max(fwd, b(7)); back = Math.max(back, b(6)); hand = Math.max(hand, b(0));
      for (const [i, code] of PAD_KEYS) { const on = b(i) > 0.5; if (on && !this.padPrev[i]) onKey(code); this.padPrev[i] = on; }
    }
    const t = this.touch;
    if (t) { fwd = Math.max(fwd, t[0]); back = Math.max(back, t[1]); steer = clamp(steer + t[2], -1, 1); hand = Math.max(hand, t[3]); }
    const a = this.axes;
    a[0] = fwd; a[1] = back; a[2] = steer; a[3] = hand;
    return a;
  }
}
