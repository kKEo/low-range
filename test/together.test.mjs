// Checks driving together: the WebSocket the dev server speaks, who is told what, poses and the truck drawn
// from them, the ground's fingerprint, and two pages' worth of it end to end through a real server.
// Run: node test/together.test.mjs
import crypto from 'node:crypto';
import { acceptKey, encodeFrame, FrameReader } from '../tools/ws.mjs';
import { createServer } from '../tools/serve.mjs';
import { ROOT, readLab } from '../tools/labs.mjs';
import { mixedGround } from '../tools/baseline.mjs';
import { World } from '../src/world.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { ENV } from '../src/physics/config.js';
import { buildLab } from '../src/lab.js';
import * as E from '../src/terrainEdit.js';
import { SURF } from '../src/surfaces.js';
import { groundHash, roomOf, checkJoin, packPose, checkPose, poseSize, Ghost, DELAY, STALE, POSES_PER_SECOND } from '../src/together.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const said = (fn) => { try { fn(); return ''; } catch (e) { return `${e.code}: ${e.message}`; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The WebSocket: the handshake answer, and frames of every size, whole, in pieces and broken.
{
  /** A frame as a browser sends it: masked. */
  const fromClient = (opcode, payload, fin = true) => {
    const n = payload.length, mask = crypto.randomBytes(4), head = n < 126 ? Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | n]) : n < 65536 ? Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = (fin ? 0x80 : 0) | opcode; b[1] = 0x80 | 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
    const body = Buffer.from(payload); for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
    return Buffer.concat([head, mask, body]);
  };
  const text = (n) => Buffer.from('x'.repeat(n));
  const r = new FrameReader(100000), all = Buffer.concat([fromClient(1, text(5)), fromClient(1, text(300)), fromClient(1, text(70000)), fromClient(1, text(3), false), fromClient(9, text(2)), fromClient(0, text(4))]);
  const got = []; for (let i = 0; i < all.length; i += 977) got.push(...r.push(all.subarray(i, i + 977)));   // arriving in odd pieces
  const sizes = got.map((f) => `${f.opcode}:${f.payload.length}`).join(' ');
  const unmasked = said(() => new FrameReader().push(encodeFrame(1, text(5)))), big = said(() => new FrameReader(1000).push(fromClient(1, text(2000)))), stray = said(() => new FrameReader().push(fromClient(0, text(3))));
  check(acceptKey('dGhlIHNhbXBsZSBub25jZQ==') === 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=' && sizes === '1:5 1:300 1:70000 9:2 1:7' && got[4].payload.toString() === 'xxxxxxx' && /^1002/.test(unmasked) && /^1009/.test(big) && /^1002/.test(stray) && encodeFrame(1, text(300)).length === 304,
    `websocket: the handshake answer is right; messages of 5, 300 and 70,000 bytes, one sent in two pieces round a ping, come out whole; an unmasked, an oversized and a stray frame are refused (${unmasked})`);
}

// The ground's fingerprint: the same ground gives the same one, any change another, and differences below a tenth of a millimetre none.
const lab = await readLab(ROOT, 'steps');
{
  const a = (await buildLab(lab)).terrain, b = (await buildLab(lab)).terrain, h = groundHash(a);
  const same = groundHash(b) === h;
  for (let i = 0; i < b.heights.length; i += 7) b.heights[i] += 2e-5; const jitter = groundHash(b) === h;
  E.paint(b, 0, 0, 1, SURF.SAND); const painted = groundHash(b) !== h;
  const c = (await buildLab(lab)).terrain; E.block(c, 5, 5, 6, 5, 1, c.heightAt(5, 5) + 0.01); const raised = groundHash(c) !== h;
  const d = (await buildLab(lab)).terrain; E.plantTrees(d, 10, 10, 3, 1, 0, () => 0.5); const planted = groundHash(d) !== h;
  check(same && jitter && painted && raised && planted && /^[0-9a-f]{16}$/.test(h) && roomOf(a.lab) === 'lab-steps' && roomOf(null) === 'world', `ground: the steps lab has the fingerprint ${h} every time it is built; a painted patch, a 1 cm block or one tree changes it, and noise of 0.02 mm does not`);
  check(checkJoin({ room: 'lab-steps', ground: h, name: '  Ann\x07a  ', car: 'swb' }).name === 'Ann a' && checkJoin({ room: 'world', ground: h }).car === 'stock' && checkJoin({ room: 'lab-steps', ground: 'zz' }) === null && checkJoin({ room: '../x', ground: h }) === null && checkJoin({ room: 'world', ground: h, car: 'No Such' }).car === 'stock'
    && checkJoin({ room: 'world', ground: h }).kit === '' && checkJoin({ room: 'world', ground: h, kit: 'tyres-35.lift-5' }).kit === 'lift-5.tyres-35' && checkJoin({ room: 'world', ground: h, kit: '<img src=x>.lift-99' }).kit === '' && checkJoin({ room: 'world', ground: h, kit: { lift: 5 } }).kit === '',
    'join: a name is tidied, an odd vehicle becomes the stock truck, and a room or a fingerprint that is not one is refused');
}

