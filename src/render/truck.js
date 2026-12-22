// The truck, drawn from primitives: body, wheels and axle housings. The running gear between them (frame,
// brackets, links, coil-overs, shafts, steering) is in suspension.js.
//
// The body is drawn for the stock truck and then fitted to the vehicle: its middle is stretched or shortened
// to the wheelbase (the same rule that moves the body's contact points, see stretch in physics/build.js), the
// wheels and axles are made to the tyres and the track, and the paint comes from the vehicle.

import * as THREE from '../../vendor/three.module.js';
import { merged } from './world.js';
import { stretch } from '../physics/build.js';
import { Suspension, frameParts, housingGeometry, fitOf, box, cylX, cylZ } from './suspension.js';

const BLACK = 0x191918, IRON = 0x2b2b2d;
// How each kind of surface on the truck looks. The drawn truck and the model written from it (tools/make-model.mjs) share this.
export const LOOK = {
  paint: { vertexColors: true, roughness: 0.42, metalness: 0.15 },
  trim: { vertexColors: true, roughness: 0.85, metalness: 0.1 },
  glass: { vertexColors: true, roughness: 0.06, metalness: 0.75, doubleSided: true },
  head: { color: 0xb9b4a2, emissive: 0xffd98a, emissiveIntensity: 0.12, roughness: 0.2, metalness: 0.5 },
  tail: { color: 0x7a0c08, emissive: 0xff1a0a, emissiveIntensity: 0.25, roughness: 0.4 },
  rubber: { vertexColors: true, roughness: 0.9, metalness: 0, doubleSided: true },
  iron: { vertexColors: true, roughness: 0.7, metalness: 0.3 },
};
export const BRAKING = 2.4;   // how bright the tail lamps glow under braking (emissive intensity)
const material = ({ doubleSided, ...look }) => new THREE.MeshStandardMaterial(doubleSided ? { ...look, side: THREE.DoubleSide } : look);
// What the shapes below were drawn for: axles at these z, this track, tyres of this radius and width.
const DRAWN = { front: 1.32, rear: -1.43 };
const GLASS = 0x0c1418;
const LAMPS = { head: [0.63, -0.63], tail: [0.74, -0.74] };
const headLamp = (sx, zOf) => cylZ(0.095, 0.095, 0.05, sx, 0.08, zOf(2.135), 18), tailLamp = (sx, zOf) => box(0.13, 0.22, 0.03, sx, 0.10, zOf(-2.16));
const SPARE = [0, 0.26, -2.30];   // the spare wheel on the back door
const Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);
const _a = new Float64Array(3), _q = new THREE.Quaternion();

/** The same shape seen from inside: a lining. */
function inward(g) {
  const o = g.index ? g.toNonIndexed() : g, p = o.attributes.position.array, n = o.attributes.normal.array;
  for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { let t = p[i + k]; p[i + k] = p[i + 3 + k]; p[i + 3 + k] = t; t = n[i + k]; n[i + k] = n[i + 3 + k]; n[i + 3 + k] = t; }
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  return o;
}

