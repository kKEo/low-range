// Checks the kinds of track besides the trail, which has test/trail.test.mjs: that a recipe always gives the same ground, that each holds what the New trail form says of it,
// that what lies on it is what its level has, and that the stock truck gets through where it should.
// Run: node test/kinds.test.mjs
import { VEHICLE } from '../src/physics/config.js';
import { PROP, PROPS } from '../src/props.js';
import { layThing, settle } from '../src/terrainEdit.js';
import { buildLab, labDef, labToText, labFromText } from '../src/lab.js';
import { groundHash } from '../src/together.js';
import { lanesOf } from '../src/lanes.js';
import { KINDS, CRAWLS, along, levelOf, onTrail, walkTrail, generateTrail } from '../src/trail.js';
import { driveStart } from '../tools/bench.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const percent = (v) => `${(v * 100).toFixed(1)} %`, degrees = (v) => `${(Math.atan(v) * 180 / Math.PI).toFixed(1)}°`;
const kind = (id) => KINDS.find((k) => k.id === id);
/** How far (x, z) is from the line of points P, metres. */
const off = (P, x, z) => { let d = Infinity; for (let i = 1; i < P.length; i++) { const [ax, az] = P[i - 1], dx = P[i][0] - ax, dz = P[i][1] - az, q = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); d = Math.min(d, Math.hypot(ax + q * dx - x, az + q * dz - z)); } return d; };
/** The steepest that the ground beside the road is, from 3 to 9 m out, rise over run. */
const wall = (t) => { const o = new Float64Array(3); let most = 0; for (const P of t.roads) for (let i = 1; i < P.length; i++) { const [x, z] = P[i], dx = x - P[i - 1][0], dz = z - P[i - 1][1], l = Math.hypot(dx, dz); for (const d of [-9, -7, -5, -3, 3, 5, 7, 9]) { t.bare(x + dz / l * d, z - dx / l * d, o); most = Math.max(most, Math.hypot(o[1], o[2])); } } return most; };

// Rock crawl, in every country, on every ground and on both pads: as long, as steep and as tight as it should be, and driveable by what walkTrail looks for.
const CRAWL = kind('crawl'), STEEP = { hardpack: 9, rutted: 9, 'gravel-road': 8 };   // degrees, for a trail; a crawl may be twice as steep, and a third more in the rocky upland
for (const size of Object.keys(CRAWL.pads).map(Number)) {
  const bad = [], steep = [], long = []; let n = 0, tight = Infinity, bank = 0;
  for (const [i, { id: biome }] of CRAWL.biomes.entries()) for (const [j, { id: ground }] of CRAWL.grounds.entries()) {
    const { id: profile, way } = CRAWL.profiles[(i + j) % 3], recipe = { kind: 'crawl', size, seed: 300 + 7 * i + j, biome, ground, profile, obstacles: 'many' }, what = `${biome}, ${ground}, ${profile}`, made = await generateTrail(recipe), { terrain: t } = made, w = walkTrail(t), cap = 2 * Math.tan(STEEP[ground] * Math.PI / 180) * (biome === 'rocky-upland' ? 4 / 3 : 1);
    n++; steep.push(w.grade); long.push(made.length); tight = Math.min(tight, w.turn); bank = Math.max(bank, wall(t));
    if (w.faults.length) bad.push(`${what}: ${w.faults.join('; ')}`);
    if (w.grade > cap || w.grade < 0.6 * cap) bad.push(`${what}: it climbs ${degrees(w.grade)} at the steepest, of ${degrees(cap)}`);
    if (Math.abs(made.length / 1000 - CRAWL.pads[size]) > 0.25 * CRAWL.pads[size]) bad.push(`${what}: it is ${made.length.toFixed(0)} m long`);
    if (way && made.climb < 0.3 * size / 2) bad.push(`${what}: it climbs ${made.climb.toFixed(0)} m in all`);
    if (made.forks || t.roads.length !== 1) bad.push(`${what}: it forks`);
    if (t.mudPits.length || t.mud.some((m) => m)) bad.push(`${what}: there is mud`);
    if (j === i && groundHash((await generateTrail(recipe)).terrain) !== groundHash(t)) bad.push(`${what}: it came out otherwise the second time`);
    if (t.trees.length > 3500) bad.push(`${what}: ${t.trees.length} trees and things`);
  }
  check(!bad.length && tight >= 8 && tight < 12 && bank < 1.75, bad.length ? `crawl, ${size} m: ${bad.slice(0, 6).join('; ')}` : `crawl, ${size} m: ${n} of them are ${Math.min(...long).toFixed(0)} to ${Math.max(...long).toFixed(0)} m long, up to ${degrees(Math.max(...steep))} steep, turn with a radius of ${tight.toFixed(1)} m or more, and the ground beside them is no steeper than ${degrees(bank)}`);
}

