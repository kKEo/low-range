// The camera that follows a truck: six views, the mouse or a finger to look round, the wheel or a pinch to zoom.

import * as THREE from '../../vendor/three.module.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const CAMERAS = ['Chase', 'Driver\'s seat', 'Bonnet', 'Front axle', 'Rear axle', 'Overhead'];

const CHASE = 0, SEAT = 1, BONNET = 2, FRONT = 3, ABOVE = 5;
const GAZE = -0.34;   // from the driver's seat, a little down: the road and the dials
const tgt = new THREE.Vector3(), want = new THREE.Vector3(), tmp = new Float64Array(3);
const _q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), ACROSS = new THREE.Vector3(1, 0, 0);
const qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

export class CameraRig {
  /** blocked(): true while something else has the mouse (the editor). */
  constructor(camera, canvas, terrain, heading = 0, blocked = () => false) {
    this.camera = camera; this.terrain = terrain;
    this.mode = 0; this.eye = [0.46, 0.755, -0.2];   // the driver's eye, see TruckView.eye
    this.look = { yaw: 0, pitch: 0 };                // and where the driver's head is turned
    this.yaw = 0.6; this.pitch = 0.24; this.dist = 9; this.heading = heading;
    this.drag = -10;                 // when the mouse last turned the view, seconds
    this.pos = new THREE.Vector3(); this.ready = false;
    this.cut = true;                 // the view jumps with the next frame: nothing to blur it against. Whoever draws sets it back
    const held = new Map();          // the mouse button or the fingers on the view: pointer id -> where it is
    const apart = () => { const [a, b] = held.values(); return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)); };
    const zoom = (by) => { this.dist = clamp(this.dist * by, 4.5, 45); };
    canvas.addEventListener('pointerdown', (e) => { if (blocked()) return; held.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, (e) => { held.delete(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      const p = held.get(e.pointerId);
      if (!p || blocked()) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y, was = held.size === 2 ? apart() : 0;
      p.x = e.clientX; p.y = e.clientY;
      if (held.size > 1) { if (was) zoom(was / apart()); return; }   // two fingers: pinch to zoom
      this.drag = performance.now() / 1000;
      if (this.mode === SEAT) { this.look.yaw = clamp(this.look.yaw + dx * 0.004, -2.6, 2.6); this.look.pitch = clamp(this.look.pitch + dy * 0.003, -0.75, 0.8); return; }
      this.yaw -= dx * 0.006; this.pitch = clamp(this.pitch + dy * 0.004, -0.12, 1.35);
    });
    canvas.addEventListener('wheel', (e) => { if (blocked()) return; e.preventDefault(); zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });
  }

  /** Switch to the next view. Returns its name. */
  next() { this.mode = (this.mode + 1) % CAMERAS.length; this.ready = false; this.cut = true; this.look.yaw = this.look.pitch = 0; return CAMERAS[this.mode]; }

  /** Looking out from the driver's seat? */
  get inCab() { return this.mode === SEAT; }
  get onBonnet() { return this.mode === BONNET; }

  /** The truck was put down somewhere else: look from behind it at once, without swinging over. */
  behind(heading) { this.heading = heading; this.yaw = 0; this.ready = false; this.cut = true; }

  /** Place the camera for this frame. Behind the start card (driving false) it circles the truck slowly. */
  update(vehicle, dt, now, driving) {
    const c = vehicle.chassis, camera = this.camera, terrain = this.terrain;
    tgt.set(c.px, c.py + 0.75, c.pz);
    if (!driving) this.yaw += dt * 0.12;
    else if (now - this.drag > 2.5 && Math.abs(vehicle.speed) > 1.5) this.yaw *= Math.max(0, 1 - dt * 1.5);
    let dh = vehicle.heading - this.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    this.heading += dh * Math.min(1, dt * 3);
    const mode = driving ? this.mode : CHASE;
    camera.fov = mode === SEAT ? 76 : mode === BONNET ? 72 : 58;
    if (mode === CHASE || mode === ABOVE) {
      const pitch = mode === ABOVE ? 1.25 : this.pitch, dist = mode === ABOVE ? Math.max(this.dist * 2.4, 22) : this.dist, h = this.heading + this.yaw;
      want.set(tgt.x - Math.sin(h) * Math.cos(pitch) * dist, tgt.y + Math.sin(pitch) * dist, tgt.z - Math.cos(h) * Math.cos(pitch) * dist);
      want.y = Math.max(want.y, Math.max(terrain.heightAt(want.x, want.z), terrain.poolLevel(want.x, want.z)) + 0.7);   // over a pool too: from below, its murky water would not be there at all
      if (!this.ready) { this.pos.copy(want); this.ready = true; } else this.pos.lerp(want, 1 - Math.exp(-dt * 9));
      camera.position.copy(this.pos); camera.up.set(0, 1, 0); camera.lookAt(tgt);
    } else if (mode === SEAT) {
      if (now - this.drag > 2.5 && Math.abs(vehicle.speed) > 1.5) { const k = Math.max(0, 1 - dt * 2.5); this.look.yaw *= k; this.look.pitch *= k; }
      c.toWorld(this.eye[0], this.eye[1], this.eye[2], tmp); camera.position.set(tmp[0], tmp[1], tmp[2]);
      camera.quaternion.set(c.qx, c.qy, c.qz, c.qw).multiply(qY).multiply(_q.setFromAxisAngle(UP, this.look.yaw)).multiply(_q.setFromAxisAngle(ACROSS, GAZE + this.look.pitch));
    } else if (mode === BONNET) {
      c.toWorld(0, 0.72, 0.78, tmp); camera.position.set(tmp[0], tmp[1], tmp[2]);
      camera.quaternion.set(c.qx, c.qy, c.qz, c.qw).multiply(qY);
    } else {
      const front = mode === FRONT, b = vehicle.axles[front ? 0 : 1].body;
      c.toWorld(2.7, -0.05, front ? 4.4 : -4.6, tmp);
      camera.position.set(tmp[0], Math.max(tmp[1], Math.max(terrain.heightAt(tmp[0], tmp[2]), terrain.poolLevel(tmp[0], tmp[2])) + 0.25), tmp[2]);
      camera.up.set(0, 1, 0); camera.lookAt(b.px, b.py + 0.15, b.pz);
    }
    camera.updateProjectionMatrix();
  }
}
