// Damage (src/physics/damage.js): what wears the parts of a truck and how much, what a broken one does, and the repair. Run: node test/damage.test.mjs
import { World } from '../src/world.js';
import { Game } from '../server/game.mjs';
import { Vehicle } from '../src/physics/vehicle.js';
import { analyticGround } from '../src/physics/ground.js';
import { TruckContacts } from '../src/physics/contact.js';
import { PARTS, PLACES, WHEEL, SPRING, STEERING, ENGINE, BODY } from '../src/physics/damage.js';
import { SETTLE } from '../src/physics/recovery.js';
import { VEHICLE, ENV } from '../src/physics/config.js';
import { tuned, BUILT_IN, TABLE } from '../src/tuning.js';
import { SURF } from '../src/surfaces.js';
import { buildLab } from '../src/lab.js';
import { driveStart } from '../tools/bench.mjs';
import { digest } from '../tools/digest.mjs';
import { ROOT, readLab } from '../tools/labs.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const DT = ENV.substep, pc = (x) => `${Math.round(x * 100)} %`, all = (v) => PARTS.map((_, i) => v.damage.wear(i));
const flat = (surf = SURF.DIRT) => analyticGround(() => 0, surf), ledge = (h) => analyticGround((x, z) => (z < 6 ? 0 : z < 6.05 ? (z - 6) / 0.05 * h : h), SURF.ASPHALT);
const withTree = (x, z) => { const g = flat(), L = [{ x, z, y: 0, r: 0.17, h: 7, solid: 0.5 }]; g.propsNear = () => L; return g; };
const fresh = (ground, { speed = 0, up = 0, on = true, tuning = {} } = {}) => {
  const v = new Vehicle(ground, VEHICLE, { ...ENV, tuning: tuned(tuning).numbers }); v.damage.on = on; v.reset(0, 0, 0);
  for (const b of [v.chassis, ...v.axles.map((a) => a.body)]) { b.vz = speed; b.py += up; } for (const w of v.wheels) w.omega = speed / VEHICLE.tire.radius;
  return v;
};
const drive = (v, seconds, fwd = 0, steer = 0, each) => { for (let i = 0, n = Math.round(seconds / DT); i < n; i++) { if (i % 16 === 0) v.applyDriver(fwd, 0, steer, 0, 0.016); v.step(DT); if (each) each(i); } return v; };
const broken = (v, ...parts) => { for (const p of parts) v.damage.state[p] = 1; v.damage.refresh(); return v; };

// How much the hits of issue #104 wear a wheel, and what else they do.
{
  const wheel = (v) => Math.max(...v.wheels.map((w) => v.damage.wear(WHEEL + w.i))), rows = [], wrong = [];
  for (const [name, v, lo, hi] of [
    ['a drop of 1 m', drive(fresh(flat(), { up: 1 }), 2.5), 0, 0], ['of 2 m', drive(fresh(flat(), { up: 2 }), 2.5), 0.1, 0.3], ['of 3 m', drive(fresh(flat(), { up: 3 }), 2.5), 0.35, 0.65], ['of 5 m', drive(fresh(flat(), { up: 5 }), 2.5), 0.75, 1],
    ['a 20 cm step at 36 km/h', drive(fresh(ledge(0.2), { speed: 10 }), 2.5), 0, 0], ['a 30 cm step at 54 km/h', drive(fresh(ledge(0.3), { speed: 15 }), 2.5), 0.15, 0.45], ['a 50 cm step at 54 km/h', drive(fresh(ledge(0.5), { speed: 15 }), 2.5), 1, 1],
  ]) { const w = wheel(v); rows.push(`${name} ${pc(w)}`); if (w < lo || w > hi) wrong.push(`${name} should wear a wheel by ${pc(lo)} to ${pc(hi)}`); }
  check(!wrong.length, `hits: a wheel is worn by ${rows.join(', ')}${wrong.map((w) => `. ${w}: see src/tuning.js`).join('')}`);
  const tree = (speed) => drive(fresh(withTree(0.3, 6), { speed }), 1.5), slow = tree(4), fast = tree(15), brush = drive(fresh(withTree(1.0, 6), { speed: 8 }), 2), dents = (v) => Array.from({ length: PLACES }, (_, i) => v.damage.dent(i));
  const nose = dents(slow).slice(0, 3).reduce((a, b) => a + b), rest = dents(slow).slice(3).reduce((a, b) => a + b);
  check(slow.damage.wear(ENGINE) > 0.05 && slow.damage.wear(ENGINE) < 0.3 && fast.damage.stopped && nose > 0.03 && rest === 0 && brush.damage.wear(STEERING) > 0.2 && brush.damage.pull > 0,
    `hits: nose first into a tree at 14 km/h wears the engine by ${pc(slow.damage.wear(ENGINE))} and the body by ${pc(slow.damage.wear(BODY))}, with a dent of ${(nose * 100).toFixed(0)} cm in the nose and none elsewhere; at 54 km/h the engine stops; a tree that the left front wheel runs into bends the steering to the left, by ${(brush.damage.pull * 180 / Math.PI).toFixed(1)}°`);
}

