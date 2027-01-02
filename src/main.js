// Low Range: the page. It loads the ground, puts a world on it (world.js), and wires the keys, the camera,
// the dash, the sound and the editor to the one truck this page drives.

import * as THREE from '../vendor/three.module.js';
import { Terrain, pause } from './terrain.js';
import { World } from './world.js';
import { REFUSED } from './commands.js';
import { Input } from './input.js';
import { Touch } from './touch.js';
import { canFill, isFull, installed, setFull, onFull } from './fullscreen.js';
import { GROUND_SURFACES } from './surfaces.js';
import { TRANSFER } from './physics/drivetrain.js';
import { TerrainView } from './render/terrainMesh.js';
import { buildAtmosphere, buildTrees, buildMarkers } from './render/world.js';
import { Lens } from './render/lens.js';
import { vehicleView } from './render/views.js';
import { Coat } from './render/dirt.js';
import { Tracks } from './render/tracks.js';
import { Rings } from './render/pools.js';
import { standOver } from './render/soil.js';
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
import { buildLab, checkLab, labDef, newLab, slug, cellsFor, SIZES, CELLS, NEW_LAB, SHARED_HEADER } from './lab.js';
import { listLabs, loadLab, keepLab, openLab, newId, hosted, askServer } from './editor/labs.js';
import { listVehicles, loadVehicle } from './garage.js';
import { kitText, parseKit } from './upgrades.js';
import { Workshop } from './workshop.js';
import { NATURE } from './flora.js';
import { Nature } from './nature.js';
import { GRAPHICS, LIGHT, AUTO, SLOW, LATE, Pace, levelFor, pickedGraphics, keepGraphics, EFFECTS, pickedEffects, keepEffect, effectsFor, lessThan } from './graphics.js';
import { stockVehicle } from './vehicles.js';
import { ENV } from './physics/config.js';
import { tuned } from './tuning.js';
import { Mods } from './modHost.js';
import { modsText } from './mods.js';
import { Predictor } from './predict.js';
import { GameLine } from './gameLine.js';
import { pageKey } from './online.js';
import { OnlineCard, askOnline, loadOnline, tell } from './onlineCard.js';
import { StartCard, addressOf } from './startCard.js';
import { TrailForm } from './trailForm.js';
import { DamagePanel, pickedDamage, keepDamage, brokenWords, mendWords } from './damagePanel.js';
import { LooseWheels } from './loose.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const JOIN_WAIT = 10e3;   // ms a page that goes straight to the wheel waits for the first word of an online game's line; after that the card comes up
const canvas = $('view'), card = new StartCard(), go = card.go;   // the start card says how the loading goes, and takes the choices afterwards (startCard.js)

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
  card.fail(`${what} Reload the page. If it happens again, use a current Chrome, Edge, Firefox or Safari with hardware acceleration switched on.`, String(err && err.message ? err.message : err));
}

