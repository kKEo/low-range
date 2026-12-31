// Checks the drawing without a screen: which graphics level is drawn for a pick, when frames count as slow, and the water of puddles
// and pools: its shape, its look, and that it is drawn anew when it changes.
// Run: node test/graphics.test.mjs
import { GRAPHICS, FULL, LIGHT, AUTO, SLOW, LATE, Pace, levelFor, pickedGraphics, keepGraphics, EFFECTS, pickedEffects, keepEffect, effectsFor, lessThan } from '../src/graphics.js';
import { World } from '../src/world.js';
import { Terrain } from '../src/terrain.js';
import * as THREE from '../vendor/three.module.js';
import * as E from '../src/terrainEdit.js';
import { TerrainView, openSky } from '../src/render/terrainMesh.js';
import { farShade, farShadows, buildTrees, Particles } from '../src/render/world.js';
import { soilMaterial, rutMudMaterial, pitMudMaterial, plainSoil, Kinds, SOILS } from '../src/render/soil.js';
import { SETS, cloud, CLOUD } from '../src/render/grain.js';
import { GROUND_SURFACES, SURF } from '../src/surfaces.js';
import { KEPT, changed } from './shader.mjs';
import { CameraRig } from '../src/render/cameraRig.js';
import { poolMesh, poolMaterial, lakeMaterial, Rings, MURKY } from '../src/render/pools.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { Lens, Motion, EXPOSURE, shadeAt, usualFor, thickAt } from '../src/render/lens.js';
import fs from 'node:fs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };

check(levelFor(AUTO, true) === LIGHT && levelFor(AUTO, false) === FULL && levelFor(AUTO, false, true) === LIGHT, 'automatic: light on a phone or where full was slow, full elsewhere');
check(levelFor('full', true, true) === FULL && levelFor('light', false) === LIGHT, 'a level that was picked is kept, also on a phone and when it is slow');
check(['ratio', 'shadows', 'dust', 'ground'].every((k) => LIGHT[k] < FULL[k] && LIGHT[k] > 0) && new Set(GRAPHICS.map((g) => g.id)).size === GRAPHICS.length, 'light is lighter than full in every number');

const store = new Map();
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, configurable: true });
const first = pickedGraphics(); keepGraphics('light'); const kept = pickedGraphics(); keepGraphics('gone');
check(first === AUTO && kept === 'light' && pickedGraphics() === AUTO, 'the pick is kept in the browser; one that is not known counts as automatic');

// --- sun shafts and motion blur (src/render/lens.js) ---
const asTheyCome = pickedEffects(), still = pickedEffects(true); keepEffect('blur', true); keepEffect('shafts', false); const mine = pickedEffects(true);
check(asTheyCome.shafts && asTheyCome.blur && still.shafts && !still.blur && mine.blur && !mine.shafts, 'effects: on as they come, but no motion blur where the system asks for less motion; what was picked is kept and counts for more');
const both = { shafts: true, blur: true }, none = { shafts: false, blur: false };
check(EFFECTS.every(({ id }) => effectsFor(FULL, both)[id] && !effectsFor(LIGHT, both)[id]), 'effects: with full graphics only');
check(lessThan(FULL, both) === 'effects' && lessThan(FULL, { ...none, blur: true }) === 'effects' && lessThan(FULL, none) === 'light' && lessThan(LIGHT, none) === '', 'effects: slow frames take them away first, and full graphics after that');
{
  const wood = Array.from({ length: 60 }, (_, i) => ({ x: (i % 8) * 6 - 21, z: Math.floor(i / 8) * 6 - 21, r: 0.22, h: 9 })), rocks = wood.map((t) => ({ ...t, r: 1.5, h: 1 }));
  const inWood = shadeAt(wood, 0, 0, 0.56), few = shadeAt(wood.slice(0, 6), 0, 0, 0.56);
  check(shadeAt([], 0, 0, 0.56) === 0 && shadeAt(rocks, 0, 0, 0.56) === 0 && few > 0 && few < inWood && inWood > 0.4 && inWood < 1 && shadeAt(wood, 200, 0, 0.56) === 0 && usualFor(inWood) < usualFor(few) && usualFor(0) > 0.95,
    `shafts: they show among trees and not in the open (shade ${inWood.toFixed(2)} in a wood)`);
}
{
  // Without a screen: what is drawn into what. A browser that cannot do it gets the plain picture, is told once, and is not asked again.
  const log = [], gl = { NO_ERROR: 0, getError: () => 0, isContextLost: () => false };
  const renderer = { debug: {}, info: {}, at: null, broken: false, setRenderTarget(t) { this.at = t; }, getContext: () => gl, wide: 801, getDrawingBufferSize(v) { return v.set(this.wide, 601); }, render(what) { if (this.at && this.broken) throw new Error('no such format'); log.push([what.isScene ? 'scene' : 'pass', this.at]); } };
  const sun = new THREE.DirectionalLight(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), told = [], lens = new Lens(renderer, sun, (e) => told.push(e.message));
  sun.shadow.map = { depthTexture: new THREE.DepthTexture(4, 4) };
  const drawn = (on) => { log.length = 0; lens.set(on); lens.render(scene, camera); return log.map(([w, t]) => `${w}${t ? ` ${t.width}x${t.height}` : ''}`).join(', '); };
  const off = drawn(none), shafts = drawn({ shafts: true, blur: false }), picture = lens.targets.scene, freed = drawn(none) === 'scene' && lens.targets === null;
  check(off === 'scene' && shafts === 'scene 801x601, pass 400x300, pass 400x300, pass' && freed, `lens: with nothing on, the scene goes straight to the canvas, and nothing is held (${shafts})`);
  // The picture has to come out as on the canvas, and three.js does that for a target of this kind only. Look here after an update of vendor/.
  const three = fs.readFileSync(new URL('../vendor/three.module.js', import.meta.url), 'utf8');
  check(picture.isXRRenderTarget && picture.texture.colorSpace === THREE.SRGBColorSpace && picture.texture.internalFormat === 'RGBA8' && picture.samples === 4
    && /currentRenderTarget === null \|\| currentRenderTarget\.isXRRenderTarget === true/.test(three) && /currentRenderTarget\.isXRRenderTarget === true \? currentRenderTarget\.texture\.colorSpace/.test(three), 'lens: three.js draws into its target with the tone and the colours of the canvas');
  drawn({ shafts: true, blur: false }); renderer.wide = 1000; const wider = drawn({ shafts: true, blur: false });
  check(wider === 'scene 1000x601, pass 500x300, pass 500x300, pass' && lens.targets.motion.width === 1000, `lens: it follows the size of the canvas (${wider})`);
  renderer.broken = true; const warn = drawn(both), again = drawn(both);
  check(warn === 'scene' && again === 'scene' && told.length === 1 && lens.broken && !lens.active, 'lens: a browser that cannot do it gets the plain picture, and is told once');
}

