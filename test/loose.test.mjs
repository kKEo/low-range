// What a driver sees of damage, without a screen: the wheel that rolls away (src/loose.js), how worn and lost parts are drawn, the dents (src/render/dents.js),
// steam and smoke, and the words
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
import { ModelView } from '../src/render/modelView.js';
import { Effects } from '../src/render/effects.js';
import { Coat } from '../src/render/dirt.js';
import { RIG } from '../src/model.js';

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
// Dents. Every corner of what is drawn of the body, as [where it is on the truck, its normal there], with the truck at rest.
const DENTS = PARTS.length, COUNT = 12;
const corners = (view) => view.wreck.shell.map(({ mesh, to }) => { const P = mesh.geometry.attributes.position, N = mesh.geometry.attributes.normal, n3 = new THREE.Matrix3().getNormalMatrix(to), at = [], n = []; for (let i = 0; i < P.count; i++) { at.push(new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(to)); n.push(new THREE.Vector3().fromBufferAttribute(N, i).applyMatrix3(n3).normalize()); } return { mesh, at, n }; });
const settle = (view, n = 40) => { for (let i = 0; i < n; i++) view.wreck.update(1 / 60); };
const AXIS = ['z', 'z', 'z', 'z', 'z', 'z', 'x', 'x', 'x', 'x', 'y', 'y'], SIGN = [-1, -1, -1, 1, 1, 1, -1, 1, -1, 1, -1, -1];
{
  const v = truck(ground()), D = v.damage, view = new TruckView(new THREE.Scene(), v), coat = new Coat(v, view), shapes = view.wreck.shell.map((s) => s.mesh.geometry), paints = view.wreck.shell.map((s) => s.mesh.material); settle(view);
  const same = () => view.wreck.shell.every((s, i) => s.mesh.geometry === shapes[i]); check(same() && !view.wreck.own.length && coat, 'dents: a whole truck is drawn from the shapes it came with, and nothing is made for it');
  // One after the other, each place alone.
  const wrong = [], rows = [];
  for (let k = 0; k < COUNT; k++) {
    D.state[DENTS + k] = 1e-9 + 0.0045; settle(view); const p = D.places[k], before = corners(view); D.state[DENTS + k] = 0.2; settle(view); const after = corners(view), a = AXIS[k], name = `place ${k}`; let deepest = 0, far = 0, aside = 0, back = 0, flat = 0;
    before.forEach(({ at, n }, m) => at.forEach((q, i) => { const to = after[m].at[i], d = (to[a] - q[a]) * SIGN[k], all = to.distanceTo(q), out = Math.hypot(...['x', 'y', 'z'].filter((x) => x !== a).map((x) => q[x] - p['xyz'.indexOf(x)])); deepest = Math.max(deepest, d); if (all > 0.001) far = Math.max(far, out); aside = Math.max(aside, Math.sqrt(Math.max(0, all * all - d * d))); back = Math.min(back, d); flat = Math.max(flat, Math.abs(after[m].n[i].length() - 1)); }));
    if (!(deepest > 0.1 && deepest < 0.27 && far < 0.9 && aside < 1e-5 && back > -1e-5 && flat < 1e-5)) wrong.push(`${name}: ${[deepest, far, aside, back, flat].map((x) => x.toFixed(3))}`); rows.push(deepest); D.state[DENTS + k] = 0; settle(view); if (!same()) wrong.push(`${name}: not as before`);
  }
  check(!wrong.length, wrong.length ? `dents: ${wrong.join('; ')}` : `dents: at each of the ${COUNT} places the body goes in and only in, by ${Math.round(Math.min(...rows) * 100)} to ${Math.round(Math.max(...rows) * 100)} cm for 20 cm of dent, nothing further off than 90 cm moves, and without the dent it has the shapes it came with`);
  // No gaps: corners that lay together still do. And the normals go with the slope. By area, for a splinter between two corners of a wheel arch faces anywhere.
  const ends = (list) => { const at = new Map(); list.forEach((c, m) => { if (m < 2) c.at.forEach((q, i) => { const key = `${m} ${['x', 'y', 'z'].map((x) => Math.round(q[x] * 1e4)).join()}`; if (!at.has(key)) at.set(key, []); at.get(key).push([m, i]); }); }); return [...at.values()].filter((x) => x.length > 1); };
  D.state.fill(0.0045, DENTS, DENTS + COUNT); settle(view); const plain = corners(view), pairs = ends(plain); for (const [k, d] of [[0, 0.25], [1, 0.1], [6, 0.22], [9, 0.15], [4, 0.2], [10, 0.12]]) D.state[DENTS + k] = d; settle(view); const bent = corners(view);
  const gap = Math.max(...pairs.map((g) => Math.max(...g.map(([m, i]) => bent[m].at[i].distanceTo(bent[g[0][0]].at[g[0][1]])))));
  let turned = 0, askew = 0, seen = 0; const paint = bent[0], I = paint.mesh.geometry.index, e1 = new THREE.Vector3(), e2 = new THREE.Vector3(); for (let i = 0; i < I.count; i += 3) { const [a, b, c] = [0, 1, 2].map((j) => I.getX(i + j)), f = e1.subVectors(paint.at[b], paint.at[a]).cross(e2.subVectors(paint.at[c], paint.at[a])), size = f.length(); if (size < 1e-9) continue; f.divideScalar(size); const m = Math.min(f.dot(paint.n[a]), f.dot(paint.n[b]), f.dot(paint.n[c])); seen += size; if (m < 0) turned += size; if (m < 0.7) askew += size; }
  check(pairs.length > 5000 && gap < 0.001 && turned < seen * 0.003 && askew < seen * 0.03, `dents: no gap opens where panels meet (${(gap * 1000).toFixed(2)} mm at most, at ${pairs.length} corners), and the light falls on a dent as it slopes (on ${(askew / seen * 100).toFixed(1)} % of the surface it is off by more than 45°, and on ${(turned / seen * 100).toFixed(2)} % it is turned round)`);
  check(view.wreck.shell.every((s, i) => s.mesh.material === paints[i]) && !view.wreck.shell.some((s) => view.driver.group === s.mesh.parent || ['steering_wheel', 'gear_lever', 'fan'].includes(s.mesh.name)) && view.wreck.shell.some((s) => s.mesh.name === 'bonnet'), 'dents: the dirt stays on, the bonnet has dents like the rest, and the driver and what moves in the cab have none');
  const t = (() => { const n = 20000, t0 = performance.now(); v.recover(); settle(view, 1); for (let i = 0; i < n; i++) view.wreck.update(0.016); return (performance.now() - t0) / n; })();
  check(same() && t < 0.05, 'dents: R puts every point back where it was, and a whole truck costs no time worth the name');
}
{
  // Two trucks from one model, whose body is turned and scaled in the file, and whose shapes have an index.
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d), model = new THREE.Group(), body = new THREE.Group(); body.name = RIG.body; body.rotation.y = Math.PI / 2; body.scale.setScalar(0.01); body.add(new THREE.Mesh(box(430, 60, 170), new THREE.MeshStandardMaterial({ name: 'paint' }))); const pane = new THREE.Mesh(box(100, 40, 1), new THREE.MeshStandardMaterial({ name: 'glass', transparent: true, opacity: 0.3 })); pane.position.set(0, 60, 85); body.add(pane);
  const hood = new THREE.Mesh(box(120, 3, 150), new THREE.MeshStandardMaterial({ name: 'paint' })); hood.name = 'bonnet'; hood.position.set(-150, 32, 0); body.add(hood); model.add(body); for (const n of [...RIG.axles, ...RIG.wheels]) { const m = new THREE.Mesh(box(0.3, 0.8, 0.8), new THREE.MeshStandardMaterial()); m.name = n; model.add(m); }
  const scene = new THREE.Scene(), vs = [truck(ground()), truck(ground())], views = vs.map((v) => new ModelView(scene, v, model.clone(true))), shell = views[0].wreck.shell[0].mesh.geometry, D = vs[0].damage; for (const w of views) settle(w);
  const nose = (w) => { const c = corners(w)[0]; return Math.max(...c.at.map((q) => (Math.abs(q.x) < 0.1 && Math.abs(q.y - 0.05) < 0.1 ? q.z : -9))); };
  const shared = shell === views[1].wreck.shell[0].mesh.geometry; D.state[DENTS + 1] = 0.005; vs[1].damage.state[DENTS + 4] = 0.005; for (const w of views) settle(w); const was = nose(views[0]); D.state[DENTS + 1] = 0.2; for (const w of views) settle(w);
  check(shared && Math.abs(was - 2.15) < 0.02 && was - nose(views[0]) > 0.12 && Math.abs(nose(views[1]) - 2.15) < 0.01 && views[1].wreck.shell[0].mesh.geometry !== views[0].wreck.shell[0].mesh.geometry, `dents: of two trucks drawn from one model the one that was hit has its nose ${Math.round((was - nose(views[0])) * 100)} cm further in, also where the file has its body turned and scaled, and the other has not`);
  // Wrecked: the bonnet is up and the windows are gone. Mended, neither.
  const up = () => 2 * Math.acos(Math.min(1, Math.abs(views[0].body.node.getObjectByName('bonnet').quaternion.dot(rest)))), rest = views[0].body.node.getObjectByName('bonnet').quaternion.clone(), glass = [...views[0].glass.keys()][0], clear = () => glass.visible;
  const shut = [up(), clear()]; D.state[BODY] = 1; D.refresh(); let most = 0; for (let i = 0; i < 300; i++) { views[0].wreck.update(1 / 60); most = Math.max(most, up()); } const open = [up(), clear()], others = [...views[1].glass.keys()][0].visible;
  const lid = views[0].body.node.getObjectByName('bonnet'); views[0].wreck.onBonnet(true); const away = lid.visible; views[0].wreck.onBonnet(false); const there = lid.visible; vs[0].recover(); settle(views[0], 1); views[0].wreck.onBonnet(true); const back = [up(), clear(), lid.visible];
  check(shut[0] < 1e-3 && shut[1] && open[0] > 0.9 && open[0] < 1 && most > open[0] && most < 1.7 && !open[1] && others && !away && there && back[0] < 1e-3 && back[1] && back[2] && views[0].wreck.shell[0].mesh.geometry === shell, `wrecked: the bonnet springs up to ${Math.round(open[0] * 57)}°, the windows are gone, and not those of a truck beside it; the camera on the bonnet does not look at its underside; after the repair it is shut and glazed`);
}
{
  const v = truck(ground()), fx = new Effects(new THREE.Scene()), made = []; fx.fx.emit = (...a) => made.push(a); const puffs = (wear, share = 1) => { v.damage.state[ENGINE] = wear; v.damage.refresh(); made.length = 0; fx.share = share; for (let i = 0; i < 300; i++) fx.steam(v, 1 / 60); return made.length / 5; };
  const none = puffs(0.5), some = puffs(0.6), steam = puffs(0.95), white = made.every((p) => p[6] > 0.6), c = v.chassis, near = made.every((p) => p[2] - c.pz > 1.3 && p[2] - c.pz < 2.2 && p[1] > c.py), light = puffs(0.95, 0.4), smoke = puffs(1), dark = made.every((p) => p[6] < 0.1); v.recover(); const mended = puffs(0);
  check(none === 0 && some > 5 && steam > some * 1.5 && white && near && light < steam * 0.5 && smoke > 10 && dark && mended === 0, `engine: no steam up to half worn, then ${some.toFixed(0)} to ${steam.toFixed(0)} puffs a second from under the bonnet, fewer with light graphics, and dark smoke when it has stopped`);
}
{
  const v = truck(ground()), D = v.damage, say = (...parts) => { D.state.fill(0); for (const p of parts) D.state[p] = 1; D.refresh(); return brokenWords(D); }, rows = [say(WHEEL), say(SPRING + 3), say(STEERING), say(ENGINE), say(BODY), say(WHEEL, ENGINE), say(WHEEL, WHEEL + 1, SPRING, SPRING + 1, STEERING, ENGINE, BODY)];
  const all = PARTS.every((_, i) => /Press R to repair (it|them), about 5 seconds\.$/.test(say(i)));
  check(say() === '' && all && rows[0] === 'The front left wheel is off. Press R to repair it, about 5 seconds.' && rows[1].startsWith('The rear right spring is broken') && rows[5] === 'Broken: front left wheel and engine. Press R to repair them, about 5 seconds.' && rows[6] === 'Broken: 2 wheels, 2 springs, steering, engine and body. Press R to repair them, about 5 seconds.', `words: each part that breaks is named, with what to do about it. All at once: "${rows[6]}"`);
  check(mendWords(1, false) === 'Back on your wheels. You can drive on in 1 second.' && mendWords(1, true) === 'Back on your wheels. The repair takes 1 second.' && mendWords(4.96, true).includes('5 seconds'), 'words: R says how long the repair takes, and of a whole truck when it can drive on');
  const looks = [0, 0.005, 0.02, 0.33, 0.5, 0.8, 0.999, 1].map(lookOf);
  check(looks[0].full === 0 && looks[1].full === 0 && looks[2].full > 0.1 && looks.map((l) => l.colour).join() === 'moss,moss,moss,moss,amber,signal,signal,signal' && looks.map((l) => l.crossed).join() === 'false,false,false,false,false,false,false,true', 'indicator: a part fills up from green through amber to red, and only a broken one is crossed out');
}
{
  const was = pickedDamage(), kept = new Map(); globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, x) => kept.set(k, x) }; const fresh = pickedDamage(); keepDamage(false); const off = pickedDamage(); keepDamage(true); const on = pickedDamage();
  check(was && fresh && !off && on, 'switch: damage is on until it is switched off, which the browser keeps; without storage it is on');
}
