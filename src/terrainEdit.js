// Editing the ground: the brushes, the record of what differs from the generated world, and the file
// format for that record. No drawing and no browser storage here, so the tests can run it under Node.
//
// A saved terrain is not a copy of the world. It is the list of 64 x 64 vertex tiles that were changed,
// each holding the height difference from the generated ground, the surfaces and any mud in the ruts, plus the trees, the mud
// pits, the pools and the roads if those were touched. Loading generates the world from its seed and lays the record on top.

import { RUT } from './physics/config.js';
import { SURF, GROUND_SURFACES, RUTS, FILE_VERSION, surfaceTable, surfaceMap } from './surfaces.js';
import { packMud, mudBelow, mudHole, mudThin, MUD } from './rutMud.js';
import { POOLS, AREA, BRIM } from './pools.js';
import { simplex } from './terrain.js';
import { PROPS, PROP, MIXED, sizeOf, turnFor, propTable, propMap, oldKind } from './props.js';

export const TILE = 64;
export const LIMITS = { lo: -30, hi: 260 };   // metres: how deep and how high the ground may be pushed
const T2 = TILE * TILE;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const bound = (h) => (h < LIMITS.lo ? LIMITS.lo : h > LIMITS.hi ? LIMITS.hi : h);

/** Brush weight at q = distance / radius. `hard` is the share of the radius that gets the full effect. */
export const weight = (q, hard) => (q <= hard ? 1 : q >= 1 ? 0 : 1 - smooth(hard, 1, q));

/**
 * How far a ground point with surface byte s sits below the ground it was worn into: the depth of its rut, metres.
 * Ruts are wear on the surface (see "ruts and roads" below), so the brushes that grade the ground work on the
 * ground under them and the ruts ride along.
 */
export const rutDepth = (s) => (s > 7 ? RUTS[s & 7].depth * (s >> 3) / RUT.levels : 0);
/** The same for ground point k with everything that was taken out of it: its rut, and the hole under the mud in it. */
export const dugDepth = (t, k) => rutDepth(t.surf[k]) + (t.mud[k] === 0 ? 0 : mudHole(t.mud[k]));

/** The level the mud in the rut stands at, at ground point k that has some. */
export const mudLevel = (t, k) => t.heights[k] + dugDepth(t, k) - mudBelow(t.mud[k]);
/**
 * The mud in the ruts as it is drawn at ground point k: [the level it stands at, how thin it is]. A point without mud takes the mean of the
 * mud in the points round it, since mud ends inside the ground's triangles and not at their corners; null when there is none there either.
 */
export function mudAt(t, k) {
  const { mud: M, nv, n: N } = t;
  if (M[k] !== 0) return [mudLevel(t, k), mudThin(M[k])];
  const i = k % nv, j = (k - i) / nv;
  let y = 0, thin = 0, n = 0;
  for (let b = Math.max(0, j - 1); b <= Math.min(N, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(N, i + 1); a++) { const q = b * nv + a; if (M[q] !== 0) { y += mudLevel(t, q); thin += mudThin(M[q]); n++; } }
  return n ? [y / n, thin / n] : null;
}

/** How deep the water of a pool is at ground point k, metres: down to the ground, or to the mud in the rut there. 0 where there is none, or where the mud stands higher. */
export function poolDepth(t, k) {
  if (t.pooled === null || t.pooled[k] === 0) return 0;
  const h = t.heights[k];
  return Math.max(0, t.poolY[t.pooled[k]] - (t.mud[k] === 0 ? h : Math.max(h, mudLevel(t, k))));
}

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
  return each(t, x, z, r, (i, q) => { H[i] = bound(H[i] + (level - dugDepth(t, i) - H[i]) * k * weight(q, hard)); });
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
    for (let i = 0; i < w; i++) { let s = 0; for (let a = -m; a <= m; a++) { const c = row + clamp(rc[0] + i + a, 0, n); s += H[c] + dugDepth(t, c); } scratch[j * w + i] = s; }
  }
  return each(t, x, z, r, (i, q) => {
    const col = (i % nv) - rc[0], j = ((i / nv) | 0) - rc[1];
    let s = 0; for (let b = 0; b <= 2 * m; b++) s += scratch[(j + b) * w + col];
    H[i] = bound(H[i] + (s * inv - dugDepth(t, i) - H[i]) * k * weight(q, hard));
  });
}

/** Add lumps and hollows about `scale` metres across. The pattern is fixed in the world, so repeated strokes deepen it. */
export function roughen(t, x, z, r, hard, amp, scale, noise) {
  const H = t.heights, f = 1 / scale;
  return each(t, x, z, r, (k, q, wx, wz) => {
    H[k] = bound(H[k] + amp * weight(q, hard) * (0.65 * noise(wx * f, wz * f) + 0.35 * noise(wx * f * 2.7 + 9.1, wz * f * 2.7 - 4.3)));
  });
}

/** Set the surface type inside the brush. Ruts stay as worn as they were, and become as deep as the new surface makes them. Mud in them stays, except on a surface that does not rut. */
export function paint(t, x, z, r, surface) {
  const H = t.heights, S = t.surf, M = t.mud;
  return each(t, x, z, r, (k) => {
    if (M[k] !== 0 && !(RUTS[surface].depth > 0)) { H[k] = bound(H[k] + mudHole(M[k])); M[k] = 0; }
    const was = S[k], now = (was & ~7) | surface;
    if (was > 7) H[k] = bound(H[k] + rutDepth(was) - rutDepth(now));
    S[k] = now;
  });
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
    H[k] = bound(H[k] + (ha + (hb - ha) * u - dugDepth(t, k) - H[k]) * weight(q, hard));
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
    const k = iz * nv + ix;
    H[k] = bound(level - dugDepth(t, k));
  }
  return rc;
}

