// Checks the game mods: their descriptions and list, that nothing of a mod is loaded while it is off, what its
// rules may do to a run and what they cannot, that a mod that throws ends alone, what its page part is handed and
// that the page tells the mods when the ground changed, that no mod in mods/ changes how the trucks drive, and the
// server's part: who hears whom, how it is switched off, also for an error of its own that nobody caught, and that
// an error that names no mod still ends the server. And what a mod may count on: that the lists of API in
// src/mods.js, the code, the tables in README.md and the keys the game has taken say the same.
// Run: node test/mods.test.mjs
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { World } from '../src/world.js';
import { REFUSED } from '../src/commands.js';
import { buildLab, labZones } from '../src/lab.js';
import { layThing, addRoad, settle, flatten } from '../src/terrainEdit.js';
import { PROP } from '../src/props.js';
import { checkMod, parseMods, pageGame, robotBot, trackPart, API, KEYS_TAKEN } from '../src/mods.js';
import { checkJoin } from '../src/together.js';
import { ROOT, readLab, writeLab } from '../tools/labs.mjs';
import { rebuildIndex, newMod, load } from '../tools/mods.mjs';
import { createServer } from '../tools/serve.mjs';
import { ModRooms } from '../tools/modRooms.mjs';
import { benchAll } from '../tools/bench.mjs';
import { digest } from '../tools/digest.mjs';
import { lanesOf } from '../src/lanes.js';
import { serpentine } from './serpentine.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const said = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const drive = (fwd) => ({ type: 'drive', fwd, back: 0, steer: 0, hand: 0, dt: 0.016 });
const hold = (world, seconds, fwd) => { for (let i = 0, n = Math.round(seconds * 1000); i < n; i++) { if (i % 16 === 0) world.send(drive(fwd)); world.tick(); } };
const text = (file) => fs.readFile(path.join(ROOT, file), 'utf8');

// What a mod may count on is written down once, as the lists of names in API (src/mods.js). The checks marked "API" hold each list against the code, and the README against the lists.
const TODO = 'Change API in src/mods.js and the table in README.md, "Game mods", to what holds now; and count VERSION in src/mods.js up if a mod could have used a name that is gone or means something else now.';
/** How the names that are there differ from the list written down for them, in words; '' when both hold the same names, each once. */
const differs = (got, listed, list) => {
  const more = got.filter((n) => !listed.includes(n)), less = listed.filter((n) => !got.includes(n)), twice = listed.filter((n, i) => listed.indexOf(n) !== i), be = (a) => (a.length > 1 ? 'are' : 'is');
  return [more.length ? `${more.join(', ')} ${be(more)} there and not in ${list}` : '', less.length ? `${less.join(', ')} ${be(less)} in ${list} and not there` : '', twice.length ? `${twice.join(', ')} ${be(twice)} in ${list} twice` : ''].filter((t) => t).join('; ');
};
/** Something in the place of an object that notes which names are read of it, and answers each with an object that carries the name. */
const asked = () => { const names = [], given = {}; return { names, it: new Proxy({}, { get: (_, name) => { if (!names.includes(name)) names.push(name); return given[name] || (given[name] = { name }); } }) }; };
/**
 * The names at the top of an object that is written out in a file, read as text: the object that begins where `opener` ends, which ends in its "{".
 * Comments and texts are taken out first, so that a brace or a comma inside them does not count. [] when the file has no such place.
 */
const namesIn = (code, opener) => {
  const at = code.indexOf(opener), names = [];
  if (at < 0) return names;
  let depth = 0, item = '';
  for (const ch of code.slice(at + opener.length).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, '')) {
    if (depth === 0 && (ch === ',' || ch === '}')) { const m = /^\s*(?:get\s+)?([A-Za-z_$][\w$]*)\s*(?:[:(]|$)/.exec(item); if (m) names.push(m[1]); item = ''; if (ch === '}') break; continue; }
    if ('({['.includes(ch)) depth++; else if (')}]'.includes(ch)) depth--;
    item += ch;
  }
  return names;
};

// The description of a mod, and the text that names some.
{
  const raw = { format: 'low-range-mod', version: 1, id: 'x', name: ' X\t1 ', tip: 'T', parts: ['page', 'rules'] }, bad = (o, f = 'x') => said(() => checkMod({ ...raw, ...o }, f));
  const all = [bad({ format: 'y' }), bad({ version: 2 }), bad({ id: 'X!' }), bad({}, 'z'), bad({ parts: [] }), bad({ parts: ['engine'] }), bad({ needs: 'luck' }), bad({ keeps: 'all' })];
  check(checkMod(raw, 'x').name === 'X 1' && checkMod(raw, 'x').parts.join() === 'rules,page' && all.every((t) => t.length > 40), `description: a sound one passes, ${all.length} faulty ones are refused in words, such as "${all[3]}"`);
  check(parseMods('horn, challenges,horn,../x,').join() === 'horn,challenges' && parseMods(null).length === 0, 'names: a list is read once each, and what is not a name is left out');
}

