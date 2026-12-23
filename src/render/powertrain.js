// The engine, gearbox, transfer case, exhaust and cooling, drawn as they would be built: a 4.0 litre V8 over the front
// axle, an automatic gearbox, a transfer case that drops to the two prop shafts, and two front pipes that join under the
// floor. All of it stands still on the chassis, but for the fan and the crank pulley (see movers.js).
//
// The engine and gearbox keep their size on every wheelbase: the engine goes with the front axle, the transfer case
// with the two shafts, and the tail housing between them takes up the difference.
// Nothing here is known to the physics: it is for show, and rocks do not touch it.

import * as THREE from '../../vendor/three.module.js';
import { stretch } from '../physics/build.js';
import { FRAME, IRON, STEEL, RUBBER, ALLOY, box, cylX, cylZ, cylY, plateXY, plateYZ, bar, bent, soft, around, inward } from './shapes.js';

/** What the body and everything in it are drawn for: axles at these z. */
export const DRAWN = { front: 1.32, rear: -1.43 };
export const bodyStretch = (cfg) => stretch(DRAWN.front, DRAWN.rear, cfg.axles[0].z, cfg.axles[1].z);
/** The shaft line below the transfer case, and where the joints of the front and rear prop shafts sit on it. */
export const OUTPUT = { x: 0.03, y: -0.36 };
export const outputs = (cfg) => { const zOf = bodyStretch(cfg); return [zOf(0.30), zOf(-0.55)]; };

const BLOCK = 0x4b4a47, CAST = 0x7c7e7b, COVER = 0x2a2b2c, RUST = 0x6a4a39, HOT = 0x857059, PIPE = 0x77716a, HOSE = 0x161616, BRASS = 0xa8884a;
const TILT = 3 * Math.PI / 180;   // the engine leans back this much, as engines do, to meet the gearbox lower down
const REAR = 0.80;                // the back face of the engine block, for the stock front axle
const FAN = [0, 0.13, 0.745];     // from the crank at the back face

/** The two places the drive line is measured from: the engine's own origin, and the middle of the transfer case. */
function layout(cfg) {
  const df = cfg.axles[0].z - DRAWN.front, [zf, zr] = outputs(cfg), t0 = (zf + zr) / 2;
  return { df, zf, zr, t0, cross: t0 - 0.175, crankY: (z) => (z - REAR - df) * Math.tan(TILT) };
}
/** Stand parts drawn about the crank, at the back face of the block, in the truck. */
const place = (parts, df) => parts.map(([g, c]) => [g.rotateX(-TILT).translate(0, 0, REAR + df), c]);
const bolts = (pts, r, len, z, seg = 6) => pts.map(([x, y]) => [cylZ(r, r, len, x, y, z, seg), STEEL]);
const ring = (n, r, off = 0) => Array.from({ length: n }, (_, i) => { const a = (i + off) / n * Math.PI * 2; return [r * Math.cos(a), r * Math.sin(a)]; });

const PULLEYS = { crank: [0, 0, 0.075], pump: [0, 0.13, 0.055], alternator: [0.20, 0.17, 0.032], steering: [-0.20, 0.12, 0.046] };