/** Dig a round basin of deep mud. Returns the rectangle changed; the pit is added to terrain.mudPits. */
export function digMudPit(t, x, z, r, depth) {
  const H = t.heights, S = t.surf, y = bareHeight(t, x, z);
  const rc = each(t, x, z, r * 1.5, (k, q15) => {
    const q = q15 * 1.5;   // distance in pit radii
    const rut = dugDepth(t, k), g = q < 1 ? y - depth * Math.pow(1 - q * q, 0.7) : y + (H[k] + rut - y) * smooth(1, 1.5, q);
    if (q < 1.18) { H[k] = bound(g); S[k] = SURF.MUD; t.mud[k] = 0; }   // fresh mud: any ruts are gone
    else H[k] = bound(g - rut);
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

// --- puddles and pools ------------------------------------------------------------------------------
//
// What a pool is, and how its water finds its level, is in pools.js.

/** Tells of a pool whether it has its point in the water at (x, z). Of none when no pool's water is there. */
const partOf = (t, x, z) => { const here = t.poolAt(x, z); return (p) => here !== 0 && t.poolAt(p.x, p.z) === here; };
/** Does the pool at place i of the list hold no water? So it is with one whose rim was cut. It stays in the list, for its water comes back when the rim does. */
const isDry = (t, i) => !(t.poolY[i + 1] > -Infinity);

/**
 * Fill the hollow at (x, z) with water up to `level`, or as high as it holds. It takes the place of any pool's water that is there.
 * Returns the level it stands at, or null when no water holds there or the ground has as many pools as it can: then nothing has changed.
 */
export function fillPool(t, x, z, level) {
  const was = t.pools, part = partOf(t, x, z), rest = was.filter((p) => !part(p));
  if (rest.length >= POOLS) return null;
  t.pools = rest.concat({ x, z, y: level }); t.rebuildPools();
  if (t.poolAt(x, z)) return t.poolLevel(x, z);
  t.pools = was; t.rebuildPools();
  return null;
}

/**
 * Let the pool's water at (x, z) out: every pool that has its point in it goes. So does every pool without water whose point is within r
 * metres of the spot: nothing shows where those are, and they still count among the pools a ground can have. Returns false when there is neither.
 */
export function drainPool(t, x, z, r = 0) {
  const part = partOf(t, x, z), rest = t.pools.filter((p, i) => !part(p) && !(isDry(t, i) && Math.hypot(p.x - x, p.z - z) <= r));
  if (rest.length === t.pools.length) return false;
  t.pools = rest; t.rebuildPools();
  return true;
}

/**
 * The least and the greatest radius of a basin that digPool digs on this ground, metres. In a narrower one no ground point may lie deep
 * enough to hold water, and the water of a wider one could cover more than AREA, counted in ground points, and run off.
 */
export const poolSizes = (t) => [1.5 * t.cell, Math.sqrt(AREA / Math.PI) - t.cell * Math.SQRT1_2];

/**
 * Dig a round basin with a level rim, and fill it as high as the rim holds it: the water's edge is r metres from its middle all round, give or
 * take a grid cell, and in the middle it is `depth` metres deep, over `mud` metres of deep mud when that is given. The ground is changed up
 * to 1.5 (r + a cell) from the middle. It takes the place of the mud pit that is there and of any that has its middle in the basin, or their
 * mud would stand over the water; and of the pools in the basin that hold no water.
 * Dug in the water of another pool, that water stays, at its level.
 * Like the brushes it returns the rectangle changed, and the water is there once the ground was settled. null when no pool can be dug, and
 * then nothing has changed: r is not one of poolSizes, the basin does not fit on the map, the ground is so low that the water at 0 m would
 * fill it, or it has as many pools as it can.
 */
export function digPool(t, x, z, r, depth, mud = 0) {
  const [least, most] = poolSizes(t), room = t.half - t.cell - r;
  if (!(r >= least && r <= most && Math.abs(x) <= room && Math.abs(z) <= room)) return null;
  const H = t.heights, S = t.surf, y = bareHeight(t, x, z), top = y - BRIM - 1e-4, deep = depth + mud, inside = (p) => Math.hypot(p.x - x, p.z - z) < r;   // top: a hair under what the rim holds, for heights come back from a file a little off
  const others = t.pools.filter((p, i) => !(isDry(t, i) && inside(p)));
  if (top <= t.waterY || others.length >= POOLS) return null;
  const rim = 1 + 1.5 * t.cell / r, end = rim + 0.5;   // in radii: a rim so wide that no two neighbours on the grid lie on either side of it, and the bank beyond it
  // The basin ends short of the radius, for the water goes on from the last ground point in it most of the way to the next one. Its bottom is a
  // bowl, but goes down from the edge by 1 in 4 at least, or a shallow pool would end in a wide film of water that looks dry.
  const w = r - 0.45 * t.cell, under = (q) => Math.max(deep * Math.pow(1 - q * q, 0.7), Math.min(deep, w * (1 - q) / 4));
  const soft = mud > 0 ? Math.max(Math.sqrt(1 - Math.pow(depth / deep, 1 / 0.7)), 1 - 4 * depth / w) : 0;   // how far out the mud goes: to where the bottom comes up through it
  const rc = each(t, x, z, r * end, (k, part) => {
    const q = part * end, rut = dugDepth(t, k);
    if (q > rim) { H[k] = bound(y + (H[k] + rut - y) * smooth(rim, end, q) - rut); return; }
    const s = q * r / w; H[k] = bound(s < 1 ? top - under(s) : y); S[k] = s < soft * 1.18 ? SURF.MUD : S[k] & 7; t.mud[k] = 0;   // no ruts up to the rim: the water would run out along them
  });
  removeMudPit(t, x, z); t.mudPits = t.mudPits.filter((p) => !inside(p)); t.pools = others.concat({ x, z, y: top });
  if (soft) t.mudPits = t.mudPits.concat({ x, z, rx: w * soft, rz: w * soft, y: top - depth });
  return rc;
}

// --- ruts and roads ---------------------------------------------------------------------------------
//
// A rut is wear on the surface, not a shape dug by hand. Every ground point holds its surface type and how
// worn it is, and sits that share of the type's rut depth (its "rut" row in surfaces.js) below the ground. So one road
// is deep in mud, shallow on gravel and absent on rock, and painting a road with another surface changes
// its ruts. A rut only means something as a line, so ruts are laid along a path, and the centre lines of
// the paths are kept in terrain.roads: that is what lets a road be carried on from where it stops.

/** Half the width of one rut on this terrain's grid, which cannot show a trough much narrower than its cells. */
const rutHalf = (t, type) => Math.max(RUTS[type].half, 1.4 * t.cell);

/** How far a road reaches to each side of its centre line. */
export function roadReach(t) {
  let w = 0;
  for (let i = 0; i < RUTS.length; i++) if (RUTS[i].depth > 0) w = Math.max(w, rutHalf(t, i));
  return RUT.gauge / 2 + w;
}

/** Grid rectangle round a path from its point `from` on, or null when that is off the map. */
export function pathRect(t, pts, from = 0) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = Math.max(0, from); i < pts.length; i++) { x0 = Math.min(x0, pts[i][0]); x1 = Math.max(x1, pts[i][0]); z0 = Math.min(z0, pts[i][1]); z1 = Math.max(z1, pts[i][1]); }
  return x0 > x1 ? null : segmentRect(t, x0, z0, x1, z1, roadReach(t));
}

/**
 * Carve roads into the ground and add them to terrain.roads: along each line of `lines`, [[x, z], ...] with its points about
 * 2 m apart, the ground is levelled across and goes over into the country beside it. Nothing is worn: see ruts.
 *   opts.profiles   for each line its height at every one of its points, metres. The road is carved from those alone. Without
 *                   them its heights are sampled from the ground and smoothed, which does for a road in open country, but not
 *                   where two legs of one run close by at different heights: there the ground between them falls off a step.
 *   opts.natural    where the heights are sampled: how much of the ground's own profile to keep at (x, z), 0 .. 1
 *   opts.surface    what the road is made of
 *   opts.wide       how far to either side of its line it is level, metres
 * Both ends of a line come to the height of what is there, a line before it or else the ground, and where two lines
 * overlap the ground goes over from the one to the other.
 */
export function carveRoads(t, lines, { profiles = null, natural = () => 0, surface = SURF.DIRT, wide = 2.6 } = {}) {
  const nv = t.nv, H = t.heights, S = t.surf, W = wide, R = wide + 5.4, EASE = 30;       // EASE: over how many metres the end of a road comes to the height it has to meet
  const D = new Float32Array(nv * nv).fill(99), T = new Float32Array(nv * nv);   // how far each ground point is from the nearest road, and the road's height there
  const d1 = new Float32Array(nv * nv), t1 = new Float32Array(nv * nv);          // the same for one road alone
  const fade = profiles ? (d) => R - d : () => 1;   // how much a road has to say where another one runs too: less and less towards the rim of its reach, or there would be a step across the other where it begins. The open world has those steps, a few centimetres high, and keeps them: its ground may not change
  lines.forEach((P, line) => {
    const raw = profiles ? profiles[line] : P.map(([x, z]) => (t.heightAt(x, z) + t.heightAt(x + 3, z) + t.heightAt(x - 3, z) + t.heightAt(x, z + 3) + t.heightAt(x, z - 3)) / 5);
    let h = raw.slice();
    if (!profiles) {
      for (let it = 0; it < 4; it++) {
        const o = h.slice();
        for (let i = 0; i < h.length; i++) { let s = 0, n = 0; for (let j = Math.max(0, i - 6); j <= Math.min(h.length - 1, i + 6); j++) { s += o[j]; n++; } h[i] = s / n; }
      }
      h = h.map((v, i) => lerp(v, t.heightAt(P[i][0], P[i][1]), natural(P[i][0], P[i][1])));
    }
    const far = [0]; for (let i = 1; i < P.length; i++) far.push(far[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    for (const [i, from] of [[0, 0], [P.length - 1, far[P.length - 1]]]) {
      const k = Math.round((P[i][1] + t.half) * t.inv) * nv + Math.round((P[i][0] + t.half) * t.inv), off = (D[k] < W ? T[k] : raw[i]) - h[i];
      h = h.map((v, j) => v + off * (1 - smooth(0, EASE, Math.abs(far[j] - from))));
    }
    // Each ground point takes the road's height at the nearest spot on the centre line, interpolated
    // along the segment. Taking it from the nearest sample instead turns every gradient into a staircase.
    d1.fill(99);
    for (let i = 0; i < P.length - 1; i++) {
      const ax = P[i][0], az = P[i][1], dx = P[i + 1][0] - ax, dz = P[i + 1][1] - az, l2 = dx * dx + dz * dz || 1e-9;
      t._stamp(Math.min(ax, ax + dx) - R, Math.max(ax, ax + dx) + R, Math.min(az, az + dz) - R, Math.max(az, az + dz) + R, (x, z, k) => {
        const u = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1), d = Math.hypot(x - ax - u * dx, z - az - u * dz);
        if (d < d1[k]) { d1[k] = d; t1[k] = h[i] + (h[i + 1] - h[i]) * u; }
      });
    }
    for (let k = 0; k < D.length; k++) {
      const a = D[k], b = d1[k];
      if (b >= R) continue;
      const p = b * fade(a), q = a * fade(b);
      T[k] = a < R && p + q > 0 ? (T[k] * p + t1[k] * q) / (p + q) : t1[k]; D[k] = Math.min(a, b);
    }
    t.roads.push(P);
  });
  for (let k = 0; k < D.length; k++) {
    const d = D[k];
    if (d >= R) continue;
    H[k] = lerp(H[k], T[k], 1 - smooth(W, R, d));
    if (d < W + 0.4 && H[k] > 0.3) S[k] = surface;
  }
}

/**
 * Wear a pair of ruts, one wheel track apart, along the path pts = [[x, z], ...]. `wear` is 0 .. 1, or a
 * function of (x, z) that gives it. How deep and how wide the ruts come out is up to the surface at each point.
 * Wear only deepens: ground worn at least this much already stays as it is, so a path can be laid again longer,
 * carried on from its end, or crossed by another, and the ruts join without a seam.
 *   opts.fade  [first, last]: whether the ruts run out towards that end of the path (the default) or stop
 *              square, as they should where the path joins ruts that are already there
 *   opts.from  work only round the path from this point on; the part before it is already laid
 * Returns how many ground points got deeper.
 */
export function ruts(t, pts, wear, opts = {}) {
  const n = pts.length;
  if (n < 2) return 0;
  const H = t.heights, S = t.surf, nv = t.nv, cell = t.cell, half = t.half, g = RUT.gauge / 2, reach = roadReach(t), L = RUT.levels;
  const fadeIn = opts.fade ? opts.fade[0] : true, fadeOut = opts.fade ? opts.fade[1] : true, fn = typeof wear === 'function' ? wear : null;
  const cum = new Float64Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const total = cum[n - 1];
  let worn = 0;
  for (let i = clamp(opts.from || 0, 0, n - 2); i < n - 1; i++) {
    const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1], rc = segmentRect(t, ax, az, bx, bz, reach);
    if (!rc) continue;
    // A point's distance from the road is to the nearest of the segments round this one, so a bend makes no
    // second pair of ruts. Segments further along that come back here are another road crossing this one.
    let j0 = i, j1 = i;
    while (j0 > 0 && cum[i] - cum[j0] < 2 * reach) j0--;
    while (j1 < n - 2 && cum[j1 + 1] - cum[i + 1] < 2 * reach) j1++;
    for (let iz = rc[1]; iz <= rc[3]; iz++) for (let ix = rc[0]; ix <= rc[2]; ix++) {
      const k = iz * nv + ix, s = S[k], R = RUTS[s & 7];
      if (!(R.depth > 0)) continue;
      const x = ix * cell - half, z = iz * cell - half;
      let best = Infinity, arc = 0, beyond = false, near = Infinity;
      for (let j = j0; j <= j1; j++) {
        const px = pts[j][0], pz = pts[j][1], dx = pts[j + 1][0] - px, dz = pts[j + 1][1] - pz, l2 = dx * dx + dz * dz || 1e-9;
        const raw = ((x - px) * dx + (z - pz) * dz) / l2, u = clamp(raw, 0, 1), ex = x - px - u * dx, ez = z - pz - u * dz, d2 = ex * ex + ez * ez;
        if (j === i) near = d2;
        if (d2 < best) { best = d2; arc = cum[j] + u * (cum[j + 1] - cum[j]); beyond = (j === 0 && raw < 0) || (j === n - 2 && raw > 1); }
      }
      if (beyond || near >= reach * reach) continue;   // the ends are square: nothing past the first or the last point
      const hw = rutHalf(t, s & 7), e = Math.abs(Math.sqrt(best) - g);
      if (e >= hw) continue;
      let f = (fn ? fn(x, z) : wear) * (1 - smooth(Math.max(hw * 0.25, cell * 0.5), hw, e));   // a bottom wide enough for the grid to find
      if (fadeIn) f *= smooth(0, RUT.fade, arc);
      if (fadeOut) f *= smooth(0, RUT.fade, total - arc);
      const was = s >> 3, now = Math.round(L * clamp(f, 0, 1));
      if (now <= was) continue;
      H[k] = bound(H[k] - R.depth * (now - was) / L);
      S[k] = (s & 7) | (now << 3);
      worn++;
    }
  }
  return worn;
}

/** Fill in the ruts inside the brush, and any mud in them: the ground comes back as it was under them. */
export function fillRuts(t, x, z, r) {
  const H = t.heights, S = t.surf;
  return each(t, x, z, r, (k) => { const s = S[k]; if (s > 7) { H[k] = bound(H[k] + dugDepth(t, k)); S[k] = s & 7; t.mud[k] = 0; } });
}

// --- mud in the ruts --------------------------------------------------------------------------------
//
// Mud only stands where wheels have worn a rut. How deep and how thin it is changes from patch to patch: the
// patterns are fixed in the world, a few metres long, and alike but not the same in the left and the right
// rut. Mud gathers in hollows and runs off slopes. Where it is to be deeper than the rut, the bottom is dug out
// under it, so the surface does not give away how deep it is. The same settings always give the same mud, so
// a stretch can be laid again, or carried on, without a seam.

const FREE = 0.03;      // a full rut stands this far below the road beside it, metres
const patches = {};
const patchy = (seed, x, z) => 0.5 + 0.5 * clamp(1.5 * (patches[seed] ??= simplex(seed))(x, z), -1, 1);

/** How worn the bottom of the rut that ground point (ix, iz) is part of is, in steps of wear. */
function rutBottom(t, ix, iz) {
  const S = t.surf, n = t.n, m = Math.max(1, Math.round(0.5 / t.cell));
  let top = 0;
  for (let b = Math.max(0, iz - m); b <= Math.min(n, iz + m); b++) for (let a = Math.max(0, ix - m); a <= Math.min(n, ix + m); a++) top = Math.max(top, S[b * t.nv + a] >> 3);
  return top;
}

/** The mud for ground point k, which lies in a rut. o.depth: how deep it is on average, metres; o.thin: 0 sticky .. 1 slippery. */
function mudFor(t, k, o) {
  const nv = t.nv, n = t.n, cell = t.cell, ix = k % nv, iz = (k / nv) | 0, x = ix * cell - t.half, z = iz * cell - t.half, s = t.surf[k];
  const top = rutBottom(t, ix, iz), rut = RUTS[s & 7].depth * top / RUT.levels;
  const road = (a, b) => { const j = clamp(iz + b, 0, n) * nv + clamp(ix + a, 0, n); return t.heights[j] + dugDepth(t, j); };
  const m = Math.round(3 / cell), here = road(0, 0), l = road(-m, 0), r = road(m, 0), d = road(0, -m), u = road(0, m);
  const hollow = clamp(((l + r + d + u) / 4 - here) / 0.15, -1, 1), dry = smooth(0.08, 0.35, Math.hypot(r - l, u - d) / (2 * m * cell));
  const deep = o.depth * (0.4 + 1.2 * patchy(31, x * 0.11, z * 0.11)) * (1 + 0.4 * hollow) * (1 - 0.6 * dry) * smooth(0, 0.3, top / RUT.levels);
  if (!(deep >= 0.01)) return 0;
  const full = Math.max(0, rut - FREE), hole = Math.min(MUD.hole, Math.max(0, deep - full)) * smooth(0.15, 0.95, (s >> 3) / top);
  const thin = clamp(o.thin + 0.5 * (patchy(57, x * 0.13, z * 0.13) - 0.5) + 0.15 * hollow - 0.15 * dry, 0, 1);
  return packMud(rut - Math.min(deep, full), hole, thin);
}

function putMud(t, k, m) {
  const was = t.mud[k];
  if (m === was) return 0;
  t.heights[k] = bound(t.heights[k] + mudHole(was) - mudHole(m)); t.mud[k] = m;
  return 1;
}

/** Put mud into the ruts inside the brush, in place of any that is there. o: { depth, thin }, see mudFor. Returns how many ground points changed. */
export function layMud(t, x, z, r, o) {
  let n = 0;
  each(t, x, z, r, (k) => { if (t.surf[k] > 7) n += putMud(t, k, mudFor(t, k, o)); });
  return n;
}

/** The same along a road, from its point `from` on: the ruts it has laid, and what crosses them. */
export function layMudAlong(t, pts, o, from = 0) {
  const reach = roadReach(t), seen = new Set();
  let n = 0;
  for (let i = clamp(from, 0, Math.max(0, pts.length - 2)); i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az, l2 = dx * dx + dz * dz || 1e-9, rc = segmentRect(t, ax, az, ax + dx, az + dz, reach);
    if (!rc) continue;
    for (let iz = rc[1]; iz <= rc[3]; iz++) for (let ix = rc[0]; ix <= rc[2]; ix++) {
      const k = iz * t.nv + ix;
      if (t.surf[k] <= 7 || seen.has(k)) continue;
      const x = ix * t.cell - t.half - ax, z = iz * t.cell - t.half - az, u = clamp((x * dx + z * dz) / l2, 0, 1);
      if (Math.hypot(x - u * dx, z - u * dz) > reach) continue;
      seen.add(k); n += putMud(t, k, mudFor(t, k, o));
    }
  }
  return n;
}

/** Take the mud out of the ruts inside the brush. The holes under it are filled; the ruts stay. Returns how many ground points changed. */
export function drainMud(t, x, z, r) {
  let n = 0;
  each(t, x, z, r, (k) => { n += putMud(t, k, 0); });
  return n;
}

const anyMud = (M) => { for (let k = 0; k < M.length; k++) if (M[k] !== 0) return true; return false; };

/**
 * The nearest spot on a road within `reach` of (x, z), or null: { road, end, x, z }. `road` is its place in
 * terrain.roads; `end` is -1 at the road's first point, 1 at its last and 0 along it. An end within reach
 * wins over a nearer spot along a road, because carrying a road on matters more than branching off it.
 */
export function nearRoad(t, x, z, reach) {
  let side = null, sd = reach * reach, tip = null, td = reach * reach;
  t.roads.forEach((P, road) => {
    for (const end of [-1, 1]) {
      const p = end < 0 ? P[0] : P[P.length - 1], d = (p[0] - x) * (p[0] - x) + (p[1] - z) * (p[1] - z);
      if (d < td) { td = d; tip = { road, end, x: p[0], z: p[1] }; }
    }
    for (let i = 0; i < P.length - 1; i++) {
      const ax = P[i][0], az = P[i][1], dx = P[i + 1][0] - ax, dz = P[i + 1][1] - az;
      const u = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9), 0, 1), px = ax + u * dx, pz = az + u * dz, d = (px - x) * (px - x) + (pz - z) * (pz - z);
      if (d < sd) { sd = d; side = { road, end: 0, x: px, z: pz }; }
    }
  });
  return tip || side;
}

