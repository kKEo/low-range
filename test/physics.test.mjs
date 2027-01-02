// Headless checks of the vehicle physics on analytic ground. Run: node test/physics.test.mjs
import assert from 'node:assert/strict';
import { Vehicle } from '../src/physics/vehicle.js';
import { analyticGround, checkGround, GROUND } from '../src/physics/ground.js';
import { STOCK } from '../src/physics/config.js';
import { buildVehicle, mergeSpec, configFaults } from '../src/physics/build.js';
import { TYRE_MODELS } from '../src/physics/tyres.js';
import { applyUpgrades, kitNamed } from '../src/upgrades.js';
import SWB from '../vehicles/swb.js';
import { Terrain } from '../src/terrain.js';
import { VEHICLE, ENV } from '../src/physics/config.js';
import { SURF, SURFACES, GROUND_SURFACES, FLUIDS, LEGACY_SURFACES, FILE_VERSION, surfaceTable } from '../src/surfaces.js';

/** Ground given by a formula: its height at (x, z), and one surface or a function that gives it. */
class Ground {
  constructor(fn, surf = SURF.ASPHALT) { return analyticGround(fn, surf); }
}

const DT = ENV.substep;
const run = (v, seconds, each) => { const n = Math.round(seconds / DT); for (let i = 0; i < n; i++) { if (i % 16 === 0) v.applyDriver(0, 0, 0, 0, 0.016); if (each) each(i * DT); v.step(DT); } };
const drive = (v, seconds, fwd, back, steer = 0, each) => {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) { if (i % 16 === 0) v.applyDriver(fwd, back, steer, 0, 0.016); if (each) each(i * DT); v.step(DT); }
};
const finite = (v) => [v.chassis.px, v.chassis.py, v.chassis.pz, v.chassis.qw, v.axles[0].body.py, v.axles[1].body.py, v.drive.w[0]].every(Number.isFinite);
const loads = (v) => v.wheels.map((w) => Math.round(w.N));
const results = [];
const test = (name, fn) => {
  const t0 = performance.now();
  try { const info = fn(); results.push(['ok  ', name, info ?? '', (performance.now() - t0).toFixed(0) + ' ms']); }
  catch (e) { results.push(['FAIL', name, e.message.split('\n')[0], '']); process.exitCode = 1; }
};

test('the lists of surfaces and fluids are complete', () => {
  const num = (o, keys) => keys.filter((k) => !Number.isFinite(o[k]));
  for (const s of SURFACES) {
    const missing = [...num(s, ['muS', 'muK', 'vSt', 'ck', 'ca', 'crr', 'air', 'soft', 'dust']), ...num(s.rut || {}, ['depth', 'half', 'mu', 'crr']).map((k) => `rut.${k}`)];
    if (typeof s.wets !== 'boolean') missing.push('wets');
    for (const k of ['tones', 'rutTones']) if (!(Array.isArray(s[k]) && s[k].length === 2 && s[k].every(Number.isInteger))) missing.push(k);
    if (!(Array.isArray(s.dustTone) && s.dustTone.length === 3)) missing.push('dustTone');
    assert.ok(/^[a-z][a-z0-9-]*$/.test(s.id) && s.name && !missing.length, `surface "${s.id}" in src/surfaces.js lacks: ${missing.join(', ') || 'an id of lower-case letters or a name'}`);
  }
  for (const f of FLUIDS.slice(1)) {
    const missing = num(f, ['drag', 'dragV', 'tyreLift', 'churn', 'hullDrag', 'hullDragV', 'hullLift', 'grip']);
    assert.ok(f.id && f.name && !missing.length && Array.isArray(f.tone), `fluid "${f.id}" in src/surfaces.js lacks: ${missing.join(', ') || 'an id, a name or a tone'}`);
  }
  assert.equal(new Set(SURFACES.map((s) => s.id)).size, SURFACES.length, 'two surfaces in src/surfaces.js share an id');
  assert.ok(surfaceTable().join() === GROUND_SURFACES.map((s) => s.id).join() && SURF.WOOD >= GROUND_SURFACES.length, 'what only lying things are made of is no ground surface: a file must not list it');
  assert.ok(GROUND_SURFACES.length <= 8 && FLUIDS[0] === null && SURF.MUD === surfaceTable().indexOf('mud'));
  assert.equal(FILE_VERSION, surfaceTable().join() === LEGACY_SURFACES.join() ? 1 : 2);
  return `${GROUND_SURFACES.length} surfaces (${surfaceTable().join(', ')}), ${SURFACES.length - GROUND_SURFACES.length} more that lying things are made of, and ${FLUIDS.length - 1} fluids; files are written as version ${FILE_VERSION}`;
});

