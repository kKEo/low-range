// The animals about the truck: which there are, and what each one is doing. They are put down out of sight in
// country that suits them (fauna.js, habitat.js), feed, wander and keep together, look up when a truck comes
// near and make off when it comes nearer, and are taken away again once it has left them behind.
//
// The animals are for show. They are no part of the world the truck drives in (world.js): nothing here touches
// the physics, so a run is the same with them or without, and each page of a shared track has its own. They
// always get out of a truck's way. No drawing, so the tests run it under Node; render/animals.js draws them.

import { SPECIES } from './fauna.js';
import { reach } from './habitat.js';

const TAU = Math.PI * 2, GRAVITY = 9.81;
const NEW = 190, GONE = 250;            // how far off animals are put down at most, and from where on they are taken away, metres
const HIDDEN = 65, SEEN = 135;          // the nearest they are put down: behind the viewer's back, and in plain view
const TRUCK = [1.35, 2.7];              // half the width and length kept clear around a truck
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => a - TAU * Math.round(a / TAU);
const random = (seed) => { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/**
 * One animal. What the drawing reads:
 *   x, y, z, heading     where it stands (its feet; the middle of a fish or a flying bird) and which way it faces
 *   pitch, roll          how it leans, radians: with the ground, or in a turn
 *   speed, gait          how fast it goes, and how far through its stride it is, radians (it grows with the way covered)
 *   feed                 0 head up .. 1 head down
 *   air                  0 on the ground or the water, wings folded .. 1 flying
 *   flap                 the wing beat, radians; glide: 0 beating .. 1 wings held still
 */
class Animal {
  constructor(kind, spec, rnd) {
    this.kind = kind; this.spec = spec; this.scale = 0.88 + rnd() * 0.24; this.look = rnd();
    this.x = 0; this.y = 0; this.z = 0; this.heading = rnd() * TAU; this.pitch = 0; this.roll = 0;
    this.speed = 0; this.gait = rnd() * TAU; this.feed = 0; this.air = 0; this.flap = rnd() * TAU; this.glide = 0;
    this.doing = 'feed'; this.timer = rnd() * 6; this.tx = 0; this.tz = 0; this.leader = null; this.blocked = 0;
    this.ox = 0; this.oz = 0; this.vy = 0; this.escape = 0; this.tree = null; this.perched = false; this.level = 0; this.age = 0;
  }
}

export class Wildlife {
  /** habitat: see habitat.js. seed: the same seed and the same frames give the same animals. */
  constructor(habitat, seed = 7) {
    this.h = habitat; this.t = habitat.t; this.rnd = random(seed);
    this.animals = []; this.count = SPECIES.map(() => 0); this.wait = 0; this.first = true;
    this.events = [];   // what the drawing shows besides the animals: { type: 'splash', x, y, z, size }
    this._c = {}; this._p = new Float64Array(3);
  }

  clear() { this.animals.length = 0; this.count.fill(0); this.first = true; this.events.length = 0; }

  /**
   * Move everything on by dt seconds.
   * viewer: { x, z, dx, dz }, where the camera is and which way it looks along the ground.
   * trucks: [{ x, z, heading, speed }], every truck there is.
   */
  update(dt, viewer, trucks) {
    if (!this.h.wild) { if (this.animals.length) this.clear(); return; }
    dt = Math.min(dt, 0.1);
    this.wait -= dt;
    if (this.first) { this.first = false; for (let i = 0; i < 160; i++) this._settle(viewer, 30); } else if (this.wait <= 0) { this.wait = 0.25; for (let i = 0; i < 3; i++) this._settle(viewer, 0); }
    const A = this.animals;
    for (let i = A.length - 1; i >= 0; i--) {
      const a = A[i];
      if (Math.hypot(a.x - viewer.x, a.z - viewer.z) > GONE) { this._remove(i); continue; }
      a.age += dt; a.timer -= dt;
      const way = a.spec.way;
      if (way === 'walks') this._walk(a, dt, trucks); else if (way === 'swims') this._swim(a, dt, trucks); else this._fly(a, dt, trucks);
    }
  }

  _remove(i) {
    const [a] = this.animals.splice(i, 1);
    this.count[a.kind]--;
    let heir = null;   // the others of its group follow one of their own
    for (const b of this.animals) if (b.leader === a) { b.leader = heir; if (!heir) heir = b; }
  }

  // --- putting animals down ---------------------------------------------------------------------------

  /** Try one spot for a new group. near: the nearest it may be, for the first animals of all (0: out of sight only). */
  _settle(viewer, near) {
    const rnd = this.rnd, r = Math.sqrt(rnd()) * NEW, a = rnd() * TAU, x = viewer.x + Math.cos(a) * r, z = viewer.z + Math.sin(a) * r;
    const ahead = (x - viewer.x) * viewer.dx + (z - viewer.z) * viewer.dz > r * 0.4;
    if (r < (near || (ahead ? SEEN : HIDDEN))) return;
    const c = this._country(x, z);
    if (!c) return;
    let sum = 0; for (let k = 0; k < SPECIES.length; k++) sum += this._wish(k, c);
    let pick = rnd() * Math.max(sum, 2.2);   // country that few animals like stays emptier
    for (let k = 0; k < SPECIES.length; k++) { pick -= this._wish(k, c); if (pick < 0) { this._group(k, x, z); return; } }
  }

  _country(x, z) {
    const lim = reach(this.t) - 3;
    if (Math.abs(x) > lim || Math.abs(z) > lim) return null;
    return this.h.at(x, z, this._c);
  }

  _wish(k, c) {
    const s = SPECIES[k];
    if (this.count[k] >= s.most || !this._suits(s, c)) return 0;
    return s.homes[c.country] * (1 - this.count[k] / s.most);
  }

  /** May this kind be put down on, or wander to, such a spot? */
  _suits(s, c) {
    if (!(s.homes[c.country] > 0)) return false;
    if (c.country === 'water') return c.depth > (s.deep || 0);
    return s.way === 'soars' || c.slope <= s.steep;
  }

  /** May it walk there at all, if only to get across or away? */
  _passable(s, x, z) {
    const lim = reach(this.t);
    if (Math.abs(x) > lim || Math.abs(z) > lim) return false;
    const c = this.h.at(x, z, this._c);
    if (c.depth > 0) return s.way === 'walks' || s.way === 'flies' ? c.depth <= (s.wade || 0) : c.country === 'water' && c.depth > (s.deep || 0) * 0.7;
    return (s.way === 'walks' || s.way === 'flies') && c.slope <= s.steep * 1.25;
  }

  _group(kind, x, z) {
    const s = SPECIES[kind], rnd = this.rnd, n = Math.min(s.most - this.count[kind], s.group[0] + Math.floor(rnd() * (s.group[1] - s.group[0] + 1)));
    let leader = null;
    for (let i = 0; i < n; i++) {
      const a = new Animal(kind, s, rnd), far = i ? (1 + rnd() * 3.5) * (0.6 + s.size) : 0, w = rnd() * TAU, ax = x + Math.cos(w) * far, az = z + Math.sin(w) * far;
      const c = this._country(ax, az);
      if (!c || !this._suits(s, c)) continue;
      a.x = ax; a.z = az; a.y = c.y; a.tx = ax; a.tz = az; a.leader = leader; a.ox = (rnd() - 0.5) * (2 + 5 * s.size); a.oz = (rnd() - 0.5) * (2 + 5 * s.size);
      if (s.way === 'swims') { a.level = 0.25 + rnd() * 0.55; a.y = this._waterY(c.y, a.level); a.doing = 'wander'; }
      if (s.way === 'floats') a.y = this.t.waterY;
      if (s.way === 'soars') { a.air = 1; a.glide = 1; a.y = c.y + s.cruise * (0.8 + rnd() * 0.5); a.doing = 'soar'; a.speed = s.walk; a.ox = x; a.oz = z; a.level = 22 + rnd() * 22; }
      if (!leader) leader = a;
      this.animals.push(a); this.count[kind]++;
    }
  }

  // --- what they all do -------------------------------------------------------------------------------

  /** The truck that bothers it most: how near it seems (a moving one seems nearer), kept in this.from. */
  _nearest(a, trucks) {
    let best = Infinity; this.from = null;
    for (const t of trucks) {
      const d = Math.hypot(t.x - a.x, t.z - a.z) / (1 + Math.min(1, Math.abs(t.speed) * 0.05));
      if (d < best) { best = d; this.from = t; }
    }
    return best;
  }

  /** Turn towards a heading as fast as it can. Returns how far off it still is. */
  _turn(a, want, dt, rate = a.spec.turn) {
    const e = wrap(want - a.heading), step = clamp(e, -rate * dt, rate * dt);
    a.heading = wrap(a.heading + step);
    return e - step;
  }

  /** Never inside a truck: whatever is about to be under one jumps aside. */
  _clear(a, trucks) {
    const r = a.spec.size * 0.5;
    for (const t of trucks) {
      const dx = a.x - t.x, dz = a.z - t.z;
      if (dx * dx + dz * dz > 16) continue;
      const s = Math.sin(t.heading), c = Math.cos(t.heading), side = dx * c - dz * s, along = dx * s + dz * c, w = TRUCK[0] + r, l = TRUCK[1] + r;
      if (Math.abs(side) >= w || Math.abs(along) >= l) continue;
      const out = (side < 0 ? -w : w) - side;
      a.x += c * out; a.z -= s * out;
      return true;
    }
    return false;
  }

  /** Make off, and take the group along. */
  _alarm(a) {
    const lead = a.leader || a;
    for (const b of this.animals) if ((b === lead || b.leader === lead) && b.doing !== 'flee' && Math.hypot(b.x - a.x, b.z - a.z) < 30) { b.doing = 'flee'; b.timer = 2.5 + this.rnd() * 2; b.blocked = 0; }
    a.doing = 'flee'; a.timer = 2.5 + this.rnd() * 2;
  }

  /** Somewhere near that suits it: sets tx, tz. Followers keep to their leader. */
  _wander(a, near, far) {
    const rnd = this.rnd;
    if (a.leader) { a.tx = a.leader.tx + a.ox; a.tz = a.leader.tz + a.oz; return true; }
    for (let i = 0; i < 6; i++) {
      const w = rnd() * TAU, d = near + rnd() * (far - near), x = a.x + Math.cos(w) * d, z = a.z + Math.sin(w) * d, c = this._country(x, z);
      if (c && this._suits(a.spec, c)) { a.tx = x; a.tz = z; return true; }
    }
    return false;
  }

  // --- on foot ----------------------------------------------------------------------------------------

  _walk(a, dt, trucks) {
    const s = a.spec, rnd = this.rnd, seems = this._nearest(a, trucks), from = this.from;
    if (seems < s.shy) { if (a.doing !== 'flee') this._alarm(a); a.timer = Math.max(a.timer, 1.5); }
    else if (seems < s.wary && a.doing !== 'flee') { a.doing = 'look'; a.timer = 1.5 + rnd() * 2; }
    let want = a.heading, go = 0;
    if (a.doing === 'flee') {
      if (a.timer <= 0) { a.doing = 'look'; a.timer = 2 + rnd() * 3; } else {
        go = s.run * a.scale * (0.86 + a.look * 0.2);
        if (from) want = Math.atan2(a.x - from.x, a.z - from.z) + (a.look - 0.5) * 0.7;
        if (a.blocked > 0) want = a.escape;
      }
    } else if (a.doing === 'look') {
      if (from && seems < s.wary * 1.3) { const e = wrap(Math.atan2(from.x - a.x, from.z - a.z) - a.heading); if (Math.abs(e) > 0.9) want = a.heading + e; }
      if (a.timer <= 0) { a.doing = 'feed'; a.timer = 2 + rnd() * 6; }
    } else if (a.doing === 'wander') {
      const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz);
      if (d < 0.6 + s.size * 0.5 || a.timer <= 0) { a.doing = rnd() < 0.25 ? 'look' : 'feed'; a.timer = 3 + rnd() * 9; } else { want = Math.atan2(dx, dz); go = s.walk * a.scale * (a.leader && d > 6 ? 1.8 : 1); }
    } else if (a.timer <= 0) {
      if (rnd() < 0.3) { a.doing = 'look'; a.timer = 1 + rnd() * 3; } else if (this._wander(a, 5, 24)) { a.doing = 'wander'; a.timer = 30; } else a.timer = 3;
    }
    a.blocked = Math.max(0, a.blocked - dt);
    if (go > 0) {   // look where it is going: water, cliffs, the edge of the map, trunks
      const ahead = 0.8 + s.size + go * 0.35;
      if (!this._passable(s, a.x + Math.sin(want) * ahead, a.z + Math.cos(want) * ahead)) {
        let found = false;
        for (const o of [0.6, -0.6, 1.2, -1.2, 1.9, -1.9, 2.6, -2.6]) { const w = want + (a.look > 0.5 ? o : -o); if (this._passable(s, a.x + Math.sin(w) * ahead, a.z + Math.cos(w) * ahead)) { want = w; found = true; break; } }
        if (!found) { go = 0; if (a.doing === 'wander') a.timer = 0; } else if (a.doing === 'flee') { a.escape = want; a.blocked = 0.8; } else a.timer = Math.min(a.timer, 4);
      }
      for (const t of this.t.propsNear(a.x, a.z)) {
        const dx = a.x - t.x, dz = a.z - t.z, d = Math.hypot(dx, dz) || 0.01, r = t.r + 0.25 + s.size * 0.5;
        if (d < r) { a.x += dx / d * (r - d); a.z += dz / d * (r - d); } else if (d < r + 1.5 && -(dx * Math.sin(want) + dz * Math.cos(want)) > 0) want += (dx * Math.cos(want) - dz * Math.sin(want) > 0 ? 1 : -1) * 0.7;
      }
    }
    const off = Math.abs(this._turn(a, want, dt, a.doing === 'flee' ? s.turn * 1.6 : s.turn));
    if (off > 1.2) go *= 0.35;
    a.speed += clamp(go - a.speed, -14 * dt, (a.doing === 'flee' ? 11 : 2.5) * dt);
    const dx = Math.sin(a.heading) * a.speed * dt, dz = Math.cos(a.heading) * a.speed * dt;
    if (a.speed > 0.01) { if (this._passable(s, a.x + dx, a.z + dz)) { a.x += dx; a.z += dz; } else a.speed = 0; }
    if (this._clear(a, trucks)) { a.speed = Math.max(a.speed, s.run * 0.6); if (a.doing !== 'flee') this._alarm(a); }
    this._stand(a, dt);
    a.gait += a.speed * dt / (s.size * a.scale * (0.21 + 0.44 * clamp((a.speed - s.walk * 1.5) / (s.run * 0.5), 0, 1)));   // longer strides at a run
    a.feed += clamp((a.doing === 'feed' ? 1 : 0) - a.feed, -3.2 * dt, 1.3 * dt);
  }

  /** Feet on the ground, leaning with it. */
  _stand(a, dt) {
    const p = this._p; this.t.probe(clamp(a.x, -this.t.half + 1, this.t.half - 1), clamp(a.z, -this.t.half + 1, this.t.half - 1), p);
    const sn = Math.sin(a.heading), cs = Math.cos(a.heading), k = 1 - Math.exp(-9 * dt);
    a.y = p[0];
    a.pitch += (Math.atan(p[1] * sn + p[2] * cs) - a.pitch) * k; a.roll += (Math.atan(p[1] * cs - p[2] * sn) * 0.6 - a.roll) * k;
  }

  // --- in the water -----------------------------------------------------------------------------------

  /** The height of a fish at a share `f` of the way up from the bed. */
  _waterY(bed, f) { const top = this.t.waterY - 0.08; return Math.min(top, bed + 0.1 + (top - bed - 0.1) * f); }

  _swim(a, dt, trucks) {
    const s = a.spec, rnd = this.rnd, seems = this._nearest(a, trucks), from = this.from;
    if (a.doing === 'leap') {   // out of the water after a fly, and back in
      a.vy -= GRAVITY * dt; a.y += a.vy * dt; a.x += Math.sin(a.heading) * a.speed * dt; a.z += Math.cos(a.heading) * a.speed * dt;
      a.pitch = Math.atan2(a.vy, a.speed); a.gait += 14 * dt;
      if (a.vy < 0 && a.y < this.t.waterY) { this.events.push({ type: 'splash', x: a.x, y: this.t.waterY, z: a.z, size: 1 }); a.doing = 'wander'; a.timer = 4 + rnd() * 6; }
      return;
    }
    let want = a.heading, go = s.walk;
    if (seems < s.shy) { if (a.doing !== 'flee') this._alarm(a); a.timer = Math.max(a.timer, 1); }
    if (a.doing === 'flee') { go = s.run; if (from) want = Math.atan2(a.x - from.x, a.z - from.z); if (a.timer <= 0) { a.doing = 'wander'; a.timer = 5; } } else {
      const d = Math.hypot(a.tx - a.x, a.tz - a.z);
      if (d < 0.8 || a.timer <= 0) {
        this._wander(a, 3, 12); a.timer = 6 + rnd() * 8; a.level = 0.3 + rnd() * 0.65;
        const c = this._country(a.x, a.z);
        if (a.age > 3 && c && c.depth > 0.5 && rnd() < 0.22) { a.doing = 'leap'; a.y = this.t.waterY; a.vy = 2.6 + rnd() * 1.2; a.speed = 1.4; this.events.push({ type: 'splash', x: a.x, y: this.t.waterY, z: a.z, size: 0.7 }); return; }
      } else { want = Math.atan2(a.tx - a.x, a.tz - a.z); go = s.walk * (a.leader && d > 3 ? 2.2 : 1); }
    }
    const ahead = 0.5 + go * 0.4;
    if (!this._passable(s, a.x + Math.sin(want) * ahead, a.z + Math.cos(want) * ahead)) { for (const o of [0.7, -0.7, 1.4, -1.4, 2.2, -2.2, 3.1]) if (this._passable(s, a.x + Math.sin(want + o) * ahead, a.z + Math.cos(want + o) * ahead)) { want += o; break; } a.timer = Math.min(a.timer, 1.5); }
    this._turn(a, want, dt);
    a.speed += (go - a.speed) * Math.min(1, 4 * dt);
    const x = a.x + Math.sin(a.heading) * a.speed * dt, z = a.z + Math.cos(a.heading) * a.speed * dt;
    if (this._passable(s, x, z)) { a.x = x; a.z = z; } else a.heading = wrap(a.heading + 3 * dt);
    this._clear(a, trucks);
    const bed = this.t.heightAt(a.x, a.z), y = this._waterY(bed, a.level), k = 1 - Math.exp(-2.5 * dt);
    a.pitch += (clamp((y - a.y) * 1.2, -0.5, 0.5) - a.pitch) * k; a.y = Math.min(this.t.waterY - 0.05, a.y + (y - a.y) * k); a.roll = 0;
    a.gait += (4 + a.speed * 9) * dt;
  }

  // --- on the wing ------------------------------------------------------------------------------------

  _fly(a, dt, trucks) {
    const s = a.spec, rnd = this.rnd;
    a.flap += (s.size < 0.3 ? 30 : s.size < 0.7 ? 17 : 9) * dt;
    if (a.doing === 'soar') {   // wide circles round one spot, drifting with it
      a.ox += Math.sin(a.look * TAU) * 0.6 * dt; a.oz += Math.cos(a.look * TAU) * 0.6 * dt;
      const dir = a.look > 0.5 ? 1 : -1, w = Math.atan2(a.x - a.ox, a.z - a.oz), d = Math.hypot(a.x - a.ox, a.z - a.oz);
      this._turn(a, w + dir * (Math.PI / 2 + clamp((d - a.level) / a.level, -0.7, 0.7)), dt, 0.9);
      a.x += Math.sin(a.heading) * a.speed * dt; a.z += Math.cos(a.heading) * a.speed * dt;
      const lim = this.t.half - 1, floor = this.t.heightAt(clamp(a.x, -lim, lim), clamp(a.z, -lim, lim)) + s.cruise;
      a.y += (Math.max(floor, a.y) - a.y + Math.sin(a.age * 0.2) * 3) * Math.min(1, 0.4 * dt); a.roll = -dir * 0.32;
      const beat = Math.sin(a.age * 0.7 + a.look * 9) > 0.86; a.glide += clamp((beat ? 0 : 1) - a.glide, -2 * dt, 2 * dt);
      return;
    }
    if (a.doing === 'fly') { this._onWing(a, dt); return; }
    const seems = this._nearest(a, trucks), from = this.from;
    if (seems < s.shy) { this._takeOff(a, from); return; }
    // On the ground or the water: feed, look about, a few steps now and then.
    let go = 0, want = a.heading;
    if (seems < s.wary) { if (a.doing !== 'look') { a.doing = 'look'; a.timer = 1 + rnd() * 2; } if (s.way === 'floats' && from) { want = Math.atan2(a.x - from.x, a.z - from.z); go = s.walk * 1.6; } }
    else if (a.doing === 'wander') { const d = Math.hypot(a.tx - a.x, a.tz - a.z); if (d < 0.3 || a.timer <= 0) { a.doing = 'feed'; a.timer = 2 + rnd() * 5; } else { want = Math.atan2(a.tx - a.x, a.tz - a.z); go = s.walk; } }
    else if (a.timer <= 0) {
      if (!a.leader && a.age > 20 && rnd() < 0.06) { this._takeOff(a, null); return; }
      if (a.doing !== 'look' && rnd() < 0.4) { a.doing = 'look'; a.timer = 1 + rnd() * 2; } else if (this._wander(a, 0.8, s.way === 'floats' ? 10 : 4)) { a.doing = 'wander'; a.timer = 12; }
    }
    this._turn(a, want, dt);
    a.speed += (go - a.speed) * Math.min(1, 5 * dt);
    const x = a.x + Math.sin(a.heading) * a.speed * dt, z = a.z + Math.cos(a.heading) * a.speed * dt;
    if (a.speed > 0.01 && !a.perched) { if (this._passable(s, x, z)) { a.x = x; a.z = z; } else { a.speed = 0; a.timer = 0; } }
    if (this._clear(a, trucks)) { this._takeOff(a, from); return; }
    if (s.way === 'floats') { a.y = this.t.waterY + 0.012 * Math.sin(a.age * 1.7 + a.look * 9); a.pitch = 0; a.roll = 0.03 * Math.sin(a.age * 1.3 + a.look * 5); } else if (!a.perched) this._stand(a, dt); else a.pitch = a.roll = 0;
    a.gait += a.speed * dt / (s.size * 0.4);
    a.feed += clamp((a.doing === 'feed' && !a.perched ? 1 : 0) - a.feed, -5 * dt, 3 * dt);
    a.air = Math.max(0, a.air - 3 * dt); a.glide = 0;
  }

  /** Up and away, the whole flock, to somewhere else that suits them. */
  _takeOff(a, from) {
    const rnd = this.rnd, s = a.spec, lead = a.leader || a, base = from ? Math.atan2(a.x - from.x, a.z - from.z) : rnd() * TAU;
    let tx = a.x + Math.sin(base) * 70, tz = a.z + Math.cos(base) * 70, land = false;
    for (let i = 0; i < 14; i++) {
      const w = base + (rnd() - 0.5) * (from ? 2.2 : TAU), d = 35 + rnd() * 75, x = a.x + Math.sin(w) * d, z = a.z + Math.cos(w) * d, c = this._country(x, z);
      if (c && this._suits(s, c)) { tx = x; tz = z; land = true; break; }
    }
    for (const b of this.animals) if ((b === lead || b.leader === lead) && b.doing !== 'fly' && (b === a || Math.hypot(b.x - a.x, b.z - a.z) < 40)) {
      if (s.way === 'floats') this.events.push({ type: 'splash', x: b.x, y: this.t.waterY, z: b.z, size: 0.6 });
      b.doing = 'fly'; b.tx = tx + b.ox * (land ? 1 : 3); b.tz = tz + b.oz * (land ? 1 : 3); b.tree = null; b.perched = false; b.speed = Math.max(b.speed, 2 + rnd()); b.vy = 2.2 + rnd() * 1.2; b.timer = 25; b.feed = 0;
      if (s.perches && rnd() < 0.6) {   // some of them make for a treetop
        let best = 14; for (const t of this.t.trees) { const d = Math.hypot(t.x - b.tx, t.z - b.tz); if (t.solid === 0.5 && d < best && rnd() < 0.6) { best = d; b.tree = t; } }
        if (b.tree) { b.tx = b.tree.x; b.tz = b.tree.z; }
      }
    }
  }

  _onWing(a, dt) {
    const s = a.spec, dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz), lim = this.t.half - 1, h = this.t.heightAt(clamp(a.x, -lim, lim), clamp(a.z, -lim, lim));
    const floor = Math.max(h, this.t.waterY), seat = a.tree ? a.tree.y + a.tree.h * 1.0 + 0.02 : s.way === 'floats' ? this.t.waterY : h;
    const near = clamp(d / (s.run * 2.6), 0, 1), goal = seat + (Math.max(floor + s.cruise * (0.8 + a.look * 0.5), a.tree ? seat + 1 : 0) - seat) * near * near * (3 - 2 * near);
    const off = Math.abs(this._turn(a, Math.atan2(dx, dz) + Math.sin(a.age * 1.1 + a.look * 9) * 0.25 * near, dt, d < 8 ? 6 : s.turn));
    const go = Math.max(1.2, s.run * (0.25 + 0.75 * near)) * (off > 1 ? 0.6 : 1);
    a.speed += clamp(go - a.speed, -9 * dt, 7 * dt);
    a.x += Math.sin(a.heading) * a.speed * dt; a.z += Math.cos(a.heading) * a.speed * dt;
    a.vy += clamp(clamp((goal - a.y) * 1.4, -5, 4.5) - a.vy, -9 * dt, 9 * dt); a.y += a.vy * dt;
    if (a.y < floor) { a.y = floor; if (a.vy < 0) a.vy = 0; }
    a.air = Math.min(1, a.air + 5 * dt); a.pitch += (clamp(a.vy / Math.max(3, a.speed), -0.5, 0.6) - a.pitch) * Math.min(1, 5 * dt); a.roll += (0 - a.roll) * Math.min(1, 4 * dt);
    a.glide += clamp((a.vy < -0.8 && s.size > 0.3 ? 1 : 0) - a.glide, -3 * dt, 3 * dt);
    if (d < 0.6 && a.y - seat < 0.7) {
      const c = this._country(a.x, a.z);
      if (a.tree || (c && this._suits(s, c))) {
        a.doing = 'look'; a.timer = 1 + this.rnd() * 3; a.speed = 0; a.vy = 0; a.glide = 0; a.perched = !!a.tree; a.y = seat; if (!a.perched) { a.tx = a.x; a.tz = a.z; }
        if (s.way === 'floats') this.events.push({ type: 'splash', x: a.x, y: this.t.waterY, z: a.z, size: 0.8 });
        return;
      }
    }
    if (d < 0.6 || a.timer <= 0) { a.timer = 25; const w = this.rnd() * TAU; for (let i = 0; i < 10; i++) { const x = a.x + Math.cos(w + i) * (30 + i * 8), z = a.z + Math.sin(w + i) * (30 + i * 8), c = this._country(x, z); a.tx = x; a.tz = z; if (c && this._suits(s, c)) break; } a.tree = null; }
  }
}
