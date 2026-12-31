// Checks the trail maps: that a recipe always gives the same ground and holds what it promises, that a map baked into a lab file is
// that ground and stays it whatever becomes of the generator, and that the stock truck gets from the trail head to the finish.
// Run: node test/trail.test.mjs
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { VEHICLE, ENV } from '../src/physics/config.js';
import { SURF, SURFACES, RUTS } from '../src/surfaces.js';
import { mudHole, mudThin } from '../src/rutMud.js';
import { PROP, PROPS } from '../src/props.js';
import { World } from '../src/world.js';
import { groundHash } from '../src/together.js';
import { Terrain, simplex } from '../src/terrain.js';
import { plantTrees, layThing, settle, carveRoads, ruts, fillRuts, digMudPit, brushRect, pruneRoads } from '../src/terrainEdit.js';
import { digAt } from '../src/poolEdit.js';
import { buildLab, labDef, labToText, labFromText } from '../src/lab.js';
import { lanesOf, where, spot } from '../src/lanes.js';
import { KINDS, BIOMES, GROUNDS, PROFILES, OBSTACLES, levelOf, along, onTrail, walkTrail, generateTrail, newTrailDef } from '../src/trail.js';
import { TerrainView } from '../src/render/terrainMesh.js';
import { readLab, writeLab, rebuildIndex } from '../tools/labs.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const saidAsync = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
const bits = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
/** What of two grounds is not the same to the last bit: a list of words, empty when they are one. */
const unlike = (a, b) => [
  ...['heights', 'surf', 'mud', 'fmask'].filter((k) => !bits(a[k]).equals(bits(b[k]))),
  ...['trees', 'roads', 'mudPits', 'zones'].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])),
];
const percent = (v) => `${(v * 100).toFixed(1)} %`;
/** The tightest turn of a road, metres: by how much its direction changes over 10 m of it, at the most. */
const turnOf = (P) => { const s = along(P), way = (i) => Math.atan2(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); let most = 0; for (let i = 0, j = 0; i < P.length - 1; i++) { while (j < P.length - 1 && s[j] < s[i] + 10) j++; if (j === P.length - 1) break; const d = way(j) - way(i); most = Math.max(most, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) / (s[j] - s[i])); } return 1 / most; };

// The same recipe twice, with the clock and Math.random out of reach: the same ground, to the last bit. Another seed is another map.
const first = await (async () => {
  const { random } = Math, { now } = Date, no = () => { throw new Error('The generator asked for a random number or the time of its own.'); };
  Math.random = no; Date.now = no;
  try {
    const recipe = { name: 'Twice', size: 256, seed: 2847561239, profile: 'uphill' }, a = await generateTrail(recipe), b = await generateTrail(recipe), c = await generateTrail({ ...recipe, seed: recipe.seed + 1 });
    const same = unlike(a.terrain, b.terrain), other = unlike(a.terrain, c.terrain);
    check(!same.length, same.length ? `recipe: the second time the ${same.join(', ')} came out otherwise. Something in src/trail.js does not come from the seed` : `recipe: the same twice gives the same heights, surfaces, roads and ${a.terrain.trees.length} trees to the last bit`);
    check(['heights', 'surf', 'trees', 'roads'].every((k) => other.includes(k)), `recipe: another seed gives other ${other.join(', ')}`);
    return a;
  } finally { Math.random = random; Date.now = now; }
})();

// The trails that the generator made at f5b5e43, over every size, country, ground, climb and level of obstacles: whatever else it learns to lay, the same recipe gives the same trail.
// Each is [size, seed, country, ground, climb, obstacles, the ground's fingerprint].
{
  const MARKS = [
    [256, 9000, 'pine-forest', 'hardpack', 'uphill', 'none', '265b66fee6c7c3ac'],
    [256, 9137, 'pine-forest', 'rutted', 'downhill', 'some', '2eda27751178830b'],
    [256, 9274, 'pine-forest', 'muddy', 'mix', 'many', '9bd88748fec26f78'],
    [256, 9411, 'pine-forest', 'gravel-road', 'uphill', 'rough', '5b5f0e5c3426351f'],
    [384, 9548, 'mixed-woodland', 'hardpack', 'mix', 'some', '2d4a9be34daea74d'],
    [256, 9685, 'mixed-woodland', 'rutted', 'uphill', 'many', '0c82f58870f4fa4f'],
    [256, 9822, 'mixed-woodland', 'muddy', 'downhill', 'rough', 'c36ee64b238cf4b3'],
    [256, 9959, 'mixed-woodland', 'gravel-road', 'mix', 'none', '034f77680a8b201a'],
    [256, 10096, 'rocky-upland', 'hardpack', 'downhill', 'many', '190f48e7980fe520'],
    [384, 10233, 'rocky-upland', 'rutted', 'mix', 'rough', '87163c0345054ba4'],
    [256, 10370, 'rocky-upland', 'muddy', 'uphill', 'none', '4c684a3bc865412b'],
    [256, 10507, 'rocky-upland', 'gravel-road', 'downhill', 'some', '71f40f70a2a111df'],
    [256, 10644, 'marsh-meadow', 'hardpack', 'uphill', 'rough', 'd07c39012a952627'],
    [256, 10781, 'marsh-meadow', 'rutted', 'downhill', 'none', '70e5c0069c8dff31'],
    [384, 10918, 'marsh-meadow', 'muddy', 'mix', 'some', 'f53fcf1c85d5fe55'],
    [256, 11055, 'marsh-meadow', 'gravel-road', 'uphill', 'many', 'ccb220322d436bad'],
    [256, 11192, 'pine-forest', 'rutted', 'mix', 'some', 'e71a5ad83f9893d7'],
    [512, 11329, 'pine-forest', 'muddy', 'uphill', 'many', '016cc761efb93941'],
    [256, 11466, 'pine-forest', 'gravel-road', 'downhill', 'rough', 'c920160187b3cb89'],
    [256, 11603, 'pine-forest', 'hardpack', 'mix', 'none', '93e9f99bd67eb110'],
    [384, 11740, 'mixed-woodland', 'rutted', 'downhill', 'many', '0253318d646aa12d'],
    [256, 11877, 'mixed-woodland', 'muddy', 'mix', 'rough', '9a159bdc3fe6e496'],
    [512, 12014, 'mixed-woodland', 'gravel-road', 'uphill', 'none', 'aa33a2d3e0c53683'],
    [256, 12151, 'mixed-woodland', 'hardpack', 'downhill', 'some', '758f7c917a9c7735'],
    [256, 12288, 'rocky-upland', 'rutted', 'uphill', 'rough', '1a000fd062358bab'],
    [384, 12425, 'rocky-upland', 'muddy', 'downhill', 'none', '4f0c00dc2cf3cd9f'],
    [512, 12562, 'rocky-upland', 'gravel-road', 'mix', 'some', 'eaede535886f442b'],
    [512, 12699, 'rocky-upland', 'hardpack', 'uphill', 'many', 'f7663cf9dcd0c68f'],
    [512, 12836, 'marsh-meadow', 'rutted', 'mix', 'none', '552de98179be3c6e'],
    [512, 12973, 'marsh-meadow', 'muddy', 'uphill', 'some', '5bdfcc8f4bfe7ca6'],
  ], moved = [];
  for (const [size, seed, biome, ground, profile, obstacles, mark] of MARKS) {
    const now = await generateTrail({ size, seed, biome, ground, profile, obstacles }).then((m) => groundHash(m.terrain), (e) => e.message);
    if (now !== mark) moved.push(`[${size}, ${seed}, '${biome}', '${ground}', '${profile}', '${obstacles}', '${now}'],`);
  }
  check(!moved.length, moved.length ? `trails as before: ${moved.length} of ${MARKS.length} came out otherwise. If trails were not meant to change, undo what did it in src/trail.js. If they were, put these into MARKS in test/trail.test.mjs:\n    ${moved.join('\n    ')}` : `trails as before: ${MARKS.length} recipes give the ground they always gave`);
}