/** The engine about its crank: block, heads, covers, intake, sump and what the belt drives. */
function engine() {
  const p = [], L = 0.54, mid = L / 2;
  p.push([plateXY([[-0.115, -0.075], [0.115, -0.075], [0.140, 0.0], [0.205, 0.115], [0.115, 0.205], [0, 0.10], [-0.115, 0.205], [-0.205, 0.115], [-0.140, 0.0]], L, mid), BLOCK]);
  for (let i = 0; i < 5; i++) for (const s of [1, -1]) p.push([bar([s * 0.121, -0.06, 0.05 + i * 0.11], [s * 0.198, 0.095, 0.05 + i * 0.11], 0.008, 5), BLOCK]);   // webs
  for (const s of [1, -1]) {
    // A bank is drawn upright and then leaned over by 45 degrees.
    const bank = [], z0 = mid + s * 0.008, lean = ([g, c]) => p.push([g.rotateZ(-s * Math.PI / 4), c]);
    bank.push([box(0.150, 0.070, 0.50, 0, 0.255, z0), CAST], [box(0.156, 0.008, 0.505, 0, 0.222, z0), 0x2b2b2b]);
    bank.push([soft(0.118, 0.066, 0.485, 0, 0.314, z0, 0.018), COVER]);
    for (let i = 0; i < 4; i++) bank.push([box(0.006, 0.006, 0.40, -0.036 + i * 0.024, 0.348, z0), ALLOY]);
    for (const [x, z] of [[0.05, -0.19], [-0.05, -0.19], [0.05, 0], [-0.05, 0], [0.05, 0.19], [-0.05, 0.19]]) bank.push([cylY(0.006, 0.006, 0.014, x, 0.343, z0 + z, 6), STEEL]);
    if (s < 0) bank.push([cylY(0.022, 0.022, 0.022, 0.0, 0.352, z0 + 0.17, 12), 0x101010]);   // oil filler
    for (let i = 0; i < 4; i++) bank.push([bar([s * 0.075, 0.262, z0 - 0.19 + i * 0.125], [s * 0.094, 0.262, z0 - 0.19 + i * 0.125], 0.008, 6), 0xd8d5cc]);   // plugs
    bank.forEach(lean);
    // Exhaust manifold: four ports into one log.
    for (let i = 0; i < 4; i++) { const z = z0 - 0.17 + i * 0.125; p.push([bar([s * 0.232, 0.120, z], [s * 0.284, 0.095, z - 0.01], 0.021, 8), RUST], [bar([s * 0.232, 0.126, z], [s * 0.242, 0.118, z], 0.032, 8), RUST]); }
    p.push([bar([s * 0.285, 0.095, 0.045], [s * 0.285, 0.095, 0.475], 0.026, 10), RUST], [new THREE.SphereGeometry(0.026, 10, 6).translate(s * 0.285, 0.095, 0.475), RUST]);
  }
  // Ignition: a distributor at the back and a lead to every plug.
  p.push([cylY(0.030, 0.036, 0.06, 0, 0.235, 0.045, 12), 0x1b1b1b], [cylY(0.022, 0.022, 0.12, 0, 0.16, 0.045, 10), CAST]);
  for (const s of [1, -1]) for (let i = 0; i < 4; i++) { const z = mid + s * 0.008 - 0.19 + i * 0.125; p.push([bent([[s * 0.018, 0.27, 0.045 + (i - 1.5) * 0.01], [s * 0.10, 0.305, 0.035 + i * 0.012], [s * 0.255, 0.290, z * 0.55 + 0.03], [s * 0.292, 0.185, z], [s * 0.250, 0.118, z]], 0.0045, 14, 4), 0x8c1f16]); }
  // Intake: a manifold down in the V, the plenum above it, a runner to every port.
  p.push([box(0.20, 0.08, 0.44, 0, 0.19, mid + 0.03), CAST], [soft(0.150, 0.056, 0.32, 0, 0.272, mid + 0.04, 0.016), ALLOY]);
  for (const s of [1, -1]) for (let i = 0; i < 4; i++) { const z = mid + 0.04 - 0.125 + i * 0.083; p.push([bent([[s * 0.06, 0.275, z], [s * 0.105, 0.272, z], [s * 0.130, 0.235, z], [s * 0.128, 0.198, z]], 0.018, 8, 7), ALLOY]); }
  p.push([cylZ(0.036, 0.036, 0.05, 0, 0.268, 0.49, 14), ALLOY], [box(0.05, 0.03, 0.03, 0.045, 0.268, 0.485), 0x1b1b1b]);
  // Sump: shallow where the axle and its upper link rise to it, with the deep part beside the link.
  p.push([box(0.25, 0.012, L, 0, -0.080, mid), CAST], [box(0.215, 0.050, 0.42, 0, -0.106, 0.21), COVER], [box(0.20, 0.022, 0.12, 0, -0.094, 0.475), COVER], [soft(0.165, 0.160, 0.215, -0.190, -0.172, 0.295, 0.014), COVER], [cylX(0.011, 0.014, -0.276, -0.225, 0.295, 6), BRASS]);
  for (let i = 0; i < 7; i++) for (const s of [1, -1]) p.push([cylY(0.006, 0.006, 0.012, s * 0.117, -0.090, 0.03 + i * 0.08, 6), STEEL]);
  p.push([bar([0.125, -0.03, 0.42], [0.225, -0.085, 0.42], 0.042, 14), 0x9b2d1c]);   // oil filter
  p.push([cylZ(0.042, 0.042, 0.17, -0.185, -0.035, 0.115, 14), 0x26272a], [cylZ(0.022, 0.022, 0.12, -0.165, 0.022, 0.10, 10), 0x26272a], [box(0.06, 0.07, 0.03, -0.165, -0.035, 0.022), CAST]);   // starter motor
  // Front: timing cover, water pump, alternator and steering pump, and the belt round them.
  p.push([plateXY([[-0.115, -0.075], [0.115, -0.075], [0.125, 0.03], [0.075, 0.19], [-0.075, 0.19], [-0.125, 0.03]], 0.07, L + 0.035), CAST], ...bolts([[-0.10, -0.055], [0.10, -0.055], [0.108, 0.04], [-0.108, 0.04], [0.068, 0.17], [-0.068, 0.17]], 0.007, 0.012, L + 0.074));
  p.push([cylZ(0.03, 0.045, 0.075, 0, 0.13, 0.645, 14), CAST], [cylZ(0.05, 0.06, 0.03, 0, 0, 0.62, 16), IRON]);
  p.push([cylZ(0.060, 0.060, 0.095, 0.20, 0.17, 0.580, 18), ALLOY], [cylZ(0.048, 0.055, 0.02, 0.20, 0.17, 0.635, 16), ALLOY], [bar([0.10, 0.12, 0.57], [0.18, 0.15, 0.57], 0.016, 8), CAST], [cylZ(0.032, 0.032, 0.024, 0.20, 0.17, 0.663, 14), STEEL]);
  p.push([cylZ(0.044, 0.044, 0.075, -0.20, 0.12, 0.600, 16), IRON], [bar([-0.10, 0.07, 0.57], [-0.18, 0.11, 0.57], 0.016, 8), CAST], [cylZ(0.046, 0.046, 0.024, -0.20, 0.12, 0.663, 16), STEEL], [cylY(0.034, 0.034, 0.055, -0.215, 0.185, 0.592, 12), 0x202020], [cylY(0.02, 0.02, 0.014, -0.215, 0.219, 0.592, 10), 0xb99c1e]);
  const wrap = around(Object.values(PULLEYS), 0.004), belt = new THREE.Shape(wrap.map(([x, y]) => new THREE.Vector2(x, y)));
  belt.holes.push(new THREE.Path(around(Object.values(PULLEYS), 0.0005).map(([x, y]) => new THREE.Vector2(x, y))));
  p.push([new THREE.ExtrudeGeometry(belt, { depth: 0.022, bevelEnabled: false }).translate(0, 0, 0.652), 0x101010]);
  return p;
}

