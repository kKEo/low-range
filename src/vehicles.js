// Vehicle files: a vehicle as a small module in the project's vehicles/ folder.
//
// A vehicle file names a vehicle to start from ("base": the stock truck, or another file) and lists what
// differs ("overrides", in the shape of the spec in physics/config.js). Everything that follows from those
// values is worked out when the vehicle is built: the spring preload for its weight, its ride height, where
// the body's contact points sit over its axles. So a file holds a dozen numbers, not a copy of the truck.
// Nothing here draws or touches browser storage, so the tools and the tests run it under Node.

import { STOCK, VEHICLE, ENV } from './physics/config.js';
import { buildVehicle, mergeSpec, overrideFaults, configFaults } from './physics/build.js';
import { applyUpgrades, cleanPick, parseKit, kitText } from './upgrades.js';
import { readGlb, modelInfo, modelPoints, modelFaults, rigFaults } from './model.js';

export const FORMAT = 'low-range-vehicle';
export const STOCK_ID = STOCK.id;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const NOT_VEHICLE = 'This is not a Low Range vehicle file. A vehicle file starts with "format": "low-range-vehicle"; copy vehicles/swb.js to make a new one.';
const OWN = ['id', 'name', 'tip', 'paint', 'roof', 'model'];   // said at the top of the file, not under "overrides"
const clean = (s, max) => (typeof s === 'string' ? s.replace(/[\u{0}-\u{1f}\u{7f}]+/gu, ' ').trim().slice(0, max) : '');
const fail = (text) => { throw new Error(text); };

/** A colour as a file gives it, "#rrggbb" or a number, to a number. Returns null when it is neither. */
function colour(v) {
  if (Number.isInteger(v) && v >= 0 && v <= 0xffffff) return v;
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? parseInt(v.trim().slice(1), 16) : null;
}
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

/** Check a vehicle as read from a file. Returns a clean copy; throws an Error that says what to do. */
export function checkVehicle(raw) {
  if (!raw || typeof raw !== 'object' || raw.format !== FORMAT) fail(NOT_VEHICLE);
  if (raw.version !== 1) fail('This vehicle file was written for a newer version of the simulator. Update the simulator to use it.');
  const id = String(raw.id ?? '');
  if (!ID.test(id)) fail('The vehicle file has no usable id. Give it an "id" of lower-case letters, digits and hyphens, 40 characters at most.');
  if (id === STOCK_ID) fail(`"${STOCK_ID}" is the truck built into the simulator. Give the vehicle in this file another "id".`);
  const name = clean(raw.name, 40) || id, base = raw.base === undefined ? STOCK_ID : String(raw.base);
  if (!ID.test(base) || base === id) fail(`The vehicle "${name}" needs a "base" to start from: "${STOCK_ID}", or the id of another vehicle file.`);
  const def = { format: FORMAT, version: 1, id, name, tip: clean(raw.tip, 200), base };
  if (Number.isFinite(raw.order)) def.order = raw.order;
  for (const k of ['paint', 'roof']) {
    if (raw[k] === undefined) continue;
    const c = colour(raw[k]);
    if (c === null) fail(`The vehicle "${name}" has a "${k}" that is not a colour. Write it as "#rrggbb", for example "#3f6b4a".`);
    def[k] = hex(c);
  }
  // "model": the id of a file in models/ to draw the vehicle from, and to take its contact points from (see model.js).
  if (raw.model !== undefined) {
    if (typeof raw.model !== 'string' || !ID.test(raw.model)) fail(`The vehicle "${name}" has a "model" that is not the name of a model. Give the id of a file in models/, without ".glb": for example "truck".`);
    def.model = raw.model;
  }
  const over = raw.overrides === undefined ? {} : raw.overrides;
  if (!over || typeof over !== 'object' || Array.isArray(over)) fail(`The "overrides" of the vehicle "${name}" must be a group of values in braces, in the shape of the spec in src/physics/config.js.`);
  const misplaced = OWN.find((k) => k in over);
  if (misplaced) fail(`The vehicle "${name}" has "${misplaced}" under "overrides". Move it to the top of the file, next to "id".`);
  let copy;
  try { copy = JSON.parse(JSON.stringify(over)); } catch { fail(`The "overrides" of the vehicle "${name}" hold something that is not plain data. Use numbers, text, true or false, lists and groups only.`); }
  return Object.assign(def, { overrides: copy });
}