// Motion blur: where each point was in the picture before, by the matrices the shader gets.
{
  const flat = () => new World(Terrain.flat({ size: 256, cell: 0.5, level: 10, surface: 0 })), M = 1 + 4, eye = (cam) => new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
  /** How far (x, y, z), a point of kind k, goes across the picture while the shutter is open, in half widths and half heights. */
  const go = (m, cam, k, p) => { const q = new THREE.Vector4(p.x, p.y, p.z, 1).sub(new THREE.Vector4(...eye(cam), 0)).applyMatrix4(m.uniforms.uWas.value[k]), n = p.clone().project(cam), s = m.uniforms.uShare.value; return new THREE.Vector2((n.x - q.x / q.w) * s, (n.y - q.y / q.w) * s); };
  /** A camera that rides beside the truck, or stands. */
  const look = (cam, c, side = 7) => { cam.position.set(c.px + side, c.py + 1, c.pz); cam.lookAt(c.px, c.py, c.pz); cam.updateMatrixWorld(true); };
  const cam = () => { const c = new THREE.PerspectiveCamera(58, 16 / 9, 0.15, 6000); return c; };
  /** Roll at v m/s for one frame of dt, without physics: the body, the axles, and the wheels as they roll. */
  const roll = (v, speed, dt) => { for (const b of [v.chassis, ...v.axles.map((a) => a.body)]) b.pz += speed * dt; for (const w of v.wheels) w.angle += speed * dt / v.cfg.tire.radius; };
  const ride = (speed, dt, { cut = false, follow = true, side = 7 } = {}) => {
    const w = flat(), v = w.add(), c = cam(), m = new Motion(); for (let i = 0; i < 60; i++) w.update(0.03);
    look(c, v.chassis, side); const first = m.frame(c, [v], dt); roll(v, speed, dt); if (follow) look(c, v.chassis, side); if (cut) m.cut();
    return { v, c, m, first, on: m.frame(c, [v], dt) };
  };
  const { v, c, m, first, on } = ride(10, 1 / 60), k = v.chassis, at = new Float64Array(3); k.toWorld(0.8, 0.2, 0.4, at);
  const body = go(m, c, 1, new THREE.Vector3(...at)), ground = go(m, c, 0, new THREE.Vector3(k.px + 1, 10, k.pz)), ahead = new THREE.Vector3(k.px + 1, 10, k.pz + 1).project(c).sub(new THREE.Vector3(k.px + 1, 10, k.pz).project(c));
  check(!first && on && body.length() < 1e-6 && ground.length() > 0.01 && ground.x * ahead.x < 0, `blur: seen from a camera that goes along, the truck stands still and the ground runs backwards (${body.length().toExponential(1)} against ${ground.length().toFixed(3)})`);
  const off = [], top = [];   // a very short frame: in a long one the tread there has lifted off by the end
  for (const side of [7, -7]) for (const follow of [true, false]) {
    const r = ride(6, 1 / 960, { side, follow }), R = r.v.cfg.tire.radius;
    r.v.wheels.forEach((w, i) => { const hub = r.m.uniforms.uHub.value[i], h = new THREE.Vector3(hub.x, hub.y, hub.z).add(eye(r.c)), low = h.clone().setY(h.y - R), high = h.clone().setY(h.y + R), still = go(r.m, r.c, 0, low); off.push(go(r.m, r.c, M + i, low).sub(still).length()); top.push(go(r.m, r.c, M + i, high).sub(go(r.m, r.c, 0, high)).length()); });
  }
  check(Math.max(...off) < 3e-4 && Math.min(...top) > 0.015, `blur: where a rolling tyre stands on the ground it goes with the ground, on either side, and its top runs ahead (${Math.max(...off).toExponential(1)} against ${Math.min(...top).toFixed(3)})`);
  const lengths = [30, 60, 120].map((hz) => { const r = ride(10, 1 / hz); return go(r.m, r.c, 0, new THREE.Vector3(r.v.chassis.px + 1, 10, r.v.chassis.pz)).length(); });
  check(Math.max(...lengths) / Math.min(...lengths) < 1.01 && !ride(10, 1 / 60, { cut: true }).on && !ride(400, 1 / 60).on && !ride(10, 0).on, `blur: as long at 30, 60 and 120 frames a second (${lengths.map((l) => l.toFixed(4)).join(', ')}), and none after a cut, over a jump or when time stands still`);
  const spin = ride(0, 1 / 60); for (const w of spin.v.wheels) w.angle += 4; spin.m.frame(spin.c, [spin.v], 1 / 60);
  const hub = spin.m.uniforms.uHub.value[0], rim = new THREE.Vector3(hub.x, hub.y + 0.4, hub.z).add(eye(spin.c)), q = new THREE.Vector4(rim.x, rim.y, rim.z, 1).sub(new THREE.Vector4(...eye(spin.c), 0)).applyMatrix4(spin.m.uniforms.uWas.value[M]);
  check(Number.isFinite(q.x) && Math.abs(go(spin.m, spin.c, M, rim).x) < 0.12 && go(spin.m, spin.c, 0, rim).length() < 1e-6 && EXPOSURE < 1 / 60, 'blur: a wheel that spins on the spot smears, by no more than it can and stay a wheel, and the ground under it does not');
  // The next trucks count too, the nearest ones, and one that was put somewhere else goes with the ground for a frame.
  const w = flat(), all = Array.from({ length: 6 }, () => w.add()), cc = cam(), mm = new Motion(); all.forEach((x, i) => { x.reset?.(i * 6, 0, 0); for (const b of [x.chassis, ...x.axles.map((a) => a.body)]) b.px += [0, 40, 10, 100, 20, 30][i]; });
  look(cc, all[0].chassis); mm.frame(cc, all, 1 / 60); for (const b of [all[2].chassis, ...all[2].axles.map((a) => a.body)]) b.pz += 20; mm.frame(cc, all, 1 / 60);
  const there = new THREE.Vector3(all[2].chassis.px, all[2].chassis.py, all[2].chassis.pz);
  check(mm.uniforms.uTrucks.value === 4 && [1, 2, 3, 4].some((i) => go(mm, cc, i, there).length() < 1e-6), 'blur: of other trucks the nearest three, and one that was put somewhere else leaves no streak across the picture');
}

