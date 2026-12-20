// Editing the ground: the brushes, the record of what differs from the generated world, and the file
// format for that record. No drawing and no browser storage here, so the tests can run it under Node.
//
// A saved terrain is not a copy of the world. It is the list of 64 x 64 vertex tiles that were changed,
// each holding the height difference from the generated ground and the surface types, plus the trees and
// mud pits if those were touched. Loading generates the world from its seed and lays the record on top.

import { SURF } from './physics/config.js';

export const TILE = 64;
export const LIMITS = { lo: -30, hi: 260 };   // metres: how deep and how high the ground may be pushed
const T2 = TILE * TILE;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
const bound = (h) => (h < LIMITS.lo ? LIMITS.lo : h > LIMITS.hi ? LIMITS.hi : h);

/** Brush weight at q = distance / radius. `hard` is the share of the radius that gets the full effect. */
export const weight = (q, hard) => (q <= hard ? 1 : q >= 1 ? 0 : 1 - smooth(hard, 1, q));

/** Grid rectangle [ix0, iz0, ix1, iz1] of the vertices within r of (x, z), or null when off the map. */
export function brushRect(t, x, z, r) {
  const ix0 = Math.max(0, Math.ceil((x - r + t.half) * t.inv)), ix1 = Math.min(t.n, Math.floor((x + r + t.half) * t.inv));
  const iz0 = Math.max(0, Math.ceil((z - r + t.half) * t.inv)), iz1 = Math.min(t.n, Math.floor((z + r + t.half) * t.inv));
  return ix0 > ix1 || iz0 > iz1 ? null : [ix0, iz0, ix1, iz1];
}

export function segmentRect(t, ax, az, bx, bz, r) {
  const a = brushRect(t, Math.min(ax, bx), Math.min(az, bz), r), b = brushRect(t, Math.max(ax, bx), Math.max(az, bz), r);
  return a && b ? [a[0], a[1], b[2], b[3]] : null;
}

function each(t, x, z, r, fn) {
  const rc = brushRect(t, x, z, r);
  if (!rc) return null;
  const nv = t.nv, cell = t.cell, half = t.half, r2 = r * r;
  for (let iz = rc[1]; iz <= rc[3]; iz++) {
    const wz = iz * cell - half, dz = wz - z;
    for (let ix = rc[0]; ix <= rc[2]; ix++) {
      const wx = ix * cell - half, dx = wx - x, d2 = dx * dx + dz * dz;
      if (d2 < r2) fn(iz * nv + ix, Math.sqrt(d2) / r, wx, wz);
    }
  }
  return rc;
}

// --- brushes: each returns the grid rectangle it may have changed, or null ----------------------

/** Lift (dh > 0) or dig (dh < 0) by up to dh metres at the centre. */
export function raise(t, x, z, r, hard, dh) {
  const H = t.heights;
  return each(t, x, z, r, (k, q) => { H[k] = bound(H[k] + dh * weight(q, hard)); });
}

/** Pull the ground towards one level. k is the share of the gap closed at the centre, 0..1. */
export function flatten(t, x, z, r, hard, level, k) {
  const H = t.heights;
  return each(t, x, z, r, (i, q) => { H[i] = bound(H[i] + (level - H[i]) * k * weight(q, hard)); });
}

let scratch = new Float32Array(0);
/** Blend every point towards the average of its surroundings. */
export function smoothen(t, x, z, r, hard, k) {
  const rc = brushRect(t, x, z, r);
  if (!rc) return null;
  const H = t.heights, nv = t.nv, n = t.n, m = clamp(Math.round(r * t.inv / 8), 1, 6);
  const w = rc[2] - rc[0] + 1, rows = rc[3] - rc[1] + 1 + 2 * m, inv = 1 / ((2 * m + 1) * (2 * m + 1));
  if (scratch.length < w * rows) scratch = new Float32Array(w * rows);
  for (let j = 0; j < rows; j++) {   // sums along x, for every row the vertical pass will need
    const row = clamp(rc[1] - m + j, 0, n) * nv;
    for (let i = 0; i < w; i++) { let s = 0; for (let a = -m; a <= m; a++) s += H[row + clamp(rc[0] + i + a, 0, n)]; scratch[j * w + i] = s; }
  }
  return each(t, x, z, r, (i, q) => {
    const col = (i % nv) - rc[0], j = ((i / nv) | 0) - rc[1];
    let s = 0; for (let b = 0; b <= 2 * m; b++) s += scratch[(j + b) * w + col];
    H[i] = bound(H[i] + (s * inv - H[i]) * k * weight(q, hard));
  });
}

