// Checks the lab tracks: the file format, the block tool, ruts on a pad and the mud in them, puddles and pools, timed runs and the lanes they are
// driven on, the tools that keep labs/ in order, the dev server that saves labs, and that every lab in labs/ loads. Driving them is in baseline.test.mjs.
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
import { MIXED, PROP } from '../src/props.js';
import { Terrain } from '../src/terrain.js';
import { POOLS, AREA } from '../src/pools.js';
import { underWheel, Hud } from '../src/hud.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { World } from '../src/world.js';
import { Effects } from '../src/render/effects.js';
import * as E from '../src/terrainEdit.js';
import * as W from '../src/poolEdit.js';
import { EDGE, SIZES, CELLS, cellsFor, expected, checkLab, buildLab, labDef, labZones, newLab, labToText, labFromText, slug, pack, Run } from '../src/lab.js';
import { lanesOf, roadless, lapless, marksOf, where, spot } from '../src/lanes.js';
import { buildMarkers } from '../src/render/world.js';
import { ROOT, readLab, writeLab, rebuildIndex } from '../tools/labs.mjs';
import { driveStart } from '../tools/bench.mjs';
import { createServer } from '../tools/serve.mjs';
import { LIMITS, checkTrack } from '../server/check.mjs';
import { kindOf } from '../src/trail.js';
import { BUILT_IN } from '../src/tuning.js';
import { serpentine, lengthOf, ROAD, FORK, START } from './serpentine.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const said = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
const saidAsync = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// Names and ids.
check(slug('Logs, 30 cm') === 'logs-30-cm' && slug('  Żółw & co.  ') === 'zolw-co' && slug('!!!') === 'lab' && slug('x'.repeat(80)).length === 40, `slug: "Logs, 30 cm" -> ${slug('Logs, 30 cm')}`);

// What game mods keep in a lab file: plain data under the id of each, of a limited size. It outlives a save in the editor.
{
  const plain = newLab('kept', 'Kept'), mods = { tours: { stops: [[1, 2], [3, 4]], note: 'x' } }, { terrain, base } = await buildLab(checkLab({ ...plain, mods: { ...mods, 'Not An Id': { a: 1 }, horn: 7 } })), saved = labFromText(labToText(await labDef(terrain, base))).mods;
  const no = (m) => { try { checkLab({ ...plain, mods: m }); return ''; } catch (e) { return e.message; } }, long = no({ tours: { text: 'x'.repeat(4000) } }), many = no(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`m${i}`, {}]))), odd = [null, 5, [], {}, { horn: 'x' }].every((m) => !('mods' in checkLab({ ...plain, mods: m })));
  check(JSON.stringify(saved) === JSON.stringify(mods) && JSON.stringify(terrain.lab.mods) === JSON.stringify(mods) && odd && !('mods' in plain) && /may keep 4000\. Take some out/.test(long) && /9 game mods.*8 may/.test(many), 'mods: what a mod keeps in a lab file is still there after a save, what is none is dropped, and too much is refused with what to do');
}

// A trail map's file carries the recipe it was grown from as a note (src/trail.js). The note outlives a save, it is no more than those five entries, and the kind of track and the level of obstacles where there is one, and one that makes no sense is dropped.
{
  const note = { v: 1, seed: 2847561239, biome: 'pine-forest', ground: 'hardpack', profile: 'uphill' }, plain = newLab('noted', 'Noted'), keep = (trail) => checkLab({ ...plain, trail }).trail, { terrain, base } = await buildLab(checkLab({ ...plain, trail: { ...note, more: 'x'.repeat(1e5) } }));
  const saved = labFromText(labToText(await labDef(terrain, base))).trail, wrong = [null, 'uphill', [], {}, { ...note, seed: -1 }, { ...note, seed: 0.5 }, { ...note, seed: 2 ** 32 }, { ...note, v: 'one' }, { ...note, biome: 'x'.repeat(41) }, { ...note, ground: '<b>' }, { ...note, profile: ['uphill'] }, { ...note, kind: 3 }, { ...note, kind: '<b>' }, { ...note, obstacles: 3 }, { ...note, obstacles: '<b>' }];
  check(JSON.stringify(saved) === JSON.stringify(note) && keep({ ...note, biome: 'moon' })?.biome === 'moon' && keep({ ...note, kind: 'circuit' })?.kind === 'circuit' && JSON.stringify(keep({ ...note, obstacles: 'many' })) === JSON.stringify({ ...note, obstacles: 'many' }) && wrong.every((w) => keep(w) === undefined) && !('trail' in plain), `trail: the note of the recipe ${saved ? `is still there after a save (${Object.values(saved).join(', ')})` : 'is lost at the first save. It has to pass checkLab, buildLab and labDef'}, without what else was in it; ${wrong.filter((w) => keep(w) === undefined).length} of ${wrong.length} damaged ones are dropped`);
}

