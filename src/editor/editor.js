// The terrain editor: a free camera over the world, brushes that reshape the ground the truck drives on,
// undo, a map, and saving. It works on the live terrain, so "Drive here" needs no reload.

import * as THREE from '../../vendor/three.module.js';
import { simplex } from '../terrain.js';
import { SURFACES } from '../physics/config.js';
import * as E from '../terrainEdit.js';
import { History } from './history.js';
import { saveEdits, clearEdits, toFile, toJsonText, fromFile } from './store.js';
import { TONES } from '../render/terrainMesh.js';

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
  { id: 'trees', name: 'Trees', uses: 's', hint: 'Drag to plant; strength sets how densely. Hold Shift to clear trees.' },
  { id: 'mud', name: 'Mud pit', uses: 's', hint: 'Click to dig a pit of deep mud the size of the brush; strength sets its depth. Shift-click drains a pit.' },
  { id: 'block', name: 'Block', uses: 's', hint: 'Drag along the block: as wide as the brush, level on top, the set height above where the drag starts. Shift digs a trench.' },
];
const KINDS = ['Conifer', 'Broadleaf', 'Mixed'];
const SIZE = { lo: 1, hi: 80 };   // brush radius, metres
const MAP = 256;

export class Editor {
  /**
   * @param {object} o terrain, base (snapshot of the generated world), ground (TerrainView), trees, markers,
   *   atmosphere, scene, camera, canvas, hud, truckAt() -> [x, z], onDrive(x, z, heading) (x is null for "back to where the truck was")
   */
  constructor(o) {
    Object.assign(this, o);
    this.active = false;
    this.history = new History(this.terrain);
    this.noise = simplex(4242);
    this.tool = 0; this.size = 8; this.strength = 0.5; this.hard = 0.4;
    this.surface = 3; this.feature = 2; this.kind = 2; this.level = 0; this.lock = false;
    this.cam = { x: 0, z: 0, y: 10, yaw: 0, pitch: 0.75, dist: 70 };
    this.target = new THREE.Vector3(); this.hit = null; this.over = false; this.px = 0; this.py = 0;
    this.drag = null; this.stroke = null; this.rampFrom = null; this.shift = false; this.keys = new Set();
    this.saveAt = 0; this.saving = false; this.mapT = 0; this.readT = 0;
    this.ray = { o: new THREE.Vector3(), d: new THREE.Vector3() };
    this.mapBase = el('canvas', { width: MAP, height: MAP });
    // Hosted as a Claude artifact the page runs in a frame that may not start downloads. There it saves files
    // through the platform's save service, if the artifact has one; Export stays hidden until that answers.
    const use = window.claude?.use;
    this.hosted = typeof use === 'function' || window.self !== window.top;
    this.downloads = typeof use === 'function' ? Promise.resolve().then(() => window.claude.use('downloads')).catch(() => null) : Promise.resolve(null);
    this._dom(); this._events();
    if (this.hosted) { $('ed-export').hidden = true; this.downloads.then((d) => { $('ed-export').hidden = !d; }); }
    this._saved(E.isEmpty(E.collectEdits(this.terrain, this.base)) ? 'none' : 'saved');
  }

  // --- in and out --------------------------------------------------------------------------------

  enter(x, z, heading) {
    if (this.active) return;
    this.active = true;
    Object.assign(this.cam, { x, z, y: this.terrain.heightAt(x, z), yaw: heading, pitch: 0.75, dist: 70 });
    this.fog0 = this.scene.fog.density;
    document.body.classList.add('editing'); this.root.hidden = false;
    this.hud.zone('Terrain editor');
    this._overlay(); this._tool(this.tool); this._buttons(); this._drawMap();
    this.canvas.focus();
  }

  /** Leave the editor. Returns after any open stroke is closed and the camera overlays are off. */
  exit() {
    if (!this.active) return;
    this._endStroke(true);
    this.active = false; this.drag = null; this.keys.clear(); this.hit = null;
    document.body.classList.remove('editing'); this.root.hidden = true;
    this.scene.fog.density = this.fog0; this.atmosphere.shadowSpan(26);
    this.ground.overlay.uEd.value.set(0, 0, 0);
    if (this.saveAt) this._save();
  }

