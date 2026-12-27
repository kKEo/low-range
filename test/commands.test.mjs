// Checks the command layer and the world: what a truck refuses, that a recorded list of commands plays back
// to the same state, that a command waits for its step, that trucks sharing a world do not disturb each
// other, the world's rules (timed runs, recoveries, the edge of the pad), and the bench driver: its law, and
// that the bench, the gold times and the robots steer by no other.
// Run: node test/commands.test.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { World } from '../src/world.js';
import { REFUSED } from '../src/commands.js';
import { steer } from '../src/driver.js';
import { VEHICLE, STOCK, ENV } from '../src/physics/config.js';
import { buildVehicle, mergeSpec } from '../src/physics/build.js';
import { buildLab, newLab, checkLab } from '../src/lab.js';
import { digest } from '../tools/digest.mjs';
import { mixedGround } from '../tools/baseline.mjs';
import { ROOT } from '../tools/labs.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const ticks = (world, n) => { for (let i = 0; i < n; i++) world.tick(); };
const drive = (fwd, back = 0, steer = 0, hand = 0) => ({ type: 'drive', fwd, back, steer, hand, dt: 0.016 });
/** Hold the same pedals for a while, sending them every 16 steps as a frame would. */
const hold = (world, seconds, cmd) => { for (let i = 0, n = Math.round(seconds * 1000); i < n; i++) { if (i % 16 === 0) world.send({ ...cmd }); world.tick(); } };

const ground = await mixedGround();

// What the truck takes and what it refuses.
{
  const world = new World(ground), v = world.add();
  const set = world.send({ type: 'transfer', value: '4L' }) === null && v.drive.transfer === 2 && world.send({ type: 'lock', axle: 'rear', value: true }) === null && v.drive.lockR && !v.drive.lockF
    && world.send({ type: 'air', value: true }) === null && v.aired && world.send({ type: 'abs', value: false }) === null && !v.abs;
  world.send({ type: 'transfer', value: '4H' }); world.send({ type: 'abs', value: true });
  hold(world, 4, drive(1));
  const fast = world.send({ type: 'transfer', value: '4L' }), same = world.send({ type: 'transfer', value: '4H' }), auto = world.send({ type: 'shift', value: 1 });
  world.send({ type: 'gearbox', value: 'manual' });
  const gear = v.drive.gear, up = world.send({ type: 'shift', value: 1 });
  const odd = [world.send({ type: 'transfer', value: '6x6' }), world.send({ type: 'lock', axle: 'middle', value: true }), world.send({ type: 'fly' }), world.send({ type: 'air', value: true, car: 5 })];
  check(set && v.kmh > 20 && fast === REFUSED.TOO_FAST && v.drive.transfer === 1 && same === null && auto === REFUSED.AUTOMATIC && up === null && v.drive.gear === gear + 1 && odd.every((r) => r === REFUSED.UNKNOWN),
    `commands: switches are set by value; at ${v.kmh.toFixed(0)} km/h low range is refused ("${fast}"), shifting by hand needs the manual gearbox ("${auto}"), nonsense is refused ("${odd[0]}")`);
}

// A truck takes a command only as far as it is fitted for it.
{
  const bare = buildVehicle(mergeSpec(STOCK, { features: { transfer: ['2H'], lockers: ['rear'], abs: false, airDown: null } }), ENV);
  const world = new World(ground), v = world.add(bare), N = REFUSED.NOT_FITTED;
  const starts = v.drive.transfer === 0 && v.abs === false;
  const no = [world.send({ type: 'transfer', value: '4L' }), world.send({ type: 'lock', axle: 'front', value: true }), world.send({ type: 'air', value: true }), world.send({ type: 'abs', value: true })];
  const yes = [world.send({ type: 'transfer', value: '2H' }), world.send({ type: 'lock', axle: 'rear', value: true }), world.send({ type: 'lock', axle: 'front', value: false }), world.send({ type: 'air', value: false }), world.send({ type: 'abs', value: false })];
  const stock = new World(ground).add();
  check(starts && no.every((r) => r === N) && yes.every((r) => r === null) && v.drive.lockR && !v.drive.lockF && !v.aired && v.drive.transfer === 0 && stock.drive.transfer === 1 && stock.abs === true,
    `fitted: a truck with rear-wheel drive, a rear locker, no ABS and no air-down starts in 2H and refuses the rest ("${N}"); switching off what it lacks is no error`);
}

