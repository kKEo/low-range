// Checks what is on the ground: the list of kinds, planting them, their ids in files, what the truck meets when it
// drives into a post, and the rocks, slabs, logs, stumps and roots that it drives over.
// Run: node test/props.test.mjs
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PROPS, PROP, MIXED, STEEP, LEGACY_PROPS, propTable, propMap, sizeOf, lookOf, slimOf, turnFor } from '../src/props.js';
import { bake, stampOf, formOf, HEAP } from '../src/lying.js';
import { SURF } from '../src/surfaces.js';
import { groundHash } from '../src/together.js';
import { analyticGround } from '../src/physics/ground.js';
import { checkTrack } from '../server/check.mjs';
import * as THREE from '../vendor/three.module.js';
import { meshOf, placeOf } from '../src/render/lying.js';
import { picturesOf, grainMaterial, logShadow, stoneOf, woodOf, SETS, STONES, WOODS, BEND } from '../src/render/grain.js';
import { buildTrees } from '../src/render/world.js';
import { KEPT } from './shader.mjs';
import { ENV } from '../src/physics/config.js';
import { World } from '../src/world.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { buildLab, newLab, labDef, labToText, labFromText } from '../src/lab.js';
import * as E from '../src/terrainEdit.js';
import { ROOT, readLab, writeLab } from '../tools/labs.mjs';
import { driveStart } from '../tools/bench.mjs';
import { listModels } from '../tools/models.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const said = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
const rnd = (seed) => { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const pad = async () => buildLab(newLab('props', 'Props', { size: 64, cell: 0.5 }));

// The list: every kind says how it is drawn, how large it is and what stops the truck; a kind drawn from a model has that model.
{
  const models = (await listModels(ROOT)).map((m) => m.id), bad = [];
  for (const p of PROPS) {
    const ok = /^[a-z][a-z0-9-]*$/.test(p.id) && p.name && [p.shape, p.model, p.lies].filter((v) => typeof v === 'string').length === 1 && [p.r, p.h, ...(p.lies ? [p.size.r, p.size.h] : [p.drawn])].every((v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)) && p.solid >= 0 && p.solid <= 1 && p.apart > 0
      && (!p.lies || (p.solid === 0 && p.ratio > 0 && p.looks >= 1 && SURF[p.of?.toUpperCase()] !== undefined && [p.r, p.h].every((v, i) => { const [a, b] = i ? p.size.h : p.size.r; return v[0] >= a && v[0] + v[1] <= b; })));
    if (!ok) bad.push(`"${p.id}" lacks one of: a name, a shape, a model or lies (one of the three), r, h, drawn, solid, apart; and if it lies, of, size, ratio and looks, with r and h inside size`);
    else if (p.model && !models.includes(p.model)) bad.push(`"${p.id}" is drawn from models/${p.model}.glb, which is not there. Run: make built-in-models`);
  }
  check(!bad.length && new Set(propTable()).size === PROPS.length && LEGACY_PROPS.every((id, i) => PROPS[i].id === id) && PROP.POST === propTable().indexOf('post'), bad.length ? `kinds: ${bad.join('; ')}` : `kinds: ${propTable().join(', ')}; the first ${LEGACY_PROPS.length} are where older files expect them`);
}

// Planting: each kind comes out in its own size, mixed planting gives trees only, and posts may stand closer than trees.
{
  const { terrain: t } = await pad();
  E.plantTrees(t, -15, 0, 8, 40, MIXED, rnd(3)); const trees = t.trees.length;
  E.plantTrees(t, 15, 0, 4, 40, PROP.POST, rnd(5)); const posts = t.trees.filter((o) => o.kind === PROP.POST);
  const gap = (list) => Math.min(...list.flatMap((a, i) => list.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.z - b.z))));
  const P = PROPS[PROP.POST], sized = posts.every((o) => o.r === P.r[0] && o.h === P.h[0] && o.solid === 1) && t.trees.slice(0, trees).every((o) => o.kind < 2 && o.r >= 0.17 && o.r <= 0.31 && o.h >= 7 && o.h <= 15 && o.solid === 0.5);
  check(trees > 5 && posts.length > 8 && sized && gap(posts) >= 1 && gap(posts) < 3 && gap(t.trees.slice(0, trees)) >= 3 && new Set(t.trees.slice(0, trees).map((o) => o.kind)).size === 2,
    `planting: ${trees} trees of both kinds at least 3 m apart, and ${posts.length} posts ${P.r[0] * 200} cm thick and ${P.h[0]} m tall as close as ${gap(posts).toFixed(1)} m`);
}

// In files the kinds go by id. A lab with posts comes back with posts; older files, and files that list the kinds in another order, read right.
{
  const { terrain: t, base } = await pad();
  E.plantTrees(t, -15, 0, 6, 10, PROP.BROADLEAF, rnd(2)); const onlyTrees = E.encode(E.collectEdits(t, base));
  E.plantTrees(t, 15, 0, 4, 10, PROP.POST, rnd(4)); E.settle(t);
  const withPosts = E.encode(E.collectEdits(t, base)), head = (buf) => JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, new DataView(buf).getUint32(4, true))));
  const { terrain: back } = await buildLab(labFromText(labToText(await labDef(t, base)))), kinds = (x) => x.trees.map((o) => o.kind).join('');
  check(kinds(back) === kinds(t) && back.trees.some((o) => o.kind === PROP.POST && o.solid === 1) && head(onlyTrees).version === 1 && head(withPosts).version === 2 && head(withPosts).props.join() === propTable().join(),
    `kind ids: a lab with ${t.trees.length} trees and posts comes back the same through its file; a record with posts says version ${head(withPosts).version}, one with trees only stays version ${head(onlyTrees).version}`);
  /** The record again with its header changed by fn, as another version of the simulator might have written it. */
  const rehead = (buf, fn) => {
    const len = new DataView(buf).getUint32(4, true), h = fn(head(buf)), text = new TextEncoder().encode(JSON.stringify(h)), padOld = (4 - (len & 3)) & 3, padNew = (4 - (text.length & 3)) & 3;
    const rest = new Uint8Array(buf, 8 + len + padOld), out = new Uint8Array(8 + text.length + padNew + rest.length);
    out.set(new Uint8Array(buf, 0, 8)); new DataView(out.buffer).setUint32(4, text.length, true); out.set(text, 8); out.set(rest, 8 + text.length + padNew);
    return out.buffer;
  };
  const old = E.decode(rehead(onlyTrees, (h) => { delete h.props; return h; })), swapped = E.decode(rehead(onlyTrees, (h) => ({ ...h, props: ['broadleaf', 'conifer'] })));
  const lost = said(() => E.decode(rehead(withPosts, (h) => ({ ...h, props: ['conifer', 'broadleaf', 'cactus'] }))));
  const all = (rec, kind) => { let ok = rec.trees.length > 0; for (let i = 4; i < rec.trees.length; i += 6) if (rec.trees[i] !== kind) ok = false; return ok; };
  check(all(old, PROP.BROADLEAF) && all(swapped, PROP.CONIFER) && /"cactus".*does not have.*Update the simulator/.test(lost) && said(() => propMap('trees')) !== '',
    `kind ids: a record from before the lists reads as broadleaves; with the two tree kinds swapped in its list it reads as conifers; an unknown kind is refused ("${lost.slice(0, 48)}…")`);
}