// A new lab is a bare pad; odd files are refused with a message a person can act on.
{
  const def = newLab('logs', 'Logs', { size: 64, cell: 0.25, surface: SURF.ROCK });
  const { terrain } = await buildLab(def);
  let flat = true; for (const h of terrain.heights) if (h !== 10) { flat = false; break; }
  check(terrain.nv === 257 && flat && terrain.surface(3, 3) === SURF.ROCK && terrain.zones.length === 1 && terrain.placeName(0, 0) === 'Logs' && terrain.fluid(0, 0) === 0, `new lab: a level 64 m rock pad of ${terrain.nv} x ${terrain.nv} points, one start, dry`);
  const a = said(() => checkLab({ hello: 1 })), b = said(() => checkLab({ ...def, size: 100 })), c = said(() => checkLab({ ...def, id: 'Bad Id' })), d = said(() => checkLab({ ...def, version: 9 }));
  const e = await saidAsync(() => buildLab({ ...def, data: 'AAAA' })), f = said(() => labFromText('export default nonsense;'));
  check(/not a Low Range lab file/.test(a) && /Use a pad of 64, 96, 128, 192, 256, 384, 512 m/.test(b) && /lower-case letters/.test(c) && /newer version/.test(d) && /cut short or damaged/.test(e) && /not a Low Range lab file/.test(f),
    `bad labs: "${b.slice(0, 60)}…", "${e.slice(0, 44)}…"`);
  const wide = SIZES.map((size) => CELLS.map((cell) => said(() => checkLab({ ...def, size, cell })))), big = await buildLab(newLab('big', 'Big', { size: 512, cell: 0.5 })), fine = await buildLab(newLab('fine', 'Fine', { size: 256, cell: 0.25 }));
  check(SIZES.at(-1) === 512 && wide.every((w, i) => w.every((text, k) => (cellsFor(SIZES[i]).includes(CELLS[k]) ? text === '' : /cannot draw.*grid of 0\.5 m, or one of up to 256 m with a grid of 0\.25 m/.test(text)))) && wide.flat().filter(Boolean).length === 2 && big.terrain.nv === fine.terrain.nv,
    `sizes: up to ${SIZES.at(-1)} m, and what New lab offers is what a file may have. A pad of 512 m has as many points as one of 256 m on the finer grid (${big.terrain.nv} and ${fine.terrain.nv} along an edge), and on that grid it is refused: "${wide.at(-1)[0]}"`);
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

// --- puddles and pools: water at any height (src/pools.js) ---

/** Shape a pad: fn(x, z) is how high its ground is over the pad there, metres. */
const shape = (t, fn) => { const y = t.lab ? t.lab.level : 10; for (let k = 0; k < t.heights.length; k++) t.heights[k] = y + fn((k % t.nv) * t.cell - t.half, Math.floor(k / t.nv) * t.cell - t.half); E.settle(t); return t; };
/** A pad at 10 m, bare or shaped. */
const poolPad = async (fn = () => 0, opts = {}) => { const made = await buildLab(newLab('pools', 'Pools', { size: 64, cell: 0.25, ...opts })); shape(made.terrain, fn); return made; };
/** A hollow r wide from its middle at (x0, z0) to its rim, and `deep` in the middle. */
const dish = (r, deep, x0 = 0, z0 = 0) => (x, z) => -deep * Math.max(0, 1 - ((x - x0) ** 2 + (z - z0) ** 2) / (r * r));
/** Pits with upright walls, each from x0 to x1 and from z0 to z1, and as low as y says. */
const pits = (...list) => (x, z) => list.reduce((h, [x0, x1, z0, z1, y]) => (x >= x0 && x <= x1 && z >= z0 && z <= z1 ? Math.min(h, y) : h), 0);
/** Give the ground these pools and no others. Returns the level at which water stands at the first one's point, or null. */
const pour = (t, ...pools) => { t.pools = pools; E.settle(t); return t.fluid(pools[0].x, pools[0].z) === 1 ? t.fluidY : null; };
const cm = (m) => `${(m * 100).toFixed(1)} cm`, at = (y) => (y === null ? 'none' : `${y.toFixed(2)} m`);

// A hollow holds water at the level asked for, wherever its ground lies lower and nowhere else. Its rim is as high as it goes. On a slope that is the lower rim, and level ground holds none.
{
  const both = [{ x: 0.4, z: -0.3, y: 9.7 }, { x: 9, z: 9, y: 9.8 }], hollow = (x, z) => dish(5, 0.5)(x, z) + pits([8, 11, 8, 11, -0.4])(x, z), { terrain: t } = await poolPad(hollow), { terrain: again } = await poolPad(hollow), y = pour(t, ...both), twice = pour(again, ...both);
  let wrong = 0, wet = 0;   // the pit begins on a line between two of the squares that fluidAt looks in first
  for (let x = -7; x <= 12; x += 0.11) for (let z = -7; z <= 12; z += 0.13) { const h = t.heightAt(x, z), top = x > 6 ? 9.8 : 9.7, deep = t.fluid(x, z) === 1 ? t.fluidY - h : 0; if (h < top ? Math.abs(deep - top + h) > 1e-9 : deep > 0) wrong++; if (deep > 0) wet++; }
  const alike = twice === y && again.fmask.every((m, i) => m === t.fmask[i]) && again.pooled?.every((p, k) => p === t.pooled[k]);
  again.pools = []; again.rebuildPools(); const drained = again.pooled === null && again.fmask.every((m) => m === 0) && again.fluid(0, 0) === 0;
  check(y === 9.7 && !wrong && wet > 1000 && alike && drained, `pools: on a pad at 10 m a hollow holds water at the ${at(9.7)} asked for (${at(y)}), wherever its ground is lower and nowhere else (${wrong} of ${wet} spots wrong); the same point and level give the same water twice, and without the pool there is none`);
  const brim = pour(t, { x: 0, z: 0, y: 12 }), level = pour(t, { x: 20, z: 20, y: 10.3 }), lean = Math.tan(6 * Math.PI / 180), { terrain: s } = await poolPad((x, z) => dish(5, 0.9)(x, z) + lean * x), low = pour(s, { x: 0, z: 0, y: 12 });
  let rim = Infinity; for (let a = 0; a < 6.283; a += 0.02) { let top = -Infinity; for (let r = 0; r < 9; r += 0.02) top = Math.max(top, s.heightAt(Math.cos(a) * r, Math.sin(a) * r)); rim = Math.min(rim, top); }
  check(Math.abs(brim - 9.99) < 1e-6 && level === null && low !== null && low < rim && low > rim - 0.03 && s.heightAt(5, 0) > low + 0.5, `pools: asked for 12 m, the water stands a centimetre under the rim, at ${at(brim)}; in a hollow on a slope of 6° ${low === null ? 'there is none' : `${cm(rim - low)} under the lower rim`}; on level ground: ${at(level)}`);
}

/** The water of one pool found the slow way: fill from its point at one height after another, and keep the highest that holds. Returns its level and the ground points under it. */
function slowly(t, p) {
  const { heights: H, n, nv } = t, fx = (p.x + t.half) / t.cell, fz = (p.z + t.half) / t.cell, ix = Math.floor(fx), iz = Math.floor(fz), dry = { y: -Infinity, under: [] };
  if (!(fx >= 1 && fz >= 1 && fx < n - 1 && fz < n - 1)) return dry;
  const near = (a, b) => [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1], [a - 1, b + 1], [a + 1, b - 1]];   // a cell is cut from (a + 1, b) to (a, b + 1)
  const from = [fx - ix + fz - iz <= 1 ? iz * nv + ix : (iz + 1) * nv + ix + 1, iz * nv + ix + 1, (iz + 1) * nv + ix].reduce((a, b) => (H[b] < H[a] ? b : a));
  /** The ground points under water that stands at y there; null when it runs off. */
  const fill = (y) => {
    const seen = new Uint8Array(nv * nv), list = H[from] < y ? [from] : []; if (list.length) seen[from] = 1;
    for (let i = 0; i < list.length; i++) {
      const a = list[i] % nv, b = Math.floor(list[i] / nv);
      if (list.length * t.cell ** 2 > AREA || a < 2 || b < 2 || a > n - 2 || b > n - 2) return null;
      for (const [c, d] of near(a, b)) { const k = d * nv + c; if (!seen[k] && H[k] < y) { seen[k] = 1; list.push(k); } }
    }
    return list;
  };
  const tops = [...new Set(H)].filter((h) => h >= H[from]).sort((a, b) => a - b); let lo = 0, hi = tops.length;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (fill(tops[m])) lo = m; else hi = m; }
  const y = Math.min(p.y, tops[lo] - 0.01);
  return y > H[from] && y > 0 ? { y, under: fill(y) } : dry;
}

// Many pools on rough ground of any kind, against that. It covers what runs off to the edge or over too much ground, hollows within hollows, pools that meet, and points off the ground. The order of the list makes no difference.
{
  let s = 11, wrong = '', held = 0, stood = 0, shared = 0, dry = 0; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let round = 0; round < 160 && !wrong; round++) {
    const cell = [0.25, 0.5, 2, 4][round & 3], n = 20 + Math.floor(rnd() * 28), t = Terrain.flat({ size: n * cell, cell, level: 10, surface: SURF.DIRT }), kind = (round >> 2) & 3, step = (round >> 4) & 1 ? 0.2 : 0, f = 2 + rnd() * 5, low = round % 5 ? 10 : 0.3;
    for (let k = 0; k < t.heights.length; k++) { const i = k % t.nv, j = Math.floor(k / t.nv), h = kind === 0 ? rnd() : kind === 1 ? Math.sin(i / f) * Math.cos(j / f) + 0.1 * rnd() : kind === 2 ? 0.06 * i + 0.5 * rnd() : 0.2 * Math.hypot((i % 13) - 6, (j % 11) - 5) + 0.1 * rnd(); t.heights[k] = low + (step ? Math.round(h / step) * step : h); }
    const spot = () => ({ x: (rnd() - 0.5) * t.size * 1.1, z: (rnd() - 0.5) * t.size * 1.1 }), pools = Array.from({ length: 1 + Math.floor(rnd() * 20) }, () => { const [a, b] = [spot(), spot()].sort((p, q) => t.heightAt(p.x, p.z) - t.heightAt(q.x, q.z)), p = rnd() < 0.8 ? a : b; return { ...p, y: t.heightAt(p.x, p.z) + rnd() * (rnd() < 0.2 ? 9 : 0.6) }; });
    if (round % 7 === 0) pools.push({ ...pools[0], y: pools[0].y - 0.1 });
    const each = pools.map((p) => slowly(t, p)), want = new Float64Array(t.heights.length).fill(-Infinity); for (const { y, under } of each) for (const k of under) if (y > want[k]) want[k] = y;
    for (const list of [pools, [...pools].reverse()]) { pour(t, ...list); for (let k = 0; k < want.length; k++) if ((t.pooled ? t.poolY[t.pooled[k]] : -Infinity) !== want[k]) { wrong = `ground ${round}, ${list === pools ? 'as listed' : 'in reverse'}: point ${k} is at ${t.pooled ? t.poolY[t.pooled[k]] : 'no level'}, not at ${want[k]}`; break; } }
    each.forEach(({ y, under }, i) => { if (!under.length) dry++; else { stood++; if (y < pools[i].y) held++; if (under.some((k) => want[k] > y)) shared++; } });
  }
  check(!wrong && held > 100 && stood - held > 100 && shared > 50 && dry > 100, wrong ? `pools: not the water that filling one by one, height after height, comes to: ${wrong}. See flood in src/pools.js` : `pools: on 160 rough grounds ${stood} pools have the very water that filling one by one, height after height, comes to, also with the list reversed; ${held} of them are held down by their rim, ${shared} lie in a higher one, and ${dry} more hold none`);
}

