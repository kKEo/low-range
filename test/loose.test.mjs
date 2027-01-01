// What a driver sees of damage, without a screen: the wheel that rolls away (src/loose.js), how worn and lost parts are drawn, and the words
// (src/damagePanel.js). Run: node test/loose.test.mjs
import * as THREE from '../vendor/three.module.js';
import { LooseWheel, LooseWheels } from '../src/loose.js';
import { brokenWords, mendWords, lookOf, pickedDamage, keepDamage } from '../src/damagePanel.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { analyticGround } from '../src/physics/ground.js';
import { PARTS, WHEEL, SPRING, STEERING, ENGINE, BODY } from '../src/physics/damage.js';
import { SURF } from '../src/surfaces.js';
import { Terrain } from '../src/terrain.js';
import { TruckView } from '../src/render/truck.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const ground = (f = () => 0, surf = SURF.DIRT) => analyticGround(f, surf);
const truck = (g, speed = 0) => { const v = new Vehicle(g); v.damage.on = true; v.reset(0, 0, 0); for (const b of [v.chassis, ...v.axles.map((a) => a.body)]) b.vz = speed; for (const w of v.wheels) w.omega = speed / v.cfg.tire.radius; v.step(0.001); return v; };
/** A wheel leaves a truck that goes `speed` m/s, and is watched for `most` seconds. */
const roll = (g, speed, i = 0, most = 60) => { const v = truck(g, speed), w = new LooseWheel(g, v.cfg.tire.radius, v.cfg.tire.width).leave(v, v.wheels[i]); let t = 0, top = -1e9, low = 1e9; for (; t < most && !w.still && !w.gone; t += 1 / 60) { w.update(1 / 60); top = Math.max(top, w.py - g.probeAt(w)); low = Math.min(low, w.py - g.probeAt(w)); } return { w, t, top, low }; };
const withHeight = (g) => { const o = new Float64Array(3); g.probeAt = (w) => { g.probe(w.px, w.pz, o); return o[0]; }; return g; };

