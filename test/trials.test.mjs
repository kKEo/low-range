// Checks the Trials course, a kind of track of several short sections side by side on one hillside (src/trail.js): that there are as many sections as the New trail form says, each a road with a start,
// a finish and a lane of its own; that they keep apart, go up and down by turns and can be driven through from the first to the last; and that the stock truck clears every one of them.
// Run: node test/trials.test.mjs
import { VEHICLE } from '../src/physics/config.js';
import { PROPS } from '../src/props.js';
import { labDef, labToText, labFromText, buildLab } from '../src/lab.js';
import { groundHash } from '../src/together.js';
import { lanesOf } from '../src/lanes.js';
import { KINDS, along, onTrail, walkTrail, generateTrail } from '../src/trail.js';
import { driveStart } from '../tools/bench.mjs';
import { off, escape } from './gully.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const TRIALS = KINDS.find((k) => k.id === 'trials'), degrees = (v) => `${(Math.atan(v) * 180 / Math.PI).toFixed(0)}°`;
/** How near two lines of points come to each other, metres. */
const apart = (P, Q) => { let d = Infinity; for (let i = 0; i < P.length; i += 2) d = Math.min(d, off(Q, P[i][0], P[i][1])); return d; };

// In every country and on every ground, on all three pads.
for (const size of Object.keys(TRIALS.pads).map(Number)) {
  const bad = [], long = [], steep = []; let n = 0, near = Infinity, tight = Infinity, hop = 0, step = 0, room = Infinity, rise = 0, lean = 0, gate = 0, most = 0;
  for (const [i, { id: biome }] of TRIALS.biomes.entries()) for (const [j, { id: ground }] of TRIALS.grounds.entries()) {
    const recipe = { kind: 'trials', size, seed: 700 + 7 * i + j, biome, ground, obstacles: 'many' }, what = `${biome}, ${ground}`, made = await generateTrail(recipe), { terrain: t, sections, paths } = made, w = walkTrail(t), lanes = lanesOf(t), o = new Float64Array(3), y = (x, z) => { t.bare(x, z, o); return o[0]; };
    n++; tight = Math.min(tight, w.turn); steep.push(w.grade); most = Math.max(most, t.trees.length);
    if (w.faults.length) bad.push(`${what}: ${w.faults.join('; ')}`);
    if (![sections.length, t.roads.length, t.zones.length, lanes.length, paths.length + 1].every((k) => k === TRIALS.sections[size])) { bad.push(`${what}: ${sections.length} sections, ${t.roads.length} roads, ${t.zones.length} starts, ${lanes.length} lanes and ${paths.length} paths, where the form says ${TRIALS.sections[size]} sections`); continue; }
    for (const [k, q] of sections.entries()) {
      const P = t.roads[k], zone = t.zones[k], lane = lanes[k], said = /^(\d+) m (up|down) the hillside, as steep as (\d+)°/.exec(zone.tip), who = `${what}, section ${k + 1}`;
      long.push(q.length);
      if (q.length < 60 || q.length > 190) bad.push(`${who}: it is ${q.length.toFixed(0)} m long`);
      if (k && Math.sign(q.climb) === Math.sign(sections[k - 1].climb) || Math.abs(q.climb) < 6) bad.push(`${who}: it climbs ${q.climb.toFixed(1)} m after one that climbs ${sections[k - 1]?.climb.toFixed(1)}`);
      if (zone.name !== `Section ${k + 1}` || !zone.goal || !zone.follow || zone.side !== 4 || zone.run?.mode !== '4L') bad.push(`${who}: its start is "${zone.name}", ${zone.goal ? 'with' : 'without'} a finish`);
      // Its lane is its own road, from 8 m after its beginning to 8 m before its end, and as long as its tip says, to the metre.
      if (!lane.road || lane.path.some(([x, z]) => off(P, x, z) > 0.3) || Math.abs(lane.length - (q.length - 16)) > 1) bad.push(`${who}: its lane is ${lane.length.toFixed(0)} m, ${lane.road ? 'on a road' : 'on no road'}, of a section of ${q.length.toFixed(0)} m`);
      if (!said || Number(said[1]) !== Math.round(q.length) || (said[2] === 'up') !== q.climb > 0 || Math.abs(Number(said[3]) - Math.atan(q.steep) * 180 / Math.PI) > 0.51) bad.push(`${who}: its tip says "${zone.tip.slice(0, 60)}" of ${q.length.toFixed(0)} m that climb ${q.climb.toFixed(1)} m`);
      if (Math.abs(y(zone.goal[0], zone.goal[1]) - y(zone.x, zone.z) - q.climb) > 2.5) bad.push(`${who}: from its start to its finish the ground climbs ${(y(zone.goal[0], zone.goal[1]) - y(zone.x, zone.z)).toFixed(1)} m, not ${q.climb.toFixed(1)}`);
      gate = Math.max(gate, escape(t, P));
      if (k) {
        // From the end of the one before to the beginning of this one: side by side, at one height, and a path leads round that is clear, nearly level and bends no tighter than the truck turns.
        const B = t.roads[k - 1], L = paths[k - 1], from = B[B.length - 1], far = along(L), was = t.zones[k - 1].goal;
        near = Math.min(near, apart(P, B)); hop = Math.max(hop, Math.hypot(was[0] - zone.x, was[1] - zone.z)); step = Math.max(step, Math.abs(y(...from) - y(...P[0])));
        if (Math.hypot(L[0][0] - from[0], L[0][1] - from[1]) > 0.05 || Math.hypot(L[L.length - 1][0] - P[0][0], L[L.length - 1][1] - P[0][1]) > 0.05) bad.push(`${who}: the path to it does not lead from the end of the section before to its beginning`);
        for (const thing of t.trees) room = Math.min(room, off(L, thing.x, thing.z) - thing.r);
        for (let m = 1; m < L.length; m++) { const [ax, az] = L[m - 1], l = far[m] - far[m - 1], ux = (L[m][0] - ax) / l, uz = (L[m][1] - az) / l; rise = Math.max(rise, Math.abs(y(ax + ux, az + uz) - y(ax - ux, az - uz)) / 2); lean = Math.max(lean, Math.abs(y(ax + uz, az - ux) - y(ax - uz, az + ux)) / 2); }
      }
    }
    if (Math.abs(made.length - long.slice(-sections.length).reduce((a, b) => a + b)) > 0.01 || made.heights.length !== sections.reduce((a, q) => a + q.heights.length, 0)) bad.push(`${what}: its length and its heights are not those of its sections one after the other`);
    if (j === i) {
      const again = await generateTrail(recipe), bare = await generateTrail({ ...recipe, obstacles: 'none' }), rough = await generateTrail({ ...recipe, obstacles: 'rough' });
      if (groundHash(again.terrain) !== groundHash(t) || JSON.stringify(again.terrain.lab.starts) !== JSON.stringify(t.lab.starts)) bad.push(`${what}: it came out otherwise the second time`);
      if (JSON.stringify(bare.terrain.roads) !== JSON.stringify(rough.terrain.roads) || bare.tries !== rough.tries || ['heights', 'surf'].some((key) => Buffer.compare(Buffer.from(bare.terrain[key].buffer), Buffer.from(rough.terrain[key].buffer)))) bad.push(`${what}: its line or its ground hangs on the level of obstacles`);
      if (onTrail(bare.terrain).length || bare.obstacles || rough.obstacles < made.obstacles) bad.push(`${what}: ${bare.obstacles} slabs lie on it with none, ${made.obstacles} with many and ${rough.obstacles} with rough`);
    }
  }
  const all = Math.min(...long), longest = Math.max(...long);
  check(!bad.length && near >= 24 && tight >= 8 && tight < 12 && hop < 45 && step < 0.6 && room >= 1.5 && rise < 0.05 && lean < 0.05 && gate < 6 && most <= 3500,
    bad.length ? `trials, ${size} m: ${[...new Set(bad)].slice(0, 6).join('; ')}` : `trials, ${size} m: ${n} courses of ${TRIALS.sections[size]} sections, ${all.toFixed(0)} to ${longest.toFixed(0)} m long, up and down by turns and up to ${degrees(Math.max(...steep))} steep; no two sections come nearer than ${near.toFixed(1)} m, none turns tighter than ${tight.toFixed(1)} m, and no truck gets further out of one than ${gate.toFixed(1)} m; each has a start, a finish and a lane on its own road, as long as its tip says; from a finish to the next start it is ${hop.toFixed(0)} m at the most, at one height within ${(step * 100).toFixed(0)} cm, by a path that climbs ${(rise * 100).toFixed(0)} % and leans ${(lean * 100).toFixed(0)} % at the most, with nothing within ${room.toFixed(1)} m of its middle; ${most} trees and things at the most`);
}