test('settles on flat ground', () => {
  const v = new Vehicle(new Ground(() => 0));
  run(v, 4);
  assert.ok(finite(v));
  const y0 = v.chassis.py; run(v, 1);
  const total = v.wheels.reduce((s, w) => s + w.N, 0), weight = (VEHICLE.chassis.mass + VEHICLE.axles[0].mass + VEHICLE.axles[1].mass) * ENV.gravity;
  assert.ok(Math.abs(v.chassis.py - y0) < 1e-4, `still moving vertically: ${v.chassis.py - y0}`);
  assert.ok(Math.abs(total - weight) < 60, `tyre load ${total.toFixed(0)} vs weight ${weight.toFixed(0)}`);
  assert.ok(Math.abs(v.speed) < 0.01 && Math.abs(v.roll) < 0.008 && Math.abs(v.pitch) < 0.01, `speed ${v.speed} roll ${v.roll} pitch ${v.pitch}`);
  return `cg height ${v.chassis.py.toFixed(3)} m, loads ${loads(v)}, struts ${v.axles.map((a) => a.struts[0].len.toFixed(3))}`;
});

test('holds on a 25 degree dirt slope with the brakes', () => {
  const s = Math.tan(25 * Math.PI / 180);
  const v = new Vehicle(new Ground((_, z) => z * s, SURF.DIRT));
  v.drive.manual = true;
  drive(v, 3, 0, 1);
  const z0 = v.chassis.pz; drive(v, 4, 0, 1);
  assert.ok(finite(v));
  assert.ok(Math.abs(v.chassis.pz - z0) < 0.002, `crept ${(v.chassis.pz - z0).toFixed(4)} m`);
  return `crept ${((v.chassis.pz - z0) * 1000).toFixed(2)} mm in 4 s, pitch ${(v.pitch * 57.3).toFixed(1)} deg`;
});

test('holds on a 20 degree side slope', () => {
  const s = Math.tan(20 * Math.PI / 180);
  const v = new Vehicle(new Ground((x) => x * s, SURF.DIRT));
  v.drive.manual = true;
  drive(v, 3, 0, 1);
  const x0 = v.chassis.px; drive(v, 3, 0, 1);
  assert.ok(Math.abs(v.chassis.px - x0) < 0.002, `slid ${(v.chassis.px - x0).toFixed(4)} m`);
  return `roll ${(v.roll * 57.3).toFixed(1)} deg, loads ${loads(v)}`;
});

// The body and the axle housings feel the ground at points, so whatever is narrower than the gap between two of them
// and comes up inside it is not felt at all. A spike 50 cm wide at its foot, between the wheels, crossed at 5 km/h.
test('feels a narrow rock between the wheels', () => {
  const over = (x, h) => {
    const v = new Vehicle(new Ground((gx, gz) => h * Math.max(0, 1 - Math.abs(gx - x) / 0.25) * Math.max(0, 1 - Math.abs(gz - 5) / 0.25), SURF.ROCK)), touched = new Set();
    v.reset(0, 0, 0); v.drive.transfer = 2;
    for (let i = 0; i < 12 / DT && v.chassis.pz < 9; i++) {
      if (i % 16 === 0) v.applyDriver(v.speed < 5 / 3.6 ? 0.4 : 0, 0, 0, 0, 0.016);
      v.step(DT);
      if (v.hullB.some(Boolean)) touched.add('the belly');
      for (const a of v.axles) if (a.bristle.some(Boolean)) touched.add(`the ${a.cfg.name} axle`);
    }
    assert.ok(finite(v));
    return [...touched];
  };
  const missed = [];
  for (const x of [0, 0.12, 0.25, 0.38, 0.5]) for (const side of x ? [1, -1] : [1]) if (!over(x * side, 0.4).some((t) => t.endsWith('axle'))) missed.push(`${(x * 100).toFixed(0)} cm to the ${side > 0 ? 'left' : 'right'}`);
  const low = over(-0.25, 0.25);   // on the right: the front differential hangs lower, on the left
  assert.ok(!missed.length, `a spike 40 cm high passes through both axle housings when it stands beside the centre line, ${missed.join(', ')}. Close the gap between the points of "ground" in src/physics/config.js`);
  assert.ok(!low.length, `a spike 25 cm high, 25 cm to the right of the centre line, should pass under the axle tubes, which are 29 cm up, but it touched ${low.join(' and ')}`);
  return `a spike 40 cm high touches an axle housing wherever it stands between the wheels; one of 25 cm passes under the tubes`;
});

