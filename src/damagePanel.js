// Damage on the page: whether the driver has it on, the words for what broke, and the indicator, a small truck seen from above
// whose parts fill up. What wears and breaks is in physics/damage.js. (All but the drawing runs under Node.)

import { PARTS, WHEEL, SPRING, STEERING, ENGINE, BODY } from './physics/damage.js';

const KEPT = 'low-range-damage';
/** Does the driver want damage? On, unless it was switched off. */
export function pickedDamage() { try { return localStorage.getItem(KEPT) !== 'off'; } catch { return true; } }
export function keepDamage(on) { try { localStorage.setItem(KEPT, on ? 'on' : 'off'); } catch { /* no storage: the choice lasts for this visit */ } }

const seconds = (s) => { const n = Math.max(1, Math.round(s)); return `${n} ${n === 1 ? 'second' : 'seconds'}`; };
const list = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const ALONE = { [STEERING]: 'The steering is broken: the left front wheel goes its own way.', [ENGINE]: 'The engine is broken and has stopped.', [BODY]: 'The body is wrecked. The truck still drives.' };

/** What is broken now, and what to do about it; '' when nothing is. */
export function brokenWords(damage) {
  const on = PARTS.map((_, i) => i).filter((i) => damage.broken >> i & 1);
  if (!on.length) return '';
  const help = `Press R to repair ${on.length > 1 ? 'them' : 'it'}${damage.repair > 0 ? `, about ${seconds(damage.repair)}` : ''}.`;
  if (on.length === 1) { const i = on[0]; return `${ALONE[i] || (i < SPRING ? `The ${PARTS[i].name} is off.` : `The ${PARTS[i].name} is broken, so that corner sags.`)} ${help}`; }
  const some = (from, to, many) => { const L = on.filter((i) => i >= from && i < to); return L.length > 1 ? [`${L.length} ${many}`] : L.map((i) => PARTS[i].name); };
  return `Broken: ${list([...some(WHEEL, SPRING, 'wheels'), ...some(SPRING, STEERING, 'springs'), ...on.filter((i) => i >= STEERING).map((i) => PARTS[i].name)])}. ${help}`;
}

/** What R did, for a truck that is held for `wait` seconds now. mends: was anything worn? */
export const mendWords = (wait, mends) => `Back on your wheels. ${mends ? 'The repair takes' : 'You can drive on in'} ${seconds(wait)}.`;

/** How a part is shown for its wear: how full, and as which colour of the page. What is broken is full and crossed out. */
export const lookOf = (wear) => ({ full: wear < 0.01 ? 0 : Math.max(0.12, Math.min(1, wear)), colour: wear < 0.34 ? 'moss' : wear < 0.67 ? 'amber' : 'signal', crossed: wear >= 1 });

// The parts on a plan of 100 by 150, nose up and its left on the left, each as [x, y, width, height]. The body goes first: the others lie on it.
const PLAN = [];
PLAN[BODY] = [27, 10, 46, 130]; PLAN[ENGINE] = [36, 16, 28, 26]; PLAN[STEERING] = [22, 46, 56, 7];
for (const [k, [x, y]] of [[3, 16], [79, 16], [3, 98], [79, 98]].entries()) { PLAN[WHEEL + k] = [x, y, 18, 36]; PLAN[SPRING + k] = [x < 50 ? 30 : 61, y < 50 ? 58 : 102, 9, 24]; }
const ORDER = [BODY, ENGINE, STEERING, ...[0, 1, 2, 3].map((k) => SPRING + k), ...[0, 1, 2, 3].map((k) => WHEEL + k)];

export class DamagePanel {
  constructor(canvas) {
    const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    this.canvas = canvas; this.col = { bone: css('--bone'), khaki: css('--khaki'), amber: css('--amber'), signal: css('--signal'), moss: css('--moss'), soot: css('--soot') };
    this.mono = css('--mono'); this.shown = ''; this.words = '';
  }

  /** Show how worn a truck is. held: the seconds for which a recovery still holds it. on: is there damage at all, and somebody at the wheel? */
  update(damage, held, on) {
    const el = this.canvas; if (el.hidden === on) el.hidden = !on;
    if (!on) { this.shown = ''; return; }
    el.classList.toggle('hurt', damage.worst >= 0.01 || held > 0);   // a small screen has it only then (index.html)
    const w = el.clientWidth, h = el.clientHeight; if (!w) return;
    const wait = Math.ceil(held), key = `${w} ${h} ${wait} ${PARTS.map((_, i) => Math.round(damage.wear(i) * 50)).join()} ${damage.broken}`;
    if (key === this.shown) return;
    this.shown = key;
    const words = wait ? `Damage: being repaired, ${seconds(wait)} to go` : `Damage: ${list(PARTS.map((p, i) => [p.name, Math.round(damage.wear(i) * 100)]).filter(([, x]) => x > 0).map(([name, x]) => (x >= 100 ? `${name} broken` : `${name} ${x} %`))) || 'none'}`;
    if (words !== this.words) el.setAttribute('aria-label', this.words = words);
    this.draw(damage, wait, w, h);
  }

  draw(damage, wait, w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2), el = this.canvas, c = this.col, g = el.getContext('2d'); el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
    const head = h > 110 ? 16 : 0, size = Math.min((w - 12) / 100, (h - head - 12) / 150);   // a small one has no room for its name
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    g.textAlign = 'center'; g.fillStyle = c.khaki;
    if (head) { g.font = `10px ${this.mono}`; g.fillText('DAMAGE', w / 2, 13); }
    g.translate((w - 100 * size) / 2, head + (h - head - 150 * size) / 2); g.scale(size, size);
    for (const i of ORDER) {
      const [x, y, pw, ph] = PLAN[i], { full, colour, crossed } = lookOf(damage.wear(i)), line = 1.3 / size;
      if (i !== BODY) { g.fillStyle = c.soot; g.fillRect(x, y, pw, ph); }
      if (full) { g.fillStyle = c[colour]; g.globalAlpha = i === BODY ? 0.55 : 0.95; if (i === STEERING) g.fillRect(x, y, pw * full, ph); else g.fillRect(x, y + ph * (1 - full), pw, ph * full); g.globalAlpha = 1; }
      g.lineWidth = line; g.strokeStyle = full ? c[colour] : c.khaki; g.strokeRect(x, y, pw, ph);
      if (!crossed) continue;
      for (const [s, wide] of [[c.soot, 7], [c.bone, 3.4]]) { g.strokeStyle = s; g.lineWidth = Math.max(wide, line * (wide > 5 ? 3 : 1.4)); const mx = x + pw / 2, my = y + ph / 2, ox = Math.min(pw / 2 + 1, 9), oy = Math.max(7, Math.min(ph / 2 + 1, 14)); g.beginPath(); g.moveTo(mx - ox, my - oy); g.lineTo(mx + ox, my + oy); g.moveTo(mx + ox, my - oy); g.lineTo(mx - ox, my + oy); g.stroke(); }
    }
    if (wait) { g.fillStyle = c.soot; g.globalAlpha = 0.8; g.fillRect(22, 50, 56, 50); g.globalAlpha = 1; g.fillStyle = c.bone; g.font = `700 34px ${this.mono}`; g.fillText(String(wait), 50, 87); }
  }
}
