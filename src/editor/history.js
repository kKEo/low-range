// Undo and redo for terrain edits. A stroke records the 64 x 64 vertex tiles it touches, before and after,
// together with the lists of trees, mud pits, pools and roads if they changed. Nothing here draws.

import { TILE, tileSpan, tilesAcross } from '../terrainEdit.js';

const T2 = TILE * TILE, TILE_BYTES = T2 * 14;   // two copies of the heights, of the surfaces and of the mud in the ruts

export class History {
  constructor(terrain, limit = 200e6) {
    this.t = terrain; this.limit = limit;
    this.done = []; this.undone = []; this.open = null; this.bytes = 0;
  }

  get canUndo() { return this.done.length > 0; }
  get canRedo() { return this.undone.length > 0; }

  /** Start a stroke. Call touch() before each change to the ground, then commit(). */
  begin(label) {
    const t = this.t;
    this.open = { label, tiles: new Map(), rect: null, trees: t.trees, edited: !!t.treesEdited, mud: t.mudPits, pools: t.pools, roads: t.roads };
  }

  /** Give up the stroke that is open: for one that turned out to change nothing. */
  cancel() { this.open = null; }

  /** The vertices in grid rectangle rc are about to change. */
  touch(rc) {
    const o = this.open;
    if (!o || !rc) return;
    const nt = tilesAcross(this.t);
    for (let tz = (rc[1] / TILE) | 0; tz <= ((rc[3] / TILE) | 0); tz++) for (let tx = (rc[0] / TILE) | 0; tx <= ((rc[2] / TILE) | 0); tx++) {
      const id = tz * nt + tx;
      if (!o.tiles.has(id)) o.tiles.set(id, { before: this._copy(id), after: null });
    }
    o.rect = o.rect ? [Math.min(o.rect[0], rc[0]), Math.min(o.rect[1], rc[1]), Math.max(o.rect[2], rc[2]), Math.max(o.rect[3], rc[3])] : rc.slice();
  }

  /** End the stroke. Returns the entry, or null when nothing changed. */
  commit() {
    const o = this.open, t = this.t;
    this.open = null;
    if (!o) return null;
    o.treesAfter = t.trees; o.editedAfter = !!t.treesEdited; o.mudAfter = t.mudPits; o.poolsAfter = t.pools; o.roadsAfter = t.roads;
    if (!o.tiles.size && o.trees === o.treesAfter && o.mud === o.mudAfter && o.pools === o.poolsAfter && o.roads === o.roadsAfter) return null;
    for (const [id, e] of o.tiles) e.after = this._copy(id);
    o.bytes = o.tiles.size * TILE_BYTES;
    for (const u of this.undone) this.bytes -= u.bytes;
    this.undone.length = 0;
    this.done.push(o); this.bytes += o.bytes;
    while (this.bytes > this.limit && this.done.length > 1) this.bytes -= this.done.shift().bytes;
    return o;
  }

  /** Step back. Returns the entry that was undone (its rect says where to redraw), or null. */
  undo() {
    const o = this.done.pop();
    if (!o) return null;
    for (const [id, e] of o.tiles) this._write(id, e.before);
    this._lists(o.trees, o.edited, o.mud, o.pools, o.roads);
    this.undone.push(o);
    return o;
  }

  redo() {
    const o = this.undone.pop();
    if (!o) return null;
    for (const [id, e] of o.tiles) this._write(id, e.after);
    this._lists(o.treesAfter, o.editedAfter, o.mudAfter, o.poolsAfter, o.roadsAfter);
    this.done.push(o);
    return o;
  }

  /** Step back and forget the step, as if it had never been: for a stroke that was not meant. Returns the entry, or null. */
  takeBack() {
    const o = this.undo();
    if (o) { this.undone.pop(); this.bytes -= o.bytes; }
    return o;
  }

  _lists(trees, edited, mud, pools, roads) {
    const t = this.t;
    if (t.trees !== trees) { t.trees = trees; t.indexTrees(); }
    t.treesEdited = edited; t.mudPits = mud; t.pools = pools; t.roads = roads;
  }

  _copy(id) {
    const t = this.t, [x0, z0, x1, z1] = tileSpan(t, id), w = x1 - x0 + 1, h = new Float32Array(T2), s = new Uint8Array(T2), m = new Uint16Array(T2);
    for (let iz = z0; iz <= z1; iz++) {
      const k = iz * t.nv + x0, j = (iz - z0) * TILE;
      h.set(t.heights.subarray(k, k + w), j); s.set(t.surf.subarray(k, k + w), j); m.set(t.mud.subarray(k, k + w), j);
    }
    return { h, s, m };
  }

  _write(id, c) {
    const t = this.t, [x0, z0, x1, z1] = tileSpan(t, id), w = x1 - x0 + 1;
    for (let iz = z0; iz <= z1; iz++) {
      const k = iz * t.nv + x0, j = (iz - z0) * TILE;
      t.heights.set(c.h.subarray(j, j + w), k); t.surf.set(c.s.subarray(j, j + w), k); t.mud.set(c.m.subarray(j, j + w), k);
    }
  }
}
