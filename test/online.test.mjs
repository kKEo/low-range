// Checks online games without a network: what is said over the line, trucks that push each other, a game as the server
// runs it, what is told of each drive, a page that drives ahead of it over a slow line, that the server's correction
// of that page breaks no egg in the Challenges mod, and how the page draws another truck that is near.
// Run: node test/online.test.mjs
import { World } from '../src/world.js';
import { VEHICLE, ENV } from '../src/physics/config.js';
import { analyticGround } from '../src/physics/ground.js';
import { PARTS, WHEEL, SPRING, STEERING, ENGINE, BODY } from '../src/physics/damage.js';
import { SURF } from '../src/surfaces.js';
import { tuned } from '../src/tuning.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { TruckContacts } from '../src/physics/contact.js';
import { steer } from '../src/driver.js';
import { Terrain } from '../src/terrain.js';
import { buildLab, newLab, unpack, MAX_UNPACKED } from '../src/lab.js';
import { ROOT, readLab } from '../tools/labs.mjs';
import { loadVehicle } from '../tools/vehicles.mjs';
import { gzipSync } from 'node:zlib';
import { TICK, TICK_STEPS, checkHello, checkInput, packTruck, packSnapshot, readSnapshot, unroll } from '../src/online.js';
import { poseSize, checkPose, Ghost, packDamage, checkDamage, applyDamage, Harm, DAMAGE_EVERY } from '../src/together.js';
import { Predictor, displace } from '../src/predict.js';
import { Game, LINGER, IDLE, NOTE, NOTES } from '../server/game.mjs';
import { Tally } from '../src/tally.js';
import { Rules } from '../mods/challenges/rules.js';
import { EGGS } from '../mods/challenges/score.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const flat = (await buildLab(newLab('flat', 'Flat', { size: 256 }))).terrain;
const drive = (fwd, back = 0, steer = 0, hand = 0) => ({ type: 'drive', fwd, back, steer, hand, dt: TICK });

// What comes from a page is not to be trusted.
{
  const hello = { game: 'K7WQ3M', name: '  A\u202eb  c ', car: 'swb', kit: 'nonsense', key: 'abcdefgh12' }, h = checkHello(hello);
  const bad = [{ ...hello, game: 'K7WQ3' }, { ...hello, game: 'K7WQ30' }, { ...hello, key: 'short' }, { ...hello, key: 7 }, null, {}].every((m) => checkHello(m) === null);
  const i = checkInput([7, 9, -3, 'x', 0.12345, [{ type: 'place', x: 0, z: 0 }, { type: 'lock', axle: 'rear', value: true }, { type: '__proto__' }, null, { type: 'start', value: 1e9 }, { type: 'recover', car: 5 }]]);
  check(h && h.name === 'A b c' && h.car === 'swb' && bad && i.n === 7 && i.axes.join() === '1,0,0,0.123' && JSON.stringify(i.commands) === '[{"type":"lock","axle":"rear","value":true},{"type":"recover"}]' && !checkInput([NaN, 0, 0, 0, 0]) && !checkInput([1, 2]) && !checkInput('x'),
    'messages: a hello and an input are cleaned, a command to put the truck anywhere is not taken, and what is no message is refused');
}

// Snapshots.
{
  const w = new World(flat), a = w.add(), b = w.add();
  w.send({ type: 'place', x: 3, z: -4, heading: 1, car: 1 });
  for (let i = 0; i < 3000; i++) { if (i % 16 === 0) w.send({ ...drive(0.6, 0, 0.3), car: 1 }); w.tick(); }
  const bytes = packSnapshot(1234, 99, -3, a.getState(), [packTruck(70000, b)]), s = readSnapshot(bytes.buffer), o = s.others[0], c = b.chassis, p = o.pose;
  const near = Math.hypot(p[1] - c.px, p[2] - c.py, p[3] - c.pz) < 1e-4 && Math.abs(p[4] * c.qx + p[5] * c.qy + p[6] * c.qz + p[7] * c.qw) > 0.99999 && Math.abs(o.motion[0] - c.vx) < 1e-5;
  check(s.tick === 1234 && s.ack === 99 && s.lead === -3 && s.state.length === a.stateSize && o.id === 70000 && p.length === poseSize(2, 4) && checkPose(p) && near && readSnapshot(new ArrayBuffer(3)) === null && readSnapshot(bytes.slice(0, 900).buffer) === null,
    `snapshots: ${bytes.length} bytes hold the own truck and another one, which comes out where it was; cut-off ones are refused`);
  const at = p.length - 2 - 8, before = { pose: p.slice(), spin: o.spin.map((x) => x.slice()) }, w0 = b.wheels[0], angle = w0.angle;
  for (let i = 0; i < 48; i++) { w.tick(); }
  const next = unroll(readSnapshot(packSnapshot(1237, 0, 0, null, [packTruck(70000, b)]).buffer).others[0], before);
  check(Math.abs((next.pose[at] - p[at]) - (w0.angle - angle)) < 0.01 && w0.angle - angle > 0.3, `snapshots: a wheel goes on turning the right way, by ${(next.pose[at] - p[at]).toFixed(2)} rad between two`);
}

/** Two trucks on the flat, each a world of its own, as the server has them. */
const pair = (put) => {
  const contacts = new TruckContacts(), worlds = [new World(flat), new World(flat)], trucks = worlds.map((w) => w.add()), entries = trucks.map((v) => contacts.add(v.chassis, v.cfg, v));
  worlds.forEach((w, i) => w.send({ type: 'place', ...put[i] }));
  contacts.solve(); contacts.solve();
  return { contacts, worlds, trucks, entries, step(n, each = () => {}) { for (let i = 0; i < n; i++) { each(i); contacts.solve(); for (const w of worlds) w.tick(); } } };
};
const push = (t, speed) => { for (const b of [t.chassis, ...t.axles.map((a) => a.body)]) b.vz += speed; for (const w of t.wheels) w.omega = speed / w.r || 0; };
const mass = VEHICLE.axles.reduce((m, a) => m + a.mass, VEHICLE.chassis.mass);
{
  const p = pair([{ x: 0, z: -12, heading: 0 }, { x: 0, z: 0, heading: 0 }]); let most = 0, up = 0;
  p.step(1000);
  p.step(5000, (i) => { if (i % 16 === 0) p.worlds[0].send(drive(0.6)); most = Math.max(most, p.entries[0].hits); up = Math.max(up, p.trucks[1].chassis.py); });
  const [a, b] = p.trucks.map((t) => t.chassis);
  check(most > 0 && b.pz > 1 && b.pz - a.pz > 3 && Number.isFinite(a.px + b.px) && Math.abs(b.py - a.py) < 0.5, `contact: a truck that drives into the back of another pushes it ${b.pz.toFixed(1)} m along, and stays ${(b.pz - a.pz).toFixed(1)} m behind its middle`);
}
{
  const p = pair([{ x: 0, z: -8, heading: 0 }, { x: 0.4, z: 8, heading: Math.PI }]); let least = 99, high = 0;
  p.step(800); push(p.trucks[0], 14); push(p.trucks[1], -14);
  p.step(3000, () => { const [a, b] = p.trucks.map((t) => t.chassis); least = Math.min(least, Math.hypot(a.px - b.px, a.pz - b.pz)); high = Math.max(high, a.py - 10, b.py - 10); });
  const fast = Math.max(...p.trucks.map((t) => Math.hypot(t.chassis.vx, t.chassis.vy, t.chassis.vz)));
  check(least > 1.5 && high < 4 && fast < 20 && p.trucks.every((t) => Number.isFinite(t.chassis.px + t.chassis.qw)), `contact: head-on at 50 km/h each, the trucks stop each other ${least.toFixed(1)} m apart and neither flies off`);
}
{
  const p = pair([{ x: 0, z: 0, heading: 0 }, { x: 0.3, z: 0.5, heading: 0 }]); let hits = 0;
  p.step(500, () => { hits += p.entries[0].hits; });
  const still = hits === 0;
  p.worlds[1].send({ type: 'place', x: 0, z: 9, heading: 0 }); p.step(200);
  p.step(4000, (i) => { if (i % 16 === 0) p.worlds[0].send(drive(0.6)); hits += p.entries[0].hits; });
  check(still && hits > 0 && p.trucks[1].chassis.pz > 9.5, 'contact: trucks put down in the same place pass through each other, and touch again once they have been apart');
}
{
  const alone = new World(flat), v = alone.add(), p = pair([{ x: 0, z: 0, heading: 0 }, { x: 60, z: 0, heading: 0 }]);
  alone.send({ type: 'place', x: 0, z: 0, heading: 0 });
  p.step(3000, (i) => { if (i % 16 === 0) { p.worlds[0].send(drive(0.7, 0, 0.2)); alone.send(drive(0.7, 0, 0.2)); } alone.tick(); });
  const A = v.getState(), B = p.trucks[0].getState();
  check(A.every((x, i) => x === B[i]) && mass > 1000, 'contact: a truck nobody touches drives to the last bit as it does alone');
}