{
  const flat = withHeight(ground()), rows = [0, 5, 15, 30].map((s) => [s, roll(flat, s)]), wrong = rows.filter(([s, r]) => !r.w.still || Math.abs(r.w.px) > 20 || r.top > 1.2 || r.low < 0.1 || (s >= 5 && !(r.w.pz > s * 2)) || Math.abs(r.w.py - (Math.abs(r.w.r10) > 0.7 ? 0.14 : 0.41)) > 0.04);
  check(!wrong.length, `loose: on level ground a wheel comes to rest, lying on the ground and not in it: ${rows.map(([s, r]) => `off at ${Math.round(s * 3.6)} km/h after ${r.t.toFixed(0)} s and ${Math.hypot(r.w.px, r.w.pz).toFixed(0)} m`).join(', ')}${wrong.length ? `. Wrong at ${wrong.map(([s]) => `${s} m/s`).join(', ')}` : ''}`);
  const slope = withHeight(ground((x, z) => -z * 0.25)), down = roll(slope, 1, 0, 8);
  check(down.w.pz > 15 && !down.w.still && down.low > 0.1, `loose: down a slope of 14° it rolls on and on: ${down.w.pz.toFixed(0)} m in 8 s`);
  const left = roll(flat, 8, 0, 1).w, right = roll(flat, 8, 1, 1).w;
  check(left.px > 1.2 && right.px < -1.2, `loose: it leaves to its own side, the left one by ${left.px.toFixed(1)} m in the first second and the right one by ${(-right.px).toFixed(1)} m`);
}
{
  const g = withHeight(ground()); const v = truck(g, 9), w = new LooseWheel(g, 0.41, 0.28).leave(v, v.wheels[0]), x = w.px; g.propsNear = () => [{ x, z: 9, y: 0, r: 0.3, h: 6, solid: 0.5 }]; w.vx = w.vy = 0; let near = 9;
  for (let t = 0; t < 4; t += 1 / 60) { w.update(1 / 60); near = Math.min(near, Math.hypot(w.px - x, w.pz - 9)); }
  check(near > 0.35 && w.pz < 9, `loose: a trunk stops it, ${near.toFixed(2)} m from the middle of the tree`);
  const pond = withHeight(ground()); pond.fluidAt = (x, z, out) => { out[0] = 1.5; return 1; }; const f = truck(pond), fl = new LooseWheel(pond, 0.41, 0.28).leave(f, f.wheels[0]); fl.py = 1; for (let t = 0; t < 12; t += 1 / 60) fl.update(1 / 60);
  check(Math.abs(fl.py - 1.5) < 0.3, `loose: in deep water it floats (its middle ${(fl.py - 1.5).toFixed(2)} m from the surface)`);
  const edge = withHeight(Object.assign(ground(), { half: 30 })), e = roll(edge, 20); check(e.w.gone, 'loose: over the edge of the map it is gone');
}
{
  const v = truck(ground()), loose = new LooseWheels(v), scene = new THREE.Scene(), view = new TruckView(scene, v); view.loose = loose.list; const see = () => { v.damage.refresh(); loose.update(1 / 60); view.update(false); return view.wheels.map((m) => m.visible); };
  const hub = (i) => { const o = new Float64Array(3), w = v.wheels[i]; v.axles[w.axle].body.toWorld(w.lx, 0, 0, o); return view.wheels[i].position.distanceTo(new THREE.Vector3(...o)); };
  const axle = (i) => { const b = v.axles[v.wheels[i].axle].body; return Math.acos(Math.min(1, Math.abs(new THREE.Vector3(1, 0, 0).applyQuaternion(view.wheels[i].quaternion).dot(new THREE.Vector3(b.r00, b.r10, b.r20))))) * 180 / Math.PI; };
  see(); const whole = [hub(0), axle(0), axle(1)]; v.damage.state[WHEEL + 1] = 0.9; see(); const wobble = axle(1);
  v.damage.state[WHEEL] = 1; for (let i = 0; i < 90; i++) see(); const away = hub(0), first = loose.list[0];
  check(Math.max(...whole) < 0.1 && wobble > 3 && wobble < 9 && away > 1 && view.wheels[0].visible && hub(1) < 1e-6, `drawn: a whole wheel sits straight, one that is worn by 90 % askew by ${wobble.toFixed(0)}°, and one that came off is drawn ${away.toFixed(1)} m from its hub, where it has rolled to`);
  const tie = () => view.suspension.steer.tie.meshes[0].visible, had = tie(); v.damage.state[STEERING] = 1; see(); const gone = tie();
  view.loose = null; see(); const hidden = view.wheels[0].visible; view.loose = loose.list; v.recover(); see();
  check(had && !gone && !hidden && tie() && view.wheels[0].visible && hub(0) < 1e-6 && loose.list[0] === null && first, 'drawn: a broken tie rod is gone; where nobody keeps the loose wheels, one that is off is not drawn; after the repair all is in its place');
}
{
  const v = truck(ground()), D = v.damage, say = (...parts) => { D.state.fill(0); for (const p of parts) D.state[p] = 1; D.refresh(); return brokenWords(D); }, rows = [say(WHEEL), say(SPRING + 3), say(STEERING), say(ENGINE), say(BODY), say(WHEEL, ENGINE), say(WHEEL, WHEEL + 1, SPRING, SPRING + 1, STEERING, ENGINE, BODY)];
  const all = PARTS.every((_, i) => /Press R to repair (it|them), about 5 seconds\.$/.test(say(i)));
  check(say() === '' && all && rows[0] === 'The front left wheel is off. Press R to repair it, about 5 seconds.' && rows[1].startsWith('The rear right spring is broken') && rows[5] === 'Broken: front left wheel and engine. Press R to repair them, about 5 seconds.' && rows[6] === 'Broken: 2 wheels, 2 springs, steering, engine and body. Press R to repair them, about 5 seconds.', `words: each part that breaks is named, with what to do about it. All at once: "${rows[6]}"`);
  check(mendWords(0) === 'Recovered: back on your wheels.' && mendWords(1) === 'Back on your wheels. The repair takes 1 second.' && mendWords(4.96).includes('5 seconds'), 'words: R says how long the repair takes, and nothing of it for a whole truck');
  const looks = [0, 0.005, 0.02, 0.33, 0.5, 0.8, 0.999, 1].map(lookOf);
  check(looks[0].full === 0 && looks[1].full === 0 && looks[2].full > 0.1 && looks.map((l) => l.colour).join() === 'moss,moss,moss,moss,amber,signal,signal,signal' && looks.map((l) => l.crossed).join() === 'false,false,false,false,false,false,false,true', 'indicator: a part fills up from green through amber to red, and only a broken one is crossed out');
}
{
  const was = pickedDamage(), kept = new Map(); globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, x) => kept.set(k, x) }; const fresh = pickedDamage(); keepDamage(false); const off = pickedDamage(); keepDamage(true); const on = pickedDamage();
  check(was && fresh && !off && on, 'switch: damage is on until it is switched off, which the browser keeps; without storage it is on');
}
