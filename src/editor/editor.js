// The terrain editor: a free camera over the world, brushes that reshape the ground the truck drives on,
// undo, a map, and saving. It works on the live terrain, so "Drive here" needs no reload.

import * as THREE from '../../vendor/three.module.js';
import { simplex } from '../terrain.js';
import { SURFACES, GROUND_SURFACES, RUTS, FLUIDS } from '../surfaces.js';
import { PROPS, PROP, MIXED, sizeOf } from '../props.js';
import { HEAP } from '../lying.js';
import * as E from '../terrainEdit.js';
import * as W from '../poolEdit.js';
import { History } from './history.js';
import { Fingers, inFingers } from './fingers.js';
import { saveEdits, clearEdits, toFile, toJsonText, fromFile, saveDraft, clearDraft, loadFirst } from './store.js';
import { askServer, saveToProject } from './labs.js';
import { forPlayers, labDef, labZones, labToText, labFromText, unpack, MAX_STARTS } from '../lab.js';
import { roadless, lapless, BESIDE } from '../lanes.js';
import { TONES } from '../render/terrainMesh.js';
import { drawGround, onMap, traceRoad } from '../render/groundMap.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const radio = (onclick, ...kids) => { const b = el('button', { type: 'button', onclick }, ...kids); b.setAttribute('role', 'radio'); return b; };

// uses: which sliders the tool reads. s strength, e edge.
const TOOLS = [
  { id: 'raise', name: 'Raise', uses: 'se', hint: 'Drag to lift the ground. Hold Shift to dig instead.' },
  { id: 'lower', name: 'Lower', uses: 'se', hint: 'Drag to dig. Anything below 0 m fills with water. Hold Shift to lift instead.' },
  { id: 'smooth', name: 'Smooth', uses: 'se', hint: 'Drag to round off edges and bumps.' },
  { id: 'flatten', name: 'Flatten', uses: 'se', hint: 'Drag to level the ground to the height where the stroke starts.' },
  { id: 'ramp', name: 'Ramp', uses: 'e', hint: 'Drag from the foot to the top. The strip between is graded evenly, as wide as the brush.' },
  { id: 'roughen', name: 'Roughen', uses: 'se', hint: 'Drag to add lumps and hollows. Small features make rocks, large ones make swells.' },
  { id: 'paint', name: 'Surface', uses: '', hint: 'Drag to change what the ground is made of: grip and sinkage follow. Shift-click picks up the surface under the cursor.' },
  { id: 'objects', name: 'Objects', uses: 's', hint: 'Drag to plant; Density sets how thickly. Hold Shift to clear.' },
  { id: 'mud', name: 'Mud pit', uses: 's', hint: 'Click to dig a pit of deep mud the size of the brush; strength sets its depth. Shift-click drains a pit.' },
  { id: 'block', name: 'Block', uses: 's', hint: 'Drag along the block: as wide as the brush, level on top, the set height above where the drag starts. Shift digs a trench.' },
  { id: 'ruts', name: 'Ruts', uses: 's', hint: 'Drag along the road: two wheel ruts follow, as deep as each surface wears. Start on a road to carry it on. Shift fills ruts in.' },
  { id: 'water', name: 'Water', uses: '', hint: '' },
];
// What the Ruts tool lays: ruts, ruts with mud in them, or only the mud, into ruts that are there already.
const MUD_MODES = [
  { name: 'Dry', hint: '' },
  { name: 'Muddy', hint: 'Drag along the road: two wheel ruts follow, with mud in them. Depth and slipperiness are the average: both change from patch to patch. Shift fills ruts in.' },
  { name: 'Mud only', hint: 'Drag over ruts to put mud in them. Depth and slipperiness are the average: both change from patch to patch. Shift drains the mud and leaves the ruts.' },
];
// The Water tool: into a hollow that is there, or into a basin of its own.
const WATER_MODES = [
  { name: 'Fill', hint: 'Click in a hollow to fill it up to the ring, or to its brim if it is narrower. Drag to fill every hollow under the brush to its brim. For less water, set Depth to the most you want over the lowest point. Shift-click drains a pool.' },
  { name: 'Pool', hint: 'Click to dig a basin with a level rim and fill it: the water reaches the ring, and Depth is in the middle. Shift-click drains a pool; its basin stays.' },
];
// What the button for the opposite, which is Shift on the keyboard, says for each tool that has one (_opposite).
const OPPOSITE = { raise: 'Dig', lower: 'Lift', paint: 'Pick up', objects: 'Clear', mud: 'Drain', block: 'Trench', ruts: 'Fill in', water: 'Drain' };
const KEYS = '1234567890-=';   // the key of each tool, in order; the last two by where they are, right of the 0
// What the Objects tool puts down: each kind in props.js, with a mix of the trees after the trees.
const KINDS = PROPS.flatMap((p, kind) => (p.old ? [] : [{ kind, name: p.name }, ...(kind === PROP.BROADLEAF ? [{ kind: MIXED, name: 'Mixed' }] : [])]));
// What lies on the ground can be put down one by one, each of the size and the way it should have, or scattered.
const LAY_MODES = ['One at a time', 'Scatter'];
const LAY_HINTS = {
  log: 'Drag from one end of the log to the other, or click for one as long as the slider says. Shift-click takes one away.',
  one: 'Click to put one down, or drag to turn it. Shift-click takes one away.',
  scatter: 'Drag to scatter them, from a third of the size set below up to all of it. Hold Shift to clear.',
};
const MAP = 256;
const CLEAR = 0.3;   // how near the pointer a rock or a log has to be for Shift-click to take it away, metres
// Laying a road, metres: how close to a road a stroke must start or stop to join it, how far the road trails
// the pointer, and the spacing of its points. LEAD and BACK are counts of points: how much of a road comes
// along when it is carried on, and how far back the ruts are worn again as the line grows.
const SNAP = 3, LEASH = 2, STEP = 1, LEAD = 8, BACK = 8;

// What the maker of a start with laps has to do where its race cannot be laid (lapless in lanes.js)
const LAPLESS = `laps need a closed road. Lay the road with the Ruts tool (-) so that its end meets its beginning, put the start and its finish on it, the finish a few metres behind the start, and see that the start says "follow": true in the lab's file.`;

export class Editor {
  /**
   * @param {object} o terrain, base (snapshot of the generated world), ground (TerrainView), trees, markers,
   *   atmosphere, scene, camera, canvas, hud, touching() (whether this user has the fingers on the screen), truckAt() -> [x, z], onDrive(x, z, heading) (x is null for "back to where the truck was").
   *   On a lab pad also: saved (the lab as it is in the project, or null), draft (true when what is shown is this
   *   browser's unsaved version), onLabs() (the list of labs changed), onOpenLab(def) (a lab file was imported)
   */
  constructor(o) {
    Object.assign(this, o);
    this.active = false;
    this.history = new History(this.terrain);
    this.noise = simplex(4242);
    this.lab = this.terrain.lab;
    // Brush radius, metres. A lab is for obstacles with exact sizes, so its brush goes down to a couple of grid cells.
    this.things = new Map();   // the size picked for each kind that lies on the ground: [r, h]
    this.sizes = this.lab ? { lo: 0.4, hi: Math.min(80, this.terrain.half * 0.6) } : { lo: 1, hi: 80 };
    this.metaDirty = false; this.atSaved = false; this.saveJob = null;
    this.tool = 0; this.size = this.lab ? 2 : 8; this.strength = 0.5; this.hard = 0.4;
    this.surface = 3; this.feature = 2; this.kind = MIXED; this.layMode = 0; this.laying = null; this.mudMode = 0; this.mud = { depth: 0.12, thin: 0.6 }; this.level = 0; this.lock = false;
    this.waterMode = 0; this.water = { depth: [W.FULL, 0.4], mud: 0 }; this.pour = null; this.still = null; this.came = null; this.dry = null;   // depth: for each way of working. pour: a stroke that fills. still: where the last click was, { hit, px, py, view }. came: what the last one came to, { text, x, z }. dry: the nearest pool without water
    this.cam = { x: 0, z: 0, y: 10, yaw: 0, pitch: 0.75, dist: 70 };
    this.target = new THREE.Vector3(); this.hit = null; this.over = false; this.px = 0; this.py = 0;
    this.drag = null; this.pointer = 0; this.stroke = null; this.rampFrom = null; this.road = null; this.snap = null; this.shift = false; this.turned = false; this.look = false; this.hand = false; this.rest = null; this.keys = new Set();   // turned: the opposite is switched on. look: one finger looks round. rest: where a finger last worked
    this.saveAt = 0; this.saving = false; this.mapT = 0; this.readT = 0;
    this._b = new Float64Array(3);
    this.ray = { o: new THREE.Vector3(), d: new THREE.Vector3() };
    this.mapBase = el('canvas', { width: MAP, height: MAP });
    // Hosted as a Claude artifact the page runs in a frame that may not start downloads. There it saves files
    // through the platform's save service, if the artifact has one; Export stays hidden until that answers.
    const use = window.claude?.use;
    this.hosted = typeof use === 'function' || window.self !== window.top;
    this.downloads = typeof use === 'function' ? Promise.resolve().then(() => window.claude.use('downloads')).catch(() => null) : Promise.resolve(null);
    this.lost = [];   // the timed lanes whose start follows a road that does not lead to the finish (_marks)
    this.once = [];   // those whose start says how many laps, and that are timed once all the same
    this._dom(); this._events();
    if (this.hosted) { $('ed-export').hidden = true; this.downloads.then((d) => { $('ed-export').hidden = !d; }); }
    if (this.lab) this._saved(this.draft ? 'saved' : this.saved ? 'project' : 'none');
    else this._saved(E.isEmpty(E.collectEdits(this.terrain, this.base)) ? 'none' : 'saved');
  }

