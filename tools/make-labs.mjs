// Builds the starter set of lab tracks into labs/. Each is made from exact dimensions, so a "40 cm step"
// is 40 cm. A lab that is already in the folder is left alone, so tracks changed in the editor are safe;
// --force writes the starter set afresh.
// Run: node tools/make-labs.mjs [--force]
import fs from 'node:fs/promises';
import path from 'node:path';
import { SURF, SURFACES, RUTS } from '../src/surfaces.js';
import { RUT } from '../src/physics/config.js';
import { snapshotBase, settle, ruts, addRoad, layMud, layMudAlong, plantTrees, layThing, paint, digPool, fillPool } from '../src/terrainEdit.js';
import { NEW_LAB, labDef } from '../src/lab.js';
import { Terrain, simplex } from '../src/terrain.js';
import { newTrailDef } from '../src/trail.js';
import { PROP, MIXED } from '../src/props.js';
import { ROOT, writeLab, rebuildIndex } from './labs.mjs';

const tan = (deg) => Math.tan(deg * Math.PI / 180);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const cm = (m) => `${Math.round(m * 100)} cm`;
/** Every grid point of a lane `w` wide centred on x = cx, between z0 and z1. fn(u, z, k): u is the distance left of the centre line. */
const lane = (t, cx, w, z0, z1, fn) => t._stamp(cx - w / 2, cx + w / 2, z0, z1, (x, z, k) => { if (Math.abs(x - cx) <= w / 2 + 1e-6 && z >= z0 - 1e-6 && z <= z1 + 1e-6) fn(x - cx, z, k); });
const LOW = 'Low range, both differentials locked.';
const ACROSS = Math.PI / 2, dice = (seed) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
/** A tree at an exact place, as plantTrees makes one. */
const tree = (t, x, z, rand) => { t.trees.push({ x: Math.fround(x), z: Math.fround(z), y: 0, r: Math.fround(0.2 + 0.08 * rand()), h: Math.fround(8 + 6 * rand()), kind: rand() < 0.7 ? PROP.CONIFER : PROP.BROADLEAF, rot: Math.fround(rand() * 40) }); t.treesEdited = true; };
const _G = new Float64Array(3);
/** Roots at the foot of a tree beside a track, turned so that one of them runs out under the wheels: they pass at `off` from the tree, along x or along z. */
function rootsTo(t, x, z, off, r, h) {
  const list = t.trees; let best = null, most = -1;
  for (let i = 0; i < 48; i++) {
    t.trees = list; const o = layThing(t, PROP.ROOTS, x, z, i * 0.13, r, h); let high = 0;
    for (let s = -1; s <= 1; s += 0.05) high = Math.max(high, t.heightAt(x + off, z + s) - (t.bare(x + off, z + s, _G), _G[0]));
    if (high > most) { most = high; best = o; }
  }
  t.trees = list.concat([best]); t.treesEdited = true; t.indexTrees();
}

// What the truck does today, from `make bench`: it clears every start but these. Each start carries that
// as "expect", and the tests fail when a start no longer matches, which is how a change to the physics
// shows up. (35° is past what gravel can hold: its grip gives out near 33°.)
// Mud ruts 30 cm deep are deeper than the axles clear, so the truck grounds on the crown between them; and
// mud has too little grip to climb the wall of a 15 cm rut, so the truck cannot steer out of those.
// The holes under the mud of the last muddy track ground the axles in the same way.
// In the deep soft pool the bottom rises too steeply for what little grip there is under 1.6 m of mud. (It takes that much: with 50 cm the truck is out in 26 s, with 90 cm in 40 s. From 1.1 m on it stays in.)
// The short-wheelbase truck (vehicles/swb.js) and the truck drawn from a model (vehicles/truck-model.js) stop at the same eight.
// The short one also stops on the way out of the soft pool, which takes both differentials locked: it has a rear locker only.
// The bench driver steers straight at the finish, so it takes the boulders as they come: the long truck grounds on one of
// 35 cm that the short one gets over, and both on one of 50 cm. A driver who picks a line gets through.
const STOPS = ['climbs/35° climb', 'climbs/40° climb', 'side-slopes/40° bank', 'mud/80 cm of mud', 'ruts/Mud ruts, 30 cm', 'ruts/Out of mud ruts', 'muddy-ruts/Hidden holes', 'puddles-and-pools/Deep soft pool'];
const LONG = [...STOPS, 'boulders/Rocks to 35 cm', 'boulders/Rocks to 50 cm'], SHORT = [...STOPS, 'boulders/Rocks to 50 cm', 'puddles-and-pools/Soft pool'];
const NOT_CLEARED = { stock: new Set(LONG), swb: new Set(SHORT), 'truck-model': new Set(LONG) };

