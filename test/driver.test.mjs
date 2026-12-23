// The figure at the wheel: on both wheelbases, at every steering angle and pedal, the hands stay on the rim and the feet at the
// pedals without a limb being stretched, and nobody sits in the steering wheel, the seat, the door or the roof.
// Run: node test/driver.test.mjs
import * as THREE from '../vendor/three.module.js';
import { STOCK, VEHICLE, ENV } from '../src/physics/config.js';
import { buildVehicle, mergeSpec } from '../src/physics/build.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { analyticGround } from '../src/physics/ground.js';
import { TruckView } from '../src/render/truck.js';
import { controls } from '../src/render/cab.js';

const check = (ok, text) => { console.log(ok ? 'ok  ' : 'FAIL', text); if (!ok) process.exitCode = 1; };
const SWB = (await import('../vehicles/swb.js')).default.overrides, cm = (v) => (v * 100).toFixed(1);
for (const [name, cfg] of [['stock', VEHICLE], ['short wheelbase', buildVehicle(mergeSpec(STOCK, SWB), ENV)]]) {
  const v = new Vehicle(analyticGround(() => 0, 1), cfg), view = new TruckView({ add() {} }, v), D = view.driver, c = controls(cfg), p = new THREE.Vector3(), q = new THREE.Vector3(), inv = new THREE.Matrix4();
  const hub = new THREE.Vector3(...c.wheel), axis = new THREE.Vector3(...c.axis).normalize(), points = [];
  const all = [D.trunk, D.head, ...[...D.arms, ...D.legs].flatMap((l) => [l.a, l.b, l.end])], hands = D.arms.map((l) => l.end);
  let reach = 0, grip = 0, join = 0, rim = Infinity, side = 0, top = 0, floor = Infinity, nan = 0, still = Infinity, moved = 0, seat = Infinity, pedal = 0;
  const pad = (n) => { const o = view.nodes.get(n); return new THREE.Box3().setFromObject(o); };
  for (const steer of [-1, -0.5, -0.1, 0, 0.1, 0.5, 1]) for (const [brake, throttle] of [[0, 0], [1, 0], [0, 1]]) {
    const t = Math.tan(steer * cfg.steer.max);
    for (const w of v.wheels) if (w.steers) w.steer = Math.atan(cfg.wheelbase * t / (cfg.wheelbase - w.side * cfg.track / 2 * t));
    v.brake = brake; v.throttle = throttle;
    for (let i = 0; i < 90; i++) { v.time += 0.02; view.update(false); }
    view.body.updateMatrixWorld(true); inv.copy(view.body.matrixWorld).invert();
    for (const l of [...D.arms, ...D.legs]) { reach = Math.max(reach, l.reach); join = Math.max(join, Math.abs(l.root.distanceTo(l.joint) - l.la), Math.abs(l.joint.distanceTo(l.tip) - l.lb)); }
    for (const h of hands) { p.copy(h.position).sub(hub); grip = Math.max(grip, Math.abs(p.length() - c.rim), Math.abs(p.dot(axis))); moved = Math.max(moved, h.position.x); still = Math.min(still, h.position.x); }
    if (brake || throttle) { const box = pad(brake ? 'brake_pedal' : 'throttle_pedal').applyMatrix4(inv); pedal = Math.max(pedal, box.distanceToPoint(D.legs[1].hold)); }
    for (const m of all) { const a = m.geometry.attributes.position; for (let i = 0; i < a.count; i++) {
      p.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
      if (![p.x, p.y, p.z].every(Number.isFinite)) { nan++; continue; }
      side = Math.max(side, p.x); top = Math.max(top, p.y); floor = Math.min(floor, p.y);
      if (hands.includes(m)) continue;
      q.copy(p).sub(hub); const h = q.dot(axis), r = Math.sqrt(Math.max(0, q.lengthSq() - h * h)), g = Math.hypot(r - c.rim, h) - 0.0125;
      if (g < rim) { rim = g; points[0] = `${['trunk', 'head', 'upper arm', 'forearm', 'hand', 'upper arm', 'forearm', 'hand', 'thigh', 'shin', 'boot', 'thigh', 'shin', 'boot'][all.indexOf(m)]} at ${p.toArray().map((x) => x.toFixed(2))}, steer ${steer}`; }
      if (D.legs.some((l) => l.a === m)) { const z = p.z - (-0.16 + c.seat); if (Math.abs(z) < 0.22) seat = Math.min(seat, p.y - (0.0995 + z * 0.10)); }
    } }
  }
  check(!nan && grip < 1e-6 && join < 1e-6 && reach < 0.995, `${name}: both hands stay on the rim from lock to lock, going ${cm(moved - still)} cm across; no limb is stretched (at most ${(reach * 100).toFixed(0)}% of its reach)`);
  check(pedal < 0.02, `${name}: the right foot is on the pedal that is pressed, ${cm(pedal)} cm off`);
  check(rim > 0.004, `${name}: nothing but the hands comes nearer the steering wheel's rim than ${cm(rim)} cm (${points[0]})`);
  check(side < 0.734 && top < 0.955 && floor > -0.279 && seat > -0.03, `${name}: clear of the door by ${cm(0.734 - side)} cm, of the roof lining by ${cm(0.968 - top)} cm and of the floor by ${cm(floor + 0.278)} cm; the thighs press ${cm(Math.max(0, -seat))} cm into the seat`);
  const eye = new THREE.Vector3(...view.eye), box = new THREE.Box3().setFromBufferAttribute(D.head.geometry.attributes.position).translate(D.head.position);
  view.seated(true); const hid = !D.head.visible; view.seated(false);
  const n = all.reduce((s, m) => s + m.geometry.attributes.position.count / 3, 0);
  check(box.containsPoint(eye) && hid && D.head.visible && n < 3500, `${name}: the camera of the driver's seat is inside the head, which is then not drawn; ${n} triangles`);
  view.near(false); const far = !D.group.visible; view.near(true); view.parked();
  check(far && !D.group.parent, `${name}: not drawn from afar, and out of the seat in the workshop`);
}
