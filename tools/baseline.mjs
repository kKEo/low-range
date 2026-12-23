// The baseline: how the stock truck, every vehicle in vehicles/, and the ready-made upgrade kits on them drove when test/baseline.json was recorded. It holds the bench (every lab
// start driven to its finish) and a mixed drive that uses what the bench leaves out: hard braking with ABS,
// the handbrake, reverse, the manual gearbox, aired-down tyres, deep mud and a tree. Each entry carries a
// fingerprint of the whole vehicle state, so a change that is meant to leave the driving alone can be shown
// to have left it alone to the last bit.
// Run: node tools/baseline.mjs           compare the truck as it is now with the baseline
//      node tools/baseline.mjs --write   record a new baseline, after a change that is meant to alter the driving
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Vehicle } from '../src/physics/vehicle.js';
import { VEHICLE, ENV } from '../src/physics/config.js';
import { SURF } from '../src/surfaces.js';
import { buildLab, newLab } from '../src/lab.js';
import * as E from '../src/terrainEdit.js';
import { ROOT } from './labs.mjs';
import { loadVehicle, rebuildIndex } from './vehicles.mjs';
import { benchAll } from './bench.mjs';
import { KITS } from '../src/upgrades.js';
import { digest } from './digest.mjs';

export const FILE = path.join(ROOT, 'test', 'baseline.json');
const DT = ENV.substep;
const round = (x, p = 1000) => Math.round(x * p) / p;

/** The ground of the mixed drive: a dirt pad with an asphalt strip, a sand patch, a mud pit and a few trees. */
export async function mixedGround() {
  const { terrain: t } = await buildLab(newLab('mixed', 'Mixed drive', { size: 256, cell: 0.5 }));
  for (let z = -120; z <= 120; z += 4) E.paint(t, -100, z, 5, SURF.ASPHALT);
  for (let z = -20; z <= 70; z += 5) E.paint(t, 40, z, 10, SURF.SAND);
  E.digMudPit(t, 0, 30, 7, 0.6);
  let s = 11; const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (const x of [76, 80, 84]) E.plantTrees(t, x, 20, 0.05, 1, 0, rand);
  if (t.trees.length !== 3) throw new Error('The mixed drive could not plant its three trees. Check plantTrees in src/terrainEdit.js.');
  E.settle(t);
  return t;
}

/**
 * The mixed drive. Each leg puts the truck at a start, sets it up and drives a fixed script.
 * Returns one line per leg: its name, a fingerprint of the vehicle at its end, and a few readings a person can check.
 */
export function mixedDrive(terrain, cfg = VEHICLE) {
  const v = new Vehicle(terrain, cfg), out = [], fit = cfg.features;   // set up only with what the vehicle is fitted with
  const setup = (x, z, heading, transfer, locks = false, aired = false) => { v.reset(x, z, heading); v.drive.transfer = transfer; v.drive.lockF = locks && fit.lockers.includes('front'); v.drive.lockR = locks && fit.lockers.includes('rear'); v.aired = aired && !!fit.airDown; v.abs = fit.abs; v.drive.manual = false; };
  const go = (seconds, fwd, back, steer = 0, hand = 0, each = null) => {
    for (let i = 0, n = Math.round(seconds / DT); i < n; i++) { if (i % 16 === 0) v.applyDriver(fwd, back, steer, hand, 0.016); if (each) each(i); v.step(DT); }
  };
  const leg = (name) => { const c = v.chassis; out.push({ name, hash: digest(v), x: round(c.px), z: round(c.pz), kmh: round(v.kmh, 10), finite: [c.px, c.py, c.pz, c.qw].every(Number.isFinite) }); };

  setup(-100, -115, 0, 0); go(1, 0, 0); go(7, 1, 0); go(3.5, 0, 1); leg('asphalt, 2H: full throttle, a full stop with ABS, and on into reverse');
  v.abs = false; go(4, 1, 0); go(3, 0, 1); leg('asphalt, 2H: the same with ABS off');
  setup(-40, -110, 0, 1); go(1, 0, 0); go(5, 1, 0); go(1.5, 1, 0, 0.6); go(1.5, 1, 0, -0.6); go(2.5, 0, 0, 1, 1); leg('dirt, 4H: a swerve each way, then a handbrake turn');
  setup(20, -60, 0, 1); go(1, 0, 0); go(3, 0, 1); go(2, 1, 0); go(3, 1, 0); leg('dirt, 4H: reverse from rest, then forward again');
  setup(0, 8, 0, 2, true, true); go(1, 0, 0); go(12, 0.6, 0); leg('mud pit, 4L locked, aired down');
  setup(40, -15, 0, 1, false, true); go(1, 0, 0); go(6, 0.8, 0, 0.03); leg('sand, 4H, aired down: a long bend');
  setup(80, 0, 0, 1); go(1, 0, 0); go(13, 0.25, 0); leg('into a tree at a crawl');
  setup(-20, 20, Math.PI, 1); v.drive.manual = true; v.drive.select(1);
  go(6, 0.8, 0, 0, 0, (i) => { if (i === 2000) v.drive.select(2); if (i === 4000) v.drive.select(3); }); go(2, 0, 0.5); leg('dirt, 4H: manual gearbox through three gears');
  return out;
}

/** What the baseline holds for one vehicle, as it drives now. `rows`: its bench, when that was driven already. */
export async function measure(rows = null, cfg = VEHICLE) {
  const bench = {};
  for (const r of rows || await benchAll(ROOT, [], cfg)) bench[`${r.lab.id}/${r.zone.name}`] = { cleared: r.cleared, time: round(r.time), roll: round(r.roll, 10), pitch: round(r.pitch, 10), left: round(r.left, 100), hash: r.hash };
  return { bench, mixed: mixedDrive(await mixedGround(), cfg) };
}