// What rules may do to a run: look on, turn a command down, put another in its place. And no more than that.
const { terrain } = await buildLab(await readLab(ROOT, 'steps'));
{
  const bare = new World(terrain); bare.add(); hold(bare, 5, 0.5);
  const world = new World(terrain); world.add(); const seen = [];
  let steps = 0; world.use('watch', { step() { steps++; }, event(e) { seen.push(e.type); } });
  hold(world, 5, 0.5);
  check(steps === 5000 && digest(world.vehicles[0]) === digest(bare.vehicles[0]), 'rules: called on each of 5,000 steps, they leave the truck in the same state to the last bit');

  world.use('strict', { command: (c) => (c.type === 'transfer' && c.value === '4L' ? { refuse: 'Not in this round.' } : c.type === 'recover' ? { instead: { type: 'start', value: 1 }, say: 'Back to the start.' } : undefined) });
  world.log = [];
  const no = world.send({ type: 'transfer', value: '4L' }), why = world.said, yes = world.send({ type: 'transfer', value: '2H' }), quiet = world.said;
  const back = world.send({ type: 'recover' }), at = world.vehicles[0].chassis, z = terrain.zones[1];
  check(no === REFUSED.MOD && why === 'Not in this round.' && yes === null && quiet === '' && back === null && world.said === 'Back to the start.' && Math.hypot(at.px - z.x, at.pz - z.z) < 0.01 && world.runs[0].state === 'ready' && seen.includes('start') && world.log.map((c) => c.type).join() === 'transfer,start',
    'rules: one command is turned down with a word why, another replaced; the record of the run holds what was carried out');

  const held = new World(terrain), v = held.add(); held.use('hold', { command: (c) => (c.type === 'drive' ? { instead: { ...c, fwd: 0, back: 0, hand: 1 } } : undefined) });
  hold(held, 5, 1);
  check(Math.hypot(v.chassis.px - terrain.zones[0].x, v.chassis.pz - terrain.zones[0].z) < 0.02, 'rules: with the pedals swapped for the handbrake, a truck at full throttle stays at the start for 5 s');

  // A truck that was put somewhere for a reason that is not driving, as by the server's correction in an online game: the rules are told, and the page has nothing to show.
  const heard = []; world.use('one', { event: (e) => heard.push(e) }); world.use('two', { event: (e) => heard.push(e) });
  world.events.length = 0; world.moved(0);
  const was = digest(bare.vehicles[0]), listed = bare.events.length, alone = said(() => bare.moved(0));
  check(heard.length === 2 && heard.every((e) => JSON.stringify(e) === '{"type":"moved","car":0}') && seen.filter((t) => t === 'moved').length === 1 && world.events.length === 0 && alone === '' && bare.events.length === listed && digest(bare.vehicles[0]) === was,
    "rules: world.moved(0) tells the rules of every mod { type: 'moved', car: 0 } once and puts nothing on the list of events for the page; in a world without mods it does nothing");

  // The ground or its starts were changed under the trucks, as the editor does it: the rules are told that too, and again the page has nothing to show.
  heard.length = 0; world.events.length = 0; world.groundChanged();
  const lone = said(() => bare.groundChanged());
  check(heard.length === 2 && heard.every((e) => JSON.stringify(e) === '{"type":"ground"}') && seen.filter((t) => t === 'ground').length === 1 && world.events.length === 0 && lone === '' && bare.events.length === listed && digest(bare.vehicles[0]) === was,
    "rules: world.groundChanged() tells the rules of every mod { type: 'ground' } once and puts nothing on the list of events for the page; in a world without mods it does nothing and throws nothing");
}

// A mod that throws ends alone.
{
  const bare = new World(terrain); bare.add(); hold(bare, 3, 0.5);
  const world = new World(terrain); world.add(); let n = 0, after = 0; const told = [];
  world.use('bad', { step() { if (++n === 1000) throw new Error('broken'); } }, (e) => told.push(e.message));
  world.use('good', { step() { after++; } });
  hold(world, 3, 0.5);
  check(told.join() === 'broken' && n === 1000 && after === 3000 && world.mods.length === 1 && digest(world.vehicles[0]) === digest(bare.vehicles[0]), 'crash: rules that throw are taken off and reported once; the other mod misses no step, and the truck drives as without');
}