// A script of commands, used by the next three checks: every kind, at fixed steps.
const SCRIPT = [
  [0, { type: 'transfer', value: '4L' }], [0, { type: 'lock', axle: 'front', value: true }], [0, { type: 'lock', axle: 'rear', value: true }], [0, { type: 'air', value: true }],
  [3000, { type: 'transfer', value: '4H' }], [3000, { type: 'lock', axle: 'front', value: false }], [5200, { type: 'abs', value: false }], [6500, { type: 'gearbox', value: 'manual' }],
  [6600, { type: 'shift', value: -1 }], [7000, { type: 'shift', value: 1 }], [8200, { type: 'recover' }], [8300, { type: 'gearbox', value: 'auto' }],
];
const pedals = (i) => (i < 1000 ? drive(0) : i < 3000 ? drive(0.6, 0, 0.3) : i < 5000 ? drive(1, 0, -0.2) : i < 6000 ? drive(0, 1) : i < 8000 ? drive(0.7, 0, 0.5, i > 7500 ? 1 : 0) : drive(0.4, 0, 0));
/** Drive car `car` of `world` through the script from the keyboard's side: each command is sent when its step comes. */
function live(world, car, steps) {
  let next = 0;
  for (let i = 0; i < steps; i++) {
    while (next < SCRIPT.length && SCRIPT[next][0] === i) world.send({ ...SCRIPT[next++][1], car });
    if (i % 16 === 0) world.send({ ...pedals(i), car });
    world.tick();
  }
}

// Record and replay: the list of commands is the whole run.
let alone;
{
  const world = new World(ground), v = world.add(VEHICLE, { x: -40, z: -100, heading: 0 });
  world.log = [];
  live(world, 0, 10000);
  alone = digest(v);
  const text = JSON.stringify(world.log), list = JSON.parse(text);
  const again = new World(await mixedGround()), u = again.add(VEHICLE, { x: -40, z: -100, heading: 0 });
  for (const cmd of list) again.send(cmd);   // all at once: each waits in the queue for its step
  const waiting = again.queue.length;
  ticks(again, 10000);
  check(digest(u) === alone && again.step === 10000 && again.queue.length === 0 && waiting > 600 && Number.isFinite(v.chassis.px),
    `replay: ${list.length} recorded commands (${(text.length / 1024).toFixed(0)} KB as text), played back on fresh ground, end in the same state after 10 s${digest(u) === alone ? '' : '. A command changes the truck outside World.send, or takes effect at another step than the one it carries.'}`);
}

// A command for a later step waits for it, and commands for the same step keep the order they were sent in.
{
  const world = new World(ground), v = world.add(VEHICLE, { x: 20, z: -60, heading: 0 });
  const queued = world.send({ type: 'transfer', value: '2H', step: 500 });
  world.send({ type: 'lock', axle: 'rear', value: true, step: 200 }); world.send({ type: 'lock', axle: 'rear', value: false, step: 200 });
  world.send({ type: 'transfer', value: '4L', step: 500 });
  ticks(world, 200); const before = v.drive.lockR;
  ticks(world, 1); const at200 = v.drive.lockR;
  ticks(world, 299); const at499 = v.drive.transfer;
  ticks(world, 1);
  check(queued === undefined && before === false && at200 === false && at499 === 1 && v.drive.transfer === 2 && world.queue.length === 0, 'queue: a command for step 500 changes nothing until step 500, and two for one step are carried out in the order sent');
}

