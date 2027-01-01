// Checks the terrain editor on a touch screen: which finger does what (src/editor/fingers.js), what that does to the ground and the view in the real
// editor, and that its hints do without keys and clicks. Run: node test/fingers.test.mjs
import fs from 'node:fs/promises';
import * as THREE from '../vendor/three.module.js';
import { Terrain } from '../src/terrain.js';
import { SURF } from '../src/surfaces.js';
import * as E from '../src/terrainEdit.js';
import { PROP } from '../src/props.js';
import { History } from '../src/editor/history.js';
import { Fingers, between, inFingers, WAIT, EARLY } from '../src/editor/fingers.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const near = (a, b, by = 1e-6) => Math.abs(a - b) < by;

// Who is told what.
{
  const told = [], say = (name) => (...a) => told.push([name, ...a].join(' ')), F = new Fingers({ begin: say('begin'), move: say('move'), end: say('end'), tap: say('tap'), stop: say('stop'), view: () => told.push('view') });
  const after = (fn) => { told.length = 0; fn(); return told.join(', '); };
  const tap = after(() => { F.press(1, 10, 10, 0); F.tick(WAIT / 2); F.move(1, 12, 11); F.lift(1); });
  const drag = after(() => { F.press(1, 10, 10, 1); F.move(1, 30, 10); F.move(1, 40, 10); F.lift(1); });
  const rest = after(() => { F.press(1, 10, 10, 2); F.tick(2 + WAIT); F.lift(1); });
  check(tap === 'tap 10 10' && drag === 'begin 10 10, move 30 10, move 40 10, end 40 10' && rest === 'begin 10 10, end 10 10', `fingers: a tap, a drag and a finger that rests: ${tap} | ${drag} | ${rest}`);
  const two = after(() => { F.press(1, 10, 10, 3); F.press(2, 90, 10, 3.1); F.tick(4); F.move(1, 20, 10); F.lift(1); F.move(2, 60, 60); F.lift(2); });
  const early = after(() => { F.press(1, 10, 10, 5); F.move(1, 30, 10); F.press(2, 90, 10, 5 + EARLY / 2); F.lift(2); F.lift(1); });
  const late = after(() => { F.press(1, 10, 10, 6); F.move(1, 30, 10); F.press(2, 90, 10, 6 + 2 * EARLY); F.press(3, 50, 50, 8); F.move(3, 70, 70); F.lift(3); F.lose(1); F.lose(2); });
  check(two === 'view' && early === 'begin 10 10, move 30 10, stop true' && late === 'begin 10 10, move 30 10, stop false' && !F.busy, `fingers: two move the view and never begin the tool (${two}); a second one that lands early takes the stroke back, a late one ends it, a third has no say`);
  const v = between([0, 0], [100, 0], [10, 20], [10, 220]);
  check(near(v.dx, -40) && near(v.dy, 120) && near(v.scale, 2) && near(v.turn, Math.PI / 2), 'fingers: two of them slide, pinch and twist at once, clockwise on the screen counted as more');
}

// The real editor on a pad, with stand-ins for the page.
const on = {}, part = (name) => ({ addEventListener: (type, fn) => { (on[name] ||= {})[type] = fn; }, focus() {}, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }), clientHeight: 400 }), parts = {};
globalThis.window = part('window'); globalThis.document = { ...part('document'), getElementById: (id) => (parts[id] ||= { ...part(id), children: [], style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }) };
for (const k of ['HTMLInputElement', 'HTMLSelectElement', 'HTMLButtonElement']) globalThis[k] = class {};
const { Editor } = await import('../src/editor/editor.js'), quiet = () => {}, said = [];
const t = Terrain.flat({ size: 128, cell: 0.25, level: 10, surface: SURF.DIRT }); E.settle(t);
const ed = Object.assign(Object.create(Editor.prototype), { terrain: t, history: new History(t), hud: { toast: (s) => said.push(ed.words(s)) }, ground: { invalidate: quiet, syncMud: quiet }, trees: { refresh: quiet }, markers: { rebuild: () => [] }, lost: [], _drawMap: quiet, _touch: quiet, _overlay: quiet, _readout: quiet, _drawMarks: quiet,
  scene: { fog: {} }, fog0: 1, atmosphere: { shadowSpan: quiet }, camera: new THREE.PerspectiveCamera(58, 2, 0.1, 2000), target: new THREE.Vector3(), ray: { o: new THREE.Vector3(), d: new THREE.Vector3() }, _b: new Float64Array(3), touching: () => true, active: true, canvas: part('canvas'), map: part('map'),
  cam: { x: 0, z: 0, y: 10, yaw: 0.4, pitch: 0.9, dist: 40 }, keys: new Set(), sizes: { lo: 0.5, hi: 60 }, things: new Map(), kind: PROP.CONIFER ?? 0, layMode: 0, mudMode: 0, mud: { depth: 0.12, thin: 0.6 }, feature: 3, surface: SURF.SAND, tool: 0, waterMode: 1, water: { depth: [0.08, 0.4], mud: 0 }, size: 3, hard: 0.4, strength: 0.5,
  shift: false, turned: false, look: false, hand: false, rest: null, drag: null, pointer: 0, px: 0, py: 0, hit: null, over: false, stroke: null, road: null, laying: null, rampFrom: null, pour: null, came: null, still: null, dry: null, saveAt: 0, mapT: 0, readT: 0 });