// How tough the parts are is the world's to say (src/tuning.js), and each world has numbers of its own.
{
  const fall = (tuning, up = 2) => drive(fresh(flat(), { up, tuning }), 2.5), wheel = (v) => Math.max(...[0, 1, 2, 3].map((i) => v.damage.wear(WHEEL + i))), step = (tuning) => drive(fresh(ledge(0.3), { speed: 15, tuning }), 2.5), tree = (tuning) => drive(fresh(withTree(0.3, 6), { speed: 4, tuning }), 1.5);
  const once = wheel(fall({})), half = wheel(fall({ 'damage.wheel.takes': 2 * BUILT_IN['damage.wheel.takes'] })), none = wheel(fall({ 'damage.wheel.from': 5e5 })), again = wheel(fall({}));
  check(once > 0.1 && Math.abs(half - once / 2) < 1e-9 && none === 0 && again === once, `tuning: a drop of 2 m wears a wheel by ${pc(once)}, by ${pc(half)} when it takes twice as much to break it, and by ${pc(none)} when only higher loads count; a world with the built-in numbers does not notice`);
  const [s1, s2, t1, t2] = [step({}), step({ 'damage.trees': 0.5 }), tree({}), tree({ 'damage.trees': 0.5 })];
  check(all(s1).join() === all(s2).join() && wheel(s1) > 0 && t2.damage.wear(BODY) < t1.damage.wear(BODY) * 0.5 && t2.damage.wear(ENGINE) < t1.damage.wear(ENGINE) * 0.5 && Math.abs(t1.chassis.pz - t2.chassis.pz) < 1e-9, `tuning: with half of a tree's push counted, a tree wears the body by ${pc(t2.damage.wear(BODY))} in place of ${pc(t1.damage.wear(BODY))} and stops the truck at the same place, and a step wears what it did`);
  const long = broken(fresh(flat(), { tuning: { 'damage.repair.most': 11 } }), WHEEL), short = broken(fresh(flat(), { tuning: { 'damage.repair.least': 0, 'damage.repair.most': 0 } }), WHEEL); for (const v of [long, short]) v.recover();
  check(long.recovery.wait === 11 && short.recovery.wait === SETTLE && short.damage.worst === 0, `tuning: the repair takes the time that is set, or with none the ${SETTLE} s in which the truck sinks onto its wheels`);
  const w = new World(flat(), { ...ENV, tuning: tuned({ 'damage.trees': 0.3 }).numbers }); check(w.add(VEHICLE, { x: 0, z: 0, heading: 0 }).damage.trees === 0.3 && new World(flat()).add(VEHICLE, { x: 0, z: 0, heading: 0 }).damage.trees === 1, 'tuning: a world hands its numbers to the trucks in it');
}
{
  const t = tuned({ 'damage.trees': 0.6, 'damage.whel.takes': 5, 'damage.body.from': '9', 'damage.body.takes': NaN, constructor: 1, 'damage.engine.from': 1e9 }), turned = tuned({ 'damage.repair.least': 8 }), odd = [null, [], 'x', 5].map((g) => tuned(g));
  check(t.numbers['damage.trees'] === 0.6 && Object.keys(BUILT_IN).every((k) => k === 'damage.trees' || t.numbers[k] === BUILT_IN[k]) && Object.keys(t.numbers).length === TABLE.length && t.faults.length === 5 && /whel.*Correct the name/.test(t.faults[0]) && /from 1000 to/.test(t.faults[1]) && turned.numbers['damage.repair.least'] === 1 && /or less/.test(turned.faults[0]) && odd.every((o) => o.faults.length === 1 && JSON.stringify(o.numbers) === JSON.stringify(BUILT_IN)) && !tuned().faults.length,
    `tuning: what makes no sense is left out with a word on what to do, and the rest counts (${t.faults[1]})`);
}

