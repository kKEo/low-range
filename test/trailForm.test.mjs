// Checks the rules behind the New trail form (src/trailForm.js): what it offers and in which words, the seed, that a map is made of the newest choices only,
// that the same choices give the same map, and that the lab it keeps is the ground it showed.
// Run: node test/trailForm.test.mjs
import { BIOMES, GROUNDS, PROFILES, OBSTACLES, TRAIL_SIZES, generateTrail } from '../src/trail.js';
import { CHOICES, newSeed, readSeed, factsOf, viewWords, profileLine, whyNot, Previews, create } from '../src/trailForm.js';
import { StartCard } from '../src/startCard.js';
import { onMap, traceRoad } from '../src/render/groundMap.js';
import { buildLab, labDef, labToText, labFromText } from '../src/lab.js';
import { groundHash } from '../src/together.js';
import { notKept } from '../src/editor/store.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const PLAIN = { size: 256, seed: 7, biome: 'pine-forest', ground: 'hardpack', profile: 'uphill' };

// What there is to pick is what the generator has, each with words of its own that name no internals.
{
  const offers = Object.fromEntries(CHOICES.map((c) => [c.key, c.items])), all = CHOICES.flatMap((c) => c.items), ids = (k) => offers[k].map((i) => i.value).join();
  const same = ids('size') === TRAIL_SIZES.join() && ids('biome') === BIOMES.map((r) => r.id).join() && ids('ground') === GROUNDS.map((r) => r.id).join() && ids('profile') === PROFILES.map((r) => r.id).join() && ids('obstacles') === OBSTACLES.map((r) => r.id).join() && CHOICES.find((c) => c.key === 'obstacles').first === 'many';
  const bare = all.filter((i) => !i.name || !/^[A-Z0-9].*\.$/.test(i.tip || '') || /undefined|biome|profile/i.test(`${i.name} ${i.tip}`)).map((i) => i.value);
  check(same && !bare.length && new Set(all.map((i) => i.tip)).size === all.length, bare.length ? `choices: these have no words for a player: ${bare.join(', ')}. Give each a sentence in SAY in src/trailForm.js` : `choices: the form offers the sizes, countries, grounds, climbs and levels of obstacles that src/trail.js has, many of these to begin with, each of the ${all.length} with a sentence on it`);
  const off = [];
  for (const size of TRAIL_SIZES) {
    const says = Number(/([\d.]+) km/.exec(offers.size.find((i) => i.value === size).name)?.[1]), got = []; for (const seed of [100000, 107919, 115838, 123757, 131676, 139595]) got.push((await generateTrail({ ...PLAIN, size, seed, profile: PROFILES[seed % 3].id })).length / 1000);
    const mean = got.reduce((s, x) => s + x) / got.length; if (!(Math.abs(mean - says) < 0.12 * says)) off.push(`${size} m says ${says} km and has ${mean.toFixed(2)}`);
  }
  check(!off.length, off.length ? `choices: the sizes promise another length of trail than they give: ${off.join('; ')}` : `choices: each size says about how long its trails are: ${offers.size.map((i) => i.name).join('; ')}`);
}

// The seed: a new one from the dice, and one that is typed.
{
  const rolls = Array.from({ length: 300 }, () => newSeed()), stuck = [0.5, 0.5, 0.25], again = newSeed(() => stuck.shift(), newSeed(() => 0.5));
  check(rolls.every((s) => readSeed(String(s)).seed === s) && new Set(rolls).size > 290 && newSeed(() => 0.5) !== again && !stuck.length, `seed: the dice give a number the form can read back, such as ${rolls[0]}, and never the one that is there already`);
  const good = [['0', 0], [' 48213 ', 48213], ['4294967295', 4294967295], ['007', 7]].every(([t, s]) => readSeed(t).seed === s), bad = ['', '  ', '-1', '1.5', '1e3', '0x10', 'seven', '4294967296', '99999999999999999999'].map(readSeed);
  check(good && bad.every((r) => r.seed === undefined && /0 to 4294967295/.test(r.why) && /roll the dice/i.test(r.why)), `seed: a whole number is taken as typed, and anything else is answered with what to do ("${bad[4].why}")`);
}