const run = (frames) => { const p = new Pace(), said = []; for (const ms of frames) { const a = p.frame(ms); if (a) said.push(a); } return said; };
const of = (ms, seconds) => new Array(Math.ceil(seconds * 1000 / ms)).fill(ms);
check(run(of(45, 3)).length === 0 && run(of(45, 5))[0] > SLOW, 'pace: slow frames count after a few seconds, not before');
check(run([...of(17, 2), 600, ...of(17, 3)]).every((a) => a < SLOW) && run(of(33.4, 9)).every((a) => a < SLOW), 'pace: one hitch, or a steady 30 frames a second, is not slow');
check(run([...of(45, 3), 60000, ...of(45, 3)]).length === 0, 'pace: a page that was in the background starts afresh');

const w = new World(Terrain.flat({ size: 64, cell: 0.5, level: 10, surface: 0 })), at = (ms) => { const was = w.step; for (let i = 0; i < 10; i++) w.update(ms / 1000); return (w.step - was) * w.dt * 1000 / (10 * ms); };
check(at(LATE - 1) > 0.97 && at(LATE * 1.5) < 0.7, 'pace: from the limit on, the world really does fall behind the clock');

// --- the water of puddles and pools (src/render/pools.js and terrainMesh.js) ---

const CH = 64;   // ground cells along the side of a chunk
const rnd = (seed) => { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
/** A pad at 10 m, shaped: fn(x, z) is how high its ground is over the pad there, metres. */
const pad = (cell, fn, size = 64) => { const t = Terrain.flat({ size, cell, level: 10, surface: 1 }); for (let k = 0; k < t.heights.length; k++) t.heights[k] += fn((k % t.nv) * cell - t.half, Math.floor(k / t.nv) * cell - t.half); return t; };
const dish = (r, deep, x0 = 0, z0 = 0) => (x, z) => -deep * Math.max(0, 1 - ((x - x0) ** 2 + (z - z0) ** 2) / (r * r));
const mm = (m) => `${(m * 1000).toFixed(2)} mm`;

/** Hold the water that is drawn on all of t against the ground and what stands on it: at `spots` points, near the pools. covers(x, z): is there water drawn? */
function drawnWater(t, spots) {
  const cells = new Map(), edges = new Map(), out = new Float64Array(3), r = rnd(5), said = { tris: 0, off: 0, deep: 0, open: 0, down: 0, wrong: 0, wet: 0, shallow: 0 };
  for (let cz = 0; cz < t.n / CH; cz++) for (let cx = 0; cx < t.n / CH; cx++) {
    const geo = poolMesh(t, cx * CH, cz * CH, CH); if (!geo) continue;
    const p = geo.attributes.position, d = geo.attributes.aDepth, I = geo.index.array;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); t.bare(x, z, out); said.deep = Math.max(said.deep, Math.abs(p.getY(i) - out[0] - d.getX(i))); }
    for (let i = 0; i < I.length; i += 3) {
      const V = [I[i], I[i + 1], I[i + 2]], q = V.map((v) => [p.getX(v), p.getZ(v), p.getY(v), d.getX(v)]), mx = (q[0][0] + q[1][0] + q[2][0]) / 3, mz = (q[0][1] + q[1][1] + q[2][1]) / 3;
      const area = (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]) - (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]);
      if (area < -1e-9) said.down++;
      if (area > 1e-6) said.off = Math.max(said.off, ...q.map((c) => Math.abs(c[2] - t.poolLevel(mx, mz))));
      const cell = Math.floor((mz + t.half) * t.inv) * t.n + Math.floor((mx + t.half) * t.inv); if (area > 1e-6) { if (!cells.has(cell)) cells.set(cell, []); cells.get(cell).push(q); }
      for (let e = 0; e < 3; e++) { const a = q[e], b = q[(e + 1) % 3], key = [a, b].map((c) => c.slice(0, 3).join()).sort().join(' '), was = edges.get(key); edges.set(key, was ? { n: was.n + 1 } : { n: 1, deep: Math.max(a[3], b[3]) }); }
      said.tris++;
    }
  }
  for (const { n, deep } of edges.values()) if (n === 1 && deep > 0) said.open++;   // the water ends there, and not on the ground
  const within = (q, x, z) => { let s = 0; for (let e = 0; e < 3; e++) { const a = q[e], b = q[(e + 1) % 3]; if ((b[1] - a[1]) * (x - a[0]) - (b[0] - a[0]) * (z - a[1]) >= 0) s++; } return s === 3; };
  said.covers = (x, z) => (cells.get(Math.floor((z + t.half) * t.inv) * t.n + Math.floor((x + t.half) * t.inv)) || []).some((q) => within(q, x, z));
  for (let i = 0; i < spots; i++) {
    const near = t.pools[Math.floor(r() * t.pools.length)], x = near.x + (r() - 0.5) * 14, z = near.z + (r() - 0.5) * 14, deep = t.fluid(x, z) === 1 ? t.fluidY - t.heightAt(x, z) : 0;
    if (Math.abs(deep) < 1e-5) { if (deep !== 0) continue; t.bare(x, z, out); if (Math.abs(t.poolLevel(x, z) - out[0]) < 1e-5) continue; }   // too near the edge to tell
    if (deep > 0) said.wet++; if (said.covers(x, z) !== deep > 0) said.wrong++;
  }
  return said;
}
const sound = (w) => w.tris > 100 && w.off < 1e-4 && w.deep < 1e-4 && !w.open && !w.down && !w.wrong && w.wet > 200;
const asDrawn = (w) => `${w.tris} triangles, level to ${mm(w.off)}, each corner's depth right to ${mm(w.deep)}, ${w.open} open edges off the ground, ${w.wrong} of ${w.wet} wet spots wrong${sound(w) ? '' : '. See poolMesh in src/render/pools.js'}`;

