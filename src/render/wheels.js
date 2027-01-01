// Where each wheel of a truck is drawn: on its hub, straight or wobbling, or wherever it has rolled since it came off. The truck drawn from
// shapes (truck.js) and the one drawn from a model (modelView.js) share this.

import * as THREE from '../../vendor/three.module.js';
import { WHEEL } from '../physics/damage.js';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const WOBBLES = 0.5, MOST = 0.13;   // from this much wear on a wheel sits askew on its hub, by this many radians when it is about to come off
const _a = new Float64Array(3), _q = new THREE.Quaternion();

/**
 * Stand `node` where wheel i of vehicle v is, its axle along +X. loose: where the wheels are that came off (LooseWheels.list in loose.js), or null.
 * A wheel that is off and nowhere to be seen is not drawn.
 */
export function standWheel(node, v, i, loose) {
  const w = v.wheels[i], lost = w.off ? loose && loose[i] : null;
  node.visible = !w.off || !!lost;
  if (lost) { node.position.set(lost.px, lost.py, lost.pz); node.quaternion.set(lost.qx, lost.qy, lost.qz, lost.qw); return; }
  const b = v.axles[w.axle].body, worn = v.damage.wear(WHEEL + i);
  b.toWorld(w.lx, 0, 0, _a); node.position.set(_a[0], _a[1], _a[2]);
  node.quaternion.set(b.qx, b.qy, b.qz, b.qw).multiply(_q.setFromAxisAngle(Y, w.steer)).multiply(_q.setFromAxisAngle(X, w.angle));
  if (worn > WOBBLES) node.quaternion.multiply(_q.setFromAxisAngle(Z, MOST * (worn - WOBBLES) / (1 - WOBBLES)));   // askew in the wheel itself, so that it wobbles as it turns
}