// Trucks that hit each other are both dented, each where it was hit.
{
  const a = fresh(flat(), { speed: 9 }), b = fresh(flat()), C = new TruckContacts(); b.reset(0, 8, 0);
  for (const v of [a, b]) C.add(v.chassis, v.cfg, v);
  for (let i = 0; i < 1500; i++) { C.solve(); a.step(DT); b.step(DT); }
  const sum = (v, from, to) => { let s = 0; for (let i = from; i < to; i++) s += v.damage.dent(i); return s; };
  check(sum(a, 0, 3) > 0.01 && sum(a, 3, 6) === 0 && sum(b, 3, 6) > 0.01 && sum(b, 0, 3) === 0 && a.damage.wear(ENGINE) >= 0 && b.damage.wear(ENGINE) === 0, `trucks: driven into the back of another at 32 km/h, one has its nose dented by ${(sum(a, 0, 3) * 100).toFixed(0)} cm and the other its tail by ${(sum(b, 3, 6) * 100).toFixed(0)} cm`);
}

// The hardest starts of the bench do no damage, and with damage on a whole truck drives as with it off, to the last bit.
{
  const wrong = []; let n = 0;
  for (const [id, names] of [['steps', null], ['pine-forest', null], ['boulder-gully', null], ['trials-ground', ['Section 3', 'Section 4']], ['rocks', ['Rocks to 60 cm']], ['twist', ['55 cm bumps']], ['logs', ['40 cm log']]]) {
    const { terrain } = await buildLab(await readLab(ROOT, id));
    for (const zone of terrain.zones) {
      if (!zone.goal || (names && !names.includes(zone.name))) continue;
      const ends = [false, true].map((on) => { let w; driveStart(terrain, zone, VEHICLE, (world) => { w = world; world.damage = on; }); return [digest(w.vehicles[0]), w.vehicles[0].damage.worst]; });
      n++; if (ends[1][1] > 0) wrong.push(`${id}, ${zone.name}: worn by ${pc(ends[1][1])}`); else if (ends[0][0] !== ends[1][0]) wrong.push(`${id}, ${zone.name}: drives otherwise with damage on`);
    }
  }
  check(!wrong.length, wrong.length ? `bench: ${wrong.join('; ')}. The labs, driven as they say, must do no damage: see src/tuning.js` : `bench: on ${n} of its hardest starts nothing is worn, and the truck drives the same to the last bit with damage on`);
  const off = fresh(ledge(0.5), { speed: 15, on: false }), plain = new Vehicle(flat());
  check(drive(off, 2).damage.worst === 0 && off.damage.broken === 0 && off.stateSize === plain.stateSize && fresh(flat()).stateSize > plain.stateSize, 'switched off, the same step that costs two wheels does nothing, and the state of the truck is as long as it was without damage');
}