// Poses: a truck drawn from another's poses follows it, a moment behind, between the poses it was sent.
const ground = await mixedGround();
{
  const src = new Vehicle(ground), dst = new Vehicle(ground), ghost = new Ghost(dst), DT = ENV.substep, LAG = 0.03, every = Math.round(1 / POSES_PER_SECOND / DT), track = [];
  src.reset(-40, -100, 0); src.drive.transfer = 1;
  let worst = 0, turn = 0, drawn = 0;
  for (let i = 0; i < 9000; i++) {
    if (i % 16 === 0) src.applyDriver(1, 0, i > 4000 ? 0.4 : 0, 0, 0.016);
    src.step(DT);
    track.push(src.chassis.px, src.chassis.pz, src.heading);
    const now = i * DT + LAG;   // the receiver's clock: every pose takes 30 ms to arrive
    if (i % every === 0) ghost.push(JSON.parse(JSON.stringify(packPose(src, i * DT))), now);
    if (i > 1000 && i % 37 === 0 && ghost.apply(now)) {   // drawn at frames that fall between the poses
      const k = (i - Math.round(DELAY / DT)) * 3;   // where the truck itself was DELAY ago
      worst = Math.max(worst, Math.hypot(dst.chassis.px - track[k], dst.chassis.pz - track[k + 1])); turn = Math.max(turn, Math.abs(Math.atan2(Math.sin(dst.heading - track[k + 2]), Math.cos(dst.heading - track[k + 2])))); drawn++;
    }
  }
  const p = packPose(src, 1.5), wheels = dst.wheels.every((w, i) => Math.abs(w.angle - src.wheels[i].angle) < 60) && Math.abs(dst.wheels[0].steer) > 0.005 && dst.drive.rpm > 1000;
  const late = !ghost.apply(9 + STALE + 0.5), other = !new Ghost(dst).push(p.slice(2), 1), bad = checkPose([1, 2, 'x']) === null && checkPose(p.map((x, i) => (i === 5 ? NaN : x))) === null && checkPose(new Array(500).fill(0)) === null;
  check(p.length === poseSize() && p.length === 32 && drawn > 200 && worst < 0.03 && turn < 0.01 && wheels && late && other && bad && src.kmh > 40,
    `poses: ${p.length} numbers, ${JSON.stringify(p).length} bytes as text, ${POSES_PER_SECOND} times a second. A truck at ${src.kmh.toFixed(0)} km/h, drawn from them at ${drawn} moments between poses, is never more than ${(worst * 100).toFixed(1)} cm and ${(turn * 57.3).toFixed(2)}° from where it was ${DELAY * 1000} ms before; after ${STALE} s without poses it is no longer drawn`);
}
{
  // A truck that is put somewhere else (a start), lies on its roof and is put back on its wheels (a recovery), seen at 60 frames a second; then one that goes 180 km/h and spins twice a second.
  const src = new Vehicle(ground), dst = new Vehicle(ground), ghost = new Ghost(dst), spin = new Ghost(new Vehicle(ground)), c = src.chassis, d = dst.chassis; let anew = 0, between = 0, least = Infinity, most = 0, wild = 0;
  const places = [[-40, -100, 1], [-40, -60, 1], [-40, -60, -1], [-40, -60, 1]];   // x, z, and whether its roof is up
  for (let i = 0, sent = -1; i < 480; i++) {
    const now = i / 60, [x, z, up] = places[Math.floor(i / 120)], n = Math.floor(now * POSES_PER_SECOND);
    if (n > sent) { sent = n; src.reset(x, z, 0); if (up < 0) { [c.qx, c.qy, c.qz, c.qw] = [0, 0, 1, 0]; c.updateR(); } ghost.push(packPose(src, n / POSES_PER_SECOND), now);
      src.reset(0, 0, 0); const a = 2 * Math.PI * now; c.pz = 50 * n / POSES_PER_SECOND; [c.qx, c.qy, c.qz, c.qw] = [0, 0, Math.sin(a), Math.cos(a)]; spin.push(packPose(src, n / POSES_PER_SECOND), now); }
    if (ghost.apply(now)) { if (ghost.dt === Infinity) anew++; else { least = Math.min(least, ghost.dt); most = Math.max(most, ghost.dt); } if (!places.some(([X, Z, U]) => Math.abs(d.px - X) < 0.01 && Math.abs(d.pz - Z) < 0.01 && Math.abs(d.r11 - U) < 0.01)) between++; }
    if (spin.apply(now) && spin.dt === Infinity) wild++;
  }
  check(between === 0 && anew === 4 && Math.abs(least - 1 / 60) < 1e-6 && Math.abs(most - 1 / 60) < 1e-6 && wild === 1, `poses: a truck that is put 40 m away, or back on its wheels, is drawn there at once, in ${between || 'no'} frames between; each time it counts as new here (${anew} times with its first pose), and one at 180 km/h that spins twice a second does not`);
}

