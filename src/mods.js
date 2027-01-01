// Game mods: additions to the game that a driver switches on, one folder each in mods/. Nothing of a mod is
// loaded until it is switched on. This file holds what a mod's description must look like, the names of what a mod
// may count on (API), what its page part is handed (pageGame) and its robot part (robotBot), the keys it cannot
// have (KEYS_TAKEN), and what a button for one of its own may say (buttonText); the page's side is in modHost.js, the
// server's in tools/modRooms.mjs, and what a mod may do to a run is in world.js (World.use). Nothing here draws or
// opens a file, so the page, the tools and the tests all use it.
//
// mods/<id>/mod.js describes the mod:
//
//   export default {
//     format: 'low-range-mod', version: 1,
//     id: 'horn', name: 'Horn', tip: 'U sounds the horn.',
//     parts: ['page', 'server'],     // which of the files below it has
//     needs: 'server',               // leave this out when the mod is of use without the dev server
//     keeps: 'results',              // it keeps results of players on the game server, so whoever is signed in there is asked; leave it out otherwise
//   };
//
//   rules.js    runs with the simulation: export default (world) => ({ step(dt), command(cmd), event(e), message(m) })
//   page.js     panels, keys and drawing: export default (game) => ({ frame(dt, now), event(e), ... })
//   server.js   messages between drivers: export default (room) => ({ join(driver), message(driver, m), run(driver, run), event(driver, data), ... })
//   track.js    what the mod wants to know of a track that is published, found out once by the game server: export default ({ terrain, over }) => data
//   robot.js    what the robot driver of tools/robot.mjs does with it: export default (bot) => ({ message(m), drive(dt), event(e) })
//
// Every part and every function in it may be left out. README.md, "Game mods", describes them all.

export const FORMAT = 'low-range-mod';
// What a mod's `version` has to be. It counts two things: a change to the fields of mod.js, and every change that takes a name of API away
// or changes what it means, since a mod that was written before may then be wrong without knowing. A name that is added to API does not count.
export const VERSION = 1;
export const PARTS = ['rules', 'page', 'server', 'robot', 'track'];
export const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * What a mod may count on, name by name: what its rules find in the `world` they are given (world.js), what its page part is handed as `game`
 * (pageGame below), its server part as `room` (_open in tools/modRooms.mjs), its robot part as `bot` (robotBot below) and its track part as `track` (trackPart below), and the events its rules
 * are told (`e.type` in event(e), see world.js).
 * README.md, "Game mods", has a line on each. test/mods.test.mjs holds these lists, the code and the README together: a name that is added
 * or taken away in one of them alone fails it. Whatever else a part can reach through these is the simulator's own, and may change.
 */
export const API = {
  world: ['vehicles', 'runs', 'ground', 'lab', 'lanes', 'time', 'note'],
  game: ['world', 'vehicle', 'terrain', 'lab', 'car', 'send', 'toast', 'behind', 'drive', 'others', 'play', 'line', 'release', 'server',
    'THREE', 'layer', 'card', 'scene', 'rules', 'net', 'key', 'listen', 'lockEditor', 'fadeOthers', 'store', 'zones', 'lanes', 'driving', 'driver', 'light'],
  room: ['name', 'server', 'drivers', 'lab', 'lanes', 'send', 'tell', 'rule', 'note', 'store', 'every'],
  bot: ['world', 'truck', 'terrain', 'name', 'send'],
  track: ['terrain', 'over'],
  events: ['run', 'edge', 'broke', 'start', 'moved', 'ground'],
};

/**
 * The keys the game has for itself, by their KeyboardEvent.code: a mod's page part is refused them (game.key in modHost.js). They are the keys of `actions` and of the
 * keydown listener in main.js, the ones input.js reads for driving, and those a browser needs: the keys that are held with another one, Enter and Tab.
 * test/mods.test.mjs reads the game's keys off those files, so a key the game gets later has to be put in here too.
 */
