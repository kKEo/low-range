// Checks how a vehicle is built from its spec, the vehicle files and the vehicles in vehicles/.
// Run: node test/vehicles.test.mjs
import { Vehicle } from '../src/physics/vehicle.js';
import { analyticGround } from '../src/physics/ground.js';
import { STOCK, STOCK_TYPED, VEHICLE, ENV } from '../src/physics/config.js';
import { buildVehicle, mergeSpec, stretch, overrideFaults, configFaults } from '../src/physics/build.js';
import { SURF } from '../src/surfaces.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FORMAT, checkVehicle, resolveVehicle } from '../src/vehicles.js';
import { ROOT, loadVehicle, rebuildIndex } from '../tools/vehicles.mjs';
import { TruckView } from '../src/render/truck.js';
import { Coat } from '../src/render/dirt.js';
import * as THREE from '../vendor/three.module.js';
import { KEPT, changed } from './shader.mjs';
import { Tracks } from '../src/render/tracks.js';
import { buildLab } from '../src/lab.js';

const said = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
const saidAsync = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const DT = ENV.substep, NONE = [];
/** Level ground of one surface. */
const flat = (surf = SURF.ASPHALT) => analyticGround(() => 0, surf);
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
  check(kept && JSON.stringify(STOCK) === before && Math.abs(nose + 0.18) < 1e-9 && Math.abs(tail - 0.22) < 1e-9 && s.chassis.hull.length === STOCK.chassis.hull.length && own.chassis.hull.length === 1 && own.chassis.floats.length === 6,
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

// Vehicle files: what a file may say, and what it is told when it says something else.
const FILE = { format: FORMAT, version: 1, id: 'shorty', name: 'Shorty', tip: 'A test.', base: 'stock', paint: '#3F6B4A', overrides: SHORT };
{
  const def = checkVehicle(FILE), { cfg, spec } = await resolveVehicle(def, null);
  check(def.paint === '#3f6b4a' && cfg.id === 'shorty' && cfg.name === 'Shorty' && cfg.paint === 0x3f6b4a && cfg.roof === STOCK.roof && Math.abs(cfg.wheelbase - 2.35) < 1e-9 && spec.axles[1].kArb === 4000 && cfg.axles[0].load < 4300 && STOCK.id === 'stock',
    `vehicle file: "${def.name}" builds from the stock truck and ${Object.keys(def.overrides).length} groups of changes; its spring loads come out at ${cfg.axles.map((a) => a.load.toFixed(0)).join(' and ')} N`);
  const a = said(() => checkVehicle({ hello: 1 })), b = said(() => checkVehicle({ ...FILE, id: 'stock' })), c = said(() => checkVehicle({ ...FILE, paint: 'green' })), d = said(() => checkVehicle({ ...FILE, overrides: { ...SHORT, name: 'x' } })), e = said(() => checkVehicle({ ...FILE, version: 2 })), f = said(() => checkVehicle({ ...FILE, id: 'Bad Id' }));
  check(/not a Low Range vehicle file/.test(a) && /built into the simulator/.test(b) && /"#rrggbb"/.test(c) && /Move it to the top of the file/.test(d) && /newer version/.test(e) && /lower-case letters/.test(f), `bad files: "${c.slice(0, 58)}…", "${d.slice(0, 50)}…"`);
  const typo = await saidAsync(() => resolveVehicle(checkVehicle({ ...FILE, overrides: { chassis: { mas: 1500 } } }), null)), wide = await saidAsync(() => resolveVehicle(checkVehicle({ ...FILE, overrides: { track: 2.4 } }), null));
  check(/vehicles\/shorty.js\) cannot be built. "chassis.mas" is not a value a vehicle has/.test(typo) && /The track is 2.4 m; it must be between 1.45 and 1.75 m/.test(wide), `bad values: "${typo.slice(34, 96)}…", "${wide.slice(55)}"`);
  // A vehicle may start from another file; a ring of files is refused.
  const files = { mid: { ...FILE, id: 'mid', name: 'Mid' }, top: { ...FILE, id: 'top', name: 'Top', base: 'mid', overrides: { chassis: { mass: 1500 } } }, ring: { ...FILE, id: 'ring', base: 'gnir' }, gnir: { ...FILE, id: 'gnir', base: 'ring' } };
  const read = async (id) => files[id] ?? Promise.reject(new Error('none'));
  const top = await resolveVehicle(checkVehicle(files.top), read), ring = await saidAsync(() => resolveVehicle(checkVehicle(files.ring), read)), lost = await saidAsync(() => resolveVehicle(checkVehicle({ ...FILE, base: 'nowhere' }), read));
  check(top.cfg.chassis.mass === 1500 && Math.abs(top.cfg.wheelbase - 2.35) < 1e-9 && top.cfg.chassis.iy === 1950 && /starts from it in turn/.test(ring) && /there is no vehicles\/nowhere.js/.test(lost), 'base: a vehicle that starts from another file gets that file\'s changes and then its own; a ring of files is refused');
}

