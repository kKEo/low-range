// Is a track somebody sent fit to be driven on by others? The check runs in a thread of its own, with a limit on its
// time and its memory, for the file may have been made to cost as much as it can.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { checkLab, buildLab, unpack, SHARED_HEADER, SIZES, CELLS, PADS } from '../src/lab.js';
import { clean } from '../src/online.js';
import { PROPS, sizeOf } from '../src/props.js';
import { POOLS } from '../src/pools.js';
import { World } from '../src/world.js';
import { driveStart } from '../tools/bench.mjs';

// bytes: of the whole track as it is sent. The heaviest trail map of 512 m has 2.7 MB as it was grown, and 5.6 MB once every metre of it was worked over by hand: raised, roughened, painted, rutted and filled with mud.
// flood: ground points looked at to find the water of all pools (pools.js). The largest pad, with 255 hollows of some 10 m filled in the lab editor, comes to 290,000. A game that is made holds up the others on its core meanwhile. Measured on that pad: 0.07 s as a rule, 0.085 s the first time, 0.1 s at worst, of which the water takes 0.05 s. On a busy machine it is up to twice that, so there is no room left for more.
export const LIMITS = { bytes: 6e6, trees: 4000, pits: 64, pools: POOLS, flood: 300e3, roads: 100, roadPoints: 20000, height: 200, seconds: 10, slow: 60 };
/** ms this thread has been computing. By the clock on the wall, a track would cost more the more games run beside the check. */
const computed = () => { const { user, system } = process.threadCpuUsage(); return (user + system) / 1000; };
const no = (text) => { throw Object.assign(new Error(text), { friendly: true }); };

/** Check a track. Returns { def, facts }; throws an Error that tells its maker what to change. Costs as much as the track makes it. */
export async function checkTrack(raw) {
  const def = checkLab(raw), L = LIMITS;
  delete def.order;
  def.name = clean(def.name, 60) || 'Track'; def.tip = clean(def.tip, 300);
  for (const s of def.starts) { s.name = clean(s.name, 40) || 'Start'; s.tip = clean(s.tip, 200); }
  if (!SIZES.includes(def.size) || !CELLS.includes(def.cell)) no(`A shared track cannot have a ${def.size} m pad on a ${def.cell} m grid. ${PADS}`);
  const edits = def.data ? await unpack(def.data, def.name, SHARED_HEADER) : { tiles: [], trees: null, mudPits: null, roads: null };
  const trees = edits.trees ? edits.trees.length / 6 : 0, pits = edits.mudPits ? edits.mudPits.length : 0, pools = edits.pools || [], roads = edits.roads || [];
  if (trees > L.trees) no(`The track has ${trees} trees, posts, rocks and the like. Take some out: a shared track may have ${L.trees}.`);
  if (pits > L.pits) no(`The track has ${pits} mud pits. Take some out: a shared track may have ${L.pits}.`);
  if (pools.length > L.pools) no(`The track has ${pools.length} pools. Take some out: a shared track may have ${L.pools}.`);
  if (roads.length > L.roads || roads.reduce((n, r) => n + r.length, 0) > L.roadPoints) no('The track has too many roads. Take some out, or draw them again with longer strokes.');
  if (new Set(edits.tiles.map((t) => t.id)).size !== edits.tiles.length) no('The track\'s file is damaged. Save it again in the lab editor.');
  const half = def.size / 2;
  if (edits.trees) for (let i = 0; i < edits.trees.length; i += 6) {
    const [x, z, r, h, k, rot] = edits.trees.subarray(i, i + 6), kind = PROPS[k];
    if (!(Math.abs(x) <= half && Math.abs(z) <= half && Number.isFinite(rot) && (kind?.lies || (r >= 0 && r <= 3 && h >= 0 && h <= 60)))) no('Something planted on the track is damaged. Plant it again in the lab editor.');
    if (!kind?.lies) continue;
    const [r1, h1] = sizeOf(kind, r, h);   // what it would be cut down to
    if (r1 !== r || h1 !== h) no(`One of the track's things, "${kind.name}", is of a size it cannot have. Take it out in the lab editor and put it down again: ${kind.size.r[0] * 2} to ${kind.size.r[1] * 2} m ${kind.id === 'log' ? 'long' : 'wide'}, ${kind.size.h[0] * 100} to ${kind.size.h[1] * 100} cm high, and at most ${Math.round(kind.ratio * 50)} cm high for every metre of that.`);
  }
  if (roads.some((P) => P.some(([x, z]) => !(Math.abs(x) <= half && Math.abs(z) <= half)))) no('A road of the track runs off the pad, so its file is damaged. Open the track in the lab editor and save it again: the road is cut off at the edge.');
  for (const p of edits.mudPits || []) if (!(Math.abs(p.x) <= half && Math.abs(p.z) <= half && p.rx <= half && p.rz <= half && Math.abs(p.y) <= L.height)) no('A mud pit of the track is damaged. Make the pits again in the lab editor.');
  // The numbers as they are in the file: rounded, one that is a little outside would look allowed.
  for (const p of pools) if (!(Math.abs(p.x) <= half && Math.abs(p.z) <= half && p.y >= -L.height && p.y <= 2 * L.height)) no(`A pool of the track is out of place: at x ${p.x} m, z ${p.z} m, with its water at ${p.y} m. Take it out, or move it onto the pad: x and z go from -${half} to ${half} m there, and water stands between -${L.height} and ${2 * L.height} m.`);
  const { terrain } = await buildLab(def), H = terrain.heights;
  // The lanes are driven below to see what the track costs, but a player may leave them: a heap beside one would hold up a whole game.
  if (terrain.heaped) no(`Too many rocks, logs or the like lie on one spot, near x ${terrain.heaped.x.toFixed(0)} m, z ${terrain.heaped.z.toFixed(0)} m. Take some out there, or spread them out.`);
  if (terrain.poolWork > L.flood) no('The water of the track\'s pools spreads or runs off over too much ground. Take some pools out, or make them smaller.');
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < H.length; i++) { const h = H[i]; if (!(h >= low)) low = h; if (!(h <= high)) high = h; }
  if (!(high - low <= L.height && low >= -L.height && high <= 2 * L.height)) no(`The ground goes up and down by more than ${L.height} m. Make it flatter.`);

  // Drive every lane for a while: the truck must stay in one piece, and the ground must not cost much more than any other.
  let ms = 0, seconds = 0, lanes = 0, cleared = 0;
  for (const zone of terrain.zones) {
    const t0 = computed(); let sure, s;
    if (zone.goal) { lanes++; const r = driveStart(terrain, { ...zone, run: { ...zone.run, seconds: Math.min(L.seconds, zone.run?.seconds ?? L.seconds) } }); sure = r.finite; s = Math.max(r.time, 0.5); if (r.cleared) cleared++; } else {
      const w = new World(terrain), v = w.add(undefined, zone);
      for (let i = 0; i < 1500; i++) w.tick();
      s = 1.5; sure = Number.isFinite(v.chassis.px + v.chassis.py + v.chassis.pz);
    }
    ms += computed() - t0;
    if (!sure) no(`The truck does not stay whole at the start "${zone.name}". Smooth the ground there, or move the start.`);
    seconds += s;
  }
  if (ms / seconds > L.slow) no('This track takes too much computing to drive on. Take out some mud, trees, posts, rocks or logs.');
  return { def, facts: { size: def.size, starts: terrain.zones.length, lanes, cleared, trees, pits, cost: Math.round(ms / seconds) } };
}

