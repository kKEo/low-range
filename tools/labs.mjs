// Reads and writes the lab tracks in labs/ and keeps their list, labs/index.js, in step with the folder.
// Run: node tools/labs.mjs index     (after adding, renaming or deleting a lab file by hand)
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkLab, labToText, labFromText, trailMark } from '../src/lab.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = (root) => path.join(root, 'labs');

/** Read labs/<id>.js. Throws an Error that says what to do. */
export async function readLab(root, id) {
  return labFromText(await fs.readFile(path.join(dir(root), `${id}.js`), 'utf8'));
}

async function put(file, text) {   // never leave half a file behind, and leave a file that is already right untouched
  if (await fs.readFile(file, 'utf8').catch(() => null) === text) return;
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, text);
  await fs.rename(tmp, file);
}

/** Write a lab to labs/<id>.js. Returns the checked lab. */
export async function writeLab(root, raw) {
  const def = checkLab(raw);
  await fs.mkdir(dir(root), { recursive: true });
  await put(path.join(dir(root), `${def.id}.js`), labToText(def));
  return def;
}

/** Rebuild labs/index.js from the lab files in the folder. Returns { labs, skipped }; with write false it only looks. */
export async function rebuildIndex(root, write = true) {
  if (write) await fs.mkdir(dir(root), { recursive: true });
  const labs = [], skipped = [];
  for (const name of (await fs.readdir(dir(root))).sort()) {
    if (!name.endsWith('.js') || name === 'index.js') continue;
    try {
      const def = await readLab(root, name.slice(0, -3));
      if (`${def.id}.js` !== name) throw new Error(`Its "id" is "${def.id}", so the file must be called ${def.id}.js.`);
      const e = { id: def.id, name: def.name, tip: def.tip, size: def.size, cell: def.cell, starts: def.starts.length };
      if (def.order !== undefined) e.order = def.order;
      if (def.trail) e.trail = trailMark(def);   // a trail map: the Track sheet says so, and of what kind
      labs.push(e);
    } catch (err) { skipped.push({ file: `labs/${name}`, why: err.message }); }
  }
  labs.sort((a, b) => (a.order ?? 1000) - (b.order ?? 1000) || a.name.localeCompare(b.name));
  if (write) await put(path.join(dir(root), 'index.js'), `// The lab tracks in this folder. Rebuilt by the dev server and by "make labs": do not edit by hand.\nexport default ${JSON.stringify(labs, null, 2)};\n`);
  return { labs, skipped };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] !== 'index') { console.log('Usage: node tools/labs.mjs index    rebuild labs/index.js from the lab files in labs/'); process.exit(process.argv[2] ? 1 : 0); }
  const { labs, skipped } = await rebuildIndex(ROOT);
  console.log(`labs/index.js lists ${labs.length} lab${labs.length === 1 ? '' : 's'}: ${labs.map((l) => l.id).join(', ') || 'none'}`);
  for (const s of skipped) console.log(`Left out ${s.file}: ${s.why}`);
  if (skipped.length) process.exitCode = 1;
}
