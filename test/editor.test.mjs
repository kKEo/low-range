// Checks the terrain editor's brushes, undo, and the saved record, on the real generated world.
// Run: node test/editor.test.mjs
import { Terrain, simplex } from '../src/terrain.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { RUT, ENV } from '../src/physics/config.js';
import { SURF, RUTS } from '../src/surfaces.js';
import { MIXED, PROP, PROPS, lookOf } from '../src/props.js';
import * as E from '../src/terrainEdit.js';
import * as W from '../src/poolEdit.js';
import { History } from '../src/editor/history.js';
import * as THREE from '../vendor/three.module.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const hash = (a) => { const u = new Uint32Array(a.buffer, a.byteOffset, a.byteLength >> 2); let h = 2166136261; for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619); return h >>> 0; };
const state = (t) => `${hash(t.heights)}/${hash(t.surf.subarray(0, t.surf.length & ~3))}/${t.trees.length}/${t.mudPits.length}/${t.pools.length}/${t.roads.length}`;

const T = await new Terrain().generate();
const base = E.snapshotBase(T), pristine = state(T);
const hist = new History(T);
/** One undoable stroke: say where, then change the ground. */
const stroke = (label, rc, fn) => { hist.begin(label); hist.touch(rc); const out = fn(); const e = hist.commit(); if (e && e.rect) E.settle(T, e.rect); return out; };

// Raise: full effect inside the hard core, none outside the radius.
{
  const x = -300, z = 200, before = [T.heightAt(x, z), T.heightAt(x + 4, z), T.heightAt(x + 12.5, z)];
  stroke('raise', E.brushRect(T, x, z, 12), () => E.raise(T, x, z, 12, 0.5, 3));
  const d = [T.heightAt(x, z) - before[0], T.heightAt(x + 4, z) - before[1], T.heightAt(x + 12.5, z) - before[2]];
  check(Math.abs(d[0] - 3) < 1e-3 && Math.abs(d[1] - 3) < 1e-3 && d[2] === 0, `raise: +${d[0].toFixed(2)} m at the centre, +${d[1].toFixed(2)} m inside the core, ${d[2].toFixed(2)} m outside the brush`);
}

// Flatten: repeated passes level the rock garden.
{
  const x = 26, z = 30, spread = () => { let lo = 1e9, hi = -1e9; for (let a = -5; a <= 5; a += 0.5) for (let b = -5; b <= 5; b += 0.5) { const h = T.heightAt(x + a, z + b); lo = Math.min(lo, h); hi = Math.max(hi, h); } return hi - lo; };
  const was = spread();
  stroke('flatten', E.brushRect(T, x, z, 10), () => { for (let i = 0; i < 40; i++) E.flatten(T, x, z, 10, 0.8, 10, 0.25); });
  check(was > 0.3 && spread() < 0.01, `flatten: height spread over 10 m went from ${(was * 100).toFixed(0)} cm to ${(spread() * 100).toFixed(1)} cm`);
  hist.undo(); E.settle(T);
}

// Smooth: takes the sharp edges off the rocks without moving the ground as a whole.
{
  const x = 26, z = 30;
  const stats = () => { let sq = 0, sum = 0, n = 0; for (let a = -5; a <= 5; a += 0.5) for (let b = -5; b <= 5; b += 0.5) { T.sample(x + a, z + b); sq += T.gx * T.gx + T.gz * T.gz; sum += T.h; n++; } return [Math.sqrt(sq / n), sum / n]; };
  const [slope0, mean0] = stats();
  stroke('smooth', E.brushRect(T, x, z, 10), () => { for (let i = 0; i < 20; i++) E.smoothen(T, x, z, 10, 0.8, 0.5); });
  const [slope1, mean1] = stats();
  check(slope1 < slope0 * 0.4 && Math.abs(mean1 - mean0) < 0.05, `smooth: rms slope ${(slope0 * 100).toFixed(0)} % -> ${(slope1 * 100).toFixed(0)} %, mean height moved ${((mean1 - mean0) * 100).toFixed(1)} cm`);
  hist.undo(); E.settle(T);
}

// Roughen: lumps and hollows, no net lift.
{
  const x = 0, z = -30, noise = simplex(31);
  const mean = () => { let s = 0, n = 0; for (let a = -6; a <= 6; a += 0.5) for (let b = -6; b <= 6; b += 0.5) { s += T.heightAt(x + a, z + b); n++; } return s / n; };
  const m0 = mean(), h0 = T.heights.slice();
  const rc = stroke('roughen', E.brushRect(T, x, z, 10), () => E.roughen(T, x, z, 10, 0.7, 0.4, 2, noise));
  let peak = 0; for (let iz = rc[1]; iz <= rc[3]; iz++) for (let ix = rc[0]; ix <= rc[2]; ix++) peak = Math.max(peak, Math.abs(T.heights[iz * T.nv + ix] - h0[iz * T.nv + ix]));
  check(peak > 0.2 && peak <= 0.41 && Math.abs(mean() - m0) < 0.06, `roughen: lumps up to ${(peak * 100).toFixed(0)} cm, mean height moved ${((mean() - m0) * 100).toFixed(1)} cm`);
  hist.undo(); E.settle(T);
}

// Paint.
{
  const x = -300, z = 200;
  stroke('paint', E.brushRect(T, x, z, 6), () => E.paint(T, x, z, 6, SURF.SAND));
  check(T.surface(x, z) === SURF.SAND && T.surface(x + 5, z) === SURF.SAND && T.surface(x + 7, z) !== SURF.SAND, 'paint: sand inside the brush, untouched outside');
}

// Ramp: an even gradient, and the truck can drive up it.
{
  const ax = 70, az = 0, bx = 70, bz = 16, ha = T.heightAt(ax, az), hb = ha + 6.5;
  stroke('ramp', E.segmentRect(T, ax, az, bx, bz, 4.5), () => E.ramp(T, ax, az, ha, bx, bz, hb, 9, 0.7));
  stroke('top', E.brushRect(T, 70, 24, 9), () => { for (let i = 0; i < 60; i++) E.flatten(T, 70, 24, 9, 0.7, hb, 0.3); });
  let worst = 0; const want = 6.5 / 16;
  for (let z = 2; z <= 12; z += 0.5) { T.sample(70, z); worst = Math.max(worst, Math.abs(T.gz - want)); }
  check(worst < 0.01, `ramp: ${(Math.atan(want) * 57.3).toFixed(1)} deg gradient, off by at most ${(worst * 100).toFixed(2)} % along the centre line`);
  const v = new Vehicle(T); v.reset(70, -9, 0); v.drive.transfer = 2; v.drive.lockR = true;
  for (let i = 0; i < 14 / ENV.substep; i++) { if (i % 16 === 0) v.applyDriver(i < 1000 ? 0 : v.kmh > 10 ? 0 : 0.5, 0, 0, 0, 0.016); v.step(ENV.substep); }
  check(v.chassis.pz > 17 && v.chassis.py > hb && !v.upsideDown, `ramp: the truck climbed it in 4L, now at z ${v.chassis.pz.toFixed(1)} m and ${(v.chassis.py - ha).toFixed(1)} m above the start`);
}

// Digging below the water line makes a pond; undo drains it.
{
  const x = -200, z = -260, h = T.heightAt(x, z);
  check(T.fluid(x, z) === 0, `pond: dry ground at ${h.toFixed(1)} m before digging`);
  stroke('dig', E.brushRect(T, x, z, 10), () => E.raise(T, x, z, 10, 0.6, -(h + 1.2)));
  check(T.fluid(x, z) === 1 && T.heightAt(x, z) < -1, `pond: water after digging to ${T.heightAt(x, z).toFixed(1)} m`);
  hist.undo(); E.settle(T);
  check(T.fluid(x, z) === 0 && T.heightAt(x, z) === h, 'pond: undo puts the ground back and the water goes');
  hist.redo(); E.settle(T);
  check(T.fluid(x, z) === 1, 'pond: redo brings it back');
}

// Mud pit.
{
  const x = 75, z = -55, y = T.heightAt(x, z);
  stroke('mud', E.brushRect(T, x, z, 9), () => E.digMudPit(T, x, z, 6, 0.6));
  const deep = y - T.heightAt(x, z), isMud = T.fluid(x, z) === 2 && T.surface(x, z) === SURF.MUD, level = y - T.fluidY;
  check(Math.abs(deep - 0.6) < 0.01 && isMud && Math.abs(level - 0.07) < 1e-6 && T.fluid(x + 7, z) !== 2, `mud pit: ${(deep * 100).toFixed(0)} cm deep, mud inside, none 1 m past the edge`);
  hist.begin('drain'); E.removeMudPit(T, x, z); hist.commit(); T.rebuildFluid();
  check(T.fluid(x, z) !== 2, 'mud pit: drained');
  hist.undo(); T.rebuildFluid();
  check(T.fluid(x, z) === 2, 'mud pit: undo fills it again');
}

// Trees.
{
  let seed = 5; const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const x = -300, z = 230, n0 = T.trees.length;
  hist.begin('clear'); E.removeTrees(T, x, z, 20); hist.commit();
  const cleared = n0 - T.trees.length;
  hist.begin('plant'); const planted = E.plantTrees(T, x, z, 15, 60, MIXED, rand); hist.commit();
  const mine = T.trees.slice(-planted);
  let closest = 1e9; for (const a of mine) for (const b of mine) if (a !== b) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
  const indexed = mine.every((o) => T.treesNear(o.x, o.z).includes(o)), seated = mine.every((o) => Math.abs(o.y - (T.heightAt(o.x, o.z) - 0.3)) < 1e-6);
  check(planted > 15 && closest >= 3 && indexed && seated, `trees: cleared ${cleared}, planted ${planted}, closest pair ${closest.toFixed(1)} m apart, all in the collision grid`);
  hist.undo(); hist.undo();
  check(T.trees.length === n0 && !T.treesEdited, 'trees: two undos restore the wood');
  hist.redo(); hist.redo();
}