// The edge of the water is where the ground meets its level: on rough pads with a fine and a coarse grid, across the borders of chunks, and on a trail of the open world.
{
  const lumps = (seed) => { const r = rnd(seed), at = Array.from({ length: 40 }, () => dish(1 + r() * 5, 0.1 + r() * 0.7, (r() - 0.5) * 50, (r() - 0.5) * 50)); return (x, z) => at.reduce((h, f) => h + f(x, z), 0.05 * x + 0.04 * Math.sin(x * 7.1) * Math.cos(z * 5.3)); };
  for (const cell of [0.25, 0.5]) {
    const t = pad(cell, lumps(3)), r = rnd(9); t.pools = Array.from({ length: 60 }, () => { const x = (r() - 0.5) * 50, z = (r() - 0.5) * 50; return { x, z, y: t.heightAt(x, z) + r() * 0.6 }; }); t.rebuildFluid();
    const w = drawnWater(t, 20000); check(sound(w), `water: on a rough pad with a ${cell} m grid it ends where the ground meets its level (${asDrawn(w)})`);
  }
  const t = new Terrain(); await t.generate();
  t.mudPits = []; E.drainMud(t, 0, 0, 2 * t.half);   // the mud in and by the world's own pools would come out of the water: that is looked at below
  const road = t.roads[0], held = []; for (let i = 60; i + 12 < road.length && held.length < 8; i += 25) { const [x, z] = road[i], y = E.fillPool(t, x + 0.8, z, t.heightAt(x + 0.8, z) + 0.12); if (y !== null) held.push(y); if (E.digPool(t, ...road[i + 12], 2.5, 0.3)) t.rebuildFluid(); }
  const w = drawnWater(t, 20000); check(sound(w) && t.pools.length > 8, `water: so does that of ${t.pools.length} puddles on a trail of the open world (${asDrawn(w)})`);
}

// Mud in a rut is ground too: where it stands higher than the water it comes out of it, also where the ground under the mud is lower.
{
  const said = [];
  for (const y of [9.94, 9.955, 9.985]) {   // under most of the mud, under some of it, and over it all
    const t = pad(0.25, () => 0), line = Array.from({ length: 41 }, (_, i) => [0, i - 20]), r = rnd(4); E.ruts(t, line, 1); E.layMudAlong(t, line, { depth: 0.12, thin: 0.6 }); t.rebuildFluid();
    for (const x of [-0.75, 0.75]) E.fillPool(t, x, 0, y);
    const { covers } = drawnWater(t, 0), at = { mud: 0, water: 0, wrong: 0 };
    for (let i = 0; i < 20000; i++) {
      const x = (r() < 0.5 ? -0.75 : 0.75) + (r() - 0.5) * 1.2, z = (r() - 0.5) * 24, level = t.poolLevel(x, z), h = t.heightAt(x, z); if (!(level > h + 0.004)) continue;
      const f = t.fluid(x, z), over = f === 2 ? t.fluidY - level : -1; if (f === 2 && over < 0.004) continue;
      if (f === 1 && t._rutMud(x, z, t._out) && level - t._out[0] < 0.004) continue;   // too near the edge to tell: mud is drawn a few millimetres off where the wheels find it
      at[f === 2 ? 'mud' : 'water']++; if (covers(x, z) !== (f === 1)) at.wrong++;
    }
    said.push(at);
  }
  check(said[0].mud > 1000 && said[2].water > 1000 && said.every((s) => s.wrong === 0), `water: in muddy ruts the mud that stands higher comes out of it (water at 9.94, 9.955 and 9.985 m: ${said.map((s) => `${s.wrong} of ${s.mud} muddy and ${s.water} wet spots wrong`).join('; ')})${said.some((s) => s.wrong) ? '. See poolMesh in src/render/pools.js' : ''}`);
}

const viewOf = (t) => new TerrainView(t, new THREE.Scene());
const settled = (view, eye, near = null) => { for (let i = 0; i < 200 && (view.update(eye, 40, near) || view.dirty.length); i++); return view; };
const sheets = (view) => view.chunks.filter((c) => c.water?.visible).map((c) => c.water.geometry);

