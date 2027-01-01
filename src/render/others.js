// The other drivers' trucks on this page. Each is a vehicle that is never stepped here: its poses come from
// that driver's page (together.js), and it is drawn like this page's own truck, with a name over it.

import * as THREE from '../../vendor/three.module.js';
import { Vehicle } from '../physics/vehicle.js';
import { Ghost, DELAY, checkDamage, applyDamage } from '../together.js';
import { LooseWheels } from '../loose.js';
import { vehicleView } from './views.js';
import { Coat } from './dirt.js';

function nameTag(text) {
  const c = document.createElement('canvas'); c.width = 384; c.height = 80;
  const g = c.getContext('2d');
  g.font = '600 38px "Saira Condensed", "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = Math.min(372, g.measureText(text).width + 36);
  g.fillStyle = 'rgba(22, 21, 18, 0.62)'; g.fillRect((384 - w) / 2, 10, w, 60);
  g.fillStyle = '#ece5d0'; g.fillText(text, 192, 42, 348);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
  tag.scale.set(3.6, 0.75, 1);
  return tag;
}

/** Draw a truck see-through, or as it was. The trucks share their materials, so it gets thin copies of its own. */
function seeThrough(o, on) {
  o.tag.visible = !on;
  const thin = o.thins || (o.thins = new Map()), copy = (m) => { if (!thin.has(m)) { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.transparent = true; c.opacity = (m.opacity ?? 1) * 0.22; c.depthWrite = false; thin.set(m, c); } return thin.get(m); };
  o.holder.traverse((n) => {
    if (!n.material || n === o.tag) return;
    if (on) { n.userData.solid = n.material; n.material = Array.isArray(n.material) ? n.material.map(copy) : copy(n.material); } else if (n.userData.solid) { n.material = n.userData.solid; n.userData.solid = null; }
  });
}

export class Others {
  /** loadCfg(carId, kit): resolves the config of a vehicle by its id, with its upgrades (the stock truck for one this page does not have). */
  constructor(scene, terrain, loadCfg) { this.scene = scene; this.terrain = terrain; this.loadCfg = loadCfg; this.list = new Map(); this.fade = 0; this.adjust = null; }

  get size() { return this.list.size; }
  /** The trucks there are to see just now. */
  vehicles() { return [...this.list.values()].filter((o) => o.ghost && o.holder.visible).map((o) => o.ghost.v); }
  names() { return [...this.list.values()].map((o) => o.name); }
  /** Where driver `id`'s truck is drawn: { x, y, z }, or null while it is not. */
  at(id) { const o = this.list.get(id); if (!o || !o.ghost || !o.holder.visible) return null; const c = o.ghost.v.chassis; return { x: c.px, y: c.py, z: c.pz }; }

  /** Someone is on this track: { id, name, car, kit, d }, d: how worn their truck is, if it is. Their truck appears once its first poses have come. */
  async add(peer) {
    const o = { name: peer.name, car: peer.car, ghost: null, view: null, holder: new THREE.Group(), early: [], worn: checkDamage(peer.d) || [], news: [] };
    this.list.set(peer.id, o);
    const cfg = await this.loadCfg(peer.car, peer.kit || ''), vehicle = new Vehicle(this.terrain, cfg);
    if (this.list.get(peer.id) !== o) return;   // gone again meanwhile
    o.view = (await vehicleView(o.holder, vehicle)).view;
    o.coat = new Coat(vehicle, o.view); o.tag = nameTag(peer.name); o.holder.add(o.tag);
    o.ghost = new Ghost(vehicle); o.loose = new LooseWheels(vehicle); o.view.loose = o.loose.list; applyDamage(vehicle, o.worn);
    for (const [p, at] of o.early) o.ghost.push(p, at);
    o.early = null; o.holder.visible = false;
    if (this.list.get(peer.id) === o) this.scene.add(o.holder);
  }

  remove(id) {
    const o = this.list.get(id);
    if (!o) return null;
    this.list.delete(id); this.scene.remove(o.holder);
    return o;
  }

  clear() { for (const id of [...this.list.keys()]) this.remove(id); }

  /** A pose came for driver `id`. now: seconds on this page's clock. */
  pose(id, p, now) {
    const o = this.list.get(id);
    if (!o) return;
    if (o.ghost) o.ghost.push(p, now); else if (o.early.length < 40) o.early.push([p, now]);
  }

  /**
   * Driver `id`'s truck is worn like this now: see packDamage in together.js. It is seen when the truck is drawn where it was then (DELAY), or a wheel would
   * come off ahead of the rock. now: seconds on this page's clock.
   */
  damage(id, d, now) {
    const o = this.list.get(id);
    if (!o || !checkDamage(d)) return;
    if (o.ghost) o.news.push({ d, at: now + DELAY, spin: o.ghost.v.wheels.map((w) => w.omega) }); else o.worn = d;   // one that is not drawn yet gets it then
  }

  /**
   * Place every truck for this frame. eye: where the camera is, to leave out what cannot be made out from there.
   * adjust(id, vehicle, dt), if set, may move a truck on before it is drawn (see predict.js). dt: seconds since it was last drawn (see Ghost).
   * own: this page's chassis. With `fade` set, a truck nearer to it than that is drawn see-through and without its name.
   */
  update(now, eye, own = null) {
    for (const [id, o] of this.list) {
      if (!o.ghost) continue;
      const on = o.ghost.apply(now);
      while (o.news.length && (!on || now >= o.news[0].at)) {
        const { d, spin } = o.news.shift(), { wheels } = o.ghost.v, off = wheels.map((w) => w.off);
        applyDamage(o.ghost.v, d);
        wheels.forEach((w, i) => { if (w.off && !off[i]) w.omega = spin[i]; });   // one that is off turns no more on its truck, but it rolls away as fast as it went
      }
      o.holder.visible = on;
      if (!on) continue;
      if (this.adjust) this.adjust(id, o.ghost.v, o.ghost.dt);
      o.loose.update(Math.min(o.ghost.dt, 0.1)); o.view.update(o.ghost.braking); o.coat.update(this.terrain, o.ghost.dt);
      const c = o.ghost.v.chassis;
      o.view.near(!eye || Math.hypot(eye.x - c.px, eye.y - c.py, eye.z - c.pz) < 30);
      o.tag.position.set(c.px, c.py + 2.1, c.pz);
      const thin = !!own && this.fade > 0 && Math.hypot(own.px - c.px, own.pz - c.pz) < this.fade;
      if (thin !== !!o.thin) { o.thin = thin; seeThrough(o, thin); }
    }
  }
}