// What a mod's page part is handed as `game` (pageGame in src/mods.js) follows the page. The editor makes a new list of starts when one is added, given a finish
// or removed (_starts in src/editor/editor.js), and the check does the same, so it has a ground of its own: `terrain` above is shared by the rest of this file.
{
  const { terrain: pad } = await buildLab(await readLab(ROOT, 'steps'));
  let driving = false, driver = 'Ann';
  const game = pageGame({ terrain: pad, get driving() { return driving; }, get driver() { return driver; } }, {}), were = game.zones, before = `${game.driving} ${game.driver}`;
  pad.lab.starts.push({ name: 'Start 5', x: 0, z: 0, heading: 0, tip: '' }); pad.zones = labZones(pad.lab);
  driving = true; driver = 'Ben';
  check(were.length === 4 && pad.zones !== were && game.zones === pad.zones && game.zones.length === 5 && game.zones[4].name === 'Start 5' && before === 'false Ann' && `${game.driving} ${game.driver}` === 'true Ben',
    'page: what a page part is handed follows the page: after the editor made a new list of starts, game.zones is that list, with the start that was added; game.driving and game.driver give what the page has now, not what it had when the page part began');

  // The timed lanes are worked out from the ground and the starts (src/lanes.js), and the editor changes both: what is asked for is what holds now, each time, and the same list for as long as nothing changed.
  {
    const world = new World(pad), page = pageGame({ world, terrain: pad }, {}), first = page.lanes, kept = page.lanes === first && world.lanes === first;
    pad.lab.starts[4].goal = [0, 30, 3]; pad.zones = labZones(pad.lab); const added = page.lanes;
    layThing(pad, PROP.LOG, 0, 15, Math.PI / 2, 1.6, 0.3); const log = page.lanes[4].side;   // a short log on it, where there was nothing but bare pad
    addRoad(pad, Array.from({ length: 31 }, (_, i) => [12 * Math.sin(Math.PI * i / 30), i])); settle(pad); pad.lab.starts[4].follow = true; pad.zones = labZones(pad.lab); const road = page.lanes[4].path.length;
    for (let z = -1; z <= 18; z++) flatten(pad, -27 + 3, z, 1.2, 1, pad.lab.level, 1);   // the first step graded away beside the middle, without a word to anybody
    const unsaid = page.lanes[0].side; world.groundChanged(); const said = page.lanes[0].side;
    for (let z = -1; z <= 18; z++) flatten(pad, -9 + 3, z, 1.2, 1, pad.lab.level, 1);   // the second step too, and this time the ground is settled afterwards, as the editor does after a stroke
    const stroke = page.lanes[1].side; settle(pad); const settled = page.lanes[1].side;
    const ok = { 'the same list while nothing changed': kept, 'a start that was given a finish': first.length === 4 && added.length === 5 && added[4].name === 'Start 5', 'a log that was laid in a lane': added[4]?.side === 3 && log < 3, 'a road laid for a start that follows it': road > 20, 'ground that was graded, once the world was told': unsaid === 3 && said < 3, 'ground that was graded, once it is settled (rebuildFluid in src/terrain.js counts it)': stroke === 3 && settled < 3 }, not = Object.keys(ok).filter((k) => !ok[k]);
    check(!not.length, not.length ? `page: game.lanes does not give the timed lanes of now. What it misses: ${not.join('; ')}. See \`get lanes\` in src/world.js` : `page: game.lanes gives the timed lanes as they are each time it is asked: ${Object.keys(ok).join('; ')}`);
  }

  // The page itself cannot be run under Node (src/modHost.js needs a window), so its wiring is read: a page part gets what pageGame makes, and the mods are told when the driver leaves the editor.
  const host = await text('src/modHost.js'), main = await text('src/main.js');
  const handed = host.includes('pageGame(') && !host.includes('Object.create(game)'), told = main.includes('mods.ground()');
  check(handed && told, handed && told ? 'page: read as text, src/modHost.js hands each page part what pageGame makes, and src/main.js tells the mods that the ground changed when the driver leaves the editor'
    : `page: ${handed ? '' : 'Mods.start in src/modHost.js has to hand each page part pageGame(game, { ... }) of src/mods.js, and no object made with Object.create(game). '}${told ? '' : 'onDrive in src/main.js has to call mods.ground() once the truck is put down, or the mods work on with the starts and the ground of before the editor.'}`.trim());

  // The graphics change while the page runs: the driver picks others, or the page turns them down where full is too slow. Either way it is `graphics` in src/main.js that changes.
  let light = false; const lit = pageGame({ terrain: pad, get light() { return light; } }, {}), full = lit.light; light = true;
  const follows = full === false && lit.light === true, asks = /get light\(\) \{ return graphics\.light; \}/.test(main);
  check(follows && asks, follows && asks ? 'page: game.light says whether the graphics are light, and follows when they change while the mod runs'
    : `page: ${follows ? '' : 'pageGame in src/mods.js has to ask the page for `light` each time it is read, or a mod goes on drawing in full once the graphics are light. '}${asks ? '' : 'mods.start({ ... }) in src/main.js has to hand over get light() { return graphics.light; }.'}`.trim());

  // API: what a page part is handed has the names of API.game, each carrying what the page has under that name. Something that notes what is read of it stands in for what the
  // page has for every mod, and for what is the mod's own; the two objects the page really hands over are then read as text for the names pageGame asked for.
  const page = asked(), own = asked(), made = pageGame(page.it, own.it), got = Object.keys(made), other = got.filter((n) => n !== 'zones' && n !== 'lanes' && made[n]?.name !== n), d = differs(got, API.game, 'API.game');   // reading them also asks for what zones, lanes, driving and driver ask the page each time
  check(!d && !other.length, d ? `API: what pageGame in src/mods.js hands a page part is not what API.game lists: ${d}. ${TODO}` : other.length ? `API: pageGame in src/mods.js hands a page part ${other.join(', ')} with what the page has under another name. Give each name what the page has under the same one.`
    : `API: what a page part is handed as \`game\` has exactly the ${API.game.length} names of API.game in src/mods.js, each with what the page has under that name`);
  const all = namesIn(main, 'mods.start({'), mine = namesIn(host, 'pageGame(game, {'), lost = page.names.filter((n) => !all.includes(n)), lostOwn = own.names.filter((n) => !mine.includes(n));
  check(!lost.length && !lostOwn.length, lost.length || lostOwn.length ? `API: read as text, ${[lost.length ? `mods.start({ ... }) in src/main.js does not hand over ${lost.join(', ')}` : '', lostOwn.length ? `pageGame(game, { ... }) in src/modHost.js does not hand over ${lostOwn.join(', ')}` : ''].filter((t) => t).join(', and ')}, which pageGame in src/mods.js reads there, so a page part gets nothing under that name. Put the name back into that object. If mods are to do without it, take it out of pageGame instead; then: ${TODO}`
    : `API: read as text, the page hands over every name pageGame reads: ${page.names.length} in mods.start({ ... }) of src/main.js for what it has for every mod, ${own.names.length} in pageGame(game, { ... }) of src/modHost.js for what is the mod's own`);
}

// API: what a mod's track part is handed as `track`, and the ground reaches it through server/measure.mjs.
{
  const got = Object.keys(trackPart({}, () => false)), d = differs(got, API.track, 'API.track'), tool = await text('server/measure.mjs');
  check(!d && /\.default\(trackPart\(terrain, over\)\)/.test(tool), d ? `API: what trackPart in src/mods.js hands a track part is not what API.track lists: ${d}. ${TODO}` : `API: what a track part is handed as \`track\` has exactly the names of API.track in src/mods.js: ${API.track.join(', ')}`);
}