// A game as the server runs it.
const surfaces = (await buildLab(await readLab(ROOT, 'surfaces'))).terrain;
{
  const said = [], sent = [], news = [];
  const g = new Game({ code: 'AAAAAA', terrain: surfaces, drivers: 2, say: (id, m) => said.push([id, m]), sendBytes: (id, b) => sent.push([id, readSnapshot(b.buffer)]), happened: (e) => news.push(e) });
  const who = (n) => ({ name: `D${n}`, car: 'stock', kit: '', key: `key${n}aaaaaa`, cfg: VEHICLE });
  g.join(1, who(1)); g.join(2, who(2));
  const full = g.join(3, who(3)), z = surfaces.zones[1];
  let n = 1;
  const play = (seconds, f) => { for (let i = 0; i < seconds / TICK; i++) { g.input(1, [[n, ...f(n), ...(n === 1 ? [[{ type: 'start', value: 1 }]] : [])]]); n++; g.step(); } };
  play(14, () => [0.8, 0, 0, 0]);
  const run = said.find(([, m]) => m.t === 'run')?.[1], mine = sent.filter(([id]) => id === 1);
  check(full === null && run && run.outcome === 'cleared' && run.zone === 1 && run.best && g.results.size === 1 && news.some((e) => e.type === 'run') && mine[mine.length - 1][1].ack >= n - 3 && mine[mine.length - 1][1].others.length === 1,
    `a game: a third driver finds it full, ${z.name} is cleared in ${run?.time} s on the server's clock, and everyone hears of it`);
  const d = g.drivers.get(1), x = d.vehicle.chassis;
  g.input(1, [[n - 5, 1, 0, 0, 0, [{ type: 'transfer', value: '2H' }]], [n + 1e6, 1, 0, 0, 0], [n + 1, 0.5, 0, 0, 0], 'junk', [n + 1, 0.5, 0, 0, 0]]);
  const late = d.waiting.size;
  for (let i = 0; i < 400; i++) g.step();
  check(late === 1 && d.axes.every((a) => a === 0) && d.vehicle.drive.transfer === 0, 'a game: an input that comes late is dropped but for the switch in it, one from far ahead is too, and a driver who falls silent lets go of the pedals');
  g.lose(1); for (let i = 0; i < 5 / TICK; i++) g.step();
  const at = [x.px, x.pz], back = g.join(9, who(1)), kept = back === 1 && d.vehicle.chassis === x && x.px === at[0] && g.size === 2;
  g.lose(1); for (let i = 0; i < (LINGER + 1) / TICK; i += 1) g.step();
  check(kept && g.size === 1 && said.some(([, m]) => m.t === 'left' && m.id === 1), `a game: who lost the line and comes back within ${LINGER} s gets the truck back; after that it is gone`);
  g.drivers.get(2).idle = Math.floor(IDLE / TICK); g.step(); g.step();
  check(g.size === 0 && said.some(([id, m]) => id === 2 && m.t === 'bye') && g.advance(5) === 0, 'a game: a driver who does nothing for a quarter of an hour is sent home, and an empty game does nothing');
}