test('accelerates and brakes on asphalt', () => {
  const v = new Vehicle(new Ground(() => 0));
  v.drive.transfer = 0;
  run(v, 1.5);
  let t100 = null, t = 0, peakG = 0, last = 0;
  drive(v, 40, 1, 0, 0, () => {
    t += DT;
    if (t100 === null && v.kmh >= 100) t100 = t;
    if (Math.round(t / DT) % 100 === 0) { peakG = Math.max(peakG, (v.speed - last) / 0.1 / 9.81); last = v.speed; }
  });
  const top = v.kmh, gear = v.drive.gearLabel, rpm = v.drive.rpm;
  assert.ok(finite(v));
  assert.ok(t100 > 7 && t100 < 14, `0-100 km/h in ${t100}`);
  assert.ok(top > 150 && top < 210, `top speed ${top}`);
  // brake from 100 km/h
  const v2 = new Vehicle(new Ground(() => 0));
  run(v2, 1);
  drive(v2, 30, 1, 0, 0, () => { if (v2.kmh > 100) v2.throttle = 0; });
  let z0 = null, dist = null; t = 0;
  for (let i = 0; i < 20000 && dist === null; i++) {
    if (i % 16 === 0) v2.applyDriver(v2.kmh < 100 && z0 === null ? 1 : 0, z0 !== null ? 1 : 0, 0, 0, 0.016);
    if (z0 === null && v2.kmh >= 100) z0 = v2.chassis.pz;
    v2.step(DT);
    if (z0 !== null && v2.speed < 0.2) dist = v2.chassis.pz - z0;
  }
  assert.ok(dist > 35 && dist < 60, `braking distance ${dist}`);
  return `0-100 in ${t100.toFixed(1)} s, peak ${peakG.toFixed(2)} g, top ${top.toFixed(0)} km/h in ${gear} at ${rpm.toFixed(0)} rpm, 100-0 in ${dist.toFixed(1)} m`;
});

test('corners without tripping at 60 km/h on dirt', () => {
  const v = new Vehicle(new Ground(() => 0, SURF.DIRT));
  run(v, 1);
  drive(v, 12, 1, 0, 0, () => { if (v.kmh > 60) v.throttle = 0.25; });
  let maxRoll = 0, x0 = v.chassis.px, z0 = v.chassis.pz, h0 = v.heading;
  drive(v, 4, 0.3, 0, 0.5, () => { maxRoll = Math.max(maxRoll, Math.abs(v.roll)); });
  assert.ok(finite(v) && !v.upsideDown, 'rolled over');
  const turned = Math.abs(v.heading - h0);
  assert.ok(turned > 0.3, `barely turned: ${turned}`);
  return `turned ${(turned * 57.3).toFixed(0)} deg, max roll ${(maxRoll * 57.3).toFixed(1)} deg, speed ${v.kmh.toFixed(0)} km/h, moved ${Math.hypot(v.chassis.px - x0, v.chassis.pz - z0).toFixed(0)} m`;
});

test('climbs a 30 degree rock slope in low range', () => {
  const s = Math.tan(30 * Math.PI / 180);
  const v = new Vehicle(new Ground((_, z) => (z > 6 ? (z - 6) * s : 0), SURF.ROCK));
  v.drive.transfer = 2;
  run(v, 1);
  drive(v, 12, 0.6, 0);
  assert.ok(finite(v));
  assert.ok(v.chassis.pz > 15, `only reached z=${v.chassis.pz.toFixed(1)}`);
  return `reached z=${v.chassis.pz.toFixed(1)} m at ${v.kmh.toFixed(1)} km/h, gear ${v.drive.gearLabel}, ${v.drive.rpm.toFixed(0)} rpm, loads ${loads(v)}`;
});

test('engine braking holds a 15 degree descent in 4L first gear', () => {
  const s = Math.tan(15 * Math.PI / 180);
  const v = new Vehicle(new Ground((_, z) => -z * s, SURF.DIRT));
  v.drive.transfer = 2; v.drive.manual = true; v.drive.select(1); v.autoHold = false;
  drive(v, 20, 0, 0);
  assert.ok(finite(v));
  assert.ok(v.kmh > 1 && v.kmh < 14, `descent speed ${v.kmh}`);
  return `settles at ${v.kmh.toFixed(1)} km/h, ${v.drive.rpm.toFixed(0)} rpm, lock-up ${v.drive.lockup.toFixed(2)}`;
});

