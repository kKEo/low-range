// Checks the kinds of track besides the trail, which has test/trail.test.mjs: that a recipe always gives the same ground, that each holds what the New trail form says of it,
// that what lies on it is what its level has, and that the stock truck gets through where it should.
// Run: node test/kinds.test.mjs
import { VEHICLE } from '../src/physics/config.js';
import { PROP, PROPS } from '../src/props.js';
import { layThing, settle, dugDepth } from '../src/terrainEdit.js';
import { buildLab, labDef, labToText, labFromText } from '../src/lab.js';
import { groundHash } from '../src/together.js';
import { lanesOf, where } from '../src/lanes.js';
import { KINDS, CRAWLS, along, levelOf, onTrail, walkTrail, crossingOf, generateTrail } from '../src/trail.js';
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

// Circuit (#89), in every country, on every ground and on all three pads: a closed lap that walkTrail finds no fault in, as long as the form says, that meets itself without a step or a kink
// and comes nowhere near itself, and whose start is a race over laps on a lane that is the lap that often.
const CIRCUIT = kind('circuit');
for (const size of Object.keys(CIRCUIT.pads).map(Number)) {
  const bad = [], long = []; let n = 0, tight = Infinity, apart = Infinity, seam = 0, kink = 0, slope = 0;
  for (const [i, { id: biome }] of CIRCUIT.biomes.entries()) for (const [j, { id: ground, mud }] of CIRCUIT.grounds.entries()) {
    const recipe = { kind: 'circuit', size, seed: 500 + 7 * i + j, biome, ground, obstacles: 'many', laps: [3, 5, 10][(i + j) % 3] }, what = `${biome}, ${ground}`, made = await generateTrail(recipe), { terrain: t } = made, w = walkTrail(t), [P] = t.roads, far = along(P), round = far.at(-1), [lane] = lanesOf(t), [zone] = t.zones;
    n++; long.push(made.length); tight = Math.min(tight, w.turn);
    if (w.faults.length) bad.push(`${what}: ${w.faults.join('; ')}`);
    if (P[0][0] !== P.at(-1)[0] || P[0][1] !== P.at(-1)[1] || t.roads.length !== 1 || made.forks) bad.push(`${what}: its road does not end where it begins, or it forks`);
    const turn = (a, b, c) => { const d = Math.atan2(c[0] - b[0], c[1] - b[1]) - Math.atan2(b[0] - a[0], b[1] - a[1]); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); }, o = new Float64Array(3), y = ([x, z]) => { t.bare(x, z, o); return o[0]; };
    kink = Math.max(kink, turn(P.at(-2), P[0], P[1])); seam = Math.max(seam, Math.abs(made.heights[0][1] - made.heights.at(-1)[1])); slope = Math.max(slope, Math.abs(y(P[1]) - y(P.at(-2))) / Math.hypot(P[1][0] - P.at(-2)[0], P[1][1] - P.at(-2)[1]));
    for (let a = 0; a < P.length; a += 3) for (let b = a + 3; b < P.length; b += 3) { const d = far[b] - far[a]; if (Math.min(d, round - d) > 80) apart = Math.min(apart, Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1])); }
    if (Math.abs(made.length - round) > 0.01 || Math.abs(made.length / 1000 - CIRCUIT.pads[size]) > 0.15 * CIRCUIT.pads[size]) bad.push(`${what}: a lap is ${made.length.toFixed(0)} m long`);
    if (made.laps !== recipe.laps || zone.laps !== recipe.laps || !zone.follow || lane.laps !== recipe.laps || Math.abs(lane.lap - round) > 0.5 || Math.abs(lane.length - (recipe.laps * round - 8)) > 2) bad.push(`${what}: its lane is ${lane.length.toFixed(0)} m, of ${lane.laps} laps of ${lane.lap?.toFixed(0)} m, where it should be ${recipe.laps} of ${round.toFixed(0)} m`);
    if (Math.abs(Math.hypot(zone.x - P[0][0], zone.z - P[0][1]) - 8) > 0.2 || Math.hypot(zone.goal[0] - P[0][0], zone.goal[1] - P[0][1]) > 0.01) bad.push(`${what}: the start is not 8 m past the line, or the finish is not on it`);
    if (!!mud !== t.mud.some((m) => m)) bad.push(`${what}: ${mud ? 'there is no mud' : 'there is mud'}`);
    if (j === i) {
      const again = await generateTrail(recipe), bare = await generateTrail({ ...recipe, obstacles: 'none' }), rough = await generateTrail({ ...recipe, obstacles: 'rough' }), other = await generateTrail({ ...recipe, laps: recipe.laps === 3 ? 10 : 3 }), heights = (m) => groundHash(Object.assign(Object.create(m.terrain), { trees: [] }));
      if (groundHash(again.terrain) !== groundHash(t)) bad.push(`${what}: it came out otherwise the second time`);
      if (JSON.stringify(bare.terrain.roads) !== JSON.stringify(rough.terrain.roads) || bare.tries !== rough.tries) bad.push(`${what}: its line hangs on the level of obstacles`);
      if (groundHash(other.terrain) !== groundHash(t) || other.terrain.zones[0].laps === zone.laps || !rough.obstacles || bare.obstacles) bad.push(`${what}: the laps change more than the start`);
    }
    if (t.trees.length > 3500) bad.push(`${what}: ${t.trees.length} trees and things`);
  }
  check(!bad.length && tight >= 17 && tight < 26 && apart >= 26 && seam < 0.01 && slope < 0.03 && kink < 0.12, bad.length ? `circuit, ${size} m: ${bad.slice(0, 6).join('; ')}` : `circuit, ${size} m: ${n} of them have a lap of ${Math.min(...long).toFixed(0)} to ${Math.max(...long).toFixed(0)} m, turn with a radius of ${tight.toFixed(1)} m or more, come no nearer to themselves than ${apart.toFixed(0)} m, and meet themselves within ${(seam * 1000).toFixed(0)} mm of height, on ground that climbs ${percent(slope)} there at the most, and ${(kink * 180 / Math.PI).toFixed(1)}° of direction; the lane of each is its lap as often as was asked`);
}

