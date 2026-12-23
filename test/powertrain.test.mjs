// The engine, gearbox, exhaust and steering as drawn: every part must be fixed to the frame through others, nothing may
// be touched by the axles, links, shafts and tyres wherever they go, and the steering must be one unbroken line from the
// steering wheel to the box, turning the right way. Run: node test/powertrain.test.mjs
import * as THREE from '../vendor/three.module.js';
import { STOCK, VEHICLE, ENV } from '../src/physics/config.js';
import { buildVehicle, mergeSpec } from '../src/physics/build.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { TruckView } from '../src/render/truck.js';
import { frameParts, chassisMounts, fitOf } from '../src/render/suspension.js';
import { powertrainGroups, powertrainMovers, bodyStretch, outputs, DRAWN } from '../src/render/powertrain.js';
import { cabMovers } from '../src/render/cab.js';
import { alongAxis } from '../src/render/shapes.js';
import { STEERING_RATIO, steerOf } from '../src/render/movers.js';
import { OPTIONS, KITS, cleanPick, applyUpgrades } from '../src/upgrades.js';

let bad = 0;
const check = (ok, text) => { console.log(ok ? 'ok  ' : 'FAIL', text); if (!ok) bad++; };
const flat = { heightAt: () => 0, probe: (x, z, o) => { o[0] = 0; o[1] = 0; o[2] = 0; }, surfaceAt: () => 1, fluidAt: () => 0, propsNear: () => [] };
const SWB = (await import('../vehicles/swb.js')).default.overrides, bases = [['stock', STOCK], ['short wheelbase', mergeSpec(STOCK, SWB)]];
const build = (base, spec, pick) => { const up = applyUpgrades(spec, cleanPick(pick)); return up.faults.length ? null : Object.keys(pick).length ? buildVehicle(up.spec, ENV) : base === 'stock' ? VEHICLE : buildVehicle(spec, ENV); };

/** Points all over the surface of a shape, at most `step` apart. */
function points(geo, step, matrix = null) {
  const p = geo.attributes.position, idx = geo.index, n = idx ? idx.count : p.count, at = (k) => new THREE.Vector3().fromBufferAttribute(p, idx ? idx.getX(k) : k), out = [];
  for (let i = 0; i < n; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2); if (matrix) for (const v of [a, b, c]) v.applyMatrix4(matrix);
    const k = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / step));
    for (let u = 0; u <= k; u++) for (let w = 0; w <= k - u; w++) { const e = (k - u - w) / k; out.push(a.x * u / k + b.x * w / k + c.x * e, a.y * u / k + b.y * w / k + c.y * e, a.z * u / k + b.z * w / k + c.z * e); }
  }
  return out;
}
const key = (x, y, z) => ((x + 512) * 1024 + y + 512) * 1024 + z + 512;
const where = (pts) => { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (let i = 0; i < pts.length; i++) { b[i % 3] = Math.min(b[i % 3], pts[i]); b[i % 3 + 3] = Math.max(b[i % 3 + 3], pts[i]); } return [0, 1, 2].map((i) => ((b[i] + b[i + 3]) / 2).toFixed(2)).join(' '); };
/** The moving parts of the body, standing in the truck. */
const stood = (movers) => movers.map((m) => { const mat = new THREE.Matrix4().compose(new THREE.Vector3(...m.at), alongAxis(m.axis), new THREE.Vector3(1, 1, 1)); return [m.name, m.parts.map(([g]) => (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(mat))]; });

// 1. Nothing floats: parts whose surfaces come within a centimetre are joined, and all must lead to the frame's rails.
for (const [base, spec] of bases) {
  const cfg = build(base, spec, {}), zOf = bodyStretch(cfg), parts = [];
  const add = (group, g) => parts.push({ group, pts: points(g, 0.007) });
  for (const [g] of frameParts(DRAWN.front, DRAWN.rear)) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, zOf(p.getZ(i))); add('frame', g); }
  for (const i of [0, 1]) for (const [g] of chassisMounts(cfg, i).flat()) add('bracket', g);
  for (const [name, list] of Object.entries(powertrainGroups(cfg))) for (const [g] of list) add(name, g);
  for (const [name, list] of stood([...powertrainMovers(cfg), ...cabMovers(cfg).filter((m) => m.name.startsWith('steering'))])) for (const g of list) add(name, g);
  // The body carries the battery, the air filter and the brake servo; its panels are one solid here.
  const view = new TruckView({ add() {} }, new Vehicle(flat, cfg)); parts.push({ group: 'body', pts: points(view.body.children[1].geometry, 0.007) });
  const CELL = 0.008, owner = new Map(), up = parts.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  parts.forEach(({ pts }, n) => { for (let i = 0; i < pts.length; i += 3) { const x = Math.round(pts[i] / CELL), y = Math.round(pts[i + 1] / CELL), z = Math.round(pts[i + 2] / CELL); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) { const o = owner.get(key(x + a, y + b, z + c)); if (o !== undefined && root(o) !== root(n)) up[root(o)] = root(n); } owner.set(key(x, y, z), n); } });
  const loose = parts.map((p, i) => [p, i]).filter(([, i]) => root(i) !== root(0));
  check(!loose.length, loose.length ? `${base}: ${loose.length} parts float: ${loose.slice(0, 12).map(([p]) => `${p.group} at ${where(p.pts)}`).join('; ')}` : `${base}: all ${parts.length} parts of engine, gearbox, exhaust, steering and frame hang together`);
  // The gearbox must hold the prop shafts, and nothing may hang lower than the brackets of the lower links do.
  let low = Infinity; for (const p of parts) if (['engine', 'gearbox', 'transfer', 'bay', 'exhaust'].includes(p.group)) for (let i = 1; i < p.pts.length; i += 3) low = Math.min(low, p.pts[i]);
  check(low > -0.425, `${base}: the lowest point of engine, gearbox and exhaust is ${(low * 100).toFixed(1)} cm below the centre of gravity, no lower than the old crossmember (42.3 cm)`);
}