ed._events(); ed._tool(0);
let clock = performance.now() / 1000;
const frame = (n = 1) => { for (let i = 0; i < n; i++) ed.update(1 / 60, clock += 1 / 60); }, send = (type, id, x, y, kind = 'touch') => on.canvas[type]({ pointerId: id, pointerType: kind, clientX: x, clientY: y, button: 0, shiftKey: false, preventDefault: quiet });
const steps = () => ed.history.done.length, ground = () => t.heights.reduce((a, h) => a + h, 0), view = () => ed._view();
const stroke = (from, to) => { send('pointerdown', 1, ...from); frame(12); send('pointermove', 1, ...to); frame(12); send('pointerup', 1, ...to); frame(2); }, tap = (x, y) => { send('pointerdown', 1, x, y); send('pointerup', 1, x, y); frame(2); };
frame(60);
{
  const flat = ground(), was = view(); stroke([400, 200], [480, 220]); const up = ground(); ed._turn(true); stroke([400, 200], [480, 220]); stroke([400, 200], [480, 220]); const down = ground();
  check(up > flat && down < up && steps() === 3 && view() === was, `editor: one finger raises the ground, with "${ed.opposite}" on it digs, and the view stays (${(up - flat).toFixed(1)}, ${(down - up).toFixed(1)})`);
  while (steps()) ed.undo(); ed._turn(false); const again = ground(); tap(400, 200); const dab = ground();
  check(again === flat && dab > flat && steps() === 1, 'editor: a tap is one touch of the brush, and one step to undo'); ed.undo();
}
{
  const flat = ground(), open = (gap) => { send('pointerdown', 1, 300, 200); frame(gap); send('pointerdown', 2, 500, 200); }, shut = () => { for (const id of [1, 2]) send('pointerup', id, 400, 200); frame(2); }, c = ed.cam;
  const middle = () => { frame(); return ed._pick(400, 200); };
  const was = { ...c }, held = middle(); open(3); for (let i = 1; i <= 20; i++) { send('pointermove', 1, 300 - 5 * i, 200); frame(); send('pointermove', 2, 500 + 5 * i, 200); frame(); } shut(); const at = middle();
  check(near(c.dist, was.dist / 2, 0.01) && Math.hypot(at.x - held.x, at.z - held.z) < 1 && c.yaw === was.yaw && ground() === flat && steps() === 0, `editor: fingers that part to twice the distance halve the way to the ground (${was.dist} to ${c.dist.toFixed(1)} m), the spot between them stays, and nothing happens to the ground`);
  const yaw = c.yaw; open(3); for (let i = 1; i <= 30; i++) { const a = i / 30; send('pointermove', 1, 400 - 100 * Math.cos(a), 200 - 100 * Math.sin(a)); send('pointermove', 2, 400 + 100 * Math.cos(a), 200 + 100 * Math.sin(a)); frame(); } shut();
  check(c.yaw - yaw > 0.7 && c.yaw - yaw <= 1.01, `editor: two fingers that twist by 57° turn the view by ${((c.yaw - yaw) * 57.3).toFixed(0)}°, after a little play`);
  const from = ed._pick(400, 200); open(3); send('pointermove', 1, 300, 240); send('pointermove', 2, 500, 240); shut(); const to = ed._pick(400, 240); frame();
  check(Math.hypot(ed._pick(400, 240).x - from.x, ed._pick(400, 240).z - from.z) < 1.5 && !!to, 'editor: the ground goes along with two fingers that slide');
  ed.redo(); open(16); const begun = ed.drag; shut(); frame();
  check(begun === null && ground() === flat && steps() === 0 && !ed.history.canRedo, 'editor: a stroke that had just begun is taken back when a second finger lands, without a step to undo or redo');
  ed._tool(8); open(14); shut(); check(steps() === 0 && t.mudPits.length === 0 && ground() === flat, 'editor: so is a mud pit, which is dug at once'); ed._tool(0);
}
{
  const flat = ground(), was = { ...ed.cam }; ed._lookRound(true); stroke([400, 200], [460, 160]); const c = ed.cam;
  check(c.yaw !== was.yaw && c.pitch < was.pitch && c.x === was.x && ground() === flat && steps() === 0, 'editor: with Look round on one finger turns and tilts the view'); ed._lookRound(false); ed.cam.pitch = was.pitch;
  frame(); const idle = ed.hit; tap(430, 220); const there = ed.hit, want = ed._pick(430, 220); ed.cam.x += 1; frame(); const gone = ed.hit;
  check(idle.x === was.x && Math.hypot(there.x - want.x, there.z - want.z) < 0.5 && gone.x === ed.cam.x, 'editor: while no finger is down the ring is where the last one worked, and in the middle once the view moves'); while (steps()) ed.undo();
}
{
  ed._tool(6); tap(400, 200); const at = ed.rest.hit, sand = t.bareSurface(at.x, at.z); ed._surface(SURF.DIRT); ed._turn(true); tap(400, 200);
  check(sand === SURF.SAND && ed.surface === SURF.SAND && !ed.turned && steps() === 1, 'editor: "Pick up" takes the surface under the finger once, and is off again'); ed.undo();
  ed._tool(7); const trees = t.trees.length; tap(400, 200); const one = t.trees.length; ed._turn(true); tap(400, 200); check(one > trees && t.trees.length === trees, 'editor: a tap with Objects plants one at least, and "Clear" takes it away'); while (steps()) ed.undo();
  send('pointerdown', 9, 400, 200, 'mouse'); frame(2); send('pointerdown', 1, 200, 200); frame(20); send('pointermove', 1, 300, 200); send('pointerup', 1, 300, 200); const alone = ed.drag === 'tool'; send('pointerup', 9, 400, 200, 'mouse'); check(alone && ed.drag === null, 'editor: a finger has no say while the mouse or a pen draws');
  send('pointerdown', 1, 400, 200); frame(12); send('pointercancel', 1, 400, 200); frame(); check(ed.drag === null && !ed.fingers.busy, 'editor: a finger that the browser takes away lets go of the tool');
}
// No hint and no message of the editor speaks of what a finger has not got.
{
  const source = await fs.readFile(new URL('../src/editor/editor.js', import.meta.url), 'utf8'), texts = [...source.matchAll(/hint: '((?:[^'\\]|\\.)*)'/g), ...source.matchAll(/^  (?:log|one|scatter): '((?:[^'\\]|\\.)*)'/gm), ...source.matchAll(/toast\((?:[^'`\n]*\? )?['`]((?:[^'`\\]|\\.)*)['`]/g)].map((m) => m[1]).filter(Boolean);
  const left = texts.map((s) => inFingers(s, 'Dig')).filter((s) => /\bshift\b|click|\bcursor\b|\bpointer\b|\bkeys?\b(?! )|\((?:tool )?[-=\d]\)/i.test(s));
  check(texts.length > 35 && !left.length, `words: none of ${texts.length} hints and messages speaks of Shift, a click or the pointer to the fingers${left.length ? `: ${left.join(' | ')}` : ''}`);
  const say = inFingers('Drag to dig. Hold Shift to lift instead. Shift-click drains a pool; Shift fills ruts in. Start 2: Key 2 puts the truck there. Use the Ruts tool (-).', 'Lift');
  check(say === 'Drag to dig. Turn on "Lift" to lift instead. With "Lift" on, a tap drains a pool; "Lift" fills ruts in. Start 2: "Next" puts the truck there. Use the Ruts tool.', `words: "${say}"`);
}