// Two trucks in one world, each driven by its own commands, drive as each does alone.
{
  const world = new World(ground), a = world.add(VEHICLE, { x: -40, z: -100, heading: 0 }), b = world.add(VEHICLE, { x: 40, z: -15, heading: 0 });
  let next = 0;
  for (let i = 0; i < 10000; i++) {
    while (next < SCRIPT.length && SCRIPT[next][0] === i) world.send({ ...SCRIPT[next++][1], car: 0 });
    if (i % 16 === 0) { world.send({ ...pedals(i), car: 0 }); world.send({ ...drive(0.8, 0, 0.03), car: 1 }); }
    world.tick();
  }
  const solo = new World(ground), s = solo.add(VEHICLE, { x: 40, z: -15, heading: 0 });
  hold(solo, 10, drive(0.8, 0, 0.03));
  check(a.id === 0 && b.id === 1 && digest(a) === alone && digest(b) === digest(s), 'two trucks: sharing a world, each ends where it does alone (they cannot touch each other yet)');
}

// The rules on a lab: a timed run from a start to its finish, recoveries counted, and the edge of the pad.
{
  const def = checkLab({ ...newLab('rules', 'Rules', { size: 64, cell: 0.5 }), starts: [{ name: 'Short', x: 0, z: -10, heading: 0, goal: [0, 10, 3] }, { name: 'Out', x: 0, z: 14, heading: 0 }] });
  const { terrain } = await buildLab(def), world = new World(terrain), v = world.add();
  const armed = world.runs[0] && world.runs[0].state === 'ready';
  world.send({ type: 'transfer', value: '4L' });
  hold(world, 2, drive(0.5)); world.send({ type: 'recover' });
  let outcome = null, run = null;
  for (let i = 0; i < 20000 && !outcome; i++) { if (i % 16 === 0) world.send(drive(0.5)); world.tick(); for (const e of world.events) if (e.type === 'run') { outcome = e.outcome; run = e.run; } world.events.length = 0; }
  check(armed && outcome === 'cleared' && run.recoveries === 1 && run.time > 3 && /cleared in .* with 1 recovery/.test(run.summary(outcome)), `rules: a timed run starts armed, counts a recovery and ends at the finish ("${run ? run.summary(outcome).slice(0, 48) : ''}…")`);
  const moved = world.send({ type: 'start', value: 1 }) === null && Math.abs(v.chassis.pz - 14) < 0.5 && world.runs[0] === null, none = world.send({ type: 'start', value: 7 });
  let edge = null;
  for (let i = 0; i < 20000 && !edge; i++) { if (i % 16 === 0) world.send(drive(0.6)); world.tick(); for (const e of world.events) if (e.type === 'edge') edge = e; world.events.length = 0; }
  check(moved && none === REFUSED.UNKNOWN && edge && edge.zone.name === 'Short' && Math.abs(v.chassis.pz + 10) < 0.5 && world.runs[0] && world.runs[0].state === 'ready', 'rules: start 2 has no finish, so no run; driven off the pad, the truck is back at the first start with its run set up again');
  world.send({ type: 'place', x: 3, z: 3, heading: 1 });
  check(Math.abs(v.chassis.px - 3) < 0.2 && world.runs[0] === null && world.send({ type: 'place', x: NaN, z: 0, heading: 0 }) === REFUSED.UNKNOWN, 'rules: placing the truck by hand ends its timed run');
}