// What cannot be asked of it, and what it says of itself.
{
  const said = []; for (const laps of [4, 0, 'many']) try { await generateTrail({ kind: 'circuit', size: 128, seed: 1, laps }); said.push('made'); } catch (e) { said.push(e.message); }
  const { terrain: t } = await generateTrail({ kind: 'circuit', size: 128, seed: 1, laps: '5' }), plain = await generateTrail({ kind: 'circuit', size: 128, seed: 1 });
  check(said.every((m) => /cannot be raced over .* laps\. Choose 3, 5 or 10\./.test(m)) && t.zones[0].laps === 5 && plain.laps === 3 && / a lap through .* A race over 5 laps\.$/.test(t.lab.tip) && /5 laps/.test(t.zones[0].tip) && t.lab.trail.laps === undefined,
    `circuit, laps: other than 3, 5 or 10 are turned down with what can be chosen (${said[0]}), a form's text is taken, and 3 are the default; the map says "${t.lab.tip}"`);
}

// The stock truck with the bench driver: one lap on every ground, mud too, and a race of three laps to its end.
{
  const said = [], bad = [];
  for (const [i, { id: ground }] of CIRCUIT.grounds.entries()) {
    const { terrain: t } = await generateTrail({ kind: 'circuit', size: 128, seed: 90 + i, biome: CIRCUIT.biomes[i].id, ground }); t.zones = [{ ...t.zones[0], laps: 1 }];
    const r = driveStart(t, t.zones[0], VEHICLE); said.push(`${ground} in ${r.time.toFixed(0)} s`);
    if (!r.cleared) bad.push(`${ground}: ${r.over ? 'it went over' : r.strayed !== null ? `it left the lane at ${r.strayed.toFixed(0)} m` : `it stopped ${r.left.toFixed(0)} m short`}`);
  }
  const { terrain: t, length } = await generateTrail({ kind: 'circuit', size: 128, seed: 94, obstacles: 'some' }), race = driveStart(t, t.zones[0], VEHICLE);
  check(!bad.length && race.cleared, bad.length ? `circuit, drives: ${bad.join('; ')}` : `circuit, drives: the stock truck drives a lap on each ground (${said.join(', ')}), and a race of 3 laps of ${length.toFixed(0)} m with some obstacles ${race.cleared ? `to its end in ${race.time.toFixed(0)} s` : `not to its end: ${race.left.toFixed(0)} m from the line after ${race.time.toFixed(0)} s`}`);
}