// Diagonal bumps lift opposite corners: with open differentials the truck is stuck, with lockers it drives out.
const twist = (x, z) => {
  const bump = (cx, cz) => { const r = Math.hypot(x - cx, z - cz) / 1.1; return r < 1 ? 0.55 * 0.5 * (1 + Math.cos(Math.PI * r)) : 0; };
  return Math.max(bump(0.8, 1.32 + 0.2), bump(-0.8, -1.43 + 0.2)) + (z > 4 ? Math.min((z - 4) * 0.3, 3) : 0);
};
test('cross-axle: articulation and differential locks', () => {
  const v = new Vehicle(new Ground(twist, SURF.ROCK));
  v.drive.transfer = 2;
  v.chassis.py += 0.62; for (const a of v.axles) a.body.py += 0.62;
  run(v, 4);
  const art = v.axles.map((a) => (a.roll * 57.3).toFixed(1)), ld = loads(v);
  assert.ok(finite(v));
  assert.ok(Math.abs(v.axles[0].roll - v.axles[1].roll) > 0.12, `axles barely articulate: ${art}`);
  assert.equal(v.reseats, 0);
  return `axle roll front/rear ${art} deg, loads ${ld}, body roll ${(v.roll * 57.3).toFixed(1)} deg, struts ${v.axles.map((a) => a.struts.map((s) => s.len.toFixed(3)))}, pos ${v.chassis.px.toFixed(2)},${v.chassis.pz.toFixed(2)}`;
});

test('one wheel on ice: open differential spins, locker drives', () => {
  const ice = (x, z) => (x > 0 && z > -3 ? SURF.MUD : SURF.ROCK);
  const s = Math.tan(14 * Math.PI / 180);
  const mk = (lock) => {
    const v = new Vehicle(new Ground((_, z) => z * s, ice));
    v.drive.transfer = 0; v.drive.lockR = lock; v.autoHold = true;
    run(v, 1.5); drive(v, 6, 0.45, 0);
    return v;
  };
  const open = mk(false), locked = mk(true);
  assert.ok(finite(open) && finite(locked));
  assert.ok(locked.chassis.pz > open.chassis.pz + 1, `open ${open.chassis.pz.toFixed(2)} locked ${locked.chassis.pz.toFixed(2)}`);
  return `2H up 14 deg, left wheels on mud: open diff ${open.chassis.pz.toFixed(1)} m (wheel speeds ${open.wheels.slice(2).map((w) => w.omega.toFixed(1))}), locked ${locked.chassis.pz.toFixed(1)} m`;
});

test('survives a 1.2 m drop and a rollover', () => {
  const v = new Vehicle(new Ground(() => 0, SURF.DIRT));
  v.chassis.py += 1.2; for (const a of v.axles) a.body.py += 1.2;
  let peak = 0; run(v, 3, () => { peak = Math.max(peak, ...v.wheels.map((w) => w.N)); });
  assert.ok(finite(v) && Math.abs(v.chassis.vy) < 0.02, `not at rest: vy=${v.chassis.vy}`);
  const r = new Vehicle(new Ground(() => 0, SURF.DIRT));
  r.chassis.py += 1.5; for (const a of r.axles) a.body.py += 1.5;
  r.chassis.wz = 4; for (const a of r.axles) a.body.wz = 4;
  run(r, 6);
  const e = Math.hypot(r.chassis.vx, r.chassis.vy, r.chassis.vz);
  assert.ok(finite(r) && e < 0.05 && r.chassis.py < 2.5, `after rollover: speed ${e}, height ${r.chassis.py}`);
  return `drop peak tyre load ${(peak / 1000).toFixed(1)} kN; tumbled truck rests at height ${r.chassis.py.toFixed(2)} m, up.y ${r.chassis.r11.toFixed(2)}`;
});


test('step steer at 100 km/h on asphalt', () => {
  const v = new Vehicle(new Ground(() => 0));
  run(v, 1);
  drive(v, 30, 1, 0, 0, () => { if (v.kmh > 100) v.throttle = 0.3; });
  let maxRoll = 0, maxLat = 0, lift = 0, pvx = v.chassis.vx, pvz = v.chassis.vz, n = 0;
  drive(v, 5, 0.3, 0, 1, () => {
    maxRoll = Math.max(maxRoll, Math.abs(v.roll));
    if (++n % 50 === 0) {
      const ax = (v.chassis.vx - pvx) / 0.05, az = (v.chassis.vz - pvz) / 0.05; pvx = v.chassis.vx; pvz = v.chassis.vz;
      maxLat = Math.max(maxLat, Math.abs(ax * v.chassis.r00 + az * v.chassis.r20) / 9.81);
    }
    if (v.wheels.filter((w) => !w.contact).length >= 2) lift++;
  });
  assert.ok(finite(v) && !v.upsideDown && maxRoll < 0.5, `rolled: ${(maxRoll * 57.3).toFixed(1)} deg`);
  return `max roll ${(maxRoll * 57.3).toFixed(1)} deg, peak lateral ${maxLat.toFixed(2)} g, two wheels off the ground for ${lift} ms, upside down: ${v.upsideDown}, speed after ${v.kmh.toFixed(0)} km/h`;
});