// Rocks, logs and the like: put down one by one or scattered, cleared, undone and redone. The list and the squares that the ground query looks in go together.
{
  let seed = 9; const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const x = -300, z = 230, n0 = T.trees.length, out = new Float64Array(3);
  /** What lies there, as the ground query finds it: which things are in the squares, and what they do to the ground. */
  const state = () => { const seen = new Set(); if (T.laid) for (const l of T.laid) if (l) for (const o of l) seen.add(o.of); let sum = 0; for (let i = -40; i <= 40; i++) for (let j = -40; j <= 40; j++) { T.probe(x + i / 4, z + j / 4, out); sum = (sum * 31 + Math.round(out[0] * 1e5)) % 1e9; } return `${T.trees.length} ${seen.size} ${[...seen].reduce((a, o) => a + o.x + o.z + o.r, 0).toFixed(3)} ${sum}`; };
  const steps = [state()], once = (label, fn, rc = null) => { hist.begin(label); if (rc) hist.touch(rc); fn(); const e = hist.commit(); if (e?.rect) E.settle(T, e.rect); steps.push(state()); };
  once('log', () => E.layThing(T, PROP.LOG, ...E.aimThing(PROP.LOG, x - 1, z - 2, x + 2, z + 2, { r: 1, h: 0.3 })));
  const log = T.trees.at(-1);
  once('rock', () => E.layThing(T, PROP.ROCK, ...E.aimThing(PROP.ROCK, x + 4, z, x + 4, z, { r: 0.5, h: 0.3, look: 3 })));
  const rock = T.trees.at(-1);
  once('scatter', () => E.plantTrees(T, x - 6, z, 4, 60, PROP.ROCK, rand, { r: [0.15, 0.3], h: [0.1, 0.2] }));
  const strewn = T.trees.slice(n0 + 2);
  once('dig', () => E.raise(T, x, z, 9, 0.4, -0.7), E.brushRect(T, x, z, 9));
  once('clear the log by its end', () => E.removeTrees(T, x + 1.9, z + 1.9, 0.3));
  once('clear', () => E.removeTrees(T, x - 6, z, 5));
  const back = [], again = []; for (let i = steps.length - 1; i > 0; i--) { const e = hist.undo(); if (e.rect) E.settle(T, e.rect); back.unshift(state()); }
  for (let i = 1; i < steps.length; i++) { const e = hist.redo(); if (e.rect) E.settle(T, e.rect); again.push(state()); }
  const changes = steps.every((s, i) => i === 0 || s !== steps[i - 1]), gone = !T.trees.includes(log) && T.trees.includes(rock) && !T.trees.some((o) => strewn.includes(o) && Math.hypot(o.x - x + 6, o.z - z) < 5);
  check(changes && gone && back.join() === steps.slice(0, -1).join() && again.join() === steps.slice(1).join(), `things: a log, a rock and ${strewn.length} strewn rocks put down, dug under and cleared; every undo and redo brings back the list and the ground query with it`);
  const [ax, az, turn, r, h] = E.aimThing(PROP.LOG, 0, 0, 3, 4, { r: 1, h: 0.3 }), across = E.aimThing(PROP.LOG, 7, 8, 7.1, 8, { r: 1.2, h: 0.3, heading: 1 }), stone = [0, 1, 2, 3, 4, 5].map((look) => E.aimThing(PROP.ROCK, 1, 2, 1, 5, { r: 0.4, h: 0.3, look })), far = E.aimThing(PROP.LOG, 0, 0, 0, 40, { r: 1, h: 0.3 });
  check(Math.abs(ax - 1.5) < 1e-6 && Math.abs(az - 2) < 1e-6 && Math.abs(Math.sin(turn) - 0.6) < 1e-4 && Math.abs(Math.cos(turn) - 0.8) < 1e-4 && Math.abs(r - 2.5) < 1e-6 && Math.abs(h - 0.3) < 1e-6 && across[0] === 7 && Math.abs(across[3] - 1.2) < 1e-6 && Math.abs(Math.sin(across[2]) - Math.cos(1)) < 1e-4
    && stone.every((s, look) => s[0] === 1 && s[1] === 2 && Math.abs(Math.sin(s[2])) < 1e-3 && lookOf(PROPS[PROP.ROCK], s[2]) === look) && Math.abs(far[3] - PROPS[PROP.LOG].size.r[1]) < 1e-6 && strewn.length > 8 && strewn.every((o) => o.r > 0.149 && o.r < 0.451 && o.h > 0.099 && o.h < 0.301),
    `things: a log follows the drag and is as long as it, ${(2 * far[3]).toFixed(0)} m at most; a click lays one across the view; a rock can be turned and stays the same rock; scattered ones keep to the sizes asked for`);
  for (let i = 1; i < steps.length; i++) { const e = hist.undo(); if (e.rect) E.settle(T, e.rect); }
}

// Ruts: wear on the surface, laid along a path, as deep as each surface makes them.
{
  const cx = -200, cz = 300, nv = T.nv, cm = (m) => (m * 100).toFixed(1);
  const all = E.brushRect(T, cx, cz, 34), at = (x, z) => Math.round((z + T.half) * T.inv) * nv + Math.round((x + T.half) * T.inv);
  stroke('road bed', all, () => { E.paint(T, cx, cz, 32, SURF.DIRT); E.paint(T, cx + 12, cz, 5, SURF.MUD); E.paint(T, cx - 12, cz, 5, SURF.ROCK); });
  const bed = T.heights.slice(), path = [];
  for (let x = -26; x <= 26; x++) path.push([cx + x, cz + 3 * Math.sin(x * 0.12)]);
  /** Deepest rut, and the shallowest spot along the two rut lines, over the points of the path from i0 to i1. */
  const depths = (i0, i1) => {
    let deep = 0, shallow = 1e9;
    for (let i = i0; i < i1; i++) for (let u = 0; u < 1; u += 0.25) for (const side of [-1, 1]) {
      const a = path[i], b = path[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), x = a[0] + dx * u - dz / l * 0.8 * side, z = a[1] + dz * u + dx / l * 0.8 * side;
      let d = 0; for (const [ox, oz] of [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]]) { const k = at(Math.floor(x * 2) / 2 + ox, Math.floor(z * 2) / 2 + oz); d = Math.max(d, bed[k] - T.heights[k]); }
      deep = Math.max(deep, d); shallow = Math.min(shallow, d);
    }
    return [deep, shallow];
  };
  hist.begin('ruts'); hist.touch(E.pathRect(T, path));
  const worn = E.ruts(T, path, 0.5), again = E.ruts(T, path, 0.5);
  E.addRoad(T, path); E.settle(T, hist.commit().rect);
  const want = (s) => RUTS[s].depth * Math.round(0.5 * RUT.levels) / RUT.levels;
  const [dirt, dirtMin] = depths(20, 31), [mud, mudMin] = depths(36, 40), [rock] = depths(12, 16), crown = bed[at(cx, cz)] - T.heights[at(cx, cz)];
  check(worn > 300 && again === 0 && Math.abs(dirt - want(SURF.DIRT)) < 1e-4 && Math.abs(mud - want(SURF.MUD)) < 1e-4 && rock === 0,
    `ruts: one road is ${cm(dirt)} cm deep in dirt, ${cm(mud)} cm in mud and absent on rock; laying it again changes nothing`);
  check(dirtMin > 0.75 * dirt && mudMin > 0.75 * mud && crown < 0.5 * dirt, `ruts: unbroken along a bend, never shallower than ${cm(dirtMin)} cm in dirt and ${cm(mudMin)} cm in mud; the crown between them sinks ${cm(crown)} cm`);
  check(T.surface(cx, cz + 0.8) === SURF.DIRT && T.rut > 0.4 && T.surface(cx, cz + 10) === SURF.DIRT && T.rut === 0, `ruts: the surface is still dirt, worn ${(T.surface(cx, cz + 0.8), T.rut * 100).toFixed(0)} % in the rut and not at all beside the road`);

  // A road laid in two strokes, the second carried on from the end of the first, is the same road.
  const whole = [T.heights.slice(), T.surf.slice()];
  hist.undo();
  hist.begin('first half'); hist.touch(E.pathRect(T, path)); E.ruts(T, path.slice(0, 27), 0.5); E.addRoad(T, path.slice(0, 27)); hist.commit();
  const end = E.nearRoad(T, path[26][0] + 1, path[26][1] + 1, 3), lead = T.roads[end.road].slice(-8);
  hist.begin('carried on'); hist.touch(E.pathRect(T, path)); E.ruts(T, lead.concat(path.slice(27)), 0.5, { fade: [false, true] }); E.addRoad(T, path.slice(27), end); E.settle(T, hist.commit().rect);
  let seam = 0, same = true;
  for (let iz = all[1]; iz <= all[3]; iz++) for (let ix = all[0]; ix <= all[2]; ix++) { const k = iz * nv + ix; seam = Math.max(seam, Math.abs(T.heights[k] - whole[0][k])); if (T.surf[k] !== whole[1][k]) same = false; }
  check(end.end === 1 && same && seam < 1e-4 && T.roads[end.road].length === path.length, `roads: carried on from its end, the road is one line of ${T.roads[end.road].length} points and its ruts differ from a road laid in one go by ${(seam * 1e6).toFixed(0)} micrometres`);

  // Painting another surface over a road changes its ruts, and painting the first one back restores them.
  const k = at(cx + 3, Math.round((cz + 3 * Math.sin(0.36) + 0.8) * 2) / 2), d0 = bed[k] - T.heights[k];
  stroke('asphalt', E.brushRect(T, cx + 3, cz, 4), () => E.paint(T, cx + 3, cz, 4, SURF.ASPHALT));
  const d1 = bed[k] - T.heights[k];
  stroke('dirt again', E.brushRect(T, cx + 3, cz, 4), () => E.paint(T, cx + 3, cz, 4, SURF.DIRT));
  const d2 = bed[k] - T.heights[k];
  check(d0 > 0.05 && Math.abs(d1 / d0 - RUTS[SURF.ASPHALT].depth / RUTS[SURF.DIRT].depth) < 0.01 && Math.abs(d2 - d0) < 1e-5, `ruts follow the surface: ${cm(d0)} cm in dirt, ${cm(d1)} cm once painted asphalt, ${cm(d2)} cm as dirt again`);

  // Grading works on the ground under the ruts: flattened ground is level and the ruts are still in it.
  stroke('flatten', E.brushRect(T, cx + 3, cz, 6), () => { for (let i = 0; i < 60; i++) E.flatten(T, cx + 3, cz, 6, 0.9, 30, 0.3); });
  const off = at(cx + 3, cz + 4.5);
  check(Math.abs(30 - T.heights[off]) < 1e-3 && Math.abs(30 - T.heights[k] - d0) < 1e-3, `ruts ride on the ground: flattened to 30 m, the ground beside the road is at ${T.heights[off].toFixed(3)} m and the rut is still ${cm(30 - T.heights[k])} cm deep`);
  hist.undo(); E.settle(T);

  // Filling the ruts in gives the road bed back, and a road without ruts is no road.
  const roads = T.roads.length;
  hist.begin('fill'); hist.touch(all); E.fillRuts(T, cx, cz, 34); const pruned = E.pruneRoads(T, all); E.settle(T, hist.commit().rect);
  let left = 0; for (let iz = all[1]; iz <= all[3]; iz++) for (let ix = all[0]; ix <= all[2]; ix++) { const j = iz * nv + ix; left = Math.max(left, Math.abs(T.heights[j] - bed[j])); if (T.surf[j] > 7) left = 1; }
  check(left < 1e-4 && pruned && T.roads.length === roads - 1, `fill: the road bed is back to within ${(left * 1e6).toFixed(0)} micrometres and the road is off the list`);
  hist.undo(); E.settle(T);
  check(T.roads.length === roads && T.surface(cx, cz + 0.8) === SURF.DIRT && T.rut > 0.4, 'fill: undo brings the ruts and the road back');
}

