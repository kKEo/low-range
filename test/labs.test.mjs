// Checks the lab tracks: the file format, the block tool, ruts on a pad and the mud in them, the tools that keep labs/ in order, the dev
// server that saves labs, and that every lab in labs/ loads. Driving them is in baseline.test.mjs.
// Run: node test/labs.test.mjs
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { ENV } from '../src/physics/config.js';
import { SURF, FILE_VERSION, surfaceTable } from '../src/surfaces.js';
import { groundHash } from '../src/together.js';
import { History } from '../src/editor/history.js';
import { MIXED } from '../src/props.js';
import { Vehicle } from '../src/physics/vehicle.js';
import * as E from '../src/terrainEdit.js';
import { EDGE, expected, checkLab, buildLab, labDef, newLab, labToText, labFromText, slug, Run } from '../src/lab.js';
import { ROOT, readLab, writeLab, rebuildIndex } from '../tools/labs.mjs';
import { createServer } from '../tools/serve.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const said = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
const saidAsync = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// Names and ids.
check(slug('Logs, 30 cm') === 'logs-30-cm' && slug('  Żółw & co.  ') === 'zolw-co' && slug('!!!') === 'lab' && slug('x'.repeat(80)).length === 40, `slug: "Logs, 30 cm" -> ${slug('Logs, 30 cm')}`);

// A new lab is a bare pad; odd files are refused with a message a person can act on.
{
  const def = newLab('logs', 'Logs', { size: 64, cell: 0.25, surface: SURF.ROCK });
  const { terrain } = await buildLab(def);
  let flat = true; for (const h of terrain.heights) if (h !== 10) { flat = false; break; }
  check(terrain.nv === 257 && flat && terrain.surface(3, 3) === SURF.ROCK && terrain.zones.length === 1 && terrain.placeName(0, 0) === 'Logs' && terrain.fluid(0, 0) === 0, `new lab: a level 64 m rock pad of ${terrain.nv} x ${terrain.nv} points, one start, dry`);
  const a = said(() => checkLab({ hello: 1 })), b = said(() => checkLab({ ...def, size: 100 })), c = said(() => checkLab({ ...def, id: 'Bad Id' })), d = said(() => checkLab({ ...def, version: 9 }));
  const e = await saidAsync(() => buildLab({ ...def, data: 'AAAA' })), f = said(() => labFromText('export default nonsense;'));
  check(/not a Low Range lab file/.test(a) && /Use a pad of 64, 96, 128, 192, 256 m/.test(b) && /lower-case letters/.test(c) && /newer version/.test(d) && /cut short or damaged/.test(e) && /not a Low Range lab file/.test(f),
    `bad labs: "${b.slice(0, 60)}…", "${e.slice(0, 44)}…"`);
  const per = checkLab({ ...def, starts: [{ x: 0, z: 0, expect: true }, { x: 5, z: 0, expect: { stock: false, swb: true, 'Bad Id': true, other: 'yes' } }, { x: 9, z: 0 }] }).starts;
  check(expected(per[0]) === true && expected(per[0], 'swb') === undefined && expected(per[1]) === false && expected(per[1], 'swb') === true && Object.keys(per[1].expect).join() === 'stock,swb' && expected(per[2], 'swb') === undefined,
    'expect: a plain true or false is about the stock truck; a start may also say what to expect of each vehicle by its id');
  const far = checkLab({ ...def, starts: [{ x: 900, z: -900 }] }).starts[0];
  check(Math.abs(far.x) === 32 - EDGE - 2 && far.name === 'Start 1' && far.heading === 0, 'starts: one set outside the pad is brought back inside it');
}

