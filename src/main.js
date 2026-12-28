// Low Range: the page. It loads the ground, puts a world on it (world.js), and wires the keys, the camera,
// the dash, the sound and the editor to the one truck this page drives.

import * as THREE from '../vendor/three.module.js';
import { Terrain, pause } from './terrain.js';
import { World } from './world.js';
import { REFUSED } from './commands.js';
import { Input } from './input.js';
import { Touch } from './touch.js';
import { canFill, isFull, installed, setFull, onFull } from './fullscreen.js';
import { SURFACES } from './surfaces.js';
import { TRANSFER } from './physics/drivetrain.js';
import { TerrainView } from './render/terrainMesh.js';
import { buildAtmosphere, buildTrees, buildMarkers } from './render/world.js';
import { vehicleView } from './render/views.js';
import { Others } from './render/others.js';
import { Together } from './net.js';
import { groundHash, roomOf } from './together.js';
import { CameraRig } from './render/cameraRig.js';
import { Effects } from './render/effects.js';
import { Hud } from './hud.js';
import { Sound } from './audio.js';
import { snapshotBase, applyEdits, isEmpty, isStale } from './terrainEdit.js';
import { loadEdits } from './editor/store.js';
import { Editor } from './editor/editor.js';
import { buildLab, checkLab, labDef, newLab, slug, SIZES, CELLS, NEW_LAB } from './lab.js';
import { listLabs, loadLab, keepLab, openLab, freeId, hosted, askServer } from './editor/labs.js';
import { listVehicles, loadVehicle } from './garage.js';
import { kitText, parseKit, OPTIONS } from './upgrades.js';
import { Workshop } from './workshop.js';
import { NATURE } from './flora.js';
import { Nature } from './nature.js';
import { GRAPHICS, FULL, LIGHT, AUTO, SLOW, LATE, Pace, levelFor, pickedGraphics, keepGraphics } from './graphics.js';
import { stockVehicle } from './vehicles.js';
import { Mods } from './modHost.js';
import { modsText } from './mods.js';
import { Predictor } from './predict.js';
import { GameLine } from './gameLine.js';
import { pageKey } from './online.js';
import { OnlineCard, askOnline, loadOnline, tell } from './onlineCard.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const canvas = $('view'), card = $('card'), go = $('go'), edit = $('edit'), bar = $('bar'), status = $('status');

// What the page tells the game server's record of activity (report.js). It is loaded only when a server that keeps one
// handed this page out; otherwise `report` stays null. What goes wrong before that is known waits in `faults`.
let report = null;
const faults = [];
const fault = (err, file, line) => { if (report) report.error(err, file, line); else if (faults.length < 5) faults.push([err, file, line]); };
/** online: from askOnline(). about: what a report asks the page for, see report.js. Whatever goes wrong here, the game goes on without. */
async function startReport(online, about = {}) {
  if (!online?.activity) return;
  try {
    const { Report, EVERY } = await import('./report.js');
    report = new Report({ post: tell, ...about });
    for (const f of faults) report.error(...f);
    setInterval(() => report.send(), EVERY);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') report.send(true); });
    window.addEventListener('pagehide', (e) => report.send(true, !e.persisted));   // persisted: the browser keeps the page, and may bring it back
  } catch (e) { console.warn('Nothing is told to the record of activity:', e); }
}

function fail(what, err, file, line) {
  console.error(err); fault(err, file, line);
  status.textContent = `${what} Reload the page. If it happens again, use a current Chrome, Edge, Firefox or Safari with hardware acceleration switched on.`;
  $('detail').textContent = String(err && err.message ? err.message : err);
  card.classList.remove('hidden'); card.classList.add('error');
}

const mods = new Mods();   // the game mods that are on; without any, nothing of them is loaded
mods.failed = fault;

