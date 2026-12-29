// The safety net for changes that are meant to leave the driving alone: the same inputs give the same truck
// twice over, the step does not allocate, every lab start still ends the way its lab expects, and the whole
// bench and a mixed drive still match test/baseline.json (see tools/baseline.mjs).
// Run: node test/baseline.test.mjs
import v8 from 'node:v8';
import vm from 'node:vm';
import { Vehicle } from '../src/physics/vehicle.js';
import { VEHICLE, ENV } from '../src/physics/config.js';
import { expected, buildLab, newLab } from '../src/lab.js';
import { layThing, digPool, settle } from '../src/terrainEdit.js';
import { PROP } from '../src/props.js';
import { loadVehicle, rebuildIndex } from '../tools/vehicles.mjs';
import { ROOT } from '../tools/labs.mjs';
import { digest } from '../tools/digest.mjs';
import { benchAll, line } from '../tools/bench.mjs';
import { mixedGround, mixedDrive, measure, measureKits, compare, readBaseline } from '../tools/baseline.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const DT = ENV.substep;

// The same inputs, run twice on ground built twice, give the same vehicle state to the last bit.
const ground = await mixedGround(), first = mixedDrive(ground), again = mixedDrive(await mixedGround());
{
  const differs = first.findIndex((l, i) => l.hash !== again[i].hash);
  check(differs < 0 && first.every((l) => l.finite), differs < 0 ? `repeatable: ${first.length} legs of the mixed drive, run twice, end in the same state each time` : `repeatable: the second run of "${first[differs].name}" ended in another state than the first. Something in the step depends on more than its inputs.`);
}

// The step runs 1,000 times per simulated second, so it must make no objects or arrays of its own and keep
// nothing: garbage collection would show as stutter. Two checks. What 10,000 steps allocate: the engine boxes
// some numbers itself (about 1 KB a step on V8), so the limit sits well above that and catches an array or an
// object made per contact point. And what they leave behind once the collector has run: nothing.
for (const where of ['', ' in a field of rocks', ' in a pool']) {
  // On the bare pad, in a field of rocks and logs, which are looked up on their own (see lying.js), and in a pool, which fluidAt has a function of its own for.
  const { terrain } = where ? await buildLab(newLab('field', 'Field', { size: 256, cell: 0.5 })) : { terrain: ground };
  if (where === ' in a pool') settle(terrain, digPool(terrain, 0, -60, 20, 0.4));
  if (where === ' in a field of rocks') for (let x = -14; x <= 14; x += 1.4) for (let z = -74; z <= -46; z += 1.4) layThing(terrain, (x * 5 + z) % 7 < 1 ? PROP.LOG : PROP.ROCK, x, z, x + z, 0.2, 0.1);
  const v = new Vehicle(terrain);
  v.reset(0, -60, 0);
  const go = (n) => { for (let i = 0; i < n; i++) { if (i % 16 === 0) v.applyDriver(0.3, 0, 1, 0, 0.016); v.step(DT); } };   // a tight circle on the pad
  go(20000);   // long enough for the engine to compile the step
  const allocated = () => v8.getHeapStatistics().total_allocated_bytes, LIMIT = 4096;
  if (typeof allocated() === 'number') {
    let best = Infinity;
    for (let k = 0; k < 3; k++) { const before = allocated(); go(10000); best = Math.min(best, (allocated() - before) / 10000); }
    check(best < LIMIT, `allocation: a step${where} allocates ${best.toFixed(0)} bytes, all of it numbers the engine boxes${best < LIMIT ? '' : `. That is over the limit of ${LIMIT}: something in Vehicle.step, the drivetrain or the terrain now makes an object or an array on every step. Reuse a scratch buffer instead.`}`);
  } else console.log('note allocation: this Node.js cannot count allocated bytes (it needs v8.getHeapStatistics().total_allocated_bytes), so only what the steps leave behind is checked');
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc'), used = () => { gc(); gc(); return process.memoryUsage().heapUsed; };
  const before = used(); go(10000); const grown = used() - before;
  if (where === ' in a pool' && !v.wheels.every((w) => w.fluid === 1)) check(false, 'heap: the truck that was to circle in the pool has left it, so nothing was measured there');
  check(grown < 65536 && Number.isFinite(v.chassis.px), `heap: 10,000 steps${where} leave ${Math.max(0, grown)} bytes behind${grown < 65536 ? '' : '. Something keeps a record that grows with every step: give it a fixed size, or record outside the step.'}`);
}

