// Driving together: what the page and the dev server say to each other, and how one driver's truck is drawn
// on another's screen.
//
// Every page drives its own truck, with its own physics, and tells the others where it is twenty times a
// second. The others draw it from those poses, a moment late and smoothed. Nobody simulates anybody else's
// truck, so trucks do not push each other: that takes a server that runs the physics for all (a later step).
// Nothing here draws or opens a connection, so the dev server and the tests use it under Node.
//
// Messages, as JSON text:
//   page to server   { t: 'join', room, ground, name, car, kit }   room: which track; ground: its fingerprint (groundHash);
//                                                               kit: the upgrades on the car (kitText in upgrades.js), may be left out
//                    { t: 'pose', p: [...] }                    see packPose
//                    { t: 'damage', d }                         how worn this page's truck is now, see packDamage
//                    { t: 'leave' }
//                    { t: 'mod', mod, m }                       a message of a game mod to its part on the server
//                                                               (its 'join' then also has mods: [ids] and key, see mods.js)
//   server to page   { t: 'welcome', id, peers: [{ id, name, car, kit, d }] }   d: as in 'damage', where there is any
//                    { t: 'peer', id, name, car, kit }          someone came
//                    { t: 'left', id }                          someone went
//                    { t: 'pose', id, p }                       someone's pose
//                    { t: 'damage', id, d }                     someone's truck is worn otherwise than before
//                    { t: 'refused', why }                      'ground': the others there drive on other ground;
//                                                               'full', 'busy', 'malformed'
//                    { t: 'mod', mod, m }                       a message of a game mod's part on the server
//                    { t: 'mod-off', mod, why }                 'off': switched off on this server; 'failed': it stopped with an error

import { parseKit, kitText } from './upgrades.js';
import { parseMods } from './mods.js';
import { PROPS } from './props.js';
import { PARTS, PLACES } from './physics/damage.js';

export const POSES_PER_SECOND = 20;
/** How far behind the newest pose a truck is drawn, seconds: long enough to have a later pose to steer towards. */
export const DELAY = 0.12;
/** After this long without a pose a truck is no longer drawn, seconds. */
export const STALE = 2.5;
/** Seconds for which the fastest message tells how far a sender's clock is from ours: at least this long, and at most twice as long. */
const SPAN = 3;
/** When the moment to draw has to go back, a truck is drawn slower by this share until it has. */
const EASE = 0.1;

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const clean = (s, max) => (typeof s === 'string' ? s.replace(/[\u{0}-\u{1f}\u{7f}]+/gu, ' ').trim().slice(0, max) : '');

/** The room for a ground: every lab is one, the open world another. */
export const roomOf = (lab) => (lab ? `lab-${lab.id}` : 'world');

/** A join message, checked. Returns { room, ground, name, car, kit, mods, key } or null. */
export function checkJoin(m) {
  if (!m || typeof m.room !== 'string' || !/^(world|lab-[a-z0-9][a-z0-9-]{0,39})$/.test(m.room)) return null;
  if (typeof m.ground !== 'string' || !/^[0-9a-f]{16}$/.test(m.ground)) return null;
  return { room: m.room, ground: m.ground, name: clean(m.name, 24) || 'Driver', car: typeof m.car === 'string' && ID.test(m.car) ? m.car : 'stock', kit: kitText(parseKit(m.kit)),
    mods: Array.isArray(m.mods) ? parseMods(m.mods.slice(0, 16).filter((id) => typeof id === 'string').join(',')) : [], key: typeof m.key === 'string' && /^[a-z0-9]{8,40}$/.test(m.key) ? m.key : '' };
}

// --- the ground's fingerprint ---------------------------------------------------------------------------

/**
 * A fingerprint of the ground: its heights to the millimetre, its surfaces, and what is planted and dug on
 * it. Two pages with the same fingerprint drive on the same ground. The heights are rounded because two
 * browsers do not agree on the last bits of the sines the open world is made from.
 */
