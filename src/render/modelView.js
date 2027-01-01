// A truck drawn from a model. The rig pins the model's named parts to the physics bodies every frame: the
// body to the chassis, each axle housing to its axle, each wheel to its hub. The brackets and what
// stretches between chassis and axle (see suspension.js) are still drawn from the physics points, as on the
// built-in truck, so what moves on screen is the simulated mechanism. See src/model.js for the names a model uses.

import * as THREE from '../../vendor/three.module.js';
import { RIG } from '../model.js';
import { LOOK, BRAKING } from './truck.js';
import { Suspension, fitOf } from './suspension.js';
import { Movers, MOVING } from './movers.js';
import { standWheel } from './wheels.js';
import { Wreck, shellOf } from './dents.js';
import { Instruments } from './instruments.js';
import { driverEye } from './cab.js';
import { Driver } from './driver.js';

const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

export class ModelView {
  /** root: the model as loaded (see models.js). Throws an Error that says what to do when a part is missing. */
  constructor(scene, vehicle, root) {
    this.v = vehicle; this.loose = null;   // see TruckView
    const cfg = vehicle.cfg;
    root.updateMatrixWorld(true);
    // Take a part out of the model and stand it in the scene by itself, remembering how it was turned at rest.
    const take = (name) => {
      const node = root.getObjectByName(name);
      if (!node) throw new Error(`The model has no part named "${name}". Name its parts ${[RIG.body, ...RIG.axles, ...RIG.wheels].join(', ')}.`);
      node.matrixWorld.decompose(_p, _q, _s);
      return { node, rest: _q.clone(), scale: _s.clone() };
    };
    const parts = [RIG.body, ...RIG.axles, ...RIG.wheels].map(take);
    for (const p of parts) { p.node.removeFromParent(); p.node.scale.copy(p.scale); scene.add(p.node); }
    [this.body, ...this.rest] = parts;
    this.axles = this.rest.slice(0, RIG.axles.length); this.wheels = this.rest.slice(RIG.axles.length);

    // Bigger tyres than the model was made with: its wheels are drawn larger to match.
    if (fitOf(cfg).tyres !== '32') for (const p of this.wheels) {
      const turned = p.node.quaternion.clone(); p.node.quaternion.identity(); p.node.position.set(0, 0, 0); p.node.updateMatrixWorld(true);
      const size = new THREE.Box3().setFromObject(p.node).getSize(new THREE.Vector3()), up = 2 * cfg.tire.radius / Math.max(size.y, size.z);
      p.node.scale.set(p.scale.x * cfg.tire.width / size.x, p.scale.y * up, p.scale.z * up); p.node.quaternion.copy(turned);
    }

    // The vehicle's colours go onto the materials named "paint" and "roof"; "tail" glows under braking.
    const own = new Map(), mine = (m) => { if (!own.has(m)) own.set(m, m.clone()); return own.get(m); };
    this.tail = []; this.glass = new Map(); this.works = [];
    for (const p of parts) p.node.traverse((o) => {
      if (!o.isMesh) return;
      const named = (m) => {
        if (m.name === 'paint' || m.name === 'roof') { const c = mine(m); c.color.setHex(m.name === 'paint' ? cfg.paint : cfg.roof); return c; }
        if (m.name === 'tail') { const c = mine(m); if (!this.tail.includes(c)) this.tail.push(c); return c; }
        if (m.name === 'glass' && m.transparent) { const c = mine(m); if (!this.glass.has(c)) this.glass.set(c, c.opacity); return c; }
        return m;
      };
      o.material = Array.isArray(o.material) ? o.material.map(named) : named(o.material);
      if (o.material.name === 'works' && o.parent === this.body.node) this.works.push(o);   // engine, gearbox and exhaust
      const glass = [].concat(o.material).some((m) => m.name === 'glass' || m.transparent);
      o.castShadow = !glass && ![].concat(o.material).some((m) => m.name === 'works' || m.name === 'cab'); o.receiveShadow = !glass;
    });
    this.glow = this.tail.map((m) => m.emissiveIntensity);
    this.suspension = new Suspension(scene, vehicle);
    this.movers = new Movers(vehicle, (name) => this.body.node.getObjectByName(name));
    // What moves in the cab keeps its shape, see TruckView.
    this.wreck = new Wreck(vehicle, shellOf(this.body.node, this.body.rest, (o) => (o.name !== 'bonnet' && MOVING.includes(o.name))), this.movers, () => this.glass.keys());
    // The driver is not part of the model. One that has no steering wheel to hold has no cab to sit in either.
    this.driver = this.body.node.getObjectByName('steering_wheel') ? new Driver(vehicle, this.movers) : null;
    if (this.driver) { this.driver.group.quaternion.copy(this.body.rest).invert(); this.body.node.add(this.driver.group); }
  }

  /** See TruckView. */
  pieces() { return { body: [this.body.node, ...this.axles.map((p) => p.node), this.suspension.root], wheels: this.wheels.map((p) => p.node) }; }
  get bare() { const all = new Set(); if (this.driver) this.driver.group.traverse((o) => all.add(o)); return all; }

  /** Light up the dashboard, if the model has places for the dials. Returns whether it has. */
  dials() { this.instruments ||= new Instruments(this.v, (name) => this.body.node.getObjectByName(name)); return this.instruments.fitted; }
  /** Where the driver's eyes are, in chassis coordinates. */
  get eye() { return driverEye(this.v.cfg); }
  near(on) { if (this.driver) this.driver.group.visible = on; }
  /** From the driver's seat the glass is clear; from outside it is as the model has it. */
  seated(on) { for (const [m, was] of this.glass) m.opacity = on ? Math.min(was, 0.10) : was; if (this.driver) this.driver.seated(on); }
  /** Leave the seat empty: a truck that stands in the garage. */
  parked() { if (this.driver) this.driver.group.removeFromParent(); }

  /** See TruckView. */
  plain(on) { this.suspension.shadows(!on); }
  belly(on) { for (const o of this.works) o.visible = on; }

  update(braking) {
    const v = this.v, c = v.chassis, set = (part, b) => part.node.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    this.body.node.position.set(c.px, c.py, c.pz); set(this.body, c).multiply(this.body.rest);
    v.axles.forEach((ax, i) => { const b = ax.body, p = this.axles[i]; p.node.position.set(b.px, b.py, b.pz); set(p, b).multiply(p.rest); });
    this.wheels.forEach((p, i) => { standWheel(p.node, v, i, this.loose); p.node.quaternion.multiply(p.rest); });
    this.suspension.update(); this.movers.update(); this.wreck.update(); if (this.driver) this.driver.update();
    if (this.instruments) this.instruments.update();
    const k = braking ? BRAKING / LOOK.tail.emissiveIntensity : 1;
    this.tail.forEach((m, i) => { m.emissiveIntensity = this.glow[i] * k; });
  }
}