// How it is drawn at each distance: close by as a sheet over its bed, far off as a layer on ground that takes its level. Where the two meet there is no step.
{
  const t = pad(0.5, dish(14, 1.2), 256); t.pools = [{ x: 0, z: 0, y: 9.8 }]; t.rebuildFluid();
  const view = viewOf(t), ends = new Map(); view.detail = 0.4; settled(view, { x: -40, z: 0 });
  const mixed = view.chunks.filter((c) => Math.abs(c.wx) < 20 && Math.abs(c.wz) < 20), wrong = [];
  for (const c of mixed) {
    const p = c.mesh.geometry.attributes.position, water = c.water?.visible ? c.water.geometry : null, s = [1, 2, 4, 8][c.lod], n = (CH / s + 1) ** 2; let covered = 0;
    for (let v = 0; v < n; v++) {
      const x = p.getX(v), z = p.getZ(v), k = Math.round((z + t.half) * t.inv) * t.nv + Math.round((x + t.half) * t.inv), wet = t.pooled[k] !== 0; if (wet) covered++;
      if (Math.abs(p.getY(v) - (wet && s > 1 ? 9.8 : t.heights[k])) > 1e-5) wrong.push(`${x}, ${z} at ${p.getY(v)}`);
      if (s > 1 && water && ((far) => (far < 11 ? water.attributes.aDepth.getX(v) < MURKY - 1e-6 : far > 15 && water.attributes.aDepth.getX(v) > 0))(Math.hypot(x, z))) wrong.push(`${x}, ${z} is covered ${water.attributes.aDepth.getX(v)}`);
    }
    if (!water || !covered || (s > 1 && water.attributes.position !== p)) { wrong.push(`the chunk at ${c.wx}, ${c.wz} has ${water ? 'water that is not the shape of its ground' : 'no water'}`); continue; }
    if (s === 1) for (let v = 0, w = c.water.geometry.attributes.position; v < w.count; v++) if (Math.abs(w.getX(v)) < 1e-6) ends.set(w.getZ(v), w.getY(v));
  }
  check(!wrong.length && new Set(mixed.map((c) => c.lod)).size === 2 && ends.size > 20 && [...ends.values()].every((y) => y === Math.fround(9.8)),
    wrong.length ? `water: far off it is not drawn as it stands: ${wrong.slice(0, 3).join('; ')} (${wrong.length} faults). See _build in src/render/terrainMesh.js` : `water: far off the ground takes the level of a pool and the water lies on it, so it goes on from the sheet close by without a step (${ends.size} points along the border)`);
}

// Far off a puddle is as strong as close by: a film of water is a faint spot, and so is a puddle smaller than a cell of the coarse ground.
{
  const dip = (x0, r, deep) => (x, z) => (Math.hypot(x - x0, z) < r ? -deep : 0), parts = [dip(-40, 6, 0.05), dip(0, 6, 0.3), dip(40, 0.6, 0.3)], t = pad(0.5, (x, z) => parts.reduce((h, f) => h + f(x, z), 0), 128);
  t.pools = [{ x: -40, z: 0, y: 9.965 }, { x: 0, z: 0, y: 9.965 }, { x: 40, z: 0, y: 9.965 }]; t.rebuildFluid();
  const view = viewOf(t); view.detail = 0.1; settled(view, { x: 0, z: -150 });
  const most = (x) => Math.max(0, ...view.chunks.filter((c) => c.lod >= 2 && c.water?.visible).flatMap((c) => { const g = c.water.geometry, p = g.attributes.position, d = g.attributes.aDepth; return Array.from({ length: d.count }, (_, v) => (Math.abs(p.getX(v) - x) < 8 && Math.abs(p.getZ(v)) < 8 ? d.getX(v) : 0)); })), [film, deep, small] = [-40, 0, 40].map(most);
  check(Math.abs(film - 0.015) < 1e-4 && Math.abs(deep - MURKY) < 1e-6 && small > 0 && small < MURKY / 2, `water: far off 1.5 cm of it counts for ${mm(film)}, a deep pool for ${mm(deep)}, from where on nothing shows through, and a puddle of 0.6 m for ${mm(small)}${film > 0.02 || small >= MURKY / 2 ? '. See share in _build, src/render/terrainMesh.js' : ''}`);
}

// Whatever changes the water, the next frame draws it, also far from where the ground was changed; and nothing is left of a pool that is gone.
{
  const long = (x, z) => (x > 53 ? -2 : Math.abs(x) < 50 && Math.abs(z) < 3 ? -0.4 : 0), t = pad(0.5, long, 256), view = settled(viewOf(t), { x: 0, z: 0 }), eye = { x: 0, z: 0 };
  const log = [], look = () => { settled(view, eye); const s = sheets(view); log.push(s.length ? `${s.length} at ${s.map((g) => { const d = g.attributes.aDepth.array; return g.attributes.position.getY(d.indexOf(Math.max(...d))).toFixed(2); }).filter((y, i, all) => all.indexOf(y) === i).join(' and ')} m` : 'none'); };
  look(); E.fillPool(t, 0, 0, 9.9); look(); E.fillPool(t, 0, 0, 9.8); look();
  const cut = E.brushRect(t, 51, 0, 4), was = t.heights.slice(); E.raise(t, 51, 0, 4, 1, -0.3); E.settle(t, cut); view.invalidate(cut); look();   // the rim is cut at one end: the water at the other sinks as well
  t.heights.set(was); E.settle(t, cut); view.invalidate(cut); look(); E.drainPool(t, 0, 0); look();
  const left = view.chunks.some((c) => c.geos.some((g) => g?.userData.water));
  check(log[0] === 'none' && log[1] === '8 at 9.90 m' && log[2] === '8 at 9.80 m' && log[3] === '8 at 9.69 m' && log[4] === log[2] && log[5] === 'none' && !left, `water: filled, let down to 9.8 m, its rim cut 50 m away, mended, drained, ${log[1] === log[0] || left ? 'it is not drawn as it stands. See _syncPools in src/render/terrainMesh.js' : 'it is drawn as it stands each time'} (${log.join('; ')})`);
}