// What is told of a drive (tally.js).
{
  const bare = new World(surfaces), world = new World(surfaces), v = bare.add(); world.add();
  const t = new Tally(world.vehicles[0], surfaces.zones, { now: () => 1234.4 }); let way = 0, top = 0, points = [];
  const steps = (seconds, axes) => {
    for (let i = 0; i < seconds / TICK; i++) {
      for (const w of [bare, world]) w.send(drive(...axes));
      for (let k = 0; k < TICK_STEPS; k++) { bare.tick(); world.tick(); const s = Math.hypot(v.chassis.vx, v.chassis.vz); way += s * 0.001; top = Math.max(top, s * 3.6); }
      t.step(TICK);
      if (i % 300 === 299) points.push(...t.take().route);
    }
  };
  const both = (c) => { bare.send({ ...c }); t.command(c, world.send({ ...c })); };
  steps(3, [0, 0, 0, 0]); steps(9, [0.7, 0, 0.1, 0]); steps(4, [0, 0.6, 0, 0]);
  const { totals, route } = t.take(true), far = Math.abs(totals.metres - way) / way; points.push(...route); const still = points.length;
  steps(6, [0, 0, 0, 1]); const parked = t.take(), a = v.getState(), b = world.vehicles[0].getState();
  let at = 0, apart = 0; for (let i = 4; i < points.length; i += 4) { at += points[i]; apart = Math.max(apart, Math.abs(Math.hypot(points[i + 1] - points[i - 3], points[i + 2] - points[i - 2]) / points[i] * 3.6 - points[i + 3] / 10)); }
  check(far < 0.01 && Math.abs(totals.top - top) < 0.2 && totals.seconds === 16 && totals.moving > 8 && totals.moving < 14 && a.every((x, i) => x === b[i]), `a drive: ${totals.metres} m and ${totals.top} km/h at most, as the integral of the speed has it (${way.toFixed(1)} m); the truck drives to the last bit as without`);
  check(points[0] === 0 && points[3] === -1 && still >= 28 && points.every(Number.isInteger) && apart < 25 && parked.route.length === 0 && parked.totals.metres - totals.metres < 0.5, `a drive: its way has ${still / 4} points, the first one where the truck was put, and none while it stands`);

  // Put elsewhere: that is no way driven.
  t.take(); const was = t.take().totals.metres, from = v.chassis.pz;
  both({ type: 'start', value: 3 }); steps(0.1, [0, 0, 0, 0]); const put = t.take(), z = surfaces.zones[3], last = put.route.slice(-4);
  v.chassis.px = world.vehicles[0].chassis.px += 30; v.axles.forEach((x, i) => { x.body.px += 30; world.vehicles[0].axles[i].body.px += 30; }); steps(1.2, [0, 0, 0, 0]); const unsaid = t.take();
  check(put.totals.metres - was < 0.3 && Math.abs(from - z.z) > 5 && last[3] === -1 && Math.abs(last[1] - z.x * 10) <= 1 && Math.abs(last[2] - z.z * 10) <= 1 && put.events.length === 1 && JSON.stringify(put.events[0]) === JSON.stringify({ type: 'start', at: 1234, data: { zone: 3, lane: z.name, x: Math.round(z.x * 10) / 10, z: Math.round(z.z * 10) / 10 } }) && put.totals.starts === 1
    && unsaid.route.length === 4 && unsaid.route[3] === -1 && unsaid.totals.metres - was < 0.6, 'a drive: a truck that is put at a start, or anywhere without a word, has not driven there, and its line begins anew');

  // A page that sends whatever it can, for a long time.
  const n = 20000; for (let i = 0; i < n; i++) { for (const c of [{ type: 'transfer', value: i % 2 ? '2H' : '4H' }, { type: 'recover' }, { type: 'start', value: i % 3 }, { type: 'shift', value: 1 }]) t.command(c, null); t.step(TICK); }
  const flood = t.take();
  check(flood.totals.recoveries === n && flood.totals.starts === n + 1 && flood.events.length < 150 && flood.route.length / 4 <= n * TICK * 2 + 2, `a drive: of ${4 * n} commands in ${Math.round(n * TICK)} s, ${flood.events.length} are told as events and ${flood.route.length / 4} as points; the totals count them all`);
  const g = new Tally(world.vehicles[0], surfaces.zones); for (const [c, r] of [[{ type: 'transfer', value: '4L' }, 'too-fast'], [{ type: 'transfer', value: 'junk' }, 'unknown'], [{ type: 'lock', axle: 'rear', value: false }, null], [{ type: 'lock', axle: 'rear', value: true }, null], [{ type: 'lock', axle: 'rear', value: true }, null], [{ type: 'air', value: true }, null], [{ type: 'gearbox', value: 'manual' }, null], [{ type: 'recover' }, undefined]]) g.command(c, r);
  check(g.take().events.map((e) => `${e.type} ${JSON.stringify(e.data)}`).join() === 'transfer {"value":"4L","refused":"too-fast"},lock {"axle":"rear","value":true},tyres {"down":true},gearbox {"value":"manual"}', 'a drive: switches are told when they change, and low range when it was refused');
}
{
  // A truck made of numbers, to roll over and to be thrown about.
  const c = { px: 0, py: 0, pz: 0, vx: 0, vz: 0, r11: 1 }, v = { chassis: c, drive: { transfer: 1, lockF: false, lockR: false, manual: false }, aired: false, abs: true, get upsideDown() { return c.r11 < 0.15; } }, t = new Tally(v);
  const go = (seconds, vx = 0) => { c.vx = vx; for (let i = 0; i < seconds / TICK; i++) { c.px += vx * TICK; t.step(TICK); } };
  c.r11 = -1; go(0.5); const soon = t.over; go(3); c.r11 = 0.3; go(0.5); c.r11 = -1; go(3); const once = t.over; t.command({ type: 'recover' }, null); c.r11 = 1; go(1); c.r11 = 0; go(0.4); t.command({ type: 'recover' }, null); c.r11 = 1;
  const { totals, events } = t.take();
  check(soon === 0 && once === 1 && totals.over === 2 && totals.recoveries === 2 && events.map((e) => e.type).join() === 'rolled over,recovered,rolled over,recovered', 'a drive: a truck on its roof has rolled over once, however long it lies there, and also when its driver is quick to put it right');
  for (let s = 0; s <= 20; s++) go(0.2, s); go(2, 20); const fair = t.take().totals; go(0.3, 65); go(0.1, 400); go(0.1, NaN); c.px = 3000; go(1, 0); const { totals: after, route } = t.take(true);
  check(Math.abs(fair.top - 72) < 0.1 && Math.abs(fair.metres - 82) < 2 && after.top < 90 && after.metres - fair.metres < 2 && Number.isFinite(after.metres) && route.every(Number.isInteger), `a drive: a truck thrown away at 230 km/h counts for ${(after.metres - fair.metres).toFixed(1)} m more, and for ${after.top} km/h`);
  c.vx = 0; go(1); t.seconds += 7000; go(2.1, 1); const long = t.take().route; let sum = 0; for (let i = 0; i < long.length; i += 4) sum += long[i];
  check(long.length >= 12 && long[0] <= 32767 && Math.abs(sum - 70000) < 60, 'a drive: a truck that stood for two hours has a time that fits the record');
}
{
  // The same through a game, with everything that may end a drive.
  const news = [], g = new Game({ code: 'AAAAAA', terrain: surfaces, say() {}, sendBytes() {}, happened: (e) => news.push(e) }), who = (n, more = {}) => ({ name: `D${n}`, car: 'stock', kit: '', key: `key${n}aaaaaa`, cfg: VEHICLE, ...more }), play = (s) => { for (let i = 0; i < s / TICK; i++) g.step(); };
  g.join(1, who(1)); g.join(2, who(2)); g.join(3, who(3)); g.join(4, who(4));
  g.input(1, [[1, 1, 0, 0, 0, [{ type: 'start', value: 1 }, { type: 'recover' }]]]); play(0.5); g.tell();
  const first = news.splice(0); g.join(5, who(1)); g.lose(1, 1); const kept = g.drivers.get(1).gone === 0; g.lose(1, 5); const lost = g.drivers.get(1).gone > 0; g.lose(2); g.drivers.get(4).idle = 1e6;
  play(1); const seconds = g.drivers.get(2).tally.seconds; g.join(6, who(3, { kit: 'lift-5' })); play(LINGER); g.leave(6);
  const ends = news.filter((e) => e.type === 'left').map((e) => `${e.id} ${e.why}`).sort().join(), told = [1, 2, 3, 4, 6].every((id) => { const l = news.filter((e) => e.id === id); return l.at(-1).type === 'left' && l.at(-2).type === 'tally'; });
  check(first.length === 4 && first[0].type === 'tally' && first[0].events.map((e) => e.type).join() === 'start,recovered' && kept && lost && Math.abs(seconds - 0.5) < 0.02 && ends === '1 line lost,2 line lost,3 other vehicle,4 idle,6 left' && told && g.size === 0, `a game: it tells what each driver did, last of all when they leave, and why they left (${ends}); the line of a page that was taken over is no loss`);
  {
    // The line drops for a moment, three times, at speed: the truck rolls on, and what is driven before and after counts in full.
    const told = [], h = new Game({ code: 'AAAAAA', terrain: flat, say() {}, sendBytes() {}, happened: (e) => told.push(e) }); let way = 0, top = 0, here = 0; h.join(1, who(1)); const d = h.drivers.get(1), c = d.vehicle.chassis, ends = () => told.filter((e) => e.type !== 'run').map((e) => e.why || e.totals.seconds);
    for (let i = 0; i < 10 / TICK; i++) { const t = i % 125; if (i > 240 && i < 600) { if (t === 0) h.lose(1); if (t === 8) h.join(9 + i, who(1)); } if (!d.gone) { h.input(1, [[d.next, 1, 0, 0, 0]]); here++; } h.step(); if (!d.gone) { const s = Math.hypot(c.vx, c.vz); way += s * TICK; top = Math.max(top, s * 3.6); } }
    h.join(5000, who(1, { other: true })); const mine = ends(), speed = Math.hypot(c.vx, c.vz) * 3.6; h.step(); h.leave(1); const [a, , b] = told, { totals } = a;
    check(top > 60 && Math.abs(totals.metres - way) / way < 0.02 && Math.abs(totals.top - top) < 0.2 && Math.abs(totals.seconds - here * TICK) < 0.11 && a.route.filter((x, i) => i % 4 === 3 && x === -1).length === 4, `a game: a line that drops at ${top.toFixed(0)} km/h costs the drive nothing but the time away (${totals.metres} m of ${way.toFixed(1)})`);
    check(mine.length === 2 && mine[1] === 'other account' && b.totals.seconds < 0.1 && b.totals.metres < 2 && Math.abs(b.totals.top - speed) < 2 && told.at(-1).why === 'left', 'a game: somebody else at the same page gets the truck, and a drive of their own');
  }
  const quiet = new Game({ code: 'AAAAAA', terrain: surfaces, record: false, say() {}, sendBytes() {}, happened: (e) => news.push(e) }); news.length = 0; quiet.join(1, who(1)); quiet.step(); quiet.tell(); const none = news.length;
  const odd = new Game({ code: 'AAAAAA', terrain: surfaces, say() {}, sendBytes() {}, happened: (e) => news.push(e) }); odd.join(1, who(1)); odd.drivers.get(1).tally.step = () => { throw new Error('broken'); }; odd.step(); odd.step(); odd.tell();
  check(none === 0 && news.length === 1 && news[0].type === 'trouble' && news[0].stack.includes('Error: broken') && odd.tick === 2 && odd.size === 1, 'a game: with nothing to be recorded nothing is told, and a tally that breaks does not end the game, but is told of once');
}

