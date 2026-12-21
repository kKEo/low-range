// The truck, drawn from primitives. Axles, links, coil springs, dampers and prop shafts are placed
// from the physics bodies every frame, so what moves on screen is the simulated mechanism.
//
// The body is drawn for the stock truck and then fitted to the vehicle: its middle is stretched or shortened
// to the wheelbase (the same rule that moves the body's contact points, see stretch in physics/build.js), the
// wheels and axles are scaled to the tyres and the track, and the paint comes from the vehicle.

import * as THREE from '../../vendor/three.module.js';
import { merged } from './world.js';
import { stretch } from '../physics/build.js';

const BLACK = 0x191918, IRON = 0x2b2b2d, STEEL = 0x8d8d8a;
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
const DRAWN = { front: 1.32, rear: -1.43, track: 1.60, radius: 0.41, width: 0.28 };
const GLASS = 0x0c1418;
const LAMPS = { head: [0.63, -0.63], tail: [0.74, -0.74] };
const headLamp = (sx, zOf) => cylZ(0.095, 0.095, 0.05, sx, 0.08, zOf(2.135), 18), tailLamp = (sx, zOf) => box(0.13, 0.22, 0.03, sx, 0.10, zOf(-2.16));
const SPARE = [0, 0.26, -2.30];   // the spare wheel on the back door
const Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);
const _a = new Float64Array(3), _b = new Float64Array(3);
const _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _q = new THREE.Quaternion();

const box = (w, h, d, x, y, z, rx = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); return g.translate(x, y, z); };
const cylX = (r, len, x, y, z, seg = 14) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, z);
const cylZ = (r1, r2, len, x, y, z, seg = 14) => new THREE.CylinderGeometry(r1, r2, len, seg).rotateX(Math.PI / 2).translate(x, y, z);

function wheelGeometry(CREAM) {
  const prof = [[0.235, -0.125], [0.30, -0.14], [0.385, -0.135], [0.403, -0.10], [0.408, -0.05], [0.408, 0.05], [0.403, 0.10], [0.385, 0.135], [0.30, 0.14], [0.235, 0.125]];
  const parts = [[new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 30).rotateZ(-Math.PI / 2), 0x161616]];
  for (let i = 0; i < 26; i++) {   // tread lugs, staggered left and right
    const a = i / 26 * Math.PI * 2;
    parts.push([new THREE.BoxGeometry(0.105, 0.034, 0.062).rotateX(a).translate(i % 2 ? 0.06 : -0.06, 0.402 * Math.cos(a), 0.402 * Math.sin(a)), 0x101010]);
  }
  parts.push([cylX(0.237, 0.215, 0, 0, 0, 22), CREAM]);
  parts.push([cylX(0.075, 0.05, 0.125, 0, 0, 12), IRON]);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; parts.push([cylX(0.034, 0.012, 0.106, 0.15 * Math.cos(a), 0.15 * Math.sin(a), 10), 0x0c0c0c]); }
  return merged(parts);
}

function bodyParts(cfg, zOf) {
  const fz = DRAWN.front, rz = DRAWN.rear, ay = cfg.axles[0].y, PAINT = cfg.paint, CREAM = cfg.roof;
  const A = 0.3222, AR = 0.60, half = AR * Math.cos(A);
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
    [box(0.09, 0.12, 4.0, 0.40, -0.36, -0.05), IRON], [box(0.09, 0.12, 4.0, -0.40, -0.36, -0.05), IRON],
    [box(0.50, 0.17, 0.95, 0, -0.30, -0.10), IRON], [box(0.75, 0.20, 0.55, 0, -0.32, -1.78), IRON],
    [box(0.06, 0.04, 0.05, 0.45, -0.31, 2.27), 0xff7a1a], [box(0.06, 0.04, 0.05, -0.45, -0.31, 2.27), 0xff7a1a],
  ];
  for (let i = 0; i < 5; i++) trim.push([box(1.36, 0.03, 0.05, 0, 1.11, -1.85 + i * 0.52), BLACK]);
  for (const sx of [0.66, -0.66]) for (const z of [-1.8, -0.82, 0.16]) trim.push([box(0.04, 0.08, 0.04, sx, 1.07, z), BLACK]);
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

