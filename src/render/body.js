// The body: a shell of panels with an engine bay that is open from below, a floor with a tunnel for the gearbox, a cab
// with see-through windows, and a bonnet that opens. It is drawn for the stock truck and then fitted to the vehicle:
// its middle is stretched or shortened to the wheelbase (the same rule that moves the body's contact points, see
// stretch in physics/build.js).

import * as THREE from '../../vendor/three.module.js';
import { merged } from './world.js';
import { box, cylZ, plateYZ, inward, IRON as CASTING, UNDERSEAL } from './shapes.js';
import { frameParts, fitOf } from './suspension.js';
import { DRAWN } from './powertrain.js';

const BLACK = 0x191918, IRON = 0x2b2b2d, LINING = 0x3d392f, WALL = 0x8d8570;
export const GLASS = 0x18242a;
/** The hinge of the bonnet, at the foot of the windscreen. */
export const HINGE = [0, 0.352, 0.845];
const RAKE = 0.4697, BACK_RAKE = 0.0893;   // how far the windscreen and the rear window lean

/** The floor's tunnel over the gearbox: [z, height of its shoulders, half its width on top, height of its top]. */
const TUNNEL = [[0.785, 0.02, 0.23, 0.205], [0.62, -0.09, 0.20, 0.175], [0.35, -0.21, 0.17, 0.135], [0.02, -0.24, 0.15, 0.105], [-0.27, -0.24, 0.15, 0.085], [-0.42, -0.24, 0.14, -0.13], [-0.795, -0.24, 0.14, -0.13]];
const WIDE = 0.32, FLOOR = -0.285;
export const tunnelTop = (z) => { let i = 0; while (i < TUNNEL.length - 2 && z < TUNNEL[i + 1][0]) i++; const a = TUNNEL[i], b = TUNNEL[i + 1], k = Math.min(1, Math.max(0, (a[0] - z) / (a[0] - b[0]))); return a[3] + (b[3] - a[3]) * k; };

