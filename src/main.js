// Low Range: boot, input, cameras, effects and the frame loop.

import * as THREE from '../vendor/three.module.js';
import { Terrain, pause } from './terrain.js';
import { Vehicle } from './physics/vehicle.js';
import { SURFACES, FLUIDS } from './surfaces.js';
import { TRANSFER } from './physics/drivetrain.js';
import { TerrainView } from './render/terrainMesh.js';
import { buildAtmosphere, buildTrees, buildMarkers, Particles } from './render/world.js';
import { TruckView } from './render/truck.js';
import { Hud } from './hud.js';
import { Sound } from './audio.js';
import { snapshotBase, applyEdits, isEmpty, isStale } from './terrainEdit.js';
import { loadEdits } from './editor/store.js';
import { Editor } from './editor/editor.js';
import { buildLab, labDef, newLab, slug, Run, EDGE, SIZES, CELLS, NEW_LAB } from './lab.js';
import { listLabs, loadLab, keepLab, openLab, freeId } from './editor/labs.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const canvas = $('view'), card = $('card'), go = $('go'), edit = $('edit'), bar = $('bar'), status = $('status');

function fail(what, err) {
  console.error(err);
  status.textContent = `${what} Reload the page. If it happens again, use a current Chrome, Edge, Firefox or Safari with hardware acceleration switched on.`;
  $('detail').textContent = String(err && err.message ? err.message : err);
  card.classList.remove('hidden'); card.classList.add('error');
}

const CAMERAS = ['Chase', 'Bonnet', 'Front axle', 'Rear axle', 'Overhead'];

