// The cab: dashboard, seats, pedals and levers, and the steering from the wheel in the driver's hands to the box on the
// frame. The dials and lamps themselves are in instruments.js. Left-hand drive.
//
// Things keep their size on every wheelbase. The dashboard goes with the windscreen, the seats half as far.

import * as THREE from '../../vendor/three.module.js';
import { FRAME, IRON, STEEL, CHROME, RUBBER, box, cylX, cylZ, cylY, plateYZ, bar, bent, soft, alongAxis } from './shapes.js';
import { BOX } from './suspension.js';
import { DRAWN, bodyStretch } from './powertrain.js';
import { tunnelTop } from './body.js';

const PLASTIC = 0x3a3936, PAD = 0x45433e, CLOTH = 0x7a7058, SIDE = 0x57503f, HEADLINER = 0xa39d89, KNOB = 0x191918;
const RIM = 0.186;                         // the steering wheel's radius
const DRIVER = 0.46;                       // how far left the driver sits
const WHEEL = [DRIVER, 0.418, 0.325];       // the middle of the steering wheel
// The pedals: the axle each hangs from (z from the front axle's shift), and the top edge of its pad, from there.
const PEDALS = { brake: { at: [0.43, 0.10, 0.70], pad: [-0.206, -0.054] }, throttle: { at: [0.345, 0.07, 0.70], pad: [-0.166, -0.032] } };

function layout(cfg) {
  const zOf = bodyStretch(cfg), df = cfg.axles[0].z - DRAWN.front, dash = zOf(0.63) - 0.63, wheel = [WHEEL[0], WHEEL[1], WHEEL[2] + dash];
  // The steering: wheel, joint behind the firewall, joint before the box, and the box.
  return { zOf, df, dash, seat: dash / 2, wheel, j1: [DRIVER, 0.130, 0.870 + df], j2: [0.437, 0.080, 1.555 + df], box: [BOX.x, -0.112, DRAWN.front + BOX.z - 0.060 + df] };
}

/** The driver's eye, in chassis coordinates. */
export const driverEye = (cfg) => [DRIVER, 0.755, -0.20 + layout(cfg).seat];

/** The levers by name: the axle each tips about, and the middle of its knob or grip from there, [y, z]. */
function levers(ds) {
  const zc = 0.24 + ds, yc = tunnelTop(0.24) - 0.03;
  return { gear_lever: { at: [0.045, yc, zc + 0.05], knob: [0.215, -0.022] }, transfer_lever: { at: [-0.060, yc, zc + 0.03], knob: [0.165, -0.017] }, hand_lever: { at: [0.150, tunnelTop(0), -0.10 + ds], knob: [0.068, 0.220] } };
}

/** What whoever drives sits on and holds, in chassis coordinates (see driver.js): how far the seat and the pedals have moved with the wheelbase, the steering wheel's middle, axis and rim, the pedals, the levers. */
export function controls(cfg) {
  const { df, seat, wheel, j1 } = layout(cfg), lever = levers(seat), pedal = ({ at, pad }) => ({ at: [at[0], at[1], at[2] + df], pad });
  return { x: DRIVER, seat, feet: df, wheel, axis: wheel.map((v, i) => v - j1[i]), rim: RIM, brake: pedal(PEDALS.brake), throttle: pedal(PEDALS.throttle), levers: lever };
}

/** Where the dials go: { name, at, lean }. A plane that faces the driver, leaned back. */
export function dialSpots(cfg) {
  const { dash } = layout(cfg);
  return [{ name: 'dials_main', at: [DRIVER, 0.462, 0.512 + dash], lean: 0.30 }, { name: 'dials_centre', at: [0, 0.345, 0.496 + dash], lean: 0.14 }];
}

const shift = (parts, z) => parts.map(([g, c]) => [g.translate(0, 0, z), c]);

