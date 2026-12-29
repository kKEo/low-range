// Generates the real world and drives the truck over every obstacle of the proving ground.
// Run: node test/world.test.mjs
import { Terrain, WORLD, riverX } from '../src/terrain.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { ENV } from '../src/physics/config.js';
import { SURFACES, SURF, RUTS } from '../src/surfaces.js';
import { fillRuts } from '../src/terrainEdit.js';
import { PROPS } from '../src/props.js';
import { groundHash } from '../src/together.js';
import { POOLS } from '../src/pools.js';
import { Habitat } from '../src/habitat.js';


const DT = ENV.substep;
let t0 = performance.now();
const T = await new Terrain().generate();
console.log(`generated ${T.nv}x${T.nv} heights in ${(performance.now() - t0).toFixed(0)} ms, ${T.trees.length} trees`);
let lo = 1e9, hi = -1e9; for (const h of T.heights) { if (h < lo) lo = h; if (h > hi) hi = h; }
const count = new Array(8).fill(0); let rutted = 0; for (const s of T.surf) { count[s & 7]++; if (s > 7) rutted++; }
console.log(`height range ${lo.toFixed(1)} .. ${hi.toFixed(1)} m; surfaces ${SURFACES.map((s, i) => s.name + ' ' + (100 * count[i] / T.surf.length).toFixed(1) + '%').join(', ')}; ${rutted} points worn into ruts`);
console.log(`camp ${T.heightAt(0, 0).toFixed(2)}, strip ${T.heightAt(100, -80).toFixed(2)}, river mid ${T.heightAt(riverX(100), 100).toFixed(2)}, ford ${T.heightAt(riverX(20), 20).toFixed(2)}, mud ${T.heightAt(45, -30).toFixed(2)}, hill top ${T.heightAt(0, 79).toFixed(2)}`);
console.log(`fluid: river ${T.fluid(riverX(100), 100)}, mud ${T.fluid(45, -30)}, camp ${T.fluid(0, 0)}`);