/** Add lumps and hollows about `scale` metres across. The pattern is fixed in the world, so repeated strokes deepen it. */
export function roughen(t, x, z, r, hard, amp, scale, noise) {
  const H = t.heights, f = 1 / scale;
  return each(t, x, z, r, (k, q, wx, wz) => {
    H[k] = bound(H[k] + amp * weight(q, hard) * (0.65 * noise(wx * f, wz * f) + 0.35 * noise(wx * f * 2.7 + 9.1, wz * f * 2.7 - 4.3)));
  });
}

/** Set the surface type inside the brush. */
export function paint(t, x, z, r, surface) {
  const S = t.surf;
  return each(t, x, z, r, (k) => { S[k] = surface; });
}

/** A straight graded strip from (ax, az) at height ha to (bx, bz) at height hb, `width` metres across. */
export function ramp(t, ax, az, ha, bx, bz, hb, width, hard) {
  const r = width / 2, rc = segmentRect(t, ax, az, bx, bz, r);
  if (!rc) return null;
  const H = t.heights, nv = t.nv, cell = t.cell, half = t.half, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9;
  for (let iz = rc[1]; iz <= rc[3]; iz++) for (let ix = rc[0]; ix <= rc[2]; ix++) {
    const x = ix * cell - half, z = iz * cell - half;
    const u = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1), q = Math.hypot(x - ax - u * dx, z - az - u * dz) / r;
    if (q >= 1) continue;
    const k = iz * nv + ix;
    H[k] = bound(H[k] + (ha + (hb - ha) * u - H[k]) * weight(q, hard));
  }
  return rc;
}

/**
 * A flat-topped block, or a trench, from (ax, az) to (bx, bz) and `width` metres across: every point inside
 * is set to `level`. No soft edge, so the faces are as steep as the grid allows: one cell wide.
 */
export function block(t, ax, az, bx, bz, width, level) {
  const r = width / 2, rc = segmentRect(t, ax, az, bx, bz, r);
  if (!rc) return null;
  const H = t.heights, nv = t.nv, cell = t.cell, half = t.half, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9, len = Math.sqrt(l2), e = 1e-6;
  for (let iz = rc[1]; iz <= rc[3]; iz++) for (let ix = rc[0]; ix <= rc[2]; ix++) {
    const x = ix * cell - half - ax, z = iz * cell - half - az, u = (x * dx + z * dz) / l2;
    if (u < -e || u > 1 + e || Math.abs(x * dz - z * dx) / len > r + e) continue;
    H[iz * nv + ix] = bound(level);
  }
  return rc;
}

/** Dig a round basin of deep mud. Returns the rectangle changed; the pit is added to terrain.mudPits. */
export function digMudPit(t, x, z, r, depth) {
  const H = t.heights, S = t.surf, y = t.heightAt(x, z);
  const rc = each(t, x, z, r * 1.5, (k, q15) => {
    const q = q15 * 1.5;   // distance in pit radii
    if (q < 1) H[k] = bound(y - depth * Math.pow(1 - q * q, 0.7));
    else H[k] = bound(y + (H[k] - y) * smooth(1, 1.5, q));
    if (q < 1.18) S[k] = SURF.MUD;
  });
  if (rc) t.mudPits = t.mudPits.concat({ x, z, rx: r, rz: r, y: y - 0.07 });
  return rc;
}