function axleGeometry(a, front) {
  const dx = a.ground[0][0], nose = front ? -1 : 1;
  const parts = [
    [cylX(0.047, 1.46, 0, 0, 0, 12), IRON],
    [new THREE.SphereGeometry(0.19, 14, 10).scale(1, 0.95, 1.05).translate(dx, 0, 0), IRON],
    [cylZ(0.07, 0.09, 0.24, dx, 0, nose * 0.24), IRON],
    [cylX(0.165, 0.03, 0.66, 0, 0, 20), STEEL], [cylX(0.165, 0.03, -0.66, 0, 0, 20), STEEL],
    [box(0.14, 0.05, 0.14, a.springX, a.springBy - 0.02, 0), IRON], [box(0.14, 0.05, 0.14, -a.springX, a.springBy - 0.02, 0), IRON],
  ];
  if (front) parts.push([cylX(0.016, 1.38, 0, -0.03, 0.17, 8), STEEL]);
  return merged(parts);
}

class Helix extends THREE.Curve {
  getPoint(t, target = new THREE.Vector3()) { const a = t * Math.PI * 2 * 7.5; return target.set(0.068 * Math.cos(a), t, 0.068 * Math.sin(a)); }
}

const shade = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };

/** The parts that stretch between the chassis and an axle: links, dampers, coil springs and prop shafts, placed from the physics points every frame. */
export class Linkage {
  constructor(scene, vehicle) {
    this.v = vehicle;
    const cfg = vehicle.cfg, zOf = stretch(DRAWN.front, DRAWN.rear, cfg.axles[0].z, cfg.axles[1].z), std = (o) => new THREE.MeshStandardMaterial(o);
    const rod = new THREE.CylinderGeometry(1, 1, 1, 8);
    const coil = new THREE.TubeGeometry(new Helix(), 150, 0.011, 5, false);
    const rodMat = std({ color: 0x3b3b3f, roughness: 0.6, metalness: 0.4 }), shaftMat = std({ color: 0x77777a, roughness: 0.45, metalness: 0.6 });
    const coilMat = std({ color: 0xc9281c, roughness: 0.5, metalness: 0.2 }), shockMat = std({ color: 0xe5b21c, roughness: 0.5, metalness: 0.2 });
    this.members = [];
    const add = (geo, mat, r, body, a, b, spring = false) => { const m = shade(new THREE.Mesh(geo, mat)); scene.add(m); this.members.push({ m, r, body, a, b, spring }); };
    vehicle.axles.forEach((ax, i) => {
      for (const l of ax.links) add(rod, rodMat, 0.022, ax.body, [l.cx, l.cy, l.cz], [l.bx, l.by, l.bz]);
      for (const s of ax.struts) {
        add(rod, shockMat, 0.03, ax.body, [s.cx, s.cy, s.cz], [s.bx, s.by, s.bz]);
        add(coil, coilMat, 1, ax.body, [s.cx, s.cy, s.cz], [s.bx, s.by, s.bz], true);
      }
      const front = i === 0;
      add(rod, shaftMat, 0.036, ax.body, [0.03, -0.36, zOf(front ? 0.30 : -0.55)], [ax.cfg.ground[0][0], 0, front ? -0.36 : 0.36]);
    });
  }

  update() {
    const c = this.v.chassis;
    for (const s of this.members) {
      c.toWorld(s.a[0], s.a[1], s.a[2], _a); s.body.toWorld(s.b[0], s.b[1], s.b[2], _b);
      _va.set(_a[0], _a[1], _a[2]); _vb.set(_b[0], _b[1], _b[2]);
      const len = _va.distanceTo(_vb);
      _vb.sub(_va).divideScalar(len);
      s.m.quaternion.setFromUnitVectors(Y, _vb);
      if (s.spring) { s.m.position.copy(_va); s.m.scale.set(1, len, 1); }
      else { s.m.position.copy(_va).addScaledVector(_vb, len / 2); s.m.scale.set(s.r, len, s.r); }
    }
  }
}

