// Checks the terrain editor's brushes, undo, and the saved record, on the real generated world.
// Run: node test/editor.test.mjs
import { Terrain, simplex } from '../src/terrain.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { VEHICLE, SURF } from '../src/physics/config.js';
import * as E from '../src/terrainEdit.js';
import { History } from '../src/editor/history.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const hash = (a) => { const u = new Uint32Array(a.buffer, a.byteOffset, a.byteLength >> 2); let h = 2166136261; for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619); return h >>> 0; };
const state = (t) => `${hash(t.heights)}/${hash(t.surf.subarray(0, t.surf.length & ~3))}/${t.trees.length}/${t.mudPits.length}`;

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
  for (let i = 0; i < 14 / VEHICLE.substep; i++) { if (i % 16 === 0) v.applyDriver(i < 1000 ? 0 : v.kmh > 10 ? 0 : 0.5, 0, 0, 0, 0.016); v.step(VEHICLE.substep); }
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
  hist.begin('plant'); const planted = E.plantTrees(T, x, z, 15, 60, 2, rand); hist.commit();
  const mine = T.trees.slice(-planted);
  let closest = 1e9; for (const a of mine) for (const b of mine) if (a !== b) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
  const indexed = mine.every((o) => T.treesNear(o.x, o.z).includes(o)), seated = mine.every((o) => Math.abs(o.y - (T.heightAt(o.x, o.z) - 0.3)) < 1e-6);
  check(planted > 15 && closest >= 3 && indexed && seated, `trees: cleared ${cleared}, planted ${planted}, closest pair ${closest.toFixed(1)} m apart, all in the collision grid`);
  hist.undo(); hist.undo();
  check(T.trees.length === n0 && !T.treesEdited, 'trees: two undos restore the wood');
  hist.redo(); hist.redo();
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
  check(!stale && worst < 1e-4 && surfSame && treesSame && fluidSame && T2.mudPits.length === T.mudPits.length,
    `save: ${edits.tiles.length} of ${E.tilesAcross(T) ** 2} tiles, ${(file.byteLength / 1024).toFixed(0)} KB; reloaded world differs by at most ${(worst * 1e6).toFixed(1)} micrometres, same surfaces, trees, water and mud`);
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
