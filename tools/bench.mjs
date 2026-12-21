// Drives the truck from every start of every lab track to its finish, with no graphics, and prints what
// happened. The tests use the same driver to check each start against the outcome its lab expects.
// Run: node tools/bench.mjs [lab id ...]
import { pathToFileURL } from 'node:url';
import { World } from '../src/world.js';
import { VEHICLE, ENV } from '../src/physics/config.js';
import { TRANSFER } from '../src/physics/drivetrain.js';
import { buildLab } from '../src/lab.js';
import { ROOT, readLab, rebuildIndex } from './labs.mjs';
import { digest } from './digest.mjs';

const DT = ENV.substep, DEG = 180 / Math.PI;
export const RUN_DEFAULTS = { mode: '4L', locks: true, aired: false, throttle: 0.5, cap: 8, seconds: 30 };

/** Drive from `zone` to its goal: hold the throttle up to a speed cap and steer at the finish. The driver only sends commands. */
export function driveStart(terrain, zone) {
  const r = { ...RUN_DEFAULTS, ...zone.run }, world = new World(terrain), v = world.add(VEHICLE, zone), run = world.runs[0], g = zone.goal, t0 = performance.now();
  world.send({ type: 'transfer', value: r.mode });
  world.send({ type: 'lock', axle: 'front', value: r.locks }); world.send({ type: 'lock', axle: 'rear', value: r.locks });
  world.send({ type: 'air', value: r.aired });
  let outcome = null, steer = 0;
  const n = Math.round(r.seconds / DT);
  for (let i = 0; i < n && !outcome; i++) {
    if (i % 16 === 0) {
      const c = v.chassis, err = Math.atan2(g[0] - c.px, g[1] - c.pz) - v.heading;
      steer = Math.max(-1, Math.min(1, 2.5 * Math.atan2(Math.sin(err), Math.cos(err))));
      world.send({ type: 'drive', fwd: i * DT < 1 || v.kmh > r.cap ? 0 : r.throttle, back: 0, steer, hand: 0, dt: 0.016 });
    }
    world.tick();
    for (const e of world.events) if (e.type === 'run') outcome = e.outcome; else if (e.type === 'edge') outcome = 'left the pad';
    world.events.length = 0;
  }
  const c = v.chassis, finite = [c.px, c.py, c.pz, c.qw].every(Number.isFinite);
  return { cleared: outcome === 'cleared', finite, time: run.time, roll: run.roll * DEG, pitch: run.pitch * DEG, left: Math.hypot(g[0] - c.px, g[1] - c.pz), over: v.upsideDown, hash: digest(v), ms: performance.now() - t0, setup: `${TRANSFER[v.drive.transfer]}${v.drive.lockF && v.drive.lockR ? ' locked' : v.drive.lockR ? ' rear locked' : v.drive.lockF ? ' front locked' : ''}${v.aired ? ' aired down' : ''}` };
}

/** Every start with a finish, in every lab asked for (all of them when `ids` is empty). */
export async function benchAll(root = ROOT, ids = []) {
  const { labs } = await rebuildIndex(root), rows = [];
  for (const entry of labs) {
    if (ids.length && !ids.includes(entry.id)) continue;
    const def = await readLab(root, entry.id), { terrain } = await buildLab(def);
    for (const zone of terrain.zones) if (zone.goal) rows.push({ lab: def, zone, ...driveStart(terrain, zone) });
  }
  return rows;
}

export const line = (r) => `${r.lab.name.padEnd(18)} ${r.zone.name.padEnd(22)} ${r.setup.padEnd(22)} ${r.cleared ? `cleared in ${r.time.toFixed(1).padStart(5)} s` : r.over ? 'went over           ' : `stopped ${r.left.toFixed(1).padStart(5)} m short`}  roll ${r.roll.toFixed(0).padStart(2)}°  pitch ${r.pitch.toFixed(0).padStart(2)}°`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = await benchAll(ROOT, process.argv.slice(2));
  if (!rows.length) console.log('No lab has a start with a finish yet. In the lab editor, add a start and set its finish, then save the lab.');
  for (const r of rows) console.log(line(r));
}