function seat(x, z) {
  const p = [[soft(0.46, 0.11, 0.48, x, 0.045, z, 0.035, -0.10), CLOTH], [soft(0.44, 0.56, 0.12, x, 0.345, z - 0.285, 0.04, -0.20), CLOTH], [soft(0.25, 0.15, 0.09, x, 0.70, z - 0.375, 0.035, -0.16), CLOTH]];
  for (const s of [1, -1]) p.push([soft(0.07, 0.075, 0.42, x + s * 0.20, 0.080, z, 0.03, -0.10), SIDE], [soft(0.07, 0.44, 0.09, x + s * 0.19, 0.330, z - 0.255, 0.03, -0.20), SIDE], [cylY(0.007, 0.007, 0.12, x + s * 0.06, 0.62, z - 0.352, 6), STEEL], [box(0.035, 0.26, 0.40, x + s * 0.17, -0.150, z - 0.01), FRAME]);
  return p;
}

/** Everything in the cab that stands still. */
export function cabParts(cfg) {
  const { zOf, df, dash, seat: ds, wheel, j1 } = layout(cfg), p = [];
  // Dashboard, with a hood over the dials and a panel in the middle.
  const d = [[plateYZ([[0.70, 0.12], [0.57, 0.12], [0.545, 0.25], [0.525, 0.405], [0.545, 0.430], [0.70, 0.430]], 1.47, 0), PLASTIC], [plateYZ([[0.70, 0.428], [0.535, 0.428], [0.520, 0.412], [0.500, 0.416], [0.505, 0.436], [0.535, 0.448], [0.70, 0.444]], 1.47, 0), PAD]];
  d.push([plateYZ([[0.68, 0.43], [0.535, 0.375], [0.505, 0.378], [0.490, 0.392], [0.545, 0.548], [0.60, 0.545], [0.68, 0.47]], 0.012, DRIVER + 0.243), PAD], [plateYZ([[0.68, 0.43], [0.535, 0.375], [0.505, 0.378], [0.490, 0.392], [0.545, 0.548], [0.60, 0.545], [0.68, 0.47]], 0.012, DRIVER - 0.243), PAD]);
  d.push([new THREE.BoxGeometry(0.498, 0.012, 0.16).rotateX(0.10).translate(DRIVER, 0.552, 0.575), PAD], [box(0.48, 0.018, 0.05, DRIVER, 0.384, 0.515), PAD], [new THREE.BoxGeometry(0.48, 0.17, 0.010).rotateX(0.30).translate(DRIVER, 0.462, 0.524), KNOB]);
  d.push([new THREE.BoxGeometry(0.42, 0.21, 0.05).rotateX(0.14).translate(0, 0.340, 0.525), PAD]);
  for (const x of [-0.13, 0.13]) d.push([cylZ(0.020, 0.018, 0.022, x, 0.262, 0.488, 14), KNOB], [box(0.003, 0.014, 0.004, x, 0.272, 0.476), 0xe8e4d4]);
  for (const x of [-0.05, 0.05]) d.push([box(0.075, 0.016, 0.010, x, 0.262, 0.492), KNOB]);
  d.push([box(0.42, 0.14, 0.012, -0.48, 0.300, 0.530), PAD], [box(0.09, 0.012, 0.014, -0.48, 0.355, 0.522), KNOB], [bar([-0.66, 0.405, 0.505], [-0.32, 0.405, 0.505], 0.010, 8), KNOB]);   // glove box and grab bar
  for (const x of [-0.655, 0.735 - 0.01]) d.push([cylZ(0.035, 0.035, 0.012, x, 0.355 + (x < 0 ? 0 : 0.03), 0.528, 16), KNOB]);
  p.push(...shift(d, dash));
  // Steering column, its shroud and stalks.
  const along = (k) => wheel.map((v, i) => v + (j1[i] - v) * k);
  p.push([bar(along(0.10), along(0.42), 0.034, 12, 0.040), PLASTIC], [bar(along(0.42), along(0.92), 0.020, 10), FRAME], [cylZ(0.045, 0.045, 0.012, j1[0], along(0.86)[1], 0.788 + df, 16), RUBBER]);
  { const a = along(0.16); for (const s of [1, -1]) p.push([bar([a[0] + s * 0.03, a[1], a[2]], [a[0] + s * 0.155, a[1] + 0.03, a[2] - 0.015], 0.0055, 6, 0.008), KNOB]); }
  // Seats: two in front, a bench behind them.
  p.push(...seat(0.485, -0.16 + ds), ...seat(-0.485, -0.16 + ds));
  const zb = zOf(-1.18);
  p.push([soft(1.34, 0.12, 0.42, 0, 0.200, zb + 0.06, 0.035, -0.08), CLOTH], [soft(1.34, 0.48, 0.10, 0, 0.460, zb - 0.20, 0.035, -0.16), CLOTH]);
  // The console over the tunnel, and what the levers come out of.
  const zc = 0.24 + ds, yc = tunnelTop(0.24) + 0.004;
  p.push([soft(0.25, 0.10, 0.62, 0, yc - 0.022, zc - 0.10, 0.02, -0.06), PLASTIC], [box(0.070, 0.006, 0.150, 0.045, yc + 0.034, zc + 0.05), KNOB], [box(0.060, 0.006, 0.110, -0.060, yc + 0.034, zc + 0.03), KNOB]);
  for (let i = 0; i < 4; i++) p.push([box(0.010, 0.002, 0.004, 0.074, yc + 0.038, zc + 0.095 - i * 0.030), 0xe8e4d4]);
  for (const [x, z] of [[0.05, -0.27], [-0.05, -0.27]]) p.push([cylY(0.040, 0.036, 0.006, x, yc + 0.012, zc + z, 16), KNOB]);
  // Doors, headliner, mirror and visors.
  for (const s of [1, -1]) p.push([box(0.012, 0.60, zOf(0.765) - zOf(-0.80), s * 0.764, 0.015, (zOf(0.765) + zOf(-0.80)) / 2), SIDE], [soft(0.05, 0.045, 0.42, s * 0.735, 0.205, -0.02 + ds, 0.015), PLASTIC], [bar([s * 0.735, 0.31, 0.32 + ds], [s * 0.735, 0.31, 0.20 + ds], 0.007, 6), CHROME], [box(0.34, 0.008, 0.13, s * 0.42, 0.958, zOf(0.36)), HEADLINER]);
  p.push([box(1.46, 0.006, zOf(0.44) - zOf(-1.96), 0, 0.971, (zOf(0.44) + zOf(-1.96)) / 2), HEADLINER]);
  p.push([soft(0.24, 0.065, 0.020, 0, 0.905, zOf(0.44), 0.009), KNOB], [box(0.215, 0.048, 0.002, 0, 0.905, zOf(0.44) - 0.0115), 0x9fb0bb], [bar([0, 0.92, zOf(0.44)], [0, 0.968, zOf(0.45)], 0.006, 6), KNOB]);
  return p;
}

