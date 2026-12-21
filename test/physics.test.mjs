// Headless checks of the vehicle physics on analytic ground. Run: node test/physics.test.mjs
import assert from 'node:assert/strict';
import { Vehicle } from '../src/physics/vehicle.js';
import { VEHICLE, ENV } from '../src/physics/config.js';
import { SURF, SURFACES, FLUIDS, LEGACY_SURFACES, FILE_VERSION, surfaceTable } from '../src/surfaces.js';

const NONE = [];
class Ground {
  constructor(fn, surf = SURF.ASPHALT) { this.fn = fn; this.surf = typeof surf === 'function' ? surf : () => surf; this.h = 0; this.gx = 0; this.gz = 0; this.fluidY = 0; }
  sample(x, z) { const e = 1e-3, h = this.fn(x, z); this.h = h; this.gx = (this.fn(x + e, z) - h) / e; this.gz = (this.fn(x, z + e) - h) / e; }
  surface(x, z) { return this.surf(x, z); }
  fluid() { return 0; }
  treesNear() { return NONE; }
}

const DT = VEHICLE.substep;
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
  assert.equal(new Set(surfaceTable()).size, SURFACES.length, 'two surfaces in src/surfaces.js share an id');
  assert.ok(SURFACES.length <= 8 && FLUIDS[0] === null && SURF.MUD === surfaceTable().indexOf('mud'));
  assert.equal(FILE_VERSION, surfaceTable().join() === LEGACY_SURFACES.join() ? 1 : 2);
  return `${SURFACES.length} surfaces (${surfaceTable().join(', ')}) and ${FLUIDS.length - 1} fluids; files are written as version ${FILE_VERSION}`;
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

test('speed of the solver', () => {
  const v = new Vehicle(new Ground((x, z) => 0.2 * Math.sin(x * 0.7) * Math.cos(z * 0.5), SURF.DIRT));
  const t0 = performance.now(); drive(v, 10, 0.5, 0, 0.2); const ms = performance.now() - t0;
  assert.ok(finite(v));
  return `10 s of simulation in ${ms.toFixed(0)} ms (${(ms / 100).toFixed(1)} % of real time)`;
});

for (const r of results) console.log(r.join('  '));