  // --- in and out --------------------------------------------------------------------------------

  enter(x, z, heading) {
    if (this.active) return;
    this.active = true;
    this.trees.prepare?.();
    Object.assign(this.cam, { x, z, y: this.terrain.heightAt(x, z), yaw: heading, pitch: 0.75, dist: this.lab ? 40 : 70 });
    this.fog0 = this.scene.fog.density;
    document.body.classList.add('editing'); this.root.hidden = false;
    this.hud.zone(this.lab ? `Lab editor · ${this.lab.name}` : 'Terrain editor');
    this._overlay(); this._tool(this.tool); this._buttons(); this._drawMap();
    this.lost = []; this._marks();   // said again to whoever comes back
    this.canvas.focus();
  }

  /** Leave the editor. Returns after any open stroke is closed and the camera overlays are off. */
  exit() {
    if (!this.active) return;
    this.fingers.lose(); this._endStroke(true); this._lookRound(false); this.rest = null;
    this.active = false; this.drag = null; this.keys.clear(); this.hit = null;
    document.body.classList.remove('editing'); this.root.hidden = true;
    this.scene.fog.density = this.fog0; this.atmosphere.shadowSpan(26);
    this.ground.overlay.uEd.value.set(0, 0, 0);
    if (this.saveAt) this._save();
  }

  /** Write whatever is not saved yet. Await it before the page is left. */
  async flush() {
    this._endStroke(true);
    if (this.saveJob) await this.saveJob;
    if (this.saveAt) await this._save();
  }

  // --- every frame -------------------------------------------------------------------------------

