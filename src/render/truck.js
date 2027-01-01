// The truck, drawn from primitives: wheels, axle housings, and on the chassis the body (body.js), the engine, gearbox and
// exhaust (powertrain.js) and the cab (cab.js) with its driver (driver.js). The running gear between chassis and axles is in suspension.js.
// The wheels and axles are made to the vehicle's tyres and track, and the paint comes from the vehicle.

import * as THREE from '../../vendor/three.module.js';
import { merged } from './world.js';
import { IRON, box, cylX, cylZ, dusty, joined, alongAxis } from './shapes.js';
import { Suspension, housingGeometry } from './suspension.js';
import { powertrainGroups, powertrainMovers, bodyStretch } from './powertrain.js';
import { bodyParts, GLASS, HINGE } from './body.js';
import { cabParts, cabMovers, dialSpots, driverEye } from './cab.js';
import { Movers } from './movers.js';
import { standWheel } from './wheels.js';
import { Wreck, shellOf } from './dents.js';
import { Instruments } from './instruments.js';
import { Driver } from './driver.js';

// How each kind of surface on the truck looks. The drawn truck and the model written from it (tools/make-model.mjs) share this.
export const LOOK = {
  paint: { vertexColors: true, roughness: 0.42, metalness: 0.15 },
  trim: { vertexColors: true, roughness: 0.85, metalness: 0.1 },
  glass: { vertexColors: true, roughness: 0.08, metalness: 0.1, doubleSided: true, opacity: 0.34 },
  works: { vertexColors: true, roughness: 0.58, metalness: 0.38 },   // engine, gearbox, exhaust
  cab: { vertexColors: true, roughness: 0.82, metalness: 0.04 },
  head: { color: 0xb9b4a2, emissive: 0xffd98a, emissiveIntensity: 0.12, roughness: 0.2, metalness: 0.5 },
  tail: { color: 0x7a0c08, emissive: 0xff1a0a, emissiveIntensity: 0.25, roughness: 0.4 },
  rubber: { vertexColors: true, roughness: 0.9, metalness: 0, doubleSided: true },
  iron: { vertexColors: true, roughness: 0.7, metalness: 0.3 },
};
export const BRAKING = 2.4;   // how bright the tail lamps glow under braking (emissive intensity)
const material = ({ doubleSided, opacity, ...look }) => new THREE.MeshStandardMaterial({ ...look, ...(doubleSided && { side: THREE.DoubleSide }), ...(opacity && { opacity, transparent: true, depthWrite: false }) });
const LAMPS = { head: [0.63, -0.63], tail: [0.74, -0.74] };
const headLamp = (sx, zOf) => cylZ(0.095, 0.095, 0.05, sx, 0.08, zOf(2.135), 18), tailLamp = (sx, zOf) => box(0.13, 0.22, 0.03, sx, 0.10, zOf(-2.16));
const SPARE = [0, 0.26, -2.30];   // the spare wheel on the back door
const Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);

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

/**
 * What stands on the chassis besides the shell. still: { works, cab }, one shape each. moving: { name, geo, look, at, turn },
 * each about `at` with its axis along +Y before `turn` (see movers.js). dials: the empty nodes the dials go on.
 */
function fittings(cfg, bonnet, zOf) {
  const groups = powertrainGroups(cfg), hinge = [HINGE[0], HINGE[1], zOf(HINGE[2])], open = alongAxis([-1, 0, 0]);
  const works = joined([dusty([...groups.engine, ...groups.bay], 0.14), dusty([...groups.gearbox, ...groups.transfer, ...groups.exhaust], 0.34)]);   // the underside is the dusty side
  return {
    still: { works, cab: merged(cabParts(cfg)) },
    moving: [
      { name: 'bonnet', geo: bonnet.clone().translate(-hinge[0], -hinge[1], -hinge[2]).applyQuaternion(open.clone().invert()), look: LOOK.paint, at: hinge, turn: open },
      ...powertrainMovers(cfg).map((m) => ({ name: m.name, geo: merged(m.parts), look: LOOK.works, at: m.at, turn: alongAxis(m.axis) })),
      ...cabMovers(cfg).map((m) => ({ name: m.name, geo: merged(m.parts), look: m.name.startsWith('steering_s') ? LOOK.works : LOOK.cab, at: m.at, turn: alongAxis(m.axis) })),
    ],
    dials: dialSpots(cfg).map((d) => ({ name: d.name, at: d.at, turn: new THREE.Quaternion().setFromAxisAngle(X, d.lean).multiply(new THREE.Quaternion().setFromAxisAngle(Y, Math.PI)) })),
  };
}