// The block tool: exact height, exact footprint, faces one grid cell wide.
{
  const { terrain: t, base } = await buildLab(newLab('block', 'Block', { size: 64, cell: 0.25 }));
  E.block(t, -2, 0, 2, 0, 3, 10.4);
  const top = [[0, 0], [-2, 1.5], [2, -1.5], [1.75, 0]].every(([x, z]) => Math.abs(t.heightAt(x, z) - 10.4) < 1e-6);
  const out = [[-2.25, 0], [2.25, 0], [0, 1.75], [0, -1.75]].every(([x, z]) => t.heightAt(x, z) === 10);
  t.sample(2.1, 0); const face = Math.atan(Math.hypot(t.gx, t.gz)) * 57.3;
  let n = 0; for (const h of t.heights) if (h !== 10) n++;
  check(top && out && n === 17 * 13 && face > 57, `block: 4 m by 3 m, 40 cm high on the dot, ${n} points raised, faces at ${face.toFixed(0)}°`);
  E.block(t, -2, 6, 2, 10, 1, 9.5);   // a trench across the grid
  check(Math.abs(t.heightAt(0, 8) - 9.5) < 1e-6 && t.heightAt(-1, 9) === 10 && t.heightAt(2.5, 10.5) === 10, 'block: a diagonal trench 50 cm deep, nothing dug beyond its ends');

  // What the editor saves comes back as the same ground, through the file's text.
  E.digMudPit(t, 15, 15, 4, 0.5); E.paint(t, -10, -10, 3, SURF.SAND); E.plantTrees(t, 10, -15, 6, 12, MIXED, (() => { let s = 7; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })()); E.settle(t);
  t.lab.starts.push({ name: 'Over the block', x: 0, z: -12, heading: 0, tip: 'Slowly.', goal: [0, 12, 3], run: { mode: '4L', cap: 5 }, expect: true });
  const def = await labDef(t, base), text = labToText(def), back = labFromText(text), { terrain: t2 } = await buildLab(back);
  const ground = same(t.heights, t2.heights) && same(t.surf, t2.surf) && same(t.fmask, t2.fmask) && t2.mudPits.length === 1 && t2.trees.length === t.trees.length && t.trees.length > 3;
  const z = t2.zones[0];
  check(ground && JSON.stringify(back) === JSON.stringify(def) && t2.zones.length === 1 && z.goal[1] === 12 && z.run.cap === 5 && z.expect === true && t2.fluid(15, 15) === 2,
    `lab file: ${(text.length / 1024).toFixed(1)} KB of text; read back, the ground, mud, trees, start and finish are the same`);
  check((await import(`data:text/javascript,${encodeURIComponent(text)}`)).default.id === 'block', 'lab file: it loads as a module, which is how the page fetches a lab on demand');
}

// Surfaces in files go by id. A file that counts them in another order reads as the same ground, a file from
// before the lists is read in the first order, and a surface this version does not have is refused in words.
{
  const other = surfaceTable().reverse(), fresh = newLab('order', 'Order');
  const rock = checkLab({ ...fresh, surface: other.indexOf('rock'), surfaces: other });
  const { surfaces: _list, ...old } = { ...fresh, surface: 3 };
  check(rock.surface === SURF.ROCK && checkLab(old).surface === SURF.ROCK && fresh.surfaces.join() === surfaceTable().join() && checkLab(rock).surface === SURF.ROCK,
    'surface ids: a lab that lists its surfaces in another order, and one from before the lists, both come out as rock');
  const strange = said(() => checkLab({ ...fresh, surfaces: ['grass', 'lava'] })), outside = said(() => checkLab({ ...fresh, surface: 7 }));
  check(/cannot be opened.*"lava".*Update the simulator/.test(strange) && /from 0 to 6: grass, dirt/.test(outside), `surface ids: "${strange.slice(0, 70)}…"`);

  // The packed record of the ground carries the list too. Swap two ids in it and the ground swaps with them.
  const { terrain: t, base } = await buildLab(newLab('swap', 'Swap', { size: 64, cell: 0.25 }));
  E.paint(t, 5, 5, 3, SURF.SAND); E.ruts(t, [[-8, -20], [-8, 20]], 0.5); E.settle(t);
  const rename = (buf, a, b) => {   // a and b are as long as each other, so the header keeps its length
    const out = buf.slice(0), len = new DataView(out).getUint32(4, true), head = new Uint8Array(out, 8, len);
    head.set(new TextEncoder().encode(new TextDecoder().decode(head).replace(`"${a}"`, '"#"').replace(`"${b}"`, `"${a}"`).replace('"#"', `"${b}"`)));
    return out;
  };
  const buf = E.encode(E.collectEdits(t, base)), t2 = (await buildLab(newLab('swap', 'Swap', { size: 64, cell: 0.25 }))).terrain;
  E.applyEdits(t2, E.decode(rename(buf, 'dirt', 'sand')));
  const inRut = t2.surface(-7.2, 0), worn = t2.rut;
  check(t2.surface(5, 5) === SURF.DIRT && t2.surface(12, 12) === SURF.SAND && inRut === SURF.SAND && worn > 0.3 && E.decode(buf).tiles.length > 0,
    'surface ids: with dirt and sand swapped in a record\'s list, the painted patch reads as dirt and the ground round it as sand, ruts and all');
  const lost = said(() => E.decode(rename(buf, 'sand', 'snow')));
  check(/"snow".*does not have.*Update the simulator/.test(lost), `surface ids: an unknown surface in a record: "${lost.slice(0, 60)}…"`);
}

