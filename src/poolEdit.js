// What the editor's Water tool does: fill the hollow under the pointer, fill every hollow that a brush is dragged over, dig a pool, and say
// what came of it. And what becomes of the pools when a stroke of any tool has changed the ground they lie in. No drawing and no page here,
// so the tests can run it under Node. What a pool is, and how its water finds its level, is in pools.js; how one is dug, in terrainEdit.js.
//
// A hollow counts from the point where it can hold a centimetre of water. Smaller dimples are walked through, or a road worn a little
// unevenly would take a hundred puddles that nobody sees, and a ground can have only so many (POOLS).
//
// Where mud lies in it, depth counts from the top of the mud, as when a pool is dug: water that ends up under it is neither seen nor felt by
// a wheel. How high the water can stand is still a matter of the ground alone, for mud keeps none back (pools.js).

import { POOLS, AREA, BRIM, Waiting, sourceOf } from './pools.js';
import { digPool, dugDepth, mudLevel, poolSizes } from './terrainEdit.js';

/** What the Depth slider goes through for Pool, metres: 2 to 20 cm one by one, then up to 2 m in steps of 5 cm. */
export const DEPTHS = Array.from({ length: 55 }, (_, i) => (i < 18 ? i + 2 : 5 * i - 70) / 100);
/** And for Fill, where a depth is the most there is to be. First comes FULL: as much as the hollow holds, or the ring lets in. */
export const FULL = Infinity, FILL_DEPTHS = [FULL, ...DEPTHS];
const LEAST = 0.01;   // the depth of water a hollow has to hold to count as one, metres
const DIP = 0.03;     // and how deep one has to be that a click beside it is taken to mean, metres: smaller ones are all over rough ground, and nobody sees them
const near = (nv) => [1, -1, nv, -nv, nv - 1, 1 - nv];   // the ground points that water gets to from one, as in flood
const pointOf = (t, k) => ({ x: (k % t.nv) * t.cell - t.half, z: Math.floor(k / t.nv) * t.cell - t.half });
/** What the water stands on at ground point k: the ground, its height by H, or the top of the mud over it. */
function bedAt(t, H, k) {
  let y = t.mud[k] === 0 ? H[k] : Math.max(H[k], mudLevel(t, k));
  if (t.mudPits.length) { const { x, z } = pointOf(t, k); for (const p of t.mudPits) if (p.y > y && ((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2 < 1) y = p.y; }
  return y;
}
const cm = (m) => `${Math.max(1, Math.round(m * 100))} cm`;

/** What one stroke of the tool has looked at on the ground t, so that no hollow is filled twice in it. Give it to fillAlong with each move, and to nothing else. */
export const newPour = (t) => ({ seen: new Uint8Array(t.nv * t.nv), at: new Int32Array(t.nv * t.nv), n: 0, way: [], pools: new Set(), full: false, mud: false });

/**
 * Follow water that is poured on ground point `from`: down to the lowest ground it gets to, up again until it finds a way to ground that is
 * lower still, and so on. H: the heights to go by. depth: how much water is wanted over the lowest point, or FULL. once: stop at the first way out.
 * Returns the hollows it comes through, in order, each { k, bed, y, stand, out, inside }: the lowest ground point; the lowest that water
 * stands on, which is higher where there is mud over that point; the level to ask for, and the one it will stand at; why it stands no higher
 * ('lower': it runs over to lower ground, 'wide': over more than AREA, 'edge': off the map, null: it holds all that is wanted); and whether
 * `from` lies under the brim, so that this is a hollow `from` is in. It looks at each ground point once, and gives up after four times AREA.
 * Those it has looked at are in pour.way, in order.
 */
function follow(t, H, from, depth, pour, once) {
  const { nv, cell } = t, most = AREA / (cell * cell), next = near(nv), waiting = new Waiting(H), { at } = pour, way = pour.way = [], id = ++pour.n, found = [], under = [], above = [];   // under: ground points to look at that lie no higher than the water by now. above: hollows higher up that the water has not risen back to, [the level it left at, how many ground points, their bed]
  let low = from, bed = Infinity, level = H[from], high = level, n = 0;
  const end = (out) => {
    const want = Math.round((bed + depth) * 1000) / 1000, brim = level - BRIM, full = out === null || want <= brim;
    const y = full || (out !== 'lower' && depth < FULL) ? want : Math.floor(brim * 1000) / 1000;   // it must not get to the lower ground, so it is not asked for more than that
    found.push({ k: low, bed, y, stand: Math.min(y, full ? y : brim), out: full ? null : out, inside: high < brim });
  };
  at[from] = id; waiting.put(from);
  while (under.length || waiting.any) {
    const k = under.length ? under.pop() : waiting.take(), h = H[k], ix = k % nv, iz = (k - ix) / nv;
    if (h < H[low]) {
      end('lower'); if (once) break;
      above.push([level, n, bed]); high = Math.max(high, level); low = k; bed = Infinity; level = h; n = 0;
      while (under.length) waiting.put(under.pop());
    } else if (h > level) {
      level = h;
      while (above.length && above[above.length - 1][0] <= level) { const [left, m, b] = above.pop(); n += m; bed = Math.min(bed, Math.max(b, left + BRIM - depth)); }   // the water must rise over the sill between the two to get to that bed
    }
    way.push(k); bed = Math.min(bed, bedAt(t, H, k));
    if (level >= bed + depth + BRIM && (once || level > high + BRIM)) { end(null); break; }
    if (++n > most || way.length > 4 * most) { end('wide'); break; }
    if (ix <= 1 || iz <= 1 || ix >= nv - 2 || iz >= nv - 2) { end('edge'); break; }
    for (let i = 0; i < 6; i++) { const c = k + next[i]; if (at[c] !== id) { at[c] = id; if (H[c] <= level) under.push(c); else waiting.put(c); } }
  }
  return found;
}

/** How high the water that comes from ground point `from` stands when its edge meets the ring of r metres round (x, z): a hair under the lowest level at which it gets there, for heights come back from a file a little off. No brim is kept, as where water runs off: in a gentle hollow a centimetre of height is metres of ground. `most` when it gets there no lower than that. */
function ringLevel(t, from, x, z, r, most, pour) {
  const H = t.heights, next = near(t.nv), waiting = new Waiting(H), { at } = pour, id = ++pour.n;
  let level = -Infinity;
  for (at[from] = id, waiting.put(from); level < most && waiting.any;) {
    const k = waiting.take(), p = pointOf(t, k); level = Math.max(level, H[k]);
    if (Math.max(Math.abs(p.x), Math.abs(p.z)) > t.half - 1.5 * t.cell) break;   // the edge of the map, as in follow
    if (Math.hypot(p.x - x, p.z - z) >= r) return Math.min(most, Math.floor((level - 1e-4) * 1000) / 1000);
    for (let i = 0; i < 6; i++) { const c = k + next[i]; if (at[c] !== id) { at[c] = id; waiting.put(c); } }
  }
  return most;
}

/** Does water hold in this hollow, over its mud, and is it more than the water at 0 m that would be there anyway? */
const holds = (t, o) => o.stand - o.bed >= LEAST - 1e-6 && o.stand > t.waterY;

/**
 * Put pools into these hollows, as many as the ground takes. Water that is there already makes way, and so does every pool that the new water
 * covers. Returns the pools that were added and hold water.
 */
function put(t, found) {
  const idOf = (p) => { const k = sourceOf(t, p); return k < 0 || t.pooled === null ? 0 : t.pooled[k]; };
  const old = new Set(found.map((o) => (t.pooled === null ? 0 : t.pooled[o.k]))); old.delete(0);
  const rest = t.pools.filter((p) => !old.has(idOf(p))), n = rest.length, added = found.slice(0, Math.max(0, POOLS - n)).map((o) => ({ ...pointOf(t, o.k), y: o.y }));
  if (!added.length) return added;
  t.pools = rest.concat(added); t.rebuildPools();
  const keep = t.pools.filter((p, i) => (i < n ? idOf(p) <= n : idOf(p) === i + 1));
  if (keep.length < t.pools.length) { t.pools = keep; t.rebuildPools(); }
  return added.filter((p) => keep.includes(p));
}

/** Water poured on ground point `from` stands at `level` at most, -Infinity for none. Is it the ruts that let it out? So it is when the ground they were worn into would hold more. */
function outAlongRuts(t, from, depth, level) {
  if (!t.surf.some((s) => s > 7)) return false;
  const H = t.heights.slice(); for (let k = 0; k < H.length; k++) if (t.surf[k] > 7) H[k] += dugDepth(t, k);
  return follow(t, H, from, depth, newPour(t), false).some((o) => o.inside && holds(t, o) && o.stand > level + LEAST);
}

/** No water over 0 m holds on ground point `from` with the depth asked for. Would it with more ('sea'), with more than there is to ask for ('deep'), or with none ('river')? */
function overSea(t, from) {
  const o = follow(t, t.heights, from, Infinity, newPour(t), false).find((q) => q.inside && holds(t, q));
  return !o ? 'river' : o.bed + DEPTHS[DEPTHS.length - 1] > t.waterY ? 'sea' : 'deep';
}

/** The ground point in the water of pool number `id` where it stands on the lowest bed, and of several the lowest ground. */
function lowestIn(t, id) {
  const H = t.heights; let low = -1, bed = Infinity;
  for (const k of t.poolWet) if (t.pooled[k] === id) { const b = bedAt(t, H, k); if (b < bed || (b === bed && H[k] < H[low])) { bed = b; low = k; } }
  return low;
}

/**
 * The hollows whose lowest point a brush of r metres passes on the way from (ax, az) to (bx, bz), as follow gives them, from the lowest up.
 * Only those that hold water, and more than water(k) says is there already, which is the level at ground point k. pour: as for fillAlong.
 */
function hollowsAlong(t, ax, az, bx, bz, r, depth, pour, water) {
  const { heights: H, nv, cell, half, n } = t, { seen } = pour, next = near(nv), dx = bx - ax, dz = bz - az, len = dx * dx + dz * dz || 1, low = [], found = [];
  const from = (v) => Math.max(1, Math.ceil((v - r + half) / cell)), to = (v) => Math.min(n - 1, Math.floor((v + r + half) / cell));
  for (let iz = from(Math.min(az, bz)); iz <= to(Math.max(az, bz)); iz++) for (let ix = from(Math.min(ax, bx)); ix <= to(Math.max(ax, bx)); ix++) {
    const k = iz * nv + ix;
    if (seen[k] === 1) continue;
    const px = ix * cell - half - ax, pz = iz * cell - half - az, q = Math.min(1, Math.max(0, (px * dx + pz * dz) / len));
    if ((px - q * dx) ** 2 + (pz - q * dz) ** 2 >= r * r) continue;
    seen[k] = 1;
    let lowest = true; for (let i = 0; i < 6 && lowest; i++) lowest = H[k + next[i]] >= H[k];
    if (lowest) low.push(k);
  }
  for (const k of low.sort((a, b) => H[a] - H[b])) seen[k] = 0;
  for (const k of low) {   // from the lowest up: what a hollow's water covers has been looked at when its turn comes
    if (seen[k] === 1) continue;
    seen[k] = 1;
    if (water(k) >= bedAt(t, H, k) + depth - 1e-3) continue;
    const [o] = follow(t, H, k, depth, pour, true);
    const wet = holds(t, o); let level = -Infinity;
    for (const c of pour.way) { level = Math.max(level, H[c]); if (wet && level >= o.stand) break; seen[c] = 1; }   // what lies under this water, or can hold as little. Beyond the brim may be another hollow
    if (wet && water(k) < o.stand - 1e-3) found.push(o); else if (!wet && o.stand > t.waterY && o.stand - H[k] >= LEAST) pour.mud = true;
  }
  return found;
}

/**
 * Fill the hollow at (x, z) as high as it holds, but no further than to the ring of the brush, r metres round (x, z), and with no more than
 * `depth` metres over its lowest point (FULL: no such limit). The hollow is found by walking down from there, and it is one if (x, z) lies
 * under its brim. If there is none like that, it is one further down that has its lowest point in the ring: so a click on the side of a pit
 * fills the pit, also when that spot stays dry. Of a dimple in the side of a larger hollow it is the first that can hold the depth, or if none
 * can the one that holds most. A hollow with its lowest point outside the ring is not filled. Where all that comes to nothing it is the deepest
 * hollow of DIP or more that has its lowest point in the ring, wherever (x, z) is: so a click beside a pit fills it too. Water that is there is
 * raised or lowered to this, counts from its own lowest point, wherever on it (x, z) is, and is never lowered because the ring is narrower.
 * Returns { pool, limit, changed }: a pool with its point there, what keeps the water lower than asked for (a key of LIMIT, or null), and
 * false when it stood like that already. Or { why }, and nothing has changed: a key of NONE, or 'full' (fullText).
 */
export function fillAt(t, x, z, depth, r = Infinity) {
  const H = t.heights, at = sourceOf(t, { x, z, y: 0 }), was = t.pools;
  if (at < 0) return { why: 'edge' };
  const id = t.poolAt(x, z), from = id === 0 ? at : lowestIn(t, id), pour = newPour(t);
  const way = follow(t, H, from, depth, pour, false), here = way.filter((o) => o.inside), last = way[way.length - 1];
  const away = (o) => { const p = pointOf(t, o.k); return Math.hypot(p.x - x, p.z - z); }, inRing = (o) => away(o) < r;
  const levelAt = (k) => (t.pooled === null ? -Infinity : t.poolY[t.pooled[k]]);
  /** Of these hollows, those that are not a dip under a wider water that is there: to fill one of them would take that water away. */
  const free = (list) => list.filter((o) => !(levelAt(o.k) > o.stand + 1e-3 && bedAt(t, H, lowestIn(t, t.pooled[o.k])) < o.bed));
  /** The same hollow with its water no wider than the ring, or than it is already. by: which of the two keeps it lower, if that makes a centimetre or more. */
  const within = (o) => {
    const stands = levelAt(o.k), ring = r === Infinity ? o.stand : inRing(o) ? ringLevel(t, o.k, x, z, r, o.stand, pour) : -Infinity, y = Math.max(ring, stands);
    return y < o.stand ? { ...o, y, stand: y, by: o.stand - y < LEAST ? null : stands > ring + 1e-3 ? 'kept' : 'ring' } : o;
  };
  const best = (list) => { const full = list.filter((o) => holds(t, o)).map(within).filter((o) => holds(t, o)); return full.find((q) => q.out === null && !q.by) || full.sort((a, b) => b.stand - b.bed - a.stand + a.bed)[0]; };
  // On level ground no way leads down, and which of two pits the water would come to first is chance.
  let o = best(here) || (r < Infinity && near(t.nv).some((d) => H[from + d] < H[from]) ? best(free(way.filter((q) => !q.inside && inRing(q)))) : undefined), start = from, dips = [];
  if (!o && r < Infinity && H[from] >= t.waterY) {   // not from a spot in the water at 0 m: that one is to be raised, or nothing
    dips = hollowsAlong(t, x, z, x, z, r, depth, newPour(t), () => -Infinity).filter((q) => q.stand - q.bed >= Math.min(DIP, depth) - 1e-6).sort((a, b) => away(a) - away(b));   // the nearest first: that counts where several hold the depth
    o = best(free(dips)); if (o) start = o.k;
  }
  const tight = o ? [] : here.concat(dips).filter((q) => holds(t, q));   // hollows that hold water, but not inside this ring. Would they with its middle on their lowest point?
  if (tight.length) return { why: tight.some((q) => { const p = pointOf(t, q.k); return ringLevel(t, q.k, p.x, p.z, r, q.stand, pour) - q.bed >= LEAST; }) ? 'ring' : 'floor' };
  if (!o) return { why: H[from] < t.waterY || here.some((q) => q.stand <= t.waterY) ? overSea(t, from) : outAlongRuts(t, from, depth, -Infinity) ? 'rut' : here.some((q) => q.stand - H[q.k] >= LEAST) ? 'mud' : H[from] - H[last.k] < 2 * BRIM ? 'level' : last.out === 'wide' ? 'wide' : 'open' };
  const larger = here.some((q) => q.k !== o.k && holds(t, q) && (start !== from || q.stand > o.stand + LEAST));   // (x, z) is in a hollow that holds more, and the ring kept the water out of it
  const stood = levelAt(o.k), [pool] = put(t, [o]);
  if (!pool) { t.pools = was; t.rebuildPools(); return { why: 'full' }; }
  const changed = Math.abs(t.poolLevel(pool.x, pool.z) - stood) > 1e-3 || t.pools.length !== was.length;
  if (!changed) { t.pools = was; t.rebuildPools(); }
  return { pool, limit: o.by || (o.out === null ? null : larger ? 'larger' : outAlongRuts(t, start, depth, o.stand) ? 'rut' : o.out === 'wide' ? 'wide' : depth === FULL ? 'brim' : 'rim'), changed };
}

/**
 * Fill every hollow whose lowest point the brush passes on the way from (ax, az) to (bx, bz), with `depth` metres or to its brim (FULL), also
 * one that is wider than the brush, and each once in a stroke: `pour` is newPour(t), the same for all its moves, and gathers in `pools` what
 * the stroke has laid, in `full` whether the ground took no more, and in `mud` whether there was a hollow that has mud up to its brim. A hollow in which the water stands as high already or higher is left alone.
 * Returns true when there is new water.
 */
export function fillAlong(t, ax, az, bx, bz, r, depth, pour) {
  const found = hollowsAlong(t, ax, az, bx, bz, r, depth, pour, (k) => (t.pooled === null ? -Infinity : t.poolY[t.pooled[k]]));
  if (!found.length) return false;
  const added = put(t, found);
  for (const p of added) pour.pools.add(p);
  if (added.length < found.length && t.pools.length >= POOLS) pour.full = true;
  return added.length > 0;
}

/** Dig a pool with digPool. Returns { rect }, the rectangle changed, or { why } as fillAt does, and then nothing has changed. Where a pool's water is already none is dug: a second click on the same spot would only deepen the first one. */
export function digAt(t, x, z, r, depth, mud) {
  const [least, most] = poolSizes(t);
  if (t.poolAt(x, z) !== 0) return { why: 'here' };
  const rect = digPool(t, x, z, Math.min(most, Math.max(least, r)), depth, mud);
  return rect ? { rect } : { why: Math.max(Math.abs(x), Math.abs(z)) > t.half - t.cell - r ? 'near' : t.pools.length >= POOLS ? 'full' : 'low' };
}

/** The pools that hold no water and lie in no other's: nothing on the ground shows where they are. */
export const dryPools = (t) => t.pools.filter((p, i) => !(t.poolY[i + 1] > -Infinity) && t.poolAt(p.x, p.z) === 0);

/** The water in which these pools have their points: { n, area, deep, mud, hidden }, how many waters, m² in all, the depth at the deepest down to the ground or the mud, how thick the mud of a mud pit is under it, and how many more waters lie wholly under mud. What of a water lies under mud does not count. */
export function measure(t, pools) {
  const ids = new Set(pools.map((p) => t.poolAt(p.x, p.z))); ids.delete(0);
  const seen = new Set(), H = t.heights; let area = 0, deep = 0, mud = 0;
  if (ids.size) for (const k of t.poolWet) {
    const id = t.pooled[k];
    if (!ids.has(id)) continue;
    const bed = bedAt(t, H, k), d = t.poolY[id] - bed;
    if (d <= 0) continue;
    seen.add(id); area += t.cell * t.cell; deep = Math.max(deep, d);
    if (t.mud[k] === 0) mud = Math.max(mud, bed - H[k]);
  }
  return { n: seen.size, area, deep, mud, hidden: ids.size - seen.size };
}

// --- what the tool says -----------------------------------------------------------------------------

/** Why there is no water, and what to do. */
export const NONE = {
  open: 'No water holds here: the ground is open to one side. Dig a hollow first, or use Pool.',
  level: 'No water holds here: the ground is level, and it would run off. Dig a hollow first, or use Pool.',
  rut: 'No water holds here: it runs off along the ruts, and mud in them does not keep it back. Fill the ruts in where they lead out of the hollow (tool -, with Shift), or use Pool.',
  wide: `No water holds here: the ground is too open, and it would spread over more than ${AREA} m². Dig a hollow first, or use Pool.`,
  sea: 'The water at 0 m stands here already. Set Depth to Full, or to more than its depth, to raise it, or click on higher ground.',
  river: `The water at 0 m stands here already, and none holds over it: it would run off, or spread over more than ${AREA} m². Dam it in first (tool 0), or click on higher ground.`,
  deep: `The water at 0 m is deeper here than Depth goes, which is ${DEPTHS[DEPTHS.length - 1]} m. Raise the ground first, or click on higher ground.`,
  mud: 'No water holds over the mud here: it would run off before it covers the mud. Drain the mud first (tool 9 or -, with Shift), raise the ground round it, or use Pool.',
  edge: 'No water holds this close to the edge of the map. Click further in.',
  here: 'There is a pool here already. Shift-click drains it, and Fill changes how deep it is.',
  near: 'This is too close to the edge of the map for a pool this wide. Click further in, or make the radius smaller.',
  low: 'The ground here is hardly higher than the water at 0 m, which would fill the pool. Raise the ground first, or dig it higher up.',
  none: 'No hollow under the brush holds more water than it has. Dig one or lay ruts first, set a greater Depth, or use Pool.',
  brims: 'Every hollow under the brush is full to the brim, or there is none. Dig one or lay ruts first, or use Pool.',
  ring: 'The hollow here is wider than the ring. Widen the radius until the ring goes round it, or click nearer to its lowest point.',
  floor: 'The bottom of this hollow is wider than the ring. Widen the radius until the ring goes round it.',
};
const UNDER = 'There is water here, but the mud stands higher and hides it. Click with Fill and a greater Depth or radius, or drain the mud (tool 9 or -, with Shift).';
const LIMIT = { brim: '. It is full to the brim.', brims: '. All are full to the brim.', ring: '. It is full up to the ring. For more, make the radius wider.',
  larger: '. It is full to the brim, but it lies in or beside a larger hollow. To fill that one, make the radius wider.',
  kept: '. It is wider than the ring, so it stays as it is. Make the radius wider to raise it, or set Depth to fewer centimetres than it has to lower it.',
  rut: '. No deeper holds: it would run off along the rut.', rim: '. No deeper holds: it would run over the rim.', wide: `. No deeper holds: it would spread over more than ${AREA} m².` };

/** All the pools a ground can have are there: what to do. */
export function fullText(t) {
  const dry = dryPools(t).length;
  return `This ground has ${POOLS} pools, and it cannot hold more. Take some out with Shift-click${dry ? `, first of all the ${dry === 1 ? 'one that holds' : `${dry} that hold`} no water: a second ring shows the nearest` : ''}.`;
}

/** What these pools hold, in words. limit: what fillAt gave, or 'brims' after a drag that filled to the brim. */
export function waterText(t, pools, limit = null) {
  const { n, area, deep, mud, hidden } = measure(t, pools), size = `${area < 10 ? area.toFixed(1) : Math.round(area)} m²`;
  if (!n) return hidden ? UNDER : '';
  return `${n === 1 ? `Water ${cm(deep)} deep over ${size}` : `${n} puddles, up to ${cm(deep)} deep, over ${size}`}${mud > 0.02 ? `, with ${cm(mud)} of mud under it` : ''}${limit ? LIMIT[limit === 'brims' && n === 1 ? 'brim' : limit] : ''}`;
}

// --- after a stroke ---------------------------------------------------------------------------------

/** How the water of `pools` stands. Take it when a stroke has ended and the water was not found again yet: pools is the list from before the stroke. */
export const waterOf = (t, pools) => ({ pools, on: t.pooled, level: t.poolY, at: pools.map((p) => t.poolAt(p.x, p.z)) });

/**
 * A stroke has changed the ground, and its water was found again (settle). A pool that lost its water because the ground was raised at its
 * point, while the hollow still holds it elsewhere, gets its point there: at the lowest ground that its water covered. That is only another
 * entry in the list of pools, which goes into the undo step and the file, so whoever loads it finds the same water. One that ran out keeps
 * its point, for its water comes back with the rim.
 * was: waterOf before. Returns what became of each water that was there: { gone, buried, sunk, by, back }, how many ran out, how many lie under
 * raised ground now, how many stand lower and by how much at most, and how many pools that were dry have water again.
 */
export function keepWater(t, was) {
  const out = { gone: 0, buried: 0, sunk: 0, by: 0, back: 0 }, H = t.heights, { on, level } = was, list = t.pools, wet = (p) => t.poolAt(p.x, p.z) !== 0;
  was.pools.forEach((p, i) => { if (was.at[i] === 0 && list.includes(p) && wet(p)) out.back++; });
  if (on === null) return out;
  const ids = new Set(was.pools.filter((p) => list.includes(p)).map((p) => was.at[was.pools.indexOf(p)])), low = new Map(); ids.delete(0);
  for (let k = 0; k < on.length; k++) if (on[k] !== 0 && !(H[k] >= H[low.get(on[k])])) low.set(on[k], k);
  const moved = new Map();
  was.pools.forEach((p, i) => { const k = low.get(was.at[i]); if (k !== undefined && list.includes(p) && !wet(p) && H[k] < p.y) moved.set(p, { ...pointOf(t, k), y: p.y }); });
  if (moved.size) {
    t.pools = list.map((p) => moved.get(p) || p); t.rebuildPools();
    const kept = list.map((p) => (moved.has(p) && wet(moved.get(p)) ? moved.get(p) : p)), same = kept.every((p, i) => p === list[i]);
    if (kept.some((p, i) => p !== t.pools[i])) { t.pools = same ? list : kept; t.rebuildPools(); }
  }
  const now = new Map();
  if (t.pooled !== null) for (let k = 0; k < on.length; k++) if (on[k] !== 0 && t.pooled[k] !== 0) now.set(on[k], Math.max(now.get(on[k]) ?? -Infinity, t.poolY[t.pooled[k]]));
  for (const id of ids) {
    const y = level[id], less = y - (now.get(id) ?? -Infinity);
    if (less === Infinity) { if (H[low.get(id)] >= y) out.buried++; else out.gone++; } else if (less >= 0.01) { out.sunk++; out.by = Math.max(out.by, less); }
  }
  return out;
}

/** The same in words, for the toast after a stroke. '' when no pool lost water and none came back. */
export function newsText({ gone, buried, sunk, by, back }) {
  const some = (n) => (n === 1 ? 'A pool' : `${n} pools`), said = [];
  if (gone) said.push(`${some(gone)} ran out: the ground no longer holds ${gone === 1 ? 'its' : 'their'} water.`);
  if (sunk) said.push(`${some(sunk)} sank by ${sunk === 1 ? '' : 'up to '}${cm(by)}: the water runs out lower down now.`);
  if (buried) said.push(`${some(buried)} ${buried === 1 ? 'is' : 'are'} under the ground you raised.`);
  if (said.length) return `${said.join(' ')} Undo with Ctrl+Z, or ${gone || sunk ? 'raise the rim' : 'dig there again'}, and the water is back.`;
  return back ? `The water is back in ${back === 1 ? 'a pool' : `${back} pools`} that had run dry.` : '';
}