// Puddles and pools: a sag in a rutted road filled a little and then to the brim, a basin dug on a slope with mud under its water, and drained. Undo and redo bring back the water with the ground.
{
  const cx = -200, cz = 300, x = cx + 3, crown = cz + 3 * Math.sin(0.36), [px, pz] = [cx - 62, cz], spots = [[x, crown - 0.8], [x, crown + 0.8], [x, crown], [px, pz]], cm = (m) => `${(m * 100).toFixed(0)} cm`, pools = T.pools.length;
  const deep = ([a, b]) => Math.max(0, T.poolLevel(a, b) - T.heightAt(a, b)), see = () => `${T.pools.length} ${T.mudPits.length} ${spots.map((p) => `${T.heightAt(...p).toFixed(3)} ${cm(deep(p))}`).join()}`, log = [see()], settled = (e) => { if (e?.rect) E.settle(T, e.rect); else T.rebuildFluid(); return see(); };
  const once = (label, rc, fn) => { hist.begin(label); if (rc) hist.touch(rc); const out = fn(); log.push(settled(hist.commit())); return out; };
  once('sag', E.brushRect(T, x, crown, 7), () => { for (let i = 0; i < 60; i++) E.flatten(T, x, crown, 7, 0.9, 20, 0.3); E.raise(T, x, crown, 5, 0.2, -0.12); });
  const low = T.heightAt(...spots[0]), little = once('fill', null, () => E.fillPool(T, ...spots[0], low + 0.03)), one = spots.slice(0, 3).map(deep), full = once('fill the other rut', null, () => E.fillPool(T, ...spots[1], low + 5)), both = spots.slice(0, 3).map(deep), two = T.pools.length, again = once('fill the first again', null, () => E.fillPool(T, ...spots[0], low + 4));
  check(Math.abs(little - low - 0.03) < 1e-9 && Math.abs(one[0] - 0.03) < 1e-6 && one[1] === 0 && one[2] === 0 && full < 20 && full > low + 0.05 && both.every((d) => d > 0.01) && two === pools + 2 && again === full && T.pools.length === pools + 1,
    `fill: 3 cm over the lowest point of a sag in a road stay in the one rut (${one.map(cm).join(', ')} in it, in the other and on the crown); asked for 5 m in the other, the water covers all three (${both.map(cm).join(', ')}) and stops ${cm(20 - full)} below the road beyond; filled again, one pool takes the place of both`);
  T.sample(px, pz); const h = T.h, slope = Math.atan(Math.hypot(T.gx, T.gz)) * 57.3, was = T.pools, none = [E.fillPool(T, px, pz, h + 0.3), E.fillPool(T, 9999, 0, 50), E.fillPool(T, px, pz, NaN)], kept = T.pools === was;
  once('pool', E.brushRect(T, px, pz, 9), () => E.digPool(T, px, pz, 5, 0.4, 0.3)); const top = T.poolLevel(px, pz), pit = T.fluid(px, pz), mud = T.fluidY, bottom = T.heightAt(px, pz), side = T.fluid(px + 4.4, pz), sideY = T.fluidY;
  T.pools.at(-1).y = 1e3; T.rebuildPools(); const brim = T.poolLevel(px, pz); T.pools.at(-1).y = top; T.rebuildPools();
  // In the middle of a road the ruts would let the water out, so they end at the basin's rim and go on behind it.
  const [rx, rz] = [cx + 20, cz + 3 * Math.sin(2.4)], road = T.heightAt(rx, rz), worn = (d) => (T.surface(rx + d, cz + 3 * Math.sin((20 + d) * 0.12) + 0.8), T.rut), ran = worn(0); once('pool in a road', E.brushRect(T, rx, rz, 6), () => E.digPool(T, rx, rz, 2.5, 0.3)); const inRoad = T.poolLevel(rx, rz) - road;
  check(ran > 0.4 && worn(0) === 0 && worn(-4) > 0.4 && Math.abs(inRoad + 0.01) < 2e-4, `pool: dug in the middle of a rutted road it holds its water, 1 cm under the crown (${cm(-inRoad)}): the ruts end at its rim and go on behind it`);
  check(slope > 3 && none.every((y) => y === null) && kept && Math.abs(top - h + 0.01) < 2e-4 && Math.abs(brim - h + 0.01) < 1e-4 && pit === 2 && Math.abs(top - mud - 0.4) < 1e-6 && Math.abs(mud - bottom - 0.3) < 0.01 && side === 1 && sideY === top && T.surface(px, pz) === SURF.MUD,
    `pool: a slope of ${slope.toFixed(0)}° holds no water, and nothing is changed by trying; a basin dug there has its rim ${cm(brim + 0.01 - top)} over the water all round, and in the middle ${cm(top - mud)} of water over ${cm(mud - bottom)} of mud: there a wheel feels the mud, nearer the rim the water`);
  const drained = once('drain', null, () => E.drainPool(T, px + 3, pz)), dry = E.drainPool(T, px, pz), left = [deep(spots[3]), T.fluid(px, pz)], undone = [], redone = [];
  for (let i = log.length - 1; i > 0; i--) undone.unshift(settled(hist.undo())); for (let i = 1; i < log.length; i++) redone.push(settled(hist.redo()));
  check(drained && !dry && left.join() === '0,2' && undone.join('|') === log.slice(0, -1).join('|') && redone.join('|') === log.slice(1).join('|') && new Set(log).size === log.length, `pools: drained, the water goes and the mud stays; undo and redo bring back each of the ${log.length - 1} steps with its ground and its water`);
  settled(hist.undo());   // the pool stays for the checks below: it goes into the record, and is undone with everything else
}

// digPool leaves no pool behind that holds no water, and no old mud over the new water. A pool that ran dry later can be taken out, though nothing shows where it is.
{
  const pad = (cell = 0.5) => { const t = Terrain.flat({ size: 64, cell, level: 10, surface: SURF.DIRT }); E.settle(t); return t; }, dug = (t, ...a) => { const rc = E.digPool(t, ...a); if (rc) E.settle(t, rc); return rc; }, cm = (m) => `${(m * 100).toFixed(0)} cm`, water = (t, x, z) => { const f = t.fluid(x, z); return [f, t.fluidY - t.heightAt(x, z)]; };
  const refused = {}, fine = {};
  for (const [name, x, z, r, y] of [['in the outermost cells', 31.9, 0, 3, 10], ['off the ground', 34, 0, 3, 10], ['over the edge', 0, -30, 3, 10], ['narrower than the grid', 0.2, 0.3, 0.3, 10], ['too wide', 0, 0, 28.5, 10], ['no number', NaN, 0, 3, 10], ['in the water at 0 m', 0, 0, 3, 0.005]]) {
    const t = pad(), add = y - 10; for (let k = 0; k < t.heights.length; k++) t.heights[k] += add; E.settle(t); const was = hash(t.heights), list = t.pools; if (dug(t, x, z, r, 0.4) !== null || hash(t.heights) !== was || t.pools !== list) refused[name] = t.pools.length; }
  for (const cell of [0.25, 0.5, 1]) for (const [i, r] of [1.5 * cell, 2 * cell, 5, Math.sqrt(2500 / Math.PI) - cell * Math.SQRT1_2 - 1e-6].entries()) for (const at of [0, 0.31, 0.77]) { const t = pad(cell); dug(t, at * cell, (1 - at) * cell, r, 0.1); if (Math.abs(t.poolLevel(at * cell, (1 - at) * cell) - 9.99) > 2e-4) fine[`${r.toFixed(2)} m on a grid of ${cell} m`] = t.poolLevel(at * cell, (1 - at) * cell); }
  check(!Object.keys(refused).length && !Object.keys(fine).length, `pool: where its water could not stand none is dug and the ground stays as it is${Object.keys(refused).length ? `, but one was: ${Object.keys(refused).join(', ')}` : ''}; from the narrowest to the widest it may be, each holds its water 1 cm under the rim${Object.keys(fine).length ? `, but not ${JSON.stringify(fine)}` : ''}`);
  const pits = [[0, 0, 3, 5, 0], [0, 0, 10, 3, 6], [3, 0, 2, 5, 0]].map(([px, pz, pr, r, x]) => { const t = pad(); E.settle(t, E.digMudPit(t, px, pz, pr, 0.6)); E.settle(t, E.digMudPit(t, -20, -20, 3, 0.6)); dug(t, x, 0, r, 0.6); return [...water(t, x, 0), ...water(t, px || x, pz), t.mudPits.length, t.fluid(-20, -20)]; });
  const twice = pad(); dug(twice, 0, 0, 5, 0.4, 0.3); dug(twice, 0, 0, 5, 0.4, 0.3); const under = twice.fluid(0, 0) === 2 && twice.mudPits.length === 1 ? twice.poolLevel(0, 0) - twice.fluidY : 0;
  check(pits.every(([f, d, g, , n, other]) => f === 1 && Math.abs(d - 0.6) < 0.02 && g === 1 && n === 1 && other === 2) && under > 0.39, `pool: dug where a mud pit is, it takes the place of that pit: ${pits.map(([f, d]) => `${cm(d)} of ${f === 1 ? 'water' : 'mud'}`).join(', ')} where 60 cm of water were asked for; a pit elsewhere stays. Dug twice with mud, only the new mud is left, ${cm(under)} under the water`);
  const t = pad(), hist2 = new History(t), bank = E.segmentRect(t, 0, 0, 32, 0, 1); dug(t, 0, 0, 3, 0.4); dug(t, -15, 0, 3, 0.4); E.block(t, 0, 0, 32, 0, 2, 9); E.settle(t, bank); const cut = t.poolLevel(0, 0), pools = t.pools;
  const far = E.drainPool(t, 5, 0, 4), kept = t.pools === pools; hist2.begin('drain'); const near = E.drainPool(t, 3, 0, 4), left = t.pools.map((p) => p.x).join(), wet = t.poolLevel(-15, 0); hist2.commit(); hist2.undo(); t.rebuildFluid(); const back = t.pools.length, own = E.drainPool(t, 0, 0), beside = E.drainPool(t, -15, 1), none = t.pools.length;
  t.pools = Array.from({ length: 255 }, (_, i) => ({ x: i / 10 - 12, z: 20, y: 9.9 })); t.rebuildPools(); const full = [E.digPool(t, 0, -15, 3, 0.4), E.drainPool(t, 0, 20, 1), t.pools.length, !!dug(t, 0, -15, 3, 0.4), t.poolLevel(0, -15) > 9];
  const old = pad(); old.pools = [{ x: 0.5, z: 0, y: 12 }, { x: 20, z: 0, y: 12 }]; old.rebuildPools(); dug(old, 0, 0, 3, 0.4);
  check(cut === -Infinity && !far && kept && near && left === '-15' && wet > 9 && back === 2 && own && beside && none === 0 && full[0] === null && full[1] && full[2] < 240 && full[3] && full[4] && old.pools.length === 2 && Math.abs(old.poolLevel(0, 0) - 9.99) < 2e-4,
    `drain: a pool whose rim was cut holds no water (${cut}) and is taken out from 3 m away with a reach of 4 m (${near}), not from 5 m (${far}), and from its own spot without any (${own}); the full one beside it stays (${left}), and undo brings it back (${back}). With 255 dry ones no pool can be dug until some are taken out (${full.join(', ')}), and one in the way of a new basin goes (${old.pools.length} left, water at ${old.poolLevel(0, 0).toFixed(2)} m)`);
}

// Water alone is a change: a hollow of the generated ground filled, and nothing else touched. A record that counted as empty would not be saved, and the water would be gone the next time.
{
  const make = () => { const t = Terrain.flat({ size: 64, cell: 0.5, level: 10, surface: SURF.DIRT }); E.raise(t, 5, 5, 4, 0.3, -0.5); E.settle(t); return t; }, t = make(), base = E.snapshotBase(t), before = E.isEmpty(E.collectEdits(t, base)), level = E.fillPool(t, 5, 5, 9.8);
  const edits = E.collectEdits(t, base), empty = E.isEmpty(edits), again = make(); E.applyEdits(again, E.decode(E.encode(edits)));
  check(before && level === 9.8 && edits.tiles.length === 0 && !empty && again.poolLevel(5, 5) === 9.8, `save: a hollow filled and no ground changed (${edits.tiles.length} tiles) is ${empty ? 'taken for no change at all, so it would not be saved. See isEmpty in src/terrainEdit.js' : 'a change'}, and its water is back from the file at ${again.poolLevel(5, 5)} m`);
}