// What the truck meets: a post stops it at bumper height, where it passes over a sapling as thin, whose trunk ends below the bumper.
{
  const P = PROPS[PROP.POST];
  const run = async (kind) => {
    const { terrain: t } = await pad();
    t.trees = [{ x: 0, z: 0, y: t.heightAt(0, 0) - 0.3, r: P.r[0], h: P.h[0], kind, rot: 0 }]; t.indexTrees();
    const world = new World(t), v = world.add(undefined, { x: 0, z: -10, heading: 0 });
    world.send({ type: 'transfer', value: '4L' });
    for (let i = 0; i < 9 / ENV.substep; i++) { if (i % 16 === 0) world.send({ type: 'drive', fwd: v.kmh > 4 ? 0 : 0.3, back: 0, steer: 0, hand: 0, dt: 0.016 }); world.tick(); }
    return { nose: v.chassis.pz + 2.15, kmh: v.kmh };
  };
  const post = await run(PROP.POST), sapling = await run(PROP.CONIFER);
  check(Math.abs(post.nose) < 0.15 && Math.abs(post.kmh) < 1 && sapling.nose > 1 && sapling.kmh > 3, `collider: driven at it at 4 km/h, the truck is held with its nose ${Math.abs(post.nose * 100).toFixed(0)} cm from the middle of a post, and rolls on over a sapling of the same size (its nose ${sapling.nose.toFixed(1)} m past it at ${sapling.kmh.toFixed(0)} km/h)`);
}

// A tree is solid all along the truck: met anywhere across its front at 14 km/h it stops the truck or turns it aside, and never gets far in between the wheels.
// Trees stand on the borders of the 8 m squares too, in which the ground looks for them.
{
  const { terrain: t } = await pad(); let worst = 0, where = '', past = 0, n = 0;
  for (const [x, z] of [[0.05, 0.05], [0.2, 3], [4, 7.9]]) for (const off of [-0.9, -0.45, 0, 0.3, 0.6, 1.0]) {
    t.trees = [{ x, z, y: t.heightAt(x, z), r: 0.17, h: 7, kind: PROP.CONIFER, rot: 0 }]; t.indexTrees();
    const v = new Vehicle(t); v.reset(x - off, z - 6, 0);
    for (const b of [v.chassis, ...v.axles.map((a) => a.body)]) b.vz = 4; for (const w of v.wheels) w.omega = 10;
    let deep = -1;
    for (let i = 0; i < 2500; i++) {
      if (i % 16 === 0) v.applyDriver(0.4, 0, 0, 0, 0.016); v.step(ENV.substep);
      const c = v.chassis, dx = x - c.px, dz = z - c.pz, a = Math.abs(dx * c.r00 + dz * c.r20), l = dx * c.r02 + dz * c.r22;
      deep = Math.max(deep, Math.min(0.92 - a, l > 0 ? 2.15 - l : 2.2 + l));
    }
    n++; if (deep > worst) { worst = deep; where = `${off} m off its middle`; } if (Math.abs(off) < 0.7 && v.chassis.pz > z) past++;
  }
  check(worst < 0.15 && !past, `collider: in ${n} drives at a tree, 34 cm thick, its middle gets ${(worst * 100).toFixed(0)} cm into the truck at most (${where}), and ${past || 'no'} truck ends up behind a tree that stood before its bumper`);
}

// --- what lies on the ground ---

const percent = (v) => `${(v * 100).toFixed(1)} %`;
const LYING = PROPS.map((p, i) => i).filter((i) => PROPS[i].lies), deg = (g) => (Math.atan(g) * 180 / Math.PI).toFixed(0);
/** A turn that gives a kind the look `k`. */
const turnOf = (kind, k) => turnFor(PROPS[kind], 0, k);

// Every look of every kind bakes, and bakes the same each time. None has a face too steep to hold a tyre, even as high as the kind may be, and its rim is under the ground.
{
  const bad = []; let looks = 0, steepest = 0;
  for (const kind of LYING) for (let k = 0; k < PROPS[kind].looks; k++) {
    const p = PROPS[kind], s = bake(p.lies, k, p.ratio, p.narrow), again = bake(p.lies, k, p.ratio, p.narrow), thin = p.narrow || 1, { n, H } = s, w = n + 1, step = 2 * s.reach / n;
    let g = 0, rim = -Infinity; looks++;
    if (s.beam) { for (let i = 0; i < n; i++) g = Math.max(g, Math.abs(H[i + 1] - H[i]) / step); rim = Math.max(H[0], H[n]); } else {
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * w + i, b = a + w + 1; g = Math.max(g, Math.hypot((H[a + 1] - H[a]) / thin, H[a + w] - H[a]) / step * p.ratio, Math.hypot((H[a + w] - H[b]) / thin, H[a + 1] - H[b]) / step * p.ratio); }
      for (let i = 0; i < w; i++) rim = Math.max(rim, H[i], H[n * w + i], H[i * w], H[i * w + n]);
    }
    steepest = Math.max(steepest, g);
    if (!H.every((h, i) => h === again.H[i])) bad.push(`${p.id} ${k} comes out another way the second time`);
    if (!(g <= STEEP * 1.001)) bad.push(`${p.id} ${k} has a face of ${deg(g)}°`);
    if (!(rim <= -0.2)) bad.push(`${p.id} ${k} has its rim at ${rim.toFixed(2)} of its height, not under the ground`);
    if (Math.max(...H) !== 1) bad.push(`${p.id} ${k} is ${Math.max(...H)} high, not 1`);
    if (stampOf(kind, turnOf(kind, k)).H.some((h, i) => h !== H[i])) bad.push(`${p.id} ${k} is not the one its turn gives`);
  }
  check(!bad.length, bad.length ? `stamps: ${bad.join('; ')}. See RECIPES in src/lying.js` : `stamps: ${looks} looks of ${LYING.length} kinds bake, twice the same; no face is steeper than ${deg(steepest)}°, at its highest and its narrowest, and every rim is under the ground`);
}