/** A wheel about its centre, its face to +X: an open steel rim with vent holes, and a tyre of the vehicle's size on it. */
function wheelGeometry(cfg) {
  const CREAM = cfg.roof, R = cfg.tire.radius, W = cfg.tire.width / 0.28, chunky = R > 0.435, SEAT = 0.235, tall = (R - SEAT) / (0.41 - SEAT);
  const lathe = (prof, seg) => new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg).rotateZ(-Math.PI / 2);
  const prof = [[0.228, -0.118], [0.30, -0.14], [0.36, -0.139], [0.385, -0.132], [0.401, -0.10], [0.406, -0.05], [0.406, 0.05], [0.401, 0.10], [0.385, 0.132], [0.36, 0.139], [0.30, 0.14], [0.228, 0.118]].map(([r, y]) => [SEAT + (r - SEAT) * tall, y * W]);
  const parts = [[lathe(prof, 36), 0x161616]];
  // Tread: two staggered rows of blocks and a row on each shoulder. Big tyres have fewer, taller and wider-spaced ones.
  const n = chunky ? 20 : 26, h = chunky ? 0.044 : 0.030, long = (chunky ? 0.074 : 0.060) * R / 0.41, at = R + 0.009 - h / 2;
  for (let i = 0; i < n; i++) for (const s of [1, -1]) {
    const a = (i + (s > 0 ? 0 : 0.5)) / n * Math.PI * 2, put = (g, x, r) => parts.push([g.rotateX(a).translate(x, r * Math.cos(a), r * Math.sin(a)), 0x101010]);
    put(new THREE.BoxGeometry(0.066 * W, h, long).rotateY(s * 0.30), s * 0.040 * W, at);
    put(new THREE.BoxGeometry(0.052 * W, h, long * 0.86).rotateZ(-s * 0.22), s * 0.110 * W, at - 0.006);
    if (chunky || i % 2) put(new THREE.BoxGeometry(0.012, 0.05, long * 0.6), s * 0.141 * W, R - 0.052);
  }
  parts.push([lathe([[0.244, -0.122], [0.236, -0.128], [0.226, -0.112], [0.208, -0.09], [0.208, 0.06], [0.226, 0.112], [0.236, 0.128], [0.244, 0.122]], 32), CREAM]);
  const face = new THREE.Shape().absarc(0, 0, 0.209, 0, Math.PI * 2, false);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; face.holes.push(new THREE.Path().absarc(0.155 * Math.cos(a), 0.155 * Math.sin(a), 0.027, 0, Math.PI * 2, true)); }
  parts.push([new THREE.ExtrudeGeometry(face, { depth: 0.012, bevelEnabled: false, curveSegments: 14 }).rotateY(Math.PI / 2).translate(0.070, 0, 0), CREAM]);
  parts.push([lathe([[0.112, 0.081], [0.100, 0.096], [0.060, 0.098]], 24), CREAM], [cylX(0.10, 0.010, 0.090, 0, 0, 24), CREAM], [cylX(0.044, 0.07, 0.115, 0, 0, 14), IRON], [cylX(0.036, 0.012, 0.154, 0, 0, 12), 0x55554f]);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; parts.push([cylX(0.011, 0.022, 0.104, 0.074 * Math.cos(a), 0.074 * Math.sin(a), 6), 0xa9a9a4]); }
  return merged(parts);
}