// A game with mods has their rules on every driver's world, where they see what the server sees. They look on: the trucks drive to the same state with them.
{
  const steps = (await buildLab(await readLab(ROOT, 'steps'))).terrain, who = (n) => ({ name: `D${n}`, car: 'stock', kit: '', key: `key${n}aaaaaa`, cfg: VEHICLE });
  const game = (rules) => { const news = [], g = new Game({ code: 'AAAAAA', terrain: steps, rules, say() {}, sendBytes() {}, happened: (e) => news.push(e) }); g.join(1, who(1)); g.join(2, who(2)); return { g, news }; };
  const play = (g, from, ticks, axes = () => [1, 0, 0, 0]) => { for (let n = from; n < from + ticks; n++) { for (const id of g.drivers.keys()) g.input(id, [[n, ...axes(id), ...(n === 1 ? [[{ type: 'start', value: id === 1 ? 3 : 0 }, { type: 'transfer', value: '4H' }]] : [])]]); g.step(); } };
  const state = (g) => [...g.drivers.values()].map((d) => [...d.vehicle.getState()].join()).join(';'), of = (news, type) => news.filter((e) => e.type === type);
  let steps1 = 0; const heard = [], watch = () => ({ step() { steps1++; }, message(m) { heard.push(m); if (m === 'throw') throw new Error('the rules broke'); } });
  const bare = game([]), ruled = game([['challenges', (w) => new Rules(w)], ['watch', watch]]);
  play(bare.g, 1, 600); play(ruled.g, 1, 600);
  const notes = of(ruled.news, 'note'), mine = notes.filter((e) => e.id === 1), end = mine.find((e) => e.data.type === 'end'), eggs = mine.slice(0, mine.indexOf(end)).filter((e) => e.data.type === 'egg');   // the first attempt: after the finish the truck goes on to the edge of the pad, and is put back at the first start
  check(state(bare.g) === state(ruled.g) && steps1 === 2 * 600 * TICK_STEPS && bare.g.drivers.get(1).world.mods.length === 0 && !of(bare.news, 'note').length && notes.every((e) => e.mod === 'challenges') && eggs.length > 0 && end?.data.cleared === true && end.data.lane === 3 && end.data.eggs === eggs.at(-1).data.eggs && end.data.eggs <= 3,
    `rules: with the rules of its mods on every truck, a game drives two trucks to the same state to the last bit in ${600 * TICK_STEPS / 1000} s, and tells what they noted of each (flat out over the 50 cm step: ${eggs.length} knocks, ${end?.data.eggs} eggs left at the finish); a game without mods has no rules on its trucks and tells nothing more`);

  // What a mod's part on the main thread has for its rules reaches those of one driver. Rules that throw come off the whole game, once, and the trucks drive on as without.
  ruled.g.rule(2, 'watch', { hello: 2 }); ruled.g.rule(9, 'watch', 'nobody'); ruled.g.rule(2, 'none', 'no such mod'); const reached = JSON.stringify(heard) === '[{"hello":2}]';
  ruled.news.length = 0; ruled.g.rule(1, 'watch', 'throw'); const was = steps1; play(bare.g, 601, 120); play(ruled.g, 601, 120); ruled.g.join(3, who(3));
  const failed = of(ruled.news, 'rules failed'), left = [...ruled.g.drivers.values()].map((d) => d.world.mods.map((m) => m.id).join()).join(';');
  check(reached && failed.length === 1 && failed[0].mod === 'watch' && failed[0].why === 'the rules broke' && failed[0].stack.includes('online.test.mjs') && steps1 === was && left === 'challenges;challenges;challenges' && state(bare.g) === [...ruled.g.drivers.values()].slice(0, 2).map((d) => [...d.vehicle.getState()].join()).join(';'),
    `rules: a message reaches the rules of one mod on one driver's world; rules that throw are taken off every truck of the game and off whoever joins later, which is told once (${failed[0]?.why}), and the other mod and the trucks go on`);
  ruled.g.dropRules('challenges'); const off = [...ruled.g.drivers.values()].every((d) => !d.world.mods.length) && !ruled.g.rules.length;

  // What the rules note crosses to another thread, so it has to be plain data, and not much of it.
  const noting = (what) => { const { g, news } = game([['noisy', (w) => ({ step() { what(w); } })], ['quiet', () => ({ step() {} })]]); g.step(); g.step(); return { why: of(news, 'rules failed').map((e) => `${e.mod}: ${e.why}`).join(), notes: of(news, 'note'), left: g.drivers.get(1).world.mods.map((m) => m.id).join() }; };
  const ring = {}; ring.ring = ring; let once = 0;
  const fine = noting((w) => { if (w.step === 3) w.note('noisy', { n: 1, list: [1, 'a', null], fn() {} }); }), many = noting((w) => { for (let i = 0; i < 3; i++) w.note('noisy', i); }), long = noting((w) => { if (!once++) w.note('noisy', 'x'.repeat(NOTE)); }), round = noting((w) => { if (w.step === 3) w.note('noisy', ring); });
  check(off && fine.why === '' && fine.notes.length === 2 && JSON.stringify(fine.notes[0]) === '{"type":"note","id":1,"mod":"noisy","data":{"n":1,"list":[1,"a",null]}}' && fine.left === 'noisy,quiet'
    && [many, long, round].every((x) => x.left === 'quiet' && x.why.startsWith('noisy: They noted') && x.why.split('noisy:').length === 2) && many.why.includes(`more than ${NOTES} things`) && many.notes.length === NOTES && long.why.includes(`${NOTE + 2} characters`) && round.why.includes('no plain data'),
    `rules: what they note is passed on as plain data. Rules that note more than ${NOTES} things of a truck in a tick, more than ${NOTE} characters at once, or something that is no plain data are taken off the game, and it is told why (${[many, long, round].map((x) => x.why.slice(7)).join(' | ')})`);
}

/**
 * Pages on a line that takes `lag` seconds each way, and up to `jitter` more. While still(now) answers true the line stands
 * still: nothing arrives, and what was held comes at once afterwards, in order. A driver may bring use(world), for the rules
 * of a game mod: it is called with the page's world once its truck is in it, before the game. cfg: a driver's vehicle, if it
 * is not the stock truck. see(v, now, page, g), if a driver brings it, is called every frame with each other truck as that
 * driver's page draws it: replayed by its Ghost, then brought forward, as src/render/others.js does it.
 */
function online(terrain, lag, jitter, drivers, seconds, each = () => {}, still = () => false, rules = {}) {
  let now = 0, seed = 7; const wire = [], order = new Map(), pages = new Map(), cfgOf = (id) => drivers[id - 1].cfg || VEHICLE;
  const random = () => { seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; };
  const post = (line, fn) => { const at = Math.max(now + lag + random() * jitter, order.get(line) || 0); order.set(line, at); wire.push([at, fn]); };
  const g = new Game({ code: 'AAAAAA', terrain, ...rules, say: (id, m) => { for (const p of pages.values()) if (!id || id === p.id) post(`to ${p.id}`, () => p.hear(m)); }, sendBytes: (id, b) => post(`to ${id}`, () => pages.get(id).snapshot(readSnapshot(b.buffer))) });
  drivers.forEach((d, i) => {
    const id = i + 1, w = new World(terrain, { ...ENV, tuning: rules.tuning || ENV.tuning }); w.damage = !!rules.damage; w.add(cfgOf(id)); if (d.use) d.use(w);
    const meet = (other) => { page.p.meet(other, cfgOf(other)); if (d.see) page.ghosts.set(other, new Ghost(new Vehicle(terrain, cfgOf(other)))); };
    const page = { id, w, p: new Predictor(w, (m) => post(`from ${id}`, () => g.input(id, m.l))), jumps: 0, ghosts: new Map(), hear(m) { if (m.t === 'welcome') { page.p.start(m.tick, lag * 2); for (const q of m.peers) meet(q.id); } else if (m.t === 'peer' && m.id !== id) meet(m.id); d.hear?.(m, now); },
      snapshot(s) { page.p.snapshot(s); for (const o of s.others) page.ghosts.get(o.id)?.push(o.pose, now); } };
    pages.set(id, page); g.join(id, { name: 'x', car: 'stock', kit: '', key: `page${id}aaaaaa`, cfg: cfgOf(id) });
    if (d.put) g.drivers.get(id).world.send({ type: 'place', ...d.put });
  });
  const dt = 1 / 60;
  for (let k = 0; k < seconds * 60; k++) {
    now += dt; wire.sort((a, b) => a[0] - b[0]);
    while (wire.length && wire[0][0] <= now && !still(now)) wire.shift()[1]();
    g.advance(now);
    drivers.forEach((d, i) => { const page = pages.get(i + 1), c = page.p.v.chassis, was = [c.px, c.pz]; page.p.frame(dt, d.drive(now, page)); if (now > 3) page.jumps = Math.max(page.jumps, Math.abs(Math.hypot(c.px - was[0], c.pz - was[1]) - Math.hypot(c.vx, c.vz) * dt)); for (const [other, ghost] of page.ghosts) if (ghost.apply(now)) { page.p.bring(other, ghost.v, ghost.dt); d.see(ghost.v, now, page, g); } });
    if (k === 180) for (const p of pages.values()) p.p.stats.most = p.p.stats.corrections = 0;
    each(now, g, pages);
  }
  return { g, pages };
}
{
  let ahead = 0;
  const { g, pages } = online(flat, 0.05, 0.015, [{ drive: (t, page) => { if (Math.abs(t - 5) < 0.009) page.p.send({ type: 'transfer', value: '2H' }); if (Math.abs(t - 7) < 0.009) page.p.send({ type: 'recover' }); return [0.5, 0, Math.sin(t) * 0.4, 0]; } }], 10, (now, game, all) => { ahead = all.get(1).p.next - game.drivers.get(1).next; });
  const { p } = pages.get(1);
  check(p.stats.corrections === 0 && ahead > 3 && ahead < 16 && g.drivers.get(1).vehicle.drive.transfer === 0, `prediction: alone, over a line of 100 to 130 ms, the page drives ${ahead} ticks ahead and is never corrected, switches included`);
}
{
  const { pages, g } = online(flat, 0.06, 0.02, [{ put: { x: 0, z: 0, heading: Math.PI / 2 }, drive: () => [0, 0, 0, 0] }, { put: { x: 0.3, z: -16, heading: 0 }, drive: (t) => [t < 3.5 ? 0 : 0.7, 0, 0, 0] }], 9);
  const [a, b] = [...pages.values()], moved = g.drivers.get(1).vehicle.chassis.pz;
  check(moved > 1 && Math.max(a.p.stats.most, b.p.stats.most) < 0.25 && Math.max(a.jumps, b.jumps) < 0.2, `prediction: one truck rams another over a line of 120 to 160 ms. Both pages foresee it: they are ${(100 * Math.max(a.p.stats.most, b.p.stats.most)).toFixed(0)} cm out at most, and no picture jumps by more than ${(100 * Math.max(a.jumps, b.jumps)).toFixed(0)} cm`);
}
{
  let shoved = false, before = 0;
  const { pages } = online(flat, 0.05, 0.01, [{ drive: () => [0.4, 0, 0, 0] }], 8, (now, g, all) => {
    if (!shoved && now > 5) { shoved = true; push(g.drivers.get(1).vehicle, 4); before = all.get(1).p.stats.corrections; }   // something only the server knows of
  });
  const page = pages.get(1), { p } = page;
  check(before === 0 && p.stats.corrections > 0 && p.stats.corrections < 12 && page.jumps < 0.2 && Math.hypot(...p.off) < 0.02, `prediction: what only the server knew of is taken over (${p.stats.corrections} corrections, ${(p.stats.most * 100).toFixed(0)} cm at most), and the picture glides there`);
}
// The rules of a game mod are called for the page's own steps, not for the ticks that a correction drives again. Challenges breaks eggs by the
// change of speed between two steps, so it has to be told that the truck was moved (World.moved), or the correction would count as a knock.
{
  class Deaf extends Rules { event(e) { if (e.type !== 'moved') super.event(e); } }   // rules that are not told: what they lose shows that the line corrects hard enough to break an egg
  // The page waits 3.5 s, so that every correction of its drive is counted, then drives off the first start of the Surfaces lab flat out, brakes fully at 40 km/h,
  // and holds the handbrake once it stands: `back` held on would drive it backwards. stall: seconds for which the line stands still from the moment the brake goes on.
  const stop = (stall) => {
    let rules, deaf, braked = 0, stood = false, threw = '', driving = false, told = 0;
    const { pages } = online(surfaces, 0.05, 0.01, [{
      use: (w) => {
        const failed = (e) => { threw = e.message; }; rules = w.use('challenges', new Rules(w), failed); deaf = w.use('deaf', new Deaf(w), failed);
        w.use('count', { event: (e) => { if (e.type === 'moved' && driving) told++; } });   // how often the rules are told of a move while the truck drives: once for every correction, and not for a snapshot that found the truck where the server has it
      },
      drive: (t, page) => {
        const c = page.p.v.chassis, kmh = Math.hypot(c.vx, c.vz) * 3.6;
        if (t < 3.5) return [0, 0, 0, 0];
        driving = true;
        if (!braked && kmh >= 40) braked = t;
        if (braked && kmh < 0.5) stood = true;
        return stood ? [0, 0, 0, 1] : braked ? [0, 1, 0, 0] : [1, 0, 0, 0];
      },
    }], 9, undefined, (now) => braked > 0 && now < braked + stall);
    // Rules that threw and were taken off, or whose attempt is not on a timed lane and running, break no egg whatever happens: then nothing was counted, and `why` says so.
    const a = rules.attempt(0), counted = !threw && stood && a.lane >= 0 && a.on;
    const why = counted ? '' : threw ? `. Rules threw "${threw}" and were taken off, so no egg was counted: put that right first` : '. The truck did not come to a stand on a timed lane, so no egg was counted: give this check a timed lane on which it reaches 40 km/h and stands again before the 9 s are over';
    return { corrections: pages.get(1).p.stats.corrections, told, counted, why, broken: EGGS - a.eggs, unheard: EGGS - deaf.attempt(0).eggs };
  };
  const calm = stop(0), late = stop(0.3);
  const often = (r) => (r.told > r.corrections ? ". Predictor.snapshot may tell the world of a move only on the path that took the server's state over, not when the server's truck was this one" : r.told < r.corrections ? ". Predictor.snapshot has to tell the world of a move each time it took the server's state over" : '');
  check(calm.counted && calm.corrections === 0 && calm.told === 0 && calm.broken === 0, `prediction: with the rules of Challenges on, the page stops from 40 km/h over a line of 100 to 120 ms without being corrected, the rules are told of no move, and no egg breaks (${calm.corrections} corrections, ${calm.told} moves told, ${calm.broken} broken)${calm.why || often(calm)}`);
  const todo = late.broken > calm.broken ? ". Predictor.snapshot has to tell the world that it moved the truck (World.moved), and the rules have to take the truck's speed from there" : late.broken || late.unheard ? '' : '. A line that breaks no egg shows nothing here: let it stand still for longer';
  check(late.counted && late.corrections > 0 && late.told === late.corrections && late.unheard > 0 && late.broken === 0, `prediction: when the line stands still for 0.3 s as the brake goes on, the page is corrected ${late.corrections} times and the rules are told of ${late.told} moves. That costs rules that are not told of them ${late.unheard} eggs, and the rules of Challenges ${late.broken || 'none'}${late.why || todo || often(late)}`);
}