/** Can a truck 1.6 m wide (the stock one is wider) get out of the gully round the line P, between the rocks that are 60 cm high or more? It is let run over the pad from the middle of the road, 25 cm at a time, but not out past either end. The furthest it gets from the line, metres: 9 is out. */
const escape = (t, P) => {
  const n = Math.round(t.size * 4), at = (i) => i / 4 - t.half, shut = new Uint8Array(n * n), stamp = (x, z, r, v) => { for (let j = Math.max(0, Math.ceil((z - r + t.half) * 4)); j <= Math.min(n - 1, (z + r + t.half) * 4); j++) for (let i = Math.max(0, Math.ceil((x - r + t.half) * 4)); i <= Math.min(n - 1, (x + r + t.half) * 4); i++) if (Math.hypot(at(i) - x, at(j) - z) < r) shut[j * n + i] = v; };
  for (const q of t.trees) if (PROPS[q.kind].lies && q.h >= 0.6) stamp(q.x, q.z, q.r + 0.8, 1);
  for (const [[x, z], [bx, bz]] of [[P[0], P[1]], [P[P.length - 1], P[P.length - 2]]]) { const l = Math.hypot(x - bx, z - bz); stamp(x + (x - bx) / l * 6, z + (z - bz) / l * 6, 7, 1); }
  const [x, z] = P[P.length >> 1], todo = [Math.round((z + t.half) * 4) * n + Math.round((x + t.half) * 4)]; let most = 0;
  while (todo.length && most < 9) { const k = todo.pop(), i = k % n, j = (k - i) / n; if (shut[k]) continue; shut[k] = 1; if ((i + j) % 4 === 0) most = Math.max(most, off(P, at(i), at(j))); if (i) todo.push(k - 1); if (i < n - 1) todo.push(k + 1); if (j) todo.push(k - n); if (j < n - 1) todo.push(k + n); }
  return most;
};