// What it costs, and that light graphics draw it too: 20 puddles around the truck.
{
  const at = Array.from({ length: 20 }, (_, i) => [(i % 5) * 11 - 22, Math.floor(i / 5) * 11 - 16]), t = pad(0.25, (x, z) => at.reduce((h, [a, b]) => h + dish(1.5, 0.2, a, b)(x, z), 0)); t.pools = at.map(([x, z]) => ({ x, z, y: 9.95 })); t.rebuildFluid();
  const count = (light) => { const view = viewOf(t); view.detail = light ? LIGHT.ground : FULL.ground; settled(view, { x: 0, z: -8 }, light ? { x: 0, z: 0 } : null); const s = sheets(view); return [s.length, s.reduce((n, g) => n + g.index.count / 3, 0), view.chunks.reduce((n, c) => n + c.mesh.geometry.index.count / 3, 0)]; };
  const full = count(false), light = count(true);
  check(full[0] === 16 && full[1] > 1000 && full[1] < full[2] / 10 && light[0] > 0, `water: 20 puddles on a pad add ${full[0]} meshes and ${full[1]} triangles to the ${full[2]} of the ground, with light graphics ${light[0]} and ${light[1]} to ${light[2]}`);
}

// In which order it is drawn. What is seen through hides nothing, so what lies on the ground has to come before all of it: a name tag, a truck drawn thin, a window. And the water before the
// clods that fly under it, the mud before the water behind it. The ground at its edge is wet, it mirrors the sky, and a piece of ground that goes takes its water with it.
{
  const t = pad(0.25, () => 0), line = Array.from({ length: 41 }, (_, i) => [20, i - 20]); E.ruts(t, line, 1); E.layMudAlong(t, line, { depth: 0.12, thin: 0.6 }); E.digPool(t, 0, 0, 6, 0.3); t.rebuildFluid();
  const sky = new THREE.Texture(), scene = new THREE.Scene(); scene.environment = sky;
  const view = settled(new TerrainView(t, scene), { x: 0, z: 0 }), wet = view.chunks.filter((c) => c.water?.visible), muddy = view.chunks.filter((c) => c.mud?.visible);
  const orders = (list, what) => [...new Set(list.map((c) => c[what].renderOrder))], [w, m] = [orders(wet, 'water'), orders(muddy, 'mud')];
  check(w.length === 1 && m.length === 1 && m[0] < w[0] && w[0] < 0 && view.water.depthWrite && view.rutMud.depthWrite, `water: it is drawn at ${w}, after the mud in ruts at ${m} and before all that stands over the ground and is seen through, which is at 0 or more; both hide what is behind them (${view.water.depthWrite}, ${view.rutMud.depthWrite})`);
  const c = wet[0], g = c.mesh.geometry, p = g.attributes.position, C = g.attributes.color, shade = (inside) => { let s = 0, n = 0; for (let v = 0; v < 65 * 65; v++) if (inside(Math.hypot(p.getX(v), p.getZ(v)))) { s += C.getX(v); n++; } return s / n; }, dark = shade((d) => d < 4) / shade((d) => d > 8 && d < 12);
  let freed = 0; for (const q of wet) q.water.geometry.addEventListener('dispose', () => freed++); view.invalidate([0, 0, t.n, t.n]); settled(view, { x: 0, z: 0 });
  check(view.water.envMap === sky && dark < 0.75 && freed === wet.length && wet.length === 4, `water: it mirrors the sky, its bed is wet (${dark.toFixed(2)} times as light as the ground beside it), and when the ground is drawn anew the ${wet.length} old pieces are let go (${freed})`);
}

// The camera stays over murky water: from below it is not there, and the bed and the wheels are in plain view. Where the pool ends the ground holds the eye as before.
{
  const t = pad(0.5, () => 0, 128); E.digPool(t, 0, 0, 25, 1.3); t.rebuildFluid();
  const v = new Vehicle(t), camera = new THREE.PerspectiveCamera(), rig = new CameraRig(camera, { addEventListener() {} }, t); v.reset(0, 0, 0); for (let i = 0; i < 2500; i++) v.step(0.001);
  const over = (mode, pitch = 0) => { rig.mode = mode; rig.pitch = pitch; rig.ready = false; rig.update(v, 0.016, 0, true); const p = camera.position; return p.y - t.poolLevel(p.x, p.z); }, low = over(0, -0.12), axles = [over(3), over(4)];
  v.reset(45, 45, 0); rig.mode = 0; rig.pitch = -0.12; rig.ready = false; rig.update(v, 0.016, 0, true); const dry = camera.position.y - t.heightAt(camera.position.x, camera.position.z);
  check(low > 0.69 && axles.every((y) => y > 0.24) && Math.abs(dry - 0.7) < 1e-6, `camera: in 1.3 m of murky water the lowest eye behind the truck is ${(low * 100).toFixed(0)} cm over it, and at the axles ${axles.map((y) => (y * 100).toFixed(0)).join(' and ')} cm${low < 0 ? ', so the water is not seen. See update in src/render/cameraRig.js' : ''}; on dry ground ${(dry * 100).toFixed(0)} cm over that`);
}

// Murky: the depth goes into how much shows through and into nothing else, and from 5 cm on nothing does. So a hole under the water cannot be told from the picture.
{
  const m = viewOf(pad(0.5, () => 0)).water, shader = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} }; m.onBeforeCompile(shader);
  const uses = shader.fragmentShader.split('\n').filter((l) => l.includes('vDepth') && !l.includes('varying'));
  check(MURKY > 0.02 && MURKY <= 0.05 && m.transparent && m.opacity === 1 && uses.length === 1 && uses[0].trim() === `diffuseColor.a *= smoothstep(0.0, ${MURKY}, vDepth);` && /vDepth = aDepth;/.test(shader.vertexShader) && /uBrushCol;/.test(shader.fragmentShader), `water: ${MURKY * 100} cm down nothing under it is seen, and nothing else in its look tells how deep it is (${uses.length} uses of the depth); the brush of the editor shows on it`);
}

