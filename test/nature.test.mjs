// Checks what lives on the ground: the country it is told apart into, the undergrowth scattered over it, the
// animals and how they behave, and the shapes both are drawn from.
// Run: node test/nature.test.mjs
import { Terrain, riverX } from '../src/terrain.js';
import { World } from '../src/world.js';
import { PROP, PROPS } from '../src/props.js';
import { plantTrees, layThing, raise } from '../src/terrainEdit.js';
import { buildLab, newLab } from '../src/lab.js';
import { COUNTRY, Habitat } from '../src/habitat.js';
import { PLANTS, NATURE, LEVEL, SQUARE, FIELDS, scatter } from '../src/flora.js';
import { SPECIES } from '../src/fauna.js';
import { Wildlife } from '../src/wildlife.js';
import { PLAIN, REAL } from '../src/render/plants.js';
import { buildCreature, variants } from '../src/render/creatures.js';
import wildlifeLab from '../labs/wildlife.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const rnd = (seed) => { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const finite = (list) => { for (const v of list) if (!Number.isFinite(v)) return false; return true; };
const T = await new Terrain().generate(), H = new Habitat(T);

// Country: known places are told apart, and a bare lab pad is left bare until a wood is planted on it.
{
  const at = (x, z) => H.at(x, z).country, wood = T.trees.reduce((a, o) => { const w = H.woodAt(o.x, o.z); return w > a[0] ? [w, o.x, o.z] : a; }, [0]);
  const { terrain: pad } = await buildLab(newLab('bare', 'Bare', { size: 96, cell: 0.5, surface: 0 })), bare = new Habitat(pad), before = bare.wild;
  plantTrees(pad, 0, 0, 25, 120, PROP.CONIFER, rnd(4)); bare.refresh();
  check(at(0, 0) === 'built' && at(100, -80) === 'built' && at(riverX(120), 120) === 'water' && at(wood[1] + 1, wood[2] + 1) === 'forest' && H.at(riverX(120), 120).depth > 0.8 && !before && bare.wild && bare.woodAt(0, 0) > 0.6 && bare.woodAt(44, 44) < 0.2,
    `country: the camp and the strip are kept clear, the river is water, a wood is forest; a bare pad has no nature until ${pad.trees.length} trees stand on it`);
  const known = [...PLANTS.map((p) => p.where), ...SPECIES.map((s) => s.homes)].flatMap(Object.keys).filter((c) => !COUNTRY.includes(c));
  check(!known.length, known.length ? `country: flora.js or fauna.js names country there is none of: ${known.join(', ')}` : 'country: every plant and animal is at home in country there is');
}

// Undergrowth: the same spot always carries the same plants, a higher level only adds to them, and they keep off roads and out of water.
{
  let same = true, adds = true, wrong = '', n = [0, 0, 0, 0];
  for (const plant of PLANTS) for (let j = -24; j < 24; j += 5) for (let i = -24; i < 24; i += 5) {
    const lists = NATURE.map((_, l) => scatter(H, plant, i, j, l));
    lists.forEach((l, q) => { n[q] += l.length / FIELDS; });
    if (scatter(H, plant, i, j, 3).join() !== lists[3].join()) same = false;
    if (lists[1].join() !== lists[3].slice(0, lists[1].length).join()) adds = false;
    for (let a = 0; a < lists[3].length; a += FIELDS) {
      const [x, y, z, , h] = lists[3].slice(a, a + FIELDS), c = H.at(x, z);
      if (Math.abs(y - T.heightAt(x, z)) > 1e-6 || H.onRoad(x, z) || c.country === 'built' || c.depth > 0.4 || c.wear > 0 || h < plant.size[0] || Math.floor(x / SQUARE) !== i || Math.floor(z / SQUARE) !== j) wrong = `${plant.id} at ${x.toFixed(1)}, ${z.toFixed(1)} (${c.country})`;
    }
  }
  check(same && adds && !wrong && n[LEVEL.OFF] === 0 && n[1] > 50 && n[2] > 3 * n[1] && n[3] > n[2], wrong ? `undergrowth: ${wrong} should not be there` : `undergrowth: ${n.join(', ')} plants on a sample of the world at the four levels; the same every time, on the ground, off the roads and out of deep water`);
}