const shade = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };

export class TruckView {
  constructor(scene, vehicle) {
    this.v = vehicle; this.loose = null;   // loose: where its wheels are that came off (LooseWheels.list in loose.js), if anyone keeps them
    const cfg = vehicle.cfg, zOf = bodyStretch(cfg), g = bodyParts(cfg, zOf), own = fittings(cfg, g.bonnet, zOf);
    this.body = new THREE.Group();
    this.body.add(shade(new THREE.Mesh(g.paint, material(LOOK.paint))));
    this.body.add(shade(new THREE.Mesh(g.trim, material(LOOK.trim))));
    const works = material(LOOK.works), cab = material(LOOK.cab), looks = new Map([[LOOK.works, works], [LOOK.cab, cab], [LOOK.paint, this.body.children[0].material]]);
    // What is inside throws no shadow of its own: the body round it does that.
    const inside = (m) => { m.receiveShadow = true; return m; };
    this.body.add(this.works = inside(new THREE.Mesh(own.still.works, works)), this.cab = inside(new THREE.Mesh(own.still.cab, cab)));
    this.nodes = new Map();
    for (const m of own.moving) { const o = (m.name === 'bonnet' ? shade : inside)(new THREE.Mesh(m.geo, looks.get(m.look))); o.name = m.name; o.position.set(...m.at); o.quaternion.copy(m.turn); this.nodes.set(m.name, o); this.body.add(o); }
    for (const d of own.dials) { const o = new THREE.Object3D(); o.name = d.name; o.position.set(...d.at); o.quaternion.copy(d.turn); this.nodes.set(d.name, o); this.body.add(o); }
    this.movers = new Movers(vehicle, (name) => this.nodes.get(name));
    this.driver = new Driver(vehicle, this.movers); this.body.add(this.driver.group);
    const glass = new THREE.Mesh(g.glass, material(LOOK.glass)); glass.renderOrder = 2; this.glass = glass.material; this.body.add(glass);
    this.headMat = material(LOOK.head);
    this.tailMat = material(LOOK.tail);
    for (const sx of LAMPS.head) this.body.add(new THREE.Mesh(headLamp(sx, zOf), this.headMat));
    for (const sx of LAMPS.tail) this.body.add(new THREE.Mesh(tailLamp(sx, zOf), this.tailMat));

    const wheelGeo = wheelGeometry(cfg);
    const rubber = material(LOOK.rubber);
    const spare = shade(new THREE.Mesh(wheelGeo, rubber));
    spare.rotation.y = Math.PI / 2; spare.position.set(SPARE[0], SPARE[1], zOf(SPARE[2])); this.body.add(spare);
    // The driver and what moves in the cab keep their shape. The lining of the cab does not, or it would show through a dented door.
    this.wreck = new Wreck(vehicle, shellOf(this.body, new THREE.Quaternion(), (o) => o === this.driver.group || (o.name !== 'bonnet' && this.nodes.has(o.name))), this.movers, () => [this.glass]);
    scene.add(this.body);

    const iron = material(LOOK.iron);
    this.axles = vehicle.axles.map((ax, i) => { const m = shade(new THREE.Mesh(housingGeometry(ax.cfg, i === 0 ? -1 : 1, cfg.track / 2), iron)); scene.add(m); return m; });
    this.wheels = vehicle.wheels.map(() => { const m = shade(new THREE.Mesh(wheelGeo, rubber)); scene.add(m); return m; });
    this.flip = new THREE.Quaternion().setFromAxisAngle(Y, Math.PI);

    this.suspension = new Suspension(scene, vehicle);
  }

