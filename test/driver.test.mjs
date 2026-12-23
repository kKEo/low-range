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
  // Off the rim: a shift, the transfer case, the handbrake. The hand is on the lever while it moves, and then back on the rim.
  v.brake = v.throttle = 0; for (const w of v.wheels) w.steer = 0;
  const run = (s) => { for (let i = 0; i < s * 50; i++) { v.time += 0.02; view.update(false); } }, right = D.arms[1], onRim = () => Math.abs(right.end.position.distanceTo(hub) - c.rim) < 1e-6 && D.away === 0;
  run(2);
  const knob = (n) => { view.body.updateMatrixWorld(true); inv.copy(view.body.matrixWorld).invert(); const { at, knob: k } = c.levers[n], o = view.nodes.get(n), box = new THREE.Box3().setFromBufferAttribute(o.geometry.attributes.position); return [box.distanceToPoint(o.worldToLocal(p.copy(right.end.position).applyMatrix4(view.body.matrixWorld))), right.end.position.distanceTo(q.set(at[0], at[1] + k[0] * Math.cos(view.movers.at[n]) - k[1] * Math.sin(view.movers.at[n]), at[2] + k[0] * Math.sin(view.movers.at[n]) + k[1] * Math.cos(view.movers.at[n])))]; };
  const said = [], before = view.movers.at.gear_lever; let ok = onRim(), far2 = 0;
  for (const [n, on, off] of [['gear_lever', () => { v.drive.gear = -1; }, () => {}], ['transfer_lever', () => { v.drive.transfer = v.drive.transfer === 2 ? 1 : 2; }, () => {}], ['hand_lever', () => { v.handbrake = 1; }, () => { v.handbrake = 0; }]]) {
    const was = view.movers.at[n]; on(); run(0.12); const early = n === 'hand_lever' || view.movers.at[n] === was; run(0.2);
    const [near, mid] = knob(n); far2 = Math.max(far2, right.reach); ok &&= early && near < 0.015 && mid < 0.02 && view.movers.at[n] !== was; said.push(`${n.replace('_', ' ')} ${cm(mid)} cm`); off(); run(1.2); ok &&= onRim();
  }
  check(ok && far2 < 0.995 && before !== view.movers.at.gear_lever, `${name}: the right hand goes to a lever before it moves (${said.join(', ')} from its knob, at ${(far2 * 100).toFixed(0)}% of its reach) and back to the rim`);
  // Leaning and looking: on a side slope, braking, in a bend, backwards; and the body stays in the cab as it does.
  const c0 = v.chassis, tilt = (a, b2) => { const e = new THREE.Quaternion().setFromEuler(new THREE.Euler(b2, 0, a)); c0.qx = e.x; c0.qy = e.y; c0.qz = e.z; c0.qw = e.w; c0.updateR(); };
  const bounds = () => { view.body.updateMatrixWorld(true); inv.copy(view.body.matrixWorld).invert(); let s = 0, t2 = 0, w = Infinity; for (const m of [D.trunk, D.head, ...D.arms.flatMap((l) => [l.a, l.b])]) { const a = m.geometry.attributes.position; for (let i = 0; i < a.count; i++) { p.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv); s = Math.max(s, p.x); t2 = Math.max(t2, p.y); q.copy(p).sub(hub); const h = q.dot(axis), r = Math.sqrt(Math.max(0, q.lengthSq() - h * h)); w = Math.min(w, Math.hypot(r - c.rim, h) - 0.0125); } } return [s, t2, w]; };
  v.drive.gear = 1; run(2); const upright = [...D.lean]; let edge = 0, high = 0, wheel = Infinity, long = 0; const leans = [];
  for (const [a, b2] of [[-0.6, 0], [0.6, 0], [0, 0.6], [0, -0.6], [-0.6, 0.6], [0.6, 0.6]]) for (const steer of [-0.5, 0, 0.5]) { tilt(a, b2); for (const w of v.wheels) if (w.steers) w.steer = steer; run(2.5); const [s, t2, w] = bounds(); edge = Math.max(edge, s); high = Math.max(high, t2); wheel = Math.min(wheel, w); long = Math.max(long, ...D.arms.map((l) => l.reach)); if (steer === 0) leans.push([...D.lean]); }
  tilt(0, 0); for (const w of v.wheels) if (w.steers) w.steer = 0.3; run(1.5); const into = D.gaze; for (const w of v.wheels) w.steer = 0; v.drive.gear = -1; run(1.5); const over = D.gaze; v.drive.gear = 1; run(2);
  for (let i = 0; i < 25; i++) { c0.vz -= 0.14; v.time += 0.02; view.update(false); } const stoop = D.lean[1]; c0.vz = 0; run(3);
  check(Math.hypot(...upright) < 1e-3 && leans[0][0] > 0.05 && leans[1][0] < -0.05 && leans[2][1] > 0.05 && leans[3][1] < 1e-3 && stoop > 0.05 && into > 0.2 && over < -0.9 && Math.hypot(...D.lean) < 1e-3, `${name}: leans ${(leans[0][0] * 57.3).toFixed(1)}° to the low side of a slope, stoops ${(stoop * 57.3).toFixed(1)}° when braking, looks ${(into * 57.3).toFixed(0)}° into a bend and ${(-over * 57.3).toFixed(0)}° round when backing up, and sits up again`);
  check(edge < 0.734 && high < 0.955 && wheel > 0 && long < 0.999, `${name}: leaning at any lock stays ${cm(0.734 - edge)} cm from the door, ${cm(0.968 - high)} cm from the roof lining and ${cm(wheel)} cm from the rim, at ${(long * 100).toFixed(0)}% of the arms' reach`);
  const eye = new THREE.Vector3(...view.eye), box = new THREE.Box3().setFromBufferAttribute(D.head.geometry.attributes.position).translate(D.head.position);
  view.seated(true); const hid = !D.head.visible; view.seated(false);
  const n = all.reduce((s, m) => s + m.geometry.attributes.position.count / 3, 0);
  check(box.containsPoint(eye) && hid && D.head.visible && n < 3500, `${name}: the camera of the driver's seat is inside the head, which is then not drawn; ${n} triangles`);
  view.near(false); const far = !D.group.visible; view.near(true); view.parked();
  check(far && !D.group.parent, `${name}: not drawn from afar, and out of the seat in the workshop`);
}