// Nothing grows on a rock or a log, and the stones that are only for show are too small to be taken for a rock that a wheel feels.
{
  const { terrain: pad } = await buildLab(newLab('wood', 'Wood', { size: 96, cell: 0.5, surface: 0 })), h = new Habitat(pad), count = () => PLANTS.reduce((n, plant) => { for (let j = -3; j < 3; j++) for (let i = -3; i < 3; i++) { const l = scatter(h, plant, i, j, 3); for (let a = 0; a < l.length; a += FIELDS) { n.all++; if (pad.lyingAt(l[a], l[a + 2])) n.on++; } } return n; }, { all: 0, on: 0 });
  plantTrees(pad, 0, 0, 40, 120, PROP.CONIFER, rnd(4)); h.refresh(); const bare = count();
  for (let i = 0; i < 60; i++) layThing(pad, [PROP.ROCK, PROP.SLAB, PROP.LOG, PROP.STUMP][i % 4], (i % 10 - 4.5) * 7, (Math.floor(i / 10) - 2.5) * 11, i, 1.2, 0.5);
  const covered = count(), stone = PLANTS.find((p) => p.id === 'stone'), tallest = [PLAIN.stone(), REAL.stone()].map((g) => { g.computeBoundingBox(); return g.boundingBox.max.y * (stone.size[0] + stone.size[1]); });
  check(bare.on === 0 && covered.on === 0 && covered.all < bare.all - 20 && covered.all > bare.all / 2 && Math.max(...tallest) < 0.12 && !PLANTS.some((p) => p.id === 'stump'),
    `rocks and logs: with 60 of them in a wood ${bare.all - covered.all} of ${bare.all} plants are gone, and none stands on one; the stones for show are ${(Math.max(...tallest) * 100).toFixed(0)} cm high at most`);
}

// A pool is water, not country: nothing grows in it and no tree is planted in it, and no trout or duck is put in it, for those keep to the water at 0 m. A lake of the same shape at 0 m has reeds, trout and ducks.
{
  const found = {}, wades = [];
  for (const [name, level] of [['lake', 1.2], ['pool', 11.2]]) {
    const { terrain: t } = await buildLab(newLab(name, name, { size: 192, cell: 0.5, level, surface: 0 })), top = level - 1.2, out = new Float64Array(2), under = (x, z) => { const f = t.fluidAt(x, z, out); return f === 1 ? out[0] - t.heightAt(x, z) : 0; };
    for (let k = 0; k < t.heights.length; k++) { const x = (k % t.nv) * t.cell - t.half, z = Math.floor(k / t.nv) * t.cell - t.half; t.heights[k] = level - 2.4 * Math.max(0, Math.min(1, 1.5 - Math.hypot(x / 30, z / 24))); }
    if (name === 'pool') t.pools = [{ x: 0, z: 0, y: top }];
    t.rebuildFluid(); for (const x of [-60, 60]) plantTrees(t, x, 0, 25, 40, PROP.CONIFER, rnd(4));
    const h = new Habitat(t), n = found[name] = { deep: under(0, 0), plants: 0, planted: plantTrees(t, 0, 0, 16, 60, PROP.CONIFER, rnd(6)), swim: 0, others: 0, country: h.at(0, 0).country, shore: h.at(32, 0).country };
    for (const plant of PLANTS) for (let j = -2; j < 2; j++) for (let i = -3; i < 3; i++) { const l = scatter(h, plant, i, j, 3); for (let a = 0; a < l.length; a += FIELDS) if (under(l[a], l[a + 2]) > 0) n.plants++; }
    for (let seed = 0; seed < 12; seed++) {   // half of the time a truck drives what is there towards the water
      const W = new Wildlife(h, seed), viewer = { x: 0, z: -80, dx: 0, dz: 1 }, truck = { x: 90, z: 0, heading: -Math.PI / 2, speed: 9 };
      for (let i = 0; i < 60 * 8; i++) { truck.x -= 9 / 60; W.update(1 / 60, viewer, seed % 2 ? [truck] : []); W.events.length = 0; for (const a of i % 60 ? [] : W.animals) { const deep = under(a.x, a.z); if (a.spec.way === 'swims' || a.spec.way === 'floats') n.swim++; else n.others++; if (a.spec.way === 'walks' && deep > a.spec.wade + 0.15) wades.push(a.spec.id); } }
    }
  }
  const { lake, pool } = found, { terrain: low } = await buildLab(newLab('low', 'Low', { size: 96, cell: 0.5, level: 0.9, surface: 0 }));
  for (let k = 0; k < low.heights.length; k++) if (Math.hypot((k % low.nv) / 2 - 48, Math.floor(k / low.nv) / 2 - 48) < 5) low.heights[k] = 0.6;
  low.pools = [{ x: 0, z: 0, y: 0.85 }]; low.rebuildFluid(); const bank = new Habitat(low), puddle = [bank.at(0, 0).country, bank.at(7, 0).country, bank.nearWater(7, 0)].join();
  check(Math.abs(lake.deep - 1.2) < 1e-5 && Math.abs(pool.deep - 1.2) < 1e-5 && lake.swim > 50 && lake.plants > 20 && lake.country === 'water' && lake.shore === 'shore' && pool.swim === 0 && pool.plants === 0 && pool.planted === 0 && lake.planted === 0 && pool.others > 50 && pool.country === 'pool' && pool.shore !== 'shore' && puddle === 'pool,meadow,false' && !wades.length,
    `pools: in a lake at 0 m ${lake.plants} reeds stand, and trout and ducks are met ${lake.swim} times; in the same water as a pool at 10 m ${pool.plants} and ${pool.swim}, no tree is planted in either (${lake.planted}, ${pool.planted}), none of the animals round it wades in too deep, also with a truck behind them (${[...new Set(wades)].join(', ') || pool.others}), and a puddle at 0.85 m has no shore (${puddle})`);
}