// What a recipe promises, walked along the centre line of the trail and its forks.
for (const size of [256, 512]) for (const { id: profile, way } of PROFILES) {
  const t0 = performance.now(), made = await generateTrail({ size, seed: 11, profile }), ms = performance.now() - t0, t = made.terrain, w = walkTrail(t), [line, ...forks] = t.roads, far = along(line), what = `${size} m, ${profile}`;
  check(!w.faults.length && w.grade > 0.05, `${what}: ${w.faults.length ? w.faults.join('; ') : `${(made.length / 1000).toFixed(2)} km, ${percent(w.grade)} at the steepest, leans ${percent(w.side)} at most, trees ${w.tree.toFixed(1)} m and the pad's edge ${w.edge.toFixed(1)} m away or more; ${ms.toFixed(0)} ms`}`);
  // The road is where its profile says, and nowhere what the ground was before: legs side by side with metres of climb between them leave no mark on it.
  const o = new Float64Array(3); let worst = 0; line.forEach(([x, z], i) => { t.bare(x, z, o); worst = Math.max(worst, Math.abs(o[0] - made.heights[i][1])); });
  const y = made.heights.map((h) => h[1]), net = y[y.length - 1] - y[0];
  check(worst < 0.1 && far.every((s, i) => s === made.heights[i][0] || Math.abs(s - made.heights[i][0]) < 0.5) && (way ? net * way > 40 : Math.abs(net) < 20) && Math.max(...y) - Math.min(...y) <= 150, `${what}: the trail lies on its profile to ${(worst * 100).toFixed(0)} cm, and ends ${Math.abs(net).toFixed(0)} m ${net > 0 ? 'above' : 'below'} its start`);
  // A fork shares its ends with the trail and is another way in between.
  const off = ([x, z]) => Math.min(...line.map(([a, b]) => Math.hypot(a - x, b - z))), on = (p) => line.some((q) => q[0] === p[0] && q[1] === p[1]), wide = forks.map((P) => Math.max(...P.map(off)));
  check(forks.length === made.forks && forks.length > 0 && forks.every((P) => on(P[0]) && on(P[P.length - 1])) && wide.every((d) => d > 20), `${what}: ${forks.length} ${forks.length === 1 ? 'fork leaves' : 'forks leave'} the trail and ${forks.length === 1 ? 'joins' : 'join'} it again, ${wide.map((d) => d.toFixed(0)).join(', ')} m aside in between`);
  // They can be driven at the trail's pace: no turn is tighter than its hairpins, and every fork has ruts to follow. And there are enough of them.
  const turns = t.roads.map(turnOf), ruts = (P) => { let n = 0; for (const [x, z] of P) { let w = 0; for (let a = -1; a <= 1; a += 0.5) for (let b = -1; b <= 1; b += 0.5) w = Math.max(w, t.surf[Math.round((z + b + t.half) * t.inv) * t.nv + Math.round((x + a + t.half) * t.inv)] >> 3); if (w) n++; } return n / P.length; }, share = forks.map(ruts);
  check(turns.every((r) => r > 16) && share.every((q) => q > 0.95) && made.length / forks.length < 850, `${what}: the trail turns with a radius of ${turns[0].toFixed(0)} m or more and its forks with ${Math.min(...turns.slice(1)).toFixed(0)} m, ${percent(Math.min(...share))} of a fork at least has ruts, and there is one every ${(made.length / forks.length).toFixed(0)} m`);
  // Uphill is a climb also where the pad is large and the trail long: it has pitches near what the ground allows.
  const pitch = Math.max(...made.heights.slice(1).map(([s, h], i) => Math.abs(h - made.heights[i][1]) / (s - made.heights[i][0] || 1)));
  check(pitch > 0.1, `${what}: its steepest pitch is planned with ${percent(pitch)}${way ? `, ${percent(made.climb / made.length)} on the whole` : ''}`);
  // The country round it: dry, not cut into walls, and no more trees than a shared track may have.
  let steep = 0, low = Infinity, high = -Infinity; for (let iz = 1; iz < t.nv - 1; iz++) for (let k = iz * t.nv + 1, e = k + t.nv - 2; k < e; k++) { const h = t.heights[k]; low = Math.min(low, h); high = Math.max(high, h); if (Math.hypot(t.heights[k + 1] - t.heights[k - 1], t.heights[k + t.nv] - t.heights[k - t.nv]) > 1.2) steep++; }
  check(low > 1 && high - low < 200 && steep / t.heights.length < 0.001 && t.trees.length > size && t.trees.length <= 3500 && t.trees.every((q) => Math.max(Math.abs(q.x), Math.abs(q.z)) < t.half), `${what}: the ground goes from ${low.toFixed(0)} to ${high.toFixed(0)} m, ${percent(steep / t.heights.length)} of it is steeper than 50 degrees, and ${t.trees.length} trees stand on it`);
}

// Every ground goes with every country: the trail is of what it should be, no steeper than it may be there, with its mud where mud belongs, and nothing in the way.
const CAP = { hardpack: 9, rutted: 9, muddy: 5, 'gravel-road': 8 }, MADE = { hardpack: SURF.DIRT, rutted: SURF.DIRT, muddy: SURF.DIRT, 'gravel-road': SURF.GRAVEL }, muddy = [];   // the steepest in degrees, a third more in the rocky upland where there is no mud
// What a reader of the README's tables looks for. Of a country: the commonest surface off the trail and the next; what grows there, the commonest first; how many of them at 256 m;
// how far, in metres, the highest knoll off the trail stands above the ground 20 m round it. Of a ground: how deep its ruts are without the holes under the mud, in centimetres.
const LOOKS = {
  'pine-forest': { floor: [SURF.GRASS, SURF.DIRT], kinds: [PROP.CONIFER], many: [500, 1100], knoll: [1.5, 5] },
  'mixed-woodland': { floor: [SURF.GRASS, SURF.DIRT], kinds: [PROP.BROADLEAF, PROP.BUSH, PROP.CONIFER], many: [500, 1100], knoll: [1.5, 5] },
  'rocky-upland': { floor: [SURF.ROCK, SURF.GRAVEL], kinds: [PROP.CONIFER], many: [60, 250], knoll: [6, 14] },
  'marsh-meadow': { floor: [SURF.GRASS, SURF.MUD], kinds: [PROP.BUSH, PROP.POST], many: [150, 400], knoll: [0.3, 1.5] },
}, DEEP = { hardpack: [5, 8], rutted: [11, 15], muddy: [11, 15.5], 'gravel-road': [2, 5] };
/** The keys of what is counted, the most frequent first, without those that make up less than one in a hundred. */
const byCount = (list) => { const n = new Map(); for (const k of list) n.set(k, (n.get(k) || 0) + 1); return [...n].filter((e) => e[1] >= 0.01 * list.length).sort((a, b) => b[1] - a[1]).map((e) => e[0]); };
for (const [i, biome] of ['pine-forest', 'mixed-woodland', 'rocky-upland', 'marsh-meadow'].entries()) for (const [j, ground] of Object.keys(CAP).entries()) {
  const what = `${biome}, ${ground}`; let made;
  try { made = await generateTrail({ seed: 40 + 4 * i + j, biome, ground, profile: PROFILES[(i + j) % 3].id }); } catch (e) { check(false, `${what}: ${e.message}`); continue; }
  const { terrain: t } = made, w = walkTrail(t), cap = Math.tan(CAP[ground] * Math.PI / 180) * (biome === 'rocky-upland' && ground !== 'muddy' ? 4 / 3 : 1), S = t.surf, bad = [...w.faults], o = new Float64Array(3);
  const spots = t.roads.flatMap((P) => P.slice(1).map(([x, z], i) => { const l = Math.hypot(x - P[i][0], z - P[i][1]); return [x, z, (z - P[i][1]) / l, (P[i][0] - x) / l]; })), nearest = (x, z) => Math.min(...spots.map((s) => Math.hypot(s[0] - x, s[1] - z)));
  if (w.grade > cap) bad.push(`it climbs ${percent(w.grade)} where ${percent(cap)} is the most`);
  if (spots.some(([x, z, a, b]) => [-1.5, -0.75, 0, 0.75, 1.5].some((d) => t.bareSurface(x + a * d, z + b * d) !== MADE[ground]))) bad.push('something else than its own surface is under the wheels');
  let wall = 0; for (const [x, z, a, b] of spots) for (const d of [-10, -9, -8, -7, -6, -5, -4, -3, 3, 4, 5, 6, 7, 8, 9, 10]) { t.bare(x + a * d, z + b * d, o); if (!t.mudPits.some((p) => Math.hypot(p.x - x - a * d, p.z - z - b * d) < 2 * p.rx)) wall = Math.max(wall, Math.hypot(o[1], o[2])); }
  if (wall > 1.75) bad.push(`the ground beside it is as steep as ${percent(wall)}, a wall`);
  let low = Infinity, bare = 0, stray = 0; const inPit = (x, z) => t.mudPits.some((p) => Math.hypot(p.x - x, p.z - z) < 1.2 * p.rx);
  for (let k = 0; k < S.length; k++) { low = Math.min(low, t.heights[k]); if (t.mud[k] && !(S[k] >> 3)) bare++; if ((S[k] & 7) === SURF.MUD) { const x = (k % t.nv) * t.cell - t.half, z = Math.floor(k / t.nv) * t.cell - t.half; if (!inPit(x, z) && (biome !== 'marsh-meadow' || nearest(x, z) < 8)) stray++; } }
  if (!(low > 0)) bad.push(`its lowest spot is at ${low.toFixed(1)} m, where water stands`);
  if (bare || stray) bad.push(`${bare} ground points without a rut have mud on them, and ${stray} are of mud outside the pits`);
  const wet = spots.filter(([x, z]) => { for (let a = -1; a <= 1; a += 0.5) for (let b = -1; b <= 1; b += 0.5) if (t.mud[Math.round((z + b + t.half) * t.inv) * t.nv + Math.round((x + a + t.half) * t.inv)]) return true; return false; }).length / spots.length;
  if (ground === 'muddy') {
    muddy.push(made);
    if (wet < 0.9) bad.push(`only ${percent(wet)} of it has mud in the ruts`);
    if (!t.mudPits.length || t.mudPits.length > 24) bad.push(`it has ${t.mudPits.length} mud pits`);
    for (const p of t.mudPits) {
      let rim = Infinity; for (let a = 0; a < 6.3; a += 0.2) for (const q of [1.2, 1.4, 1.6]) { t.bare(p.x + q * p.rx * Math.cos(a), p.z + q * p.rx * Math.sin(a), o); rim = Math.min(rim, o[0]); }
      if (rim < p.y - 0.02) bad.push(`the mud pit at ${p.x}, ${p.z} stands ${((p.y - rim) * 100).toFixed(0)} cm above the ground beside it`);
      if (nearest(p.x, p.z) < 1.18 * p.rx + 3) bad.push(`the mud pit at ${p.x}, ${p.z} reaches into the trail`);
    }
    // Thin in one patch and sticky in the next, and deep in one and shallow in the next.
    const M = [...t.mud].filter((m) => m), part = (a, q) => a.sort((x, y) => x - y)[Math.floor(q * a.length)], thin = M.map(mudThin), hole = M.map(mudHole), spread = [part(thin, 0.1), part(thin, 0.9), part(hole, 0.1), part(hole, 0.9)];
    if (!(spread[0] < 0.4 && spread[1] > 0.6 && spread[2] < 0.01 && spread[3] > 0.02)) bad.push(`its mud is the same all along: from ${spread[0].toFixed(2)} to ${spread[1].toFixed(2)} thin, with holes of ${(spread[2] * 100).toFixed(0)} to ${(spread[3] * 100).toFixed(0)} cm under it`);
    const lost = t.trees.filter((q) => t.mudPits.some((p) => Math.hypot(p.x - q.x, p.z - q.z) < 1.2 * p.rx)).length;
    if (lost) bad.push(`${lost} trees or bushes stand in a mud pit`);
  } else if (wet || t.mudPits.length) bad.push('it has mud, on a ground without any');
  // The country looks as it should, and the ruts are as deep as they should be.
  const { floor, kinds, many, knoll } = LOOKS[biome], at = (x, z) => Math.round((z + t.half) * t.inv) * t.nv + Math.round((x + t.half) * t.inv), off = []; let high = -Infinity;
  for (let z = 26 - t.half; z < t.half - 25; z += 4) for (let x = 26 - t.half; x < t.half - 25; x += 4) {
    const d = nearest(x, z); if (d > 14) off.push(S[at(x, z)] & 7);
    if (d > 20) { let round = 0; for (let a = 0; a < 8; a++) round += t.heights[at(x + 20 * Math.cos(a * Math.PI / 4), z + 20 * Math.sin(a * Math.PI / 4))] / 8; high = Math.max(high, t.heights[at(x, z)] - round); }
  }
  const lies = byCount(off), grows = byCount(t.trees.map((q) => q.kind)), names = (list, of) => list.map((k) => of[k].id).join(', '), within = (v, [a, b]) => v >= a && v <= b;
  if (lies.slice(0, 2).join() !== floor.join()) bad.push(`off the trail lies ${names(lies, SURFACES)}, where it should be ${names(floor, SURFACES)}`);
  if (grows.join() !== kinds.join()) bad.push(`what grows there is ${names(grows, PROPS)}, where it should be ${names(kinds, PROPS)}`);
  if (!within(t.trees.length, many)) bad.push(`${t.trees.length} trees and bushes stand there, where it should be ${many.join(' to ')}`);
  if (!within(high, knoll)) bad.push(`its highest knoll stands ${high.toFixed(1)} m above what is round it, where it should be ${knoll.join(' to ')} m`);
  if (biome === 'marsh-meadow' ? made.climb > 15 : PROFILES[(i + j) % 3].way && made.climb < 30) bad.push(`the trail climbs ${made.climb.toFixed(0)} m in all, ${biome === 'marsh-meadow' ? 'much for a meadow' : 'little for hills'}`);
  if (biome === 'rocky-upland' && ground !== 'muddy' && w.grade < cap * 0.8) bad.push(`it climbs ${percent(w.grade)} at the most, no more than elsewhere`);
  const deep = spots.reduce((sum, [x, z]) => { let r = 0; for (let a = -1.5; a <= 1.5; a += 0.5) for (let b = -1.5; b <= 1.5; b += 0.5) { const s = S[at(x + a, z + b)]; r = Math.max(r, (s >> 3) / 31 * RUTS[s & 7].depth * 100); } return sum + r; }, 0) / spots.length;
  if (!within(deep, DEEP[ground])) bad.push(`its ruts are ${deep.toFixed(1)} cm deep, where it should be ${DEEP[ground].join(' to ')} cm`);
  check(!bad.length, `${what}: ${bad.length ? [...new Set(bad)].join('; ') : `${percent(w.grade)} at the steepest of ${percent(cap)}, ${t.trees.length} trees and bushes, ${ground === 'muddy' ? `mud in the ruts of ${percent(wet)} of it and in ${t.mudPits.length} pits beside it` : 'no mud on it'}, the lowest ground at ${low.toFixed(1)} m; ruts of ${deep.toFixed(0)} cm, ${names(lies.slice(0, 2), SURFACES)} beside it, ${names(grows, PROPS)}, knolls of ${high.toFixed(1)} m`}`);
}

// What lies on the trail. With every country and every ground: the level of obstacles changes neither the line nor the ground, only what lies there and the trees that make room for it; it is the same every time;
// what one meets is as high as the level says and no higher, nearer together from one level to the next, and what makes one country unlike another; and it keeps clear of start, finish and forks.
{
  const LIES = { 'pine-forest': ['timber', 'roots', 'stone', 'stub'], 'mixed-woodland': ['timber', 'roots', 'stone', 'stub'], 'rocky-upland': ['stone', 'flagstone'], 'marsh-meadow': ['timber', 'stone'] }, HIGH = { some: 0.36, many: 0.41, rough: 0.46 }, bad = [], spots = { some: 0, many: 0, rough: 0 }, seen = new Set(); let n = 0, clear = Infinity;
  const things = (t) => t.trees.filter((q) => PROPS[q.kind].lies), stand = (t) => t.trees.filter((q) => !PROPS[q.kind].lies);
  for (const [i, { id: biome }] of BIOMES.entries()) for (const [j, { id: ground }] of GROUNDS.entries()) {
    const recipe = { seed: 600 + 4 * i + j, biome, ground, profile: PROFILES[(i + j) % 3].id }, bare = await generateTrail({ ...recipe, obstacles: 'none' }), kinds = new Set(), many = {};
    if (things(bare.terrain).length || bare.obstacles || 'obstacles' in bare.terrain.lab.trail || unlike(bare.terrain, (await generateTrail(recipe)).terrain).length) bad.push(`${biome}, ${ground}: "none" is not the bare trail that a recipe without a level gives`);
    for (const level of ['some', 'many', 'rough']) {
      const what = `${biome}, ${ground}, ${level}`, made = await generateTrail({ ...recipe, obstacles: level }), { terrain: t } = made, on = onTrail(t), woods = new Set(stand(bare.terrain).map((q) => JSON.stringify(q))), lost = woods.size - stand(t).length; n++;
      const other = unlike(bare.terrain, t).filter((k) => k !== 'trees'); if (other.length) bad.push(`${what}: its ${other.join(', ')} are not those of the bare trail`);
      if (stand(t).some((q) => !woods.has(JSON.stringify(q))) || lost > 0.15 * woods.size) bad.push(`${what}: other trees stand there, or ${lost} of ${woods.size} are gone`);
      if (walkTrail(t).faults.length) bad.push(`${what}: ${walkTrail(t).faults.join('; ')}`);
      if (level === 'many' && unlike(t, (await generateTrail({ ...recipe, obstacles: level })).terrain).length) bad.push(`${what}: it came out otherwise the second time`);
      // Measured here on its own, and not taken from the walk: how high, how near to where it has to be clear, and whether a trunk stands in one.
      for (const q of on) {
        kinds.add(PROPS[q.kind].id); if (q.h > HIGH[level]) bad.push(`${what}: a ${PROPS[q.kind].id} ${(q.h * 100).toFixed(0)} cm high lies on it`);
        for (const [x, z] of [[t.zones[0].x, t.zones[0].z], t.zones[0].goal, ...t.roads.slice(1).flatMap((P) => [P[0], P[P.length - 1]])]) clear = Math.min(clear, Math.hypot(q.x - x, q.z - z) - q.r);
      }
      // The ground is asked at the trunk's middle and round it. (A trunk may stand on a slope of a log's foot under the ground, so what counts is what comes out of it.)
      if (stand(t).some((q) => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => t.lyingAt(q.x + a * q.r, q.z + b * q.r)))) bad.push(`${what}: a tree stands in a rock or a log`);
      if (things(t).length <= on.length) bad.push(`${what}: nothing lies off the trail`);
      if (t.lab.trail.obstacles !== level || /undefined/.test(t.lab.tip)) bad.push(`${what}: the recipe or the tip does not say so`);
      many[level] = made.obstacles; spots[level] += made.obstacles;
    }
    if (!(many.some > 3 && many.many > 1.2 * many.some && many.rough > many.many)) bad.push(`${biome}, ${ground}: ${many.some}, ${many.many} and ${many.rough} spots from some to rough`);
    for (const k of kinds) seen.add(`${biome} ${k}`); if (kinds.has('flagstone') !== (biome === 'rocky-upland') || kinds.has('stub') && !LIES[biome].includes('stub')) bad.push(`${biome}, ${ground}: on it lie ${[...kinds].join(', ')}`);
  }
  for (const [biome, kinds] of Object.entries(LIES)) for (const k of kinds) if (!seen.has(`${biome} ${k}`)) bad.push(`${biome}: no ${k} on any of its trails`);
  if (!(clear >= 14)) bad.push(`something lies ${clear.toFixed(1)} m from a start, a finish or a fork`);
  check(!bad.length, bad.length ? `obstacles: ${[...new Set(bad)].slice(0, 6).join('; ')}` : `obstacles: on ${n} trails with rocks, logs and roots the line and the ground are those of the bare trail, to the last bit; ${spots.some}, ${spots.many} and ${spots.rough} spots on them from some to rough, ${clear.toFixed(1)} m or more from every start, finish and fork`);
}