export function groundHash(t) {
  let a = 0x811c9dc5, b = 0x01000193;
  const add = (n) => { a = Math.imul(a ^ (n & 0xffff), 0x01000193); a = Math.imul(a ^ (n >>> 16), 0x01000193); b = Math.imul(b ^ n, 0x85ebca6b) + 0x9e3779b9 | 0; };
  const H = t.heights, S = t.surf, M = t.mud;
  add(t.nv); add(Math.round(t.cell * 1000));
  for (let i = 0; i < H.length; i++) add(Math.round(H[i] * 1000) | 0);
  for (let i = 0; i < S.length; i++) add(S[i]);
  for (let i = 0; i < M.length; i++) if (M[i] !== 0) { add(i); add(M[i]); }   // dry ground keeps the fingerprint it had before there was such mud
  for (const o of t.trees) {
    add(Math.round(o.x * 100) | 0); add(Math.round(o.z * 100) | 0); add(o.kind);
    if (PROPS[o.kind]?.lies) { add(Math.round(o.r * 1000) | 0); add(Math.round(o.h * 1000) | 0); add(Math.round(o.rot * 1000) | 0); }   // it is ground, so its size and turn count too
  }
  for (const p of t.mudPits) { add(Math.round(p.x * 100) | 0); add(Math.round(p.z * 100) | 0); add(Math.round(p.y * 100) | 0); }
  if (t.pools.length) add(t.pools.length);   // a ground without any keeps the fingerprint it had before there were pools
  for (const p of t.pools) { add(Math.round(p.x * 100) | 0); add(Math.round(p.z * 100) | 0); add(Math.round(p.y * 1000) | 0); }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

// --- poses -----------------------------------------------------------------------------------------------
//
// A pose is a flat list of numbers: the sender's clock, then for the chassis and each axle its place (3) and
// its turn (4), then every wheel's spin angle, every wheel's steer angle, the engine speed, and 1 when the
// brake lights are on. Enough to draw the truck and to make its sound, not enough to simulate it.

const r3 = (x) => Math.round(x * 1000) / 1000, r4 = (x) => Math.round(x * 10000) / 10000;
/** How many numbers the pose of a vehicle with this many axles and wheels has. */
export const poseSize = (axles = 2, wheels = 4) => 1 + 7 * (1 + axles) + 2 * wheels + 2;
const MAX_POSE = poseSize(4, 8);

/** The pose of a vehicle at time t (seconds on the sender's clock). */
export function packPose(v, t) {
  const p = [r3(t)], body = (b) => p.push(r3(b.px), r3(b.py), r3(b.pz), r4(b.qx), r4(b.qy), r4(b.qz), r4(b.qw));
  body(v.chassis);
  for (const ax of v.axles) body(ax.body);
  for (const w of v.wheels) p.push(r3(w.angle));
  for (const w of v.wheels) p.push(r4(w.steer));
  p.push(Math.round(v.drive.rpm), v.brake > 0.05 || v.hold ? 1 : 0);
  return p;
}

/** A pose as it came over the wire, checked: a list of finite numbers of a believable length, or null. */
export function checkPose(p) {
  if (!Array.isArray(p) || p.length < poseSize(1, 2) || p.length > MAX_POSE) return null;
  for (let i = 0; i < p.length; i++) if (typeof p[i] !== 'number' || !Number.isFinite(p[i]) || Math.abs(p[i]) > 1e7) return null;
  return p;
}

// --- damage ------------------------------------------------------------------------------------------------
//
// What the others see of how worn a truck is: of each part 0 .. 100, where 100 is broken and nothing else is, then how deep each dent is, in centimetres.
// An empty list for a whole truck. It is told when it changes, and apart from the poses: those come all the time.

/** At most this often, in seconds, the others are told that a truck is a little more worn. What breaks and what is repaired they hear at once. */
export const DAMAGE_EVERY = 0.2;
const HARM = PARTS.length + PLACES;

export function packDamage(v) {
  const D = v.damage, d = [];
  if (!D.on || D.sum === 0) return d;
  for (let i = 0; i < PARTS.length; i++) { const w = D.wear(i); d.push(w >= 1 ? 100 : Math.min(99, Math.round(w * 100))); }
  for (let i = 0; i < PLACES; i++) d.push(Math.round(D.dent(i) * 100));
  return d.some((x) => x > 0) ? d : [];
}

/** Damage as it came over the wire, checked, or null. */
export const checkDamage = (d) => (Array.isArray(d) && (d.length === 0 || d.length === HARM) && d.every((x, i) => Number.isInteger(x) && x >= 0 && x <= (i < PARTS.length ? 100 : 50)) ? d : null);

/** Make a truck that is only drawn as worn as that. */
export function applyDamage(v, d) {
  const D = v.damage; D.on = d.length > 0;
  if (d.length) for (let i = 0; i < HARM; i++) D.state[i] = d[i] / 100;
  D.refresh();
}

/** What is new to tell the others of a truck's damage, for whoever drives it: news(v, now) is a list as from packDamage, or null for nothing. now: seconds. */
export class Harm {
  constructor() { this.told = []; this.sum = 0; this.broken = 0; this.at = -Infinity; }
  news(v, now) {
    const { sum, broken } = v.damage;
    if (sum === this.sum && broken === this.broken) return null;
    if (broken === this.broken && sum > this.sum && now - this.at < DAMAGE_EVERY) return null;
    this.sum = sum; this.broken = broken;
    const d = packDamage(v);
    if (d.join() === this.told.join()) return null;
    this.told = d; this.at = now;
    return d;
  }
}

/** Was a truck put somewhere between these two poses, as a start or a recovery does it? No truck drives at 60 m/s or spins at 20 rad/s. */
const put = (a, b) => { const dt = b[0] - a[0]; return Math.hypot(b[1] - a[1], b[2] - a[2], b[3] - a[3]) > 60 * dt || 2 * Math.acos(Math.min(1, Math.abs(a[4] * b[4] + a[5] * b[5] + a[6] * b[6] + a[7] * b[7]))) > 20 * dt; };

/**
 * Another driver's truck on this page. It owns a vehicle that is never stepped: poses come in, and apply()
 * puts the vehicle's bodies where that truck was a moment ago, between the two poses on either side of that
 * moment. The page draws the vehicle like its own.
 *
 * Which moment that is on the sender's clock follows from the offset, "our clock minus theirs", as the fastest message
 * tells it: the one for which it was least. Only the messages of the last few seconds count (SPAN to twice SPAN), because
 * the two clocks drift apart, and because a server that stood still lets some time go: all its poses are stamped earlier
 * from then on. By the least offset of all time the moment would then lie past the newest pose for good, and the truck
 * would stand still between any two of them. When the offset falls, the drawing goes by it at once. When it rises, the
 * truck is drawn a little slower until it is there, rather than skip back. A server that is slow all the time, by a few parts in
 * a hundred, stays ahead of that: its newest poses are always later than the fastest one tells, and the truck moves in steps.
 */
export class Ghost {
  constructor(vehicle) {
    this.v = vehicle;
    this.size = poseSize(vehicle.axles.length, vehicle.wheels.length);
    this.poses = [];        // the last few, oldest first
    this.offset = Infinity; // our clock minus theirs, as the drawing goes by it
    this.least = [Infinity, Infinity];   // the least it was for a message that came after `since`, and for one that came in the time before that
    this.since = -Infinity; // moved on every SPAN seconds
    this.last = -Infinity;  // when the newest pose came, on our clock
    this.drawn = -Infinity; // when apply() last placed it
    this.dt = 0;            // seconds between that and the time before; Infinity when it is new here or was put somewhere else
    this.braking = false;
  }

  /** Take a pose that just arrived. now: seconds on our clock. Returns false for one that does not fit this truck. */
  push(pose, now) {
    if (!checkPose(pose) || pose.length !== this.size) return false;
    const newest = this.poses[this.poses.length - 1];
    if (newest && pose[0] <= newest[0]) { if (pose[0] < newest[0] - 5) { this.poses = []; this.least = [Infinity, Infinity]; this.offset = Infinity; } else return true; }   // late or twice: skip; far back: their clock began again
    if (newest && put(newest, pose)) { this.poses = []; this.drawn = -Infinity; }   // it is there at once: it neither glides there nor is anywhere between
    this.poses.push(pose);
    if (this.poses.length > 8) this.poses.shift();
    if (now - this.since >= SPAN) { this.least = [Infinity, now - this.since < 2 * SPAN ? this.least[0] : Infinity]; this.since = now; }
    this.least[0] = Math.min(this.least[0], now - pose[0]);
    this.last = now;
    return true;
  }

  /** Put the vehicle where the truck was DELAY ago. Returns false when there is nothing recent enough to draw. */
  apply(now) {
    const P = this.poses;
    if (!P.length || now - this.last > STALE) return false;
    this.dt = now - this.drawn; this.drawn = now;
    // Up to the offset by which the newest pose is drawn, nobody sees it rise: with a smaller one that pose is drawn as well.
    this.offset = Math.min(...this.least, Math.max(this.offset + this.dt * EASE, now - DELAY - P[P.length - 1][0]));
    const at = now - this.offset - DELAY;
    let i = P.length - 1;
    while (i > 0 && P[i - 1][0] > at) i--;
    const b = P[i], a = i > 0 ? P[i - 1] : b, span = b[0] - a[0], k = span > 0 ? Math.min(1, Math.max(0, (at - a[0]) / span)) : 1;
    const v = this.v, mix = (j) => a[j] + (b[j] - a[j]) * k;
    let n = 1;
    const body = (body) => {
      if (span > 0) { body.vx = (b[n] - a[n]) / span; body.vy = (b[n + 1] - a[n + 1]) / span; body.vz = (b[n + 2] - a[n + 2]) / span; }   // for what comes off it
      body.px = mix(n); body.py = mix(n + 1); body.pz = mix(n + 2);
      // The short way round between the two turns, then back to unit length.
      const s = a[n + 3] * b[n + 3] + a[n + 4] * b[n + 4] + a[n + 5] * b[n + 5] + a[n + 6] * b[n + 6] < 0 ? -1 : 1;
      const x = a[n + 3] + (s * b[n + 3] - a[n + 3]) * k, y = a[n + 4] + (s * b[n + 4] - a[n + 4]) * k, z = a[n + 5] + (s * b[n + 5] - a[n + 5]) * k, w = a[n + 6] + (s * b[n + 6] - a[n + 6]) * k;
      const l = 1 / (Math.hypot(x, y, z, w) || 1);
      body.qx = x * l; body.qy = y * l; body.qz = z * l; body.qw = w * l; body.updateR();
      n += 7;
    };
    body(v.chassis);
    for (const ax of v.axles) body(ax.body);
    for (const w of v.wheels) { if (span > 0) w.omega = (b[n] - a[n]) / span; w.angle = mix(n++); }
    for (const w of v.wheels) w.steer = mix(n++);
    v.drive.w[0] = mix(n++) * Math.PI / 30;
    this.braking = (k < 0.5 ? a[n] : b[n]) > 0.5;
    return true;
  }
}