// Shapes of plants: sound, 1 m tall, and light enough to draw by the hundred.
{
  const bad = [];
  let most = 0;
  for (const [make, set] of [['plain', PLAIN], ['real', REAL]]) for (const [id, shape] of Object.entries(set)) for (const [part, fn] of typeof shape === 'function' ? [['', shape]] : Object.entries(shape)) {
    const g = fn(); g.computeBoundingBox();
    const tris = (g.index ? g.index.count : g.attributes.position.count) / 3, top = g.boundingBox.max.y, tree = !!part, count = g.attributes.position.count;
    if (!finite(g.attributes.position.array) || !finite(g.attributes.normal.array) || !g.attributes.aSway || (g.index && Math.max(...g.index.array) >= count)) bad.push(`${make} ${id} is broken`);
    if (id !== 'branch' && (tree ? top < 9 || top > 11.5 : top < 0.7 || top > 1.5)) bad.push(`${make} ${id} ${part} is ${top.toFixed(2)} m tall`);
    if (tris > (part === 'near' ? 1800 : part === 'far' ? 700 : 900)) bad.push(`${make} ${id} ${part} has ${tris} triangles`);
    if (!tree) most = Math.max(most, tris);
  }
  const lacks = PLANTS.filter((p) => !PLAIN[p.id] || !REAL[p.id]).map((p) => p.id);
  check(!bad.length && !lacks.length, bad.length || lacks.length ? `plant shapes: ${[...bad, ...lacks.map((l) => `${l} has no shape`)].join('; ')}` : `plant shapes: every plant has a plain and a realistic one, of ${most} triangles at most`);
}