// The vehicles folder: the list is rebuilt from the files, and a broken file is left out with the reason.
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'low-range-vehicles-'));
try {
  await fs.mkdir(path.join(tmp, 'vehicles'));
  const text = (v) => `// a comment\nexport default ${JSON.stringify(v)};\n`;
  await fs.writeFile(path.join(tmp, 'vehicles', 'shorty.js'), text(FILE));
  await fs.writeFile(path.join(tmp, 'vehicles', 'other.js'), text({ ...FILE, id: 'another' }));
  await fs.writeFile(path.join(tmp, 'vehicles', 'broken.js'), 'export default { format: ');
  const { vehicles, skipped } = await rebuildIndex(tmp), listed = (await import(`${path.join(tmp, 'vehicles', 'index.js')}?${Date.now()}`)).default;
  const none = await saidAsync(() => loadVehicle(tmp, 'missing'));
  check(vehicles.length === 1 && listed[0].id === 'shorty' && listed[0].wheelbase === 2.35 && skipped.length === 2 && /must be called another.js/.test(skipped.find((s) => /other/.test(s.file)).why) && /could not be read as a module/.test(skipped.find((s) => /broken/.test(s.file)).why) && /no vehicle called "missing"/.test(none) && (await loadVehicle(tmp, 'stock')).cfg === VEHICLE,
    `vehicles folder: listed ${vehicles.map((v) => v.id).join(', ')}; left out ${skipped.map((s) => s.file).join(' and ')}`);
} finally { await fs.rm(tmp, { recursive: true, force: true }); }

// The drawn truck is fitted to the vehicle: the body to its wheelbase, the wheels to its tyres, the axles to its track.
{
  const draw = (cfg) => { const meshes = [], view = new TruckView({ add: (m) => meshes.push(m) }, new Vehicle(flat(), cfg)); view.update(false); const b = view.body.children[0].geometry.boundingBox; return { view, meshes, length: b.max.z - b.min.z, nose: b.max.z }; };
  const stock = draw(VEHICLE), short = draw(buildVehicle(mergeSpec(STOCK, { ...SHORT, track: 1.70, tire: { radius: 0.44, width: 0.30 } }), ENV)), size = (m, k) => { m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox; return b.max[k] - b.min[k]; }, s = size(short.view.wheels[0], 'y') / size(stock.view.wheels[0], 'y');
  check(Math.abs(stock.length - 4.26) < 0.01 && Math.abs(stock.length - short.length - 0.40) < 0.01 && Math.abs(stock.nose - short.nose - 0.18) < 0.01 && Math.abs(size(stock.view.wheels[0], 'y') / 2 - 0.41) < 0.02 && Math.abs(size(short.view.wheels[0], 'y') / 2 - 0.44) < 0.02 && Math.abs(size(short.view.axles[0], 'x') - size(stock.view.axles[0], 'x') - 0.10) < 1e-6 && short.meshes.length === stock.meshes.length,
    `drawing: the stock body is ${stock.length.toFixed(2)} m long; on a 2.35 m wheelbase it is drawn ${short.length.toFixed(2)} m long, with wheels ${(s * 100 - 100).toFixed(0)} % larger for 44 cm tyres`);
}

// Every vehicle in vehicles/: the list is in step with the folder, and each one sits level and drives.
{
  const { vehicles, skipped, text } = await rebuildIndex(ROOT, false), onDisk = await fs.readFile(path.join(ROOT, 'vehicles', 'index.js'), 'utf8').catch(() => '');
  check(skipped.length === 0 && text === onDisk, skipped.length ? `vehicles/: ${skipped.map((s) => `${s.file}: ${s.why}`).join('; ')}` : text === onDisk ? `vehicles/: all ${vehicles.length} vehicle files are sound and listed` : 'vehicles/: the list vehicles/index.js is out of step with the folder. Run: make vehicles');
  for (const entry of vehicles) {
    const { cfg } = await loadVehicle(ROOT, entry.id), v = settle(cfg), pitch = v.pitch * 57.2958, level = Math.abs(pitch) < 0.5 && Math.abs(v.roll) < 0.005;
    for (let i = 0; i < 8 / DT; i++) { if (i % 16 === 0) v.applyDriver(1, 0, 0, 0, 0.016); v.step(DT); }
    const top = v.kmh;
    let stop = 0;
    for (; stop < 10 / DT && v.kmh > 1; stop++) { if (stop % 16 === 0) v.applyDriver(0, 1, 0, 0, 0.016); v.step(DT); }
    check(level && top > 50 && stop * DT < 6 && !v.upsideDown && Number.isFinite(v.chassis.px), `${cfg.name}: rests level (${pitch.toFixed(2)}° pitch), reaches ${top.toFixed(0)} km/h in 8 s on asphalt and stops from there in ${(stop * DT).toFixed(1)} s`);
  }
}