// Damage. The page breaks its truck at once, and the server has the last word: both have to come to the same.
const field = (f, surf = SURF.DIRT) => Object.assign(analyticGround(f, surf), { zones: [], half: 0 }), bits = (v) => v.damage.broken, wears = (v) => PARTS.map((_, i) => v.damage.wear(i)), names = (b) => PARTS.filter((_, i) => b >> i & 1).map((p) => p.name).join(', ') || 'nothing';
{
  const ledge = field((x, z) => (z < 70 ? 0 : z < 70.05 ? (z - 70) * 10 : 0.5), SURF.ASPHALT), broke = [];
  const { g, pages } = online(ledge, 0.05, 0.015, [{ put: { x: 0, z: 0, heading: 0 }, drive: (t, page) => { for (const e of page.w.events.splice(0)) if (e.type === 'broke') broke.push(e.part.id); return page.p.v.chassis.pz < 90 ? [1, 0, 0, 0] : [0, 0, 0, 1]; } }], 18, undefined, undefined, { damage: true });
  // At the end, where it stands: before that the page is some ticks ahead, and its truck has met what the server's has not.
  const real = g.drivers.get(1).vehicle, mine = pages.get(1).p.v, { corrections } = pages.get(1).p.stats, worst = Math.max(...wears(mine).map((w, i) => Math.abs(w - wears(real)[i])));
  check(bits(real) && bits(mine) === bits(real) && worst < 0.02 && corrections === 0 && broke.length === new Set(broke).size && PARTS.every((p, i) => !(bits(real) >> i & 1) || broke.includes(p.id)), `damage: a truck hits a 50 cm step at speed over a line of 100 to 130 ms. Page and server agree on what broke (${names(bits(real))}), without a correction, the page says each part once, and the rest is as worn on both to within ${(worst * 100).toFixed(1)} %`);
}
{
  // What only the server saw, on a truck that stands still, where nothing else differs. Then R, on the page.
  const ground = field(() => 0), seen = {}, at = (now, t) => Math.abs(now - t) < 0.0084;
  const { g, pages } = online(ground, 0.05, 0.01, [{ put: { x: 0, z: 0, heading: 0 }, drive: (now, page) => { if (at(now, 8)) page.p.send({ type: 'recover' }); return [now > 8 ? 1 : 0, 0, 0, 0]; } }], 15, (now, game, all) => {
    const v = game.drivers.get(1).vehicle, D = v.damage, m = all.get(1).p.v;
    if (at(now, 4)) { D.state[ENGINE] = 0.3; D.refresh(); } if (at(now, 4.5)) seen.worn = m.damage.wear(ENGINE);
    if (at(now, 5)) { D.state[WHEEL + 1] = 1; D.refresh(); } if (at(now, 5.5)) seen.off = m.wheels[1].off;
    if (at(now, 8.5)) { seen.mended = [bits(m), bits(v)]; seen.wait = [m.recovery.wait, v.recovery.wait]; } if (at(now, 12.5)) seen.held = [m.chassis.pz, v.chassis.pz];
  }, undefined, { damage: true });
  const away = [pages.get(1).p.v.chassis.pz, g.drivers.get(1).vehicle.chassis.pz];
  check(Math.abs(seen.worn - 0.3) < 1e-6 && seen.off && seen.mended.join() === '0,0' && Math.abs(seen.wait[0] - seen.wait[1]) < 0.25 && seen.wait[1] > 4 && Math.max(...seen.held.map(Math.abs)) < 0.6 && Math.min(...away) > 3 && Math.abs(away[0] - away[1]) < 2, `damage: what only the server saw the page takes over within half a second, a worn engine as well as a wheel that is off. R repairs the truck on both, which hold it for ${seen.wait[1].toFixed(1)} s more half a second later, and then it drives`);
}
{
  // Recovered from the top of a rock, without damage in the game: page and server each look for a place, and have to find the same.
  const ground = field((x, z) => 0.75 * Math.exp(-(((x * x + z * z) / 0.18) ** 2)) + 0.05 * Math.sin(1.3 * x) * Math.sin(0.9 * z)), seen = {}, at = (now, t) => Math.abs(now - t) < 0.0084;
  const { g, pages } = online(ground, 0.05, 0.01, [{ put: { x: 0, z: 0, heading: 0.3 }, drive: (now, page) => { if (at(now, 5) || at(now, 5.3)) (seen.said ??= []).push(page.p.send({ type: 'recover' })); return [now > 5 ? 1 : 0, 0, 0, 0]; } }], 9, (now, game, all) => {
    const v = game.drivers.get(1).vehicle, m = all.get(1).p.v, c = v.chassis, d = m.chassis;
    if (at(now, 4.9)) { seen.from = [c.px, c.pz]; seen.before = all.get(1).p.stats.corrections; }
    if (at(now, 5.7)) { seen.gap = Math.hypot(c.px - d.px, c.py - d.py, c.pz - d.pz); seen.far = Math.hypot(c.px - seen.from[0], c.pz - seen.from[1]); seen.wait = [v.recovery.wait, m.recovery.wait]; seen.after = all.get(1).p.stats.corrections; }
  });
  const away = [pages.get(1).p.v.chassis, g.drivers.get(1).vehicle.chassis].map((c) => Math.hypot(c.px, c.pz));
  check(seen.far > 0.4 && seen.far < 2.5 && seen.gap < 0.02 && seen.said.join() === ',recovering' && seen.wait.every((w) => w > 0.1 && w < 0.5) && seen.after === seen.before && Math.min(...away) > 4, `recovery: a truck on a rock is put ${seen.far.toFixed(1)} m away by page and server alike, to within ${(seen.gap * 1000).toFixed(1)} mm and without a correction, and after a second it drives on`);
}
{
  // What the others are told, by a game: once for each change, and whoever comes later too.
  const said = [], make = (damage, tuning) => new Game({ code: 'AAAAAA', terrain: field(() => 0), damage, tuning, say: (id, m) => said.push([id, m]), sendBytes() {} }), who = (n) => ({ name: `D${n}`, car: 'stock', kit: '', key: `key${n}aaaaaa`, cfg: VEHICLE }), of = (id) => said.filter(([to, m]) => m.t === 'damage' && (!id || to === id)).map(([, m]) => m);
  const g = make(true); g.join(1, who(1)); g.join(2, who(2)); const D = g.drivers.get(1).vehicle.damage, run = (s) => { for (let i = 0; i < s / TICK; i++) g.step(); };
  run(1); const quiet = of().length; D.state[WHEEL] = 1; D.refresh(); run(1); const once = of(2), own = of(1).length; g.join(3, who(3)); const late = said.filter(([to, m]) => to === 3 && m.t === 'welcome')[0][1].peers, first = said.filter(([to, m]) => to === 2 && m.t === 'peer').at(-1)[1];
  for (let i = 0; i < 2 / TICK; i++) { D.state[BODY] = Math.min(0.9, i * TICK * 0.45); g.step(); } const often = of(2).length - once.length; said.length = 0; D.state[SPRING] = 1; g.step(); g.step(); g.step(); const now = of(2).length; g.drivers.get(1).world.send({ type: 'recover' }); run(1); const back = of(2).slice(now);
  check(quiet === 0 && once.length === 1 && own === 0 && once[0].id === 1 && once[0].d[WHEEL] === 100 && checkDamage(once[0].d) && late.find((p) => p.id === 1).d[WHEEL] === 100 && !late.find((p) => p.id === 2).d && !first.d && often > 3 && often <= 2 / DAMAGE_EVERY + 2 && now === 1 && back.length === 1 && back[0].d.length === 0,
    `damage: the others hear once that a wheel is off and once that it is repaired, and whoever comes later finds it so; of a body that is worn more and more they hear ${often} times in two seconds, and its own driver nothing`);
  said.length = 0; const plain = make(false), old = make(undefined); for (const x of [plain, old]) { x.join(1, who(1)); x.join(2, who(2)); const v = x.drivers.get(1).vehicle; v.damage.load(WHEEL, 1e7); v.chassis.py += 6; for (const a of v.axles) a.body.py += 6; for (let i = 0; i < 3 / TICK; i++) x.step(); }
  const sizes = [g, plain, old].map((x) => x.drivers.get(1).state.length);
  check(!of().length && plain.drivers.get(1).vehicle.damage.worst === 0 && sizes[0] > sizes[1] && sizes[1] === new World(flat).add().stateSize && sizes[2] === sizes[1], `damage: a game without it says nothing of it, a fall of 6 m does nothing, and its snapshots are as long as ever (${sizes[1]} numbers a truck, and ${sizes[0]} with damage)`);
  const weak = make(true, tuned({ 'damage.wheel.from': 7000, 'damage.wheel.takes': 50 }).numbers), firm = make(true), drop = (x) => { x.join(1, who(1)); const v = x.drivers.get(1).vehicle; v.chassis.py += 0.8; for (const a of v.axles) a.body.py += 0.8; for (let i = 0; i < 2 / TICK; i++) x.step(); return bits(v) & 15; };
  check(drop(weak) === 15 && drop(firm) === 0, 'damage: a game goes by the numbers it was made with');
}
{
  // What is sent, and a truck that is only drawn made to look like it.
  const a = new Vehicle(flat), b = new Vehicle(flat), g = new Ghost(b); a.damage.on = true; const none = packDamage(a); a.damage.state[WHEEL + 2] = 1; a.damage.state[STEERING] = 0.999; a.damage.state[BODY] = 0.5; a.damage.state[PARTS.length + 1] = 0.17; a.damage.refresh(); const d = packDamage(a); applyDamage(b, JSON.parse(JSON.stringify(d)));
  const same = bits(b) === bits(a) && b.wheels[2].off && Math.abs(b.damage.dent(1) - 0.17) < 1e-9 && !(bits(b) >> STEERING & 1); applyDamage(b, []); const whole = !b.wheels[2].off && !b.damage.on && b.damage.worst === 0;
  const bad = [null, 'x', [1], new Array(23).fill(-1), new Array(23).fill(101), new Array(23).fill(0.5), new Array(23).fill(NaN), { length: 0 }].every((x) => checkDamage(x) === null), h = new Harm(), news = [h.news(a, 0), h.news(a, 1)];
  g.push([0, ...new Array(21).fill(0).map((_, i) => (i % 7 === 6 ? 1 : 0)), 0, 0, 0, 0, 0, 0, 0, 0, 800, 0], 0); g.push([0.05, ...new Array(21).fill(0).map((_, i) => (i % 7 === 6 ? 1 : i % 7 === 2 ? 0.5 : 0)), 1, 1, 1, 1, 0, 0, 0, 0, 800, 0], 0.05); g.apply(0.15);
  check(none.length === 0 && d.length === 23 && d[STEERING] === 99 && same && whole && bad && news[0].join() === d.join() && news[1] === null && Math.abs(b.chassis.vz - 10) < 1e-6 && Math.abs(b.wheels[0].omega - 20) < 1e-6, 'damage: what is told of it makes another truck look the same, nearly broken is not broken, nonsense is refused, and a wheel that comes off a truck that is only drawn has its speed from the poses');
}