/** Drain the mud pit under (x, z). The basin stays; only the deep mud goes. */
export function removeMudPit(t, x, z) {
  const keep = t.mudPits.filter((p) => ((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2 >= 1);
  if (keep.length === t.mudPits.length) return false;
  t.mudPits = keep;
  return true;
}

/** Try to plant `count` trees inside the brush. kind: 0 conifer, 1 broadleaf, 2 mixed. Returns how many took. */
export function plantTrees(t, x, z, r, count, kind, rand = Math.random) {
  const near = t.trees.filter((o) => Math.abs(o.x - x) < r + 3 && Math.abs(o.z - z) < r + 3), added = [];
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2, d = r * Math.sqrt(rand()), tx = x + Math.cos(a) * d, tz = z + Math.sin(a) * d;
    if (Math.abs(tx) > t.half - 4 || Math.abs(tz) > t.half - 4) continue;
    t.sample(tx, tz);
    if (t.h < t.waterY + 0.4 || t.gx * t.gx + t.gz * t.gz > 0.36) continue;   // not in water, not on a cliff
    if (near.some((o) => (o.x - tx) * (o.x - tx) + (o.z - tz) * (o.z - tz) < 9)) continue;
    const tree = { x: tx, z: tz, y: t.h - 0.3, r: 0.17 + rand() * 0.14, h: 7 + rand() * 8, kind: kind === 2 ? (rand() < 0.7 ? 0 : 1) : kind, rot: rand() * 40 };
    near.push(tree); added.push(tree);
  }
  if (!added.length) return 0;
  t.trees = t.trees.concat(added); t.treesEdited = true; t.indexTrees();
  return added.length;
}

export function removeTrees(t, x, z, r) {
  const keep = t.trees.filter((o) => (o.x - x) * (o.x - x) + (o.z - z) * (o.z - z) >= r * r), gone = t.trees.length - keep.length;
  if (!gone) return 0;
  t.trees = keep; t.treesEdited = true; t.indexTrees();
  return gone;
}

/** After the ground changed: stand the trees back on it and find the water again. */
export function settle(t, rc) {
  const x0 = rc ? rc[0] * t.cell - t.half - 1 : -Infinity, x1 = rc ? rc[2] * t.cell - t.half + 1 : Infinity;
  const z0 = rc ? rc[1] * t.cell - t.half - 1 : -Infinity, z1 = rc ? rc[3] * t.cell - t.half + 1 : Infinity;
  for (const o of t.trees) if (o.x >= x0 && o.x <= x1 && o.z >= z0 && o.z <= z1) o.y = t.heightAt(o.x, o.z) - 0.3;
  t.rebuildFluid();
}

// --- the record of changes ---------------------------------------------------------------------

export const tilesAcross = (t) => Math.ceil(t.nv / TILE);

/** Grid rectangle covered by tile `id`. */
export function tileSpan(t, id) {
  const nt = tilesAcross(t), tx = id % nt, tz = (id / nt) | 0;
  return [tx * TILE, tz * TILE, Math.min(tx * TILE + TILE - 1, t.n), Math.min(tz * TILE + TILE - 1, t.n)];
}

// A few heights at fixed spots. If a saved record was made on a different generated world, they differ.
function probe(t) {
  const out = [], len = t.heights.length;
  for (let i = 0; i < 48; i++) out.push(Math.round(t.heights[(i * 86243 + 4099) % len] * 1000) / 1000);
  return out;
}

const copyPit = (p) => ({ x: p.x, z: p.z, rx: p.rx, rz: p.rz, y: p.y });
const samePits = (a, b) => a.length === b.length && a.every((p, i) => p.x === b[i].x && p.z === b[i].z && p.rx === b[i].rx && p.rz === b[i].rz && p.y === b[i].y);

/** Remember the generated world, so edits can be measured against it and undone wholesale. */
export function snapshotBase(t) {
  return { heights: t.heights.slice(), surf: t.surf.slice(), trees: t.trees.map((o) => ({ ...o })), mudPits: t.mudPits.map(copyPit), probe: probe(t) };
}

/** Put the generated world back. */
export function restoreBase(t, base) {
  t.heights.set(base.heights); t.surf.set(base.surf);
  t.trees = base.trees.map((o) => ({ ...o })); t.treesEdited = false; t.mudPits = base.mudPits.map(copyPit);
  t.indexTrees(); t.rebuildFluid();
}

/** Everything that differs from the generated world. */
export function collectEdits(t, base) {
  const H = t.heights, S = t.surf, BH = base.heights, BS = base.surf, nv = t.nv, nt = tilesAcross(t), tiles = [];
  for (let id = 0; id < nt * nt; id++) {
    const [x0, z0, x1, z1] = tileSpan(t, id);
    let changed = false;
    scan: for (let iz = z0; iz <= z1; iz++) for (let k = iz * nv + x0, e = iz * nv + x1; k <= e; k++) if (H[k] !== BH[k] || S[k] !== BS[k]) { changed = true; break scan; }
    if (!changed) continue;
    const dh = new Float32Array(T2), s = new Uint8Array(T2);
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) { const k = iz * nv + ix, j = (iz - z0) * TILE + ix - x0; dh[j] = H[k] - BH[k]; s[j] = S[k]; }
    tiles.push({ id, dh, s });
  }
  let trees = null;
  if (t.treesEdited) {
    trees = new Float32Array(t.trees.length * 6);
    t.trees.forEach((o, i) => trees.set([o.x, o.z, o.r, o.h, o.kind, o.rot], i * 6));
  }
  return { version: 1, seed: t.seed, probe: base.probe, tiles, trees, mudPits: samePits(t.mudPits, base.mudPits) ? null : t.mudPits.map(copyPit) };
}

export const isEmpty = (edits) => !edits.tiles.length && !edits.trees && !edits.mudPits;

/** True when the record was made on a generated world that is not the one in `base`: the edits still apply, but may not sit as they did. */
export function isStale(edits, base) {
  if (!Array.isArray(edits.probe) || edits.probe.length !== base.probe.length) return true;
  return edits.probe.some((v, i) => Math.abs(v - base.probe[i]) > 0.005);
}