/** The automatic gearbox behind the engine: converter housing, ribbed case and oil pan. Ends 0.50 behind the block. */
function gearbox() {
  const p = [[cylZ(0.172, 0.172, 0.018, 0, 0, -0.009, 28), CAST], [cylZ(0.165, 0.138, 0.145, 0, 0, -0.090, 28), CAST], ...bolts(ring(10, 0.160, 0.5), 0.0085, 0.016, -0.024)];
  for (const [x, y] of ring(12, 1)) p.push([bar([0.166 * x, 0.166 * y, -0.022], [0.140 * x, 0.140 * y, -0.160], 0.007, 5), CAST]);
  p.push([cylZ(0.142, 0.142, 0.016, 0, 0, -0.166, 24), CAST], [cylZ(0.124, 0.112, 0.32, 0, 0, -0.335, 24), CAST]);
  for (let i = 0; i < 5; i++) p.push([cylZ(0.129 - i * 0.0022, 0.129 - i * 0.0022, 0.009, 0, 0, -0.205 - i * 0.063, 24), CAST]);
  for (const [x, y] of ring(9, 1, 0.25).filter((q) => q[1] > -0.6)) p.push([bar([0.126 * x, 0.126 * y, -0.18], [0.114 * x, 0.114 * y, -0.49], 0.006, 5), CAST]);
  p.push([box(0.250, 0.040, 0.290, 0, -0.122, -0.335), CAST], [box(0.268, 0.010, 0.305, 0, -0.146, -0.335), CAST], [soft(0.236, 0.034, 0.275, 0, -0.160, -0.335, 0.010), COVER]);
  for (const x of [-0.125, 0.125]) for (let i = 0; i < 5; i++) p.push([cylY(0.006, 0.006, 0.012, x, -0.153, -0.205 - i * 0.065, 6), STEEL]);
  for (const z of [-0.189, -0.481]) for (const x of [-0.06, 0.06]) p.push([cylY(0.006, 0.006, 0.012, x, -0.153, z, 6), STEEL]);
  p.push([box(0.022, 0.05, 0.07, 0.130, 0.0, -0.30), CAST], [cylX(0.012, 0.03, 0.148, 0.0, -0.30, 8), STEEL], [bar([0.156, 0, -0.30], [0.156, 0.06, -0.31], 0.006, 6), STEEL]);   // selector arm
  p.push([cylZ(0.120, 0.120, 0.018, 0, 0, -0.491, 22), CAST], ...bolts(ring(8, 0.110, 0.5), 0.007, 0.012, -0.480));
  return p;
}