const NO_EFFECTS = 'Sun shafts and motion blur do not work in this browser, so they are off.';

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
    card.loading('Fetching the track');
    try {
      if (!online) throw new Error('Online games and shared tracks are on the game server only, and this page is served by something else.');
      const got = await loadOnline(route);
      if (got.def) ({ terrain, base } = await buildLab(checkLab(got.def), got.track || got.game.track.kind === 'shared' ? SHARED_HEADER : undefined));
      ({ game, track: shared } = got);
      card.progress(0.85);
    } catch (e) { console.warn('Not loaded from the game server:', e); terrain = null; labError = `${e instanceof Error ? e.message : 'The game could not be loaded.'} ${route.get('game') ? 'You are driving alone: make or join a game under Company.' : 'The open world is loaded instead: pick another under Track.'}`; }
  } else if (route.get('lab')) {
    card.loading('Setting out the lab');
    try {
      const got = await loadLab(route.get('lab'));
      ({ terrain, base } = await buildLab(got.def));
      labSaved = got.saved; labDraft = got.draft;
      if (labDraft) terrainNote = labSaved ? `${got.def.name} has changes that are kept in this browser only. To put them into the project, open the editor (L) and press Save lab.` : `${got.def.name} is kept in this browser only. To put it into the project, open the editor (L) and press Save lab.`;
      card.progress(0.85);
    } catch (e) {
      console.warn('Lab not loaded:', e);
      terrain = null; labError = `${e instanceof Error ? e.message : 'The lab could not be loaded.'} The open world is loaded instead.`;
    }
  }
  const lab = terrain ? terrain.lab : null;

  let car = stockVehicle(), carError = '';
  if (route.get('car')) {
    try { car = await loadVehicle(route.get('car')); } catch (e) { console.warn('Vehicle not loaded:', e); carError = `${e instanceof Error ? e.message : 'The vehicle could not be loaded.'} The stock truck is loaded instead.`; }
  }
  if (route.get('kit') && !carError) {
    try { car = await loadVehicle(car.cfg.id, route.get('kit')); } catch (e) { console.warn('Upgrades not fitted:', e); carError = `${e instanceof Error ? e.message : 'The upgrades could not be fitted.'} The vehicle is loaded without upgrades.`; }
  }
  const kit = kitText(car.pick);
  await mods.load(game ? modsText(game.mods) : route.get('mods'), game ? online.mods.filter((m) => game.mods.includes(m.id)) : null);

  // The start card shows what is being loaded from here on, while the ground and the scene are made (startCard.js).
  const where = game ? game.track : shared ? { kind: 'shared', id: shared.id, name: shared.name, author: shared.author } : lab ? { kind: 'lab', id: lab.id, name: lab.name } : { kind: 'world' };
  const about = {
    loaded: { track: where.kind === 'shared' ? `shared:${where.id}` : where.kind === 'lab' ? where.id : '', car: car.cfg.id, kit, mods: mods.ids },
    track: { kind: where.kind, name: where.name || (lab ? lab.name : ''), tip: lab ? lab.tip : '', by: where.author || '', mark: labDraft ? (labSaved ? 'Unsaved changes' : 'This browser only') : '' },
    truck: { id: car.cfg.id, name: car.cfg.name }, lab, game, server: online ? 'game' : '', mods: mods.offered,
  };
  card.expect(about);

  if (!terrain) {
    card.loading('Shaping the terrain');
    terrain = new Terrain();
    await terrain.generate((f) => card.progress(f * 0.85));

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

  let saved = game ? null : window.claude?.hot?.data;
  if (saved && ((saved.lab || null) !== (lab ? lab.id : null) || (saved.car || 'stock') !== car.cfg.id || (saved.kit || '') !== kit)) saved = null;   // a position kept from another track, another truck or other upgrades means nothing here
  // The world holds the ground, the vehicles and the rules. This page drives one truck in it: the camera, the
  // dash and the sound follow that one, and every key becomes a command to it.
  // How tough the trucks are is up to the server the page came from (tuning.js). What is wrong with its file is said here only by the dev server, to whoever wrote it.
  const local = online ? null : (await askServer())?.tuning, { numbers: tuning } = tuned(game ? game.tuning : online ? online.tuning : local?.numbers);   // a game keeps those it was made with
  const tuningNote = local?.faults?.length ? `There is a mistake in .data/tuning.json. ${local.faults.slice(0, 3).join(' ')} Then load the page again.` : '';
  const world = new World(terrain, { ...ENV, tuning }), start = terrain.zones[0];
  const vehicle = world.add(car.cfg), me = vehicle.id;
  world.damage = game ? game.damage === true : pickedDamage();   // before the Predictor, for the state of the truck is longer with it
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

  card.loading('Building the scene');
  const atmosphere = buildAtmosphere(scene, renderer);
  const ground = new TerrainView(terrain, scene);
  const trees = buildTrees(scene, terrain), markers = buildMarkers(scene, terrain);
  const loose = new LooseWheels(vehicle);
  // A vehicle that names a model is drawn from it; if the model will not load, from the built-in shapes, with a word why.
  const { view: truck, error: modelError } = await vehicleView(scene, vehicle), coat = new Coat(vehicle, truck);
  truck.loose = loose.list;
  const effects = new Effects(scene);
  let graphicsPick = pickedGraphics(), tooSlow = false;   // tooSlow: automatic graphics went down to light on this visit
  const phone = window.matchMedia('(pointer: coarse)').matches;
  let graphics = levelFor(graphicsPick, phone);
  const effectsOn = pickedEffects(window.matchMedia('(prefers-reduced-motion: reduce)').matches);   // sun shafts and motion blur, as switched on for this visit
  const lens = new Lens(renderer, atmosphere.sun, (e) => {
    console.warn('No effects:', e); hud.toast(`${NO_EFFECTS} Update the browser, or drive on without them.`, 8); card.effects({}, NO_EFFECTS);
  }, atmosphere.far);
  /** Draw at the level `graphics`. Nature has its own say in it (see setGraphics). */
  const applyGraphics = () => {
    lens.set(effectsFor(graphics, effectsOn));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, graphics.ratio)); atmosphere.shadowSize(graphics.shadows);
    ground.detail = graphics.ground; ground.plain(graphics.light); atmosphere.distant(!graphics.light); effects.share = graphics.dust; trees.setLight(graphics.light); truck.plain(graphics.light); truck.belly(true);
    document.body.classList.toggle('light', graphics.light);
  };
  applyGraphics();
  // The undergrowth and the animals. They follow the ground and the trees when those are edited.
  const nature = new Nature(scene, terrain, trees, effects.fx, graphics.light), gaze = new THREE.Vector3();
  const tracks = new Tracks(scene, terrain), rings = new Rings(); tracks.show(!graphics.light); rings.on = !graphics.light;
  ground.onChange = (rc) => { nature.reground(rc); tracks.clear(rc); loose.wake(); };
  const woods = { refresh() { trees.refresh(); nature.replant(); }, prepare() { trees.prepare(); } };
  const hud = new Hud(), sound = new Sound(), harm = new DamagePanel($('damage'));
  const focus = new THREE.Vector3(vehicle.chassis.px, vehicle.chassis.py, vehicle.chassis.pz);
  for (let i = 0; i < 40; i++) {   // build the ground in view before the first frame
    if (ground.update(focus, 40) === 0) break;
    card.progress((85 + i) / 100); await pause();
  }
  card.progress(1);
  const loaded = performance.now(); reporting.then(() => { if (report) report.ready(loaded, graphics.id); });
  if (lab) { $('key-edit').textContent = 'edit lab'; $('key-jump').textContent = 'starts'; }

  // --- driving ------------------------------------------------------------------------------
  const input = new Input();
  let driving = false, paused = false, started = false;
  const rig = new CameraRig(camera, canvas, terrain, vehicle.heading, () => editor.active);
  rig.eye = truck.eye;
  const hasDials = truck.dials();
  /** Put the truck at start i of the ground. On a lab the world times the run from there. */
  let at = 0;   // the start the truck was last put at
  const jump = (i) => { const z = terrain.zones[i]; if (!z) return; at = i; if (send({ type: 'start', value: i }) !== null) { if (world.said) hud.toast(world.said, 4); return; } rig.behind(vehicle.heading); if (world.said) { hud.toast(world.said, 4); return; } hud.toast(`${z.name}. ${z.tip}`.trim(), 6); };
  // A browser gives sound, and full screen, only from a press on the page: a key, a click, a finger that lifts. After a load that went straight
  // to the wheel (see the end of boot) there was none yet. whenPressed(fn) calls fn(event) at each press the browser counts, until fn says it is done.
  const PRESSES = ['keydown', 'pointerdown', 'pointerup', 'touchend'];
  const whenPressed = (fn) => {
    const on = (e) => { if (navigator.userActivation && !navigator.userActivation.isActive) return; if (fn(e)) for (const t of PRESSES) window.removeEventListener(t, on, true); };
    for (const t of PRESSES) window.addEventListener(t, on, true);
  };
  /** Is the sound running? If not, start it, which a browser lets happen from a press only. Without a context after that, this browser has no sound. */
  const wake = () => { if (sound.ctx && sound.ctx.state === 'running') return true; try { sound.start(); } catch (e) { console.warn('No sound:', e); } return !sound.ctx; };
  let waking = false;   // the sound waits for a press
  /** Start the sound: now if the page was pressed, as by Drive, and otherwise with the first key or touch at the wheel. */
  const voice = () => {
    if (((!navigator.userActivation || navigator.userActivation.isActive) && wake()) || waking) return;
    waking = true; whenPressed(() => { waking = !wake(); return !waking; });
  };
  /** To the wheel. note: what the card has to say and the driver did not see there, having come straight to the wheel: the dash says it first. */
  const begin = (note = '') => {
    voice(); card.hide(); driving = true; paused = false; canvas.focus();
    if (started) return;
    started = true; rig.yaw = 0;
    const first = [terrainNote || (lab ? `${terrain.zones[0].name}. ${terrain.zones[0].tip}`.trim() : start.tip), terrainNote ? 9 : 5];
    if (note) { hud.toast(note, 8); hud.then(...first); } else hud.toast(...first);
  };

  // --- terrain editor ----------------------------------------------------------------------
  const editor = new Editor({
    terrain, base, ground, trees: woods, markers, atmosphere, scene, camera, canvas, hud, touching: () => touching,
    saved: labSaved, draft: labDraft,
    onLabs: () => card.tracks(),
    // A lab file was imported: keep it under a name of its own, then open it.
    async onOpenLab(def) {
      try {
        const id = await newId(def.id);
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
    card.hide(); driving = false; paused = false; sound.quiet(true);
    hud.toast(lab ? 'Lab editor. Build the obstacle, add a start and a finish, then press Save lab.' : 'Terrain editor. Shape the ground, then press Drive here.', 4);
    editor.enter(vehicle.chassis.px, vehicle.chassis.pz, vehicle.heading);   // after it, for the editor may have something to say of this lab that matters more
  };

  // --- the start card: what it shows, and what it may do (startCard.js) -----------------------------
  // The track, the vehicle with its upgrades and the game mods are picked there, and loaded by loading the page again at the choice's address:
  // one press of the main button, and the driver is at the wheel there, unless the card has something to say first.
  // In an online game a change of vehicle keeps the game, and the truck comes back at the first start.
  // The Truck row opens the garage (workshop.js): a pick that fits there is the card's choice, and its main button is the card's.
  const workshop = new Workshop($('workshop'), {
    vehicles: [{ ...about.truck, tip: car.spec.tip || '' }],
    onPick: (id, text) => card.pick({ car: id, kit: text }),
    words: () => card.words,
    onTake: () => card.act(),
    onClose: (back) => card.cover(false, back),
  });
  // The vehicles there are, for the garage to offer and for the card to name. The loaded one is among them, also when its file is not in the list.
  const fleet = listVehicles().then((list) => (list.some((v) => v.id === car.cfg.id) ? list : [...list, { ...about.truck, tip: car.spec.tip || '' }]));
  fleet.then((list) => workshop.list(list), (e) => console.warn('Vehicle list not loaded:', e));
  // Asked before the card is begun, for from there on its main button can be pressed, and what a press needs is set up all the way down to the end of boot: no waiting in between.
  const devServer = !hosted && !online && !!await askServer();
  card.begin({
    ...about, track: { ...about.track, mark: about.track.mark || (!lab && editor.own ? 'Edited' : '') },
    starts: terrain.zones.length, notes: [labError, carError, modelError, tuningNote, ...mods.notes].filter(Boolean),
    tracks: listLabs, vehicles: () => fleet,
    nature: NATURE, graphics: [{ id: AUTO, name: 'Automatic' }, ...GRAPHICS], effects: EFFECTS, sizes: SIZES, cells: CELLS, cellsFor, surfaces: GROUND_SURFACES.map((sf) => sf.name), newLab: NEW_LAB,
    /** To the wheel. On a phone Drive fills the screen by itself, until the driver leaves full screen. */
    drive: () => { begin(); if (handheld.matches && wantFull && canFill && !installed()) setFull(true); },
    /** The main button: "Load Climbs and drive". The mark it leaves takes the driver straight to the wheel on the page as it loads again (see the end of boot). */
    load: async (pick) => { await editor.flush(); location.hash = addressOf(pick, { game: game ? game.code : '' }); card.depart(); location.reload(); },
    edit: () => openEditor(),
    /** The garage, on the picked truck. What is picked there is the card's choice from then on. */
    garage: () => workshop.show(card.picked.car, parseKit(card.picked.kit)),
    async makeLab({ name, size, cell, surface, copy }) {
      const id = await newId(slug(name));
      let def;
      if (lab && copy) { def = { ...(await labDef(terrain, base)), id, name }; delete def.order; }
      else def = newLab(id, name, { size, cell, surface });
      await keepLab(def);
      await editor.flush();
      openLab(id, true);
    },
    setNature: (level, animals) => setNature(level, animals),
    setGraphics: (id) => { graphicsPick = id; tooSlow = false; keepGraphics(graphicsPick); setGraphics(); },
    setEffect: (id, on) => { effectsOn[id] = on; keepEffect(id, on); pace.reset(); setGraphics(); },
    setDamage: (on) => { keepDamage(on); setDamage(on); },
    setFull: (on) => fillScreen(on),
    /** The driver typed another name: keep it, and tell the others on the dev server. In an online game they see it from the next visit on. */
    rename: (text) => { driver = text.replace(/\s+/g, ' ').trim().slice(0, 24) || driver; try { localStorage.setItem('low-range-driver', driver); } catch { /* no storage */ } rejoin(); return driver; },
  });

  new TrailForm(card, { free: newId, keep: keepLab, open: async (id) => { await editor.flush(); openLab(id, true); } });

  // --- nature: how much of it is drawn, in Set-up on the start card and on the V key ------------
  const setNature = (level, animals) => { nature.set(level, animals); card.nature(nature.level, nature.on); };
  setNature(nature.level, nature.on);

  // --- damage: on or off, in Set-up on the start card ---
  const setDamage = (on) => { if (!game) world.damage = on; card.damage(world.damage, !game ? '' : world.damage ? 'In this game trucks take damage: whoever made it decided that.' : 'In this game trucks take no damage: whoever made it decided that.'); };
  setDamage(world.damage);

  // --- graphics: full or light, and the effects, in Set-up on the start card. Automatic is light on a phone, and wherever full is too slow even without effects -----
  const pace = new Pace();
  let warned = false;   // that the game runs slow: said once at each level
  const setGraphics = () => {
    const now = levelFor(graphicsPick, phone, tooSlow);
    if (now !== graphics) {
      graphics = now; warned = false; pace.reset();
      applyGraphics(); tracks.show(!graphics.light); rings.on = !graphics.light; nature.setLight(graphics.light); setNature(nature.level, nature.on);
    }
    card.graphics(graphicsPick, graphicsPick === AUTO ? `Now ${graphics.name.toLowerCase()}. ${graphics.tip}` : graphics.tip);
    lens.set(effectsFor(graphics, effectsOn));
    card.effects(effectsFor(graphics, lens.broken ? {} : effectsOn), lens.broken ? NO_EFFECTS : graphics.light ? 'Sun shafts and motion blur need full graphics. To have them, pick Full.' : '');
  };
  setGraphics();
  /** A frame at the wheel took ms milliseconds. */
  const watchPace = (ms) => {
    const average = pace.frame(ms);
    const less = lessThan(graphics, lens.on);
    if (average > SLOW && graphicsPick === AUTO && less === 'effects') {
      for (const { id } of EFFECTS) effectsOn[id] = false;   // for this visit: the picks are kept as they were
      setGraphics();
      hud.toast('The picture was slow, so sun shafts and motion blur are now off. To change that, open Set-up on the start card.', 7);
      card.note('The picture was slow, so sun shafts and motion blur are now off. To change that, open Set-up.');
    } else if (average > SLOW && graphicsPick === AUTO && less === 'light') {
      tooSlow = true; setGraphics();
      hud.toast('The picture was slow, so the graphics are now light. To change that, open Set-up on the start card.', 7);
      card.note('The picture was slow, so the graphics are now light. To change that, open Set-up.');
    } else if (average > LATE && !warned) {
      warned = true;
      const help = graphics !== LIGHT ? 'pick Light under Graphics' : nature.level > 0 ? 'pick Trees only under Nature' : nature.wildlife.animals.length ? 'switch Animals off' : '';
      hud.toast(`This device cannot keep up, so the game runs slower than real time.${help ? ` It may help to ${help}, in Set-up on the start card.` : ''}`, 8);
    }
  };

  // --- driving together -----------------------------------------------------------------------
  // Served by the dev server, the page tells it where this truck is, and draws the trucks of everyone else who
  // is on the same track with the same ground (see together.js). Hosted elsewhere there is nobody to tell.
  const others = new Others(scene, terrain, (id, parts) => loadVehicle(id, parts).catch(() => loadVehicle(id)).then((v) => v.cfg, () => stockVehicle().cfg));
  try { driver = localStorage.getItem('low-range-driver') || `Driver ${100 + Math.floor(Math.random() * 900)}`; } catch { /* no storage: the name lasts for this visit */ }
  card.driver(driver);
  // Who else is here stands in the Company row of the start card and in its sheet. What went wrong with the line says what to do about it.
  const tellCompany = (text) => card.together([], text, true);
  const whoIsHere = () => card.together(others.names(), 'Nobody else is on this track yet. Open this address in another window, or on another computer, to drive together.');
  const meet = (p) => others.add(p).catch((e) => { console.warn('Another driver\'s truck could not be drawn:', e); others.remove(p.id); });
  const fades = new Map();   // mod id -> how near another truck is drawn see-through
  let net = null, rejoin = () => {};
  let onlineCard = null;
  /** Say on the dash what went wrong, unless the card is up and has it in its place for notes, as `noted`: then the driver reads it there. */
  const unlessRead = (noted, text, seconds) => { if (!card.says(noted)) hud.toast(text, seconds); };
  let lineSaid = () => {};   // lineSaid(word): what the line to an online game said first, 'welcome' or why not
  const firstWord = new Promise((ok) => { lineSaid = ok; });
  if (online) onlineCard = new OnlineCard(online, { card, game, track: shared, lab, truck: () => ({ car: card.picked.car, kit: card.picked.kit }), driver: () => driver, def: () => labDef(terrain, base), leave: () => { predictor.stop(); if (line) line.leave(); line = null; }, erased: () => { if (report) report.forget(); } });
  if (online && route.get('signin')) {
    const text = { yes: 'You are signed in. Your tracks are under Track, My tracks.', no: 'You were not signed in. To try again, open Track, My tracks.' }[route.get('signin')] || 'Signing in did not work. Try again under Track, My tracks.';
    card.note(text, route.get('signin') !== 'yes');
  }
  if (game) {
    const lane = (i) => terrain.zones[i]?.name ?? 'the lane', cfgs = new Map();
    const greet = (p) => {
      meet(p); predictor.part(p.id); cfgs.set(p.id, p);
      others.loadCfg(p.car, p.kit).then((cfg) => { if (cfgs.get(p.id) === p) predictor.meet(p.id, cfg); });
    };
    // Who is in the game stands in the Company row and in its sheet (companyWords in startCard.js), and so does what went wrong with the line.
    const here = () => card.together(others.names(), 'Nobody else is here yet. Send a friend the link.');
    const apart = (text) => { predictor.stop(); predictor.clear(); others.clear(); cfgs.clear(); mods.line(0); card.together([], text, true); };
    others.adjust = (id, v, dt) => predictor.bring(id, v, dt);
    predictor.jumped = (far) => { if (far > 8) rig.behind(vehicle.heading); };
    const why = { gone: 'This game has ended. Leave it under Company to make a new one.', full: 'This game is full. Leave it under Company to make one of your own, or to join another.', busy: 'The server is full just now. This page tries again by itself.', vehicle: 'The server does not have this vehicle. Pick another one under Truck.', malformed: 'The server did not understand this page. Reload it.', idle: 'You were away for a while, so your truck was taken off the track. Reload the page to join again.', 'taken down': 'This track is no longer shared, so the game has ended. Leave it under Company to pick another track.', empty: 'This game has ended. Leave it under Company to make a new one.', failed: 'The game stopped with an error on the server. Leave it under Company to make a new one.', closing: 'The server is closing. This page tries again by itself.' };
    const over = (m) => { const text = why[m.why] || 'The game has ended. Leave it under Company to make a new one.'; apart(text); alone = !line || line.over; unlessRead(text, `${text} You are driving alone now.`, 9); lineSaid(m.why || 'refused'); };   // a server that is only busy is asked again
    line = new GameLine(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${new URL('../api/play', import.meta.url).pathname}`, { game: game.code, name: driver, car: car.cfg.id, kit, key: pageKey() }, {
      welcome(m) {
        others.clear(); predictor.clear(); cfgs.clear(); for (const p of m.peers) greet(p);
        predictor.contacts.on = m.contact; predictor.start(m.tick, line.delay);
        for (const x of m.results) onlineCard.result(x, terrain.zones);
        here(); mods.line(m.id); at = 0; lineSaid('welcome');
      },
      peer(p) { const known = cfgs.has(p.id); greet(p); here(); if (!known) hud.toast(`${p.name} has joined.`, 3); },
      left(m) { const o = others.remove(m.id); predictor.part(m.id); cfgs.delete(m.id); here(); if (o) hud.toast(`${o.name} has left.`, 3); },
      snapshot(s) { predictor.snapshot(s); const now = performance.now() / 1000; for (const o of s.others) others.pose(o.id, o.pose, now); },
      run(m) {
        if (m.outcome === 'cleared') onlineCard.result(m, terrain.zones);
        const own = !cfgs.has(m.id);
        if (own || m.outcome === 'cleared') hud.toast(m.outcome === 'cleared' ? `${own ? 'You' : m.name} cleared ${lane(m.zone)} in ${m.time.toFixed(1)} s${m.recoveries ? `, with ${m.recoveries} ${m.recoveries === 1 ? 'recovery' : 'recoveries'}` : ''}.` : `${lane(m.zone)}: not cleared, the truck went over. Press R to recover, or the start's number key to try again.`, own ? 10 : 4);
      },
      damage(m) { others.damage(m.id, m.d, performance.now() / 1000); },
      contact(m) { predictor.contacts.on = m.on; hud.toast(m.on ? 'Trucks can push each other again.' : 'Trucks pass through each other for now.', 4); },
      refused: over, bye: over,
      mod(m) { mods.message(m.mod, m.m); },
      modOff(m) { mods.offline(m.mod, m.why); },
      down(again) { if (!again) alone = true; if (line && (predictor.live || (!again && !line.over))) apart(again ? 'The line to the server dropped. Trying again.' : 'The line to the server is gone. Reload the page to try again.');   // the last word, when it has given up, is not left at "Trying again"
        if (again) unlessRead('The line to the server dropped. Trying again.', 'The line to the server dropped. Trying again.', 3); else if (line && !line.over) unlessRead('The line to the server is gone. Reload the page to try again.', 'The server cannot be reached. You are driving alone. Reload the page to try again.', 9);
        lineSaid('down'); },
    });
  }
  if (devServer) {
    net = new Together(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/drive`, {
      welcome(id, peers) { others.clear(); for (const p of peers) meet(p); whoIsHere(); mods.line(id); },
      peer(p) { meet(p); whoIsHere(); hud.toast(`${p.name} is on this track too.`, 4); },
      left(id) { const o = others.remove(id); whoIsHere(); if (o) hud.toast(`${o.name} has left.`, 3); },
      pose(id, p) { others.pose(id, p, performance.now() / 1000); },
      damage(id, d) { others.damage(id, d, performance.now() / 1000); },
      refused(why, drivers) {
        others.clear(); mods.line(0);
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
    card.serve('dev');
  }

  // The controls on a touch screen are made before the mods start, since a mod may put a button among them. When they show, and what each says, is further down.
  const touch = new Touch($('touch'), (code) => { if (code === 'Next') jump((at + 1) % terrain.zones.length); else act(code); });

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
    /** Are the graphics light just now, by the driver's choice or because the page turned them down? */
    get light() { return graphics.light; },
    others: { get size() { return others.size; }, at: (id) => others.at(id) },
    /** play((ctx, out) => ...) makes a sound with the Web Audio API, once the driver has the sound on. */
    play: (fn) => { if (sound.ctx && sound.ctx.state === 'running' && !sound.muted) fn(sound.ctx, sound.master); },
    line: () => line || net,
    /** Where the page is: 'game' in an online game on the game server, 'dev' on the dev server, null otherwise. Both lines are made above, or not at all. */
    server: line ? 'game' : net ? 'dev' : null,
    lockEditor: (id, why) => { if (why) noEditor.set(id, why); else noEditor.delete(id); },
    fadeOthers: (id, near) => { if (near > 0) fades.set(id, near); else fades.delete(id); others.fade = Math.max(0, ...fades.values()); },
    release: (id) => { noEditor.delete(id); fades.delete(id); others.fade = Math.max(0, ...fades.values()); },
    /** For the host, not for the mods: a button among the touch controls, for a key with a label (game.key in modHost.js). */
    button: (text, press) => touch.add(text, press),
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
    KeyR() {
      const worn = vehicle.damage.worst > 0, result = send({ type: 'recover' }), { wait } = vehicle.recovery;
      if (result === null) mends = worn;
      if (wait > 0) hud.toast(mendWords(wait, mends), Math.max(2, wait));   // a mod may have done something else instead, and has its own to say
    },
    KeyN() { hud.toast(sound.toggle() ? 'Sound off.' : 'Sound on.', 1.5); },
    KeyV() { setNature((nature.level + 1) % NATURE.length, nature.on); hud.toast(`Nature: ${NATURE[nature.level].name}. ${NATURE[nature.level].tip}`, 3); },
    KeyP() { if (line) { hud.toast('An online game does not stop: the others drive on.'); return; } paused = !paused; hud.toast(paused ? 'Paused. Press P to carry on.' : 'Running.', paused ? 1e6 : 1.5); },
    KeyX() { fillScreen(!isFull()); },
    KeyH() { if (!card.shown) { driving = false; card.show(); } else if (!card.leaving) begin(); },
    Escape() { if (!card.escape()) actions.KeyH(); },   // a sheet of the start card closes first
  };
  // Full screen. On a phone Drive goes there by itself, until the driver leaves it.
  let wantFull = true;
  const fillScreen = async (on) => { if (!await setFull(on)) hud.toast(canFill ? 'The browser did not allow full screen.' : 'This browser has no full screen for a page. On an iPhone, use Share, then Add to Home Screen.', 5); };
  onFull((full) => { wantFull = full; for (const b of fills) b.setAttribute('aria-pressed', String(full)); card.full(full); });
  $('full').addEventListener('click', () => fillScreen(!isFull()));

  /** Do what a key stands for. What a mod had to say about it has the last word. */
  const act = (code) => { world.said = ''; const { px, pz } = vehicle.chassis; actions[code](); if (world.said) hud.toast(world.said, 4); if (Math.hypot(vehicle.chassis.px - px, vehicle.chassis.pz - pz) > 1) rig.behind(vehicle.heading); };
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const field = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement, listed = field && ['radio', 'checkbox'].includes(e.target.type);
    if (workshop.open) { if (e.code === 'Escape' && !e.repeat) workshop.close(); return; }   // the garage has the keys that are pressed in it; one pressed beside it is not for the truck either
    if (!editor.active && field && !listed) return;   // typing a name
    if (editor.active) { if (!e.repeat && (e.code === 'KeyL' || e.code === 'Escape')) editor.onDrive(null); return; }   // the editor has its own keys
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && !listed && (driving || e.code !== 'Space' || !e.target.matches?.('button, summary'))) e.preventDefault();   // Space presses a button on the start card, and the arrows move in its lists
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
  const fills = [$('full'), touch.buttons.get('KeyX')];   // the full-screen buttons: on the start card and at the wheel
  input.touch = touch.axes;
  let touching = false;
  const useTouch = (on) => { touching = on; document.body.classList.toggle('touching', on); };
  useTouch(handheld.matches);
  window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && !touching) useTouch(true); }, true);
  window.addEventListener('keydown', () => { if (touching && !handheld.matches) useTouch(false); });   // back at the keyboard of a laptop with a touch screen
  hud.wording = (text) => (!touching ? text : editor.active ? editor.words(text) : mods.tapped(text.replace(/\bPress R\b/g, 'Tap Recover')));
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
  card.screen(canFill && !installed(), !canFill && !installed() && handheld.matches); card.full(isFull());
  // Held upright there is no room to drive: the page asks to turn the phone (index.html), and everything waits.
  let turned = false;
  const waitUpright = () => { if (upright.matches !== turned) { turned = upright.matches; touch.release(); sound.quiet(turned || editor.active); } return turned; };

  // --- frame loop --------------------------------------------------------------------------
  const IDLE = [0, 0, 0, 0], padKey = (code) => act(code);
  let last = performance.now(), zoneT = 0, roofT = 0;
  let runSaid = '', runT = 0;   // what was said of the last timed run, and for how many seconds that is still news
  let worn = 0, mending = 0, mends = false;   // how worn the truck was after the last frame, all its parts together, for how long a recovery still held it, and whether that one had anything to repair
  let lapsOf = null, lapsSeen = 0;   // the timed run that was looked at last, and how many of its laps were over then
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
      let broke = false;
      for (const e of world.events) {   // what the rules did to this page's truck
        if (e.car !== me) continue;
        if (e.type === 'mod') { mods.noted(e); continue; }   // what the rules of a mod noted is for its page part alone
        if (e.type === 'run') { if (!predictor || !predictor.live) { runSaid = e.run.summary(e.outcome); runT = 4; hud.toast(runSaid, 10); } }   // in a game the server's clock counts
        else if (e.type === 'edge') { at = 0; rig.behind(e.zone.heading); hud.toast(lab ? 'That was the edge of the lab pad. Back at the first start.' : 'That was the edge of the map. Back at base camp.', 4); }
        else if (e.type === 'broke') broke = true;
        if (report && alone) report.event(e);
        mods.tell('event', e);
      }
      world.events.length = 0;
      runT = Math.max(0, runT - dt);
      if (broke) { hud.toast(`${runT > 0 ? `${runSaid} ` : ''}${brokenWords(vehicle.damage)}`, 7); sound.snap(); }   // what breaks right after the finish does not take the time off the dash
      if (world.damage) {
        const D = vehicle.damage, was = worn; worn = D.sum;
        if (worn > was + 0.01 && !broke) sound.hit((worn - was) * 3);
        if (mends && mending > 0 && !vehicle.recovery.wait && mending <= ran + 0.01) hud.toast('Repaired. Drive on.', 2);   // a start ends the wait as well, and has its own to say
        mending = vehicle.recovery.wait;
      }
      loose.update(ran);
      if (report && alone) report.step(ran, driving && (!game || report.drive !== null || fwd > 0 || back > 0));   // whom a game left alone drives on once they touch a pedal
      const c = vehicle.chassis, run = world.runs[me];
      if (run !== lapsOf) { lapsOf = run; lapsSeen = 0; }   // a lap of a race is over: the page sees that by looking at the run, and the rules send nothing new
      if (run && run.laps.length > lapsSeen) { lapsSeen = run.laps.length; if (lapsSeen < run.of) hud.toast(run.lapSummary(lapsSeen), 5); }
      roofT = vehicle.upsideDown ? roofT + dt : 0;
      if (roofT > 2.5) { hud.toast('The truck is on its side or roof. Press R to recover.', 3); roofT = -6; }
      if ((zoneT += dt) > (run ? 0.1 : 0.5)) {
        zoneT = 0;
        hud.zone(run ? `${lab.name} · ${run.label}` : terrain.placeName(c.px, c.pz));
      }
      effects.emit(vehicle, dt); effects.steam(vehicle, dt); for (const v of others.vehicles()) effects.steam(v, dt); effects.update(dt, canvas.clientHeight, atmosphere.sun);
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
    const trucks = [vehicle, ...others.vehicles()];
    atmosphere.update(camera, focus, now, trees.changes); coat.update(terrain, paused || editor.active ? 0 : dt); standOver(trucks, camera.position); if (!paused && !editor.active) tracks.lay(trucks, dt, camera.position); rings.update(terrain, trucks, paused ? 0 : dt, camera.position);
    // From the driver's seat the truck's own dials stand in for those on the page.
    const seated = driving && !editor.active && rig.inCab;
    document.body.classList.toggle('in-cab', seated && hasDials); truck.seated(seated); truck.wreck.onBonnet(driving && !editor.active && rig.onBonnet);
    showTouch();
    hud.update(vehicle, dt); harm.update(vehicle.damage, vehicle.recovery.wait, world.damage && driving && !editor.active);
    lens.among(terrain.trees, focus.x, focus.z, dt);
    if (!workshop.open) { lens.render(scene, camera, driving && !paused && !editor.active ? { dt, vehicles: [vehicle, ...others.vehicles()] } : null, rig.cut); rig.cut = false; }
  }
  // For the console and for tests. world.send({ type: 'transfer', value: '4L' }) is how to change the truck from there.
  window.lowRange = { world, vehicle, terrain, jump, renderer, scene, camera, TRANSFER, editor, others, nature, ground, atmosphere, tracks, coat, mods, predictor, card, lens, get run() { return world.runs[me]; } };
  requestAnimationFrame(frame);
  if (route.has('edit')) openEditor();
  // One press: the main button of the card or of the garage asked for this load ("Load Climbs and drive"), so the driver goes straight to the wheel.
  // The card stays up instead when there is something to read first (staysFor in startCard.js): in an online game it waits for the line's first word.
  if (card.asked) {
    if (line) card.loading('Joining the game');
    const word = line ? await Promise.race([firstWord, new Promise((ok) => { setTimeout(ok, JOIN_WAIT, ''); })]) : '';
    if (card.arrive(word)) {
      begin(card.noted ? card.noted.text : '');
      // On a phone Drive fills the screen by itself. Here nothing was pressed yet, so the first touch at the wheel does, unless it is the full-screen button's own.
      whenPressed((e) => { if (driving && handheld.matches && wantFull && canFill && !installed() && !e.target.closest?.('[data-key="KeyX"]')) setFull(true); return true; });
    }
  }
}

boot().catch((e) => fail('The simulator stopped while starting up.', e));
// An error in a mod ends that mod, not the simulator.
window.addEventListener('error', (e) => { if (!mods.caught(e.filename, e.error || e.message)) fail('The simulator hit an error and stopped.', e.error || e.message, e.filename, e.lineno); });
window.addEventListener('unhandledrejection', (e) => { if (mods.caught(e.reason?.stack, e.reason)) e.preventDefault(); else fault(e.reason); });