// What makes water run off: more ground than one pool may cover, also when it is two pools that meet; and a way out that it finds only through others that had come to rest lower down.
{
  const pad = async (fn, ...pools) => { const { terrain: t } = await poolPad(fn, { size: 128, cell: 0.5 }); pour(t, ...pools); return pools.map((p) => (t.fluid(p.x, p.z) === 1 ? Math.round(t.fluidY * 1e4) / 1e4 : null)); }, w = Math.sqrt(AREA) / 2;
  const small = await pad(pits([-w + 1, w - 1, -w + 1, w - 1, -0.5]), { x: 0, z: 0, y: 9.8 }), large = await pad(pits([-w - 1, w + 1, -w - 1, w + 1, -0.5]), { x: 0, z: 0, y: 9.8 }), pair = [[-45, -5, -20, 20, -0.5], [-4.5, 4.5, -20, 20, -0.25], [5, 45, -20, 20, -0.5]], two = [{ x: -20, z: 0, y: 9.9 }, { x: 20, z: 0, y: 9.9 }];
  const met = await pad(pits(...pair), ...two), one = await pad(pits(...pair), two[0]);
  check(small[0] === 9.8 && large[0] === null && met.join() === '9.74,9.74' && one[0] === 9.74, `pools: a basin ${2 * w - 2} m square holds water, one ${2 * w + 2} m square holds none; two of 40 m with a low wall between them stand a centimetre under it, for together they would cover too much, whether both are filled (${met.map(at).join(', ')}) or one (${at(one[0])})`);
  // From left to right: a way out to the edge at 9.4 m, a pit, a wall one point thick at 9.5 m, a pit with a ledge at 9.45 m, a wall at 9.7 m, a pit.
  const { terrain: t } = await poolPad(pits([-32, -20.25, 0, 0.5, -0.6], [-20, -12, -4, 4, -1], [-11.75, -11.75, -4, 4, -0.5], [-11.5, -4, -4, 4, -1], [-11.5, -4, 4.25, 6, -0.55], [-3.75, -3.75, -4, 4, -0.3], [-3.5, 4, -4, 4, -1])), row = [{ x: -16, z: 0, y: 9.2 }, { x: -8, z: 0, y: 9.3 }, { x: 0, z: 0, y: 50 }], stand = [];
  for (const list of [row, [...row].reverse()]) { pour(t, ...list); stand.push(row.map((p) => t.poolLevel(p.x, p.z).toFixed(2)).join(', ')); }
  check(stand.every((v) => v === '9.20, 9.30, 9.69'), `pools: of three pits in a row the last, asked for 50 m, stands at 9.69 m: over the wall at 9.7 m it would find the way out beyond the other two, which rest at 9.2 and 9.3 m (${stand.join('; ')})`);
}

// Water follows the triangles of the ground: a row of single points keeps it back along the diagonal that the cells are cut by, and lets it through along the other.
{
  const wall = (cut) => (x, z) => { const a = Math.round(x * 4), b = Math.round(z * 4); return Math.max(Math.abs(a), Math.abs(b)) > 12 ? 0 : (cut ? a + b === 0 : a === b) ? 0 : -0.5; }, sides = [];
  for (const cut of [true, false]) { const { terrain: t } = await poolPad(wall(cut)); pour(t, { x: 1.5, z: 1.5 * (cut ? 1 : -1), y: 9.8 }); sides.push([1, -1].map((q) => t.fluid(1.5 * q, 1.5 * q * (cut ? 1 : -1)) === 1 && t.fluidY === 9.8)); }
  check(sides.join() === 'true,false,true,true', `pools: a wall of single points along the diagonal that the cells are cut by has water on the side it was poured (${sides[0].join(', ')}); along the other one it stands on both (${sides[1].join(', ')})`);
}

// The water follows the ground: with the hollow dug deeper it is deeper, with the rim cut it is gone, with the rim raised it comes up to what was asked for. Undo and redo take it along.
{
  const mound = (rim) => (x, z) => { const r = Math.hypot(x, z); return r > 8 ? -2 : r > 5 ? rim : dish(5, 0.5)(x, z); }, { terrain: t } = await poolPad(mound(0)), hist = new History(t), deep = () => (t.fluid(0, 0) === 1 ? t.fluidY - t.heightAt(0, 0) : 0), log = [];
  const stroke = (rc, fn) => { hist.begin('dig'); hist.touch(rc); fn(); const e = hist.commit(); if (e.rect) E.settle(t, e.rect); else t.rebuildFluid(); log.push(deep()); }, back = (e) => { if (e.rect) E.settle(t, e.rect); else t.rebuildFluid(); return deep(); };
  stroke(null, () => { t.pools = [{ x: 0, z: 0, y: 10.2 }]; });
  stroke(E.brushRect(t, 0, 0, 2), () => E.raise(t, 0, 0, 2, 0.5, -0.3));
  stroke(E.segmentRect(t, 0, 0, 9, 0, 1), () => E.block(t, 0, 0, 9, 0, 1, 9.15));
  stroke(E.brushRect(t, 0, 0, 12), () => shape(t, mound(0.4)));
  const undone = [1, 2, 3].map(() => back(hist.undo())), redone = [1, 2, 3].map(() => back(hist.redo())), near = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
  check(near(log, [0.49, 0.79, 0, 0.7]) && near(undone, [0, 0.79, 0.49]) && near(redone, [0.79, 0, 0.7]) && (hist.undo(), hist.undo(), hist.undo(), back(hist.undo())) === 0 && t.pools.length === 0,
    `pools: asked for 10.2 m in a hollow with its rim at 10 m the water is ${cm(log[0])} deep, dug 30 cm deeper ${cm(log[1])}, with the rim cut ${cm(log[2])}, and with a rim 40 cm higher ${cm(log[3])}; undone step by step ${undone.map(cm).join(', ')}, redone ${redone.map(cm).join(', ')}`);
}

// Through a file: a lab with pools comes back the same and says version 4, which an older simulator turns down. One without stays as it was, fingerprint and all.
{
  const { terrain: t, base } = await poolPad((x, z) => dish(5, 0.5)(x, z) + dish(4, 0.4, 15, -9)(x, z)), head = (def) => { const raw = E.encode(E.collectEdits(def, base)); return JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 8, new DataView(raw).getUint32(4, true)))); };
  const plain = await labDef(t, base), hash = groundHash(t), bare = head(t); pour(t, { x: 0.1, z: 1 / 3, y: 9.8 }, { x: 15, z: -9, y: 11 }, { x: -20, z: 0, y: 10.5 });
  const def = await labDef(t, base), { terrain: t2 } = await buildLab(labFromText(labToText(def))), other = groundHash(t); t.pools = t.pools.slice(0, 2).concat({ x: -20, z: 0, y: 10.501 }); const third = groundHash(t), asWas = t.pools, moved = [{ x: 1 }, { z: 1 }].map((by) => { t.pools = asWas.map((p, i) => (i ? p : { ...p, x: p.x + (by.x || 0), z: p.z + (by.z || 0) })); return groundHash(t); }); t.pools = asWas;
  check(JSON.stringify(t2.pools) === JSON.stringify([{ x: 0.1, z: 1 / 3, y: 9.8 }, { x: 15, z: -9, y: 11 }, { x: -20, z: 0, y: 10.5 }]) && t2.fluid(0, 0) === 1 && t2.fluidY === 9.8 && t2.fluid(15, -9) === 1 && Math.abs(t2.fluidY - 9.99) < 1e-6 && t2.fluid(-20, 0) === 0 && same(t2.fmask, t.fmask) && groundHash(t2) === other,
    'pools: a lab comes back through its file with its pools, the water they hold and the fingerprint');
  check(def.version === 4 && head(t).version === 4 && plain.version === FILE_VERSION && bare.version === FILE_VERSION && !('pools' in bare) && other !== hash && third !== other && new Set([hash, other, third, ...moved]).size === 5 && /newer version/.test(said(() => checkLab({ ...def, version: 5 }))),
    `pools: the lab and the record in it say version ${def.version} and ${head(t).version}, without pools ${plain.version} and ${bare.version}; the fingerprint changes with a pool, with its level, and when it is moved by a metre (${new Set([third, ...moved]).size - 1} of 2 ways)`);
  // A file made by hand may hold anything. What is no pool is left out, what is off the ground stays dry, and of thousands the first 255 hold water.
  const odd = [null, 7, {}, { x: 'a', z: 0, y: 1 }, { x: 0, z: 0, y: null }, { x: 1e300, z: 0, y: 10 }, { x: 0, z: -32, y: 10 }, { x: 500, z: 500, y: 9.8 }, { x: 15, z: -9, y: 1e300 }], many = Array.from({ length: 5000 }, () => ({ x: -20, z: 9, y: 9.9 })).concat({ x: 0, z: 0, y: 9.8 });
  const [a, b] = await Promise.all([odd, many].map(async (pools) => { const edits = E.collectEdits(t, base); edits.pools = pools; return (await buildLab({ ...def, data: await pack(edits) })).terrain; }));
  check(a.pools.length === 4 && a.fluid(0, 0) === 0 && a.fluid(15, -9) === 1 && Math.abs(a.fluidY - 9.99) < 1e-6 && b.pools.length === 5001 && b.fluid(0, 0) === 0 && E.fillPool(b, 0, 0, 9.8) === null && b.pools.length === 5001,
    `pools: of a file with ${odd.length} odd ones the ${a.pools.length} that have numbers are kept, and only the one in a hollow holds water; of 5001 the last holds none, and no more can be added`);
}