// On the largest pad trees and things together stay under what a shared track may have. The woods get thinner for it, and what lies on the trail stays.
{
  const got = []; for (const [biome, ground] of [['mixed-woodland', 'hardpack'], ['rocky-upland', 'gravel-road']]) { const { terrain: t, obstacles, walk } = await generateTrail({ size: 512, seed: 11, biome, ground, obstacles: 'rough' }), lie = t.trees.filter((q) => PROPS[q.kind].lies).length; got.push({ biome, all: t.trees.length, lie, obstacles, faults: walk.faults }); }
  check(got.every((g) => !g.faults.length && g.all <= 3500 && g.obstacles > 80 && g.lie > g.obstacles), `obstacles: at 512 m, ${got.map((g) => `${g.biome} has ${g.obstacles} spots, and ${g.all} trees and things of which ${g.lie} lie${g.faults.length ? ` (${g.faults.join('; ')})` : ''}`).join('; ')}`);
}

// Two spots in a row are never of one sort: a driver who found the way past one has to look again at the next. Told apart by what lies across: a log, half a log, rocks, roots.
{
  const { terrain: t } = await generateTrail({ seed: 77, biome: 'pine-forest', obstacles: 'rough' }), [line] = t.roads, s = along(line), at = (q) => { let k = 0, d = Infinity; line.forEach(([x, z], i) => { const e = Math.hypot(q.x - x, q.z - z); if (e < d) { d = e; k = i; } }); return [s[k], d]; };
  const met = onTrail(t).map((q) => [...at(q), q]).filter(([, d]) => d < 4).sort((a, b) => a[0] - b[0]), groups = []; for (const [far, , q] of met) { const g = groups[groups.length - 1]; if (g && far - g.far < 10) { g.of.push(q); g.far = far; } else groups.push({ far, of: [q] }); }
  const sort = ({ of }) => (of.some((q) => q.kind === PROP.TIMBER) ? (of.filter((q) => q.kind === PROP.TIMBER).length > 1 ? 'twin' : of[0].r > 2.5 ? 'log' : 'half') : of.some((q) => q.kind === PROP.ROOTS) ? 'stump' : 'rocks'), row = groups.map(sort), twice = row.filter((k, i) => i && k === row[i - 1]).length;
  check(row.length > 12 && !twice && new Set(row).size >= 4, `obstacles: one after the other along a trail through the pines lie ${row.join(', ')}${twice ? `, ${twice} times the same twice in a row` : ''}`);
}