// Ruts on a lab pad steer the truck, and they and their road are kept with the lab.
{
  const { terrain: t, base } = await buildLab(newLab('track', 'Track')), road = [];
  for (let z = -50; z <= 50; z++) road.push([0, z]);
  /** Set off 3 degrees askew, hands off the wheel: how far from the line the truck is after 10 s. */
  const drift = () => {
    const v = new Vehicle(t); v.reset(0, -44, 3 * Math.PI / 180);
    for (let i = 0; i < 10 / ENV.substep; i++) { if (i % 16 === 0) v.applyDriver(i < 1000 || v.kmh > 25 ? 0 : 0.5, 0, 0, 0, 0.016); v.step(ENV.substep); }
    return [Math.abs(v.chassis.px), v.wheels.every((w) => w.rut > 0.3)];
  };
  const [free] = drift();
  E.ruts(t, road, 0.6); E.addRoad(t, road); E.settle(t);
  const [held, inRuts] = drift();
  check(free > 2 && held < 0.2 && inRuts, `ruts: set off 3° askew with no hand on the wheel, the truck ends ${free.toFixed(1)} m off the line on bare dirt and ${held.toFixed(2)} m off it in 10 cm ruts`);
  const { terrain: t2 } = await buildLab(labFromText(labToText(await labDef(t, base))));
  check(same(t.heights, t2.heights) && same(t.surf, t2.surf) && t2.roads.length === 1 && t2.roads[0].length === road.length && E.nearRoad(t2, 1, 51, 3).end === 1,
    'ruts: the lab file brings back the ruts and the road, ready to be carried on from its end');
}

