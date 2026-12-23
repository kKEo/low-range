// Whoever drives: a figure in the driver's seat with both hands on the steering wheel and the feet at the pedals. It is
// for show: it weighs nothing and touches nothing. Arms and legs are two bones each, bent at the elbow and the knee so
// that hands and feet stay where the controls are. A figure is about 1.80 m tall and keeps its size on every wheelbase.

import * as THREE from '../../vendor/three.module.js';
import { merged } from './world.js';
import { controls } from './cab.js';
import { steerOf, STEERING_RATIO, REACH } from './movers.js';

const SHIRT = 0x5d6f63, TROUSERS = 0x39414f, BELT = 0x1c1c1c, SKIN = 0xb98463, HAIR = 0x35261c, CAP = 0xb8451c, BOOT = 0x3a2c20, SOLE = 0x171513, SHADES = 0x101214;
/** Lengths of the bones, and how far the wrist is from the rim. */
export const BONES = { upper: 0.33, fore: 0.29, thigh: 0.44, shin: 0.42 };
const WRIST = [0, 0.092, -0.014], ANKLE = [0, 0.095, 0.055], FLOOR = -0.270;
const HOLD = 1.25, FOLLOW = 0.70;   // the hands hold the rim this far either side of its top, and go this far round with it; then it slides through them (radians)
const STAY = 0.42, BACK = 0.24;     // the hand is off a lever this long after it was moved, and back on the rim after that long again (seconds)
const HIP = [0.150, -0.210], NECK = [0.640, -0.290];   // what the trunk leans about, and the head turns about: [y, z]
const LEAN = 0.090, STOOP = 0.110, SWAY = 0.16;        // the most the trunk leans to a side and forward, and how much for one g (radians)
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// --- shapes ----------------------------------------------------------------------------------------------------

