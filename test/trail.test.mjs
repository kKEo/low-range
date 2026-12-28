// Checks the trail maps: that a recipe always gives the same ground and holds what it promises, that a map baked into a lab file is
// that ground and stays it whatever becomes of the generator, and that the stock truck gets from the trail head to the finish.
// Run: node test/trail.test.mjs
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { VEHICLE, ENV } from '../src/physics/config.js';
import { SURF } from '../src/surfaces.js';
import { World } from '../src/world.js';
import { Terrain, simplex } from '../src/terrain.js';
import { plantTrees, settle, carveRoads } from '../src/terrainEdit.js';
import { buildLab, labDef, labToText, labFromText } from '../src/lab.js';
import { lanesOf, where, spot } from '../src/lanes.js';
import { BIOMES, GROUNDS, PROFILES, along, walkTrail, generateTrail, newTrailDef } from '../src/trail.js';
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

// The walk finds what is wrong with a trail, on the trail and on its forks alike.
{
  const { terrain: t } = await generateTrail({ seed: 5 }), [line, fork] = t.roads, was = t.heights.slice(), mid = fork.length >> 1, k = (P, i) => Math.round((P[i][1] + t.half) * t.inv) * t.nv + Math.round((P[i][0] + t.half) * t.inv), clean = walkTrail(t).faults.length;
  const hump = (at) => { for (let i = -3; i < 4; i++) for (let j = -3; j < 4; j++) t.heights[at + i * t.nv + j] += 2; const said = walkTrail(t).faults.join('; '); t.heights.set(was); return said; };
  const moved = (P, i, x, z) => { const p = P[i]; P[i] = [x, z]; const said = walkTrail(t).faults.join('; '); P[i] = p; return said; };
  const tree = ([x, z]) => { const had = [...t.trees]; plantTrees(t, x, z, 0.5, 1, 0, () => 0.5); settle(t); const said = walkTrail(t).faults.join('; '); t.trees = had; t.indexTrees(); return said; };
  const said = { 'a tree on the trail': [tree(line[60]), /a tree stands/], 'a tree on a fork': [tree(fork[mid]), /a tree stands/], 'a hump on the trail': [hump(k(line, 200)), /it climbs/], 'a hump on a fork': [hump(k(fork, mid)), /it climbs/], 'a trail by the edge of the pad': [moved(line, 60, t.half - 20, 0), /of the pad's edge/], 'a fork with a corner': [moved(fork, mid, fork[mid][0] + 3, fork[mid][1] + 3), /it turns/] };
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
}

// Baked into a lab file it is the same ground, after one save and after two.
const { terrain: ground, base } = first, def = await labDef(ground, base);
{
  const text = labToText(def), one = await buildLab(labFromText(text)), again = labToText(await labDef(one.terrain, one.base)), two = await buildLab(labFromText(again));
  const bad = [...unlike(ground, one.terrain), ...unlike(ground, two.terrain)];
  check(!bad.length && again === text, bad.length ? `file: the ground that comes back differs in its ${[...new Set(bad)].join(', ')}` : `file: a map of ${(text.length / 1e6).toFixed(1)} MB comes back as the ground it was made from, to the last bit, and saved again it is the same file`);
  check(def.trail.seed === 2847561239 && Object.keys(def.trail).join() === 'v,seed,biome,ground,profile' && def.starts.length === 1 && def.starts[0].follow === true && !!def.starts[0].goal && /km through pine forest on hardpack dirt, climbing \d+ m\. It forks/.test(def.tip), `file: it says where it came from (${Object.values(def.trail).join(', ')}) and what it is: "${def.tip}"`);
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

// Put into labs/ it is a lab like any other: it is on the list, the truck starts at the trail head, and to follow the trail to its end is a timed run.
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'low-range-trail-'));
try {
  for (const { id: profile } of PROFILES) await writeLab(root, await newTrailDef({ id: `trail-${profile}`, name: `Trail ${profile}`, seed: 21, profile }));
  const { labs, skipped } = await rebuildIndex(root);
  check(labs.length === 3 && !skipped.length && labs.every((l) => l.starts === 1), `labs: the list has ${labs.map((l) => l.name).join(', ')}`);
  for (const { id } of labs) {
    const { terrain } = await buildLab(await readLab(root, id)), world = new World(terrain), zone = terrain.zones[0], v = world.add(VEHICLE, zone), c = v.chassis, lane = lanesOf(terrain)[0], [head, next] = terrain.roads[0].slice(4, 6), o = new Float64Array(2), at = new Float64Array(4);
    check(Math.hypot(c.px - head[0], c.pz - head[1]) < 3 && Math.cos(Math.atan2(next[0] - head[0], next[1] - head[1]) - v.heading) > 0.95 && lane.road && terrain.surface(zone.x, zone.z) === SURF.DIRT, `${id}: the truck stands at the trail head and looks along it, and the trail is its lane, ${lane.length.toFixed(0)} m long`);
    // It holds the trail as far as it has got, and looks 5 m ahead. In low range, locked, at 14 km/h at most.
    world.send({ type: 'transfer', value: '4L' }); for (const axle of ['front', 'rear']) world.send({ type: 'lock', axle, value: true });
    let outcome = '', done = 0, off = 0, last = 0, when = 0, i = 0;
    for (; !outcome; i++) {
      if (i % 16 === 0) {
        where(lane, c.px, c.pz, done, o); done = Math.max(done, o[0]); off = Math.max(off, o[1]); spot(lane, done + 5, at);
        const turn = Math.atan2(at[0] - c.px, at[1] - c.pz) - v.heading;
        world.send({ type: 'drive', fwd: v.kmh > 14 ? 0 : 0.5, back: 0, steer: Math.max(-1, Math.min(1, 2.2 * Math.atan2(Math.sin(turn), Math.cos(turn)))), hand: 0, dt: 0.016 });
        if (done > last + 1) { last = done; when = i; } else if ((i - when) * ENV.substep > 12) outcome = `stuck ${done.toFixed(0)} m along, at ${c.px.toFixed(0)}, ${c.pz.toFixed(0)}`;
      }
      world.tick();
      for (const e of world.events) if (e.type === 'run') outcome = e.outcome; else if (e.type === 'edge') outcome = 'off the pad';
      world.events.length = 0;
    }
    check(outcome === 'cleared' && off < 1.5 && Math.abs(world.runs[0].time - i * ENV.substep) < 5, outcome === 'cleared' ? `${id}: in low range the stock truck follows it to the finish, and the timed run ends as cleared after ${world.runs[0].time.toFixed(0)} s, ${off.toFixed(1)} m off the middle at most` : `${id}: the stock truck did not get to the finish: ${outcome}. See climbs and carveRoads`);
  }
} finally { await fs.rm(root, { recursive: true, force: true }); }

// A recipe that cannot be read is answered with what to do.
{
  const said = [await saidAsync(() => generateTrail({ seed: 1, biome: 'moon' })), await saidAsync(() => generateTrail({ seed: 1.5 })), await saidAsync(() => generateTrail({ seed: 1, size: 100 }))];
  check(/Choose one of these: pine-forest/.test(said[0]) && /whole number from 0 to 4294967295/.test(said[1]) && /Choose 256, 384 or 512 m/.test(said[2]), `recipe: a wrong one is answered with "${said[0]}"`);
  const [text, number] = [await generateTrail({ seed: ' 12 ', size: '256' }), await generateTrail({ seed: 12, size: 256 })].map((m) => m.terrain), empty = await saidAsync(() => generateTrail({ seed: '' }));
  check(!unlike(text, number).length && text.lab.trail.seed === 12 && text.lab.size === 256 && /Type one of those/.test(empty), 'recipe: a size and a seed as a form has them, as text, are the numbers they say, and an empty seed is none');
}
