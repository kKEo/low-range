// Checks the lab tracks: the file format, the block tool, ruts on a pad and the mud in them, timed runs and the lanes they are driven on, the
// tools that keep labs/ in order, the dev server that saves labs, and that every lab in labs/ loads. Driving them is in baseline.test.mjs.
// Run: node test/labs.test.mjs
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import v8 from 'node:v8';
import { ENV } from '../src/physics/config.js';
import { SURF, FILE_VERSION, surfaceTable } from '../src/surfaces.js';
import { groundHash } from '../src/together.js';
import { History } from '../src/editor/history.js';
import { MIXED } from '../src/props.js';
import { Vehicle } from '../src/physics/vehicle.js';
import * as E from '../src/terrainEdit.js';
import { EDGE, expected, checkLab, buildLab, labDef, labZones, newLab, labToText, labFromText, slug, Run } from '../src/lab.js';
import { lanesOf, roadless, where, spot } from '../src/lanes.js';
import { buildMarkers } from '../src/render/world.js';
import { ROOT, readLab, writeLab, rebuildIndex } from '../tools/labs.mjs';
import { createServer } from '../tools/serve.mjs';
import { LIMITS } from '../server/check.mjs';
import { serpentine, lengthOf, ROAD, FORK, START } from './serpentine.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const said = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
const saidAsync = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// Names and ids.
check(slug('Logs, 30 cm') === 'logs-30-cm' && slug('  Żółw & co.  ') === 'zolw-co' && slug('!!!') === 'lab' && slug('x'.repeat(80)).length === 40, `slug: "Logs, 30 cm" -> ${slug('Logs, 30 cm')}`);

// A trail map's file carries the recipe it was grown from as a note (src/trail.js). The note outlives a save, it is no more than those five entries, and one that makes no sense is dropped.
{
  const note = { v: 1, seed: 2847561239, biome: 'pine-forest', ground: 'hardpack', profile: 'uphill' }, plain = newLab('noted', 'Noted'), keep = (trail) => checkLab({ ...plain, trail }).trail, { terrain, base } = await buildLab(checkLab({ ...plain, trail: { ...note, more: 'x'.repeat(1e5) } }));
  const saved = labFromText(labToText(await labDef(terrain, base))).trail, wrong = [null, 'uphill', [], {}, { ...note, seed: -1 }, { ...note, seed: 0.5 }, { ...note, seed: 2 ** 32 }, { ...note, v: 'one' }, { ...note, biome: 'x'.repeat(41) }, { ...note, ground: '<b>' }, { ...note, profile: ['uphill'] }];
  check(JSON.stringify(saved) === JSON.stringify(note) && keep({ ...note, biome: 'moon' })?.biome === 'moon' && wrong.every((w) => keep(w) === undefined) && !('trail' in plain), `trail: the note of the recipe ${saved ? `is still there after a save (${Object.values(saved).join(', ')})` : 'is lost at the first save. It has to pass checkLab, buildLab and labDef'}, without what else was in it; ${wrong.filter((w) => keep(w) === undefined).length} of ${wrong.length} damaged ones are dropped`);
}

// A new lab is a bare pad; odd files are refused with a message a person can act on.
{
  const def = newLab('logs', 'Logs', { size: 64, cell: 0.25, surface: SURF.ROCK });
  const { terrain } = await buildLab(def);
  let flat = true; for (const h of terrain.heights) if (h !== 10) { flat = false; break; }
  check(terrain.nv === 257 && flat && terrain.surface(3, 3) === SURF.ROCK && terrain.zones.length === 1 && terrain.placeName(0, 0) === 'Logs' && terrain.fluid(0, 0) === 0, `new lab: a level 64 m rock pad of ${terrain.nv} x ${terrain.nv} points, one start, dry`);
  const a = said(() => checkLab({ hello: 1 })), b = said(() => checkLab({ ...def, size: 100 })), c = said(() => checkLab({ ...def, id: 'Bad Id' })), d = said(() => checkLab({ ...def, version: 9 }));
  const e = await saidAsync(() => buildLab({ ...def, data: 'AAAA' })), f = said(() => labFromText('export default nonsense;'));
  check(/not a Low Range lab file/.test(a) && /Use a pad of 64, 96, 128, 192, 256 m/.test(b) && /lower-case letters/.test(c) && /newer version/.test(d) && /cut short or damaged/.test(e) && /not a Low Range lab file/.test(f),
    `bad labs: "${b.slice(0, 60)}…", "${e.slice(0, 44)}…"`);
  const per = checkLab({ ...def, starts: [{ x: 0, z: 0, expect: true }, { x: 5, z: 0, expect: { stock: false, swb: true, 'Bad Id': true, other: 'yes' } }, { x: 9, z: 0 }] }).starts;
  check(expected(per[0]) === true && expected(per[0], 'swb') === undefined && expected(per[1]) === false && expected(per[1], 'swb') === true && Object.keys(per[1].expect).join() === 'stock,swb' && expected(per[2], 'swb') === undefined,
    'expect: a plain true or false is about the stock truck; a start may also say what to expect of each vehicle by its id');
  const far = checkLab({ ...def, starts: [{ x: 900, z: -900 }] }).starts[0];
  check(Math.abs(far.x) === 32 - EDGE - 2 && far.name === 'Start 1' && far.heading === 0, 'starts: one set outside the pad is brought back inside it');
}