// What is said and drawn of a map.
const made = await generateTrail(PLAIN);
{
  const as = (way, forks = 4) => factsOf({ length: 2640, climb: 149.6, forks, terrain: { lab: { trail: { profile: PROFILES.find((p) => p.way === way).id } } } }), said = [as(1), as(-1), as(0), as(1, 1)];
  check(said.join('|') === '2.6 km, climbs 150 m, 4 forks|2.6 km, drops 150 m, 4 forks|2.6 km, climbs 150 m in all, 4 forks|2.6 km, climbs 150 m, 1 fork', `facts: ${said.join('; ')}`);
  const loaded = await generateTrail({ ...PLAIN, obstacles: 'many' }), facts = factsOf(loaded); check(loaded.obstacles > 10 && facts === `${factsOf(made)}, ${loaded.obstacles} obstacles` && viewWords(loaded).includes(facts), `facts: with obstacles on it the same trail is "${facts}"`);
  const words = viewWords(made), z = made.terrain.zones[0], where = `${z.z > 0 ? 'top' : 'bottom'}`;
  check(words.includes(factsOf(made)) && /starts at the (top|bottom|left|right)/.test(words) && /ends at the/.test(words) && (Math.abs(z.z) < Math.abs(z.x) || words.includes(`starts at the ${where}`)), `facts: whoever does not see the map is told "${words}"`);
  const { points, low, high } = profileLine(made.heights, 200, 50, 5), flat = profileLine([[0, 5], [500, 6], [1000, 5]], 200, 50, 5).points.map((p) => p[1]);
  check(points[0][0] === 5 && points.at(-1)[0] === 195 && points[0][1] === 45 && Math.min(...points.map((p) => p[1])) === 5 && high - low > 20 && points.every(([x, y]) => x >= 5 && x <= 195 && y >= 5 && y <= 45) && Math.max(...flat) - Math.min(...flat) < 4,
    `profile: the line goes from edge to edge of its strip and from ${low.toFixed(0)} m at its foot to ${high.toFixed(0)} m at its top, and a trail that is nearly level looks so`);
}

// The preview. The maker here is slow and written down, so that the order of things can be read.
{
  const log = [], shown = [], slow = async (choice, progress) => { log.push(`begin ${choice.seed}`); for (let i = 0; i < 6; i++) { progress(i / 6); await sleep(10); } log.push(`end ${choice.seed}`); if (choice.seed === 13) throw new Error('No trail came of the seed 13. Try another seed.'); return { seed: choice.seed }; };
  const p = new Previews({ make: slow, show: (now) => shown.push(`${now.state} ${now.choice?.seed}`), wait: 30 });
  for (const seed of [1, 2, 3]) p.ask({ seed });
  const got = await p.settled();
  check(log.join() === 'begin 3,end 3' && got.state === 'ready' && got.made.seed === 3 && shown.at(-1) === 'ready 3', `preview: three choices in a row are one map, that of the last (${log.join(', ')})`);
  log.length = shown.length = 0; p.ask({ seed: 4 }, 0); const early = p.settled(); await sleep(25); p.ask({ seed: 5 }, 0); const newest = await early; await sleep(80);
  check(log.join() === 'begin 4,begin 5,end 5' && newest.made.seed === 5 && !shown.includes('ready 4') && p.now.made.seed === 5, `preview: a newer choice ends the making of an older one, and whoever waits gets the newest (${log.join(', ')})`);
  // A maker that never asks whether it is still wanted, and whose older answer comes last.
  const late = [], q = new Previews({ make: async (c) => { await sleep(c.seed === 1 ? 60 : 5); return { seed: c.seed }; }, show: (now) => { if (now.state === 'ready') late.push(now.made.seed); }, wait: 0 });
  q.ask({ seed: 1 }); await sleep(10); q.ask({ seed: 2 }); await sleep(90);
  check(late.join() === '2' && q.now.made.seed === 2, `preview: an old result that comes in after a newer one is thrown away (shown: ${late.join(', ')})`);
  p.ask({ seed: 13, size: 256 }, 0); const none = await p.settled();
  check(none.state === 'failed' && /seed 13/.test(none.text) && /roll the dice/i.test(none.text) && !/undefined/.test(none.text), `preview: when no trail comes of a seed the form says "${none.text}"`);
  const room = whyNot(new RangeError('Array buffer allocation failed'), { seed: 1, size: 512 });
  check(/smaller size/.test(room) && !/buffer/.test(room), `preview: when a map cannot be made for another reason it says "${room}"`);
  log.length = 0; p.ask({ seed: 6 }, 0); await sleep(15); p.refuse({ seed: 'x' }, 'Type a number.'); const refused = await p.settled(); await sleep(70);
  check(refused.state === 'failed' && refused.text === 'Type a number.' && log.join() === 'begin 6' && p.now.state === 'failed', 'preview: a seed that cannot be read ends what is being made, and no map of older choices comes back');
  log.length = 0; p.ask({ seed: 8 }, 0); const left = p.settled(); await sleep(15); p.stop(); check(await left === null && p.now === null && (await sleep(70), log.join()) === 'begin 8', 'preview: when the form is left, nothing goes on being made');
}