// Shapes of animals: sound, standing on their feet, each point held by bones that are there, and able to reach the ground to feed.
{
  const bad = [];
  let lo = 1e9, hi = 0;
  for (const s of SPECIES) for (const fine of [false, true]) for (let v = 0; v < variants(s.id); v++) {
    const made = buildCreature(s.id, fine, v), g = made.geometry, si = g.attributes.skinIndex.array, sw = g.attributes.skinWeight.array; g.computeBoundingBox();
    const { min, max } = g.boundingBox, tris = g.index.count / 3; let held = true;
    for (let i = 0; i < si.length; i += 4) if (si[i] >= made.bones.length || si[i + 1] >= made.bones.length || Math.abs(sw[i] + sw[i + 1] - 1) > 1e-6 || sw[i] < 0 || sw[i + 1] < 0) held = false;
    if (!held || !finite(g.attributes.position.array) || !finite(g.attributes.normal.array) || made.bones.some((b, i) => b.parent >= i)) bad.push(`${s.id} is broken`);
    if ((made.legs || s.way === 'flies' || s.way === 'soars') && Math.abs(min.y) > 0.03) bad.push(`${s.id} stands ${(min.y * 100).toFixed(0)} % off the ground`);
    if (made.legs && (made.feed < 0.3 || made.short > 0.35 || max.y < 0.95 || max.y > 2.1)) bad.push(`${s.id} cannot feed (${made.feed.toFixed(2)}, ${made.short.toFixed(2)}) or has the wrong height (${max.y.toFixed(2)})`);
    if (Math.abs(min.x + max.x) > 0.03) bad.push(`${s.id} is lopsided`);
    lo = Math.min(lo, tris); hi = Math.max(hi, tris);
  }
  check(!bad.length && hi < 9000, bad.length ? `animal shapes: ${[...new Set(bad)].join('; ')}` : `animal shapes: ${SPECIES.length} kinds, plain and fine, of ${lo} to ${hi} triangles`);
}

// The animals at home: put down where they belong, busy, and where they may be.
{
  const seen = new Set(), wrong = new Set(); let moved = 0;
  for (const [x, z] of [[40, 340], [262, 60], [-300, -300]]) {
    const W = new Wildlife(H, 5), viewer = { x, z, dx: 0, dz: 1 }, at = new Map();
    W.update(1 / 60, viewer, []);
    for (const a of W.animals) {
      const c = H.at(a.x, a.z); seen.add(a.spec.id);
      if (!(a.spec.homes[c.country] > 0)) wrong.add(`${a.spec.id} was put down on ${c.country}`);
      at.set(a, [a.x, a.z]);
    }
    for (let i = 0; i < 60 * 40; i++) {
      W.update(1 / 60, viewer, []); W.events.length = 0;
      if (i % 30) continue;
      for (const a of W.animals) {
        const s = a.spec, c = H.at(a.x, a.z), g = T.heightAt(a.x, a.z);
        if (!finite([a.x, a.y, a.z, a.heading, a.pitch, a.roll, a.speed, a.gait, a.feed, a.air])) wrong.add(`${s.id} has a place that is no number`);
        if (s.way === 'walks' && (Math.abs(a.y - g) > 0.01 || c.depth > s.wade + 0.15)) wrong.add(`${s.id} is not on the ground, or in deep water`);
        if (s.way === 'swims' && a.doing !== 'leap' && (a.y > T.waterY || a.y < g - 0.05)) wrong.add(`${s.id} is not in the water`);
        if (s.way === 'floats' && a.doing !== 'fly' && c.depth < 0.05) wrong.add(`${s.id} swims on land`);
        if (a.y < g - 0.3) wrong.add(`${s.id} is under the ground`);
      }
    }
    for (const [a, [ax, az]] of at) if (Math.hypot(a.x - ax, a.z - az) > 1) moved++;
    SPECIES.forEach((s, k) => { const n = W.animals.filter((a) => a.kind === k).length; if (n > s.most || n !== W.count[k]) wrong.add(`${n} of ${s.id}, counted ${W.count[k]}`); });
  }
  check(!wrong.size && seen.size >= SPECIES.length - 2 && moved > 60, wrong.size ? `animals: ${[...wrong].join('; ')}` : `animals: ${[...seen].join(', ')} put down in their own country; after 40 s ${moved} have moved on, none in the wrong place`);
}