// 2. Nothing is hit: every build, at full bump (with the bump stops crushed by 2 cm), droop, twist and lock.
{
  const picks = [{}, ...OPTIONS.flatMap((o) => o.choices.slice(1).map((c) => ({ [o.id]: c.id }))), ...KITS.slice(1).map((k) => k.pick), { lift: '10', tyres: '37', dampers: 'long', spacers: '5' }], CELL = 0.008, hits = new Map(), solids = new Map(); let tried = 0, builds = 0;
  for (const [base, spec] of bases) for (const pick of picks) {
    const cfg = build(base, spec, pick); if (!cfg) continue;
    builds++;
    const v = new Vehicle(flat, cfg), view = new TruckView({ add() {} }, v), S = view.suspension, c = v.chassis, known = solids.get(base), still = known || new Set(), [zf, zr] = outputs(cfg);
    c.px = c.py = c.pz = 0; c.setBasis(1, 0, 0, 0, 1, 0, 0, 0, 1);
    // The engine and all that stands on the chassis depend on the wheelbase alone.
    if (!known) { solids.set(base, still); const solid = [view.works.geometry]; for (const [, list] of stood([...powertrainMovers(cfg), ...cabMovers(cfg).filter((m) => m.name.startsWith('steering'))])) solid.push(...list);
    for (const g of solid) { const pts = points(g, 0.007); for (let i = 0; i < pts.length; i += 3) { const x = Math.round(pts[i] / CELL), y = Math.round(pts[i + 1] / CELL), z = Math.round(pts[i + 2] / CELL); for (let d = -1; d < 2; d++) { still.add(key(x + d, y, z)); still.add(key(x, y + d, z)); still.add(key(x, y, z + d)); } } } }
    const moving = [...view.axles.map((m, i) => [cfg.axles[i].name + ' axle', m]), ...S.onAxle.map((m, i) => [cfg.axles[i].name + ' axle brackets', m]), ...S.members.flatMap((m) => (m.name.endsWith('coil-over') ? m.meshes.slice(0, 2) : m.meshes).map((o) => [m.name, o])), ...S.bars.map((b) => ['anti-roll bar', b.arm]), ...S.knuckles.filter(Boolean).map((k) => ['knuckle', k]), ...view.wheels.map((w) => ['wheel', w]), ['pitman arm', S.steer.pitman]].map(([name, mesh]) => [name, mesh, points(mesh.geometry, name === 'wheel' ? 0.03 : 0.018)]);
    const bump = cfg.axles[0].bumpTravel + 0.02, droop = -cfg.axles[0].droopTravel, twist = (bump - droop) / 2 / cfg.axles[0].springX * 0.9, p = new THREE.Vector3();
    for (const [travel, roll, steer] of [[0, 0, 0], [bump, 0, 0], [droop, 0, 0], [(bump + droop) / 2, twist, cfg.steer.max], [(bump + droop) / 2, -twist, -cfg.steer.max], [bump, 0, cfg.steer.max], [bump, 0, -cfg.steer.max]]) {
      v.axles.forEach((ax, i) => { const b = ax.body, t = i ? -roll : roll; b.px = 0; b.py = ax.cfg.y + travel; b.pz = ax.cfg.z; b.setBasis(Math.cos(t), Math.sin(t), 0, -Math.sin(t), Math.cos(t), 0, 0, 0, 1); });
      for (const w of v.wheels) if (w.steers) w.steer = steer;
      view.update(false);
      for (const [name, mesh, pts] of moving) { mesh.updateMatrixWorld(true); for (let i = 0; i < pts.length; i += 3) {
        p.set(pts[i], pts[i + 1], pts[i + 2]).applyMatrix4(mesh.matrixWorld); tried++;
        if (!still.has(key(Math.round(p.x / CELL), Math.round(p.y / CELL), Math.round(p.z / CELL)))) continue;
        if (name.endsWith('prop shaft') && Math.min(Math.abs(p.z - zf), Math.abs(p.z - zr)) < 0.075) continue;   // the joint on its own flange
        if (name === 'wheel' && Math.hypot(p.y - cfg.axles[0].y - fitOf(cfg).lift, p.z - cfg.axles[0].z) > 0.585) continue;   // past the lining of the arch, which is what a tyre meets there
        const h = name + ' near ' + [p.x, p.y, p.z].map((q) => (Math.round(q * 20) / 20).toFixed(2)).join(' '); if (!hits.has(h)) hits.set(h, [base, JSON.stringify(pick), travel.toFixed(2), roll.toFixed(2), steer]);
      } }
    }
  }
  check(!hits.size, hits.size ? `${hits.size} places are hit: ${[...hits].slice(0, 25).map(([h, at]) => `${h} (${at.join(' ')})`).join('\n     ')}` : `clear: ${builds} builds at 7 positions, ${(tried / 1e6).toFixed(1)} million points of axles, links, shafts and tyres stay at least 8 mm away`);
}

