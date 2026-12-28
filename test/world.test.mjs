// Generates the real world and drives the truck over every obstacle of the proving ground.
// Run: node test/world.test.mjs
import { Terrain, WORLD, riverX } from '../src/terrain.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { ENV } from '../src/physics/config.js';
import { SURFACES, SURF, RUTS } from '../src/surfaces.js';
import { fillRuts } from '../src/terrainEdit.js';
import { PROPS } from '../src/props.js';
import { groundHash } from '../src/together.js';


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
  const G = Object.assign(Object.create(Object.getPrototypeOf(T)), T, { heights: T.heights.slice(), surf: T.surf.slice() });
  fillRuts(G, 0, 0, 2000);
  // The ruts themselves: a pair along the whole trail, as deep as the dirt wears, and nowhere broken.
  {
    const P = T.roads[0]; let lo = 1e9, hi = 0, n = 0;
    for (let i = 4; i < P.length - 5; i++) {
      const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1], l = Math.hypot(dx, dz) || 1;
      for (const side of [-1, 1]) {
        const x = P[i][0] - dz / l * 0.8 * side, z = P[i][1] + dx / l * 0.8 * side;
        if (T.surface(x, z) !== SURF.DIRT) continue;   // the fords are gravel and sand, which wear differently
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