test('full-lock circle in 2H and 4H on asphalt (transfer case wind-up)', () => {
  const out = [];
  for (const mode of [0, 1]) {
    const v = new Vehicle(new Ground(() => 0));
    v.drive.transfer = mode; run(v, 1);
    let minX = 1e9, maxX = -1e9;
    drive(v, 25, 0.12, 0, 1, () => { minX = Math.min(minX, v.chassis.px); maxX = Math.max(maxX, v.chassis.px); });
    assert.ok(finite(v));
    out.push(`${['2H', '4H'][mode]}: circle diameter ${(maxX - minX).toFixed(1)} m at ${v.kmh.toFixed(1)} km/h, centre lock torque ${(v.drive.lam[1] / DT).toFixed(0)} Nm`);
  }
  return out.join('; ');
});

test('hits a 0.3 m ledge at 15 km/h and a jump at 60 km/h', () => {
  const v = new Vehicle(new Ground((_, z) => (z > 12 ? 0.3 : z > 11.5 ? (z - 11.5) * 0.6 : 0), SURF.ROCK));
  run(v, 1);
  let peak = 0;
  drive(v, 8, 0.5, 0, 0, () => { if (v.kmh > 15) v.throttle = 0.1; peak = Math.max(peak, ...v.wheels.map((w) => w.N)); });
  assert.ok(finite(v) && v.chassis.pz > 14, `stuck at z=${v.chassis.pz}`);
  const ramp = (_, z) => (z > 150 && z < 162 ? (z - 150) * 0.15 : 0);
  const j = new Vehicle(new Ground(ramp, SURF.DIRT));
  run(j, 1);
  let air = 0, top = 0, peakJ = 0;
  drive(j, 22, 1, 0, 0, () => {
    if (j.kmh > 60) j.throttle = 0.3;
    if (j.wheels.every((w) => !w.contact)) air++;
    top = Math.max(top, j.chassis.py); peakJ = Math.max(peakJ, ...j.wheels.map((w) => w.N));
  });
  assert.ok(finite(j) && !j.upsideDown, 'crashed on landing');
  return `ledge: peak tyre load ${(peak / 1000).toFixed(1)} kN, reseats ${v.reseats}; jump: ${air} ms airborne, apex ${top.toFixed(2)} m, landing peak ${(peakJ / 1000).toFixed(1)} kN, reseats ${j.reseats}`;
});

// The links and springs of an axle fit in a second place too, with the axle above the frame. Only the wheel arches keep it from getting there.
test('no wheel ends up inside the body, however hard it is hit', () => {
  const at = new Float64Array(3), up = (v, w) => { const c = v.chassis, ax = v.axles[w.axle]; ax.body.toWorld(w.lx, 0, 0, at); return c.r01 * (at[0] - c.px) + c.r11 * (at[1] - c.py) + c.r21 * (at[2] - c.pz) - ax.cfg.y - v.cfg.archRoom; };
  const fitted = (kit) => buildVehicle(applyUpgrades(STOCK, kitNamed(kit)).spec, ENV), short = buildVehicle(mergeSpec(STOCK, SWB.overrides), ENV), told = [];
  const all = [0.3, 0.5, 0.65, 0.8, 1.2].flatMap((h) => [4, 6, 8, 11, 14, 18, 22, 28].flatMap((speed) => [0, 1].flatMap((drop) => [[h, false, speed, drop], [h * 1.1, true, speed, drop]])));
  for (const [name, cfg, hits] of [['the stock truck', VEHICLE, all], ['the short one', short, all.filter((_, i) => i % 5 === 0)], ['Trail', fitted('trail'), all.filter((_, i) => i % 5 === 1)], ['Rock crawler', fitted('rock'), all.filter((_, i) => i % 5 === 2)]]) {
    let most = -1;
    for (const [h, half, speed, drop] of hits) {
      const v = new Vehicle(new Ground((x, z) => (half && x < 0) || z < 6 ? 0 : z < 6.05 ? (z - 6) / 0.05 * h : h), cfg);
      v.reset(0, 0, 0); for (const b of [v.chassis, ...v.axles.map((a) => a.body)]) { b.vz = speed; b.py += drop; } for (const w of v.wheels) w.omega = speed / cfg.tire.radius;
      const what = `${name}, a step of ${h.toFixed(2)} m${half ? ' on one side' : ''} at ${(speed * 3.6).toFixed(0)} km/h${drop ? ', dropped from 1 m' : ''}`;
      run(v, 3, () => { for (const w of v.wheels) { const x = up(v, w); if (x > most) most = x; } });
      assert.ok(finite(v), `${what}: lost`);
      for (const w of v.wheels) assert.ok(up(v, w) < 0.04, `${what}: wheel ${w.i} is left ${(up(v, w) * 100).toFixed(0)} cm past its arch`);
    }
    assert.ok(most < 0.13, `${name}: a wheel got ${(most * 100).toFixed(0)} cm past its arch`);
    told.push(`${name} ${hits.length} hits, ${(most * 100).toFixed(0)} cm`);
  }
  return `none is left there; the furthest one got past its arch for a moment: ${told.join('; ')}`;
});