// Nobody starts or finishes beside a mud pit.
try {
  let near = Infinity, n = 0;
  for (let seed = 1; seed <= 12; seed++) { const { terrain: t } = await generateTrail({ seed, biome: 'marsh-meadow', ground: 'muddy' }), z = t.zones[0]; for (const p of t.mudPits) { n++; for (const [x, y] of [[z.x, z.z], z.goal]) near = Math.min(near, Math.hypot(p.x - x, p.z - y) - p.rx); } }
  check(n > 24 && near > 10, `pits: the nearest of ${n} in 12 muddy maps is ${near.toFixed(1)} m from where the truck starts or finishes`);
} catch (e) { check(false, `pits: ${e.message}`); }

// In the marsh the mud lies in the hollows: lower than the grass round it.
try {
  const { terrain: t } = await generateTrail({ seed: 3, biome: 'marsh-meadow' }), o = new Float64Array(3), y = (x, z) => { t.bare(x, z, o); return o[0]; }, deep = [];
  for (let z = 30 - t.half; z < t.half - 30; z += 2) for (let x = 30 - t.half; x < t.half - 30; x += 2) if (t.bareSurface(x, z) === SURF.MUD) { let round = 0; for (let a = 0; a < 16; a++) round += y(x + 20 * Math.cos(a * Math.PI / 8), z + 20 * Math.sin(a * Math.PI / 8)) / 16; deep.push(round - y(x, z)); }
  const lower = deep.filter((d) => d > 0).length / deep.length;
  check(deep.length > 100 && lower > 0.9, `marsh: of ${deep.length} spots of mud in the meadow ${percent(lower)} lie lower than the ground 20 m round them, by ${(deep.reduce((s, d) => s + d, 0) / deep.length).toFixed(1)} m on average`);
} catch (e) { check(false, `marsh: ${e.message}`); }