// 3. The steering: each shaft begins where the last one ends, and all turn with the front wheels.
for (const [base, spec] of bases) {
  const cfg = build(base, spec, {}), v = new Vehicle(flat, cfg), view = new TruckView({ add() {} }, v), L = cfg.wheelbase;
  const end = (name, k) => { const g = view.nodes.get(name), box = new THREE.Box3().setFromBufferAttribute(g.geometry.attributes.position); return new THREE.Vector3(0, k ? box.max.y : box.min.y, 0).applyQuaternion(g.quaternion).add(g.position); };
  const gap1 = end('steering_wheel', 0).distanceTo(end('steering_shaft', 1)), gap2 = end('steering_shaft', 0).distanceTo(end('steering_stub', 1));
  const face = (steer) => { v.steer = steer; const t = Math.tan(steer); for (const w of v.wheels) if (w.steers) w.steer = Math.atan(L * t / (L - w.side * cfg.track / 2 * t)); view.update(false); const g = view.nodes.get('steering_wheel'); return new THREE.Vector3(0, 0, 1).applyQuaternion(g.quaternion); };
  const left = face(0.05), back = steerOf(v), ahead = face(0);
  check(gap1 < 0.05 && gap2 < 0.05 && Math.abs(back - 0.05) < 1e-9 && left.x > 0.3 && ahead.y > 0.8 && Math.abs(ahead.x) < 1e-9, `${base}: steering joints ${(gap1 * 1000).toFixed(0)} and ${(gap2 * 1000).toFixed(0)} mm apart; steering left turns the top of the wheel left, ${(2 * cfg.steer.max * STEERING_RATIO / 2 / Math.PI).toFixed(1)} turns from lock to lock`);
}
if (bad) { console.log(bad + ' failed'); process.exit(1); }