function tunnel() {
  const pos = [], ring = ([z, ys, w, yt]) => [[WIDE, FLOOR, z], [WIDE, ys, z], [w, yt, z], [-w, yt, z], [-WIDE, ys, z], [-WIDE, FLOOR, z]];
  for (let i = 0; i < TUNNEL.length - 1; i++) { const a = ring(TUNNEL[i]), b = ring(TUNNEL[i + 1]); for (let k = 0; k < 5; k++) pos.push(...a[k], ...a[k + 1], ...b[k], ...a[k + 1], ...b[k + 1], ...b[k]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
}

export function bodyParts(cfg, zOf) {
  const fz = DRAWN.front, rz = DRAWN.rear, ay = cfg.axles[0].y + fitOf(cfg).lift, PAINT = cfg.paint, CREAM = cfg.roof;
  const A = 0.3063, AR = 0.63, half = AR * Math.cos(A);
  // The sides, sill to shoulder, with the wheel arches cut out.
  const tub = new THREE.Shape();
  tub.moveTo(-2.10, -0.30);
  for (const az of [rz, fz]) { tub.lineTo(az - half, -0.30); tub.absarc(az, ay, AR, Math.PI - A, A, true); }
  tub.lineTo(2.02, -0.30); tub.lineTo(2.08, -0.12); tub.lineTo(2.08, 0.20); tub.lineTo(1.98, 0.30); tub.lineTo(0.80, 0.34); tub.lineTo(-2.10, 0.34); tub.lineTo(-2.12, -0.10);
  const flank = (x) => new THREE.ExtrudeGeometry(tub, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 14 }).rotateY(-Math.PI / 2).translate(x, 0, 0);
  // The cab above them: walls with window openings, windscreen and rear frames, roof.
  const panes = [[[-0.42, 0.42], [0.68, 0.42], [0.47, 0.92], [-0.42, 0.92]], [[-1.22, 0.42], [-0.50, 0.42], [-0.50, 0.92], [-1.22, 0.92]], [[-1.94, 0.44], [-1.30, 0.44], [-1.30, 0.90], [-1.92, 0.90]]];
  const wall = new THREE.Shape([[-2.06, 0.33], [0.80, 0.33], [0.46, 1.0], [-2.0, 1.0]].map((p) => new THREE.Vector2(...p)));
  for (const pts of panes) wall.holes.push(new THREE.Path(pts.map((p) => new THREE.Vector2(...p))));
  const cabSide = (x) => new THREE.ExtrudeGeometry(wall, { depth: 0.04, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x, 0, 0);
  const rect = (w, y0, y1) => [[-w, y0], [w, y0], [w, y1], [-w, y1]].map((p) => new THREE.Vector2(...p));
  const frame = (tall, w, mid, h, depth, at, lean, z) => { const s = new THREE.Shape(rect(0.775, 0, tall)); s.holes.push(new THREE.Path(rect(w, mid - h, mid + h))); return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, at).rotateX(lean).translate(0, 0.33, z); };

  const paint = [
    [flank(0.86), PAINT], [flank(-0.80), PAINT], [cabSide(0.78), PAINT], [cabSide(-0.74), PAINT],
    [frame(0.7513, 0.69, 0.395, 0.28, 0.03, -0.03, -RAKE, 0.80), PAINT], [frame(0.6727, 0.60, 0.3715, 0.21, 0.03, 0, BACK_RAKE, -2.06), PAINT],
    [box(1.55, 0.024, 2.46, 0, 0.986, -0.77), PAINT], [box(1.56, 0.64, 0.06, 0, 0.02, -2.105), PAINT], [box(1.56, 0.045, 0.062, 0, 0.345, 0.811), PAINT],
    [box(0.24, 0.33, 0.05, 0.66, 0.045, 2.083), PAINT], [box(0.24, 0.33, 0.05, -0.66, 0.045, 2.083), PAINT], [new THREE.BoxGeometry(1.56, 0.20, 0.05).rotateX(0.32).translate(0, -0.215, 2.053), PAINT],
    [box(1.52, 0.05, 2.42, 0, 1.02, -0.77), CREAM],
  ];
  // The bonnet, about its hinge once it is fitted.
  const bonnet = [[plateYZ([[0.848, 0.349], [1.975, 0.312], [2.070, 0.215], [2.100, 0.225], [1.988, 0.331], [0.848, 0.369]], 1.532, 0), PAINT], [plateYZ([[0.98, 0.355], [1.05, 0.381], [1.70, 0.360], [1.78, 0.330]], 0.80, 0), PAINT],
    ...[0.60, -0.60].map((x) => [plateYZ([[0.95, 0.334], [1.85, 0.305], [1.85, 0.320], [0.95, 0.350]], 0.05, x), PAINT])];
  const trim = [
    [box(1.82, 0.17, 0.16, 0, -0.215, 2.20), BLACK], [box(0.5, 0.13, 0.15, 0, -0.07, 2.21), IRON], [box(1.82, 0.17, 0.14, 0, -0.20, -2.20), BLACK],
    [cylZ(0.125, 0.125, 0.05, 0.63, 0.08, 2.12, 18), BLACK], [cylZ(0.125, 0.125, 0.05, -0.63, 0.08, 2.12, 18), BLACK], [box(0.10, 0.06, 1.55, 0.92, -0.30, -0.05), BLACK], [box(0.10, 0.06, 1.55, -0.92, -0.30, -0.05), BLACK],
    [box(0.06, 0.16, 0.10, 0.93, 0.50, 0.62), BLACK], [box(0.06, 0.16, 0.10, -0.93, 0.50, 0.62), BLACK], [box(0.14, 0.02, 0.03, 0.855, 0.45, 0.64), BLACK], [box(0.14, 0.02, 0.03, -0.855, 0.45, 0.64), BLACK],
    [box(0.09, 0.80, 0.09, -0.845, 0.70, 0.64, -0.4697), BLACK], [box(0.12, 0.14, 0.17, -0.845, 1.10, 0.50), BLACK],
    [box(0.04, 0.04, 2.2, 0.66, 1.11, -0.82), BLACK], [box(0.04, 0.04, 2.2, -0.66, 1.11, -0.82), BLACK],
    ...frameParts(fz, rz),
    [box(0.06, 0.04, 0.05, 0.45, -0.31, 2.27), 0xff7a1a], [box(0.06, 0.04, 0.05, -0.45, -0.31, 2.27), 0xff7a1a],
    // The grille: open, with the radiator behind it.
    [box(1.10, 0.03, 0.05, 0, 0.195, 2.115), BLACK], [box(1.10, 0.03, 0.05, 0, -0.095, 2.115), BLACK], [box(0.03, 0.30, 0.05, 0.535, 0.05, 2.115), BLACK], [box(0.03, 0.30, 0.05, -0.535, 0.05, 2.115), BLACK],
  ];
  for (const s of [1, -1]) trim.push([box(0.24, 0.31, 0.008, s * 0.415, 0.05, 2.075), BLACK]);   // what is beside the radiator stays dark
  trim.push([plateYZ([[2.10, 0.203], [2.10, 0.212], [1.80, 0.300], [1.80, 0.291]], 1.06, 0), BLACK]);   // and what is above it
  for (const s of [1, -1]) trim.push([plateYZ([[1.805, -0.125], [2.075, -0.125], [2.075, 0.200], [1.805, 0.280]], 0.008, s * 0.302), BLACK]);
  for (let i = 0; i < 6; i++) trim.push([box(1.06, 0.012, 0.035, 0, -0.055 + i * 0.042, 2.112), BLACK]);
  for (let i = 0; i < 5; i++) trim.push([box(1.36, 0.03, 0.05, 0, 1.11, -1.85 + i * 0.52), BLACK]);
  for (const sx of [0.66, -0.66]) for (const z of [-1.8, -0.82, 0.16]) trim.push([box(0.04, 0.08, 0.04, sx, 1.07, z), BLACK]);
  // Black linings in the wheel arches, just inside the painted cut-out: across the truck at the back, one on either side of the engine in front.
  const lining = (r, len, x, az) => new THREE.CylinderGeometry(r, r, len, 28, 1, true, A, Math.PI - 2 * A).rotateZ(Math.PI / 2).translate(x, ay, az);
  trim.push([inward(lining(0.596, 1.74, 0, rz)), BLACK], [lining(0.600, 1.54, 0, rz), LINING]);
  for (const sx of [1, -1]) trim.push([inward(lining(0.596, 0.37, sx * 0.685, fz)), BLACK], [lining(0.604, 0.37, sx * 0.685, fz), BLACK], [new THREE.TorusGeometry(0.600, 0.008, 5, 24, Math.PI - 2 * A).rotateZ(A).rotateY(-Math.PI / 2).translate(sx * 0.50, ay, fz), BLACK]);
  for (const az of [rz, fz]) for (const sx of [1, -1]) {   // wheel-arch flares
    trim.push([new THREE.TorusGeometry(0.62, 0.05, 6, 18, Math.PI - 2 * A).rotateZ(A).rotateY(-Math.PI / 2).translate(sx * 0.885, ay, az), BLACK]);
  }
  // Firewall, floor, tunnel and load floor: sealed underneath, lined inside.
  const wallX = 0.772, fire = new THREE.Shape([[-wallX, -0.30], [-WIDE, -0.30], [-WIDE, 0.02], [-0.23, 0.205], [0.23, 0.205], [WIDE, 0.02], [WIDE, -0.30], [wallX, -0.30], [wallX, 0.345], [-wallX, 0.345]].map((p) => new THREE.Vector2(...p)));
  trim.push([new THREE.ExtrudeGeometry(fire, { depth: 0.008, bevelEnabled: false }).translate(0, 0, 0.782), CASTING], [new THREE.ExtrudeGeometry(fire, { depth: 0.012, bevelEnabled: false }).translate(0, 0, 0.768), LINING]);
  trim.push([tunnel(), LINING], [inward(tunnel()), UNDERSEAL]);
  for (const s of [1, -1]) trim.push([box(0.455, 0.012, 1.575, s * 0.5465, -0.296, -0.010), UNDERSEAL], [box(0.455, 0.012, 1.575, s * 0.5465, -0.284, -0.010), LINING], [box(0.455, 0.42, 0.014, s * 0.5465, -0.085, -0.802), LINING]);
  trim.push([box(0.66, 0.255, 0.014, 0, 0.000, -0.802), LINING], [box(1.54, 0.014, 1.27, 0, 0.123, -1.44), LINING]);

  const side = (pts) => new THREE.ShapeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)))).rotateY(-Math.PI / 2), glass = [];
  for (const pts of panes) glass.push(side(pts).translate(0.772, 0, 0), side(pts).translate(-0.772, 0, 0));
  glass.push(new THREE.PlaneGeometry(1.38, 0.56).rotateX(-RAKE).translate(0, 0.679, 0.616));
  glass.push(new THREE.PlaneGeometry(1.20, 0.42).rotateX(BACK_RAKE).translate(0, 0.70, -2.022));
  // Inside, the walls and frames are covered.
  for (const x of [0.740, -0.734]) trim.push([new THREE.ExtrudeGeometry(wall, { depth: 0.006, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x, 0, 0), WALL]);
  trim.push([frame(0.735, 0.69, 0.395, 0.28, 0.006, -0.0365, -RAKE, 0.80), WALL], [frame(0.655, 0.60, 0.3715, 0.21, 0.006, 0.0305, BACK_RAKE, -2.06), WALL]);
  // Rubber round every pane.
  const seal = (a, b, x) => { const dz = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dz, dy); return new THREE.BoxGeometry(0.050, 0.018, len + 0.018).rotateX(-Math.atan2(dy, dz)).translate(x, (a[1] + b[1]) / 2, (a[0] + b[0]) / 2); };
  for (const pts of panes) for (const s of [1, -1]) pts.forEach((a, i) => trim.push([seal(a, pts[(i + 1) % pts.length], s * 0.758), BLACK]));
  for (const [w, h, y, z, lean, front] of [[0.69, 0.28, 0.682, 0.622, -RAKE, 1], [0.60, 0.21, 0.70, -2.030, BACK_RAKE, -1]]) for (const s of [1, -1]) trim.push([new THREE.BoxGeometry(2 * w + 0.02, 0.018, 0.050).translate(0, s * h, -front * 0.012).rotateX(lean).translate(0, y, z), BLACK], [new THREE.BoxGeometry(0.018, 2 * h, 0.050).translate(s * w, 0, -front * 0.012).rotateX(lean).translate(0, y, z), BLACK]);

  const fit = (geo) => { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, zOf(p.getZ(i))); geo.computeBoundingBox(); geo.computeBoundingSphere(); return geo; };
  // body and roof: the painted parts again, apart, for a model whose paint and roof are materials of their own.
  const n = paint.length - 1;
  return { paint: fit(merged(paint)), trim: fit(merged(trim)), glass: fit(merged(glass.map((g) => [g, GLASS]))), body: fit(merged(paint.slice(0, n))), roof: fit(merged(paint.slice(n))), bonnet: fit(merged(bonnet)) };
}