// Another truck near this page's is drawn where it is expected to be now, and rides the ground there (Predictor.bring).
const DEG = 180 / Math.PI, G = new Float64Array(3), A = new Float64Array(3), B = new Float64Array(3);
/** How far a wheel is above its seat, the lowest its middle can be where it is, in centimetres. The ground is felt every 14 mm along the tread, finer than the page does it. */
const above = (v, w) => {
  const b = v.axles[w.axle].body, R = v.cfg.tire.radius, way = Math.atan2(b.r02, b.r22) + w.steer, [x, y, z] = b.toWorld(w.lx, 0, 0, A); let seat = -Infinity;
  for (let i = -30; i <= 30; i++) { const s = R * i / 30; v.terrain.probe(x + s * Math.sin(way), z + s * Math.cos(way), G); seat = Math.max(seat, G[0] + Math.sqrt(R * R - s * s)); }
  return 100 * (y - seat);
};
/** What is measured of a truck, drawn or driven: the height of its body (cm) and its tilt (degrees), its wheels above their seats, and its springs past a flat bump stop or the end of their damper (cm, below 0 while they are within). */
const measured = (v) => ({ y: 100 * v.chassis.py, pitch: v.pitch * DEG, roll: v.roll * DEG, wheels: v.wheels.map((w) => above(v, w)),
  springs: v.axles.flatMap((ax) => ax.struts.map((s) => { const [x, y, z] = v.chassis.toWorld(s.cx, s.cy, s.cz, A), b = ax.body.toWorld(s.bx, s.by, s.bz, B), l = Math.hypot(x - b[0], y - b[1], z - b[2]); return 100 * Math.max(s.bump - v.cfg.strut.hardAt - l, l - s.max); })) });
/**
 * A parked page draws a truck that somebody else drives past it, from `put` to `goal` and no faster than `kmh`. shove: how fast it is thrown forward
 * at 1 s, m/s, to save it the way it needs to get there. drive(t, page), if given, drives it instead. brakes: it
 * also brakes to keep to that speed. hill(z): on an even hill, how high its surface is; the height of a body then counts from there. Returns what the page drew while that truck was up to 16 m away, which is more than the page
 * brings it forward from, and the server's truck at the same moments: two lists of what `measured` gives, with the tick. What was drawn within 8 m has
 * `off` and `turned` as well: how far it was from the body that can be bumped into, seen from above, in centimetres, and how far turned from it, in degrees.
 */