const pickOf = (kit) => (typeof kit === 'string' ? parseKit(kit) : cleanPick(kit));

/** Fit upgrades to a spec. Throws an Error that says what to pick instead when they do not fit. */
function upgraded(spec, pick) {
  const u = applyUpgrades(spec, pick);
  if (u.faults.length) fail(`These upgrades do not fit "${spec.name}". ${u.faults[0]}.`);
  return u;
}

/**
 * The stock truck, in the shape resolveVehicle returns, with the upgrades of `kit` fitted: a pick or its text
 * (see upgrades.js). Without any it is the truck the baseline knows, hand-set values and all.
 */
export function stockVehicle(kit = '') {
  const pick = pickOf(kit);
  if (!kitText(pick)) return { def: null, spec: STOCK, cfg: VEHICLE, pick, fitted: [] };
  const { spec, fitted } = upgraded(STOCK, pick), cfg = buildVehicle(spec, ENV), faults = configFaults(cfg);
  if (faults.length) fail(`The stock truck cannot be built with these upgrades. ${faults[0]}.`);
  return { def: null, spec, cfg, pick, fitted };
}

/**
 * Build a vehicle from its checked file. `read(id)` gives the raw content of another vehicle file, for a
 * vehicle that starts from one. `readModel(id)` gives the bytes of models/<id>.glb, for a vehicle that names
 * a model. `kit`: the upgrades to fit, a pick or its text (see upgrades.js). Returns { def, spec, cfg, pick, fitted }:
 * cfg is what World.add takes, `fitted` names the parts the upgrades brought along.
 * Throws an Error that names the value at fault and says what to do.
 */
export async function resolveVehicle(def, read, env = ENV, chain = [], readModel = null, kit = '') {
  const where = `The vehicle "${def.name}" (vehicles/${def.id}.js)`;
  let base = STOCK;
  if (def.base !== STOCK_ID) {
    if (chain.includes(def.base) || chain.length > 4) fail(`${where} starts from "${def.base}", which starts from it in turn. Let one of them start from "${STOCK_ID}".`);
    let raw;
    try { raw = await read(def.base); } catch { fail(`${where} starts from "${def.base}", but there is no vehicles/${def.base}.js. Use "base": "${STOCK_ID}", or the id of a vehicle file that exists.`); }
    base = (await resolveVehicle(checkVehicle(raw), read, env, [...chain, def.id], readModel)).spec;
    delete base.model;   // a model belongs to the file that names it
  }
  const slips = overrideFaults(base, def.overrides);
  if (slips.length) fail(`${where} cannot be built. ${slips[0]}.${slips.length > 1 ? ` (${slips.length - 1} more of the kind.)` : ''}`);
  const spec = mergeSpec(base, def.overrides);
  Object.assign(spec, { id: def.id, name: def.name, tip: def.tip });
  for (const k of ['paint', 'roof']) if (def[k]) spec[k] = colour(def[k]);
  if (def.model) {
    // The model must fit the vehicle as it comes, and its contact points take the place of the spec's. Upgrades
    // go on afterwards: a lift or wheel spacers move the model's parts with the physics bodies.
    const file = `models/${def.model}.glb`;
    let bytes, info;
    try { if (!readModel) throw new Error('no reader'); bytes = await readModel(def.model); } catch { fail(`${where} names the model "${def.model}", but ${file} could not be read. Check that the file is there, or take "model" out of the vehicle file.`); }
    try { info = modelInfo(readGlb(bytes).json); } catch (e) { fail(`${where} cannot use ${file}. ${e.message}`); }
    const wrong = [...modelFaults(info, bytes.byteLength), ...rigFaults(info, spec)];
    if (wrong.length) fail(`${where} cannot use ${file}: ${wrong[0]}.`);
    for (const [k, pts] of Object.entries(modelPoints(info))) if (pts) spec.chassis[k] = pts;
    spec.model = def.model;
  }
  const pick = pickOf(kit), { spec: whole, fitted } = upgraded(spec, pick);
  const cfg = buildVehicle(whole, env), faults = configFaults(cfg);
  if (faults.length) fail(`${where} cannot be built. ${faults[0]}.`);
  return { def, spec: whole, cfg, pick, fitted };
}