// On a pad with one of each: bare ground beyond them, the height they say on top, no jump on the way over, and what they are made of.
const oneOfEach = (t) => LYING.map((kind, i) => { const p = PROPS[kind]; return E.layThing(t, kind, -27 + i * 6.75, 3, 0.4 + i, (p.r[0] + p.r[1]), (p.h[0] + p.h[1])); });
{
  const { terrain: t } = await pad(), level = t.heightAt(0, 0), all = oneOfEach(t), out = new Float64Array(3), bad = [];
  for (const o of all) {
    const p = PROPS[o.kind], far = 1.4 * o.r + 0.5, step = 0.002; let top = -Infinity, jump = 0, wrong = 0;
    for (let a = 0; a < 12; a++) for (let off = -0.6; off <= 0.61; off += 0.3) {   // straight lines across it, from bare ground to bare ground
      const ux = Math.sin(a * Math.PI / 12), uz = Math.cos(a * Math.PI / 12); let last = null, g = 0;
      for (let s = -far; s <= far; s += step) {
        const x = o.x + ux * s + uz * off * o.r, z = o.z + uz * s - ux * off * o.r; t.probe(x, z, out);
        const h = out[0], slope = Math.hypot(out[1], out[2]);
        if (last !== null) jump = Math.max(jump, Math.abs(h - last) - step * Math.max(g, slope));   // what neither slope accounts for
        last = h; g = slope; top = Math.max(top, h - level);
        if (Math.hypot(x - o.x, z - o.z) > 1.05 * Math.hypot(o.r, o.h) && (h !== level || t.surface(x, z) === SURF.WOOD || t.lyingAt(x, z))) wrong++;
      }
    }
    for (let a = 0; a < 40; a++) for (let q = 0; q < 1; q += 0.02) top = Math.max(top, t.heightAt(o.x + Math.cos(a) * q * o.r, o.z + Math.sin(a) * q * o.r) - level);
    if (p.long) for (let a = -o.r; a <= o.r; a += 0.004) for (let b = -0.4; b <= 0.4; b += 0.01) top = Math.max(top, t.heightAt(o.x + Math.sin(o.rot) * a + Math.cos(o.rot) * b, o.z + Math.cos(o.rot) * a - Math.sin(o.rot) * b) - level);   // a log is as thick as it says at one place of its length
    const made = t.surface(o.x, o.z), bare = (t.bare(o.x, o.z, out), out[0]);
    if (Math.abs(top - o.h) > 0.05 * o.h || jump > 1e-3 || wrong || made !== SURF[p.of.toUpperCase()] || t.lyingAt(o.x, o.z) !== o || bare !== level) bad.push(`${p.id}: top ${(top * 100).toFixed(1)} cm for ${(o.h * 100).toFixed(1)}, a jump of ${(jump * 1000).toFixed(1)} mm, ${wrong} points beyond it that are not bare ground, made of surface ${made}`);
  }
  check(!bad.length, bad.length ? `ground query: ${bad.join('; ')}` : `ground query: ${all.map((o) => `${PROPS[o.kind].id} ${(o.h * 100).toFixed(0)} cm`).join(', ')}: each has its height on top, the ground goes over it without a jump, and it is bare beyond`);
}

// Things take the slope of the ground: a log on a ramp of 15 degrees lies along it, whichever way it points. Raised ground carries them along.
{
  const { terrain: t } = await pad(), g = Math.tan(15 * Math.PI / 180), c = t.cell;
  for (let iz = 0; iz < t.nv; iz++) for (let ix = 0; ix < t.nv; ix++) t.heights[iz * t.nv + ix] = 20 + g * (iz * c - t.half);
  t.rebuildFluid();
  const up = E.layThing(t, PROP.LOG, -5, 0, 0, 2, 0.3), over = E.layThing(t, PROP.LOG, 5, 0, Math.PI / 2, 2, 0.3), out = new Float64Array(3), above = (x, z) => t.heightAt(x, z) - (t.bare(x, z, out), out[0]);
  const along = [-1.6, 0, 1.6].map((s) => above(-5, s)), across = [-1.6, 0, 1.6].map((s) => above(5 + s, 0)), even = (a) => a.every((h) => Math.abs(h - 0.3) < 0.005);
  const before = t.heightAt(-5, 0), rc = [0, 0, t.n, t.n]; for (let i = 0; i < t.heights.length; i++) t.heights[i] += 0.5; E.settle(t, rc);
  check(even(along) && even(across) && Math.abs(up.gz - g) < 1e-5 && Math.abs(up.gx) < 1e-5 && Math.abs(over.gz - g) < 1e-5 && Math.abs(t.heightAt(-5, 0) - before - 0.5) < 1e-5,
    `on a slope: logs of 30 cm on a ramp of 15°, one along it and one across, stand ${along.concat(across).map((h) => (h * 100).toFixed(1)).join(', ')} cm out of it from end to end, and ride along when the ground is raised`);
}

// What is drawn is what the tyres feel: every corner of the near meshes that is above the ground lies on the ground query, on the level and on a slope. So do points inside the faces. A log's mesh is bent on the graphics card: here by the same text, run as JavaScript. The far ones are coarser, and stay near it.
{
  const bent = new Function('q1', 'high', 'u', 'thin', 'sway', 'out1', 'steer', 'steep', 'tall', 'less', 'much', 'most', 'bend', 'back', 'front', `${BEND.replace(/float /g, 'const ')}; return [acrossIt, highIt, alongIt];`);
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), out = new Float64Array(3), bad = []; let corners = 0, most = 0, off = 0, tris = 0; const slim = [1, 0];
  for (const g of [0, Math.tan(15 * Math.PI / 180)]) {
    const { terrain: t } = await pad(), c = t.cell;
    for (let iz = 0; iz < t.nv; iz++) for (let ix = 0; ix < t.nv; ix++) t.heights[iz * t.nv + ix] = 20 + g * (iz * c - t.half) - 0.5 * g * (ix * c - t.half);
    t.rebuildFluid();
    for (const kind of LYING) for (let look = 0; look < PROPS[kind].looks; look++) for (const part of PROPS[kind].narrow || PROPS[kind].varies ? [0.02, 0.5, 0.98] : [0]) {   // as wide as long, in between, and at the narrowest
      const q = PROPS[kind], o = E.layThing(t, kind, (look % 6 - 2.5) * 8, -26 + LYING.indexOf(kind) * 6.5, turnOf(kind, look + part) + 270 * look, (q.r[0] + q.r[1]) * 1.1, q.h[0] + q.h[1]);
      t.trees = [o];
      if (q.narrow || q.varies || lookOf(q, o.rot) !== look) o.rot = Math.fround(turnOf(kind, look + part));
      t.indexTrees(); slim[0] = Math.min(slim[0], slimOf(q, o.rot)); slim[1] = Math.max(slim[1], q.narrow ? slimOf(q, o.rot) : 0);
      const { near, far } = meshOf(kind, look), form = q.long && formOf(o); {
        placeOf(o, m); tris = Math.max(tris, near.attributes.position.count / 3);
        if (far.attributes.position.count * 3 > near.attributes.position.count || !far.attributes.position.count) bad.push(`${q.id} has a far shape of ${far.attributes.position.count / 3} triangles, for ${near.attributes.position.count / 3} near`);
        const A = near.attributes, P = !form ? A.position : new THREE.Float32BufferAttribute(Array.from({ length: A.position.count }, (_, i) => bent(A.position.getX(i), A.position.getY(i), A.position.getZ(i), A.aKnot.getX(i), A.aKnot.getY(i), A.aKnot.getZ(i), A.aKnot.getW(i), A.aCut.getZ(i), o.h, form.less, form.much, form.most, form.bend, form.back, form.front)).flat(), 3), seen = (x, y, z, what) => { p.set(x, y, z).applyMatrix4(m); t.bare(p.x, p.z, out); if (p.y < out[0] + 0.002) return; const d = Math.abs(p.y - t.heightAt(p.x, p.z)); corners++; if (d > most) most = d; if (d > 1e-3) { off++; if (bad.length < 4) bad.push(`${q.id} ${look}: ${what} is ${(d * 1000).toFixed(1)} mm off`); } };
        for (let i = 0; i < P.count; i += 3) {
          for (let k = 0; k < 3; k++) seen(P.getX(i + k), P.getY(i + k), P.getZ(i + k), 'a corner');
          seen((P.getX(i) + P.getX(i + 1) + P.getX(i + 2)) / 3, (P.getY(i) + P.getY(i + 1) + P.getY(i + 2)) / 3, (P.getZ(i) + P.getZ(i + 1) + P.getZ(i + 2)) / 3, 'the middle of a face');
        }
        const e = m.elements; if (new THREE.Matrix3().setFromMatrix4(m).determinant() <= 0 || !e.every(Number.isFinite)) bad.push(`${q.id} is drawn inside out`);
      }
    }
  }
  check(!bad.length && corners > 10000 && slim[0] < 0.63 && slim[1] > 0.97, bad.length ? `drawing: ${bad.join('; ')} (${off} of ${corners} points). See src/render/lying.js` : `drawing: ${corners} corners and faces of what is drawn lie on the ground query to within ${(most * 1000).toFixed(2)} mm, on the level and on a slope; ${tris} triangles at most`);
}