/** One rotating shaft along +Y from the origin, with half a joint at either end and flats that show it turn. */
function jointed(len, r) {
  const p = [[cylY(r, r, len - 0.07, 0, len / 2, 0, 6), STEEL], [cylY(r * 1.5, r * 1.5, 0.05, 0, len * 0.55, 0, 6), IRON]];
  for (const [y, k] of [[0, 1], [len, -1]]) {
    p.push([cylY(r * 1.5, r * 1.5, 0.020, 0, y + k * 0.036, 0, 10), IRON]);
    for (const s of [1, -1]) p.push(k > 0 ? [box(0.007, 0.050, 0.018, s * 0.016, y + k * 0.012, 0), IRON] : [box(0.018, 0.050, 0.007, 0, y + k * 0.012, s * 0.016), IRON]);
  }
  p.push([cylX(0.006, 0.040, 0, 0, 0, 8), CHROME], [cylZ(0.006, 0.006, 0.040, 0, 0, 0, 8), CHROME]);
  return p;
}

/** What moves in the cab and before it: { name, parts, at, axis }, the parts drawn about `at` with the axis along +Y. */
export function cabMovers(cfg) {
  const { df, seat: ds, wheel, j1, j2, box: boxAt } = layout(cfg), sub = (a, b) => a.map((v, i) => v - b[i]), len = (v) => Math.hypot(...v), out = [];
  // The steering wheel and its shaft, down to the joint behind the firewall. In its own frame +Z is the top of the rim.
  const col = len(sub(wheel, j1)), rim = [[new THREE.TorusGeometry(RIM, 0.0125, 10, 40).rotateX(Math.PI / 2), KNOB], [soft(0.115, 0.085, 0.045, 0, 0, 0, 0.016).rotateX(-Math.PI / 2).translate(0, -0.006, 0), PLASTIC], [cylY(0.024, 0.024, 0.006, 0, 0.018, 0, 16), 0xb8451c]];
  for (const a of [Math.PI / 2, -Math.PI / 2, Math.PI]) rim.push([new THREE.BoxGeometry(0.024, 0.007, 0.15).translate(0, -0.008, 0.108).rotateY(a), 0x3c3c3a]);
  rim.push([new THREE.BoxGeometry(0.012, 0.004, 0.027).translate(0, 0.0, 0.186), 0xe8e4d4]);   // a band at the top, so that straight ahead can be seen
  rim.push([cylY(0.010, 0.010, col - 0.03, 0, -(col - 0.03) / 2 - 0.02, 0, 6), STEEL], [cylY(0.015, 0.015, 0.020, 0, -col + 0.036, 0, 10), IRON]);
  for (const s of [1, -1]) rim.push([box(0.018, 0.050, 0.007, 0, -col + 0.012, s * 0.016), IRON]);
  out.push({ name: 'steering_wheel', parts: rim, at: wheel, axis: sub(wheel, j1) });
  out.push({ name: 'steering_shaft', parts: jointed(len(sub(j1, j2)), 0.0115), at: j2, axis: sub(j1, j2) });
  out.push({ name: 'steering_stub', parts: jointed(len(sub(j2, boxAt)), 0.0115), at: boxAt, axis: sub(j2, boxAt) });
  // Levers and pedals tip about an axle across the truck: drawn upright, forward is +Z of the truck.
  const tip = (name, at, parts) => { const q = alongAxis([1, 0, 0]).invert(); out.push({ name, at, axis: [1, 0, 0], parts: parts.map(([g, c]) => [g.applyQuaternion(q), c]) }); };
  const at = levers(ds);
  tip('gear_lever', at.gear_lever.at, [[bar([0, 0.02, 0], [0, 0.20, -0.02], 0.007, 8), CHROME], [soft(0.044, 0.050, 0.040, 0, 0.215, -0.022, 0.012), KNOB], [cylY(0.024, 0.012, 0.04, 0, 0.075, -0.004, 12), RUBBER]]);
  tip('transfer_lever', at.transfer_lever.at, [[bar([0, 0.02, 0], [0, 0.15, -0.015], 0.007, 8), CHROME], [new THREE.SphereGeometry(0.022, 14, 10).translate(0, 0.165, -0.017), 0x8f2a18], [cylY(0.024, 0.012, 0.04, 0, 0.070, -0.004, 12), RUBBER]]);
  tip('hand_lever', at.hand_lever.at, [[bar([0, 0.01, 0], [0, 0.075, 0.24], 0.010, 8, 0.014), IRON], [bar([0, 0.055, 0.17], [0, 0.082, 0.27], 0.017, 10), KNOB]]);
  const hung = ({ at }) => [at[0], at[1], at[2] + df];
  tip('brake_pedal', hung(PEDALS.brake), [[bent([[0, 0, 0], [0, -0.12, -0.015], [0, -0.225, -0.045]], 0.008, 8, 6), IRON], [soft(0.095, 0.055, 0.016, 0, -0.232, -0.055, 0.005, 0.35), RUBBER]]);
  tip('throttle_pedal', hung(PEDALS.throttle), [[bent([[0, 0, 0], [0, -0.12, -0.010], [0, -0.215, -0.035]], 0.007, 8, 6), IRON], [soft(0.050, 0.115, 0.014, 0, -0.220, -0.045, 0.005, 0.35), RUBBER]]);
  return out;
}