/** Add a road's centre line to the terrain. With `onto`, an end found by nearRoad, the points carry that road on from there instead. */
export function addRoad(t, pts, onto = null) {
  const old = onto && onto.end ? t.roads[onto.road] : null;
  if (!old) { t.roads = t.roads.concat([pts]); return; }
  const longer = onto.end > 0 ? old.concat(pts) : pts.slice().reverse().concat(old);
  if (onto.end < 0 && old.cut) longer.cut = old.cut;   // carried on from its last point it leads somewhere else than over the hole
  t.roads = t.roads.map((P) => (P === old ? longer : P));
}

/** The stretches of a road whose points `stays` keeps, as roads of their own. One point alone is no road; a road that keeps all its points stays as it is. */
function runs(P, stays) {
  const out = []; let run = [];
  P.forEach((p, i) => { if (stays(p, i)) run.push(p); else { if (run.length > 1) out.push(run); run = []; } });
  if (run.length === P.length) return [P];
  if (run.length > 1) out.push(run);
  return out;
}

/**
 * Whether road Q, the next in terrain.roads after P, is the rest of the same road behind a hole. pruneRoads says so where it cuts a road: P.cut is the first point of the rest. It holds while the
 * rest still begins there. Two roads that only follow each other in the list have no such mark, so nobody takes them for one.
 */