// The densest woods at the largest size stay under what a shared track may have, with room for some more. Where more would grow, they are thinner all over and not cut off at one end.
try {
  const t0 = performance.now(), { terrain: t } = await generateTrail({ size: 512, seed: 11, biome: 'mixed-woodland', ground: 'muddy' }), ms = performance.now() - t0, faults = walkTrail(t).faults;
  check(!faults.length && t.trees.length > 1500 && t.trees.length <= 3500 && t.mudPits.length > 12 && t.mudPits.length <= 24, `512 m, mixed-woodland, muddy: ${faults.join('; ') || `${t.trees.length} trees and bushes, ${t.mudPits.length} mud pits; ${ms.toFixed(0)} ms`}`);
  const { trees } = BIOMES.find((b) => b.id === 'mixed-woodland'), { thin } = trees; let full; try { trees.thin = 1; full = (await generateTrail({ size: 512, seed: 11, biome: 'mixed-woodland' })).terrain.trees; } finally { trees.thin = thin; }
  const parts = [0, 0, 0, 0, 0, 0, 0, 0]; for (const q of full) { parts[Math.floor((q.z + 256) / 128)]++; parts[4 + Math.floor((q.x + 256) / 128)]++; }
  check(full.length === 3500 && Math.max(...parts) < 1.25 * Math.min(...parts), `trees: where far more would grow there are ${full.length}, ${parts.slice(0, 4).join(', ')} in the four strips from one edge to the other and ${parts.slice(4).join(', ')} the other way`);
} catch (e) { check(false, `512 m, mixed-woodland, muddy: ${e.message}`); }