// The saved record, written out and laid over a freshly generated world, gives the same world.
{
  const edits = E.collectEdits(T, base), file = E.encode(edits), back = E.decode(file);
  const T2 = await new Terrain().generate();
  const stale = E.isStale(back, E.snapshotBase(T2));
  E.applyEdits(T2, back);
  let worst = 0; for (let k = 0; k < T.heights.length; k++) worst = Math.max(worst, Math.abs(T.heights[k] - T2.heights[k]));
  let surfSame = true; for (let k = 0; k < T.surf.length; k++) if (T.surf[k] !== T2.surf[k]) { surfSame = false; break; }
  const treesSame = T.trees.length === T2.trees.length && T.trees.every((o, i) => Math.abs(o.x - T2.trees[i].x) < 1e-3 && Math.abs(o.y - T2.trees[i].y) < 1e-3 && o.kind === T2.trees[i].kind);
  let fluidSame = true; for (let k = 0; k < T.fmask.length; k++) if (T.fmask[k] !== T2.fmask[k]) { fluidSame = false; break; }
  const roadsSame = T2.roads.length === T.roads.length && T2.roads.every((P, i) => P.length === T.roads[i].length && P.every((p, j) => Math.hypot(p[0] - T.roads[i][j][0], p[1] - T.roads[i][j][1]) < 0.01));
  const poolsSame = T.pools.length === base.pools.length + 3 && T2.pools.length === T.pools.length && T.pools.every((p, i) => p.x === T2.pools[i].x && p.y === T2.pools[i].y && Math.abs(T2.poolLevel(p.x, p.z) - T.poolLevel(p.x, p.z)) < 1e-4);
  check(!stale && worst < 1e-4 && surfSame && treesSame && fluidSame && roadsSame && poolsSame && T2.mudPits.length === T.mudPits.length,
    `save: ${edits.tiles.length} of ${E.tilesAcross(T) ** 2} tiles, ${(file.byteLength / 1024).toFixed(0)} KB; reloaded world differs by at most ${(worst * 1e6).toFixed(1)} micrometres, same surfaces, ruts, ${T2.roads.length} roads, trees, water, ${T2.pools.length} pools and mud`);
  check(edits.roads.length === 3 && E.collectEdits(T2, E.snapshotBase(T2)).roads === null, 'save: the roads go into the record when they differ from the generated ones, and only then');
  // The world as it was before its trails had puddles: a terrain saved on that one still loads, with the water of the trails in it, and is known to be older.
  const older = E.decode(E.encode({ ...edits, pools: null, probe: [...edits.probe.slice(0, -1), 4] })), T3 = await new Terrain().generate(), now = E.snapshotBase(T3);
  E.applyEdits(T3, older);
  const kept = T3.pools.filter((p) => T3.poolAt(p.x, p.z) !== 0).length;
  check(E.isStale(older, now) && T3.pools.length > 10 && kept === T3.pools.length && T3.roads.length === T.roads.length, `save: a terrain saved before there were puddles on the trails ${E.isStale(older, now) ? 'is known to be older' : 'is taken for one of this world, so nobody is told to look at it: raise GENERATOR in src/terrainEdit.js'}, and loads with ${kept} of the ${T3.pools.length} waters of the trails in place`);
  // The same with a pool and a mud pit of the player's own in it: those come beside the ones on the trails, not in their place.
  {
    const own = (list, had) => list.filter((p) => !had.some((q) => q.x === p.x && q.z === p.z)), pits = now.mudPits.slice(1), [px, pz] = [pits[0].x, pits[0].z], near = (t) => { let n = 0; for (let k = 0; k < t.mud.length; k++) if (t.mud[k] && Math.hypot((k % t.nv) * t.cell - t.half - px, Math.floor(k / t.nv) * t.cell - t.half - pz) < 14) n++; return n; };
    E.restoreBase(T3, now); E.settle(T3); const mud = near(T3), rc = E.digPool(T3, 0, -150, 4, 0.3); E.digMudPit(T3, 20, -150, 4, 0.4); E.raise(T3, px, pz, 14, 0, 1e-3);   // and the ground by a pool on a trail touched, so that what the file says of it is laid over the pool
    const e = E.collectEdits(T3, now), record = (n) => E.decode(E.encode({ ...e, probe: [...now.probe.slice(0, -1), n], tiles: e.tiles.map((x) => ({ ...x, m: null })), pools: own(T3.pools, now.pools), mudPits: [now.mudPits[0], ...own(T3.mudPits, now.mudPits)] })), file = record(4);
    const load = (r) => { E.restoreBase(T3, now); E.applyEdits(T3, r); return [T3.pools.filter((p) => T3.poolAt(p.x, p.z) !== 0).length, pits.filter((p) => T3.fluid(p.x, p.z) && T3.mudPits.some((q) => q.x === p.x && q.z === p.z)).length, T3.mudPits.length, near(T3)]; };
    const [wet, soft, all, left] = load(file), both = T3.poolAt(0, -150) !== 0 && T3.mudPits.some((p) => p.x === 20 && p.z === -150), [todays] = load(record(now.probe.at(-1)));
    const good = rc && file.pools.length === 1 && file.mudPits.length === 2 && both && wet === now.pools.length + 1 && soft === pits.length && all === now.mudPits.length + 1 && mud > 20 && left === mud && todays === 1;
    check(good,
      `save: an older terrain with a pool and a mud pit of its own has both (${both}), and beside them ${wet - 1} of the ${now.pools.length} waters of the trails, the mud in ${soft} of their ${pits.length} pools and ${left} of ${mud} muddy points in the ruts by one; one of today's world has only what it lists (${todays} pool)${good ? '' : '. See applyEdits in src/terrainEdit.js'}`);
  }
  const other = E.snapshotBase(await new Terrain({ seed: 77 }).generate());
  check(E.isStale(back, other), 'save: a record made on another generated world is recognised as such');
}

// Export and Import: the packed file, and the same wrapped in JSON, both read back.
{
  const S = await import('../src/editor/store.js');
  const edits = E.collectEdits(T, base), bin = await S.toFile(edits), text = await S.toJsonText(edits);
  const a = await S.fromFile(bin), b = await S.fromFile(new Blob([text]));
  const same = (x) => x.tiles.length === edits.tiles.length && x.tiles.every((t, i) => t.id === edits.tiles[i].id && hash(t.dh) === hash(edits.tiles[i].dh) && hash(t.s) === hash(edits.tiles[i].s)) && x.trees.length === edits.trees.length;
  check(same(a) && same(b), `files: packed ${(bin.size / 1024).toFixed(0)} KB, as JSON ${(text.length / 1024).toFixed(0)} KB; both read back identical`);
}

// Bad files are refused with a message a person can act on.
{
  const said = (buf) => { try { E.decode(buf); return ''; } catch (e) { return e.message; } };
  const good = E.encode(E.collectEdits(T, base));
  const a = said(new TextEncoder().encode('hello, not a terrain').buffer), b = said(good.slice(0, good.byteLength - 5000));
  check(/not a Low Range terrain file/.test(a) && /cut short or damaged/.test(b), `bad files: "${a.slice(0, 38)}…" and "${b.slice(0, 44)}…"`);
  // A header is looked at for its length before it is read: a small file can hold a very long one. A player's own ground with roads side by side all over, 2 m apart with a point for every metre, still opens: no pad has more.
  const headed = (n) => { const x = new ArrayBuffer(8 + n), v = new DataView(x), text = new TextEncoder().encode('{"format":"low-range-terrain","version":1,"tile":64,"tiles":[],"x":['); new Uint8Array(x, 8).fill(0x20); new Uint8Array(x, 8).set(text); new Uint8Array(x).set([0x30, 0x5d, 0x7d], x.byteLength - 3); v.setUint32(0, 0x3154524c, true); v.setUint32(4, n, true); return x; };
  const parse = JSON.parse; let read = 0, long; JSON.parse = (...a) => { read++; return parse(...a); }; try { long = said(headed(11e6)); } finally { JSON.parse = parse; }
  const roads = Array.from({ length: 256 }, (_, i) => Array.from({ length: 512 }, (_, k) => [i * 2 - 255.99, k - 255.99])), full = E.encode({ seed: 1, probe: [], tiles: [], trees: null, mudPits: null, pools: null, roads }), size = new DataView(full).getUint32(4, true), back = E.decode(full).roads;
  check(!read && /list of roads, mud pits and pools is 11\.0 MB long, and 10\.0 MB is the most\. If it is yours, take some of them out/.test(long) && back.length === 256 && back[255][511][1] === 255.01, `bad files: a header of 11 MB is ${read ? 'read, though no ground needs one so long. See decode in src/terrainEdit.js' : `refused unread ("${long.slice(0, 60)}…")`}; one of ${(size / 1e6).toFixed(1)} MB, with roads all over the largest pad, opens`);
}

// The map shows water at any height: a pool as wide as it is, a puddle smaller than one of its points as a dot, one that holds no water not at all.
{
  const t = Terrain.flat({ size: 512, cell: 0.5, level: 10, surface: SURF.GRASS }), dots = []; for (const [x, r] of [[0, 20], [-100, 0.8]]) { E.digPool(t, x, 50, r, 0.3); t.rebuildFluid(); } t.pools = t.pools.concat({ x: 100, z: 0, y: 12 }); t.rebuildFluid();
  globalThis.window = {}; const { Editor } = await import('../src/editor/editor.js'); delete globalThis.window;   // the modules of the page look at it once
  let image; const canvas = { createImageData: (w, h) => (image = { data: new Uint8ClampedArray(4 * w * h) }), putImageData() {}, beginPath() {}, fill() {}, arc: (x, y, r) => dots.push([x, y, r]) };
  Editor.prototype._drawMap.call({ terrain: t, mapBase: { width: 256, getContext: () => canvas }, _drawMarks() {} });
  const at = (x, z) => { const u = Math.floor((256 - x) / 2), v = Math.floor((256 - z) / 2); return [...image.data.slice(4 * (256 * v + u), 4 * (256 * v + u) + 3)]; }, wet = ([r, , b]) => b > 2 * r;
  check(wet(at(0, 50)) && wet(at(15, 50)) && !wet(at(24, 50)) && !wet(at(100, 0)) && dots.some(([x, y, r]) => Math.hypot(x - 178, y - 103) < 0.6 && r >= 1) && dots.every(([x]) => Math.abs(x - 78) > 2), `map: a pool of 20 m is seen (${at(0, 50)} on grass of ${at(24, 50)}), and so is a puddle of 0.8 m, less than one point of the map (${dots.length} dots); a pool without water is not`);
}

// Mud in a rut that stands higher than the water of a pool is mud on the map too. And the eye stays over murky water, which is not seen from below.
{
  const t = Terrain.flat({ size: 128, cell: 0.25, level: 10, surface: SURF.DIRT }), line = Array.from({ length: 41 }, (_, i) => [0, i - 20]); E.ruts(t, line, 1); E.layMudAlong(t, line, { depth: 0.12, thin: 0.6 }); t.rebuildFluid(); for (const x of [-0.75, 0.75]) E.fillPool(t, x, 0, 9.94);
  E.digPool(t, 40, 0, 15, 5); t.rebuildFluid();
  globalThis.window = {}; const { Editor } = await import('../src/editor/editor.js'); delete globalThis.window;
  let image; const canvas = { createImageData: (w, h) => (image = { data: new Uint8ClampedArray(4 * w * h) }), putImageData() {}, beginPath() {}, fill() {}, arc() {} };
  Editor.prototype._drawMap.call({ terrain: t, mapBase: { getContext: () => canvas }, _drawMarks() {} });
  let mud = 0, blue = 0; for (let v = 100; v < 156; v++) for (let u = 120; u < 137; u++) { const [r, , b] = image.data.slice(4 * (256 * v + u)), k = Math.round(t.n - (v + 0.5) * t.n / 256) * t.nv + Math.round(t.n - (u + 0.5) * t.n / 256); if (t.pooled[k] && t.fluid((k % t.nv) / 4 - 64, Math.floor(k / t.nv) / 4 - 64) === 2) { mud++; if (b > 2 * r) blue++; } }
  const at = { terrain: t, cam: { x: 40, z: 0, y: 5, yaw: 0, pitch: 0.05, dist: 8 }, target: new THREE.Vector3(), camera: new THREE.PerspectiveCamera() }; for (let i = 0; i < 200; i++) Editor.prototype._place.call(at, 0.05);
  const over = at.camera.position.y - t.poolLevel(40, 0);
  check(mud > 20 && !blue && over > 1.4, `pools: ${blue} of ${mud} spots of the map with mud over the water are drawn as water, and over a pool 5 m deep the eye is ${over.toFixed(1)} m over it`);
}