// The block tool: exact height, exact footprint, faces one grid cell wide.
{
  const { terrain: t, base } = await buildLab(newLab('block', 'Block', { size: 64, cell: 0.25 }));
  E.block(t, -2, 0, 2, 0, 3, 10.4);
  const top = [[0, 0], [-2, 1.5], [2, -1.5], [1.75, 0]].every(([x, z]) => Math.abs(t.heightAt(x, z) - 10.4) < 1e-6);
  const out = [[-2.25, 0], [2.25, 0], [0, 1.75], [0, -1.75]].every(([x, z]) => t.heightAt(x, z) === 10);
  t.sample(2.1, 0); const face = Math.atan(Math.hypot(t.gx, t.gz)) * 57.3;
  let n = 0; for (const h of t.heights) if (h !== 10) n++;
  check(top && out && n === 17 * 13 && face > 57, `block: 4 m by 3 m, 40 cm high on the dot, ${n} points raised, faces at ${face.toFixed(0)}°`);
  E.block(t, -2, 6, 2, 10, 1, 9.5);   // a trench across the grid
  check(Math.abs(t.heightAt(0, 8) - 9.5) < 1e-6 && t.heightAt(-1, 9) === 10 && t.heightAt(2.5, 10.5) === 10, 'block: a diagonal trench 50 cm deep, nothing dug beyond its ends');

  // What the editor saves comes back as the same ground, through the file's text.
  E.digMudPit(t, 15, 15, 4, 0.5); E.paint(t, -10, -10, 3, SURF.SAND); E.plantTrees(t, 10, -15, 6, 12, MIXED, (() => { let s = 7; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })()); E.settle(t);
  t.lab.starts.push({ name: 'Over the block', x: 0, z: -12, heading: 0, tip: 'Slowly.', goal: [0, 12, 3], run: { mode: '4L', cap: 5 }, expect: true });
  const def = await labDef(t, base), text = labToText(def), back = labFromText(text), { terrain: t2 } = await buildLab(back);
  const ground = same(t.heights, t2.heights) && same(t.surf, t2.surf) && same(t.fmask, t2.fmask) && t2.mudPits.length === 1 && t2.trees.length === t.trees.length && t.trees.length > 3;
  const z = t2.zones[0];
  check(ground && JSON.stringify(back) === JSON.stringify(def) && t2.zones.length === 1 && z.goal[1] === 12 && z.run.cap === 5 && z.expect === true && t2.fluid(15, 15) === 2,
    `lab file: ${(text.length / 1024).toFixed(1)} KB of text; read back, the ground, mud, trees, start and finish are the same`);
  check((await import(`data:text/javascript,${encodeURIComponent(text)}`)).default.id === 'block', 'lab file: it loads as a module, which is how the page fetches a lab on demand');
}

// Surfaces in files go by id. A file that counts them in another order reads as the same ground, a file from
// before the lists is read in the first order, and a surface this version does not have is refused in words.
{
  const other = surfaceTable().reverse(), fresh = newLab('order', 'Order');
  const rock = checkLab({ ...fresh, surface: other.indexOf('rock'), surfaces: other });
  const { surfaces: _list, ...old } = { ...fresh, surface: 3 };
  check(rock.surface === SURF.ROCK && checkLab(old).surface === SURF.ROCK && fresh.surfaces.join() === surfaceTable().join() && checkLab(rock).surface === SURF.ROCK,
    'surface ids: a lab that lists its surfaces in another order, and one from before the lists, both come out as rock');
  const strange = said(() => checkLab({ ...fresh, surfaces: ['grass', 'lava'] })), outside = said(() => checkLab({ ...fresh, surface: 7 }));
  check(/cannot be opened.*"lava".*Update the simulator/.test(strange) && /from 0 to 6: grass, dirt/.test(outside), `surface ids: "${strange.slice(0, 70)}…"`);

  // The packed record of the ground carries the list too. Swap two ids in it and the ground swaps with them.
  const { terrain: t, base } = await buildLab(newLab('swap', 'Swap', { size: 64, cell: 0.25 }));
  E.paint(t, 5, 5, 3, SURF.SAND); E.ruts(t, [[-8, -20], [-8, 20]], 0.5); E.settle(t);
  const rename = (buf, a, b) => {   // a and b are as long as each other, so the header keeps its length
    const out = buf.slice(0), len = new DataView(out).getUint32(4, true), head = new Uint8Array(out, 8, len);
    head.set(new TextEncoder().encode(new TextDecoder().decode(head).replace(`"${a}"`, '"#"').replace(`"${b}"`, `"${a}"`).replace('"#"', `"${b}"`)));
    return out;
  };
  const buf = E.encode(E.collectEdits(t, base)), t2 = (await buildLab(newLab('swap', 'Swap', { size: 64, cell: 0.25 }))).terrain;
  E.applyEdits(t2, E.decode(rename(buf, 'dirt', 'sand')));
  const inRut = t2.surface(-7.2, 0), worn = t2.rut;
  check(t2.surface(5, 5) === SURF.DIRT && t2.surface(12, 12) === SURF.SAND && inRut === SURF.SAND && worn > 0.3 && E.decode(buf).tiles.length > 0,
    'surface ids: with dirt and sand swapped in a record\'s list, the painted patch reads as dirt and the ground round it as sand, ruts and all');
  const lost = said(() => E.decode(rename(buf, 'sand', 'snow')));
  check(/"snow".*does not have.*Update the simulator/.test(lost), `surface ids: an unknown surface in a record: "${lost.slice(0, 60)}…"`);
}

// Ruts on a lab pad steer the truck, and they and their road are kept with the lab.
{
  const { terrain: t, base } = await buildLab(newLab('track', 'Track')), road = [];
  for (let z = -50; z <= 50; z++) road.push([0, z]);
  /** Set off 3 degrees askew, hands off the wheel: how far from the line the truck is after 10 s. */
  const drift = () => {
    const v = new Vehicle(t); v.reset(0, -44, 3 * Math.PI / 180);
    for (let i = 0; i < 10 / ENV.substep; i++) { if (i % 16 === 0) v.applyDriver(i < 1000 || v.kmh > 25 ? 0 : 0.5, 0, 0, 0, 0.016); v.step(ENV.substep); }
    return [Math.abs(v.chassis.px), v.wheels.every((w) => w.rut > 0.3)];
  };
  const [free] = drift();
  E.ruts(t, road, 0.6); E.addRoad(t, road); E.settle(t);
  const [held, inRuts] = drift();
  check(free > 2 && held < 0.2 && inRuts, `ruts: set off 3° askew with no hand on the wheel, the truck ends ${free.toFixed(1)} m off the line on bare dirt and ${held.toFixed(2)} m off it in 10 cm ruts`);
  const { terrain: t2 } = await buildLab(labFromText(labToText(await labDef(t, base))));
  check(same(t.heights, t2.heights) && same(t.surf, t2.surf) && t2.roads.length === 1 && t2.roads[0].length === road.length && E.nearRoad(t2, 1, 51, 3).end === 1,
    'ruts: the lab file brings back the ruts and the road, ready to be carried on from its end');
}

