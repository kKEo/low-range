// Looks over the models in models/: what each holds, and whether it is within the budget.
// Run: node tools/models.mjs     (or: make models)
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readGlb, modelInfo, modelPoints, modelFaults, RIG, BUDGET } from '../src/model.js';
import { ROOT } from './labs.mjs';

const dir = (root) => path.join(root, 'models');

/** The bytes of models/<id>.glb. Rejects when there is no such file. */
export async function readModel(root, id) {
  const b = await fs.readFile(path.join(dir(root), `${id}.glb`));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}

/** Every model in the folder: { id, bytes, info, points, rig, faults }, or { id, why } for one that cannot be read. */
export async function listModels(root) {
  const out = [];
  for (const name of (await fs.readdir(dir(root)).catch(() => [])).sort()) {
    if (!name.endsWith('.glb')) continue;
    const id = name.slice(0, -4);
    try {
      const buf = await readModel(root, id), info = modelInfo(readGlb(buf).json);
      out.push({ id, bytes: buf.byteLength, info, points: modelPoints(info), rig: [RIG.body, ...RIG.axles, ...RIG.wheels].every((n) => n in info.at), faults: modelFaults(info, buf.byteLength) });
    } catch (e) { out.push({ id, why: e.message }); }
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const models = await listModels(ROOT);
  if (!models.length) console.log('There are no models in models/ yet. "make built-in-models" writes the stock truck and the post.');
  for (const m of models) {
    if (m.why) { console.log(`models/${m.id}.glb  cannot be read: ${m.why}`); process.exitCode = 1; continue; }
    const p = m.points, pts = p.hull ? `contact points: ${p.hull.length} hull, ${p.perimeter ? p.perimeter.length : 0} perimeter, ${p.floats ? p.floats.length : 0} float` : 'no contact points of its own';
    console.log(`models/${m.id}.glb  ${(m.bytes / 1024).toFixed(0)} KB, ${m.info.triangles} triangles, ${m.info.materials.length} materials, ${m.info.images} pictures; ${m.rig ? 'rigged as a vehicle' : 'not a vehicle (no body, axle and wheel parts)'}; ${pts}`);
    for (const f of m.faults) { console.log(`  over the budget (${(BUDGET.bytes / 1024 / 1024).toFixed(0)} MB, ${BUDGET.triangles} triangles): ${f}`); process.exitCode = 1; }
  }
}