// The moment that is drawn, when the sender's clock and this page's do not run alike. The truck does 36 km/h by the sender's clock, which sends a pose every 48 ms of it.
{
  const v = new Vehicle(ground), rest = packPose(v, 0);
  /**
   * clock(t): what the sender's clock says when ours says t; it may stand still, and jump on. comes(t): when a message that was sent at t is here. page(t): 'on' when the page draws 60
   * frames a second, 'slow' for one a second, 'off' for none. Returns every frame at 60 a second: { t, step }, how far the truck moved on in it, 1 being as far as it drives in that time.
   */
  const follow = (clock, seconds, { comes = (t) => t + 0.05, page = () => 'on' } = {}) => {
    const ghost = new Ghost(v), frames = [], line = []; let next = 0, came = 0, first = 0, z = 0, at = -1;
    for (let ms = 0; ms < seconds * 1000; ms++) for (const c = clock(ms / 1000); next <= c; next += 0.048) line.push([came = Math.max(came, comes(ms / 1000)), next]);
    for (let k = 0; k < seconds * 60; k++) {
      const t = k / 60, how = page(t);
      for (; first < line.length && line[first][0] <= t; first++) { const p = rest.slice(); p[0] = line[first][1]; for (const i of [3, 10, 17]) p[i] += 10 * p[0]; ghost.push(p, line[first][0]); }
      if (how === 'off' || (how === 'slow' && k % 60) || !ghost.apply(t)) continue;
      const now = v.chassis.pz / 10; if (at === k - 1) frames.push({ t, step: (now - z) * 60 }); z = now; at = k;
    }
    return frames;
  };
  /** Of the frames from `from` on: the share in which the truck stood still, the last time it did so, and the least and the most it moved in one. */
  const told = (frames, from, to = Infinity) => { const l = frames.filter((f) => f.t >= from && f.t < to), still = l.filter((f) => f.step < 0.05); return { still: 100 * still.length / l.length, until: still.length ? still[still.length - 1].t : from, least: Math.min(...l.map((f) => f.step)), most: Math.max(...l.map((f) => f.step)) }; };
  // The server stands still for 0.55 s, makes up for 0.25 s of that at once, and lets 0.3 s go (Game.advance in server/game.mjs).
  const stall = (at) => (t) => (t < at ? t : t < at + 0.55 ? at : t - 0.3), bunched = (t) => Math.ceil(t * 10) / 10 + 0.05;
  const lost = follow(stall(10), 40), soon = told(lost, 10.6), after = told(lost, 17.5), back = Math.min(...lost.map((f) => f.step));
  const why = '. Ghost has to go by the fastest message of the last few seconds, not of all time';
  check(after.still === 0 && soon.until - 10.6 < 7 && back > -1 && after.least > 0.85 && after.most < 1.15, `poses: a server loses 0.3 s. For ${(soon.until - 10.6).toFixed(1)} s the truck stands still between poses in some of the frames; after that in ${after.still.toFixed(0)} % of them, and it moves by ${after.least.toFixed(2)} to ${after.most.toFixed(2)} of a frame's way in each. It never steps back by more than ${Math.max(0, -back).toFixed(2)} of one${after.still ? why : ''}`);
  const hours = follow((t) => t * (1 - 50e-6), 7200, { page: (t) => (t > 7180 ? 'on' : 'slow') }), quick = follow((t) => t * 0.997, 120), other = follow((t) => t * 1.003, 120), [h, q, r] = [told(hours, 7181), told(quick, 5), told(other, 5)];
  check([h, q, r].every((x) => x.still === 0 && x.least > 0.85 && x.most < 1.15), `poses: the sender's clock runs 50 parts in a million slower than this page's for two hours, or 3 in a thousand slower or faster for two minutes: the truck stands still in ${h.still.toFixed(0)}, ${q.still.toFixed(0)} and ${r.still.toFixed(0)} % of the frames, and moves by ${Math.min(h.least, q.least, r.least).toFixed(2)} to ${Math.max(h.most, q.most, r.most).toFixed(2)} of a frame's way in each${h.still || q.still || r.still ? why : ''}`);
  const bursts = follow(stall(20), 60, { comes: bunched }), [b0, b1] = [told(bursts, 5, 20), told(bursts, 28)], step = Math.min(...bursts.map((f) => f.step));
  check(b1.still <= b0.still + 1 && step > -1, `poses: messages that come in bunches, ten times a second: the truck stands still in ${b0.still.toFixed(0)} % of the frames, and after the server has lost 0.3 s in ${b1.still.toFixed(0)} %; it never steps back by more than ${Math.max(0, -step).toFixed(2)} of a frame's way${b1.still > b0.still + 1 ? why : ''}`);
  // The page draws nothing for 10 s while the server loses time; then the sender says nothing for 10 s, which is longer than any message is remembered.
  const hidden = follow(stall(12), 40, { page: (t) => (t > 11 && t < 21 ? 'off' : 'on') }), silent = follow((t) => (t < 10 ? t : t < 20 ? 10 : t - 0.3), 40), [i, j] = [told(hidden, 21.1), told(silent, 21)], jumps = Math.min(...hidden.map((f) => f.step), ...silent.map((f) => f.step));
  check(i.still === 0 && j.still === 0 && jumps > -1 && !silent.some((f) => f.t > 13 && f.t < 20), `poses: a page that was hidden while the server lost time, and a sender that was silent for 10 s: the truck is drawn between two poses again within a second (it stands still in ${i.still.toFixed(0)} and ${j.still.toFixed(0)} % of the frames after that), and never steps back${i.still || j.still ? why : ''}`);
}