// Mud in the ruts: laid, varied, drained, kept with the lab, and refused by a simulator that does not know it.
{
  const { terrain: t, base } = await buildLab(newLab('muddy', 'Muddy', { size: 64, cell: 0.25 })), road = [], deep = [], thin = [];
  for (let z = -26; z <= 26; z++) road.push([0, z]);
  E.ruts(t, road, 1); E.addRoad(t, road); E.settle(t);
  const dry = [t.heights.slice(), t.surf.slice(), t.mud.slice()], hash = groundHash(t), plain = await labDef(t, base), hist = new History(t);
  hist.begin('mud'); hist.touch(E.pathRect(t, road));
  const laid = E.layMudAlong(t, road, { depth: 0.15, thin: 0.5 }), again = E.layMudAlong(t, road, { depth: 0.15, thin: 0.5 }, 20) + E.layMud(t, 0, 0, 6, { depth: 0.15, thin: 0.5 });
  E.settle(t, hist.commit().rect);
  let level = true, alike = 0, n = 0;
  for (let z = -20; z <= 20; z += 0.5) {
    const at = [-0.8, 0.8].map((x) => { const f = t.fluid(x, z); if (f !== 2 || !(t.thin >= 0) || t.fluidY > 9.98) level = false; const d = t.fluidY - t.heightAt(x, z); deep.push(d); thin.push(t.thin); return d; });
    n++; if (Math.abs(at[0] - at[1]) < 0.002) alike++;
  }
  const lo = Math.min(...deep), hi = Math.max(...deep), slick = [Math.min(...thin), Math.max(...thin)], cm = (m) => (m * 100).toFixed(0);
  check(laid > 300 && again === 0 && level && t.fluid(0, 0) === 0 && t.fluid(3, 0) === 0 && lo > 0.03 && lo < 0.1 && hi > 0.18 && hi < 0.31 && alike < n / 3,
    `rut mud: ${cm(lo)} to ${cm(hi)} cm deep along one road, other in the left rut than in the right, and none on the crown or beside the road; laying it again changes nothing`);
  check(slick[0] < 0.35 && slick[1] > 0.65, `rut mud: from ${(slick[0] * 100).toFixed(0)} to ${(slick[1] * 100).toFixed(0)} % slippery along the same road`);
  const def = await labDef(t, base), { terrain: t2 } = await buildLab(labFromText(labToText(def)));
  check(plain.version === FILE_VERSION && def.version === 3 && same(t.mud, t2.mud) && same(t.heights, t2.heights) && same(t.fmask, t2.fmask) && groundHash(t2) === groundHash(t) && groundHash(t) !== hash,
    'rut mud: the lab file brings it back, and says version 3; without mud a lab stays at the version it was; the ground has another fingerprint');
  const buf = E.encode(E.collectEdits(t, base));
  check(E.decode(buf).tiles.some((x) => x.m) && /cut short or damaged/.test(said(() => E.decode(buf.slice(0, buf.byteLength - 100)))), 'rut mud: a file cut off in the middle of it is refused');

  // The mud rides on the ground like the ruts, and goes with them, or alone.
  const under = () => { t.fluid(0.8, 3); return t.fluidY - t.heightAt(0.8, 3); }, was = under();
  for (let i = 0; i < 60; i++) E.flatten(t, 0, 3, 5, 0.9, 12, 0.3);
  E.settle(t);
  check(Math.abs(under() - was) < 1e-3 && Math.abs(t.heightAt(0, 3) - 12) < 1e-3, `rut mud: with the road lifted to 12 m the mud is still ${cm(under())} cm deep`);
  hist.undo(); E.settle(t);
  check(dry.every((a, i) => same(a, [t.heights, t.surf, t.mud][i])) && t.fluid(0.8, 3) === 0, 'rut mud: undo gives the dry ruts back exactly');
  hist.redo(); E.settle(t);
  E.drainMud(t, 0, 0, 40); E.settle(t);
  let worst = 0; for (let k = 0; k < t.heights.length; k++) worst = Math.max(worst, Math.abs(t.heights[k] - dry[0][k]));
  check(worst < 1e-5 && same(t.surf, dry[1]) && same(t.mud, dry[2]) && t.fluid(0.8, 3) === 0, 'rut mud: drained, the holes are filled and the ruts are as they were');
  E.layMud(t, 0, 0, 40, { depth: 0.15, thin: 0.5 }); E.paint(t, 0, 0, 40, SURF.ROCK);
  check(same(t.mud, dry[2]) && Math.abs(t.heightAt(0.8, 3) - 10) < 1e-5, 'rut mud: painted over with rock, which does not rut, it is gone with the ruts');
  E.paint(t, 0, 0, 40, SURF.DIRT); E.layMud(t, 0, 0, 40, { depth: 0.15, thin: 0.5 }); E.fillRuts(t, 0, 0, 40);
  worst = 0; for (const h of t.heights) worst = Math.max(worst, Math.abs(h - 10));
  check(worst < 1e-5 && same(t.mud, dry[2]) && t.surf.every((s) => s < 8), 'rut mud: filling the ruts in takes the mud with it and leaves the pad level');

  // What it does to the truck: thin mud lets the wheels spin, stiff mud holds the truck back.
  const drive = async (o) => {
    const { terrain: g } = await buildLab(newLab('go', 'Go'));
    const line = []; for (let z = -50; z <= 50; z++) line.push([0, z]);
    E.ruts(g, line, 1); if (o) E.layMudAlong(g, line, o); E.settle(g);
    const v = new Vehicle(g); v.reset(0, -44, 0); v.drive.transfer = 2; v.drive.lockF = v.drive.lockR = true;
    let spin = 0, c = 0, mud = 0;
    for (let i = 0; i < 9 / ENV.substep; i++) { if (i % 16 === 0) { v.applyDriver(i > 1000 ? 0.6 : 0, 0, 0, 0, 0.016); if (i > 1000) { c++; for (const w of v.wheels) { spin += Math.abs(w.omega * 0.4 - w.vLong) / 4; mud = Math.max(mud, w.mud); } } } v.step(ENV.substep); }
    return { far: v.chassis.pz + 44, spin: spin / c, mud };
  };
  const none = await drive(null), slip = await drive({ depth: 0.1, thin: 1 }), stiff = await drive({ depth: 0.1, thin: 0 });
  check(none.mud === 0 && slip.mud > 0.1 && slip.spin > 1.7 * stiff.spin && stiff.spin > none.spin && stiff.far < none.far * 0.9 && slip.far < none.far * 0.95,
    `rut mud: in 8 s the truck gets ${none.far.toFixed(0)} m in dry ruts, ${slip.far.toFixed(0)} m in slippery mud with its wheels spinning at ${slip.spin.toFixed(1)} m/s, ${stiff.far.toFixed(0)} m in sticky mud at ${stiff.spin.toFixed(1)} m/s`);
}