export const goesOn = (P, Q) => !!(P.cut && Q) && P.cut[0] === Q[0][0] && P.cut[1] === Q[0][1];

/**
 * After ruts were filled in or dug away inside grid rectangle rc: drop the stretches of road that have none left. The pieces of a road follow each other in the list, each marked as going on in the
 * next (goesOn). Returns true when a road changed.
 */
export function pruneRoads(t, rc) {
  const S = t.surf, n = t.n, nv = t.nv, half = t.half, inv = t.inv, g = RUT.gauge / 2;
  const x0 = rc[0] * t.cell - half, x1 = rc[2] * t.cell - half, z0 = rc[1] * t.cell - half, z1 = rc[3] * t.cell - half;
  const worn = (x, z) => S[clamp(Math.round((z + half) * inv), 0, n) * nv + clamp(Math.round((x + half) * inv), 0, n)] > 7;
  const out = [];
  let changed = false, on = false;   // on: whether the last piece in `out` goes on in the road looked at
  const keep = (P) => {
    const last = out[out.length - 1];
    if (on && !goesOn(last, P)) out[out.length - 1] = Object.assign(last.slice(), { cut: P[0] });   // a copy: undo still has the road as it was
    out.push(P); on = true;
  };
  t.roads.forEach((P, k) => {
    on = on && goesOn(t.roads[k - 1], P);
    const live = P.map((p, i) => {
      if (p[0] < x0 || p[0] > x1 || p[1] < z0 || p[1] > z1) return true;
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      const ox = -dz / l * g, oz = dx / l * g;   // out to the ruts on either side
      return worn(p[0] + ox, p[1] + oz) || worn(p[0] - ox, p[1] - oz);
    });
    if (live.every(Boolean)) { keep(P); return; }
    changed = true;
    for (const run of runs(P, (p, i) => live[i])) keep(run);
  });
  if (changed) t.roads = out;
  return changed;
}