export class TruckView {
  constructor(scene, vehicle) {
    this.v = vehicle;
    const cfg = vehicle.cfg, zOf = stretch(DRAWN.front, DRAWN.rear, cfg.axles[0].z, cfg.axles[1].z), g = bodyParts(cfg, zOf);
    const wide = cfg.track / DRAWN.track, tall = cfg.tire.radius / DRAWN.radius, fat = cfg.tire.width / DRAWN.width;
    this.body = new THREE.Group();
    this.body.add(shade(new THREE.Mesh(g.paint, material(LOOK.paint))));
    this.body.add(shade(new THREE.Mesh(g.trim, material(LOOK.trim))));
    this.body.add(new THREE.Mesh(g.glass, material(LOOK.glass)));
    this.headMat = material(LOOK.head);
    this.tailMat = material(LOOK.tail);
    for (const sx of LAMPS.head) this.body.add(new THREE.Mesh(headLamp(sx, zOf), this.headMat));
    for (const sx of LAMPS.tail) this.body.add(new THREE.Mesh(tailLamp(sx, zOf), this.tailMat));

    const wheelGeo = wheelGeometry(cfg.roof);
    const rubber = material(LOOK.rubber);
    const spare = shade(new THREE.Mesh(wheelGeo, rubber));
    spare.rotation.y = Math.PI / 2; spare.position.set(SPARE[0], SPARE[1], zOf(SPARE[2])); spare.scale.set(fat, tall, tall); this.body.add(spare);
    scene.add(this.body);

    const iron = material(LOOK.iron);
    this.axles = vehicle.axles.map((ax, i) => { const m = shade(new THREE.Mesh(axleGeometry(ax.cfg, i === 0), iron)); m.scale.x = wide; scene.add(m); return m; });
    this.wheels = vehicle.wheels.map(() => { const m = shade(new THREE.Mesh(wheelGeo, rubber)); m.scale.set(fat, tall, tall); scene.add(m); return m; });
    this.flip = new THREE.Quaternion().setFromAxisAngle(Y, Math.PI);

    this.linkage = new Linkage(scene, vehicle);
    this.members = this.linkage.members;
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
    this.linkage.update();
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
  const wide = cfg.track / DRAWN.track, tall = cfg.tire.radius / DRAWN.radius, fat = cfg.tire.width / DRAWN.width;
  const plain = (geos) => merged(geos.map((x) => [x, 0xffffff]));
  const wheel = wheelGeometry(cfg.roof).scale(fat, tall, tall);
  return {
    body: [
      { name: 'paint', geo: g.body, look: LOOK.paint, colour: cfg.paint }, { name: 'roof', geo: g.roof, look: LOOK.paint, colour: cfg.roof },
      { name: 'trim', geo: g.trim, look: LOOK.trim }, { name: 'glass', geo: g.glass, look: LOOK.glass, colour: GLASS },
      { name: 'head', geo: plain(LAMPS.head.map((sx) => headLamp(sx, zOf))), look: LOOK.head }, { name: 'tail', geo: plain(LAMPS.tail.map((sx) => tailLamp(sx, zOf))), look: LOOK.tail },
      { name: 'rubber', geo: wheel.clone().rotateY(Math.PI / 2).translate(SPARE[0], SPARE[1], zOf(SPARE[2])), look: LOOK.rubber },
    ],
    axles: cfg.axles.map((a, i) => ({ name: 'iron', geo: axleGeometry(a, i === 0).scale(wide, 1, 1), look: LOOK.iron })),
    wheel: { name: 'rubber', geo: wheel, look: LOOK.rubber },
  };
}