// Hill climb (#90), in every country and on every ground of the kind, on both pads, up and down: one leg without a hairpin, as long as the form says, that climbs or drops all the way
// and is nearly as steep as the kind allows, and not steeper.
const HILL = kind('hill');
for (const size of Object.keys(HILL.pads).map(Number)) {
  const bad = [], steep = [], long = [], high = []; let n = 0, tight = Infinity, least = Infinity;
  for (const [i, { id: biome, steeper }] of HILL.biomes.entries()) for (const [j, { id: ground }] of HILL.grounds.entries()) for (const { id: profile, way } of HILL.profiles) {
    const recipe = { kind: 'hill', size, seed: 700 + 7 * i + j, biome, ground, profile, obstacles: ['none', 'some', 'many', 'rough'][(i + j) % 4] }, what = `${biome}, ${ground}, ${profile}`, made = await generateTrail(recipe), { terrain: t } = made, w = walkTrail(t), cap = 2.2 * steeper * Math.tan(STEEP[ground] * Math.PI / 180);
    n++; steep.push(w.grade); long.push(made.length); high.push(made.climb); tight = Math.min(tight, w.turn);
    if (w.faults.length) bad.push(`${what}: ${w.faults.join('; ')}`);
    if (w.grade > cap || w.grade < 0.75 * Math.min(cap, 0.4)) bad.push(`${what}: it climbs ${degrees(w.grade)} at the steepest, of ${degrees(cap)}`);
    if (Math.abs(made.length / 1000 - HILL.pads[size]) > 0.1 * HILL.pads[size]) bad.push(`${what}: it is ${made.length.toFixed(0)} m long`);
    // All the way: over every 20 m of it, but for the 12 m at either end where it is level, it gains at least a third of what it gains on average.
    const H = made.heights, mean = made.climb / made.length; for (let a = 0, b = 0; a < H.length; a++) { while (b < H.length - 1 && H[b][0] < H[a][0] + 20) b++; if (H[a][0] >= 12 && H[b][0] <= made.length - 12 && H[b][0] - H[a][0] >= 20) least = Math.min(least, way * (H[b][1] - H[a][1]) / (H[b][0] - H[a][0]) / mean); }
    if (made.forks || t.roads.length !== 1 || made.laps) bad.push(`${what}: it forks, or has laps`);
    if (t.mudPits.length || t.mud.some((m) => m)) bad.push(`${what}: there is mud`);
    if (j === i && way > 0 && groundHash((await generateTrail(recipe)).terrain) !== groundHash(t)) bad.push(`${what}: it came out otherwise the second time`);
    if (j === i && way > 0 && JSON.stringify((await generateTrail({ ...recipe, obstacles: 'none' })).terrain.roads) !== JSON.stringify((await generateTrail({ ...recipe, obstacles: 'rough' })).terrain.roads)) bad.push(`${what}: its line hangs on the level of obstacles`);
    const { run, tip } = t.zones[0]; if (run?.mode !== '4L' || !run.locks || !/low range/.test(tip)) bad.push(`${what}: its start does not say to take low range`);
  }
  check(!bad.length && tight >= 25 && least > 0.33, bad.length ? `hill, ${size} m: ${bad.slice(0, 6).join('; ')}` : `hill, ${size} m: ${n} of them, up and down, are ${Math.min(...long).toFixed(0)} to ${Math.max(...long).toFixed(0)} m long, climb or drop ${Math.min(...high).toFixed(0)} to ${Math.max(...high).toFixed(0)} m, ${degrees(Math.min(...steep))} to ${degrees(Math.max(...steep))} at the steepest, and no 20 m of one gain less than ${(least * 100).toFixed(0)} % of its average; no turn is tighter than ${tight.toFixed(1)} m`);
}