function pass(terrain, { park, put, goal, kmh, seconds, cfg, shove = 0, drive, brakes, hill }) {
  const drawn = [], all = [], seen = (v) => { const m = measured(v); if (hill) m.y -= 100 * hill(v.chassis.pz); return m; }; let shoved = !shove;
  online(terrain, 0.05, 0.015, [
    { put: park, drive: () => [0, 0, 0, 0], see(v, now, { p }, g) {
      const o = p.others.get(2).body, c = p.v.chassis, d = v.chassis, far = Math.hypot(o.px - c.px, o.py - c.py, o.pz - c.pz);
      if (now > 1 && far < 16) drawn.push({ tick: p.next + p.over / TICK + g.tick - g.drivers.get(1).next, off: far < 8 ? [100 * Math.hypot(d.px - o.px - o.vx * p.over, d.pz - o.pz - o.vz * p.over)] : [], turned: far < 8 ? [DEG * Math.abs(Math.atan2(d.r02 * o.r22 - d.r22 * o.r02, d.r02 * o.r02 + d.r22 * o.r22))] : [], ...seen(v) });
    } },
    { put, cfg, drive: drive || ((t, { p }) => { const d = steer(p.v, { goal }, { throttle: 0.7, cap: kmh }, t), over = brakes ? p.v.speed * 3.6 - kmh : 0; return [over > 0 ? 0 : d.fwd, Math.max(0, Math.min(1, over / 8)), d.steer, 0]; }) },
  ], seconds, (now, g) => {
    const v = g.drivers.get(2).vehicle, { r02, r12, r22 } = v.chassis;
    if (!shoved && now > 1) { shoved = true; for (const b of [v.chassis, ...v.axles.map((a) => a.body)]) { b.vx += r02 * shove; b.vy += r12 * shove; b.vz += r22 * shove; } for (const w of v.wheels) w.omega = shove / v.cfg.tire.radius; }
    all.push({ tick: g.tick, ...seen(v) });
  });
  return { drawn, real: all.filter((m) => drawn.length && m.tick >= drawn[0].tick && m.tick <= drawn[drawn.length - 1].tick) };
}
const span = (list, key) => { const l = list.flatMap((m) => m[key]); return [Math.min(...l), Math.max(...l)]; }, said = ([a, b]) => `${a.toFixed(0)} to ${b.toFixed(0)}`;
/** The most something changes in a frame of 1/60 s. */
const step = (list, key) => Math.max(...list.slice(1).map((m, i) => Math.abs(m[key] - list[i][key]) / Math.max(1, (m.tick - list[i].tick) * TICK * 60)));
/** What a pass shows, as text, with what is wrong with it. loose: its wheels leave the ground or stand in a bank, so how far they are above it says nothing. sway: degrees of roll a frame that are let pass. */
function judged({ drawn, real }, { loose, sway = 0.2 } = {}) {
  const by = drawn.filter((m) => m.off.length).length;
  if (by < 30 || !real.length) return { ok: false, text: `it was within 8 m for ${by} frames only, so nothing was measured: let it pass closer or slower` };
  const [lo, hi] = span(drawn, 'wheels'), [low, high] = span(real, 'wheels'), past = span(drawn, 'springs')[1], off = span(drawn, 'off')[1], turned = span(drawn, 'turned')[1], [up, pitch, roll] = ['y', 'pitch', 'roll'].map((k) => [step(drawn, k), step(real, k)]), wrong = [];
  if (!loose && (lo < low - 3 || hi > high + 3)) wrong.push('Its wheels sink into the ground or float over it: Predictor.bring has to take them to the ground where the truck is drawn, and the whole truck along with a slope');
  if (up[0] > 1.5 * up[1] + 0.3 || pitch[0] > 1.5 * pitch[1] + 0.1 || roll[0] > 1.5 * roll[1] + sway) wrong.push('Its body jerks: it has to follow the axles softly, on its springs, an axle in the air has to hang on them, and a wheel must not go up a bank that stops the truck (rideOn in src/predict.js)');
  if (past > Math.max(0, span(real, 'springs')[1]) + 1) wrong.push('Its springs are drawn past their ends: the body has to give way at a flat bump stop, and an axle hangs no lower than its struts let it');
  if (off > 3) wrong.push('It is drawn elsewhere than where it is bumped into: bring() has to take it all the way to the body that contacts use');
  if (turned > 3) wrong.push('It is turned away from the body it is bumped into: bring() has to turn it to the heading of that one');
  return { ok: !wrong.length, text: `${loose ? '' : `its wheels are drawn ${said([lo, hi])} cm above the ground under them (on the true truck ${said([low, high])}); `}from frame to frame its body moves by at most ${up[0].toFixed(1)} cm up or down, ${pitch[0].toFixed(1)}° in pitch and ${roll[0].toFixed(1)}° in roll (the true one's by ${up[1].toFixed(1)} cm, ${pitch[1].toFixed(1)}° and ${roll[1].toFixed(1)}°); its springs are drawn ${past > 0 ? `${past.toFixed(1)} cm past their ends at most` : `within their travel, ${(-past).toFixed(1)} cm of it left`}; and within 8 m it is drawn ${off.toFixed(1)} cm from where it can be bumped into, and turned ${turned.toFixed(1)}° from it, at most${wrong.map((w) => `. ${w}`).join('')}` };
}
{
  const lab = async (id) => (await buildLab(await readLab(ROOT, id))).terrain, rocks = await lab('rocks'), big = (await loadVehicle(ROOT, 'swb', 'lift-10.dampers-long.tyres-37')).cfg;
  const over = { park: { x: -18, z: 2, heading: 0 }, put: { x: -24, z: -13, heading: 0 }, goal: [-24, 30], kmh: 17, seconds: 7 };
  /** Gravel, h(x, z) metres high. */
  const made = (h, size = 128) => { const t = Terrain.flat({ size, cell: 0.5, level: 2, surface: 1 }); t.zones = [{ name: 'Start', x: 0, z: -50, heading: 0 }]; for (let j = 0; j < t.nv; j++) for (let i = 0; i < t.nv; i++) t.heights[j * t.nv + i] = h(i * 0.5 - size / 2, j * 0.5 - size / 2); return t; };
  // A ramp of 1.2 m, and a ditch of the same depth behind it.
  const ramp = made((x, z) => (Math.abs(x) < 5 && z >= 0 && z < 14 ? (z <= 6 ? 2 + 0.2 * z : 0.8) : 2));
  const slope = (z) => 40 - 0.35 * z, brow = (z) => 40 - 0.3 * Math.max(0, z), descent = { park: { x: 6, z: 0, heading: 0 }, put: { x: 0, z: -42, heading: 0 }, goal: [0, 90], kmh: 45, shove: 12.5, brakes: true, seconds: 6 };
  for (const [what, r, how] of [
    ['over the 25 cm rocks at 17 km/h', pass(rocks, over)],
    ['over the same rocks, a short truck on 37 inch tyres and a 10 cm lift', pass(rocks, { ...over, cfg: big })],
    ['across the 16 cm ruts at 10 km/h', pass(await lab('ruts'), { park: { x: -8, z: -8, heading: 0 }, put: { x: -15, z: -2, heading: Math.PI / 2 }, goal: [20, -2], kmh: 10, seconds: 6 })],
    ['over a 30 cm log at 7 km/h', pass(await lab('logs'), { park: { x: -18, z: 0, heading: 0 }, put: { x: -24, z: -6, heading: 0 }, goal: [-24, 20], kmh: 7, seconds: 9 })],
    ['off a 40 cm ledge at 22 km/h', pass(await lab('steps'), { park: { x: 15, z: -4, heading: 0 }, put: { x: 9, z: 7, heading: Math.PI }, goal: [9, -40], kmh: 22, shove: 6, seconds: 5 })],
    ['off a ramp and over the ditch behind it at 40 km/h', pass(ramp, { park: { x: 7, z: 12, heading: 0 }, put: { x: 0, z: -14, heading: 0 }, goal: [0, 60], kmh: 40, shove: 11, seconds: 5 }), { loose: true }],
    ['down an even 35 % hill at 45 km/h', pass(made((x, z) => slope(z), 192), { ...descent, hill: slope })],
    ['over the brow of a 30 % hill at 45 km/h, where it leaves the ground', pass(made((x, z) => brow(z), 192), { ...descent, park: { x: 6, z: 4, heading: 0 } }), { sway: 0.6 }],   // it lands hard, and as the page takes its springs one after the other, left before right, that rolls it a little
    ['against a sheer bank of 2 m at 15 km/h', pass(made((x, z) => (z < 0 ? 2 : 4)), { park: { x: 6, z: -4, heading: 0 }, put: { x: 0, z: -14, heading: 0 }, goal: [0, 40], kmh: 15, seconds: 6 }), { loose: true }],
    ['in a tight circle over the 25 cm rocks', pass(rocks, { park: { x: -18, z: 2, heading: 0 }, put: { x: -24, z: -4, heading: 0 }, drive: (t, { p }) => [p.v.speed < 3 ? 0.6 : 0, 0, 1, 0], seconds: 8 })],
  ]) { const { ok, text } = judged(r, how); check(ok, `a near truck, ${what}: ${text}`); }

  // By hand, a frame at a time: a truck that is replayed at (-24, z), as `pose` changes it, and is expected 1.2 m further on.
  const w = new World(rocks); w.add(); w.send({ type: 'place', x: -19, z: 2, heading: 0 });
  const p = new Predictor(w, () => {}), v = new Vehicle(rocks); p.meet(2, VEHICLE); const o = p.others.get(2); o.known = true;
  /** What the frame made of the poses: how much higher the body is (cm), how much its nose and its left side are up (degrees), and how far it is from where it is expected, seen from above (cm). */
  const frame = (z, dt, pose = () => {}) => {
    v.reset(-24, z, 0); pose(); const c = v.chassis, { px, py, pz, qx, qy, qz, qw } = c, pitch = v.pitch, roll = v.roll;
    Object.assign(o.body, { px, py: py + 0.3, pz: pz + 1.2, qx, qy, qz, qw }); o.body.updateR(); p.bring(2, v, dt);
    return { up: 100 * (c.py - py), nose: (v.pitch - pitch) * DEG, side: (v.roll - roll) * DEG, off: 100 * Math.hypot(c.px - px, c.pz - pz - 1.2) };
  };
  /** The replayed truck higher by `up` metres, and rolled over by `turn` degrees, its left side up. */
  const lifted = (up, turn = 0) => () => displace(v, [0, up, 0], [0, 0, Math.sin(turn / DEG / 2), Math.cos(turn / DEG / 2)]);
  const fresh = frame(3, 0), none = frame(3, 0); let slow; for (let i = 0; i < 120; i++) slow = frame(3, 1 / 60);
  o.body.px += 40; p.bring(2, v, 1 / 60);
  const again = frame(3, 0), kept = Math.max(Math.abs(again.up - fresh.up), Math.abs(again.nose - fresh.nose), Math.abs(again.side - fresh.side));
  check(kept < 0.01 && Math.abs(slow.up - fresh.up) > 1, `a near truck that was 40 m away for a frame and is back: nothing is left of how it rode before (${kept.toFixed(2)} cm or degrees${kept < 0.01 ? '' : '. bring() has to forget it where the truck leaves the near band'})`);
  const long = frame(3, 30), left = Math.max(Math.abs(long.up - slow.up), Math.abs(long.nose - slow.nose), Math.abs(long.side - slow.side));
  check(Math.abs(none.up - fresh.up) < 1e-6 && Math.max(none.off, slow.off, long.off) < 0.1 && slow.up < -3 && left < 1.5, `a near truck, moved on by 1.2 m among rocks: a frame that takes no time leaves its body as high as it was, 2 s bring it ${(-slow.up).toFixed(1)} cm down and ${Math.abs(slow.side).toFixed(1)}° over, as the ground is there, and one frame of 30 s, as after a hidden tab, takes it there at once, but for ${left.toFixed(1)} cm or degrees`);
  const flight = []; for (let i = 0; i < 180; i++) flight.push(frame(3 + i * 0.05, 1 / 60, lifted(1)).up);
  const back = flight.findIndex((up) => Math.abs(up) < 0.5), after = Math.max(...flight.slice(60).map(Math.abs));
  check(Math.abs(flight[0]) > 3 && back < 40 && after < 0.1, `a near truck that no wheel holds, in the air or afloat: it is back at the height its poses give it after ${(back / 60).toFixed(1)} s, and stays there to ${after.toFixed(1)} cm while 9 m of rocks go by under it`);
  let last = 0, most = 0; for (let i = 0; i < 60; i++) last = frame(3, 1 / 60).up;
  for (let i = 1; i <= 120; i++) { const { up } = frame(3, 1 / 60, lifted(0.3 * i / 120, i)); most = Math.max(most, Math.abs(up - last)); last = up; }
  const down = [100, 180].map((turn) => frame(3, 1 / 60, lifted(0.5, turn)));
  check(most < 1 && down.every((m) => Math.abs(m.up) < 0.01 && Math.abs(m.nose) < 0.01 && Math.abs(m.side) < 0.01 && m.off < 0.1), `a near truck that rolls over is lifted less and less by the ground, by ${most.toFixed(2)} cm a frame at most, and on its side or roof it is only moved on`);
  // Its front wheels turned by 40 degrees, among the rocks: other ground lies under their treads then.
  let amiss = 0, stood = 0;
  for (let i = 0; i < 120; i++) {
    let was; frame(-4 + i * 0.05, 1 / 60, () => { v.wheels.forEach((w) => { w.steer = w.axle === 0 ? 40 / DEG : 0; }); was = v.wheels.map((w) => above(v, w)); });
    for (const w of v.wheels) if (w.axle === 0 && was[w.i] < 0) { stood++; amiss = Math.max(amiss, Math.abs(above(v, w) - was[w.i])); }
  }
  for (const w of v.wheels) w.steer = 0;
  check(stood > 60 && amiss < 1.5, `a near truck with its front wheels turned by 40°: in ${stood} places among the rocks they are pressed into the ground as far as they were, to ${amiss.toFixed(1)} cm${amiss < 1.5 ? '' : '. The ground has to be felt along the way each wheel points (clear in src/predict.js)'}`);

  // This page's own truck rams the other one, which stands among the rocks.
  let met = 0, beside = 0, high = 0;
  online(rocks, 0.06, 0.02, [{ put: { x: -24, z: 0, heading: 0 }, drive: () => [0, 0, 0, 0] }, { put: { x: -24, z: -12, heading: 0 }, drive: (t, { p }) => { const d = steer(p.v, { goal: [-24, 30] }, { throttle: 0.7, cap: 14 }, t); return [d.fwd, 0, d.steer, 0]; }, see(v, now, { p }) {
    const o = p.others.get(1); if (!o.entry.hits) return;
    met++; beside = Math.max(beside, 100 * Math.hypot(v.chassis.px - o.body.px - o.body.vx * p.over, v.chassis.pz - o.body.pz - o.body.vz * p.over)); high = Math.max(high, ...v.wheels.map((w) => Math.abs(above(v, w))));
  } }], 7);
  check(met > 10 && beside < 3 && high < 10, `a near truck, rammed among the rocks: in the ${met} frames in which the two touch it is drawn ${beside.toFixed(1)} cm from where it is hit at most, with its wheels within ${high.toFixed(0)} cm of the ground`);

  // Put at another start, 24 m away: it is there from one frame to the next.
  const seen = [], rest = [];
  online(rocks, 0.05, 0.015, [{ put: { x: -12, z: -18, heading: 0 }, drive: () => [0, 0, 0, 0], see: (v, now, _, g) => { if (now > 2.5) { seen.push([v.chassis.px, v.chassis.py]); rest.push(g.drivers.get(2).vehicle.chassis.py); } } }, { drive: (t, page) => { if (Math.abs(t - 3) < 0.009) page.p.send({ type: 'start', value: 1 }); return [0, 0, 0, 0]; } }], 4);
  const [from, to] = [rocks.zones[0].x, rocks.zones[1].x], between = seen.filter(([x]) => Math.min(Math.abs(x - from), Math.abs(x - to)) > 0.1).length, first = seen.findIndex(([x]) => Math.abs(x - to) < 0.1);
  check(between === 0 && first > 0 && Math.abs(seen[first][1] - rest[rest.length - 1]) < 0.05, `a truck that is put at another start 24 m away is drawn at the one or at the other, and in ${between || 'no'} frames between; in the first frame there it is ${(100 * Math.abs(seen[first]?.[1] - rest[rest.length - 1])).toFixed(0)} cm from the height it comes to rest at`);
}

// A small file that unpacks to a great deal.
{
  const bomb = gzipSync(Buffer.alloc(100e6)).toString('base64'), t0 = performance.now(), m0 = process.memoryUsage().arrayBuffers;
  let said = ''; try { await unpack(bomb, 'Bomb'); } catch (e) { said = e.message; }
  const grown = (process.memoryUsage().arrayBuffers - m0) / 1e6;
  check(/damaged/.test(said) && grown < MAX_UNPACKED / 1e6 * 4, `a lab of ${(bomb.length / 1000).toFixed(0)} kB that unpacks to 100 MB is refused after ${(performance.now() - t0).toFixed(0)} ms, before it is unpacked`);
}