// No two rocks are alike. How far two shapes are from each other is the mean distance of their heights, as a share of a rock's height, where either is above the ground, with one of them turned and mirrored to fit best.
// The six rocks and four slabs there were before have 11 and 14 %, which is what this has to tell from the new ones.
{
  const at = (s, a, b) => { const g = (a + s.reach) * s.n / (2 * s.reach), f = (b + s.reach) * s.n / (2 * s.reach); if (!(g > 0 && f > 0 && g < s.n && f < s.n)) return 0; const i = g | 0, j = f | 0, t = g - i, u = f - j, w = s.n + 1, H = s.H; return Math.max(0, (H[j * w + i] * (1 - t) + H[j * w + i + 1] * t) * (1 - u) + (H[(j + 1) * w + i] * (1 - t) + H[(j + 1) * w + i + 1] * t) * u); };
  const apart = (A, a, B, b) => { let best = Infinity; for (const m of [1, -1]) for (let k = 0; k < 48; k++) { const c = Math.cos(k * Math.PI / 24), s = Math.sin(k * Math.PI / 24); let sum = 0, n = 0; for (let y = -1; y <= 1; y += 0.1) for (let x = -1; x <= 1; x += 0.1) { const p = at(A, x / a, y), q = at(B, m * (x * c - y * s) / b, x * s + y * c); if (p || q) { sum += (p - q) ** 2; n++; } } best = Math.min(best, Math.sqrt(sum / n)); } return best; };
  const spread = (kind, slim) => { const p = PROPS[kind], S = Array.from({ length: p.looks }, (_, k) => bake(p.lies, k, p.ratio, p.narrow)), d = []; for (let i = 0; i < S.length; i++) for (let j = 0; j < i; j++) d.push(apart(S[i], slim(i), S[j], slim(j))); return [Math.min(...d), d.reduce((s, x) => s + x) / d.length]; };
  const said = {}, one = () => 1, own = (i) => 1 - 0.4 * (i * 0.618 % 1); for (const k of ['rock', 'slab', 'stone', 'flagstone']) said[k] = spread(PROP[k.toUpperCase()], PROPS[PROP[k.toUpperCase()]].narrow ? own : one);
  check(said.stone[1] >= 0.2 && said.flagstone[1] >= 0.2 && said.stone[0] > said.rock[0] && said.rock[1] < 0.15 && said.slab[1] < 0.18, `shapes: two rocks differ by ${percent(said.stone[1])} on average and ${percent(said.stone[0])} at the least, two slabs by ${percent(said.flagstone[1])} and ${percent(said.flagstone[0])}; the ones of before by ${percent(said.rock[1])} and ${percent(said.slab[1])}`);
  // And they are as large as they say: the furthest that one comes out of the ground is r from its middle, and most of them are nearly 2 r long.
  { const bad = [], long = []; for (const kind of [PROP.STONE, PROP.FLAGSTONE]) for (let k = 0; k < PROPS[kind].looks; k++) { const s = bake(PROPS[kind].lies, k, PROPS[kind].ratio, PROPS[kind].narrow), P = []; for (let a = 0; a < 180; a++) { const c = Math.cos(a * Math.PI / 90), q = Math.sin(a * Math.PI / 90); let d = 1.2; while (d > 0 && !(at(s, d * c, d * q) > 0)) d -= 0.005; P.push([d * c, d * q, d]); } const far = Math.max(...P.map((p) => p[2])); let most = 0; for (const p of P) for (const q of P) most = Math.max(most, Math.hypot(p[0] - q[0], p[1] - q[1])); long.push(most / 2); if (Math.abs(far - 1) > 0.03 || most < 1.2) bad.push(`${PROPS[kind].id} ${k} reaches ${far.toFixed(2)} r and is ${most.toFixed(2)} r long`); }
    long.sort((a, b) => a - b); check(!bad.length && long[long.length >> 1] > 0.85, bad.length ? `sizes: ${bad.join('; ')}. See rim in bake, src/lying.js` : `sizes: every rock and slab reaches r from its middle, to 3 %; the longest way across is ${percent(long[0])} to ${percent(long.at(-1))} of 2 r, half of them have more than ${percent(long[long.length >> 1])}`); }
  // Of a hundred that are strewn no two have the same shape and the same width. One that is turned stays the one it is.
  const { terrain: t } = await pad(); E.plantTrees(t, 0, 0, 22, 260, PROP.STONE, rnd(77)); const p = PROPS[PROP.STONE], some = t.trees.slice(0, 100), marks = new Set(some.map((o) => `${lookOf(p, o.rot)} ${slimOf(p, o.rot).toFixed(4)}`)), wide = some.map((o) => slimOf(p, o.rot)), sorts = new Set(some.map((o) => lookOf(p, o.rot)));
  let off = 0; for (let i = 1; i < 500; i++) { const q = i * 0.0479 % 24, was = [Math.floor(q), 1 - 0.4 * (q % 1)], rot = turnFor(p, i * 0.37, q); off = Math.max(off, lookOf(p, rot) === was[0] ? Math.abs(slimOf(p, rot) - was[1]) : 9, Math.abs(Math.sin(rot - i * 0.37)) * 5); }
  check(some.length === 100 && marks.size === 100 && sorts.size > 20 && Math.min(...wide) >= 0.6 && Math.max(...wide) <= 1 && Math.max(...wide) - Math.min(...wide) > 0.35 && off < 0.07, `shapes: of 100 rocks strewn at random no two are the same; they have ${sorts.size} shapes and are ${Math.min(...wide).toFixed(2)} to ${Math.max(...wide).toFixed(2)} times as wide as long; turned in the editor one keeps its shape, and its width to ${percent(off)}`);
}