/** A smooth skin over rings that follow each other up +Y: [x, y, z, half width, half depth]. Closed at both ends. */
function loft(rings, seg = 12) {
  const pos = [], idx = [], n = rings.length;
  for (const [x, y, z, a, b] of rings) for (let i = 0; i < seg; i++) { const t = i / seg * Math.PI * 2; pos.push(x + a * Math.sin(t), y, z + b * Math.cos(t)); }
  for (let k = 0; k < n - 1; k++) for (let i = 0; i < seg; i++) { const a = k * seg + i, b = k * seg + (i + 1) % seg; idx.push(a, b, a + seg, b, b + seg, a + seg); }
  for (const [k, up] of [[0, 0], [n - 1, 1]]) { const m = pos.length / 3; pos.push(...rings[k].slice(0, 3)); for (let i = 0; i < seg; i++) { const a = k * seg + i, b = k * seg + (i + 1) % seg; idx.push(...(up ? [a, b, m] : [b, a, m])); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** A limb from the origin up +Y with round ends: [height, radius] along it. */
const limb = (rs, seg = 8) => { const [y0, r0] = rs[0], [y1, r1] = rs[rs.length - 1]; return loft([[0, y0 - r0 * 0.85, 0, r0 * 0.5, r0 * 0.5], ...rs.map(([y, r]) => [0, y, 0, r, r]), [0, y1 + r1 * 0.85, 0, r1 * 0.5, r1 * 0.5]], seg); };
const egg = (x, y, z, a, b, c, w, h) => new THREE.SphereGeometry(1, w, h).scale(a, b, c).translate(x, y, z);
/** The same shape for the other hand. */
function mirrored(geo) {
  const g = geo.clone();
  for (const k of ['position', 'normal']) { const a = g.attributes[k]; for (let i = 0; i < a.count; i++) a.setZ(i, -a.getZ(i)); }
  for (const k of Object.keys(g.attributes)) { const a = g.attributes[k].array; for (let i = 0; i < a.length; i += 9) for (let j = 0; j < 3; j++) { const t = a[i + j]; a[i + j] = a[i + 3 + j]; a[i + 3 + j] = t; } }
  return g;
}

// The trunk from the seat to the neck, leaned against the back of the seat.
const TRUNK = [[0.112, -0.200, 0.135, 0.095], [0.150, -0.205, 0.172, 0.122], [0.205, -0.215, 0.176, 0.126], [0.290, -0.245, 0.158, 0.112], [0.400, -0.270, 0.168, 0.114], [0.500, -0.282, 0.186, 0.110], [0.565, -0.286, 0.180, 0.092], [0.605, -0.288, 0.125, 0.070], [0.632, -0.288, 0.066, 0.056]];
const at = (y) => { let i = 0; while (i < TRUNK.length - 2 && y > TRUNK[i + 1][0]) i++; const a = TRUNK[i], b = TRUNK[i + 1], k = (y - a[0]) / (b[0] - a[0]); return a.map((v, j) => v + (b[j] - v) * k); };

function trunk() {
  const ring = ([y, z, a, b]) => [0, y, z, a, b], waist = 0.232, p = [[loft([...TRUNK.filter((r) => r[0] < waist), at(waist)].map(ring), 16), TROUSERS], [loft([at(waist), ...TRUNK.filter((r) => r[0] > waist)].map(ring), 16), SHIRT]];
  p.push([loft([waist - 0.016, waist + 0.016].map((y) => { const [, z, a, b] = at(y); return [0, y, z, a + 0.005, b + 0.005]; }), 16), BELT]);
  // The seat belt: over the shoulder at the door, across the chest, and over the lap.
  const strap = (pts, up) => {
    const pos = [], n = pts.length - 1;
    const on = ([x, y]) => { const [, z, a, b] = at(y), s = Math.min(0.97, Math.abs(x) / a); return [x, y, z + b * Math.sqrt(1 - s * s) + 0.009]; };
    for (let i = 0; i < n; i++) { const [a, b, c, d] = [[pts[i], -1], [pts[i], 1], [pts[i + 1], -1], [pts[i + 1], 1]].map(([q, s]) => on([q[0] + up[0] * s, q[1] + up[1] * s])); pos.push(...a, ...c, ...b, ...b, ...c, ...d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
  };
  const line = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);
  p.push([strap(line([-0.125, 0.225], [0.115, 0.590], 9), [-0.019, 0.013]), BELT], [strap(line([-0.155, 0.205], [0.155, 0.205], 7), [0, 0.022]), BELT]);
  return p;
}

function head() {
  const y = 0.772, z = -0.278, p = [[loft([[0, 0.605, -0.292, 0.056, 0.056], [0, 0.65, -0.290, 0.050, 0.052], [0, 0.72, -0.285, 0.049, 0.054]], 10), SKIN]];
  p.push([loft([[0, y - 0.112, z + 0.040, 0.026, 0.030], [0, y - 0.095, z + 0.028, 0.050, 0.056], [0, y - 0.055, z + 0.010, 0.066, 0.082], [0, y, z, 0.075, 0.095], [0, y + 0.045, z - 0.002, 0.074, 0.094], [0, y + 0.085, z - 0.004, 0.052, 0.068]], 14), SKIN]);
  p.push([loft([[0, y - 0.018, z + 0.103, 0.013, 0.013], [0, y - 0.006, z + 0.100, 0.010, 0.012], [0, y + 0.028, z + 0.090, 0.006, 0.006]], 6), SKIN]);
  for (const s of [1, -1]) p.push([egg(s * 0.076, y - 0.004, z - 0.008, 0.009, 0.028, 0.017, 6, 5), SKIN], [egg(s * 0.031, y + 0.020, z + 0.088, 0.027, 0.018, 0.010, 8, 5), SHADES], [new THREE.BoxGeometry(0.004, 0.006, 0.085).translate(s * 0.074, y + 0.024, z + 0.045), SHADES]);
  p.push([loft([[0, y - 0.050, z - 0.040, 0.050, 0.046], [0, y - 0.020, z - 0.028, 0.072, 0.072], [0, y + 0.040, z - 0.018, 0.078, 0.082]], 12), HAIR]);
  // A cap, its peak forward.
  p.push([loft([[0, y + 0.036, z, 0.081, 0.101], [0, y + 0.070, z - 0.002, 0.079, 0.098], [0, y + 0.098, z - 0.004, 0.060, 0.074], [0, y + 0.112, z - 0.005, 0.026, 0.032]], 14), CAP]);
  p.push([egg(0, y + 0.040, z + 0.088, 0.068, 0.007, 0.080, 12, 4), CAP]);
  return p;
}

/** The left hand round a bar along X: the wrist towards +Y, the thumb at +X, the finger tips coming round to +Z. */
function hand() {
  const p = [[loft([[0, 0.012, -0.020, 0.040, 0.013], [0, 0.045, -0.020, 0.041, 0.016], [0, 0.080, -0.016, 0.031, 0.018], [0, 0.100, -0.014, 0.027, 0.020]], 10), SKIN]];
  [0.030, 0.010, -0.010, -0.029].forEach((x, i) => p.push([new THREE.TorusGeometry(0.0225, i === 3 ? 0.0085 : 0.0098, 4, 5, 3.9).rotateZ(-3.5).rotateY(Math.PI / 2).translate(x, 0, 0), SKIN]));
  p.push([limb([[0, 0.0125], [0.030, 0.0115], [0.052, 0.0095]], 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), V(0.72, -0.62, 0.32).normalize())).translate(0.022, 0.056, -0.006), SKIN]);
  return p;
}

/** A boot, its heel at the origin, the toe towards +Z, the sole at y = 0. */
function boot() {
  const lay = (rings) => loft(rings.map(([z, y, a, b]) => [0, z, -y, a, b]), 10).rotateX(Math.PI / 2);
  return [[lay([[0.002, 0.045, 0.024, 0.026], [0.022, 0.048, 0.036, 0.038], [0.085, 0.052, 0.038, 0.042], [0.165, 0.040, 0.044, 0.032], [0.225, 0.034, 0.044, 0.026], [0.268, 0.030, 0.026, 0.017]]), BOOT],
    [loft([[0, 0.050, 0.052, 0.040, 0.046], [0, 0.100, 0.052, 0.043, 0.047], [0, 0.165, 0.050, 0.047, 0.049]], 10), BOOT], [lay([[-0.002, 0.008, 0.030, 0.008], [0.03, 0.008, 0.040, 0.009], [0.10, 0.008, 0.038, 0.009], [0.18, 0.008, 0.047, 0.009], [0.24, 0.009, 0.044, 0.009], [0.275, 0.012, 0.022, 0.007]]), SOLE]];
}

// --- the figure ------------------------------------------------------------------------------------------------

const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), smooth = (k) => k * k * (3 - 2 * k);
const _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _p = V(), _m = new THREE.Matrix4(), _x = V(), _y = V(), _z = V(), _d = V(), _n = V();
/** Turn a part so that its +Y lies along y and its +Z as near to z as that allows. */
function face(q, y, z) { _y.copy(y).normalize(); _z.copy(z).addScaledVector(_y, -z.dot(_y)).normalize(); _x.crossVectors(_y, _z); return q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)); }

