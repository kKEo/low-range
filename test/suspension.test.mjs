// The drawn running gear: nothing may hang in the air. Every bracket must lead, part by part, to the frame or to
// the axle housing, and both ends of every link, spring, shaft and rod must sit in a mount, wherever the axles are
// and however far the wheels are turned. Run: node test/suspension.test.mjs
import * as THREE from '../vendor/three.module.js';
import { STOCK, VEHICLE, ENV } from '../src/physics/config.js';
import { buildVehicle, mergeSpec, configFaults } from '../src/physics/build.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { TruckView } from '../src/render/truck.js';
import { chassisMounts, axleMounts, housingParts, frameParts } from '../src/render/suspension.js';
import { OPTIONS, KITS, cleanPick, applyUpgrades } from '../src/upgrades.js';

let bad = 0;
const check = (ok, text) => { console.log(ok ? 'ok  ' : 'FAIL', text); if (!ok) bad++; };
const flat = { heightAt: () => 0, probe: (x, z, o) => { o[0] = 0; o[1] = 0; o[2] = 0; }, surfaceAt: () => 1, fluidAt: () => 0, propsNear: () => [] };

// Each vehicle is drawn as it left the factory, with each upgrade on its own that can be fitted alone, and with each kit.
const SWB = (await import('../vehicles/swb.js')).default.overrides, cars = [], picks = [['', {}]];
for (const o of OPTIONS) for (const c of o.choices.slice(1)) picks.push([o.id + ' ' + c.id, { [o.id]: c.id }]);
for (const k of KITS.slice(1)) picks.push([k.name, k.pick]);
picks.push(['37 inch tyres, 10 cm lift, long dampers', { lift: '10', tyres: '37', dampers: 'long', spacers: '5' }], ['bars off, long dampers, heavy springs', { bars: 'off', dampers: 'long', springs: 'heavy' }]);
for (const [base, spec] of [['stock', STOCK], ['short wheelbase', mergeSpec(STOCK, SWB)]]) for (const [what, pick] of picks) {
  const up = applyUpgrades(spec, cleanPick(pick));
  if (up.faults.length) continue;
  cars.push([what ? base + ', ' + what : base, what ? buildVehicle(up.spec, ENV) : base === 'stock' ? VEHICLE : buildVehicle(spec, ENV)]);
}

// 1. Brackets: boxes that touch are one piece; every piece must reach the frame or the housing.
{
  const TOUCH = 0.004, boxOf = (g) => { g.computeBoundingBox(); return g.boundingBox; }, meets = (a, b) => a.min.x <= b.max.x + TOUCH && b.min.x <= a.max.x + TOUCH && a.min.y <= b.max.y + TOUCH && b.min.y <= a.max.y + TOUCH && a.min.z <= b.max.z + TOUCH && b.min.z <= a.max.z + TOUCH;
  const loose = (groups, solid) => groups.flatMap((group) => {
    const left = group.map(([g]) => boxOf(g)), held = [];
    for (let i = left.length - 1; i >= 0; i--) if (solid(left[i])) held.push(...left.splice(i, 1));
    for (let more = true; more;) { more = false; for (let i = left.length - 1; i >= 0; i--) if (held.some((h) => meets(h, left[i]))) { held.push(...left.splice(i, 1)); more = true; } }
    return left;
  });
  let count = 0; const faults = [];
  for (const [name, cfg] of cars) cfg.axles.forEach((a, i) => {
    // The rails as thin slices, so that their boxes follow the rise over the axle.
    const rails = [], shape = frameParts(cfg.axles[0].z, cfg.axles[1].z).map(([g]) => boxOf(g)), railY = (z) => { const d = Math.abs(z - a.z); return d < 0.385 ? -0.17 : d > 0.62 ? -0.36 : -0.17 - 0.19 * (d - 0.385) / 0.235; };
    for (let z = a.z - 1.05; z < a.z + 1.05; z += 0.02) for (const s of [1, -1]) if ((z - a.z) * (i ? 1 : -1) > -0.55) rails.push(new THREE.Box3(new THREE.Vector3(s * 0.36 - 0.035, railY(z) - 0.055, z), new THREE.Vector3(s * 0.36 + 0.035, railY(z) + 0.055, z + 0.02)));
    const onRail = (b) => rails.some((r) => meets(r, b)), casting = housingParts(a, i ? 1 : -1, cfg.track / 2).map(([g]) => boxOf(g));
    const up = chassisMounts(cfg, i), down = axleMounts(cfg, i);
    count += up.length + down.length + (shape.length ? 0 : 1);
    for (const b of loose([up.flat()], onRail)) faults.push(name + ', ' + a.name + ' frame bracket at ' + b.getCenter(new THREE.Vector3()).toArray().map((v) => v.toFixed(2)).join(' '));
    for (const b of loose(down, (b) => casting.some((c) => meets(c, b)))) faults.push(name + ', ' + a.name + ' axle bracket at ' + b.getCenter(new THREE.Vector3()).toArray().map((v) => v.toFixed(2)).join(' '));
  });
  check(!faults.length, faults.length ? faults.length + ' loose brackets, the first: ' + faults.slice(0, 4).join('; ') : 'brackets: all ' + count + ' on ' + cars.length + ' builds lead to the frame or the axle housing');
}

