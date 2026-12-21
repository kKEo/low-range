// The camera that follows a truck: five views, the mouse to look round and the wheel to zoom.

import * as THREE from '../../vendor/three.module.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const CAMERAS = ['Chase', 'Bonnet', 'Front axle', 'Rear axle', 'Overhead'];

const tgt = new THREE.Vector3(), want = new THREE.Vector3(), tmp = new Float64Array(3);
const qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

export class CameraRig {
  /** blocked(): true while something else has the mouse (the editor). */
  constructor(camera, canvas, terrain, heading = 0, blocked = () => false) {
    this.camera = camera; this.terrain = terrain;
    this.mode = 0;
    this.yaw = 0.6; this.pitch = 0.24; this.dist = 9; this.heading = heading;
    this.drag = -10;                 // when the mouse last turned the view, seconds
    this.pos = new THREE.Vector3(); this.ready = false;
    let dragging = false;
    canvas.addEventListener('pointerdown', (e) => { if (blocked()) return; dragging = true; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointerup', () => { dragging = false; });
    canvas.addEventListener('pointercancel', () => { dragging = false; });
    canvas.addEventListener('pointermove', (e) => { if (!dragging || blocked()) return; this.yaw -= e.movementX * 0.006; this.pitch = clamp(this.pitch + e.movementY * 0.004, -0.12, 1.35); this.drag = performance.now() / 1000; });
    canvas.addEventListener('wheel', (e) => { if (blocked()) return; e.preventDefault(); this.dist = clamp(this.dist * Math.exp(e.deltaY * 0.001), 4.5, 45); }, { passive: false });
  }

  /** Switch to the next view. Returns its name. */
  next() { this.mode = (this.mode + 1) % CAMERAS.length; this.ready = false; return CAMERAS[this.mode]; }

  /** The truck was put down somewhere else: look from behind it at once, without swinging over. */
  behind(heading) { this.heading = heading; this.yaw = 0; this.ready = false; }

  /** Place the camera for this frame. Behind the start card (driving false) it circles the truck slowly. */
  update(vehicle, dt, now, driving) {
    const c = vehicle.chassis, camera = this.camera, terrain = this.terrain;
    tgt.set(c.px, c.py + 0.75, c.pz);
    if (!driving) this.yaw += dt * 0.12;
    else if (now - this.drag > 2.5 && Math.abs(vehicle.speed) > 1.5) this.yaw *= Math.max(0, 1 - dt * 1.5);
    let dh = vehicle.heading - this.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    this.heading += dh * Math.min(1, dt * 3);
    const mode = driving ? this.mode : 0;
    camera.fov = mode === 1 ? 72 : 58;
    if (mode === 0 || mode === 4) {
      const pitch = mode === 4 ? 1.25 : this.pitch, dist = mode === 4 ? Math.max(this.dist * 2.4, 22) : this.dist, h = this.heading + this.yaw;
      want.set(tgt.x - Math.sin(h) * Math.cos(pitch) * dist, tgt.y + Math.sin(pitch) * dist, tgt.z - Math.cos(h) * Math.cos(pitch) * dist);
      want.y = Math.max(want.y, terrain.heightAt(want.x, want.z) + 0.7);
      if (!this.ready) { this.pos.copy(want); this.ready = true; } else this.pos.lerp(want, 1 - Math.exp(-dt * 9));
      camera.position.copy(this.pos); camera.up.set(0, 1, 0); camera.lookAt(tgt);
    } else if (mode === 1) {
      c.toWorld(0, 0.72, 0.78, tmp); camera.position.set(tmp[0], tmp[1], tmp[2]);
      camera.quaternion.set(c.qx, c.qy, c.qz, c.qw).multiply(qY);
    } else {
      const front = mode === 2, b = vehicle.axles[front ? 0 : 1].body;
      c.toWorld(2.7, -0.05, front ? 4.4 : -4.6, tmp);
      camera.position.set(tmp[0], Math.max(tmp[1], terrain.heightAt(tmp[0], tmp[2]) + 0.25), tmp[2]);
      camera.up.set(0, 1, 0); camera.lookAt(b.px, b.py + 0.15, b.pz);
    }
    camera.updateProjectionMatrix();
  }
}
