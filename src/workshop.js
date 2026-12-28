// The garage: pick a vehicle and its upgrades, see each one on the truck at once, and take it out. Everything in it is free.
// It is what the Truck row of the start card opens (startCard.js): a pick that fits is the card's choice from then on, the
// main button here is the card's, with the card's words, and "Back" returns to the card with the choice kept.
// What can be fitted, and what goes together, is in upgrades.js; this file only shows it.

import { OPTIONS, KITS, cleanPick, kitText, summary } from './upgrades.js';
import { loadVehicle } from './garage.js';
import { Preview, VIEWS } from './render/preview.js';

const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const cm = (m) => `${Math.round(m * 100)} cm`;

export class Workshop {
  /**
   * root: the garage's section. vehicles: those known so far, [{ id, name, tip }]; list() takes the rest when it has come.
   * onPick(car, kit): told whenever a pick that fits has been made: the vehicle's id, and its upgrades as a text.
   * words(): what the main button says for the choice as it now stands. onTake(): it was pressed, after the garage has closed.
   * onClose(back): the garage has closed; back: by "Back" or Escape, and not by the main button.
   */
  constructor(root, { vehicles = [], onPick, words, onTake, onClose = () => {} }) {
    this.root = root; this.onPick = onPick; this.words = words; this.onTake = onTake; this.onClose = onClose;
    this.car = ''; this.pick = cleanPick({}); this.vehicles = []; this.carInputs = [];
    this.preview = null; this.asked = 0; this.settled = null;   // settled: resolves once the last pick is known to fit or not; null when nothing is being asked
    this.shown = null;                                           // the vehicle the preview and the facts show: the last pick that fits
    const $ = (name) => root.querySelector(`[data-ws="${name}"]`);
    this.el = Object.fromEntries(['cars', 'car-tip', 'kits', 'options', 'facts', 'fitted', 'problem', 'said', 'views', 'canvas', 'take', 'close'].map((n) => [n, $(n)]));

    this.kitButtons = KITS.map((k) => { const b = make('button', { type: 'button', textContent: k.name, title: k.tip }); b.addEventListener('click', () => this.set({ ...k.pick })); return b; });
    this.el.kits.append(...this.kitButtons);
    this.rows = OPTIONS.map((o) => {
      const group = make('div', { className: 'ws-choices' }), tip = make('small'), buttons = o.choices.map((c) => {
        const input = make('input', { type: 'radio', name: `ws-${o.id}`, value: c.id });
        input.addEventListener('change', () => this.set({ ...this.pick, [o.id]: c.id }));
        return [input, make('label', { title: c.tip }, input, make('span', { textContent: c.name }))];
      });
      group.append(...buttons.map(([, l]) => l));
      this.el.options.append(make('fieldset', {}, make('legend', { textContent: o.name, title: o.tip }), group, tip));
      return { o, tip, inputs: buttons.map(([i]) => i) };
    });
    this.viewButtons = Object.entries(VIEWS).map(([id, v]) => { const b = make('button', { type: 'button', textContent: v.name }); b.addEventListener('click', () => this.preview && this.preview.go(id)); return b; });
    this.el.views.append(...this.viewButtons);
    this.el.close.addEventListener('click', () => this.close());
    // The main button takes the pick as it stands. One that is still being fitted is waited for, so that what is loaded is what was last pressed.
    const take = () => { if (this.open && !this.el.take.disabled) { this.close(false); this.onTake(); } };
    this.el.take.addEventListener('click', () => { const ask = this.asked; if (this.settled) this.settled.then(() => { if (ask === this.asked) take(); }); else take(); });
    root.addEventListener('keydown', (e) => {
      e.stopPropagation();   // the driving keys rest while it is open
      if (e.key === 'Escape') { this.close(); return; }
      if (e.key !== 'Tab') return;
      // Tab stays in the garage: from its last stop on to its first, and back. Of a group of radio buttons the picked one is the stop, as in a browser.
      const stops = [...root.querySelectorAll('button, input')].filter((x) => !x.disabled && x.offsetParent !== null && (x.type !== 'radio' || x.checked)), at = document.activeElement;
      if (!stops.length) return;
      if (!e.shiftKey && at === stops[stops.length - 1]) { e.preventDefault(); stops[0].focus(); }
      else if (e.shiftKey && (at === stops[0] || at === root)) { e.preventDefault(); stops[stops.length - 1].focus(); }
    });
    window.addEventListener('resize', () => { if (this.open) this._size(); });
    this.list(vehicles);
  }

  get open() { return !this.root.hidden; }

  /** The vehicles there are to pick, the stock truck first: [{ id, name, tip }]. They stand as a group of their own above the kits. */
  list(vehicles) {
    this.vehicles = vehicles;
    this.carInputs = vehicles.map((v) => {
      const input = make('input', { type: 'radio', name: 'ws-car', value: v.id });
      input.addEventListener('change', () => { this.car = v.id; this._mark(); this.refresh(); });
      return input;
    });
    this.el.cars.replaceChildren(...vehicles.map((v, i) => make('label', { title: v.tip || '' }, this.carInputs[i], make('span', { textContent: v.name }))));
    this._mark();
  }

