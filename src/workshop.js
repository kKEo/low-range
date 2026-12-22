// The workshop: pick upgrades for a vehicle, see each one on it at once, and take it out. Everything in it is free.
// What can be fitted, and what goes together, is in upgrades.js; this file only shows it.

import { OPTIONS, KITS, cleanPick, kitText, summary } from './upgrades.js';
import { loadVehicle } from './garage.js';
import { Preview, VIEWS } from './render/preview.js';

const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const cm = (m) => `${Math.round(m * 100)} cm`;

export class Workshop {
  /**
   * root: the workshop's section. carId(): the vehicle picked on the start card. onTake(carId, kit): drive it.
   * onPick(kit): told whenever a pick that fits has been made.
   */
  constructor(root, { carId, pick, onTake, onPick }) {
    this.root = root; this.carId = carId; this.onTake = onTake; this.onPick = onPick;
    this.onClose = () => {}; this.pick = cleanPick(pick); this.preview = null; this.asked = 0;
    const $ = (name) => root.querySelector(`[data-ws="${name}"]`);
    this.el = Object.fromEntries(['kits', 'options', 'facts', 'fitted', 'problem', 'views', 'canvas', 'take', 'close', 'name'].map((n) => [n, $(n)]));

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
    this.el.take.addEventListener('click', () => { this.el.take.disabled = true; this.onTake(this.carId(), kitText(this.pick)); });
    root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') this.close(); });   // the driving keys rest while it is open
    this._mark();
  }

  get open() { return !this.root.hidden; }

  show() {
    this.root.hidden = false;
    if (!this.preview) {
      try { this.preview = new Preview(this.el.canvas); }
      catch (e) { console.warn('No preview:', e); this.el.canvas.hidden = true; this.el.views.hidden = true; }
    }
    if (this.preview) this.preview.start();
    this.refresh();
    this.el.close.focus();
  }

  close() { this.root.hidden = true; if (this.preview) this.preview.stop(); this.onClose(); }

  set(pick) { this.pick = cleanPick(pick); this._mark(); return this.refresh(); }

  _mark() {
    const text = kitText(this.pick);
    this.kitButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(kitText(KITS[i].pick) === text)));
    for (const { o, tip, inputs } of this.rows) { for (const i of inputs) i.checked = i.value === this.pick[o.id]; tip.textContent = o.choices.find((c) => c.id === this.pick[o.id]).tip; }
  }

  /** Build the vehicle with what is picked, and show it, or say why it cannot be built. */
  async refresh() {
    const ask = ++this.asked, id = this.carId(), kit = kitText(this.pick), el = this.el;
    try {
      const [plain, car] = await Promise.all([loadVehicle(id), loadVehicle(id, kit)]);
      if (ask !== this.asked) return;
      const a = summary(plain.cfg), b = summary(car.cfg), deg = (r) => `${Math.round(r * 57.2958)}°`;
      const fact = (name, was, now) => [make('dt', { textContent: name }), make('dd', {}, make('b', { textContent: now }), was === now ? '' : make('span', { textContent: ` was ${was}` }))];
      el.name.textContent = car.cfg.name;
      el.facts.replaceChildren(
        ...fact('Under the body', cm(a.clearance), cm(b.clearance)), ...fact('Under the axles', cm(a.axleClearance), cm(b.axleClearance)),
        ...fact('Tyre height', cm(a.tyre), cm(b.tyre)), ...fact('Centre of gravity', cm(a.cgHeight), cm(b.cgHeight)),
        ...fact('Crawl ratio', `${a.gearing.toFixed(0)} : 1`, `${b.gearing.toFixed(0)} : 1`), ...fact('Steering lock', deg(a.lock), deg(b.lock)));
      el.fitted.textContent = car.fitted.length ? `Fitted along with them: ${car.fitted.join('; ')}.` : '';
      el.problem.textContent = ''; el.take.disabled = false;
      this.onPick(kit);
      if (this.preview) await this.preview.show(car.cfg);
    } catch (e) {
      if (ask !== this.asked) return;
      console.warn('Upgrades not fitted:', e);
      el.problem.textContent = e instanceof Error ? `${e.message} The truck is still shown with the last set that fits.` : 'These upgrades could not be fitted. Pick others, or start again from a ready-made kit.';
      el.fitted.textContent = ''; el.take.disabled = true;
    }
  }
}
