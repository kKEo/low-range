// Checks the touch controls without a screen: how far a finger steers and presses, that the keyboard, the
// gamepad and the fingers add up in Input, and the buttons that the keys of game mods get among the controls.
// Run: node test/touch.test.mjs
import fs from 'node:fs/promises';
import { steerFor, pedalFor, Touch } from '../src/touch.js';
import { controls as placed, damageBox, clashes } from './layout.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };

check(steerFor(0) === 0 && steerFor(500) === -1 && steerFor(-500) === 1 && steerFor(20) < 0 && steerFor(20) > -0.25, 'steering: right is negative, full lock at the end of the reach, fine near the middle');
let rising = true;
for (let y = 300, was = 0; y >= 100; y -= 5) { const v = pedalFor(y, 100, 200); if (v < was) rising = false; was = v; }
check(rising && pedalFor(300, 100, 200) > 0.1 && pedalFor(300, 100, 200) < 0.2 && pedalFor(100, 100, 200) === 1 && pedalFor(900, 100, 200) > 0.1 && pedalFor(-50, 100, 200) === 1, 'pedals: harder the higher, never too light to select reverse, full before the top edge');

const heard = {};
globalThis.window = { addEventListener: (type, fn) => { heard[type] = fn; } };
let pads = [];
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const { Input } = await import('../src/input.js');
const input = new Input(), read = () => [...input.read(() => {})];
input.down('KeyW'); input.down('KeyA');
check(read().join() === '1,0,1,0', 'input: the keys alone, without touch controls');
input.touch = [0, 0, 0, 0];
check(read().join() === '1,0,1,0', 'input: idle touch controls change nothing');
input.touch = [0.4, 0.7, -0.5, 1];
check(read().join() === '1,0.7,0.5,1', 'input: the harder pedal counts, steering adds up');
heard.blur();
check(read().join() === '0.4,0.7,-0.5,1', 'input: the fingers alone');
pads = [{ connected: true, axes: [1], buttons: Array.from({ length: 8 }, (_, i) => ({ value: i === 7 ? 0.9 : 0 })) }];
check(read().join() === '0.9,0.7,-1,1', 'input: with a gamepad, and never more than full lock');