// The Water tool: what a click fills, or why it does not. On a pad at 10 m, and on ground where the water has a way out.
const road = (x, a, b) => Array.from({ length: b - a + 1 }, (_, i) => [x, a + i]);
/** Uneven ground: lumps up to `amp` metres high, a few metres wide. */
const lumpy = (t, amp) => { const N = simplex(3); for (let k = 0; k < t.heights.length; k++) t.heights[k] += amp * N((k % t.nv) * 0.1, Math.floor(k / t.nv) * 0.1); };
{
  const pad = (fn, opts) => { const t = Terrain.flat({ size: 128, cell: 0.25, level: 10, surface: SURF.GRAVEL, ...opts }); fn?.(t); E.settle(t); return t; };
  const fill = (t, x, z, depth) => { const was = t.pools, o = W.fillAt(t, x, z, depth); return { ...o, kept: t.pools === was, says: o.why ? W.NONE[o.why] : W.waterText(t, [o.pool], o.limit) }; };
  // A bowl 3 m wide and 30 cm deep. The pointer is on its side, and the water comes over its lowest point.
  const t = pad((q) => E.raise(q, 5, 5, 3, 0, -0.3)), low = t.heightAt(5, 5), a = fill(t, 6.5, 5, 0.08), level = t.poolLevel(5, 5), again = fill(t, 5, 5, 0.08), brim = fill(t, 5, 5, 1), top = t.poolLevel(5, 5), less = fill(t, 5, 5, 0.05), one = t.pools.length;
  let area = 0; for (let k = 0; k < t.heights.length; k++) if (t.heights[k] < low + 0.08 - 1e-6) area += t.cell ** 2;
  check(Math.abs(level - low - 0.08) < 6e-4 && a.says === `Water 8 cm deep over ${area.toFixed(1)} m²` && again.kept && !again.changed && Math.abs(top - 9.99) < 1e-6 && brim.limit === 'rim' && /^Water 29 cm deep over .* over the rim\.$/.test(brim.says) && Math.abs(t.poolLevel(5, 5) - low - 0.05) < 6e-4 && less.changed && one === 1,
    `water: a click on the side of a bowl fills it from its lowest point ("${a.says}"), a second one changes nothing, 1 m is more than it holds ("${brim.says}"), and 5 cm lower it again; there is one pool all the while (${one})`);
  // A dimple in the side of a bowl. What it can hold it holds; more than that goes to the bowl. A bowl beside a deeper one does not run over into it.
  const d = pad((q) => { E.raise(q, 0, 0, 8, 0, -1); E.raise(q, 5, 0, 1, 0, -0.25); }), dimple = fill(d, 5, 0, 0.05), at = d.pools[0], inDimple = d.poolLevel(at.x, at.z) - d.heightAt(at.x, at.z), bowl = fill(d, 5, 0, 0.3), inBowl = d.poolLevel(0, 0) - d.heightAt(0, 0), both = d.pools.length;
  check(Math.abs(inDimple - 0.05) < 1e-3 && Math.hypot(at.x - 5, at.z) < 1 && dimple.limit === null && Math.abs(inBowl - 0.3) < 1e-3 && bowl.limit === null && both === 2, `water: 5 cm stay in a dimple in the side of a bowl (${(inDimple * 100).toFixed(1)} cm), 30 cm are more than it holds and stand in the bowl (${(inBowl * 100).toFixed(1)} cm)`);
  // Where there is none. Each case with what the tool says of it, and nothing is changed.
  const lean = (q) => { for (let k = 0; k < q.heights.length; k++) q.heights[k] += 0.05 * ((k % q.nv) * q.cell - 64); }, ditch = (q) => { E.raise(q, 2.2, 0, 4, 0, -0.07); E.block(q, 0, 20, 0, 64, 20, 8); }, ruts = (q) => { ditch(q); E.ruts(q, road(0, -10, 23), 1); }, muddy = (q) => { ruts(q); E.layMudAlong(q, road(0, -10, 23), { depth: 0.12, thin: 0.6 }); };
  const held = fill(pad(ditch), 2.2, 0, 0.3), cases = [['level ground', pad(), 0.1, 'level'], ['level ground, a little uneven', pad((q) => lumpy(q, 0.004)), 0.1, 'level'], ['a slope', pad(lean), 0.1, 'open'], ['a hollow with a rut out of it', pad(ruts), 0.3, 'rut'], ['the same with mud in the rut', pad(muddy), 0.3, 'rut'],
    ['a bowl of 60 m, on its side', pad((q) => E.raise(q, 2.2, 0, 38, 0.9, -1)), 0.1, 'wide', 36], ['a pond at 0 m', pad((q) => E.raise(q, 2.2, 0, 5, 0.3, -2), { level: 1 }), 0.3, 'sea'],
    ['a river at 0 m, 1 m deep', pad((q) => E.block(q, 2.2, -64, 2.2, 64, 8, -1), { level: 1 }), 1.3, 'river'], ['a pond at 0 m, 3 m deep', pad((q) => E.raise(q, 2.2, 0, 8, 0.3, -4), { level: 1 }), 2, 'deep'],
    ['a mud pit whose rim is cut to below its mud', pad((q) => { E.digMudPit(q, 2.2, 0, 4, 0.6); E.block(q, 5, 0, 64, 0, 1.5, 9.8); }), 0.3, 'mud'], ['the outermost cells', pad(), 0.1, 'edge', 61.7]];
  const none = cases.map(([name, q, depth, why, dx = 0]) => { const f = fill(q, 2.2 + dx, 0, depth); return f.why === why && f.kept && q.pooled === null && /\. (Dig|Fill|Set|Click|Dam|Raise|Drain)/.test(f.says) ? null : `${name}: ${f.why || f.says}, not ${why}`; }).filter(Boolean);
  check(!none.length && held.pool && held.limit === 'rim', `water: where none holds it says why and what to do, and nothing changes: ${none.length ? `but not on ${none.join('; ')}` : cases.map(([name, , , why]) => `${name} (${why})`).join(', ')}. Without the rut the hollow holds: "${held.says}"`);
}

// Over mud the depth counts from the top of the mud, as Pool counts it, and what the tool says is what is seen: measured here from what stands at each spot.
{
  const make = (fn) => { const t = Terrain.flat({ size: 128, cell: 0.25, level: 10, surface: SURF.DIRT }); fn(t); E.settle(t); return t; };
  /** The water over the mud, or over bare ground: how deep at most, cm, and over how many m². */
  const seen = (t) => { let deep = 0, n = 0; for (let k = 0; k < t.heights.length; k++) { const x = (k % t.nv) * t.cell - 64, z = Math.floor(k / t.nv) * t.cell - 64, y = t.pooled?.[k] ? t.poolY[t.pooled[k]] : -Infinity; if (y === -Infinity) continue; const d = y - Math.max(t.heights[k], t.mud[k] ? E.mudAt(t, k)[0] : -Infinity, ...t.mudPits.map((p) => (Math.hypot(x - p.x, z - p.z) < p.rx ? p.y : -Infinity))); if (d > 0) { deep = Math.max(deep, d); n++; } } return [Math.round(deep * 100), n * t.cell ** 2]; };
  const pit = make((q) => E.digMudPit(q, 0, 0, 4, 0.6)), pool = make((q) => E.digPool(q, 0, 0, 4, 0.4, 0.3)), rutted = (q) => { E.ruts(q, road(0, -20, 20), 1); E.layMudAlong(q, road(0, -20, 20), { depth: 0.05, thin: 0.6 }); }, ruts = make(rutted), click = make(rutted), cutPit = make((q) => { E.digMudPit(q, 0, 0, 4, 0.6); E.block(q, 3, 0, 64, 0, 1.5, 9.8); });
  const said = [], wrong = [], look = (name, t, pools, want, limit) => { const says = W.waterText(t, pools, limit), [deep, area] = seen(t); said.push(`${name} "${says}"`); if (deep !== want || !says.includes(`${deep} cm deep`) || !says.includes(`${area < 10 ? area.toFixed(1) : Math.round(area)} m²`)) wrong.push(`${name}: ${deep} cm over ${area.toFixed(1)} m² are seen, ${want} cm were to be, and it says "${says}"`); };
  const byClick = (name, t, x, depth, want) => { const f = W.fillAt(t, x, 0, depth); if (f.pool) look(name, t, [f.pool], want, f.limit); else wrong.push(`${name}: ${f.why}`); return f; };
  byClick('mud pit', pit, 0, 0.08, 6); const list = pool.pools, same = byClick('pool with mud, as deep as it is', pool, 0, 0.4, 40), kept = !same.changed && pool.pools === list; byClick('the same, 8 cm', pool, 0, 0.08, 8); byClick('muddy rut', click, 0.75, 0.04, 4);
  const pour = W.newPour(ruts); W.fillAlong(ruts, 0, -18, 0, 18, 2, 0.04, pour); look('a drag along muddy ruts', ruts, [...pour.pools], 4);
  const none = W.newPour(cutPit), laid = W.fillAlong(cutPit, -5, 0, 1, 0, 2, 0.08, none), low = E.fillPool(cutPit, 0, 0, 9.7), hidden = W.waterText(cutPit, cutPit.pools);
  check(!wrong.length && kept && !laid && none.mud && low === 9.7 && /mud stands higher and hides it\. Click with Fill/.test(hidden), `water over mud: ${wrong.length ? wrong.join('; ') : said.join(', ')}; a click with the depth a pool has changes nothing (${kept}); a drag puts none under the mud (${!laid}), and of water that is there it says "${hidden}"`);
}