// No two logs and no two stumps are alike either. For logs of 5 m and 30 cm, the same measure: over the ground they cover, turned round and mirrored to fit best. Those of before differ by less than 1 %, the stumps by 5 %.
{
  const { terrain: t } = await pad(), level = t.heightAt(0, 0), field = (kind, look) => { t.trees = []; const o = E.layThing(t, kind, 0, 0, turnFor(PROPS[kind], 0, look), PROPS[kind].long ? 2.5 : 0.5, PROPS[kind].long ? 0.3 : 0.4), F = []; for (let a = -40; a <= 40; a++) for (let b = -12; b <= 12; b++) F.push(Math.max(0, PROPS[kind].long ? t.heightAt(b * 0.03, a * 0.065) - level : t.heightAt(b * 0.05, a * 0.0154) - level) / o.h); return F; };
  const apart = (A, B) => { let best = Infinity; for (const ma of [1, -1]) for (const mb of [1, -1]) { let sum = 0, n = 0; for (let a = -40; a <= 40; a++) for (let b = -12; b <= 12; b++) { const p = A[(a + 40) * 25 + b + 12], q = B[(ma * a + 40) * 25 + mb * b + 12]; if (p || q) { sum += (p - q) ** 2; n++; } } best = Math.min(best, Math.sqrt(sum / n)); } return best; };
  const mean = (kind) => { const F = Array.from({ length: PROPS[kind].looks }, (_, k) => field(kind, k + (PROPS[kind].old ? 0 : k * 0.618 % 1))), d = []; for (let i = 0; i < F.length; i++) for (let j = 0; j < i; j++) d.push(apart(F[i], F[j])); return [d.reduce((a, b) => a + b) / d.length, Math.min(...d)]; };
  const log = mean(PROP.LOG), timber = mean(PROP.TIMBER), stump = mean(PROP.STUMP), stub = mean(PROP.STUB);
  check(timber[0] >= 0.15 && stub[0] >= 0.15 && log[0] < 0.02 && stump[0] < 0.15 && timber[1] > 0.05, `shapes: two logs differ by ${percent(timber[0])} on average and ${percent(timber[1])} at the least, two stumps by ${percent(stub[0])} and ${percent(stub[1])}; the ones of before by ${percent(log[0])} and ${percent(stump[0])}`);
  // A log is as thick as it says at its thickest, tapers to little more than half with its foot and its dents, and bends to a side by a tenth of its half length at most. Turned in the editor it stays the one it is.
  const p = PROPS[PROP.TIMBER], bad = []; let least = 1, off = 0;
  for (let k = 0; k < 12; k++) for (const f of [0.02, 0.3, 0.6, 0.98]) for (const [r, h] of [[2.5, 0.3], [0.4, 0.4], [5, 0.2], [1, 0.8]]) {
    const o = { kind: PROP.TIMBER, rot: turnFor(p, 1, k + f), r, h }, form = formOf(o), T = Array.from({ length: 9 }, (_, i) => form.thick(i) / h); least = Math.min(least, ...T);
    if (Math.abs(Math.max(...T) - 1) > 1e-9 || Math.abs(form.bend) > 0.1001 * r || !(form.back < 0 && form.front > 0)) bad.push(`look ${k}, ${2 * r} m by ${h * 100} cm`);
    const again = formOf({ ...o, rot: turnFor(p, 2.4, k + f) }); off = Math.max(off, Math.abs(again.bend - form.bend) / r, Math.abs(again.thick(0) - form.thick(0)) / h);
  }
  // Far off it has all its knots as well: with fewer it would lie elsewhere, and jump as one comes near.
  for (let k = 0; k < 12; k++) { const { near, far } = meshOf(PROP.TIMBER, k), rows = (g) => new Set(Array.from({ length: g.attributes.aKnot.count }, (_, i) => [g.attributes.position.getZ(i), g.attributes.aKnot.getX(i), g.attributes.aKnot.getY(i)].join())).size; if (rows(far) !== 9 || rows(near) !== 9) bad.push(`far off look ${k} is bent at ${rows(far)} places, not 9: they`); }
  check(!bad.length && least > 0.55 && least < 0.7 && off < 0.05, bad.length ? `logs: ${bad.slice(0, 3).join('; ')} have another shape than they say` : `logs: each is as thick as it says at its thickest and tapers to ${percent(least)} of that at the most; turned in the editor its bend and its thin end stay, to ${percent(off)}`);
}

