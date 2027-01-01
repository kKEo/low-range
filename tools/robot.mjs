// A robot driver, for company on a track: it joins the dev server like a page does and drives slow circles
// round the first start, so that driving together can be tried with one browser window.
// Run: node tools/robot.mjs [--lab <id>] [--car <vehicle id>] [--kit <upgrades>] [--mods <ids>] [--name <name>] [--port 8377] [--host 127.0.0.1]
//      (or: make robot LAB=steps CAR=swb KIT=trail MODS=challenges). Without --lab it drives in the open world. Ctrl-C sends it home.
//      With --mods the robot has these game mods on, and does with them what their robot.js says.
import { World } from '../src/world.js';
import { Terrain } from '../src/terrain.js';
import { buildLab } from '../src/lab.js';
import { groundHash, roomOf, packPose, POSES_PER_SECOND } from '../src/together.js';
import { kitNamed, kitText } from '../src/upgrades.js';
import path from 'node:path';
import { parseMods, robotBot } from '../src/mods.js';
import { readMod, load } from './mods.mjs';
import { ROOT, readLab } from './labs.mjs';
import { loadVehicle } from './vehicles.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback; };
const labId = arg('lab', ''), carId = arg('car', 'stock'), kitArg = arg('kit', ''), name = arg('name', 'Robot'), port = arg('port', process.env.PORT || 8377), host = arg('host', process.env.HOST || '127.0.0.1');

let terrain, cfg, kit;
const modIds = parseMods(arg('mods', '')), makes = [];
try {
  terrain = labId ? (await buildLab(await readLab(ROOT, labId))).terrain : await new Terrain().generate();
  const car = await loadVehicle(ROOT, carId, kitNamed(kitArg)); cfg = car.cfg; kit = kitText(car.pick);
  for (const id of modIds) makes.push([id, (await readMod(ROOT, id)).parts.includes('robot') ? (await load(path.join(ROOT, 'mods', id, 'robot.js'))).default : null]);
} catch (e) { console.log(e.code === 'ENOENT' ? `There is no lab track called "${labId}". The labs are the files in labs/.` : e.message); process.exit(1); }

const world = new World(terrain), truck = world.add(cfg), start = terrain.zones[0];
// Beside the start, not on it, so a page's own truck has room; then a slow circle.
world.send({ type: 'place', x: start.x + 6, z: start.z + 2, heading: start.heading });
world.send({ type: 'transfer', value: cfg.features.transfer.includes('4H') ? '4H' : cfg.features.transfer[0] });

const ws = new WebSocket(`ws://${host}:${port}/api/drive`);
let joined = false;
const mods = new Map();   // mod id -> what its robot part does: { message(m), drive(dt), event(e) }
for (const [id, make] of makes) if (make) mods.set(id, make(robotBot({ world, truck, terrain, name, send: (m) => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'mod', mod: id, m })); } })));
ws.addEventListener('open', () => ws.send(JSON.stringify({ t: 'join', room: roomOf(terrain.lab), ground: groundHash(terrain), name, car: cfg.id, kit, mods: modIds, key: `robot${process.pid}x${Date.now().toString(36)}` })));
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.t === 'welcome') { joined = true; console.log(`${name} is on ${terrain.lab ? `the lab "${terrain.lab.name}"` : 'the open world'} in ${cfg.name}, with ${m.peers.length} other driver${m.peers.length === 1 ? '' : 's'} there. Ctrl-C sends it home.`); }
  else if (m.t === 'peer') console.log(`${m.name} came.`);
  else if (m.t === 'mod') mods.get(m.mod)?.message?.(m.m);
  else if (m.t === 'mod-off') { mods.delete(m.mod); console.log(m.why === 'off' ? `The server has the game mod "${m.mod}" switched off, so the robot does without it. Start the server without MODS=none to use it.` : `The game mod "${m.mod}" stopped with an error on the server. See the server's terminal, then start both again.`); }
  else if (m.t === 'refused') { console.log(m.why === 'ground' ? 'The drivers on this track are on other ground than the project has: one of them has changes kept in a browser only. Save the lab into the project and start the robot again.' : `The server would not take the robot (${m.why}).`); process.exit(1); }
});
ws.addEventListener('error', () => { console.log(`There is no dev server at ${host}:${port}. Start it with "make dev", then start the robot again.`); process.exit(1); });
ws.addEventListener('close', () => { if (joined) console.log('The server went away, and the robot with it.'); process.exit(joined ? 0 : 1); });

let last = performance.now(), sent = 0;
const loop = setInterval(() => {
  const now = performance.now(), dt = Math.min((now - last) / 1000, 0.1); last = now;
  let busy = false; for (const m of mods.values()) busy = (m.drive && m.drive(dt)) || busy;
  if (!busy) world.send({ type: 'drive', fwd: truck.kmh > 14 ? 0 : 0.35, back: 0, steer: 0.55, hand: 0, dt });
  for (let left = dt; left > 0; left -= 0.05) world.update(Math.min(left, 0.05));   // a late timer is caught up, so the robot keeps real time
  for (const e of world.events) for (const [id, m] of mods) if (m.event && (e.type !== 'mod' || e.mod === id)) m.event(e);   // as a page part is told: runs, edges, and what its own rules noted
  world.events.length = 0;
  if (joined && now - sent >= 1000 / POSES_PER_SECOND - 4) { sent = now; ws.send(JSON.stringify({ t: 'pose', p: packPose(truck, now / 1000) })); }
}, 16);
process.on('SIGINT', () => { clearInterval(loop); ws.close(); setTimeout(() => process.exit(0), 200); });