// Mud in the ruts: laid, varied, drained, kept with the lab, and refused by a simulator that does not know it.
{
  const { terrain: t, base } = await buildLab(newLab('muddy', 'Muddy', { size: 64, cell: 0.25 })), road = [], deep = [], thin = [];
  for (let z = -26; z <= 26; z++) road.push([0, z]);
  E.ruts(t, road, 1); E.addRoad(t, road); E.settle(t);
  const dry = [t.heights.slice(), t.surf.slice(), t.mud.slice()], hash = groundHash(t), plain = await labDef(t, base), hist = new History(t);
  hist.begin('mud'); hist.touch(E.pathRect(t, road));
  const laid = E.layMudAlong(t, road, { depth: 0.15, thin: 0.5 }), again = E.layMudAlong(t, road, { depth: 0.15, thin: 0.5 }, 20) + E.layMud(t, 0, 0, 6, { depth: 0.15, thin: 0.5 });
  E.settle(t, hist.commit().rect);
  let level = true, alike = 0, n = 0;
  for (let z = -20; z <= 20; z += 0.5) {
    const at = [-0.8, 0.8].map((x) => { const f = t.fluid(x, z); if (f !== 2 || !(t.thin >= 0) || t.fluidY > 9.98) level = false; const d = t.fluidY - t.heightAt(x, z); deep.push(d); thin.push(t.thin); return d; });
    n++; if (Math.abs(at[0] - at[1]) < 0.002) alike++;
  }
  const lo = Math.min(...deep), hi = Math.max(...deep), slick = [Math.min(...thin), Math.max(...thin)], cm = (m) => (m * 100).toFixed(0);
  check(laid > 300 && again === 0 && level && t.fluid(0, 0) === 0 && t.fluid(3, 0) === 0 && lo > 0.03 && lo < 0.1 && hi > 0.18 && hi < 0.31 && alike < n / 3,
    `rut mud: ${cm(lo)} to ${cm(hi)} cm deep along one road, other in the left rut than in the right, and none on the crown or beside the road; laying it again changes nothing`);
  check(slick[0] < 0.35 && slick[1] > 0.65, `rut mud: from ${(slick[0] * 100).toFixed(0)} to ${(slick[1] * 100).toFixed(0)} % slippery along the same road`);
  const def = await labDef(t, base), { terrain: t2 } = await buildLab(labFromText(labToText(def)));
  check(plain.version === FILE_VERSION && def.version === 3 && same(t.mud, t2.mud) && same(t.heights, t2.heights) && same(t.fmask, t2.fmask) && groundHash(t2) === groundHash(t) && groundHash(t) !== hash,
    'rut mud: the lab file brings it back, and says version 3; without mud a lab stays at the version it was; the ground has another fingerprint');
  const buf = E.encode(E.collectEdits(t, base));
  check(E.decode(buf).tiles.some((x) => x.m) && /cut short or damaged/.test(said(() => E.decode(buf.slice(0, buf.byteLength - 100)))), 'rut mud: a file cut off in the middle of it is refused');

  // The mud rides on the ground like the ruts, and goes with them, or alone.
  const under = () => { t.fluid(0.8, 3); return t.fluidY - t.heightAt(0.8, 3); }, was = under();
  for (let i = 0; i < 60; i++) E.flatten(t, 0, 3, 5, 0.9, 12, 0.3);
  E.settle(t);
  check(Math.abs(under() - was) < 1e-3 && Math.abs(t.heightAt(0, 3) - 12) < 1e-3, `rut mud: with the road lifted to 12 m the mud is still ${cm(under())} cm deep`);
  hist.undo(); E.settle(t);
  check(dry.every((a, i) => same(a, [t.heights, t.surf, t.mud][i])) && t.fluid(0.8, 3) === 0, 'rut mud: undo gives the dry ruts back exactly');
  hist.redo(); E.settle(t);
  E.drainMud(t, 0, 0, 40); E.settle(t);
  let worst = 0; for (let k = 0; k < t.heights.length; k++) worst = Math.max(worst, Math.abs(t.heights[k] - dry[0][k]));
  check(worst < 1e-5 && same(t.surf, dry[1]) && same(t.mud, dry[2]) && t.fluid(0.8, 3) === 0, 'rut mud: drained, the holes are filled and the ruts are as they were');
  E.layMud(t, 0, 0, 40, { depth: 0.15, thin: 0.5 }); E.paint(t, 0, 0, 40, SURF.ROCK);
  check(same(t.mud, dry[2]) && Math.abs(t.heightAt(0.8, 3) - 10) < 1e-5, 'rut mud: painted over with rock, which does not rut, it is gone with the ruts');
  E.paint(t, 0, 0, 40, SURF.DIRT); E.layMud(t, 0, 0, 40, { depth: 0.15, thin: 0.5 }); E.fillRuts(t, 0, 0, 40);
  worst = 0; for (const h of t.heights) worst = Math.max(worst, Math.abs(h - 10));
  check(worst < 1e-5 && same(t.mud, dry[2]) && t.surf.every((s) => s < 8), 'rut mud: filling the ruts in takes the mud with it and leaves the pad level');

  // What it does to the truck: thin mud lets the wheels spin, stiff mud holds the truck back.
  const drive = async (o) => {
    const { terrain: g } = await buildLab(newLab('go', 'Go'));
    const line = []; for (let z = -50; z <= 50; z++) line.push([0, z]);
    E.ruts(g, line, 1); if (o) E.layMudAlong(g, line, o); E.settle(g);
    const v = new Vehicle(g); v.reset(0, -44, 0); v.drive.transfer = 2; v.drive.lockF = v.drive.lockR = true;
    let spin = 0, c = 0, mud = 0;
    for (let i = 0; i < 9 / ENV.substep; i++) { if (i % 16 === 0) { v.applyDriver(i > 1000 ? 0.6 : 0, 0, 0, 0, 0.016); if (i > 1000) { c++; for (const w of v.wheels) { spin += Math.abs(w.omega * 0.4 - w.vLong) / 4; mud = Math.max(mud, w.mud); } } } v.step(ENV.substep); }
    return { far: v.chassis.pz + 44, spin: spin / c, mud };
  };
  const none = await drive(null), slip = await drive({ depth: 0.1, thin: 1 }), stiff = await drive({ depth: 0.1, thin: 0 });
  check(none.mud === 0 && slip.mud > 0.1 && slip.spin > 1.7 * stiff.spin && stiff.spin > none.spin && stiff.far < none.far * 0.9 && slip.far < none.far * 0.95,
    `rut mud: in 8 s the truck gets ${none.far.toFixed(0)} m in dry ruts, ${slip.far.toFixed(0)} m in slippery mud with its wheels spinning at ${slip.spin.toFixed(1)} m/s, ${stiff.far.toFixed(0)} m in sticky mud at ${stiff.spin.toFixed(1)} m/s`);
}