  // --- every frame -------------------------------------------------------------------------------

  update(dt, now) {
    const c = this.cam, k = this.keys;
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), speed = c.dist * 0.9 * dt * (k.has('ShiftLeft') || k.has('ShiftRight') ? 2.5 : 1);
    const ahead = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const left = (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) - (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0);
    c.x += (fx * ahead + fz * left) * speed; c.z += (fz * ahead - fx * left) * speed;
    c.yaw += ((k.has('KeyQ') ? 1 : 0) - (k.has('KeyE') ? 1 : 0)) * dt * 1.4;
    this._place(dt);
    if (this.over && !this.drag || this.drag === 'tool') this.hit = this._pick(this.px, this.py); else if (!this.drag) this.hit = null;
    if (this.stroke) this._applyStroke(dt);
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
    c.y += (Math.max(t.heightAt(c.x, c.z), t.waterY) - c.y) * Math.min(1, dt * 8);
    this.target.set(c.x, c.y, c.z);
    const cp = Math.cos(c.pitch), cam = this.camera;
    const px = c.x - Math.sin(c.yaw) * cp * c.dist, pz = c.z - Math.cos(c.yaw) * cp * c.dist;
    cam.position.set(px, Math.max(c.y + Math.sin(c.pitch) * c.dist, t.heightAt(px, pz) + 1.5), pz);
    cam.up.set(0, 1, 0); cam.fov = 58; cam.lookAt(this.target); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  }

  /** Where the pointer's ray meets the ground, or null. */
  _pick(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect(), t = this.terrain, { o, d } = this.ray;
    o.copy(this.camera.position);
    d.set(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2, 0.5).unproject(this.camera).sub(o).normalize();
    let s = 0, prev = 0;
    for (let i = 0; i < 600 && s < 4000; i++) {
      const x = o.x + d.x * s, y = o.y + d.y * s, z = o.z + d.z * s;
      if (Math.abs(x) > t.half || Math.abs(z) > t.half) { if (d.y >= 0 || s > 10) return null; }
      const gap = y - t.heightAt(x, z);
      if (gap <= 0) {
        let a = prev, b = s;
        for (let j = 0; j < 12; j++) { const m = (a + b) / 2; if (o.y + d.y * m - t.heightAt(o.x + d.x * m, o.z + d.z * m) > 0) a = m; else b = m; }
        const hx = o.x + d.x * b, hz = o.z + d.z * b;
        return { x: hx, z: hz, y: t.heightAt(hx, hz) };
      }
      if (d.y >= 0 && y > 280) return null;
      prev = s; s += clamp(gap * 0.5, 0.25, 25);
    }
    return null;
  }

  _overlay() {
    const u = this.ground.overlay, h = this.hit, tool = TOOLS[this.tool], soft = tool.uses.includes('e');
    u.uEd.value.set($('ed-contours').checked ? 1 : 0, $('ed-steep').checked ? 1 : 0, h || this.rampFrom ? 1 : 0);
    if (h) u.uBrush.value.set(h.x, h.z, this.size, this.size * (soft ? Math.min(this.hard, 0.98) : 0.98)); else u.uBrush.value.set(1e6, 1e6, 1, 0.5);
    const f = this.rampFrom;
    if (f) u.uMark.value.set(f.x, f.z, this.size); else u.uMark.value.set(0, 0, 0);
    u.uBrushCol.value.set(this.shift && 'raise lower trees mud paint block'.includes(tool.id) ? 0xff5a36 : 0xffb320);
  }

  // --- strokes -----------------------------------------------------------------------------------

  _startStroke() {
    const h = this.hit, t = this.terrain, tool = TOOLS[this.tool].id;
    if (!h) return;
    if (tool === 'paint' && this.shift) { this._surface(t.surface(h.x, h.z)); return; }
    if (tool === 'mud') {
      this.history.begin('Mud pit');
      if (this.shift) { if (!E.removeMudPit(t, h.x, h.z)) this.hud.toast('There is no mud pit under the cursor to drain.', 2.5); }
      else {
        const rc = E.brushRect(t, h.x, h.z, this.size * 1.5);
        this.history.touch(rc); E.digMudPit(t, h.x, h.z, this.size, 0.25 + 0.75 * this.strength); this.ground.invalidate(rc);
      }
      this._finish(this.history.commit());
      return;
    }
    if (tool === 'ramp' || tool === 'block') { this.rampFrom = { x: h.x, z: h.z, y: h.y }; return; }
    if (tool === 'flatten') { if (!this.lock) this.level = h.y; $('ed-level').textContent = `${this.level.toFixed(2)} m`; }
    this.history.begin(TOOLS[this.tool].name);
    this.stroke = { x: h.x, z: h.z, acc: 0, trees: false };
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
    if (tool === 'trees') {
      s.acc += dt * Math.min(220, Math.PI * r * r * (0.004 + 0.07 * p * p));
      const n = Math.floor(s.acc); s.acc -= n;
      if (this.shift) { if (E.removeTrees(t, x, z, r)) s.trees = true; } else if (n && E.plantTrees(t, x, z, r, n, this.kind)) s.trees = true;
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
    return rc;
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
    if (this.stroke) { this.stroke = null; this._finish(this.history.commit()); }
  }

  /** After a stroke, an undo or a redo: bring everything that hangs off the ground back in line. */
  _finish(entry, redraw = false) {
    if (!entry) return;
    const t = this.terrain;
    if (entry.rect) { E.settle(t, entry.rect); if (redraw) this.ground.invalidate(entry.rect); } else t.rebuildFluid();
    this.trees.refresh(); this.ground.syncMud(); this.markers.seat();
    this._drawMap(); this._buttons();
    this.saveAt = performance.now() / 1000 + 1.2; this._saved('pending');
  }

  /** Height of a block, metres: 10 cm to 1.5 m in steps of 5 cm. */
  _blockHeight() { return Math.max(10, Math.round((5 + 145 * this.strength) / 5) * 5) / 100; }

  undo() { this._endStroke(true); const e = this.history.undo(); if (e) this._finish(e, true); else this.hud.toast('Nothing to undo.', 1.5); }
  redo() { this._endStroke(true); const e = this.history.redo(); if (e) this._finish(e, true); else this.hud.toast('Nothing to redo.', 1.5); }

  // --- saving ------------------------------------------------------------------------------------

  async _save() {
    this.saveAt = 0; this.saving = true;
    const edits = E.collectEdits(this.terrain, this.base);
    try {
      if (E.isEmpty(edits)) { await clearEdits(); this._saved('none'); } else { await saveEdits(edits); this._saved('saved'); }
    } catch (e) {
      console.warn('Terrain not saved:', e);
      this._saved('failed');
      if (!this.warned) { this.warned = true; this.hud.toast('This browser will not store the terrain for this page, so it will be gone after a reload. Use Export to keep your work in a file.', 9); }
    }
    this.saving = false;
  }

  _saved(state) {
    const label = $('ed-saved');
    label.textContent = { none: 'Generated terrain', pending: 'Saving…', saved: 'Saved in this browser', failed: 'Not saved: use Export' }[state];
    label.dataset.state = state;
  }

  async _export() {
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
    let edits;
    try { edits = await fromFile(file); } catch (e) { console.warn(e); this.hud.toast(e.message, 7); return; }
    const t = this.terrain, h = this.history, now = E.collectEdits(t, this.base);
    h.begin('Import');
    for (const tile of now.tiles.concat(edits.tiles)) if (tile.id >= 0 && tile.id < E.tilesAcross(t) ** 2) h.touch(E.tileSpan(t, tile.id));
    E.restoreBase(t, this.base); E.applyEdits(t, edits);
    this._finish(h.commit(), true);
    this.hud.toast(E.isStale(edits, this.base)
      ? 'Imported. This file was made on a different version of the generated world, so the changes may not sit exactly as they did. Undo brings back what was here.'
      : 'Imported. Undo brings back what was here.', 6);
  }

  _reset() {
    const t = this.terrain, h = this.history, now = E.collectEdits(t, this.base);
    if (E.isEmpty(now)) { this.hud.toast('The terrain is already as generated.', 2.5); return; }
    h.begin('Reset');
    for (const tile of now.tiles) h.touch(E.tileSpan(t, tile.id));
    E.restoreBase(t, this.base);
    this._finish(h.commit(), true);
    this.hud.toast('Back to the generated terrain. Undo brings your work back.', 5);
  }

  // --- the map -----------------------------------------------------------------------------------

  _drawMap() {
    const t = this.terrain, g = this.mapBase.getContext('2d'), img = g.createImageData(MAP, MAP), d = img.data, step = t.n / MAP;
    for (let v = 0; v < MAP; v++) for (let u = 0; u < MAP; u++) {
      // +X is to the left and +Z is up, as seen from above with the truck's heading 0 pointing up the map.
      const ix = Math.round(t.n - (u + 0.5) * step), iz = Math.round(t.n - (v + 0.5) * step), k = iz * t.nv + ix, h = t.heights[k];
      const gx = (t.heights[k + (ix <= t.n - 4 ? 4 : 0)] - t.heights[k - (ix >= 4 ? 4 : 0)]) / 4, gz = (t.heights[k + (iz <= t.n - 4 ? 4 * t.nv : 0)] - t.heights[k - (iz >= 4 ? 4 * t.nv : 0)]) / 4;
      const a = TONES[t.surf[k]][0], b = TONES[t.surf[k]][1], shade = clamp(0.95 - 0.9 * (gx * 0.52 + gz * 0.64), 0.45, 1.5);
      let r = (a.r + b.r) * 0.5, gr = (a.g + b.g) * 0.5, bl = (a.b + b.b) * 0.5;
      if (h > 70) { const s = clamp((h - 70) / 45, 0, 1); r += (0.9 - r) * s; gr += (0.92 - gr) * s; bl += (0.93 - bl) * s; }
      if (h < t.waterY) { r = 0.05; gr = 0.22; bl = 0.26; }
      const o = (v * MAP + u) * 4;   // tones are linear light; the square root is near enough to the screen curve
      d[o] = Math.sqrt(r) * shade * 255; d[o + 1] = Math.sqrt(gr) * shade * 255; d[o + 2] = Math.sqrt(bl) * shade * 255; d[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this._drawMarks();
  }

  _drawMarks() {
    const g = this.map.getContext('2d'), t = this.terrain, c = this.cam, s = this.map.width / t.size;
    const X = (x) => (t.half - x) * s, Y = (z) => (t.half - z) * s;
    g.imageSmoothingEnabled = true; g.drawImage(this.mapBase, 0, 0, this.map.width, this.map.height);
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
    TOOLS.forEach((tool, i) => $('ed-tools').append(radio(() => this._tool(i), el('b', { textContent: String((i + 1) % 10) }), tool.name)));
    SURFACES.forEach((s, i) => {
      const chip = el('i'); chip.style.background = `#${TONES[i][1].getHexString()}`;
      $('ed-surfaces').append(radio(() => this._surface(i), chip, s.name));
    });
    KINDS.forEach((name, i) => $('ed-kinds').append(radio(() => { this.kind = i; this._tool(this.tool); }, name)));
    const slider = (id, get, set) => { const input = $(id); input.value = get(); input.addEventListener('input', () => { set(Number(input.value)); this._labels(); }); };
    slider('ed-size', () => Math.round(100 * Math.log(this.size / SIZE.lo) / Math.log(SIZE.hi / SIZE.lo)), (v) => { this.size = SIZE.lo * Math.pow(SIZE.hi / SIZE.lo, v / 100); });
    slider('ed-strength', () => this.strength * 100, (v) => { this.strength = v / 100; });
    slider('ed-edge', () => (1 - this.hard) * 100, (v) => { this.hard = 1 - v / 100; });
    slider('ed-feature', () => Math.round(100 * Math.log(this.feature / 0.6) / Math.log(20 / 0.6)), (v) => { this.feature = 0.6 * Math.pow(20 / 0.6, v / 100); });
    $('ed-lock').addEventListener('change', (e) => { this.lock = e.target.checked; });
    $('ed-undo').onclick = () => this.undo(); $('ed-redo').onclick = () => this.redo();
    $('ed-export').onclick = () => this._export(); $('ed-reset').onclick = () => this._reset();
    $('ed-import').onclick = () => $('ed-file').click();
    $('ed-file').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) this._import(f); });
    $('ed-drive').onclick = () => this.onDrive(this.cam.x, this.cam.z, this.cam.yaw);
    $('ed-back').onclick = () => this.onDrive(null);
    this._surface(this.surface);
  }

  _tool(i) {
    this._endStroke(true);
    this.tool = i;
    const tool = TOOLS[i];
    [...$('ed-tools').children].forEach((b, j) => b.setAttribute('aria-checked', j === i));
    [...$('ed-kinds').children].forEach((b, j) => b.setAttribute('aria-checked', j === this.kind));
    $('ed-hint').textContent = tool.hint;
    $('ed-strength-row').hidden = !tool.uses.includes('s');
    $('ed-edge-row').hidden = !tool.uses.includes('e');
    $('ed-surfaces').hidden = tool.id !== 'paint';
    $('ed-feature-row').hidden = tool.id !== 'roughen';
    $('ed-kinds').hidden = tool.id !== 'trees';
    $('ed-lock-row').hidden = tool.id !== 'flatten';
    this._labels();
  }

  _surface(i) {
    this.surface = i;
    [...$('ed-surfaces').children].forEach((b, j) => b.setAttribute('aria-checked', j === i));
  }

  _labels() {
    const tool = TOOLS[this.tool].id, m = (v) => (v < 10 ? v.toFixed(1) : v.toFixed(0));
    const strip = tool === 'ramp' || tool === 'block';
    $('ed-size-name').textContent = strip ? 'Width' : 'Radius';
    $('ed-size-out').textContent = `${m(strip ? this.size * 2 : this.size)} m`;
    $('ed-strength-name').textContent = tool === 'trees' ? 'Density' : tool === 'mud' ? 'Depth' : tool === 'block' ? 'Height' : 'Strength';
    $('ed-strength-out').textContent = tool === 'mud' ? `${Math.round(25 + 75 * this.strength)} cm` : tool === 'block' ? `${Math.round(this._blockHeight() * 100)} cm` : `${Math.round(this.strength * 100)} %`;
    $('ed-edge-out').textContent = `${Math.round((1 - this.hard) * 100)} %`;
    $('ed-feature-out').textContent = `${m(this.feature)} m`;
    $('ed-size').value = Math.round(100 * Math.log(this.size / SIZE.lo) / Math.log(SIZE.hi / SIZE.lo));
  }

  _buttons() { $('ed-undo').disabled = !this.history.canUndo; $('ed-redo').disabled = !this.history.canRedo; }

  _readout() {
    const out = $('ed-status'), h = this.hit, t = this.terrain, f = this.rampFrom;
    let text = 'Move the pointer over the ground';
    if (f && h) {
      const run = Math.hypot(h.x - f.x, h.z - f.z), rise = h.y - f.y, deg = Math.atan2(Math.abs(rise), run || 1e-9) * 57.2958;
      if (TOOLS[this.tool].id === 'block') text = `${this.shift ? 'Trench' : 'Block'} ${run.toFixed(1)} m long, ${(this.size * 2).toFixed(1)} m wide, ${Math.round(this._blockHeight() * 100)} cm ${this.shift ? 'deep' : 'high'}`;
      else text = `Ramp ${run.toFixed(1)} m long, ${rise >= 0 ? 'rises' : 'drops'} ${Math.abs(rise).toFixed(1)} m: ${deg.toFixed(0)}°${deg > 40 ? ', steeper than the truck can climb' : ''}`;
    } else if (h) {
      t.sample(h.x, h.z);
      const wet = t.fluid(h.x, h.z), under = wet === 1 ? t.waterY - t.h : wet === 2 ? t.fluidY - t.h : 0;
      text = `x ${h.x.toFixed(1)}  z ${h.z.toFixed(1)}  height ${t.h.toFixed(2)} m  slope ${(Math.atan(Math.hypot(t.gx, t.gz)) * 57.2958).toFixed(0)}°  ${SURFACES[t.surface(h.x, h.z)].name}${under > 0.02 ? `, ${wet === 1 ? 'water' : 'mud'} ${under.toFixed(2)} m deep` : ''}`;
    }
    if (out.textContent !== text) out.textContent = text;
  }

  // --- mouse and keys ----------------------------------------------------------------------------

  _events() {
    const cv = this.canvas, c = this.cam;
    cv.addEventListener('pointerenter', () => { this.over = true; });
    cv.addEventListener('pointerleave', () => { this.over = false; });
    cv.addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    cv.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      e.preventDefault(); cv.focus();
      try { cv.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer tracks: carry on without capture */ }
      this.px = e.clientX; this.py = e.clientY; this.shift = e.shiftKey; this.over = true;
      if (e.button === 2 || (e.button === 0 && e.altKey)) this.drag = 'orbit';
      else if (e.button === 1 || (e.button === 0 && this.keys.has('Space'))) this.drag = 'pan';
      else if (e.button === 0) { this.drag = 'tool'; this.hit = this._pick(this.px, this.py); this._startStroke(); }
    });
    cv.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      const dx = e.clientX - this.px, dy = e.clientY - this.py;
      this.px = e.clientX; this.py = e.clientY; this.shift = e.shiftKey;
      if (this.drag === 'orbit') { c.yaw -= dx * 0.005; c.pitch = clamp(c.pitch + dy * 0.004, 0.12, 1.5); }
      else if (this.drag === 'pan') {
        const m = c.dist * 2 * Math.tan(29 * Math.PI / 180) / cv.clientHeight, fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
        c.x += (fz * dx + fx * dy / Math.max(0.25, Math.sin(c.pitch))) * m; c.z += (-fx * dx + fz * dy / Math.max(0.25, Math.sin(c.pitch))) * m;
      }
    });
    const up = (e) => {
      if (!this.active) return;
      // A ramp or block ends where the pointer is let go, even when no frame was drawn since it last moved.
      if (this.drag === 'tool') { if (this.rampFrom) { this.px = e.clientX; this.py = e.clientY; this.shift = e.shiftKey; this.hit = this._pick(this.px, this.py); } this._endStroke(); }
      this.drag = null;
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', () => { if (this.active) { this._endStroke(true); this.drag = null; } });
    cv.addEventListener('wheel', (e) => {
      if (!this.active) return;
      e.preventDefault();
      const was = c.dist, h = this._pick(e.clientX, e.clientY);
      c.dist = clamp(c.dist * Math.exp(clamp(e.deltaY, -240, 240) * 0.0015), 6, 1100);
      if (h) { const k = 1 - c.dist / was; c.x += (h.x - c.x) * k; c.z += (h.z - c.z) * k; }   // keep the ground under the pointer in place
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
      this.shift = e.shiftKey;
      const typing = e.target instanceof HTMLInputElement, mod = e.metaKey || e.ctrlKey;
      if (mod && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
      if (mod && e.code === 'KeyY') { e.preventDefault(); this.redo(); return; }
      if (mod || e.altKey) return;
      if (typing && e.code.startsWith('Arrow')) return;   // the arrows belong to the slider that has the focus
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      this.keys.add(e.code);
      if (e.repeat && !/^Bracket/.test(e.code)) return;
      const digit = /^Digit(\d)$/.exec(e.code);
      if (digit) this._tool((Number(digit[1]) + 9) % 10);
      else if (e.code === 'BracketLeft' || e.code === 'BracketRight') { this.size = clamp(this.size * (e.code === 'BracketRight' ? 1.15 : 1 / 1.15), SIZE.lo, SIZE.hi); this._labels(); }
      else if (e.code === 'KeyC') { $('ed-contours').checked = !$('ed-contours').checked; }
      else if (e.code === 'KeyV') { $('ed-steep').checked = !$('ed-steep').checked; }
      else if (e.code === 'Enter' && !(e.target instanceof HTMLButtonElement)) this.onDrive(c.x, c.z, c.yaw);
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); this.shift = e.shiftKey; });
    window.addEventListener('blur', () => { this.keys.clear(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.saveAt && !this.saving) this._save(); });   // do not lose the last stroke when the tab is closed
  }
}