export const KEYS_TAKEN = /^(Digit\d|Arrow.*|Shift.*|Control.*|Alt.*|Meta.*|Key[WASDLTFGMEQBKCRNPHVX]|Space|Escape|Enter|Tab)$/;

/**
 * A key a mod gives a label (game.key(code, fn, { label }) in modHost.js) is a button as well while the driver uses touch. BUTTONS: how many there are at most, for all
 * mods together, since they stand in one row between the truck's switches and the pedals. LABEL: how many characters of a label a button shows; what is over is cut off.
 */
export const BUTTONS = 4, LABEL = 12;
/** What the button for a label says, as plain text; '' for a label that is no text or an empty one: the key then has no button. */
export const buttonText = (label) => [...clean(label, 99)].slice(0, LABEL).join('');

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
  if (raw.keeps !== undefined && raw.keeps !== 'results') fail(`mods/${folder}/mod.js: "keeps" can only be 'results'. Leave it out for a mod that keeps nothing of players on the game server.`);
  const def = { id: raw.id, name: clean(raw.name, 40) || raw.id, tip: clean(raw.tip, 200), parts: PARTS.filter((p) => raw.parts.includes(p)) };
  if (raw.needs) def.needs = raw.needs;
  if (raw.keeps) def.keeps = raw.keeps;
  return def;
}

/** The mods named in a text such as "challenges,horn" (from the address or the command line), each once. */
export const parseMods = (text) => [...new Set(String(text || '').split(',').map((s) => s.trim()).filter((s) => ID.test(s)))].slice(0, 16);
export const modsText = (ids) => ids.join(',');

/**
 * What a mod's page part is handed as `game`: put together here and nowhere else, name by name, so that these names are all
 * a page part can read. `page` is what the page has for every mod (mods.start in main.js), `own` what is this mod's alone
 * (Mods.start in modHost.js). It is in this file because nothing here needs a page, so a test can ask what a page part gets;
 * modHost.js cannot be loaded without one.
 * `server` says where the page is: 'game' in an online game on the game server, 'dev' on the dev server, null otherwise. `line` and `release` are the
 * page's own, which modHost.js uses; a page part has always been handed them too, and sends with net.send.
 * The starts, the timed lanes, whether and who is driving, and whether the graphics are light are asked of the page each time they are read. The
 * editor makes a new list of starts when one is added, given a finish or removed, and changes the ground the lanes are on, and a page part that was
 * handed the lists themselves would keep the old ones.
 */
export function pageGame(page, own) {
  return {
    world: page.world, vehicle: page.vehicle, terrain: page.terrain, lab: page.lab, car: page.car,
    send: page.send, toast: page.toast, behind: page.behind, drive: page.drive, others: page.others, play: page.play, line: page.line, release: page.release, server: page.server,
    THREE: own.THREE, layer: own.layer, card: own.card, scene: own.scene, rules: own.rules, net: own.net,
    key: own.key, listen: own.listen, lockEditor: own.lockEditor, fadeOthers: own.fadeOthers, store: own.store,
    get zones() { return page.terrain.zones; },
    get lanes() { return page.world.lanes; },
    get driving() { return page.driving; },
    get driver() { return page.driver; },
    get light() { return page.light; },
  };
}

/**
 * What a mod's robot part is handed as `bot`: put together here, name by name, as pageGame does it for a page part, so that these names are all a robot part
 * can read. `robot` is what the robot driver has (tools/robot.mjs), which is a script that joins a server when it is loaded: a test can ask here what a robot part gets.
 */
export function robotBot(robot) {
  return { world: robot.world, truck: robot.truck, terrain: robot.terrain, name: robot.name, send: robot.send };
}

/**
 * What a mod's track part is handed as `track`, as the two above do it for theirs: the ground of a track that was published, and over(), which says when the time for it is up.
 * What the part returns is kept with the track, and is in its `lab.mods[<the mod's id>]` from then on (server/measure.mjs).
 */
export function trackPart(terrain, over) { return { terrain, over }; }
