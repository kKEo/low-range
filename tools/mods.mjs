// Reads the game mods in mods/ and keeps their list, mods/index.js, in step with the folder.
// Run: node tools/mods.mjs index          (after adding, renaming or deleting a mod by hand)
//      node tools/mods.mjs new <id>       start a new mod from a copy of the horn (or: make mod NAME=<id>)
//      node tools/mods.mjs test           run the tests the mods bring with them (mods/<id>/test.mjs)
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT } from './labs.mjs';
import { checkMod, ID } from '../src/mods.js';

const dir = (root) => path.join(root, 'mods');
/** A fresh import of a file, so that a changed one is seen while the server runs. */
export const load = (file) => fs.stat(file).then((s) => import(`${pathToFileURL(file).href}?t=${s.mtimeMs}`));

/** Read and check mods/<id>/mod.js. Throws an Error that says what to do. */
export async function readMod(root, id) {
  let content;
  try { content = (await load(path.join(dir(root), id, 'mod.js'))).default; } catch (e) {
    throw new Error(e.code === 'ENOENT' ? `mods/${id} has no mod.js. Add one, as in mods/horn, or remove the folder.` : `mods/${id}/mod.js could not be read. Check its commas, quotes and braces. (${e.message})`);
  }
  const def = checkMod(content, id);
  for (const part of def.parts) await fs.access(path.join(dir(root), id, `${part}.js`)).catch(() => { throw new Error(`mods/${id}/mod.js lists the part "${part}", but there is no mods/${id}/${part}.js. Add the file, or take "${part}" off the list.`); });
  return def;
}

/** Rebuild mods/index.js from the folders in mods/. Returns { mods, skipped }. */
export async function rebuildIndex(root, write = true) {
  const mods = [], skipped = [], found = await fs.readdir(dir(root), { withFileTypes: true }).catch(() => null);
  if (!found) return { mods, skipped };   // no mods folder: there are none, and that is fine
  for (const e of found.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    try { mods.push(await readMod(root, e.name)); } catch (err) { skipped.push({ file: `mods/${e.name}`, why: err.message }); }
  }
  mods.sort((a, b) => a.name.localeCompare(b.name));
  const file = path.join(dir(root), 'index.js'), text = `// The game mods in this folder. Rebuilt by the dev server and by "make mods": do not edit by hand.\nexport default ${JSON.stringify(mods, null, 2)};\n`;
  if (write && await fs.readFile(file, 'utf8').catch(() => null) !== text) { await fs.writeFile(`${file}.tmp`, text); await fs.rename(`${file}.tmp`, file); }
  return { mods, skipped };
}

/** Start a new mod from a copy of the horn. Returns its folder. Throws an Error that says what to do. */
export async function newMod(root, id, from = path.join(ROOT, 'mods', 'horn')) {
  if (!ID.test(id || '')) throw new Error('Give the mod a name of lower-case letters, digits and hyphens, for example: make mod NAME=photo');
  const to = path.join(dir(root), id);
  if (await fs.stat(to).catch(() => null)) throw new Error(`There is already a mod in mods/${id}. Pick another name, or remove that folder first.`);
  await fs.cp(from, to, { recursive: true });
  const name = id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
  for (const f of await fs.readdir(to)) {
    const file = path.join(to, f), text = await fs.readFile(file, 'utf8');
    await fs.writeFile(file, text.replaceAll("'horn'", `'${id}'`).replaceAll('mods/horn', `mods/${id}`).replaceAll("'Horn'", `'${name}'`));
  }
  await rebuildIndex(root);
  return to;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [what, id] = process.argv.slice(2);
  if (what === 'index') {
    const { mods, skipped } = await rebuildIndex(ROOT);
    console.log(`mods/index.js lists ${mods.length} mod${mods.length === 1 ? '' : 's'}: ${mods.map((m) => m.id).join(', ') || 'none'}`);
    for (const s of skipped) console.log(`Left out ${s.file}: ${s.why}`);
    if (skipped.length) process.exitCode = 1;
  } else if (what === 'new') {
    try { await newMod(ROOT, id); console.log(`Made mods/${id}, a copy of the horn. Change its name and tip in mods/${id}/mod.js, then open the simulator and switch it on under Game mods on the start card.`); } catch (e) { console.log(e.message); process.exitCode = 1; }
  } else if (what === 'test') {
    for (const m of (await rebuildIndex(ROOT, false)).mods) {
      const file = path.join(ROOT, 'mods', m.id, 'test.mjs');
      if (!await fs.stat(file).catch(() => null)) { console.log(`note mods/${m.id} brings no tests`); continue; }
      const code = await new Promise((done) => spawn(process.execPath, [file], { stdio: 'inherit' }).on('exit', (c) => done(c ?? 1)));
      if (code) { console.log(`FAIL mods/${m.id}: its tests failed, see above`); process.exitCode = 1; }
    }
  } else { console.log('Usage: node tools/mods.mjs index | new <id> | test'); process.exitCode = what ? 1 : 0; }
}