const _B = new Float64Array(3);
/** The height of the ground at (x, z), without what lies on it. */
const bareHeight = (t, x, z) => { t.bare(x, z, _B); return _B[0]; };

/** An entry of terrain.trees that lies on the ground, of a size its kind may have. Its numbers are as a file stores them, so it comes back from one the same. y and the tilt are found when it is laid down. */
export const lying = (kind, x, z, turn, r, h) => { const [r1, h1] = sizeOf(PROPS[kind], r, h); return { x: Math.fround(x), z: Math.fround(z), y: 0, r: r1, h: h1, kind, rot: Math.fround(turn) }; };

/**
 * Put one rock, slab, log, stump or roots down at an exact place. turn: the way it lies, radians, as a truck's heading: a
 * log lies along it. r, h: its radius (for a log half its length) and its height, clamped to what its kind may have.
 * Returns the entry in terrain.trees, or null when it would lie off the map.
 */
export function layThing(t, kind, x, z, turn, r, h) {
  if (!PROPS[kind]?.lies) throw new Error(`"${PROPS[kind]?.name ?? kind}" does not lie on the ground. Plant it with plantTrees.`);
  if (!(Math.abs(x) <= t.half - 1 && Math.abs(z) <= t.half - 1 && Number.isFinite(turn))) return null;
  const o = lying(kind, x, z, turn, r, h);
  t.trees = t.trees.concat([o]); t.treesEdited = true; t.indexTrees();
  return o;
}

/**
 * Where a thing goes that is put down with one stroke from (ax, az) to (bx, bz). A log follows the stroke, from one end to
 * the other; anything else stays where the stroke starts, and looks where it goes. A stroke too short to say puts it
 * across `heading`. look: which of its variants it is. Returns [x, z, turn, r, h], as layThing takes them.
 */