test('tracks straight under full throttle (no torque steer)', () => {
  const v = new Vehicle(new Ground(() => 0, SURF.DIRT));
  run(v, 1);
  let roll = 0;
  drive(v, 7, 1, 0, 0, () => { roll = Math.max(roll, Math.abs(v.roll)); });
  assert.ok(finite(v) && Math.abs(v.chassis.px) < 1.2, `drifted ${v.chassis.px.toFixed(2)} m sideways`);
  return `sideways drift ${v.chassis.px.toFixed(2)} m over ${v.chassis.pz.toFixed(0)} m, body twists up to ${(roll * 57.3).toFixed(1)} deg against the prop-shaft torque`;
});

test('stays composed over a 40 cm crest at 80 km/h', () => {
  const crest = (_, z) => (z > 120 && z < 128 ? 0.2 * (1 - Math.cos(2 * Math.PI * (z - 120) / 8)) : 0);
  const v = new Vehicle(new Ground(crest, SURF.DIRT));
  let rise = 0, flips = 0, last = 0;
  drive(v, 16, 1, 0, 0, () => {
    if (v.kmh > 80) v.throttle = 0.15;
    if (v.chassis.pz < 110) return;
    rise = Math.max(rise, v.chassis.py - crest(0, v.chassis.pz) - VEHICLE.rideHeight);
    const s = Math.sign(v.chassis.vy); if (Math.abs(v.chassis.vy) > 0.25 && s !== last) { flips++; last = s; }
  });
  assert.ok(finite(v) && !v.upsideDown && rise < 0.95 && flips <= 6, `body rose ${rise.toFixed(2)} m and reversed ${flips} times`);
  return `body rises ${(rise * 100).toFixed(0)} cm and changes vertical direction ${flips} times before it settles`;
});

test('handbrake turn', () => {
  // From 50 km/h on dirt: wheel hard over and the handbrake pulled for 3 s. Returns how far the truck turned
  // and how fast the rear wheels kept turning, as a share of the road speed.
  const turn = (mode) => {
    const v = new Vehicle(new Ground(() => 0, SURF.DIRT)); v.drive.transfer = mode;
    for (let i = 0; i < 30 / DT && v.kmh < (mode === 2 ? 30 : 50); i++) { if (i % 16 === 0) v.applyDriver(1, 0, 0, 0, 0.016); v.step(DT); }
    const h0 = v.heading; let rear = 0, n = 0;
    for (let i = 0; i < 3 / DT; i++) {
      if (i % 16 === 0) v.applyDriver(0, 0, 1, 1, 0.016);
      v.step(DT);
      if (i < 1000 && v.speed > 3) { rear += (v.wheels[2].omega + v.wheels[3].omega) * v.cfg.tire.radius / 2 / v.speed; n++; }
    }
    assert.ok(finite(v) && !v.upsideDown);
    return [Math.abs(Math.atan2(Math.sin(v.heading - h0), Math.cos(v.heading - h0))) * 57.3, rear / n];
  };
  const [h2, r2] = turn(0), [h4, r4] = turn(1), [hl, rl] = turn(2);
  assert.ok(h2 > 90 && r2 < 0.4, `2H: turned ${h2.toFixed(0)} deg, rear wheels at ${(r2 * 100).toFixed(0)} %`);
  assert.ok(h4 > 90 && r4 < 0.4, `4H: turned ${h4.toFixed(0)} deg, rear wheels at ${(r4 * 100).toFixed(0)} %`);
  assert.ok(rl > 0.4, `4L: the axles must stay tied, rear wheels at ${(rl * 100).toFixed(0)} %`);
  return `from 50 km/h the truck swings round ${h2.toFixed(0)} deg in 2H and ${h4.toFixed(0)} deg in 4H with the rear wheels locked; in 4L the axles stay tied (rear wheels at ${(rl * 100).toFixed(0)} % of road speed, ${hl.toFixed(0)} deg)`;
});