/** Tail housing, transfer case with its two outputs, and the crossmember they stand on. */
function transferCase(cfg) {
  const { df, zf, zr, t0, cross, crankY } = layout(cfg), z1 = REAR + df - 0.495, face = t0 + 0.085, yi = crankY(t0), { x, y } = OUTPUT, p = [];
  const shafts = [[0, yi, 0.080], [0.045, (yi + y) / 2 + 0.01, 0.082], [x, y, 0.050]];
  p.push([bar([0, crankY(z1), z1], [0, crankY(face), face], 0.074, 20, 0.106), CAST], [cylZ(0.092, 0.092, 0.018, 0, crankY(face), face + 0.012, 20), CAST], ...bolts(ring(8, 0.083).map(([a, b]) => [a, b + crankY(face)]), 0.007, 0.012, face + 0.026));
  for (const [a, b] of ring(6, 1, 0.5)) p.push([bar([0.103 * a, crankY(z1) + 0.103 * b, z1 - 0.01], [0.076 * a, crankY(face) + 0.076 * b, face + 0.01], 0.006, 5), CAST]);
  // The case: two halves bolted together round three shafts, one below the other.
  p.push([plateXY(around(shafts), 0.170, t0), CAST], [plateXY(around(shafts, 0.012, 14), 0.016, t0 + 0.012), CAST]);
  const rim = around(shafts, 0.004, 8); p.push(...bolts(rim.filter((_, i) => i % 2 === 0), 0.0065, 0.036, t0 + 0.012));
  for (const s of [1, -1]) {
    for (const [a, b, r] of shafts.slice(0, 2)) p.push([cylZ(r * 0.72, r * 0.72, 0.014, a, b, t0 + s * 0.091, 18), CAST], [cylZ(r * 0.42, r * 0.42, 0.012, a, b, t0 + s * 0.100, 12), IRON]);
    for (const k of [-0.055, 0.045]) p.push([box(0.012, Math.abs(yi - y) * 0.75, 0.010, k, (yi + y) / 2, t0 + s * 0.089), CAST]);
  }
  p.push([plateYZ([[t0 - 0.05, -0.27], [t0 + 0.05, -0.27], [t0 + 0.05, -0.14], [t0 - 0.05, -0.14]], 0.014, 0.128), COVER]);   // the power take-off cover
  p.push([cylX(0.010, 0.014, -0.040, -0.33, t0 + 0.03, 6), BRASS]);
  // Outputs: a nose to the front, the parking brake drum's hub to the rear, a flange on each.
  p.push([bar([x, y, face - 0.01], [x, y, zf - 0.056], 0.040, 16, 0.054), CAST], [cylZ(0.052, 0.052, 0.022, x, y, zf - 0.045, 18), STEEL], ...bolts(ring(4, 0.040, 0.5).map(([a, b]) => [a + x, b + y]), 0.007, 0.034, zf - 0.050));
  p.push([bar([x, y, t0 - 0.075], [x, y, zr + 0.056], 0.040, 16, 0.054), CAST], [cylZ(0.052, 0.052, 0.022, x, y, zr + 0.045, 18), STEEL], ...bolts(ring(4, 0.040, 0.5).map(([a, b]) => [a + x, b + y]), 0.007, 0.034, zr + 0.050));
  p.push([cylZ(0.059, 0.059, 0.045, x, y, (t0 - 0.085 + zr + 0.056) / 2 - 0.03, 20), IRON]);
  // The crossmember, above the rear output, and the rubber the case sits on.
  p.push([cylX(0.022, 0.640, 0, -0.285, cross, 14), FRAME]);
  for (const s of [1, -1]) p.push([box(0.010, 0.085, 0.085, s * 0.322, -0.318, cross), FRAME], [cylX(0.008, 0.022, s * 0.314, -0.345, cross + 0.028, 6), STEEL], [cylX(0.008, 0.022, s * 0.314, -0.345, cross - 0.028, 6), STEEL]);
  p.push([box(0.10, 0.012, 0.09, -0.045, -0.260, cross), FRAME], [cylY(0.034, 0.034, 0.026, -0.045, -0.241, cross, 14), RUBBER], [box(0.085, 0.012, 0.115, -0.045, -0.222, cross + 0.03), CAST], [box(0.085, 0.07, 0.014, -0.045, -0.193, t0 - 0.090), CAST]);
  return p;
}