// The stock truck with the bench driver, as the start says: to the top, and down without going over or off.
{
  const said = [], bad = [];
  for (const [i, { id: biome }] of HILL.biomes.entries()) for (const { id: profile } of HILL.profiles) {
    const made = await generateTrail({ kind: 'hill', size: 192, seed: 80 + i, biome, ground: HILL.grounds[i].id, profile }), r = driveStart(made.terrain, made.terrain.zones[0], VEHICLE);
    said.push(`${biome} ${profile} ${degrees(made.walk.grade)} in ${r.time.toFixed(0)} s`);
    if (!r.cleared) bad.push(`${biome}, ${profile}: ${r.over ? 'it went over' : r.strayed !== null ? `it left the lane at ${r.strayed.toFixed(0)} m` : `it stopped ${r.left.toFixed(0)} m short`}`);
  }
  check(!bad.length, bad.length ? `hill, drives: ${bad.join('; ')}` : `hill, drives: the stock truck gets up and comes down (${said.join(', ')})`);
}

// Figure of eight (#91), in every country and on every ground, on both pads: a closed lap that crosses itself once, at 60° or more, with both passes at one height there; walkTrail finds
// no fault in it, nothing lies or stands at the crossing, the lane of its start is the whole eight, and a truck at the crossing is found on the pass it is driving.
const EIGHT = kind('eight');
for (const size of Object.keys(EIGHT.pads).map(Number)) {
  const bad = [], long = [], unlike = []; let n = 0, tight = Infinity, angle = Infinity, step = 0, tree = Infinity, thing = Infinity, lineOff = Infinity;
  for (const [i, { id: biome }] of EIGHT.biomes.entries()) for (const [j, { id: ground, mud }] of EIGHT.grounds.entries()) {
    const recipe = { kind: 'eight', size, seed: 900 + 7 * i + j, biome, ground, obstacles: 'many', laps: [3, 5, 10][(i + j) % 3] }, what = `${biome}, ${ground}`, made = await generateTrail(recipe), { terrain: t } = made, w = walkTrail(t), [P] = t.roads, far = along(P), round = far.at(-1), [lane] = lanesOf(t), [zone] = t.zones, met = crossingOf(P);
    n++; long.push(made.length); tight = Math.min(tight, w.turn);
    if (w.faults.length) bad.push(`${what}: ${w.faults.join('; ')}`);
    if (P[0][0] !== P.at(-1)[0] || P[0][1] !== P.at(-1)[1] || t.roads.length !== 1) bad.push(`${what}: its road does not end where it begins`);
    if (!met) { bad.push(`${what}: it does not cross itself`); continue; }
    // Once: with the stretch round the crossing left out of one pass, it crosses itself nowhere else.
    const [x, z, s1, s2, a] = met, gone = P.filter((_, k) => Math.abs(far[k] - s1) > 6), again = crossingOf([...gone, gone[0]]); if (again && Math.hypot(again[0] - x, again[1] - z) > 8) bad.push(`${what}: it crosses itself more than once`);
    angle = Math.min(angle, a); unlike.push(Math.abs(s2 - s1) / round); lineOff = Math.min(lineOff, s1, round - s2);
    // Over the crossing each wheel track of either pass stays level, but for the ruts of the other way: 4 m to either side of it, 0.8 m off the middle. The ruts are looked past, as walkTrail does.
    const o = new Float64Array(3), dug = Object.assign(Object.create(t), { heights: t.heights.map((h, k) => h + dugDepth(t, k)) }), y = (px, pz) => { dug.bare(px, pz, o); return o[0]; };
    for (const s of [s1, s2]) { const k = far.findIndex((f) => f >= s), [ax, az] = P[k - 1], l = Math.hypot(P[k][0] - ax, P[k][1] - az), ux = (P[k][0] - ax) / l, uz = (P[k][1] - az) / l; for (const side of [-0.8, 0.8]) { const hs = []; for (let d = -4; d <= 4; d += 0.5) hs.push(y(x + ux * d + uz * side, z + uz * d - ux * side)); step = Math.max(step, Math.max(...hs) - Math.min(...hs)); } }
    for (const q of t.trees) { const d = Math.hypot(q.x - x, q.z - z) - q.r; if (PROPS[q.kind].lies) thing = Math.min(thing, d); else tree = Math.min(tree, d); }
    if (Math.abs(made.length / 1000 - EIGHT.pads[size]) > 0.15 * EIGHT.pads[size]) bad.push(`${what}: a lap is ${made.length.toFixed(0)} m long`);
    if (lane.laps !== recipe.laps || Math.abs(lane.lap - round) > 0.5 || Math.abs(lane.length - (recipe.laps * round - 8)) > 2) bad.push(`${what}: its lane is ${lane.length.toFixed(0)} m, of ${lane.laps} laps of ${lane.lap?.toFixed(0)} m`);
    // A truck in the crossing, on its second lap: found on the pass it is driving, the first or the second, and not on the other.
    const out = new Float64Array(2), found = [s1, s2].map((s) => { const on = round - 8 + s; where(lane, x, z, on - 5, out); return Math.abs(out[0] - on) < 1.5 && out[1] < 0.5; }); if (!found[0] || !found[1]) bad.push(`${what}: a truck in the crossing is not found on the pass it is driving`);
    if (!!mud !== t.mud.some((m) => m)) bad.push(`${what}: ${mud ? 'there is no mud' : 'there is mud'}`);
    if (j === i) {
      const again2 = await generateTrail(recipe), bare = await generateTrail({ ...recipe, obstacles: 'none' }), rough = await generateTrail({ ...recipe, obstacles: 'rough' });
      if (groundHash(again2.terrain) !== groundHash(t)) bad.push(`${what}: it came out otherwise the second time`);
      if (JSON.stringify(bare.terrain.roads) !== JSON.stringify(rough.terrain.roads) || bare.tries !== rough.tries) bad.push(`${what}: its line hangs on the level of obstacles`);
    }
  }
  const deg = (r) => (r * 180 / Math.PI).toFixed(0);
  check(!bad.length && tight >= 17 && angle >= 60 * Math.PI / 180 && step < 0.06 && tree >= 20 && thing >= 14 && lineOff >= 27 && Math.min(...unlike) < 0.42, bad.length ? `eight, ${size} m: ${bad.slice(0, 6).join('; ')}` : `eight, ${size} m: ${n} of them have a lap of ${Math.min(...long).toFixed(0)} to ${Math.max(...long).toFixed(0)} m and cross themselves once, at ${deg(angle)}° or more; over the crossing a wheel track rises and falls ${(step * 100).toFixed(1)} cm at the most; no tree stands within ${tree.toFixed(0)} m of it and nothing lies within ${thing.toFixed(0)} m; the line is ${lineOff.toFixed(0)} m from it or more; the smaller loop is ${(Math.min(...unlike) * 100).toFixed(0)} % of the lap at the least; no turn is tighter than ${tight.toFixed(1)} m`);
}