// --- what the ground is made of, laid on (src/render/soil.js) ---
{
  const bad = [];
  for (const [name, make] of [['the ground', soilMaterial], ['mud in ruts', rutMudMaterial], ['a mud pit', pitMudMaterial]]) {
    const m = make(), { vertex, fragment, missing, uniforms } = changed(m), word = (vertex + fragment).match(KEPT);
    if (missing.length) bad.push(`${name}: three.js has no ${missing.join(', ')} any more`);
    if (word) bad.push(`${name}: "${word[0]}" is a word of the shader language`);
    if (/transformed(\.\w+)?\s*[-+*/]?=[^=]|gl_Position(\.\w+)?\s*[-+*/]?=/.test(vertex)) bad.push(`${name}: it moves corners, and the wheels would not stand on what is seen`);
    if (!uniforms.uSoil?.value.isDataArrayTexture) bad.push(`${name}: it has no pictures`);
    const was = m.version; plainSoil(m, false); if (m.version !== was) bad.push(`${name}: it is compiled again for nothing`);
    plainSoil(m, true); if (!m.defines.SOIL_PLAIN || m.version === was) bad.push(`${name}: light graphics change nothing`); plainSoil(m, false); if ('SOIL_PLAIN' in m.defines) bad.push(`${name}: it stays light`);
  }
  if (GROUND_SURFACES.some((s) => !SOILS[s.id]) || SETS.ground.layers.length !== GROUND_SURFACES.length + 1) bad.push('a ground surface has no picture, or no line in SOILS');
  check(!bad.length, bad.length ? `soil: ${bad.join('; ')}. See src/render/soil.js` : 'soil: the ground, mud in ruts and mud pits go into every place of the shader they need, move no corner, and are simpler with light graphics');
}
{
  // Every point of the ground says how much of which surface it is, and two pieces of ground that meet say the same, or their border would show.
  const t = pad(0.5, () => 0, 128); for (let k = 0; k < t.surf.length; k++) { const x = k % t.nv * t.cell - t.half; t.surf[k] = x < -20 ? SURF.SAND : x < 20 ? SURF.GRASS : SURF.MUD; }
  E.ruts(t, [[-60, 3], [60, 3]], 1); const view = settled(viewOf(t), { x: 0, z: 0 }), seen = new Map(), at = (x, z) => seen.get(`${x} ${z}`), bad = [];
  for (const c of view.chunks) {
    const { position: p, aSoilA: a, aSoilB: b } = c.mesh.geometry.attributes, w = CH / [1, 2, 4, 8][c.lod] + 1;
    for (let v = 0; v < p.count; v++) {
      const kinds = [...a.array.slice(v * 4, v * 4 + 4), ...b.array.slice(v * 4, v * 4 + 3)], all = kinds.reduce((q, r) => q + r), key = `${p.getX(v)} ${p.getZ(v)}`; if (Math.abs(all - 255) > 3) bad.push(`${key} is ${all} of 255`);
      if (v < w * w && seen.has(key) && seen.get(key).join() !== kinds.join()) bad.push(`${key} is ${seen.get(key)} here and ${kinds} there`); seen.set(key, kinds);
    }
  }
  const k = new Kinds(2); k.set(0, SURF.GRAVEL, 0, 1, 0, 0.5); k.copy(0, 1); const rutX = [...seen.keys()].map((q) => q.split(' ').map(Number)).filter(([x, z]) => x === 0 && Math.abs(z - 3) < 2).sort((p, q) => at(...q)[SURF.DIRT] - at(...p)[SURF.DIRT])[0];
  if (at(-40, -20)?.[SURF.SAND] !== 255 || at(0, -20)?.[SURF.GRASS] !== 255 || at(40, -20)?.[SURF.MUD] !== 255) bad.push('a surface is not drawn as what it is');
  if (!(at(...rutX)[SURF.DIRT] > 200)) bad.push(`a rut in grass is not down to the soil (${at(...rutX)})`);
  if (k.b[4 + SURF.MUD - 4] !== 255 || k.b[7] !== 128) bad.push('a rut full of mud is not mud');
  check(!bad.length, bad.length ? `soil: ${bad.slice(0, 3).join('; ')} (${bad.length} faults). See Kinds in src/render/soil.js` : `soil: each of ${seen.size} points of the ground is of its surface, and the same on both sides where two pieces meet; a rut in grass is down to the soil`);
}