// What answers where several things stand: a mud pit before the water over it, mud in a rut only where it stands higher, and the higher one of a pool and the water at 0 m. A rock comes out of the water, and a wheel on it is less deep in it.
{
  const { terrain: t } = await poolPad(dish(6, 1)), low = (await poolPad((x, z) => dish(6, 0.6)(x, z), { level: 0.4 })).terrain; pour(t, { x: 0, z: 0, y: 9.9 }); t.mudPits = [{ x: 0, z: 0, rx: 2, rz: 2, y: 9.3 }]; E.settle(t);
  const pit = [t.fluid(0, 0), t.fluidY, t.fluid(3, 0), t.fluidY], sea = [low.fluid(0, 0), low.fluidY, pour(low, { x: 0, z: 0, y: 0.3 }), pour(low, { x: 0, z: 0, y: -0.1 })];
  const road = [], { terrain: r } = await poolPad(); for (let z = -20; z <= 20; z++) road.push([0, z]);
  E.ruts(r, road, 1); E.layMudAlong(r, road, { depth: 0.1, thin: 0.5 }); E.settle(r); const x = [0.8, -0.8].find((q) => r.fluid(q, 0) === 2), mud = (r.fluid(x, 0), r.fluidY), over = pour(r, { x, z: 0, y: mud + 0.02 }), wetter = r.fluid(x, 0), under = pour(r, { x, z: 0, y: mud - 0.02 }), muddy = r.fluid(x, 0);
  check(pit.join() === '2,9.3,1,9.9' && sea.join() === '1,0,0.3,0' && wetter === 1 && Math.abs(over - mud - 0.02) < 1e-9 && under === null && muddy === 2, `pools: over a mud pit the pit answers, beside it the pool; over the water at 0 m the pool at 0.3 m; mud in a rut gives way to water 2 cm over it (${wetter}), and not to water 2 cm under it (${muddy})`);
  const { terrain: g } = await poolPad((x, z) => (Math.max(Math.abs(x), Math.abs(z)) < 6 ? -0.4 : 0)); pour(g, { x: 0, z: 0, y: 9.95 });
  const v = new Vehicle(g), stand = () => { v.reset(0, 0, 0); for (let i = 0; i < 3000; i++) v.step(ENV.substep); return v.wheels.map((w) => ({ sub: w.sub, level: w.level })); }, flat = stand(), [w0] = v.wheels, spot = [w0.cx, w0.cz], R = v.cfg.tire.radius;
  E.layThing(g, PROP.SLAB, ...spot, 0, 0.8, 0.25); const lifted = stand(), rise = v.wheels[0].cy - v.wheels[1].cy;
  check(flat.every((w) => w.level === 9.95 && w.sub > 0.4 && w.sub < 0.5) && lifted[0].sub < flat[0].sub - 0.2 && lifted.every((w, i) => Math.abs(w.sub - (9.95 - (v.wheels[i].cy - R)) / (2 * R)) < 1e-9) && g.heightAt(...spot) > 9.8 && g.fluid(...spot) === 1 && g.fluidY === 9.95,
    `pools: in 35 cm of water a wheel is ${(flat[0].sub * 100).toFixed(0)} % under, on a slab of 25 cm in it, ${cm(rise)} higher than the one beside it, ${(lifted[0].sub * 100).toFixed(0)} %`);
}

// Murky water does not show how deep it is, but the dash says it at each wheel, down to the ground under it: a hole counts, and so does what lies there.
{
  const { terrain: t } = await poolPad((x, z) => (Math.hypot(x, z) < 6 ? (Math.hypot(x - 0.8, z - 2.88) < 1.2 ? -0.45 : -0.15) : 0)); pour(t, { x: 0, z: 0, y: 9.95 });
  const v = new Vehicle(t), says = (x = 0, z = 0) => { v.reset(x, z, 0); for (let i = 0; i < 2500; i++) v.step(ENV.substep); return v.wheels.map((w) => underWheel(w, t)); }, hole = says(), w = v.wheels.findIndex((q) => Math.hypot(q.cx - 0.8, q.cz - 2.88) < 0.5), dry = says(20, 20);
  t.pools = [{ x: 0, z: 0, y: 9.853 }]; E.settle(t); const film = says(); t.pools = [{ x: 0, z: 0, y: 9.95 }]; E.settle(t); says(); E.layThing(t, PROP.SLAB, v.wheels[3].cx, v.wheels[3].cz, 0, 0.8, 0.08); const slab = says()[3], air = underWheel({ ...v.wheels[2], contact: false }, t);
  check(w >= 0 && hole.every((text, i) => text === (i === w ? 'water 40 cm' : 'water 10 cm')) && dry.every((text) => text === 'dirt') && film.every((text, i) => (i === w ? text === 'water 30 cm' : text === 'dirt')) && /^water [1-7] cm$/.test(slab) && air === 'water 10 cm',
    `pools: over a hole of 30 cm in 10 cm of water the dash says ${hole.join(', ')}; on the dry pad ${dry[0]}; under 3 mm of water ${film.join(', ')}; on a slab in it ${slab}; and of a wheel off the ground ${air}`);
}

// A mud pit under a pool is hidden with everything else, so there the dash names the depth too, from the water down to the ground under the mud. One that is seen tells no depth, nor does one that stands out of the water. And the dash does show it.
{
  const { terrain: t } = await poolPad(() => 0), v = new Vehicle(t), says = () => { v.reset(0, 0, 0); for (let i = 0; i < 2500; i++) v.step(ENV.substep); return v.wheels.map((w) => underWheel(w, t)); };
  E.digPool(t, 0, 0, 8, 0.4, 0.3); E.settle(t); const under = says(), deep = v.wheels.map((w) => `mud ${Math.round((t.poolLevel(w.cx, w.cz) - t.heightAt(w.cx, w.cz)) * 100)} cm`), drawn = [];
  globalThis.window = {}; const g = new Proxy({}, { get: (_, name) => (name === 'fillText' ? (text) => drawn.push(text) : () => {}), set: () => true });
  Hud.prototype._driveline.call({ el: { drv: { clientWidth: 230, clientHeight: 170, getContext: () => g } }, col: {}, font: {} }, v); delete globalThis.window;
  const pits = t.mudPits; t.mudPits = pits.map((p) => ({ ...p, y: p.y + 0.5 })); E.settle(t); const out = says(); t.mudPits = pits; t.pools = []; E.settle(t); const bare = says();
  check(under.every((text, i) => text === deep[i]) && /^mud [5-7]\d cm$/.test(under[0]) && under.every((text) => drawn.includes(text)) && [...out, ...bare].every((text) => text === 'mud'),
    `pools: over a mud pit under 40 cm of water the dash says ${under.join(', ')} (it is ${deep[0]}), and draws it; over one that stands out of the water ${out[0]}, and without a pool ${bare[0]}`);
}