  /** Open on a truck: the id of a vehicle, and its upgrades as a pick. */
  show(car, pick) {
    this.car = car; this.pick = cleanPick(pick); this.shown = null;
    this.root.hidden = false;
    if (!this.preview) {
      try { this.preview = new Preview(this.el.canvas); }
      catch (e) { console.warn('No preview:', e); this.el.canvas.hidden = true; this.el.views.hidden = true; }
    }
    if (this.preview) this.preview.start();
    this.el.problem.textContent = ''; this.el.take.disabled = false;
    this._mark(); this._words(false); this.refresh();
    this.el.take.closest('.ws-side').scrollTop = 0;   // the vehicles are at its top
    this.el.close.focus();
  }

  /** Close it. back: by "Back", which keeps the choice and gives the keyboard back to the card. */
  close(back = true) { if (!this.open) return; this.root.hidden = true; if (this.preview) this.preview.stop(); this.onClose(back); }

  set(pick) { this.pick = cleanPick(pick); this._mark(); return this.refresh(); }

  _mark() {
    const text = kitText(this.pick), v = this.vehicles.find((x) => x.id === this.car);
    for (const i of this.carInputs) i.checked = i.value === this.car;
    this.el['car-tip'].textContent = v ? v.tip || '' : '';
    this.kitButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(kitText(KITS[i].pick) === text)));
    for (const { o, tip, inputs } of this.rows) { for (const i of inputs) i.checked = i.value === this.pick[o.id]; tip.textContent = o.choices.find((c) => c.id === this.pick[o.id]).tip; }
  }

  /** The main button says what the card's does. tell: say it also to whoever does not see the button, when the words have changed. */
  _words(tell = true) {
    const text = this.words(), b = this.el.take;
    if (!tell) this.el.said.textContent = ''; else if (b.textContent !== text) this.el.said.textContent = `The main button says: ${text}.`;
    b.textContent = text; this._size();
  }

  /** Main button words that take more than a line are set smaller, and smaller again where they would still take three: a phone has little height to give. */
  _size() {
    const b = this.el.take, lines = () => { const cs = getComputedStyle(b); return Math.round((b.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / parseFloat(cs.fontSize)); };
    b.classList.remove('long', 'longer');
    if (lines() > 1) { b.classList.add('long'); if (lines() > 2) b.classList.add('longer'); }
  }

  /** Build the vehicle with what is picked, and show it, or say why it cannot be built. */
  refresh() {
    const ask = ++this.asked, done = this._build(ask).then(() => { if (ask === this.asked) this.settled = null; });
    this.settled = done;
    return done;
  }

  async _build(ask) {
    const id = this.car, kit = kitText(this.pick), el = this.el;
    try {
      const [plain, car] = await Promise.all([loadVehicle(id), loadVehicle(id, kit)]);
      if (ask !== this.asked) return;
      const a = summary(plain.cfg), b = summary(car.cfg), deg = (r) => `${Math.round(r * 57.2958)}°`;
      const fact = (name, was, now) => [make('dt', { textContent: name }), make('dd', {}, make('b', { textContent: now }), was === now ? '' : make('span', { textContent: ` was ${was}` }))];
      el.facts.replaceChildren(
        ...fact('Under the body', cm(a.clearance), cm(b.clearance)), ...fact('Under the axles', cm(a.axleClearance), cm(b.axleClearance)),
        ...fact('Tyre height', cm(a.tyre), cm(b.tyre)), ...fact('Centre of gravity', cm(a.cgHeight), cm(b.cgHeight)),
        ...fact('Crawl ratio', `${a.gearing.toFixed(0)} : 1`, `${b.gearing.toFixed(0)} : 1`), ...fact('Steering lock', deg(a.lock), deg(b.lock)));
      el.fitted.textContent = car.fitted.length ? `Fitted along with them: ${car.fitted.join('; ')}.` : '';
      el.problem.textContent = ''; el.take.disabled = false;
      this.shown = { id, name: car.cfg.name };
      this.onPick(id, kit); this._words();
      if (this.preview) await this.preview.show(car.cfg);
    } catch (e) {
      if (ask !== this.asked) return;
      console.warn('Upgrades not fitted:', e);
      // What is shown is the last pick that fits, and that may be another vehicle than the one now picked.
      const still = this.shown && this.shown.id !== id ? `The ${this.shown.name} is still shown, with the last set that fits.` : 'The truck is still shown with the last set that fits.';
      el.problem.textContent = e instanceof Error ? `${e.message} ${still}` : 'These upgrades could not be fitted. Pick others, or start again from a ready-made kit.';
      el.fitted.textContent = ''; el.take.disabled = true; this._words();
      el.problem.scrollIntoView({ block: 'nearest' });
    }
  }
}