// The walk finds what is wrong with a trail, on the trail and on its forks alike.
{
  const { terrain: t } = await generateTrail({ seed: 5 }), [line, fork] = t.roads, was = t.heights.slice(), mid = fork.length >> 1, k = (P, i) => Math.round((P[i][1] + t.half) * t.inv) * t.nv + Math.round((P[i][0] + t.half) * t.inv), clean = walkTrail(t).faults.length;
  const hump = (at) => { for (let i = -3; i < 4; i++) for (let j = -3; j < 4; j++) t.heights[at + i * t.nv + j] += 2; const said = walkTrail(t).faults.join('; '); t.heights.set(was); return said; };
  const moved = (P, i, x, z) => { const p = P[i]; P[i] = [x, z]; const said = walkTrail(t).faults.join('; '); P[i] = p; return said; };
  const tree = ([x, z]) => { const had = [...t.trees]; plantTrees(t, x, z, 0.5, 1, 0, () => 0.5); settle(t); const said = walkTrail(t).faults.join('; '); t.trees = had; t.indexTrees(); return said; };
  const said = { 'a tree on the trail': [tree(line[60]), /a tree stands/], 'a tree on a fork': [tree(fork[mid]), /a tree stands/], 'a hump on the trail': [hump(k(line, 200)), /it climbs/], 'a hump on a fork': [hump(k(fork, mid)), /it climbs/], 'a trail by the edge of the pad': [moved(line, 60, t.half - 20, 0), /of the pad's edge/], 'a fork with a corner': [moved(fork, mid, fork[mid][0] + 3, fork[mid][1] + 3), /it turns/] };
  const pit = (n, x, z) => { t.mudPits = Array.from({ length: n }, () => ({ x, z, rx: 2, rz: 2, y: 5 })); const text = walkTrail(t).faults.join('; '); t.mudPits = []; return text; }, rock = (() => { const had = [...t.trees]; layThing(t, PROP.ROCK, ...line[60], 0, 0.3, 0.2); const text = walkTrail(t).faults.join('; '); t.trees = had; t.indexTrees(); return text; })();
  Object.assign(said, { 'a mud pit on a fork': [pit(1, ...fork[mid]), /a mud pit comes within/], 'mud pits on a ground without any': [pit(3, 0, 0), /3 mud pits beside it where 0 is the most/], 'a rock on the trail': [rock, /something lies/] });
  // The same rock on a trail that has obstacles: it may lie there, but not a larger one than the level has, and not where the truck starts.
  { const lay = (i, r, h) => { const had = [...t.trees]; layThing(t, PROP.ROCK, ...line[i], 0, r, h); const text = walkTrail(t).faults.join('; '); t.trees = had; t.indexTrees(); return text; }; t.lab.trail.obstacles = 'many'; Object.assign(said, { 'a rock too large for its level': [lay(60, 0.6, 0.5), /rock lies on it that comes 50 cm out of the ground/], 'a rock at the start': [lay(8, 0.3, 0.2), /m from where the truck starts/] }); if (lay(60, 0.3, 0.2)) said['no fault with a rock that may lie there'] = [lay(60, 0.3, 0.2), /^$/]; delete t.lab.trail.obstacles; }
  t.lab.trail.ground = 'muddy'; said['more than a muddy trail may climb'] = [walkTrail(t).faults.join('; '), /it climbs .* where 8\.7 % is the most/]; t.lab.trail.ground = 'hardpack';
  const missed = Object.keys(said).filter((w) => !said[w][1].test(said[w][0]));
  check(!clean && !missed.length, missed.length ? `walk: it does not find ${missed.join(', nor ')}. See walkTrail` : `walk: it finds ${Object.keys(said).join(', ')} (${said['a tree on a fork'][0]})`);
}

// A seed whose first try does not pass the walk is grown again, from other streams of the same seed, and that comes out the same every time.
{
  let seed = 0, made; do try { made = await generateTrail({ seed: ++seed, profile: 'uphill' }); } catch { made = null; } while (made && !(made.tries > 1) && seed < 150);
  const twice = made?.tries > 1 && await generateTrail({ seed, profile: 'uphill' }), same = twice && !unlike(made.terrain, twice.terrain).length;
  check(same && !walkTrail(made.terrain).faults.length, same ? `again: seed ${seed} takes ${made.tries} tries, and gets a trail that passes the walk, the same one every time` : `again: ${!made ? `no trail came of seed ${seed}. Is one that fails still grown again?` : twice ? `seed ${seed} does not come out the same twice` : 'none of 150 seeds took a second try, so this holds nothing any more. Is one that fails still found out?'}`);
}

// Where a fork begins to run beside the trail the ground goes over from the one to the other little by little: no step lies across the trail there.
{
  const t = Terrain.flat({ size: 64, cell: 0.5, level: 5, surface: SURF.GRASS }), n = 27, straight = Array.from({ length: n }, (_, i) => [0, 2 * i - 26]), beside = straight.map(([, z], i) => [0.4 * i, z]), o = new Float64Array(3);
  carveRoads(t, [straight, beside], { profiles: [straight.map(() => 5), beside.map((_, i) => 5 + 0.05 * i)] });
  let step = 0, last = 5; for (let z = -20; z < 25; z += 0.5) { t.bare(1, z, o); if (z > -20) step = Math.max(step, Math.abs(o[0] - last)); last = o[0]; }
  check(step < 0.03, `forks: beside a road that leaves it and climbs, the ground a wheel runs over on the trail changes by ${(step * 100).toFixed(1)} cm from one point to the next at most`);
}

// What is drawn. The country goes on beyond the pad without a gap to look through, and where snow lies, high up, the road can be seen.
{
  const { terrain: t } = await generateTrail({ size: 512, seed: 5, profile: 'downhill' }), view = Object.assign(Object.create(TerrainView.prototype), { t, noise: simplex(977), material: null }), { attributes: { position: p }, index } = view._apron(t.lab).geometry;
  // The lowest that the apron comes at each point of the pad's edge: its triangles that stand upright there.
  const low = new Map(), key = (x, z) => `${x},${z}`; let gap = -Infinity, off = 0;
  for (let i = 0; i < index.count; i += 3) { const v = [0, 1, 2].map((j) => index.getX(i + j)), on = v.filter((q) => Math.max(Math.abs(p.getX(q)), Math.abs(p.getZ(q))) === t.half); if (on.length === 3) for (const q of on) low.set(key(p.getX(q), p.getZ(q)), Math.min(low.get(key(p.getX(q), p.getZ(q))) ?? Infinity, p.getY(q))); }
  for (const side of [(d) => [d, -t.half], (d) => [d, t.half], (d) => [-t.half, d], (d) => [t.half, d]]) for (let i = 0; i < t.n; i++) {
    const at = (j) => side(j * t.cell - t.half), a = i - i % 8, q = (i % 8) / 8, h = t.heightAt(...at(i)), line = (f) => f(...at(a)) * (1 - q) + f(...at(a + 8)) * q;
    off = Math.max(off, line((x, z) => t.heightAt(x, z)) - h); gap = Math.max(gap, line((x, z) => low.get(key(x, z)) ?? Infinity) - h);
  }
  check(gap < 0, gap < 0 ? `drawn: the pad's edge is up to ${(off * 100).toFixed(1)} cm lower than the country drawn beyond it, and what hangs down there closes the gap` : `drawn: the pad's edge is up to ${(off * 100).toFixed(1)} cm lower than the country drawn beyond it, and one can look through`);
  // How light the ground is drawn at every point of the trail, and in the grass 8 m beside it.
  const drawn = new Float32Array(t.heights.length), chunks = t.n / 64, light = { road: [], country: [] }, point = (x, z) => Math.round((z + t.half) * t.inv) * t.nv + Math.round((x + t.half) * t.inv);
  for (let c = 0; c < chunks ** 2; c++) { const { position: at, color } = view._build(c % chunks, Math.floor(c / chunks), 1).attributes; for (let v = 0; v < 65 * 65; v++) drawn[point(at.getX(v), at.getZ(v))] = color.getX(v) + color.getY(v) + color.getZ(v); }
  t.roads[0].forEach(([x, z], i, P) => { if (!i || t.heightAt(x, z) < 95) return; const l = Math.hypot(x - P[i - 1][0], z - P[i - 1][1]), k = point(x + (z - P[i - 1][1]) / l * 8, z - (x - P[i - 1][0]) / l * 8); light.road.push(drawn[point(x, z)]); if ((t.surf[k] & 7) === SURF.GRASS) light.country.push(drawn[k]); });
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  check(light.road.length > 100 && mean(light.country) > 1.5 && mean(light.road) < mean(light.country) / 2, `drawn: above 95 m the country is white (${mean(light.country).toFixed(2)}) and the road through it is not (${mean(light.road).toFixed(2)})`);
  // From the one to the other the snow gets less little by little: a hard edge would show the cells of the ground's grid as a row of teeth. How large a part of the way from white to brown lies between two points next to each other.
  const steps = []; t.roads[0].forEach(([x, z], i, P) => { if (!i || t.heightAt(x, z) < 105) return; const l = Math.hypot(x - P[i - 1][0], z - P[i - 1][1]), a = (z - P[i - 1][1]) / l, b = (P[i - 1][0] - x) / l, at = Array.from({ length: 13 }, (_, d) => drawn[point(x + a * d / 2, z + b * d / 2)]); if (at[12] < 1.8) return; let most = 0; for (let d = 1; d < 13; d++) most = Math.max(most, Math.abs(at[d] - at[d - 1])); steps.push(most / (at[12] - Math.min(...at))); });
  check(steps.length > 50 && mean(steps) < 0.5, `drawn: at the edge of the snow ${percent(mean(steps))} of the way from white to the road's brown lies between two points of the ground's grid${mean(steps) < 0.5 ? '' : ', which shows as a row of teeth. See snowLeft'}`);
}

// Baked into a lab file it is the same ground, after one save and after two.
const { terrain: ground, base } = first, def = await labDef(ground, base);
{
  const text = labToText(def), one = await buildLab(labFromText(text)), again = labToText(await labDef(one.terrain, one.base)), two = await buildLab(labFromText(again));
  const bad = [...unlike(ground, one.terrain), ...unlike(ground, two.terrain)];
  check(!bad.length && again === text, bad.length ? `file: the ground that comes back differs in its ${[...new Set(bad)].join(', ')}` : `file: a map of ${(text.length / 1e6).toFixed(1)} MB comes back as the ground it was made from, to the last bit, and saved again it is the same file`);
  check(def.trail.seed === 2847561239 && Object.keys(def.trail).join() === 'v,seed,biome,ground,profile' && def.starts.length === 1 && def.starts[0].follow === true && !!def.starts[0].goal && /km through pine forest on hardpack dirt, climbing \d+ m\. It forks/.test(def.tip), `file: it says where it came from (${Object.values(def.trail).join(', ')}) and what it is: "${def.tip}"`);
}

// So does one with mud in its ruts and pits beside it.
if (muddy.length) {
  const { terrain: t, base: bare } = muddy[0], back = await buildLab(labFromText(labToText(await labDef(t, bare)))), bad = unlike(t, back.terrain);
  check(!bad.length, bad.length ? `file: a muddy trail that comes back differs in its ${bad.join(', ')}` : `file: a muddy trail with its ${t.mudPits.length} pits comes back to the last bit`);
}

// The timed way, which Challenges and other game mods hold a truck to, is the trail and not its forks. The start says so.
{
  const lane = lanesOf(ground)[0], out = new Float64Array(2), off = ground.roads.slice(1).map((P) => { where(lane, ...P[P.length >> 1], 0, out, Infinity); return out[1]; }), { tip } = def.starts[0];
  check(off.every((d) => d > lane.side) && /With Challenges on, keep to the one between the low poles/.test(tip) && !/both ways/.test(def.tip), `lane: a fork leads ${off.map((d) => d.toFixed(0)).join(', ')} m aside, out of the lane of ${lane.side} m to either side, and the start says: "${tip}"`);
}

// What becomes of the generator later is nothing to a map that is there: its ground is data.
{
  const { relief } = BIOMES[0], { high } = relief, { wear } = GROUNDS[0]; let now, kept;
  try { relief.high = high * 1.1; GROUNDS[0].wear = wear / 2; now = await newTrailDef({ name: 'Twice', size: 256, seed: 2847561239, profile: 'uphill' }); kept = (await buildLab(def)).terrain; } finally { relief.high = high; GROUNDS[0].wear = wear; }
  const bad = unlike(ground, kept);
  check(!bad.length && now.data !== def.data, bad.length ? `later: a saved map changed in its ${bad.join(', ')} with the generator` : 'later: with other hills and other ruts in the generator a new map of the same recipe is another one, and the saved one is what it was, to the last bit');
}

/** Drive the first truck of `world` along the lane to its end or until it is stuck: { outcome, off (from the middle at most, metres), steps }. It holds the trail as far as it has got, and looks 5 m ahead. In low range, locked, at `cap` km/h at most, with the pedal at `gas`. */
function follow(world, lane, cap = 14, gas = 0.5) {
  const v = world.vehicles[0], c = v.chassis, o = new Float64Array(2), at = new Float64Array(4);
  world.send({ type: 'transfer', value: '4L' }); for (const axle of ['front', 'rear']) world.send({ type: 'lock', axle, value: true });
  let outcome = '', done = 0, off = 0, last = 0, when = 0, i = 0;
  for (; !outcome; i++) {
    if (i % 16 === 0) {
      where(lane, c.px, c.pz, done, o); done = Math.max(done, o[0]); off = Math.max(off, o[1]); spot(lane, done + 5, at);
      const turn = Math.atan2(at[0] - c.px, at[1] - c.pz) - v.heading;
      world.send({ type: 'drive', fwd: v.kmh > cap ? 0 : gas, back: 0, steer: Math.max(-1, Math.min(1, 2.2 * Math.atan2(Math.sin(turn), Math.cos(turn)))), hand: 0, dt: 0.016 });
      if (done > last + 1) { last = done; when = i; } else if ((i - when) * ENV.substep > 12) outcome = `stuck ${done.toFixed(0)} m along, at ${c.px.toFixed(0)}, ${c.pz.toFixed(0)}`;
    }
    world.tick();
    for (const e of world.events) if (e.type === 'run') outcome = e.outcome; else if (e.type === 'edge') outcome = 'off the pad';
    world.events.length = 0;
  }
  return { outcome, off, steps: i };
}

// Put into labs/ it is a lab like any other: it is on the list, the truck starts at the trail head, and to follow the trail to its end is a timed run.
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'low-range-trail-'));
try {
  for (const { id: profile } of PROFILES) await writeLab(root, await newTrailDef({ id: `trail-${profile}`, name: `Trail ${profile}`, seed: 21, profile }));
  const { labs, skipped } = await rebuildIndex(root);
  check(labs.length === 3 && !skipped.length && labs.every((l) => l.starts === 1), `labs: the list has ${labs.map((l) => l.name).join(', ')}`);
  for (const { id } of labs) {
    const { terrain } = await buildLab(await readLab(root, id)), world = new World(terrain), zone = terrain.zones[0], v = world.add(VEHICLE, zone), c = v.chassis, lane = lanesOf(terrain)[0], [head, next] = terrain.roads[0].slice(4, 6);
    check(Math.hypot(c.px - head[0], c.pz - head[1]) < 3 && Math.cos(Math.atan2(next[0] - head[0], next[1] - head[1]) - v.heading) > 0.95 && lane.road && terrain.surface(zone.x, zone.z) === SURF.DIRT, `${id}: the truck stands at the trail head and looks along it, and the trail is its lane, ${lane.length.toFixed(0)} m long`);
    const { outcome, off, steps } = follow(world, lane);
    check(outcome === 'cleared' && off < 1.5 && Math.abs(world.runs[0].time - steps * ENV.substep) < 5, outcome === 'cleared' ? `${id}: in low range the stock truck follows it to the finish, and the timed run ends as cleared after ${world.runs[0].time.toFixed(0)} s, ${off.toFixed(1)} m off the middle at most` : `${id}: the stock truck did not get to the finish: ${outcome}. See climbs and carveRoads`);
  }
} finally { await fs.rm(root, { recursive: true, force: true }); }