// The same choices give the same map, the dice change the seed alone, and a seed typed back brings its map back. And the lab that is kept is the ground that was shown.
{
  const seen = [], p = new Previews({ make: generateTrail, show: () => {}, wait: 0 }), look = async (choice) => { p.ask(choice); const { made: m } = await p.settled(); seen.push(groundHash(m.terrain)); return m; };
  const start = { ...PLAIN, biome: 'marsh-meadow', ground: 'muddy', profile: 'mix', obstacles: 'rough' };
  await look(start); await look({ ...start, seed: 8 }); await look({ ...start, seed: readSeed(' 7').seed }); await look({ ...start, ground: 'hardpack' });
  check(seen[0] === seen[2] && seen[0] !== seen[1] && seen[0] !== seen[3], `same choices, same map: ${seen[0]} for the seed 7 twice, ${seen[1]} for 8, and ${seen[3]} on another ground`);
  for (const size of [256, 512]) {
    const choice = { ...start, size }, shown = await look(choice), hash = groundHash(shown.terrain), kept = [], order = [];
    const def = await create(p, 'Bog ride', { free: async (id) => `${id}-2`, keep: async (d) => { kept.push(d); }, say: (t) => order.push(t) }), back = (await buildLab(labFromText(labToText(kept[0])))).terrain;
    check(kept.length === 1 && def === kept[0] && groundHash(back) === hash && def.id === 'bog-ride-2' && def.name === 'Bog ride' && back.zones[0].goal && JSON.stringify(def.trail) === JSON.stringify({ v: 1, seed: 7, biome: 'marsh-meadow', ground: 'muddy', profile: 'mix', obstacles: 'rough' }) && order.slice(-2).join() === 'Packing the map,Saving the lab',
      `create: the ${size} m lab that is kept, "${def.name}", has the ground the preview showed (${groundHash(back)}, shown ${hash}), its start and finish, and the recipe`);
  }
}

// Create, when something is in the way.
{
  const kept = [], keep = async (d) => { kept.push(d); }, free = async (id) => id, p = new Previews({ make: generateTrail, show: () => {}, wait: 20 });
  p.ask({ ...PLAIN, seed: 1 }, 0); p.ask({ ...PLAIN, seed: 2 }); const quick = await create(p, 'Quick', { free, keep });
  check(quick.trail.seed === 2 && kept.length === 1, 'create: pressed while a map is being made, it waits for that map and keeps no older one');
  let here = true; kept.length = 0; const gone = await create(p, 'Gone', { free: async (id) => { here = false; return id; }, keep, still: () => here });
  p.ask({ ...PLAIN, seed: 3 }); const waiting = create(p, 'Gone', { free, keep }); p.stop();
  check(gone === null && await waiting === null && !kept.length, 'create: when the form is left before the lab is written, no lab is kept');
  const said = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } }, broken = new Previews({ make: async () => { throw new Error('No trail came of the seed 5.'); }, show: () => {}, wait: 0 }); broken.ask({ ...PLAIN, seed: 5 });
  const none = await said(() => create(broken, 'None', { free, keep }));
  p.ask({ ...PLAIN, seed: 48213 }, 0); const full = await said(() => create(p, 'Full', { free, keep: async () => { throw new Error(notKept(Object.assign(new Error('x'), { name: 'QuotaExceededError' }))); } }));
  check(/roll the dice/i.test(none) && !kept.length && /48213/.test(full) && /room/.test(full) && p.now.state === 'ready' && groundHash(p.now.made.terrain) !== '', `create: without a map it says "${none}", and when the browser will not keep the lab the map stays and it says "${full}"`);
  const shut = notKept(new Error('The browser refused to open its storage.'));
  check(/private window/.test(shut) && /try again/.test(shut) && !/make dev|undefined/.test(shut + notKept(undefined)), `create: a browser that stores nothing for the page: "${shut}"`);
}

