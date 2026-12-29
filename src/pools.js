// Puddles and pools: water that stands at any height. (The water at 0 m is none of them. It is wherever the ground is below WORLD.waterY.)
//
// A pool is a point and a level, { x, z, y }: that is all terrain.pools and the files hold. Where its water is follows from the ground, and
// is found again whenever that changes (Terrain.rebuildPools). It spreads from the point, along the edges of the ground's triangles, to
// every ground point that lies below the level. If it would run off, to the edge of the ground or over more than AREA, the level is too
// high: then it stands a centimetre below the lowest place where it gets out, and if that is under the ground at its point, there is no
// water. So water cannot hang on a slope. It goes when its rim is cut, is back when that is undone, and rises to the level asked for as
// soon as the ground holds it.
//
// The ground is what is under the mud. Mud in a rut keeps no water back: where a muddy rut leads out of a hollow, the water stands no higher
// than the bottom of that rut, so it may end up lower than the mud beside it. For a puddle in a muddy road the ruts have to stop at its rim,
// as digPool makes them, or to sag where it lies.
//
// Where the water of two pools meets, the higher level holds, and covers the lower pool whole: what is lower and joined to a water is under
// it. A pool that would run over into another's hollow fills that too, and both stand at one level, unless that is where it runs off. So the
// order of the list makes no difference, nor does the order in which ground points of the same height are looked at. Nothing but comparisons
// and one subtraction goes into a level: the page and the server come to the same water, and where two browsers do not agree on the last
// bits of a height, their levels differ by no more than that.

/** The most pools a ground has: which one covers a ground point is kept in one byte. Any after these in the list hold no water. */
export const POOLS = 255;
/** The most ground the water of one pool covers, m². What would go on over more than that counts as run off, or water poured on open ground would fill a whole valley. */
export const AREA = 2500;
export const BRIM = 0.01;   // how far its rim stands out of the water at least, metres

/** The ground point a pool's water spreads from: the lowest corner of the triangle its point is in. -1 for a point off the ground or in its outermost cells, where all water runs off. */
export function sourceOf({ heights: H, n, nv, half, inv }, { x, z, y }) {
  const fx = (x + half) * inv, fz = (z + half) * inv;
  if (!(fx >= 1 && fz >= 1 && fx < n - 1 && fz < n - 1 && Number.isFinite(y))) return -1;
  const ix = fx | 0, iz = fz | 0, i = iz * nv + ix, a = fx - ix + fz - iz <= 1 ? i : i + nv + 1, b = H[i + 1] < H[a] ? i + 1 : a;
  return H[i + nv] < H[b] ? i + nv : b;
}

/** Ground points that wait for the water to rise to them. take() gives the lowest. */
export class Waiting {
  constructor(H) { this.H = H; this.heap = []; }
  get any() { return this.heap.length > 0; }
  put(k) {
    const { H, heap } = this, h = H[k];
    let i = heap.length; heap.push(k);
    while (i > 0) { const up = (i - 1) >> 1; if (H[heap[up]] <= h) break; heap[i] = heap[up]; i = up; }
    heap[i] = k;
  }
  take() {
    const { H, heap } = this, lowest = heap[0], k = heap.pop(), n = heap.length, h = H[k];
    if (n > 0) {
      let i = 0;
      for (let c = 1; c < n; c = 2 * i + 1) { if (c + 1 < n && H[heap[c + 1]] < H[heap[c]]) c++; if (H[heap[c]] >= h) break; heap[i] = heap[c]; i = c; }
      heap[i] = k;
    }
    return lowest;
  }
}

/**
 * Find the water of `pools` on the ground t (a Terrain). Returns:
 *   on      for each ground point the pool that covers it, as its place in the list plus one, 0 for none; null when no pool holds water
 *   levels  by the same number the level each pool stands at, -Infinity for one that holds no water (or none above the water at 0 m)
 *   wet     the ground points that are covered
 *   looked  how many ground points were looked at, which is what it cost
 * The water rises in all pools at once, everywhere to the same height, and in each it comes to rest at the level asked for there. Two that
 * meet are one water from then on. So however many pools there are, and however they lie, a ground point is looked at once, and once more
 * when a water that had come to rest is reached by a higher one. At the very worst that is the whole ground: a third of a second for the
 * largest pad on the finest grid. One puddle takes a fraction of a millisecond.
 */