// The whole state of a vehicle can be saved and given back, or given to another vehicle, and the driving
// carries on from it to the last bit.
{
  const said = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
  const drive = (v, seconds, fwd, back, steer, hand) => { for (let i = 0, n = Math.round(seconds / DT); i < n; i++) { if (i % 16 === 0) v.applyDriver(fwd, back, steer, hand, 0.016); v.step(DT); } };
  const onwards = (v) => { drive(v, 1, 1, 0, 0.5, 0); v.drive.lockR = false; drive(v, 0.6, 0, 1, -0.4, 0); drive(v, 0.8, 0.3, 0, 1, 1); return digest(v); };
  const v = new Vehicle(ground);
  v.reset(0, 8, 0); v.drive.transfer = 2; v.drive.lockF = v.drive.lockR = true; v.aired = true;
  drive(v, 6, 0.7, 0, 0.1, 0);   // into the mud pit: wheels sunk, bristles loaded, a gear change behind it
  const saved = v.getState(), at = digest(v), first = onwards(v), after = v.getState();
  v.setState(saved);
  const back = digest(v) === at, again = onwards(v) === first;
  const other = new Vehicle(ground); other.setState(saved);
  const taken = onwards(other) === first && other.getState().every((x, i) => Object.is(x, after[i]));
  const wrong = said(() => v.setState(saved.slice(1)));
  check(back && again && taken && saved.length === v.stateSize && /takes \d+.*reset\(x, z, heading\)/.test(wrong),
    `state: ${saved.length} numbers hold the whole truck. Given back, or given to a new truck, it drives the next 2.4 s exactly as the first time${back && again ? taken ? '' : ', but a new truck given the state does not: getState in src/physics/vehicle.js misses something the step reads' : ', but the same truck does not: getState in src/physics/vehicle.js misses something the step reads'}`);
}

// The bench: each start that has a finish is driven to it, by the stock truck and by every vehicle in vehicles/.
// A start that says what to expect of a vehicle must still get that from it.
const bench = async (cfg) => {
  const rows = await benchAll(ROOT, [], cfg), who = cfg.id === 'stock' ? '' : `${cfg.name}: `;
  let checked = 0, noted = 0;
  for (const r of rows) {
    const want = expected(r.zone, cfg.id);
    if (want === undefined) { console.log(`note ${who}${line(r)}`); noted++; continue; }
    checked++;
    check(r.finite && r.cleared === want, `${who}${line(r)}${r.cleared === want ? '' : `   expected ${want ? 'to clear it' : 'not to clear it'}: if the vehicle or the lab was changed on purpose, set "expect" in labs/${r.lab.id}.js to match${cfg.id === 'stock' ? '' : `, or write all of them afresh with: node tools/bench.mjs --car ${cfg.id} --expect`}`}`);
  }
  console.log(`bench: ${who}${checked} start${checked === 1 ? '' : 's'} checked against what their lab expects${noted ? `, ${noted} reported only` : ''}`);
  return rows;
};
const rows = await bench(VEHICLE), now = await measure(rows);
now.mixed = first; now.cars = {};
for (const entry of (await rebuildIndex(ROOT, false)).vehicles) { const { cfg } = await loadVehicle(ROOT, entry.id); now.cars[entry.id] = await measure(await bench(cfg), cfg); }
now.kits = await measureKits();   // what a kit does is no lab's business: it is only held against the record
{
  const kits = Object.entries(now.kits), broken = kits.filter(([, k]) => !k.mixed.every((l) => l.finite));
  check(kits.length >= 2 && !broken.length, `kits: ${kits.map(([id, k]) => `${id} clears ${Object.values(k.bench).filter((r) => r.cleared).length}`).join(', ')} of ${rows.length} lab starts`);
}

// The baseline: the bench and the mixed drive of every vehicle against the record of how it drove.
{
  const base = await readBaseline(), cars = Object.keys(now.cars), who = `${rows.length} lab starts and ${first.length} legs of the mixed drive${cars.length ? `, for the stock truck and for ${cars.join(', ')}, and for ${Object.keys(now.kits).length} upgrade kits,` : ''}`;
  if (!base) check(false, 'baseline: test/baseline.json is missing. Record it with: make baseline');
  else {
    const { exact, lines } = compare(now, base);
    for (const l of lines) console.log(`     ${l}`);
    check(lines.length === 0, lines.length ? `baseline: ${lines.length} difference${lines.length === 1 ? '' : 's'} from test/baseline.json. If a vehicle or a lab was changed on purpose, record a new baseline with: make baseline`
      : exact ? `baseline: ${who} match it to the last bit` : `baseline: ${who} end as recorded (fingerprints not compared: the baseline was recorded on another JavaScript engine)`);
  }
}
