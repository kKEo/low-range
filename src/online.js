// Online games: what the pages and the game server say to each other.
//
// The server runs the physics of every truck in a game. A page sends what its driver does, and drives its own truck
// at once without waiting for an answer (predict.js). Twenty times a second the server says where every truck is;
// a page whose own truck ended up elsewhere corrects it.
//
// Time is cut into ticks of 16 fixed steps. A page numbers its ticks, and the server carries tick n of a page's
// inputs out once, whether they came in time or not. Late ones are lost, but for the switches among them.
// Nothing here draws or opens a connection, so the server and the tests use it under Node.
//
// As JSON text:
//   page to server   { t: 'hello', game, name, car, kit, key }   key: this tab's, by which a driver who lost the line gets the truck back
//                    { t: 'in', l: [[n, fwd, back, steer, hand, [command, ...]], ...] }   the last one only where there are any
//                    { t: 'mod', mod, m }                        to a game mod's part on the server (see together.js)
//                    { t: 'ping', at }
//   server to page   { t: 'welcome', id, tick, peers, results, contact }   the first tick is `tick`; peers: as in 'peer'
//                    { t: 'peer', id, name, car, kit, d }, { t: 'left', id }   d: as in 'damage', where there is any
//                    { t: 'damage', id, d }                      a truck is worn otherwise than before (packDamage in together.js). Of its own truck a page has it in the state
//                    { t: 'run', id, name, zone, outcome, time, roll, pitch, recoveries, best }   a timed run ended, on the server's clock
//                    { t: 'edge', id }
//                    { t: 'contact', on }                        trucks may touch, or no longer
//                    { t: 'refused', why }                       'gone', 'full', 'busy', 'malformed', 'vehicle'
//                    { t: 'bye', why }                           'idle', 'closing'
//                    { t: 'pong', at }, { t: 'mod', mod, m }, { t: 'mod-off', mod, why }
// As bytes, server to page: a snapshot, see packSnapshot.

import { poseSize } from './together.js';
import { kitText, parseKit } from './upgrades.js';

export const TICK_STEPS = 16;
export const TICK = TICK_STEPS / 1000;      // seconds
export const TICKS_PER_SNAPSHOT = 3;        // 21 snapshots a second
export const MAX_DRIVERS = 8;
/** Letters and digits that are not mistaken for each other when read out. */
export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE = /^[A-HJ-NP-Z2-9]{6}$/;
/** The key of a tab, in a hello and in the header X-Low-Range-Tab of what the page asks the server for. */
export const KEY = /^[a-z0-9]{8,40}$/;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

let tab = '';
/** The key of the tab this page is in. It stays the same over a reload, by which the server knows the driver again. */
export function pageKey() {
  if (tab) return tab;
  const fresh = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('');
  try { tab = sessionStorage.getItem('low-range-tab') || fresh(); sessionStorage.setItem('low-range-tab', tab); } catch { tab ||= fresh(); }   // no storage: then for as long as the page is open
  return tab;
}