// A timed run: waits at the start, counts while driving, ends at the finish or on the roof.
{
  const v = { chassis: { px: 0, pz: 0 }, speed: 0, roll: 0, pitch: 0, upsideDown: false }, run = new Run({ name: 'Test', x: 0, z: 0, goal: [0, 10, 2] });
  const waits = run.update(v, 1) === null && run.time === 0 && run.label === 'Test';
  v.chassis.pz = 5; v.speed = 2; v.roll = 0.2;
  const counts = run.update(v, 0.5) === null && run.time === 0.5 && run.label === 'Test · 0.5 s';
  v.chassis.pz = 8.5;
  const ends = run.update(v, 0.5) === 'cleared' && run.update(v, 0.5) === null && /cleared in 1\.0 s\. Most roll 11°/.test(run.summary('cleared'));
  const r2 = new Run({ name: 'Roll', x: 0, z: 0, goal: [0, 50, 2] }); v.upsideDown = true; r2.update(v, 1); r2.update(v, 1);
  check(waits && counts && ends && r2.update(v, 0.5) === 'failed' && /Press R to recover/.test(r2.summary('failed')), 'timed run: waits at the start, counts while driving, ends at the finish, fails on the roof');
}

// What a start may say of its lane: `side`, how far the truck may stray, and `follow`, that the way is a road. A file without them means what it always did.
{
  const lane = (o) => ({ name: 'Lane', x: 0, z: -20, heading: 0, tip: '', goal: [0, 20, 3], ...o }), bare = newLab('sides', 'Sides', { size: 64, cell: 0.5 });
  const def = checkLab({ ...bare, starts: [lane({ side: 1.25, follow: true }), lane({ side: 0.2 }), lane({ side: 99, follow: 'yes' }), lane({ side: '2', follow: 1 }), lane({ side: NaN, follow: false }), lane({})] });
  const back = labFromText(labToText(def)), { zones } = (await buildLab(back)).terrain, told = (list) => list.map((s) => `${s.side ?? '-'}${s.follow ? ' road' : ''}`).join(', ');
  check(told(back.starts) === '1.25 road, 1, 10, -, -, -' && JSON.stringify(back) === JSON.stringify(def) && told(zones) === told(back.starts) && JSON.stringify(back.starts[5]) === JSON.stringify(lane({})),
    `starts: a lane's width comes back from a lab file, brought into 1 to 10 m, and so does the mark that it follows a road; what is no number or no true is left out, and a start without either has neither (${told(back.starts)})`);
}