const LABS = [
  {
    id: 'steps', name: 'Steps', surface: SURF.ROCK,
    tip: 'One square step per lane, 20 to 50 cm, on rock. Square up and keep the wheels turning slowly.',
    build(t, L, add) {
      [0.2, 0.3, 0.4, 0.5].forEach((h, i) => {
        const x = -27 + i * 18;
        lane(t, x, 8, 0, 14 + h / tan(12), (_u, z, k) => { t.heights[k] = L + (z <= 14 ? h : Math.max(0, h - (z - 14) * tan(12))); });
        add({ name: `${cm(h)} step`, x, z: -10, tip: `A ${cm(h)} step up, then a gentle way down. ${LOW}`, goal: [x, 8, 2.5], run: { throttle: 0.4, cap: 5 } });
      });
    },
  },
  {
    id: 'climbs', name: 'Climbs', surface: SURF.GRAVEL,
    tip: 'Five gravel ramps, 20° to 40°, each 5 m high with a level top.',
    build(t, L, add) {
      [20, 25, 30, 35, 40].forEach((a, i) => {
        const x = -44 + i * 22, top = -22 + 5 / tan(a), end = top + 14 + 5 / tan(20);
        lane(t, x, 19, -22, end, (u, z, k) => {
          const p = Math.min((z + 22) * tan(a), 5, (end - z) * tan(20)), side = clamp((9.5 - Math.abs(u)) / 5, 0, 1);
          if (p > 0) t.heights[k] = L + p * side;
        });
        add({ name: `${a}° climb`, x, z: -34, tip: `${a}° of gravel, 5 m up. ${LOW} Steady throttle: spinning the wheels digs in.`, goal: [x, top + 7, 3], run: { throttle: 0.6, cap: 10 } });
      });
    },
  },
  {
    id: 'twist', name: 'Twist', surface: SURF.DIRT,
    tip: 'Offset bumps one wheel track apart lift opposite corners. Open differentials spin the hanging wheels: lock them.',
    build(t, L, add) {
      [0.25, 0.4, 0.55].forEach((h, i) => {
        const x = -20 + i * 20;
        for (let j = 0; j < 12; j++) {
          const cz = -6 + j * 2.3, cx = x + (j % 2 ? 0.8 : -0.8);
          t._stamp(cx - 1.3, cx + 1.3, cz - 1.3, cz + 1.3, (px, pz, k) => { const r = Math.hypot(px - cx, pz - cz) / 1.25; if (r < 1) t.heights[k] = Math.max(t.heights[k], L + h * 0.5 * (1 + Math.cos(Math.PI * r))); });
        }
        add({ name: `${cm(h)} bumps`, x, z: -16, tip: `Twelve offset bumps, ${cm(h)} high. ${LOW}`, goal: [x, 26, 2.5], run: { throttle: 0.3, cap: 6, seconds: 45 } });
      });
    },
  },
  {
    id: 'side-slopes', name: 'Side slopes', surface: SURF.DIRT,
    tip: 'Five banks to drive along, 20° to 40°, high side on the left. Watch the roll gauge and steer downhill if it starts to go.',
    build(t, L, add) {
      [20, 25, 30, 35, 40].forEach((a, i) => {
        const x = -44 + i * 22;
        lane(t, x + 2, 12, -22, 22, (v, z, k) => {
          const u = v + 2, g = tan(a * smooth(-22, -8, z) * (1 - smooth(8, 22, z)));   // the bank tilts in over 14 m, holds for 16 m, and tilts out
          t.heights[k] = L + (u <= 4 ? (u + 4) * g : 8 * g * (1 - (u - 4) / 4));
        });
        add({ name: `${a}° bank`, x, z: -34, tip: `The bank tilts to ${a}° for 16 m. Drive straight along it.`, goal: [x, 32, 3], run: { throttle: 0.4, cap: 8, seconds: 60 } });
      });
    },
  },
  {
    id: 'breakover', name: 'Ridges and ditches', surface: SURF.DIRT,
    tip: 'Sharp ridges and V-shaped ditches, 1 m high or deep. They find the limits of the belly, the nose and the tail.',
    build(t, L, add) {
      [['Ridge', 12], ['Ridge', 18], ['Ridge', 25], ['Ditch', 20], ['Ditch', 30]].forEach(([kind, a], i) => {
        const x = -36 + i * 18, reach = 1 / tan(a), up = kind === 'Ridge' ? 1 : -1;
        lane(t, x, 8, -reach, reach, (_u, z, k) => { t.heights[k] = L + up * Math.max(0, 1 - Math.abs(z) * tan(a)); });
        add({ name: `${kind}, ${a}° faces`, x, z: -reach - 9, tip: `A ${kind.toLowerCase()} with ${a}° faces. ${LOW} Slow enough not to land on the ${kind === 'Ridge' ? 'belly' : 'bumper'}.`, goal: [x, reach + 9, 2.5], run: { throttle: 0.4, cap: 5 } });
      });
    },
  },
  {
    id: 'mud', name: 'Mud', surface: SURF.DIRT,
    tip: 'Three troughs of deep mud, 30, 50 and 80 cm. Momentum and wheel speed; air down for a longer footprint.',
    build(t, L, add) {
      [0.3, 0.5, 0.8].forEach((d, i) => {
        const x = -24 + i * 24, pit = { x, z: 0, rx: 5, rz: 13, y: L - 0.07 };
        t.mudPits.push(pit);
        t._stamp(x - 6.5, x + 6.5, -16.5, 16.5, (px, pz, k) => {
          const q = ((px - pit.x) / pit.rx) ** 2 + (pz / pit.rz) ** 2;
          if (q < 1) t.heights[k] = L - d * Math.pow(1 - q, 0.7);
          if (q < 1.4) t.surf[k] = SURF.MUD;
        });
        add({ name: `${cm(d)} of mud`, x, z: -24, tip: `26 m of mud, ${cm(d)} at its deepest. ${LOW}`, goal: [x, 22, 3], run: { throttle: 0.7, cap: 15 } });
      });
    },
  },
  {
    id: 'wading', name: 'Wading', surface: SURF.GRAVEL, level: 1.2,
    tip: 'Three gravel fords, 40 cm, 70 cm and 1 m deep. Slow in, steady through: deep water lifts the truck off its wheels.',
    build(t, L, add) {
      [0.4, 0.7, 1.0].forEach((d, i) => {
        const x = -24 + i * 24, reach = 7 + (L + d) / tan(12);
        lane(t, x, 7, -reach, reach, (_u, z, k) => { t.heights[k] = Math.min(L, -d + Math.max(0, Math.abs(z) - 7) * tan(12)); });
        add({ name: `${cm(d)} ford`, x, z: -reach - 8, tip: `Water ${cm(d)} deep for 14 m, with 12° ramps in and out. ${LOW}`, goal: [x, reach + 8, 3], run: { throttle: 0.5, cap: 8, seconds: 45 } });
      });
    },
  },
  {
    id: 'surfaces', name: 'Surfaces', surface: SURF.GRASS, size: 192, cell: 0.5,
    tip: 'Five level strips, 180 m long: asphalt, gravel, dirt, grass and sand. Time the same 100 m on each.',
    build(t, _L, add) {
      [['Asphalt', SURF.ASPHALT], ['Gravel', SURF.GRAVEL], ['Dirt', SURF.DIRT], ['Grass', SURF.GRASS], ['Sand', SURF.SAND]].forEach(([name, s], i) => {
        const x = -32 + i * 16;
        lane(t, x, 10, -90, 90, (_u, _z, k) => { t.surf[k] = s; });
        add({ name: `${name}, 100 m`, x, z: -84, tip: `100 m from a standstill on ${name.toLowerCase()}, then 70 m to stop in.`, goal: [x, 16, 4], run: { mode: '4H', locks: false, throttle: 1, cap: 250 } });
      });
    },
  },
  {
    id: 'rocks', name: 'Rocks', surface: SURF.ROCK,
    tip: 'Three rock fields: rocks up to 25, 40 and 60 cm. Put the tyres on top of the rocks, not the differentials.',
    build(t, L, add) {
      let seed = 20261220; const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      [0.25, 0.4, 0.6].forEach((h, i) => {
        const x = -24 + i * 24;
        for (let j = 0; j < 110; j++) {
          const cx = x - 4.5 + rand() * 9, cz = -8 + rand() * 30, R = 0.6 + rand() * 0.9, hgt = h * (0.4 + 0.6 * rand()), e = 0.6 + rand() * 0.5;
          t._stamp(cx - R, cx + R, cz - R, cz + R, (px, pz, k) => { const q = 1 - ((px - cx) ** 2 + (pz - cz) ** 2) / (R * R); if (q > 0) t.heights[k] = Math.max(t.heights[k], L + hgt * Math.pow(q, e)); });
        }
        add({ name: `Rocks to ${cm(h)}`, x, z: -18, tip: `30 m of rocks up to ${cm(h)} high. ${LOW} Walking pace.`, goal: [x, 30, 3], run: { throttle: 0.35, cap: 5, seconds: 60 } });
      });
    },
  },
  {
    id: 'ruts', name: 'Ruts', surface: SURF.GRASS,
    tip: 'Six rutted tracks, 64 m each: grass, dirt, sand and mud. Ruts steer the truck, and deep ones leave the axles little room over the crown between them.',
    build(t, _L, add) {
      const tracks = [[SURF.GRASS, 0.6], [SURF.DIRT, 0.5], [SURF.DIRT, 1], [SURF.SAND, 1], [SURF.MUD, 0.5], [SURF.MUD, 1]];
      const named = tracks.map(([s, wear], i) => {
        const x = -40 + i * 16, kind = SURFACES[s].name, deep = cm(RUTS[s].depth * wear);
        lane(t, x, 6, -36, 36, (_u, _z, k) => { t.surf[k] = s; });
        const line = []; for (let z = -32; z <= 32; z++) line.push([x, z]);
        ruts(t, line, wear); addRoad(t, line);
        add({ name: `${kind} ruts, ${deep}`, x, z: -26, tip: `A ${kind.toLowerCase()} track with ruts ${deep} deep. ${s === SURF.MUD ? LOW : 'High range will do.'} Let the ruts steer.`, goal: [x, 27, 2.5], run: s === SURF.MUD ? { throttle: 0.6, cap: 12 } : { mode: '4H', locks: false, throttle: 0.5, cap: 25 } });
        return [x, kind, deep, s];
      });
      // Getting out of ruts is its own skill: these two finish beside the track.
      for (const i of [2, 4]) {
        const [x, kind, deep, s] = named[i];
        add({ name: `Out of ${kind.toLowerCase()} ruts`, x, z: -26, tip: `Leave the ${deep} ${kind.toLowerCase()} ruts to the left and stop between the poles beside the track. Turn in firmly: a wheel that only brushes the wall slides back.`, goal: [x + 6, 6, 2.5], run: s === SURF.MUD ? { throttle: 0.6, cap: 12 } : { mode: '4H', locks: false, throttle: 0.5, cap: 15 } });
      }
    },
  },
  {
    id: 'muddy-ruts', name: 'Muddy ruts', surface: SURF.GRASS,
    tip: 'Five dirt tracks with mud in their 16 cm ruts. Shiny mud is slippery, dull mud is sticky, and neither shows how deep it is: watch the dash.',
    build(t, _L, add) {
      const tracks = [['Shallow, slippery', 0.05, 0.9], ['Shallow, sticky', 0.05, 0.1], ['Deep, slippery', 0.12, 0.9], ['Deep, sticky', 0.12, 0.1], ['Hidden holes', 0.17, 0.5]];
      const tips = ['A film of wet mud on hard ground. Little holds the truck back, and little holds it at all: go easy on the throttle.', 'A film of stiff mud. It grips better than it looks.',
        'Ruts full of thin mud, with holes under it. Keep the wheels turning and do not stop.', 'Ruts full of stiff mud, with holes under it. It holds the truck back all the way: keep the power on.',
        'The mud is as level as ever, but the holes under it are deeper than the axles clear. The stock truck grounds here; the Rock crawler kit gets through.'];
      tracks.forEach(([name, depth, thin], i) => {
        const x = -40 + i * 16, line = []; for (let z = -32; z <= 32; z++) line.push([x, z]);
        lane(t, x, 6, -36, 36, (_u, _z, k) => { t.surf[k] = SURF.DIRT; });
        ruts(t, line, 1); addRoad(t, line); layMudAlong(t, line.filter((p) => p[1] >= -18 && p[1] <= 24), { depth, thin });
        add({ name, x, z: -26, tip: `${tips[i]} ${LOW}`, goal: [x, 27, 2.5], run: { throttle: 0.6, cap: 12 } });
      });
      add({ name: 'Out of muddy ruts', x: -24, z: -26, tip: `Leave the shallow, sticky ruts to the left and stop between the poles beside the track. Turn in firmly, and use the drier spots. ${LOW}`, goal: [-18, 8, 2.5], run: { throttle: 0.6, cap: 12 } });
    },
  },
  {
    id: 'wildlife', name: 'Wildlife', surface: SURF.GRASS, size: 256, cell: 0.5, level: 1.5,
    tip: 'Woods, a lake, crags and a wallow, each with the animals that live there. Drive slowly and stop: they let a quiet truck come closer.',
    build(t, L, add) {
      const noise = simplex(77);
      let seed = 1224; const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      const blob = (x, z, cx, cz, rx, rz) => Math.hypot((x - cx) / rx, (z - cz) / rz) + 0.16 * noise(x * 0.035, z * 0.035);   // under 1 inside a ragged round
      t._stamp(-t.half, t.half, -t.half, t.half, (x, z, k) => {
        const rim = 1 - smooth(t.half - 22, t.half - 6, Math.max(Math.abs(x), Math.abs(z)));   // level at the pad's edge, where the plain begins
        let h = L + rim * (0.7 * noise(x * 0.018, z * 0.018) + 0.5), s = noise(x * 0.03 + 40, z * 0.03) > 0.55 ? SURF.DIRT : SURF.GRASS;
        const crag = blob(x, z, 74, 78, 38, 34);   // the crags, in the north-east
        if (crag < 1.1) { const up = 1 - smooth(0.25, 1.08, crag); h += up * (9 + 3.2 * noise(x * 0.06, z * 0.06) + 1.0 * noise(x * 0.2, z * 0.2)); if (crag < 1) s = SURF.ROCK; }
        const lake = blob(x, z, 72, -34, 34, 46);   // the lake, in the south-east: a shelving bank of sand and gravel, 1.4 m deep in the middle
        if (lake < 1.35) { h = h + (-1.4 - h) * (1 - smooth(0.45, 1.3, lake)); if (lake < 1.08) s = lake < 0.72 ? SURF.GRAVEL : SURF.SAND; }
        const wallow = Math.hypot((x + 22) / 11, (z + 66) / 7);   // the wallow
        if (wallow < 1.5) { h += (L + 0.35 - h) * (1 - smooth(1, 1.5, wallow)); if (wallow < 1) h -= 0.35 * Math.pow(1 - wallow * wallow, 0.7); if (wallow < 1.25) s = SURF.MUD; }
        t.heights[k] = Math.round(h * 64) / 64; t.surf[k] = s;   // in steps of 1.6 cm, which keeps the file small
      });
      t.mudPits.push({ x: -22, z: -66, rx: 11, rz: 7, y: L + 0.28 });
      // A track from the south through the meadow and the woods.
      const line = [], ends = [[-46, -108], [-50, -60], [-34, -10], [-58, 36], [-40, 100]];
      for (let i = 0; i < ends.length - 1; i++) for (let q = 0; q < 50; q++) {
        const u = q / 50, [a, b, c, d] = [ends[Math.max(0, i - 1)], ends[i], ends[i + 1], ends[Math.min(ends.length - 1, i + 2)]];
        line.push([0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * u + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * u * u + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * u * u * u)));
      }
      for (const [x, z] of line) t._stamp(x - 2.6, x + 2.6, z - 2.6, z + 2.6, (px, pz, k) => { if (Math.hypot(px - x, pz - z) < 2.4) t.surf[k] = SURF.DIRT; });
      ruts(t, line, 0.4); addRoad(t, line);
      settle(t);
      // The woods, in the north-west and thinner along the south; clear of the track, the rock and the bank.
      for (const [x, z, r, n] of [[-88, 62, 27, 90], [-24, 66, 26, 85], [-84, 12, 25, 70], [-14, 28, 20, 45], [-94, -40, 20, 30], [14, 104, 14, 22], [-30, -100, 14, 20], [30, -100, 18, 22], [22, -6, 14, 9]]) plantTrees(t, x, z, r, n, MIXED, rand);
      const near = (o) => line.some(([x, z]) => Math.hypot(o.x - x, o.z - z) < 4.5) || t.surface(o.x, o.z) !== SURF.GRASS;
      t.trees = t.trees.filter((o) => !near(o)); t.indexTrees();
      add({ name: 'Forest track', x: -46, z: -104, tip: 'Follow the ruts through the meadow and into the woods: roe deer on the edge, boar, wolves and a bear further in.' });
      add({ name: 'In the woods', x: -56, z: 34, tip: 'Bushes, ferns and saplings under the trees. V changes how much of it is drawn.' });
      add({ name: 'Lake', x: 22, z: -36, heading: Math.PI / 2, tip: 'Ducks on the water, a heron in the reeds, and trout that jump now and then.' });
      add({ name: 'Crags', x: 26, z: 60, heading: 1.2, tip: 'Chamois keep to the rock, and buzzards circle over it.' });
      add({ name: 'Wallow', x: -2, z: -66, heading: -Math.PI / 2, tip: 'Boar like the mud. So do trucks, up to a point.' });
    },
  },
  {
    id: 'logs', name: 'Logs', surface: SURF.DIRT,
    tip: 'Logs across the way: 20, 30 and 40 cm, one at an angle, two a wheelbase apart, and ten small ones side by side. Bark is slippery when a wheel spins on it.',
    build(t, _L, add) {
      const log = (x, z, h, turn = ACROSS, r = 4.4) => layThing(t, PROP.LOG, x, z, turn, r, h);   // long enough that no lane goes round it
      const lanes = [
        ['20 cm log', (x) => log(x, 0, 0.2), 'One log, 20 cm thick, square on.'],
        ['30 cm log', (x) => log(x, 0, 0.3), 'One log, 30 cm thick, square on. The differentials clear it only while a wheel is up on it.'],
        ['40 cm log', (x) => log(x, 0, 0.4), 'One log, 40 cm thick: near the limit for the front bumper and more than the axles clear.'],
        ['30 cm log at 45°', (x) => log(x, 0, 0.3, ACROSS / 2, 5), 'A 30 cm log lying at 45°. One wheel after the other climbs it, and it pushes the truck sideways.'],
        ['Two 30 cm logs', (x) => { log(x, -1.375, 0.3); log(x, 1.375, 0.3); }, 'Two logs, a wheelbase apart: both axles climb at once.'],
        ['Ten 15 cm logs', (x) => { for (let i = 0; i < 10; i++) log(x, i * 0.21, 0.15); }, 'Ten small logs side by side, as a track over soft ground is laid. Slippery, and rough at speed.'],
      ];
      lanes.forEach(([name, lay, tip], i) => { const x = -40 + i * 16; lay(x); add({ name, x, z: -10, tip: `${tip} ${LOW}`, goal: [x, 11, 2.5], run: { throttle: 0.4, cap: 5, seconds: 40 } }); });
    },
  },
  {
    id: 'roots', name: 'Roots', surface: SURF.GRASS,
    tip: 'Three lanes between trees, with roots 8, 15 and 22 cm high across the way, and one with stumps to keep between the wheels.',
    build(t, _L, add) {
      const rand = dice(404);
      [0.08, 0.15, 0.22].forEach((h, i) => {
        const x = -30 + i * 20;
        lane(t, x, 5, -14, 26, (_u, _z, k) => { t.surf[k] = SURF.DIRT; });
        for (let j = 0; j < 9; j++) { const side = j % 2 ? 1 : -1, z = -2 + j * 2.6; tree(t, x + side * 2.3, z, rand); rootsTo(t, x + side * 2.3, z, -side * 1.5, 2.45, h); }
        add({ name: `${cm(h)} roots`, x, z: -11, tip: `Roots up to ${cm(h)} high reach into the lane from the trees on either side. ${LOW} The trunks are solid.`, goal: [x, 24, 2.5], run: { throttle: 0.35, cap: 6, seconds: 45 } });
      });
      lane(t, 30, 5, -14, 26, (_u, _z, k) => { t.surf[k] = SURF.DIRT; });
      for (let j = 0; j < 6; j++) layThing(t, PROP.STUMP, 30, -2 + j * 3.6, rand() * 6.2, 0.42, 0.14);
      add({ name: 'Stumps to straddle', x: 30, z: -11, tip: 'Six stumps of 14 cm in the middle of the lane, a few centimetres lower than the differentials. Keep them between the wheels.', goal: [30, 24, 2.5], side: 1.25, run: { throttle: 0.35, cap: 6, seconds: 45 } });
    },
  },
  {
    id: 'boulders', name: 'Boulders', surface: SURF.GRAVEL,
    tip: 'Single rocks to pick a line through, up to 20, 35 and 50 cm, and a lane with a rock under each wheel track in turn.',
    build(t, _L, add) {
      const rand = dice(52);
      [0.2, 0.35, 0.5].forEach((h, i) => {
        const x = -30 + i * 20, put = [];
        for (let tries = 0; tries < 4000 && put.length < 24; tries++) {   // each far enough from the others to take the truck's wheel between them
          const px = x - 4 + rand() * 8, pz = -2 + rand() * 26;
          if (put.some(([a, b]) => Math.hypot(a - px, b - pz) < 2.3)) continue;
          put.push([px, pz]); const tall = h * (put.length % 3 ? 0.55 + 0.45 * rand() : 1);   // every third as high as the lane says
          layThing(t, PROP.ROCK, px, pz, rand() * 40, tall * (0.9 + 0.5 * rand()), tall);
        }
        // side: room to pick a line. By the gaps between the rocks the lane would be taken to be 1.25 m to either side (laneSide in src/lanes.js). On the last lane, as over the stumps, holding the line is the point.
        add({ name: `Rocks to ${cm(h)}`, x, z: -11, tip: `Single rocks up to ${cm(h)} high, a couple of metres apart. ${LOW} Put a tyre on the ones that the axles do not clear.`, goal: [x, 28, 3], side: 3, run: { throttle: 0.4, cap: 5, seconds: 60 } });
      });
      for (let j = 0; j < 8; j++) layThing(t, PROP.ROCK, 30 + (j % 2 ? 0.8 : -0.8), j * 2.9, rand() * 40, 0.4, 0.3);
      add({ name: 'Left, right, left', x: 30, z: -11, tip: `Eight rocks of 30 cm, under the right wheels and the left in turn. The truck rocks from side to side. ${LOW}`, goal: [30, 28, 3], side: 1.25, run: { throttle: 0.4, cap: 5, seconds: 60 } });
    },
  },
  {
    id: 'forest-trail', name: 'Forest trail', surface: SURF.GRASS, size: 192, cell: 0.5,
    tip: 'A rutted track through the woods, with logs across it, roots, rocks and stumps. Three straights of it are timed.',
    build(t, L, add) {
      const rand = dice(1937), noise = simplex(21);
      const bend = (a, b, c, d) => Array.from({ length: 40 }, (_, i) => { const u = (i + 1) / 41, v = 1 - u; return [0, 1].map((j) => v * v * v * a[j] + 3 * v * v * u * b[j] + 3 * v * u * u * c[j] + u * u * u * d[j]); });
      const straight = (a, b) => { const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1])); return Array.from({ length: n + 1 }, (_, i) => [0, 1].map((j) => a[j] + (b[j] - a[j]) * i / n)); };
      const line = [...straight([-46, -86], [-46, -36]), ...bend([-46, -36], [-46, -18], [-22, -22], [-22, 0]), ...straight([-22, 0], [-22, 44]), ...bend([-22, 44], [-22, 62], [-14, 68], [4, 68]), ...straight([4, 68], [72, 68])];
      const off = (x, z) => { let d = 1e9; for (const [a, b] of line) d = Math.min(d, Math.hypot(a - x, b - z)); return d; };
      t._stamp(-t.half, t.half, -t.half, t.half, (x, z, k) => {   // low swells, level at the pad's edge and along the track
        const rim = 1 - smooth(t.half - 24, t.half - 8, Math.max(Math.abs(x), Math.abs(z))), d = off(x, z), swell = 0.9 * noise(x * 0.022, z * 0.022) + 0.5;
        t.heights[k] = L + Math.round(rim * swell * (0.25 + 0.75 * smooth(3, 12, d)) * 64) / 64;
        if (d < 2.4) t.surf[k] = SURF.DIRT;
      });
      ruts(t, line, 0.5); addRoad(t, line); settle(t);
      const thing = (kind, x, z, turn, r, h) => layThing(t, kind, x, z, turn, r, h);
      // The first straight: fallen logs, some of them rotten and thin.
      for (const [z, h, lean] of [[-66, 0.2, 0.1], [-60, 0.28, -0.25], [-52, 0.24, 0.35], [-46, 0.32, -0.1]]) thing(PROP.LOG, -46 + rand() * 0.8, z, ACROSS + lean, 4.2, h);
      // The second: roots from the trees at its edge.
      for (let j = 0; j < 8; j++) { const side = j % 2 ? 1 : -1, z = 10 + j * 3.4; tree(t, -22 + side * 2.5, z, rand); rootsTo(t, -22 + side * 2.5, z, -side * 1.7, 2.45, 0.12 + 0.1 * rand()); }
      // The third: rocks, and stumps left where the track was cut.
      for (let j = 0; j < 14; j++) thing(PROP.ROCK, 22 + j * 2.4, 68 + (rand() - 0.5) * 3.4, rand() * 40, 0.2 + 0.25 * rand(), 0.1 + 0.18 * rand());
      for (const x of [26, 36, 46]) thing(PROP.STUMP, x, 68 + (rand() - 0.5) * 0.2, rand() * 6.2, 0.4, 0.14);
      // The woods, off the track; and what lies about in them.
      for (let i = 0; i < 60; i++) plantTrees(t, -80 + rand() * 160, -80 + rand() * 160, 14, 9, MIXED, rand);
      t.trees = t.trees.filter((o) => ![PROP.CONIFER, PROP.BROADLEAF].includes(o.kind) || off(o.x, o.z) > 2.45);
      for (let i = 0; i < 70; i++) {
        const x = -84 + rand() * 168, z = -84 + rand() * 168, q = rand(); if (off(x, z) < 8) continue;
        if (q < 0.4) thing(PROP.LOG, x, z, rand() * 6.2, 1.5 + 2.5 * rand(), 0.2 + 0.3 * rand()); else if (q < 0.7) thing(PROP.STUMP, x, z, rand() * 6.2, 0.4 + 0.2 * rand(), 0.25 + 0.2 * rand()); else thing(PROP.ROCK, x, z, rand() * 40, 0.4 + 0.6 * rand(), 0.25 + 0.4 * rand());
      }
      t.indexTrees();
      add({ name: 'Fallen logs', x: -46, z: -78, tip: `Four logs across the track, 20 to 32 cm, none of them quite square. ${LOW}`, goal: [-46, -38, 3], run: { throttle: 0.4, cap: 6, seconds: 70 } });
      add({ name: 'Between the trees', x: -22, z: 1, tip: `Roots from the trees on both sides, up to 22 cm. ${LOW} The trunks are solid.`, goal: [-22, 41, 3], run: { throttle: 0.4, cap: 6, seconds: 70 } });
      add({ name: 'Rocks and stumps', x: 10, z: 68, heading: ACROSS, tip: `Loose rocks to 28 cm, and three low stumps between the wheel tracks. ${LOW}`, goal: [62, 68, 3], run: { throttle: 0.4, cap: 6, seconds: 80 } });
      add({ name: 'The whole trail', x: -46, z: -85, tip: 'From the south end to the east one, 230 m. Not timed: follow the ruts.' });
    },
  },
  {
    id: 'puddles-and-pools', name: 'Puddles and pools', surface: SURF.GRASS, size: 192, cell: 0.25,
    tip: 'Puddles to take at speed, and pools to cross at a crawl. Murky water hides the bottom: watch the depth on the dash.',
    build(t, L, add) {
      const speed = { mode: '4H', locks: false, throttle: 1 }, column = (i) => -51 + i * 17;
      const strip = (x, z0, z1, s) => lane(t, x, 10, z0, z1, (_u, _z, k) => { t.surf[k] = s; });
      // As long as the dirt lane of Surfaces and driven in the same way, so that lane is the time without a puddle. Behind every finish there are 40 m and more to stop in:
      // a truck that runs off the pad is put back at the first start, and its time goes from the screen.
      [0.05, 0.1, 0.15].forEach((d, i) => {
        const x = column(i);
        strip(x, -90, 90, SURF.DIRT);
        for (let j = 0; j < 5; j++) digPool(t, x, -60 + j * 16, 6, d);
        add({ name: `${cm(d)} puddles`, x, z: -84, tip: `100 m of dirt from a standstill, with five puddles ${cm(d)} deep. High range. The dirt lane of Surfaces is the same run without them.`, goal: [x, 16, 4], run: { ...speed, cap: 250 } });
      });
      // The water begins 75 cm right of the middle. So a truck on the middle has its right wheels dry, and one at the right side of the lane still has its left wheels wet: there is no dry way through.
      const wet = column(3);
      strip(wet, -90, 90, SURF.DIRT);
      t._stamp(wet - 1, wet + 5.5, -58, -16, (x, z, k) => { const deep = 2.9 - Math.hypot(x - wet - 2.3, z - clamp(z, -55.1, -18.9)); if (deep > 0) t.heights[k] = L - Math.min(0.16, deep / 4); });
      fillPool(t, wet + 2.3, -37, L);
      add({ name: 'One side wet', x: wet, z: -84, tip: 'A puddle 15 cm deep and 42 m long, under the left wheels only. It pulls the truck to the left: hold about 40 km/h and steer against it.', goal: [wet, 16, 4], side: 1.25, run: { ...speed, cap: 40 } });

      const gravel = (x, z) => { strip(x, z - 18, z + 18, SURF.GRAVEL); paint(t, x, z, 9, SURF.GRAVEL); };
      [0.3, 0.5, 0.7].forEach((d, i) => {
        const x = column(4 + i);
        gravel(x, 26); digPool(t, x, 26, 7, d);
        add({ name: `${cm(d)} pool`, x, z: 10, tip: `A pool ${cm(d)} deep over firm gravel. ${LOW} Go in at a crawl and keep the wheels turning.`, goal: [x, 42, 3], run: { throttle: 0.5, cap: 6, seconds: 45 } });
      });
      // The way out of a soft pool: a bank of 14°, 3.5 m high, churned to the depth of its ruts over its whole width. Thin mud and stiff mud lie on it like the squares of a chessboard, one wheel
      // track wide and 3 m long, so on every line up the bank the left and the right wheel of an axle stand on different mud. With one differential open the truck has only the thin mud's grip on
      // that axle, and the grip of the other alone is not enough for the bank. The numbers are tuned: a little more or a little thinner mud stops the truck with both locked as well.
      [['Soft pool', 0.4, 0.3, 'The churned bank behind it, a chessboard of thin mud and stiff mud, takes both differentials locked and a steady throttle.'], ['Deep soft pool', 0.2, 1.6, 'The stock truck does not get out of it: leave this one alone.']].forEach(([name, water, mud, tip], i) => {
        const x = column(4 + i), z = -40, foot = z + 7.75, top = foot + 3.5 / tan(14), end = top + 8, line = [];
        strip(x, -60, z, SURF.DIRT); paint(t, x, z, 9, SURF.DIRT); digPool(t, x, z, 7, water, mud);
        lane(t, x, 10, foot, end + 3.5 / tan(20), (u, pz, k) => {
          const h = Math.min((pz - foot) * tan(14), 3.5, (end - pz) * tan(20) + 3.5, 5 - Math.abs(u));
          t.heights[k] = L + Math.max(0, h); if (Math.abs(u) < 1.6) t.surf[k] = SURF.DIRT;
        });
        for (let q = foot; q <= top + 2; q += 0.5) line.push([x, q]);
        addRoad(t, line);
        lane(t, x, 6.4, foot, top + 2, (_u, _z, k) => { t.heights[k] -= RUTS[SURF.DIRT].depth; t.surf[k] = SURF.DIRT | RUT.levels << 3; });
        for (const [, q] of line) for (let c = 0; c < 4; c++) {
          const o = (c + Math.floor((q - foot) / 3)) % 2 ? { depth: 0.12, thin: 1.1 } : { depth: 0.1, thin: -0.3 };   // past 1 and under 0, so that the drier and the wetter spots differ less
          for (let u = -0.55; u < 0.6; u += 0.275) layMud(t, x - 2.4 + c * 1.6 + u, q, 0.3, o);
        }
        add({ name, x, z: -56, tip: `${cm(mud)} of mud under ${cm(water)} of water. ${tip}`, goal: [x, top + 5, 3], side: 1.25, run: { throttle: 0.6, cap: 10, seconds: 45 } });
      });
      // Holes 30 cm deep in the bottom of a pool, on the left and on the right in turn. Each is as wide as its half of the lane, so that no line through the pool misses them.
      const x = column(6), z = -40;
      gravel(x, z); digPool(t, x, z, 8, 0.2);
      for (let j = 0; j < 5; j++) {
        const cx = x + (j % 2 ? 1.8 : -1.8), cz = z - 5 + j * 2.5;
        t._stamp(cx - 2.3, cx + 2.3, cz - 1.1, cz + 1.1, (px, pz, k) => { t.heights[k] -= 0.3 * (1 - smooth(0.5, 1.1, Math.hypot(Math.max(0, Math.abs(px - cx) - 1.2), pz - cz))); });
      }
      add({ name: 'Hidden holes', x, z: -56, tip: `A pool 20 cm deep, with five holes of 30 cm in its bottom. The water does not show them: go slowly and watch the depth at each wheel on the dash. ${LOW}`, goal: [x, -24, 3], side: 2, run: { throttle: 0.4, cap: 5, seconds: 45 } });
    },
  },
  {
    // Grown from a recipe (src/trail.js), and baked into the file like any trail map. Of the seeds 1 to 400 this one climbs the most of those with two forks. Another generator makes another trail of it: then record its bench and its gold time again.
    id: 'pine-forest', name: 'Pine forest', trail: { size: 256, seed: 240, biome: 'pine-forest', ground: 'hardpack', profile: 'mix', obstacles: 'many' },
    tip: 'A winding trail through a pine forest, 640 m from end to end, with two hairpins and 19 m of climbs. Logs, roots and rocks lie on it: pick a line, and mind your speed. It forks twice, and the ways join again.',
    run: { mode: '4H', locks: false, throttle: 0.6, cap: 25 },
  },
  // One starter track of each other kind of track, grown like Pine forest, each from the seed that of 1 to 300 suits its kind best. Without `run` the bench drives a start as its kind says (KINDS in src/trail.js).
  {
    // Rock crawl. This seed bends the most: 647 degrees of turns on 236 m.
    id: 'boulder-gully', name: 'Boulder gully', trail: { kind: 'crawl', size: 128, seed: 68, biome: 'rocky-upland', ground: 'gravel-road', profile: 'uphill', obstacles: 'many' },
    tip: 'A rock crawl up a gully in the rocky upland: 240 m between two banks of boulders, climbing 27 m, with slab after slab in the way, up to 28 cm high. Low range, both differentials locked, and at a crawl.',
  },
  {
    // Circuit. This seed has the lap with the most bends.
    id: 'quarry-ring', name: 'Quarry ring', trail: { kind: 'circuit', size: 192, seed: 106, biome: 'rocky-upland', ground: 'gravel-road', obstacles: 'some', laps: 3 },
    tip: 'A gravel circuit in the rocky upland: a lap of 350 m that bulges in and out, with 10 m of climbs and a rock here and there. A race over 3 laps: the green poles are the line, and every lap is timed.',
    run: { mode: '4H', locks: false, throttle: 0.6, cap: 25 },
  },
  {
    // Hill climb. Of the seeds that climb 35 m, this one sways the most on its way up.
    id: 'fire-break', name: 'Fire break', trail: { kind: 'hill', size: 192, seed: 274, biome: 'pine-forest', ground: 'gravel-road', profile: 'uphill' },
    tip: 'A hill climb up a fire break in a pine forest: 140 m of gravel that gain 35 m, as steep as 16° and steep all the way. A sprint against the clock, in low range with both differentials locked.',
  },
  {
    // Figure of eight. This seed crosses itself at a right angle, with one loop as much smaller than the other as they come.
    id: 'crossways', name: 'Crossways', trail: { kind: 'eight', size: 192, seed: 58, biome: 'mixed-woodland', ground: 'hardpack', laps: 3 },
    tip: 'A figure of eight through mixed woodland: a lap of 460 m on hardpack dirt, whose two loops meet in a crossing at a right angle. A race over 3 laps: look out for whoever comes the other way.',
    run: { mode: '4H', locks: false, throttle: 0.6, cap: 30 },
  },
  {
    // Trials course. Of the seeds whose first section is the shortest, this one has the sections that differ the most in length, each longer than the one before.
    id: 'trials-ground', name: 'Trials ground', trail: { kind: 'trials', size: 192, seed: 192, biome: 'rocky-upland', ground: 'hardpack', obstacles: 'many' },
    tip: 'A trials course in the rocky upland: four gullies side by side on one hillside, 74 to 133 m long, down and up by turns, each with slab after slab in the way. Keys 1 to 4 pick a section, and a path leads from each finish to the next start.',
  },
];