// Mud makes a trail work, and does not stop the truck: at the pace of a walk or faster, it gets through in every country. The hardest are climbs. On the first of these the truck
// dug itself in while a muddy trail was let climb 7 degrees in the upland, on the other two at full throttle, as a keyboard gives it, while the mud was 0.12 m deep.
const hard = await Promise.all([[26131, 'rocky-upland'], [409110, 'rocky-upland'], [407288, 'mixed-woodland']].map(([seed, biome]) => generateTrail({ seed, biome, ground: 'muddy', profile: 'uphill' })));
for (const [made, cap, gas] of [...muddy.slice(0, 1).map((m) => [m, 4, 0.5]), ...muddy.map((m) => [m, 14, 0.5]), [hard[0], 14, 0.5], [hard[1], Infinity, 1], [hard[2], Infinity, 1]]) {
  const { terrain } = made;
  const world = new World(terrain), lane = lanesOf(terrain)[0]; world.add(VEHICLE, terrain.zones[0]);
  const { outcome, off, steps } = follow(world, lane, cap, gas), pace = lane.length / (steps * ENV.substep) * 3.6;
  check(outcome === 'cleared' && off < 1.5, outcome === 'cleared' ? `mud: through the ${terrain.lab.trail.biome} (seed ${terrain.lab.trail.seed}) the stock truck, locked and in low range, gets to the finish with ${pace.toFixed(1)} km/h on average ${gas === 1 ? 'at full throttle' : `where it may do ${cap}`}, ${off.toFixed(1)} m off the middle at most` : `mud: through the ${terrain.lab.trail.biome} (seed ${terrain.lab.trail.seed}) the stock truck did not get to the finish ${gas === 1 ? 'at full throttle' : `at ${cap} km/h`}: ${outcome}. See the mud of GROUNDS and steepestOf in src/trail.js`);
}

// With large things on it every trail can still be driven: on the roughest level the stock truck crawls over all of them, though it steers round none, in every country, on firm ground and in mud.
for (const [i, { id: biome }] of BIOMES.entries()) for (const ground of ['hardpack', 'muddy']) {
  const { terrain, obstacles } = await generateTrail({ seed: 900 + i, biome, ground, profile: PROFILES[i % 3].id, obstacles: 'rough' }), world = new World(terrain), lane = lanesOf(terrain)[0]; world.add(VEHICLE, terrain.zones[0]);
  const { outcome, off } = follow(world, lane, 8);
  check(outcome === 'cleared' && off < 1.5, `obstacles: ${biome}, ${ground}, rough: the stock truck, locked and in low range, ${outcome === 'cleared' ? `crawls over what lies at ${obstacles} spots and gets to the finish, ${off.toFixed(1)} m off the middle at most and rolled by ${(world.runs[0].roll * 180 / Math.PI).toFixed(0)} degrees` : `did not get to the finish: ${outcome}. See OBSTACLES and SPOTS in src/trail.js`}`);
}