// What a lab made here is kept as in a browser without the dev server, and what Reset in the editor makes of it. The browser's storage and the editor's page are stand-ins.
{
  const kept = new Map(), ask = (result) => ({ result });
  globalThis.window = {}; window.self = window.top = window; globalThis.IDBKeyRange = { bound: (a, b) => [a, b] };
  globalThis.indexedDB = { open() {
    const req = {}, s = { get: (k) => ask(kept.get(k)), put: (v, k) => { kept.set(k, structuredClone(v)); return ask(k); }, delete: (k) => { kept.delete(k); return ask(); }, getAll: ([a, b]) => ask([...kept].filter(([k]) => k >= a && k <= b).map(([, v]) => v)) };
    req.result = { transaction() { const tx = { objectStore: () => s }; setTimeout(() => tx.oncomplete()); return tx; }, close() {} }; setTimeout(() => req.onsuccess()); return req;
  } };
  const { keepLab, listLabs } = await import('../src/editor/labs.js'), { saveDraft, clearDraft, loadFirst } = await import('../src/editor/store.js'), { Editor } = await import('../src/editor/editor.js'), { History } = await import('../src/editor/history.js'), E = await import('../src/terrainEdit.js');
  const p = new Previews({ make: generateTrail, show: () => {}, wait: 0 }); p.ask(PLAIN); const def = await create(p, 'Ridge run', { free: async (id) => id, keep: keepLab }), row = (await listLabs()).labs.find((l) => l.id === 'ridge-run');
  check(row && row.trail === true && row.draft && !row.inProject, `kept: in a browser alone, the new trail is in the list of labs as a trail map (${row ? `trail: ${row.trail}` : 'it is not there'})`);
  // Dug up, saved as the editor saves by itself, and opened again: Reset brings the trail back.
  const { terrain, base } = await buildLab(def), hash = groundHash(terrain); for (let k = 0; k < 20000; k++) terrain.heights[k] += 1;
  await saveDraft(await labDef(terrain, base));
  const again = await buildLab(kept.get('lab:ridge-run')), said = [], editor = Object.assign(Object.create(Editor.prototype), { terrain: again.terrain, base: again.base, lab: again.terrain.lab, saved: null, history: new History(again.terrain), hud: { toast: (t) => said.push(t) }, _endStroke() {}, _finish(e) { E.settle(this.terrain, e.rect); } }), dug = groundHash(again.terrain);
  await editor._reset();
  check(dug !== hash && groundHash(again.terrain) === hash && /when this lab was made/.test(said[0]), `kept: Reset in the editor goes back to the trail as it was made, also after a reload, and not to a bare pad ("${said[0]}")`);
  // The browser does not answer when Reset asks for the first ground.
  const answers = indexedDB.open, before = groundHash(again.terrain); again.terrain.heights[0] += 1; const worked = groundHash(again.terrain); said.length = 0;
  indexedDB.open = () => { throw new Error('refused'); }; await editor._reset(); indexedDB.open = answers;
  check(worked !== before && groundHash(again.terrain) === worked && said.length === 1 && /nothing was changed.*press Reset again/.test(said[0]), `kept: when the browser does not hand out the first ground, Reset leaves the ground as it is and says what to do ("${said[0]}")`);
  const had = !!(await loadFirst('ridge-run')); await clearDraft('ridge-run');
  check(had && !kept.size, `kept: once a lab is saved in the project, nothing of its draft stays in the browser${kept.size ? `, but these do: ${[...kept.keys()].join(', ')}. See clearDraft in src/editor/store.js` : ''}`);
  // Save lab with "make dev" says where the lab is from then on, and of a pad that players do not find it there.
  const { askServer } = await import('../src/editor/labs.js'), real = globalThis.fetch; globalThis.fetch = async () => Response.json({ writable: true, labs: [], ok: true }); said.length = 0;
  try { await askServer(true); editor._saved = () => {}; await editor._saveLab(); const { trail, ...pad } = editor.lab; editor.terrain.lab = pad; await editor._saveLab(); } finally { globalThis.fetch = real; await askServer(true); }
  check(said.length === 2 && said.every((t) => /under Track/.test(t)) && !/players/.test(said[0]) && /among the test labs, which players do not see/.test(said[1]), `kept: Save lab says of a trail map that it is under Track, and of any other lab that players do not see it there ("${said[1]}")`);
}