// Nothing in the truck cares at which height water stands: a puddle 8 m long, crossed at 54 km/h with the foot off, costs as much of the speed at 10 m as at 0 m. And the splash rises from its level.
{
  const cross = async (y, deep) => {
    const { terrain: t } = await buildLab(newLab('puddle', 'Puddle', { size: 256, cell: 0.5, level: y + 1 / 16 })); shape(t, (x, z) => (Math.abs(x) < 6 ? Math.min(0, -(deep + 1 / 16) * Math.min(1, 2 * (4 - Math.abs(z)))) : 0));
    if (y) pour(t, { x: 0, z: 0, y });
    const w = new World(t), v = w.add(undefined, { x: 0, z: -100, heading: 0 }), fx = new Effects({ add() {} }), drops = []; let first = 0; fx.fx.emit = (_x, h) => drops.push(h - y);
    for (let i = 0; i < 20000 && v.wheels[2].cz < 4; i++) { if (i % 16 === 0) { w.send({ type: 'drive', fwd: v.kmh < 54 && v.chassis.pz < -10 ? 1 : 0, back: 0, steer: 0, hand: 0, dt: 0.016 }); if (v.wheels.some((q) => q.fluid === 1)) fx.emit(v, 0.016); } w.tick(); if (!first && v.wheels[0].cz > -4) first = v.speed; }
    return { lost: 100 * (1 - v.speed / first), drops };
  };
  const rows = []; for (const deep of [0.05, 0.1, 0.15, 0.25]) rows.push([deep, await cross(0, deep), await cross(10, deep)]);
  const text = rows.map(([d, a, b]) => `${(d * 100).toFixed(0)} cm ${a.lost.toFixed(1)} and ${b.lost.toFixed(1)} %`).join(', ');
  check(rows.every(([, a, b], i) => Math.abs(a.lost - b.lost) < 0.5 && b.lost > (i ? rows[i - 1][2].lost + 4 : 10)), `pools: a puddle 8 m long at 54 km/h takes as much of the speed at 0 m and at 10 m: ${text}`);
  const low = Math.min(...rows.flatMap(([, , b]) => b.drops)), n = rows.reduce((q, [, , b]) => q + b.drops.length, 0);
  check(n > 100 && low > 0 && low < 0.1, `pools: the splash rises from the water's level, ${n} drops from ${cm(low)} over it`);
}

