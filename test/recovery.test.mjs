// Recovery (src/physics/recovery.js): where the truck is put, that it does it no harm, and how long it is held. Run: node test/recovery.test.mjs
import { World } from '../src/world.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { analyticGround } from '../src/physics/ground.js';
import { BODY, WHEEL } from '../src/physics/damage.js';
import { FAR, place, stand } from '../src/physics/recovery.js';
import { REFUSED } from '../src/commands.js';
import { VEHICLE, ENV } from '../src/physics/config.js';
import { FLUIDS, SURF } from '../src/surfaces.js';
import { buildLab } from '../src/lab.js';
import { ROOT, readLab } from '../tools/labs.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const DT = ENV.substep, deg = (x) => `${Math.round(x * 180 / Math.PI)}°`;
const go = (v, seconds, fwd = 0) => { for (let i = 0, n = Math.round(seconds / DT); i < n; i++) { if (i % 16 === 0) v.applyDriver(fwd, 0, 0, 0, 0.016); v.step(DT); } return v; };
const on = (ground, damage = true) => { const v = new Vehicle(ground, VEHICLE); v.damage.on = damage; v.reset(0, 0, 0); return v; };
/** Recover it, wait until it may drive on, and then two seconds more. How far it was put, how worn it is, and how far it moved after the wait. */
const recovered = (v) => {
  const c = v.chassis, x = c.px, z = c.pz; v.recover();
  const far = Math.hypot(c.px - x, c.pz - z), { wait } = v.recovery; go(v, wait + 0.01); const ax = c.px, az = c.pz; go(v, 2);
  return { far, wait, worn: v.damage.worst, up: c.r11, moved: Math.hypot(c.px - ax, c.pz - az) };
};

// At random places on and beside the lanes of the roughest tracks, pointing anywhere.
{
  let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }, rows = [], wrong = []; let most = 0, slid = 0, n = 0;
  for (const id of ['trials-ground', 'boulder-gully', 'pine-forest', 'crossways']) {
    const { terrain } = await buildLab(await readLab(ROOT, id)), { lanes } = new World(terrain); let put = 0;
    for (let k = 0; k < 75; k++) {
      const { path } = lanes[Math.floor(rnd() * lanes.length)], p = path[Math.floor(rnd() * path.length)], lim = terrain.half - 8, near = (a) => Math.max(-lim, Math.min(lim, a + (rnd() - 0.5) * 8));
      const v = on(terrain), x = near(p.x ?? p[0]), z = near(p.z ?? p[1]), heading = rnd() * 2 * Math.PI; v.reset(x, z, heading);
      const r = recovered(v); n++; most = Math.max(most, r.far); if (r.far > 0.01) put++; if (r.moved > 0.15) slid++;
      if (r.worn > 0 || r.up < 0.6 || r.far > FAR + 1e-9) wrong.push(`${id} at ${x.toFixed(2)}, ${z.toFixed(2)}, heading ${heading.toFixed(2)}: worn ${r.worn.toFixed(2)}, leaning ${deg(Math.acos(r.up))}, put ${r.far.toFixed(1)} m away`);
    }
    rows.push(`${id} ${put}`);
  }
  check(!wrong.length && slid <= n * 0.02, `rough ground: of ${n} trucks put back on their wheels none is worn or falls over${wrong.length ? `, but for ${wrong.join('; ')}` : ''}; ${slid} settle by more than 15 cm once they are let go. Of 75 on each track these were put elsewhere, ${most.toFixed(1)} m at most: ${rows.join(', ')}`);
}