export function flood(t, pools) {
  const { heights: H, nv, cell, waterY } = t, levels = new Float64Array(POOLS + 1).fill(-Infinity), wet = [];
  if (!pools.length) return { on: null, levels, wet, looked: 0 };
  const near = [1, -1, nv, -nv, nv - 1, 1 - nv];   // the ground points one is joined to: along the grid, and along the diagonal that cuts each cell in two
  const on = new Uint8Array(nv * nv), most = AREA / (cell * cell), waiting = new Waiting(H), under = [];   // under: ground points to look at that lie no higher than the water by now
  // Each pool: where its water comes from; up to which level that matters; how many ground points it covers so far; the level at which it runs
  // off; the ground points at its edge where it came to rest; and the pool whose water it has become one with.
  const P = [null, ...pools.slice(0, POOLS).map((p) => ({ from: sourceOf(t, p), up: p.y + BRIM, size: 0, out: Infinity, edge: [], one: null }))];
  const waterOf = (i) => { let p = P[i]; while (p.one !== null) { if (p.one.one !== null) p.one = p.one.one; p = p.one; } return p; };
  let level = -Infinity, top = -Infinity, looked = 0;   // top: how high water is asked for by any that has not run off

  const runOff = (p) => {
    if (p.out <= level) return;
    p.out = level; top = -Infinity;
    for (let i = 1; i < P.length; i++) { const { from, one, out, up } = P[i]; if (from >= 0 && one === null && out === Infinity && up > top) top = up; }
  };
  /** Two waters meet at this level. If one of them runs off, so does the other from here on. If not they are one, and whichever had come to rest goes on. Returns the water that `p` is part of. */
  const meet = (p, q) => {
    if (p.out < Infinity || q.out < Infinity) { runOff(p); runOff(q); return p; }
    if (p.edge.length < q.edge.length) [p, q] = [q, p];
    q.one = p; p.size += q.size; p.up = Math.max(p.up, q.up);
    for (const k of q.edge) p.edge.push(k);
    if (level < p.up) { for (const k of p.edge) under.push(k); p.edge = []; }
    return p;
  };

  for (let i = 1; i < P.length; i++) {
    const k = P[i].from;
    if (k < 0) continue;
    top = Math.max(top, P[i].up);
    if (on[k] === 0) { on[k] = i; waiting.put(k); } else meet(waterOf(on[k]), P[i]);   // two pools at one ground point
  }
  while (level < top && (under.length || waiting.any)) {
    const k = under.length ? under.pop() : waiting.take();
    let p = waterOf(on[k]);
    if (H[k] > level) level = H[k];
    looked++;
    for (let i = 0; i < 6; i++) { const c = k + near[i]; if (on[c] !== 0 && H[c] <= level) { const q = waterOf(on[c]); if (q !== p) p = meet(p, q); } }
    if (p.out < Infinity) continue;
    if (level >= p.up) { p.edge.push(k); continue; }
    const ix = k % nv, iz = (k - ix) / nv;
    if (++p.size > most || ix === 1 || iz === 1 || ix === nv - 2 || iz === nv - 2) { runOff(p); continue; }   // no water gets past the outermost cells, so all six are always on the ground
    for (let i = 0; i < 6; i++) { const c = k + near[i]; if (on[c] === 0) { on[c] = on[k]; if (H[c] <= level) under.push(c); else waiting.put(c); } }
  }

  // Now that the levels are known, each water once more, the highest first. A pool whose source is covered by then lies in a higher one.
  on.fill(0);
  const order = [];
  for (let i = 1; i < P.length; i++) {
    const y = P[i].from < 0 ? -Infinity : Math.min(pools[i - 1].y, waterOf(i).out - BRIM);
    if (y > waterY && y > H[P[i].from]) { levels[i] = y; order.push(i); }
  }
  for (const i of order.sort((a, b) => levels[b] - levels[a] || a - b)) {
    const y = levels[i];
    if (on[P[i].from] !== 0) continue;
    let next = wet.length; on[P[i].from] = i; wet.push(P[i].from);
    for (; next < wet.length; next++) for (let j = 0; j < 6; j++) { const c = wet[next] + near[j]; if (on[c] === 0 && H[c] < y) { on[c] = i; wet.push(c); } }
  }
  return { on: wet.length ? on : null, levels, wet, looked };
}
