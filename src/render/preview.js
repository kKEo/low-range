// A small view of one vehicle by itself, for the garage (workshop.js): it stands at rest and turns slowly. Drag to look round
// it, from underneath too; scroll to come closer.

import * as THREE from '../../vendor/three.module.js';
import { Vehicle } from '../physics/vehicle.js';
import { vehicleView } from './views.js';

const FLAT = { heightAt: () => 0, probe(x, z, out) { out[0] = 0; out[1] = 0; out[2] = 0; }, surfaceAt: () => 0, fluidAt: () => 0, propsNear: () => [] };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** Where to look from: yaw, pitch, distance, and the height looked at. */
export const VIEWS = {
  side: { name: 'Side', yaw: Math.PI / 2, pitch: 0.02, dist: 7.8, y: 0.75 },
  whole: { name: 'Whole truck', yaw: 0.65, pitch: 0.16, dist: 6.9, y: 0.75 },
  front: { name: 'Front axle', yaw: 0.35, pitch: -0.30, dist: 3.0, y: 0.45, z: 1.2 },
  rear: { name: 'Rear axle', yaw: 2.65, pitch: -0.28, dist: 3.0, y: 0.45, z: -1.3 },
  under: { name: 'Underneath', yaw: 0.9, pitch: -1.15, dist: 5.6, y: 0.45 },
  engine: { name: 'Engine bay', yaw: 0.55, pitch: 0.80, dist: 3.1, y: 1.0, z: 1.35, bonnet: true },
  cab: { name: 'Cab', yaw: Math.PI - 0.12, pitch: 0.30, dist: 0.80, y: 1.22, z: 0.50, x: 0.26, fov: 68, least: 0.35 },
};

export class Preview {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xf4f1e6, 0x8d8371, 2.4));
    for (const [c, k, x, y, z] of [[0xfff0d8, 2.6, 4, 6, 5], [0xdfe8f5, 1.5, -5, 2, -4], [0xffffff, 1.5, 1, -5, 2]]) { const l = new THREE.DirectionalLight(c, k); l.position.set(x, y, z); this.scene.add(l); }
    // The floor is seen from above only, so that the truck can be looked at from below.
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(3.4, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6a6453, roughness: 1, transparent: true, opacity: 0.6 }));
    this.scene.add(this.floor);
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.05, 60);
    this.look = new THREE.Vector3(0, 0.75, 0);
    this.holder = null; this.asked = 0; this.running = false; this.touched = false;
    this.still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.go('whole');
    let drag = false;
    canvas.addEventListener('pointerdown', (e) => { drag = true; this.touched = true; canvas.setPointerCapture(e.pointerId); });
    for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => { drag = false; });
    canvas.addEventListener('pointermove', (e) => { if (drag) { this.yaw -= e.movementX * 0.008; this.pitch = clamp(this.pitch + e.movementY * 0.006, -1.5, 1.4); } });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.dist = clamp(this.dist * Math.exp(e.deltaY * 0.001), this.least, 12); }, { passive: false });
  }

  /** Look from one of VIEWS. It keeps turning only while the whole truck is in view. */
  go(id) { const v = VIEWS[id]; this.yaw = v.yaw; this.pitch = v.pitch; this.dist = v.dist; this.look.set(v.x || 0, v.y, v.z || 0); this.touched = id !== 'whole'; this.least = v.least || 1.6; this.bonnet = !!v.bonnet; if (this.view) this.view.movers.bonnet(this.bonnet ? 1 : 0); if (this.camera.fov !== (v.fov || 32)) { this.camera.fov = v.fov || 32; this.camera.updateProjectionMatrix(); } }

  /** Show a vehicle, built. The old one stays until the new one is ready. */
  async show(cfg) {
    const ask = ++this.asked, holder = new THREE.Group(), v = new Vehicle(FLAT, cfg);
    v.chassis.py -= 0.03;   // reset puts it down from a little above
    for (const ax of v.axles) ax.body.py -= 0.03;
    const { view } = await vehicleView(holder, v);
    view.parked(); view.dials(); view.movers.bonnet(this.bonnet ? 1 : 0); view.update(false);
    if (ask !== this.asked) { this._drop(holder); return; }
    if (this.holder) this._drop(this.holder);
    this.holder = holder; this.view = view; this.scene.add(holder);
  }

  _drop(holder) { this.scene.remove(holder); holder.traverse((o) => { if (!o.isMesh) return; o.geometry.dispose(); for (const m of [].concat(o.material)) { if (m.map) m.map.dispose(); m.dispose(); } }); }

  start() {
    if (this.running) return;
    this.running = true;
    let last = performance.now();
    const frame = (now) => {
      if (!this.running) return;
      requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
      if (!w || !h) return;
      if (this.w !== w || this.h !== h) { this.w = w; this.h = h; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
      if (!this.touched && !this.still) this.yaw += dt * 0.25;
      const c = Math.cos(this.pitch), far = this.dist * Math.max(1, 1.35 / this.camera.aspect);
      this.camera.position.set(this.look.x + far * c * Math.sin(this.yaw), this.look.y + far * Math.sin(this.pitch), this.look.z + far * c * Math.cos(this.yaw));
      this.camera.lookAt(this.look);
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(frame);
  }

  stop() { this.running = false; }
}
