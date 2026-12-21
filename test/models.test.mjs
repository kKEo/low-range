// Checks the model files: reading and writing .glb, what a model must hold to fit a vehicle, the stock truck
// written out as a model, and that model loaded by three.js's own loader and moved by the rig.
// Run: node test/models.test.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import module from 'node:module';
import { pathToFileURL } from 'node:url';
import * as THREE from '../vendor/three.module.js';
import { readGlb, writeGlb, modelInfo, modelPoints, modelFaults, rigFaults, RIG, BUDGET } from '../src/model.js';
import { STOCK, ENV } from '../src/physics/config.js';
import { buildVehicle, mergeSpec } from '../src/physics/build.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { checkVehicle, resolveVehicle } from '../src/vehicles.js';
import { TruckView } from '../src/render/truck.js';
import { ModelView } from '../src/render/modelView.js';
import { ROOT, loadVehicle } from '../tools/vehicles.mjs';
import { readModel, listModels } from '../tools/models.mjs';
import { truckModel, builtIn } from '../tools/make-model.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const said = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
const saidAsync = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
const NONE = [], DT = ENV.substep;
const flat = () => ({ h: 0, gx: 0, gz: 0, fluidY: 0, sample() { this.h = 0; }, surface: () => 1, fluid: () => 0, treesNear: () => NONE });

// A .glb goes out and comes back the same; what is not one is refused in words.
{
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'a', translation: [1, 2, 3], children: [1] }, { name: 'b', translation: [0, 0, 1], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] }, { name: 'loose' }] };
  const glb = writeGlb(json, new Uint8Array([1, 2, 3, 4, 5])), back = readGlb(glb), info = modelInfo(back.json);
  const turned = modelInfo({ ...json, nodes: [{ name: 'a', rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2], scale: [2, 2, 2], children: [1] }, { name: 'b', translation: [0, 0, 1] }] }).at.b;
  check(JSON.stringify(back.json) === JSON.stringify(json) && back.bin[4] === 5 && glb.byteLength % 4 === 0 && info.at.b.join() === '1,2,4' && !('loose' in info.at) && Math.abs(turned[0] - 2) < 1e-9 && Math.abs(turned[2]) < 1e-9,
    `glb: ${glb.byteLength} bytes written and read back; a part inside a turned, doubled parent is found where it ends up (${turned.map((v) => v.toFixed(1)).join(', ')})`);
  const a = said(() => readGlb(new TextEncoder().encode('{"asset":{"version":"2.0"}} and some more text').buffer)), b = said(() => readGlb(glb.slice(0, glb.byteLength - 6))), c = said(() => readGlb(new ArrayBuffer(4)));
  check(/not a binary glTF model/.test(a) && /cut short or damaged/.test(b) && /not a binary glTF model/.test(c), `bad models: "${a.slice(0, 44)}…", "${b}"`);
}

// The stock truck as a model: the parts a rig needs, where the vehicle has them, and its contact points to the digit.
const bytes = truckModel(), truck = modelInfo(readGlb(bytes).json);
{
  const pts = modelPoints(truck), same = (a, b) => a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1] && p[2] === b[i][2]);
  const onDisk = await fs.readFile(path.join(ROOT, 'models', 'truck.glb')).catch(() => null), again = truckModel();
  check(rigFaults(truck, STOCK).length === 0 && modelFaults(truck, bytes.length).length === 0 && same(pts.hull, STOCK.chassis.hull) && same(pts.perimeter, STOCK.chassis.perimeter) && same(pts.floats, STOCK.chassis.floats) && truck.materials.includes('paint') && truck.materials.includes('tail'),
    `truck model: ${(bytes.length / 1024).toFixed(0)} KB and ${truck.triangles} triangles (the budget is ${BUDGET.bytes / 1024} KB and ${BUDGET.triangles}); all ${RIG.wheels.length + 3} rig parts sit where the stock truck has them; ${pts.hull.length + pts.perimeter.length + pts.floats.length} contact points match the spec exactly`);
  let stale = [];
  for (const [name, made] of builtIn()) { const have = await fs.readFile(path.join(ROOT, 'models', name)).catch(() => null); if (!have || Buffer.compare(have, made) !== 0) stale.push(`models/${name}`); }
  check(Buffer.compare(again, bytes) === 0 && onDisk !== null && stale.length === 0, stale.length ? `built-in models: ${stale.join(' and ')} ${stale.length === 1 ? 'is' : 'are'} out of step with what the simulator makes now. Write them afresh with: make built-in-models` : 'built-in models: models/truck.glb and models/post.glb are what the simulator makes now');
  const short = rigFaults(truck, mergeSpec(STOCK, { axles: [{ z: 1.14 }, { z: -1.21 }] })), bare = rigFaults(modelInfo({ asset: {}, nodes: [{ name: 'body' }] }), STOCK), heavy = modelFaults({ triangles: 90000 }, 5 * 1024 * 1024);
  check(short.length > 0 && /"axle_front" sits at 0.00, -0.49, 1.32 but the vehicle's is at 0.00, -0.49, 1.14/.test(short[0]) && /no part named "axle_front", "axle_rear", "wheel_0"/.test(bare[0]) && heavy.length === 2 && /over the limit of 3072 KB/.test(heavy[0]) && /90000 triangles/.test(heavy[1]),
    `fit: on a shorter wheelbase the model is refused ("${short[0].slice(0, 72)}…"), as is one without the named parts, or one over the budget`);
}