// --- light and shade: how much of the sky the ground sees, and the shadows of trees far off ---
{
  const flat = pad(0.25, () => 0, 64), hill = pad(0.25, (x, z) => 0.3 * x - 0.2 * z, 64), rut = pad(0.25, (x) => (Math.abs(x) < 0.4 ? -0.3 : 0), 64), step = pad(0.25, (x) => (x > 0 ? 1 : 0), 64), crest = pad(0.25, (x) => -Math.abs(x) * 0.5, 64);
  const at = (t, x, z = 0) => { const i = Math.round((x + t.half) / t.cell), j = Math.round((z + t.half) / t.cell); return openSky(t, i, j, t.heights[j * t.nv + i]); };
  const inRut = at(rut, 0), foot = at(step, 0), below = openSky(rut, 128, 128, rut.heights[128 * rut.nv + 128] + 0.2);
  check(at(flat, 0) === 1 && at(flat, -32, -32) === 1 && at(hill, 3, 5) > 0.999 && at(crest, 0) === 1 && inRut < 0.8 && inRut > 0.3 && foot < 0.75 && at(step, 10) === 1 && at(step, -10) === 1 && below > inRut,
    `shade: level ground and an even slope see all of the sky, the bottom of a rut ${(100 * inRut).toFixed(0)} % and the foot of a step ${(100 * foot).toFixed(0)} %`);
}
{
  const own = { lights_fragment_begin: 'nothing we know', shadowmap_pars_fragment: '' }, left = !farShade(own) && own.lights_fragment_begin === 'nothing we know', scene = new THREE.Scene(), far = farShadows(scene), S = far.light.shadow;
  const { lights_fragment_begin: L, shadowmap_pars_fragment: P } = THREE.ShaderChunk, twice = farShade() && (THREE.ShaderChunk.lights_fragment_begin === L);
  const open = (t) => (t.match(/^\s*#\s*if/gm) || []).length, shut = (t) => (t.match(/^\s*#\s*endif/gm) || []).length, whole = open(L) === shut(L) && open(P) === shut(P) && L.split('*= farShade()').length === 2 && P.includes('float farShade()');
  const drawn = (x, trees) => { S.needsUpdate = false; far.update(new THREE.Vector3(x, 0, 0), trees); return S.needsUpdate; };
  const off = drawn(0, 1); far.set(true); const log = [drawn(0, 1), drawn(5, 1), drawn(19, 1), drawn(21, 1), drawn(30, 1), drawn(30, 2), drawn(30, 2)].join();
  check(left && twice && whole && !off && log === 'true,false,false,true,false,true,false' && far.light.intensity === 0 && !S.autoUpdate,
    `shade: the shadows of trees far off are drawn again after 20 m or when the trees change, and not else (${log}); the light shader takes them${left ? ', and is left alone where it is another one' : ''}`);
  const t = pad(0.5, () => 0, 64); t.trees = [0, 1].flatMap((kind) => Array.from({ length: 5 }, (_, i) => ({ kind, x: i * 4, z: kind * 6, y: 10, r: 0.2, h: 8, rot: i }))); const trees = buildTrees(scene, t), hidden = () => scene.children.filter((o) => o.isInstancedMesh && o.castShadow && !o.layers.isEnabled(0)), was = trees.changes, n = hidden().reduce((q, o) => q + o.count, 0);
  t.trees = t.trees.slice(1); trees.refresh(); const fewer = hidden().reduce((q, o) => q + o.count, 0); trees.setLight(true); const none = hidden().length;
  check(n === 10 && fewer === 9 && trees.changes > was && none === 0 && hidden().every((o) => o.layers.test(S.camera.layers)), `shade: every tree throws one (${n}, and ${fewer} after one was taken out), and with light graphics none does`);
}

// --- what moves in the air and on the water ---
{
  // The haze is thicker here and thinner there, and on average what it was: looked up between the points of the noise, as the graphics card does it.
  const d = cloud().image.data, at = (x, y, z) => d[((z % CLOUD) * CLOUD + y % CLOUD) * CLOUD + x % CLOUD] / 255, soft = (f) => f * f * (3 - 2 * f), r1 = rnd(5); let sum = 0, least = 9, most = 0; const N = 60000;
  for (let i = 0; i < N; i++) { const p = [r1(), r1(), r1()].map((q) => q * CLOUD), j = p.map(Math.floor), f = p.map((q, k) => soft(q - j[k])); let n = 0; for (let c = 0; c < 8; c++) { const o = [c & 1, c >> 1 & 1, c >> 2]; n += at(j[0] + o[0], j[1] + o[1], j[2] + o[2]) * o.reduce((w, b, k) => w * (b ? f[k] : 1 - f[k]), 1); } const h = thickAt(n); sum += h; least = Math.min(least, h); most = Math.max(most, h); }
  check(Math.abs(sum / N - 1) < 0.02 && least >= 0 && least < 0.2 && most > 1.8, `haze: in patches from ${least.toFixed(2)} to ${most.toFixed(2)} of what it is on average, and that is ${(sum / N).toFixed(3)} of what it was`);
}
{
  const fx = new Particles(new THREE.Scene(), 4), map = { depthTexture: new THREE.DepthTexture(4, 4) }, sun = { shadow: { map: null, matrix: new THREE.Matrix4() } }, u = fx.mat.uniforms;
  fx.emit(0, 5, 0, 0, 1, 0, 1, 1, 1, 1, 0.5, 2, 1, -0.25); fx.emit(0, 5, 0, 0, 1, 0, 1, 1, 1, 1, 0.1, 2, 0, 9.8); fx.update(0.1, 600, sun); const before = u.uShade.value; sun.shadow.map = map; fx.update(0.1, 600, sun);
  check(fx.floor[0] < 5 && fx.floor[0] > 4.5 && fx.floor[1] < -1000 && before === 0 && u.uShade.value === 1 && u.tShadow.value === map.depthTexture && u.uShadow.value === sun.shadow.matrix, 'dust: it thins out towards the ground it was raised from, clods do not, and it asks the shadow map of the sun as soon as there is one');
}
{
  const bad = []; for (const [name, m] of [['a pool', poolMaterial(null)], ['the lake', lakeMaterial()]]) { const { vertex, fragment, missing, uniforms } = changed(m), word = (vertex + fragment).match(KEPT); if (missing.length || word) bad.push(`${name}: ${missing.join(', ') || `"${word[0]}" is a word of the shader language`}`); if (uniforms.uRings?.value.length !== 16) bad.push(`${name} has no rings`); if ((vertex.match(/varying vec2 vPlace/g) || []).length !== 1) bad.push(`${name} says twice where it is`); }
  const t = pad(0.5, (x, z) => (Math.hypot(x, z) < 28 ? -0.3 : 0), 64); t.pools = [{ x: 0, z: 0, y: 9.95 }]; t.rebuildFluid(); const w = new World(t), v = w.add(); for (let i = 0; i < 30; i++) w.update(0.03);
  const rings = new Rings(), R = changed(lakeMaterial()).uniforms.uRings.value, eye = { x: 0, z: 0 }, made = () => R.filter((r) => r.w > 0).length, roll = (speed, n) => { for (let f = 0; f < n; f++) { for (const b of [v.chassis, ...v.axles.map((a) => a.body)]) b.pz += speed / 60; rings.update(t, [v], 1 / 60, eye); } };
  roll(0, 30); const still = made(); roll(2, 60); const moving = made(); roll(2, 600); const later = made(), dry = new Rings(); t.pools = []; t.rebuildFluid(); for (let f = 0; f < 60; f++) { v.chassis.pz += 0.03; dry.update(t, [v], 1 / 60, eye); }
  check(!bad.length && still === 0 && moving >= 8 && later === 16 && made() === 0, bad.length ? `water: ${bad.join('; ')}. See src/render/pools.js` : `water: ripples and rings go into its shader; a truck that stands in it makes none, one that moves ${moving} in a second and never more than 16, and none on dry ground`);
}