test('the ground answers into the caller\'s array and keeps nothing', () => {
  const T = Terrain.flat({ size: 64, cell: 0.5, level: 10, surface: SURF.DIRT }), out = new Float64Array(3);
  T.heights[T.nv * 70 + 70] = 10.4; T.surf[T.nv * 64 + 64] = SURF.SAND | (16 << 3); T.mudPits = [{ x: 10, z: 10, rx: 3, rz: 3, y: 9.9 }]; T.rebuildFluid();
  T.probe(3.1, 3.2, out); T.sample(3.1, 3.2);
  assert.ok(out[0] === T.h && out[1] === T.gx && out[2] === T.gz && T.h > 10, 'probe and sample disagree');
  assert.ok(T.surfaceAt(0, 0, out) === SURF.SAND && Math.abs(out[0] - 16 / 31) < 1e-12 && T.fluidAt(10, 10, out) === 2 && out[0] === 9.9 && T.fluidAt(-20, -20, out) === 0 && T.propsNear(0, 0).length === 0);
  // A truck driving on it leaves the terrain's own readings alone: the physics reads nothing off the ground but the answers.
  T.h = 123; T.gx = 4; T.rut = 0.25; T.fluidY = -7;
  const v = new Vehicle(T); v.reset(9, 2, 0.4); drive(v, 3, 0.6, 0, 0.3);
  assert.ok(finite(v) && Math.hypot(v.chassis.px - 9, v.chassis.pz - 2) > 1, 'the truck did not drive');
  assert.ok(T.h === 123 && T.gx === 4 && T.rut === 0.25 && T.fluidY === -7, 'the step wrote to the terrain');
  let said = ''; try { new Vehicle({ probe() {}, sample() {} }); } catch (e) { said = e.message; }
  assert.match(said, /cannot be driven on: it has no surfaceAt, fluidAt, propsNear/);
  assert.equal(checkGround(analyticGround()) && GROUND.length, 4);
  return `a ground is anything with ${GROUND.join(', ')}; after 3 s of driving the terrain's own h, gx, rut and fluidY are as they were`;
});

test('which wheels steer, brake and take the handbrake comes from the config', () => {
  const stock = new Vehicle(new Ground(() => 0, SURF.DIRT));
  assert.deepEqual(stock.wheels.map((w) => [w.steers, w.brakeMax, w.handMax]), [[true, 3850, 0], [true, 3850, 0], [false, 2350, 2900], [false, 2350, 2900]]);
  // The same truck steered by its rear axle: the rear wheels turn, the front ones stay straight, and it yaws the other way.
  const cfg = buildVehicle(mergeSpec(STOCK, { axles: [{ steer: false }, { steer: true }] }), ENV), rear = new Vehicle(new Ground(() => 0, SURF.DIRT), cfg);
  drive(stock, 4, 0.5, 0, 0.5); drive(rear, 4, 0.5, 0, 0.5);
  assert.ok(rear.wheels[0].steer === 0 && rear.wheels[1].steer === 0 && rear.wheels[2].steer > 0.1 && rear.wheels[3].steer > 0.1, 'the rear wheels did not steer');
  assert.ok(stock.wheels[0].steer > 0.1 && stock.wheels[2].steer === 0 && stock.heading * rear.heading < 0 && Math.abs(rear.heading) > 0.2 && finite(rear), `headings ${stock.heading.toFixed(2)} and ${rear.heading.toFixed(2)}`);
  return `front-steered the truck turns ${(stock.heading * 57.3).toFixed(0)}° in 4 s, rear-steered ${(rear.heading * 57.3).toFixed(0)}°`;
});