// Up to the ring. The edge of the water is where its level cuts the sides of the ground's triangles between a wet and a dry corner.
{
  const pad = (cell, fn) => { const t = Terrain.flat({ size: 128, cell, level: 10, surface: SURF.DIRT }); fn?.(t); E.settle(t); return t; }, cm = (m) => `${(m * 100).toFixed(0)} cm`;
  /** How far from (x, z) the edge of the water at (px, pz) is: [nearest, farthest], metres. */
  const edge = (t, x, z, px = x, pz = z) => {
    const id = t.poolAt(px, pz), H = t.heights, y = t.poolY[id], out = [Infinity, -Infinity]; if (!id) return [NaN, NaN];
    for (const k of t.poolWet) if (t.pooled[k] === id) for (const c of [1, -1, t.nv, -t.nv, t.nv - 1, 1 - t.nv]) if (t.pooled[k + c] !== id) {
      const u = (y - H[k]) / (H[k + c] - H[k]), at = (f) => { const a = f(k); return a + (f(k + c) - a) * u; }, d = Math.hypot(at((q) => (q % t.nv) * t.cell - t.half) - x, at((q) => Math.floor(q / t.nv) * t.cell - t.half) - z);
      out[0] = Math.min(out[0], d); out[1] = Math.max(out[1], d);
    }
    return out;
  };
  // A pool, from the narrowest to the widest, 2 cm to 2 m deep, with and without mud, on level ground and on a slope of 1 in 5, with its middle on a ground point and beside one.
  const worst = {}, off = []; let dug = 0;
  for (const cell of [0.25, 0.5]) { worst[cell] = 0; for (const lean of [0, 0.2]) for (const r of [1.5 * cell, 2, 5, 12, 28 - cell]) for (const depth of [0.02, 0.08, 0.4, 2]) for (const mud of [0, 0.3]) {
    const t = pad(cell, (q) => { if (lean) for (let k = 0; k < q.heights.length; k++) q.heights[k] += lean * ((k % q.nv) * cell - 64); }), x = dug % 2 ? 0.31 * cell : 0, y = t.heightAt(x, 0); E.settle(t, E.digPool(t, x, 0, r, depth, mud)); dug++;
    const by = Math.max(...edge(t, x, 0).map((d) => Math.abs(d - r))), under = y - t.poolLevel(x, 0); if (!(by <= worst[cell])) worst[cell] = by;
    if (!(by < cell && under > 0.0099 && under < 0.0102) || (r >= 2 && Math.abs(t.poolLevel(x, 0) - t.heightAt(x, 0) - depth - mud) > 0.05 * (depth + mud))) off.push(`${r} m, ${cm(depth)} deep, ${cm(mud)} of mud, grid ${cell} m, slope ${lean}: ${by.toFixed(2)} m off, ${cm(under)} under the rim`);
  } }
  check(!off.length, `pool: of ${dug} dug, the water's edge is ${worst[0.25].toFixed(2)} m from the ring at worst on a grid of 0.25 m and ${worst[0.5].toFixed(2)} m on one of 0.5 m, and the water stands 1 cm under the rim${off.length ? `, but not ${off.length} of them, such as ${off.slice(0, 3).join('; ')}` : ''}`);
  // A click with Depth at Full. A pit in the ring is filled to its brim, a wider one to the ring, one with a notch in its rim to the notch.
  const bowl = (cell, r, deep, fn) => pad(cell, (q) => { E.raise(q, 0, 0, r, 0, -deep); fn?.(q); }), click = (t, x, r, depth = Infinity) => { const f = W.fillAt(t, x, 0, depth, r); return { ...f, level: t.poolLevel(0, 0), says: f.why ? W.NONE[f.why] : W.waterText(t, [f.pool], f.limit) }; };
  for (const cell of [0.25, 0.5]) {
    const narrow = bowl(cell, 3, 0.3), a = click(narrow, 1, 5), dry = narrow.heights.filter((h, k) => h < 9.9899 && !narrow.pooled?.[k]).length;
    const wide = bowl(cell, 10, 1), b = click(wide, 0, 4), [b0, b1] = edge(wide, 0, 0), notched = bowl(cell, 5, 0.6, (q) => E.block(q, 3, 0, 64, 0, 1.5, 9.8)), c = click(notched, 0, 7), same = bowl(cell, 5, 0.6), d = click(same, 0, 5), [d0] = edge(same, 0, 0);
    check(Math.abs(a.level - 9.99) < 1e-3 && a.limit === 'brim' && dry === 0 && /full to the brim/.test(a.says) && b.limit === 'ring' && b1 < 4 + cell && b0 > 4 - 1.5 * cell && /up to the ring.*radius wider/.test(b.says) && Math.abs(c.level - 9.79) < 1e-3 && c.limit === 'brim' && d.level > 9.97 && d0 > 4,
      `water: on a grid of ${cell} m a pit 3 m wide in a ring of 5 m is full (${a.level.toFixed(3)} m, ${dry} low points dry: "${a.says}"), in one of 10 m the edge is ${b0.toFixed(2)} to ${b1.toFixed(2)} m out where the ring is at 4 m ("${b.says}"); a notch down to 9.8 m keeps it at ${c.level.toFixed(3)} m; a pit as wide as the ring has it at ${d.level.toFixed(3)} m`);
  }
  // Again with other rings and depths. The ring never lowers water, a depth does. On the side of a pit the ring lets in what stays inside it, and nothing when the lowest point is outside.
  const t = bowl(0.25, 10, 1), log = [[0, 4], [0, 2], [0, 6], [0, 3, 0.1], [0, 4, 0.05], [0, 4, 2]].map((a) => click(t, ...a)), y = log.map((f) => f.level - t.heightAt(0, 0)), list = t.pools;
  const side = bowl(0.25, 10, 1), s = click(side, 3, 4), sEdge = edge(side, 3, 0, 0, 0), out = click(bowl(0.25, 10, 1), 5, 4), steep = pad(0.25, (q) => { for (let k = 0; k < q.heights.length; k++) q.heights[k] += 0.1 * ((k % q.nv) * q.cell - 64); E.raise(q, 0, 0, 3, 0, -1); }), above = click(steep, 2.8, 5), none = click(pad(0.25), 0, 5);
  check(log[1].limit === 'kept' && !log[1].changed && y[1] === y[0] && /wider than the ring.*radius wider.*fewer centimetres/.test(log[1].says) && y[2] > y[0] + 0.05 && Math.abs(y[3] - 0.1) < 1e-3 && Math.abs(y[4] - 0.05) < 1e-3 && Math.abs(y[5] - y[0]) < 1e-3 && log[5].limit === 'ring' && list.length === 1,
    `water: in a pit of 10 m a ring of 4 m, 2 m and 6 m, then at most 10 cm, 5 cm and 2 m with 4 m again: ${y.map(cm).join(', ')} deep. Of the 2 m ring it says "${log[1].says}"`);
  check(s.limit === 'ring' && sEdge[1] < 4.25 && s.level > side.heightAt(0, 0) + 0.01 && out.why === 'ring' && /Widen the radius/.test(out.says) && above.pool && steep.poolAt(2.8, 0) === 0 && above.level > steep.heightAt(0, 0) + 0.3 && none.why === 'level',
    `water: a ring of 4 m with its middle 3 m up the side of a pit lets in ${cm(s.level - side.heightAt(0, 0))}, at most ${sEdge[1].toFixed(2)} m from there; 5 m up the lowest point is outside: "${out.says}"; on a slope a click on the dry side of a pit in the ring fills it ("${above.says}")`);
  // Gentle hollows, where a centimetre of height is metres of ground: the edge comes to the ring there too.
  const cone = (cell, r, deep) => pad(cell, (q) => { for (let k = 0; k < q.heights.length; k++) q.heights[k] -= deep * Math.max(0, 1 - Math.hypot((k % q.nv) * cell - 64, Math.floor(k / q.nv) * cell - 64) / r); });
  const gentle = [[13, 0.1, 9], [8.4, 0.1, 3.4], [14, 0.15, 8], [12, 0.3, 5]].flatMap(([r, deep, ring]) => [0.25, 0.5].map((cell) => { const q = cone(cell, r, deep), f = click(q, 0, ring), [e0, e1] = edge(q, 0, 0); return { text: `${r} m wide and ${cm(deep)} deep, ring ${ring} m, grid ${cell} m: ${e0.toFixed(2)} to ${e1.toFixed(2)} m`, ok: f.limit === 'ring' && ring - e0 < cell && e1 - ring < cell }; }));
  check(gentle.every((g) => g.ok), `water: in a gentle hollow the edge is on the ring too, give or take a grid cell${gentle.every((g) => g.ok) ? ` (${gentle[0].text})` : `, but not here: ${gentle.filter((g) => !g.ok).map((g) => g.text).join('; ')}`}`);
  // Where the water gets to the ring over a sill inside it, it stays behind the sill, also when the heights come back from a file.
  const sill = pad(0.25, (q) => { E.raise(q, 0, 0, 3, 0, -1); E.block(q, 4, 0, 30, 0, 4, 9.8); E.block(q, 2.5, 0, 4, 0, 1, 9.9); }), sillBase = pad(0.25), silled = click(sill, 0, 5), again = pad(0.25), bare = E.snapshotBase(sillBase); E.applyEdits(again, E.decode(E.encode(E.collectEdits(sill, bare))));
  check(silled.limit === 'ring' && silled.level <= 9.9 && silled.level > 9.897 && edge(sill, 0, 0)[1] < 5 && Math.abs(again.poolLevel(0, 0) - silled.level) < 1e-3 && again.poolWet.length === sill.poolWet.length, `water: a sill at 9.9 m between a pit and a lower ditch at the ring keeps it at ${silled.level.toFixed(4)} m, and from a file it covers the same ${again.poolWet.length} ground points (${sill.poolWet.length})`);
  // The ring round a pit and the pointer beside it, on level ground: the pit is filled, of two the deeper one, and with a depth that both hold the nearer one. Not a dip that nobody sees.
  const beside = [4.1, 4.8, 6.9].map((x) => click(bowl(0.25, 4, 0.6), x, 11)), cut = click(bowl(0.25, 4, 0.6), 6.9, 7), twoPits = (q) => { E.raise(q, 0, 0, 3, 0, -0.6); E.raise(q, 9, 0, 3, 0, -0.4); }, deeper = pad(0.25, twoPits), nearer = pad(0.25, twoPits), dip = click(bowl(0.25, 2, 0.025), 3, 6);
  click(deeper, 5, 8); click(nearer, 5, 8, 0.1); const twice = W.fillAt(deeper, 5, 0, Infinity, 8);
  check(beside.every((f) => f.pool && f.level > 9.98) && deeper.poolAt(0, 0) && !deeper.poolAt(9, 0) && !nearer.poolAt(0, 0) && nearer.poolAt(9, 0) && twice.pool && !twice.changed && dip.why === 'level' && cut.why === 'ring', `water: a click beside a pit that lies in the ring fills it (${beside.map((f) => f.why || f.level.toFixed(3)).join(', ')} m), of two the deeper one, with 10 cm asked for the nearer one, and a second click changes nothing; a dip of 2.5 cm is left (${dip.why || dip.says}), and of a pit that has little more than its lowest point in the ring it says "${cut.says}"`);
  // From beside it, or from the dry side of the pit, a narrower ring does not lower the water that is there, nor does a dip under it take its place.
  const stays = [[bowl(0.25, 4, 0.6), 0, 11, 4.3, 5], [bowl(0.25, 4, 0.6), 0, 3, 3.6, 4], [bowl(0.25, 8, 1, (q) => E.raise(q, 6, 0, 1, 0, -0.3)), 0, 12, 8.4, 4]].map(([q, x, ring, x2, ring2]) => { const y = click(q, x, ring).level, dry = q.poolAt(x2, 0) === 0, f = click(q, x2, ring2); return { ok: dry && f.level === y && !f.changed, text: `${y.toFixed(3)} m, then ${f.level.toFixed(3)} m (${f.limit || f.why})` }; });
  check(stays.every((o) => o.ok), `water: a click beside water with a ring narrower than it leaves it as it is: ${stays.map((o) => o.text).join('; ')}`);
  // A dip in the floor of a pit: it is full, and the pit is not.
  const floor = () => pad(0.25, (q) => { E.raise(q, 0, 0, 8, 0.6, -1); for (const [x, z, d] of [[0, 3, 0.1], [-4, 0, 0.3]]) E.raise(q, x, z, 1, 0, -d); }), small = floor(), wider = floor(), at = (q, r) => { const f = W.fillAt(q, 0, 3, Infinity, r); return { ...f, says: f.why ? W.NONE[f.why] : W.waterText(q, [f.pool], f.limit) }; }, a = at(small, 3.5), b = at(wider, 12);
  check(a.limit === 'larger' && /larger hollow.*radius wider/.test(a.says) && small.poolAt(-4, 0) === 0 && b.limit === 'brim' && wider.poolAt(0, 3) && wider.poolAt(0, 3) === wider.poolAt(-4, 0), `water: in a dip in the floor of a pit of 8 m a ring of 3.5 m gives "${a.says}", one of 12 m "${b.says}"`);
  const level = pad(0.25, (q) => E.block(q, -5, 0, 5, 0, 5, 9)), flat = click(level, 0, 2), rimmed = click(bowl(0.25, 10, 1), 3.9, 4);
  check(rimmed.why === 'ring' && /click nearer/.test(rimmed.says) && flat.why === 'floor' && !/lowest point/.test(flat.says) && /Widen the radius/.test(flat.says), `water: in the middle of a level floor wider than the ring it says "${flat.says}", and where a click nearer to the lowest point would do: "${rimmed.says}"`);
}

// Water on rough ground made shallower: it stays where it was deepest, wherever on it the click is. And what the readout costs in a world of 4 million ground points.
{
  const t = Terrain.flat({ size: 128, cell: 0.25, level: 10, surface: SURF.DIRT }); E.raise(t, 0, 0, 9, 0.2, -0.8); E.roughen(t, 0, 0, 11, 0.4, 0.4, 2, simplex(3)); E.settle(t);
  W.fillAt(t, 0, 0, 0.3); const list = t.pools, on = [...t.pooled.keys()].filter((k) => t.pooled[k]), low = on.reduce((a, k) => (t.heights[k] < t.heights[a] ? k : a)), spots = on.filter((_, i) => i % 9 === 0); let dry = 0, off = 0;
  for (const k of spots) { t.pools = list; t.rebuildPools(); W.fillAt(t, (k % t.nv) * t.cell - 64, Math.floor(k / t.nv) * t.cell - 64, 0.1); if (!t.pooled?.[low]) dry++; else if (Math.abs(t.poolY[t.pooled[low]] - t.heights[low] - 0.1) > 6e-4) off++; }
  check(spots.length > 30 && !dry && !off, `water: 30 cm of it on rough ground made 10 cm deep by clicks at ${spots.length} spots on it: its deepest point went dry ${dry} times, and has another depth ${off} times`);
  const big = Terrain.flat({ size: 1024, cell: 0.5, level: 10, surface: SURF.DIRT }); E.raise(big, 0, 0, 3, 0, -0.3); E.settle(big); W.fillAt(big, 0, 0, 0.08);
  const ms = Array.from({ length: 15 }, () => { const t0 = performance.now(); W.waterText(big, big.pools); return performance.now() - t0; }).sort((a, b) => a - b);
  check(big.pools.length === 1 && ms[7] < 2, `water: the readout on one puddle among ${big.heights.length} ground points takes ${ms[7].toFixed(2)} ms, and it is made twelve times a second`);
}