const places = [[0, -6], [-16, 30], [26, 30], [0, 78], [45, -30], [100, -80], [riverX(100), 100], [-300, 200]].map(([x, z]) => T.placeName(x, z));
console.log(`places: ${places.join(', ')}`);
if (places.join() !== 'Base camp,Twist course,Rock garden,Hill climbs,Mud pit,Asphalt strip,River,Open country') { console.log('FAIL place names'); process.exitCode = 1; }
// Trails must be smooth along their length: a stepped trail throws the truck into the air on every gradient.
// That is about how the trail was graded, so it is measured on the ground under the ruts.
{
  const G = Object.assign(Object.create(Object.getPrototypeOf(T)), T, { heights: T.heights.slice(), surf: T.surf.slice(), mud: T.mud.slice() });
  fillRuts(G, 0, 0, 2000);
  // The ruts themselves: a pair along the whole trail, as deep as the dirt wears, and nowhere broken.
  {
    const P = T.roads[0]; let lo = 1e9, hi = 0, n = 0;
    for (let i = 4; i < P.length - 5; i++) {
      const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1], l = Math.hypot(dx, dz) || 1;
      for (const side of [-1, 1]) {
        const x = P[i][0] - dz / l * 0.8 * side, z = P[i][1] + dx / l * 0.8 * side;
        if (T.surface(x, z) !== SURF.DIRT) continue;   // the fords are gravel and sand, which wear differently
        if (T.mudPits.slice(1).some((p) => Math.hypot(p.x - x, p.z - z) < 14)) continue;   // a pool is dug across the ruts, and the mud beside it lies in deeper ones
        let d = 0; for (const [ox, oz] of [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]]) { const qx = Math.floor(x * 2) / 2 + ox, qz = Math.floor(z * 2) / 2 + oz; d = Math.max(d, G.heightAt(qx, qz) - T.heightAt(qx, qz)); }
        lo = Math.min(lo, d); hi = Math.max(hi, d); n++;
      }
    }
    const ok = n > 1500 && lo > 0.04 && hi < RUTS[SURF.DIRT].depth * 0.5 && T.roads.length === 2;
    console.log(`${ok ? 'ok  ' : 'FAIL'} trail ruts: ${(lo * 100).toFixed(1)} to ${(hi * 100).toFixed(1)} cm deep at ${n} spots along the first trail, none missing`);
    if (!ok) process.exitCode = 1;
  }
  const P = T.roads[0]; let sq = 0, m = 0;
  G.laid = null;   // and without what lies on it
  for (let i = 0; i < P.length - 1; i++) {
    if (Math.abs(P[i][0] - riverX(P[i][1])) < 45) continue;   // the fords keep the river's own profile
    const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1], l = Math.hypot(dx, dz) || 1;
    G.sample(P[i][0], P[i][1]); const g1 = (G.gx * dx + G.gz * dz) / l;
    G.sample(P[i][0] + dx * 0.25, P[i][1] + dz * 0.25); const g2 = (G.gx * dx + G.gz * dz) / l;
    sq += (g2 - g1) ** 2; m++;
  }
  const kink = Math.sqrt(sq / m) * 100;
  console.log(`${kink < 3 ? 'ok  ' : 'FAIL'} trail surface: slope changes by ${kink.toFixed(1)} % rms between points half a metre apart`);
  if (!(kink < 3)) process.exitCode = 1;
}
// The trails and what lies on them: the same every time, clear of the proving ground, the strip and the fords, without a step, and nothing on them that the stock truck cannot get past in low range.
{
  const say = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
  const lies = T.trees.filter((o) => PROPS[o.kind].lies), again = await new Terrain().generate(), same = groundHash(again) === groundHash(T) && again.trees.length === T.trees.length && again.trees.every((o, i) => ['x', 'z', 'y', 'r', 'h', 'kind', 'rot'].every((k) => o[k] === T.trees[i][k]));
  const wrong = lies.filter((o) => Math.hypot(o.x, o.z) < 170 + o.r || (Math.abs(o.z + 80) < 8 + o.r && Math.abs(o.x) < 175) || WORLD.fords.some((f) => Math.hypot(o.x - riverX(f), o.z - f) < 30 + o.r));
  const kinds = {}; for (const o of lies) { const id = PROPS[o.kind].id; kinds[id] = (kinds[id] || 0) + 1; }
  say(same && !wrong.length && Object.keys(kinds).length === 5 && !T.heaped && !T.treesEdited, wrong.length ? `strewn: ${wrong.length} things lie where the ground is to be kept clear, the first at ${wrong[0].x.toFixed(0)}, ${wrong[0].z.toFixed(0)}` : `strewn: ${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ')}; the same the second time, with the same fingerprint, and none on the proving ground, the strip or within 30 m of a ford`);
  // Where a trail starts, ends or meets the other, the ground under the wheels goes on without a step.
  const o = new Float64Array(3), bare = (x, z) => { T.bare(x, z, o); return o[0]; }, steps = [];
  /** A trail as a line to follow: its length, and the place d metres along it. */
  const line = (P) => {
    const far = [0]; for (let i = 1; i < P.length; i++) far.push(far[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    let i = 1;
    return { length: far[far.length - 1], at(d) { while (i > 1 && far[i - 1] > d) i--; while (i < P.length - 1 && far[i] < d) i++; const u = Math.min(1, (d - far[i - 1]) / (far[i] - far[i - 1] || 1)); return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * u, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * u]; } };
  };
  T.roads.forEach((P, r) => {
    const { length, at } = line(P);
    for (const side of [-0.8, 0.8]) for (let d = 0, last = null; d < length; d += 0.25) {
      const [x, z] = at(d), [x1, z1] = at(d + 0.5), l = Math.hypot(x1 - x, z1 - z) || 1, y = bare(x + (z1 - z) / l * side, z - (x1 - x) / l * side);
      if (last !== null && Math.abs(y - last) > 0.12) steps.push(`${((y - last) * 100).toFixed(0)} cm at ${x.toFixed(0)}, ${z.toFixed(0)} on trail ${r + 1}`);
      last = y;
    }
  });
  say(!steps.length, steps.length ? `trails: ${steps.length} steps under the wheels, the first of ${steps[0]}. A trail has to come to the height of what it meets: see _roads in src/terrain.js` : 'trails: no step under the wheels from end to end, not where they leave the proving ground, and not where the second meets the first');
  // Puddles and pools: a pool has a mud pit in it, a puddle has none.
  {
    const cm = (m) => `${(m * 100).toFixed(0)} cm`, pits = T.mudPits.slice(1), byRiver = (x, z) => Math.abs(x - riverX(z)) < 45, deep = new Float64Array(T.pools.length + 1), spots = [], roads = T.roads.flat();
    for (const k of T.poolWet) { const i = T.pooled[k]; deep[i] = Math.max(deep[i], T.poolY[i] - T.heights[k]); spots.push([(k % T.nv) * T.cell - T.half, Math.floor(k / T.nv) * T.cell - T.half]); }
    const pools = pits.map((p) => ({ x: p.x, z: p.z, i: T.poolAt(p.x, p.z), water: T.poolLevel(p.x, p.z) - p.y, mud: p.y - bare(p.x, p.z) })), puddles = T.pools.map((p, i) => ({ ...p, i: i + 1 })).filter((p) => pools.every((q) => q.i !== p.i));
    const alike = JSON.stringify([again.pools, again.mudPits]) === JSON.stringify([T.pools, T.mudPits]) && again.poolWet.length === T.poolWet.length;
    say(alike && pools.length >= 3 && puddles.length >= 10 && T.pools.length <= 50 && new Set(T.poolWet.map((k) => T.pooled[k])).size === T.pools.length, `puddles: ${puddles.length} of them and ${pools.length} pools on the trails, ${T.pools.length} of the ${POOLS} a ground can hold, the same the second time, and all of them hold water`);
    const steep = puddles.filter((p) => { const near = roads.filter(([x, z]) => Math.abs(Math.hypot(x - p.x, z - p.z) - 6) < 1).map(([x, z]) => bare(x, z)); return Math.max(...near) - Math.min(...near) > 14 * Math.tan(4 * Math.PI / 180); });
    say(puddles.every((p) => deep[p.i] > 0.045 && deep[p.i] < 0.155) && !steep.length && pools.every((p) => p.water > 0.19 && p.water < 0.41 && p.mud > 0.1 && p.mud < 0.31), `puddles: ${cm(Math.min(...puddles.map((p) => deep[p.i])))} to ${cm(Math.max(...puddles.map((p) => deep[p.i])))} deep, none on a slope of more than 4°; pools: ${pools.map((p) => `${cm(p.water)} of water over ${cm(p.mud)} of mud`).join(', ')}`);
    const badly = spots.filter(([x, z]) => Math.hypot(x, z) < 170 || (Math.abs(z + 80) < 8 && Math.abs(x) < 175) || byRiver(x, z) || roads.every(([a, c]) => Math.hypot(a - x, c - z) > 6)), stands = T.trees.filter((o) => T.poolAt(o.x, o.z) || spots.some(([x, z]) => Math.hypot(o.x - x, o.z - z) < o.r));
    say(spots.length > 200 && !badly.length && !stands.length, badly.length ? `puddles: water where there is to be none, or off the trails, the first at ${badly[0].map((n) => n.toFixed(0)).join(', ')}` : `puddles: none on the proving ground, the strip or within 45 m of the river, and ${stands.length} trees, rocks or logs stand in them`);
    // The mud a truck carries out of a pool: in the ruts 5 to 11 m from its middle, before it and behind it.
    const muddy = pools.map((p) => {
      const n = [0, 0], P = T.roads.find((R) => R.some(([x, z]) => Math.hypot(x - p.x, z - p.z) < 0.1)), i = P.findIndex(([x, z]) => Math.hypot(x - p.x, z - p.z) < 0.1), ux = P[i + 1][0] - P[i - 1][0], uz = P[i + 1][1] - P[i - 1][1];
      for (let k = 0; k < T.mud.length; k++) if (T.mud[k]) { const x = (k % T.nv) * T.cell - T.half - p.x, z = Math.floor(k / T.nv) * T.cell - T.half - p.z, d = Math.hypot(x, z); if (d > 5 && d < 11) n[x * ux + z * uz > 0 ? 1 : 0]++; }
      return n;
    });
    say(muddy.every((n) => Math.min(...n) >= 10), `pools: mud in the ruts at ${muddy.map((n) => n.join(' and ')).join(', ')} ground points before and behind them${muddy.every((n) => Math.min(...n) >= 10) ? '' : '. There is to be some on both sides: see layMudAlong in _puddles in src/terrain.js'}`);
    // The same world without them: they move no tree, no rock and no log, and change the ground on the trails alone.
    const dry = new Terrain(); dry._puddles = () => dry.rebuildFluid(); await dry.generate();
    const things = (t) => JSON.stringify(t.trees.map((o) => [o.x, o.y, o.z, o.r, o.h, o.kind, o.rot])); let far = 0, dug = 0;
    for (let k = 0; k < T.heights.length; k++) if (T.heights[k] !== dry.heights[k] || T.surf[k] !== dry.surf[k] || T.mud[k] !== dry.mud[k]) { dug++; const x = (k % T.nv) * T.cell - T.half, z = Math.floor(k / T.nv) * T.cell - T.half; if (Math.hypot(x, z) < 170 || byRiver(x, z) || roads.every(([a, c]) => Math.hypot(a - x, c - z) > 9)) far++; }
    say(dug > 500 && !far && things(dry) === things(T), `puddles: ${things(dry) === things(T) ? 'every tree, rock and log is where it is without them' : 'they move trees, rocks or logs: they are to have a random stream of their own, see _puddles in src/terrain.js'}, and the ground is another one at ${dug} points, ${far} of them away from the trails, on the proving ground or by the river`);
    // A hollow that holds no water is filled in again. (Mud lies in a hole of its own, which is no hollow.)
    const dents = []; for (let k = 0; k < T.heights.length; k++) if (dry.heights[k] - T.heights[k] > 0.05 && !T.mud[k]) { const x = (k % T.nv) * T.cell - T.half, z = Math.floor(k / T.nv) * T.cell - T.half; if (spots.every(([a, c]) => Math.hypot(a - x, c - z) > 4)) dents.push([x, z]); }
    say(!dents.length, dents.length ? `puddles: hollows were dug and left dry, at ${dents.length} ground points, the first at ${dents[0].join(', ')}. They are to be filled in again: see the end of _puddles in src/terrain.js` : 'puddles: no hollow was dug and left dry');
    // Another world, where a trail runs through a dip in the land: the water of a puddle would fill all of that.
    const wide = await new Terrain({ seed: 103 }).generate(), most = new Float64Array(wide.pools.length + 1), basins = new Set(wide.mudPits.slice(1).map((p) => wide.poolAt(p.x, p.z)));
    for (const k of wide.poolWet) { const i = wide.pooled[k]; most[i] = Math.max(most[i], wide.poolY[i] - wide.heights[k]); }
    const lakes = [...most].filter((d, i) => d > (basins.has(i) ? 0.57 : 0.165));
    say(basins.size > 2 && wide.pools.length > 10 && !lakes.length, lakes.length ? `puddles: with another seed ${lakes.length} of them are lakes, up to ${cm(Math.max(...lakes))} deep: see the end of _puddles in src/terrain.js` : `puddles: with another seed too, none of ${wide.pools.length - basins.size} is a lake, nor any of ${basins.size} pools deeper than it was dug`);

    /** The stock truck along a line of points at a walking pace. How long it takes, null when it does not get to the end, and whether a wheel was in the water of that pool. */
    const follow = (way, transfer, lock, pool) => {
      const { length, at } = line(way), q = new Vehicle(T), c = q.chassis, [x0, z0] = at(0), [x1, z1] = at(2); let done = 0, wet = false, lean = 0;
      q.reset(x0, z0, Math.atan2(x1 - x0, z1 - z0)); q.drive.transfer = transfer; q.drive.lockF = q.drive.lockR = lock;
      for (let i = 0; i * DT < 60; i++) {
        if (i % 16 === 0) {
          for (let d = done; d < done + 3; d += 0.25) { const [ax, az] = at(d), [bx, bz] = at(d + 0.25); if ((c.px - ax) * (bx - ax) + (c.pz - az) * (bz - az) > 0) done = d; }
          if (done > length - 4) return { seconds: i * DT, wet, lean };
          const [gx, gz] = at(done + 3.5), turn = Math.atan2(gx - c.px, gz - c.pz) - Math.atan2(c.r02, c.r22);
          q.applyDriver(i * DT < 0.5 || q.kmh > 9 ? 0 : 0.5, 0, Math.max(-1, Math.min(1, 2.2 * Math.atan2(Math.sin(turn), Math.cos(turn)))), 0, 0.016);
          for (const w of q.wheels) if (T.poolAt(w.px, w.pz) === pool && T.poolLevel(w.px, w.pz) > bare(w.px, w.pz)) wet = true;
        }
        q.step(DT); lean = Math.max(lean, Math.abs(q.roll));
      }
      return { seconds: null, wet, lean };
    };
    const plants = new Habitat(T);   // it keeps the trails and the ways round clear of bushes
    for (const p of pools) {
      const P = T.roads.find((R) => R.some(([x, z]) => Math.hypot(x - p.x, z - p.z) < 0.1)), i = P.findIndex(([x, z]) => Math.hypot(x - p.x, z - p.z) < 0.1), way = P.slice(i - 10, i + 11), back = [...way].reverse();
      const r = Math.max(...T.poolWet.filter((k) => T.pooled[k] === p.i).map((k) => Math.hypot((k % T.nv) * T.cell - T.half - p.x, Math.floor(k / T.nv) * T.cell - T.half - p.z)));
      const through = [way, back].map((w) => follow(w, 2, true, p.i));
      /** The trail, but swung out beside the water to that side. */
      const round = (side) => way.map(([x, z], j) => { const a = way[Math.max(0, j - 1)], b = way[Math.min(way.length - 1, j + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]), d = Math.max(0, Math.hypot(x - p.x, z - p.z) - r * 0.9) / (r * 0.1 + 9), off = side * (r + 2) * (d >= 1 ? 0 : 1 - d * d * (3 - 2 * d)); return [x + (b[1] - a[1]) / l * off, z - (b[0] - a[0]) / l * off]; });
      const dryWay = [-1, 1].filter((s) => round(s).every(([x, z]) => plants.onRoad(x, z))).map((s) => [round(s), [...round(s)].reverse()].map((w) => follow(w, 1, false, p.i))).find((s) => s.every((d) => d.seconds !== null && !d.wet && d.lean < 0.35));
      say(through.every((d) => d.seconds !== null && d.wet), `pool at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}: ${through.every((d) => d.seconds !== null) ? `in low range with both differentials locked the stock truck drives through it, there and back, in ${through.map((d) => d.seconds.toFixed(0)).join(' and ')} s` : 'the stock truck does not get through it. Dig it shallower: see _puddles in src/terrain.js'}`);
      say(!!dryWay, dryWay ? `pool at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}: there is a way round, clear of bushes, which it takes in high range with open differentials, wheels dry, and leans ${(Math.max(...dryWay.map((d) => d.lean)) * 57.3).toFixed(0)}° at most` : `pool at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}: there is no way round it on either side, or bushes grow there. See wayRound in src/terrain.js`);
    }
  }
  // The stock truck follows both trails from end to end, there and back, in low range. Where it gets no further for 12 s, that is noted, and it is put down 8 m on.
  const stuck = [], met = new Set(); let metres = 0, roll = 0;
  for (const P of T.roads.flatMap((R) => [R, [...R].reverse()])) {
    const { length, at } = line(P), q = new Vehicle(T), c = q.chassis, end = length - 6; let done = 0, last = 0, when = 0;
    const put = () => { const [x, z] = at(done), [x1, z1] = at(done + 2); q.reset(x, z, Math.atan2(x1 - x, z1 - z)); q.drive.transfer = 2; q.drive.lockF = q.drive.lockR = true; };
    put();
    for (let i = 0; done < end && i * DT < length; i++) {
      if (i % 16 === 0) {
        for (let d = done; d < done + 3; d += 0.25) { const [ax, az] = at(d), [bx, bz] = at(d + 0.25); if ((c.px - ax) * (bx - ax) + (c.pz - az) * (bz - az) > 0) done = d; }
        const [gx, gz] = at(done + 5), turn = Math.atan2(gx - c.px, gz - c.pz) - Math.atan2(c.r02, c.r22);
        q.applyDriver(i * DT < 0.5 || q.kmh > 9 ? 0 : 0.5, 0, Math.max(-1, Math.min(1, 2.2 * Math.atan2(Math.sin(turn), Math.cos(turn)))), 0, 0.016);
        for (const w of q.wheels) { const under = w.contact && T.lyingAt(w.px, w.pz); if (under) met.add(under); }
      }
      q.step(DT); roll = Math.max(roll, Math.abs(q.roll));
      if (done > last + 1) { last = done; when = i; } else if ((i - when) * DT > 12) {
        const [x, z] = at(done), lie = lies.filter((o) => Math.hypot(o.x - x, o.z - z) < 4 + o.r).map((o) => `${PROPS[o.kind].id} ${(o.h * 100).toFixed(0)} cm`);
        stuck.push(`${x.toFixed(0)}, ${z.toFixed(0)}${lie.length ? ` (${[...new Set(lie)].join(', ')})` : ''}`); done += 8; last = done; when = i; if (done < end) put();
      }
    }
    metres += length;
    if (done < end) stuck.push(`${at(done).map((n) => n.toFixed(0)).join(', ')}, where its time ran out`);
  }
  say(!stuck.length && metres > 3500 && met.size > 8 && roll < 0.35, stuck.length ? `trails: in low range the stock truck does not get past ${stuck.join('; ')}. See _roads and _strew in src/terrain.js` : `trails: in low range the stock truck follows both from end to end, there and back, ${(metres / 1000).toFixed(1)} km in all, with its tyres on ${met.size} of the things that lie there, and leans ${(roll * 57.3).toFixed(0)}° at most`);
}
const v = new Vehicle(T);
const go = (zone, setup, seconds, fwd, opts = {}) => {
  const z = T.zones.find((q) => q.name === zone);
  v.reset(z.x, z.z, z.heading);
  v.drive.transfer = 1; v.drive.lockF = false; v.drive.lockR = false; v.drive.manual = false; v.aired = false;
  setup(v);
  let maxRoll = 0, maxPitch = 0, maxN = 0, hits = 0, minSpeed = 1e9, maxArt = 0;
  const n = Math.round(seconds / DT);
  t0 = performance.now();
  for (let i = 0; i < n; i++) {
    if (i % 16 === 0) v.applyDriver(i * DT < 1 ? 0 : (opts.cap && v.kmh > opts.cap ? 0 : fwd), 0, opts.steer ? opts.steer(v) : 0, 0, 0.016);
    v.step(DT);
    maxRoll = Math.max(maxRoll, Math.abs(v.roll)); maxPitch = Math.max(maxPitch, Math.abs(v.pitch));
    maxArt = Math.max(maxArt, Math.abs(v.axles[0].roll - v.axles[1].roll));
    for (const w of v.wheels) maxN = Math.max(maxN, w.N);
    hits += v.hullHits ? 1 : 0;
  }
  const ms = performance.now() - t0, c = v.chassis;
  const ok = [c.px, c.py, c.pz, c.qw].every(Number.isFinite);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${zone.padEnd(14)} moved ${Math.hypot(c.px - z.x, c.pz - z.z).toFixed(1).padStart(6)} m, now ${v.kmh.toFixed(1).padStart(6)} km/h gear ${v.drive.gearLabel} | max roll ${(maxRoll * 57.3).toFixed(0)} pitch ${(maxPitch * 57.3).toFixed(0)} twist ${(maxArt * 57.3).toFixed(0)} deg | peak load ${(maxN / 1000).toFixed(0)} kN | belly on ground ${hits} ms | reseats ${v.reseats} | upside down ${v.upsideDown} | ${(ms / seconds / 10).toFixed(1)}% rt`);
  if (!ok) process.exitCode = 1;
};
const low = (lock) => (q) => { q.drive.transfer = 2; q.drive.lockF = lock; q.drive.lockR = lock; };
go('Base camp', () => {}, 8, 0.5);
go('Twist course', low(false), 30, 0.25, { cap: 6 });
go('Twist course', low(true), 30, 0.25, { cap: 6 });
go('Rock garden', low(true), 40, 0.3, { cap: 5 });
go('Ledges', low(true), 40, 0.35, { cap: 5 });
go('Hill climbs', low(true), 25, 0.5, { cap: 15 });
go('Hill climbs', (q) => { low(true)(q); q.reset(19, 44, 0); }, 30, 0.6, { cap: 12 });
go('Hill climbs', (q) => { q.drive.transfer = 0; q.reset(19, 44, 0); }, 20, 0.6, { cap: 12 });
go('Side slope', low(false), 25, 0.3, { cap: 8 });
go('Mud pit', low(false), 20, 0.6, { cap: 20 });
go('Mud pit', (q) => { low(true)(q); q.aired = true; }, 20, 0.8, { cap: 25 });
go('Sand', low(false), 15, 0.5, { cap: 20 });
go('Asphalt strip', (q) => { q.drive.transfer = 0; }, 14, 1);
go('River ford', low(false), 25, 0.35, { cap: 10 });
// deep water: drive straight into the river away from the ford
go('River ford', (q) => { low(true)(q); q.reset(riverX(120) - 22, 120, Math.PI / 2); }, 25, 0.4, { cap: 10 });