// What it costs. The worst a file can hold: 255 pools on the largest pad with the finest grid, on ground that is all hollows, each asked for more than it holds. A ground point is looked at once, or at most twice, and what stands at a place is told by a look at three.
{
  const { terrain: t } = await buildLab(newLab('worst', 'Worst', { size: 256, cell: 0.25 })), bowl = 256.5 / 16, spread = [], spot = [], took = {};
  shape(t, (x, z) => 20 * Math.hypot(((x + 128) / bowl) % 1 - 0.5, ((z + 128) / bowl) % 1 - 0.5) + 1e-3 * Math.sin(x * 13.1 + z * 7.7));
  for (let i = 0; i < POOLS; i++) { spread.push({ x: ((i % 16 + 0.5) / 16 - 0.5) * 256, z: ((i >> 4) + 0.5) * bowl - 128, y: 1000 }); spot.push({ x: (i % 16) * 0.25, z: (i >> 4) * 0.25, y: 1000 + i }); }
  for (const [name, list] of Object.entries({ spread, spot })) { t.pools = list; const t0 = performance.now(); t.rebuildPools(); took[name] = [performance.now() - t0, t.poolWork, t.pooled ? t.pooled.reduce((n, p) => n + (p > 0), 0) : 0]; }
  const points = t.heights.length, out = new Float64Array(3); t.pools = spread; t.rebuildPools(); let wet = 0; const t0 = performance.now(); for (let i = 0; i < 1e6; i++) if (t.fluidAt((i % 1000) * 0.2 - 100, (i % 997) * 0.2 - 100, out) === 1) wet++; const each = (performance.now() - t0) / 1000;
  check(took.spread[1] < 2 * points && took.spread[2] > points / 2 && took.spot[1] < points / 10 && wet > 5e5, `pools: ${POOLS} all over a pad of ${points} ground points put ${(100 * took.spread[2] / points).toFixed(0)} % of them under water, for which ${took.spread[1]} were looked at (${took.spread[0].toFixed(0)} ms); on one spot it takes ${took.spot[1]} (${took.spot[0].toFixed(0)} ms). What stands at a place is told in ${each.toFixed(2)} µs`);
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
  const laps = checkLab({ ...bare, starts: [3, 1, 50, 99, 0, -2, 2.5, '3', NaN, undefined].map((n) => lane({ follow: true, laps: n })) }), again = labFromText(labToText(laps)), counts = (list) => list.map((q) => q.laps ?? '-').join(' ');
  check(counts(again.starts) === '3 1 50 50 - - - - - -' && JSON.stringify(again) === JSON.stringify(laps) && (await buildLab(again)).terrain.zones.map((z) => z.laps).join(' ') === '3 1 50 50 0 0 0 0 0 0',
    `starts: how many laps a start says comes back from a lab file, a whole number from 1 to 50; anything else is left out (${counts(again.starts)})`);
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

  // A race over laps (#88): a start that says `laps` and follows a closed road. Its way is the ring that many times round, and its run counts a lap only for a truck that went round.
  {
    const RACE = { x: 5, z: -40, heading: Math.PI / 2, goal: [0, -40, 3], laps: 3 }, once = 4 * quarter, race = laneOn([ring(2)], RACE), one = laneOn([ring(2)], { ...RACE, laps: 1 }), most = laneOn([ring(2)], { ...RACE, laps: 50 }), out = new Float64Array(2);
    const turns = race.path.reduce((sum, p, i, P) => { if (i < 2) return 0; const [a, b] = [P[i - 2], P[i - 1]]; return sum + Math.atan2((b[0] - a[0]) * (p[1] - b[1]) - (b[1] - a[1]) * (p[0] - b[0]), (b[0] - a[0]) * (p[0] - b[0]) + (b[1] - a[1]) * (p[1] - b[1])); }, 0) / (2 * Math.PI);
    where(race, -40, 0, once + 180, out); const second = out[0]; where(race, -40, 0, 0, out, Infinity);
    check(race.laps === 3 && Math.abs(race.lap - once) < 0.1 && Math.abs(race.length - (3 * once - 5)) < 1 && race.road && Math.abs(Math.abs(turns) - 3) < 0.1 && one.laps === 1 && Math.abs(one.length - (once - 5)) < 1 && Math.abs(second - (once - 5 + 0.75 * once)) < 2 && out[1] < 0.1
      && most.laps === 50 && most.path.length <= 2002 && Math.abs(most.length - (50 * once - 5)) < 0.01 * 50 * once && race.far.every((f, i) => !i || f > race.far[i - 1]),
      `laps: on a ring of ${once.toFixed(0)} m a start with 3 laps has a lane of ${race.length.toFixed(0)} m that turns ${Math.abs(turns).toFixed(2)} times round, with laps ${race.laps} and a lap of ${race.lap?.toFixed(0)} m; a truck three quarters round on its second lap is found ${second.toFixed(0)} m along it; 50 laps are ${most.path.length} points and ${most.length.toFixed(0)} m`);

    // Where the race cannot be laid the start is timed once, and it is named for the editor: on a road that is not closed, and without `follow`.
    const open = (roads, start) => { const g = Object.create(t); g.roads = roads; g.zones = labZones({ ...t.lab, starts: [{ ...START, ...start }] }); const lanes = lanesOf(g); return [lanes[0], lapless(g, lanes).length, marksOf(lanes[0])]; };
    const [snake, named, none] = open([road], { laps: 3 }), [bare, also] = open([ring(2)], { ...RACE, follow: false }), [whole, not] = open([ring(2)], RACE), [plain, nor] = open([road], {});
    check(snake.laps === undefined && snake.lap === undefined && same(snake) && named === 1 && none === null && bare.laps === undefined && bare.path.length === 2 && also === 1 && whole.laps === 3 && not === 0 && nor === 0 && JSON.stringify(plain) === JSON.stringify(lane),
      'laps: a start with laps on a road that is not closed has the lane it would have without them, and so has one that does not follow its road; both are named for the editor (lapless), and no other start is');

    // The run. A truck that is put from place to place along the way, 1 m and 0.1 s at a time.
    const marks = marksOf(race), v = { chassis: { px: RACE.x, pz: RACE.z }, speed: 5, roll: 0, pitch: 0, upsideDown: false }, zone = { name: 'Ring', ...RACE }, p = [0, 0, 0, 0];
    const go = (run, from, to, said = []) => { for (let s = from; from < to ? s <= to : s >= to; s += from < to ? 1 : -1) { spot(race, s, p); v.chassis.px = p[0]; v.chassis.pz = p[1]; const o = run.update(v, 0.1); if (o) said.push(o); } return said; };
    const run = new Run(zone, marks), labels = [], first = go(run, 0, race.length - 2 * once - 1); labels.push(run.label, run.laps.length); const mid = go(run, race.length - 2 * once, race.length - once - 1); labels.push(run.label); const end = go(run, race.length - once, race.length);
    const sum = run.laps.reduce((a, b) => a + b, 0), backs = new Run(zone, marks), half = new Run(zone, marks), stands = new Run(zone, marks);
    const backed = [...go(backs, 0, -8), ...go(backs, -8, 0)], turned = [...go(half, 0, once / 2), ...go(half, once / 2, -5)]; v.chassis.px = 0; v.chassis.pz = -40; const stood = Array.from({ length: 300 }, () => stands.update(v, 0.1)).filter(Boolean);
    const shape = marks.length === 3 && marks.every((lap) => lap.length === 3 && lap.every((m) => Math.abs(m[2] - 15) < 1e-9 && Math.abs(Math.hypot(m[0], m[1]) - 40) < 0.1)) && Math.abs(marks[1][1][1] - 40) < 1 && Math.abs(marks[0][1][1] - 40) < 4;
    check(shape && !first.length && !mid.length && end.join() === 'cleared' && run.laps.length === 3 && Math.abs(sum - run.time) < 1e-9 && Math.abs(run.laps[1] - once / 10) < 1 && labels[1] === 1 && /^Ring · Lap 2 of 3 · [\d.]+ s$/.test(labels[0]) && /Lap 3 of 3/.test(labels[2]) && run.of === 3
      && /^Ring: lap 2 of 3 in 2\d\.\d s\.$/.test(run.lapSummary(2)) && /^Ring: 3 laps in [\d.]+ s, the best of them in [\d.]+ s\. Most roll/.test(run.summary('cleared'))
      && !backed.length && !backs.laps.length && backs.state === 'running' && !turned.length && !half.laps.length && half.mark === 2 && !stood.length && !stands.laps.length,
      `laps: a truck that goes round three times clears the run, with lap times of ${run.laps.map((l) => l.toFixed(1)).join(', ')} s that add up to its ${run.time.toFixed(1)} s, and the plate reads "${labels[0]}"; one that backs into the finish, one that turns round after half a lap and one that stands on the line clear nothing`);

    // In the world: a truck put at such a start has the marks of its lane, and one at a start without laps has none, nor is asked for the lanes.
    const g = Object.create(t); g.roads = [ring(2)]; g.zones = labZones({ ...t.lab, starts: [{ ...START, ...RACE }, { ...START }, { ...START, laps: 3 }] });
    const world = new World(g), asked = () => world._lanes !== null; world.add(undefined, g.zones[1]); const quiet = !asked() && world.runs[0].marks === null && world.runs[0].of === 0; world.send({ type: 'start', car: 0, value: 0 }); world.update(0.02);
    const armed = world.runs[0].of === 3 && JSON.stringify(world.runs[0].marks) === JSON.stringify(marks); world.send({ type: 'start', car: 0, value: 2 }); world.update(0.02);
    check(quiet && armed && world.runs[0].marks === null && world.runs[0].zone === g.zones[2], 'laps: in the world a truck put at a start with laps has the marks of its lane; one at a start without laps has none, and the lanes are not worked out for it; and where no closed road leads round the start is timed once');

    // The bench driver takes a race to its end: three laps of a ring of 25 m on a level pad, which is given the time for its whole length.
    const { terrain: pad } = await buildLab(newLab('laps', 'Laps', { size: 96, cell: 0.5 })), small = Array.from({ length: 101 }, (_, i) => [25 * Math.sin(i * Math.PI / 50), -25 * Math.cos(i * Math.PI / 50)]);
    pad.roads = [small]; pad.zones = labZones({ ...pad.lab, starts: [{ name: 'Ring', x: 4, z: -25, heading: Math.PI / 2, tip: '', goal: [-2, -25, 3], follow: true, laps: 3, side: 4, run: { mode: '4H', locks: false, throttle: 0.7, cap: 30 } }] });
    const [oval] = lanesOf(pad), drove = driveStart(pad, pad.zones[0]); pad.zones = [{ ...pad.zones[0], laps: 1 }]; const alone = driveStart(pad, pad.zones[0]);
    check(oval.laps === 3 && drove.cleared && drove.time > 2.5 * alone.time && drove.time < 3.1 * alone.time && alone.cleared, `laps: the bench drives a race of 3 laps and ${oval.length.toFixed(0)} m to its end in ${drove.time.toFixed(1)} s (${drove.cleared ? 'cleared' : `not cleared, ${drove.left.toFixed(0)} m from the finish`}); one lap of it alone takes ${alone.time.toFixed(1)} s`);
  }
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
  // The pieces of one road follow each other in the list, but two roads that do so need not be pieces of one: this one goes on in the road that meets its end, though the next in the list points back at it over a gap.
  const next = [road.slice(0, 160), road.slice(168, 300), road.slice(159)], met = laneOn(next); check(met.road && Math.abs(met.length - far) < 0.01, `lanes: a road goes on in the one that meets its end, also where another points at it over a gap and comes after it in the list (${met.length.toFixed(0)} m)`);
  // Nor when the third road only begins near the end of the first: a way round that was drawn before the road went on stays a way round, in a track that is saved and opened again.
  const strokes = (...c) => c.slice(1).flatMap((q, i) => { const p = c[i], n = Math.round(Math.hypot(q[0] - p[0], q[1] - p[1])); return Array.from({ length: n }, (_, k) => [p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n]); }).concat([c.at(-1)]);
  const reopened = async (g, base) => (await buildLab(checkLab(await labDef(g, base)))).terrain, drawn = async (roads, goal, holes = []) => {
    const { terrain: g, base } = await buildLab(newLab('drawn', 'Drawn', { size: 192, cell: 0.5 })); for (const P of roads) { E.ruts(g, P, 0.5); E.addRoad(g, P); }
    for (const [x, z, r] of holes) { E.fillRuts(g, x, z, r); E.pruneRoads(g, E.brushRect(g, x, z, r)); }
    g.lab.starts = [{ ...START, x: roads[0][0][0], z: roads[0][0][1], heading: 0, goal }]; g.zones = labZones(g.lab); const h = await reopened(g, base); return { g, h, now: lanesOf(g)[0], then: lanesOf(h)[0], aside: Math.max(...lanesOf(h)[0].path.map((p) => Math.abs(p[0]))) };
  };
  const detour = await Promise.all([8, 0].map((z) => drawn([strokes([0, -60], [0, 0]), strokes([9, 12], [40, 40], [3, 80]), strokes([0, z], [0, 80])], [0, 80, 4]))), leftIt = detour.filter((d) => !d.then.road || Math.abs(d.then.length - 140) > 0.01 || d.aside > 0.01);
  check(!leftIt.length, leftIt.length ? `lanes: a road that goes on straight ahead is left for a way round that only comes next in the list (${leftIt.map((d) => `${d.then.length.toFixed(1)} m, ${d.aside.toFixed(0)} m aside`).join('; ')}). Two roads are pieces of one only where pruneRoads marked them: see goesOn in src/terrainEdit.js` : 'lanes: a road that stops goes on in the one straight ahead, and not in a way round that comes next in the list and points at it as well (140.0 m, twice)');
  // What marks the pieces of a road that was cut: it holds over several holes that run into each other, one of which takes a whole piece away, and it is saved. A road that is carried on from its end leads elsewhere from then on.
  const holed = await drawn([strokes([0, -60], [0, 60]), strokes([0, 3], [30, 60])], [0, 60, 4], [[0, -10, 3], [0, 2, 3], [0, -4, 4]]), marks = (g) => g.roads.map((P, i) => !!P.cut && E.goesOn(P, g.roads[i + 1])).join(), m = marks(holed.g);
  const kept = holed.g.roads[0], carried = Object.assign(Object.create(holed.g), { roads: holed.g.roads }); E.addRoad(carried, [[2, kept.at(-1)[1] + 2], [4, kept.at(-1)[1] + 4]], { road: 0, end: 1 });
  check(holed.g.roads.length === 3 && m === 'true,false,false' && marks(holed.h) === m && holed.then.road && holed.then.length === holed.now.length && Math.abs(holed.then.length - 120) < 0.1 && holed.aside < 0.1 && marks(carried) === 'false,false,false' && marks(holed.g) === m,
    `roads: the pieces on either side of three holes that run into each other are ${m === 'true,false,false' ? '' : 'not '}marked as one road, and after the lab was saved and opened again they are ${marks(holed.h)}; a road carried on from its end leads elsewhere (${marks(carried)}). See pruneRoads, encode and decode in src/terrainEdit.js`);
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
  check(!silent.length && /lanes = this\.markers\.rebuild\(\)[\s\S]*roadless\(this\.terrain, lanes\)[\s\S]*lapless\(this\.terrain, lanes\)[\s\S]*hud\.toast\([\s\S]*hud\.toast\(`\"\$\{lap\.name\}\" says/.test(body('_marks')), silent.length ? `editor: read as text, ${silent.join(', ')} in src/editor/editor.js no longer calls _marks, so the poles stay where they were, and nobody is told that a start has lost its road` : 'editor: read as text, after a stroke, an undo, a change to a start and when it is opened it stands the poles afresh, and tells the maker of a start that follows a road and has none to its finish, and of one that says laps and is timed once');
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
  await writeLab(tmp, { ...newLab('ridge', 'Ridge'), trail: { v: 1, seed: 7, biome: 'pine-forest', ground: 'hardpack', profile: 'uphill' } });
  await writeLab(tmp, { ...newLab('ring', 'Ring'), trail: { v: 1, kind: 'circuit', seed: 7, biome: 'pine-forest', ground: 'hardpack', profile: 'mix' } });
  const marked = (await rebuildIndex(tmp)).labs.filter((l) => l.trail !== undefined).map((l) => `${l.id} ${l.trail}`).join();
  check(marked === 'ridge true,ring circuit', `labs folder: the list marks which labs are trail maps, and of what kind where it is no trail, and no other (${marked || 'none is marked'})`);
  for (const id of ['ridge', 'ring']) await fs.rm(path.join(tmp, 'labs', `${id}.js`)); await rebuildIndex(tmp);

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
    // How tough the trucks are, from .data/tuning.json, read afresh for each page.
    const numbers = async (text) => { await fs.mkdir(path.join(tmp, '.data'), { recursive: true }); await fs.writeFile(path.join(tmp, '.data', 'tuning.json'), text); return (await ask('GET', '/api/labs')).json.tuning; };
    const plain = list.json.tuning, set = await numbers('{ "damage.trees": 0.6 }'), slip = await numbers('{ "damage.trees": 0.7, "damage.tree": 1 }'), torn = await numbers('{ "damage.trees": 0.6, }'), hidden = await ask('GET', '/.data/tuning.json');
    check(JSON.stringify(plain) === JSON.stringify({ numbers: BUILT_IN, faults: [] }) && set.numbers['damage.trees'] === 0.6 && !set.faults.length && slip.numbers['damage.trees'] === 0.7 && slip.faults.length === 1 && torn.numbers['damage.trees'] === 1 && /missing comma/.test(torn.faults[0]) && hidden.code === 404, `server: hands out how tough the trucks are as .data/tuning.json has it, and what is wrong there (${slip.faults[0]})`);
    const fresh = newLab('made-here', 'Made here', { size: 96, cell: 0.5 }), saved = await put('made-here', fresh);
    const onDisk = await readLab(tmp, 'made-here');
    check(saved.code === 200 && saved.json.ok && saved.json.labs.some((l) => l.id === 'made-here') && onDisk.size === 96, `server: a saved lab lands in ${saved.json.file} and in the list`);
    // What the Water tool made: a puddle, and a pool with mud under it. Saved as Save lab does and loaded, through the file of Export and Import, and as a shared track.
    const { terrain: t, base } = await buildLab(newLab('wet', 'Wet', { size: 64, cell: 0.25 })); E.raise(t, 10, 0, 3, 0.2, -0.3); E.settle(t);
    const puddle = W.fillAt(t, 11, 0, 0.08), dug = W.digAt(t, -10, 0, 4, 0.5, 0.3); E.settle(t, dug.rect);
    const water = (q) => { const f = (x, z) => [q.fluid(x, z), q.fluidY.toFixed(3)]; return JSON.stringify([q.pools, q.mudPits.length, f(10, 0), f(-10, 0), f(-13, 0), q.poolLevel(-10, 0).toFixed(3), W.waterText(q, q.pools.slice(0, 1)), W.waterText(q, q.pools.slice(1))]); };
    const wet = await labDef(t, base), kept = await put('wet', wet), shared = await checkTrack(JSON.parse(JSON.stringify(wet))).catch((e) => ({ why: e.message }));
    const ways = { 'Save lab': kept.code === 200 && await readLab(tmp, 'wet'), 'Export and Import': labFromText(labToText(wet)), 'a shared track': shared.def }, want = water(t), lost = [];
    for (const [name, def] of Object.entries(ways)) if (!def || water((await buildLab(def)).terrain) !== want) lost.push(name);
    check(puddle.pool && /^Water 8 cm/.test(W.waterText(t, [puddle.pool])) && !lost.length, `water tool: ${W.waterText(t, t.pools.slice(0, 1))}, and ${W.waterText(t, t.pools.slice(1))}: ${lost.length ? `not the same after ${lost.join(' and ')}${shared.why ? ` ("${shared.why}")` : ''}` : `the same after ${Object.keys(ways).join(', ')}`}`);
    const foreign = await put('x1', newLab('x1', 'X'), { Origin: 'http://evil.example' }), otherPort = await put('x6', newLab('x6', 'X'), { Origin: `http://127.0.0.1:${port + 1}` }), nullOrigin = await put('x7', newLab('x7', 'X'), { Origin: 'null' }), wrongId = await put('x2', newLab('x3', 'X')), bad = await put('x4', { ...newLab('x4', 'X'), size: 70 });
    const noJson = await ask('PUT', '/api/labs/x5', { headers: { 'Content-Type': 'text/plain' }, body: '{}' }), upper = await ask('PUT', '/api/labs/..%2Fescape', { headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const wrote = (await fs.readdir(path.join(tmp, 'labs'))).filter((f) => /^x\d|escape/.test(f)).length + (await fs.readdir(tmp)).filter((f) => /escape/.test(f)).length;
    check(foreign.code === 403 && otherPort.code === 403 && nullOrigin.code === 403 && wrongId.code === 400 && bad.code === 400 && /Use a pad of/.test(bad.json.error) && noJson.code === 415 && upper.code === 404 && wrote === 0,
      `server: refuses another site, another local port, an Origin of "null", a wrong address, a bad lab ("${bad.json.error.slice(0, 40)}…") and writes nothing`);
    const dot = await ask('GET', '/.secret'), up = await ask('GET', '/..%2F..%2Fetc%2Fpasswd'), host = await ask('GET', '/', { headers: { Host: 'evil.example' } }), post = await ask('POST', '/index.html');
    check(dot.code === 404 && up.code === 404 && host.code === 403 && post.code === 405, 'server: no hidden files, nothing outside the project, no other host name, no other methods');
  } finally { await new Promise((r) => server.close(r)); }
} finally { await fs.rm(tmp, { recursive: true, force: true }); }

// The starter lab Puddles and pools: the water and the mud are as deep as its lanes say, and each lane teaches what its tip says, on the middle and beside it.
{
  const def = await readLab(ROOT, 'puddles-and-pools').catch(() => null), hint = 'See puddles-and-pools in tools/make-labs.mjs';
  if (!def) check(false, 'puddles and pools: the lab is not there. Put it back with: make starter-labs');
  else {
    const { terrain: t } = await buildLab(def), dry = (await buildLab(await readLab(ROOT, 'surfaces'))).terrain, of = (g, name) => g.zones.find((z) => z.name === name);
    /** The deepest water and the deepest mud on the way of a lane under the wheel track `u` metres left of its middle, in centimetres; NaN for a lane that is not there. */
    const deep = (name, u) => { const z = of(t, name), most = [NaN, 0, 0]; if (z) for (let q = z.z; q < z.goal[1]; q += 0.1) { const f = t.fluid(z.x + u, q); if (f) most[f] = Math.max(most[f], t.fluidY - t.heightAt(z.x + u, q)); if (f === 2) most[1] = Math.max(most[1], t.poolLevel(z.x + u, q) - t.fluidY); } return z ? [most[1] * 100, most[2] * 100] : [NaN, NaN]; };
    const depths = [['5 cm puddles', 0, 5, 0], ['10 cm puddles', 0, 10, 0], ['15 cm puddles', 0, 15, 0], ['One side wet', 0.8, 15, 0], ['One side wet', -0.8, 0, 0], ['30 cm pool', 0, 30, 0], ['50 cm pool', 0, 50, 0], ['70 cm pool', 0, 70, 0], ['Soft pool', 0, 40, 30], ['Deep soft pool', 0, 20, 160], ['Hidden holes', 0.8, 50, 0], ['Hidden holes', -0.8, 50, 0], ['Hidden holes', 2.8, 50, 0], ['Hidden holes', -2.8, 50, 0]];
    const wrong = depths.map(([name, u, ...want]) => [name, u, want, deep(name, u)]).filter(([name, , want, got]) => !want.every((w, i) => Math.abs(got[i] - w) < 1.5));
    check(!wrong.length, wrong.length ? `puddles and pools: ${wrong.map(([name, u, want, got]) => `${name}, ${u} m left of the middle, has ${got.map((d) => d.toFixed(1)).join(' cm of water over ')} cm of mud and not ${want.join(' over ')}`).join('; ')}. ${hint}` : 'puddles and pools: the water and the mud in all ten lanes are as deep as the lanes say');

    /** Drive a lane as the bench does, but with each command changed by `alter`, `u` metres left of its middle and with `run` in place of what the lane says. */
    const drive = (g, name, alter = (m) => m, u = 0, run = {}) => { const z = of(g, name); return driveStart(g, { ...z, x: z.x + u, goal: [z.goal[0] + u, z.goal[1], z.goal[2]], run: { ...z.run, ...run } }, undefined, (w) => { const send = w.send.bind(w); w.send = (m) => send(alter(m)); }); };
    if (def.starts.length === 10 && !wrong.length) {
      const times = [drive(dry, 'Dirt, 100 m'), ...['5 cm puddles', '10 cm puddles', '15 cm puddles'].map((n) => drive(t, n))], shown = times.map((r) => r.time);
      check(times.every((r) => r.cleared) && shown.every((s, i) => !i || s - shown[i - 1] > 0.3), `puddles and pools: 100 m of dirt take ${shown.map((s, i) => `${s.toFixed(1)} s ${['dry', 'with 5 cm puddles', '10 cm', '15 cm'][i]}`).join(', ')}. Each has to cost 0.3 s more than the one before, or the time does not show it. ${hint}`);
      const caught = drive(t, 'One side wet'), free = drive(t, 'One side wet', (m) => (m.type === 'drive' ? { ...m, steer: 0 } : m));
      check(caught.cleared && !free.cleared, `puddles and pools: with one side wet the truck ${caught.cleared ? 'gets' : 'does not get'} to the finish when somebody steers and ${free.cleared ? 'does as well' : 'does not'} with no hand on the wheel. ${hint}`);
      const open = (...axles) => drive(t, 'Soft pool', (m) => (m.type === 'lock' && axles.includes(m.axle) ? { ...m, value: false } : m)).cleared, out = [open(), open('front'), open('rear'), open('front', 'rear')];
      check(out.join() === 'true,false,false,false', `puddles and pools: out of the soft pool with ${['both differentials locked', 'only the rear one', 'only the front one', 'neither'].map((s, i) => `${s}: ${out[i] ? 'yes' : 'no'}`).join(', ')}. It should take both. ${hint}`);
      // A lane is wider than the line that the bench drives. A driver may keep to one side of the middle, and that must not be a way round what the lane is about.
      const flat = { mode: '4H', throttle: 1, cap: 250 }, sides = [-1.2, -0.8, -0.4, 0.4, 0.8, 1.2], list = (us) => us.map((u) => `${Math.abs(u)} m ${u > 0 ? 'left' : 'right'}`).join(', ');
      const round = sides.filter((u) => drive(t, 'Soft pool', undefined, u, { locks: false }).cleared || drive(t, 'Soft pool', undefined, u, { ...flat, locks: false }).cleared), locked = [-0.5, 0.5].filter((u) => !drive(t, 'Soft pool', undefined, u).cleared);
      check(!round.length && !locked.length, round.length ? `puddles and pools: the truck gets out of the soft pool with open differentials ${list(round)} of the middle, so there is a way round the mud. ${hint}` : locked.length ? `puddles and pools: with both differentials locked the truck does not get out of the soft pool ${list(locked)} of the middle. ${hint}` : 'puddles and pools: beside the middle of the soft pool as well, up to 1.2 m, open differentials do not get the truck out, and half a metre off both locked do');
      const held = [-0.5, 0, 0.5].filter((u) => drive(t, 'Deep soft pool', undefined, u, { aired: true, throttle: 1, seconds: 60 }).cleared);
      check(!held.length, held.length ? `puddles and pools: the truck gets out of the deep soft pool with the tyres aired down (${held.join(', ')} m left of the middle), and the tip says that it does not. ${hint}` : 'puddles and pools: with both locks, full throttle and the tyres aired down the truck stays in the deep soft pool');
      const dryRun = shown[0], least = Math.min(...sides.map((u) => drive(t, 'One side wet', undefined, u, flat)).map((r) => (r.cleared ? r.time : Infinity)));
      check(least > dryRun + 1, `puddles and pools: flat out through One side wet takes ${least.toFixed(1)} s at the least, on any line in the lane, against ${dryRun.toFixed(1)} s on dry dirt. ${least > dryRun + 1 ? 'Nobody gets by with dry wheels' : `There is a line with dry wheels. ${hint}`}`);
      // The truck is put back at the first start when it runs off the pad, and that takes the result from the screen.
      const short = def.starts.filter((s) => t.half - EDGE - (s.goal[1] - s.goal[2]) < 40).map((s) => s.name);
      check(!short.length, short.length ? `puddles and pools: behind the finish of ${short.join(', ')} there are less than 40 m to stop in before the edge of the pad. Move the lane back or give the lab a larger pad. ${hint}` : 'puddles and pools: there are 40 m and more to stop in behind every finish');
    }
  }
}

// Every lab in labs/ loads, and its starts stand on its pad.
const { labs, skipped } = await rebuildIndex(ROOT);
check(skipped.length === 0, skipped.length ? `labs/: ${skipped.map((s) => `${s.file}: ${s.why}`).join('; ')}` : `labs/: all ${labs.length} lab files are sound`);
for (const entry of labs) {
  const def = await readLab(ROOT, entry.id), { terrain: t } = await buildLab(def);
  const lim = t.half - EDGE, onPad = t.zones.every((z) => Math.abs(z.x) < lim && Math.abs(z.z) < lim && (!z.goal || (Math.abs(z.goal[0]) < lim && Math.abs(z.goal[1]) < lim)));
  // A hill climb is steep all the way, also where it starts: there the truck has to stand with the controls at rest, as it does on level ground.
  const steep = !!kindOf(def.trail)?.even && !!def.trail, stands = (z) => { const world = new World(t), v = world.add(undefined, z), { px, pz } = v.chassis; for (let k = 0; k < 5000; k++) { if (k % 16 === 0) world.send({ type: 'drive', fwd: 0, back: 0, steer: 0, hand: 0, dt: 0.016 }); world.tick(); world.events.length = 0; } return Math.hypot(v.chassis.px - px, v.chassis.pz - pz) < 0.1; };
  const level = t.zones.every((z) => { t.sample(z.x, z.z); return (steep ? Math.hypot(t.gx, t.gz) < 0.4 && stands(z) : Math.hypot(t.gx, t.gz) < 0.2) && t.h > t.waterY + 0.3 && t.h > t.poolLevel(z.x, z.z); });
  check(onPad && level, `${def.name}: ${def.size} m pad, ${t.zones.length} start${t.zones.length === 1 ? '' : 's'} on ${steep ? 'dry ground inside it, steep as a hill climb is all the way, where the truck stands with the controls at rest' : 'level dry ground inside it'}`);
}
