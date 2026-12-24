// Draws the animals of wildlife.js: gives each one a skin (creatures.js), and moves its bones by what it is doing.

import * as THREE from '../../vendor/three.module.js';
import { buildCreature, variants } from './creatures.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
const SMALLEST = 0.0032;   // an animal that looks smaller than this (its size over its distance) is left out
const SHADOW = 45;         // metres

/** Short hairs, all lying one way. */
function furTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); let s = 77; const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  g.fillStyle = '#f0f0f0'; g.fillRect(0, 0, 256, 256); g.lineCap = 'round';
  for (let i = 0; i < 5200; i++) { const x = r() * 256, y = r() * 256, l = 8 + r() * 16, v = 165 + r() * 90 | 0; g.strokeStyle = `rgba(${v},${v},${v},0.5)`; g.lineWidth = 0.8 + r(); for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + (r() - 0.5) * 6, y + oy - l); g.stroke(); } }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** One animal's body: a skinned mesh, and its bones by name. */
class Body {
  constructor(made, material) {
    const bones = made.bones.map((b) => { const o = new THREE.Bone(); o.name = b.name; return o; });
    this.b = {}; this.made = made;
    this.mesh = new THREE.SkinnedMesh(made.geometry, material);
    made.bones.forEach((b, i) => {
      const up = b.parent < 0 ? [0, 0, 0] : made.bones[b.parent].at;
      bones[i].position.set(b.at[0] - up[0], b.at[1] - up[1], b.at[2] - up[2]);
      (b.parent < 0 ? this.mesh : bones[b.parent]).add(bones[i]);
      this.b[b.name] = bones[i];
    });
    this.rest = bones[0].position.y;
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(bones));
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.6, 0), 2.2);   // wide enough for any pose
    this.mesh.rotation.order = 'YXZ';
  }

  /** Take the pose of animal `a` (see Animal in wildlife.js). */
  pose(a, time) {
    const m = this.mesh, b = this.b, k = a.scale * a.spec.size;
    m.position.set(a.x, a.y, a.z); m.rotation.set(-a.pitch, a.heading, a.roll); m.scale.setScalar(k * Math.min(1, 0.05 + a.age * 2));
    if (this.made.fins) { const w = 0.10 + Math.min(0.22, a.speed * 0.1), g = a.gait; b.front.rotation.y = Math.sin(g) * w * 0.5; b.mid.rotation.y = Math.sin(g - 1) * w * 1.3; b.tail.rotation.y = Math.sin(g - 2) * w * 2.2; return; }
    if (this.made.wings) this._bird(a, time); else this._legs(a, time);
  }

  _legs(a, time) {
    const b = this.b, s = a.spec, g = a.gait, run = this.made.hops ? 1 : clamp((a.speed - s.walk * 1.7) / (s.run * 0.4), 0, 1), go = clamp(a.speed / (s.walk * 0.7), 0, 1), idle = 1 - go, breath = Math.sin(time * 1.7 + a.look * 9) * 0.012;
    // At a walk each foot has its own beat; at a run the hind feet push together, then the fore feet land.
    const feet = [['fl', 0.25, 0.55], ['fr', 0.75, 0.64], ['bl', 0, 0], ['br', 0.5, 0.08]], reach = go * lerp(0.40, 0.78, run);
    for (const [name, walk, gallop] of feet) {
      const p = g + lerp(walk, gallop, run) * TAU, swing = Math.sin(p) * reach, lift = Math.max(0, Math.cos(p)) * go, front = name[0] === 'f';
      b[name + 0].rotation.x = -swing + (front ? -0.25 : 0.15) * lift; b[name + 1].rotation.x = (front ? -0.35 : 0.75) * lift * lerp(0.7, 1.2, run); b[name + 2].rotation.x = (front ? 1.15 : -0.85) * lift * lerp(0.7, 1.15, run);
    }
    const bound = Math.sin(g + 0.6) * run * go;
    b.hip.rotation.x = bound * 0.13; b.chest.rotation.x = -bound * 0.2; b.hip.position.y = this.rest + (Math.abs(Math.sin(g)) * 0.02 * (1 - run) + (0.05 + 0.07 * Math.sin(g + 2.2)) * run) * go + breath * 0.3;
    // Feeding: the neck goes down until the nose is at the ground, and the head works there. Looking up, it turns now and then.
    const f = a.feed * a.feed * (3 - 2 * a.feed) * idle, gaze = (1 - f) * idle * Math.sin(time * 0.45 + a.look * 20) * Math.sin(time * 0.23 + a.look * 7) * 0.9;
    b.neck.rotation.set(this.made.feed * f + 0.25 * run * go + Math.sin(g * 2) * 0.05 * go * (1 - run) + breath, gaze * 0.5, 0); b.head.rotation.set(-this.made.feed * 0.35 * f + Math.sin(time * 5 + a.look * 9) * 0.05 * f - 0.2 * run * go, gaze * 0.6, 0);
    if (this.made.short) b.chest.rotation.x += f * Math.min(0.3, this.made.short * 0.7);
    b.tail.rotation.set(-0.7 * run * go + 0.05, Math.sin(time * (1.5 + 3 * idle) + a.look * 30) * 0.22 * (1 - run), 0);
  }

  _bird(a, time) {
    const b = this.b, air = a.air, spread = Math.max(0.001, air), beat = Math.sin(a.flap) * (1 - a.glide), small = a.spec.size < 0.3;
    for (const [n, s] of [['l', 1], ['r', -1]]) {
      const w = b['wing' + n], h = b['hand' + n], f = b['fold' + n];
      w.scale.setScalar(spread); w.rotation.set(0, s * (1 - air) * 1.2, s * (beat * (small ? 1.0 : 0.72) + 0.10 + a.glide * 0.06)); h.rotation.set(0, s * a.glide * -0.12, s * (Math.sin(a.flap - 1.1) * 0.55 * (1 - a.glide) + a.glide * 0.10));
      f.scale.setScalar(Math.max(0.001, 1 - air));
    }
    const f = a.feed * (1 - air), peck = f * (0.75 + 0.25 * Math.sin(time * 6 + a.look * 9)), gaze = (1 - f) * (1 - air) * Math.sin(Math.floor(time * 0.8 + a.look * 7) * 2.4) * 0.6;
    // In the air the body lies level and the legs trail; the neck of a heron is drawn in.
    const long = a.spec.id === 'heron', tilt = long ? 0.5 : a.spec.id === 'duck' ? 0 : 0.3;
    b.body.rotation.x = air * tilt + peck * (a.spec.way === 'floats' ? 0 : 0.35); b.body.position.y = this.rest + (1 - air) * Math.abs(Math.sin(a.gait)) * 0.02 - air * beat * 0.05;
    b.neck.rotation.set(peck * this.made.neckFeed - air * (long ? 0.25 : 0), 0, 0); b.head.rotation.set(-b.body.rotation.x - b.neck.rotation.x + peck * 1.0, gaze, 0);
    b.tail.rotation.x = air * -0.05;
    if (b.legl) { const step = Math.sin(a.gait) * 0.5 * clamp(a.speed * 4, 0, 1) * (1 - air), back = air * (long ? 1.25 : 1.5); b.legl.rotation.x = back - b.body.rotation.x * (1 - air) + step; b.legr.rotation.x = back - b.body.rotation.x * (1 - air) - step; }
  }
}