// The map as a file: every section comes back with its start, and the lanes are the same.
{
  const made = await generateTrail({ kind: 'trials', size: 128, seed: 21, obstacles: 'some' }), def = labFromText(labToText(await labDef(made.terrain, made.base))), { terrain: back } = await buildLab(def), was = lanesOf(made.terrain), now = lanesOf(back);
  check(def.trail.kind === 'trials' && def.starts.length === 3 && def.starts.every((s, i) => s.name === `Section ${i + 1}` && s.follow && s.goal && s.tip.length < 200 && /low range/.test(s.tip)) && def.tip.length < 300 && now.every((l, i) => Math.abs(l.length - was[i].length) < 0.1 && l.road),
    `trials, file: a course of 128 m comes back from its file with ${def.starts.length} starts, "${def.starts.map((s) => s.name).join('", "')}", and lanes of ${now.map((l) => l.length.toFixed(0)).join(', ')} m. It says: "${def.tip}" And its second start: "${def.starts[1].tip}"`);
}

// The stock truck with the bench driver, as the starts say (low range, locked, at a crawl): it clears every section with nothing on it, with some and with many.
{
  const out = [], bad = [];
  for (const level of ['none', 'some', 'many']) {
    const { terrain: t, sections } = await generateTrail({ kind: 'trials', size: 128, seed: 33, biome: 'rocky-upland', ground: 'hardpack', obstacles: level }); let time = 0, roll = 0;
    for (const [k, zone] of t.zones.entries()) { const r = driveStart(t, zone, VEHICLE); time += r.time; roll = Math.max(roll, r.roll); if (!r.cleared) bad.push(`${level}, section ${k + 1} (${sections[k].length.toFixed(0)} m ${sections[k].climb > 0 ? 'up' : 'down'}): ${r.strayed !== null ? `it left the lane at ${r.strayed.toFixed(0)} m` : `${r.left.toFixed(0)} m short`}`); }
    out.push(`${level} in ${time.toFixed(0)} s, rolling ${roll.toFixed(0)}° at the most`);
  }
  check(!bad.length, bad.length ? `trials, drives: the stock truck does not clear ${bad.join('; ')}` : `trials, drives: the stock truck clears all 3 sections of a course in the rocky upland: ${out.join('; ')}`);
}