// A timed run: waits at the start, counts while driving, ends at the finish or on the roof.
{
  const v = { chassis: { px: 0, pz: 0 }, speed: 0, roll: 0, pitch: 0, upsideDown: false }, run = new Run({ name: 'Test', x: 0, z: 0, goal: [0, 10, 2] });
  const waits = run.update(v, 1) === null && run.time === 0 && run.label === 'Test';
  v.chassis.pz = 5; v.speed = 2; v.roll = 0.2;
  const counts = run.update(v, 0.5) === null && run.time === 0.5 && run.label === 'Test · 0.5 s';
  v.chassis.pz = 8.5;
  const ends = run.update(v, 0.5) === 'cleared' && run.update(v, 0.5) === null && /cleared in 1\.0 s\. Most roll 11°/.test(run.summary('cleared'));
  const r2 = new Run({ name: 'Roll', x: 0, z: 0, goal: [0, 50, 2] }); v.upsideDown = true; r2.update(v, 1); r2.update(v, 1);
  check(waits && counts && ends && r2.update(v, 0.5) === 'failed' && /Press R to recover/.test(r2.summary('failed')), 'timed run: waits at the start, counts while driving, ends at the finish, fails on the roof');
}

// The labs folder: files written whole, the list rebuilt in order, a broken file left out with the reason.
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'low-range-labs-'));
try {
  await writeLab(tmp, { ...newLab('second', 'Second'), order: 2 });
  await writeLab(tmp, { ...newLab('first', 'First'), order: 1 });
  await writeLab(tmp, newLab('alpha', 'Alpha'));
  await fs.writeFile(path.join(tmp, 'labs', 'broken.js'), 'export default { "format": "low-range-lab", "version": 1, "id": "other" };\n');
  const { labs, skipped } = await rebuildIndex(tmp);
  const listed = (await import(`${path.join(tmp, 'labs', 'index.js')}?${Date.now()}`)).default;
  check(labs.map((l) => l.id).join() === 'first,second,alpha' && listed.length === 3 && skipped.length === 1 && skipped[0].file === 'labs/broken.js' && (await readLab(tmp, 'first')).name === 'First',
    `labs folder: listed ${labs.map((l) => l.id).join(', ')}; left out ${skipped[0]?.file}`);
  await fs.rm(path.join(tmp, 'labs', 'broken.js'));

  // The dev server: serves the project, saves labs, and refuses what it should.
  await fs.writeFile(path.join(tmp, 'index.html'), '<!doctype html><title>t</title>');
  await fs.writeFile(path.join(tmp, '.secret'), 'no');
  const server = createServer({ root: tmp });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port, at = `http://127.0.0.1:${port}`;
  const ask = (method, url, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers }, (res) => { let s = ''; res.on('data', (c) => { s += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(s); } catch { /* not JSON */ } resolve({ code: res.statusCode, text: s, json: j, type: res.headers['content-type'] }); }); });
    req.on('error', reject); if (body) req.write(body); req.end();
  });
  const put = (id, def, headers = {}) => ask('PUT', `/api/labs/${id}`, { headers: { 'Content-Type': 'application/json', Origin: at, ...headers }, body: JSON.stringify(def) });
  try {
    const page = await ask('GET', '/'), mod = await ask('GET', '/labs/first.js'), list = await ask('GET', '/api/labs');
    check(page.code === 200 && /html/.test(page.type) && mod.code === 200 && /javascript/.test(mod.type) && list.json.writable === true && list.json.labs.length === 3, 'server: serves the page and the lab modules, and lists the labs');
    const fresh = newLab('made-here', 'Made here', { size: 96, cell: 0.5 }), saved = await put('made-here', fresh);
    const onDisk = await readLab(tmp, 'made-here');
    check(saved.code === 200 && saved.json.ok && saved.json.labs.some((l) => l.id === 'made-here') && onDisk.size === 96, `server: a saved lab lands in ${saved.json.file} and in the list`);
    const foreign = await put('x1', newLab('x1', 'X'), { Origin: 'http://evil.example' }), otherPort = await put('x6', newLab('x6', 'X'), { Origin: `http://127.0.0.1:${port + 1}` }), nullOrigin = await put('x7', newLab('x7', 'X'), { Origin: 'null' }), wrongId = await put('x2', newLab('x3', 'X')), bad = await put('x4', { ...newLab('x4', 'X'), size: 70 });
    const noJson = await ask('PUT', '/api/labs/x5', { headers: { 'Content-Type': 'text/plain' }, body: '{}' }), upper = await ask('PUT', '/api/labs/..%2Fescape', { headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const wrote = (await fs.readdir(path.join(tmp, 'labs'))).filter((f) => /^x\d|escape/.test(f)).length + (await fs.readdir(tmp)).filter((f) => /escape/.test(f)).length;
    check(foreign.code === 403 && otherPort.code === 403 && nullOrigin.code === 403 && wrongId.code === 400 && bad.code === 400 && /Use a pad of/.test(bad.json.error) && noJson.code === 415 && upper.code === 404 && wrote === 0,
      `server: refuses another site, another local port, an Origin of "null", a wrong address, a bad lab ("${bad.json.error.slice(0, 40)}…") and writes nothing`);
    const dot = await ask('GET', '/.secret'), up = await ask('GET', '/..%2F..%2Fetc%2Fpasswd'), host = await ask('GET', '/', { headers: { Host: 'evil.example' } }), post = await ask('POST', '/index.html');
    check(dot.code === 404 && up.code === 404 && host.code === 403 && post.code === 405, 'server: no hidden files, nothing outside the project, no other host name, no other methods');
  } finally { await new Promise((r) => server.close(r)); }
} finally { await fs.rm(tmp, { recursive: true, force: true }); }

// Every lab in labs/ loads, and its starts stand on its pad.
const { labs, skipped } = await rebuildIndex(ROOT);
check(skipped.length === 0, skipped.length ? `labs/: ${skipped.map((s) => `${s.file}: ${s.why}`).join('; ')}` : `labs/: all ${labs.length} lab files are sound`);
for (const entry of labs) {
  const def = await readLab(ROOT, entry.id), { terrain: t } = await buildLab(def);
  const lim = t.half - EDGE, onPad = t.zones.every((z) => Math.abs(z.x) < lim && Math.abs(z.z) < lim && (!z.goal || (Math.abs(z.goal[0]) < lim && Math.abs(z.goal[1]) < lim)));
  const level = t.zones.every((z) => { t.sample(z.x, z.z); return Math.hypot(t.gx, t.gz) < 0.2 && t.h > t.waterY + 0.3; });
  check(onPad && level, `${def.name}: ${def.size} m pad, ${t.zones.length} start${t.zones.length === 1 ? '' : 's'} on level dry ground inside it`);
}