if (!isMainThread && workerData && workerData.track) {
  try { parentPort.postMessage(await checkTrack(workerData.track)); } catch (e) { parentPort.postMessage({ error: e instanceof Error ? e.message : String(e) }); }
}

/** Checks one track at a time, and lets a few wait. */
export class Checker {
  /** took(ms): told how long each check took, without the time it waited for its turn. */
  constructor({ timeout = 30000, waiting = 8, say = console.error, took = () => {} } = {}) { this.timeout = timeout; this.most = waiting; this.say = say; this.took = took; this.count = 0; this.last = Promise.resolve(); }

  /** Resolves to { def, facts }, or rejects with what to tell the maker; `busy` is set when it was not looked at. */
  check(track) {
    if (this.count >= this.most) return Promise.reject(Object.assign(new Error('Many tracks are being checked just now. Try again in a minute.'), { friendly: true, busy: true }));
    this.count++;
    const mine = this.last.then(() => this._one(track));
    this.last = mine.catch(() => {});
    return mine.finally(() => { this.count--; });
  }

  _one(track) {
    const t0 = performance.now();
    return new Promise((resolve, reject) => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { track }, resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 }, stdout: false });
      const end = (fn, v) => { clearTimeout(t); fn(v); w.terminate(); }, bad = (text) => end(reject, Object.assign(new Error(text), { friendly: true }));
      const t = setTimeout(() => bad('This track takes too long to check. Make it smaller or simpler.'), this.timeout);
      w.once('message', (m) => (m.error !== undefined ? bad(m.error) : end(resolve, m)));
      w.once('error', (e) => { this.say('A track check failed:', e); bad('This track could not be checked. Make it smaller or simpler, then try again.'); });
      w.once('exit', () => bad('This track could not be checked.'));
    }).finally(() => this.took(performance.now() - t0));
  }
}
