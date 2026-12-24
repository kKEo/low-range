// Builds the starter set of lab tracks into labs/. Each is made from exact dimensions, so a "40 cm step"
// is 40 cm. A lab that is already in the folder is left alone, so tracks changed in the editor are safe;
// --force writes the starter set afresh.
// Run: node tools/make-labs.mjs [--force]
import fs from 'node:fs/promises';
import path from 'node:path';
import { SURF, SURFACES, RUTS } from '../src/surfaces.js';
import { snapshotBase, settle, ruts, addRoad, layMudAlong, plantTrees } from '../src/terrainEdit.js';
import { NEW_LAB, labDef } from '../src/lab.js';
import { Terrain, simplex } from '../src/terrain.js';
import { MIXED } from '../src/props.js';
import { ROOT, writeLab, rebuildIndex } from './labs.mjs';

const tan = (deg) => Math.tan(deg * Math.PI / 180);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const cm = (m) => `${Math.round(m * 100)} cm`;
/** Every grid point of a lane `w` wide centred on x = cx, between z0 and z1. fn(u, z, k): u is the distance left of the centre line. */
const lane = (t, cx, w, z0, z1, fn) => t._stamp(cx - w / 2, cx + w / 2, z0, z1, (x, z, k) => { if (Math.abs(x - cx) <= w / 2 + 1e-6 && z >= z0 - 1e-6 && z <= z1 + 1e-6) fn(x - cx, z, k); });
const LOW = 'Low range, both differentials locked.';

// What the truck does today, from `make bench`: it clears every start but these. Each start carries that
// as "expect", and the tests fail when a start no longer matches, which is how a change to the physics
// shows up. (35° is past what gravel can hold: its grip gives out near 33°.)
// Mud ruts 30 cm deep are deeper than the axles clear, so the truck grounds on the crown between them; and
// mud has too little grip to climb the wall of a 15 cm rut, so the truck cannot steer out of those.
// The holes under the mud of the last muddy track ground the axles in the same way.
// The short-wheelbase truck (vehicles/swb.js) and the truck drawn from a model (vehicles/truck-model.js) stop at the same seven.
const STOPS = ['climbs/35° climb', 'climbs/40° climb', 'side-slopes/40° bank', 'mud/80 cm of mud', 'ruts/Mud ruts, 30 cm', 'ruts/Out of mud ruts', 'muddy-ruts/Hidden holes'];
const NOT_CLEARED = { stock: new Set(STOPS), swb: new Set(STOPS), 'truck-model': new Set(STOPS) };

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
];

const force = process.argv.includes('--force');
let made = 0;
for (const [order, lab] of LABS.entries()) {
  if (!force && await fs.stat(path.join(ROOT, 'labs', `${lab.id}.js`)).catch(() => null)) { console.log(`kept   labs/${lab.id}.js (already there; --force writes it afresh)`); continue; }
  const pad = { ...NEW_LAB, surface: lab.surface, ...(lab.size ? { size: lab.size, cell: lab.cell } : {}), ...(lab.level !== undefined ? { level: lab.level } : {}) };
  const t = Terrain.flat(pad), base = snapshotBase(t), starts = [];
  lab.build(t, pad.level, (s) => starts.push({ heading: 0, ...s, ...(s.goal && { expect: Object.fromEntries(Object.entries(NOT_CLEARED).map(([car, stops]) => [car, !stops.has(`${lab.id}/${s.name}`)])) }) }));
  settle(t);
  t.lab = { id: lab.id, name: lab.name, tip: lab.tip, order: order + 1, ...pad, starts };
  const def = await writeLab(ROOT, await labDef(t, base));
  console.log(`wrote  labs/${def.id}.js  ${def.name}: ${def.size} m pad on a ${def.cell} m grid, ${def.starts.length} starts, ${(def.data.length / 1024).toFixed(0)} KB of ground`);
  made++;
}
const { labs } = await rebuildIndex(ROOT);
console.log(`${made} written; labs/index.js lists ${labs.length}.`);