// What is in the way, one thing at a time.
{
  const flat = recovered(on(analyticGround())), slope = recovered(on(analyticGround((x, z) => 0.35 * z))), side = recovered(on(analyticGround((x) => 0.9 * x)));
  check([flat, slope].every((r) => r.far === 0 && r.worn === 0 && r.moved < 0.01) && slope.up > 0.9 && side.far === 0, 'place: on the level and on a climb of 35 % the truck stays where it is and stands still, and on a slope that is as steep everywhere it is not moved about');
  const rock = (x, z) => 0.75 * Math.exp(-(((x * x + z * z) / 0.18) ** 2)), v = on(analyticGround(rock)), r = recovered(v);
  check(r.far >= 0.5 && r.far <= 2 && r.worn === 0 && r.up > 0.95 && v.hullHits === 0 && v.wheels.every((w) => w.N > 1000), `place: with a rock of 75 cm under its floor it is put ${r.far.toFixed(1)} m away, where all four wheels carry it`);
  const g = analyticGround(), tree = [{ x: 0.9, z: 0.6, y: 0, r: 0.2, h: 8, solid: 0.5 }, { x: -0.9, z: 0, y: 0, r: 0.5, h: 1, solid: 0 }]; g.propsNear = () => tree;
  const t = on(g), q = recovered(t); check(q.far >= 0.5 && q.worn === 0 && q.moved < 0.01 && t.chassis.px < 0, `place: a tree in its door moves it ${q.far.toFixed(1)} m, clear of the trunk; a bush does not count`);
  const wall = on(analyticGround((x, z) => (z > 2.5 ? 2 : 0))); wall.chassis.pz = 0.6; const w = recovered(wall);
  check(w.worn === 0 && wall.chassis.py < 1.2 && wall.chassis.pz < 0.6, `place: nose first in a step of 2 m it is put ${w.far.toFixed(1)} m back, never on top of it`);
  const edge = analyticGround((x, z) => rock(x, z - 30)); edge.half = 38; const out = on(edge); out.reset(0, 30, 0); out.recover();
  check(out.chassis.pz < 30.001 && Math.abs(out.chassis.px) + Math.abs(out.chassis.pz - 30) > 0.4, 'place: near the edge of the map it is not put further out');
  const pit = on(analyticGround((x, z) => 3 * Math.sin(3 * x) * Math.sin(2.3 * z))), p = place(pit), here = stand(pit, pit.chassis.px, pit.chassis.pz, 0, 1); pit.recover();
  check(here.bad > 0 && p.bad > 0 && p.bad <= here.bad && Number.isFinite(pit.chassis.py), 'place: where it can stand nowhere it takes the least bad place');
}

// On its roof, in the air, in water, and with Damage switched off.
{
  const roof = on(analyticGround()); go(roof, 0.5); const c = roof.chassis; [c.qx, c.qy, c.qz, c.qw] = [0, 0, 1, 0]; c.py = 1.1; c.updateR(); for (const a of roof.axles) { a.body.toWorld(0, 0, 0, [0, 0, 0]); [a.body.qx, a.body.qy, a.body.qz, a.body.qw] = [0, 0, 1, 0]; a.body.py = 1.6; a.body.updateR(); }
  const over = roof.upsideDown, r = recovered(roof), air = on(analyticGround()); air.chassis.py += 6; for (const a of air.axles) a.body.py += 6; const f = recovered(air);
  const pool = analyticGround(); pool.fluidAt = (x, z, out) => { out[0] = 0.7; out[1] = -1; return FLUIDS.findIndex((x) => x && x.id === 'water'); }; const wet = on(pool), m = recovered(wet);
  check(over && [r, f, m].every((x) => x.worn === 0 && x.up > 0.99 && x.moved < 0.02 && x.far === 0) && wet.wading > 0, 'truck: from its roof, out of the air and in water to the hubs it stands on its wheels afterwards, unhurt and still');
  const plain = on(analyticGround((x, z) => 0.1 * Math.sin(x) * Math.sin(z)), false), o = recovered(plain);
  check(o.wait === 1 && o.moved < 0.02, `truck: with Damage switched off it is held for ${o.wait} s just the same`);
}

// It is held, and nothing wears it, until the time is over. Then everything is as before.
{
  const world = new World(analyticGround()); world.damage = true; const v = world.add(VEHICLE, { x: 0, z: 0, heading: 0 }), D = v.damage, tick = (s, fwd = 0) => { for (let i = 0; i < s / DT; i++) { if (i % 16 === 0) world.send({ type: 'drive', fwd, back: 0, steer: 0, hand: 0, dt: 0.016 }); world.tick(); } };
  tick(0.5); D.state[WHEEL] = 1; D.refresh(); const first = world.send({ type: 'recover' }); tick(2, 1); const state = v.getState(), x = v.chassis.px, left = v.recovery.wait;
  const again = world.send({ type: 'recover' }), still = v.recovery.wait; D.hit(0, 0, 2.1, 5e6); D.after(); D.load(WHEEL, 1e7); D.knock(1, 1e7); D.torn(0); const safe = D.worst;
  const other = new Vehicle(world.ground, VEHICLE); other.damage.on = true; other.setState(state); const carried = other.recovery.wait;
  tick(3.1, 1); const free = v.recovery.wait; D.load(WHEEL, 1e7);
  check(first === null && again === REFUSED.RECOVERING && Math.abs(left - 3) < 0.01 && still === left && Math.abs(x) < 0.01 && safe === 0 && carried === left && free === 0 && D.worst === 1 && v.wheels[0].N >= 0 && D.wear(BODY) === 0,
    `held: a wheel that is off takes 5 s, R pressed again is turned down and changes nothing, no hit wears the truck meanwhile, and the ${left.toFixed(0)} s that were left go with its state; after that hits count again`);
}