// API: what a mod's robot part is handed as `bot`. tools/robot.mjs joins a server as soon as it is loaded, so it is read as text: it has to make the bot with robotBot, and hand it every name robotBot reads.
{
  const robot = asked(), got = Object.keys(robotBot(robot.it)), d = differs(got, API.bot, 'API.bot'), tool = await text('tools/robot.mjs');
  const given = namesIn(tool, 'make(robotBot({'), lost = robot.names.filter((n) => !given.includes(n)), byHand = /\bmake\(\s*\{/.test(tool);
  check(!d, d ? `API: what robotBot in src/mods.js hands a robot part is not what API.bot lists: ${d}. ${TODO}` : `API: what a robot part is handed as \`bot\` has exactly the ${API.bot.length} names of API.bot in src/mods.js`);
  check(given.length > 0 && !lost.length && !byHand, !given.length || byHand ? 'API: read as text, tools/robot.mjs does not make the bot of a robot part with make(robotBot({ ... })). Make it with robotBot of src/mods.js and put no object together there, so that a robot part gets the names of API.bot and no others.'
    : lost.length ? `API: read as text, robotBot({ ... }) in tools/robot.mjs does not hand over ${lost.join(', ')}, which robotBot in src/mods.js reads there, so a robot part gets nothing under that name. Put the name back into that object. If mods are to do without it, take it out of robotBot instead; then: ${TODO}`
      : `API: read as text, tools/robot.mjs makes the bot with robotBot and hands it all ${robot.names.length} names robotBot reads`);
}

// API: the events the rules are told. They are made in src/world.js, each with its type written out where it is made, so the file is read as text.
{
  const world = await text('src/world.js'), told = [...world.matchAll(/(?:_happened\(|_mods\('event', )(\{ type: '(\w+)')?/g)], got = [...new Set(told.filter((m) => m[2]).map((m) => m[2]))], unread = told.filter((m) => !m[1]).length - 2, d = differs(got, API.events, 'API.events');   // two are _happened itself, which passes on what it is given
  check(!d && unread === 0, unread ? `API: read as text, src/world.js tells the rules of an event in ${Math.abs(unread)} ${unread > 0 ? 'more' : 'fewer'} places than this check can read the type of. Write the type out where the event is made, as in _happened({ type: 'run', ... }), or teach this check to read it where it is now.`
    : d ? `API: the events src/world.js tells the rules are not what API.events lists: ${d}. ${TODO}` : `API: read as text, src/world.js tells the rules exactly the ${API.events.length} events of API.events in src/mods.js: ${got.join(', ')}`);
}

// API: what the rules may count on in the world they are given. A world has more than that, which is the simulator's own; so each name has to be there, and no more is asked.
{
  const world = new World(terrain); world.add(); const gone = API.world.filter((n) => world[n] === undefined);
  check(!gone.length && API.world.includes('lanes'), gone.length ? `API: a world does not have ${gone.join(', ')}, which API.world lists. ${TODO}` : `API: a world, which the rules are given, has the ${API.world.length} names of API.world in src/mods.js: ${API.world.join(', ')}`);
}

// API: the README has a line on every name, in the table of its part, and on no other. The table of a part is the one whose first column is headed with it.
{
  const part = (/\n## Game mods\n([\s\S]*?)\n## /.exec(await text('README.md')) || [])[1] || '', tables = {}, HEADS = { world: '`world`', game: '`game`', room: '`room`', bot: '`bot`', track: '`track`', events: '`e.type`' }, wrong = [];
  let rows = null;
  for (const l of part.split('\n')) {
    const cell = l.startsWith('|') ? l.split('|')[1].trim() : null;
    if (cell === null) rows = null; else if (!rows) rows = tables[cell] = []; else if (!/^:?-+:?$/.test(cell)) rows.push((/^`'?([A-Za-z_$][\w$]*)/.exec(cell) || [0, cell])[1]);
  }
  for (const [list, head] of Object.entries(HEADS)) { const d = tables[head] ? differs(tables[head], API[list], `API.${list}`) : `there is no table whose first column is headed ${head}`; if (d) wrong.push(`the table of ${head}: ${d}`); }
  check(!wrong.length, wrong.length ? `API: README.md, "Game mods", does not say of every name what it is. In ${wrong.join('. In ')}. Give every name of API in src/mods.js one row in the table of its part, with a line on what it is, and take out the rows of names that API does not list.`
    : `API: README.md, "Game mods", has a row for every name of API in src/mods.js in the table of its part, and for no other: ${Object.keys(HEADS).map((l) => `${API[l].length} of ${HEADS[l]}`).join(', ')}`);
}

// The keys: what the game has for itself, a mod's page part cannot have (game.key in src/modHost.js). The game's keys are read off the page as text: every key of
// `actions` in src/main.js, the keys src/input.js asks for, which are the texts there that begin with a capital, and L and the digits, which the page takes before it looks at `actions`.
{
  const acts = namesIn(await text('src/main.js'), 'const actions = {'), held = [...new Set([...(await text('src/input.js')).matchAll(/'([A-Z]\w*)'/g)].map((m) => m[1]))], DRIVING = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight'];
  const found = acts.length >= 16 && acts.includes('KeyT') && acts.includes('Escape') && DRIVING.every((k) => held.includes(k)), free = [...new Set([...acts, ...held, 'KeyL', ...Array.from({ length: 10 }, (_, i) => `Digit${i}`)])].filter((k) => !KEYS_TAKEN.test(k)), left = ['KeyU', 'KeyJ'].filter((k) => KEYS_TAKEN.test(k));
  check(found && !free.length && !left.length, !found ? `keys: this check found ${acts.length} keys in \`const actions = {\` of src/main.js, where the game has had 16 from KeyT to Escape, and ${DRIVING.filter((k) => held.includes(k)).length} of the 11 keys for driving in src/input.js. If the game's keys were moved, point this check at where they are now.`
    : free.length ? `keys: the game answers ${free.join(', ')}, and a mod can still be given ${free.length > 1 ? 'them' : 'it'}: the key would then do two things at once. Add ${free.join(', ')} to KEYS_TAKEN in src/mods.js.`
      : left.length ? `keys: KEYS_TAKEN in src/mods.js takes ${left.join(', ')}, which the game does not answer and the mods Horn (U) and Challenges (J) have. Take ${left.join(', ')} out of KEYS_TAKEN, or give the mod another key.`
        : `keys: KEYS_TAKEN in src/mods.js holds every key the game answers, read off the page as text: the ${acts.length} of \`actions\` in src/main.js, the ${held.length} that src/input.js asks for, L and the ten digits; and it leaves U and J, which the mods have`);
}

// The mods folder: listed, and a faulty one left out with the reason. "make mod" gives a mod that works.
const { mods, skipped } = await rebuildIndex(ROOT, false);
check(skipped.length === 0 && mods.some((m) => m.id === 'horn') && JSON.stringify((await import('../mods/index.js')).default) === JSON.stringify(mods), skipped.length ? `mods/: ${skipped.map((s) => s.why).join('; ')}` : `mods/: ${mods.map((m) => m.id).join(', ')} are sound, and mods/index.js lists them`);
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'low-range-mods-'));
try {
  await fs.writeFile(path.join(tmp, 'package.json'), '{ "type": "module" }');
  await newMod(tmp, 'photo-mode', path.join(ROOT, 'mods', 'horn'));
  await fs.mkdir(path.join(tmp, 'mods', 'empty'));
  const got = await rebuildIndex(tmp), twice = await newMod(tmp, 'photo-mode').then(() => '', (e) => e.message), odd = await newMod(tmp, 'No Good').then(() => '', (e) => e.message);
  check(got.mods.length === 1 && got.mods[0].id === 'photo-mode' && got.mods[0].name === 'Photo mode' && got.skipped.length === 1 && /has no mod\.js/.test(got.skipped[0].why) && /already a mod/.test(twice) && /make mod NAME/.test(odd), 'make mod: a new mod gets its own name and is listed; a folder without mod.js is left out; a taken or unusable name is refused');

  // The server's part, through a real server: loaded when first used, private to those who have it on, and alone in its failure.
  const put = async (id, parts, server) => { await fs.mkdir(path.join(tmp, 'mods', id), { recursive: true }); await fs.writeFile(path.join(tmp, 'mods', id, 'mod.js'), `export default { format: 'low-range-mod', version: 1, id: '${id}', name: '${id}', tip: '', parts: ${JSON.stringify(parts)} };`); await fs.writeFile(path.join(tmp, 'mods', id, 'server.js'), server); };
  await put('echo', ['server'], "globalThis.echoLoaded = (globalThis.echoLoaded || 0) + 1; export default (room) => { let n = 0; return { join(d) { room.send(d, { hello: d.key, n: ++n, here: room.drivers.size }); }, message(d, m) { if (m.boom) throw new Error('boom'); room.tell({ from: d.name, m }, d); } }; };");
  await fs.rm(path.join(tmp, 'mods', 'empty'), { recursive: true });
  const open = async (options) => { const server = createServer({ root: tmp, ...options }); await new Promise((r) => server.listen(0, '127.0.0.1', r)); return { server, port: server.address().port }; };
  const page = (port) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/drive`), inbox = [];
    ws.addEventListener('message', (e) => inbox.push(JSON.parse(e.data))); ws.addEventListener('error', () => reject(new Error('refused')));
    ws.addEventListener('open', () => resolve({ ws, inbox, say: (m) => ws.send(JSON.stringify(m)), async got(t, ms = 2000) { for (let w = 0; w < ms; w += 5) { const i = inbox.findIndex((m) => m.t === t); if (i >= 0) return inbox.splice(i, 1)[0]; await sleep(5); } return null; } }));
  });
  const H = 'a'.repeat(16), join = (name, ids, key) => ({ t: 'join', room: 'world', ground: H, name, mods: ids, key });
  const lines = [], { server, port } = await open(); server.drive.mods.say = (t) => lines.push(t);
  try {
    const a = await page(port), b = await page(port), c = await page(port);
    c.say({ t: 'join', room: 'world', ground: H, name: 'Cy' }); await c.got('welcome');
    const before = globalThis.echoLoaded || 0;
    a.say(join('Ann', ['echo'], 'annsannsann')); const ha = await a.got('mod'); b.say(join('Ben', ['echo', 'photo-mode'], 'bensbensben')); const hb = await b.got('mod');
    a.say({ t: 'mod', mod: 'echo', m: { x: 1 } }); const heard = await b.got('mod');
    b.say({ t: 'mod', mod: 'photo-mode', m: { honk: true } }); c.say({ t: 'mod', mod: 'echo', m: { x: 2 } }); await sleep(100);
    check(before === 0 && globalThis.echoLoaded === 1 && ha.m.hello === 'annsannsann' && hb.m.here === 2 && heard.mod === 'echo' && heard.m.from === 'Ann' && heard.m.m.x === 1 && !a.inbox.some((m) => m.t === 'mod') && !c.inbox.some((m) => /^mod/.test(m.t)) && c.inbox.filter((m) => m.t === 'peer').length === 2,
      'server: a mod is loaded when the first driver with it joins; its messages reach those who have it on, while a driver without it sees the others come and hears nothing of it');
    a.ws.close(); await sleep(80); const a2 = await page(port); a2.say(join('Ann', ['echo'], 'annsannsann')); const again = await a2.got('mod');
    check(again.m.hello === 'annsannsann' && again.m.n === 3, 'server: after a reload a driver comes back to the same room under the same key');
    b.say({ t: 'mod', mod: 'echo', m: { boom: true } }); const offA = await a2.got('mod-off'), offB = await b.got('mod-off'); b.inbox.length = 0;
    const pose = new Array(32).fill(1); a2.say({ t: 'pose', p: pose }); const p = await b.got('pose');
    a2.say(join('Ann', ['echo'], 'annsannsann')); const still = await a2.got('mod-off');
    check(offA.why === 'failed' && offB.why === 'failed' && still.why === 'failed' && p && lines.length === 1 && /switched off for world.*mods\/echo\/server\.js/s.test(lines[0]), 'server: a part that throws is switched off for its track, its drivers are told, the terminal says what to do, and poses still go round');
    const kept = server.drive.mods.rooms.size, odd = await page(port); server.drive.limit.joinsPerSecond = 1000;
    for (let i = 0; i < 30; i++) odd.say({ ...join('Odd', Array.from({ length: 16 }, (_, k) => `no-${i}-${k}`)), room: `lab-x${i}` });
    await sleep(400); const grown = server.drive.mods.rooms.size - kept, told = (await odd.got('mod-off'))?.why;
    server.drive.mods.most = 4; for (let i = 0; i < 12; i++) { odd.say({ ...join('Odd', ['photo-mode']), room: `lab-y${i}` }); await sleep(15); } await sleep(200); const most = server.drive.mods.rooms.size;
    check(grown === 0 && told === 'off' && most <= 4, 'server: mods that do not exist leave nothing behind, and rooms nobody is in make place for new ones');
    odd.inbox.length = 0; odd.say({ ...join('Odd', []), mods: [{ toString: 1 }, [[]], null, 'photo-mode'] }); const fine = await odd.got('welcome');
    const err = [], was = server.drive._take; server.drive.say = (x) => err.push(x); server.drive._take = () => { throw new Error('unforeseen'); }; const gone = new Promise((r) => odd.ws.addEventListener('close', () => r(true))); odd.say({ t: 'leave' }); odd.say(join('Odd', [])); const cut = await Promise.race([gone, sleep(1500).then(() => false)]); server.drive._take = was;
    a2.inbox.length = 0; b.say({ t: 'pose', p: pose }); const on = await a2.got('pose');
    check(!!fine && cut && err.length === 1 && !!on && server.drive.rooms.get('world').members.size === 3, 'server: a list of mods with nonsense in it is read past; a message it cannot handle costs only its sender the line');
    const list = await fetch(`http://127.0.0.1:${port}/api/mods`).then((r) => r.json());
    check(list.mods.map((m) => m.id).join() === 'echo,photo-mode', 'server: it lists the mods a driver may switch on');
  } finally { await new Promise((r) => server.close(r)); }
  const none = await open({ mods: [] });
  try {
    const a = await page(none.port), was = globalThis.echoLoaded; a.say(join('Ann', ['echo'], 'annsannsann')); const w = await a.got('welcome'), off = await a.got('mod-off');
    const list = await fetch(`http://127.0.0.1:${none.port}/api/mods`).then((r) => r.json());
    check(w && off.why === 'off' && globalThis.echoLoaded === was && list.mods.length === 0, 'MODS=none: the server offers no mods and loads none, and a page that asks for one is told and drives on');
  } finally { await new Promise((r) => none.server.close(r)); }

  // An error of a part that nobody caught, from a timer of its own or in a promise it did not return: the mod is switched off for its track, and the server stays up.
  await put('timer', ['server'], "export default () => ({ join() { setTimeout(() => { throw new Error('late'); }, 10); } });");
  await put('lost', ['server'], "export default () => ({ join() { Promise.resolve().then(() => { throw new Error('lost'); }); } });");
  const shut = (x) => new Promise((r) => x.server.close(r)), on = (room, name, ids) => ({ ...join(name, ids, `${name.toLowerCase()}s${name.toLowerCase()}s`), room });
  const count = () => ['uncaughtException', 'unhandledRejection'].map((e) => process.listenerCount(e)), quiet = count(), pairs = [];
  const up = await open(), words = []; up.server.drive.mods.say = (t) => words.push(t);
  try {
    const a = await page(up.port), a2 = await page(up.port), b = await page(up.port), b2 = await page(up.port);
    a2.say(on('lab-one', 'Abe', ['echo'])); await a2.got('mod'); b2.say(on('lab-two', 'Bea', ['echo'])); await b2.got('mod');
    a.say(on('lab-one', 'Ann', ['timer', 'echo'])); b.say(on('lab-two', 'Ben', ['lost', 'echo']));
    const offA = await a.got('mod-off'), offB = await b.got('mod-off'), inA = await a.got('mod'), inB = await b.got('mod'); a2.inbox.length = b2.inbox.length = 0;
    a.say({ t: 'mod', mod: 'echo', m: { x: 3 } }); b.say({ t: 'mod', mod: 'echo', m: { x: 4 } }); const heardA = await a2.got('mod'), heardB = await b2.got('mod');
    const pose = new Array(32).fill(1); a.say({ t: 'pose', p: pose }); b.say({ t: 'pose', p: pose }); const poseA = await a2.got('pose'), poseB = await b2.got('pose');
    a.say(on('lab-one', 'Ann', ['timer'])); await a.got('welcome'); const still = await a.got('mod-off'), list = await fetch(`http://127.0.0.1:${up.port}/api/mods`).then((r) => r.json());
    const one = words.filter((t) => /"timer"/.test(t)), other = words.filter((t) => /"lost"/.test(t));
    check(offA?.mod === 'timer' && offA.why === 'failed' && offB?.mod === 'lost' && offB.why === 'failed' && still?.why === 'failed' && inA?.mod === 'echo' && inB?.mod === 'echo' && heardA?.m.from === 'Ann' && heardA.m.m.x === 3 && heardB?.m.from === 'Ben' && heardB.m.m.x === 4 && !!poseA && !!poseB
      && words.length === 2 && one.length === 1 && /switched off for lab-one\..*mods\/timer\/server\.js.*Error: late/s.test(one[0]) && other.length === 1 && /switched off for lab-two\..*mods\/lost\/server\.js.*Error: lost/s.test(other[0]) && list.mods.map((m) => m.id).join() === 'echo,lost,photo-mode,timer',
      'server: a part that throws from a timer of its own, and one in a promise it did not return, are switched off for their tracks; their drivers are told, the terminal is told once for each which mod and which file, a sound mod on the same tracks works on, poses still go round, and the server still answers');
    // One pair of listeners on the process, however many servers there are.
    pairs.push(count()); const two = await open(); pairs.push(count()); await shut(two); pairs.push(count());
  } finally { await shut(up); }
  pairs.push(count());
  check(pairs.length === 4 && pairs.slice(0, 3).every((p) => p.join() === quiet.map((n) => n + 1).join()) && pairs[3].join() === quiet.join(), `listeners: the servers of a process listen for what nobody caught with one pair between them: one more of each kind than before with one server up, with two, and with one again, and as before after the last has closed (${quiet.join(' and ')} before, then ${pairs.map((p) => p.join(' and ')).join(', ')})`);

  // Whose error it is, and a mod that fails without a room, by themselves.
  {
    const lines = [], rooms = new ModRooms({ root: tmp, say: (t) => lines.push(t) }), from = (file) => Object.assign(new Error('x'), { stack: `Error: x\n    at Timeout._onTimeout (file://${file}:1:1)\n    at listOnTimeout (node:internal/timers:1:1)` });
    const driver = (id) => { const got = []; return { id, key: `driver${id}key`, name: `D${id}`, car: 'stock', kit: '', pose: null, got, conn: { send: (t) => got.push(JSON.parse(t)) } }; }, d1 = driver(1), d2 = driver(2);
    try {
      const early = rooms.owner(from('/srv/low-range/mods/echo/server.js?t=1'));   // not loaded by this server yet
      await rooms.join(d1, 'lab-solo', H, ['echo']); rooms.leave(d1); rooms.close();
      const owners = [from('/srv/low-range/mods/echo/server.js?t=1'), from('/srv/mods/x/mods/mods/echo/match.js'), from('/srv/low-range/mods/ghost/server.js?t=1'), from('/srv/low-range/tools/serve.mjs'), from('/srv/low-range-mods/echo/server.js'), 'mods/echo/ in a text', { message: 'mods/echo/' }, null, undefined].map((e) => rooms.owner(e));
      const empty = rooms.rooms.size; rooms.failed('echo', new Error('afterwards')); const alone = lines.splice(0); rooms.failed('echo', new Error('and again')); const again = lines.splice(0);
      await rooms.join(d1, 'lab-east', H, ['echo']); await rooms.join(d2, 'lab-west', H, ['echo']); d1.got.length = d2.got.length = 0;
      rooms.failed('echo', new Error('both')); const both = lines.splice(0), d3 = driver(3); await rooms.join(d3, 'lab-east', H, ['echo']);
      rooms.failed('echo', new Error('and after')); const after = lines.splice(0);
      check(early === '' && owners.map((o) => o || '-').join() === 'echo,echo,-,-,-,-,-,-,-' && empty === 0 && alone.length === 1 && /"echo"/.test(alone[0]) && /mods\/echo\/server\.js/.test(alone[0]) && /Error: afterwards/.test(alone[0]) && again.length === 0,
        `owner: an error belongs to the first mods/<id>/ in its lines that this server has loaded; lines that name another folder, and what has no lines, belong to nobody; and a mod that fails while no track has it on is still named with its file, once and not at its next error (${(alone[0] || '').split('\n')[0]}${again.length ? `, and ${again.length} more for the next error` : ''})`);
      check(both.length === 1 && /"echo"/.test(both[0]) && both[0].includes('lab-east') && both[0].includes('lab-west') && /mods\/echo\/server\.js/.test(both[0]) && [d1, d2, d3].every((d) => d.got.length === 1 && d.got[0].t === 'mod-off' && d.got[0].mod === 'echo' && d.got[0].why === 'failed') && rooms.rooms.size === 2 && after.length === 0,
        `failed: a mod with two tracks is switched off for both, their drivers are told, the rooms stay switched off, and the terminal is told once; an error of it after that, with nothing left to switch off, is not said again (${(both[0] || '').split('\n')[0]}${after.length ? `, and ${after.length} more for the error after` : ''})`);
    } finally { rooms.close(); }
  }

  // An error that names no mod still ends the server, once it has been said why. In a process of its own, since it ends.
  await put('stray', ['server'], "export default () => ({ join() { setTimeout(JSON.parse, 10, '{'); } });");
  const ends = async (more = '') => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', `import { createServer } from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'tools', 'serve.mjs')).href)}; const server = createServer({ root: ${JSON.stringify(tmp)} }); ${more}server.listen(0, '127.0.0.1', () => console.log(server.address().port));`], { stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      let out = '', err = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; });
      const ended = new Promise((r) => { child.on('close', r); });
      for (let w = 0; w < 15000 && !/\d\n/.test(out) && child.exitCode === null; w += 20) await sleep(20);
      const driver = await page(Number(out)).catch(() => null), in1 = driver && (driver.say({ ...join('Sue', ['stray'], 'suessuessue'), room: 'lab-far' }), await driver.got('welcome'));
      return { in1, code: await Promise.race([ended, sleep(15000).then(() => 'none, it is still up')]), err };
    } finally { child.kill(); }
  };
  {
    const { in1, code, err } = await ends(), why = err.indexOf('names no game mod'), todo = err.indexOf('Start it again'), where = err.indexOf('SyntaxError');
    check(!!in1 && code === 1 && why >= 0 && /the server stops/.test(err) && todo > why && where > todo && err.split('SyntaxError').length === 2 && /\n\s+at .*\n\s+at /.test(err.slice(where)) && !err.includes('mods/stray'),
      `server: an error that names no mod still ends the server, with code 1; it says first that this is why and what to do, then the lines of the error (code ${code}: ${err.split('\n')[0].slice(0, 200) || 'not a word'})`);
    // The lines of the error are printed whatever a server's `say` is: a test that replaces it, as the ones above do, must not end without a word.
    const quiet = await ends('server.drive.mods.say = () => {}; '), at = quiet.err.indexOf('SyntaxError');
    check(!!quiet.in1 && quiet.code === 1 && at >= 0 && quiet.err.split('SyntaxError').length === 2 && /\n\s+at .*\n\s+at /.test(quiet.err.slice(at)) && !quiet.err.includes('names no game mod'),
      `server: where a server's own words go nowhere, the lines of such an error are still printed, once, before it ends with code 1 (code ${quiet.code}: ${quiet.err.split('\n')[0].slice(0, 200) || 'not a word'})`);
  }
  check(checkJoin({ room: 'world', ground: H, mods: ['a', '../b', 7, { toString: 1 }], key: 'NO' }).mods.join() === 'a' && checkJoin({ room: 'world', ground: H }).mods.length === 0, 'join: names that are no mods are dropped');

  // API: what a mod's server part is handed as `room`, through a real server: a mod of the test notes the names when it is made.
  await put('names', ['server'], 'export default async (room) => { globalThis.roomNames = Object.keys(room); globalThis.roomStore = [room.store.set("a", 1), room.store.get("a"), room.store.all("a"), room.store.drop("a")]; (globalThis.roomLanes ??= {})[room.name] = await room.lanes?.(); return {}; };');
  const { def, terrain: winding } = await serpentine(); await writeLab(tmp, def);
  const last = await open(), rooms = [`lab-${def.id}`, 'lab-names', 'world'];
  try { const a = await page(last.port); for (const room of rooms) { a.say(on(room, 'Ann', ['names'])); await a.got('welcome'); for (let w = 0; w < 2000 && !(globalThis.roomLanes && room in globalThis.roomLanes); w += 5) await sleep(5); } } finally { await shut(last); }
  {
    const got = globalThis.roomNames, d = got ? differs(got, API.room, 'API.room') : '';
    check(!!got && !d, !got ? 'API: the server part of a mod of this test was not made when a driver with the mod on joined, so what it is handed could not be read. See the checks of the server above for what else fails.'
      : d ? `API: what _open in tools/modRooms.mjs hands a server part is not what API.room lists: ${d}. ${TODO}` : `API: what a server part is handed as \`room\`, on a real server, has exactly the ${API.room.length} names of API.room in src/mods.js`);
    check(JSON.stringify(globalThis.roomStore) === '[false,null,[],false]', `server: on the dev server room.store keeps nothing and says so (${JSON.stringify(globalThis.roomStore)})`);
    const [lab, draft, world] = rooms.map((r) => globalThis.roomLanes?.[r]), same = lab && JSON.stringify(lab) === JSON.stringify(lanesOf(winding));
    check(same && lab[0].path.length > 700 && draft?.length === 0 && world?.length === 0, same ? `server: room.lanes() gives the timed lanes of the lab as its file has it, the same as a page works out (${lab.length} lane of ${lab[0].length.toFixed(0)} m), and none for a lab that is only in a browser and for the open world`
      : 'server: room.lanes() does not give the lanes that src/lanes.js works out for the lab as its file has it. See lanesOf in tools/modRooms.mjs');
  }
} finally { await fs.rm(tmp, { recursive: true, force: true }); }

// The promise of the whole thing: with the rules of every mod on, every lab start is driven exactly as without.
{
  const rules = []; for (const m of mods) if (m.parts.includes('rules')) rules.push([m.id, (await load(path.join(ROOT, 'mods', m.id, 'rules.js'))).default]);
  if (!rules.length) check(true, 'driving: no mod in mods/ brings rules');
  else {
    const plain = await benchAll(ROOT), failed = [], modded = await benchAll(ROOT, [], undefined, (world) => { for (const [id, make] of rules) world.use(id, make(world), (e) => failed.push(`${id}: ${e.message}`)); });
    const other = plain.filter((r, i) => r.hash !== modded[i].hash).map((r) => `${r.lab.id}/${r.zone.name}`);
    check(!other.length && !failed.length, other.length || failed.length ? `driving: with ${rules.map((r) => r[0]).join(', ')} on, these differ or fail: ${[...other, ...failed].slice(0, 5).join('; ')}. The rules of a mod may look on and turn commands down, but not touch the truck.` : `driving: with the rules of ${rules.map((r) => r[0]).join(', ')} on, all ${plain.length} lab starts end in the same state to the last bit`);
  }
}
