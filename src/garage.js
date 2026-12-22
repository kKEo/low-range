// The vehicles as the page sees them: the stock truck, which is built in, and the files in the project's
// vehicles/ folder. A vehicle file is a module, so it is fetched only when its vehicle is picked.

import { STOCK } from './physics/config.js';
import { checkVehicle, resolveVehicle, stockVehicle, STOCK_ID } from './vehicles.js';

const at = (p) => new URL(`../${p}`, import.meta.url).href;
const raw = async (id) => (await import(`${at(`vehicles/${id}.js`)}?t=${Date.now()}`)).default;
const model = async (id) => { const r = await fetch(at(`models/${id}.glb`)); if (!r.ok) throw new Error(`models/${id}.glb: ${r.status}`); return r.arrayBuffer(); };

/** Every vehicle there is to pick, the stock truck first: [{ id, name, tip }]. */
export async function listVehicles() {
  let files = [];
  try { const list = (await import(`${at('vehicles/index.js')}?t=${Date.now()}`)).default; if (Array.isArray(list)) files = list; } catch { /* no vehicles folder: the stock truck is all there is */ }
  return [{ id: STOCK_ID, name: STOCK.name, tip: STOCK.tip }, ...files.filter((v) => v && typeof v.id === 'string' && v.id !== STOCK_ID)];
}

/** One vehicle, built, with the upgrades of `kit` fitted (a pick or its text, see upgrades.js): { def, spec, cfg, pick, fitted }. Throws an Error that says what to do. */
export async function loadVehicle(id, kit = '') {
  if (!id || id === STOCK_ID) return stockVehicle(kit);
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) throw new Error(`"${id}" is not the name of a vehicle. Pick one from the vehicle list on the start card.`);
  let content;
  try { content = await raw(id); } catch (e) { console.warn(e); throw new Error(`The vehicle file vehicles/${id}.js could not be loaded. Check that the file is there and that its commas, quotes and braces are in order, then run "make vehicles".`); }
  return resolveVehicle(checkVehicle(content), raw, undefined, [], model, kit);
}