/** What the tests expect of every vehicle on a start with a finish. */
const expect = (lab, start) => Object.fromEntries(Object.entries(NOT_CLEARED).map(([car, stops]) => [car, !stops.has(`${lab.id}/${start}`)]));
/** The file of a trail map: grown from its recipe, with the lab's own tip, and the run settings for its starts where the lab has some of its own. */
async function trailDef(lab, order) {
  const def = await newTrailDef({ id: lab.id, name: lab.name, ...lab.trail });
  return { ...def, tip: lab.tip, order, starts: def.starts.map((s) => ({ ...s, ...(lab.run && { run: lab.run }), expect: expect(lab, s.name) })) };
}

const force = process.argv.includes('--force');
let made = 0;
const said = (def) => { console.log(`wrote  labs/${def.id}.js  ${def.name}: ${def.size} m pad on a ${def.cell} m grid, ${def.starts.length} start${def.starts.length === 1 ? '' : 's'}, ${(def.data.length / 1024).toFixed(0)} KB of ground`); made++; };
for (const [order, lab] of LABS.entries()) {
  if (!force && await fs.stat(path.join(ROOT, 'labs', `${lab.id}.js`)).catch(() => null)) { console.log(`kept   labs/${lab.id}.js (already there; --force writes it afresh)`); continue; }
  if (lab.trail) { said(await writeLab(ROOT, await trailDef(lab, order + 1))); continue; }
  const pad = { ...NEW_LAB, surface: lab.surface, ...(lab.size ? { size: lab.size, cell: lab.cell } : {}), ...(lab.level !== undefined ? { level: lab.level } : {}) };
  const t = Terrain.flat(pad), base = snapshotBase(t), starts = [];
  lab.build(t, pad.level, (s) => starts.push({ heading: 0, ...s, ...(s.goal && { expect: expect(lab, s.name) }) }));
  settle(t);
  t.lab = { id: lab.id, name: lab.name, tip: lab.tip, order: order + 1, ...pad, starts };
  said(await writeLab(ROOT, await labDef(t, base)));
}
const { labs } = await rebuildIndex(ROOT);
console.log(`${made} written; labs/index.js lists ${labs.length}.`);