// What lies on it. The level changes neither the line nor the ground. In the road lie slabs of all sizes, as high as the level says. Along both edges stand boulders so close together that no truck gets out between them, with a bank of rocks of every size behind them, and none of it reaches into the way. Measured here on its own, and not taken from the walk.
{
  const HIGH = { some: [0.08, 0.18], many: [0.1, 0.28], rough: [0.18, 0.42] }, bad = [], slabs = {}, told = {}, banks = []; let gate = 0, free = Infinity;
  for (const [i, { id: biome }] of CRAWL.biomes.entries()) {
    const recipe = { kind: 'crawl', size: 192, seed: 40 + i, biome, ground: CRAWL.grounds[i].id, profile: CRAWL.profiles[i].id }, bare = await generateTrail(recipe), [line] = bare.terrain.roads; if (onTrail(bare.terrain).length || 'obstacles' in bare.terrain.lab.trail) bad.push(`${biome}, none: something lies on it`);
    for (const level of ['some', 'many', 'rough']) {
      const made = await generateTrail({ ...recipe, obstacles: level }), { terrain: t, obstacles } = made, what = `${biome}, ${level}`, edge = (q) => off(line, q.x, q.z) - q.r, near = t.trees.filter((q) => PROPS[q.kind].lies && edge(q) < 8), slab = near.filter((q) => q.kind === PROP.FLAGSTONE && edge(q) < 1.7), wall = near.filter((q) => edge(q) >= 1.7), foot = near.filter((q) => q.kind === PROP.STONE && edge(q) < 1.7), [least, most] = HIGH[level], high = slab.map((q) => q.h), broad = slab.map((q) => q.r);
      if (['heights', 'surf'].some((k) => Buffer.compare(Buffer.from(t[k].buffer), Buffer.from(bare.terrain[k].buffer))) || JSON.stringify(t.roads) !== JSON.stringify(bare.terrain.roads)) bad.push(`${what}: its ground or its line is not that of the bare one`);
      if (Math.min(...high) < least - 1e-6 || Math.max(...high) > most + 1e-6 || Math.max(...high) < 0.9 * most) bad.push(`${what}: its slabs are ${Math.min(...high).toFixed(2)} to ${Math.max(...high).toFixed(2)} m high`);
      if (slab.length !== obstacles || Math.max(...broad) < 2 * Math.min(...broad)) bad.push(`${what}: ${slab.length} slabs, all about as large`);
      if (slab.some((q) => [[t.zones[0].x, t.zones[0].z], t.zones[0].goal].some(([x, z]) => Math.hypot(q.x - x, q.z - z) - q.r < 14))) bad.push(`${what}: a slab lies by the start or the finish`);
      free = Math.min(free, ...near.filter((q) => q.h > most + 1e-6).map(edge)); if (foot.some((q) => q.h > Math.min(most, 0.27) + 1e-6 || edge(q) < 1.4)) bad.push(`${what}: rubble at the foot of the bank lies in the way`);
      const wide = wall.map((q) => edge(q) + 2 * q.r), size = wall.map((q) => q.r).sort((a, b) => a - b), part = (q) => size[Math.floor(q * size.length)]; banks.push(size.length / made.length);
      if (part(0.95) < 2.2 * part(0.1) || wide.filter((d) => d > 5).length < 0.1 * wide.length || !wall.some((q) => q.kind === PROP.FLAGSTONE)) bad.push(`${what}: its banks are of rocks from ${part(0.1).toFixed(2)} to ${part(0.95).toFixed(2)} m, all much alike, or in one row`);
      gate = Math.max(gate, escape(t, line));
      if (walkTrail(t).faults.length) bad.push(`${what}: ${walkTrail(t).faults.join('; ')}`);
      (slabs[level] ||= []).push(obstacles); told[level] = t.lab.tip;
    }
  }
  const sum = (l) => slabs[l].reduce((a, b) => a + b);
  check(!bad.length && gate < 6 && free >= 1.7 && sum('many') > 1.4 * sum('some') && sum('rough') >= sum('many'), bad.length ? `crawl, rocks: ${[...new Set(bad)].slice(0, 6).join('; ')}` : `crawl, rocks: ${sum('some')}, ${sum('many')} and ${sum('rough')} slabs on three of them from some to rough, as high as the level says; the banks along the edges, of ${Math.min(...banks).toFixed(1)} rocks of all sizes to a metre or more, leave ${free.toFixed(2)} m free from the middle, and a truck gets no further out than ${gate.toFixed(1)} m`);
  check(/nobody promises/.test(told.rough) && !/undefined|fork/.test(Object.values(told).join()), `crawl, rough: the map itself says what it is: "${told.rough}"`);
}

// Over many seeds: what lies there never makes the generator try another line, or None and Rough of one seed would be two tracks. And no truck gets out.
{
  const other = [], out = []; let n = 0, most = 0;
  for (const size of [128, 192]) for (let seed = 4700; seed < 4720; seed++) {
    const recipe = { kind: 'crawl', size, seed, biome: CRAWL.biomes[seed % 3].id, ground: CRAWL.grounds[seed % 3].id, profile: CRAWL.profiles[seed % 2].id }, [bare, rough] = [await generateTrail(recipe), await generateTrail({ ...recipe, obstacles: 'rough' })]; n++;
    if (JSON.stringify(bare.terrain.roads) !== JSON.stringify(rough.terrain.roads)) other.push(`${size} m, ${seed}`);
    const far = escape(rough.terrain, rough.terrain.roads[0]); most = Math.max(most, far); if (far >= 6) out.push(`${size} m, ${seed}`);
  }
  check(!other.length && !out.length, other.length ? `crawl, seeds: with rough obstacles these have another line than without: ${other.join('; ')}. See gully in src/trail.js` : out.length ? `crawl, seeds: a truck gets out between the rocks of these: ${out.join('; ')}` : `crawl, seeds: ${n} seeds have the same line with nothing on it and with the most, and a truck gets no further than ${most.toFixed(1)} m from the middle of any of them`);
}