// The coat of a truck (src/render/dirt.js): on what is outside and underneath, and each truck has its own.
{
  const make = () => { const v = settle(buildVehicle(STOCK, ENV), 0.1), view = new TruckView(new THREE.Scene(), v), glass = view.glass, cab = view.cab.material, coat = new Coat(v, view); coat.update(); return { v, view, coat, glass, cab }; }, a = make(), b = make(), bad = [];
  if (a.view.glass !== a.glass || !a.coat.materials.every((m) => !m.transparent) || a.view.cab.material !== a.cab) bad.push('the glass or the cab has one as well');
  if (a.coat.materials.some((m) => b.coat.materials.includes(m)) || a.coat.uniforms.uToTruck === b.coat.uniforms.uToTruck) bad.push('two trucks share theirs');
  for (const m of [a.view.body.children[0], ...a.view.wheels, ...a.view.axles, a.view.suspension.onChassis].map((o) => o.material)) if (!a.coat.materials.includes(m)) bad.push(`the ${m.type} of a part has none`);
  a.view.update(true); if (a.view.tailMat.emissiveIntensity < 1 || a.coat.materials.includes(a.view.tailMat)) bad.push('the tail lamps do not glow');
  const { vertex, fragment, missing } = changed(a.coat.materials[0]), word = (vertex + fragment).match(KEPT); if (missing.length) bad.push(`three.js has no ${missing.join(', ')} any more`); if (word) bad.push(`"${word[0]}" is a word of the shader language`);
  const c = a.v.chassis, p = new THREE.Vector3(c.px, c.py, c.pz).applyMatrix4(a.coat.uniforms.uToTruck.value); if (p.length() > 1e-6) bad.push('it is not reckoned from the middle of the truck');
  check(!bad.length, bad.length ? `coat: ${bad.join('; ')}. See src/render/dirt.js` : `coat: ${a.coat.materials.length} materials of a truck carry it, each truck has its own, and glass, lamps and the cab stay as they are`);
}