test('the step is a list of parts, and a new part is added without touching it', () => {
  const v = new Vehicle(new Ground(() => 0, SURF.ASPHALT)), plain = new Vehicle(new Ground(() => 0, SURF.ASPHALT));
  const names = v.parts.map((p) => p.constructor.name).join(', ');
  assert.equal(names, 'Recovery, Damage, Steering, SolidAxle, SolidAxle, Tyres, BodyContacts, Trunks, Aero, Wading, Brakes, Driveline');
  // A dead weight dragged on a rope: it pulls back on the chassis, harder the faster it goes, and counts the metres.
  class Drag {
    constructor(truck) { this.v = truck; this.state = new Float64Array(1); this.afters = 0; }
    apply() { const c = this.v.chassis, k = 600 + 120 * Math.abs(this.v.speed); c.addForceAt(-k * c.r02 * Math.sign(this.v.speed), 0, -k * c.r22 * Math.sign(this.v.speed), c.px, c.py, c.pz); }
    after(dt) { this.state[0] += Math.abs(this.v.speed) * dt; this.afters++; }
  }
  const size = v.stateSize, drag = v.addPart(new Drag(v));
  drive(v, 6, 1, 0); drive(plain, 6, 1, 0);
  assert.ok(v.stateSize === size + 1 && drag.afters === 6000 && Math.abs(drag.state[0] - (v.chassis.pz - 0)) < 0.5, `the part counted ${drag.state[0].toFixed(1)} m`);
  assert.ok(v.kmh < plain.kmh - 3 && v.kmh > 20, `with the drag ${v.kmh.toFixed(0)} km/h, without ${plain.kmh.toFixed(0)}`);
  // What the part carries is part of the vehicle's state.
  const s = v.getState(), metres = drag.state[0];
  drive(v, 1, 1, 0); v.setState(s);
  assert.ok(drag.state[0] === metres && s[s.length - 1] === metres);
  v.reset(0, 0, 0); assert.equal(drag.state[0], 0);
  return `${v.parts.length - 1} parts make up the step (${names}); with a drag added as the last the truck reaches ${v.kmh.toFixed(0)} km/h in 6 s instead of ${plain.kmh.toFixed(0)}, and the drag's own count travels with the vehicle's state`;
});

test('tyre models: the brush model against a steady-state slip model', () => {
  const cfgOf = (model) => buildVehicle(mergeSpec(STOCK, { tire: { model } }), ENV);
  assert.deepEqual(Object.keys(TYRE_MODELS), ['brush', 'slip']);
  assert.match(configFaults(cfgOf('magic'))[0], /"tire.model" is "magic"; the tyre models are: brush, slip/);
  // At speed the two agree: a full-throttle run, then a full stop, on asphalt.
  const sprint = (model) => { const v = new Vehicle(new Ground(() => 0, SURF.ASPHALT), cfgOf(model)); drive(v, 6, 1, 0); const top = v.kmh, at = v.chassis.pz; drive(v, 3, 0, 1); assert.ok(finite(v)); return [top, at, v.chassis.pz - at]; };
  const [bTop, bRun, bStop] = sprint('brush'), [sTop, sRun, sStop] = sprint('slip');
  assert.ok(Math.abs(sTop / bTop - 1) < 0.08 && Math.abs(sRun / bRun - 1) < 0.1 && Math.abs(sStop / bStop - 1) < 0.25, `brush ${bTop.toFixed(0)} km/h, ${bRun.toFixed(0)} m, stops in ${bStop.toFixed(0)} m; slip ${sTop.toFixed(0)} km/h, ${sRun.toFixed(0)} m, ${sStop.toFixed(0)} m`);
  // Parked on a 15 degree slope, held by its brakes, they differ: the brush model holds, the slip model has nothing to hold with.
  const park = (model) => { const s = Math.tan(15 * Math.PI / 180), v = new Vehicle(new Ground((_, z) => z * s, SURF.DIRT), cfgOf(model)); run(v, 2); const at = v.chassis.pz; run(v, 6); return (at - v.chassis.pz) * 100; };
  const held = park('brush'), crept = park('slip');
  assert.ok(Math.abs(held) < 1 && crept > 5, `brush moved ${held.toFixed(1)} cm, slip ${crept.toFixed(1)} cm`);
  return `on asphalt both reach about ${bTop.toFixed(0)} km/h in 6 s (slip model ${sTop.toFixed(0)}) and stop in ${bStop.toFixed(0)} and ${sStop.toFixed(0)} m; parked on a 15° slope for 6 s the brush model moves ${Math.abs(held).toFixed(1)} cm and the slip model creeps ${crept.toFixed(0)} cm`;
});

test('speed of the solver', () => {
  const v = new Vehicle(new Ground((x, z) => 0.2 * Math.sin(x * 0.7) * Math.cos(z * 0.5), SURF.DIRT));
  const t0 = performance.now(); drive(v, 10, 0.5, 0, 0.2); const ms = performance.now() - t0;
  assert.ok(finite(v));
  return `10 s of simulation in ${ms.toFixed(0)} ms (${(ms / 100).toFixed(1)} % of real time)`;
});

for (const r of results) console.log(r.join('  '));