/** Engine mounts, radiator, battery, air filter, brake servo and the hoses between them. */
function engineBay(df) {
  const p = [], z = (v) => v + df;
  for (const s of [1, -1]) p.push([box(0.062, 0.012, 0.10, s * 0.336, -0.110, z(1.08)), FRAME], [cylY(0.029, 0.029, 0.040, s * 0.336, -0.086, z(1.08), 14), RUBBER], [box(0.060, 0.010, 0.070, s * 0.336, -0.063, z(1.08)), FRAME], [bar([s * 0.336, -0.055, z(1.08)], [s * 0.125, 0.0, z(1.08)], 0.020, 8, 0.030), FRAME]);
  // Radiator behind the grille, its shroud round the fan.
  p.push([box(0.50, 0.38, 0.035, 0, 0.072, z(1.800)), 0x24262a], [box(0.045, 0.40, 0.055, 0.272, 0.072, z(1.800)), COVER], [box(0.045, 0.40, 0.055, -0.272, 0.072, z(1.800)), COVER], [box(0.59, 0.016, 0.060, 0, 0.280, z(1.800)), FRAME], [box(0.59, 0.016, 0.060, 0, -0.136, z(1.800)), FRAME]);
  for (let i = 0; i < 12; i++) p.push([box(0.50, 0.003, 0.041, 0, -0.098 + i * 0.031, z(1.800)), 0x5d6063]);
  for (const s of [1, -1]) p.push([bar([s * 0.24, -0.138, z(1.80)], [s * 0.24, -0.212, z(1.935)], 0.012, 8), FRAME], [bar([s * 0.285, 0.20, z(1.80)], [s * 0.60, 0.185, z(2.065)], 0.009, 6), FRAME]);
  p.push([cylY(0.024, 0.024, 0.016, 0.20, 0.294, z(1.800), 12), STEEL]);
  const cone = () => { const g = new THREE.CylinderGeometry(0.205, 0.178, 0.215, 28, 1, true).rotateX(Math.PI / 2), q = g.attributes.position; for (let i = 0; i < q.count; i++) q.setY(i, q.getY(i) + 0.128 - q.getZ(i) * 0.33); return g.translate(0, 0, z(1.670)); };
  p.push([cone(), COVER], [inward(cone()), COVER]);
  p.push([bent([[0.05, 0.215, z(1.395)], [0.08, 0.265, z(1.47)], [0.20, 0.275, z(1.62)], [0.262, 0.215, z(1.785)]], 0.020, 16, 8), HOSE], [bent([[-0.09, 0.05, z(1.40)], [-0.17, -0.02, z(1.47)], [-0.235, -0.09, z(1.62)], [-0.262, -0.105, z(1.785)]], 0.020, 16, 8), HOSE]);
  // Steering pump to steering box.
  for (const k of [0, 0.022]) p.push([bent([[-0.20, 0.085, z(1.415 + k)], [-0.16, -0.03, z(1.47 + k)], [0.02, -0.125, z(1.56 + k)], [0.30, -0.115, z(1.66 + k)], [0.40, -0.120, z(1.715 + k)], [0.425, -0.150, z(1.725 + k)]], 0.007, 24, 5), HOSE]);
  // Battery on the left, air filter on the right, both on a tray over the wheel arch.
  p.push([box(0.24, 0.036, 0.21, 0.635, 0.127, z(1.47)), FRAME], [soft(0.205, 0.150, 0.170, 0.635, 0.215, z(1.47), 0.008), 0x17181a], [box(0.200, 0.014, 0.165, 0.635, 0.292, z(1.47)), 0x2c3034], [cylY(0.010, 0.010, 0.024, 0.695, 0.306, z(1.52), 8), BRASS], [cylY(0.010, 0.010, 0.024, 0.575, 0.306, z(1.52), 8), BRASS], [box(0.022, 0.012, 0.185, 0.635, 0.302, z(1.47)), FRAME]);
  p.push([bent([[0.575, 0.312, z(1.52)], [0.50, 0.315, z(1.50)], [0.36, 0.275, z(1.44)], [0.235, 0.215, z(1.385)]], 0.007, 14, 5), 0x9d1c14], [bent([[0.695, 0.312, z(1.52)], [0.735, 0.27, z(1.60)], [0.74, 0.16, z(1.66)], [0.765, 0.10, z(1.68)]], 0.007, 12, 5), 0x111111]);
  p.push([box(0.22, 0.030, 0.24, -0.625, 0.124, z(1.27)), FRAME], [soft(0.245, 0.095, 0.30, -0.625, 0.180, z(1.27), 0.012), 0x1d1e20], [soft(0.255, 0.075, 0.31, -0.625, 0.262, z(1.27), 0.014), 0x26282b]);
  for (const x of [-0.50, -0.75]) for (const dz of [-0.09, 0.09]) p.push([box(0.010, 0.045, 0.018, x, 0.223, z(1.27 + dz)), STEEL]);
  p.push([bent([[0, 0.283, z(1.33)], [-0.03, 0.283, z(1.385)], [-0.13, 0.272, z(1.435)], [-0.33, 0.255, z(1.425)], [-0.45, 0.250, z(1.35)], [-0.52, 0.250, z(1.32)]], 0.034, 26, 12), HOSE]);
  for (let i = 0; i < 5; i++) p.push([cylX(0.038, 0.007, -0.17 - i * 0.035, 0.268 - i * 0.0035, z(1.437), 12), HOSE]);
  p.push([bent([[-0.845, 0.32, z(0.78)], [-0.80, 0.285, z(0.86)], [-0.715, 0.25, z(0.98)], [-0.66, 0.235, z(1.13)]], 0.040, 16, 10), HOSE]);   // from the snorkel
  // Brake servo and master cylinder on the firewall, before the driver's feet.
  p.push([cylZ(0.095, 0.095, 0.045, 0.625, 0.185, z(0.862), 22), 0x202123], [cylZ(0.082, 0.095, 0.022, 0.625, 0.185, z(0.895), 22), 0x202123], [cylZ(0.022, 0.024, 0.12, 0.625, 0.185, z(0.960), 12), ALLOY], [soft(0.055, 0.045, 0.10, 0.625, 0.232, z(0.965), 0.008), 0xd9d4bf], [cylY(0.02, 0.02, 0.014, 0.625, 0.260, z(0.965), 10), 0x141414], [cylZ(0.05, 0.05, 0.05, 0.625, 0.185, z(0.815), 14), FRAME]);
  p.push([bent([[0.625, 0.165, z(1.00)], [0.60, 0.10, z(1.02)], [0.46, 0.055, z(1.00)], [0.365, 0.015, z(0.98)], [0.345, -0.07, z(0.98)], [0.345, -0.112, z(1.00)]], 0.0045, 16, 4), BRASS]);
  return p;
}

