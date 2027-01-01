// Where the touch controls stand on a screen, worked out from the styles as they are written, for the tests that keep the panels and buttons clear of each other
// (touch.test.mjs, mods/challenges/test.mjs). There is no browser here: it knows the few rules it asks for by name, px, vh, %, calc() and min(), and no insets for a notch.

/** What the styles say under exactly this selector: { property: value }, the later rule before the earlier. Stops with a word where there is no such rule. */
export function rule(css, selector) {
  const all = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, s]) => s.trim() === selector);
  if (!all.length) throw new Error(`there is no rule for "${selector}" in the styles`);
  return Object.fromEntries(all.flatMap(([, , body]) => body.split(';').filter((d) => d.includes(':')).map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()])));
}

/** The styles that hold on every screen: without the blocks "@media ...". */
export const always = (css) => css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');

/** The styles that hold on a low screen only: what stands in the block "@media (max-height: 700px)". */
export const lowOnly = (css) => { const at = css.indexOf('@media (max-height: 700px)'); if (at < 0) throw new Error('there is no block "@media (max-height: 700px)" in the styles'); return css.slice(at, css.indexOf('\n}', at)); };

/** A length in pixels. base: what 100 % is; h: the height of the screen. */
export function px(value, base, h) {
  const sum = String(value).replace(/var\(--safe-\w\)/g, '0').replace(/calc\(/g, '(').replace(/min\(/g, 'Math.min(').replace(/([\d.]+)(px|vh|%)/g, (_, n, unit) => (unit === 'px' ? n : `(${n} * ${(unit === 'vh' ? h : base) / 100})`));
  if (!/^(Math\.min|[\d.\s+*(),-])+$/.test(sum)) throw new Error(`"${value}" is not a length that test/layout.mjs can work out`);
  return Function(`return ${sum}`)();
}

/** The touch controls of index.html on a screen of w x h with `count` buttons of game mods: [{ name, left, top, right, bottom }]. The page's own buttons in the top row, whose width goes by their words, are taken as wide as the row under them. */
export function controls(html, w, h, count = 0) {
  const css = always(html.slice(html.indexOf('<style>'), html.indexOf('</style>'))), of = (s) => rule(css, s), keys = of('.t-keys'), gap = px(keys.gap), between = px(of('.t-keys > div').gap), right = w - px(keys.right, w), out = [];
  const size = of('#touch :is(.t-truck, .t-mods) button'), bw = px(size.width), bh = px(size.height), first = px(of('#touch .t-keys button').height); let y = px(keys.top, h);
  out.push({ name: 'the top row', left: right - 4 * bw - 3 * between, top: y, right, bottom: y += first });
  for (const [what, n] of [['switch', 4], ['mod button', count]]) { y += gap; for (let i = 0; i < n; i++) { const r = right - i * (bw + between); out.push({ name: `${what} ${n - i}`, left: r - bw, top: y, right: r, bottom: y + bh }); } y += bh; }
  const box = of('.t-pedals'), foot = h - px(box.bottom, h), room = count ? foot - px(of('#touch:has(.t-mods button) .t-pedals').top, h) : 1e6; let x = w - px(box.right, w);
  for (const [name, s] of [['the throttle', of('.t-pedal')], ['the brake', of('.t-pedal')], ['the handbrake', of('.t-hand')]]) {
    const pw = px(s.width), tall = Math.min(px(s.height, h, h), s['max-height'] ? px(s['max-height'], room) : Infinity);
    out.push({ name, left: x - pw, top: foot - tall, right: x, bottom: foot }); x -= pw + px(box.gap);
  }
  const stick = of('.t-stick'), side = px(stick.width), cx = px(stick.left, w), cy = h - px(of('.t-steer').bottom) - (px(of('.t-steer').height, h) - px(stick.top, px(of('.t-steer').height, h)));
  out.push({ name: 'the stick', left: cx - side / 2, top: cy - side / 2, right: cx + side / 2, bottom: cy + side / 2 });
  return out;
}

/** The indicator of damage as it stands on a touch screen of w x h (#damage in index.html). */
export function damageBox(html, w, h) {
  const s = rule(always(html.slice(html.indexOf('<style>'), html.indexOf('</style>'))), 'body.touching #damage'), left = px(s.left, w), bottom = h - px(s.bottom, h);
  return { name: 'the indicator of damage', left, top: bottom - px(s.height, h), right: left + px(s.width, w), bottom };
}

/** Which of these boxes lie over each other, in words; [] for none. */
export const clashes = (as, bs = as) => as.flatMap((a, i) => (bs === as ? as.slice(i + 1) : bs).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).map((b) => `${a.name} over ${b.name}`));