// The map from above: +X is to the left and +Z is up. A road is traced through its points in their order.
{
  const [X, Y] = onMap({ size: 256, half: 128 }, 512), drawn = [], g = { beginPath: () => drawn.push('begin'), moveTo: (x, y) => drawn.push(`to ${x} ${y}`), lineTo: (x, y) => drawn.push(`line ${x} ${y}`), stroke: () => drawn.push('stroke') };
  traceRoad(g, [[128, -128], [0, 0], [-128, 64]], [X, Y]);
  check(drawn.join() === 'begin,to 0 512,line 256 256,line 512 128,stroke', `map: a place far to +X is at the left edge and one far to +Z at the top, on the ground and on the roads alike (${drawn.join(', ')})`);
}

// The form as a driver uses it, with the real start card behind it. Of the page there are stand-ins, which take every value and hear every listener; a canvas draws nothing.
{
  const page = new Map(), picture = new Proxy({}, { get: (_, k) => (k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => {}), set: () => true });
  const element = (id = '') => {
    const heard = {}, e = { id, value: '', textContent: '', hidden: false, disabled: false, checked: false, width: 384, height: 112, clientWidth: 100, clientHeight: 30, dataset: {}, children: [], attributes: {}, classList: { toggle() {}, add() {}, remove() {} },
      setAttribute(k, v) { e.attributes[k] = v; }, addEventListener(type, fn) { (heard[type] ||= []).push(fn); }, fire(type) { for (const fn of heard[type] || []) fn({ preventDefault() {}, target: e }); },
      append(...kids) { e.children.push(...kids); }, replaceChildren(...kids) { e.children = kids; }, all: () => e.children.flatMap((c) => [c, ...(c.all ? c.all() : [])]), querySelector: () => e.all().find((c) => c.checked), getContext: () => picture, focus() { document.activeElement = e; } };
    return e;
  };
  globalThis.document = { getElementById: (id) => { if (!page.has(id)) page.set(id, element(id)); return page.get(id); }, createElement: () => element(), body: element() }; window.matchMedia = () => ({ matches: false });
  const $ = document.getElementById, card = Object.assign(Object.create(StartCard.prototype), { sheet: 'track', sub: '', leaving: false, said: null, here: {}, box: element(), refresh() {}, _parts() {}, place() {}, _first: () => null });
  let writing = null, writes = 0, opened = ''; const kept = [], { TrailForm } = await import('../src/trailForm.js');
  const form = new TrailForm(card, { free: async (id) => id, keep: (def) => new Promise((ok, no) => { writes++; writing = { ok: () => { kept.push(def.id); ok(); }, no }; }), open: async (id) => { opened = id; } }), until = async (is) => { for (let i = 0; i < 400 && !is(); i++) await sleep(10); return is(); };
  const ready = () => until(() => form.previews.now?.state === 'ready'), note = () => (card.said ? card.said.text : ''), press = () => $('trail-form').fire('submit'), change = (id, value) => { $(id).value = value; $(id).fire('input'); $('trail-form').fire('input'); };   // a real event goes up to the form by itself
  $('trail-new').fire('click'); $('trail-seed').value = '7'; $('trail-seed').fire('input'); await ready();

  // What went wrong is said until it is put right, and what stands where the facts would be is not said twice.
  press(); const unnamed = note(); change('trail-name', 'Ridge run'); const named = note();
  change('trail-seed', 'x'); press(); await until(() => !form.busy); const twice = note(), facts = $('trail-facts').textContent;
  card.note('Something went wrong.', true); $('trail-dice').fire('click'); const rolled = note(); await ready();
  check(/name first/.test(unnamed) && !named && !rolled && !twice && /whole number/.test(facts), `form: a message goes once the driver changes what it was about, and a seed that cannot be is spoken of in one place${named ? `. Still there after a name was typed: "${named}"` : ''}${rolled ? `. Still there after the dice: "${rolled}"` : ''}${twice ? `. Said a second time: "${twice}"` : ''}`);
  const picks = CHOICES.map((c) => $(`trail-${c.key}`).querySelector('input:checked').value).join(), seed = $('trail-seed').value; $('trail-dice').fire('click');
  check($('trail-seed').value !== seed && CHOICES.map((c) => $(`trail-${c.key}`).querySelector('input:checked').value).join() === picks && $('trail-name').value === 'Ridge run', 'form: the dice change the seed and nothing else'); await ready();

  // Left before the lab is written: nothing is kept, whichever way the form is left.
  const ways = { Cancel: () => $('trail-cancel').fire('click'), Escape: () => card.escape(), 'closing the sheet': () => card.close() }, through = [];
  for (const [way, leave] of Object.entries(ways)) { card.sheet = 'track'; $('trail-new').fire('click'); await ready(); press(); await until(() => $('trail-create').textContent === 'Packing the map'); leave(); await until(() => !form.busy || writing); if (writing || card.sub) { through.push(way); break; } }
  check(!through.length, through.length ? `form: after ${through.join()} while the map is packed the lab is written all the same. See _leave in src/startCard.js and still in src/trailForm.js` : 'form: Cancel, Escape and closing the sheet while the map is packed keep no lab');

  // While the lab is written there is no way back, so none is offered. When the writing fails, the form is as before.
  writing = null; card.sheet = 'track'; $('trail-new').fire('click'); await ready(); press(); await until(() => writing); writing?.no(new Error('No room.')); await until(() => !form.busy);
  check(!$('trail-cancel').disabled && !$('sheet-close').disabled && !card.leaving && /No room/.test(note()), 'form: when the lab could not be written, the form says so, and it can be used and left again');
  writing = null; writes = 0; press(); press(); await until(() => writing);
  const open = ['trail-cancel', 'sheet-close'].filter((id) => !$(id).disabled), told = $('trail-create').textContent; for (const leave of Object.values(ways)) leave(); card.open('setup');
  const stays = card.sub === 'newtrail' && card.sheet === 'track'; writing?.ok(); await until(() => opened); await sleep(300);
  check(stays && !open.length && told === 'Saving the lab' && writes === 1 && opened === kept[0], stays && !open.length && writes === 1 ? `form: while the lab is written nothing leaves the form, so no lab is kept and opened that was cancelled (the button says "${told}", and two presses write one lab)` : writes !== 1 ? `form: two presses of Create write ${writes} labs. See busy in src/trailForm.js` : `form: while the lab is written ${open.length ? `${open.join(' and ')} can be pressed` : 'the form can be left'}, and the cancelled lab is kept (${kept.join()}) and opened (${opened}). See seal in src/trailForm.js and leave in src/startCard.js`);
  // The simulator stops while the lab is written: the card shows what to do, and no sheet lies over it.
  card.el = element(); card.fail('It stopped. Reload the page.');
  check(card.sheet === '' && !card.leaving && note() === 'It stopped. Reload the page.', `form: when the simulator stops while a lab is written, the form ${card.sheet ? 'stays over what the card says. See fail in src/startCard.js' : 'goes and the card says what to do'}`);
}
