// Finds the result to beat for gold on every timed lane: the best the bench driver manages with the stock truck,
// over its own careful drive and seven steady speeds. Writes mods/challenges/gold.js.
// Run: node mods/challenges/measure.mjs [lab id ...] [--all]      (or: make gold)
//      Labs whose ground and lanes are as they were are skipped; --all measures them too.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { World } from '../../src/world.js';
import { buildLab } from '../../src/lab.js';
import { groundHash } from '../../src/together.js';
import { ENV } from '../../src/physics/config.js';
import { ROOT, readLab, rebuildIndex } from '../../tools/labs.mjs';
import { Rules } from './rules.js';
import { PACES, paceOf, steerAt } from './pace.js';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'gold.js'), DT = ENV.substep;

/** Drive one start at one pace. Returns the attempt as the rules saw it: { cleared, how, time, eggs, total, along }. */
export function attempt(terrain, zone, pace) {
  const world = new World(terrain), v = world.add(undefined, zone), rules = world.use('challenges', new Rules(world)), how = paceOf(zone, pace);
  world.send({ type: 'transfer', value: how.mode });
  for (const axle of ['front', 'rear']) world.send({ type: 'lock', axle, value: how.locks });
  world.send({ type: 'air', value: how.aired });
  for (let i = 0, n = how.seconds / DT; i < n; i++) {
    if (i % 16 === 0) world.send({ ...steerAt(v, zone, how, i * DT), dt: 0.016 });
    world.tick(); world.events.length = 0;
    const end = rules.news.find((e) => e.type === 'end');
    if (end) return end;
  }
  rules.close(0);
  return rules.news.find((e) => e.type === 'end') || { cleared: false, how: 'stuck', along: 0 };
}

/** The lanes of a lab: { '20 cm step': { best, pace } }. best: null when no pace clears it. */
export async function measureLab(id) {
  const { terrain } = await buildLab(await readLab(ROOT, id)), lanes = {};
  for (const zone of terrain.zones) {
    if (!zone.goal) continue;
    let best = null, pace = 'own';
    for (const p of PACES) { const a = attempt(terrain, zone, p); if (a.cleared && (best === null || a.total < best)) { best = a.total; pace = p; } }
    lanes[zone.name] = { best: best === null ? null : Math.round(best * 10) / 10, pace };
  }
  return { ground: await markOf(id, terrain), lanes };
}

/** A fingerprint of the ground and the lanes on it: when it changes, the results are out of date. */
async function markOf(id, terrain = null) {
  const t = terrain || (await buildLab(await readLab(ROOT, id))).terrain;
  return groundHash(t);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args[0] === '--one') { console.log(JSON.stringify(await measureLab(args[1]))); process.exit(0); }   // the work of one lab, in a process of its own
  const all = args.includes('--all'), picked = args.filter((a) => !a.startsWith('--')), had = await import(pathToFileURL(FILE).href).then((m) => m.default, () => ({}));
  const { labs } = await rebuildIndex(ROOT), out = {}, todo = [];
  for (const id of picked) if (!labs.some((l) => l.id === id)) { console.log(`There is no lab called "${id}". The labs are: ${labs.map((l) => l.id).join(', ')}.`); process.exit(1); }
  for (const { id } of labs) {
    const def = await readLab(ROOT, id), names = def.starts.filter((s) => s.goal).map((s) => s.name), was = had[id];
    if (!names.length) continue;
    const same = was && was.ground === await markOf(id) && names.join('|') === Object.keys(was.lanes).join('|');
    if ((picked.length && !picked.includes(id)) || (same && !all)) { if (was) out[id] = was; } else todo.push(id);
  }
  let failed = 0;
  const work = async () => {
    for (let id; (id = todo.shift());) {
      const text = await new Promise((done) => { let s = ''; const p = spawn(process.execPath, [fileURLToPath(import.meta.url), '--one', id], { stdio: ['ignore', 'pipe', 'inherit'] }); p.stdout.on('data', (d) => { s += d; }); p.on('exit', (code) => done(code ? '' : s)); });
      if (!text) { failed++; console.log(`The lab "${id}" could not be measured, see above. Its old results are kept.`); if (had[id]) out[id] = had[id]; continue; }
      out[id] = JSON.parse(text);
      for (const [name, l] of Object.entries(out[id].lanes)) console.log(`${id.padEnd(12)} ${name.padEnd(22)} ${l.best === null ? 'not cleared at any pace' : `${l.best.toFixed(1).padStart(5)} s, ${l.pace === 'own' ? 'driven as the lab says' : l.pace === 250 ? 'flat out' : `at ${l.pace} km/h`}`}`);
    }
  };
  const count = todo.length;
  await Promise.all(Array.from({ length: Math.max(1, os.availableParallelism() - 1) }, work));
  const sorted = Object.fromEntries(labs.filter((l) => out[l.id]).map((l) => [l.id, out[l.id]]));
  await fs.writeFile(FILE, `// The results to beat for gold, and the pace that gave them. Written by "make gold": do not edit by hand.\nexport default ${JSON.stringify(sorted, null, 1)};\n`);
  console.log(count ? `Measured ${count - failed} lab${count - failed === 1 ? '' : 's'}. mods/challenges/gold.js holds ${Object.keys(sorted).length}.` : 'Every lab was measured already, and none has changed since. To measure them again: node mods/challenges/measure.mjs --all');
  if (failed) process.exitCode = 1;
}