// The buttons of game mods: a key with a label (game.key in src/modHost.js) has one. The host of the mods, the controls and the horn are the real ones, and the controls are
// made of what index.html has. Only the elements are stand-ins, with as much as src/touch.js and src/modHost.js ask of one.
const text = (file) => fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8');
class El {
  constructor(tag, attrs = {}) { Object.assign(this, { tag, attrs, hidden: 'hidden' in attrs, dataset: {}, kids: [], words: '', heard: [], style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {} } }); for (const k in attrs) if (k.startsWith('data-')) this.dataset[k.slice(5)] = attrs[k]; }
  get textContent() { return [this.words, ...this.kids.map((k) => k.textContent)].filter(Boolean).join(' '); }
  set textContent(words) { this.words = String(words); this.kids = []; }
  append(...kids) { for (const k of kids) { k.up = this; this.kids.push(k); } }
  insertBefore(kid) { this.append(kid); }
  remove() { if (this.up) this.up.kids = this.up.kids.filter((k) => k !== this); this.up = null; }
  under() { return this.kids.flatMap((k) => [k, ...k.under()]); }
  querySelector(what) { return this.under().find((e) => what === `[data-touch="${e.dataset.touch}"]`) || null; }
  querySelectorAll(what) { return this.under().filter((e) => what === `${e.tag}[data-key]` && 'key' in e.dataset); }
  addEventListener(type, fn) { this.heard.push([type, fn]); }
  getBoundingClientRect() { return { left: 0, top: 100, width: 72, height: 200 }; }
  setPointerCapture() {}
  /** An event, as from a finger. As in a browser, what a listener throws does not come back to whoever sent it. */
  fire(type, e = {}) { for (const [t, fn] of [...this.heard]) if (t === type) try { fn({ button: 0, pointerId: 1, clientX: 0, clientY: 0, detail: 0, preventDefault() {}, ...e }); } catch { /* see above */ } }
}
const controls = (/<div id="touch" hidden>[\s\S]*?\n<\/div>/.exec(await text('index.html')) || [''])[0];
/** Stand-ins for the controls as they are written in index.html. */
const build = () => {
  const root = new El('body'); let at = root;
  for (const [, end, tag, attrs, words] of controls.matchAll(/<(\/?)(\w+)([^>]*)>|([^<]+)/g)) {
    if (!tag) at.words = `${at.words} ${words}`.trim(); else if (end) at = at.up;
    else { const e = new El(tag, Object.fromEntries([...attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((m) => [m[1], m[2] ?? '']))); at.append(e); if (tag !== 'br' && !attrs.endsWith('/')) at = e; }
  }
  return root.kids[0];
};
globalThis.document = { addEventListener() {}, createElement: (tag) => new El(tag), getElementById: () => new El('section'), body: new El('body') };
const { Mods } = await import('../src/modHost.js'), { default: hornServer } = await import('../mods/horn/server.js'), aloud = { warn: console.warn, error: console.error };
/** A page with these mods on, the host and the controls put together as src/main.js does it. parts: for each mod's id the page part it gets here, or null for its own. */
const pageWith = async (parts) => {
  const root = build(), ids = Object.keys(parts), touch = new Touch(root, (code) => page.keys.push(code)), mods = new Mods();
  const page = { touch, mods, keys: [], said: [], toasts: [], sounds: 0, line: null, at: (name) => root.querySelector(`[data-touch="${name}"]`), row: () => page.at('mods')?.kids || [], reads: () => page.row().map((b) => b.textContent).join() };
  console.warn = console.error = (...words) => { page.said.push(words.join(' ')); };
  await mods.load(ids.join(), ids.map((id) => ({ id })));
  for (const m of mods.on) if (parts[m.id]) m.make = { page: parts[m.id] };
  mods.start({ scene: { add() {} }, terrain: { zones: [] }, vehicle: { chassis: { px: 0, pz: 0 } }, others: { at: () => null }, toast: (t) => { page.toasts.push(t); }, play() { page.sounds++; }, line: () => page.line, release() {}, button: (words, press) => touch.add(words, press) });
  return page;
};
{
  const calls = [], page = await pageWith({ horn: (game) => { game.key('KeyU', () => calls.push('U'), { label: 'Horn' }); game.key('KeyJ', () => calls.push('J')); } }), [b] = page.row();
  const there = page.reads() === 'Horn' && b.tag === 'button' && b.type === 'button' && b.up.attrs.role === 'group' && !!b.up.attrs['aria-label'] && page.at('hand').up !== b.up;
  check(there, there ? 'mods: a key with a label is a button among the touch controls, one without is not; it is named by its label, in a group that has a name'
    : `mods: a key with the label "Horn" and one without a label have to give one button "Horn", in a named group of the controls in index.html. The buttons are: ${page.reads() || 'none'}. See key in src/modHost.js, add in src/touch.js, and data-touch="mods" in index.html`);
  page.mods.key('KeyU'); const key = calls.join(); b?.fire('pointerdown'); const down = calls.join();
  b?.fire('contextmenu'); b?.fire('pointermove', { clientX: 300 }); b?.fire('pointerup', { clientX: 300 }); b?.fire('click', { detail: 1 }); const held = calls.join(); b?.fire('click'); const read = calls.join();
  check(key === 'U' && down === 'U,U' && held === down && read === 'U,U,U' && !page.keys.length, `mods: pressing the button calls the function that the key calls: once, however long it is held and wherever the finger slides, and once from a keyboard or a screen reader (the key ${key || 'nothing'}, the press ${down || 'nothing'}, held ${held || 'nothing'}, read out ${read || 'nothing'})`);
}
{
  let timer = null; const calls = [], page = await pageWith({
    horn: (game) => { game.key('KeyU', () => { throw new Error('broken'); }, { label: 'Bad' }); game.key('KeyI', () => calls.push('I'), { label: 'Same mod' }); timer = () => game.key('KeyO', () => calls.push('O'), { label: 'Late' }); },
    challenges: (game) => { game.key('KeyJ', () => calls.push('J'), { label: 'Good' }); return { frame() { if (calls.length) throw new Error('broken later'); } }; },
  }), before = page.reads(), [bad, same, good] = page.row();
  bad?.fire('pointerdown'); const after = page.reads(), told = page.toasts.length === 1 && /switched off/.test(page.toasts[0]) && page.mods.ids.join() === 'challenges';
  same?.fire('pointerdown'); timer(); const late = `${calls.join()}${page.reads() === after ? '' : page.reads()}`; page.mods.tell('frame', 0.016, 1); good?.fire('pointerdown'); const works = calls.join(); page.mods.tell('frame', 0.016, 2);
  check(before === 'Bad,Same mod,Good' && after === 'Good' && told && late === '' && works === 'J' && page.reads() === '' && !page.mods.ids.length,
    `mods: a mod that fails takes its buttons along, whether it failed over one of them or in a frame, and gets no other from a timer it left running; the others keep theirs (${before || 'none'}; after the press that threw: ${after || 'none'}${late && `, and then ${late}`}; after the frame that threw: ${page.reads() || 'none'})`);
}
{
  const calls = [], got = [], add = (game, keys) => { for (const k of keys) got.push(game.key(`Key${k}`, () => calls.push(k), { label: `Do ${k}` })); }, page = await pageWith({ horn: (game) => add(game, 'UJI'), challenges: (game) => add(game, 'UOZY') });
  const no = page.said.filter((t) => /button/.test(t)), taken = page.said.filter((t) => /taken/.test(t) && !/button/.test(t));
  page.mods.key('KeyY');
  check(page.reads() === 'Do U,Do J,Do I,Do O' && got.join() === 'true,true,true,false,true,true,true' && no.length === 2 && ['challenges', 'KeyZ', 'Do Z'].every((w) => no[0].includes(w)) && taken.length === 1 && calls.join() === 'Y',
    `mods: there is room for four buttons, for all mods together: a fifth and a sixth are refused in words, and their keys work all the same; a key that is taken gives no button either (${page.reads() || 'no buttons'}; the console: ${no[0] || 'not a word'})`);
}
{
  const said = [], labels = ['<b>Big</b> &amp; loud', ' Two\n words ', 'Twelve chars', 'Not quite as short', '\u{1F69A}'.repeat(13), '', ' \t', undefined, null, 7, { toString: () => 'Text' }, ['List']];
  for (const label of labels) { const page = await pageWith({ horn: (game) => { game.key('KeyU', () => {}, { label }); } }); said.push(`${page.reads()}${page.row().some((b) => b.kids.length) ? ' with elements in it' : ''}`); }
  for (const options of [null, undefined, 'Horn']) { const page = await pageWith({ horn: (game) => { game.key('KeyU', () => {}, options); } }); said.push(`${page.reads()}${page.mods.ids.length ? '' : 'stopped'}`); }
  check(said.join('|') === `<b>Big</b> &|Two  words|Twelve chars|Not quite as|${'\u{1F69A}'.repeat(12)}${'|'.repeat(10)}`, `mods: a label is text and nothing else, whatever is written in it, and of 12 characters at most, what is over is cut off; without one, or with something that is no text, there is no button (${said.join('|')})`);
}
{
  // Ann presses the button, Cy the key, and Ben hears both through the horn's own part on the server.
  const [ann, ben, cy] = await Promise.all([0, 1, 2].map(() => pageWith({ horn: null }))), sent = [[], [], []], drivers = [ann, ben, cy].map((page, i) => ({ id: i + 1, name: ['Ann', 'Ben', 'Cy'][i], page }));
  const server = hornServer({ tell: (m, except) => { for (const d of drivers) if (d !== except) d.page.mods.message('horn', m); } });
  drivers.forEach((d, i) => { d.page.line = { mod(id, m) { sent[i].push([id, m]); server.message(d, m); return true; } }; d.page.mods.line(d.id); });
  ann.row()[0]?.fire('pointerdown'); const pressed = ann.sounds; cy.mods.key('KeyU');
  check(ann.reads() === 'Horn' && pressed === 1 && sent[0].length === 1 && JSON.stringify(sent[0]) === JSON.stringify(sent[2]) && ben.toasts.join() === 'Ann honks.,Cy honks.' && ben.sounds === 2,
    `horn: its button sounds the horn and sends the server what the key U sends, ${JSON.stringify(sent[2])}, and another driver hears it (the button sent ${JSON.stringify(sent[0])}; the other driver was told: ${ben.toasts.join(' ') || 'nothing'})`);
}
{
  const calls = [], page = await pageWith({ horn: (game) => { game.key('KeyU', () => calls.push('U'), { label: 'Horn' }); } }), [b] = page.row(), { axes } = page.touch;
  page.at('steer').fire('pointerdown', { pointerId: 1 }); page.at('steer').fire('pointermove', { pointerId: 1, clientX: -40 }); page.at('throttle').fire('pointerdown', { pointerId: 2, clientY: 150 }); const were = axes.join();
  b?.fire('pointerdown', { pointerId: 3 }); b?.fire('pointermove', { pointerId: 3, clientX: 300, clientY: 300 }); const during = axes.join(); b?.fire('pointerup', { pointerId: 3, clientX: 300, clientY: 300 }); const after = axes.join();
  check(axes[0] > 0.5 && axes[2] > 0.4 && during === were && after === were && calls.length === 1, `mods: with one thumb on the stick and the other on the throttle, a third finger presses the button, slides off it and lifts, and steering and pedals stay as they are (${were} before, ${after} after, ${calls.length} press)`);
}
{
  // What tells a driver to press a key names the button instead, where that key has one.
  const page = await pageWith({ challenges: (game) => { game.key('KeyJ', () => {}, { label: 'Match' }); game.key('KeyI', () => {}); } }), tapped = (t) => page.mods.tapped?.(t);
  check(tapped('Rosie opens a match. Press J to join.') === 'Rosie opens a match. Tap Match to join.' && tapped('Press I, Press Jam, or Press U.') === 'Press I, Press Jam, or Press U.', `mods: a message to press a key reads as one to tap its button, and any other stays as it is (${tapped('Press J to join.') ?? 'there is no such thing as tapped in src/modHost.js'})`);
}
Object.assign(console, aloud);
{
  // Where the controls stand, by the styles in index.html: phones held sideways, one with the bars of its browser on the screen, and a tablet, each with none and with all four buttons of mods.
  const html = await text('index.html'), wrong = []; let small = null;
  for (const [w, h] of [[640, 360], [568, 320], [667, 331], [568, 232], [844, 390], [1024, 768]]) for (const n of [0, 4]) try {
    const all = placed(html, w, h, n); wrong.push(...clashes([...all, damageBox(html, w, h)]).map((t) => `${t} at ${w} x ${h} with ${n} buttons of mods`));
    for (const b of all) if (!(b.bottom - b.top >= 44 && b.right - b.left >= 44)) small ??= `${b.name} is ${Math.round(b.right - b.left)} x ${Math.round(b.bottom - b.top)} px at ${w} x ${h} with ${n} buttons of mods`;
  } catch (e) { wrong.push(e.message); break; }
  check(!wrong.length && !small, wrong.length || small ? `controls: no button, pedal or stick may lie over another or under the indicator of damage, and each is 44 px or more both ways. What is wrong: ${[...new Set([...wrong, small])].filter(Boolean).slice(0, 4).join('; ')}. See the styles of #touch in index.html` : 'controls: on six screens from 568 x 232 up, with no button of mods and with four, nothing lies over the stick, the pedals, the handbrake or another button, and each is 44 px or more both ways');
}
{
  // src/main.js needs a page, so it is read as text. A mod's page part asks for its button as soon as it is started, so the controls have to be there by then.
  const main = await text('src/main.js'), made = main.indexOf('new Touch('), start = main.indexOf('mods.start({'), given = /button: \((\w+), (\w+)\) => touch\.add\(\1, \2\)/.test(main.slice(start)), words = /hud\.wording = .*mods\.tapped\(/.test(main);
  check(made > 0 && made < start && given && words, `mods: read as text, src/main.js makes the touch controls before the mods start, hands the mods their row, and puts what is said on the dash into the words of the buttons${made < start ? '' : '. It makes them after mods.start({ ... }), so a mod with a label is switched off as it starts'}${given ? '' : '. mods.start({ ... }) has to hand over button: (text, press) => touch.add(text, press)'}${words ? '' : '. hud.wording has to go through mods.tapped'}`);
}