// What driving leaves behind (src/render/tracks.js, dirt.js): marks on the ground, and dirt on the truck. Both go by the poses, as they come from other pages as well.
{
  const bad = [], over = [], laid = {};
  const at = async (id) => (await buildLab((await import(`../labs/${id}.js`)).default)).terrain;
  /** Drive a truck on terrain t from (x, z) for some seconds, laying tracks sixty times a second. */
  const drive = (t, x, z, seconds, { tracks = new Tracks(new THREE.Scene(), t), v = new Vehicle(t, buildVehicle(STOCK, ENV)), coat = null, eachFrame = () => {} } = {}) => {
    v.reset(x, z, 0); for (let f = 0; f < seconds * 60; f++) { for (let i = 0; i < Math.round(1 / 60 / DT); i++) { if (i % 16 === 0) v.applyDriver(1, 0, 0, 0, 1 / 60); v.step(DT); } tracks.lay([v], 1 / 60, { x: v.chassis.px, z: v.chassis.pz }); if (coat) coat.update(t, 1 / 60); eachFrame(v, tracks, f); } return { v, tracks };
  };
  for (const [id, x, z] of [['ruts', -40, -26], ['ruts', -8, -26], ['ruts', 8, -26], ['surfaces', 0, -84]]) {
    const t = await at(id), { tracks } = drive(t, x, z, 5), P = tracks.at.position.array, M = tracks.at.aMark.array; laid[`${id} ${x}`] = tracks.used; let low = 0;
    for (let s = 0; s < tracks.used; s++) for (const [a, b] of [[0, 3], [1, 4], [2, 5], [0, 1], [1, 2]]) { const p = (s * 6 + a) * 3, q = (s * 6 + b) * 3; low = Math.max(low, t.heightAt((P[p] + P[q]) / 2, (P[p + 2] + P[q + 2]) / 2) - (P[p + 1] + P[q + 1]) / 2); if (Math.hypot(P[p] - P[q], P[p + 2] - P[q + 2]) > 0.5) bad.push('a piece is longer than 50 cm'); }
    over.push(low); if (tracks.used < 40) bad.push(`${id}: only ${tracks.used} pieces`);
  }
  const t = await at('surfaces'), { tracks, v } = drive(t, 0, -84, 2), n = tracks.used, end = (s) => { const P = tracks.at.position.array, p = s * 18; return [P[p], P[p + 2], P[p + 9], P[p + 11]]; };
  v.reset(0, 20, 0); tracks.lay([v], 1 / 60, { x: 0, z: 20 }); for (let i = 0; i < 40; i++) v.step(DT); tracks.lay([v], 1 / 60, { x: 0, z: 20 }); if (tracks.used !== n) bad.push('a line runs to where the truck was put');
  drive(t, -32, -60, 2, { tracks }); if (tracks.used !== n) bad.push('asphalt takes a mark');
  const high = new Vehicle(t, buildVehicle(STOCK, ENV)); high.reset(16, -60, 0); high.chassis.py += 3; for (const a of high.axles) a.body.py += 3; for (let f = 0; f < 10; f++) { for (const b of [high.chassis, ...high.axles.map((a) => a.body)]) b.pz += 0.2; tracks.lay([high], 1 / 60, { x: 16, z: -60 }); } if (tracks.used !== n) bad.push('a truck in the air leaves marks');
  const M = tracks.at.aMark.array, cell = (q) => Math.round((q + t.half) / t.cell); tracks.clear([cell(-3), cell(-100), cell(3), cell(0)]); if (Array.from({ length: n * 6 }, (_, i) => M[i * 4 + 2]).some((q) => q > 0)) bad.push('marks stay where the ground was changed');
  const few = drive(t, 0, -84, 5, { tracks: new Tracks(new THREE.Scene(), t, 50) }).tracks; if (few.used !== 50 || few.next === 0 && few.used < 50) bad.push('the store grows');
  few.show(false); if (few.used || few.mesh.visible) bad.push('they stay when switched off');
  const { vertex, fragment, missing } = changed(tracks.material), word = (vertex + fragment).match(KEPT); if (missing.length || word) bad.push(`the shader: ${missing.join(', ') || word[0]}`);
  check(!bad.length && Math.max(...over) < 0.03, bad.length ? `tracks: ${[...new Set(bad)].join('; ')}. See src/render/tracks.js` : `tracks: they lie on the ground, at most ${(1000 * Math.max(...over)).toFixed(0)} mm under it between two points, also in ruts; none in the air, on asphalt or to where a truck is put, and none where the ground was changed`);

  const fresh = (t) => { const v = new Vehicle(t, buildVehicle(STOCK, ENV)); return { v, coat: new Coat(v, new TruckView(new THREE.Scene(), v)) }; }, mud = await at('mud'), a = fresh(mud), b = fresh(mud), bands = (c) => c.coat.bands.map((q) => q.x.toFixed(2)).join(' '), wrong = [];
  a.v.drive.transfer = 2; drive(mud, -24, -14, 8, a); const muddy = a.coat.bands.map((q) => q.x); b.coat.update(mud, 1 / 60);
  if (!(muddy[0] > 0.2 && muddy[0] >= muddy[4] && muddy[4] >= muddy[7] && muddy[0] <= 0.88) || a.coat.tyres.every((q) => q.x < 0.3)) wrong.push(`after a mud pit the bands hold ${bands(a)}`);
  if (b.coat.bands.some((q) => q.x > 0) || b.coat.tyres.some((q) => q.x > 0)) wrong.push('the truck beside it is dirty as well');
  const ford = await at('wading'), c = fresh(ford); c.coat.bands.forEach((q) => q.set(0.8, 0.5, 0)); drive(ford, -24, -22.5, 9, c); const [low, top] = [c.coat.bands[0], c.coat.bands[6]];
  if (!(low.x < 0.5 && top.x === 0.8) || !(low.z > top.z)) wrong.push(`after a ford of 40 cm the bands hold ${bands(c)}`);
  const d = fresh(t); drive(t, 0, -84, 6, d); if (!(d.coat.bands[1].y > 0.005 && d.coat.bands[1].x === 0)) wrong.push('a dry dirt road leaves no dust, or mud');
  check(!wrong.length, wrong.length ? `dirt: ${wrong.join('; ')}. See src/render/dirt.js` : `dirt: a mud pit leaves mud from the wheels up (${bands(a)}), a ford of 40 cm washes off what it reaches (${bands(c)} of 0.80), a dry road leaves dust, and each truck has its own`);
}