/** The exhaust: a front pipe with a catalytic converter from each bank, one silencer, over the rear axle and out at the right. */
function exhaust(cfg) {
  const { df, cross } = layout(cfg), rz = cfg.axles[1].z, p = [], z = (v) => v + df, y0 = 0.095;
  const flange = (at, along, c = PIPE) => p.push([bar(at.map((v, i) => v - along[i] * 0.008), at.map((v, i) => v + along[i] * 0.008), 0.043, 12), c]);
  for (const s of [1, -1]) {
    p.push([bent([[s * 0.285, y0, z(0.855)], [s * 0.285, y0 - 0.02, z(0.825)], [s * 0.280, 0.0, z(0.795)], [s * 0.268, -0.075, z(0.755)]], 0.026, 14, 10), HOT]);
    flange([s * 0.284, 0.045, z(0.807)], [0, 0.94, 0.33], RUST);
    p.push([bar([s * 0.268, -0.075, z(0.755)], [s * 0.263, -0.100, z(0.735)], 0.050, 14, 0.026), HOT], [bar([s * 0.263, -0.100, z(0.735)], [s * 0.249, -0.185, z(0.625)], 0.050, 16), HOT], [bar([s * 0.249, -0.185, z(0.625)], [s * 0.246, -0.203, z(0.600)], 0.026, 14, 0.050), HOT]);
    p.push([box(0.012, 0.055, 0.09, s * 0.312, -0.155, z(0.68)), 0x9c9a95]);   // heat shield to the frame
  }
  const back = Math.min(0.12, 0.28 + df), front = z(0.365), end = cross + 0.055;
  p.push([bent([[0.246, -0.203, z(0.600)], [0.243, -0.232, z(0.530)], [0.240, -0.240, z(0.450)], [0.205, -0.256, front + 0.015], [0.10, -0.262, front], [-0.08, -0.264, front - 0.005], [-0.185, -0.290, front - 0.06], [-0.214, -0.335, back + 0.035], [-0.215, -0.345, back]], 0.026, 44, 10), PIPE]);
  p.push([bent([[-0.246, -0.203, z(0.600)], [-0.243, -0.232, z(0.530)], [-0.240, -0.240, z(0.450)], [-0.236, -0.268, front], [-0.224, -0.318, front - 0.10], [-0.215, -0.345, back]], 0.026, 28, 10), PIPE]);
  flange([-0.242, -0.236, z(0.500)], [0, 0.10, 0.99]); flange([0.242, -0.236, z(0.500)], [0, 0.10, 0.99]);
  // Silencer: an oval can with a seam at each end.
  const can = (w, h, len, at) => cylZ(1, 1, len, 0, 0, 0, 26).scale(w, h, 1).translate(-0.215, -0.345, at), m = (back + end) / 2, len = back - end - 0.03;
  p.push([can(0.084, 0.055, len, m), PIPE], [can(0.087, 0.058, 0.012, m + len / 2 - 0.01), PIPE], [can(0.087, 0.058, 0.012, m - len / 2 + 0.01), PIPE], [can(0.040, 0.040, 0.024, back - 0.012), PIPE], [can(0.040, 0.040, 0.024, end + 0.012), PIPE]);
  for (const k of [0.3, -0.3]) p.push([box(0.045, 0.010, 0.022, -0.305, -0.330, m + len * k), RUBBER], [box(0.006, 0.05, 0.03, -0.323, -0.335, m + len * k), FRAME]);
  p.push([bent([[-0.215, -0.345, end + 0.01], [-0.228, -0.362, cross], [-0.240, -0.365, rz + 0.875], [-0.245, -0.335, rz + 0.70], [-0.245, -0.235, rz + 0.45], [-0.245, -0.208, rz + 0.34], [-0.245, -0.222, rz], [-0.245, -0.252, rz - 0.20], [-0.250, -0.312, rz - 0.42], [-0.320, -0.344, rz - 0.55], [-0.450, -0.345, rz - 0.68], [-0.530, -0.352, rz - 0.77]], 0.025, 80, 10), PIPE]);
  p.push([bar([-0.497, -0.349, rz - 0.732], [-0.545, -0.355, rz - 0.785], 0.030, 14), STEEL], [bar([-0.5435, -0.3548, rz - 0.7835], [-0.5455, -0.3551, rz - 0.7856], 0.026, 14), 0x0c0b0a]);
  // Rubber hangers from the frame: before the axle, behind it, and at the tail.
  for (const [a, b] of [[[-0.245, -0.222, rz + 0.42], [-0.330, -0.180, rz + 0.42]], [[-0.250, -0.300, rz - 0.38], [-0.330, -0.215, rz - 0.38]], [[-0.385, -0.345, rz - 0.62], [-0.372, -0.292, rz - 0.62]]]) p.push([bar(a, b, 0.006, 6), STEEL], [bar(a.map((v, i) => v + (b[i] - v) * 0.45), a.map((v, i) => v + (b[i] - v) * 0.8), 0.014, 8), RUBBER], [cylZ(0.029, 0.029, 0.014, a[0], a[1], a[2], 12), STEEL]);
  return p;
}