// The lanes as data (src/lanes.js). The way of a start that follows a road is that road from the start to the finish, whichever way it was drawn, wherever it begins and ends, and whatever else runs into it.
{
  const { terrain: t } = await serpentine(), road = t.roads[0], a = road.findIndex(([x, z]) => x === START.x && z === START.z), b = road.findLastIndex(([x, z]) => x === START.goal[0] && z === START.goal[1]), part = road.slice(a, b + 1), far = lengthOf(part);
  /** The lane on the same ground with other roads or another start. */
  const laneOn = (roads, start = {}) => { const g = Object.create(t); g.roads = roads; g.zones = labZones({ ...t.lab, starts: [{ ...START, ...start }] }); return lanesOf(g)[0]; };
  const same = (l, line = part) => l.path.length === line.length && l.path.every((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]) < 0.011), straight = (l) => l.path.length === 2 && l.far.join() === `0,${l.length}`;
  const [lane, ...more] = lanesOf(t);
  check(!more.length && a > 0 && b < road.length - 1 && same(lane) && Math.abs(lane.length - far) < 1e-6 && lane.length > 700 && lane.far.length === lane.path.length && lane.far.every((f, i) => Math.abs(f - lengthOf(lane.path.slice(0, i + 1))) < 1e-6) && lane.index === 0 && lane.name === START.name && lane.reach === 3 && lane.side === 3,
    `lanes: a start that follows a serpentine has the road for its way, ${lane.path.length} points and ${lane.length.toFixed(1)} m of the ${lengthOf(road).toFixed(0)} m there are (the road from the start to the finish is ${far.toFixed(1)} m); it is ${lane.side} m wide to either side`);
  const back = [...part].reverse(), ways = {
    'a road drawn from the finish to the start': same(laneOn([[...road].reverse()])),
    'the fork laid before the road': same(laneOn([FORK, road])), 'a fork from the start itself': same(laneOn([road, [...part.slice(0, 3), [-40, 0], ...part.slice(-3)]])),
    'a road that begins at the start and ends at the finish': same(laneOn([part])), 'the drive the other way': same(laneOn([road], { x: 50, z: -45, goal: [-50, -50, 3] }), back),
  }, wrong = Object.keys(ways).filter((w) => !ways[w]);
  check(!wrong.length, wrong.length ? `lanes: the way is another one with ${wrong.join(', and with ')}. See roadOf in src/lanes.js` : `lanes: the way is the same with ${Object.keys(ways).join(', with ')}`);
  // Beside the road; a road that comes by the finish on an earlier leg already, though not as near as later: there the run is over, so there the way ends; and a ring, wherever it was begun.
  const beside = laneOn([road], { x: -53, z: -52 }), early = laneOn([road], { goal: [2, 0, 9] }), ring = (first) => Array.from({ length: 101 }, (_, i) => { const a = first + i * Math.PI / 50; return [40 * Math.sin(a), -40 * Math.cos(a)]; });
  const round = [0, 1, 3, 5].flatMap((first) => [Math.PI / 2, -Math.PI / 2].map((heading) => laneOn([ring(first)], { x: 0, z: -40, heading, goal: [40, 0, 2] }).length)), quarter = 20 * Math.PI, lap = laneOn([ring(2)], { x: 5, z: -40, heading: Math.PI / 2, goal: [0, -40, 3] }).length;
  check(beside.path.length > 740 && Math.abs(beside.length - far - 3) < 1.5 && Math.abs(early.length - 316) < 3 && round.every((l, i) => Math.abs(l - (i % 2 ? 3 : 1) * quarter) < 1) && Math.abs(lap - 4 * quarter + 5) < 1,
    `lanes: a start 3 m beside the road joins it (${beside.length.toFixed(1)} m); on a road that comes by the finish on two legs the way ends at the first (${early.length.toFixed(0)} m); and on a ring, wherever it was begun, it is the way the start faces: ${round.slice(0, 2).map((l) => l.toFixed(0)).join(' or ')} m to a finish a quarter round, ${lap.toFixed(0)} m to one just behind the start`);
  // Where it is not plain which stretch of the road a start stands on, it is the one that is driven the way it faces: halfway between two legs, 4 m from each, and where a road crosses itself.
  const eight = Array.from({ length: 201 }, (_, i) => { const w = i * Math.PI / 100 + 0.7; return [40 * Math.sin(w), 30 * Math.sin(2 * w)]; }), on = [laneOn([road], { x: 0, z: 0 }), laneOn([road], { x: 0, z: 0, heading: Math.PI }), ...[1, -1].map((s) => laneOn([eight], { x: 0, z: 0, heading: Math.atan2(40 * s, 60), goal: [40, 0, 3] }))].map((l) => l.length);
  check([443, 310, 77, 231].every((l, i) => Math.abs(on[i] - l) < 2), `lanes: a start halfway between two legs is on the one that is driven the way it faces (${on.slice(0, 2).map((l) => l.toFixed(0)).join(' or ')} m to go), and so is one where a road crosses itself (${on.slice(2).map((l) => l.toFixed(0)).join(' or ')} m)`);
  // How wide such a lane is when its start does not say: what laneSide finds along the road.
  const guess = [laneOn([road], { side: null }), laneOn([], { side: null, heading: Math.atan2(100, 5) }), laneOn([], { side: null })].map((l) => l.side);
  check(guess[0] === 1.25 && guess.slice(1).join() === '3,6', `lanes: where the start does not say how wide its lane is, the ground beside the road does as it does beside a straight one (${guess[0]} m, for beside the ruts all is level; ${guess[1]} m on the bare line, and ${guess[2]} m where the start looks elsewhere)`);
  const none = [laneOn([]), laneOn([FORK]), laneOn([road.slice(0, 300)]), laneOn([road.map(([x, z]) => [x + 15, z + 25])]), laneOn([road], { follow: false })], direct = Math.hypot(100, 5);
  check(none.every((l) => straight(l) && l.length === direct && l.path[0].join() === '-50,-50' && l.path[1].join() === '50,-45' && l.side >= 1), `lanes: without a road that leads from the start to the finish, one that says "follow" gets the straight line, as one that does not say it (${none.map((l) => l.length.toFixed(0)).join(', ')} m)`);

  // A road in pieces, as the editor leaves it: with a mud pit dug on it, in a leg and in a hairpin; laid from both ends, by two strokes that meet; with ruts filled in here and there; a ring with a pit on it. The way goes on over the gap.
  const pit = (P, x, z, r) => { const g = Object.create(t); g.heights = t.heights.slice(); g.surf = t.surf.slice(); g.mud = t.mud.slice(); g.mudPits = []; g.roads = [P]; E.ruts(g, P, 0.4); E.digMudPit(g, x, z, r, 0.5); E.pruneRoads(g, E.brushRect(g, x, z, r * 1.5)); return g.roads; };
  const circle = ring(2), pieces = {
    'a mud pit of 4 m on a leg': [pit(road, -30, 0, 4), 2], 'one in a hairpin': [pit(road, -40, 60, 3), 2], 'two strokes that meet, laid towards each other': [[road.slice(0, 400), road.slice(399).reverse()], 2],
    'three pieces, in any order': [[road.slice(500), FORK, road.slice(0, 200).reverse(), road.slice(206, 490)], 4],
  }, cut = Object.entries(pieces).filter(([, [roads, n]]) => { const l = laneOn(roads); return roads.length !== n || !l.road || l.path.length < 700 || Math.abs(l.length - far) > 3; }).map(([w]) => w);
  const open = pit(circle, 0, 40, 3), whole = laneOn([circle], { x: 40, z: 0, heading: 0, goal: [-40, 0, 2] }), over = laneOn(open, { x: 40, z: 0, heading: 0, goal: [-40, 0, 2] }); if (!over.road || Math.abs(over.length - whole.length) > 3) cut.push('a ring with a mud pit on it');
  check(!cut.length, cut.length ? `lanes: the way does not go on where the road is in pieces: ${cut.join('; ')}. See joined in src/lanes.js` : `lanes: where a road is in pieces the way goes on from one to the next: ${Object.keys(pieces).join('; ')}; a ring with a mud pit on it`);
  // It goes on only where the ends point at each other, over a pit's width at most. Where none leads to the finish that is said, and a road that gets there alone is enough.
  const apart = [[road.slice(0, 160), road.slice(200)], [road.slice(0, 113), road.slice(143)], [road.slice(0, 300)], []].map((roads) => laneOn(roads)), ground = (roads, start) => { const g = Object.create(t); g.roads = roads; g.zones = labZones({ ...t.lab, starts: [{ ...START, ...start }] }); return roadless(g, lanesOf(g)).map((l) => l.name).join(); };
  check(apart.every((l) => straight(l) && !l.road) && ground([road.slice(0, 160), road.slice(200)]) === START.name && ground([], {}) === START.name && ground([road], {}) === '' && ground([], { follow: false }) === '' && lane.road && ground([[[-50, -50], [50, -45]]]) === '',
    `lanes: over a gap of 40 m, or round a whole hairpin that is gone, whose two ends lie 20 m apart and look the same way, the way does not go on; a start that follows a road and has none to its finish is named (roadless), and no other`);
  // A file somebody made by hand may have points off the pad, so far that the numbers run out. Such a road comes in without them, in whatever way the file comes; points on the edge itself stay.
  const odd = [1.5e16, 1e200, 96.01, -1e12].map(async (x) => { const { terrain: g, base } = await buildLab(newLab('far', 'Far', { size: 192, cell: 0.5 })); g.roads = [[[0, -20], [0, -10], [x, 0], [0, 10], [0, 20]], [[x, 0], [x, 9]], [[-96, 96], [96, 96]]]; g.lab.starts = [{ ...START, x: 0, z: -20, goal: [0, 20, 3] }]; const back = (await buildLab(checkLab(await labDef(g, base)))).terrain; return { roads: back.roads, length: lanesOf(back)[0].length }; });
  const cutOff = await Promise.all(odd); check(cutOff.every((o) => o.roads.length === 3 && o.roads.flat().every((p) => Math.max(...p.map(Math.abs)) <= 96) && o.roads[2].length === 2 && Math.abs(o.length - 40) < 1e-9), `roads: a lab file with road points off its pad is read without them, and the lane is ${cutOff.map((o) => o.length.toFixed(0)).join(', ')} m long. See applyEdits in src/terrainEdit.js`);

  // Where a truck is on it. Somebody goes the whole way on the line and 2.9 m to either side of it, 10 cm at a time.
  const go = (o) => { const at = []; for (let z = -50; z < 50; z += 0.1) at.push([-50 + o, z]); for (let k = 0; k < 6; k++) { const up = k % 2 ? -1 : 1, x = -50 + 20 * k, r = 10 - up * o, bend = k === 2 ? 6 : k === 3 ? -6 : 0;
    if (k) for (let z = -50; z < (k === 5 ? 45 : 50); z += 0.1) at.push([x + up * o + (Math.abs(z) < 30 ? bend * Math.cos(Math.PI * z / 60) ** 2 : 0), up * z]);
    if (k < 5) for (let j = 0; j < 314; j++) at.push([x + 10 - r * Math.cos(j / 100), up * (50 + r * Math.sin(j / 100))]); } return at; };
  const out = new Float64Array(2), went = [0, 2.9, -2.9].map((o) => { let from = 0, back = 0, off = 0, skip = 0; for (const [x, z] of go(o)) { where(lane, x, z, from, out); back = Math.max(back, from - out[0]); skip = Math.max(skip, out[0] - from); from = out[0]; off = Math.max(off, out[1]); } return { end: from, back, off, skip }; });
  check(went.every((w, i) => Math.abs(w.end - lane.length) < 0.2 && w.back < 1e-9 && w.off < (i ? 2.95 : 0.05) && w.off > (i ? 2.85 : -1) && w.skip < 1.2),
    `where: somebody who goes the whole way, on the line and 2.9 m to either side of it, gets from 0 to ${went.map((w) => w.end.toFixed(1)).join(', ')} m of ${lane.length.toFixed(1)} without a step back at a hairpin (${went.map((w) => w.back.toFixed(3)).join(', ')} m), and is ${went.map((w) => w.off.toFixed(2)).join(', ')} m off at most`);
  // The same all the way back, as a truck that reverses.
  const again = go(0).reverse(); let rear = lane.length, astray = 0; for (const [x, z] of again) { where(lane, x, z, rear, out); rear = out[0]; astray = Math.max(astray, out[1]); }
  check(Math.abs(rear) < 0.2 && astray < 0.05, `where: somebody who goes the whole way backwards gets from the finish to ${rear.toFixed(1)} m, and is ${astray.toFixed(2)} m off at most. It has to look behind where he was as well as ahead`);
  // Behind its start and past its finish the way goes straight on, but not for a look at the whole of it: here the way crosses the line behind its own start, and the one past its finish.
  const knot = laneOn([[[0, 0], [0, 40], [60, 40], [60, -12], [-60, -12], [-60, 20], [-20, 20]]], { x: 0, z: 0, goal: [-20, 20, 2] }), whole1 = [[0, -12], [0, 20], [0, -30]].map(([x, z]) => { where(knot, x, z, 0, out, Infinity); return [...out].map((v) => v.toFixed(0)).join(' '); });
  where(knot, 0, -5, 0, out); check(whole1.join() === '212 0,20 0,212 18' && out[0] === -5 && out[1] === 0, `where: looked for on the whole way, a truck is found on the way itself and not on the lines beyond its ends (${whole1.join('; ')}); near the start it is behind it (${out[0]} m)`);
  // Halfway along the third leg the fourth is 8 m away: whoever goes over to it is further and further off, and does not find himself on the fourth.
  const half = 2 * (100 + 10 * Math.PI) + 50, across = []; for (let d = 0, from = half; d <= 8; d += 0.05) { where(lane, -4 + d, 0, from, out); from = out[0]; across.push(out[0], out[1]); }
  check(across.every((x, i) => (i % 2 ? Math.abs(x - (i >> 1) * 0.05) < 0.02 : Math.abs(x - half) < 2)), `where: from the third leg across to the fourth, 8 m away, it is still the third that counts, and the truck ${across.at(-1).toFixed(1)} m off it`);
  // A lane wider than a hairpin is tight: whoever cuts it off, from one leg straight across to the other, has not left it, and is on the other from there on.
  const tight = { lane: null, off: 0 }, U = [...Array.from({ length: 31 }, (_, i) => [-4, i]), ...Array.from({ length: 11 }, (_, i) => [-4 * Math.cos(Math.PI * (i + 1) / 12), 30 + 4 * Math.sin(Math.PI * (i + 1) / 12)]), ...Array.from({ length: 31 }, (_, i) => [4, 30 - i])];
  tight.lane = laneOn([U], { x: -4, z: 0, goal: [4, 0, 2], side: 5 }); for (let d = 0, from = 0; d < 62; d += 0.05) { const [x, z] = d < 27 ? [-4, d] : d < 35 ? [-31 + d, 27] : [4, 62 - d]; where(tight.lane, x, z, from, out); from = out[0]; tight.off = Math.max(tight.off, out[1]); }
  check(tight.lane.length > 70 && tight.off < 4.1 && Math.abs(out[0] - tight.lane.length) < 0.2, `where: in a lane 5 m wide to either side a truck may cut off a hairpin of 4 m: it is ${tight.off.toFixed(1)} m off at most, and at ${out[0].toFixed(0)} m of ${tight.lane.length.toFixed(0)} when it comes to the finish`);
  // On a straight lane it is the line through the start and the finish that counts, also behind the one and past the other.
  const line = laneOn([], { heading: 0.4 }), ux = 100 / direct, uz = 5 / direct, spots = [[-60, -48], [-50, -50], [-20, 7], [31, -47], [70, -20]].map(([x, z]) => { where(line, x, z, 0, out); return Math.abs(out[0] - ((x + 50) * ux + (z + 50) * uz)) + Math.abs(out[1] - Math.abs((x + 50) * uz - (z + 50) * ux)); });
  const at = new Float64Array(4); let missed = 0; for (let s = -5; s < lane.length + 5; s += 0.7) { spot(lane, s, at); where(lane, at[0], at[1], s, out); missed = Math.max(missed, Math.abs(out[0] - s), out[1], Math.abs(Math.hypot(at[2], at[3]) - 1)); }
  check(Math.max(...spots) < 1e-9 && missed < 1e-6, `where: a straight lane goes on past both ends, as a line does; and spot gives the place that where finds again (${missed.toExponential(0)} m apart at most)`);

  // It is asked a thousand times a second for every truck. The path is put behind something that counts what is read of it.
  let read = 0; const counted = (list) => new Proxy(list, { get(l, k) { if (typeof k === 'string' && /^\d+$/.test(k)) read++; return l[k]; } }), watched = { ...lane, path: counted(lane.path), far: counted(lane.far) }; let most = 0;
  for (let s = 0; s < lane.length; s += 5) { spot(lane, s, at); read = 0; where(watched, at[0] + 1, at[1], s, out); most = Math.max(most, read); }
  const bytes = () => v8.getHeapStatistics().total_allocated_bytes, ask = (n) => { let from = 0; for (let i = 0; i < n; i++) { where(lane, -50 + (i % 7) * 0.1, -50 + i * 1e-4, from, out); from = out[0]; } }; let each = Infinity;
  for (let k = 0; k < 10; k++) { const before = bytes(); ask(50000); each = Math.min(each, (bytes() - before) / 50000); }   // the best of ten: the first are not compiled yet
  check(most < 150 && !(each >= 60), `where: it reads ${most} numbers at most of the ${2 * lane.path.length} that say where the way is, and makes no objects (${each.toFixed(0)} bytes a time, which are numbers the engine boxes)`);
}