// What the ground, rocks and logs are made of, drawn. The pictures go on without a seam, lean to no side as a whole, and no two are the same.
{
  for (const set of ['ground', 'stone', 'wood']) {
  const { data, size, layers } = picturesOf(set), LAYERS = SETS[set].layers, at = (l, x, y, c) => data[((l * size + y) * size + x) * 4 + c], bad = [], light = [];
  for (let l = 0; l < layers; l++) {
    let seam = 0, inside = 0; const lean = [0, 0], all = [];
    for (let i = 0; i < size; i++) for (const c of [2, 3]) { seam += Math.abs(at(l, size - 1, i, c) - at(l, 0, i, c)) + Math.abs(at(l, i, size - 1, c) - at(l, i, 0, c)); inside += Math.abs(at(l, 200, i, c) - at(l, 201, i, c)) + Math.abs(at(l, i, 200, c) - at(l, i, 201, c)); }
    for (let y = 0; y < size; y += 4) for (let x = 0; x < size; x += 4) { lean[0] += at(l, x, y, 0); lean[1] += at(l, x, y, 1); all.push(at(l, x, y, 2)); }
    const n = all.length, mean = all.reduce((a, b) => a + b) / n, spread = Math.sqrt(all.reduce((a, b) => a + (b - mean) ** 2, 0) / n); light.push(all);
    if (seam > 1.6 * inside + size) bad.push(`${LAYERS[l]} has a seam: ${(seam / inside).toFixed(1)} times the step between two points inside it`);
    if (Math.abs(lean[0] / n - 127.5) > 4 || Math.abs(lean[1] / n - 127.5) > 4) bad.push(`${LAYERS[l]} leans to one side as a whole`);
    if (mean < 100 || mean > 150 || spread < 15) bad.push(`${LAYERS[l]} is ${mean.toFixed(0)} light with a spread of ${spread.toFixed(0)}`);
  }
  for (let a = 0; a < layers; a++) for (let b = 0; b < a; b++) if (light[a].reduce((s, v, i) => s + Math.abs(v - light[b][i]), 0) / light[a].length < 12) bad.push(`${LAYERS[a]} and ${LAYERS[b]} look the same`);
  check(layers === LAYERS.length && layers >= 5 && !bad.length, bad.length ? `${set}: ${bad.join('; ')}. See PAINT in src/render/grain.js` : `${set}: ${LAYERS.join(', ')}: ${layers} pictures of ${size} points a side, without seams and each unlike the others`);
  }
}
// The material finds every place in three.js's own that it goes into, uses no word that the shader language keeps for itself (a rock would not be drawn, but still be there), moves no corner, and with light graphics looks into the texture once.
{
  const kept = KEPT, bad = [], looks = {};
  for (const [set, log] of [['stone', false], ['wood', false], ['wood', true]]) for (const grown of [false, true]) for (const light of [false, true]) {
    const sh = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} }, asked = [], own = (of) => of.replace(/\/\/.*|#include <.*>/g, '');
    const watch = (text) => ({ replace(a, b) { if (!text.includes(a)) asked.push(a); return watch(text.replace(a, () => b)); }, toString: () => text });
    sh.vertexShader = watch(sh.vertexShader); sh.fragmentShader = watch(sh.fragmentShader); const m = grainMaterial(set, { log, grown, light }); m.onBeforeCompile(sh);
    const f = own(String(sh.fragmentShader)), v = own(String(sh.vertexShader)), word = (f + v).match(kept), name = `${log ? 'log ' : set === 'wood' ? 'wood ' : ''}${grown ? 'grown' : 'bare'}${light ? ', light' : ''}`;
    looks[name] = (f.match(/= stoneAt\(/g) || []).length;
    if (asked.length) bad.push(`${name}: three.js has no ${asked.join(', ')} any more`);
    if (word) bad.push(`${name}: "${word[0]}" is a word of the shader language`);
    if (log ? !v.includes(BEND) || (v.match(/transformed\s*=/g) || []).length !== 1 : /transformed(\.\w+|\[\w+\])?\s*[-+*/]?=[^=]|gl_Position(\.\w+)?\s*[-+*/]?=/.test(v)) bad.push(`${name}: it moves corners`);
    if (!sh.uniforms.uStone.value.isDataArrayTexture) bad.push(`${name}: it has no texture`);
  }
  const count = (what, bare) => looks[`${what}bare, light`] === 3 && looks[`${what}grown, light`] === 3 && looks[`${what}bare`] === bare && looks[`${what}grown`] === bare + 1; if (!count('', 3) || !count('wood ', 3) || !count('log ', 2)) bad.push(`it looks into the texture ${JSON.stringify(looks)} times`);   // with light graphics one of the three, by the way a face looks
  { const sh = { vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: '' }; logShadow().onBeforeCompile(sh); if (!sh.vertexShader.includes(BEND) || !/vec3 transformed = vec3\(acrossIt/.test(sh.vertexShader)) bad.push('the shadow of a log is not bent as the log is'); }
  check(!bad.length, bad.length ? `grain: ${bad.join('; ')}. See grainMaterial in src/render/grain.js` : 'grain: the material of rocks, logs and stumps goes into every place it needs, with and without moss and light graphics; it changes no shape but the bend of a log, and its shadow bends with it');
}
// Which stone it is goes by the country and not by the road; what grows on it by the woods; where a pool reaches it is told, also when the pool comes later.
{
  const on = async (name, change = () => {}) => { const { terrain: t } = await buildLab({ ...newLab('stone', 'Stone', { size: 64, cell: 0.5 }), surface: SURF[name] }); change(t); return t; }, bad = [], rocks = (t, wood = 0) => Array.from({ length: 60 }, (_, i) => stoneOf(t, { x: (i % 10 - 4.5) * 3, z: (Math.floor(i / 10) - 2.5) * 4, r: 0.5, h: 0.3, y: 10, rot: i * 0.77 }, wood)), of = (list) => [...new Set(list.map((s) => STONES[s.stone].id))].sort().join();
  const strip = (t) => { for (let j = 0; j < t.nv; j++) for (let i = 60; i <= 68; i++) t.surf[j * t.nv + i] = SURF.DIRT; }, grass = await on('GRASS', strip), wood = rocks(grass, 1), open = rocks(grass);
  if (of(wood) !== 'granite' || of(open) !== 'granite') bad.push(`on grass with a road of dirt through it they are of ${of(open)}`);
  if (!wood.every((s) => s.growth > 0.2) || !open.some((s) => s.growth < 0) || !open.some((s) => s.growth > 0)) bad.push('moss is not in the woods, or no lichen in the open');
  const hard = of(rocks(await on('ROCK'))), dry = of(rocks(await on('DIRT'))), mud = of(rocks(await on('MUD')));
  if (!/^(slate|sandstone|sandstone,slate)$/.test(hard) || dry !== 'sandstone' || mud !== 'slate') bad.push(`on rock they are of ${hard}, on dirt of ${dry}, in mud of ${mud}`);
  { const wide = { surf: new Uint8Array(1025 * 1025).fill(SURF.ROCK), half: 512, cell: 1, n: 1024, nv: 1025, waterY: 0, poolLevel: () => -Infinity }, both = new Set(); for (let x = -500; x < 500; x += 40) for (let z = -500; z < 500; z += 40) both.add(STONES[stoneOf(wide, { x, z, r: 0.5, h: 0.3, y: 10, rot: 1 }, 0).stone].id); if (both.size !== 2) bad.push(`a wide country of rock is all of ${[...both]}`); }
  { const one = (rot) => JSON.stringify(stoneOf(grass, { x: 3.21, z: 4, r: 0.5, h: 0.3, y: 10, rot }, 0.5)); if (one(1) !== one(8000.3)) bad.push('one that is turned becomes another'); }
  if (new Set(open.map((s) => s.tint.r.toFixed(4))).size < 55 || !open.every((s) => s.growth >= -1 && s.growth <= 1 && Number.isFinite(s.tint.r + s.soil.g + s.water))) bad.push('they have no tints of their own, or a number is out of range');
  const { terrain: t } = await pad(), scene = new THREE.Scene(), stone = E.layThing(t, PROP.STONE, 0, 0, 1, 0.8, 0.5); E.layThing(t, PROP.ROCK, 5, 5, 1, 0.8, 0.5); E.layThing(t, PROP.LOG, -6, 5, 1, 2, 0.3);
  const { warn, error } = console; console.warn = console.error = () => {};   // the post's model does not load under Node, and is not looked at here
  const trees = buildTrees(scene, t), drawn = () => scene.children.filter((c) => c.count > 0), mark = () => drawn().filter((c) => c.geometry.attributes.aStone).map((c) => c.geometry.attributes.aStone.getW(0)); trees.update({ x: 0, z: 0 });
  const all = drawn(), mats = new Set(all.filter((c) => c.geometry.attributes.aStone).map((c) => c.material)), bends = all.filter((c) => c.geometry.attributes.aKnot), before = Math.max(...mark());
  if (!(all.length === 3 && all.every((c) => c.receiveShadow)) || mats.size !== 2 || mark().length !== 3 || bends.length !== 1 || !bends[0].customDepthMaterial) bad.push(`of ${all.length} meshes some take no shadow, or rocks and logs are drawn in ${mats.size} materials`);
  t.poolY = Float64Array.from([-Infinity, stone.y + 0.1]); t.pooled = new Uint16Array(t.nv * t.nv).fill(1); trees.update({ x: 0, z: 0 }); const after = Math.max(...mark());
  if (!(before === t.waterY && Math.abs(after - stone.y - 0.1) < 1e-4)) bad.push(`the water at a rock is at ${before.toFixed(1)} m without a pool, and at ${after.toFixed(1)} m with one`);
  trees.setLight(true); trees.update({ x: 0, z: 0 }); if (mark().length !== 3) bad.push('with light graphics there is no stone');
  await new Promise((r) => setTimeout(r, 100)); Object.assign(console, { warn, error });
  { const logs = (con, w) => Array.from({ length: 200 }, (_, i) => woodOf(grass, { kind: PROP.TIMBER, x: (i % 20 - 9.5) * 3, z: (Math.floor(i / 20) - 4.5) * 5, r: 2, h: 0.3, y: 10, rot: i }, w, con)), sorts = (l) => [...new Set(l.map((s) => WOODS[s.stone].id))].sort().join(); const pines = logs(1, 1), oaks = logs(0, 1), alone = logs(NaN, 0), grey = pines.filter((s) => s.stone === 3).length;
    if (sorts(pines) !== 'bare,spruce' || sorts(oaks) !== 'bare,birch,oak' || sorts(alone) !== 'bare,birch,oak,spruce' || grey < 25 || grey > 80 || !pines.every((s) => s.growth > 0) || !alone.every((s) => s.growth <= 0)) bad.push(`logs among conifers are of ${sorts(pines)}, among broadleaves of ${sorts(oaks)}, in the open of ${sorts(alone)}, ${grey} of 200 grey`);
    const at = (turn, long) => { const [x, z, rot, r, h] = E.aimThing(PROP.TIMBER, 3.137, 4.219, 3.137 + Math.sin(turn) * long, 4.219 + Math.cos(turn) * long, { r: 1, h: 0.3, look: 2.3 }); return woodOf(grass, E.lying(PROP.TIMBER, x, z, rot, r, h), 1, 1).own; }, seen = new Set(); for (let i = 0; i < 400; i++) seen.add(at(i * 0.0157, 1 + i % 40 * 0.22)); if (seen.size !== 1) bad.push(`a log that is turned and drawn longer is ${seen.size} others on the way`); }
  check(!bad.length, bad.length ? `stone: ${bad.join('; ')}` : `stone: granite on grass, also on a road through it, ${hard.replace(',', ' or ')} on rock, sandstone on dirt, slate in mud; moss in the woods and lichen in the open; one material for all of them, in the shade of what stands by, wet where a pool that was made later reaches; logs are of the trees around them`);
}

// The truck meets them. Speeds are held as a driver would; "whole" is every number finite and the truck on its wheels.
{
  const go = async (lay, { kmh, mode = '4L', seconds = 12, to = 9 }) => {
    const { terrain: t } = await pad(); lay(t);
    const world = new World(t), v = world.add(undefined, { x: 0, z: -9, heading: 0 }), seen = { wood: false, housing: false, belly: false, hop: 0 };
    world.send({ type: 'transfer', value: mode }); for (const axle of ['front', 'rear']) world.send({ type: 'lock', axle, value: true });
    for (let i = 0; i < seconds / ENV.substep && v.chassis.pz < to; i++) {
      if (i % 16 === 0) world.send({ type: 'drive', fwd: v.kmh < kmh ? 0.45 : 0, back: 0, steer: 0, hand: 0, dt: 0.016 });
      world.tick();
      for (const w of v.wheels) if (w.contact && w.surf === SURF.WOOD) seen.wood = true;
      for (const a of v.axles) if (a.bristle.some(Boolean)) seen.housing = true;
      if (v.hullB.some(Boolean)) seen.belly = true;
    }
    return { ...seen, z: v.chassis.pz, whole: Number.isFinite(v.chassis.px + v.chassis.py + v.chassis.pz + v.axles[0].body.py + v.axles[1].body.py) && v.chassis.r11 > 0.9 };
  };
  const log = (h) => (t) => E.layThing(t, PROP.LOG, 0, 0, Math.PI / 2, 3, h);
  // The new ones: at their thick end and at their thin one, also one that is hollow, and one that was split.
  for (const look of [1, 2, 3]) for (const at of [-2.2, 2.2]) { const got = await go((t) => E.layThing(t, PROP.TIMBER, at, 0, turnFor(PROPS[PROP.TIMBER], Math.PI / 2, look + 0.9), 3, 0.3), { kmh: 4, seconds: 30 }); check(got.z >= 9 && got.whole && got.wood, `logs: at a crawl in 4L the truck gets over one of 30 cm, look ${look}, near its ${at < 0 ? 'thick' : 'thin'} end`); }
  const crawl = await go(log(0.2), { kmh: 4, seconds: 25 }), fast = await go(log(0.3), { kmh: 20, mode: '4H' });
  check(crawl.z >= 9 && crawl.whole && crawl.wood && fast.z >= 9 && fast.whole, `logs: at a crawl in 4L the truck gets over one of 20 cm, with its tyres on wood, and at 20 km/h it is whole and upright past one of 30 cm`);
  for (const [kind, look] of [['ROCK', 2], ['STONE', 0], ['STONE', 2], ['FLAGSTONE', 1]]) {
    const rock = (h) => (t) => E.layThing(t, PROP[kind], 0, 0, turnOf(PROP[kind], look), kind === 'FLAGSTONE' ? 0.6 : Math.max(0.2, h * (kind === 'ROCK' ? 0.8 : 1.1)), h);
    const low = await go(rock(0.14), { kmh: 5, seconds: 20 }), high = await go(rock(0.3), { kmh: 5, seconds: 20 });
    check(low.z >= 9 && !low.housing && !low.belly && low.whole && high.housing && high.whole, `rocks: ${kind.toLowerCase()} ${look}: one of 14 cm on the centre line passes under the axles; one of 30 cm touches ${high.housing ? 'a housing' : 'nothing'}`);
  }
}

// Through a file they come back as they were, to the last bit. A size out of range is cut down to what the kind may have.
{
  const { terrain: t, base } = await pad(); oneOfEach(t); E.plantTrees(t, 10, -15, 5, 20, PROP.ROCK, rnd(8)); E.plantTrees(t, 22, -15, 5, 20, PROP.STONE, rnd(18)); E.plantTrees(t, 22, 15, 5, 12, PROP.FLAGSTONE, rnd(19)); E.plantTrees(t, 0, 20, 7, 14, PROP.TIMBER, rnd(20)); E.plantTrees(t, -20, 18, 6, 14, PROP.STUB, rnd(23)); E.plantTrees(t, -15, -15, 6, 8, MIXED, rnd(9));
  const { terrain: back } = await buildLab(labFromText(labToText(await labDef(t, base)))), a = new Float64Array(3), b = new Float64Array(3); let same = groundHash(t) === groundHash(back) && t.trees.length === back.trees.length;
  for (let x = -25; x < 28; x += 0.13) for (let z = -20; z < 20; z += 0.17) { t.probe(x, z, a); back.probe(x, z, b); if (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2]) same = false; }
  const edits = E.collectEdits(t, base); edits.trees[2] = 80; edits.trees[3] = 9;   // the first one, a rock, as a damaged or a made-up file might have it
  // A size that was fitted fits: sizeOf leaves it as it is, to the last bit.
  { const off = []; for (const q of PROPS.filter((k) => k.lies)) for (let i = 0; i < 4000; i++) { const a = sizeOf(q, q.size.r[0] + (q.size.r[1] - q.size.r[0]) * i / 4000, q.size.h[1]), b = sizeOf(q, ...a); if (a[0] !== b[0] || a[1] !== b[1]) { off.push(q.id); break; } } check(!off.length, `sizes: one that was fitted to its kind fits, to the last bit${off.length ? `, but not for ${off.join(', ')}: the server would refuse a track with it` : ''}`); }
  const { terrain: cut } = await pad(); E.applyEdits(cut, edits); const o = cut.trees[0], p = PROPS[PROP.ROCK], [small, flat] = sizeOf(p, 0, NaN), rocks = t.trees.filter((q) => q.kind === PROP.ROCK).length;
  check(same && rocks > 8 && Math.abs(o.r - p.size.r[1]) < 1e-6 && Math.abs(o.h - p.size.h[1]) < 1e-6 && Math.abs(small - p.size.r[0]) < 1e-6 && Math.abs(flat - p.size.h[0]) < 1e-6 && sizeOf(p, 0.1, 1)[1] <= 0.1601,
    `files: a lab with ${t.trees.length} trees and lying things comes back the same, to the last bit of the ground query; a rock 160 m wide in a file becomes one of ${(2 * o.r).toFixed(1)} m`);
}