// A drag fills every hollow under the brush, once, and leaves deeper water alone. A rutted road on uneven ground, looked over afterwards by trying to fill each low point that stayed dry.
{
  const make = (cell, amp) => { const t = Terrain.flat({ size: 128, cell, level: 10, surface: SURF.GRAVEL }); lumpy(t, amp); E.ruts(t, road(0, -40, 40), 1); E.settle(t); return t; };
  const drag = (t, pour, ms = []) => { for (let z = -20; z < 20; z += 0.5) { const t0 = performance.now(); W.fillAlong(t, 0, z, 0, z + 0.5, 2, 0.08, pour); ms.push(performance.now() - t0); } return ms.sort((a, b) => a - b); };
  const t = make(0.25, 0.1), pour = W.newPour(t), ms = drag(t, pour), list = t.pools, n = list.length, says = W.waterText(t, [...pour.pools]), tooDeep = list.filter((p) => t.poolLevel(p.x, p.z) - t.heightAt(p.x, p.z) > 0.081).length, idle = list.filter((p, i) => t.poolAt(p.x, p.z) !== i + 1).length;
  drag(t, W.newPour(t)); const same = t.pools === list; W.fillAlong(t, 0, -20, 0, 20, 2, 0.05, W.newPour(t)); const less = t.pools === list;
  const stood = list.map((p) => t.poolLevel(p.x, p.z)); let missed = 0, tried = 0;
  for (let k = 0; k < t.heights.length; k++) {
    const x = (k % t.nv) * t.cell - 64, z = Math.floor(k / t.nv) * t.cell - 64;
    if (Math.abs(x) > 1.9 || Math.abs(z) > 20 || t.pooled[k] || [1, -1, t.nv, -t.nv, t.nv - 1, 1 - t.nv].some((c) => t.heights[k + c] < t.heights[k])) continue;
    tried++; const f = E.fillPool(t, x, z, t.heights[k] + 0.021), id = t.poolAt(x, z), own = f >= t.heights[k] + 0.0209 && list.every((p, i) => t.poolLevel(p.x, p.z) === stood[i]) && t.heights.every((h, q) => h >= t.heights[k] || t.pooled[q] !== id); t.pools = list; t.rebuildPools(); if (own) missed++;   // 2 cm, for one is brim. Not its own is water that goes over into a hollow beside it
  }
  check(n > 10 && !tooDeep && !idle && same && less && tried > 5 && !missed, `water: a drag of 40 m over a rutted road on uneven ground: ${says}, one pool for each (${n}, ${idle} idle, ${tooDeep} deeper than the 8 cm asked for); of ${tried} low points left dry ${missed} could hold a centimetre under a centimetre of brim; dragged again, also with 5 cm, nothing changes (${same}, ${less})`);
  const even = make(0.25, 0), slow = drag(even, W.newPour(even)), wide = W.newPour(even), t0 = performance.now(); even.pools = []; even.rebuildPools(); W.fillAlong(even, 0, -5, 0, 5, 8, 0.08, wide); const all = performance.now() - t0;
  check(wide.pools.size === 2 && ms[60] < 20 && slow[60] < 20 && all < 250, `water: on the finest pad one move of the brush takes ${ms[40].toFixed(2)} ms on uneven ground and ${slow[40].toFixed(2)} ms on level, ${Math.max(ms.at(-1), slow.at(-1)).toFixed(0)} ms at most; 10 m at once with 8 m of brush ${all.toFixed(0)} ms; on level ground each rut is one puddle (${wide.pools.size})`);
  // With Depth at Full, each is filled to its brim: asked for a centimetre more it runs off, or over into a lower one. A second drag changes nothing, and a file brings back the same water.
  const top = make(0.25, 0.1), before = make(0.25, 0.1), base = E.snapshotBase(top), filled = W.newPour(top); for (let z = -20; z < 20; z += 0.5) W.fillAlong(top, 0, z, 0, z + 0.5, 2, Infinity, filled);
  const laid = top.pools, level = laid.map((p) => top.poolLevel(p.x, p.z)), brims = W.waterText(top, [...filled.pools], 'brims'), deepest = Math.max(...laid.map((p, i) => level[i] - top.heightAt(p.x, p.z))), more = laid.filter((p, i) => { const up = E.fillPool(top, p.x, p.z, level[i] + 0.012), id = top.poolAt(p.x, p.z), low = top.heightAt(p.x, p.z), stays = up - level[i] > 0.0119 && !top.poolWet.some((k) => top.pooled[k] === id && top.heights[k] < low - 1e-6); top.pools = laid; top.rebuildPools(); return stays; }).length;
  W.fillAlong(top, 0, -20, 0, 20, 2, Infinity, W.newPour(top)); const still = top.pools === laid; E.applyEdits(before, E.decode(E.encode(E.collectEdits(top, base)))); const loaded = Math.max(...laid.map((p, i) => Math.abs(before.poolLevel(p.x, p.z) - level[i])));
  check(laid.length > 5 && deepest > 0.081 && !more && still && loaded < 1e-3 && /All are full to the brim/.test(brims), `water: the same drag with Depth at Full: "${brims}", one pool for each (${laid.length}), of which ${more} could stand higher; dragged again nothing changes (${still}), and from a file the levels are the same to ${(loaded * 1000).toFixed(2)} mm`);
  // Low points everywhere, more than a ground can have pools for.
  const many = Terrain.flat({ size: 128, cell: 0.5, level: 10, surface: SURF.DIRT }); for (let x = -40; x <= 40; x += 4) for (let z = -40; z <= 40; z += 4) E.raise(many, x, z, 1.5, 0, -0.2); E.settle(many);
  const full = W.newPour(many); W.fillAlong(many, -40, 0, 40, 0, 45, 0.08, full); const most = many.pools.length, click = [40, 36, 32].map((z) => W.fillAt(many, 40, z, 0.05)), dig = W.digAt(many, 60, 60, 1.5, 0.3, 0), text = W.fullText(many); E.drainPool(many, 0, 0); const room = W.digAt(many, 60, 60, 1.5, 0.3, 0);
  check(full.full && most === 255 && click.some((c) => c.why === 'full') && dig.why === 'full' && /255 pools.*Shift-click/.test(text) && !!room.rect, `water: of 441 hollows 255 are filled, then the tool says "${text}"; one drained, one can be dug`);
}

// After a stroke. A hump dropped on a pool's point does not empty the pool; a rim that is cut does, and what is said of it is true, also for several at once.
{
  const make = () => { const t = Terrain.flat({ size: 128, cell: 0.25, level: 10, surface: SURF.DIRT }); for (const x of [-20, 0, 20]) { E.digPool(t, x, 0, 4, 0.5); E.settle(t); } return t; };
  /** One stroke: change the ground, and hand back what became of the pools. */
  const after = (t, fn) => { const h = new History(t); h.begin('x'); h.touch([0, 0, t.n, t.n]); fn(t); const e = h.commit(), was = W.waterOf(t, e.pools); E.settle(t); const news = W.keepWater(t, was); e.poolsAfter = t.pools; return { t, h, news, text: W.newsText(news) }; };
  const levels = (t) => [-20, 0, 20].map((x) => t.poolLevel(x, 2).toFixed(2)).join(), hump = (q) => E.raise(q, 0, 0, 1.5, 0.3, 1);
  const a = after(make(), hump), stood = levels(a.t), at = a.t.pools[1], ground = a.t.heightAt(0, 0); a.h.undo(); E.settle(a.t); const undone = a.t.pools[1].x === 0 && levels(a.t) === stood; a.h.redo(); E.settle(a.t); const redone = a.t.pools[1] === at && levels(a.t) === stood;
  const file = Terrain.flat({ size: 128, cell: 0.25, level: 10, surface: SURF.DIRT }), bare = E.snapshotBase(file); E.applyEdits(file, E.decode(E.encode(E.collectEdits(a.t, bare)))); let differ = 0; for (let k = 0; k < file.heights.length; k++) if ((file.pooled[k] ? file.poolY[file.pooled[k]] : 0) !== (a.t.pooled[k] ? a.t.poolY[a.t.pooled[k]] : 0)) differ++;
  check(ground > 10 && stood === '9.99,9.99,9.99' && a.text === '' && Math.hypot(at.x, at.z) > 1 && undone && redone && !differ, `pools: a hump of 1 m on a pool's own point stands in its water, and the pool goes on from ${Math.hypot(at.x, at.z).toFixed(1)} m beside it (${stood}); undo and redo bring back both (${undone}, ${redone}), and from the file it is the same water (${differ} ground points differ)`);
  const trench = (q, x, y) => E.block(q, x, 0, x, 64, 1, y), cut = after(make(), (q) => trench(q, 0, 9)), out = levels(cut.t), kept = cut.t.pools[1].x === 0 && cut.t.pools.length === 3, back = after(cut.t, (q) => E.block(q, 0, 6, 0, 64, 3, 10));
  const several = after(make(), (q) => { trench(q, -20, 9); trench(q, 0, 9); trench(q, 20, 9.8); }), buried = after(make(), (q) => E.block(q, -6, 0, 6, 0, 14, 10.5)), nothing = after(make(), (q) => E.raise(q, 40, 40, 3, 0, 1));
  check(/^A pool ran out: .* its water\. Undo with Ctrl\+Z, or raise the rim/.test(cut.text) && out === '9.99,-Infinity,9.99' && kept && back.text === 'The water is back in a pool that had run dry.' && levels(back.t) === '9.99,9.99,9.99' && /^2 pools ran out.* A pool sank by 20 cm/.test(several.text) && /^A pool is under the ground you raised\. .*dig there again/.test(buried.text) && nothing.text === '',
    `pools: a trench through a rim: "${cut.text}"; closed again: "${back.text}"; through two and a shallow one: "${several.text}"; built over: "${buried.text}"; a stroke elsewhere: "${nothing.text}"`);
}