// The server: who is told what.
const server = createServer({ root: ROOT });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port, at = `ws://127.0.0.1:${port}/api/drive`;
server.drive.limit.posesPerSecond = 30;
/** A page's connection: what came in is in `inbox`; got(type) waits for the next message of that type. */
const page = (url = at, headers = {}) => new Promise((resolve, reject) => {
  const ws = new WebSocket(url, { headers }), inbox = [];
  ws.addEventListener('message', (e) => inbox.push(JSON.parse(e.data)));
  ws.addEventListener('error', () => reject(new Error('refused')));
  ws.addEventListener('open', () => resolve({ ws, inbox, say: (m) => ws.send(JSON.stringify(m)),
    async got(t, ms = 2000) { for (let w = 0; w < ms; w += 5) { const i = inbox.findIndex((m) => m.t === t); if (i >= 0) return inbox.splice(i, 1)[0]; await sleep(5); } return null; } }));
});
try {
  const H = 'a'.repeat(16), a = await page(), b = await page(), c = await page(), d = await page();
  a.say({ t: 'join', room: 'lab-steps', ground: H, name: 'Anna', car: 'swb', kit: 'lift-5.tyres-35' });
  const wa = await a.got('welcome');
  b.say({ t: 'join', room: 'lab-steps', ground: H, name: 'Ben', kit: 'lift-5000' });
  const wb = await b.got('welcome'), seen = await a.got('peer');
  check(wa.peers.length === 0 && wb.peers.length === 1 && wb.peers[0].name === 'Anna' && wb.peers[0].car === 'swb' && wb.peers[0].kit === 'lift-5.tyres-35' && seen.kit === '' && seen.name === 'Ben' && seen.id === wb.id && wa.id !== wb.id, 'server: the second driver on a track is told who is there and with which upgrades, and the first that someone came');
  c.say({ t: 'join', room: 'lab-steps', ground: 'b'.repeat(16), name: 'Cy' }); d.say({ t: 'join', room: 'lab-mud', ground: H, name: 'Di' });
  const refused = await c.got('refused'), wd = await d.got('welcome');
  const pose = new Array(32).fill(0).map((_, i) => i / 8);
  a.say({ t: 'pose', p: pose }); const pb = await b.got('pose');
  c.say({ t: 'pose', p: pose }); a.say({ t: 'pose', p: [1, 2] }); a.say({ t: 'pose', p: 'no' }); a.ws.send('not json'); a.say({ t: 'join', room: 'x' });
  await sleep(120);
  check(refused.why === 'ground' && refused.drivers === 2 && wd.peers.length === 0 && pb.id === wa.id && pb.p.length === 32 && pb.p[8] === 1 && !a.inbox.some((m) => m.t === 'pose') && !b.inbox.some((m) => m.t === 'pose') && !d.inbox.some((m) => m.t === 'pose' || m.t === 'peer') && (await a.got('refused')).why === 'malformed',
    'server: a pose goes to the others on the same track and to nobody else; a driver on other ground is refused ("ground") and passes nothing on; nonsense is dropped');
  // How worn a truck is: to the others there, and to whoever comes later.
  const worn = new Array(23).fill(0); worn[0] = 100; b.inbox.length = 0; c.say({ t: 'damage', d: worn }); a.say({ t: 'damage', d: [1, 2] }); a.say({ t: 'damage', d: 'no' }); a.say({ t: 'damage', d: worn });
  const hurt = await b.got('damage'), e = await page(); e.say({ t: 'join', room: 'lab-steps', ground: H, name: 'Eve' }); const we = await e.got('welcome'); a.say({ t: 'damage', d: [] }); const mended = await b.got('damage'); await sleep(60);
  check(hurt.id === wa.id && hurt.d[0] === 100 && mended.d.length === 0 && we.peers.find((p) => p.id === wa.id).d[0] === 100 && !we.peers.find((p) => p.id === wb.id).d && !b.inbox.some((m) => m.t === 'damage') && !d.inbox.some((m) => m.t === 'damage') && !a.inbox.some((m) => m.t === 'damage'), 'server: how worn a truck is goes to the others on the track and to whoever comes later; nonsense and a driver on other ground are not heard'); e.ws.close(); await b.got('left'); await a.got('left'); b.inbox.length = a.inbox.length = 0;
  for (let i = 0; i < 100; i++) a.say({ t: 'pose', p: pose });
  await sleep(250);
  const flood = b.inbox.filter((m) => m.t === 'pose').length; b.inbox.length = 0;
  b.ws.close(); const left = await a.got('left');
  check(flood > 0 && flood <= 30 && left && left.id === wb.id && server.drive.rooms.get('lab-steps').members.size === 1, `server: of 100 poses sent in one burst ${flood} are passed on (the limit here is 30 a second); when a driver goes, the others are told`);
  const foreign = await page(at, { Origin: 'http://evil.example' }).then(() => 'let in', () => 'refused'), otherPort = await page(at, { Origin: `http://127.0.0.1:${port + 1}` }).then(() => 'let in', () => 'refused'), nullOrigin = await page(at, { Origin: 'null' }).then(() => 'let in', () => 'refused'), own = await page(at, { Origin: `http://127.0.0.1:${port}` }).then((p) => { p.ws.close(); return 'let in'; }, () => 'refused'), elsewhere = await page(`ws://127.0.0.1:${port}/api/other`).then(() => 'let in', () => 'refused');
  const plain = await fetch(`http://127.0.0.1:${port}/api/drive`).then((r) => r.status);
  check(foreign === 'refused' && otherPort === 'refused' && nullOrigin === 'refused' && own === 'let in' && elsewhere === 'refused' && plain === 404, 'server: a page of another site or another local port, an Origin of "null", and another address cannot connect; this server\'s own page can');

  // End to end: two pages on the steps lab. One drives; on the other, its truck is where the first one put it.
  for (const p of [a, c, d]) p.ws.close();
  for (let w = 0; w < 1000 && server.drive.rooms.size; w += 10) await sleep(10);   // the track is empty again
  server.drive.limit.posesPerSecond = 1e6;
  const one = await buildLab(lab), two = await buildLab(lab), hash = groundHash(one.terrain);
  const world = new World(one.terrain), truck = world.add(), far = new Vehicle(two.terrain), ghost = new Ghost(far);
  const here = await page(), there = await page();
  here.say({ t: 'join', room: roomOf(one.terrain.lab), ground: hash, name: 'Driver', car: 'stock' }); await here.got('welcome');
  there.say({ t: 'join', room: roomOf(two.terrain.lab), ground: groundHash(two.terrain), name: 'Watcher', car: 'stock' });
  const hello = await there.got('welcome');
  world.send({ type: 'transfer', value: '4L' });
  let shown = 0, apart = Infinity;
  for (let i = 0; i < 6000; i++) {
    if (i % 16 === 0) world.send({ type: 'drive', fwd: 0.6, back: 0, steer: 0.1, hand: 0, dt: 0.016 });
    world.tick();
    if (i % 50 === 0) { here.say({ t: 'pose', p: packPose(truck, world.time) }); await sleep(2); }
    for (const m of there.inbox.splice(0)) if (m.t === 'pose') ghost.push(m.p, world.time);
    if (i > 500 && i % 50 === 25 && ghost.apply(world.time)) { shown++; apart = Math.hypot(far.chassis.px - truck.chassis.px, far.chassis.pz - truck.chassis.pz, far.chassis.py - truck.chassis.py); }
  }
  const moved = Math.hypot(truck.chassis.px - one.terrain.zones[0].x, truck.chassis.pz - one.terrain.zones[0].z);
  const behind = apart / Math.abs(truck.speed);   // how long ago the truck was where the other page draws it
  check(hello.peers.length === 1 && hello.peers[0].name === 'Driver' && shown > 80 && moved > 4 && behind > 0.08 && behind < 0.25 && Math.abs(far.pitch - truck.pitch) < 0.05,
    `end to end: through the server, a truck driven ${moved.toFixed(0)} m over the steps lab on one page is drawn on the other where it was ${(behind * 1000).toFixed(0)} ms before (${(apart * 100).toFixed(0)} cm back at ${truck.kmh.toFixed(0)} km/h), at the same tilt`);
  for (const p of [here, there]) p.ws.close();
} catch (e) { check(false, `the server checks stopped: ${e.stack.split('\n').slice(0, 3).join(' | ')}`); } finally { await new Promise((r) => server.close(r)); }
