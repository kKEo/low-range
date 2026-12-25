// Checks the graphics levels without a screen: which one is drawn for a pick, and when frames count as slow.
// Run: node test/graphics.test.mjs
import { GRAPHICS, FULL, LIGHT, AUTO, SLOW, LATE, Pace, levelFor, pickedGraphics, keepGraphics } from '../src/graphics.js';
import { World } from '../src/world.js';
import { Terrain } from '../src/terrain.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };

check(levelFor(AUTO, true) === LIGHT && levelFor(AUTO, false) === FULL && levelFor(AUTO, false, true) === LIGHT, 'automatic: light on a phone or where full was slow, full elsewhere');
check(levelFor('full', true, true) === FULL && levelFor('light', false) === LIGHT, 'a level that was picked is kept, also on a phone and when it is slow');
check(['ratio', 'shadows', 'dust', 'ground'].every((k) => LIGHT[k] < FULL[k] && LIGHT[k] > 0) && new Set(GRAPHICS.map((g) => g.id)).size === GRAPHICS.length, 'light is lighter than full in every number');

const store = new Map();
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, configurable: true });
const first = pickedGraphics(); keepGraphics('light'); const kept = pickedGraphics(); keepGraphics('gone');
check(first === AUTO && kept === 'light' && pickedGraphics() === AUTO, 'the pick is kept in the browser; one that is not known counts as automatic');

const run = (frames) => { const p = new Pace(), said = []; for (const ms of frames) { const a = p.frame(ms); if (a) said.push(a); } return said; };
const of = (ms, seconds) => new Array(Math.ceil(seconds * 1000 / ms)).fill(ms);
check(run(of(45, 3)).length === 0 && run(of(45, 5))[0] > SLOW, 'pace: slow frames count after a few seconds, not before');
check(run([...of(17, 2), 600, ...of(17, 3)]).every((a) => a < SLOW) && run(of(33.4, 9)).every((a) => a < SLOW), 'pace: one hitch, or a steady 30 frames a second, is not slow');
check(run([...of(45, 3), 60000, ...of(45, 3)]).length === 0, 'pace: a page that was in the background starts afresh');

const w = new World(Terrain.flat({ size: 64, cell: 0.5, level: 10, surface: 0 })), at = (ms) => { const was = w.step; for (let i = 0; i < 10; i++) w.update(ms / 1000); return (w.step - was) * w.dt * 1000 / (10 * ms); };
check(at(LATE - 1) > 0.97 && at(LATE * 1.5) < 0.7, 'pace: from the limit on, the world really does fall behind the clock');