export function aimThing(kind, ax, az, bx, bz, { r, h, heading = 0, look = 0 }) {
  const p = PROPS[kind], dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz), log = p.long, short = d < 0.3, turn = turnFor(p, short ? heading + Math.PI / 2 : Math.atan2(dx, dz), look);
  if (!log || short) return [ax, az, turn, ...sizeOf(p, r, h)];
  const half = Math.min(Math.max(d / 2, p.size.r[0]), p.size.r[1]);
  return [ax + Math.sin(turn) * half, az + Math.cos(turn) * half, turn, ...sizeOf(p, half, h)];   // by the turn as it is kept, so that its end stays where the stroke began to the last bit: what wood it is of goes by that
}

/** Try to plant `count` trees, posts, or things that lie on the ground, inside the brush. kind: a place in PROPS (props.js), or MIXED for conifers and broadleaves. sizes: { r: [smallest, how much more at most], h: the same } in place of the kind's own. Returns how many took. */
export function plantTrees(t, x, z, r, count, kind, rand = Math.random, sizes = null) {
  const near = t.trees.filter((o) => Math.abs(o.x - x) < r + 3 && Math.abs(o.z - z) < r + 3), added = [];
  const own = PROPS[kind === MIXED ? PROP.CONIFER : kind], size = sizes ? { ...own, ...sizes, apart: Math.min(3, Math.max(1.2 * (sizes.r[0] + sizes.r[1]), 0.3)) } : own, apart = size.apart * size.apart;
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2, d = r * Math.sqrt(rand()), tx = x + Math.cos(a) * d, tz = z + Math.sin(a) * d;
    if (Math.abs(tx) > t.half - 4 || Math.abs(tz) > t.half - 4) continue;
    t.bare(tx, tz, _B);
    if (_B[0] < t.waterY + 0.4 || _B[0] < t.poolLevel(tx, tz) || _B[1] * _B[1] + _B[2] * _B[2] > 0.36) continue;   // not in water, not on a cliff
    if (near.some((o) => (o.x - tx) * (o.x - tx) + (o.z - tz) * (o.z - tz) < apart)) continue;
    let tree = { x: tx, z: tz, y: _B[0] - 0.3, r: size.r[0] + rand() * size.r[1], h: size.h[0] + rand() * size.h[1], kind: kind === MIXED ? (rand() < 0.7 ? PROP.CONIFER : PROP.BROADLEAF) : kind, rot: rand() * 40 };
    if (size.lies) tree = lying(kind, tx, tz, tree.rot, tree.r, tree.h);
    near.push(tree); added.push(tree);
  }
  if (!added.length) return 0;
  t.trees = t.trees.concat(added); t.treesEdited = true; t.indexTrees();
  return added.length;
}

/** How far (x, z) is from a planted thing: from its middle, or for what lies on the ground from the thing itself. */
function away(o, x, z) {
  const dx = x - o.x, dz = z - o.z, p = PROPS[o.kind];
  if (!p?.lies) return Math.hypot(dx, dz);
  if (!p.long) return Math.max(0, Math.hypot(dx, dz) - 0.8 * o.r);
  const sn = Math.sin(o.rot), cs = Math.cos(o.rot), a = dx * sn + dz * cs, along = Math.max(0, Math.abs(a) - o.r);
  return Math.max(0, Math.hypot(along, dx * cs - dz * sn) - 0.5 * o.h);
}

/** Take away the trees and things within r of (x, z). Returns how many. */
export function removeTrees(t, x, z, r) {
  const keep = t.trees.filter((o) => away(o, x, z) >= r), gone = t.trees.length - keep.length;
  if (!gone) return 0;
  t.trees = keep; t.treesEdited = true; t.indexTrees();
  return gone;
}

/** After the ground changed: stand the trees back on it and find the water again. */
export function settle(t, rc) {
  const x0 = rc ? rc[0] * t.cell - t.half - 1 : -Infinity, x1 = rc ? rc[2] * t.cell - t.half + 1 : Infinity;
  const z0 = rc ? rc[1] * t.cell - t.half - 1 : -Infinity, z1 = rc ? rc[3] * t.cell - t.half + 1 : Infinity;
  let again = false;
  for (const o of t.trees) {
    const lies = PROPS[o.kind]?.lies, far = lies ? o.r : 0;   // a log may lie on the changed ground with one end alone
    if (!(o.x >= x0 - far && o.x <= x1 + far && o.z >= z0 - far && o.z <= z1 + far)) continue;
    if (lies) again = true; else o.y = bareHeight(t, o.x, o.z) - 0.3;
  }
  if (again) t.layAll();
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
// GENERATOR goes last: raise it when the generator builds something new that the spots may miss (2: ruts on the trails; 3: logs, roots and rocks on them; 4: trails that meet
// each other and the proving ground level; 5: puddles and pools on them; 6: rocks of other shapes; 7: logs and stumps too).
const GENERATOR = 7, SPOTS = 48;
function probe(t) {
  const out = [], len = t.heights.length;
  for (let i = 0; i < SPOTS; i++) out.push(Math.round(t.heights[(i * 86243 + 4099) % len] * 1000) / 1000);
  out.push(GENERATOR);
  return out;
}

const copyPit = (p) => ({ x: p.x, z: p.z, rx: p.rx, rz: p.rz, y: p.y });
const samePits = (a, b) => a.length === b.length && a.every((p, i) => p.x === b[i].x && p.z === b[i].z && p.rx === b[i].rx && p.rz === b[i].rz && p.y === b[i].y);
const copyPool = (p) => ({ x: p.x, z: p.z, y: p.y });
const samePools = (a, b) => a.length === b.length && a.every((p, i) => p.x === b[i].x && p.z === b[i].z && p.y === b[i].y);
// Roads are written to the centimetre, so one that went through a file still counts as the same road.
const sameRoads = (a, b) => a.length === b.length && a.every((P, i) => P === b[i] || (P.length === b[i].length && P.every((p, j) => Math.abs(p[0] - b[i][j][0]) < 0.006 && Math.abs(p[1] - b[i][j][1]) < 0.006)));

/** Remember the generated world, so edits can be measured against it and undone wholesale. */
export function snapshotBase(t) {
  return { heights: t.heights.slice(), surf: t.surf.slice(), mud: anyMud(t.mud) ? t.mud.slice() : null, trees: t.trees.map((o) => ({ ...o })), mudPits: t.mudPits.map(copyPit), pools: t.pools.map(copyPool), roads: t.roads.slice(), probe: probe(t) };
}

/** Put the generated world back. */
export function restoreBase(t, base) {
  t.heights.set(base.heights); t.surf.set(base.surf); if (base.mud) t.mud.set(base.mud); else t.mud.fill(0);
  t.trees = base.trees.map((o) => ({ ...o })); t.treesEdited = false; t.mudPits = base.mudPits.map(copyPit); t.pools = base.pools.map(copyPool); t.roads = base.roads.slice();
  t.indexTrees(); t.rebuildFluid();
}

/** Everything that differs from the generated world. */
export function collectEdits(t, base) {
  const H = t.heights, S = t.surf, M = t.mud, BH = base.heights, BS = base.surf, BM = base.mud, nv = t.nv, nt = tilesAcross(t), tiles = [];
  for (let id = 0; id < nt * nt; id++) {
    const [x0, z0, x1, z1] = tileSpan(t, id);
    let changed = false;
    scan: for (let iz = z0; iz <= z1; iz++) for (let k = iz * nv + x0, e = iz * nv + x1; k <= e; k++) if (H[k] !== BH[k] || S[k] !== BS[k] || M[k] !== (BM ? BM[k] : 0)) { changed = true; break scan; }
    if (!changed) continue;
    const dh = new Float32Array(T2), s = new Uint8Array(T2), m = new Uint16Array(T2);
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) { const k = iz * nv + ix, j = (iz - z0) * TILE + ix - x0; dh[j] = H[k] - BH[k]; s[j] = S[k]; m[j] = M[k]; }
    tiles.push({ id, dh, s, m: anyMud(m) ? m : null });   // m: the mud in the ruts, null when there is none
  }
  let trees = null;
  if (t.treesEdited) {
    trees = new Float32Array(t.trees.length * 6);
    t.trees.forEach((o, i) => trees.set([o.x, o.z, o.r, o.h, o.kind, o.rot], i * 6));
  }
  return { version: 1, seed: t.seed, probe: base.probe, tiles, trees, mudPits: samePits(t.mudPits, base.mudPits) ? null : t.mudPits.map(copyPit), pools: samePools(t.pools, base.pools) ? null : t.pools.map(copyPool), roads: sameRoads(t.roads, base.roads) ? null : t.roads.slice() };
}