// A truck: they make off as it comes, none is ever inside it, and those left behind are taken away.
{
  const { terrain: L } = await buildLab(wildlifeLab), h = new Habitat(L), kinds = new Set(), fled = new Set(); let inside = 0, near = 0;
  for (let run = 0; run < 6; run++) {
    const W = new Wildlife(h, 11 + run), a = run * 1.05, truck = { x: -Math.sin(a) * 100, z: -Math.cos(a) * 100, heading: a, speed: 17 };
    for (let i = 0; i < 60 * 12; i++) {
      truck.x += Math.sin(a) * 17 / 60; truck.z += Math.cos(a) * 17 / 60;
      W.update(1 / 60, { x: truck.x, z: truck.z, dx: Math.sin(a), dz: Math.cos(a) }, [truck]); W.events.length = 0;
      for (const b of W.animals) {
        kinds.add(b.spec.id);
        const dx = b.x - truck.x, dz = b.z - truck.z, side = Math.abs(dx * Math.cos(a) - dz * Math.sin(a)), along = Math.abs(dx * Math.sin(a) + dz * Math.cos(a));
        if (b.doing === 'flee' || b.doing === 'fly') fled.add(b.spec.id);
        if (side < 5 && along < 5) near++;
        if (side < 0.95 && along < 2.3 && b.y < L.heightAt(b.x, b.z) + 2 && b.spec.way !== 'soars') inside++;
      }
    }
  }
  check(inside === 0 && near > 0 && kinds.size === SPECIES.length && fled.size >= SPECIES.length - 2, `truck: driven at 60 km/h across the Wildlife lab, with all ${kinds.size} kinds about; ${fled.size} kinds made off, and none was run over (${inside})`);
  const W = new Wildlife(H, 3), v = { x: 40, z: 340, dx: 0, dz: 1 };
  W.update(1 / 60, v, []); const first = new Set(W.animals); v.x = -300; v.z = -300; W.update(1 / 60, v, []);
  const left = W.animals.filter((a) => first.has(a)).length, lab = new Wildlife(new Habitat(Terrain.flat({ size: 96, cell: 0.5, level: 10, surface: 0 })), 1); lab.update(1 / 60, { x: 0, z: 0, dx: 0, dz: 1 }, []);
  check(first.size > 30 && left === 0 && lab.animals.length === 0, `coming and going: ${first.size} animals round one place, none of them kept 700 m on; none on a bare lab pad`);
}

// The driving is left alone: a planted bush does not touch the truck, and the ground edited under the plants moves them along.
{
  const drive = async (kind) => {
    const { terrain: t } = await buildLab(newLab('drive', 'Drive', { size: 64, cell: 0.5 })), P = PROPS[kind];
    if (P) t.trees = [{ x: 0, z: 0, y: t.heightAt(0, 0) - 0.3, r: P.r[0], h: P.h[0], kind, rot: 0 }];
    t.indexTrees();
    const w = new World(t); w.add(); w.send({ type: 'place', x: 0, z: -12, heading: 0 });
    for (let i = 0; i < 9000; i++) { if (i % 20 === 0) w.send({ type: 'drive', fwd: w.vehicles[0].kmh > 6 ? 0 : 0.3, back: 0, steer: 0, hand: 0, dt: 0.02 }); w.tick(); }
    return w.vehicles[0].chassis.pz;
  };
  const bush = await drive(PROP.BUSH), none = await drive(-1), post = await drive(PROP.POST);
  check(bush === none && bush > -1 && post < none - 1, `bush: the truck drives through one as if nothing stood there (to ${bush.toFixed(1)} m in 9 s); a post there holds it up (${post.toFixed(1)} m)`);
  const grass = PLANTS.find((p) => p.id === 'grass'), i = -16, j = 0, list = scatter(H, grass, i, j, 3), rc = (i + 0.5) * SQUARE;
  raise(T, rc, (j + 0.5) * SQUARE, 12, 0.5, 0.5);
  const after = scatter(H, grass, i, j, 3); let up = 0;
  for (let a = 1; a < Math.min(list.length, after.length); a += FIELDS) if (after[a] > list[a] + 0.05) up++;
  check(list.length > 0 && up > 0, `editing: plants stand on the ground as it is after an edit (${up} of ${list.length / FIELDS} went up with it)`);
}