// The poles at the starts and the finishes (buildMarkers). A finish stands across the way that leads to it, and when the road to it is changed, across the new one. The editor cannot be run under Node, so that it asks for that is read.
{
  const { terrain: t } = await serpentine(), stood = new Set(), marks = buildMarkers({ add: (m) => stood.add(m), remove: (m) => stood.delete(m) }, t), [gx, gz, reach] = START.goal;
  /** The line the two poles of the finish stand on, against the way that comes to it: 0 when that is square to it. */
  const skew = ([ux, uz]) => { const near = [...stood].map((m) => m.position).filter((p) => Math.abs(Math.hypot(p.x - gx, p.z - gz) - reach - 0.8) < 1e-6); return near.length === 2 ? Math.abs((near[0].x - near[1].x) * ux + (near[0].z - near[1].z) * uz) / (2 * reach + 1.6) : NaN; };
  const n = stood.size, road = skew([0, 1]), gone = t.roads; t.roads = []; const lanes = marks.rebuild(), direct = skew([100 / Math.hypot(100, 5), 5 / Math.hypot(100, 5)]); t.roads = gone; marks.rebuild(); const again = skew([0, 1]);
  check(n === 3 && stood.size === 3 && road < 0.02 && direct < 0.02 && again < 0.02 && lanes.length === 1 && !lanes[0].road, `poles: the two of a finish stand across the road that leads to it, across the straight line once that road is gone, and across the road again when it is back (${[road, direct, again].map((s) => s.toFixed(3)).join(', ')}: 0 is square to the way)`);
  const editor = await fs.readFile(path.join(ROOT, 'src/editor/editor.js'), 'utf8'), body = (name) => new RegExp(`\\n  ${name}\\([^\\n]*\\) \\{\\n([\\s\\S]*?)\\n  \\}\\n`).exec(editor)?.[1] || '', silent = ['enter', '_finish', '_starts'].filter((f) => !body(f).includes('this._marks()'));
  check(!silent.length && /roadless\(this\.terrain, this\.markers\.rebuild\(\)\)[\s\S]*hud\.toast\(/.test(body('_marks')), silent.length ? `editor: read as text, ${silent.join(', ')} in src/editor/editor.js no longer calls _marks, so the poles stay where they were, and nobody is told that a start has lost its road` : 'editor: read as text, after a stroke, an undo, a change to a start and when it is opened it stands the poles afresh, and tells the maker of a start that follows a road and has none to its finish');
}

// A track somebody made by hand to cost as much as it can: ten starts that all follow one road, of as many points as a shared track may have. What comes of it goes to another thread on the game server.
{
  const { terrain: t } = await buildLab(newLab('heavy', 'Heavy', { size: 256, cell: 0.25 })), n = LIMITS.roadPoints, starts = Array.from({ length: 10 }, (_, i) => ({ ...START, name: `Start ${i}`, x: -100 + i, z: -100, goal: [100, 100 - i, 3] }));
  t.zones = labZones({ ...t.lab, starts });
  const kinds = {
    'close together': Array.from({ length: n }, (_, i) => [-100 + 200 * i / (n - 1) + 3 * Math.sin(i / 90), -100 + 200 * i / (n - 1)]), 'from side to side': Array.from({ length: n }, (_, i) => [i % 2 ? 120 : -120, -100 + 200 * i / (n - 1)]).concat([[100, 100]]),
    'in one spot': Array.from({ length: n }, () => [-100, -100]), 'far beyond numbers': [[-100, -100], [1e300, -1e300], [-1e300, 5], [1e-300, 1e200], [100, 100]],
  }, told = [], bad = [];
  for (const [what, P] of Object.entries(kinds)) {
    t.roads = [P]; const t0 = performance.now(), lanes = lanesOf(t), ms = performance.now() - t0, points = lanes.reduce((sum, l) => sum + l.path.length, 0), whole = structuredClone(lanes);
    told.push(`${what}: ${points} points in ${ms.toFixed(0)} ms`);
    if (lanes.length !== 10 || points > 10 * 2002 || JSON.stringify(whole) !== JSON.stringify(lanes) || !lanes.every((l) => l.path.flat().concat(l.far, l.length, l.side).every(Number.isFinite) && l.side >= 1 && l.side <= 10 && l.far.at(-1) === l.length) || ms > 1500) bad.push(what);
  }
  check(!bad.length, `lanes: ten starts that follow a road of ${n} points come to plain data of a limited size, and in time (${told.join('; ')})${bad.length ? `. Not so for a road with its points ${bad.join(' and ')}` : ''}`);
}

// The labs folder: files written whole, the list rebuilt in order, a broken file left out with the reason.
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'low-range-labs-'));
try {
  await writeLab(tmp, { ...newLab('second', 'Second'), order: 2 });
  await writeLab(tmp, { ...newLab('first', 'First'), order: 1 });
  await writeLab(tmp, newLab('alpha', 'Alpha'));
  await fs.writeFile(path.join(tmp, 'labs', 'broken.js'), 'export default { "format": "low-range-lab", "version": 1, "id": "other" };\n');
  const { labs, skipped } = await rebuildIndex(tmp);
  const listed = (await import(`${path.join(tmp, 'labs', 'index.js')}?${Date.now()}`)).default;
  check(labs.map((l) => l.id).join() === 'first,second,alpha' && listed.length === 3 && skipped.length === 1 && skipped[0].file === 'labs/broken.js' && (await readLab(tmp, 'first')).name === 'First',
    `labs folder: listed ${labs.map((l) => l.id).join(', ')}; left out ${skipped[0]?.file}`);
  await fs.rm(path.join(tmp, 'labs', 'broken.js'));

  // The dev server: serves the project, saves labs, and refuses what it should.
  await fs.writeFile(path.join(tmp, 'index.html'), '<!doctype html><title>t</title>');
  await fs.writeFile(path.join(tmp, '.secret'), 'no');
  const server = createServer({ root: tmp });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port, at = `http://127.0.0.1:${port}`;
  const ask = (method, url, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers }, (res) => { let s = ''; res.on('data', (c) => { s += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(s); } catch { /* not JSON */ } resolve({ code: res.statusCode, text: s, json: j, type: res.headers['content-type'] }); }); });
    req.on('error', reject); if (body) req.write(body); req.end();
  });
  const put = (id, def, headers = {}) => ask('PUT', `/api/labs/${id}`, { headers: { 'Content-Type': 'application/json', Origin: at, ...headers }, body: JSON.stringify(def) });
  try {
    const page = await ask('GET', '/'), mod = await ask('GET', '/labs/first.js'), list = await ask('GET', '/api/labs');
    check(page.code === 200 && /html/.test(page.type) && mod.code === 200 && /javascript/.test(mod.type) && list.json.writable === true && list.json.labs.length === 3, 'server: serves the page and the lab modules, and lists the labs');
    const fresh = newLab('made-here', 'Made here', { size: 96, cell: 0.5 }), saved = await put('made-here', fresh);
    const onDisk = await readLab(tmp, 'made-here');
    check(saved.code === 200 && saved.json.ok && saved.json.labs.some((l) => l.id === 'made-here') && onDisk.size === 96, `server: a saved lab lands in ${saved.json.file} and in the list`);
    const foreign = await put('x1', newLab('x1', 'X'), { Origin: 'http://evil.example' }), otherPort = await put('x6', newLab('x6', 'X'), { Origin: `http://127.0.0.1:${port + 1}` }), nullOrigin = await put('x7', newLab('x7', 'X'), { Origin: 'null' }), wrongId = await put('x2', newLab('x3', 'X')), bad = await put('x4', { ...newLab('x4', 'X'), size: 70 });
    const noJson = await ask('PUT', '/api/labs/x5', { headers: { 'Content-Type': 'text/plain' }, body: '{}' }), upper = await ask('PUT', '/api/labs/..%2Fescape', { headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const wrote = (await fs.readdir(path.join(tmp, 'labs'))).filter((f) => /^x\d|escape/.test(f)).length + (await fs.readdir(tmp)).filter((f) => /escape/.test(f)).length;
    check(foreign.code === 403 && otherPort.code === 403 && nullOrigin.code === 403 && wrongId.code === 400 && bad.code === 400 && /Use a pad of/.test(bad.json.error) && noJson.code === 415 && upper.code === 404 && wrote === 0,
      `server: refuses another site, another local port, an Origin of "null", a wrong address, a bad lab ("${bad.json.error.slice(0, 40)}…") and writes nothing`);
    const dot = await ask('GET', '/.secret'), up = await ask('GET', '/..%2F..%2Fetc%2Fpasswd'), host = await ask('GET', '/', { headers: { Host: 'evil.example' } }), post = await ask('POST', '/index.html');
    check(dot.code === 404 && up.code === 404 && host.code === 403 && post.code === 405, 'server: no hidden files, nothing outside the project, no other host name, no other methods');
  } finally { await new Promise((r) => server.close(r)); }
} finally { await fs.rm(tmp, { recursive: true, force: true }); }

// Every lab in labs/ loads, and its starts stand on its pad.
const { labs, skipped } = await rebuildIndex(ROOT);
check(skipped.length === 0, skipped.length ? `labs/: ${skipped.map((s) => `${s.file}: ${s.why}`).join('; ')}` : `labs/: all ${labs.length} lab files are sound`);
for (const entry of labs) {
  const def = await readLab(ROOT, entry.id), { terrain: t } = await buildLab(def);
  const lim = t.half - EDGE, onPad = t.zones.every((z) => Math.abs(z.x) < lim && Math.abs(z.z) < lim && (!z.goal || (Math.abs(z.goal[0]) < lim && Math.abs(z.goal[1]) < lim)));
  const level = t.zones.every((z) => { t.sample(z.x, z.z); return Math.hypot(t.gx, t.gz) < 0.2 && t.h > t.waterY + 0.3; });
  check(onPad && level, `${def.name}: ${def.size} m pad, ${t.zones.length} start${t.zones.length === 1 ? '' : 's'} on level dry ground inside it`);
}