export const isEmpty = (edits) => !edits.tiles.length && !edits.trees && !edits.mudPits && !edits.pools && !edits.roads;

/** True when the record was made on a generated world that is not the one in `base`: the edits still apply, but may not sit as they did. */
export function isStale(edits, base) {
  if (!Array.isArray(edits.probe) || edits.probe.length !== base.probe.length) return true;
  return edits.probe.some((v, i) => Math.abs(v - base.probe[i]) > 0.005);
}

/**
 * Lay a record over a freshly generated world. One made before the trails had water knows nothing of that: what it says of water and mud is
 * then laid beside the world's own, or the hollows on the trails would be left dry, or without their mud.
 */
export function applyEdits(t, edits) {
  const H = t.heights, S = t.surf, nv = t.nv, nt = tilesAcross(t), older = !(edits.probe?.[SPOTS] >= 5);   // the first records of all had no number after the spots
  for (const tile of edits.tiles) {
    if (!(tile.id >= 0 && tile.id < nt * nt)) continue;
    const [x0, z0, x1, z1] = tileSpan(t, tile.id);
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const k = iz * nv + ix, j = (iz - z0) * TILE + ix - x0;
      H[k] = bound(H[k] + tile.dh[j]);
      if ((tile.s[j] & 7) < GROUND_SURFACES.length) S[k] = tile.s[j];
      t.mud[k] = tile.m?.[j] || (older && S[k] > 7 ? t.mud[k] : 0);
    }
  }
  if (edits.trees) {
    const a = edits.trees; t.trees = [];
    for (let i = 0; i + 5 < a.length; i += 6) {
      const k = Math.round(a[i + 4]), kind = k > 0 && k < PROPS.length ? k : 0;
      if (!PROPS[kind].lies) t.trees.push({ x: a[i], z: a[i + 1], y: 0, r: a[i + 2], h: a[i + 3], kind, rot: a[i + 5] });
      else if (Number.isFinite(a[i] + a[i + 1] + a[i + 5])) t.trees.push(lying(kind, a[i], a[i + 1], a[i + 5], a[i + 2], a[i + 3]));
    }
    t.treesEdited = true;
  }
  const laid = older ? t.pools : [], under = t.mudPits.filter((q) => laid.some((p) => p.x === q.x && p.z === q.z));   // under: the mud of the world's pools. Its other pit is in the older record too, unless the player took it out.
  if (edits.mudPits) t.mudPits = edits.mudPits.map(copyPit).concat(under);
  if (edits.pools) t.pools = edits.pools.map(copyPool).concat(laid);   // the player's own first: of more than POOLS the last hold no water
  // The editor lays no road beyond the edge, so a point out there was put into the file by hand. The road goes without it, in pieces: whoever walks along a road counts on its length being one that numbers can hold.
  if (edits.roads) t.roads = edits.roads.flatMap((P) => runs(P, ([x, z]) => Math.abs(x) <= t.half && Math.abs(z) <= t.half));
  t.indexTrees(); settle(t);
}

// --- file format: 'LRT1', header length, JSON header, then the tile heights, the trees, the tile surfaces and the mud ---
// Roads go into the header, each as a flat list x, z, x, z, ... in centimetre steps. A file without them is an older one.
// "cuts" in the header is there when a hole cut a road in two (pruneRoads): it lists the places in "roads" of those whose rest is the next one.
// Older files do not say it, and simulators that do not know it take the pieces for roads like any other.
// "surfaces" in the header lists the ids of the ground surfaces in the order the file's surface numbers count
// them, so the list in surfaces.js may change without changing what the file means. A file without it is an
// older one, written in the first order (see surfaceMap). "props" does the same for the kinds of trees and posts.
// A file that holds a kind an older simulator would take for another says version 2, so that one asks to be updated.
// "mud" in the header lists the places in "tiles" that have mud in their ruts; their 16-bit numbers (rutMud.js)
// come last. A simulator without such mud would leave dry holes in the road, so these files say version 3.
// "pools" in the header is there when the ground has other pools than the generated one: { x, z, y } each, the point and the level
// asked for (pools.js). A simulator without pools would show dry hollows, so a file with any says version 4.

const MAGIC = 0x3154524c;   // 'LRT1', little-endian
export const MUD_VERSION = 3, POOL_VERSION = 4;