export class Animals {
  constructor(scene) {
    this.group = new THREE.Group(); scene.add(this.group);
    this.fine = false; this.made = new Map(); this.bodies = new Map(); this.spare = new Map(); this.mats = [null, null];
  }

  _material() {
    const i = this.fine ? 1 : 0;
    return this.mats[i] ||= this.fine ? new THREE.MeshStandardMaterial({ vertexColors: true, map: furTexture(), color: 0xdcdcdc, roughness: 0.85, metalness: 0, side: THREE.DoubleSide })
      : new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  }

  /** The finer make, or the plain one. */
  setFine(fine) {
    if (fine === this.fine) return;
    this.clear(); this.fine = fine;
    for (const list of this.spare.values()) for (const b of list) b.mesh.skeleton.dispose();
    this.spare.clear();
  }

  clear() { for (const a of [...this.bodies.keys()]) this._release(a); }

  _release(a) {
    const b = this.bodies.get(a); this.bodies.delete(a); this.group.remove(b.mesh);
    if (!this.spare.has(b.key)) this.spare.set(b.key, []);
    this.spare.get(b.key).push(b);
  }

  _body(a) {
    const id = a.spec.id, v = Math.floor(a.look * 0.999 * variants(id)), key = `${id}/${v}/${this.fine}`, old = this.spare.get(key);
    let b = old && old.pop();
    if (!b) {
      if (!this.made.has(key)) this.made.set(key, buildCreature(id, this.fine, v));
      b = new Body(this.made.get(key), this._material()); b.key = key; b.mesh.name = id;
    }
    this.bodies.set(a, b); this.group.add(b.mesh);
    return b;
  }

  /** Draw the animals as they are now, seen from `eye`. */
  update(list, eye, time) {
    const live = new Set(list);
    for (const a of [...this.bodies.keys()]) if (!live.has(a)) this._release(a);
    for (const a of list) {
      const b = this.bodies.get(a) || this._body(a), d = Math.hypot(a.x - eye.x, a.y - eye.y, a.z - eye.z), on = a.spec.size * (a.air > 0.5 ? 2 : 1) / d > SMALLEST;
      b.mesh.visible = on;
      if (!on) continue;
      b.mesh.castShadow = d < SHADOW;
      b.pose(a, time);
    }
  }
}
