// Game mods: additions to the game that a driver switches on, one folder each in mods/. Nothing of a mod is
// loaded until it is switched on. This file holds what a mod's description must look like; the page's side is
// in modHost.js, the server's in tools/modRooms.mjs, and what a mod may do to a run is in world.js (World.use).
// Nothing here draws or opens a file, so the page, the tools and the tests all use it.
//
// mods/<id>/mod.js describes the mod:
//
//   export default {
//     format: 'low-range-mod', version: 1,
//     id: 'horn', name: 'Horn', tip: 'V sounds the horn.',
//     parts: ['page', 'server'],     // which of the files below it has
//     needs: 'server',               // leave this out when the mod is of use without the dev server
//   };
//
//   rules.js    runs with the simulation: export default (world) => ({ step(dt), command(cmd), event(e) })
//   page.js     panels, keys and drawing: export default (game) => ({ frame(dt, now), event(e), ... })
//   server.js   messages between drivers: export default (room) => ({ join(driver), message(driver, m), ... })
//   robot.js    what the robot driver of tools/robot.mjs does with it
//
// Every part and every function in it may be left out. README.md, "Game mods", describes them all.

export const FORMAT = 'low-range-mod';
export const VERSION = 1;
export const PARTS = ['rules', 'page', 'server', 'robot'];
export const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

const clean = (s, max) => (typeof s === 'string' ? s.replace(/\p{Cc}+/gu, ' ').trim().slice(0, max) : '');
const fail = (text) => { throw new Error(text); };

/** Check a mod's description. `folder`: the folder it is in. Returns a clean copy; throws an Error that says what to do. */
export function checkMod(raw, folder) {
  if (!raw || typeof raw !== 'object' || raw.format !== FORMAT) fail(`mods/${folder}/mod.js does not describe a mod. Give it a default export with format: '${FORMAT}'; mods/horn/mod.js is an example.`);
  if (raw.version !== VERSION) fail(`The mod in mods/${folder} is written for version ${raw.version} of the mods system, and this simulator has version ${VERSION}. Update whichever is older.`);
  if (typeof raw.id !== 'string' || !ID.test(raw.id)) fail(`mods/${folder}/mod.js has no usable id. Give it an id of lower-case letters, digits and hyphens, 40 characters at most.`);
  if (raw.id !== folder) fail(`mods/${folder}/mod.js says its id is "${raw.id}". Rename the folder to mods/${raw.id}, or change the id to "${folder}".`);
  if (!Array.isArray(raw.parts) || !raw.parts.length || raw.parts.some((p) => !PARTS.includes(p))) fail(`mods/${folder}/mod.js needs a list "parts" with the files the mod has: ${PARTS.join(', ')}.`);
  if (raw.needs !== undefined && raw.needs !== 'server') fail(`mods/${folder}/mod.js: "needs" can only be 'server'. Leave it out for a mod that is of use without the dev server.`);
  const def = { id: raw.id, name: clean(raw.name, 40) || raw.id, tip: clean(raw.tip, 200), parts: PARTS.filter((p) => raw.parts.includes(p)) };
  if (raw.needs) def.needs = raw.needs;
  return def;
}

/** The mods named in a text such as "challenges,horn" (from the address or the command line), each once. */
export const parseMods = (text) => [...new Set(String(text || '').split(',').map((s) => s.trim()).filter((s) => ID.test(s)))].slice(0, 16);
export const modsText = (ids) => ids.join(',');