export class Driver {
  /** vehicle: whose controls to follow. movers: where the pedals are (see movers.js). */
  constructor(vehicle, movers) {
    this.v = vehicle; this.movers = movers; this.group = new THREE.Group(); this.group.name = 'driver';
    const c = this.at = controls(vehicle.cfg), look = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
    const mesh = (geo) => { const m = new THREE.Mesh(geo, look); m.receiveShadow = true; this.group.add(m); return m; };   // like all inside the cab, it throws no shadow
    this.trunk = mesh(merged(trunk()).translate(0, -HIP[0], -HIP[1])); this.head = mesh(merged(head()).translate(0, -NECK[0], -NECK[1]));
    this.trunk.position.set(c.x, HIP[0], HIP[1] + c.seat);
    // Where the rim is: its middle, across, and the way to its top.
    this.hub = V(...c.wheel); this.axis = V(...c.axis).normalize(); this.across = V(1, 0, 0); this.top = V().crossVectors(this.across, this.axis);
    const { upper, fore, thigh, shin } = BONES, sleeve = merged([[limb([[0, 0.056], [0.08, 0.055], [0.22, 0.046], [upper, 0.043]]), SHIRT]]);
    const forearm = merged([[limb([[0, 0.040], [0.07, 0.042], [0.18, 0.034], [fore, 0.0255]]), SKIN], [limb([[-0.004, 0.045], [0.062, 0.048]]), SHIRT]]);
    const over = merged([[limb([[0, 0.080], [0.12, 0.076], [0.30, 0.064], [thigh, 0.055]], 10), TROUSERS]]), under = merged([[limb([[0, 0.055], [0.10, 0.056], [0.24, 0.050], [shin - 0.05, 0.051]]), TROUSERS]]);
    const left = merged(hand()), right = mirrored(left), shoe = merged(boot());
    this.arms = [1, -1].map((s) => ({ s, root: V(c.x + s * 0.176, 0.548, -0.268 + c.seat), pole: V(s > 0 ? 0.08 : -0.35, -1, -0.05), a: mesh(sleeve), b: mesh(forearm), end: mesh(s > 0 ? left : right), la: upper, lb: fore, joint: V(), tip: V(), hold: V(), reach: 0 }));
    for (const l of this.arms) l.rest = l.root.clone().sub(this.trunk.position);
    this.legs = [1, -1].map((s) => ({ s, root: V(c.x + s * 0.092, 0.192, -0.185 + c.seat), pole: V(s > 0 ? 0.12 : -0.10, 1, 0.45), a: mesh(over), b: mesh(under), end: mesh(shoe), la: thigh, lb: shin, joint: V(), tip: V(), hold: V(), reach: 0 }));
    this.lean = [0, 0]; this.sway = [0, 0]; this.push = V(); this.was = null; this.gaze = 0;   // how far the trunk leans (to the left, forward) and how fast that changes; what the truck's speeding up does; where the head is turned
    this.away = 0; this.lever = 'gear_lever';   // how far the right hand is on its way from the rim to a lever
    this.foot = 0;   // where the right foot is: 0 at the throttle, 1 at the brake
    this.update();
  }