export function encode(edits) {
  let version = FILE_VERSION;
  if (edits.trees) for (let i = 4; i < edits.trees.length; i += 6) if (!oldKind(Math.round(edits.trees[i]))) version = 2;
  const muddy = edits.tiles.flatMap((x, i) => (x.m ? [i] : []));
  if (muddy.length) version = MUD_VERSION;
  if (edits.pools?.length) version = POOL_VERSION;
  const cuts = edits.roads?.flatMap((P, i) => (goesOn(P, edits.roads[i + 1]) ? [i] : []));
  const header = new TextEncoder().encode(JSON.stringify({
    format: 'low-range-terrain', version, surfaces: surfaceTable(), props: propTable(), seed: edits.seed, probe: edits.probe, tile: TILE,
    tiles: edits.tiles.map((x) => x.id), trees: edits.trees ? edits.trees.length / 6 : -1, mudPits: edits.mudPits,
    roads: edits.roads ? edits.roads.map((P) => P.flatMap((p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100])) : null,
    ...(cuts?.length ? { cuts } : {}), ...(muddy.length ? { mud: muddy } : {}), ...(edits.pools ? { pools: edits.pools } : {}),
  }));
  const pad = (4 - (header.length & 3)) & 3, n = edits.tiles.length, nTrees = edits.trees ? edits.trees.length : 0;
  const buf = new ArrayBuffer(8 + header.length + pad + n * T2 * 4 + nTrees * 4 + n * T2 + muddy.length * T2 * 2);
  const view = new DataView(buf), bytes = new Uint8Array(buf);
  view.setUint32(0, MAGIC, true); view.setUint32(4, header.length, true); bytes.set(header, 8);
  let o = 8 + header.length + pad;
  for (const x of edits.tiles) { new Float32Array(buf, o, T2).set(x.dh); o += T2 * 4; }
  if (nTrees) { new Float32Array(buf, o, nTrees).set(edits.trees); o += nTrees * 4; }
  for (const x of edits.tiles) { bytes.set(x.s, o); o += T2; }
  for (const i of muddy) { new Uint16Array(buf, o, T2).set(edits.tiles[i].m); o += T2 * 2; }
  return buf;
}

/**
 * The longest header a file may have, bytes. It is mostly roads: a point for every metre (STEP in editor.js), of 16 characters at most. With roads side by side, one every 2 m, the largest pad comes
 * to 2.1 MB and the open world to 8.4 MB. Nobody lays that many, and no pits and pools add up to anything beside it.
 */
const LONGEST = 10e6;

/**
 * Read a file. longest: the most its header may have, bytes. It is looked at before the header is read: ten megabytes of empty lists pack into 15 kB, and take half a second to read.
 * Throws an Error whose message says, in plain words, what is wrong with the file.
 */
export function decode(buf, longest = LONGEST) {
  const damaged = 'The terrain file is cut short or damaged. Export it again from the editor.';
  if (!(buf instanceof ArrayBuffer) || buf.byteLength < 8 || new DataView(buf).getUint32(0, true) !== MAGIC) throw new Error('This is not a Low Range terrain file. Pick a file made with Export in the terrain editor.');
  const len = new DataView(buf).getUint32(4, true);
  if (8 + len > buf.byteLength) throw new Error(damaged);
  if (len > longest) throw Object.assign(new Error(`Its list of roads, mud pits and pools is ${(len / 1e6).toFixed(1)} MB long, and ${(longest / 1e6).toFixed(1)} MB is the most. If it is yours, take some of them out in the editor and save it again. If not, pick another.`), { named: true });
  let h;
  try { h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len))); } catch { throw new Error(damaged); }
  if (h.format !== 'low-range-terrain' || !Array.isArray(h.tiles)) throw new Error(damaged);
  if (![1, 2, MUD_VERSION, POOL_VERSION].includes(h.version) || h.tile !== TILE) throw new Error('This terrain file was saved by a newer version of the editor. Update the simulator to open it.');
  const map = surfaceMap(h.surfaces), kinds = propMap(h.props);   // each throws when the file names something this version does not have
  const n = h.tiles.length, nTrees = h.trees > 0 ? h.trees * 6 : 0;
  let o = 8 + len + ((4 - (len & 3)) & 3);
  const muddy = h.mud === undefined ? [] : h.mud;
  if (!Array.isArray(muddy) || muddy.some((i) => !(Number.isInteger(i) && i >= 0 && i < n))) throw new Error(damaged);
  if (o + n * T2 * 4 + nTrees * 4 + n * T2 + muddy.length * T2 * 2 > buf.byteLength) throw new Error(damaged);
  const tiles = h.tiles.map((id) => ({ id, dh: null, s: null, m: null }));
  for (const x of tiles) { x.dh = new Float32Array(buf.slice(o, o + T2 * 4)); o += T2 * 4; }
  const trees = h.trees >= 0 ? new Float32Array(buf.slice(o, o + nTrees * 4)) : null; o += nTrees * 4;
  if (trees) for (let i = 4; i < trees.length; i += 6) { const k = Math.round(trees[i]); trees[i] = k >= 0 && k < kinds.length ? kinds[k] : 0; }   // the file's kind numbers into today's
  for (const x of tiles) { x.s = new Uint8Array(buf.slice(o, o + T2)); o += T2; }
  for (const i of muddy) { tiles[i].m = new Uint16Array(buf.slice(o, o + T2 * 2)); o += T2 * 2; }
  for (const x of tiles) for (let i = 0; i < T2; i++) if (!Number.isFinite(x.dh[i])) throw new Error(damaged);
  if (map.some((place, i) => place !== i)) {   // the file counts its surfaces in another order: turn its numbers into today's
    for (const x of tiles) for (let i = 0; i < T2; i++) { const b = x.s[i], n = b & 7; if (n < map.length) x.s[i] = (b & ~7) | map[n]; }
  }
  const pits = Array.isArray(h.mudPits) ? h.mudPits.filter((p) => p && [p.x, p.z, p.rx, p.rz, p.y].every(Number.isFinite) && p.rx > 0 && p.rz > 0).map(copyPit) : null;
  const lines = Array.isArray(h.roads) ? h.roads.map((P) => (Array.isArray(P) && P.length >= 4 && P.length % 2 === 0 && P.every(Number.isFinite) ? P.reduce((out, v, i) => { if (i & 1) out[out.length - 1].push(v); else out.push([v]); return out; }, []) : null)) : null;
  if (lines && Array.isArray(h.cuts)) for (const i of h.cuts) if (lines[i] && lines[i + 1]) lines[i].cut = lines[i + 1][0];
  const roads = lines && lines.filter(Boolean);
  const pools = Array.isArray(h.pools) ? h.pools.filter((p) => p && [p.x, p.z, p.y].every(Number.isFinite)).map(copyPool) : null;
  return { version: 1, seed: h.seed, probe: h.probe, tiles, trees, mudPits: pits, pools, roads };
}