async function boot() {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
  catch (e) { fail('This browser could not start 3D graphics (WebGL).', e); return; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 1, 0.15, 6000);
  const resize = () => { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  window.addEventListener('resize', resize); resize();

  // The address says what to load: #lab=<id> a lab track, nothing the open world; "edit" opens the editor.
  const route = new URLSearchParams(location.hash.slice(1));
  let terrain = null, base = null, terrainNote = '', labSaved = null, labDraft = false, labError = '';
  if (route.get('lab')) {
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
    try {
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

  let saved = window.claude?.hot?.data;
  if (saved && (saved.lab || null) !== (lab ? lab.id : null)) saved = null;   // a position kept from another track means nothing here
  const vehicle = new Vehicle(terrain);
  const start = terrain.zones[0];
  vehicle.reset(saved?.x ?? start.x, saved?.z ?? start.z, saved?.heading ?? start.heading);
  if (saved) {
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
      vehicle.reset(saved.x ?? start.x, saved.z ?? start.z, saved.heading ?? start.heading);
      vehicle.drive.transfer = saved.transfer ?? 1; vehicle.drive.lockF = !!saved.lockF; vehicle.drive.lockR = !!saved.lockR; vehicle.aired = !!saved.aired;
    }
  }
  window.claude?.hot?.snapshot?.(() => ({ x: vehicle.chassis.px, z: vehicle.chassis.pz, heading: vehicle.heading, transfer: vehicle.drive.transfer, lockF: vehicle.drive.lockF, lockR: vehicle.drive.lockR, aired: vehicle.aired, lab: lab ? lab.id : null, state: Array.from(vehicle.getState()) }));

  status.textContent = 'Building the scene';
  const atmosphere = buildAtmosphere(scene, renderer);
  const ground = new TerrainView(terrain, scene, renderer);
  const trees = buildTrees(scene, terrain), markers = buildMarkers(scene, terrain);
  const truck = new TruckView(scene, vehicle);
  const fx = new Particles(scene);
  const hud = new Hud(), sound = new Sound();
  const focus = new THREE.Vector3(vehicle.chassis.px, vehicle.chassis.py, vehicle.chassis.pz);
  for (let i = 0; i < 40; i++) {   // build the ground in view before the first frame
    if (ground.update(focus, 40) === 0) break;
    bar.style.width = `${85 + i}%`; await pause();
  }
  bar.style.width = '100%'; status.textContent = lab ? `Ready: ${lab.name}` : terrainNote ? 'Ready, edited terrain' : 'Ready'; go.disabled = false; edit.disabled = false; go.focus();
  if (lab) {
    const n = terrain.zones.length;
    $('lede').textContent = `Lab track: ${lab.name}. ${lab.tip}`.trim();
    edit.textContent = 'Edit lab'; $('key-edit').textContent = 'edit lab'; $('key-jump').textContent = 'starts';
    $('help-jump').textContent = n > 1 ? `Jump to one of the ${n} starts. A run from a start to its green poles is timed.` : 'Back to the start';
  }

  // --- input -------------------------------------------------------------------------------
  const keys = new Set();
  let driving = false, paused = false, camMode = 0, roofT = 0;
  // On a lab pad, driving from a start to its finish is a timed run.
  let run = null;
  const arm = (zone) => { run = lab && zone && zone.goal ? new Run(zone) : null; };
  if (!saved) arm(start);
  const cam = { yaw: 0.6, pitch: 0.24, dist: 9, heading: vehicle.heading, drag: -10, pos: new THREE.Vector3(), ready: false };
  const jump = (i) => { const z = terrain.zones[i]; if (!z) return; vehicle.reset(z.x, z.z, z.heading); cam.heading = z.heading; cam.yaw = 0; cam.ready = false; arm(z); hud.toast(`${z.name}. ${z.tip}`.trim(), 6); };
  const begin = () => { try { sound.start(); } catch (e) { console.warn('No sound:', e); } card.classList.add('hidden'); driving = true; paused = false; canvas.focus(); if (!cam.started) { cam.started = true; cam.yaw = 0; hud.toast(terrainNote || (lab ? `${terrain.zones[0].name}. ${terrain.zones[0].tip}`.trim() : start.tip), terrainNote ? 9 : 5); } };
  go.addEventListener('click', begin);

  // --- terrain editor ----------------------------------------------------------------------
  const editor = new Editor({
    terrain, base, ground, trees, markers, atmosphere, scene, camera, canvas, hud,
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
      editor.exit();
      const c = vehicle.chassis, lim = terrain.half - 14;
      if (x === null) vehicle.reset(c.px, c.pz, vehicle.heading);
      else vehicle.reset(clamp(x, -lim, lim), clamp(z, -lim, lim), heading);
      cam.heading = vehicle.heading; cam.yaw = 0; cam.ready = false; cam.started = true; run = null;
      sound.quiet(false); begin();
      hud.zone(terrain.placeName(c.px, c.pz));
      hud.toast(x === null ? 'Back in the truck.' : 'Dropped in. Press L to go back to the editor.', 2.5);
    },
  });
  const openEditor = () => {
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
      pick.value = lab ? lab.id : '';
      $('labs').hidden = false;
      if (!labError && !note.textContent) say(labs.length ? (writable ? '' : 'Labs you make here are kept in this browser. Run the simulator with "make dev" to save them into the project.') : 'No lab tracks yet. Run "make starter-labs" in the project folder for the starter set, or make your own with New lab.');
    } catch (e) { console.warn('Lab list not loaded:', e); }
  }
  if (labError) say(labError, true);
  for (const m of SIZES) $('lab-size').append(Object.assign(document.createElement('option'), { value: m, textContent: `${m} m`, selected: m === NEW_LAB.size }));
  for (const c of CELLS) $('lab-cell').append(Object.assign(document.createElement('option'), { value: c, textContent: `${c} m`, selected: c === NEW_LAB.cell }));
  SURFACES.forEach((sf, i) => $('lab-surface').append(Object.assign(document.createElement('option'), { value: i, textContent: sf.name, selected: i === NEW_LAB.surface })));
  $('lab-copy-row').hidden = !lab;
  $('lab-copy').addEventListener('change', (e) => { for (const id of ['lab-size', 'lab-cell', 'lab-surface']) $(id).disabled = e.target.checked; });
  $('lab-load').addEventListener('click', async () => { $('lab-load').disabled = true; await editor.flush(); openLab(pick.value); });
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

  const actions = {
    KeyT() {
      const d = vehicle.drive, next = (d.transfer + 1) % 3;
      if ((next === 2 || d.transfer === 2) && Math.abs(vehicle.speed) > 2.2) { hud.toast('Slow below 8 km/h to shift the transfer case into or out of low range.'); return; }
      d.transfer = next;
      hud.toast(['2H: rear-wheel drive, for tarmac.', '4H: four-wheel drive, front and rear shafts locked together.', '4L: low range, 2.72 times the torque at a crawl.'][next]);
    },
    KeyF() { const d = vehicle.drive; d.lockF = !d.lockF; hud.toast(d.lockF ? (d.transfer === 0 ? 'Front differential locked. It only drives in 4H or 4L.' : 'Front differential locked: both front wheels turn together.') : 'Front differential open.'); },
    KeyG() { const d = vehicle.drive; d.lockR = !d.lockR; hud.toast(d.lockR ? 'Rear differential locked: both rear wheels turn together.' : 'Rear differential open.'); },
    KeyM() { const d = vehicle.drive; d.manual = !d.manual; hud.toast(d.manual ? 'Manual gearbox: E shifts up, Q shifts down, through R, N, 1 to 5.' : 'Automatic gearbox.'); if (!d.manual && d.gear === 0) d.select(1); },
    KeyE() { const d = vehicle.drive; if (d.manual) { if (d.gear === -1 && vehicle.speed < -1) hud.toast('Stop before leaving reverse.'); else d.select(d.gear + 1); } },
    KeyQ() { const d = vehicle.drive; if (d.manual) { if (d.gear === 0 && vehicle.speed > 1) hud.toast('Stop before selecting reverse.'); else d.select(d.gear - 1); } },
    KeyB() { vehicle.aired = !vehicle.aired; hud.toast(vehicle.aired ? 'Tyres aired down to 1.2 bar: longer footprint, more grip on sand, mud and rock.' : 'Tyres back at 2.4 bar road pressure.'); },
    KeyK() { vehicle.abs = !vehicle.abs; hud.toast(vehicle.abs ? 'ABS on (it switches itself off in low range).' : 'ABS off: the wheels can lock.'); },
    KeyC() { camMode = (camMode + 1) % CAMERAS.length; cam.ready = false; hud.toast(`Camera: ${CAMERAS[camMode]}`, 1.5); },
    KeyR() { vehicle.reset(vehicle.chassis.px, vehicle.chassis.pz, vehicle.heading); if (run && run.state === 'running') run.recoveries++; hud.toast('Recovered: back on your wheels.', 2); },
    KeyN() { hud.toast(sound.toggle() ? 'Sound off.' : 'Sound on.', 1.5); },
    KeyP() { paused = !paused; hud.toast(paused ? 'Paused. Press P to carry on.' : 'Running.', paused ? 1e6 : 1.5); },
    KeyH() { if (card.classList.contains('hidden')) { card.classList.remove('hidden'); go.textContent = 'Back to the truck'; driving = false; go.focus(); } else begin(); },
    Escape() { actions.KeyH(); },
  };
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!editor.active && (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) return;   // typing a lab's name, or choosing a track
    if (editor.active) { if (!e.repeat && (e.code === 'KeyL' || e.code === 'Escape')) editor.onDrive(null); return; }   // the editor has its own keys
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'KeyL' && !go.disabled) { openEditor(); return; }
    keys.add(e.code);
    if (e.target === go && (e.code === 'Enter' || e.code === 'Space')) return;
    if (/^Digit\d$/.test(e.code) && driving) { const n = Number(e.code.slice(5)); jump(n === 0 ? 9 : n - 1); return; }
    if (actions[e.code] && (driving || e.code === 'KeyH' || e.code === 'Escape')) actions[e.code]();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());
  let dragging = false;
  canvas.addEventListener('pointerdown', (e) => { if (editor.active) return; dragging = true; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  canvas.addEventListener('pointermove', (e) => { if (!dragging || editor.active) return; cam.yaw -= e.movementX * 0.006; cam.pitch = clamp(cam.pitch + e.movementY * 0.004, -0.12, 1.35); cam.drag = performance.now() / 1000; });
  canvas.addEventListener('wheel', (e) => { if (editor.active) return; e.preventDefault(); cam.dist = clamp(cam.dist * Math.exp(e.deltaY * 0.001), 4.5, 45); }, { passive: false });

  const padPrev = [];
  function readDriver() {
    const k = (a, b) => (keys.has(a) || keys.has(b) ? 1 : 0);
    let fwd = k('KeyW', 'ArrowUp'), back = k('KeyS', 'ArrowDown'), steer = k('KeyA', 'ArrowLeft') - k('KeyD', 'ArrowRight'), hand = keys.has('Space') ? 1 : 0;
    if (keys.has('ShiftLeft') || keys.has('ShiftRight')) { fwd *= 0.35; back *= 0.35; }
    const pad = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p && p.connected) : null;
    if (pad) {
      const ax = pad.axes[0] || 0, b = (i) => pad.buttons[i]?.value || 0;
      if (Math.abs(ax) > 0.08) steer = clamp(steer - Math.sign(ax) * Math.pow(Math.abs(ax), 1.5), -1, 1);
      fwd = Math.max(fwd, b(7)); back = Math.max(back, b(6)); hand = Math.max(hand, b(0));
      [[3, 'KeyT'], [4, 'KeyF'], [5, 'KeyG'], [2, 'KeyC'], [1, 'KeyR']].forEach(([i, code]) => { const on = b(i) > 0.5; if (on && !padPrev[i]) actions[code](); padPrev[i] = on; });
    }
    return [fwd, back, steer, hand];
  }

  // --- effects -----------------------------------------------------------------------------
  const acc = [0, 0, 0, 0], rnd = (a) => (Math.random() - 0.5) * a;
  function effects(dt) {
    const R = vehicle.cfg.tire.radius, c = vehicle.chassis, fxz = [c.r02, c.r22];
    let slide = 0, rough = 0;
    vehicle.wheels.forEach((w, i) => {
      const spin = Math.abs(w.omega) * R, v = Math.abs(w.vLong);
      slide += w.slide; if (w.contact) rough += SURFACES[w.surf].dust * 0.25;
      let rate = 0, kind = 0;   // kind: 1 a splash, 2 clods of what the wheel is sunk in, 3 clods of soft ground
      const F = w.sub > 0.04 ? FLUIDS[w.fluid] : null;
      if (F && F.spray === 'splash') { rate = (v + spin * 0.4) * 9 * Math.min(1, w.sub * 3); kind = 1; }
      else if (F) { rate = spin * 7; kind = 2; }
      else if (w.contact) { const S = SURFACES[w.surf]; rate = S.dust * (w.slide * 9 + v * 0.9); if (S.soft > 0.5 && w.slide > 1.2) { rate += w.slide * 5; kind = 3; } }
      acc[i] = Math.min(acc[i] + rate * dt, 6);
      while (acc[i] >= 1) {
        acc[i] -= 1;
        const back = -Math.sign(w.omega || 1) * Math.min(spin, 9);
        if (kind === 1) fx.emit(w.cx + rnd(0.4), terrain.waterY + 0.05, w.cz + rnd(0.4), rnd(2.5) + fxz[0] * back * 0.3, 1.8 + Math.random() * 2.6 + v * 0.25, rnd(2.5) + fxz[1] * back * 0.3, F.tone[0], F.tone[1], F.tone[2], 0.5, 0.22, 0.8, 0.9, 9.8);
        else if (kind === 2 || (kind === 3 && Math.random() < 0.5)) { const d = kind === 2 ? F.tone : SURFACES[w.surf].dustTone; fx.emit(w.cx + rnd(0.3), w.cy - R * 0.6, w.cz + rnd(0.3), fxz[0] * back * 0.5 + rnd(1.5), 1.5 + Math.random() * 0.45 * spin, fxz[1] * back * 0.5 + rnd(1.5), d[0] * 0.8, d[1] * 0.8, d[2] * 0.8, 0.95, 0.10 + Math.random() * 0.1, 1.1, 0, 9.8); }
        else { const d = SURFACES[w.surf].dustTone; fx.emit(w.px + rnd(0.3), w.py + 0.1, w.pz + rnd(0.3), fxz[0] * back * 0.12 + rnd(0.8), 0.4 + Math.random() * 0.7, fxz[1] * back * 0.12 + rnd(0.8), d[0], d[1], d[2], 0.2, 0.5, 1.5 + Math.random(), 1.5, -0.25); }
      }
    });
    sound.update(vehicle.drive.rpm, vehicle.drive.throttleOut, vehicle.speed, slide, clamp(rough, 0, 1), vehicle.scrape + vehicle.wading * Math.abs(vehicle.speed) * 0.03);
  }

  // --- camera ------------------------------------------------------------------------------
  const tgt = new THREE.Vector3(), want = new THREE.Vector3(), tmp = new Float64Array(3), qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  function placeCamera(dt, now) {
    const c = vehicle.chassis;
    tgt.set(c.px, c.py + 0.75, c.pz);
    if (!driving) cam.yaw += dt * 0.12;   // slow orbit behind the start card
    else if (now - cam.drag > 2.5 && Math.abs(vehicle.speed) > 1.5) cam.yaw *= Math.max(0, 1 - dt * 1.5);
    let dh = vehicle.heading - cam.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    cam.heading += dh * Math.min(1, dt * 3);
    const mode = driving ? camMode : 0;
    camera.fov = mode === 1 ? 72 : 58;
    if (mode === 0 || mode === 4) {
      const pitch = mode === 4 ? 1.25 : cam.pitch, dist = mode === 4 ? Math.max(cam.dist * 2.4, 22) : cam.dist, h = cam.heading + cam.yaw;
      want.set(tgt.x - Math.sin(h) * Math.cos(pitch) * dist, tgt.y + Math.sin(pitch) * dist, tgt.z - Math.cos(h) * Math.cos(pitch) * dist);
      want.y = Math.max(want.y, terrain.heightAt(want.x, want.z) + 0.7);
      if (!cam.ready) { cam.pos.copy(want); cam.ready = true; } else cam.pos.lerp(want, 1 - Math.exp(-dt * 9));
      camera.position.copy(cam.pos); camera.up.set(0, 1, 0); camera.lookAt(tgt);
    } else if (mode === 1) {
      c.toWorld(0, 0.72, 0.78, tmp); camera.position.set(tmp[0], tmp[1], tmp[2]);
      camera.quaternion.set(c.qx, c.qy, c.qz, c.qw).multiply(qY);
    } else {
      const front = mode === 2, b = vehicle.axles[front ? 0 : 1].body;
      c.toWorld(2.7, -0.05, front ? 4.4 : -4.6, tmp);
      camera.position.set(tmp[0], Math.max(tmp[1], terrain.heightAt(tmp[0], tmp[2]) + 0.25), tmp[2]);
      camera.up.set(0, 1, 0); camera.lookAt(b.px, b.py + 0.15, b.pz);
    }
    camera.updateProjectionMatrix();
  }

  // --- frame loop --------------------------------------------------------------------------
  let last = performance.now(), zoneT = 0;
  function frame(nowMs) {
    requestAnimationFrame(frame);
    const now = nowMs / 1000, dt = Math.min((nowMs - last) / 1000, 0.1); last = nowMs;
    if (canvas.width !== Math.round(canvas.clientWidth * renderer.getPixelRatio())) resize();
    if (editor.active) editor.update(dt, now);
    else if (!paused) {
      const [fwd, back, steer, hand] = driving ? readDriver() : [0, 0, 0, 0];
      vehicle.applyDriver(fwd, back, steer, hand, dt);
      vehicle.update(dt);
      const c = vehicle.chassis, lim = terrain.half - (lab ? EDGE : 12);
      if (!Number.isFinite(c.px + c.py + c.pz) || Math.abs(c.px) > lim || Math.abs(c.pz) > lim || c.py < -30) { jump(0); hud.toast(lab ? 'That was the edge of the lab pad. Back at the first start.' : 'That was the edge of the map. Back at base camp.', 4); }
      if (run) { const out = run.update(vehicle, dt); if (out) hud.toast(run.summary(out), 10); }
      roofT = vehicle.upsideDown ? roofT + dt : 0;
      if (roofT > 2.5) { hud.toast('The truck is on its side or roof. Press R to recover.', 3); roofT = -6; }
      if ((zoneT += dt) > (run ? 0.1 : 0.5)) {
        zoneT = 0;
        hud.zone(run ? `${lab.name} · ${run.label}` : terrain.placeName(c.px, c.pz));
      }
      effects(dt); fx.update(dt, canvas.clientHeight);
    }
    truck.update(vehicle.brake > 0.05 || vehicle.hold);
    if (editor.active) focus.copy(editor.target);
    else { placeCamera(paused ? 0 : dt, now); focus.set(vehicle.chassis.px, vehicle.chassis.py, vehicle.chassis.pz); }
    ground.update(camera.position, 4, editor.active ? editor.focus : null);
    atmosphere.update(camera, focus, now);
    hud.update(vehicle, dt);
    renderer.render(scene, camera);
  }
  window.lowRange = { vehicle, terrain, jump, renderer, scene, camera, TRANSFER, editor, get run() { return run; } };   // for the console and for tests
  requestAnimationFrame(frame);
  if (route.has('edit')) openEditor();
}

boot().catch((e) => fail('The simulator stopped while starting up.', e));
window.addEventListener('error', (e) => fail('The simulator hit an error and stopped.', e.error || e.message));