// The walk tells a boulder that stands at the edge from one that reaches into the way, and finds a slab too high for its level.
{
  const { terrain: t } = await generateTrail({ kind: 'crawl', size: 128, seed: 9, obstacles: 'many' }), [line] = t.roads, i = line.length >> 1, [x, z] = line[i], dx = line[i + 1][0] - x, dz = line[i + 1][1] - z, l = Math.hypot(dx, dz), had = t.trees;
  const lay = (what, o, r, h) => { t.trees = had.filter((q) => !PROPS[q.kind].lies); layThing(t, what, x + dz / l * o, z - dx / l * o, 0, r, h); settle(t); const said = walkTrail(t).faults.join('; '); t.trees = had; t.indexTrees(); return said; };
  const clear = lay(PROP.STONE, 2.9, 1, 1), close = lay(PROP.STONE, 2.2, 1, 1), high = lay(PROP.FLAGSTONE, 0, 1, 0.5), fits = lay(PROP.FLAGSTONE, 0, 1, 0.25);
  check(!clear && !fits && /100 cm out of the ground/.test(close) && /50 cm out of the ground/.test(high), `crawl, walk: a boulder at the edge may stand there, and one that reaches into the way is found (${close || 'it is not'}), and so is a slab too high for its level (${high || 'it is not'})`);
}

// Kept in a lab file it is the same ground, it says what it is, and its lane is its road.
{
  const { terrain: t, base } = await generateTrail({ kind: 'crawl', name: 'Boulder gully', size: 128, seed: 5, biome: 'rocky-upland', obstacles: 'rough' }), def = labFromText(labToText(await labDef(t, base))), back = (await buildLab(def)).terrain, [lane] = lanesOf(back), [start] = def.starts, [line] = t.roads;
  check(groundHash(back) === groundHash(t) && def.trail.kind === 'crawl' && levelOf(def.trail) === CRAWLS.find((c) => c.id === 'rough') && lane.road && Math.abs(lane.length - (along(line).at(-1) - 16)) < 6 && start.run.mode === '4L' && start.run.locks && /low range/.test(start.tip), `crawl, file: it comes back as the ground it was, as a ${def.trail.kind} whose level is that of its kind, with a lane of ${lane.length.toFixed(0)} m, and its start says "${start.tip}"`);
}

// The stock truck, in low range and locked, with the bench driver, which steers round nothing: it gets through at every level but Rough. There it only has to stay in one piece. Whether it gets through nobody asks.
for (const { id: level } of CRAWLS) {
  const said = [], bad = [];
  for (const [i, { id: biome }] of CRAWL.biomes.entries()) {
    const { terrain } = await generateTrail({ kind: 'crawl', size: 128, seed: 70 + i, biome, ground: CRAWL.grounds[i].id, profile: CRAWL.profiles[i].id, obstacles: level }), r = driveStart(terrain, terrain.zones[0], VEHICLE);
    if (!r.finite || level !== 'rough' && !r.cleared) bad.push(`${biome}: ${!r.finite ? 'it flew apart' : r.over ? 'it went over' : r.strayed !== null ? `it left the lane at ${r.strayed.toFixed(0)} m` : `it stopped ${r.left.toFixed(0)} m short`}`);
    said.push(level === 'rough' ? `${biome} ${r.cleared ? 'to the finish' : `${r.left.toFixed(0)} m short of it`}` : `${biome} in ${r.time.toFixed(0)} s`);
  }
  check(!bad.length, bad.length ? `crawl, ${level}: ${bad.join('; ')}. See CRAWLS and SPOTS in src/trail.js` : level === 'rough' ? `crawl, rough: the stock truck stays in one piece among rocks that nobody has to get over (${said.join(', ')})` : `crawl, ${level}: the stock truck gets to the finish, ${said.join(', ')}`);
}
