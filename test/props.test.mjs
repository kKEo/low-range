// Checks what is planted on the ground: the list of kinds, planting them, their ids in files, and what the
// truck meets when it drives into one.
// Run: node test/props.test.mjs
import { PROPS, PROP, MIXED, LEGACY_PROPS, propTable, propMap } from '../src/props.js';
import { ENV } from '../src/physics/config.js';
import { World } from '../src/world.js';
import { buildLab, newLab, labDef, labToText, labFromText } from '../src/lab.js';
import * as E from '../src/terrainEdit.js';
import { ROOT } from '../tools/labs.mjs';
import { listModels } from '../tools/models.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const said = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
const rnd = (seed) => { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const pad = async () => buildLab(newLab('props', 'Props', { size: 64, cell: 0.5 }));

// The list: every kind says how it is drawn, how large it is and what stops the truck; a kind drawn from a model has that model.
{
  const models = (await listModels(ROOT)).map((m) => m.id), bad = [];
  for (const p of PROPS) {
    const ok = /^[a-z][a-z0-9-]*$/.test(p.id) && p.name && (typeof p.shape === 'string') !== (typeof p.model === 'string') && [p.r, p.h, p.drawn].every((v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)) && p.solid >= 0 && p.solid <= 1 && p.apart > 0;
    if (!ok) bad.push(`"${p.id}" lacks one of: a name, a shape or a model (one of the two), r, h, drawn, solid, apart`);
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
// (Head on and at a crawl. The body meets a trunk at a few points along the bumper and the contact is a spring as
// deep as the trunk is thick, so a thin post can still slip between two points, and a fast truck goes through one.)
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
