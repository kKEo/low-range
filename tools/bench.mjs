// Drives the truck from every start of every lab track to its finish, with no graphics, and prints what
// happened. The tests use the same driver to check each start against the outcome its lab expects.
// Run: node tools/bench.mjs [lab id ...] [--car <vehicle id>] [--kit <upgrades>] [--expect]
//      --car      drive that vehicle from vehicles/ instead of the stock truck
//      --kit      fit upgrades first: a ready-made kit (trail, rock) or parts (lift-5.tyres-35), see src/upgrades.js
//      --expect   write what it did into the labs, as what the tests expect of that vehicle from now on
import { pathToFileURL } from 'node:url';
import { World } from '../src/world.js';
import { driverFor, laneOf, secondsFor } from '../src/driver.js';
import { where } from '../src/lanes.js';
import { VEHICLE, ENV } from '../src/physics/config.js';
import { TRANSFER } from '../src/physics/drivetrain.js';
import { buildLab } from '../src/lab.js';
import { ROOT, readLab, writeLab, rebuildIndex } from './labs.mjs';
import { loadVehicle } from './vehicles.mjs';
import { kitNamed, kitText } from '../src/upgrades.js';
import { digest } from './digest.mjs';

const DT = ENV.substep, DEG = 180 / Math.PI;
export const RUN_DEFAULTS = { mode: '4L', locks: true, aired: false, throttle: 0.5, cap: 8, seconds: 30 };

/** Drive from `zone` to its goal as the bench driver does (src/driver.js): hold the throttle up to a speed cap and steer at the finish, or follow the road that leads there. On a road the drive ends where the truck leaves its lane, as an attempt does under the rules of Challenges: through the woods to the finish is not cleared. The driver only sends commands. setUp(world) may add to the world before it starts. */
export function driveStart(terrain, zone, cfg = VEHICLE, setUp = null) {
  const r = { ...RUN_DEFAULTS, ...zone.run }, world = new World(terrain), v = world.add(cfg, zone), run = world.runs[0], g = zone.goal, drive = driverFor(world, zone), road = laneOf(world, zone), at = new Float64Array(2), t0 = performance.now();
  if (setUp) setUp(world);
  world.send({ type: 'transfer', value: r.mode });
  world.send({ type: 'lock', axle: 'front', value: r.locks }); world.send({ type: 'lock', axle: 'rear', value: r.locks });
  world.send({ type: 'air', value: r.aired });
  let outcome = null;
  const n = Math.round(secondsFor(world, zone, r) / DT);
  for (let i = 0; i < n && !outcome; i++) {
    if (i % 16 === 0) world.send({ ...drive(v, r, i * DT), dt: 0.016 });
    world.tick();
    for (const e of world.events) if (e.type === 'run') outcome = e.outcome; else if (e.type === 'edge') outcome = 'left the pad';
    world.events.length = 0;
    if (road && !outcome) { where(road, v.chassis.px, v.chassis.pz, at[0], at); if (at[1] > road.side) outcome = 'left the trail'; }
  }
  const c = v.chassis, finite = [c.px, c.py, c.pz, c.qw].every(Number.isFinite);
  return { cleared: outcome === 'cleared', finite, time: run.time, roll: run.roll * DEG, pitch: run.pitch * DEG, left: Math.hypot(g[0] - c.px, g[1] - c.pz), over: v.upsideDown, strayed: outcome === 'left the trail' ? Math.max(0, at[0]) : null, hash: digest(v), ms: performance.now() - t0, setup: `${TRANSFER[v.drive.transfer]}${v.drive.lockF && v.drive.lockR ? ' locked' : v.drive.lockR ? ' rear locked' : v.drive.lockF ? ' front locked' : ''}${v.aired ? ' aired down' : ''}` };
}

/** Every start with a finish, in every lab asked for (all of them when `ids` is empty), driven by the vehicle `cfg`. */
export async function benchAll(root = ROOT, ids = [], cfg = VEHICLE, setUp = null) {
  const { labs } = await rebuildIndex(root), rows = [];
  for (const entry of labs) {
    if (ids.length && !ids.includes(entry.id)) continue;
    const def = await readLab(root, entry.id), { terrain } = await buildLab(def);
    for (const zone of terrain.zones) if (zone.goal) rows.push({ lab: def, zone, car: cfg.id, ...driveStart(terrain, zone, cfg, setUp) });
  }
  return rows;
}

export const line = (r) => `${r.lab.name.padEnd(18)} ${r.zone.name.padEnd(22)} ${r.setup.padEnd(22)} ${r.cleared ? `cleared in ${r.time.toFixed(1).padStart(5)} s` : r.over ? 'went over           ' : r.strayed !== null ? `left it at ${r.strayed.toFixed(0).padStart(5)} m  ` : `stopped ${r.left.toFixed(1).padStart(5)} m short`}  roll ${r.roll.toFixed(0).padStart(2)}°  pitch ${r.pitch.toFixed(0).padStart(2)}°`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), value = (name) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1] || ''; }, car = value('--car') ?? 'stock', kit = value('--kit') ?? '', record = args.includes('--expect');
  const ids = args.filter((a) => !a.startsWith('--'));
  let cfg, parts;
  try { if (!car) throw new Error('Name the vehicle after --car, for example: --car swb'); if (kit && record) throw new Error('What the labs expect is kept for vehicles as they come. Leave out --kit, or leave out --expect.'); const v = await loadVehicle(ROOT, car, kitNamed(kit)); cfg = v.cfg; parts = [kitText(v.pick), ...v.fitted]; } catch (e) { console.log(e.message); process.exit(1); }
  const rows = await benchAll(ROOT, ids, cfg);
  if (!rows.length) console.log('No lab has a start with a finish yet. In the lab editor, add a start and set its finish, then save the lab.');
  if (car !== 'stock') console.log(`${cfg.name} (vehicles/${car}.js)`);
  if (parts[0]) console.log(`Upgrades: ${parts.join('; ')}`);
  for (const r of rows) console.log(line(r));
  // --expect: write what this vehicle did just now into the labs, as what the tests expect of it from now on.
  if (record) {
    let files = 0;
    for (const id of new Set(rows.map((r) => r.lab.id))) {
      const def = await readLab(ROOT, id);
      for (const s of def.starts) {
        const row = rows.find((r) => r.lab.id === id && r.zone.name === s.name);
        if (row) s.expect = { ...(typeof s.expect === 'boolean' ? { stock: s.expect } : s.expect), [car]: row.cleared };
      }
      await writeLab(ROOT, def); files++;
    }
    console.log(`Wrote what ${cfg.name} did into ${files} lab file${files === 1 ? '' : 's'}, as what is expected of it.`);
  }
}
