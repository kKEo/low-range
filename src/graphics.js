// How much the page draws: full, or light for a phone or a slow graphics card. What each level means for the picture is
// listed here; main.js hands the values to whoever draws. Nothing here changes how the truck drives.

export const GRAPHICS = [
  // ratio: at most this many pixels drawn per CSS pixel; shadows: the side of the shadow map, pixels; dust: the share of the
  // particles thrown up; ground: how far the finer ground reaches, times the usual; light: far trees as simpler shapes and
  // without shadows, and the truck without what cannot be seen of it.
  { id: 'full', name: 'Full', ratio: 1.5, shadows: 2048, dust: 1, ground: 1, light: false, tip: 'Sharper picture and shadows.' },
  { id: 'light', name: 'Light', ratio: 1, shadows: 1024, dust: 0.4, ground: 0.5, light: true, tip: 'Fewer pixels, softer shadows and simpler trees far off, for phones and slow graphics cards.' },
];
export const FULL = GRAPHICS[0], LIGHT = GRAPHICS[1];
export const AUTO = 'auto';

const KEPT = 'low-range-graphics';

/** What was picked on the start card: the id of a level, or AUTO. */
export function pickedGraphics() {
  try { const id = localStorage.getItem(KEPT); return GRAPHICS.some((g) => g.id === id) ? id : AUTO; } catch { return AUTO; }
}
export function keepGraphics(id) { try { localStorage.setItem(KEPT, id); } catch { /* no storage: the choice lasts for this visit */ } }

/** The level to draw at for a pick. handheld: the page is on a phone or tablet; slow: full turned out too much here. */
export const levelFor = (pick, handheld, slow = false) => GRAPHICS.find((g) => g.id === pick) || (handheld || slow ? LIGHT : FULL);

/** What the lens lays over the picture (render/lens.js), each with a switch of its own. Only with a level that is not light. */
export const EFFECTS = [{ id: 'shafts', name: 'Sun shafts' }, { id: 'blur', name: 'Motion blur' }];
const kept = (id) => `low-range-${id}`;

/** Which effects are switched on: { shafts, blur }. still: the system asks for less motion, so motion blur is off until it is picked. */
export function pickedEffects(still = false) {
  const on = { shafts: true, blur: !still };
  try { for (const { id } of EFFECTS) { const v = localStorage.getItem(kept(id)); if (v === 'on' || v === 'off') on[id] = v === 'on'; } } catch { /* no storage: as they come */ }
  return on;
}
export function keepEffect(id, on) { try { localStorage.setItem(kept(id), on ? 'on' : 'off'); } catch { /* no storage: the choice lasts for this visit */ } }

/** The effects that are drawn at a level, for what is switched on. */
export const effectsFor = (level, on) => ({ shafts: !level.light && on.shafts, blur: !level.light && on.blur });

/** What automatic graphics do about slow frames: 'effects' (go without them), 'light', or '' when there is nothing left to take away. */
export const lessThan = (level, on) => (level.light ? '' : on.shafts || on.blur ? 'effects' : 'light');

export const SLOW = 40;    // milliseconds a frame: above this, automatic graphics draw less (lessThan)
export const LATE = 50;    // above this the world falls behind the clock (World.update counts no more of a frame)
const SPAN = 4000;         // milliseconds that are looked at together, so that one hitch does not count
const AWAY = 1000;         // a gap this long is a page that was not shown, not a slow frame

/** Watches how long the frames take. */
export class Pace {
  constructor() { this.reset(); }
  reset() { this.sum = 0; this.n = 0; }
  /** One frame of `ms` milliseconds. Every few seconds it returns their average, otherwise 0. */
  frame(ms) {
    if (ms > AWAY) { this.reset(); return 0; }
    this.sum += ms; this.n++;
    if (this.sum < SPAN) return 0;
    const average = this.sum / this.n;
    this.reset();
    return average;
  }
}