// A vehicle file that names the model: it must fit, and then the vehicle is the same one as without it.
{
  const file = { format: 'low-range-vehicle', version: 1, id: 'modelled', name: 'Modelled', base: 'stock', model: 'truck' };
  const model = (id) => readModel(ROOT, id), read = null;
  const withModel = await resolveVehicle(checkVehicle(file), read, ENV, [], model), { model: _m, ...plain } = file, without = await resolveVehicle(checkVehicle(plain), read);
  const { model: named, ...cfg } = withModel.cfg;
  check(named === 'truck' && JSON.stringify(cfg) === JSON.stringify(without.cfg), 'vehicle with a model: with its contact points read from the model, the vehicle comes out the same as without it, to the last digit');
  const gone = await saidAsync(() => resolveVehicle(checkVehicle({ ...file, model: 'nowhere' }), read, ENV, [], model)), misfit = await saidAsync(() => resolveVehicle(checkVehicle({ ...file, overrides: { track: 1.7 } }), read, ENV, [], model)), odd = said(() => checkVehicle({ ...file, model: 'My Model.glb' }));
  check(/models\/nowhere.glb could not be read/.test(gone) && /cannot use models\/truck.glb: its "wheel_0" sits at 0.80/.test(misfit) && /without ".glb"/.test(odd), `vehicle with a model: "${misfit.slice(42, 132)}…"`);
  const all = await listModels(ROOT), listed = await loadVehicle(ROOT, 'truck-model');
  check(all.length >= 1 && all.every((m) => !m.why && m.faults.length === 0) && listed.cfg.model === 'truck', `models/: ${all.map((m) => `${m.id} (${(m.bytes / 1024).toFixed(0)} KB, ${m.info.triangles} triangles)`).join(', ')} within the budget`);
}

// The model, loaded by three.js's own loader and moved by the rig, against the truck drawn from the built-in shapes.
{
  let GLTFLoader = null;
  try {
    // The loader asks for "three" by name. In the page the import map answers; here a resolve hook does.
    const three = pathToFileURL(path.join(ROOT, 'vendor', 'three.module.js')).href;
    module.registerHooks({ resolve: (specifier, context, next) => (specifier === 'three' ? { url: three, shortCircuit: true } : next(specifier, context)) });
    ({ GLTFLoader } = await import('../vendor/addons/loaders/GLTFLoader.js'));
  } catch (e) { console.log(`note rig: this Node.js cannot load the three.js loader outside a page (${e.message.split('\n')[0]}), so the rig is not checked here`); }
  if (GLTFLoader) {
    const scene = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
    const cfg = { ...buildVehicle(STOCK, ENV), paint: 0x3f6b4a, roof: 0x101010 }, v = new Vehicle(flat(), cfg);
    const box = (o) => { o.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o); }, drawn = new TruckView({ add() {} }, v), rig = new ModelView({ add() {} }, v, scene);
    v.reset(3, -2, 0.7);
    for (let i = 0; i < 3000; i++) { if (i % 16 === 0) v.applyDriver(1, 0, 0.6, 0, 0.016); v.step(DT); }
    drawn.update(true); rig.update(true);
    const near = (a, b, e = 1e-6) => a.distanceTo(b) < e, turn = (a, b) => 1 - Math.abs(a.dot(b)) < 1e-9;
    const placed = near(rig.body.node.position, drawn.body.position) && turn(rig.body.node.quaternion, drawn.body.quaternion) && rig.axles.every((p, i) => near(p.node.position, drawn.axles[i].position) && turn(p.node.quaternion, drawn.axles[i].quaternion))
      && rig.wheels.every((p, i) => near(p.node.position, drawn.wheels[i].position)) && [0, 2].every((i) => turn(rig.wheels[i].node.quaternion, drawn.wheels[i].quaternion));
    const a = box(rig.body.node), b = box(drawn.body), shape = near(a.min, b.min, 2e-3) && near(a.max, b.max, 2e-3), wa = box(rig.wheels[1].node), wb = box(drawn.wheels[1]), wheel = near(wa.min, wb.min, 2e-3) && near(wa.max, wb.max, 2e-3);
    let paint = null, glow = 0;
    rig.body.node.traverse((o) => { if (o.isMesh && o.material.name === 'paint') paint = o.material.color.getHex(); if (o.isMesh && o.material.name === 'tail') glow = o.material.emissiveIntensity; });
    check(placed && shape && wheel && paint === 0x3f6b4a && Math.abs(glow - 9.6) < 1e-9 && v.kmh > 10 && Math.abs(v.wheels[0].steer) > 0.1,
      `rig: loaded by the three.js loader and driven for 3 s, the model's body, axles and wheels sit where the built-in truck draws them, the body fills the same box to 2 mm, the paint follows the vehicle and the tail lamps glow under braking`);
  }
}