// The tool as the hand uses it: strokes of the editor itself, on a pad at 10 m and on a rutted road, with undo and redo. Only the page around it is left out.
{
  globalThis.window = {}; const { Editor } = await import('../src/editor/editor.js'); delete globalThis.window;
  const t = Terrain.flat({ size: 128, cell: 0.25, level: 10, surface: SURF.GRAVEL }); E.raise(t, 20, 0, 4, 0.2, -0.3); lumpy(t, 0.05); for (let k = 0; k < t.heights.length; k++) if (Math.abs((k % t.nv) * 0.25 - 72) > 24) t.heights[k] = 10; E.ruts(t, road(0, -40, 40), 1); E.settle(t);
  const toasts = [], quiet = () => {}, ed = Object.assign(Object.create(Editor.prototype), { terrain: t, history: new History(t), hud: { toast: (s) => toasts.push(s) }, ground: { invalidate: quiet, syncMud: quiet }, trees: { refresh: quiet }, markers: { rebuild: () => [] }, lost: [], cam: {}, _drawMap: quiet, _buttons: quiet, _touch: quiet,
    tool: 11, waterMode: 0, water: { depth: [0.08, 0.4], mud: 0 }, size: 2, hard: 0.4, strength: 0.5, shift: false, px: 0, py: 0, stroke: null, road: null, laying: null, rampFrom: null, pour: null, came: null });
  const steps = () => ed.history.done.length, at = (x, z) => { ed.hit = { x, z, y: t.heightAt(x, z) }; ed.px = x * 20; ed.py = z * 20; }, deep = (x, z) => Math.max(0, t.poolLevel(x, z) - t.heightAt(x, z)), snap = () => `${hash(t.heights)} ${t.mudPits.length} ${t.pools.map((p) => `${p.x} ${p.z} ${t.poolLevel(p.x, p.z)}`)}`;
  const stroke = (x, z, x2 = x, z2 = z, opts = {}) => { Object.assign(ed, opts); at(x, z); ed._startStroke(); const n = Math.ceil(Math.hypot(x2 - x, z2 - z) / 0.5); for (let i = 1; i <= n; i++) { at(x + (x2 - x) * i / n, z + (z2 - z) * i / n); if (ed.pour) ed._pour(); if (ed.stroke) ed._applyStroke(0.05); } ed._endStroke(); log.push(snap()); return ed.came?.text || toasts.at(-1); };
  const log = [snap()], one = stroke(21, 0, 21, 0, { size: 5 }), dry = deep(0.75, 0), lone = t.pools.length, idle = stroke(21, 0), slope = stroke(40, 40), before = steps(); log.length = 2;
  const many = stroke(0, -10, 0, 10, { size: 2 }), wet = road(0, -9, 9).filter(([, z]) => deep(0.75, z) > 0 || deep(-0.75, z) > 0).length;
  const pool = stroke(-20, 0, -20, 0, { waterMode: 1, water: { depth: [0.08, 0.4], mud: 0.3 } }), under = [t.fluid(-20, 0), t.poolLevel(-20, 0) - t.fluidY], twice = stroke(-20, 0), left = steps(); log.pop();
  toasts.length = 0; const was = t.pools; stroke(-20.5, 0, -19.5, 0, { tool: 0, size: 1, strength: 1 }); const hump = t.heightAt(-20, 0), round = t.poolLevel(-18.6, 0), moved = t.pools !== was && !toasts.length;
  toasts.length = 0; stroke(-20, 0, -64, 0, { tool: 9, size: 1, strength: 1, shift: true }); const cut = toasts.join('|'), gone = deep(-20, 0); ed.tool = 11;
  const drained = stroke(20, 0, 20, 0, { shift: true }), empty = deep(20, 0), hidden = stroke(-19, 0, -19, 0, { shift: true, size: 4 }), rest = W.dryPools(t).length, none = stroke(50, 50); log.pop();
  const undone = [], redone = []; for (let i = log.length - 1; i > 0; i--) { ed.undo(); undone.unshift(snap()); } const bare = t.pools.length; for (let i = 1; i < log.length; i++) { ed.redo(); redone.push(snap()); }
  check(/^Water 8 cm deep over [\d.]+ m²$/.test(one) && idle === one && dry === 0 && lone === 1 && /^No water holds here/.test(slope) && before === 1 && /^\d+ puddles, up to 8 cm deep, over [\d.]+ m²$/.test(many) && wet > 10, `water tool: a click says "${one}", again the same and no step to undo (${before}); on level ground "${slope}"; a drag along the ruts "${many}"`);
  check(/^Water 40 cm deep over [\d.]+ m², with 30 cm of mud under it$/.test(pool) && under[0] === 2 && Math.abs(under[1] - 0.4) < 1e-6 && /pool here already/.test(twice) && left === 3 && hump > 10 && round > 9.9 && moved && /^A pool ran out/.test(cut) && gone === 0, `water tool: Pool says "${pool}", a second click there "${twice}"; a hump raised to ${hump.toFixed(1)} m in its middle leaves the water round it (${round.toFixed(2)} m); a trench of the Block tool through its rim: "${cut}"`);
  check(drained === 'Drained.' && empty === 0 && /^Took out a pool that held no water/.test(hidden) && rest === 0 && /no pool under the pointer/.test(none) && log.length === 8 && undone.join('|') === log.slice(0, -1).join('|') && bare === 0 && redone.join('|') === log.slice(1).join('|') && new Set(log).size === log.length,
    `water tool: Shift-click says "${drained}", at a pool without water "${hidden}", elsewhere "${none}"; undo and redo bring back each of the ${log.length - 1} steps`);
  // With Depth at Full the radius of the brush is what a click goes by, and a drag does not.
  while (ed.history.done.length) ed.undo(); log.length = 1; const full = { waterMode: 0, water: { depth: [W.FULL, 0.4], mud: 0 }, shift: false, tool: 11 }, narrow = stroke(20, 0, 20, 0, { ...full, size: 3 }), y3 = deep(20, 0), kept = stroke(20, 0, 20, 0, { size: 2 }), y2 = deep(20, 0), whole = stroke(20, 0, 20, 0, { size: 6 }), y6 = deep(20, 0), three = steps(), ruts = stroke(0, -10, 0, 10, { size: 2 }), again = stroke(0, -10, 0, 10);
  check(/up to the ring/.test(narrow) && /wider than the ring/.test(kept) && y2 === y3 && /up to the ring|full to the brim|run off along the rut/.test(whole) && y6 > y3 + 0.02 && three === 2 && /full to the brim/.test(ruts) && /^Every hollow under the brush is full/.test(again), `water tool: with Depth at Full a ring of 3 m gives ${(y3 * 100).toFixed(0)} cm ("${narrow}"), one of 2 m changes nothing, one of 6 m gives ${(y6 * 100).toFixed(0)} cm ("${whole}"); a drag along the ruts "${ruts}", and once more "${again}"`);
}

// The pointer and the keys, as the page hands them on, with stand-ins for the page: a key, a second finger, a stroke that is broken off, a pool across a road.
{
  const on = {}, part = (name) => ({ addEventListener: (type, fn) => { (on[name] ||= {})[type] = fn; }, focus() {}, setPointerCapture() {} }), parts = {}, was = ['window', 'document', 'HTMLInputElement', 'HTMLSelectElement', 'HTMLButtonElement'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  globalThis.window = part('window'); globalThis.document = { ...part('document'), getElementById: (id) => (parts[id] ||= { children: [], style: {}, setAttribute() {} }) }; for (const k of ['HTMLInputElement', 'HTMLSelectElement', 'HTMLButtonElement']) globalThis[k] = class {};
  const { Editor } = await import('../src/editor/editor.js'), quiet = () => {};
  const t = Terrain.flat({ size: 128, cell: 0.25, level: 10, surface: SURF.DIRT }); for (const x of [-20, -12, 12]) E.raise(t, x, 0, 3, 0.2, -0.3); E.ruts(t, road(0, -40, 40), 1); t.roads = [road(0, -40, 40)]; E.settle(t);
  const ed = Object.assign(Object.create(Editor.prototype), { terrain: t, history: new History(t), hud: { toast: quiet }, ground: { invalidate: quiet, syncMud: quiet }, trees: { refresh: quiet }, markers: { rebuild: () => [] }, lost: [], _drawMap: quiet, _touch: quiet, active: true, canvas: part('canvas'), map: part('map'), cam: {}, keys: new Set(), sizes: { lo: 0.5, hi: 60 }, things: new Map(), kind: 0, layMode: 0, mudMode: 0, mud: { depth: 0.12, thin: 0.6 }, feature: 3, surface: 0,
    tool: 0, waterMode: 1, water: { depth: [0.08, 0.4], mud: 0 }, size: 50, hard: 0.4, strength: 0.5, shift: false, drag: null, pointer: 0, px: 0, py: 0, stroke: null, road: null, laying: null, rampFrom: null, pour: null, came: null, dry: null, _pick: (x, y) => ({ x: x / 20, z: y / 20, y: t.heightAt(x / 20, y / 20) }) });
  ed._events();
  const send = (type, id, x, z) => on.canvas[type]({ pointerId: id, clientX: x * 20, clientY: z * 20, button: 0, shiftKey: false, preventDefault: quiet }), move = (id, x, z) => { send('pointermove', id, x, z); if (ed.drag === 'tool') ed.hit = ed._pick(ed.px, ed.py); if (ed.stroke) ed._applyStroke(0.05); if (ed.pour) ed._pour(); }, key = (code, mod) => on.window.keydown({ code, ctrlKey: !!mod, preventDefault: quiet });
  const all = () => `${hash(t.heights)} ${hash(t.surf.subarray(0, t.surf.length & ~3))} ${t.pools.map((p) => `${p.x} ${p.z} ${p.y}`)} ${JSON.stringify(t.roads)}`, bare = all(), steps = () => ed.history.done.length;
  key('Equal'); const tool = ed.tool, most = E.poolSizes(t)[1], width = ed.size;
  check(tool === 11 && Math.abs(width - most) < 1e-9 && parts['ed-water-row'].hidden === false, `water tool: the = key takes it in hand (tool ${tool}), and Pool brings a radius of 50 m down to the ${most.toFixed(1)} m that a pool can have (${width.toFixed(1)})`);
  // The Depth slider: Fill begins at Full, and its last position is as deep as Pool's.
  const row = () => `${parts['ed-water-out'].textContent} ${parts['ed-water'].value}/${parts['ed-water'].max}`, slide = [row()]; ed.waterMode = 0; ed._labels(); slide.push(row()); ed.water.depth[0] = ed._depths()[0]; ed._labels(); slide.push(row()); ed.water.depth[0] = 0.08; ed.waterMode = 1;
  check(slide.join() === '40 cm 22/54,At most 8 cm 7/55,Full 0/55', `water tool: the Depth slider reads ${slide.join(', ')} for Pool, for Fill with 8 cm and for Fill in its first position`);
  // A pool dug on the road: the road is in two parts, and one undo brings back all of it, also the bank beyond the rim.
  ed.size = 12; send('pointerdown', 1, 10, 14); send('pointerup', 1, 10, 14); const parted = t.roads.length, dug = all() !== bare && steps() === 1; key('KeyZ', true); const whole = all() === bare;
  check(dug && parted === 2 && whole, `water tool: a pool dug on a road leaves ${parted} roads, one on either side, and undo brings back the ground and the road (${whole})`);
  // Broken off in mid drag by Ctrl+Z, by another tool and by the browser: what was laid stays as a step, or is undone by it.
  // The view rises with the water, and the same spot of the screen is another one of the ground then. The ring stays where the click was until the pointer or the view is moved.
  const seen = ed._pick; ed.waterMode = 0; ed.size = 2; send('pointerdown', 1, 12, 0); send('pointerup', 1, 12, 0); ed._pick = (x, y) => seen(x + 10, y); const spot = () => ed._aim().x, rests = [spot()]; send('pointermove', 1, 12.1, 0); rests.push(spot()); ed.cam.dist = 9; rests.push(spot());
  ed._pick = seen; send('pointerdown', 1, 12, 0); send('pointerup', 1, 12, 0); ed._pick = (x, y) => seen(x + 10, y); send('pointermove', 1, 13, 0); rests.push(spot()); ed._pick = seen; key('KeyZ', true);
  check(rests.join() === '12,12,12.6,13.5' && all() === bare, `water tool: after a click the ring stays at 12 m while the view shifts, also when the pointer trembles, and goes with the view and the pointer when they move (${rests.join(', ')})`);
  ed.waterMode = 0; ed.size = 2; const drag = () => { send('pointerdown', 1, -23, 0); move(1, -18, 0); }, kept = [];
  drag(); const laid = t.pools.length; key('KeyZ', true); send('pointerup', 1, -18, 0); kept.push(laid === 1 && all() === bare && steps() === 0);
  drag(); key('Digit1'); send('pointerup', 1, -18, 0); kept.push(t.pools.length === 1 && steps() === 1); ed.undo(); kept.push(all() === bare); key('Equal');
  drag(); send('pointercancel', 1, -18, 0); kept.push(t.pools.length === 1 && steps() === 1 && ed.drag === null); ed.undo(); kept.push(all() === bare);
  check(kept.every(Boolean), `water tool: a drag that is broken off after a puddle was laid, by Ctrl+Z, a tool's key or the browser, leaves none without a step to undo (${kept.join()})`);
  // A second finger while the first one drags, with Water and with Raise.
  const two = [['=', 'Equal'], ['1', 'Digit1']].map(([name, code]) => {
    key(code); drag(); const there = () => `${t.heightAt(12.5, 0)} ${t.poolLevel(12.5, 0)}`, before = there(), ground = all(); send('pointerdown', 2, 12, 0); move(2, 13, 0); send('pointerup', 2, 13, 0); const alone = there() === before && ed.drag === 'tool';
    move(1, -12, 0); send('pointerup', 1, -12, 0); const one = steps() === 1 && all() !== ground; while (steps()) ed.undo(); return [name, alone && one && ed.drag === null && all() === bare];
  });
  check(two.every(([, ok]) => ok), `editor: a second finger on the ground does nothing while the first one drags, and undo takes back all of the stroke: ${two.map(([name, ok]) => `tool ${name} ${ok}`).join(', ')}`);
  const near = W.digAt(t, 60, 0, 6, 0.4, 0); check(near.why === 'near' && all() === bare, `water tool: a pool too near the edge of the map is not dug: "${W.NONE[near.why]}"`);
  for (const [k, d] of was) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
}

// Undo everything, and reset.
{
  let steps = 0; while (hist.undo()) steps++;
  E.settle(T);
  check(state(T) === pristine, `undo: ${steps} steps back gives exactly the generated world`);
  while (hist.redo());
  E.settle(T);
  check(state(T) !== pristine, 'redo: the edits are back');
  E.restoreBase(T, base);
  check(state(T) === pristine && E.isEmpty(E.collectEdits(T, base)), 'reset: the generated world again, with nothing left to save');
}