// They are ground, so their size and turn are in its fingerprint. A ground without any keeps the one it had.
{
  const mark = async (turn, r, h, kind = PROP.ROCK) => { const { terrain: t } = await pad(); E.layThing(t, kind, 1, 2, turn, r, h); return groundHash(t); };
  const was = await mark(0.5, 0.5, 0.3), others = await Promise.all([mark(0.51, 0.5, 0.3), mark(0.5, 0.51, 0.3), mark(0.5, 0.5, 0.31), mark(0.5, 0.5, 0.3, PROP.SLAB), mark(0.5, 0.5, 0.3, PROP.STONE), mark(0.51, 0.5, 0.3, PROP.STONE), mark(0.5, 0.5, 0.3, PROP.TIMBER), mark(0.51, 0.5, 0.3, PROP.TIMBER)]);
  const gold = (await import('../mods/challenges/gold.js')).default, moved = [];
  for (const id of ['steps', 'rocks', 'ruts']) if (groundHash((await buildLab(await readLab(ROOT, id))).terrain) !== gold[id].ground) moved.push(id);
  check(was === await mark(0.5, 0.5, 0.3) && !others.includes(was) && new Set(others).size === 8 && !moved.length, moved.length ? `fingerprint: ${moved.join(', ')} have another than in mods/challenges/gold.js, though nothing lies there` : 'fingerprint: a rock turned, wider, higher or of another kind makes another ground; the starter labs keep the fingerprints that the gold times go by');
}