// The bench driver's law in numbers, on plain objects in place of a truck and its lane. test/baseline.json and the gold times were driven by it.
{
  const ahead = { goal: [0, 100, 3] }, slow = { throttle: 0.5, cap: 8 }, fast = { throttle: 1, cap: 25 }, sent = [], near = (a, b) => Math.abs(a - b) < 1e-9, side = Math.atan2(10, 100);
  /** What it sends for a truck at the origin that looks along `heading`, 5 s into a slow drive to a finish 100 m up the z axis, unless `o` says otherwise. */
  const cmd = (heading, o = {}) => { const c = steer({ chassis: { px: o.px ?? 0, pz: o.pz ?? 0 }, heading, kmh: o.kmh ?? 0 }, o.zone ?? ahead, o.how ?? slow, o.t ?? 5); sent.push(c); return c; };
  const parts = {
    'the pedal in the first second': cmd(0, { t: 0 }).fwd === 0 && cmd(0, { t: 0.999 }).fwd === 0 && cmd(0, { t: 1 }).fwd === 0.5,
    'the pedal at the speed cap': cmd(0, { kmh: 8 }).fwd === 0.5 && cmd(0, { kmh: 8.1 }).fwd === 0 && cmd(0, { kmh: 25, how: fast }).fwd === 1 && cmd(0, { kmh: 25.1, how: fast }).fwd === 0,
    'the wheel, straight at the finish': cmd(0).steer === 0 && near(cmd(0.3, { px: -5, pz: 20, zone: { goal: [-5 + 80 * Math.sin(0.3), 20 + 80 * Math.cos(0.3), 3] } }).steer, 0),
    'the wheel, with the finish to one side': near(cmd(-0.2).steer, 0.5) && near(cmd(0.2).steer, -0.5) && near(cmd(0, { zone: { goal: [10, 100, 3] } }).steer, 2.5 * side) && near(cmd(0, { px: 5, pz: 20, zone: { goal: [-5, 120, 3] } }).steer, -2.5 * side),
    'the wheel at its stops': cmd(-0.5).steer === 1 && cmd(0.5).steer === -1 && cmd(-2).steer === 1 && cmd(2).steer === -1,
    'the short way round': cmd(3.0).steer === -1 && cmd(3.2).steer === 1 && near(cmd(3.1, { zone: { goal: [100 * Math.sin(-3.1), 100 * Math.cos(-3.1), 3] } }).steer, 2.5 * (2 * Math.PI - 6.2)),
    'the command': sent.every((c) => c.type === 'drive' && c.back === 0 && c.hand === 0 && !('dt' in c)),
  }, off = Object.keys(parts).filter((p) => !parts[p]);
  check(!off.length, off.length ? `bench driver: src/driver.js no longer steers by the law that test/baseline.json and the gold times were driven by. Another now: ${off.join('; ')}. Put it back; or, if the driving is meant to change, put the new numbers into this check, and then run make baseline and make gold`
    : `bench driver: nothing on the pedal in the first second, then the throttle it is given while the truck is no faster than its cap; the wheel at 2.5 times the angle to the finish (${cmd(-0.2).steer.toFixed(2)} for 0.2 rad to the left), taken the short way round, and never past its stops; a drive command, which the caller gives its dt`);
}

// One driver for all three. With a steering law of its own in the bench, the gold times or the robots, one of them could learn to follow a path and the others would still drive straight at the finish.
{
  const DRIVE = ['tools/bench.mjs', 'mods/challenges/measure.mjs', 'mods/challenges/robot.js'], own = [];
  for (const f of [...DRIVE, 'mods/challenges/pace.js']) {
    const code = await fs.readFile(path.join(ROOT, f), 'utf8'), why = [/atan2/.test(code) && 'works out an angle itself (atan2)', DRIVE.includes(f) && !/^import [^;]+ from '(?:\.\.\/)+src\/driver\.js';$/m.test(code) && 'does not import src/driver.js'].filter((w) => w);
    if (why.length) own.push(`${f} ${why.join(' and ')}`);
  }
  check(!own.length, own.length ? `one driver: ${own.join('; ')}. Steer with steer of src/driver.js there, so that the bench, the gold times and the robots drive the same way` : 'one driver: the bench, the gold times and the robots hold no steering law of their own, and all import src/driver.js');
}