/** The kits on the stock truck and on every vehicle that is not just another drawing of one (a file that names a model): { 'swb/rock': ... }. */
export async function measureKits() {
  const kits = {}, ids = ['stock', ...(await rebuildIndex(ROOT, false)).vehicles.filter((e) => !e.model).map((e) => e.id)];
  for (const id of ids) for (const k of KITS) if (k.id !== 'stock') kits[`${id}/${k.id}`] = await measure(null, (await loadVehicle(ROOT, id, k.pick)).cfg);
  return kits;
}

/** Everything the baseline holds: the stock truck, under `cars` every vehicle in vehicles/, and under `kits` the upgrade kits on them. */
export async function measureAll() {
  const now = await measure(), cars = {};
  for (const entry of (await rebuildIndex(ROOT, false)).vehicles) cars[entry.id] = await measure(null, (await loadVehicle(ROOT, entry.id)).cfg);
  return { ...now, cars, kits: await measureKits() };
}

/** The JavaScript engine decides the last bits of sin, cos and exp, so fingerprints only compare on the engine that made them. */
export const engine = () => ({ v8: process.versions.v8, arch: process.arch });

export async function readBaseline(file = FILE) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return null; }
}

/**
 * Compare a measurement with the baseline. Returns { exact, lines }: `exact` says whether fingerprints were
 * compared (same engine), `lines` lists what differs, in words.
 */
export function compare(now, base) {
  const e = engine(), exact = !!base.engine && base.engine.v8 === e.v8 && base.engine.arch === e.arch, lines = [...compareOne(now, base, exact)];
  const was = base.cars || {}, is = now.cars || {};
  for (const id of Object.keys(was)) lines.push(...(is[id] ? compareOne(is[id], was[id], exact).map((l) => `${id}: ${l}`) : [`${id}: this vehicle is in the baseline but was not driven`]));
  for (const id of Object.keys(is)) if (!was[id]) lines.push(`${id}: a new vehicle, not in the baseline yet`);
  const had = base.kits || {}, has = now.kits || {};
  for (const id of Object.keys(had)) lines.push(...(has[id] ? compareOne(has[id], had[id], exact).map((l) => `${id}: ${l}`) : [`${id}: this kit is in the baseline but was not driven`]));
  for (const id of Object.keys(has)) if (!had[id]) lines.push(`${id}: a new kit, not in the baseline yet`);
  return { exact, lines };
}

function compareOne(now, base, exact) {
  const lines = [];
  for (const [key, was] of Object.entries(base.bench)) {
    const is = now.bench[key];
    if (!is) { lines.push(`${key}: this start is in the baseline but was not driven`); continue; }
    if (is.cleared !== was.cleared) lines.push(`${key}: ${was.cleared ? 'was cleared' : 'was not cleared'} in the baseline, now ${is.cleared ? 'cleared' : 'not cleared'}`);
    else if (exact ? is.hash !== was.hash : Math.abs(is.time - was.time) > Math.max(1, was.time * 0.05)) lines.push(`${key}: ${was.time} s, roll ${was.roll}°, pitch ${was.pitch}° in the baseline; now ${is.time} s, roll ${is.roll}°, pitch ${is.pitch}°`);
  }
  for (const key of Object.keys(now.bench)) if (!base.bench[key]) lines.push(`${key}: a new start, not in the baseline yet`);
  base.mixed.forEach((was, i) => {
    const is = now.mixed[i];
    if (!is || is.name !== was.name) { lines.push(`mixed drive, leg ${i + 1}: the script changed`); return; }
    if (!is.finite) lines.push(`mixed drive, ${was.name}: the truck's position is no longer a number`);
    else if (exact ? is.hash !== was.hash : Math.hypot(is.x - was.x, is.z - was.z) > 3) lines.push(`mixed drive, ${was.name}: ended at ${was.x}, ${was.z} at ${was.kmh} km/h in the baseline; now at ${is.x}, ${is.z} at ${is.kmh} km/h`);
  });
  if (now.mixed.length !== base.mixed.length) lines.push('mixed drive: the number of legs changed');
  return lines;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const now = await measureAll(), others = [...Object.keys(now.cars), ...Object.keys(now.kits)];
  if (process.argv.includes('--write')) {
    const note = 'How the stock truck, and under "cars" every vehicle in vehicles/, and under "kits" the upgrade kits on them, drove when this file was recorded. Written by "make baseline"; do not edit by hand.';
    await fs.writeFile(FILE, JSON.stringify({ note, engine: engine(), ...now }, null, 1) + '\n');
    console.log(`Recorded ${Object.keys(now.bench).length} lab starts and ${now.mixed.length} legs of the mixed drive in test/baseline.json, for the stock truck${others.length ? ` and for ${others.join(', ')}` : ''}.`);
  } else {
    const base = await readBaseline();
    if (!base) { console.log('There is no baseline yet. Record one with: make baseline'); process.exitCode = 1; }
    else {
      const { exact, lines } = compare(now, base);
      for (const l of lines) console.log(l);
      console.log(lines.length ? `${lines.length} difference${lines.length === 1 ? '' : 's'} from the baseline. If the truck or a lab was changed on purpose, record a new baseline with: make baseline`
        : exact ? `${others.length ? 'Every vehicle' : 'The truck'} drives exactly as in the baseline: every fingerprint matches.` : 'The driving is as in the baseline. Fingerprints were not compared, because the baseline was recorded on another JavaScript engine.');
      if (lines.length) process.exitCode = 1;
    }
  }
}