// A trail with something dug on it is still one lane, also beside a fork, where the same hole cuts the fork as well and leaves four ends side by side. And the lane is the trail: the way through the fork is another one.
{
  const made = await Promise.all([256, 512].map((size) => generateTrail({ size, seed: 777001, biome: 'pine-forest', ground: 'hardpack', profile: 'mix' })));
  const copy = (t) => Object.assign(Object.create(t), { heights: t.heights.slice(), surf: t.surf.slice(), mud: t.mud.slice(), mudPits: [...t.mudPits], pools: [...t.pools] });
  const cuts = {
    'a pool': (g, x, z, r) => digAt(g, x, z, r, 0.5, 0).rect, 'a mud pit': (g, x, z, r) => { digMudPit(g, x, z, r, 0.6); return brushRect(g, x, z, r * 1.5); }, 'ruts filled in': (g, x, z, r) => { fillRuts(g, x, z, r); return brushRect(g, x, z, r); },
  };
  for (const { terrain: t } of made) {
    const [line, ...forks] = t.roads, whole = lanesOf(t)[0], off = ([x, z]) => Math.min(...line.map(([a, b]) => Math.hypot(a - x, b - z))), ends = forks.flatMap((P) => [P[0], P[P.length - 1]]);
    // Along the 24 m before and after the end of a fork, in steps of 4 m; then at both ends of one fork at once, where the way through it is the only one a mistake would leave.
    const spots = ends.map((e) => line.findIndex((p) => p[0] === e[0] && p[1] === e[1])), single = spots.flatMap((i) => Array.from({ length: 13 }, (_, k) => [line[i + 2 * k - 12]])).filter(([p]) => p), both = forks.flatMap((_, i) => [-4, 0, 4].map((k) => [line[spots[2 * i] + k], line[spots[2 * i + 1] - k]]));
    for (const [what, cut] of Object.entries(cuts)) {
      let lost = 0, strays = 0, longer = 0;
      for (const at of [...single, ...both]) { const g = copy(t); for (const [x, z] of at) pruneRoads(g, cut(g, x, z, 5)); const l = lanesOf(g)[0]; if (!l.road) { lost++; continue; } if (l.path.some((p) => off(p) > 3)) strays++; longer = Math.max(longer, Math.abs(l.length - whole.length)); }
      check(!lost && !strays && longer < 5, lost || strays ? `lanes: on the trail of ${t.size} m, ${what} near a fork takes the lane away at ${lost} of ${single.length + both.length} places, and leads it into the fork at ${strays}. See joined in src/lanes.js` : `lanes: on the trail of ${t.size} m, ${what} at ${single.length} places near a fork, and at both ends of one at once, leaves the trail one lane, as long as before to ${longer.toFixed(1)} m`);
    }
  }
  // Which pieces belong together is saved with the lab: at a place where only that tells the trail from the fork, the lane is the same when it was saved and opened again.
  {
    const { terrain: t, base } = made[1], line = t.roads[0], bare = (g) => Object.assign(Object.create(g), { roads: g.roads.map((P) => P.slice()) }); let told = null;
    for (let i = 20; i < line.length - 20 && !told; i++) { const g = copy(t); pruneRoads(g, digAt(g, ...line[i], 5, 0.5, 0).rect); if (!lanesOf(bare(g))[0].road) told = g; }
    const now = told && lanesOf(told)[0], then = told && lanesOf((await buildLab(await labDef(told, base))).terrain)[0], same = !!told && now.road && then.road && Math.abs(now.length - then.length) < 0.1;
    check(same, same ? `lanes: a trail with a pool beside a fork has the same lane when it was saved and opened again (${now.length.toFixed(1)} m and ${then.length.toFixed(1)} m)` : 'lanes: a trail with a pool beside a fork loses its lane, or loses it when it is saved and opened again. See goesOn in src/terrainEdit.js, and "cuts" in its encode and decode');
  }
  // Too wide a hole does take the lane away, and the editor says what to do: ruts from piece to piece, but round a pool, for ruts through it are a drain.
  const t = made[0].terrain, [x, z] = t.roads[0][60], lay = (way) => {
    const g = copy(t); pruneRoads(g, digAt(g, x, z, 16, 0.8, 0).rect); settle(g); const n = g.pools.length, lost = !lanesOf(g)[0].road, level = g.poolY[n], a = g.roads[0].at(-1), b = g.roads[1][0], from = Math.atan2(a[1] - z, a[0] - x), turn = Math.atan2(b[1] - z, b[0] - x) - from, by = Math.atan2(Math.sin(turn), Math.cos(turn));
    const P = way ? [a, ...Array.from({ length: 41 }, (_, k) => [x + 27 * Math.cos(from + by * k / 40), z + 27 * Math.sin(from + by * k / 40)]), b] : Array.from({ length: 41 }, (_, k) => [a[0] + (b[0] - a[0]) * k / 40, a[1] + (b[1] - a[1]) * k / 40]);
    ruts(g, P, 0.4); g.roads = [...g.roads, P]; settle(g); const l = lanesOf(g)[0]; return { lost, road: l.road, sunk: level - g.poolY[n] };
  }, [through, round] = [lay(false), lay(true)], editor = await fs.readFile(new URL('../src/editor/editor.js', import.meta.url), 'utf8'), says = /hud\.toast\(`No road leads from[^`]*Go round a pool, not through it/.test(editor) && /No road leads from "\$\{l\.name\}" to its finish: lay one with the Ruts tool, round any pool\./.test(editor);
  // Round a smaller pool the trail would go on without that road as well, straight through the water. Whoever laid one round it wants it driven.
  const g = copy(t); pruneRoads(g, digAt(g, x, z, 8, 0.8, 0).rect); const [a, b] = [g.roads[0].at(-1), g.roads[1][0]], dry = () => Math.min(...lanesOf(g)[0].path.map((p) => Math.hypot(p[0] - x, p[1] - z))), jump = lanesOf(g)[0], from = Math.atan2(a[1] - z, a[0] - x), turn = Math.atan2(b[1] - z, b[0] - x) - from, by = Math.atan2(Math.sin(turn), Math.cos(turn)), wide = Math.hypot(a[0] - x, a[1] - z);
  g.roads = [...g.roads, [a, ...Array.from({ length: 21 }, (_, k) => [x + wide * Math.cos(from + by * k / 20), z + wide * Math.sin(from + by * k / 20)]), b]]; const by2 = lanesOf(g)[0], near = dry();
  const goes = jump.road && by2.road && by2.length > jump.length + 5 && near > 8;
  check(goes, `lanes: past a pool of 8 m the lane goes on (${jump.length.toFixed(1)} m), and once a road is laid round it, ${goes ? 'it goes round' : 'it should go round, but goes through the water'} (${by2.length.toFixed(1)} m, its nearest point ${near.toFixed(1)} m from the middle of the pool)${goes ? '' : '. See gaps in joined, src/lanes.js'}`);
  check(through.lost && round.lost && round.road && Math.abs(round.sunk) < 1e-3 && through.sunk > 0.02 && says, says ? `lanes: a pool of 16 m takes the lane away; a road laid round it gives it back and leaves the water where it was (${(round.sunk * 100).toFixed(1)} cm), one laid through it lowers the water by ${(through.sunk * 100).toFixed(1)} cm, and the editor says to go round` : 'editor: read as text, the message for a lost lane does not say to lay the road round a pool: ruts laid through one let its water sink. See _marks and _startsText in src/editor/editor.js');
}

// A recipe that cannot be read is answered with what to do.
{
  const said = [await saidAsync(() => generateTrail({ seed: 1, biome: 'moon' })), await saidAsync(() => generateTrail({ seed: 1.5 })), await saidAsync(() => generateTrail({ seed: 1, size: 100 }))];
  const kind = await saidAsync(() => generateTrail({ seed: 1, kind: 'moon' })); check(kind === `There is no kind of track "moon". Choose one of these: ${KINDS.map((k) => k.id).join(', ')}.`, `recipe: a kind of track that is not there is answered with "${kind}"`);
  check(/Choose one of these: pine-forest/.test(said[0]) && /whole number from 0 to 4294967295/.test(said[1]) && /Choose 256, 384 or 512 m/.test(said[2]), `recipe: a wrong one is answered with "${said[0]}"`);
  const [text, number] = [await generateTrail({ seed: ' 12 ', size: '256' }), await generateTrail({ seed: 12, size: 256 })].map((m) => m.terrain), empty = await saidAsync(() => generateTrail({ seed: '' }));
  check(!unlike(text, number).length && text.lab.trail.seed === 12 && text.lab.size === 256 && /Type one of those/.test(empty), 'recipe: a size and a seed as a form has them, as text, are the numbers they say, and an empty seed is none');
}

// A map says what kind of track it is, but for a trail, whose file reads as it did before there were kinds. And whoever asks for the level of a map gets that of its kind, or nothing where this version does not know it.
{
  const recipe = { seed: 9137, obstacles: 'some' }, [plain, named] = [await generateTrail(recipe), await generateTrail({ ...recipe, kind: 'trail' })], file = labFromText(labToText(await newTrailDef({ ...recipe, kind: 'trail' })));
  check(!unlike(plain.terrain, named.terrain).length && !('kind' in named.terrain.lab.trail) && !('kind' in file.trail), 'kinds: a trail asked for by its kind is the one that a recipe without a kind gives, and its file does not name it');
  const some = OBSTACLES.find((o) => o.id === 'some'), strange = [undefined, null, {}, { obstacles: 'moon' }, { kind: 'moon', obstacles: 'some' }].filter((r) => levelOf(r) !== undefined);
  check(levelOf(file.trail) === some && levelOf({ kind: 'trail', obstacles: 'some' }) === some && !strange.length, strange.length ? `kinds: ${JSON.stringify(strange)} should have no level of obstacles that is known` : 'kinds: the level of obstacles of a map is that of its kind, and there is none for a map of a kind that is not known');
}
