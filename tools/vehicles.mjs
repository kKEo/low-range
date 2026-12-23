// Reads the vehicles in vehicles/ and keeps their list, vehicles/index.js, in step with the folder.
// Run: node tools/vehicles.mjs index     (after adding, renaming or deleting a vehicle file)
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkVehicle, resolveVehicle, stockVehicle, STOCK_ID } from '../src/vehicles.js';
import { ROOT } from './labs.mjs';
import { readModel } from './models.mjs';

export { ROOT };
const dir = (root) => path.join(root, 'vehicles');
let stamp = 0;

/** The raw content of vehicles/<id>.js. A vehicle file is a module, so it may carry comments. */
async function raw(root, id) {
  const file = path.join(dir(root), `${id}.js`);
  await fs.access(file);
  return (await import(`${pathToFileURL(file).href}?t=${Date.now()}-${stamp++}`)).default;
}

/** One vehicle, built, with the upgrades of `kit` fitted: { def, spec, cfg, pick, fitted }. "stock" is the truck built in. Throws an Error that says what to do. */
export async function loadVehicle(root, id, kit = '') {
  if (id === STOCK_ID) return stockVehicle(kit);
  let content;
  try { content = await raw(root, id); } catch (e) { throw new Error(e && e.code === 'ENOENT' ? `There is no vehicle called "${id}". The vehicles are the files in vehicles/, and "${STOCK_ID}".` : `The vehicle file vehicles/${id}.js could not be read as a module: ${e.message}. Check its commas, quotes and braces against vehicles/swb.js.`); }
  const def = checkVehicle(content);
  if (def.id !== id) throw new Error(`Its "id" is "${def.id}", so the file must be called ${def.id}.js.`);
  return resolveVehicle(def, (base) => raw(root, base), undefined, [], (model) => readModel(root, model), kit);
}

async function put(file, text) {   // never leave half a file behind, and leave a file that is already right untouched
  if (await fs.readFile(file, 'utf8').catch(() => null) === text) return;
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, text);
  await fs.rename(tmp, file);
}

/** Rebuild vehicles/index.js from the files in the folder. Returns { vehicles, skipped }; with write false it only looks. */
export async function rebuildIndex(root, write = true) {
  await fs.mkdir(dir(root), { recursive: true });
  const vehicles = [], skipped = [];
  for (const name of (await fs.readdir(dir(root))).sort()) {
    if (!name.endsWith('.js') || name === 'index.js') continue;
    try {
      const { def, cfg } = await loadVehicle(root, name.slice(0, -3));
      const e = { id: def.id, name: def.name, tip: def.tip, base: def.base, ...(def.model ? { model: def.model } : {}), wheelbase: Math.round(cfg.wheelbase * 100) / 100, mass: Math.round(cfg.chassis.mass + cfg.axles[0].mass + cfg.axles[1].mass) };
      if (def.order !== undefined) e.order = def.order;
      vehicles.push(e);
    } catch (err) { skipped.push({ file: `vehicles/${name}`, why: err.message }); }
  }
  vehicles.sort((a, b) => (a.order ?? 1000) - (b.order ?? 1000) || a.name.localeCompare(b.name));
  const text = `// The vehicles in this folder. Rebuilt by the dev server and by "make vehicles": do not edit by hand.\nexport default ${JSON.stringify(vehicles, null, 2)};\n`;
  if (write) await put(path.join(dir(root), 'index.js'), text);
  return { vehicles, skipped, text };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] !== 'index') { console.log('Usage: node tools/vehicles.mjs index    rebuild vehicles/index.js from the vehicle files in vehicles/'); process.exit(process.argv[2] ? 1 : 0); }
  const { vehicles, skipped } = await rebuildIndex(ROOT);
  console.log(`vehicles/index.js lists ${vehicles.length} vehicle${vehicles.length === 1 ? '' : 's'} besides the stock truck: ${vehicles.map((v) => `${v.id} (${v.wheelbase} m, ${v.mass} kg)`).join(', ') || 'none'}`);
  for (const s of skipped) console.log(`Left out ${s.file}: ${s.why}`);
  if (skipped.length) process.exitCode = 1;
}
