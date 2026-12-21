// Checks how a vehicle is built from its spec, the vehicle files and the vehicles in vehicles/.
// Run: node test/vehicles.test.mjs
import { Vehicle } from '../src/physics/vehicle.js';
import { STOCK, STOCK_TYPED, VEHICLE, ENV } from '../src/physics/config.js';
import { buildVehicle, mergeSpec, stretch, overrideFaults, configFaults } from '../src/physics/build.js';
import { SURF } from '../src/surfaces.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const DT = ENV.substep, NONE = [];
/** Level ground of one surface. */
const flat = (surf = SURF.ASPHALT) => ({ h: 0, gx: 0, gz: 0, fluidY: 0, sample() { this.h = 0; }, surface: () => surf, fluid: () => 0, treesNear: () => NONE });
/** Put a vehicle down and let it come to rest. */
const settle = (cfg, seconds = 4) => { const v = new Vehicle(flat(), cfg); for (let i = 0, n = seconds / DT; i < n; i++) { if (i % 16 === 0) v.applyDriver(0, 0, 0, 0, 0.016); v.step(DT); } return v; };

// The stock truck: what buildVehicle derives agrees with what was set by hand when it was tuned.
{
  const d = buildVehicle(STOCK, ENV), loads = d.axles.map((a) => a.load);
  const near = Math.abs(loads[0] - STOCK_TYPED.loads[0]) < 2 && Math.abs(loads[1] - STOCK_TYPED.loads[1]) < 2 && Math.abs(d.rideHeight - VEHICLE.rideHeight) < 0.003 && Math.abs(d.axles[0].ground[3][0] - VEHICLE.axles[0].ground[3][0]) < 0.011;
  check(near && d.wheelbase === VEHICLE.wheelbase && VEHICLE.axles[0].links[0][2] === STOCK.axles[0].z + STOCK.axles[0].links[0][2] && VEHICLE.axles[0].ground.length === STOCK.axles[0].ground.length + 8,
    `stock: derived spring loads ${loads.map((l) => l.toFixed(0)).join(' and ')} N against ${STOCK_TYPED.loads.join(' and ')} set by hand; ride height ${(d.rideHeight * 1000).toFixed(0)} mm against ${(VEHICLE.rideHeight * 1000).toFixed(0)}`);
}

// A changed spec: one value of one axle changes that value only, lists are replaced whole, and nothing of the base is touched.
const SHORT = { chassis: { mass: 1650, ix: 1820, iy: 1950, iz: 665 }, axles: [{ z: 1.14 }, { z: -1.21, kArb: 4000 }], gears: [3.5, 2.0, 1.3, 1.0] };
{
  const before = JSON.stringify(STOCK), s = mergeSpec(STOCK, SHORT);
  const kept = s.axles[0].k === STOCK.axles[0].k && s.axles[1].kArb === 4000 && s.axles[1].links.length === 4 && s.gears.length === 4 && s.chassis.cdA === STOCK.chassis.cdA && s.tire.radius === STOCK.tire.radius;
  // The body follows the axles: the overhangs keep their length, the middle is shorter.
  const nose = s.chassis.hull[17][2] - STOCK.chassis.hull[17][2], tail = s.chassis.hull[22][2] - STOCK.chassis.hull[22][2];
  const own = mergeSpec(STOCK, { ...SHORT, chassis: { hull: [[0, -0.3, 0]] } });
  check(kept && JSON.stringify(STOCK) === before && Math.abs(nose + 0.18) < 1e-9 && Math.abs(tail - 0.22) < 1e-9 && s.chassis.hull.length === 37 && own.chassis.hull.length === 1 && own.chassis.floats.length === 6,
    `merge: with the wheelbase cut from ${VEHICLE.wheelbase.toFixed(2)} to ${(s.axles[0].z - s.axles[1].z).toFixed(2)} m the nose of the body moves ${(-nose * 100).toFixed(0)} cm back and the tail ${(tail * 100).toFixed(0)} cm forward; the base spec is untouched`);
  const z = stretch(1.32, -1.43, 1.14, -1.21), same = stretch(1.32, -1.43, 1.32, -1.43);
  const rigid = Math.abs(z(1.32) - 1.14) < 1e-12 && Math.abs(z(0.8) - 0.62) < 1e-12 && Math.abs(z(2.1) - 1.92) < 1e-12 && Math.abs(z(-1.43) + 1.21) < 1e-12 && Math.abs(z(-0.9) + 0.68) < 1e-12;
  let rising = true; for (let x = -2.4; x < 2.4; x += 0.01) if (!(z(x + 0.01) > z(x))) rising = false;
  check(rigid && rising && same(0.123) === 0.123 && Math.abs(z(-0.055) - (z(-0.78) + z(0.67)) / 2) < 1e-9, 'stretch: the wheel arches move with their axles in one piece, and the middle of the body takes up the difference evenly');
}

// A vehicle built from the changed spec sits level at rest, on springs loaded for its own weight.
{
  const cfg = buildVehicle(mergeSpec(STOCK, SHORT), ENV), v = settle(cfg);
  const weight = (cfg.chassis.mass + cfg.axles[0].mass + cfg.axles[1].mass) * ENV.gravity, carried = v.wheels.reduce((s, w) => s + w.N, 0);
  const pitch = v.pitch * 57.2958, sag = v.axles.map((ax) => ax.struts[0].len - ax.cfg.springLen);
  check(Math.abs(carried / weight - 1) < 0.01 && Math.abs(pitch) < 0.4 && sag.every((s) => Math.abs(s) < 0.006) && Math.abs(v.speed) < 0.02 && cfg.axles[0].load < VEHICLE.axles[0].load - 500,
    `built: a ${cfg.chassis.mass} kg short-wheelbase variant comes to rest level (${pitch.toFixed(2)}° pitch), its springs within ${(Math.max(...sag.map(Math.abs)) * 1000).toFixed(1)} mm of their set length, the wheels carrying ${(carried / 9.81).toFixed(0)} kg`);
}

// What is wrong with a spec is said in words that name the value.
{
  const slips = overrideFaults(STOCK, { chasis: { mass: 1 }, tire: { radius: '0.4', widht: 0.3 }, axles: [{ z: 1 }, null, {}], gears: 4, features: { abs: 'yes' } });
  const axle = overrideFaults(STOCK, { axles: [{ zz: 1 }, null] });
  const blown = configFaults(buildVehicle(mergeSpec(STOCK, { chassis: { mass: NaN } }), ENV)), long = configFaults(buildVehicle(mergeSpec(STOCK, { axles: [{ z: 2.4 }, { z: -1.5 }], tire: { radius: 0.6 }, gears: [] }), ENV));
  check(slips.length === 6 && /"chasis" is not a value a vehicle has/.test(slips[0]) && /"tire.radius" must be a number, not text/.test(slips[1]) && axle.length === 1 && /"axles\[0\].zz"/.test(axle[0]) && slips.some((s) => /at most 2 entries/.test(s)) && slips.some((s) => /"gears" must be a list/.test(s))
    && overrideFaults(STOCK, SHORT).length === 0 && configFaults(VEHICLE).length === 0 && /chassis.mass is not a number/.test(blown[0]) && long.some((s) => /wheelbase is 3.9 m; it must be between 2 and 3.4 m/.test(s)) && long.some((s) => /tyre radius/.test(s)) && long.some((s) => /"gears" must list/.test(s)),
    `faults: "${slips[0].slice(0, 44)}…", "${slips[1]}", "${long[0]}"`);
}