async function boot() {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
  catch (e) { fail('This browser could not start 3D graphics (WebGL).', e); startReport(await askOnline()); return; }
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 1, 0.15, 6000);
  const resize = () => { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  window.addEventListener('resize', resize); resize();

  // The address says what to load: #lab=<id> a lab track, nothing the open world; car=<id> a vehicle from vehicles/,
  // nothing the stock truck; kit=<text> the upgrades fitted to it (see upgrades.js); mods=<ids> the game mods that
  // are on (see mods.js); "edit" opens the editor. On the game server also game=<code> an online game, and
  // track=<id> a track a player shares.
  const route = new URLSearchParams(location.hash.slice(1));
  let terrain = null, base = null, terrainNote = '', labSaved = null, labDraft = false, labError = '';
  const online = await askOnline();
  // This copy of the server is about to be replaced (see deploy/): begin on the new one. Games end where they are.
  if (online && online.draining && !route.get('game') && /^\/[a-z]\/$/.test(location.pathname)) { location.replace(`../${location.hash}`); return; }
  let driver = 'Driver', line = null;   // the driver's name, and the line to the server in an online game
  const reporting = startReport(online, {
    drive: () => ({ vehicle, zones: terrain.zones, track: trackNow(), car: car.cfg.id, kit }),
    facts: () => ({ name: driver, delay: line && line.joined ? line.delay * 1000 : null }),
  });
  let game = null, shared = null;   // the online game this page is in, and the shared track it is on
  if (route.get('game') || route.get('track')) {
    status.textContent = 'Fetching the track';
    try {
      if (!online) throw new Error('Online games and shared tracks are on the game server only, and this page is served by something else.');
      const got = await loadOnline(route);
      if (got.def) ({ terrain, base } = await buildLab(checkLab(got.def)));
      ({ game, track: shared } = got);
      bar.style.width = '85%';
    } catch (e) { console.warn('Not loaded from the game server:', e); terrain = null; labError = `${e instanceof Error ? e.message : 'The game could not be loaded.'} You are driving alone.`; }
  } else if (route.get('lab')) {
    status.textContent = 'Setting out the lab';
    try {
      const got = await loadLab(route.get('lab'));
      ({ terrain, base } = await buildLab(got.def));
      labSaved = got.saved; labDraft = got.draft;
      if (labDraft) terrainNote = labSaved ? `${got.def.name} has changes that are kept in this browser only. To put them into the project, open the editor (L) and press Save lab.` : `${got.def.name} is kept in this browser only. To put it into the project, open the editor (L) and press Save lab.`;
      bar.style.width = '85%';
    } catch (e) {
      console.warn('Lab not loaded:', e);
      terrain = null; labError = `${e instanceof Error ? e.message : 'The lab could not be loaded.'} The open world is loaded instead.`;
    }
  }
  const lab = terrain ? terrain.lab : null;

  if (!terrain) {
    status.textContent = 'Shaping the terrain';
    terrain = new Terrain();
    await terrain.generate((f) => { bar.style.width = `${Math.round(f * 85)}%`; });

    // Lay the terrain edited earlier in this browser over the generated one.
    base = snapshotBase(terrain);
    if (!game) try {   // an online game is on the ground as the server has it
      const edits = await loadEdits();
      if (edits && !isEmpty(edits)) {
        applyEdits(terrain, edits);
        terrainNote = isStale(edits, base)
          ? 'Your edited terrain was made on an older version of the generated world. It is loaded, but some changes may not sit as they did: check them in the editor (L).'
          : 'Your edited terrain is loaded. Press L to change it.';
      }
    } catch (e) {
      console.warn('Saved terrain not loaded:', e);
      if (e instanceof Error && /terrain file/i.test(e.message)) terrainNote = 'The terrain saved in this browser could not be read, so the generated one is shown. If you exported it, open the editor (L) and use Import.';
    }
  }

  let car = stockVehicle(), carError = '';
  if (route.get('car')) {
    try { car = await loadVehicle(route.get('car')); } catch (e) { console.warn('Vehicle not loaded:', e); carError = `${e instanceof Error ? e.message : 'The vehicle could not be loaded.'} The stock truck is loaded instead.`; }
  }
  if (route.get('kit') && !carError) {
    try { car = await loadVehicle(car.cfg.id, route.get('kit')); } catch (e) { console.warn('Upgrades not fitted:', e); carError = `${e instanceof Error ? e.message : 'The upgrades could not be fitted.'} The vehicle is loaded without upgrades.`; }
  }
  const kit = kitText(car.pick);
  await mods.load(game ? modsText(game.mods) : route.get('mods'), game ? online.mods.filter((m) => game.mods.includes(m.id)) : null);

  let saved = game ? null : window.claude?.hot?.data;
  if (saved && ((saved.lab || null) !== (lab ? lab.id : null) || (saved.car || 'stock') !== car.cfg.id || (saved.kit || '') !== kit)) saved = null;   // a position kept from another track, another truck or other upgrades means nothing here
  // The world holds the ground, the vehicles and the rules. This page drives one truck in it: the camera, the
  // dash and the sound follow that one, and every key becomes a command to it.
  const world = new World(terrain), start = terrain.zones[0];
  const vehicle = world.add(car.cfg), me = vehicle.id;
  // In an online game the server drives the truck as well, and has the last word (see predict.js).
  const predictor = game ? new Predictor(world, (m) => line && line.say(m)) : null;
  // Whoever drives alone is seen by nobody but this page, so it tells the server's record of the drive. In a game the server sees
  // all of it itself, until the game or the line to it is gone for good. From then on the page drives alone, and that is a drive of its own.
  let alone = !game;
  const send = (cmd) => {
    const c = { car: me, ...cmd }, result = predictor ? predictor.send(c) : world.send(c);
    if (report && alone) report.command(cmd, result);
    return result;
  };
  /** The track as the record names it. A lab that was changed in this browser is not the one of that name, and has none there. */
  const trackNow = () => (game ? game.track : shared ? { kind: 'shared', id: shared.id, version: shared.version, name: shared.name }
    : lab ? (editor.own ? { kind: 'own', name: lab.name } : { kind: 'lab', id: lab.id, name: lab.name }) : { kind: 'world', version: editor.own ? 1 : 0 });
  mods.join(world);
  if (saved) {
    const there = { type: 'place', x: saved.x ?? start.x, z: saved.z ?? start.z, heading: saved.heading ?? start.heading };
    send(there);
    // Carry on exactly where the truck was: its whole state. When that no longer fits (the truck was rebuilt, or
    // the ground under it moved), it stays where reset put it, with its switches as they were.
    let whole = false;
    try {
      if (Array.isArray(saved.state) && saved.state.length === vehicle.stateSize && saved.state.every(Number.isFinite)) {
        vehicle.setState(saved.state);
        whole = vehicle.chassis.py > terrain.heightAt(vehicle.chassis.px, vehicle.chassis.pz);
      }
    } catch (e) { console.warn('The saved truck was not restored:', e); }
    if (!whole) {
      send(there);
      send({ type: 'transfer', value: TRANSFER[saved.transfer ?? 1] }); send({ type: 'lock', axle: 'front', value: !!saved.lockF }); send({ type: 'lock', axle: 'rear', value: !!saved.lockR }); send({ type: 'air', value: !!saved.aired });
    }
  }
  window.claude?.hot?.snapshot?.(() => ({ x: vehicle.chassis.px, z: vehicle.chassis.pz, heading: vehicle.heading, transfer: vehicle.drive.transfer, lockF: vehicle.drive.lockF, lockR: vehicle.drive.lockR, aired: vehicle.aired, lab: lab ? lab.id : null, car: car.cfg.id, kit, state: Array.from(vehicle.getState()) }));

  status.textContent = 'Building the scene';
  const atmosphere = buildAtmosphere(scene, renderer);
  const ground = new TerrainView(terrain, scene, renderer);
  const trees = buildTrees(scene, terrain), markers = buildMarkers(scene, terrain);
  // A vehicle that names a model is drawn from it; if the model will not load, from the built-in shapes, with a word why.
  const { view: truck, error: modelError } = await vehicleView(scene, vehicle);
  const effects = new Effects(scene, terrain);
  let graphicsPick = pickedGraphics(), tooSlow = false;   // tooSlow: automatic graphics went down to light on this visit
  const phone = window.matchMedia('(pointer: coarse)').matches;
  let graphics = levelFor(graphicsPick, phone);
  /** Draw at the level `graphics`. Nature has its own say in it (see setGraphics). */
  const applyGraphics = () => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, graphics.ratio)); atmosphere.shadowSize(graphics.shadows);
    ground.detail = graphics.ground; effects.share = graphics.dust; trees.setLight(graphics.light); truck.plain(graphics.light); truck.belly(true);
    document.body.classList.toggle('light', graphics.light);
  };
  applyGraphics();
  // The undergrowth and the animals. They follow the ground and the trees when those are edited.
  const nature = new Nature(scene, terrain, trees, effects.fx, graphics.light), gaze = new THREE.Vector3();
  ground.onChange = (rc) => nature.reground(rc);
  const woods = { refresh() { trees.refresh(); nature.replant(); } };
  const hud = new Hud(), sound = new Sound();
  const focus = new THREE.Vector3(vehicle.chassis.px, vehicle.chassis.py, vehicle.chassis.pz);
  for (let i = 0; i < 40; i++) {   // build the ground in view before the first frame
    if (ground.update(focus, 40) === 0) break;
    bar.style.width = `${85 + i}%`; await pause();
  }
  bar.style.width = '100%'; status.textContent = `${lab ? `Ready: ${lab.name}` : terrainNote ? 'Ready, edited terrain' : 'Ready'}${car.def ? ` · ${car.cfg.name}` : ''}`; go.disabled = false; edit.disabled = false; go.focus();
  const loaded = performance.now(); reporting.then(() => { if (report) report.ready(loaded, graphics.id); });
  if (lab) {
    const n = terrain.zones.length;
    $('lede').textContent = `Lab track: ${lab.name}. ${lab.tip}`.trim();
    edit.textContent = 'Edit lab'; $('key-edit').textContent = 'edit lab'; $('key-jump').textContent = 'starts';
    $('help-next').textContent = n > 1 ? 'Go to the next start. A run from a start to its green poles is timed.' : 'Back to the start';
    $('help-jump').textContent = n > 1 ? `Jump to one of the ${n} starts. A run from a start to its green poles is timed.` : 'Back to the start';
  }

  // --- driving ------------------------------------------------------------------------------
  const input = new Input();
  let driving = false, paused = false, started = false;
  const rig = new CameraRig(camera, canvas, terrain, vehicle.heading, () => editor.active);
  rig.eye = truck.eye;
  const hasDials = truck.dials();
  /** Put the truck at start i of the ground. On a lab the world times the run from there. */
  let at = 0;   // the start the truck was last put at
  const jump = (i) => { const z = terrain.zones[i]; if (!z) return; at = i; if (send({ type: 'start', value: i }) !== null) { if (world.said) hud.toast(world.said, 4); return; } rig.behind(vehicle.heading); if (world.said) { hud.toast(world.said, 4); return; } hud.toast(`${z.name}. ${z.tip}`.trim(), 6); };
  const begin = () => { try { sound.start(); } catch (e) { console.warn('No sound:', e); } card.classList.add('hidden'); driving = true; paused = false; canvas.focus(); if (!started) { started = true; rig.yaw = 0; hud.toast(terrainNote || (lab ? `${terrain.zones[0].name}. ${terrain.zones[0].tip}`.trim() : start.tip), terrainNote ? 9 : 5); } };
  go.addEventListener('click', begin);

  // --- terrain editor ----------------------------------------------------------------------
  const editor = new Editor({
    terrain, base, ground, trees: woods, markers, atmosphere, scene, camera, canvas, hud,
    saved: labSaved, draft: labDraft,
    onLabs: () => fillLabs(),
    // A lab file was imported: keep it under a name of its own, then open it.
    async onOpenLab(def) {
      try {
        const { labs } = await listLabs(), id = freeId(def.id, labs);
        if (id !== def.id) { def = { ...def, id, name: `${def.name} (imported)`.slice(0, 60) }; delete def.order; }
        await keepLab(def);
        openLab(def.id, true);
      } catch (e) { console.warn(e); hud.toast(e instanceof Error ? e.message : 'The lab could not be imported. Export it again and retry.', 9); }
    },
    truckAt: () => [vehicle.chassis.px, vehicle.chassis.pz],
    // Leave the editor and drive: at the spot the editor looks at, or (x null) where the truck already was.
    onDrive(x, z, heading) {
      editor.exit(); if (report) report.ground();
      const c = vehicle.chassis, lim = terrain.half - 14;
      send(x === null ? { type: 'place' } : { type: 'place', x: clamp(x, -lim, lim), z: clamp(z, -lim, lim), heading });   // this also ends a timed run
      rig.behind(vehicle.heading); started = true;
      sound.quiet(false); begin();
      rejoin();   // the ground may have changed under the editor's hands
      hud.zone(terrain.placeName(c.px, c.pz));
      hud.toast(x === null ? 'Back in the truck.' : touching ? 'Dropped in.' : 'Dropped in. Press L to go back to the editor.', 2.5);
      mods.ground();   // the ground and its starts may be other ones now, and the mods work with both. Last, so that what a mod that stops over it has to say stays on the dash
    },
  });
  const noEditor = new Map();   // mod id -> why the editor is closed just now
  if (game) noEditor.set('online game', 'The ground cannot be changed in an online game. Leave the game first.');
  else if (shared) noEditor.set('shared track', 'This is a player\'s shared track. To change ground, open the world or a lab of your own.');
  const openEditor = () => {
    if (noEditor.size) { hud.toast([...noEditor.values()][0], 5); return; }
    card.classList.add('hidden'); driving = false; paused = false; sound.quiet(true);
    editor.enter(vehicle.chassis.px, vehicle.chassis.pz, vehicle.heading);
    hud.toast(lab ? 'Lab editor. Build the obstacle, add a start and a finish, then press Save lab.' : 'Terrain editor. Shape the ground, then press Drive here.', 4);
  };
  edit.addEventListener('click', openEditor);

  // --- lab tracks: the list on the start card -------------------------------------------------
  const pick = $('lab-pick'), form = $('lab-form'), note = $('lab-note');
  const say = (text, warn = false) => { note.textContent = text; note.classList.toggle('warn', warn); };
  let labList = [];
  async function fillLabs() {
    try {
      const { labs, writable } = await listLabs();
      labList = labs;
      const opt = (value, text) => Object.assign(document.createElement('option'), { value, textContent: text });
      pick.replaceChildren(opt('', 'Open world, 1 km²'), ...labs.map((l) => opt(l.id, `Lab: ${l.name}${!l.inProject ? ' (this browser only)' : l.draft ? ' (unsaved changes)' : ''}`)));
      if (shared && !labs.some((l) => l.id === lab.id)) pick.prepend(opt(lab.id, `Shared: ${shared.name}`));
      pick.value = lab ? lab.id : '';
      $('labs').hidden = false;
      if (!labError && !note.textContent) say(labs.length ? (writable ? '' : 'Labs you make here are kept in this browser. Run the simulator with "make dev" to save them into the project.') : 'No lab tracks yet. Run "make starter-labs" in the project folder for the starter set, or make your own with New lab.');
    } catch (e) { console.warn('Lab list not loaded:', e); }
  }
  if (labError || carError || modelError) say([labError, carError, modelError].filter(Boolean).join(' '), true);
  // The vehicles: the stock truck and the files in vehicles/. Load brings up the picked track with the picked vehicle.
  const carPick = $('car-pick');
  listVehicles().then((list) => {
    const opt = (v) => Object.assign(document.createElement('option'), { value: v.id, textContent: v.name, title: v.tip || '' });
    carPick.replaceChildren(...list.map(opt));
    carPick.value = car.cfg.id; tellKit();
    carPick.addEventListener('change', () => { tellKit(); const v = list.find((x) => x.id === carPick.value); say(v && v.id !== car.cfg.id ? `${v.name}. ${v.tip || ''} Press Load to drive it.`.replace(/\s+/g, ' ') : ''); });
  }).catch((e) => console.warn('Vehicle list not loaded:', e));
  for (const m of SIZES) $('lab-size').append(Object.assign(document.createElement('option'), { value: m, textContent: `${m} m`, selected: m === NEW_LAB.size }));
  for (const c of CELLS) $('lab-cell').append(Object.assign(document.createElement('option'), { value: c, textContent: `${c} m`, selected: c === NEW_LAB.cell }));
  SURFACES.forEach((sf, i) => $('lab-surface').append(Object.assign(document.createElement('option'), { value: i, textContent: sf.name, selected: i === NEW_LAB.surface })));
  $('lab-copy-row').hidden = !lab;
  $('lab-copy').addEventListener('change', (e) => { for (const id of ['lab-size', 'lab-cell', 'lab-surface']) $(id).disabled = e.target.checked; });
  /** In an online game a change of vehicle keeps the game; the truck comes back at the first start. */
  const sameGame = (id, parts) => { location.hash = `game=${game.code}${id && id !== 'stock' ? `&car=${id}` : ''}${parts ? `&kit=${parts}` : ''}`; location.reload(); };
  $('lab-load').addEventListener('click', async () => { $('lab-load').disabled = true; if (game) { sameGame(carPick.value, nextKit); return; } await editor.flush(); openLab(pick.value, false, carPick.value || 'stock', nextKit, pickedMods()); });
  // The workshop: upgrades for the picked vehicle. What was picked last goes along with Load.
  let nextKit = kit;
  const tellKit = () => {
    const p = parseKit(nextKit), parts = OPTIONS.filter((o) => p[o.id] !== o.choices[0].id).map((o) => `${o.name.toLowerCase()} ${o.choices.find((c) => c.id === p[o.id]).name.replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase())}`);
    $('kit-note').hidden = !parts.length;
    $('kit-note').textContent = `${nextKit === kit && (carPick.value || car.cfg.id) === car.cfg.id ? 'Fitted' : 'Picked, press Load to fit them'}: ${parts.join(', ')}.`;
  };
  const workshop = new Workshop($('workshop'), {
    carId: () => carPick.value || car.cfg.id, pick: car.pick,
    onPick: (text) => { nextKit = text; tellKit(); },
    onTake: async (id, text) => { await editor.flush(); if (id === car.cfg.id && text === kit) { workshop.close(); $('ws-take').disabled = false; return; } if (game) { sameGame(id, text); return; } openLab(pick.value, false, id, text, pickedMods()); },
  });
  workshop.onClose = () => { card.inert = false; $('ws-open').focus(); };
  $('ws-open').addEventListener('click', () => { card.inert = true; workshop.show(); });
  tellKit();
  // The game mods there are to pick. Like the vehicle, a change takes effect with Load.
  const modBoxes = mods.offered.map((m) => {
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', value: m.id, checked: mods.ids.includes(m.id) }), label = document.createElement('label');
    label.className = 'ed-check'; label.title = m.tip; label.append(box, m.name); $('mods-list').append(label);
    box.addEventListener('change', () => { $('mods-note').textContent = `${box.checked ? `${m.name}. ${m.tip}` : `${m.name} will be off.`} Press Load.`; });
    return box;
  });
  const pickedMods = () => modsText(modBoxes.filter((b) => b.checked).map((b) => b.value));
  if (game) { for (const id of ['lab-pick', 'lab-new']) $(id).hidden = true; $('lab-row').firstElementChild.textContent = 'Vehicle'; for (const b of modBoxes) b.disabled = true; edit.hidden = true; }
  $('mods-row').hidden = !modBoxes.length;
  $('mods-note').textContent = mods.notes.join(' ');
  $('lab-new').addEventListener('click', () => { form.hidden = !form.hidden; if (!form.hidden) $('lab-name').focus(); });
  $('lab-cancel').addEventListener('click', () => { form.hidden = true; say(''); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('lab-name').value.trim();
    if (!name) { say('Give the new lab a name first, for example "Logs, 30 cm".', true); $('lab-name').focus(); return; }
    $('lab-create').disabled = true;
    try {
      const { labs } = await listLabs(), id = freeId(slug(name), labs);
      let def;
      if (lab && $('lab-copy').checked) { def = { ...(await labDef(terrain, base)), id, name }; delete def.order; }
      else def = newLab(id, name, { size: Number($('lab-size').value), cell: Number($('lab-cell').value), surface: Number($('lab-surface').value) });
      await keepLab(def);
      await editor.flush();
      openLab(id, true);
    } catch (err) { console.warn(err); say(err instanceof Error ? err.message : 'The lab could not be created. Reload the page and try again.', true); $('lab-create').disabled = false; }
  });
  fillLabs();

  // --- nature: how much of it is drawn, on the start card and on the V key ----------------------
  const naturePick = $('nature-pick'), animalsPick = $('animals-pick');
  const setNature = (level, animals) => { nature.set(level, animals); naturePick.value = NATURE[level].id; animalsPick.checked = animals; $('nature-note').textContent = NATURE[level].tip; };
  naturePick.replaceChildren(...NATURE.map((n) => Object.assign(document.createElement('option'), { value: n.id, textContent: n.name, title: n.tip })));
  naturePick.addEventListener('change', () => setNature(NATURE.findIndex((n) => n.id === naturePick.value), nature.on));
  animalsPick.addEventListener('change', () => setNature(nature.level, animalsPick.checked));
  setNature(nature.level, nature.on);

  // --- graphics: full or light, on the start card. Automatic is light on a phone, and wherever full turns out too slow -----
  const graphicsPicker = $('graphics-pick'), pace = new Pace();
  let warned = false;   // that the game runs slow: said once at each level
  const setGraphics = () => {
    const now = levelFor(graphicsPick, phone, tooSlow);
    if (now !== graphics) {
      graphics = now; warned = false; pace.reset();
      applyGraphics(); nature.setLight(graphics.light); setNature(nature.level, nature.on);
    }
    graphicsPicker.value = graphicsPick;
    $('graphics-note').textContent = graphicsPick === AUTO ? `Now ${graphics.name.toLowerCase()}. ${graphics.tip}` : graphics.tip;
  };
  graphicsPicker.replaceChildren(...[{ id: AUTO, name: 'Automatic' }, ...GRAPHICS].map((g) => Object.assign(document.createElement('option'), { value: g.id, textContent: g.name })));
  graphicsPicker.addEventListener('change', () => { graphicsPick = graphicsPicker.value; tooSlow = false; keepGraphics(graphicsPick); setGraphics(); });
  setGraphics();
  /** A frame at the wheel took ms milliseconds. */
  const watchPace = (ms) => {
    const average = pace.frame(ms);
    if (average > SLOW && graphicsPick === AUTO && graphics === FULL) {
      tooSlow = true; setGraphics();
      hud.toast('The picture was slow, so the graphics are now light. To change that, pick Graphics on the start card.', 7);
    } else if (average > LATE && !warned) {
      warned = true;
      const less = graphics !== LIGHT ? 'pick Light under Graphics' : nature.level > 0 ? 'pick Trees only under Nature' : nature.wildlife.animals.length ? 'switch Animals off' : '';
      hud.toast(`This device cannot keep up, so the game runs slower than real time.${less ? ` It may help to ${less} on the start card.` : ''}`, 8);
    }
  };

  // --- driving together -----------------------------------------------------------------------
  // Served by the dev server, the page tells it where this truck is, and draws the trucks of everyone else who
  // is on the same track with the same ground (see together.js). Hosted elsewhere there is nobody to tell.
  const others = new Others(scene, terrain, (id, parts) => loadVehicle(id, parts).catch(() => loadVehicle(id)).then((v) => v.cfg, () => stockVehicle().cfg));
  const nameBox = $('driver-name'), company = $('together');
  try { driver = localStorage.getItem('low-range-driver') || `Driver ${100 + Math.floor(Math.random() * 900)}`; } catch { /* no storage: the name lasts for this visit */ }
  nameBox.value = driver;
  const tellCompany = (text) => { company.textContent = text; };
  const whoIsHere = () => tellCompany(others.size ? `On this track with you: ${others.names().join(', ')}.` : 'Nobody else is on this track yet. Open this address in another window, or on another computer, to drive together.');
  const meet = (p) => others.add(p).catch((e) => { console.warn('Another driver\'s truck could not be drawn:', e); others.remove(p.id); });
  const fades = new Map();   // mod id -> how near another truck is drawn see-through
  let net = null, rejoin = () => {};
  let onlineCard = null;
  if (online) onlineCard = new OnlineCard(online, { game, track: shared, lab, truck: () => ({ car: carPick.value || car.cfg.id, kit: nextKit }), driver: () => driver, def: () => labDef(terrain, base), leave: () => { predictor.stop(); if (line) line.leave(); line = null; }, erased: () => { if (report) report.forget(); } });
  if (labError && online) onlineCard.say(labError, true);
  if (online && route.get('signin')) onlineCard.say({ yes: 'You are signed in. Your tracks are under My tracks.', no: 'You were not signed in.' }[route.get('signin')] || 'Signing in did not work. Try again.', route.get('signin') !== 'yes');
  if (game) {
    const lane = (i) => terrain.zones[i]?.name ?? 'the lane', cfgs = new Map();
    const greet = (p) => {
      meet(p); predictor.part(p.id); cfgs.set(p.id, p);
      others.loadCfg(p.car, p.kit).then((cfg) => { if (cfgs.get(p.id) === p) predictor.meet(p.id, cfg); });
    };
    const here = () => onlineCard.company(others.size ? `With you: ${others.names().join(', ')}.` : 'Nobody else is here yet. Send a friend the link.');
    const apart = (text) => { predictor.stop(); predictor.clear(); others.clear(); cfgs.clear(); mods.line(0); onlineCard.company(text); };
    others.adjust = (id, v) => predictor.bring(id, v);
    predictor.jumped = (far) => { if (far > 8) rig.behind(vehicle.heading); };
    const why = { gone: 'This game has ended. Make a new one on the start card.', full: 'This game is full.', busy: 'The server is full just now.', vehicle: 'The server does not have this vehicle. Pick another one.', malformed: 'The server did not understand this page. Reload it.', idle: 'You were away for a while, so your truck was taken off the track. Reload the page to join again.', 'taken down': 'This track is no longer shared, so the game has ended.', empty: 'This game has ended.', failed: 'The game stopped with an error on the server.', closing: 'The server is closing.' };
    const over = (m) => { const text = why[m.why] || 'The game has ended.'; apart(text); alone = !line || line.over; hud.toast(`${text} You are driving alone now.`, 9); };   // a server that is only busy is asked again
    line = new GameLine(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${new URL('../api/play', import.meta.url).pathname}`, { game: game.code, name: driver, car: car.cfg.id, kit, key: pageKey() }, {
      welcome(m) {
        others.clear(); predictor.clear(); cfgs.clear(); for (const p of m.peers) greet(p);
        predictor.contacts.on = m.contact; predictor.start(m.tick, line.delay);
        for (const x of m.results) onlineCard.result(x, terrain.zones);
        here(); mods.line(m.id); at = 0;
      },
      peer(p) { const known = cfgs.has(p.id); greet(p); here(); if (!known) hud.toast(`${p.name} has joined.`, 3); },
      left(m) { const o = others.remove(m.id); predictor.part(m.id); cfgs.delete(m.id); here(); if (o) hud.toast(`${o.name} has left.`, 3); },
      snapshot(s) { predictor.snapshot(s); const now = performance.now() / 1000; for (const o of s.others) others.pose(o.id, o.pose, now); },
      run(m) {
        if (m.outcome === 'cleared') onlineCard.result(m, terrain.zones);
        const own = !cfgs.has(m.id);
        if (own || m.outcome === 'cleared') hud.toast(m.outcome === 'cleared' ? `${own ? 'You' : m.name} cleared ${lane(m.zone)} in ${m.time.toFixed(1)} s${m.recoveries ? `, with ${m.recoveries} ${m.recoveries === 1 ? 'recovery' : 'recoveries'}` : ''}.` : `${lane(m.zone)}: not cleared, the truck went over. Press R to recover, or the start's number key to try again.`, own ? 10 : 4);
      },
      contact(m) { predictor.contacts.on = m.on; hud.toast(m.on ? 'Trucks can push each other again.' : 'Trucks pass through each other for now.', 4); },
      refused: over, bye: over,
      mod(m) { mods.message(m.mod, m.m); },
      modOff(m) { mods.offline(m.mod, m.why); },
      down(again) { if (!again) alone = true; if (line && predictor.live) apart(again ? 'The line to the server dropped. Trying again.' : 'The line to the server is gone. Reload the page to try again.'); if (again) hud.toast('The line to the server dropped. Trying again.', 3); else if (line && !line.over) hud.toast('The server cannot be reached. You are driving alone. Reload the page to try again.', 9); },
    });
  }
  if (online) nameBox.addEventListener('change', () => {   // in a game the others see it from the next visit on
    driver = nameBox.value.replace(/\s+/g, ' ').trim().slice(0, 24) || driver; nameBox.value = driver;
    try { localStorage.setItem('low-range-driver', driver); } catch { /* no storage */ }
  });
  if (!hosted && !online && await askServer()) {
    net = new Together(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/drive`, {
      welcome(id, peers) { others.clear(); for (const p of peers) meet(p); $('driver-row').hidden = false; whoIsHere(); mods.line(id); },
      peer(p) { meet(p); whoIsHere(); hud.toast(`${p.name} is on this track too.`, 4); },
      left(id) { const o = others.remove(id); whoIsHere(); if (o) hud.toast(`${o.name} has left.`, 3); },
      pose(id, p) { others.pose(id, p, performance.now() / 1000); },
      refused(why, drivers) {
        others.clear(); mods.line(0); $('driver-row').hidden = false;
        tellCompany(why === 'ground' ? `${drivers === 1 ? 'Someone is' : `${drivers} drivers are`} on this track, but on other ground than yours: one of you has changes kept in one browser only. Save the lab into the project (L, then Save lab) and reload, to drive together.`
          : why === 'full' ? `This track is full (${drivers} drivers). You are driving on your own.` : 'The server is not taking more drivers just now. You are driving on your own.');
      },
      mod(id, m) { mods.message(id, m); },
      modOff(id, why) { mods.offline(id, why); },
      down() { others.clear(); mods.line(0); tellCompany('The line to the server dropped. Trying again every few seconds; start it with "make dev" if it was stopped.'); },
    });
    let joinedAs = '';
    rejoin = () => { const as = `${groundHash(terrain)} ${driver}`; if (as !== joinedAs) { joinedAs = as; net.join(roomOf(lab), as.slice(0, 16), driver, car.cfg.id, kit, mods.ids.length ? { mods: mods.ids, key: pageKey() } : null); } };
    rejoin();
    nameBox.addEventListener('change', () => {
      driver = nameBox.value.replace(/\s+/g, ' ').trim().slice(0, 24) || driver; nameBox.value = driver;
      try { localStorage.setItem('low-range-driver', driver); } catch { /* no storage */ }
      rejoin();
    });
  }

  // What the page has for every mod (see README.md, "Game mods"). What a page part is handed is put together from it name by name, in pageGame (mods.js),
  // with a layer, a section, a scene group, keys and storage of the mod's own (modHost.js). The starts are not listed here: pageGame asks the terrain for them.
  mods.start({
    world, vehicle, terrain, lab, car: me, scene,
    send, toast: (text, seconds) => hud.toast(text, seconds),
    /** The camera at once behind the truck, after it was put somewhere else. */
    behind: () => rig.behind(vehicle.heading),
    /** Take the driver to the wheel, if the start card is still up. */
    drive: () => { if (!driving && !editor.active) begin(); },
    get driving() { return driving && !editor.active; },
    get driver() { return driver; },
    others: { get size() { return others.size; }, at: (id) => others.at(id) },
    /** play((ctx, out) => ...) makes a sound with the Web Audio API, once the driver has the sound on. */
    play: (fn) => { if (sound.ctx && sound.ctx.state === 'running' && !sound.muted) fn(sound.ctx, sound.master); },
    line: () => line || net,
    /** Where the page is: 'game' in an online game on the game server, 'dev' on the dev server, null otherwise. Both lines are made above, or not at all. */
    server: line ? 'game' : net ? 'dev' : null,
    lockEditor: (id, why) => { if (why) noEditor.set(id, why); else noEditor.delete(id); },
    fadeOthers: (id, near) => { if (near > 0) fades.set(id, near); else fades.delete(id); others.fade = Math.max(0, ...fades.values()); },
    release: (id) => { noEditor.delete(id); fades.delete(id); others.fade = Math.max(0, ...fades.values()); },
  });

  // --- the keys: each one becomes a command to the world, and its answer a line on the dash ---
  const fit = vehicle.cfg.features;   // what this truck is fitted with: the messages follow it
  const actions = {
    KeyT() {
      const now = TRANSFER[vehicle.drive.transfer], next = fit.transfer[(fit.transfer.indexOf(now) + 1) % fit.transfer.length];
      if (fit.transfer.length < 2) { hud.toast(`${vehicle.cfg.name} has no transfer case to shift: it always drives in ${now}.`); return; }
      if (send({ type: 'transfer', value: next }) === REFUSED.TOO_FAST) { hud.toast('Slow below 8 km/h to shift the transfer case into or out of low range.'); return; }
      hud.toast({ '2H': '2H: rear-wheel drive, for tarmac.', '4H': '4H: four-wheel drive, front and rear shafts locked together.', '4L': `4L: low range, ${vehicle.cfg.low} times the torque at a crawl.` }[next]);
    },
    KeyF() { const d = vehicle.drive; if (send({ type: 'lock', axle: 'front', value: !d.lockF }) === REFUSED.NOT_FITTED) { hud.toast(`${vehicle.cfg.name} has no front differential lock.`); return; } hud.toast(d.lockF ? (d.transfer === 0 ? 'Front differential locked. It only drives in 4H or 4L.' : 'Front differential locked: both front wheels turn together.') : 'Front differential open.'); },
    KeyG() { const d = vehicle.drive; if (send({ type: 'lock', axle: 'rear', value: !d.lockR }) === REFUSED.NOT_FITTED) { hud.toast(`${vehicle.cfg.name} has no rear differential lock.`); return; } hud.toast(d.lockR ? 'Rear differential locked: both rear wheels turn together.' : 'Rear differential open.'); },
    KeyM() { const d = vehicle.drive; send({ type: 'gearbox', value: d.manual ? 'auto' : 'manual' }); hud.toast(d.manual ? 'Manual gearbox: E shifts up, Q shifts down, through R, N, 1 to 5.' : 'Automatic gearbox.'); },
    KeyE() { if (send({ type: 'shift', value: 1 }) === REFUSED.ROLLING_BACK) hud.toast('Stop before leaving reverse.'); },
    KeyQ() { if (send({ type: 'shift', value: -1 }) === REFUSED.ROLLING) hud.toast('Stop before selecting reverse.'); },
    KeyB() { if (send({ type: 'air', value: !vehicle.aired }) === REFUSED.NOT_FITTED) { hud.toast(`${vehicle.cfg.name} cannot air its tyres down on the move.`); return; } hud.toast(vehicle.aired ? `Tyres aired down to ${fit.airDown.low} bar: longer footprint, more grip on sand, mud and rock.` : `Tyres back at ${fit.airDown.road} bar road pressure.`); },
    KeyK() { if (send({ type: 'abs', value: !vehicle.abs }) === REFUSED.NOT_FITTED) { hud.toast(`${vehicle.cfg.name} has no ABS: its wheels can lock.`); return; } hud.toast(vehicle.abs ? 'ABS on (it switches itself off in low range).' : 'ABS off: the wheels can lock.'); },
    KeyC() { hud.toast(`Camera: ${rig.next()}`, 1.5); },
    KeyR() { send({ type: 'recover' }); hud.toast('Recovered: back on your wheels.', 2); },
    KeyN() { hud.toast(sound.toggle() ? 'Sound off.' : 'Sound on.', 1.5); },
    KeyV() { setNature((nature.level + 1) % NATURE.length, nature.on); hud.toast(`Nature: ${NATURE[nature.level].name}. ${NATURE[nature.level].tip}`, 3); },
    KeyP() { if (line) { hud.toast('An online game does not stop: the others drive on.'); return; } paused = !paused; hud.toast(paused ? 'Paused. Press P to carry on.' : 'Running.', paused ? 1e6 : 1.5); },
    KeyX() { fillScreen(!isFull()); },
    KeyH() { if (card.classList.contains('hidden')) { card.classList.remove('hidden'); go.textContent = 'Back to the truck'; driving = false; go.focus(); } else begin(); },
    Escape() { actions.KeyH(); },
  };
  // Full screen. On a phone Drive goes there by itself, until the driver leaves it.
  let wantFull = true;
  const fillScreen = async (on) => { if (!await setFull(on)) hud.toast(canFill ? 'The browser did not allow full screen.' : 'This browser has no full screen for a page. On an iPhone, use Share, then Add to Home Screen.', 5); };
  onFull((full) => { wantFull = full; for (const b of fills) b.setAttribute('aria-pressed', String(full)); });
  go.addEventListener('click', () => { if (handheld.matches && wantFull && canFill && !installed()) setFull(true); });
  $('full').addEventListener('click', () => fillScreen(!isFull()));

  /** Do what a key stands for. What a mod had to say about it has the last word. */
  const act = (code) => { world.said = ''; const { px, pz } = vehicle.chassis; actions[code](); if (world.said) hud.toast(world.said, 4); if (Math.hypot(vehicle.chassis.px - px, vehicle.chassis.pz - pz) > 1) rig.behind(vehicle.heading); };
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!editor.active && (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) return;   // typing a lab's name, or choosing a track
    if (editor.active) { if (!e.repeat && (e.code === 'KeyL' || e.code === 'Escape')) editor.onDrive(null); return; }   // the editor has its own keys
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && (driving || e.code !== 'Space' || !e.target.matches?.('button, summary'))) e.preventDefault();   // Space presses a button on the start card
    if (e.repeat) return;
    if (e.code === 'KeyL' && !go.disabled) { openEditor(); return; }
    input.down(e.code);
    if (e.target === go && (e.code === 'Enter' || e.code === 'Space')) return;
    if (/^Digit\d$/.test(e.code) && driving) { const n = Number(e.code.slice(5)); jump(n === 0 ? 9 : n - 1); return; }
    if (actions[e.code] && (driving || e.code === 'KeyH' || e.code === 'KeyX' || e.code === 'Escape')) act(e.code);
    else if (driving) mods.key(e.code);
  });

  // --- touch: controls on the screen, for a phone or a tablet, or from the first touch on any other screen ---
  const handheld = window.matchMedia('(pointer: coarse)'), upright = window.matchMedia('(pointer: coarse) and (orientation: portrait)');
  const touch = new Touch($('touch'), (code) => { if (code === 'Next') jump((at + 1) % terrain.zones.length); else act(code); });
  const fills = [$('full'), touch.buttons.get('KeyX')];   // the full-screen buttons: on the start card and at the wheel
  input.touch = touch.axes;
  let touching = false;
  const useTouch = (on) => { touching = on; document.body.classList.toggle('touching', on); };
  useTouch(handheld.matches);
  window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && !touching) useTouch(true); }, true);
  window.addEventListener('keydown', () => { if (touching && !handheld.matches) useTouch(false); });   // back at the keyboard of a laptop with a touch screen
  hud.wording = (text) => (touching ? text.replace(/\bPress R\b/g, 'Tap Recover') : text);
  if (terrain.zones.length < 2) touch.mark('Next', { text: 'Start' });
  const showTouch = () => {
    const d = vehicle.drive, on = touching && driving && !editor.active;
    document.body.classList.toggle('at-wheel', driving && !editor.active);
    touch.show(on);
    if (!on) return;
    touch.mark('KeyT', { fitted: fit.transfer.length > 1, on: d.transfer === 2, text: TRANSFER[d.transfer] });
    touch.mark('KeyF', { fitted: fit.lockers.includes('front'), on: d.lockF });
    touch.mark('KeyG', { fitted: fit.lockers.includes('rear'), on: d.lockR });
    touch.mark('KeyB', { fitted: !!fit.airDown, on: vehicle.aired });
  };
  for (const b of fills) b.hidden = !canFill || installed();
  $('full-note').hidden = canFill || installed() || !handheld.matches;
  // Held upright there is no room to drive: the page asks to turn the phone (index.html), and everything waits.
  let turned = false;
  const waitUpright = () => { if (upright.matches !== turned) { turned = upright.matches; touch.release(); sound.quiet(turned || editor.active); } return turned; };

  // --- frame loop --------------------------------------------------------------------------
  const IDLE = [0, 0, 0, 0], padKey = (code) => act(code);
  let last = performance.now(), zoneT = 0, roofT = 0;
  /** Is the eye high enough above the truck's floor for the body to hide what is under the bonnet and the floor? */
  const hidesBelly = (c, eye) => {
    const x = eye.x - c.px, y = eye.y - c.py, z = eye.z - c.pz;
    return x * c.r01 + y * c.r11 + z * c.r21 > 0.6 + 0.12 * Math.hypot(x, y, z);
  };
  function frame(nowMs) {
    requestAnimationFrame(frame);
    const now = nowMs / 1000, took = nowMs - last, dt = Math.min(took / 1000, 0.1); last = nowMs;
    if (waitUpright()) return;
    if (driving && !paused && !editor.active) { watchPace(took); if (report) report.frame(took, graphics.id); } else pace.reset();
    if (canvas.width !== Math.floor(canvas.clientWidth * renderer.getPixelRatio())) resize();
    if (editor.active) editor.update(dt, now);
    else if (!paused) {
      const [fwd, back, steer, hand] = driving ? input.read(padKey) : IDLE;
      let ran = Math.min(took / 1000, 0.25);   // seconds by which the world moves on
      if (predictor) predictor.frame(ran, [fwd, back, steer, hand]);
      else { send({ type: 'drive', fwd, back, steer, hand, dt }); ran = world.update(dt) * world.dt; }
      for (const e of world.events) {   // what the rules did to this page's truck
        if (e.car !== me) continue;
        if (e.type === 'run') { if (!predictor || !predictor.live) hud.toast(e.run.summary(e.outcome), 10); }   // in a game the server's clock counts
        else if (e.type === 'edge') { at = 0; rig.behind(e.zone.heading); hud.toast(lab ? 'That was the edge of the lab pad. Back at the first start.' : 'That was the edge of the map. Back at base camp.', 4); }
        if (report && alone) report.event(e);
        mods.tell('event', e);
      }
      world.events.length = 0;
      if (report && alone) report.step(ran, driving && (!game || report.drive !== null || fwd > 0 || back > 0));   // whom a game left alone drives on once they touch a pedal
      const c = vehicle.chassis, run = world.runs[me];
      roofT = vehicle.upsideDown ? roofT + dt : 0;
      if (roofT > 2.5) { hud.toast('The truck is on its side or roof. Press R to recover.', 3); roofT = -6; }
      if ((zoneT += dt) > (run ? 0.1 : 0.5)) {
        zoneT = 0;
        hud.zone(run ? `${lab.name} · ${run.label}` : terrain.placeName(c.px, c.pz));
      }
      effects.emit(vehicle, dt); effects.update(dt, canvas.clientHeight);
      sound.update(vehicle.drive.rpm, vehicle.drive.throttleOut, vehicle.speed, effects.slide, effects.rough, vehicle.scrape + vehicle.wading * Math.abs(vehicle.speed) * 0.03);
    }
    mods.tell('frame', dt, now);
    truck.update(vehicle.brake > 0.05 || vehicle.hold);
    if (net) { if (!editor.active) net.send(vehicle, now); others.update(now, camera.position, vehicle.chassis); } else if (line) others.update(now, camera.position, vehicle.chassis);
    if (editor.active) focus.copy(editor.target);
    else { rig.update(vehicle, paused ? 0 : dt, now, driving); focus.set(vehicle.chassis.px, vehicle.chassis.py, vehicle.chassis.pz); }
    ground.update(camera.position, 4, editor.active ? editor.focus : graphics.light ? focus : null);   // light: the finest ground does not reach far, so see that the wheels stand on it
    if (graphics.light) truck.belly(!hidesBelly(vehicle.chassis, camera.position));
    camera.getWorldDirection(gaze);
    nature.update(paused && !editor.active ? 0 : dt, now, camera.position, gaze, editor.active ? editor.focus || focus : camera.position, [vehicle, ...others.vehicles()]);
    atmosphere.update(camera, focus, now);
    // From the driver's seat the truck's own dials stand in for those on the page.
    const seated = driving && !editor.active && rig.inCab;
    document.body.classList.toggle('in-cab', seated && hasDials); truck.seated(seated);
    showTouch();
    hud.update(vehicle, dt);
    if (!workshop.open) renderer.render(scene, camera);
  }
  // For the console and for tests. world.send({ type: 'transfer', value: '4L' }) is how to change the truck from there.
  window.lowRange = { world, vehicle, terrain, jump, renderer, scene, camera, TRANSFER, editor, others, nature, ground, atmosphere, mods, predictor, get run() { return world.runs[me]; } };
  requestAnimationFrame(frame);
  if (route.has('edit')) openEditor();
}

boot().catch((e) => fail('The simulator stopped while starting up.', e));
// An error in a mod ends that mod, not the simulator.
window.addEventListener('error', (e) => { if (!mods.caught(e.filename, e.error || e.message)) fail('The simulator hit an error and stopped.', e.error || e.message, e.filename, e.lineno); });
window.addEventListener('unhandledrejection', (e) => { if (mods.caught(e.reason?.stack, e.reason)) e.preventDefault(); else fault(e.reason); });
