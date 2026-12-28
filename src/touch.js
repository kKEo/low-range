// Driving with the fingers: a joystick on the left that steers, two pedals and the handbrake on the right, and
// buttons for what the keys do, also for the keys of game mods. Like input.js it knows nothing of the truck: main.js reads the axes
// along with the keys, carries out the buttons, and says what each button should show.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const REACH = 60;          // how far a finger moves from where it landed for full lock, CSS pixels
const LEAST = 0.15;        // a pedal touched at its foot: enough to creep, and to select reverse
const FULL = 0.88;         // how far up a pedal is all the way down

/** Steering (left positive) for a finger dx pixels right of where it landed. Finer near the middle, as on a gamepad. */
export function steerFor(dx, reach = REACH) {
  const a = clamp(dx / reach, -1, 1);
  return a === 0 ? 0 : -Math.sign(a) * Math.pow(Math.abs(a), 1.5);
}

/** A pedal for a finger at height y on a pad that starts at top and is height tall: the higher, the more. */
export function pedalFor(y, top, height) {
  return clamp(LEAST + (1 - LEAST) * (top + height - y) / (height * FULL), LEAST, 1);
}

export class Touch {
  /** root: the element that holds the controls (see index.html). onButton(code): a button was pressed; code is the key it stands for. */
  constructor(root, onButton) {
    this.root = root;
    this.axes = [0, 0, 0, 0];   // as Input.read gives them: forward pedal, back pedal, steering, handbrake
    this.letGo = [];            // one per control: let go of it
    this.buttons = new Map();
    const at = (name) => root.querySelector(`[data-touch="${name}"]`), a = this.axes;

    const area = at('steer'), stick = at('stick'), knob = at('knob');
    let x0 = 0, y0 = 0;
    // The joystick comes to where the thumb lands. It tips every way, as a joystick does; sideways is what steers.
    this._hold(area, {
      down(e) {
        const r = area.getBoundingClientRect(), half = stick.offsetWidth / 2, inside = (v, size) => clamp(v, half, Math.max(half, size - half));
        x0 = e.clientX; y0 = e.clientY;
        stick.style.left = `${inside(x0 - r.left, r.width)}px`; stick.style.top = `${inside(y0 - r.top, r.height)}px`;
      },
      move(e) {
        const dx = e.clientX - x0, dy = e.clientY - y0, k = Math.min(1, REACH / (Math.hypot(dx, dy) || 1));
        a[2] = steerFor(dx); knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      },
      up() { a[2] = 0; knob.style.transform = stick.style.left = stick.style.top = ''; },
    });
    for (const [name, axis] of [['throttle', 0], ['brake', 1]]) {
      const pad = at(name);
      const set = (v) => { a[axis] = v; pad.style.setProperty('--on', v); };
      this._hold(pad, { move(e) { const r = pad.getBoundingClientRect(); set(pedalFor(e.clientY, r.top, r.height)); }, up() { set(0); } });
    }
    this._hold(at('hand'), { down() { a[3] = 1; }, up() { a[3] = 0; } });

    this.mods = at('mods');
    for (const b of root.querySelectorAll('button[data-key]')) { this.buttons.set(b.dataset.key, b); this._press(b, () => onButton(b.dataset.key)); }
    root.addEventListener('contextmenu', (e) => e.preventDefault());   // a long press is a held pedal
    window.addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); });
  }

  /** What a press of a button does. */
  _press(b, fn) {
    // Not "click": a tap makes none while other fingers are on the pedals. A click without a pointer comes from a keyboard or a screen reader.
    // data-lift: only when the finger lifts, for what a browser allows no sooner, such as full screen.
    b.addEventListener('lift' in b.dataset ? 'pointerup' : 'pointerdown', (e) => { if (e.button === 0) { e.preventDefault(); navigator.vibrate?.(8); fn(); } });
    b.addEventListener('click', (e) => { if (e.detail === 0) fn(); });
  }

  /** A button more, in the row of the game mods. text: what it says; press(): what it does. Returns the button, whose remove() takes it away again. */
  add(text, press) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text });
    this._press(b, press); this.mods.append(b);
    return b;
  }

  /** One control, held by one finger at a time: it follows that finger wherever it goes until it is lifted. */
  _hold(el, { down, move, up }) {
    let finger = null;
    const end = () => { if (finger === null) return; finger = null; el.classList.remove('held'); up(); };
    el.addEventListener('pointerdown', (e) => {
      if (finger !== null || e.button !== 0) return;
      e.preventDefault();
      finger = e.pointerId; el.setPointerCapture(finger); el.classList.add('held');
      if (down) down(e);
      if (move) move(e);
    });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === finger && move) move(e); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, (e) => { if (e.pointerId === finger) end(); });
    this.letGo.push(end);
  }

  /** Let go of everything. */
  release() { for (const end of this.letGo) end(); }

  /** Show the controls or put them away. What was held is let go of when they go. */
  show(on) { if (this.root.hidden !== on) return; this.root.hidden = !on; if (!on) this.release(); }

  /** What a button shows: fitted: whether this truck has it at all; on: lit or not; text: its label. Leave out what does not apply. */
  mark(code, { fitted = true, on, text }) {
    const b = this.buttons.get(code);
    if (b.hidden === fitted) b.hidden = !fitted;
    if (on !== undefined && b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on));
    if (text !== undefined && b.textContent !== text) b.textContent = text;
  }
}