export const clean = (s, max) => (typeof s === 'string' ? s.replace(/[\u{0}-\u{1f}\u{7f}\u{200b}-\u{200f}\u{202a}-\u{202e}\u{2060}-\u{2069}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** A hello, checked: { game, name, car, kit, key } or null. */
export function checkHello(m) {
  if (!m || typeof m.game !== 'string' || !CODE.test(m.game) || typeof m.key !== 'string' || !KEY.test(m.key)) return null;
  return { game: m.game, name: clean(m.name, 24) || 'Driver', car: typeof m.car === 'string' && ID.test(m.car) ? m.car : 'stock', kit: kitText(parseKit(m.kit)), key: m.key };
}

// --- inputs ------------------------------------------------------------------------------------------------

const r3 = (x, lo) => Math.round(Math.min(1, Math.max(lo, Number(x) || 0)) * 1000) / 1000;
/** The pedals, the wheel and the handbrake as they are sent. The page drives with these too, so that both use the same numbers. */
export const axes = (fwd, back, steer, hand) => [r3(fwd, 0), r3(back, 0), r3(steer, -1), r3(hand, 0)];
export const NEUTRAL = [0, 0, 0, 0];

const TAKEN = {
  transfer: (c) => ({ type: 'transfer', value: String(c.value).slice(0, 4) }),
  lock: (c) => ({ type: 'lock', axle: c.axle === 'front' ? 'front' : 'rear', value: c.value === true }),
  air: (c) => ({ type: 'air', value: c.value === true }),
  abs: (c) => ({ type: 'abs', value: c.value === true }),
  gearbox: (c) => ({ type: 'gearbox', value: c.value === 'manual' ? 'manual' : 'auto' }),
  shift: (c) => ({ type: 'shift', value: c.value === 1 ? 1 : -1 }),
  recover: () => ({ type: 'recover' }),
  start: (c) => (Number.isInteger(c.value) && c.value >= 0 && c.value < 100 ? { type: 'start', value: c.value } : null),
};
/** A command from a page, checked, or null. 'place' is not taken: it would put a truck wherever its driver likes. */
export const checkCommand = (c) => (c && typeof c === 'object' && typeof c.type === 'string' && Object.hasOwn(TAKEN, c.type) ? TAKEN[c.type](c) : null);

/** One tick's input as it came over the wire: { n, axes, commands } or null. */
export function checkInput(a) {
  if (!Array.isArray(a) || a.length < 5 || !Number.isSafeInteger(a[0]) || a[0] < 0) return null;
  const commands = Array.isArray(a[5]) ? a[5].slice(0, 8).map(checkCommand).filter(Boolean) : [];
  return { n: a[0], axes: axes(a[1], a[2], a[3], a[4]), commands };
}

// --- snapshots ---------------------------------------------------------------------------------------------
//
// Little endian. Head: kind (u8), number of other trucks (u8), numbers in the own state (u16), the server's tick (u32),
// the last of this page's ticks in it (u32), how many more wait there (i16), two bytes left empty.
// Then the own truck's whole state (f32 each), then each other truck: its id (u32) and its pose.

const HEAD = 16, SNAPSHOT = 1;
/** Bytes of another truck in a snapshot, with this many axles and wheels. */
const poseBytes = (axles, wheels) => 4 + 2 + 24 + 20 * (1 + axles) + 6 * wheels + 4;
const Q = 32767, ANGLE = 65536 / (2 * Math.PI), SPIN = 400;

/** A truck as the others see it: the places and turns of its bodies, how its chassis moves, its wheels, revs and brake lights. */
export function packTruck(id, v) {
  const A = v.axles.length, W = v.wheels.length, d = new DataView(new ArrayBuffer(poseBytes(A, W)));
  let o = 0;
  d.setUint32(o, id, true); o += 4; d.setUint8(o++, A); d.setUint8(o++, W);
  const body = (b) => {
    d.setFloat32(o, b.px, true); d.setFloat32(o + 4, b.py, true); d.setFloat32(o + 8, b.pz, true);
    d.setInt16(o + 12, b.qx * Q, true); d.setInt16(o + 14, b.qy * Q, true); d.setInt16(o + 16, b.qz * Q, true); d.setInt16(o + 18, b.qw * Q, true); o += 20;
  };
  const c = v.chassis;
  for (const x of [c.vx, c.vy, c.vz, c.wx, c.wy, c.wz]) { d.setFloat32(o, x, true); o += 4; }
  body(c); for (const ax of v.axles) body(ax.body);
  for (const w of v.wheels) { d.setUint16(o, Math.round(w.angle * ANGLE) & 0xffff, true); d.setInt16(o + 2, Math.max(-Q, Math.min(Q, w.omega / SPIN * Q)), true); d.setInt16(o + 4, w.steer * 10000, true); o += 6; }
  d.setUint16(o, Math.max(0, Math.min(65535, Math.round(v.drive.rpm))), true); d.setUint8(o + 2, v.brake > 0.05 || v.hold ? 1 : 0);
  return new Uint8Array(d.buffer);
}

/** The bytes of a snapshot for one page. state: its own truck's, or null while it has none. others: from packTruck. */
export function packSnapshot(tick, ack, lead, state, others) {
  const n = state ? state.length : 0, size = HEAD + n * 4 + others.reduce((s, o) => s + o.length, 0), out = new Uint8Array(size), d = new DataView(out.buffer);
  d.setUint8(0, SNAPSHOT); d.setUint8(1, others.length); d.setUint16(2, n, true); d.setUint32(4, tick, true); d.setUint32(8, ack, true); d.setInt16(12, Math.min(32767, lead), true);
  for (let i = 0; i < n; i++) d.setFloat32(HEAD + i * 4, state[i], true);
  let o = HEAD + n * 4;
  for (const p of others) { out.set(p, o); o += p.length; }
  return out;
}

/**
 * A snapshot read back: { tick, ack, lead, state, others: [{ id, motion: [vx, vy, vz, wx, wy, wz], pose }] }, or null
 * for bytes that are none. A pose is the list of numbers that together.js draws a truck from, on the server's clock.
 */
export function readSnapshot(buffer) {
  try {
    const d = new DataView(buffer);
    if (d.getUint8(0) !== SNAPSHOT) return null;
    const count = d.getUint8(1), n = d.getUint16(2, true), tick = d.getUint32(4, true), out = { tick, ack: d.getUint32(8, true), lead: d.getInt16(12, true), state: null, others: [] };
    if (n) { out.state = new Float64Array(n); for (let i = 0; i < n; i++) out.state[i] = d.getFloat32(HEAD + i * 4, true); }
    let o = HEAD + n * 4;
    for (let k = 0; k < count; k++) {
      const id = d.getUint32(o, true), A = d.getUint8(o + 4), W = d.getUint8(o + 5), motion = [], pose = [tick * TICK], spin = [], steer = [];
      o += 6;
      for (let i = 0; i < 6; i++, o += 4) motion.push(d.getFloat32(o, true));
      for (let b = 0; b <= A; b++, o += 20) {
        pose.push(d.getFloat32(o, true), d.getFloat32(o + 4, true), d.getFloat32(o + 8, true));
        const q = [12, 14, 16, 18].map((at) => d.getInt16(o + at, true) / Q), l = Math.hypot(...q) || 1;
        for (const x of q) pose.push(x / l);
      }
      for (let i = 0; i < W; i++, o += 6) { spin.push([d.getUint16(o, true) / ANGLE, d.getInt16(o + 2, true) / Q * SPIN]); steer.push(d.getInt16(o + 4, true) / 10000); }
      const revs = d.getUint16(o, true), brake = d.getUint8(o + 2); o += 4;
      out.others.push({ id, motion, spin, pose: [...pose, ...spin.map((s) => s[0]), ...steer, revs, brake] });
      if (pose.length + 2 * W + 2 !== poseSize(A, W)) return null;
    }
    return out;
  } catch { return null; }
}

/**
 * Wheel angles come as part of one turn. This makes them go on from the pose before, by way of how fast each wheel
 * spins, so that the wheel is drawn turning the right way round. before: { pose } of the last one, or null.
 */
export function unroll(o, before) {
  if (!before || before.pose.length !== o.pose.length) return o;
  const W = o.spin.length, at = o.pose.length - 2 - 2 * W, dt = o.pose[0] - before.pose[0], turn = 2 * Math.PI;
  for (let i = 0; i < W; i++) {
    const guess = before.pose[at + i] + (o.spin[i][1] + before.spin[i][1]) / 2 * dt;
    o.pose[at + i] += Math.round((guess - o.pose[at + i]) / turn) * turn;
  }
  return o;
}