  update(dt, now) {
    const c = this.cam, k = this.keys;
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), speed = c.dist * 0.9 * dt * (k.has('ShiftLeft') || k.has('ShiftRight') ? 2.5 : 1);
    const ahead = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const left = (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) - (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0);
    c.x += (fx * ahead + fz * left) * speed; c.z += (fz * ahead - fx * left) * speed;
    c.yaw += ((k.has('KeyQ') ? 1 : 0) - (k.has('KeyE') ? 1 : 0)) * dt * 1.4;
    this.fingers.tick(now);
    if (!!this.touching?.() !== this.hand) { this.hand = !this.hand; this._hint(); }
    this._place(dt);
    if (this.over && !this.drag || this.drag === 'tool') this.hit = this._aim(); else if (!this.drag) this.hit = this.hand ? this._resting() : null;
    if (this.stroke) this._applyStroke(dt);
    if (this.road) this._layRoad(false);
    if (this.laying) this._layThing();
    if (this.pour) this._pour();
    // Where a road laid from here would join one that is already there.
    this.snap = this.hit && !this.drag && !this.shift && this._laysRoad() ? E.nearRoad(this.terrain, this.hit.x, this.hit.z, SNAP) : null;
    this._overlay();
    this.scene.fog.density = Math.min(this.fog0, 0.45 / c.dist);
    this.atmosphere.shadowSpan(clamp(c.dist * 0.9, 26, 170));
    if ((this.readT -= dt) <= 0) { this.readT = 0.08; this._readout(); }
    if ((this.mapT -= dt) <= 0) { this.mapT = 0.1; this._drawMarks(); }
    if (this.saveAt && now > this.saveAt && !this.stroke && !this.saving) this._save();
  }

  /** The point that should be drawn in full detail: under the cursor, else the camera's target. */
  get focus() { return this.hit || this.target; }

  _place(dt) {
    const c = this.cam, t = this.terrain, lim = t.half - 2;
    c.x = clamp(c.x, -lim, lim); c.z = clamp(c.z, -lim, lim);
    c.y += (Math.max(t.heightAt(c.x, c.z), t.waterY, t.poolLevel(c.x, c.z)) - c.y) * Math.min(1, dt * 8);
    this.target.set(c.x, c.y, c.z);
    const cp = Math.cos(c.pitch), cam = this.camera;
    const px = c.x - Math.sin(c.yaw) * cp * c.dist, pz = c.z - Math.cos(c.yaw) * cp * c.dist;
    cam.position.set(px, Math.max(c.y + Math.sin(c.pitch) * c.dist, Math.max(t.heightAt(px, pz), t.poolLevel(px, pz)) + 1.5), pz);   // never under the water of a pool, which is not seen from there
    cam.up.set(0, 1, 0); cam.fov = 58; cam.lookAt(this.target); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  }

  /** The height of the ground without what lies on it: the brushes work on that, and a log being laid must not lift the pointer. */
  _bare(x, z) { this.terrain.bare(x, z, this._b); return this._b[0]; }

  /** Where the pointer's ray meets the ground, or null. */
  _pick(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect(), t = this.terrain, { o, d } = this.ray;
    o.copy(this.camera.position);
    d.set(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2, 0.5).unproject(this.camera).sub(o).normalize();
    let s = 0, prev = 0;
    for (let i = 0; i < 600 && s < 4000; i++) {
      const x = o.x + d.x * s, y = o.y + d.y * s, z = o.z + d.z * s;
      // Off the map there is nothing to hit. A lab pad is small enough for the camera to stand outside it, looking in.
      if (Math.abs(x) > t.half || Math.abs(z) > t.half) { if (d.y >= 0 || (s > 10 && !this.lab)) return null; }
      const gap = y - this._bare(x, z);
      if (gap <= 0) {
        let a = prev, b = s;
        for (let j = 0; j < 12; j++) { const m = (a + b) / 2; if (o.y + d.y * m - this._bare(o.x + d.x * m, o.z + d.z * m) > 0) a = m; else b = m; }
        const hx = o.x + d.x * b, hz = o.z + d.z * b;
        if (Math.abs(hx) > t.half || Math.abs(hz) > t.half) return null;   // the level ground round a lab pad is not part of it
        return { x: hx, z: hz, y: this._bare(hx, hz) };
      }
      if (d.y >= 0 && y > 280) return null;
      prev = s; s += clamp(gap * 0.5, 0.25, 25);
    }
    return null;
  }

  /**
   * Where the brush is. After a click of the Water tool that is where the click was, until the pointer or the view is moved: the view rises with
   * the water and the ground sinks under a new pool, and the ring would slide away from the water that has just come up to it.
   */
  _aim() {
    const S = this.still;
    if (S && Math.hypot(this.px - S.px, this.py - S.py) < 6 && this._view() === S.view) return S.hit;
    this.still = null;
    return this._pick(this.px, this.py);
  }

  /** Where the ring is while no finger is on the ground: where one last worked, and once the view has moved in its middle. So the sliders still show what they do. */
  _resting() { const c = this.cam; return this.rest?.view === this._view() ? this.rest.hit : { x: c.x, z: c.z, y: this._bare(c.x, c.z) }; }

  /** What the user has set the view to, to tell whether it is still the same. */
  _view() { const c = this.cam; return `${c.x} ${c.z} ${c.yaw} ${c.pitch} ${c.dist}`; }

  _overlay() {
    const u = this.ground.overlay, h = this.hit, tool = TOOLS[this.tool], soft = tool.uses.includes('e');
    // A road is as wide as the truck's track makes it, whatever the brush size; the brush is for filling ruts in.
    const size = this._laysRoad() && !this.shift && !this.stroke ? E.roadReach(this.terrain) : this._single() ? (this.shift ? CLEAR : PROPS[this.kind].long ? Math.max(CLEAR, this._thing()[1]) : this._thing()[0]) : this.size, f = this.rampFrom || this.snap || this.dry;
    u.uEd.value.set($('ed-contours').checked ? 1 : 0, $('ed-steep').checked ? 1 : 0, h || f ? 1 : 0);
    if (h) u.uBrush.value.set(h.x, h.z, size, size * (soft ? Math.min(this.hard, 0.98) : 0.98)); else u.uBrush.value.set(1e6, 1e6, 1, 0.5);
    if (f) u.uMark.value.set(f.x, f.z, size); else u.uMark.value.set(0, 0, 0);
    u.uBrushCol.value.set(this.shift && 'raise lower objects mud paint block ruts water'.includes(tool.id) ? 0xff5a36 : 0xffb320);
  }

  // --- strokes -----------------------------------------------------------------------------------

  _startStroke() {
    const h = this.hit, t = this.terrain, tool = TOOLS[this.tool].id;
    if (!h) return;
    if (tool === 'paint' && this.shift) { this._surface(t.bareSurface(h.x, h.z)); if (this.turned) this._turn(false); return; }
    if (tool === 'mud') {
      this.history.begin('Mud pit');
      if (this.shift) { if (!E.removeMudPit(t, h.x, h.z)) this.hud.toast('There is no mud pit under the cursor to drain.', 2.5); }
      else {
        const rc = E.brushRect(t, h.x, h.z, this.size * 1.5);
        this.history.touch(rc); E.digMudPit(t, h.x, h.z, this.size, 0.25 + 0.75 * this.strength); this.ground.invalidate(rc);
        if (rc) E.pruneRoads(t, rc);
      }
      this._finish(this.history.commit());
      return;
    }
    if (tool === 'water') { this._startWater(h); return; }
    if (this._single()) {
      this.history.begin('Objects');
      if (this.shift) {
        if (!E.removeTrees(t, h.x, h.z, CLEAR)) { this.history.cancel(); this.hud.toast('There is nothing under the cursor to take away.', 2.5); return; }
        this._finish(this.history.commit()); return;
      }
      this.laying = { x: h.x, z: h.z, trees: t.trees, edited: t.treesEdited, look: Math.random() * PROPS[this.kind].looks, at: '' };
      this._layThing(); return;
    }
    if (tool === 'ramp' || tool === 'block') { this.rampFrom = { x: h.x, z: h.z, y: h.y }; return; }
    if (this._laysRoad() && !this.shift) { this._startRoad(h); return; }
    if (tool === 'flatten') { if (!this.lock) this.level = h.y; $('ed-level').textContent = `${this.level.toFixed(2)} m`; }
    this.history.begin(TOOLS[this.tool].name);
    this.stroke = { x: h.x, z: h.z, acc: 0, trees: false, mud: 0 };
  }

  _applyStroke(dt) {
    const s = this.stroke, h = this.hit;
    if (!h) return;
    const steps = clamp(Math.ceil(Math.hypot(h.x - s.x, h.z - s.z) / (this.size * 0.35)), 1, 8);
    let all = null;
    for (let i = 1; i <= steps; i++) {
      const rc = this._dab(s.x + (h.x - s.x) * i / steps, s.z + (h.z - s.z) * i / steps, dt / steps);
      if (rc) all = all ? [Math.min(all[0], rc[0]), Math.min(all[1], rc[1]), Math.max(all[2], rc[2]), Math.max(all[3], rc[3])] : rc;
    }
    s.x = h.x; s.z = h.z;
    if (all) this.ground.invalidate(all);
    if (s.trees) { s.trees = false; this.trees.refresh(); }
  }

  _dab(x, z, dt) {
    const t = this.terrain, r = this.size, hard = this.hard, p = this.strength, tool = TOOLS[this.tool].id, s = this.stroke;
    if (tool === 'objects') {
      const sizes = this._scatterSizes(), wide = sizes ? Math.max(0.3, 2 * (sizes.r[0] + sizes.r[1])) : 0;   // small rocks come thicker than large ones, and both far thicker than trees
      s.acc += dt * Math.min(220, Math.PI * r * r * (sizes ? (0.05 + 1.6 * p * p) / (wide * wide) : 0.004 + 0.07 * p * p));
      const n = Math.floor(s.acc); s.acc -= n;
      if (this.shift) { if (E.removeTrees(t, x, z, r)) s.trees = true; } else if (n && E.plantTrees(t, x, z, r, n, this.kind, Math.random, sizes)) s.trees = true;
      return null;
    }
    const rc = E.brushRect(t, x, z, r);
    if (!rc) return null;
    this.history.touch(rc);
    if (tool === 'raise' || tool === 'lower') E.raise(t, x, z, r, hard, (0.15 + 12 * p * p) * dt * ((tool === 'raise') !== this.shift ? 1 : -1));
    else if (tool === 'smooth') E.smoothen(t, x, z, r, hard, 1 - Math.exp(-dt * (1 + 14 * p)));
    else if (tool === 'flatten') E.flatten(t, x, z, r, hard, this.level, 1 - Math.exp(-dt * (1.5 + 20 * p)));
    else if (tool === 'roughen') E.roughen(t, x, z, r, hard, (0.1 + 2.4 * p * p) * dt, this.feature, this.noise);
    else if (tool === 'paint') E.paint(t, x, z, r, this.surface);
    else if (tool === 'ruts' && this.mudMode === 2) s.mud += this.shift ? E.drainMud(t, x, z, r) : E.layMud(t, x, z, r, this.mud);
    else if (tool === 'ruts') E.fillRuts(t, x, z, r);   // only a Shift stroke comes here: laying is _layRoad
    return rc;
  }

  // --- water -------------------------------------------------------------------------------------
  // What a click and a drag do to the ground is in poolEdit.js. A stroke that fills is a click until the pointer has moved a little.

  /** What the Depth slider goes through, for each way of working. */
  _depths() { return this.waterMode === 0 ? W.FILL_DEPTHS : W.DEPTHS; }

  _startWater(h) {
    const t = this.terrain, H = this.history, say = (text) => { this.came = { text, x: h.x, z: h.z }; }, depth = this.water.depth[this.waterMode];
    this.came = null;
    if (!this.shift && this.waterMode === 0) { H.begin('Water'); this.pour = { hit: h, x: h.x, z: h.z, px: this.px, py: this.py, moved: false, on: W.newPour(t), told: false }; return; }
    H.begin(this.shift ? 'Drain' : 'Pool');
    if (this.shift) {
      const wet = t.poolAt(h.x, h.z) !== 0, n = t.pools.length;
      if (!E.drainPool(t, h.x, h.z, wet ? 0 : this.size)) { H.cancel(); this.hud.toast(t.heightAt(h.x, h.z) < t.waterY ? 'The water at 0 m cannot be drained. Raise the ground out of it.' : 'There is no pool under the pointer to drain.', 3); return; }
      const gone = n - t.pools.length;
      this._finish(H.commit()); say(wet ? 'Drained.' : `Took out ${gone === 1 ? 'a pool' : `${gone} pools`} that held no water.`); return;
    }
    H.touch(E.brushRect(t, h.x, h.z, 1.5 * (this.size + t.cell)));
    const { rect, why } = W.digAt(t, h.x, h.z, this.size, depth, this.water.mud);
    if (why) { H.cancel(); if (why === 'full') this.hud.toast(W.fullText(t), 7); else say(W.NONE[why]); return; }
    E.pruneRoads(t, rect); this.ground.invalidate(rect);
    this._finish(H.commit()); say(W.waterText(t, t.pools.slice(-1)));
    this.still = { hit: h, px: this.px, py: this.py, view: this._view() };
  }

  /** Fill the hollows that the brush has come to. */
  _pour() {
    const P = this.pour, h = this.hit, t = this.terrain;
    if (!h || (!P.moved && Math.hypot(this.px - P.px, this.py - P.py) < 6) || (P.moved && h.x === P.x && h.z === P.z)) return;
    P.moved = true;
    W.fillAlong(t, P.x, P.z, h.x, h.z, this.size, this.water.depth[0], P.on);
    P.x = h.x; P.z = h.z;
    if (P.on.full && !P.told) { P.told = true; this.hud.toast(W.fullText(t), 7); }
  }

  /** The stroke that fills is over. A click fills the one hollow under the pointer. */
  _closePour(cancel) {
    const P = this.pour, t = this.terrain;
    let text = '';
    if (!cancel) this._pour();
    this.pour = null;
    if (!P.moved && !cancel) {
      const { pool, limit, why } = W.fillAt(t, P.x, P.z, this.water.depth[0], this.size);
      if (why === 'full') this.hud.toast(W.fullText(t), 7); else text = why ? W.NONE[why] : W.waterText(t, [pool], limit);
    } else if (P.moved) { const full = this.water.depth[0] === W.FULL; text = W.waterText(t, [...P.on.pools], full ? 'brims' : null) || W.NONE[P.on.mud ? 'mud' : full ? 'brims' : 'none']; }
    const entry = this.history.commit();
    if (entry) this._finish(entry);
    if (!P.moved && !cancel) this.still = { hit: P.hit, px: P.px, py: P.py, view: this._view() };
    if (text) this.came = { text, x: P.x, z: P.z };
  }

  /** The line of the readout on the water: what the last stroke came to while the pointer is about there, or the pool under it, or where one without water is. */
  _waterLine() {
    const t = this.terrain, h = this.hit, C = this.came;
    if (this.pour?.moved) return W.waterText(t, [...this.pour.on.pools]);
    if (C && (!h || Math.hypot(h.x - C.x, h.z - C.z) <= Math.max(1, this.size))) return C.text;
    const id = h ? t.poolAt(h.x, h.z) : 0;
    if (id !== 0) { if (this.wet?.on !== t.pooled || this.wet.id !== id) this.wet = { on: t.pooled, id, text: W.waterText(t, [h]) }; return this.wet.text; }
    if (!this.dry) return '';
    const n = W.dryPools(t).length;
    return h && Math.hypot(this.dry.x - h.x, this.dry.z - h.z) <= this.size ? 'A pool that holds no water has its place here. Shift-click takes it out.' : `${n === 1 ? 'One pool holds' : `${n} pools hold`} no water now. The second ring shows ${n === 1 ? 'where it is' : 'the nearest'}.`;
  }

  // --- what lies on the ground -------------------------------------------------------------------

  /** Whether the tool in hand puts down rocks, logs and the like one by one. */
  _single() { return TOOLS[this.tool].id === 'objects' && this.layMode === 0 && !!PROPS[this.kind]?.lies; }

  /** The size set for the kind in hand, as it may have it: [r, h]. */
  _thing() { const p = PROPS[this.kind], [r, h] = this.things.get(this.kind) || [p.r[0] + p.r[1] / 2, p.h[0] + p.h[1] / 2]; return sizeOf(p, r, h); }

  /** What plantTrees scatters of the kind in hand: from a third of the size set up to all of it. null for what stands. */
  _scatterSizes() {
    const p = PROPS[this.kind];
    if (!p?.lies) return null;
    const [r, h] = this._thing(), r0 = Math.max(p.size.r[0], r / 3), h0 = Math.max(p.size.h[0], h / 3);
    return { r: [r0, Math.max(0, r - r0)], h: [h0, Math.max(0, h - h0)] };
  }

  /** Put the thing in hand down where the stroke has got to, in place of where it was a moment ago. */
  _layThing() {
    const L = this.laying, h = this.hit, t = this.terrain, [r, tall] = this._thing();
    if (!h) return;
    const at = E.aimThing(this.kind, L.x, L.z, h.x, h.z, { r, h: tall, heading: this.cam.yaw, look: L.look }), key = at.map((v) => v.toFixed(2)).join();
    if (key === L.at) return;
    L.at = key; t.trees = L.trees; L.thing = E.layThing(t, this.kind, ...at);
    if (!L.thing) t.indexTrees();   // off the map
    this.trees.refresh();
  }

  /** The stroke is over: keep what it put down, or with `cancel` take it away again. */
  _closeThing(cancel) {
    const L = this.laying, t = this.terrain;
    if (!cancel) this._layThing();
    this.laying = null;
    if (!cancel && L.thing) {
      if (PROPS[this.kind].long) { this.things.set(this.kind, [L.thing.r, L.thing.h]); this._labels(); }   // the next click gives one as long
      this._finish(this.history.commit());
      if (t.heaped) this.hud.toast(`More than ${HEAP} things lie on one spot, and the truck does not feel the last of them. Take some out.`, 6);
      return;
    }
    t.trees = L.trees; t.treesEdited = L.edited; t.indexTrees(); this.trees.refresh(); this.history.cancel();
    if (!cancel) this.hud.toast('That is too close to the edge of the map. Put it further in.', 3);
  }

  /** What a thing is called with its size, as the readout says it. */
  _sizeText(kind, r, h) {
    const p = PROPS[kind], cm = Math.round(h * 100), m = (2 * r).toFixed(1);
    return p.long ? `${p.name} ${m} m long, ${cm} cm thick` : `${p.name} ${m} m wide, ${cm} cm high`;
  }

  // --- roads -------------------------------------------------------------------------------------
  // A road is one line. It trails the pointer on a short leash, which irons the wobble of the hand out of it,
  // and a point, once put down, stays put: so the ruts can be worn in while the line is still growing.

  /** Whether a stroke of the tool in hand lays a road, rather than working on the ruts under the brush. */
  _laysRoad() { return TOOLS[this.tool].id === 'ruts' && this.mudMode !== 2; }

  /** How worn the Ruts tool makes a road, 0 .. 1. */
  _wear() { return 0.1 + 0.9 * this.strength; }

  _startRoad(h) {
    const t = this.terrain, onto = E.nearRoad(t, h.x, h.z, SNAP);
    let pts = [[h.x, h.z]];
    if (onto && onto.end) { const P = t.roads[onto.road]; pts = onto.end > 0 ? P.slice(-LEAD) : P.slice(0, LEAD).reverse(); }   // carried on: the road's last stretch comes along, so the join wears as one line
    else if (onto) pts = [[onto.x, onto.z]];   // branches off the side of a road
    this.road = { pts, lead: pts.length, onto, laid: 0, worn: 0, wear: this._wear(), mud: this.mudMode === 1 ? { ...this.mud } : null, muddied: 0 };
    this.history.begin('Ruts');
  }

  /** Bring the road up to the pointer and wear its ruts in. `done`: the pointer was let go. */
  _layRoad(done) {
    const R = this.road, h = this.hit, t = this.terrain, pts = R.pts;
    for (let i = 0; h && i < 4000; i++) {
      const last = pts[pts.length - 1], dx = h.x - last[0], dz = h.z - last[1], d = Math.hypot(dx, dz);
      if (d < (done ? STEP / 2 : LEASH)) break;
      const k = Math.min(STEP, d) / d;
      pts.push([last[0] + dx * k, last[1] + dz * k]);
    }
    const n = pts.length;
    if (n < 2 || (n === R.laid && !done)) return;
    // A road let go on another one joins it. If that is the other road's end, its last stretch is worn again with this line.
    let path = pts, join = null;
    if (done && n > R.lead) {
      const start = pts[R.lead - 1], last = pts[n - 1];
      join = E.nearRoad(t, last[0], last[1], SNAP);
      if (join && Math.hypot(join.x - start[0], join.z - start[1]) < 3 * SNAP) join = null;   // that is where this road came from
      if (join) {
        if (Math.hypot(join.x - last[0], join.z - last[1]) > 0.3) pts.push([join.x, join.z]);
        const P = t.roads[join.road];
        path = join.end ? pts.concat(join.end < 0 ? P.slice(1, LEAD) : P.slice(-LEAD, -1).reverse()) : pts;
      }
    }
    const from = Math.max(0, R.laid - BACK), rc = E.pathRect(t, path, from);
    if (rc) {
      this.history.touch(rc);
      R.worn += E.ruts(t, path, R.wear, { from, fade: [!R.onto, !join] });
      if (R.mud) R.muddied += E.layMudAlong(t, path, R.mud, from);
      this.ground.invalidate(rc);
    }
    R.laid = pts.length;
  }

  /** The stroke that laid a road is over: keep its centre line, or say why nothing came of it. */
  _closeRoad() {
    const R = this.road, t = this.terrain, carried = R.onto && R.onto.end, own = carried ? R.pts.slice(R.lead) : R.pts;
    this.road = null;
    if (R.worn > 0 && own.length > (carried ? 0 : 1)) { E.addRoad(t, own, carried ? R.onto : null); this._finish(this.history.commit()); return; }
    if (R.muddied > 0) { this._finish(this.history.commit()); return; }   // mud laid into ruts that were there already
    this.history.cancel();
    if (R.pts.length - R.lead < 1) this.hud.toast('Drag along the road to lay its ruts: they follow the pointer.', 4);
    else if (own.every((p) => !(RUTS[t.bareSurface(p[0], p[1])].depth > 0))) this.hud.toast('Rock does not rut. Paint the road with a softer surface first (tool 7), then lay the ruts.', 6);
    else this.hud.toast('The ruts here are already worn at least this much. Raise Wear to deepen them, or hold Shift and drag to fill them in.', 6);
  }

  _endStroke(cancelRamp = false) {
    const f = this.rampFrom, h = this.hit, t = this.terrain;
    if (f) {
      this.rampFrom = null;
      const block = TOOLS[this.tool].id === 'block';
      if (!cancelRamp && h && Math.hypot(h.x - f.x, h.z - f.z) > (block ? t.cell : 1)) {
        const rc = E.segmentRect(t, f.x, f.z, h.x, h.z, this.size);
        this.history.begin(block ? 'Block' : 'Ramp'); this.history.touch(rc);
        if (block) E.block(t, f.x, f.z, h.x, h.z, this.size * 2, f.y + (this.shift ? -1 : 1) * this._blockHeight());
        else E.ramp(t, f.x, f.z, f.y, h.x, h.z, h.y, this.size * 2, this.hard);
        if (rc) this.ground.invalidate(rc);
        this._finish(this.history.commit());
      }
    }
    if (this.road) { if (!cancelRamp) this._layRoad(true); this._closeRoad(); }
    if (this.laying) this._closeThing(cancelRamp);
    if (this.pour) this._closePour(cancelRamp);
    if (this.stroke) {
      const rect = this.history.open && this.history.open.rect;
      if (rect && TOOLS[this.tool].id === 'ruts' && this.mudMode !== 2) E.pruneRoads(t, rect);   // a road whose ruts were filled in is no road
      if (TOOLS[this.tool].id === 'ruts' && this.mudMode === 2 && !this.stroke.mud) {
        const drain = this.shift;
        this.stroke = null; this.history.cancel();
        if (!cancelRamp) this.hud.toast(drain ? 'There is no mud in the ruts here to drain. A mud pit is drained with the Mud pit tool (9).' : 'Nothing changed. Mud only goes into ruts: drag over a road that has them, or pick Muddy to lay new ruts with mud in them.', 5);
        return;
      }
      this.stroke = null; this._finish(this.history.commit());
    }
  }

  /** After a stroke, an undo or a redo: bring everything that hangs off the ground back in line. */
  _finish(entry, redraw = false) {
    if (!entry) return;
    const t = this.terrain, was = entry.rect && !redraw ? W.waterOf(t, entry.pools) : null;
    this.came = null;
    if (entry.rect) { E.settle(t, entry.rect); if (redraw) this.ground.invalidate(entry.rect); } else t.rebuildFluid();
    if (was) {   // a stroke that changed the ground: what became of the pools in it
      const news = W.newsText(W.keepWater(t, was));
      entry.poolsAfter = t.pools;
      if (news) this.hud.toast(news, 7);
    }
    this.trees.refresh(); this.ground.syncMud(); this._marks();
    this._drawMap(); this._buttons();
    this.atSaved = false; this._touch();
  }

  /**
   * The ground, a road, a start or a finish has changed: stand the poles where they belong now, and see that every start that follows a road still has one to its finish. Without it the
   * lane is the straight line, and its drivers are out of it at the first bend, so the maker is told at once, and under Starts for as long as it is so.
   */
  _marks() {
    const was = this.lost, lanes = this.markers.rebuild(), once = this.once; this.lost = roadless(this.terrain, lanes);
    this.once = lapless(this.terrain, lanes);   // starts that say how many laps, and are timed once all the same
    if (this.lab) this._startsText();
    const other = (a, b) => a.find((l) => !b.some((q) => q.index === l.index)), lane = other(this.lost, was), back = other(was, this.lost);
    if (lane) this.hud.toast(`No road leads from "${lane.name}" to its finish, so its lane is the straight line. Both have to be on one road, or within ${BESIDE} m of it. If the road is in pieces, lay the missing stretch with the Ruts tool (-), from the end of one piece to the end of the next. Go round a pool, not through it: ruts let its water sink.`, 12);
    else if (back && this.terrain.zones[back.index]?.goal) this.hud.toast(`A road leads from "${back.name}" to its finish again.`, 3);
    const lap = other(this.once, once);
    if (lap && !lane) this.hud.toast(`"${lap.name}" says ${this.terrain.zones[lap.index].laps} laps, but it is timed once: ${LAPLESS}`, 12);
  }

  /** Is the ground another one than everybody gets: changed here, or a lab that is only in this browser? */
  get own() { return this.state !== (this.lab ? 'project' : 'none'); }

  /** Something changed: save it a moment from now. */
  _touch() { this.saveAt = performance.now() / 1000 + 1.2; this._saved('pending'); }

  /** Height of a block, metres: 10 cm to 1.5 m in steps of 5 cm. */
  _blockHeight() { return Math.max(10, Math.round((5 + 145 * this.strength) / 5) * 5) / 100; }

  undo() { this._endStroke(true); const e = this.history.undo(); if (e) this._finish(e, true); else this.hud.toast('Nothing to undo.', 1.5); }
  redo() { this._endStroke(true); const e = this.history.redo(); if (e) this._finish(e, true); else this.hud.toast('Nothing to redo.', 1.5); }

  // --- saving ------------------------------------------------------------------------------------

  _save() { return (this.saveJob = this._saveNow().finally(() => { this.saveJob = null; })); }

  async _saveNow() {
    this.saveAt = 0; this.saving = true;
    try {
      if (this.lab) {
        // A lab's work in progress is a draft in this browser; Save lab puts it into the project.
        if (this.atSaved && this.saved) { await clearDraft(this.lab.id); this._saved('project'); }
        else { await saveDraft(await labDef(this.terrain, this.base)); this._saved('saved'); }
      } else {
        const edits = E.collectEdits(this.terrain, this.base);
        if (E.isEmpty(edits)) { await clearEdits(); this._saved('none'); } else { await saveEdits(edits); this._saved('saved'); }
      }
    } catch (e) {
      console.warn('Terrain not saved:', e);
      this._saved('failed');
      if (!this.warned) { this.warned = true; this.hud.toast(`This browser will not store the ${this.lab ? 'lab' : 'terrain'} for this page, so it will be gone after a reload. Use ${this.lab ? 'Save lab or ' : ''}Export to keep your work in a file.`, 9); }
    }
    this.saving = false;
  }

  _saved(state) {
    this.state = state;
    const label = $('ed-saved');
    label.textContent = (this.lab
      ? { none: 'Not in the project yet', pending: 'Saving…', saved: 'Draft kept in this browser', failed: 'Not saved: use Export', project: 'Saved in the project' }
      : { none: 'Generated terrain', pending: 'Saving…', saved: 'Saved in this browser', failed: 'Not saved: use Export' })[state];
    label.dataset.state = state;
  }

  /** Write the lab into the project's labs/ folder, where it stays and from where the Track sheet of the start card offers it. */
  async _saveLab() {
    this._endStroke(true); this.saveAt = 0;
    if (this.saveJob) await this.saveJob;
    const def = await labDef(this.terrain, this.base), draft = async () => { try { await saveDraft(def); this._saved('saved'); } catch { this._saved('failed'); } };
    if (!(await askServer())) {
      await draft();
      this.hud.toast(this.hosted ? 'This copy of the simulator has no project folder to write to, so the lab stays in this browser. To keep labs for good, run the simulator on your computer with "make dev".'
        : 'This page is not served by the simulator\'s own server, so it cannot write into the labs folder. Start it with "make dev" and press Save lab again, or press Export, put the file into labs/ and run "make labs". The lab is kept in this browser meanwhile.', 14);
      return;
    }
    try {
      await saveToProject(def);
      this.saved = def; this.metaDirty = false;
      try { await clearDraft(def.id); } catch { /* no storage, so no draft to clear */ }
      this._saved('project');
      this.hud.toast(`Saved to labs/${def.id}.js in the project. It is under Track on the start card from now on${forPlayers(def) ? '' : ', among the test labs, which players do not see in their list. A link to it opens it for them'}.`, forPlayers(def) ? 5 : 8);
      if (this.onLabs) this.onLabs();
    } catch (e) { console.warn(e); await draft(); this.hud.toast(e.message, 10); }
  }

  async _exportLab() {
    const def = await labDef(this.terrain, this.base);
    try {
      if (this.hosted) {
        const downloads = await this.downloads;
        if (!downloads) throw new Error('no save service');
        await downloads.save({ filename: `${def.id}.json`, data: JSON.stringify(def) });
      } else {
        const url = URL.createObjectURL(new Blob([labToText(def)], { type: 'text/javascript' })), a = el('a', { href: url, download: `${def.id}.js` });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }
      this.hud.toast(`Exported the lab "${def.name}". To add it to a Low Range project, use Import in its editor, or put the file into its labs folder and run "make labs".`, 8);
    } catch (e) {
      console.warn('Export failed:', e);
      const code = e && e.code;
      this.hud.toast(code === 'declined' ? 'Export cancelled.'
        : code === 'rate_limited' ? 'A save prompt is already open, or there were several in a row. Wait a moment, then press Export again.'
        : this.hosted ? 'Files cannot be saved from this view. Open the page in a browser on a computer and press Export again.'
        : 'The file could not be made. Free some memory by closing other tabs, then press Export again.', 6);
    }
  }

  // --- starts and finishes of a lab ------------------------------------------------------------------

  _starts(change) {
    const lab = this.lab, c = this.cam, n = lab.starts.length;
    if (change === 'add') {
      if (n >= MAX_STARTS) { this.hud.toast(`A lab holds ${MAX_STARTS} starts at most. Remove one first.`, 4); return; }
      lab.starts.push({ name: `Start ${n + 1}`, x: c.x, z: c.z, heading: c.yaw, tip: '' });
      this.hud.toast(`Start ${n + 1} is where the view is centred, facing the way you look. Key ${(n + 1) % 10} puts the truck there.`, 5);
    } else if (change === 'goal') {
      if (!n) { this.hud.toast('Add a start first: a finish belongs to the start added last.', 4); return; }
      lab.starts[n - 1].goal = [c.x, c.z, 3]; this.lost = this.lost.filter((l) => l.index !== n - 1);   // if no road leads to the new one either, that is said again
      this.hud.toast(`${lab.starts[n - 1].name} now has its finish where the view is centred. Driving from the start to the green poles is timed.`, 6);
    } else if (change === 'remove') {
      if (!n) { this.hud.toast('This lab has no starts of its own to remove.', 3); return; }
      const gone = lab.starts.pop();
      this.hud.toast(`Removed ${gone.name}${gone.goal ? ' and its finish' : ''}.`, 3);
    }
    if (change) {
      this.terrain.zones = labZones(lab); this._marks();
      this.metaDirty = true; this.atSaved = false; this._touch();
    }
  }

  /** Say under the map what starts there are, and which of them has lost its road. */
  _startsText() {
    const lab = this.lab, m = lab.starts.length, timed = lab.starts.filter((q) => q.goal).length;
    $('ed-starts').textContent = this.words((m ? `${m} start${m === 1 ? '' : 's'}, ${timed ? `${timed} with a finish` : 'none with a finish yet'}. ${m === 1 ? 'Key 1 puts the truck there' : `Keys 1 to ${m % 10} put the truck at them`} when driving.` : 'No starts yet: the truck begins near the south edge. Centre the view where a run should begin, face the way to go, and press Add start.')
      + this.lost.map((l) => ` No road leads from "${l.name}" to its finish: lay one with the Ruts tool, round any pool.`).join('')
      + this.once.filter((l) => !this.lost.includes(l)).map((l) => ` "${l.name}" is timed once, not over its laps: ${LAPLESS}`).join(''));
  }

  async _export() {
    if (this.lab) return this._exportLab();
    const edits = E.collectEdits(this.terrain, this.base);
    if (E.isEmpty(edits)) { this.hud.toast('Nothing to export yet: the terrain is as generated.', 3); return; }
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    const name = `low-range-terrain-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
    const done = `Exported ${edits.tiles.length} changed tile${edits.tiles.length === 1 ? '' : 's'}. Import reads the file back, here or in another browser.`;
    try {
      if (this.hosted) {
        // A hosted page may not start a download itself; it hands the file to the platform, which asks the viewer.
        const downloads = await this.downloads;
        if (!downloads) throw new Error('no save service');
        await downloads.save({ filename: `${name}.json`, data: await toJsonText(edits) });
      } else {
        const url = URL.createObjectURL(await toFile(edits)), a = el('a', { href: url, download: `${name}.lrt` });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }
      this.hud.toast(done, 5);
    } catch (e) {
      console.warn('Export failed:', e);
      const code = e && e.code;
      this.hud.toast(code === 'declined' ? 'Export cancelled.'
        : code === 'rate_limited' ? 'A save prompt is already open, or there were several in a row. Wait a moment, then press Export again.'
        : this.hosted ? 'Files cannot be saved from this view. Open the page in a browser on a computer and press Export again.'
        : 'The file could not be made. Free some memory by closing other tabs, then press Export again.', 6);
    }
  }

  async _import(file) {
    // A lab file is opened as a lab of its own, whatever is on screen now.
    if (/"low-range-lab"/.test(await file.slice(0, 4096).text())) {
      let def;
      try { def = labFromText(await file.text()); } catch (e) { console.warn(e); this.hud.toast(e.message, 7); return; }
      await this.flush();
      this.onOpenLab(def);
      return;
    }
    if (this.lab) { this.hud.toast('That file is not a lab. If it is terrain exported from the open world, pick the open world under Track on the start card, load it, and import it there.', 8); return; }
    let edits;
    try { edits = await fromFile(file); } catch (e) { console.warn(e); this.hud.toast(e.message, 7); return; }
    const t = this.terrain, h = this.history, now = E.collectEdits(t, this.base);
    h.begin('Import');
    for (const tile of now.tiles.concat(edits.tiles)) if (tile.id >= 0 && tile.id < E.tilesAcross(t) ** 2) h.touch(E.tileSpan(t, tile.id));
    E.restoreBase(t, this.base); E.applyEdits(t, edits);
    this._finish(h.commit(), true);
    this.hud.toast(E.isStale(edits, this.base)
      ? 'Imported. This file was made on a different version of the generated world, so the changes may not sit exactly as they did: look them over. Undo brings back what was here.'
      : 'Imported. Undo brings back what was here.', 6);
  }

  async _reset() {
    const t = this.terrain, h = this.history, now = E.collectEdits(t, this.base);
    if (this.lab) {
      // On a lab pad Reset goes back to the lab as the project has it, or, for a lab not saved there yet, as this browser first kept it: a trail map, a copy, or the bare pad of a new lab.
      let kept = null;
      try { const data = this.saved ? this.saved.data : await loadFirst(this.lab.id); if (data) kept = await unpack(data, this.lab.name); } catch (e) { console.warn(e); this.hud.toast(e.message, 7); return; }
      if (E.isEmpty(now) && !kept) { this.hud.toast('The pad is already bare.', 2.5); return; }
      this._endStroke(true);
      h.begin('Reset');
      for (const tile of now.tiles.concat(kept ? kept.tiles : [])) h.touch(E.tileSpan(t, tile.id));
      E.restoreBase(t, this.base);
      if (kept) E.applyEdits(t, kept);
      this._finish(h.commit(), true);
      this.atSaved = !this.metaDirty;
      this.hud.toast(`${this.saved ? 'Back to the lab as it is saved in the project.' : kept ? 'Back to the ground as it was when this lab was made.' : 'Back to the bare pad.'} Undo brings your work back.`, 5);
      return;
    }
    if (E.isEmpty(now)) { this.hud.toast('The terrain is already as generated.', 2.5); return; }
    h.begin('Reset');
    for (const tile of now.tiles) h.touch(E.tileSpan(t, tile.id));
    E.restoreBase(t, this.base);
    this._finish(h.commit(), true);
    this.hud.toast('Back to the generated terrain. Undo brings your work back.', 5);
  }

  // --- the map -----------------------------------------------------------------------------------

  _drawMap() {
    drawGround(this.mapBase, this.terrain);
    this._drawMarks();
  }

  _drawMarks() {
    const g = this.map.getContext('2d'), t = this.terrain, c = this.cam;
    const [X, Y] = onMap(t, this.map.width);
    g.imageSmoothingEnabled = true; g.drawImage(this.mapBase, 0, 0, this.map.width, this.map.height);
    g.strokeStyle = 'rgba(236, 229, 208, 0.6)'; g.lineWidth = 1; g.lineJoin = 'round';   // the roads
    for (const P of t.roads.concat(this.road ? [this.road.pts] : [])) traceRoad(g, P, [X, Y]);
    const [tx, tz] = this.truckAt();
    g.fillStyle = '#ece5d0'; g.strokeStyle = '#14140f'; g.lineWidth = 1.5;
    g.beginPath(); g.rect(X(tx) - 3.5, Y(tz) - 3.5, 7, 7); g.fill(); g.stroke();
    // The camera: a wedge from where it stands towards what it looks at.
    const cx = X(this.camera.position.x), cy = Y(this.camera.position.z), ax = X(c.x), ay = Y(c.z), spread = 0.5;
    const reach = Math.max(14, Math.hypot(ax - cx, ay - cy) * 1.25), dir = Math.atan2(ay - cy, ax - cx);
    g.fillStyle = 'rgba(255, 179, 32, 0.28)'; g.strokeStyle = '#ffb320'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, reach, dir - spread, dir + spread); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#ffb320'; g.beginPath(); g.arc(ax, ay, 3, 0, 6.3); g.fill();
  }

  // --- the panel ---------------------------------------------------------------------------------

  _dom() {
    this.root = $('editor'); this.map = $('ed-map');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.map.width = this.map.height = Math.round(208 * dpr);
    TOOLS.forEach((tool, i) => $('ed-tools').append(radio(() => this._tool(i), el('b', { textContent: KEYS[i] }), tool.name)));
    GROUND_SURFACES.forEach((s, i) => {
      const chip = el('i'); chip.style.background = `#${TONES[i][1].getHexString()}`;
      $('ed-surfaces').append(radio(() => this._surface(i), chip, s.name));
    });
    KINDS.forEach((k) => $('ed-kinds').append(radio(() => { this._endStroke(true); this.kind = k.kind; this._tool(this.tool); }, k.name)));
    LAY_MODES.forEach((name, i) => $('ed-laymode').append(radio(() => { this._endStroke(true); this.layMode = i; this._tool(this.tool); }, name)));
    MUD_MODES.forEach((mode, i) => $('ed-mudmode').append(radio(() => { this._endStroke(true); this.mudMode = i; this._tool(this.tool); }, mode.name)));
    WATER_MODES.forEach((mode, i) => $('ed-watermode').append(radio(() => { this._endStroke(true); this.waterMode = i; this._tool(this.tool); }, mode.name)));
    const slider = (id, get, set) => { const input = $(id); input.value = get(); input.addEventListener('input', () => { set(Number(input.value)); this._labels(); }); };
    const S = this.sizes;
    slider('ed-size', () => Math.round(100 * Math.log(this.size / S.lo) / Math.log(S.hi / S.lo)), (v) => { this.size = S.lo * Math.pow(S.hi / S.lo, v / 100); });
    slider('ed-strength', () => this.strength * 100, (v) => { this.strength = v / 100; });
    slider('ed-edge', () => (1 - this.hard) * 100, (v) => { this.hard = 1 - v / 100; });
    slider('ed-feature', () => Math.round(100 * Math.log(this.feature / 0.6) / Math.log(20 / 0.6)), (v) => { this.feature = 0.6 * Math.pow(20 / 0.6, v / 100); });
    slider('ed-muddepth', () => Math.round(this.mud.depth * 100), (v) => { this.mud.depth = v / 100; });
    slider('ed-mudthin', () => this.mud.thin * 100, (v) => { this.mud.thin = v / 100; });
    slider('ed-water', () => 0, (v) => { this.water.depth[this.waterMode] = this._depths()[v]; });
    slider('ed-watermud', () => 0, (v) => { this.water.mud = v / 100; });
    // The size of a rock or a log: r and h each over what its kind may have, finer for small ones, to the centimetre.
    const span = (i) => { const [a, b] = PROPS[this.kind].size[i ? 'h' : 'r']; return i ? [a, b, 100] : [a, b, 20]; };
    for (const [id, i] of [['ed-thing', 0], ['ed-thingh', 1]]) $(id).addEventListener('input', (e) => { const [a, b, fine] = span(i), size = [...(this.things.get(this.kind) || this._thing())]; size[i] = Math.max(a, Math.round(a * Math.pow(b / a, Number(e.target.value) / 100) * fine) / fine); this.things.set(this.kind, size); this._labels(); });
    $('ed-lock').addEventListener('change', (e) => { this.lock = e.target.checked; });
    $('ed-undo').onclick = () => this.undo(); $('ed-redo').onclick = () => this.redo();
    // Under the thumb on a touch screen. At the touch and not at the click: while another finger is on the ground a tap makes none. A click without a pointer comes from a keyboard or a screen reader.
    const thumb = (id, fn) => { $(id).addEventListener('pointerdown', (e) => { if (e.button === 0) { e.preventDefault(); navigator.vibrate?.(8); fn(); } }); $(id).addEventListener('click', (e) => { if (e.detail === 0) fn(); }); };
    thumb('ed-opposite', () => this._turn(!this.turned)); thumb('ed-look', () => this._lookRound(!this.look)); thumb('ed-undo2', () => this.undo()); thumb('ed-redo2', () => this.redo());
    const fold = (button, box, name) => { $(button).onclick = () => { const on = box.classList.toggle(name); $(button).setAttribute('aria-expanded', String(name === 'folded' ? !on : on)); }; };
    fold('ed-fold', this.root, 'folded'); fold('ed-more', this.root, 'files');
    $('ed-export').onclick = () => this._export(); $('ed-reset').onclick = () => this._reset();
    $('ed-import').onclick = () => $('ed-file').click();
    $('ed-file').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) this._import(f); });
    $('ed-drive').onclick = () => this.onDrive(this.cam.x, this.cam.z, this.cam.yaw);
    $('ed-back').onclick = () => this.onDrive(null);
    this._surface(this.surface);
    const lab = this.lab;
    $('ed-lab').hidden = $('ed-savelab').hidden = !lab;
    if (lab) {
      $('ed-lab-name').textContent = lab.name;
      $('ed-lab-pad').textContent = `${lab.size} m pad, ${lab.cell} m grid`;
      $('ed-start-add').onclick = () => this._starts('add'); $('ed-goal').onclick = () => this._starts('goal'); $('ed-start-del').onclick = () => this._starts('remove');
      $('ed-savelab').onclick = () => this._saveLab();
      $('ed-savelab').hidden = this.hosted;
      $('ed-reset').title = 'Back to the lab as it is saved in the project';
      this.map.setAttribute('aria-label', 'Map of the lab pad. Click to move the view there.');
      this._startsText();
    }
  }

  _tool(i) {
    this._endStroke(true);
    this.tool = i;
    const tool = TOOLS[i];
    [...$('ed-tools').children].forEach((b, j) => b.setAttribute('aria-checked', j === i));
    [...$('ed-kinds').children].forEach((b, j) => b.setAttribute('aria-checked', KINDS[j].kind === this.kind));
    const ruts = tool.id === 'ruts', mud = ruts ? this.mudMode : 0, water = tool.id === 'water', objects = tool.id === 'objects', lying = objects && PROPS[this.kind]?.lies, one = this._single();
    [...$('ed-laymode').children].forEach((b, j) => b.setAttribute('aria-checked', j === this.layMode));
    [...$('ed-mudmode').children].forEach((b, j) => b.setAttribute('aria-checked', j === this.mudMode));
    [...$('ed-watermode').children].forEach((b, j) => b.setAttribute('aria-checked', j === this.waterMode));
    this.came = this.still = null; if (!water) this.dry = null;
    this._turn(false);   // the next tool begins with what it is for
    $('ed-watermode').hidden = $('ed-water-row').hidden = !water; $('ed-watermud-row').hidden = !water || this.waterMode === 0;
    this.hint = water ? WATER_MODES[this.waterMode].hint : MUD_MODES[mud].hint || (lying ? (one ? LAY_HINTS[lying] || LAY_HINTS.one : LAY_HINTS.scatter) : tool.hint);
    $('ed-fold').textContent = tool.name; this._hint();
    $('ed-laymode').hidden = $('ed-thing-row').hidden = $('ed-thingh-row').hidden = !lying; $('ed-size-row').hidden = one;
    $('ed-mudmode').hidden = !ruts;
    $('ed-muddepth-row').hidden = $('ed-mudthin-row').hidden = mud === 0;
    $('ed-strength-row').hidden = !tool.uses.includes('s') || mud === 2 || one;
    $('ed-edge-row').hidden = !tool.uses.includes('e');
    $('ed-surfaces').hidden = tool.id !== 'paint';
    $('ed-feature-row').hidden = tool.id !== 'roughen';
    $('ed-kinds').hidden = !objects;
    $('ed-lock-row').hidden = tool.id !== 'flatten';
    this._labels();
  }

  /** What the opposite of the tool in hand is called on its button, '' where it has none. */
  get opposite() { const id = TOOLS[this.tool].id; return this._single() ? 'Take away' : id === 'ruts' && this.mudMode === 2 ? 'Drain' : OPPOSITE[id] || ''; }

  /** Switch the opposite on or off, which is what Shift does while it is held. */
  _turn(on) {
    const b = $('ed-opposite');
    this.turned = this.shift = on;
    b.textContent = this.opposite || 'No opposite'; b.disabled = !this.opposite; b.setAttribute('aria-pressed', String(on));
  }

  /** Whether one finger looks round instead of using the tool: the only way to tilt the view with the fingers. */
  _lookRound(on) { this.look = on; $('ed-look').setAttribute('aria-pressed', String(on)); }

  /** The words of the page for whoever has no keys: also for what the editor says at the top (hud.wording in main.js). */
  words(text) { return this.hand ? inFingers(text, this.opposite) : text; }
  _hint() { $('ed-hint').textContent = this.words(this.hint); if (this.lab) this._startsText(); }

  _surface(i) {
    this.surface = i;
    [...$('ed-surfaces').children].forEach((b, j) => b.setAttribute('aria-checked', j === i));
  }

  _labels() {
    const tool = TOOLS[this.tool].id, m = (v) => (v < 10 ? v.toFixed(1) : v.toFixed(0));
    const strip = tool === 'ramp' || tool === 'block';
    if (tool === 'water' && this.waterMode === 1) { const [least, most] = E.poolSizes(this.terrain); this.size = clamp(this.size, least, most); }
    const deep = this.water.depth[this.waterMode], under = Math.round(this.water.mud * 100);
    $('ed-water').max = this._depths().length - 1; $('ed-water').value = this._depths().indexOf(deep); $('ed-water-out').textContent = deep === W.FULL ? 'Full' : `${this.waterMode === 0 ? 'At most ' : ''}${Math.round(deep * 100)} cm`;
    $('ed-watermud-out').textContent = under ? `${under} cm` : 'None';
    $('ed-size-name').textContent = strip ? 'Width' : 'Radius';
    $('ed-size-out').textContent = `${m(strip ? this.size * 2 : this.size)} m`;
    $('ed-strength-name').textContent = tool === 'objects' ? 'Density' : tool === 'mud' ? 'Depth' : tool === 'block' ? 'Height' : tool === 'ruts' ? 'Wear' : 'Strength';
    $('ed-strength-out').textContent = tool === 'mud' ? `${Math.round(25 + 75 * this.strength)} cm` : tool === 'block' ? `${Math.round(this._blockHeight() * 100)} cm` : `${Math.round((tool === 'ruts' ? this._wear() : this.strength) * 100)} %`;
    $('ed-edge-out').textContent = `${Math.round((1 - this.hard) * 100)} %`;
    if (tool === 'objects' && PROPS[this.kind]?.lies) {
      const p = PROPS[this.kind], log = p.long, [r, h] = this._thing(), most = this.layMode ? 'up to ' : '', at = (v, [a, b]) => Math.round(100 * Math.log(v / a) / Math.log(b / a));
      $('ed-thing-name').textContent = log ? 'Length' : 'Size'; $('ed-thingh-name').textContent = log ? 'Thickness' : 'Height';
      $('ed-thing-out').textContent = `${most}${(2 * r).toFixed(1)} m`; $('ed-thingh-out').textContent = `${most}${Math.round(h * 100)} cm`;
      $('ed-thing').value = at(r, p.size.r); $('ed-thingh').value = at(h, p.size.h);
    }
    const thin = this.mud.thin;
    $('ed-muddepth-out').textContent = `about ${Math.round(this.mud.depth * 100)} cm`;
    $('ed-mudthin-out').textContent = thin < 0.25 ? 'Sticky' : thin < 0.5 ? 'Heavy' : thin < 0.75 ? 'Slippery' : 'Like soap';
    $('ed-feature-out').textContent = `${m(this.feature)} m`;
    $('ed-size').value = Math.round(100 * Math.log(this.size / this.sizes.lo) / Math.log(this.sizes.hi / this.sizes.lo));
  }

  _buttons() { $('ed-undo').disabled = $('ed-undo2').disabled = !this.history.canUndo; $('ed-redo').disabled = $('ed-redo2').disabled = !this.history.canRedo; }

  _readout() {
    const out = $('ed-status'), h = this.hit, t = this.terrain, f = this.rampFrom, cm = (m) => `${Math.round(m * 100)} cm`;
    let text = 'Move the pointer over the ground';
    if (this.road) {
      const R = this.road, P = R.pts;
      let len = 0; for (let i = R.lead; i < P.length; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
      text = `Road ${len.toFixed(0)} m${R.onto ? (R.onto.end ? ', carried on from the end of another' : ', branching off another') : ''}. Let go on a road to join it.`;
    } else if (this.laying && this.laying.thing) {
      const o = this.laying.thing; text = this._sizeText(this.kind, o.r, o.h);
    } else if (f && h) {
      const run = Math.hypot(h.x - f.x, h.z - f.z), rise = h.y - f.y, deg = Math.atan2(Math.abs(rise), run || 1e-9) * 57.2958;
      if (TOOLS[this.tool].id === 'block') text = `${this.shift ? 'Trench' : 'Block'} ${run.toFixed(1)} m long, ${(this.size * 2).toFixed(1)} m wide, ${Math.round(this._blockHeight() * 100)} cm ${this.shift ? 'deep' : 'high'}`;
      else text = `Ramp ${run.toFixed(1)} m long, ${rise >= 0 ? 'rises' : 'drops'} ${Math.abs(rise).toFixed(1)} m: ${deg.toFixed(0)}°${deg > 40 ? ', steeper than the truck can climb' : ''}`;
    } else if (h) {
      const lies = t.lyingAt(h.x, h.z), laid = t.laid; t.laid = null;   // the ground is what the line is about; what lies on it is named after it
      t.sample(h.x, h.z);
      const wet = t.fluid(h.x, h.z), under = wet ? t.fluidY - t.h : 0, thin = t.thin;
      const sf = t.surface(h.x, h.z); t.laid = laid;
      const rut = RUTS[sf].depth * t.rut, name = SURFACES[sf].name;
      text = `x ${h.x.toFixed(1)}  z ${h.z.toFixed(1)}  height ${t.h.toFixed(2)} m  slope ${(Math.atan(Math.hypot(t.gx, t.gz)) * 57.2958).toFixed(0)}°  ${name}${rut > 0.004 ? `, ruts ${cm(rut)}` : ''}${under > (wet && thin >= 0 ? 0.004 : 0.02) ? `, ${FLUIDS[wet].name.toLowerCase()} ${thin >= 0 && wet ? `${cm(under)} deep, ${Math.round(thin * 100)} % slippery` : `${under.toFixed(2)} m deep`}` : ''}${lies ? `\n${this._sizeText(lies.kind, lies.r, lies.h)}` : ''}`;
      if (this._single() && !lies && !this.shift) text += `\nClick for: ${this._sizeText(this.kind, ...this._thing())}`;
      // With the Ruts tool: what a road would come to on this surface, and whether it would join one.
      if (this._laysRoad() && !this.shift) text += `\n${RUTS[sf].depth > 0 ? `Ruts wear ${cm(RUTS[sf].depth * this._wear())} into ${name.toLowerCase()}` : `${name} does not rut`}${this.snap ? (this.snap.end ? '. From here the road is carried on.' : '. From here a road branches off this one.') : '.'}`;
    }
    if (TOOLS[this.tool].id === 'water') {
      const { x, z } = h || this.cam, far = (p) => Math.hypot(p.x - x, p.z - z);
      this.dry = W.dryPools(t).reduce((a, p) => (a && far(a) <= far(p) ? a : p), null);
      const line = this._waterLine(); if (line) text = h ? `${text}\n${line}` : line;
    }
    text = this.words(text);
    if (out.textContent !== text) out.textContent = text;
  }

  // --- fingers, mouse and keys ----------------------------------------------------------------------------

  /** Is this another finger than the one that is dragging? It has no say until that one is lifted: a stroke it began would take the place of the open one, whose undo step would be lost. */
  _other(e) { return !!this.drag && e.pointerId !== this.pointer; }

  /** Turn and tilt the view for a drag of so many pixels. */
  _orbit(dx, dy) { const c = this.cam; c.yaw -= dx * 0.005; c.pitch = clamp(c.pitch + dy * 0.004, 0.12, 1.5); }

  /** Slide the view for a drag of so many pixels: the ground goes with the pointer. */
  _slide(dx, dy) {
    const c = this.cam, m = c.dist * 2 * Math.tan(29 * Math.PI / 180) / this.canvas.clientHeight, fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    c.x += (fz * dx + fx * dy / Math.max(0.25, Math.sin(c.pitch))) * m; c.z += (-fx * dx + fz * dy / Math.max(0.25, Math.sin(c.pitch))) * m;
  }

  /** Bring the view `by` times as far away and turn it, and keep the ground at this point of the screen in place. */
  _zoom(by, x, y, turn = 0) {
    const c = this.cam, was = c.dist, h = this._pick(x, y);
    c.dist = clamp(c.dist * by, 6, 1100); c.yaw += turn;
    if (!h) return;
    const k = c.dist / was, dx = (c.x - h.x) * k, dz = (c.z - h.z) * k, s = Math.sin(turn), o = Math.cos(turn);
    c.x = h.x + dx * o + dz * s; c.z = h.z + dz * o - dx * s;
  }

  /** What the fingers on the ground do (fingers.js). */
  _touched() {
    let before = null, steps = 0;   // the last step there was when the tool began, and how many
    const at = (x, y) => { this.px = x; this.py = y; };
    const begin = (x, y) => {
      at(x, y);
      if (this.look) { this.drag = 'orbit'; return; }
      before = this.history.done.at(-1); steps = this.history.done.length; this.drag = 'tool'; this.hit = this._aim(); this._startStroke();
    };
    const end = () => {
      if (this.drag === 'tool') { this.hit = this._aim(); this._endStroke(); this.rest = this.hit && { hit: this.hit, view: this._view() }; }
      this.drag = null; this.over = false;
    };
    return new Fingers({
      begin,
      move: (x, y) => { if (this.drag === 'orbit') this._orbit(x - this.px, y - this.py); at(x, y); },
      end: (x, y) => { at(x, y); end(); },
      tap: (x, y) => {   // as much as a click does: one touch of the brush, and with Objects one of them at least
        begin(x, y);
        if (this.stroke) { if (TOOLS[this.tool].id === 'objects') this.stroke.acc = 1; this._applyStroke(0.1); }
        end();
      },
      stop: (early) => {
        if (this.drag === 'tool') {
          this._endStroke(true);
          if (early && this.history.done.length >= steps && this.history.done.at(-1) !== before) { this._finish(this.history.takeBack(), true); this._buttons(); }
        }
        this.drag = null; this.over = false; this.hit = null;
      },
      view: ({ x, y, dx, dy, scale, turn }) => { this.over = false; this.hit = null; this._slide(dx, dy); this._zoom(1 / scale, x, y, turn); },
    });
  }

  _events() {
    const cv = this.canvas, c = this.cam, F = this.fingers = this._touched(), finger = (e) => e.pointerType === 'touch', shift = (e) => { this.shift = e.shiftKey || !!this.turned; };
    cv.addEventListener('pointerenter', () => { this.over = true; });
    cv.addEventListener('pointerleave', () => { this.over = false; });
    cv.addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    cv.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      e.preventDefault(); cv.focus();
      if (finger(e) ? this.drag && !F.busy : F.busy || this._other(e)) return;   // the mouse or the pen is at work, or the fingers are
      if (!finger(e)) this.pointer = e.pointerId;
      try { cv.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer tracks: carry on without capture */ }
      if (finger(e)) {
        if (!F.busy) { this.px = e.clientX; this.py = e.clientY; shift(e); this.over = !this.look; }
        F.press(e.pointerId, e.clientX, e.clientY, performance.now() / 1000); return;
      }
      this.px = e.clientX; this.py = e.clientY; shift(e); this.over = true;
      if (e.button === 2 || (e.button === 0 && e.altKey)) this.drag = 'orbit';
      else if (e.button === 1 || (e.button === 0 && this.keys.has('Space'))) this.drag = 'pan';
      else if (e.button === 0) { this.drag = 'tool'; this.hit = this._aim(); this._startStroke(); }
    });
    cv.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      if (finger(e)) { F.move(e.pointerId, e.clientX, e.clientY); return; }
      if (F.busy || this._other(e)) return;
      const dx = e.clientX - this.px, dy = e.clientY - this.py;
      this.px = e.clientX; this.py = e.clientY; shift(e);
      if (this.drag === 'orbit') this._orbit(dx, dy); else if (this.drag === 'pan') this._slide(dx, dy);
    });
    const up = (e) => {
      if (!this.active) return;
      if (finger(e)) { F.lift(e.pointerId); return; }
      if (F.busy || this._other(e)) return;
      // A ramp, block or road ends where the pointer is let go, even when no frame was drawn since it last moved.
      if (this.drag === 'tool') { if (this.rampFrom || this.road || this.pour) { this.px = e.clientX; this.py = e.clientY; shift(e); this.hit = this._aim(); } this._endStroke(); }
      this.drag = null;
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', (e) => { if (finger(e)) F.lose(e.pointerId); else if (this.active && !F.busy && !this._other(e)) { this._endStroke(true); this.drag = null; } });
    cv.addEventListener('wheel', (e) => {
      if (!this.active) return;
      e.preventDefault();
      this._zoom(Math.exp(clamp(e.deltaY, -240, 240) * 0.0015), e.clientX, e.clientY);
    }, { passive: false });

    const jump = (e) => {
      const r = this.map.getBoundingClientRect(), t = this.terrain;
      c.x = t.half - ((e.clientX - r.left) / r.width) * t.size; c.z = t.half - ((e.clientY - r.top) / r.height) * t.size;
    };
    this.map.addEventListener('pointerdown', (e) => { try { this.map.setPointerCapture(e.pointerId); } catch { /* as above */ } this.mapDrag = true; jump(e); });
    this.map.addEventListener('pointermove', (e) => { if (this.mapDrag) jump(e); });
    this.map.addEventListener('pointerup', () => { this.mapDrag = false; });
    this.map.addEventListener('pointercancel', () => { this.mapDrag = false; });

    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      shift(e);
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement, mod = e.metaKey || e.ctrlKey;
      if (mod && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
      if (mod && e.code === 'KeyY') { e.preventDefault(); this.redo(); return; }
      if (mod || e.altKey) return;
      if (typing && e.code.startsWith('Arrow')) return;   // the arrows belong to the slider that has the focus
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      this.keys.add(e.code);
      if (e.repeat && !/^Bracket/.test(e.code)) return;
      const digit = /^Digit(\d)$/.exec(e.code);
      if (digit) this._tool((Number(digit[1]) + 9) % 10);
      else if (e.code === 'Minus') this._tool(KEYS.indexOf('-'));
      else if (e.code === 'Equal') this._tool(KEYS.indexOf('='));
      else if (e.code === 'BracketLeft' || e.code === 'BracketRight') { this.size = clamp(this.size * (e.code === 'BracketRight' ? 1.15 : 1 / 1.15), this.sizes.lo, this.sizes.hi); this._labels(); }
      else if (e.code === 'KeyC') { $('ed-contours').checked = !$('ed-contours').checked; }
      else if (e.code === 'KeyV') { $('ed-steep').checked = !$('ed-steep').checked; }
      else if (e.code === 'Enter' && !(e.target instanceof HTMLButtonElement)) this.onDrive(c.x, c.z, c.yaw);
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); shift(e); });
    window.addEventListener('blur', () => { this.keys.clear(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.saveAt && !this.saving) this._save(); });   // do not lose the last stroke when the tab is closed
  }
}