function bodyParts(cfg, zOf) {
  const fz = DRAWN.front, rz = DRAWN.rear, ay = cfg.axles[0].y + fitOf(cfg).lift, PAINT = cfg.paint, CREAM = cfg.roof;
  const A = 0.3063, AR = 0.63, half = AR * Math.cos(A);
  const tub = new THREE.Shape();
  tub.moveTo(-2.10, -0.30);
  for (const az of [rz, fz]) { tub.lineTo(az - half, -0.30); tub.absarc(az, ay, AR, Math.PI - A, A, true); }
  tub.lineTo(2.02, -0.30); tub.lineTo(2.08, -0.12); tub.lineTo(2.08, 0.20); tub.lineTo(1.98, 0.30); tub.lineTo(0.80, 0.34); tub.lineTo(-2.10, 0.34); tub.lineTo(-2.12, -0.10);
  const tubGeo = new THREE.ExtrudeGeometry(tub, { depth: 1.72, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 14 }).rotateY(-Math.PI / 2).translate(0.86, 0, 0);
  const cab = new THREE.Shape();
  cab.moveTo(-2.06, 0.33); cab.lineTo(0.80, 0.33); cab.lineTo(0.46, 1.0); cab.lineTo(-2.0, 1.0);
  const cabGeo = new THREE.ExtrudeGeometry(cab, { depth: 1.56, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(0.78, 0, 0);

  const paint = [[tubGeo, PAINT], [cabGeo, PAINT], [box(1.0, 0.035, 1.0, 0, 0.335, 1.36), PAINT], [box(1.52, 0.05, 2.42, 0, 1.02, -0.77), CREAM]];
  const trim = [
    [box(1.82, 0.17, 0.16, 0, -0.215, 2.20), BLACK], [box(0.5, 0.13, 0.15, 0, -0.07, 2.21), IRON], [box(1.82, 0.17, 0.14, 0, -0.20, -2.20), BLACK],
    [box(1.10, 0.30, 0.04, 0, 0.05, 2.12), BLACK], [cylZ(0.125, 0.125, 0.05, 0.63, 0.08, 2.12, 18), BLACK], [cylZ(0.125, 0.125, 0.05, -0.63, 0.08, 2.12, 18), BLACK], [box(0.10, 0.06, 1.55, 0.92, -0.30, -0.05), BLACK], [box(0.10, 0.06, 1.55, -0.92, -0.30, -0.05), BLACK],
    [box(0.06, 0.16, 0.10, 0.93, 0.50, 0.62), BLACK], [box(0.06, 0.16, 0.10, -0.93, 0.50, 0.62), BLACK],
    [box(0.09, 0.80, 0.09, -0.845, 0.70, 0.64, -0.4697), BLACK], [box(0.12, 0.14, 0.17, -0.845, 1.10, 0.50), BLACK],
    [box(0.04, 0.04, 2.2, 0.66, 1.11, -0.82), BLACK], [box(0.04, 0.04, 2.2, -0.66, 1.11, -0.82), BLACK],
    ...frameParts(fz, rz),
    [box(0.06, 0.04, 0.05, 0.45, -0.31, 2.27), 0xff7a1a], [box(0.06, 0.04, 0.05, -0.45, -0.31, 2.27), 0xff7a1a],
  ];
  for (let i = 0; i < 5; i++) trim.push([box(1.36, 0.03, 0.05, 0, 1.11, -1.85 + i * 0.52), BLACK]);
  for (const sx of [0.66, -0.66]) for (const z of [-1.8, -0.82, 0.16]) trim.push([box(0.04, 0.08, 0.04, sx, 1.07, z), BLACK]);
  // Black linings in the wheel arches, just inside the painted cut-out.
  for (const az of [rz, fz]) trim.push([inward(new THREE.CylinderGeometry(0.596, 0.596, 1.74, 28, 1, true, A, Math.PI - 2 * A).rotateZ(Math.PI / 2)).translate(0, ay, az), BLACK]);
  for (const az of [rz, fz]) for (const sx of [1, -1]) {   // wheel-arch flares
    trim.push([new THREE.TorusGeometry(0.62, 0.05, 6, 18, Math.PI - 2 * A).rotateZ(A).rotateY(-Math.PI / 2).translate(sx * 0.885, ay, az), BLACK]);
  }

  const side = (pts) => new THREE.ShapeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)))).rotateY(-Math.PI / 2);
  const glass = [];
  for (const pts of [[[-0.42, 0.42], [0.68, 0.42], [0.47, 0.92], [-0.42, 0.92]], [[-1.22, 0.42], [-0.50, 0.42], [-0.50, 0.92], [-1.22, 0.92]], [[-1.94, 0.44], [-1.30, 0.44], [-1.30, 0.90], [-1.92, 0.90]]]) {
    glass.push(side(pts).translate(0.786, 0, 0), side(pts).translate(-0.786, 0, 0));
  }
  glass.push(new THREE.PlaneGeometry(1.38, 0.56).rotateX(-0.4697).translate(0, 0.682, 0.630));
  glass.push(new THREE.PlaneGeometry(1.20, 0.42).rotateX(0.0893).translate(0, 0.70, -2.036));
  const fit = (geo) => { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, zOf(p.getZ(i))); geo.computeBoundingBox(); geo.computeBoundingSphere(); return geo; };
  // body and roof: the painted parts again, apart, for a model whose paint and roof are materials of their own.
  return { paint: fit(merged(paint)), trim: fit(merged(trim)), glass: fit(merged(glass.map((g) => [g, GLASS]))), body: fit(merged(paint.slice(0, 3))), roof: fit(merged(paint.slice(3))) };
}

const shade = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };

export class TruckView {
  constructor(scene, vehicle) {
    this.v = vehicle;
    const cfg = vehicle.cfg, zOf = stretch(DRAWN.front, DRAWN.rear, cfg.axles[0].z, cfg.axles[1].z), g = bodyParts(cfg, zOf);
    this.body = new THREE.Group();
    this.body.add(shade(new THREE.Mesh(g.paint, material(LOOK.paint))));
    this.body.add(shade(new THREE.Mesh(g.trim, material(LOOK.trim))));
    this.body.add(new THREE.Mesh(g.glass, material(LOOK.glass)));
    this.headMat = material(LOOK.head);
    this.tailMat = material(LOOK.tail);
    for (const sx of LAMPS.head) this.body.add(new THREE.Mesh(headLamp(sx, zOf), this.headMat));
    for (const sx of LAMPS.tail) this.body.add(new THREE.Mesh(tailLamp(sx, zOf), this.tailMat));

    const wheelGeo = wheelGeometry(cfg);
    const rubber = material(LOOK.rubber);
    const spare = shade(new THREE.Mesh(wheelGeo, rubber));
    spare.rotation.y = Math.PI / 2; spare.position.set(SPARE[0], SPARE[1], zOf(SPARE[2])); this.body.add(spare);
    scene.add(this.body);

    const iron = material(LOOK.iron);
    this.axles = vehicle.axles.map((ax, i) => { const m = shade(new THREE.Mesh(housingGeometry(ax.cfg, i === 0 ? -1 : 1, cfg.track / 2), iron)); scene.add(m); return m; });
    this.wheels = vehicle.wheels.map(() => { const m = shade(new THREE.Mesh(wheelGeo, rubber)); scene.add(m); return m; });
    this.flip = new THREE.Quaternion().setFromAxisAngle(Y, Math.PI);

    this.suspension = new Suspension(scene, vehicle);
  }

  update(braking) {
    const v = this.v, c = v.chassis;
    this.body.position.set(c.px, c.py, c.pz); this.body.quaternion.set(c.qx, c.qy, c.qz, c.qw);
    v.axles.forEach((ax, i) => { const b = ax.body, m = this.axles[i]; m.position.set(b.px, b.py, b.pz); m.quaternion.set(b.qx, b.qy, b.qz, b.qw); });
    v.wheels.forEach((w, i) => {
      const b = v.axles[w.axle].body, m = this.wheels[i];
      b.toWorld(w.lx, 0, 0, _a); m.position.set(_a[0], _a[1], _a[2]);
      m.quaternion.set(b.qx, b.qy, b.qz, b.qw);
      m.quaternion.multiply(_q.setFromAxisAngle(Y, w.steer)).multiply(_q.setFromAxisAngle(X, w.angle));
      if (w.side < 0) m.quaternion.multiply(this.flip);
    });
    this.suspension.update();
    this.tailMat.emissiveIntensity = braking ? BRAKING : LOOK.tail.emissiveIntensity;
  }
}

/**
 * The truck as named pieces in chassis coordinates, at rest, for writing it out as a model.
 * Each piece: { name, geo, look, colour } with `colour` set when the piece is one colour throughout.
 * body: pieces that move with the chassis. axles: one piece per axle, about the axle's own centre.
 * wheel: one wheel about its centre, as it sits on the left; the right ones are turned half round.
 */
export function truckPieces(cfg) {
  const zOf = stretch(DRAWN.front, DRAWN.rear, cfg.axles[0].z, cfg.axles[1].z), g = bodyParts(cfg, zOf);
  const plain = (geos) => merged(geos.map((x) => [x, 0xffffff]));
  const wheel = wheelGeometry(cfg);
  return {
    body: [
      { name: 'paint', geo: g.body, look: LOOK.paint, colour: cfg.paint }, { name: 'roof', geo: g.roof, look: LOOK.paint, colour: cfg.roof },
      { name: 'trim', geo: g.trim, look: LOOK.trim }, { name: 'glass', geo: g.glass, look: LOOK.glass, colour: GLASS },
      { name: 'head', geo: plain(LAMPS.head.map((sx) => headLamp(sx, zOf))), look: LOOK.head }, { name: 'tail', geo: plain(LAMPS.tail.map((sx) => tailLamp(sx, zOf))), look: LOOK.tail },
      { name: 'rubber', geo: wheel.clone().rotateY(Math.PI / 2).translate(SPARE[0], SPARE[1], zOf(SPARE[2])), look: LOOK.rubber },
    ],
    axles: cfg.axles.map((a, i) => ({ name: 'iron', geo: housingGeometry(a, i === 0 ? -1 : 1, cfg.track / 2), look: LOOK.iron })),
    wheel: { name: 'rubber', geo: wheel, look: LOOK.rubber },
  };
}
