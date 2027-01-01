// Checks the challenges mod: the scoring, the eggs, the sides of the lanes, a lane that is a road, the poles, starting again, the results to beat
// for gold, the referee, how long a round lasts, what the page says when it has no line to it, a round on a lane the page does not have, and what
// the button "Match" and the panels do on a touch screen. Run: node mods/challenges/test.mjs   (make test runs it too)
import { World } from '../../src/world.js';
import { buildLab, labZones } from '../../src/lab.js';
import { lanesOf, laneSide, where } from '../../src/lanes.js';
import { groundHash } from '../../src/together.js';
import { flatten } from '../../src/terrainEdit.js';
import { analyticGround } from '../../src/physics/ground.js';
import { ROOT, readLab, rebuildIndex } from '../../tools/labs.mjs';
import { serpentine, driveAlong, lengthOf } from '../../test/serpentine.mjs';
import measure from './track.js';
import { Tables, KEPT, line } from './tables.js';
import { EGGS, total, better, medal, toBeat, inWords } from './score.js';
import { Rules } from './rules.js';
import { Poles } from './poles.js';
import { attempt, measureLab, benchRows, droveOf, outOfDate } from './measure.mjs';
import { saidOf, stands, sent } from './said.js';
import serverPart from './server.js';
import { Game } from '../../server/game.mjs';
import { TICK } from '../../src/online.js';
import { VEHICLE } from '../../src/physics/config.js';
import gold from './gold.js';
import { ROAD_PACES, roadSpeed } from './pace.js';
import { Match, SECONDS, POINTS, ROUND, needs, paceOn } from './match.js';
import { PROPS } from '../../src/props.js';
import { generateTrail, crossingOf } from '../../src/trail.js';
import { hints, matchView, STYLE } from './matchView.js';
import pagePart from './page.js';
import robotPart from './robot.js';
import * as THREE from '../../vendor/three.module.js';
import { createServer } from '../../tools/serve.mjs';
import { rule, always, lowOnly, px, controls, clashes } from '../../test/layout.mjs';
import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const drive = (fwd, steer = 0) => ({ type: 'drive', fwd, back: 0, steer, hand: 0, dt: 0.016 });
/** What happened in a robot's world goes to its part, as tools/robot.mjs hands it on after every frame. */
const hand = (world, bot) => { for (const e of world.events) bot.event(e); world.events.length = 0; };
/** What the rules noted with the world, of every truck, since its events were last emptied. */
const notes = (world) => world.events.filter((e) => e.type === 'mod' && e.mod === 'challenges').map((e) => e.data);
const go = (world, seconds, fwd, steer = 0) => { for (let i = 0, n = Math.round(seconds * 1000); i < n; i++) { if (i % 16 === 0) world.send(drive(fwd, steer)); world.tick(); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ground = async (id) => (await buildLab(await readLab(ROOT, id))).terrain;

{
  const a = { cleared: true, time: 10, eggs: 10, total: total(10, 10), along: 1 }, b = { cleared: true, time: 4, eggs: 8, total: total(4, 8), along: 1 }, c = { cleared: false, along: 0.9 }, d = { cleared: false, along: 0.2 };
  check(b.total === 14 && [d, b, c, a].sort(better).map((x) => x.along + (x.total || 0)).join() === '11,15,0.9,0.2', 'score: 4 s with two broken eggs is 14 s and loses to 10 s with none; a lane not cleared comes after, by how far it was driven');
  check(medal(c, 20) === 0 && medal(b, 12) === 1 && medal(a, 9) === 2 && medal(b, 14.1) === 3 && medal(a, null) === 3 && medal(a, undefined) === 2 && /4\.0 s \+ 2 broken eggs \(10 s\) = 14\.0 s/.test(inWords(b)), 'medals: bronze for clearing, silver for ten eggs, gold for beating the bench driver, or for clearing what it cannot; no gold on a lane that was not measured');
  const player = toBeat(undefined, null), own = toBeat(undefined, 'dev'), game = toBeat(undefined, 'game');
  check(!/make gold/.test(player + game) && /once it is published/.test(game) && /Silver/.test(game) && /Silver/.test(player) && /ten eggs/.test(player) && /make gold/.test(own) && toBeat(null, null).startsWith('Gold: just clear it') && toBeat(12.34, 'dev') === 'Gold: under 12.3 s', `medals: on a lane that was not measured a driver reads "${player}", and "make gold" is named only where the page runs from the project's folder`);
  const asks = /wordsOf\(bestOf\(i\), game\.server\)/.test(await fs.readFile(new URL('./page.js', import.meta.url), 'utf8'));
  check(asks, `medals: read as text, mods/challenges/page.js ${asks ? 'says "make gold" only where the dev server serves the page' : 'does not say where the page is (game.server) when it asks for the words, and so may say "make gold" to a player who has no project'}`);
}

const steps = await ground('steps');
{
  const crawl = attempt(steps, steps.zones[3], 'own'), flat = attempt(steps, steps.zones[3], 250), low = attempt(steps, steps.zones[0], 'own');
  check(low.cleared && low.eggs === EGGS && crawl.cleared && crawl.eggs >= 8 && flat.cleared && flat.eggs <= 3 && flat.time < crawl.time / 3 && flat.total > crawl.total * 2, `eggs: over the 50 cm step a crawl keeps ${crawl.eggs} and scores ${crawl.total.toFixed(1)} s; flat out is there in ${flat.time.toFixed(1)} s with ${flat.eggs} left and scores ${flat.total.toFixed(1)} s`);
}
// A truck that was not driven to where it is: in an online game the server's correction gives it another speed from one step to the next (src/predict.js).
// The correction is put in by hand here, on the asphalt of the Surfaces lab, where driving breaks nothing.
{
  const surfaces = await ground('surfaces');
  const jump = (tell) => {
    const world = new World(surfaces), v = world.add(), rules = world.use('challenges', new Rules(world));
    go(world, 1.5, 0.6); const a = rules.attempt(0), sound = a.lane >= 0 && a.on && a.eggs === EGGS;   // on a timed lane, counting, and nothing broken by driving
    for (const b of [v.chassis, ...v.axles.map((x) => x.body)]) b.vz += 1;   // the whole truck at once, so that nothing but the jump itself is a knock
    if (tell) world.moved(0);
    go(world, 0.5, 0.6);
    const broken = EGGS - rules.attempt(0).eggs, rest = () => JSON.stringify({ ...rules.attempt(0), vx: 0, vy: 0, vz: 0 }), was = rest(); world.moved(0);   // told at the end as well: what is broken stays broken
    return { sound, broken, kept: rest() === was && world.mods.length === 1 };   // rules that throw are taken off, and would break nothing either
  };
  const told = jump(true), untold = jump(false), driven = told.sound && untold.sound, kept = told.kept && untold.kept;
  const todo = !driven ? '. Before the jump the truck was not on a timed lane with ten whole eggs: give this check a stretch where driving breaks nothing' : told.broken || !kept ? ". On 'moved' the rules have to take the chassis' speed as it is now, leave the rest of the attempt as it is, and throw nothing (event in mods/challenges/rules.js)" : untold.broken ? '' : '. A jump that the rules are not told of has to count, or a real knock would not either (_knock in mods/challenges/rules.js)';
  check(driven && told.broken === 0 && untold.broken > 0 && kept, `eggs: a truck that gets 1 m/s more from one step to the next, as when the server puts it right in an online game, breaks ${told.broken || 'none'} when the rules are told that it was moved, and ${untold.broken} when they are not, as by a real knock; being told changes nothing of an attempt but the speed that the next step measures from${todo}`);
}
{
  const world = new World(steps); world.add(); const rules = world.use('challenges', new Rules(world));
  world.send({ type: 'transfer', value: '4H' }); go(world, 1, 0); const still = !rules.attempt(0).on;
  go(world, 1.6, 0.8); const under = rules.attempt(0).on && rules.attempt(0).time > 0;
  world.send({ type: 'recover' }); const c = world.vehicles[0].chassis, z = steps.zones[0], back = Math.hypot(c.px - z.x, c.pz - z.z) < 0.01, a = rules.attempt(0), left = notes(world).filter((n) => n.type === 'end');
  check(still && under && back && !a.on && a.eggs === EGGS && /ten fresh eggs/.test(world.said) && left.length === 1 && left[0].how === 'left' && left[0].along > 0 && left[0].along < 1, `again: R goes back to the start with ten fresh eggs, and the attempt that was left counts for the ${(left[0].along * 100).toFixed(0)} % it got`);
  world.events.length = 0; go(world, 2.2, 0.6, 1); go(world, 6, 0.4);
  const out = notes(world).filter((n) => n.type === 'out').length, ends = notes(world).filter((n) => n.type === 'end');
  check(out === 1 && ends.length === 1 && ends[0].how === 'out' && !ends[0].cleared, 'sides: a truck that turns out of its lane is told once, and the attempt does not count');
  rules.only = 2; rules.held = true;
  world.send({ type: 'start', value: 0 }); const at = world.vehicles[0].chassis.px === steps.zones[2].x, why = world.said; go(world, 4, 1);
  const held = Math.abs(world.vehicles[0].chassis.pz - steps.zones[2].z) < 0.02; rules.held = false; go(world, 3, 0.7);
  check(at && /This round is on 40 cm step/.test(why) && held && world.vehicles[0].chassis.pz > steps.zones[2].z + 1, 'a round: every start leads to its lane, and the truck stands at it until it is let go');
}

// The sides: narrow enough that every obstacle has to be driven, wide enough for the bench driver to stay inside.
{
  const { labs } = await rebuildIndex(ROOT, false), odd = [], widths = []; let lanes = 0;
  for (const { id } of labs) { const t = await ground(id); for (const { index, name, side: w } of lanesOf(t)) { const own = t.zones[index].side !== null; lanes++; widths.push(w); if (!(w >= (own ? 1 : 1.25) && w <= (own ? 10 : 6))) odd.push(`${id}/${name}: ${w}`); } }   // own: the lab says it
  check(lanes >= 50 && !odd.length, `sides: ${lanes} lanes, the truck's middle may stray ${Math.min(...widths)} to ${Math.max(...widths)} m${odd.length ? `: ${odd.join(', ')}` : ''}`);
  // The widths that are right for the labs as they are, metres to either side of the middle: one for a lab whose lanes are all alike, otherwise one for each lane in turn.
  // The results to beat for gold were driven inside them, so another way of asking the ground has to give the same. A lab that is not in the table, such as one of your own, is held to nothing.
  const SIDES = { steps: 3, climbs: 3, breakover: 3, mud: 3, rocks: 3, surfaces: 3, twist: 1.25, 'side-slopes': 2.5, wading: 2.5, ruts: [3, 2, 2, 2, 2, 2, 6, 6], 'muddy-ruts': [2, 2, 2, 2, 2, 6], logs: [3, 3, 3, 2.5, 3, 3], roots: [3, 3, 3, 1.25], boulders: [3, 3, 3, 1.25], 'forest-trail': 3, 'puddles-and-pools': [3, 3, 3, 1.25, 3, 3, 3, 1.25, 1.25, 2] }, moved = [], bent = []; let held = 0;
  for (const [id, wide] of Object.entries(SIDES)) {
    if (!labs.some((l) => l.id === id)) { moved.push(`the lab ${id} is not there (make starter-labs puts it back)`); continue; }
    const t = await ground(id), timed = lanesOf(t), was = Array.isArray(wide) ? wide : timed.map(() => wide);
    if (was.length !== timed.length) { moved.push(`the lab ${id} has ${timed.length} timed lanes and the table ${was.length} widths for it`); continue; }
    timed.forEach((l, i) => {
      const z = t.zones[l.index]; held++; if (l.side !== was[i]) moved.push(`${id}/${l.name} is ${l.side} m and was ${was[i]} m`);
      if (l.name !== z.name || JSON.stringify(l.path) !== JSON.stringify([[z.x, z.z], z.goal.slice(0, 2)]) || l.length !== Math.hypot(z.goal[0] - z.x, z.goal[1] - z.z) || l.reach !== z.goal[2]) bent.push(`${id}/${z.name}`);
    });
  }
  check(!moved.length, moved.length ? `sides: ${moved.join('; ')}. If a lab was changed on purpose, put its new widths into the table SIDES in mods/challenges/test.mjs; if none was, laneSide in src/lanes.js now reads the ground differently, and that is what to put right` : `sides: the ${held} timed lanes of ${Object.keys(SIDES).length} labs are each as wide as the table of this test says`);
  check(!bent.length, `lanes: ${bent.length ? `no longer straight from the start to the finish: ${bent.join(', ')}. See lanesOf in src/lanes.js` : `the way of each of those ${held} is the straight line from its start to its finish, two points and as long as they are apart`}`);
  // Something that lies on the ground without being in its grid, so that only probe answers for it: a patch 30 cm high and 1 m wide in the middle of a lane.
  // The grass lane, because of the five it alone runs over bare pad: on the others the strip of another surface is the obstacle already, with a patch or without.
  const surfaces = await ground('surfaces'), grass = surfaces.zones.find((z) => z.name === 'Grass, 100 m'), mx = (grass.x + grass.goal[0]) / 2, mz = (grass.z + grass.goal[1]) / 2, over = Object.create(surfaces);
  over.probe = (x, z, out) => { surfaces.probe(x, z, out); if (Math.abs(x - mx) <= 0.5 && Math.abs(z - mz) <= 0.5) out[0] += 0.3; };
  const bare = laneSide(surfaces, grass), under = laneSide(over, grass);
  check(bare === 3 && under < 3, `sides: what lies on the ground without being in its grid counts: a patch 30 cm high and 1 m wide in the middle of the Surfaces lab's grass lane narrows it from ${bare} to ${under} m`);
  // A ground that is nothing but what the physics asks of one (src/physics/ground.js). The lane runs 1 m inside the pad's edge, and towards the edge every line is on another surface.
  // Beyond the edge the formula answers level pad, which must not count: the first level line is the one 3 m to the inside.
  const formula = { ...analyticGround(() => 0, (x) => (x > 6.2 && x <= 10 ? 1 : 0)), lab: { level: 0, surface: 0, size: 20 } };
  const lane = { x: 9, z: -5, heading: 0, goal: [9, 5, 2] }, inside = laneSide(formula, lane);
  check(inside === 1.5, `sides: a ground that answers only what the physics asks is enough to find them, and nothing beyond the pad's edge counts as level pad: a lane 1 m inside the edge is ${inside} m to either side`);
  // Ruts worn into the pad's own surface that are shallower than 5 cm are told from bare pad by the wear alone.
  const worn = { ...analyticGround(), surfaceAt(x, z, out) { out[0] = Math.abs(x) < 2.6 ? 0.5 : 0; return 0; }, lab: { level: 0, surface: 0, size: 20 } };
  const track = laneSide(worn, { x: 0, z: -5, heading: 0, goal: [0, 5, 2] });
  check(track === 1.5, `sides: a worn track is not level pad, though its surface is the pad's own and it lies at the pad's level: a lane along one that is worn 2.6 m to either side of the middle is ${track} m to either side`);
}
// The ground changed under the rules, as the editor changes it. The 50 cm step of the Steps lab is 8 m wide; here it is graded away beside the lane's middle (flatten in
// src/terrainEdit.js), so that level pad runs from end to end 2 m from the middle, and the lane has to be narrower or the step could be driven round.
// The world keeps the lanes it once worked out (`get lanes` in src/world.js), and the rules the attempts on them, so both have to be told. On a ground of the check's own: `steps` above is shared by other checks.
{
  const pad = await ground('steps'), zone = pad.zones[3], world = new World(pad); world.add(); const rules = world.use('challenges', new Rules(world));
  world.send({ type: 'start', value: 3 }); const first = rules.attempt(0), wide = laneSide(pad, zone), there = zone.name === '50 cm step' && first.lane === 3 && first.side === wide;
  for (let z = -1; z <= 18; z++) flatten(pad, zone.x + 3, z, 1.2, 1, pad.lab.level, 1);
  const narrow = laneSide(pad, zone), untold = world.lanes[3].side;
  world.groundChanged();
  const told = world.lanes[3].side, a = rules.attempt(0), on = world.mods.length === 1, fresh = a !== first && a.lane === 3 && !a.on && a.eggs === EGGS && !notes(world).length;   // rules that throw are taken off, and would keep the old width
  const todo = !there || wide !== 3 || !(narrow < wide) ? '. The fourth start of the Steps lab is no longer a lane 3 m wide that grading beside its middle narrows: give this check such a lane'
    : untold !== wide ? '. Before it was told, the world gave another width than the one it began with: if it keeps no lanes any more, it need not be told, and this check can go'
      : !on || told !== narrow || !fresh || a.side !== narrow ? ". On 'ground' the world has to forget its lanes, and the rules the attempts, say nothing of it in `news`, and throw nothing (groundChanged in src/world.js, event in mods/challenges/rules.js)" : '';
  check(there && wide === 3 && narrow < wide && untold === wide && on && told === narrow && fresh && a.side === narrow, `sides: with the 50 cm step of the Steps lab graded away beside the lane's middle, the lane is ${narrow} m to either side where it was ${wide} m; the world keeps ${untold} m until it is told that the ground changed, and then gives ${told} m, and the rules a fresh attempt ${a.side} m wide${todo}`);
}

// A lane that is a road: the serpentine of test/serpentine.mjs, whose start says that it follows it. The truck is driven by the points of the road and not by those of the lane, as test/world.test.mjs drives the trails of the open world.
const { terrain: winding } = await serpentine();
{
  const road = winding.roads[0].slice(12, -17), LEG = 131, drive = (line, done = () => false) => {   // the road from the start to the finish; from one leg to the next there are 131 points
    const world = new World(winding); world.add(); const failed = [], rules = world.use('challenges', new Rules(world), (e) => failed.push(e.message)), a = rules.attempt(0); let back = 0, was = 0;
    world.send({ type: 'transfer', value: '4H' });
    driveAlong(world, line, { done: () => world.runs[0].state === 'done' || done(a), each() { back = Math.max(back, was - a.at); was = a.at; } });
    return { back, failed, over: world.runs[0].state === 'done', said: notes(world).map((n) => (n.type === 'end' ? `${n.type} ${n.how}` : n.type)).filter((n) => n !== 'egg').join(), end: notes(world).find((n) => n.type === 'end') };
  };
  const through = drive(road), across = drive([...road.slice(0, 51), ...road.slice(LEG + 50)], (a) => a.out), narrow = drive([...road.slice(0, 2 * LEG + 51), ...road.slice(3 * LEG + 50)]);
  check(!through.failed.length && through.over && through.said === 'end cleared' && through.end.along === 1 && through.end.time > 100 && through.back < 0.01, `a road: a truck that is driven along a serpentine of ${lengthOf(road).toFixed(0)} m by its points stays in the lane and clears it, in ${through.end?.time.toFixed(0)} s, and gets further all the way (it was told: ${through.said || 'nothing'}, with the truck ${(through.end?.along * 100).toFixed(0)} % along)`);
  check(across.said === 'out,end out' && Math.abs(across.end.along - 50 / lengthOf(road)) < 0.02 && narrow.over && narrow.said === 'out,end out,void' && !narrow.end.cleared && Math.abs(narrow.end.along - (2 * LEG + 50) / lengthOf(road)) < 0.04,
    `a road: one that cuts across from the first leg to the second is out, ${(across.end?.along * 100).toFixed(0)} % along; and so is one that does it where two legs come within 8 m of each other, ${(narrow.end?.along * 100).toFixed(0)} % along, also when it drives on to the finish (it was told: ${narrow.said || 'nothing'})`);
  // How far it got counts to where the run ends, and that is the finish's edge and not its middle: on a short lane that is much of the way.
  {
    const world = new World(steps), v = world.add(undefined, steps.zones[0]), rules = world.use('challenges', new Rules(world)), a = rules.attempt(0), { length, reach } = a.way; world.send({ type: 'transfer', value: '4H' });
    let end = 0; driveAlong(world, a.way.path, { cap: 10, done: () => world.runs[0].state === 'done', each() { if (world.runs[0].state === 'running') end = a.along; } });
    check(world.runs[0].state === 'done' && end > 0.98 && (length - reach) / length < 0.9, `along: a truck that comes to the edge of a finish is ${(end * 100).toFixed(1)} % along, though that is ${reach} m before the end of a lane of ${length.toFixed(0)} m`);
  }
  // Put somewhere else on its way without driving there, as by the server's correction after the line of an online game stood still: that is no way out of the lane.
  const world = new World(winding), v = world.add(), rules = world.use('challenges', new Rules(world)), a = rules.attempt(0); world.send({ type: 'transfer', value: '4H' });
  driveAlong(world, road, { done: () => a.at > 60 }); const from = a.at, [x, z] = road[Math.round(from) + 45], c = v.chassis, dx = x - c.px, dz = z - c.pz;   // 45 m on, past the first hairpin
  for (const b of [c, ...v.axles.map((q) => q.body)]) { b.px += dx; b.pz += dz; } world.moved(0); world.tick();
  check(!a.out && Math.abs(a.at - from - 45) < 3 && world.mods.length === 1, `a road: a truck that the server puts ${(a.at - from).toFixed(0)} m further along its way, past a hairpin, is still in the lane, and at ${a.at.toFixed(0)} m of it`);
  // The same where the road crosses the line behind its own start: it is the road the truck was put on.
  {
    const g = Object.create(winding), knot = [[0, 0], [0, 60], [60, 60], [60, -12], [-60, -12], [-60, 60]]; g.roads = [knot]; g.zones = labZones({ ...winding.lab, starts: [{ name: 'Knot', x: 0, z: 0, heading: 0, tip: '', goal: [-60, 50, 3], side: 3, follow: true }] });
    const world = new World(g), v = world.add(), rules = world.use('challenges', new Rules(world)), a = rules.attempt(0), put = (x, z) => { const c = v.chassis, dx = x - c.px, dz = z - c.pz; for (const b of [c, ...v.axles.map((q) => q.body)]) { b.px += dx; b.pz += dz; } world.moved(0); }, on = [];
    put(60, 20); on.push(a.at); put(0, -12); on.push(a.at); a.at = 160; put(0, -5); on.push(a.at);
    check(Math.abs(on[0] - 160) < 0.01 && Math.abs(on[1] - 252) < 0.01 && on[2] === 0 && world.mods.length === 1, `a road: put down where it crosses the line behind its own start, the truck is ${on[1].toFixed(0)} m along the road and not behind the start; put behind the start it is at ${on[2]} m`);
  }
}

// The poles along the lane (poles.js). On the labs of today they stand as they always have: a pair every 3 m or so from the start to the finish, 1 m outside of the way the truck's middle has.
{
  const stand = new Map(); let moves = 0; const poles = new Poles((slot, x, z) => { moves++; if (x === undefined) stand.delete(slot); else stand.set(slot, [x, z]); }), wrong = []; let lanes = 0;
  const { labs } = await rebuildIndex(ROOT, false), key = (list) => [...list].map(([x, z]) => `${x.toFixed(6)} ${z.toFixed(6)}`).sort().join();
  for (const { id } of labs) for (const l of lanesOf(await ground(id))) if (l.path.length === 2) {
    const [[x, z], [gx, gz]] = l.path, ux = (gx - x) / l.length, uz = (gz - z) / l.length, n = Math.max(2, Math.round(l.length / 3) + 1), was = Array.from({ length: n * 2 }, (_, i) => { const s = (i >> 1) * l.length / (n - 1), o = (l.side + 1) * (i % 2 ? 1 : -1); return [x + ux * s + uz * o, z + uz * s - ux * o]; });
    lanes++; poles.stand(l, 0); if (l.length < 300 && key(stand.values()) !== key(was)) wrong.push(`${id}/${l.name}`);
  }
  check(lanes >= 60 && !wrong.length, `poles: along each of the ${lanes} straight lanes there are they stand in pairs from the start to the finish, 1 m outside of its width${wrong.length ? `. Not so on ${wrong.slice(0, 5).join(', ')}` : ''}`);
  // Along the road only those near the truck, and none in the way: on the inside of a bend, or where the next leg is close, there is no room for one.
  const [lane] = lanesOf(winding), off = (list, [x, z]) => Math.min(...list.map(([a, b]) => Math.hypot(a - x, b - z))), far = (list) => { let least = 99, most = 0; for (const p of stand.values()) { least = Math.min(least, off(lane.path, p)); most = Math.max(most, off(list, p)); } return [least, most]; };
  moves = 0; poles.stand(lane, 0); const first = moves, few = [], many = [], room = []; let same = 0;
  for (let at = 0; at <= lane.length; at += 1) { moves = 0; poles.stand(lane, at); many.push(moves); if (at % 25 === 0) { const near = lane.path.filter((_, i) => Math.abs(lane.far[i] - at) < 156), [least, most] = far(near); few.push(stand.size); room.push(least); if (most > lane.side + 1.6) wrong.push(`${at} m along, one ${most.toFixed(1)} m from the way there`); } }
  moves = 0; poles.stand(lane, lane.length); same = moves; const wide = { ...lane, side: 5 }; poles.stand(wide, lane.length / 2); const [clear] = far(lane.path), left = 202 - stand.size; poles.stand(null, 0); const gone = stand.size;
  check(!wrong.length && Math.max(...few) <= 202 && Math.min(...few) >= 100 && Math.min(...room) > lane.side + 0.5 && Math.max(...many) <= 4 && first <= 404 && same === 0 && gone === 0,
    `poles: along a road of ${lane.length.toFixed(0)} m ${Math.min(...few)} to ${Math.max(...few)} stand at a time, within 150 m of the truck along the way, none nearer to it than ${Math.min(...room).toFixed(1)} m; and for each metre the truck drives ${Math.max(...many) / 2} are moved at most${wrong.length ? `. Not so ${wrong[0]}` : ''}`);
  check(clear > wide.side + 0.5 && left > 4 && left < 60, `poles: with the lane ${wide.side} m wide, ${left} that would stand in the way of another leg are left out, and none is nearer than ${clear.toFixed(1)} m`);
}
// A lane may say it is as long as it likes: a lab file was found that made it 3e16 m, where adding 1 to a number changes nothing, and the page hung. No more is done than there are poles.
{
  const told = [];
  for (const far of [1.5e16, 1e200, 1e308]) {
    const path = [[0, 0], [far, 0], [0, 10]], lane = { path, far: [0, far, 2 * far], length: 2 * far, side: 3 }; let n = 0; const poles = new Poles(() => { if (++n > 5000) throw new Error('it does not end'); });
    for (const at of [0, far, 2 * far, 2 * far - 9, far / 3]) { n = 0; try { poles.stand(lane, at); } catch (e) { told.push(`${far} m out, at ${at} m: ${e.message}`); break; } if (n > 808) told.push(`${far} m out: ${n} poles were moved`); }
  }
  check(!told.length, told.length ? `poles: on a lane far too long for its numbers ${told.join('; ')}. See stand in mods/challenges/poles.js` : 'poles: on a lane so long that adding 1 to its length changes nothing, no more are moved at a time than there are');
}

// The tables of best results: one result of each player on a lane, the best one; the worst go when it is full; nothing of whoever has no account.
{
  const kept = new Map(), at = (key, d) => `${key} ${d}`, store = { get: (key, d) => kept.get(at(key, d.account)) ?? null, set: (key, value, d) => { kept.set(at(key, d.account), value); return true; }, all: (key) => [...kept].filter(([k]) => k.startsWith(`${key} `)).map(([k, value]) => ({ account: k.split(' ')[1], value })), drop: (key, account) => kept.delete(at(key, account)) };
  const lanes = [{ index: 0 }, { index: 3 }], t = new Tables({ store, lanes, mark: 'm' }), who = (n) => ({ account: n, name: `N${n}` }), run = (lane, sum, more) => ({ lane, cleared: true, total: sum, eggs: 9, ...more });
  const places = [t.offer(who('a'), run(0, 50)), t.offer(who('b'), run(0, 40.04)), t.offer(who('a'), run(0, 60)), t.offer(who('a'), run(0, 30)), t.offer(who(''), run(0, 1)), t.offer(who('c'), run(0, 2, { cleared: false })), t.offer(who('c'), run(1, 2)), t.offer(who('c'), run(3, 2))], v = t.view(who('b'));
  check(places.join() === '1,1,0,1,0,0,0,1' && JSON.stringify(v) === '{"in":true,"lanes":[{"lane":0,"top":[{"name":"Na","total":30,"eggs":9},{"name":"Nb","total":40,"eggs":9}],"own":2,"of":2},{"lane":3,"top":[{"name":"Nc","total":2,"eggs":9}],"own":0,"of":1}]}' && !t.view(who('')).in, 'tables: of each player a lane has the best result alone; who has no account, did not get through or drove no lane is not in it; a page is told names and places and no account');
  for (let i = 0; i < 60; i++) t.offer(who(`x${i}`), run(0, 100 + i)); const late = t.offer(who('z'), run(0, 500)), last = t.offer(who('y'), run(0, 99)), n = store.all('best/0').length, other = new Tables({ store, lanes, mark: 'changed' }), before = other.view(who('a')).lanes.length, first = other.offer(who('a'), run(0, 70));
  check(late === 0 && last === 3 && n === KEPT && !kept.has('best/0 x49') && before === 0 && first === 1 && store.all('best/0').length === 1 && line({ total: 9.96, eggs: 10 }) === '10.0 s' && line({ total: 20, eggs: 8 }) === '20.0 s, 2 broken', `tables: a lane keeps the best ${KEPT}; on a track that was changed the table is empty, and the first result there clears the old ones away`);
}

// The track part, which the game server runs on a track that players publish: it finds what "make gold" found, and keeps to its time.
{
  const t = await ground('steps'), { drove, ...kept } = gold.steps, full = measure({ terrain: t, over: () => false }); let n = 0;
  const early = measure({ terrain: t, over: () => n++ > 2 }), none = measure({ terrain: { zones: [{ name: 'a', x: 0, z: 0 }] }, over: () => false }), lab = { mods: { challenges: full } };
  check(JSON.stringify(full) === JSON.stringify(kept) && Object.keys(early.lanes).length < 4 && Object.values(early.lanes).every((l) => l.best > 0) && none === null && stands(sent(lab), t) && [null, {}, { mods: { challenges: { ground: 'x' } } }, { mods: { challenges: 'x' } }].every((l) => sent(l) === null),
    `track part: it finds on the steps lab what gold.js holds. Cut short, it says what it knows of ${Object.keys(early.lanes).length} of 4 lanes and nothing of the others; a track without a timed lane has nothing`);
}

// Gold: there for every timed lane, not out of date for the ground or for the way the truck drives, and never for flooring it where there is something to drive over.
{
  const { labs } = await rebuildIndex(ROOT, false), rows = await benchRows(), fresh = [], missing = [], old = [], drove = [], floored = [], OBSTACLES = ['breakover', 'climbs', 'rocks', 'steps', 'twist', 'wading',   // a lab, or one lane of a lab whose others are easy enough to floor
    'logs/20 cm log', 'logs/30 cm log', 'logs/40 cm log', 'logs/Two 30 cm logs', 'boulders/Rocks to 35 cm', 'forest-trail/Fallen logs',
    'puddles-and-pools/One side wet', 'puddles-and-pools/70 cm pool', 'puddles-and-pools/Soft pool', 'puddles-and-pools/Hidden holes']; let n = 0;   // of that lab only these: nothing clears the deep soft pool, and the others can be taken flat out with ten whole eggs
  // What the first check says of the labs on other ground, the lanes without a result and the labs that the truck drives differently.
  const says = (o, m, d) => {
    const parts = [[...o, ...m].slice(0, 5).join(', '), d.length ? `${d.join(', ')}: the truck drives them differently since they were measured` : ''].filter((p) => p);
    return parts.length ? `gold: out of date for ${parts.join('; and for ')}. Measure again with: make gold` : 'gold: measured for every timed lane, on the ground as it is now and with the truck as test/baseline.json records it';
  };
  for (const { id } of labs) {
    const t = await ground(id), g = gold[id], timed = t.zones.filter((z) => z.goal);
    if (timed.length && g && outOfDate(g, t, rows) === 'ground') old.push(id);
    if (timed.length && outOfDate(g, t, rows) === 'drove') drove.push(id);
    if (timed.length) fresh.push([t, { ground: groundHash(t), drove: droveOf(id, rows), said: saidOf(t), lanes: Object.fromEntries(timed.map((z) => [z.name, {}])) }]);
    for (const z of timed) { if (!g || !g.lanes[z.name]) { missing.push(`${id}/${z.name}`); continue; } if (OBSTACLES.includes(id) || OBSTACLES.includes(`${id}/${z.name}`)) { n++; if (g.lanes[z.name].pace === 250) floored.push(`${id}/${z.name}`); } }
  }
  check(!missing.length && !old.length && !drove.length, says(old, missing, drove));
  check(n === 33 && !floored.length, floored.length ? `gold: flat out is best on ${floored.join(', ')}, so eggs are too cheap there` : `gold: flat out is best on none of the ${n} lanes with an obstacle`);
  // The results are driven along the middle of a lane. Beside it, too, flooring it through the hidden holes has to cost more than going slowly.
  const pools = await readLab(ROOT, 'puddles-and-pools').catch(() => null), best = gold['puddles-and-pools']?.lanes['Hidden holes']?.best ?? 0, beside = [];
  if (pools) for (const u of [-1.4, -1, -0.7, -0.4, 0, 0.4, 0.7, 1, 1.4]) {
    const { terrain } = await buildLab({ ...pools, starts: pools.starts.map((s) => ({ ...s, x: s.x + u, goal: [s.goal[0] + u, s.goal[1], s.goal[2]] })) }), a = attempt(terrain, terrain.zones.find((z) => z.name === 'Hidden holes'), 250);
    beside.push({ u, all: a.cleared ? a.total : Infinity });
  }
  const by = beside.filter((b) => b.all <= best);
  check(beside.length && !by.length, !beside.length ? 'gold: the lab puddles-and-pools is not there. Put it back with: make starter-labs' : by.length ? `gold: flat out through the hidden holes is as good as gold ${by.map((b) => `${b.u} m left of the middle (${b.all.toFixed(1)} s)`).join(', ')}. The holes in tools/make-labs.mjs have to reach across the lane` : `gold: flat out through the hidden holes takes ${Math.min(...beside.map((b) => b.all)).toFixed(1)} s with the broken eggs, on the best line in the lane, against ${best} s for gold`);
  const again = await measureLab('steps'), off = Object.entries(again.lanes).filter(([k, l]) => l.pace === 250 || Math.abs(l.best - gold.steps.lanes[k].best) > Math.max(5.1, l.best * 0.1));   // another JavaScript engine may break an egg more or less
  check(!off.length, 'gold: measured again, the steps lab gives what the file says');
  // What other rows would do, asked of `fresh`: every lab as the tool would mark it now, not as gold.js has it, so that a gold.js that is out of date fails the first check alone.
  // The rows are copies: test/baseline.json itself is only ever read.
  const rowOf = (lab) => Object.keys(rows).find((k) => k.startsWith(`${lab}/`)), KEY = rowOf('rocks'), MUDDY = rowOf('muddy-ruts');   // whichever lane the baseline holds first: a lane may get another name
  if (!KEY || !MUDDY) check(false, 'gold: test/baseline.json holds no rows for the labs rocks and muddy-ruts, which the next checks change in a copy. Record them with: make baseline');
  else {
    const other = structuredClone(rows), fewer = structuredClone(rows), muddy = structuredClone(rows), named = Object.fromEntries(Object.entries(structuredClone(rows)).map(([k, row]) => [k === KEY ? `${k}, renamed` : k, row]));
    other[KEY].hash = muddy[MUDDY].hash = '0123456789abcdef'; delete fewer[KEY];
    const verdicts = (bench) => fresh.map(([t, was]) => `${t.lab.id}: ${outOfDate(was, t, bench)}`), real = verdicts(rows), changed = (bench) => verdicts(bench).filter((v, i) => v !== real[i]).join(', ');   // every lab is asked, as the tool asks
    const lab = (id) => fresh.find(([t]) => t.lab.id === id), [t, was] = lab('rocks');
    check(changed(other) === 'rocks: drove' && changed(fewer) === 'rocks: drove' && changed(named) === 'rocks: drove' && changed(muddy) === 'muddy-ruts: drove' && changed({}) === '' && droveOf('rocks', {}) === null && outOfDate({ ...was, drove: 'another' }, t, {}) === '' && /^[0-9a-f]{16}$/.test(was.drove),
      'gold: when the baseline has another fingerprint for a lane, another name for it, or no longer has it, that lab is out of date and no other; a lab that the baseline does not hold goes by its ground alone');
    check(outOfDate(was, t, rows) === '' && outOfDate(undefined, t, rows) === 'new' && outOfDate({ ...was, ground: 'another' }, t, other) === 'ground' && outOfDate({ ...was, lanes: { 'Another lane': {} } }, t, other) === 'ground' && outOfDate({ ground: was.ground, lanes: was.lanes }, t, rows) === 'drove'
      && outOfDate(again, lab('steps')[0], rows) === '' && Object.keys(again).join() === 'ground,drove,lanes'
      && says([], [], ['rocks']) === 'gold: out of date for rocks: the truck drives them differently since they were measured. Measure again with: make gold' && says(['mud'], ['ruts/Mud ruts, 30 cm'], []) === 'gold: out of date for mud, ruts/Mud ruts, 30 cm. Measure again with: make gold'
      && says(['mud'], [], ['steps', 'rocks']) === 'gold: out of date for mud; and for steps, rocks: the truck drives them differently since they were measured. Measure again with: make gold',
      'gold: a lab without results is new, changed ground or lanes come before changed driving, results from before the driving was marked are out of date, and what the tool measures now stands; the check names the labs that the truck drives differently and says how to measure them again');
    // What a lane says of itself is not in the ground's fingerprint, and changes the result all the same: a narrower lane has fewer ways through it.
    const [b, had] = lab('boulders'), with1 = (change) => { const g = Object.create(b); g.zones = b.zones.map((z, i) => (i ? z : { ...z, ...change })); return outOfDate(had, g, rows); }, silent = fresh.filter(([, w]) => w.said === undefined).map(([g]) => g.lab.id);
    check(with1({}) === '' && with1({ side: 2.5 }) === 'ground' && with1({ side: null }) === 'ground' && with1({ follow: true }) === 'ground' && outOfDate({ ...had, said: undefined }, b, rows) === 'ground' && silent.includes('steps') && !silent.includes('boulders') && silent.every((id) => !gold[id] || !('said' in gold[id])) && gold.boulders?.said === had.said,
      `gold: a lane that is given another width, none any more, or a road to follow puts its lab out of date; what the lanes of the lab boulders say is kept with its results ("${had.said}"), and nothing with those of a lab whose lanes say nothing, such as ${silent.slice(0, 3).join(', ')}`);
  }
}

// The page offers the results of gold.js only for the lanes they were measured on. The page's part needs a window, so its wiring is read.
{
  const b = await ground('boulders'), was = gold.boulders, wide = Object.create(b); wide.zones = b.zones.map((z) => ({ ...z, side: 10 })); const bare = Object.create(b); bare.zones = b.zones.map((z) => ({ ...z, side: null }));
  const asks = [stands(was, b, lanesOf(b)), stands(gold.steps, steps, lanesOf(steps)), groundHash(wide) === was.ground, stands(was, wide, lanesOf(wide)), stands(was, bare, lanesOf(bare)), stands(was, steps, lanesOf(steps))], page = await fs.readFile(new URL('./page.js', import.meta.url), 'utf8');
  check(asks.join() === 'true,true,true,false,false,false', `gold: the results of a lab stand for it as it is, and not for a copy of it with other widths, though that has the same ground (${asks.join(', ')})`);
  const kept = /stands\(gold\[lab\.id\], terrain, game\.lanes\)/.test(page), poles = /poles\.stand\(a\.way, a\.at\)/.test(page);
  check(kept && poles, kept && poles ? 'page: read as text, it offers a result only where it stands, and its poles go along with the truck' : `page: ${kept ? '' : 'read in mods/challenges/page.js offers results without asking stands of said.js. '}${poles ? '' : 'setPoles in mods/challenges/page.js does not stand the poles by how far along the truck is (a.at), so they stay behind on a long road.'}`.trim());
}

// The server's part gives a round the time of the result to beat, where the lab has one. No lab of the project has a slow enough one, so this check puts one into the list for itself.
{
  gold['slow-lab'] = { lanes: { Slow: { best: 120 } } };
  const lanes = ['Slow', 'New'].map((name, index) => ({ index, name, path: [[0, 0], [0, 20]], far: [0, 20], length: 20, side: 3, road: false, reach: 3 })), left = [];
  for (const { index } of lanes) {
    const views = [], ticks = [], drivers = ['a', 'b'].map((key) => ({ key, name: key })), clock = performance.now; let now = 0; performance.now = () => now;
    try {
      const part = await serverPart({ drivers, lab: async () => ({ id: 'slow-lab' }), lanes: async () => lanes, send: (d, m) => views.push(m.view), every: (ms, fn) => ticks.push(fn), note() {} });
      part.message(drivers[0], { do: 'open', rounds: 3, lane: index }); part.message(drivers[1], { do: 'join' }); part.message(drivers[0], { do: 'begin' });
      for (let i = 0; i < 40 && views.at(-1).phase !== 'drive'; i++) { now += 200; for (const f of ticks) f(); }
    } finally { performance.now = clock; }
    left.push(views.at(-1).phase === 'drive' ? Math.round(views.at(-1).left) : views.at(-1).phase);
  }
  delete gold['slow-lab'];
  check(left.join() === `${2 * SECONDS.drive},${SECONDS.drive}`, `rounds: on the server a lane with a result to beat of 120 s gets ${left[0]} s, and one as short without a result ${left[1]} s`);
}

// Where the server drives the trucks, it has these rules on each, and the match speaks to them (room.rule). Here a game as the server runs it, with one truck.
{
  const news = [], g = new Game({ code: 'AAAAAA', terrain: steps, rules: [['challenges', (w) => new Rules(w)]], say() {}, sendBytes() {}, happened: (e) => news.push(e) });
  g.join(1, { name: 'Ann', car: 'stock', kit: '', key: 'annsannsanns', cfg: VEHICLE });
  let n = 1; const play = (seconds, fwd, commands = []) => { for (let i = 0; i < seconds / TICK; i++) { g.input(1, [[n++, fwd, 0, 0, 0, ...(i ? [] : [commands])]]); g.step(); } };
  const c = g.drivers.get(1).vehicle.chassis, from = (i) => Math.hypot(c.px - steps.zones[i].x, c.pz - steps.zones[i].z), ends = () => news.splice(0).filter((e) => e.type === 'note' && e.data.type === 'end').map((e) => e.data);
  // The countdown: the page asks for another lane than the round's and floors it.
  g.rule(1, 'challenges', { round: 1, only: 1, held: true }); play(5, 1, [{ type: 'start', value: 3 }, { type: 'transfer', value: '4H' }]); const held = from(1);
  g.rule(1, 'challenges', { round: 1, only: 1, held: false }); play(7, 0.5); const [first] = ends();
  // The next round, and its bell while the truck is on the way.
  g.rule(1, 'challenges', { round: 2, only: 0, held: false }); play(1.2, 0.4, [{ type: 'start', value: 0 }]); g.rule(1, 'challenges', { close: true, round: 0, only: null, held: false }); play(0.1, 0); const [bell] = ends();
  // A truck that was on an attempt before the round began, and asks for no start: what it ends is of no round.
  play(0.1, 0, [{ type: 'start', value: 2 }]); play(1, 0.4); g.rule(1, 'challenges', { round: 3, only: 2, held: false }); play(8, 0.5); const [stale] = ends();
  check(held < 0.05 && first?.cleared && first.lane === 1 && first.round === 1 && bell?.how === 'bell' && bell.round === 2 && bell.lane === 0 && !bell.cleared && bell.along > 0 && bell.along < 1 && stale?.lane === 2 && stale.round === 0,
    `server: with the rules on the truck that a server drives, a page that asks for another lane and floors it through the countdown stands ${(held * 100).toFixed(0)} cm from the start of the round's lane; its attempt then says the round it was driven in, the bell closes one at ${((bell?.along ?? 0) * 100).toFixed(0)} % of the way, and one begun before a round is of no round`);
}

// Whose word counts. On the game server (room.server 'game') the match counts the attempts that the rules ended there, and reads nothing a page reports. On the dev server the pages report.
{
  const lanes = lanesOf(steps), L = lanes[1], [fx, fz] = L.path.at(-1), clock = performance.now, out = {};
  for (const server of ['game', 'dev']) {
    const ticks = [], ruled = [], sent = [], views = {}, drivers = ['a', 'b'].map((key) => ({ key, name: key, pose: [0, fx, 0, fz] })), [a, b] = drivers; let now = 0; performance.now = () => now;
    try {
      const part = await serverPart({ server, drivers, store: { get: () => null, set: () => false, all: () => [], drop: () => false }, lab: async () => ({ id: 'steps' }), lanes: async () => lanes, send: (d, m) => { if (m.view) views[d.key] = m.view; else if (!m.tables) sent.push([d.key, m]); }, rule: (d, m) => ruled.push(`${d.key} ${JSON.stringify(m)}`), every: (ms, fn) => ticks.push(fn), note() {} });
      const to = (phase) => { for (let i = 0; i < 2000 && views.a?.phase !== phase; i++) { now += 200; for (const f of ticks) f(); } return ruled.splice(0).join(' | '); }, end = (more) => ({ type: 'end', how: 'cleared', lane: L.index, cleared: true, time: 7.25, eggs: 8, total: total(7.25, 8), along: 1, round: 1, ...more });
      part.join(a); part.join(b); part.message(a, { do: 'open', rounds: 3, lane: L.index }); part.message(b, { do: 'join' }); const lobby = ruled.splice(0).join(' | '); part.message(a, { do: 'begin' });
      const count = to('count'), drive = to('drive');
      now += 10000;   // ten seconds into the round: no attempt can have taken longer than the round is old
      part.message(a, { do: 'attempt', round: 1, cleared: true, time: 5, eggs: 10, along: 1 });   // a's page says so. Its truck stands at the finish, which is all that the dev server can look at
      if (server === 'game') { part.event(b, end()); part.event(a, end({ lane: lanes[2].index })); part.event(a, end({ how: 'left', cleared: false, along: 0.01, total: 0 })); part.event(b, { type: 'egg', broken: 1, eggs: 9, g: 2 }); }
      const bell = to('pick'), row = (key) => views.a.table.find((p) => p.name === key);
      out[server] = { lobby, count, drive, bell, a: row('a'), b: row('b'), sent: sent.map(([key, m]) => `${key} ${m.note?.type}`).join() };
    } finally { performance.now = clock; }
  }
  const { game, dev } = out, round = (held) => ['a', 'b'].map((key) => `${key} {"round":1,"only":${L.index},"held":${held}}`).join(' | ');
  check(game.lobby === 'a {"round":0,"only":null,"held":false} | b {"round":0,"only":null,"held":false}' && game.count === round(true) && game.drive === round(false) && game.bell === ['a', 'b'].map((key) => `${key} {"close":true,"round":0,"only":null,"held":false}`).join(' | '),
    `server: on the game server the match tells the rules on each truck the round, its lane and the hold at the start, releases them when the round is driven, and closes the attempts at the bell (${game.count})`);
  check(game.a.best === null && game.a.points === 0 && game.a.tried === 0 && game.b.best?.cleared && game.b.best.time === 7.25 && game.b.best.eggs === 8 && game.b.points === POINTS[0] && game.sent === 'b end,a end,a end,b egg',
    `server: there a page that reports a cleared lane which the server did not see cleared gets no points (${game.a.points}), and a truck that the server saw clear it gets them at the server's time (${game.b.points} points, ${game.b.best?.time} s with ${game.b.best?.eggs} eggs); an attempt on another lane, or one that hardly left the start, is no try; each page is told what the rules noted of its truck`);
  check([dev.lobby, dev.count, dev.drive, dev.bell].join('') === '' && dev.a.best?.cleared && dev.a.best.time === 5 && dev.a.points === POINTS[0] && dev.b.best === null && dev.sent === '', `server: on the dev server, which drives nothing, the rules are told nothing and the match goes by what the pages report, as before (${dev.a.points} points for a reported ${dev.a.best?.time} s)`);
}

// The referee, with a clock of the test's own: a match from opening to podium.
{
  let t = 0; const lanes = [0, 1, 2, 3].map((index) => ({ index, name: `Lane ${index}`, length: 20 })), m = new Match({ lanes, now: () => t, random: () => 0 });
  const pass = (s) => { for (let i = 0; i < s * 5; i++) { t += 0.2; m.tick(); } }, clear = (time, eggs = 10) => ({ round: m.round, cleared: true, time, eggs, along: 1 }), part = (along) => ({ round: m.round, cleared: false, time: 5, eggs: 10, along });
  const opened = m.open('a', 'Ann', 3, 2), again = m.open('b', 'Ben', 3, 0), alone = m.begin('a');
  m.join('b', 'Ben'); m.join('c', 'Cy'); m.join('r', 'Robot', true); const wrong = m.begin('b'), begun = m.begin('a');
  check(opened && !again && !alone && !wrong && begun && m.phase === 'count' && m.lane === 2, 'match: one is open at a time; it takes two to begin, and only the host can');
  const early = m.report('a', clear(5)); pass(SECONDS.count); pass(20);
  const refused = [m.report('a', { ...clear(8), round: 7 }), m.report('a', clear(60)), m.report('a', clear(8, 11)), m.report('a', clear(8, 9.5)), m.report('a', clear(0.1)), m.report('x', clear(8)), m.report('a', { round: 1 })];
  m.report('a', clear(8, 8)); m.report('a', clear(12)); m.report('b', clear(5, 7)); m.report('c', part(0.6)); m.report('r', clear(12));
  check(early === 'phase' && refused.every((w) => w) && m.players.get('a').best.total === 12 && m.players.get('a').tries === 2, `match: the best attempt counts; reports that cannot be true are refused (${refused.join(', ')})`);
  pass(SECONDS.drive - 19.6); const pts = ['a', 'r', 'b', 'c'].map((k) => m.players.get(k).points), picker = m.picker, soon = m.pick('c', 3);
  m.report('c', clear(14)); const late = m.players.get('b').gained;   // on the bell
  check(pts.join() === `${POINTS[0]},${POINTS[0]},${POINTS[2]},1` && picker === 'c' && !soon && late === 1 && m.players.get('c').points === 2, 'match: 5, 3 and 2 points for the best three, 1 for trying, the same for equal results; one that comes in with the bell still counts');
  pass(2); const robotPicks = m.pick('r', 0), who = m.picker, picked = m.pick(who, 1);
  check(who === 'b' && !robotPicks && picked && m.round === 2 && m.lane === 1 && m.phase === 'count' && m.players.get('a').best === null, 'match: whoever is last picks the next lane');
  m.leave('a'); pass(3); m.join('a', 'Ann'); const kept = m.players.get('a').points === 5 && m.host === 'a'; m.leave('a'); pass(6); const handed = m.host; m.join('a', 'Ann');
  pass(SECONDS.count + SECONDS.drive); const nobody = [...m.players.values()].every((p) => p.gained === 0); pass(SECONDS.pick + 1);
  check(kept && handed === 'b' && nobody && m.round === 3 && ![2, 1].includes(m.lane), 'match: a reload keeps the points, a host who stays away is replaced, and when nobody picks it is a lane that was not driven yet');
  pass(SECONDS.count + SECONDS.drive + SECONDS.last); const end = m.phase, v = m.view('a'); pass(SECONDS.podium + 1);
  check(end === 'podium' && v.me === 1 && v.table.length === 4 && v.table.find((p) => p.name === 'Ann').whole === 10 && m.phase === 'idle' && m.open('b', 'Ben', 5, 0), 'match: after the last round comes the podium, and then another match can be opened');
  m.join('r', 'Robot', true); m.leave('b'); pass(70); const deserted = m.phase; m.open('c', 'Cy', 3, 0); m.leave('c', true);
  check(deserted === 'idle' && m.phase === 'idle', 'match: one with nobody but robots left ends by itself');
}

// How long a round lasts: as long as its lane needs, and never under the time there has always been.
{
  let t = 0; const begin = (length, best) => { const m = new Match({ lanes: [{ index: 0, name: 'Lane', length, best }], now: () => t }); m.open('a', 'Ann', 3, 0); m.join('b', 'Ben'); m.begin('a'); t += SECONDS.count; m.tick(); return m; }, round = (length, best) => begin(length, best).view('a').left;
  const today = [], roads = []; for (const { id } of (await rebuildIndex(ROOT, false)).labs) for (const l of lanesOf(await ground(id))) (l.road ? roads : today).push(round(l.length, gold[id]?.lanes[l.name]?.best));
  const km = round(1000), slow = round(1000, 500), trail = round(2600), endless = round(80000), stuck = round(1000, null);
  check(today.length >= 60 && today.every((s) => s === SECONDS.drive) && roads.length > 0 && roads.some((s) => s > SECONDS.drive) && roads.every((s) => s >= SECONDS.drive && s < 600) && SECONDS.drive === 90 && km >= 1000 / (15 / 3.6) && slow >= 1.2 * 500 && stuck === km && trail >= 2600 / (15 / 3.6) && endless <= 1200 && endless >= trail,
    `rounds: on the ${today.length} straight lanes there are a round lasts ${[...new Set(today)].join(', ')} s as ever, on the roads of the starter tracks ${roads.map((s) => s.toFixed(0)).join(', ')} s; on a lane 1 km long ${km.toFixed(0)} s, time to drive it at 15 km/h, and ${slow.toFixed(0)} s when the bench driver needs 500 s for it; on a trail of 2.6 km ${trail.toFixed(0)} s, and never more than ${endless.toFixed(0)} s`);
  const m = begin(1000), clear = (time) => m.report('a', { round: 1, cleared: true, time, eggs: 10, along: 1 }); t += 250; m.tick(); const claimed = clear(10), honest = clear(245); t += km - 251; m.tick(); const still = m.phase; t += 2; m.tick();
  check(claimed === 'finish' && honest === '' && still === 'drive' && m.phase === 'pick' && m.players.get('a').points === POINTS[0], `rounds: on that lane a finish after 245 s counts, one that is claimed after 10 s cannot be true of a way of 1 km (${claimed}), and the bell rings when the ${km.toFixed(0)} s are over`);
}

// What the page says of matches while it has no line to the referee, by where the page is (game.server): in an online game on the game server neither
// "make dev" nor "make robot" is of any use to the driver. On the dev server, and on a page without a server, the words are the ones they have always been.
{
  const WAS = ['A match needs the dev server. Start it with "make dev", then reload the page.', 'Matches against others need the dev server ("make dev").', 'Or drive a match against the others on this track. A robot plays too: make robot LAB=steps MODS=challenges.'];
  const all = (h) => [h.key, h.card, h.invite], online = hints('game', 'steps'), wrong = all(online).filter((t) => !t || /make (dev|robot)/.test(t)), down = [online.key, online.card].filter((t) => /game server cannot be reached/.test(t) && /reload the page/.test(t)).length;
  const same = [['dev', hints('dev', 'steps')], ['no', hints(null, 'steps')]].filter(([, h]) => all(h).join('\n') !== WAS.join('\n')).map(([where]) => where);
  check(!wrong.length && down === 2 && !same.length, wrong.length || down < 2 ? `hints: in an online game Challenges has to say that the game server cannot be reached and to reload the page, when J is pressed and on the start card, and to name neither "make dev" nor "make robot" (hints in mods/challenges/matchView.js). It says: ${all(online).join(' | ')}`
    : same.length ? `hints: with ${same.join(' and with ')} server the three hints are no longer word for word what they were (hints in mods/challenges/matchView.js). They were: ${WAS.join(' | ')}`
      : 'hints: in an online game, Challenges without a line says that the game server cannot be reached and to reload the page, and names neither "make dev" nor "make robot"; on the dev server and without a server its three hints are word for word what they were');
}

// A match on a page that has one start fewer than the lab as it is saved, which the referee goes by (server.js): the last start was taken away in the editor and not saved, and
// the ground's fingerprint leaves the starts out, so the page stays in its room. The match view is made as page.js makes it, with stand-ins for the page's elements and for what
// a page part is handed, on the real rules of a world and a ground of the check's own. The views are those of a real referee, on the test's clock.
{
  const pad = await ground('steps'), saved = await readLab(ROOT, 'steps'), gone = saved.starts.length - 1; pad.lab.starts.pop(); pad.zones = labZones(pad.lab);   // as _starts in src/editor/editor.js takes a start away
  const world = new World(pad); world.add(); const rules = world.use('challenges', new Rules(world)), c = world.vehicles[0].chassis, at = (i) => Math.hypot(c.px - pad.zones[i].x, c.pz - pad.zones[i].z) < 0.01;
  const el = (tag, cls = '', inside = '') => {
    const n = { tag, className: cls, textContent: '', hidden: false, kids: [], classList: { toggle() {} }, setAttribute() {}, blur() {}, append: (...k) => { n.kids.push(...k); }, replaceChildren: (...k) => { n.kids = k; },
      querySelector: (s) => { const [head, inner] = s.split(' '); return n.kids.find((k) => `.${k.className}` === head)?.kids.find((k) => k.tag === inner) ?? null; } };
    if (Array.isArray(inside)) n.append(...inside); else n.textContent = inside;
    return n;
  };
  const words = (n) => [n.textContent, ...n.kids.map(words)].join(' '), sent = [], toasts = [], tried = () => sent.filter((x) => x.do === 'attempt');
  const game = { car: 0, server: 'dev', lab: pad.lab, layer: el('div'), card: el('div'), driving: true, get zones() { return pad.zones; }, net: { online: true, send: (x) => { sent.push(x); return true; } },
    send: (cmd) => world.send(cmd), toast: (text) => { toasts.push(text); }, key() {}, listen() {}, lockEditor() {}, fadeOthers() {}, behind() {}, drive() {} };
  let t = 0; const m = new Match({ lanes: lanesOf(steps), now: () => t, random: () => 0 });
  const pass = (s) => { for (let i = 0; i < s * 5; i++) { t += 0.2; m.tick(); } }, to = (phase) => { for (let i = 0; i < 1000 && m.phase !== phase; i++) pass(0.2); }, out = {}, on = {}; let threw = null;
  try {
    const view = matchView(game, { el, rules, side: el('div'), lanes: [...pad.zones.keys()].filter((i) => pad.zones[i].goal) }), [big, board] = game.layer.kids;
    const frame = () => { for (const n of notes(world)) if (n.type === 'end' && view.racing) view.report(n); world.events.length = 0; view.tick(); }, show = () => { view.take(m.view('a')); frame(); };   // as frame in page.js passes the ends on
    world.send({ type: 'start', value: 1 }); world.send({ type: 'transfer', value: '4H' }); show();
    m.open('a', 'Ann', 3, gone); m.join('b', 'Ben'); show(); m.begin('a'); const was = [c.px, c.pz];
    // The round on the lane the page does not have: the count, the driving, the bell.
    show(); pass(0.2); show(); out.count = m.lane === gone && !big.hidden && words(big).includes('Round 1: the lane'); out.still = c.px === was[0] && c.pz === was[1]; out.free = rules.only === null && !rules.held;
    to('drive'); show(); out.free &&= rules.only === null && !rules.held;
    out.start = world.send({ type: 'start', value: 0 }) === null && at(0); go(world, 3, 0.8); const driven = rules.attempt(0).along;
    out.again = driven > 0.02 && world.send({ type: 'recover' }) === null && at(0) && /ten fresh eggs/.test(world.said); frame(); go(world, 3, 0.8);
    to('pick'); show(); out.board = !board.hidden && words(board.kids[0]).trim() === 'the lane'; out.quiet = tried().length === 0; out.told = toasts.length === 1;
    // The next one, on a lane the page has.
    pass(2); m.pick(m.picker, 1); show(); on.stood = m.round === 2 && at(1) && rules.only === 1 && rules.held && words(big).includes(`Round 2: ${pad.zones[1].name}`);
    to('drive'); show(); world.send({ type: 'start', value: 0 }); on.led = !rules.held && at(1) && world.said === `This round is on ${pad.zones[1].name}.`; go(world, 3, 0.8); world.send({ type: 'recover' }); frame();
    on.reported = tried().length === 1 && tried()[0].round === 2 && tried()[0].along > 0.02; to('pick'); show(); on.named = words(board.kids[0]).trim() === pad.zones[1].name && rules.only === null; on.once = toasts.length === 1;
    to('count'); show(); to('podium'); show(); to('idle'); show(); on.ended = m.round === 0 && rules.only === null && !rules.held && world.mods.length === 1;
    // And the rules by themselves, should anything else set `only` to a lane that is not there: the words for it must not end them.
    rules.only = gone; world.send({ type: 'start', value: 0 }); out.rules = world.mods.length === 1 && world.said === 'This round is on the lane.'; rules.only = null;
  } catch (e) { threw = e; }
  const OUT = { count: 'the big count says "the lane"', still: 'the truck stays where it was', free: 'rules.only is null and rules.held false', start: 'a start of the page\'s own takes the truck there', again: 'R puts the truck back with ten fresh eggs', board: 'the board says "the lane"', quiet: 'nothing is reported as an attempt, also not at the bell', told: `the driver is told once (it was ${toasts.length} times)`, rules: 'rules whose `only` is set to a lane that is not there stay on, and say "the lane" (command in mods/challenges/rules.js)' };
  const ON = { stood: 'the truck stands at that start and is held', led: 'every start leads to it once the round is let go', reported: 'an attempt is reported', named: 'the lane\'s name is on the board', once: 'nothing more is said of the round before', ended: 'the match goes on to its end with the rules on' };
  const not = (got, names) => (threw ? `it stopped: ${threw.stack || threw}` : `what does not hold: ${Object.keys(names).filter((k) => !got[k]).map((k) => names[k]).join('; ')}`), okOut = !threw && Object.keys(OUT).every((k) => out[k]), okOn = !threw && Object.keys(ON).every((k) => on[k]);
  check(okOut, okOut ? 'a round the page has no lane for: when the round is on a start the page does not have, as after one was taken away in the editor and not saved, the count and the board say "the lane", the truck stays where it was, R and a start of the page\'s own work as outside a match, nothing is reported as an attempt, also not at the bell, and the driver is told once; and rules whose `only` names such a lane, whoever set it, stay on'
    : `a round the page has no lane for: ${not(out, OUT)}. When game.zones has no timed start in the place the referee names, line in mods/challenges/matchView.js has to sit the round out, and every name of a lane has to be read with "the lane" in its place`);
  check(okOn, okOn ? `a round after it, on a lane the page has, goes as ever: the truck stands at ${pad.zones[1].name} and is held, every start leads there, its name is on the count and the board, an attempt is reported, and the match goes on to its end`
    : `a round on a lane the page has, after one it has no lane for: ${not(on, ON)}. It has to go as in a match where every lane is there (take and line in mods/challenges/matchView.js)`);
}

// The key J and its button "Match", and what the panel shows to whom: the match view with the views of a real referee, and stand-ins for the page's elements.
{
  const el = (tag, cls = '', inside = '') => {
    const n = { tag, className: cls, textContent: '', hidden: false, kids: [], classList: { toggle() {} }, setAttribute() {}, blur() {}, append: (...k) => { n.kids.push(...k); }, replaceChildren: (...k) => { n.kids = k; }, querySelector: () => null };
    if (Array.isArray(inside)) n.append(...inside); else n.textContent = inside;
    return n;
  };
  /** What there is to read, without the elements of these classes. */
  const read = (n, ...without) => (typeof n === 'string' ? n : n.hidden || without.some((c) => n.className.split(' ').includes(c)) ? '' : [n.textContent, ...n.kids.map((k) => read(k, ...without))].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim());
  /** A page. low: what is read on a low touch screen, which leaves out "roomy" and what is for keys; J: what the button does, sent to the referee or said on the dash. */
  const page = (server, online = true) => {
    const p = { said: [], sent: [], label: 'no key' }, side = el('div'), layer = el('div');
    const game = { car: 0, server, lab: steps.lab, layer, card: el('div'), driving: true, zones: steps.zones, net: { online, send: (x) => { p.sent.push(x.do); return true; } }, send() {}, toast: (t) => { p.said.push(t); }, key: (code, fn, o) => { p.label = `${code} ${o?.label}`; p.press = fn; }, listen() {}, lockEditor() {}, fadeOthers() {}, behind() {}, drive() {} };
    p.view = matchView(game, { el, rules: { attempt: () => ({ lane: -1 }), close() {}, news: [] }, side, lanes: [0, 1] }); p.low = () => read(side, 'roomy', 'for-keys'); p.all = () => read(side); p.touch = () => read({ className: '', textContent: '', kids: [side, layer] }, 'for-keys');
    p.J = () => { p.said.length = p.sent.length = 0; p.press(); return p.sent.length ? `sends ${p.sent}` : p.said.length ? `says ${p.said}` : 'nothing'; };
    return p;
  };
  const labels = ['dev', 'game', null].map((s) => page(s).label).join(', ');
  check(labels === 'KeyJ Match, KeyJ Match, KeyJ undefined', `button: the key J has the label "Match", so there is a button for it on a touch screen, on the dev server and in an online game; on a page with neither server, where there can be no match, it has none (in that order: ${labels})`);

  let t = 0; const m = new Match({ lanes: [0, 1].map((index) => ({ index, name: steps.zones[index].name, length: 20 })), now: () => t }), to = (phase) => { for (let i = 0; i < 5000 && m.phase !== phase; i++) { t += 0.2; m.tick(); } };
  const [ann, ben, cy, lost, away] = [page('dev'), page('game'), page('dev'), page('dev'), page('game', false)], got = {}, seen = {}, keys = [], now = () => { for (const [p, k] of [[ann, 'a'], [ben, 'b'], [cy, 'c']]) { p.view.take(m.view(k)); p.view.tick(); keys.push(p.touch()); } };
  now(); got.idle = ann.J(); m.open('a', 'Ann', 3, 0); now(); got.alone = ann.J(); m.join('b', 'Ben'); now(); got.guest = ben.J(); got.host = ann.J(); got.late = cy.J(); seen.lobby = [cy.low(), ben.low()];
  m.begin('a'); now(); got.count = ann.J(); to('drive'); now(); got.round = ben.J(); got.lateRound = cy.J(); seen.round = [cy.low(), ben.low()]; seen.all = [cy.all(), ben.all()];
  to('pick'); now(); const last = m.view('a').picker === 1 ? ann : ben; got.pick = last.J(); got.others = (last === ann ? ben : ann).J(); to('podium'); now(); got.podium = ann.J(); got.lost = lost.J(); got.away = away.J();
  const want = { idle: /^sends open$/, alone: /^says Waiting for others to join/, guest: /^says Waiting for Ann to begin/, host: /^sends begin$/, late: /^sends join$/, count: /^says You are in this match/, round: /^says You are in this match/, lateRound: /^sends join$/, pick: /^says You pick the next lane/, others: /^says You are in this match/, podium: /^sends open$/, lost: /^says A match needs a lab that is saved/, away: /^says The game server cannot be reached/ };
  const dumb = Object.keys(want).filter((k) => !want[k].test(got[k]));
  check(!dumb.length, dumb.length ? `button: whatever state a match is in, J and "Match" have to do something or say what is waited for (wait in mods/challenges/matchView.js). Not so: ${dumb.map((k) => `${k}: ${got[k]}`).join('; ')}` : `button: J and "Match" open, join and begin a match, and where there is nothing to do they say what is waited for: alone in the lobby, as a guest, in a round, between two, on a lab that is not in the project, and without a line (${Object.keys(want).length} states)`);
  const join = 'Join the match', told = seen.lobby[0] === join && seen.round[0] === join, mine = /Ann.*Ben.*Waiting for Ann to begin.*Leave/.test(seen.lobby[1]) && seen.round[1] === 'Round 1 of 3', big = seen.all.every((x) => /Ann.*Ben/.test(x)) && seen.all[0].includes(join) && /Leave/.test(seen.all[1]);
  check(told && mine && big, `panel: on a low touch screen a driver who is not in the match is offered to join it, in the lobby and in a round, also one who came after it was opened; whoever is in it sees the names in the lobby and the clock alone in a round; other screens show everything (not in it: ${seen.lobby[0]} | ${seen.round[0]}; in it: ${seen.lobby[1]} | ${seen.round[1]})`);
  const named = keys.find((x) => /\(J\)|\bPress [A-Z]\b/.test(x)), html = await fs.readFile(path.join(ROOT, 'index.html'), 'utf8');
  check(!named && /\(J\)/.test(seen.all[0]) && rule(html, '.for-touch, body.touching .for-keys').display === 'none', `panel: "(J)" is named to a driver with a keyboard, and to nobody who uses touch${named ? `, who reads: ${named}. What names a key belongs in an element of the class for-keys` : ''}`);

  // Where the panels stand, by the styles: clear of the touch controls with four buttons of mods, as tall as they can get. Under 640 px the board between rounds may lie over the stick.
  const wrong = [], source = await fs.readFile(new URL('./page.js', import.meta.url), 'utf8'), own = /const STYLE = `([\s\S]*?)`;/.exec(source)?.[1] || '';
  try {
    if (rule(lowOnly(STYLE), 'body.touching .roomy').display !== 'none') wrong.push('"roomy" is not left out on a low screen');
    for (const [w, h] of [[640, 360], [568, 320], [667, 331], [844, 390], [932, 430], [1024, 768], [1180, 820]]) {
      const low = h <= 700, pick = (css, s) => ({ ...rule(always(css), `body.touching ${s}`), ...(low ? rule(lowOnly(css), `body.touching ${s}`) : {}) }), s = pick(own, '.ch-side'), b = pick(STYLE, '.ch-board'), all = controls(html, w, h, 4), boxes = [];
      const wide = px(low ? s.width : rule(always(own), '.ch-side').width, w), tall = px(s['max-height'], h), left = low ? px(s.left, w) : w - px(s.right, w) - wide, top = low ? h - px(s.bottom, h) - tall : px(s.top, h); boxes.push({ name: 'the panel', left, top, right: left + wide, bottom: top + tall });
      const bt = px(b['max-height'], h), bl = low ? px(b.left, w) : w / 2 - 260, br = low ? w - px(b.right, w) : w / 2 + 260, y = low ? h - px(b.bottom, h) - bt : px(b.top, h); boxes.push({ name: 'the board', left: bl, top: y, right: br, bottom: y + bt });
      wrong.push(...clashes(boxes, all).filter((x) => w >= 640 || x !== 'the board over the stick').map((x) => `${x} at ${w} x ${h}`)); if (wide < 80 || br - bl < 200) wrong.push(`no room for the panels at ${w} x ${h}`);
    }
  } catch (e) { wrong.push(e.message); }
  check(!wrong.length, wrong.length ? `panels: on a touch screen those of Challenges have to keep clear of the controls. What is wrong: ${wrong.slice(0, 4).join('; ')}. See the rules for body.touching in mods/challenges/page.js and matchView.js` : 'panels: on seven touch screens, with four buttons of mods, neither the panel nor the board between rounds lies over a button, a pedal, the handbrake or the stick, but for the board over the stick on a screen narrower than 640 px');
}

// The page part as a whole, on the real rules and lab. It asks next to nothing of the page's elements here, so what stands in for one does nothing.
{
  const node = () => ({ children: [], classList: { toggle() {} }, append() {}, replaceChildren() {}, setAttribute() {}, querySelector: () => null }); globalThis.document = { createElement: node };
  const world = new World(steps), scene = new THREE.Group(), keys = []; world.add(); let light = false;
  const part = pagePart({ THREE, scene, rules: world.use('challenges', new Rules(world)), terrain: steps, zones: steps.zones, lanes: world.lanes, lab: steps.lab, car: 0, server: 'dev', driving: true, get light() { return light; }, layer: node(), card: node(),
    net: { online: false }, store: { get: (name, otherwise) => otherwise }, key: (code, fn, options) => { keys.push(`${code} ${options?.label}`); }, listen() {}, toast() {}, lockEditor() {} });
  const shadows = (now, lane) => { light = now; if (lane !== undefined) world.send({ type: 'start', value: lane }); part.frame(0.1); return scene.children.map((m) => m.castShadow).join(); };
  const got = [shadows(false, 0), shadows(true), shadows(true, 1), shadows(false)], follows = got.join(' ') === 'true,true false,false false,false true,true';
  check(keys.join() === 'KeyJ Match', `button: the key J has the label "Match", so a driver who uses touch gets a button for it (the page part asks for: ${keys.join(', ') || 'no key'})`);
  check(follows, `poles: with light graphics the poles along the lane cast no shadow: those that stand when the graphics go down to light, those of another lane after that, and with full graphics again they do (their shadows in turn: ${got.join('; ')})${follows ? '' : '. See show in mods/challenges/page.js, which has to ask game.light each time'}`);
}

// Whose count the page shows. Everywhere but in a game on the game server it is the page's own, of the truck it drives. There the server has the rules on the truck it drives, and tells the page
// what they note: the page shows its own count at once and the server's where the two differ, and of how an attempt ended it says one word, the server's.
{
  const node = () => ({ children: [], hidden: false, classList: { toggle() {} }, append() {}, replaceChildren() {}, setAttribute() {}, querySelector: () => null }); globalThis.document = { createElement: node };
  const on = (server, online) => {
    const world = new World(steps), toasts = [], kept = {}; world.add();
    const rules = world.use('challenges', new Rules(world)), part = pagePart({ THREE, scene: new THREE.Group(), rules, terrain: steps, zones: steps.zones, lanes: world.lanes, lab: steps.lab, car: 0, server, driving: true, light: false, layer: node(), card: node(),
      net: { online, send: () => true }, store: { get: (name, otherwise) => kept[name] ?? otherwise, set: (name, value) => { kept[name] = value; } }, key() {}, listen() {}, toast: (text) => toasts.push(text), lockEditor() {}, fadeOthers() {}, play() {} });
    const frame = () => { for (const e of world.events.splice(0)) part.event(e); part.frame(0.016); };
    world.send({ type: 'start', value: 0 }); world.send({ type: 'transfer', value: '4H' });
    for (let i = 0; i < 1500 && !rules.attempt(0).on; i++) { if (i % 16 === 0) world.send(drive(0.4)); world.tick(); }   // under way on the first lane, with ten eggs
    const a = rules.attempt(0), egg = (eggs) => { part.message({ note: { type: 'egg', broken: 1, eggs, g: 3 } }); return a.eggs; }, fewer = egg(7), more = egg(9);
    for (let i = 0; i < 20000 && !a.ended; i++) { if (i % 16 === 0) { world.send(drive(0.4)); frame(); } world.tick(); } frame();
    const own = toasts.splice(0), mine = { time: a.time, eggs: a.eggs }, theirs = { type: 'end', how: 'cleared', lane: 0, cleared: true, time: a.time + 0.25, eggs: 6, total: total(a.time + 0.25, 6), along: 1, round: 0 };
    part.message({ note: theirs });
    return { fewer, more, own, said: toasts.splice(0), mine, shown: { time: a.time, eggs: a.eggs }, theirs, medal: Object.values(kept.medals || {})[0]?.total };
  };
  const game = on('game', true), dev = on('dev', true), lost = on('game', false), words = (x, end) => x.length === 1 && x[0].includes(inWords(end));
  check(game.fewer === 7 && game.more === 7 && !game.own.length && words(game.said, game.theirs) && game.shown.eggs === 6 && game.shown.time === game.theirs.time && game.medal === game.theirs.total,
    `page: in a game on the game server it takes the server's count where its own differs: an egg that only the server saw break is gone at once (${game.fewer} left), and of the end it says what the server counted, and keeps the medal by it (${game.said[0] || `it said ${game.own.length ? 'its own' : 'nothing'}`})`);
  check([dev, lost].every((x) => x.fewer === 10 && words(x.own, { cleared: true, ...x.mine, total: total(x.mine.time, x.mine.eggs) }) && !x.said.length && x.shown.eggs === x.mine.eggs && x.medal === total(x.mine.time, x.mine.eggs)),
    `page: on the dev server, and in a game whose line is down, the page counts by itself as before, and a note from a server changes nothing (${dev.own[0] || 'it said nothing'})`);
}

// Robots on the starter trail, without a server: each drives in a world of its own, as in tools/robot.mjs, so none is in another's way. They get round in the time of a round, within the lane, first with care and then at the measured pace.
{
  const t = await ground('pine-forest'), { best } = gold['pine-forest'].lanes['Trail head'], [lane] = lanesOf(t), m = new Match({ lanes: [{ ...lane, best, pace: paceOn(t.lab.trail) }], now: () => 0 }); m.lane = lane.index; const time = SECONDS.drive * m._needs();
  // Each has its own luck here, one low and one high: left to chance they now and then draw the same whole speed, and the checks below would fail once in a while.
  const chance = Math.random, play = (t) => ['Rosie', 'Rob'].map((name, i) => {
    let n = 0; Math.random = () => (i ? 0.95 - 0.1 * (n++ % 4) : 0.05 + 0.1 * (n++ % 4));
    const world = new World(t), truck = world.add(), sent = [], bot = robotPart({ world, truck, terrain: t, name, send: (m) => { if (m.do === 'attempt') sent.push(m); } });
    const view = (phase) => bot.message({ view: { phase, me: 1, round: 1, lane: lane.index } }); view('count'); bot.drive(0.016); view('drive');
    for (let s = 0; s < time; s += 0.016) { bot.drive(0.016); for (let k = 0; k < 16; k++) world.tick(); hand(world, bot); }
    Math.random = chance; return { name, sent };
  });
  // The trail as it is, with logs, roots and rocks on it, and the same one without them: there nothing may cost an egg.
  const bare = Object.assign(Object.create(t), { trees: t.trees.filter((q) => !PROPS[q.kind].lies), lab: { ...t.lab, id: 'bare-trail', trail: { ...t.lab.trail, obstacles: undefined } } }); bare.indexTrees();
  const done = play(t), clean = play(bare), all = done.flatMap((d) => d.sent), said = (m) => (m.cleared ? `${m.time.toFixed(0)} s` : `${(m.along * 100).toFixed(0)} % of the way`), told = (list) => list.map((d) => `${d.name} ${d.sent.map(said).join(', ')}`).join('; ');
  check(clean.every((d) => d.sent.length > 1) && clean.flatMap((d) => d.sent).every((m) => m.cleared && m.eggs === 10), `robots: in a round of ${time.toFixed(0)} s on the starter trail without its obstacles they come to the finish with ten eggs each time (${told(clean)})`);
  check(done.every((d) => d.sent.length > 1) && all.every((m) => m.cleared), `robots: on it as it is, over what lies there, they come to the finish each time (${told(done)})`);
  { const odd = []; for (const about of [10, 12, 20, 25, 35, 40]) for (let i = 0; i <= 200; i++) { const v = roadSpeed(about, i / 200); if (!ROAD_PACES.includes(v)) odd.push(`${v} km/h`); } check(!odd.length, odd.length ? `robots: along a road they drive at speeds the result to beat was not measured at (${[...new Set(odd)].slice(0, 4).join(', ')}), and may beat it by chance. See roadSpeed and ROAD_PACES in mods/challenges/pace.js` : 'robots: along a road they drive only at speeds the result to beat was measured at'); }
  check(all.every((m) => total(m.time, m.eggs) > best - 0.5) && done[0].sent[1].time !== done[1].sent[1].time, `robots: none has a better result than the one to beat, ${best} s, and they do not all drive the same`);
  // A round on a trail where large things lie leaves time to crawl: 6 km/h on rough, where one without any has time for 12.
  { const long = (obstacles) => SECONDS.drive * needs({ length: 650, pace: paceOn({ obstacles }) }), [none, some, many, rough] = [undefined, 'some', 'many', 'rough'].map(long); check(none === 195 && some === none && many > none && Math.abs(rough - 390) < 1, `rounds: on a trail of 650 m a round has ${none.toFixed(0)} s where nothing lies, ${some.toFixed(0)}, ${many.toFixed(0)} and ${rough.toFixed(0)} s from some obstacles to rough`); }

  // The same trail as the form makes them: without run settings, which is 8 km/h, too slow for the round, and without a result to beat. And with a lane so narrow that the robot slides out of it, as it does in deep mud.
  const drive = (side, time) => {
    const g = Object.create(t); g.lab = { ...t.lab, id: 'my-trail' }; g.zones = [{ ...t.zones[0], run: null, side }];
    const world = new World(g), truck = world.add(), sent = [], bot = robotPart({ world, truck, terrain: g, name: 'Rosie', send: (m) => { if (m.do === 'attempt') sent.push(m); } });
    const view = (phase) => bot.message({ view: { phase, me: 1, round: 1, lane: 0 } }); view('count'); bot.drive(0.016); view('drive');
    for (let s = 0; s < time && sent.length < 2; s += 0.016) { bot.drive(0.016); for (let k = 0; k < 16; k++) world.tick(); hand(world, bot); }
    view('pick'); return sent;
  };
  const round = SECONDS.drive * needs({ length: lane.length }), [first] = drive(4, round), slid = drive(0.3, round), pace = (m) => m.along * lane.length / m.time * 3.6;
  check(first?.cleared, `robots: on a trail without run settings they come to the finish in a round of ${round.toFixed(0)} s, on the first try (${said(first)})${first?.cleared ? '' : '. A round has time for 12 km/h: a robot must not begin with a slower drive there (fits in mods/challenges/robot.js)'}`);
  check(slid.length === 2 && !slid[0].cleared && pace(slid[0]) > 15 && pace(slid[1]) < 13, `robots: one that slid off a trail takes it slowly on the next try (${slid.map((m) => `${pace(m).toFixed(0)} km/h on average, ${said(m)}`).join('; ')})`);
}

// A race over laps (#88): the lane is the ring as many times round as the start says, so a round has the time for all of it, the whole race is one attempt, and a truck on a later lap is in its lane.
{
  const steps = await ground('steps'), ring = Array.from({ length: 101 }, (_, i) => [20 * Math.sin(i * Math.PI / 50), -20 * Math.cos(i * Math.PI / 50)]), g = Object.create(steps); g.roads = [ring];
  const lanes = (laps) => { g.zones = labZones({ ...steps.lab, starts: [{ name: 'Ring', x: 3, z: -20, heading: Math.PI / 2, tip: '', goal: [-1, -20, 3], follow: true, side: 3, laps }] }); return lanesOf(g); };
  const [race] = lanes(5), [once] = lanes(1), out = new Float64Array(2); where(race, 20, 0, 3.2 * race.lap, out);
  check(race.laps === 5 && Math.abs(race.length - once.length - 4 * race.lap) < 0.5 && Math.abs(needs(race) - race.length / ROUND.metres) < 1e-9 && needs(race) > 2 && needs(once) === 1 && Math.abs(out[0] - (once.length + 2.25 * race.lap)) < 3 && out[1] < 0.5,
    `laps: a round on a race of 5 laps and ${race.length.toFixed(0)} m gets ${(SECONDS.drive * needs(race)).toFixed(0)} s, the time of its whole length, where one lap gets ${(SECONDS.drive * needs(once)).toFixed(0)} s; a truck a quarter round on its fourth lap is ${out[0].toFixed(0)} m along its lane`);
}

// A circuit from the form (#89): the poles stand round the lap wherever the truck is in its race, and a round has the time for all of its laps.
{
  const { terrain: g, length } = await generateTrail({ kind: 'circuit', size: 128, seed: 12, laps: 5 }), [lane] = lanesOf(g), [road] = g.roads, stand = new Map(), poles = new Poles((slot, x, z) => { if (x === undefined) stand.delete(slot); else stand.set(slot, [x, z]); });
  const off = ([x, z]) => Math.min(...road.map(([a, b]) => Math.hypot(a - x, b - z))), seen = [];
  for (const at of [0, lane.length / 2, lane.length - 20]) { poles.stand(lane, at); const d = [...stand.values()].map(off); seen.push([stand.size, Math.min(...d), Math.max(...d)]); }
  check(lane.laps === 5 && Math.abs(lane.length - (5 * length - 8)) < 2 && seen.every(([n, least, most]) => n >= 60 && least > lane.side + 0.5 && most < lane.side + 1.6) && Math.abs(needs({ ...lane, pace: paceOn(g.lab.trail) }) - lane.length / ROUND.metres) < 1e-9,
    `circuit: on a race of 5 laps of ${length.toFixed(0)} m, ${seen.map((q) => q[0]).join(', ')} poles stand at its start, half way and near its end, all ${seen[0][1].toFixed(1)} to ${Math.max(...seen.map((q) => q[2])).toFixed(1)} m from the middle of the road; a round has ${(SECONDS.drive * needs(lane)).toFixed(0)} s, the time for all of it`);
}

// A figure of eight (#91): at its crossing no pole stands in the other way, on either pass.
{
  const { terrain: g } = await generateTrail({ kind: 'eight', size: 192, seed: 12 }), [lane] = lanesOf(g), [road] = g.roads, [x, z, s1, s2] = crossingOf(road), stand = new Map(), poles = new Poles((slot, px, pz) => { if (px === undefined) stand.delete(slot); else stand.set(slot, [px, pz]); });
  const off = ([px, pz]) => Math.min(...road.map(([a, b]) => Math.hypot(a - px, b - pz))), seen = [];
  for (const s of [s1, s2]) { poles.stand(lane, s - 8 + lane.lap); const all = [...stand.values()]; seen.push([all.length, Math.min(...all.map(off)), all.filter(([px, pz]) => Math.hypot(px - x, pz - z) < 12).length]); }
  check(seen.every(([n, least]) => n >= 150 && least > lane.side + 0.5) && seen.every((q) => q[2] >= 4), `eight: with the truck in the crossing on either pass, ${seen.map((q) => q[0]).join(' and ')} poles stand, ${seen.map((q) => q[2]).join(' and ')} of them within 12 m of it, and none nearer to the middle of either way than ${Math.min(...seen.map((q) => q[1])).toFixed(1)} m`);
}

// A trials course from the form (#92): every section is a lane of the match. Whoever is last may pick any of them, and where nobody picks, one that was not driven yet comes up, until all were.
// A round leaves the time that a crawl takes, by the length of the section.
{
  const { terrain: g, sections } = await generateTrail({ kind: 'trials', size: 192, seed: 12, obstacles: 'many' }), pace = paceOn(g.lab.trail), lanes = lanesOf(g).map((l) => ({ ...l, pace }));
  let t = 0, picked = null; const m = new Match({ lanes, now: () => t, random: () => 0 }), to = (phase) => { for (let i = 0; i < 20000 && m.phase !== phase; i++) { t += 0.2; m.tick(); } }, driven = [], time = lanes.map((l) => SECONDS.drive * needs(l));
  m.open('a', 'Ann', 5, 0); m.join('b', 'Ben'); m.begin('a');
  for (let round = 0; round < 5; round++) { to('drive'); driven.push(m.lane); to('pick'); if (round === 0) { t += 2; m.tick(); picked = [m.pick(m.picker, 9), m.pick(m.picker, 2)]; } else if (round < 4) to('count'); }
  const names = lanes.map((l) => l.name).join(), own = lanes.every((l, i) => l.index === i && Math.abs(l.length - (sections[i].length - 16)) < 1);
  check(lanes.length === 4 && names === 'Section 1,Section 2,Section 3,Section 4' && own && picked?.[0] === false && picked[1] === true && driven[0] === 0 && driven[1] === 2 && new Set(driven).size === 4 && time.every((s, i) => Math.abs(s - Math.max(SECONDS.drive, lanes[i].length * 3.6 / pace)) < 0.01),
    `trials: a match on a course of 4 sections has 4 lanes, ${lanes.map((l) => `${l.name} of ${l.length.toFixed(0)} m`).join(', ')}; after section 1 whoever is last picks section 3, and with nobody picking the rounds go to sections ${driven.slice(2).map((i) => i + 1).join(', ')}; the rounds last ${time.map((s) => s.toFixed(0)).join(', ')} s`);
}

// Robots on a rock crawl from the form: nobody measured it, and in high range they would not get up it. So they take it as its start says, every time, and a round leaves time for that.
{
  const { terrain: g } = await generateTrail({ kind: 'crawl', size: 128, seed: 70, obstacles: 'many', biome: 'rocky-upland' }), [lane] = lanesOf(g), time = SECONDS.drive * needs({ length: lane.length, pace: paceOn(g.lab.trail) });
  const world = new World(g), truck = world.add(), sent = [], modes = new Set(), bot = robotPart({ world, truck, terrain: g, name: 'Rosie', send: (m) => { if (m.do === 'attempt') sent.push(m); } }), view = (phase) => bot.message({ view: { phase, me: 1, round: 1, lane: 0 } });
  view('count'); bot.drive(0.016); view('drive');
  for (let s = 0; s < time + 12 && (s < time || sent.length < 1); s += 0.016) { bot.drive(0.016); for (let k = 0; k < 16; k++) world.tick(); hand(world, bot); if (sent.length) modes.add(`${truck.drive.transfer} ${truck.drive.lockF && truck.drive.lockR}`); }
  check(paceOn({ kind: 'crawl', obstacles: 'many' }) < paceOn({ obstacles: 'many' }) && sent[0]?.cleared && sent[0].time < time, `robots: on a rock crawl of ${lane.length.toFixed(0)} m a round has ${time.toFixed(0)} s, for a crawl is slower than a trail with as much on it, and a robot clears it on the first try (${sent[0] ? `${sent[0].time.toFixed(0)} s` : 'it did not come to an end'})`);
  const low = [...modes]; check(low.length === 1 && / true$/.test(low[0]), `robots: on the next try it stays in low range and locked, as the start says (${low.join('; ')})`);
}

// A whole match through a real server: two robots, each in a process of its own, against a driver who mostly watches.
{
  Object.assign(SECONDS, { count: 1, drive: 13, pick: 2.5, last: 1, podium: 20 });
  const server = createServer({ root: ROOT }); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port, robots = ['Rosie', 'Rob'].map((name) => spawn(process.execPath, [path.join(ROOT, 'tools/robot.mjs'), '--lab', 'steps', '--mods', 'challenges', '--name', name, '--port', String(port), '--host', '127.0.0.1'], { stdio: 'ignore' }));
  const mark = groundHash(await ground('steps')), views = []; let ws = null;
  const join = () => new Promise((resolve, reject) => {
    ws = new WebSocket(`ws://127.0.0.1:${port}/api/drive`); ws.addEventListener('error', reject);
    ws.addEventListener('open', () => { ws.send(JSON.stringify({ t: 'join', room: 'lab-steps', ground: mark, name: 'Ann', mods: ['challenges'], key: 'annsannsann' })); resolve(); });
    ws.addEventListener('message', (e) => { const x = JSON.parse(e.data); if (x.t === 'mod') views.push(x.m.view); });
  });
  const say = (m) => ws.send(JSON.stringify({ t: 'mod', mod: 'challenges', m })), until = async (f, s = 30) => { for (let i = 0; i < s * 50; i++) { const v = views[views.length - 1]; if (v && f(v)) return v; await sleep(20); } return null; };
  try {
    await join(); await until((v) => v.phase === 'idle'); say({ do: 'open', rounds: 3, lane: 0 });
    const full = await until((v) => v.table.length === 3); say({ do: 'begin' });
    await until((v) => v.phase === 'drive'); await sleep(3000); say({ do: 'attempt', round: 1, cleared: true, time: 2, eggs: 10, along: 1 }); say({ do: 'attempt', round: 1, cleared: false, time: 2, eggs: 10, along: 0.1 });
    const first = await until((v) => v.phase === 'pick' && v.picker);
    const ann = first?.table.find((p) => p.name === 'Ann'), bots = first?.table.filter((p) => p.robot) || [];
    check(full && ann?.best.cleared === false && ann.points === 2 && bots.length === 2 && bots.every((p) => p.best?.cleared && p.points >= 3) && first.picker === first.me, `real server: the robots join and clear the lane (${bots.map((p) => `${p.name} ${p.best?.total.toFixed(1)} s`).join(', ')}); a claimed finish without a truck there is not believed; the last one picks`);
    await sleep(1700); say({ do: 'pick', lane: 1 }); const second = await until((v) => v.round === 2);
    ws.close(); await sleep(300); views.length = 0; await join(); const back = await until((v) => v.me > 0);
    check(second?.lane === 1 && back && back.round === 2 && back.table.find((p) => p.n === back.me).points === 2, 'real server: the picked lane is next, and after a reload the driver is back in the match with the points');
    const podium = await until((v) => v.phase === 'podium', 60);
    check(podium && podium.round === 3 && podium.table.filter((p) => p.robot).every((p) => p.points >= 9 && p.tried >= 3), `real server: three rounds to the podium, ${podium?.table.map((p) => `${p.name} ${p.points}`).join(', ')}`);
  } catch (e) { check(false, `the match on a real server stopped: ${e.stack || e}`); } finally { for (const r of robots) r.kill('SIGINT'); ws?.close(); await sleep(300); await new Promise((r) => server.close(r)); }
}