// The stock truck with the bench driver: a race of three laps over the crossing to its end, on a track without obstacles, and without a knock: it never leaves the ground there by more than its springs take.
{
  const { terrain: t, length } = await generateTrail({ kind: 'eight', size: 192, seed: 31, ground: 'rutted' }), r = driveStart(t, t.zones[0], VEHICLE), { terrain: m } = await generateTrail({ kind: 'eight', size: 192, seed: 32, ground: 'muddy', biome: 'marsh-meadow' }); m.zones = [{ ...m.zones[0], laps: 1 }];
  const mud = driveStart(m, m.zones[0], VEHICLE);
  check(r.cleared && r.pitch < 12 && r.roll < 10 && mud.cleared, `eight, drives: the stock truck drives 3 laps of ${length.toFixed(0)} m on rutted dirt ${r.cleared ? `to the end in ${r.time.toFixed(0)} s` : `not to the end: ${r.strayed !== null ? `it left the lane at ${r.strayed.toFixed(0)} m` : `${r.left.toFixed(0)} m short`}`}, pitching ${r.pitch.toFixed(0)}° and rolling ${r.roll.toFixed(0)}° at the most, and a lap through mud ${mud.cleared ? `in ${mud.time.toFixed(0)} s` : 'not to its end'}`);
}