// What each broken part does.
{
  const on4L = (v) => { v.drive.transfer = 2; v.drive.lockF = v.drive.lockR = true; return v; }, settle = (...parts) => broken(drive(fresh(flat()), 0.5), ...parts), c = (v) => v.chassis;
  const whole = drive(settle(), 6, 0.6), three = drive(on4L(settle(WHEEL + 2)), 6, 0.6), open = settle(WHEEL + 2); open.drive.transfer = 0; drive(open, 6, 0.6); const stands = drive(settle(WHEEL), 3);
  check(c(three).pz > 15 && c(three).pz < c(whole).pz * 0.9 && c(open).pz < 3 && three.wheels[2].N === 0 && three.wheels[2].off && stands.roll < -0.05 && stands.pitch < -0.02 && c(stands).py > 0.7,
    `wheel: without its rear left one the truck gets ${c(three).pz.toFixed(0)} m in 6 s with that axle locked, ${c(open).pz.toFixed(1)} m on rear drive with it open, and ${c(whole).pz.toFixed(0)} m whole; without the front left one it stands with that corner down by ${(-stands.roll * 180 / Math.PI).toFixed(0)}°`);
  const bare = drive(on4L(settle(0, 1, 2, 3)), 3, 0.6);
  check(Math.abs(c(bare).pz) < 0.5 && c(bare).py > 0.5 && Number.isFinite(c(bare).py), `wheel: without any it lies on its hubs, ${(c(bare).py * 100).toFixed(0)} cm up, and gets nowhere`);
  const sag = drive(settle(SPRING + 1), 3), low = (sag.axles[0].struts[0].len - sag.axles[0].struts[1].len) * 100;
  check(low > 3 && sag.roll > 0.02, `spring: the corner over a broken front right one sags, its strut ${low.toFixed(0)} cm shorter than the left one`);
  const bent = settle(); bent.damage.knock(1, 1e5); for (let i = 0; i < 18; i++) bent.damage.knock(1, 1e5); drive(bent, 6, 0.6);
  const snapped = settle(STEERING), steered = settle(); let least = 1; drive(snapped, 5, 0.5, 1, (i) => { if (i > 3000) least = Math.min(least, snapped.wheels[1].steer - snapped.wheels[0].steer); }); drive(steered, 5, 0.5, 1);
  check(c(bent).px > 3 && Math.abs(snapped.heading) > 0.1 && Math.abs(snapped.wheels[0].steer - steered.wheels[0].steer) > 0.1 && Number.isFinite(snapped.heading), `steering: bent by ${pc(bent.damage.wear(STEERING))} the truck drifts ${c(bent).px.toFixed(0)} m to the left in 6 s with the wheel held straight; with a broken tie rod the left front wheel goes its own way and the right one still steers`);
  const weak = settle(); weak.damage.state[ENGINE] = 0.9; drive(weak, 6, 1); const full = drive(settle(), 6, 1), dead = drive(settle(ENGINE), 3, 1);
  check(c(weak).pz < c(full).pz * 0.85 && c(weak).pz > 10 && Math.abs(c(dead).pz) < 0.3 && dead.drive.throttleOut === 0, `engine: worn by 90 % it takes the truck ${c(weak).pz.toFixed(0)} m in 6 s in place of ${c(full).pz.toFixed(0)} m, and broken nowhere`);
}