/** Lay a record over a freshly generated world. */
export function applyEdits(t, edits) {
  const H = t.heights, S = t.surf, nv = t.nv, nt = tilesAcross(t);
  for (const tile of edits.tiles) {
    if (!(tile.id >= 0 && tile.id < nt * nt)) continue;
    const [x0, z0, x1, z1] = tileSpan(t, tile.id);
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const k = iz * nv + ix, j = (iz - z0) * TILE + ix - x0;
      H[k] = bound(H[k] + tile.dh[j]);
      if (tile.s[j] < 7) S[k] = tile.s[j];
    }
  }
  if (edits.trees) {
    const a = edits.trees; t.trees = [];
    for (let i = 0; i + 5 < a.length; i += 6) t.trees.push({ x: a[i], z: a[i + 1], y: 0, r: a[i + 2], h: a[i + 3], kind: a[i + 4] ? 1 : 0, rot: a[i + 5] });
    t.treesEdited = true;
  }
  if (edits.mudPits) t.mudPits = edits.mudPits.map(copyPit);
  t.indexTrees(); settle(t);
}

// --- file format: 'LRT1', header length, JSON header, then the tile heights, the trees and the tile surfaces ---

const MAGIC = 0x3154524c;   // 'LRT1', little-endian

export function encode(edits) {
  const header = new TextEncoder().encode(JSON.stringify({
    format: 'low-range-terrain', version: 1, seed: edits.seed, probe: edits.probe, tile: TILE,
    tiles: edits.tiles.map((x) => x.id), trees: edits.trees ? edits.trees.length / 6 : -1, mudPits: edits.mudPits,
  }));
  const pad = (4 - (header.length & 3)) & 3, n = edits.tiles.length, nTrees = edits.trees ? edits.trees.length : 0;
  const buf = new ArrayBuffer(8 + header.length + pad + n * T2 * 4 + nTrees * 4 + n * T2);
  const view = new DataView(buf), bytes = new Uint8Array(buf);
  view.setUint32(0, MAGIC, true); view.setUint32(4, header.length, true); bytes.set(header, 8);
  let o = 8 + header.length + pad;
  for (const x of edits.tiles) { new Float32Array(buf, o, T2).set(x.dh); o += T2 * 4; }
  if (nTrees) { new Float32Array(buf, o, nTrees).set(edits.trees); o += nTrees * 4; }
  for (const x of edits.tiles) { bytes.set(x.s, o); o += T2; }
  return buf;
}

/** Throws an Error whose message says, in plain words, what is wrong with the file. */
export function decode(buf) {
  const damaged = 'The terrain file is cut short or damaged. Export it again from the editor.';
  if (!(buf instanceof ArrayBuffer) || buf.byteLength < 8 || new DataView(buf).getUint32(0, true) !== MAGIC) throw new Error('This is not a Low Range terrain file. Pick a file made with Export in the terrain editor.');
  const len = new DataView(buf).getUint32(4, true);
  if (8 + len > buf.byteLength) throw new Error(damaged);
  let h;
  try { h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len))); } catch { throw new Error(damaged); }
  if (h.format !== 'low-range-terrain' || !Array.isArray(h.tiles)) throw new Error(damaged);
  if (h.version !== 1 || h.tile !== TILE) throw new Error('This terrain file was saved by a newer version of the editor. Update the simulator to open it.');
  const n = h.tiles.length, nTrees = h.trees > 0 ? h.trees * 6 : 0;
  let o = 8 + len + ((4 - (len & 3)) & 3);
  if (o + n * T2 * 4 + nTrees * 4 + n * T2 > buf.byteLength) throw new Error(damaged);
  const tiles = h.tiles.map((id) => ({ id, dh: null, s: null }));
  for (const x of tiles) { x.dh = new Float32Array(buf.slice(o, o + T2 * 4)); o += T2 * 4; }
  const trees = h.trees >= 0 ? new Float32Array(buf.slice(o, o + nTrees * 4)) : null; o += nTrees * 4;
  for (const x of tiles) { x.s = new Uint8Array(buf.slice(o, o + T2)); o += T2; }
  for (const x of tiles) for (let i = 0; i < T2; i++) if (!Number.isFinite(x.dh[i])) throw new Error(damaged);
  const pits = Array.isArray(h.mudPits) ? h.mudPits.filter((p) => p && [p.x, p.z, p.rx, p.rz, p.y].every(Number.isFinite) && p.rx > 0 && p.rz > 0).map(copyPit) : null;
  return { version: 1, seed: h.seed, probe: h.probe, tiles, trees, mudPits: pits };
}