  /** From the driver's own seat there is no head to see. */
  seated(on) { this.head.visible = !on; }

  /** Bend a limb so that it ends at its tip. */
  _bend(l) {
    _d.copy(l.tip).sub(l.root);
    const far = _d.length(), k = Math.max(1, far / ((l.la + l.lb) * 0.999)), la = l.la * k, lb = l.lb * k, along = (la * la - lb * lb + far * far) / (2 * far);   // out of reach, it stretches a little sooner than let go
    l.reach = far / (l.la + l.lb); _d.divideScalar(far);
    _n.copy(l.pole).addScaledVector(_d, -l.pole.dot(_d)).normalize();
    l.joint.copy(l.root).addScaledVector(_d, along).addScaledVector(_n, Math.sqrt(Math.max(0, la * la - along * along)));
    l.a.position.copy(l.root); face(l.a.quaternion, _d.copy(l.joint).sub(l.root), l.pole); l.a.scale.y = k;
    l.b.position.copy(l.joint); face(l.b.quaternion, _d.copy(l.tip).sub(l.joint), l.pole); l.b.scale.y = k;
  }

  /** Lean with the slope and the bends, keep the head nearly level, and look where the truck is going. */
  _sit(dt) {
    const v = this.v, b = v.chassis, now = [b.vx, b.vy, b.vz, v.time];
    // How the truck speeds up is known only for one that is driven here. For another driver's the slope has to do.
    if (this.was && v.time > this.was[3]) { const t = v.time - this.was[3], k = 1 - Math.exp(-10 * t); _p.set(...[0, 1, 2].map((i) => clamp((now[i] - this.was[i]) / t, -12, 12))); this.push.lerp(_p, k); }
    if (!this.was || v.time !== this.was[3]) this.was = now;
    // What pulls at the driver, seen from the truck: gravity less the truck's own speeding up.
    _p.set(-this.push.x, -9.81 - this.push.y, -this.push.z).applyQuaternion(_q.set(b.qx, b.qy, b.qz, b.qw).invert()).divideScalar(9.81);
    const to = [clamp(_p.x * SWAY, -LEAN, LEAN), clamp(_p.z * SWAY, 0, STOOP)];   // backwards there is the seat
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 0.01) { const h = Math.min(left, 0.01); for (const i of [0, 1]) { this.sway[i] += (60 * (to[i] - this.lean[i]) - 9 * this.sway[i]) * h; this.lean[i] += this.sway[i] * h; } }
    this.lean[0] = clamp(this.lean[0], -LEAN, LEAN); this.lean[1] = clamp(this.lean[1], 0, STOOP);
    this.trunk.quaternion.setFromAxisAngle(Z, -this.lean[0]).multiply(_q.setFromAxisAngle(X, this.lean[1]));
    for (const l of this.arms) l.root.copy(l.rest).applyQuaternion(this.trunk.quaternion).add(this.trunk.position);
    // The head: into the bend, or over the shoulder to the middle of the truck when going backwards.
    const look = v.drive.gear < 0 ? -1.05 : clamp(steerOf(v) * 1.1, -0.6, 0.6);
    this.gaze += (look - this.gaze) * (1 - Math.exp(-6 * dt));
    this.head.position.set(0, NECK[0] - HIP[0], NECK[1] - HIP[1]).applyQuaternion(this.trunk.quaternion).add(this.trunk.position);
    this.head.quaternion.setFromAxisAngle(Z, this.lean[0] * 0.8).multiply(_q.setFromAxisAngle(X, -this.lean[1] * 0.5)).multiply(_q.setFromAxisAngle(Y, this.gaze));
  }

  /** How far the right hand is from the rim (0) to a lever (1), and which. */
  _grab(dt) {
    const { name, since } = this.movers.shift, hand = this.v.handbrake > 0.1;
    if (hand) { if (this.away === 0 || this.lever === 'hand_lever') { this.lever = 'hand_lever'; this.away = Math.min(1, this.away + dt / REACH); return; } }
    else if (since < STAY) { if (this.away === 0) this.lever = name; if (this.lever === name) { this.away = Math.min(1, this.away + dt / REACH); return; } }
    this.away = Math.max(0, this.away - dt / BACK);   // back to the rim, also on the way from one lever to another
  }

  /** Take the hands and feet to the controls. */
  update() {
    const dt = this.movers.dt; this._sit(dt); this._grab(dt);
    const c = this.at, turn = FOLLOW * Math.tanh(steerOf(this.v) * STEERING_RATIO / FOLLOW), y = V(), z = V(), up = V();
    for (const l of this.arms) {
      const t = l.s * HOLD + turn;
      l.hold.copy(this.hub).addScaledVector(this.across, Math.sin(t) * c.rim).addScaledVector(this.top, Math.cos(t) * c.rim);
      up.copy(this.across).multiplyScalar(-l.s * Math.cos(t)).addScaledVector(this.top, l.s * Math.sin(t));   // along the rim, to its top
      y.copy(l.root).sub(l.hold); y.addScaledVector(up, -y.dot(up)).normalize(); z.crossVectors(up, y);
      l.end.position.copy(l.hold); face(l.end.quaternion, y, z);
      if (l.s < 0 && this.away > 0) {
        const k = smooth(this.away), { at: p, knob: [ky, kz] } = c.levers[this.lever], a = this.movers.at[this.lever] ?? 0, s = Math.sin(a), q = Math.cos(a);
        l.hold.set(p[0], p[1] + ky * q - kz * s, p[2] + ky * s + kz * q);
        if (this.lever === 'hand_lever') { up.set(0, ky * q - kz * s, ky * s + kz * q).normalize(); y.copy(l.root).sub(l.hold); y.addScaledVector(up, -y.dot(up)).normalize(); z.crossVectors(up, y); }   // round the grip
        else { l.hold.y += 0.012; z.set(0, 1, 0); y.copy(l.root).sub(l.hold).setY(0).normalize(); y.y = 0.35; y.normalize(); }   // the palm on the knob
        face(_r, y, z); l.end.quaternion.slerp(_r, k); l.end.position.lerp(l.hold, k); l.end.position.y += 0.05 * Math.sin(Math.PI * k);
      }
      l.tip.set(WRIST[0], WRIST[1], WRIST[2] * l.s).applyQuaternion(l.end.quaternion).add(l.end.position);
      this._bend(l);
    }
    // The left foot rests; the right one goes from one pedal to the other with its heel on the floor.
    const { brake, throttle } = this.v, to = brake > 0.02 && brake >= throttle ? 1 : throttle > 0.02 ? 0 : this.foot;
    this.foot += (to - this.foot) * (1 - Math.exp(-16 * dt)); if (Math.abs(to - this.foot) < 1e-3) this.foot = to;
    const pad = ({ at: p, pad: [py, pz] }, name) => { const a = this.movers.at[name] ?? 0, s = Math.sin(a), k = Math.cos(a); return V(p[0], p[1] + py * k - pz * s, p[2] + py * s + pz * k); };
    const f = this.foot, [left, right] = this.legs;
    right.hold.copy(pad(c.throttle, 'throttle_pedal')).lerp(pad(c.brake, 'brake_pedal'), f); right.hold.x += 0.015 * (1 - f) - 0.010 * f; right.hold.z -= 0.05 * Math.sin(Math.PI * f);
    left.hold.set(c.x + 0.125, FLOOR + 0.060, 0.62 + c.feet);
    for (const l of this.legs) {
      const heel = l.end.position.set(l.hold.x, FLOOR, (l.s > 0 ? 0.42 : 0.50) + c.feet);
      z.copy(l.hold).sub(heel).normalize(); y.crossVectors(z, this.across);
      face(l.end.quaternion, y, z);
      l.tip.copy(heel).addScaledVector(y, ANKLE[1]).addScaledVector(z, ANKLE[2]);
      this._bend(l);
    }
  }
}