/** Everything above, as named groups of parts in chassis coordinates. */
export function powertrainGroups(cfg) {
  const { df } = layout(cfg);
  return { engine: place(engine(), df), gearbox: place(gearbox(), df), transfer: transferCase(cfg), bay: engineBay(df), exhaust: exhaust(cfg) };
}

/** What turns with the engine: { name, parts, at, axis }, the parts drawn about `at` with the axis along +Y. */
export function powertrainMovers(cfg) {
  const { df } = layout(cfg), axis = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(1, 0, 0), -TILT), spot = ([x, y, z]) => new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(1, 0, 0), -TILT).add(new THREE.Vector3(0, 0, REAR + df)).toArray();
  const fan = [[cylY(0.055, 0.055, 0.024, 0, -0.082, 0, 18), STEEL], [cylY(0.022, 0.022, 0.07, 0, -0.045, 0, 10), IRON], [cylY(0.045, 0.045, 0.03, 0, 0, 0, 16), ALLOY]];
  for (let i = 0; i < 7; i++) fan.push([new THREE.BoxGeometry(0.115, 0.004, 0.056).rotateX(0.55).translate(0.100, 0, 0).rotateY(i / 7 * Math.PI * 2), 0xd7cfae]);
  const crank = [[cylY(0.075, 0.075, 0.026, 0, 0, 0, 24), IRON], [cylY(0.052, 0.052, 0.030, 0, 0.002, 0, 20), STEEL], [cylY(0.016, 0.016, 0.040, 0, 0.004, 0, 6), IRON]];
  for (const [x, z] of ring(4, 0.036)) crank.push([cylY(0.006, 0.006, 0.036, x, 0.004, z, 6), IRON]);
  return [{ name: 'fan', parts: fan, at: spot(FAN), axis: axis.toArray() }, { name: 'crank_pulley', parts: crank, at: spot([0, 0, 0.663]), axis: axis.toArray() }];
}
