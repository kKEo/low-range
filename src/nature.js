// Everything alive besides the driver, as the page shows it: the undergrowth, the leaves on the trees and the
// animals, at the level of detail the driver picked. The choice is kept in the browser.

import { LEVEL, NATURE, DEFAULT_LEVEL } from './flora.js';
import { Habitat } from './habitat.js';
import { Wildlife } from './wildlife.js';
import { Undergrowth } from './render/flora.js';
import { Animals } from './render/animals.js';
import { LIFE } from './render/leaves.js';

// Kept apart for full and for light graphics, so that going light on a phone also lightens nature, until the driver asks for more.
const kept = (light) => (light ? 'low-range-nature-light' : 'low-range-nature');

/** What was picked last: { level, animals }. light: with light graphics. */
export function pickedNature(light = false) {
  const usual = light ? LEVEL.OFF : DEFAULT_LEVEL;
  try {
    const p = JSON.parse(localStorage.getItem(kept(light))), level = NATURE.findIndex((n) => n.id === p.level);
    return { level: level < 0 ? usual : level, animals: p.animals !== false };
  } catch { return { level: usual, animals: true }; }
}

export class Nature {
  /** trees: from buildTrees (render/world.js). fx: the particles that splashes are made of. light: with light graphics. */
  constructor(scene, terrain, trees, fx, light = false) {
    this.terrain = terrain; this.trees = trees; this.fx = fx;
    this.habitat = new Habitat(terrain);
    this.undergrowth = new Undergrowth(scene, this.habitat); this.wildlife = new Wildlife(this.habitat, (Math.random() * 1e9) | 0); this.animals = new Animals(scene);
    this.stale = false; this.trucks = [];
    this.level = -1; this.setLight(light);
  }

  /** Go over to what was picked for light graphics, or for full. */
  setLight(light) { this.light = light; const p = pickedNature(light); this.set(p.level, p.animals); }

  /** Draw at this level, with or without animals. Takes effect at once. */
  set(level, animals = this.on) {
    this.on = animals;
    if (level !== this.level) { this.level = level; this.undergrowth.setLevel(level); this.trees.setReal(level === LEVEL.REALISTIC); this.animals.setFine(level === LEVEL.REALISTIC); }
    if (!animals) { this.wildlife.clear(); this.animals.clear(); }
    try { localStorage.setItem(kept(this.light), JSON.stringify({ level: NATURE[level].id, animals })); } catch { /* no storage: the choice lasts for this visit */ }
  }

  /** Trees were planted or cleared, or the whole ground was changed. */
  replant() { this.stale = true; }

  /** The ground in grid rectangle rc = [ix0, iz0, ix1, iz1] changed. */
  reground(rc) { const t = this.terrain, m = (i) => i * t.cell - t.half; this.undergrowth.forget(m(rc[0]), m(rc[1]), m(rc[2]), m(rc[3])); }

  /**
   * One frame. eye: the camera's place; gaze: the way it looks; middle: what the plants are drawn round (the eye, or in the
   * editor the spot worked on). vehicles: every truck there is. dt: 0 while everything stands still.
   */
  update(dt, now, eye, gaze, middle, vehicles) {
    if (this.stale) { this.stale = false; this.habitat.refresh(); this.undergrowth.forget(); }
    LIFE.uTime.value = now;
    const T = this.trucks, press = LIFE.uPress.value; T.length = 0;
    for (const v of vehicles) T.push({ x: v.chassis.px, z: v.chassis.pz, y: v.chassis.py, heading: v.heading, speed: v.speed });
    for (let i = 0; i < press.length; i++) {   // two rounds under each of the nearest trucks, ahead and behind
      const t = T[i >> 1], s = i & 1 ? -1.1 : 1.1;
      if (t && t.y - this.terrain.heightAt(t.x, t.z) < 2.5) press[i].set(t.x + Math.sin(t.heading) * s, t.z + Math.cos(t.heading) * s, 1.25); else press[i].set(0, 0, 0);
    }
    this.undergrowth.update(middle); this.trees.update(middle);
    if (!this.on) return;
    const l = Math.hypot(gaze.x, gaze.z) || 1;
    if (dt > 0) this.wildlife.update(dt, { x: eye.x, z: eye.z, dx: gaze.x / l, dz: gaze.z / l }, T);
    for (const e of this.wildlife.events) for (let i = 0; i < 9 * e.size; i++) this.fx.emit(e.x + (Math.random() - 0.5) * 0.2, e.y + 0.02, e.z + (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 1.4, 0.8 + Math.random() * 1.6, (Math.random() - 0.5) * 1.4, 0.86, 0.92, 0.95, 0.5, 0.08, 0.6, 0.1, 9.8);
    this.wildlife.events.length = 0;
    this.animals.update(this.wildlife.animals, eye, now);
  }
}
