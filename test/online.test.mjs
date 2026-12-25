// Checks online games without a network: what is said over the line, trucks that push each other, a game as the server
// runs it, and a page that drives ahead of it over a slow line.
// Run: node test/online.test.mjs
import { World } from '../src/world.js';
import { VEHICLE } from '../src/physics/config.js';
import { TruckContacts } from '../src/physics/contact.js';
import { buildLab, newLab, unpack, MAX_UNPACKED } from '../src/lab.js';
import { ROOT, readLab } from '../tools/labs.mjs';
import { gzipSync } from 'node:zlib';
import { TICK, TICK_STEPS, checkHello, checkInput, packTruck, packSnapshot, readSnapshot, unroll } from '../src/online.js';
import { poseSize, checkPose } from '../src/together.js';
import { Predictor } from '../src/predict.js';
import { Game, LINGER, IDLE } from '../server/game.mjs';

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

/** Pages on a line that takes `lag` seconds each way, and up to `jitter` more. */
function online(terrain, lag, jitter, drivers, seconds, each = () => {}) {
  let now = 0, seed = 7; const wire = [], order = new Map(), pages = new Map();
  const random = () => { seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; };
  const post = (line, fn) => { const at = Math.max(now + lag + random() * jitter, order.get(line) || 0); order.set(line, at); wire.push([at, fn]); };
  const g = new Game({ code: 'AAAAAA', terrain, say: (id, m) => { for (const p of pages.values()) if (!id || id === p.id) post(`to ${p.id}`, () => p.hear(m)); }, sendBytes: (id, b) => post(`to ${id}`, () => pages.get(id).p.snapshot(readSnapshot(b.buffer))) });
  drivers.forEach((d, i) => {
    const id = i + 1, w = new World(terrain); w.add();
    const page = { id, w, p: new Predictor(w, (m) => post(`from ${id}`, () => g.input(id, m.l))), jumps: 0, hear(m) { if (m.t === 'welcome') { page.p.start(m.tick, lag * 2); for (const q of m.peers) page.p.meet(q.id, VEHICLE); } else if (m.t === 'peer' && m.id !== id) page.p.meet(m.id, VEHICLE); } };
    pages.set(id, page); g.join(id, { name: 'x', car: 'stock', kit: '', key: `page${id}aaaaaa`, cfg: VEHICLE });
    if (d.put) g.drivers.get(id).world.send({ type: 'place', ...d.put });
  });
  const dt = 1 / 60;
  for (let k = 0; k < seconds * 60; k++) {
    now += dt; wire.sort((a, b) => a[0] - b[0]);
    while (wire.length && wire[0][0] <= now) wire.shift()[1]();
    g.advance(now);
    drivers.forEach((d, i) => { const page = pages.get(i + 1), c = page.p.v.chassis, was = [c.px, c.pz]; page.p.frame(dt, d.drive(now, page)); if (now > 3) page.jumps = Math.max(page.jumps, Math.abs(Math.hypot(c.px - was[0], c.pz - was[1]) - Math.hypot(c.vx, c.vz) * dt)); });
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

// A small file that unpacks to a great deal.
{
  const bomb = gzipSync(Buffer.alloc(100e6)).toString('base64'), t0 = performance.now(), m0 = process.memoryUsage().arrayBuffers;
  let said = ''; try { await unpack(bomb, 'Bomb'); } catch (e) { said = e.message; }
  const grown = (process.memoryUsage().arrayBuffers - m0) / 1e6;
  check(/damaged/.test(said) && grown < MAX_UNPACKED / 1e6 * 4, `a lab of ${(bomb.length / 1000).toFixed(0)} kB that unpacks to 100 MB is refused after ${(performance.now() - t0).toFixed(0)} ms, before it is unpacked`);
}