// R repairs everything, and takes its time.
{
  const run = (wear) => {
    const world = new World(flat()); world.damage = true; world.events.length = 0; const v = world.add(VEHICLE, { x: 0, z: 0, heading: 0 });
    for (let i = 0; i < 500; i++) world.tick();
    for (const [p, x] of wear) v.damage.state[p] = x; v.damage.refresh(); world.tick();
    world.send({ type: 'recover' }); const { wait } = v.recovery, whole = v.damage.worst === 0 && !v.damage.broken && v.wheels.every((w) => !w.off); let gone = 0;
    for (let i = 0; i < 8000 && !gone; i++) { if (i % 16 === 0) world.send({ type: 'drive', fwd: 1, back: 0, steer: 0, hand: 0, dt: 0.016 }); if (i === 1000) world.send({ type: 'recover' }); world.tick(); if (v.chassis.pz > 0.3) gone = i / 1000; }
    return { wait, whole, gone };
  };
  const none = run([]), half = run([[BODY, 0.5]]), off = run([[WHEEL, 1]]);
  check(none.wait === 1 && none.whole && none.gone > 1 && none.gone < 2.5 && half.wait === 3 && half.whole && off.wait === 5 && off.whole && off.gone > 5 && off.gone < 6.5 && half.gone > 3 && half.gone < 4.5,
    `repair: a wheel that is off takes ${off.wait} s, and with the pedal down all the while, and R pressed a second time, the truck is away after ${off.gone.toFixed(1)} s; a body worn by half takes ${half.wait} s; a whole truck is held for ${none.wait} s`);
}
{
  const { terrain } = await buildLab(await readLab(ROOT, 'steps')), world = new World(terrain), heard = []; world.damage = true;
  world.use('look', { event(e) { if (e.type === 'broke') heard.push(e.part.id); } });
  const v = world.add(VEHICLE, terrain.zones[0]), run = world.runs[0];
  for (let i = 0; i < 6000 && run.state !== 'running'; i++) { if (i % 16 === 0) world.send({ type: 'drive', fwd: 0.4, back: 0, steer: 0, hand: 0, dt: 0.016 }); world.tick(); }
  broken(v, WHEEL + 1, ENGINE); world.tick(); world.tick(); const told = world.events.filter((e) => e.type === 'broke'), first = told.map((e) => e.part.id).join();
  world.send({ type: 'recover' }); world.tick(); const counted = run.recoveries; broken(v, SPRING); world.tick(); world.send({ type: 'start', value: 0 }); const at = [v.recovery.wait, v.damage.worst];
  check(first === 'wheel-fr,engine' && told.every((e) => e.car === 0 && e.part.name) && heard.join() === 'wheel-fr,engine,spring-fl' && counted === 1 && at[0] === 0 && at[1] === 0, `events: each part that breaks is told once, to the page and to the rules of a mod (${heard.join(', ')}); in a timed run R counts as a recovery; a start gives a whole truck at once`);
  broken(v, WHEEL); world.damage = false; world.tick();
  check(!v.wheels[0].off && v.damage.worst === 0 && !world.damage, 'switched off while a wheel is missing, the truck is whole again');
}

// A truck in the middle of falling apart goes on in another one, from its state alone.
{
  const ground = ledge(0.5), a = fresh(ground, { speed: 15 }); let b = null, at = 0;
  for (let i = 0; i < 3000; i++) { if (i % 16 === 0) for (const v of [a, b]) if (v) v.applyDriver(0.5, 0, 0.1, 0, 0.016); a.step(DT); if (b) b.step(DT); if (!b && a.damage.broken && i % 16 === 15) { b = fresh(ground); b.setState(a.getState()); at = i; } }
  check(b && digest(a) === digest(b) && all(a).join() === all(b).join(), `state: taken over ${at} ms into a hit that breaks ${PARTS.filter((_, i) => a.damage.broken >> i & 1).map((p) => p.name).join(', ')}, another truck goes on the same to the last bit, and is as worn at the end`);
}

// On the game server damage is off unless the game was made with it (test/online.test.mjs drives one that was). A part that breaks there does not end the game.
{
  const g = new Game({ code: 'AAAAAA', terrain: Object.assign(flat(), { zones: [], half: 0 }), say() {}, sendBytes() {}, damage: true }), plain = new Game({ code: 'BBBBBB', terrain: g.terrain, say() {}, sendBytes() {} }); for (const x of [g, plain]) x.join(1, { name: 'A', car: 'stock', kit: '', key: 'aaaaaaaa', cfg: VEHICLE });
  const d = g.drivers.get(1); g.step(); const off = d.world.damage && !plain.drivers.get(1).world.damage; broken(d.vehicle, WHEEL); let said = ''; try { for (let i = 0; i < 4; i++) g.step(); } catch (e) { said = e.message; }
  check(off && !said && d.vehicle.wheels[0].off && g.tick === 5, said ? `game: a part that breaks ends the game: ${said}` : 'game: on the game server damage is off unless the game was made with it, and a part that breaks does not end a game');
}