// 2. What moves: both ends in a mount, at full bump, droop, twist and lock.
{
  const v1 = new THREE.Vector3(), inv = new THREE.Matrix4(), tri = new THREE.Triangle(), near = new THREE.Vector3();
  const gap = (point, mesh) => {   // from a point to the nearest face of a mesh
    mesh.updateMatrixWorld(true); const p = v1.copy(point).applyMatrix4(inv.copy(mesh.matrixWorld).invert()), q = mesh.geometry.attributes.position.array; let best = Infinity;
    for (let i = 0; i < q.length && best > 0.012; i += 9) { if (Math.abs(q[i] - p.x) > 0.25 || Math.abs(q[i + 1] - p.y) > 0.25 || Math.abs(q[i + 2] - p.z) > 0.25) continue; tri.a.fromArray(q, i); tri.b.fromArray(q, i + 3); tri.c.fromArray(q, i + 6); tri.closestPointToPoint(p, near); best = Math.min(best, near.distanceTo(p)); }
    return best;
  };
  let worst = 0, where = '', ends = 0, stretch = 0, strained = '', high = -1, tight = ''; const nan = [];
  for (const [name, cfg] of cars) {
    const v = new Vehicle(flat, cfg), view = new TruckView({ add() {} }, v), S = view.suspension, c = v.chassis, bodyTrim = view.body.children[1];
    c.px = c.py = c.pz = 0; c.setBasis(1, 0, 0, 0, 1, 0, 0, 0, 1);
    const [bump, droop] = [cfg.axles[0].bumpTravel, -cfg.axles[0].droopTravel], twist = (bump - droop) / 2 / cfg.axles[0].springX * 0.9;
    for (const [travel, roll, steer] of [[0, 0, 0], [bump, 0, 0], [droop, 0, 0], [(bump + droop) / 2, twist, cfg.steer.max], [(bump + droop) / 2, -twist, -cfg.steer.max]]) {
      v.axles.forEach((ax, i) => { const b = ax.body, t = i ? -roll : roll; b.px = 0; b.py = ax.cfg.y + travel; b.pz = ax.cfg.z; b.setBasis(Math.cos(t), Math.sin(t), 0, -Math.sin(t), Math.cos(t), 0, 0, 0, 1); });
      const tn = Math.tan(steer); for (const w of v.wheels) if (w.steers) w.steer = Math.atan(cfg.wheelbase * tn / (cfg.wheelbase - w.side * cfg.track / 2 * tn));
      view.update(false);
      view.body.updateMatrixWorld(true);
      const solid = [S.onChassis, ...S.onAxle, ...S.knuckles.filter(Boolean), ...view.axles, ...S.bars.map((b) => b.arm), S.steer.pitman, bodyTrim, view.works];
      for (const m of S.members) {
        for (const o of m.meshes) if (![...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray()].every(Number.isFinite)) nan.push(name + ' ' + m.name);
        for (const p of m.loose ? [m.from] : [m.from, m.to]) { ends++; let g = Infinity; for (const o of solid) { g = Math.min(g, gap(p, o)); if (g <= 0.012) break; } if (m.name.endsWith('prop shaft')) g -= 0.036;   // a joint stands this far off its flange, on the yoke
          if (g > worst) { worst = g; where = name + ', ' + m.name + ' at travel ' + travel.toFixed(3) + ', twist ' + (roll * 57.3).toFixed(0) + ' deg, steer ' + steer; } }
        if (/tie rod|drag link|drop link/.test(m.name)) { const e = Math.abs(m.meshes[0].scale.y - 1); if (e > stretch) { stretch = e; strained = name + ', ' + m.name + ' at travel ' + travel.toFixed(3) + ', steer ' + steer; } }
      }
      for (const m of S.struts) { const len = m.from.distanceTo(m.to), rod = m.meshes[2].scale.y; if (rod + m.body < len) nan.push(name + ' ' + m.name + ' comes apart'); if (m.body - len > high) { high = m.body - len; tight = name + ', ' + m.name + ' at travel ' + travel.toFixed(3) + ', length ' + len.toFixed(3) + ', body ' + m.body.toFixed(3); } }
    }
  }
  check(!nan.length && worst <= 0.025, nan.length ? 'broken: ' + nan.slice(0, 3).join('; ') : 'mounts: ' + ends + ' ends of links, coil-overs, shafts and rods, the furthest ' + (worst * 1000).toFixed(0) + ' mm from its bolt (' + where + ')');
  check(stretch < 0.06, 'rods keep their length: the most one is stretched to fit is ' + (stretch * 100).toFixed(1) + ' % (' + strained + ')');
  check(high < 0, 'coil-overs: the damper body stays clear of its top mount, by ' + (-high * 1000).toFixed(0) + ' mm at the least (' + tight + ')');
}
check(cars.every(([, cfg]) => configFaults(cfg).length === 0), 'builds: ' + cars.length + ' vehicles drawn, all of them sound');
if (bad) { console.log(bad + ' failed'); process.exit(1); }