  /** All that is drawn of it, and of that what a coat is not laid on: what is inside (see dirt.js). */
  pieces() { return { body: [this.body, ...this.axles, this.suspension.root], wheels: this.wheels }; }
  get bare() { const all = new Set([this.cab]); this.driver.group.traverse((o) => all.add(o)); for (const [name, o] of this.nodes) if (name !== 'bonnet') o.traverse((n) => all.add(n)); return all; }

  /** Light up the dashboard: for the truck you sit in. Returns whether it has one. */
  dials() { this.instruments ||= new Instruments(this.v, (name) => this.nodes.get(name)); return this.instruments.fitted; }
  /** Where the driver's eyes are, in chassis coordinates. */
  get eye() { return driverEye(this.v.cfg); }
  /** From the driver's seat the glass is clear; from outside it is tinted. */
  seated(on) { this.glass.opacity = on ? 0.10 : LOOK.glass.opacity; this.driver.seated(on); }
  /** Leave the seat empty: a truck that stands in the garage. */
  parked() { this.driver.group.removeFromParent(); }
  /** Seen from afar, what is inside the truck is not drawn. */
  near(on) { this.works.visible = this.cab.visible = this.driver.group.visible = on; for (const [name, o] of this.nodes) if (name !== 'bonnet') o.visible = on; }

  /** Light graphics: the running gear throws no shadow. */
  plain(on) { this.suspension.shadows(!on); }
  /** Draw the engine, gearbox and exhaust? From above, the body hides them. */
  belly(on) { this.works.visible = on; }

  update(braking) {
    const v = this.v, c = v.chassis;
    this.body.position.set(c.px, c.py, c.pz); this.body.quaternion.set(c.qx, c.qy, c.qz, c.qw);
    v.axles.forEach((ax, i) => { const b = ax.body, m = this.axles[i]; m.position.set(b.px, b.py, b.pz); m.quaternion.set(b.qx, b.qy, b.qz, b.qw); });
    v.wheels.forEach((w, i) => { const m = this.wheels[i]; standWheel(m, v, i, this.loose); if (w.side < 0) m.quaternion.multiply(this.flip); });
    this.suspension.update(); this.movers.update(); this.wreck.update(); this.driver.update();
    if (this.instruments) this.instruments.update();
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
  const zOf = bodyStretch(cfg), g = bodyParts(cfg, zOf), own = fittings(cfg, g.bonnet, zOf);
  const plain = (geos) => merged(geos.map((x) => [x, 0xffffff]));
  const wheel = wheelGeometry(cfg);
  return {
    body: [
      { name: 'paint', geo: g.body, look: LOOK.paint, colour: cfg.paint }, { name: 'roof', geo: g.roof, look: LOOK.paint, colour: cfg.roof },
      { name: 'trim', geo: g.trim, look: LOOK.trim }, { name: 'works', geo: own.still.works, look: LOOK.works }, { name: 'cab', geo: own.still.cab, look: LOOK.cab }, { name: 'glass', geo: g.glass, look: LOOK.glass, colour: GLASS },
      { name: 'head', geo: plain(LAMPS.head.map((sx) => headLamp(sx, zOf))), look: LOOK.head }, { name: 'tail', geo: plain(LAMPS.tail.map((sx) => tailLamp(sx, zOf))), look: LOOK.tail },
      { name: 'rubber', geo: wheel.clone().rotateY(Math.PI / 2).translate(SPARE[0], SPARE[1], zOf(SPARE[2])), look: LOOK.rubber },
    ],
    // What moves on the chassis, and the empty nodes the dials go on: { name, at, turn } and, if there is something to draw, piece.
    nodes: [...own.moving.map((m) => ({ name: m.name, at: m.at, turn: m.turn, piece: { name: m.look === LOOK.paint ? 'paint' : m.look === LOOK.cab ? 'cab' : 'works', geo: m.geo, look: m.look, ...(m.look === LOOK.paint && { colour: cfg.paint }) } })), ...own.dials],
    axles: cfg.axles.map((a, i) => ({ name: 'iron', geo: housingGeometry(a, i === 0 ? -1 : 1, cfg.track / 2), look: LOOK.iron })),
    wheel: { name: 'rubber', geo: wheel, look: LOOK.rubber },
  };
}