// Mud in a rut does not cover a log that lies across it: its tyres grip wood.
{
  const { terrain: t } = await pad(); E.layThing(t, PROP.LOG, 0, 0, Math.PI / 2, 3, 0.3);
  const out = new Float64Array(3), flat = analyticGround();
  check(t.surfaceAt(0, 0, out) === SURF.WOOD && out[0] === 0 && t.surfaceAt(0, 5, out) !== SURF.WOOD && t.propsNear(0, 0).length === 0 && flat.surfaceAt(0, 0, out) === 0 && said(() => E.layThing(t, PROP.CONIFER, 0, 0, 0, 1, 1)).includes('plantTrees') && E.layThing(t, PROP.ROCK, 500, 0, 0, 0.3, 0.2) === null,
    'surface: wood on a log and the pad beside it; a log stops no bumper; a tree cannot be laid down, and nothing can be put down off the map');
}

// The game server drives on them, and turns down a track with one of a size no kind has, saying what to do.
{
  const { terrain: t, base } = await pad(); E.layThing(t, PROP.LOG, 0, 0, Math.PI / 2, 3, 0.25); E.layThing(t, PROP.ROCK, 6, 6, 1, 0.4, 0.3);
  t.zones = [{ name: 'Over', x: 0, z: -10, heading: 0, goal: [0, 9, 3] }]; t.lab.starts = t.zones;
  const text = labToText(await labDef(t, base)), good = await checkTrack(JSON.parse(JSON.stringify(labFromText(text)))).catch((e) => ({ error: e.message }));
  const edits = E.collectEdits(t, base); edits.trees[6 + 3] = 3; const { pack } = await import('../src/lab.js'), bad = await checkTrack({ ...labFromText(text), data: await pack(edits) }).then(() => 'taken', (e) => e.message);
  check(good.facts?.cleared === 1 && /"Rock", is of a size it cannot have\. Take it out in the lab editor/.test(bad), `game server: a track with a log and a rock is taken${good.error ? ` (but: ${good.error})` : ''}; with a rock 3 m high it is turned down: "${bad}"`);
}

// A lane with a log, rocks and a stump, as the editor puts them down: after Save lab and a reload, after Export and Import, and as a shared track, the bench drives it exactly as it did before.
{
  const { terrain: t, base } = await pad(); t.lab.starts = [{ name: 'Lane', x: 0, z: -14, heading: 0, tip: '', goal: [0, 13, 3], run: { mode: '4L', locks: true, throttle: 0.5, cap: 8, seconds: 40 } }];
  E.layThing(t, PROP.TIMBER, ...E.aimThing(PROP.TIMBER, -2.5, -5, 2.5, -4.6, { r: 1, h: 0.25, look: 5.6 })); E.plantTrees(t, 0, 1, 3, 25, PROP.STONE, rnd(21), { r: [0.12, 0.12], h: [0.06, 0.1] }); E.layThing(t, PROP.STUB, ...E.aimThing(PROP.STUB, 0.8, 6, 0.8, 6, { r: 0.4, h: 0.2 }));
  const def = await labDef(t, base), dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lr-things-')), drive = async (d) => { const { terrain } = await buildLab(d), r = driveStart(terrain, terrain.zones[0]); return `${r.cleared} ${r.time.toFixed(3)} ${r.roll} ${r.pitch} ${r.hash}`; };
  await fs.mkdir(path.join(dir, 'labs')); await writeLab(dir, def);
  const runs = [await drive(def), await drive(await readLab(dir, def.id)), await drive(labFromText(labToText(def))), await drive((await checkTrack(JSON.parse(JSON.stringify(def)))).def)], live = driveStart(t, { ...t.lab.starts[0] });
  await fs.rm(dir, { recursive: true, force: true });
  check(new Set(runs).size === 1 && runs[0].startsWith('true') && live.time.toFixed(3) === runs[0].split(' ')[1] && t.trees.length > 8, `a lane with ${t.trees.length} things on it is cleared in ${live.time.toFixed(1)} s, and drives the same once saved, exported and imported, or shared`);
}

// A heap of thousands on one spot, away from the lanes, does not hold up a game: the ground query goes through a few of them at most, and the game server turns the track down.
{
  const { terrain: t, base } = await pad(); t.zones = [{ name: 'Aside', x: -20, z: -20, heading: 0, goal: [-20, 0, 3] }]; t.lab.starts = t.zones;
  const heap = []; for (let i = 0; i < 3500; i++) heap.push({ x: Math.fround(20 + (i % 7) * 0.01), z: 20, y: 0, r: 0.5, h: Math.fround(0.3), kind: i % 2 ? PROP.ROCK : PROP.STONE, rot: Math.fround(i * 0.01) });
  t.trees = heap; t.treesEdited = true; t.indexTrees();
  const deepest = t.laid.reduce((n, l) => Math.max(n, l ? l.length : 0), 0), told = await checkTrack(JSON.parse(JSON.stringify(await labDef(t, base)))).then(() => 'taken', (e) => e.message);
  t.trees = heap.slice(0, HEAP); t.indexTrees(); const few = t.heaped === null;
  check(deepest === HEAP && few && /lie on one spot, near x 20 m, z 20 m\. Take some out there/.test(told), `heaps: of ${heap.length} rocks on one spot the ground query looks at ${deepest} at most; the game server says: "${told}"`);
}
