// Trail maps: a track grown from a recipe. A recipe is a seed, a biome (the country the trail runs through), a ground (what the
// trail itself is made of) and a profile (how it climbs). Out of it comes one road from a start to a finish, back and forth
// across the pad, with a fork here and there that joins it again.
//
// The recipe is used once. The ground is baked into an ordinary lab file (newTrailDef), and from then on the map is data like any
// lab: nothing builds it from the recipe again, so whatever changes in here changes new maps only. The file keeps the recipe as a
// note of where the map came from. The same recipe gives the same ground, to the last bit, as long as the code is the same: every
// random number is from a stream made from the seed, and nothing in here may read the clock or Math.random.
//
// The road is carved from its profile, the height it has after so many metres, and never from the ground it crosses: two legs of a
// serpentine run side by side with many metres of climb between them, and a road smoothed out of the ground there falls off that step.
// The country is bent to the trail instead, softly and over a wide reach, before the road is cut into it.
//
// Nothing here draws, so the tools and the tests run it under Node.

import { Terrain, simplex, mulberry32, fbm, ridged, pause } from './terrain.js';
import { SURF } from './surfaces.js';
import { PROP, PROPS } from './props.js';
import { dugDepth, ruts, layMudAlong, digMudPit, flatten, carveRoads, settle, snapshotBase, lying } from './terrainEdit.js';
import { labDef, labZones, slug } from './lab.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
const DEG = Math.PI / 180;

/**
 * The country a trail runs through.
 *   relief   hills and hollows: how high, metres; how many of them to a metre; octaves of noise. Where the country has them, ridges: how high; hollows: how deep, metres
 *   rise     how steep the hillside under a trail that goes one way may be on the whole, rise over run: any steeper, and there are walls of rock between its legs and little room for forks.
 *            And how far one that goes up and down gets above and below its middle, metres
 *   lumps    how rough the ground off the trail is, metres
 *   floor    the surface, and the one that lies on it in patches, or in the hollows of a country that has them; where the ground is steep it is rock
 *   steeper  how much steeper than elsewhere a trail without mud may be here, see steepestOf
 *   trees    what grows there, as [place in PROPS, share]; how thick the woods are at their thinnest and at their thickest, 0 .. 1
 *   lies     what lies on a trail with obstacles, as { sort of spot (SPOTS): share }
 *   aside    how many fallen logs and how many rocks lie off such a trail on a pad of 256 m
 */
export const BIOMES = [
  { id: 'pine-forest', name: 'Pine forest', relief: { high: 8, often: 0.006, octaves: 3 }, rise: [0.28, 12], lumps: 0.13, floor: [SURF.GRASS, SURF.DIRT], steeper: 1, trees: { kinds: [[PROP.CONIFER, 1]], thin: 0.35, thick: 1 }, lies: { log: 0.35, half: 0.2, twin: 0.1, stump: 0.2, rocks: 0.15 }, aside: [36, 10] },
  { id: 'mixed-woodland', name: 'Mixed woodland', relief: { high: 9, often: 0.007, octaves: 2 }, rise: [0.28, 12], lumps: 0.16, floor: [SURF.GRASS, SURF.DIRT], steeper: 1, trees: { kinds: [[PROP.BROADLEAF, 0.5], [PROP.CONIFER, 0.2], [PROP.BUSH, 0.3]], thin: 0.5, thick: 1 }, lies: { log: 0.2, half: 0.15, twin: 0.05, stump: 0.4, rocks: 0.2 }, aside: [28, 8] },
  { id: 'rocky-upland', name: 'Rocky upland', relief: { high: 7, often: 0.005, octaves: 3, ridges: 14 }, rise: [0.28, 12], lumps: 0.3, floor: [SURF.ROCK, SURF.GRAVEL], steeper: 4 / 3, trees: { kinds: [[PROP.CONIFER, 1]], thin: 0.01, thick: 0.3 }, lies: { rocks: 0.35, gate: 0.2, slab: 0.2, strewn: 0.25 }, aside: [3, 60] },
  { id: 'marsh-meadow', name: 'Marsh meadow', relief: { high: 1.5, often: 0.008, octaves: 2, hollows: 1.6 }, rise: [0.06, 3], lumps: 0.1, floor: [SURF.GRASS, SURF.MUD], steeper: 1, trees: { kinds: [[PROP.BUSH, 0.96], [PROP.POST, 0.04]], thin: 0.05, thick: 0.4 }, lies: { rocks: 0.45, gate: 0.15, half: 0.2, log: 0.2 }, aside: [6, 14] },
];
/**
 * What the trail is made of: its surface, how worn its ruts are (0 .. 1), and the steepest it may be, rise over run. A muddy one has mud in its ruts all along,
 * so deep on average (metres) and so thin (0 sticky .. 1 slippery), by patches, see layMudAlong; and beside it at most so many pits of deep mud. With mud 0.12 m deep the stock truck stalled on 1 climb in 8
 * at full throttle, in low range and locked, and a key on the keyboard is full throttle; with 0.1 m it does not, and is still slowed down.
 */
export const GROUNDS = [
  { id: 'hardpack', name: 'Hardpack dirt', surface: SURF.DIRT, wear: 0.4, steepest: Math.tan(9 * DEG) },
  { id: 'rutted', name: 'Rutted dirt', surface: SURF.DIRT, wear: 0.8, steepest: Math.tan(9 * DEG) },
  { id: 'muddy', name: 'Muddy ruts', surface: SURF.DIRT, wear: 0.9, steepest: Math.tan(5 * DEG), mud: { depth: 0.1, thin: 0.5 }, pits: 24, soft: { apart: 1.5, high: 0.6 } },
  { id: 'gravel-road', name: 'Gravel', surface: SURF.GRAVEL, wear: 0.45, steepest: Math.tan(8 * DEG) },
];
/** How the trail climbs. way: 1 up from its start to its finish, -1 down, 0 up and down by turns. */
export const PROFILES = [
  { id: 'uphill', name: 'Uphill', way: 1 },
  { id: 'downhill', name: 'Downhill', way: -1 },
  { id: 'mix', name: 'Mixed', way: 0 },
];
/**
 * How much lies on the trail for the wheels to climb over or to be steered round. apart: how far it is from one spot to the next, metres: [least, how much more at most].
 * log, rock, strewn, stump, roots: how high each comes out of the ground, metres, the same way; a slab is as high as a rock. On muddy ground there is less, see `soft` in GROUNDS: { apart: times as far, high: times as high }.
 * pace: about how fast the bench driver, which steers round nothing, may drive there, km/h. Tried on trails of 256 m with the stock truck and the short one: at a crawl both get over all of it,
 * at 30 km/h one in seven did not get through on `many`, and at 45 more than half did not on `rough`.
 */
export const OBSTACLES = [
  { id: 'none', name: 'None' },
  { id: 'some', name: 'Some', apart: [45, 65], log: [0.16, 0.14], rock: [0.18, 0.1], strewn: [0.07, 0.15], stump: [0.2, 0.15], roots: [0.1, 0.08], pace: 40, say: 'Here and there something lies on it.' },
  { id: 'many', name: 'Many', apart: [18, 27], log: [0.18, 0.17], rock: [0.2, 0.14], strewn: [0.08, 0.2], stump: [0.25, 0.15], roots: [0.12, 0.09], pace: 20, say: 'Much lies on it to climb over or to steer round.' },
  { id: 'rough', name: 'Rough', apart: [14, 18], log: [0.25, 0.2], rock: [0.28, 0.17], strewn: [0.1, 0.28], stump: [0.25, 0.2], roots: [0.14, 0.12], pace: 12, say: 'Large things lie on it, close together: take it at a crawl.' },
];
/**
 * The same for a rock crawl, which is a gully: banks of boulders and smaller rocks along both its edges, so that no way leads round, and slabs of stone in the road to climb over. apart: from the middle of one slab to that of the next, metres.
 * rock: how high a slab comes out of the ground. broad: how far a slab reaches from its middle. boulder: how high the walls are. On `many` the stock truck gets through in low range, locked, at a crawl; on `rough` nobody is promised to.
 */
export const CRAWLS = [
  { id: 'none', name: 'None' },
  { id: 'some', name: 'Some', apart: [2, 2], rock: [0.08, 0.1], broad: [0.4, 1], boulder: [0.8, 0.4], pace: 12, say: 'Low slabs lie in it, between two banks of boulders.' },
  { id: 'many', name: 'Many', apart: [1.1, 1], rock: [0.1, 0.18], broad: [0.4, 1.4], boulder: [0.9, 0.3], pace: 8, say: 'The way is slab after slab, small ones and large ones, between two banks of boulders: low range, both differentials locked, at a crawl.' },
  { id: 'rough', name: 'Rough', apart: [1.1, 0.9], rock: [0.18, 0.24], broad: [0.5, 1.4], boulder: [0.9, 0.3], pace: 6, say: 'The way is slab upon slab, up to 42 cm high, between two banks of boulders. The stock truck seldom gets through, and with upgrades nobody promises it.' },
];
/** How the legs of a serpentine lie: about how far apart they are, the radius of the hairpins, how far the line sways to a side, each as [least, how much more at most]; over how many metres it sways, and how long a leg is straight at either end. All in metres. */
const WIDE = { apart: [58, 20], radius: [20, 4], sway: [5, 4], wave: 95, ease: 60 }, TIGHT = { apart: [30, 9], radius: [9.5, 1.5], sway: [1.6, 1.2], wave: 38, ease: 18 };
/**
 * The kinds of track there are. What makes a track one of a kind is all in its row, and grow, strew and walkTrail read it there.
 *   pads      how large its pad may be, metres, and about how long the track is on each, kilometres. The grid is 0.5 m on all of them
 *   line      lays its centre line: (half the pad, a random stream, a noise) => points [u, v], see spine
 *   turn      the radius of the tightest turn it may have, metres. The hairpins of a trail are laid with 20 m and more, and where one goes over into a leg that bends as well it is a little less
 *   steeper   how much steeper it may be than its ground lets a trail be
 *   short     how long its pitches are, as a share of those of a trail. Left out, as long
 *   forks     whether other ways leave it and join it again
 *   biomes, grounds, profiles   which of those above it goes with
 *   levels    its levels of obstacles, the one without any first
 *   first     what the New trail form begins with, by the choice, where that is not the first there is
 *   gully     banks of rock along both its edges and slabs in between, in place of the spots of its country, see gully
 *   rise      in place of what its country says there. Left out, the country has its say
 *   tip       what the tip of its start says besides
 *   run       how the bench driver and the robots take it, as in a lab file. Left out, as any start
 *   even      it is steep all the way: its climb is spread evenly, where a trail has pitches and rests between them (climbs)
 *   cross     it is closed and crosses itself once, see eight: both passes are at one height there, and nothing lies or stands near
 *   laps      for a track that is closed, and raced over laps: how many of them the form offers, the first to begin with. Its line ends where it begins, see loop
 *   sections  it is a course of that many short roads on each pad, side by side on one hillside and each with a start of its own, see strips. It has no `line`: `pads` says about how long they are together
 */
export const KINDS = [
  { id: 'trail', name: 'Trail', pads: { 256: 0.6, 384: 1.6, 512: 3 }, line: (half, rand, noise) => spine(half, rand, noise, WIDE), turn: 17, steeper: 1, forks: true, biomes: BIOMES, grounds: GROUNDS, profiles: PROFILES, levels: OBSTACLES, first: { obstacles: 'many' } },
  { id: 'crawl', name: 'Rock crawl', pads: { 128: 0.25, 192: 0.6 }, line: (half, rand, noise) => spine(half, rand, noise, TIGHT), turn: 8, steeper: 2, short: 0.3, forks: false, biomes: BIOMES.filter((b) => b.id !== 'marsh-meadow'), grounds: GROUNDS.filter((g) => !g.mud), profiles: PROFILES, levels: CRAWLS,
    first: { biome: 'rocky-upland', obstacles: 'many' }, rise: [0.36, 6], gully: true, tip: ' Take low range, lock both differentials, and go at a crawl.', run: { mode: '4L', locks: true, throttle: 0.8, cap: 7 } },
  { id: 'circuit', name: 'Circuit', pads: { 128: 0.2, 192: 0.35, 256: 0.5 }, line: (half, rand) => loop(half, rand, 17), turn: 17, steeper: 1, forks: false, biomes: BIOMES, grounds: GROUNDS, profiles: PROFILES.filter((p) => p.way === 0), levels: OBSTACLES, first: { obstacles: 'some' }, laps: [3, 5, 10] },
  { id: 'eight', name: 'Figure of eight', pads: { 192: 0.43, 256: 0.65 }, line: (half, rand) => eight(half, rand, 17), turn: 17, steeper: 1, forks: false, cross: true, biomes: BIOMES, grounds: GROUNDS, profiles: PROFILES.filter((p) => p.way === 0), levels: OBSTACLES, first: { obstacles: 'some' }, laps: [3, 5, 10] },
  { id: 'hill', name: 'Hill climb', pads: { 192: 0.14, 256: 0.2 }, line: (half, rand) => leg(half, rand, 25), turn: 25, steeper: 2.2, short: 0.3, even: true, forks: false, biomes: BIOMES.filter((b) => b.id !== 'marsh-meadow'), grounds: GROUNDS.filter((g) => !g.mud),
    profiles: PROFILES.filter((p) => p.way), levels: OBSTACLES, rise: [0.36, 6], tip: ' Take low range and lock both differentials: it is steep all the way.', run: { mode: '4L', locks: true, throttle: 0.9, cap: 12 } },
  { id: 'trials', name: 'Trials course', pads: { 128: 0.21, 192: 0.4, 256: 0.67 }, sections: { 128: 3, 192: 4, 256: 6 }, turn: 8, steeper: 2, forks: false, biomes: BIOMES.filter((b) => b.id !== 'marsh-meadow'), grounds: GROUNDS.filter((g) => !g.mud), profiles: PROFILES.filter((p) => p.way === 0), levels: CRAWLS,
    first: { biome: 'rocky-upland', obstacles: 'many' }, gully: true, tip: ' Take low range, lock both differentials, and go at a crawl.', run: { mode: '4L', locks: true, throttle: 0.8, cap: 7 } },
];
const padsOf = (kind) => Object.keys(kind.pads).map(Number);
/** How large the pad of a trail may be, metres. */
export const TRAIL_SIZES = padsOf(KINDS[0]);
/** The kind of track that a recipe is for. undefined for one that this version does not know. */
export const kindOf = (recipe) => KINDS.find((k) => k.id === (recipe?.kind ?? 'trail'));
/** The level of obstacles of a map, by its recipe: a row of its kind's levels. undefined where nothing lies, and for a recipe of a kind or a level that this version does not know. */
export const levelOf = (recipe) => kindOf(recipe)?.levels.find((o) => o.id === recipe?.obstacles);

const CELL = 0.5, LEVEL = 5, DRY = 1.5;   // LEVEL: the height of the lowest spot along the pad's edge; DRY: the least any hollow may have. Water stands at 0
const EDGE = 27;                 // the centre line keeps this far from the pad's edge, metres: the road itself 24
const STEP = 2;                  // the points of a road are about this far apart, metres
const CLIMB = 150;               // the most a trail climbs in all, metres
const EASY = 0.85;               // the share of a ground's steepest grade that a profile is planned with: the grid adds a little
const APART = 26;                // how near a fork may come to another part of the trail, metres
const HEAD = 8;                  // the start is this far along the trail, and the finish as far from its end, metres
const TRIES = 8;                 // how often a trail that does not pass walkTrail is made anew, each time from other streams of the same seed
const BESIDE = 1.7;               // the boulders along a rock crawl leave this much free from the middle, metres: the stock truck is 0.95 m wide to either side, and in a hairpin its rear wheels cut in by 0.4
const BANK = 0.4;                // along the bank behind those boulders another rock is tried this often on average, metres; on a road of more than 250 m less often, or there would be no room left for the woods (TREES)
const LEDGE = 4;                  // the road of a rock crawl is level for this far to either side of its middle, metres, so that the boulders stand on it and not on the bank
const CROSS = 28;                // the line of a figure of eight is at least this far from its crossing, along the way, metres
const SPACE = 24;                // the sections of a trials course keep this far from one another, metres
const SECTION = [60, 150];       // how far a section goes up or down its hillside, metres: with its bends it is a little longer than that
const PITCH = 0.6;               // how steep that hillside is, as a share of the steepest that a section is planned with: the rest is for its pitches
const DRIFT = 2.5;               // a section is never higher above the hillside than this, nor lower, metres: the next one is SPACE away, and the ground between them would be a wall
const ROUND = 9;                 // the path from the end of one section to the beginning of the next turns with this radius, metres
const SIGHT = 22;                // no tree stands this near to the crossing of a figure of eight, metres, so that who comes to it sees the other way
const CLEAR = 14;                // nothing lies on the trail this near to where the truck starts and finishes, nor where a fork leaves or joins, metres
const TREES = 3500;              // the most trees, bushes and things on a map: a shared track may have 4000, and whoever edits it wants some to plant
const FORK = { near: 25, turn: 24 };   // how far aside a fork goes at the least, metres, and the radius of the turns that take it there from a straight trail
const LIMIT = { side: 0.06, tree: 2.4, edge: 24, pit: 3 };   // what walkTrail holds a track to, besides the steepest grade of its ground and the tightest turn of its kind

const row = (rows, id, what, kind) => rows.find((r) => r.id === id) || (() => { throw new Error(`There is no ${what} "${String(id).slice(0, 40)}"${kind ? ` for a ${kind.name.toLowerCase()}` : ''}. Choose one of these: ${rows.map((r) => r.id).join(', ')}.`); })();
/** How many laps a track of this kind has: what was asked for, a number or a text as a form has it, or its first where nothing was. */
function lapsOf(kind, asked = kind.laps[0]) {
  const n = typeof asked === 'string' && asked.trim() ? Number(asked) : asked;
  if (!kind.laps.includes(n)) throw new Error(`A ${kind.name.toLowerCase()} cannot be raced over "${String(asked).slice(0, 40)}" laps. Choose ${kind.laps.slice(0, -1).join(', ')} or ${kind.laps[kind.laps.length - 1]}.`);
  return n;
}
/** The rows that a recipe names, each from what its kind goes with; what it leaves out is the first there is. */
function rowsOf({ kind: id, biome, ground, profile, obstacles, laps }) {
  const kind = row(KINDS, id ?? 'trail', 'kind of track'), one = (rows, id, what) => row(rows, id ?? rows[0].id, what, kind);
  return { kind, biome: one(kind.biomes, biome, 'biome'), ground: one(kind.grounds, ground, 'ground'), profile: one(kind.profiles, profile, 'profile'), level: one(kind.levels, obstacles, 'level of obstacles'), laps: kind.laps ? lapsOf(kind, laps) : 0 };
}

/** The steepest a track of this kind and ground may be in this country, rise over run. Mud holds a wheel no better on a hillside of rock than elsewhere, so a muddy trail may be no steeper there: with a third more the stock truck dug itself in for good on 1 climb in 13. */
const steepestOf = (kind, ground, biome) => ground.steepest * kind.steeper * (ground.mud ? 1 : biome.steeper);

/** What the points of P hold at place i, which may lie between two of them. */
const between = (i, P) => { const k = Math.min(P.length - 2, Math.floor(i)); return P[k].map((c, j) => c + (P[k + 1][j] - c) * (i - k)); };

/** How far along a line of points [x, z] each of them is, metres. */
export function along(P) {
  const far = [0];
  for (let i = 1; i < P.length; i++) far.push(far[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  return far;
}

/** The same line with its points evenly spaced, STEP apart or a little less, and whatever else a point holds after its x and z in step with them. Its first and its last point stay. */
function even(P) {
  const far = along(P), n = Math.ceil(far[far.length - 1] / STEP), out = [P[0]];
  for (let k = 1, i = 1; k < n; k++) {
    const s = far[far.length - 1] * k / n;
    while (far[i] < s) i++;
    const u = (s - far[i - 1]) / (far[i] - far[i - 1]);
    out.push(P[i - 1].map((c, j) => c + (P[i][j] - c) * u));
  }
  out.push(P[P.length - 1]);
  return out;
}

// --- the line -----------------------------------------------------------------------------------------
// It is laid in a frame of its own: u across the pad, v from the edge where the trail starts to the one where it ends.

/** The centre line of a serpentine: legs from side to side, each climbing v a little and none of them quite straight, with a hairpin from each to the next. shape: WIDE or TIGHT. */
function spine(half, rand, noise, shape) {
  const of = ([least, more]) => least + more * rand(), lim = half - EDGE, legs = Math.max(3, Math.round(2 * lim / of(shape.apart))), sway = of(shape.sway);
  const radius = Array.from({ length: legs - 1 }, () => of(shape.radius)), out = radius.map(() => lim * (1 - 0.14 * rand())), part = Array.from({ length: legs }, () => 0.75 + 0.5 * rand());
  const wide = part.map((_, i) => (i === 0 ? lim : out[i - 1] - radius[i - 1]) + (i === legs - 1 ? lim : out[i] - radius[i]));   // how far each leg goes across
  // What the hairpins leave of the way up is shared out among the legs. They take a little less the more the legs slant, hence the rounds.
  const up = 2 * (lim - sway); let slant = part.map(() => 0);
  for (let k = 0; k < 6; k++) {
    const left = up - radius.reduce((s, r, i) => s + r * (Math.cos(slant[i]) + Math.cos(slant[i + 1])), 0), all = part.reduce((s, p) => s + p, 0);
    slant = part.map((p, i) => Math.atan2(left * p / all, wide[i]));
  }
  const P = []; let u = -lim, v = sway - lim, way = 1;
  for (let i = 0; i < legs; i++) {
    const du = Math.cos(slant[i]) * way, dv = Math.sin(slant[i]), end = i === legs - 1 ? lim : out[i] - radius[i] * (1 - dv), long = (end * way - u) / du;
    for (let s = 0; s < long; s += STEP) {
      const off = sway * 1.3 * noise(s / shape.wave, i * 7.3) * smooth(0, shape.ease, s) * smooth(0, shape.ease, long - s);
      P.push([u + du * s - dv * way * off, v + dv * s + Math.abs(du) * off]);
    }
    u += du * long; v += dv * long;
    if (i === legs - 1) { P.push([u, v]); break; }
    const r = radius[i], cu = u - dv * way * r, cv = v + Math.abs(du) * r, sweep = Math.PI - slant[i] - slant[i + 1], n = Math.ceil(sweep * r / STEP);
    for (let k = 0; k < n; k++) { const a = slant[i] - Math.PI / 2 + sweep * k / n; P.push([cu + way * r * Math.cos(a), cv + r * Math.sin(a)]); }
    const a = slant[i] - Math.PI / 2 + sweep; u = cu + way * r * Math.cos(a); v = cv + r * Math.sin(a); way = -way;
  }
  return P;
}

/** A closed line with its first stretch once more at its end, for whatever measures over a few points: so the place where it meets itself is measured like any other. */
const lapped = (P) => [...P, ...P.slice(1, 12)];
/** Whether a road is closed: it ends where it begins. */
const closed = (P) => Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 0.02;

/**
 * The centre line of a circuit: a closed line round the middle of the pad that bulges in and out, as deep as its turns and its own other parts leave room for: no turn tighter than `turn`, and no two
 * parts of it nearer to each other than APART. It begins in the middle of its straightest stretch, where the start and the finish stand, and its last point is its first.
 */
function loop(half, rand, turn) {
  const lim = half - EDGE, waves = [2, 3, 4, 5, 6].filter((k) => k <= 2 + lim / 25).map((k) => [k, (0.6 + 0.8 * rand()) / Math.sqrt(k - 1), rand() * 2 * Math.PI]), all = waves.reduce((sum, w) => sum + w[1], 0), n = Math.ceil(2 * Math.PI * lim);
  const bulge = (a) => waves.reduce((sum, [k, w, at]) => sum + w * Math.cos(k * a + at), 0) / all;
  for (let deep = 0.8; ; deep -= 0.025) {
    const P = even(Array.from({ length: n + 1 }, (_, i) => { const a = (i % n) / n * 2 * Math.PI, r = lim * (1 - Math.max(0, deep) * (1 + bulge(a)) / 2); return [r * Math.cos(a), r * Math.sin(a)]; })), far = along(P), round = far[far.length - 1];
    const near = () => { for (let i = 0; i < P.length; i += 2) for (let j = i + 2; j < P.length; j += 2) { const d = far[j] - far[i]; if (Math.min(d, round - d) > 3 * APART && Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]) < APART + 2) return true; } return false; };
    if (deep > 0 && (tightest(lapped(P)) < turn + 2 || near())) continue;
    // Where it is straightest: the least turning over 20 m to either side.
    const m = P.length - 1, w = Math.round(20 / STEP), way = (i) => { const [a, b] = [P[((i % m) + m) % m], P[(((i + 1) % m) + m) % m]]; return Math.atan2(b[0] - a[0], b[1] - a[1]); };
    let best = 0, least = Infinity; for (let i = 0; i < m; i++) { let d = way(i + w) - way(i - w); d = Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); if (d < least) { least = d; best = i; } }
    const from = P.slice(0, m); return [...from.slice(best), ...from.slice(0, best), from[best]];
  }
}

/** Where a closed line crosses itself: [x, z, how far along it the first pass is, and the second, the angle between the two, radians, 0 to a right angle], or null where it does not. */
export function crossingOf(P) {
  const far = along(P), n = P.length - 1;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;   // the two that meet where it begins
    const [ax, az] = P[i], [bx, bz] = P[j], dx = P[i + 1][0] - ax, dz = P[i + 1][1] - az, ex = P[j + 1][0] - bx, ez = P[j + 1][1] - bz, den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const u = ((bx - ax) * ez - (bz - az) * ex) / den, v = ((bx - ax) * dz - (bz - az) * dx) / den;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
    const turn = Math.abs(Math.atan2(den, dx * ex + dz * ez));
    return [ax + dx * u, az + dz * u, far[i] + u * (far[i + 1] - far[i]), far[j] + v * (far[j + 1] - far[j]), Math.min(turn, Math.PI - turn)];
  }
  return null;
}

/**
 * The centre line of a figure of eight: two round loops, one of them smaller than the other as often as not, and between them two straight runs that cross. It lies along one diagonal of the pad
 * or near it, as large as the pad has room for; the seed turns it, and says at what angle it crosses itself: 75 to 105 degrees. Where a loop would turn tighter than `turn` the two are made more alike.
 * It begins on its straightest stretch that is CROSS or more from the crossing along the way, and its last point is its first.
 */
function eight(half, rand, turn) {
  const lim = half - EDGE, small = rand() < 0.5 ? 1 : 0.6 + 0.3 * rand(), which = rand() < 0.5, open = (75 + 30 * rand()) * DEG / 2, tilt = Math.PI / 4 + (rand() - 0.5) * 0.5;
  for (let k = 1; ; k -= 0.1) {   // k: how much smaller the one loop is than the other, of what the seed asked for
    // One loop with the radius r, on the side `to` of the crossing, which is at 0, 0: out along one of the two runs, round, and back along the other.
    const loop = (r, to) => { const far = r / Math.tan(open), mid = r / Math.sin(open), sweep = Math.PI + 2 * open, out = [];
      for (let i = 1; i <= 40; i++) out.push([far * i / 40 * Math.cos(open), far * i / 40 * Math.sin(open)]);
      for (let i = 1; i < 160; i++) { const a = open + Math.PI / 2 - sweep * i / 160; out.push([mid + r * Math.cos(a), r * Math.sin(a)]); }
      for (let i = 40; i >= 1; i--) out.push([far * i / 40 * Math.cos(open), -far * i / 40 * Math.sin(open)]);
      return out.map(([x, z]) => [to * x, z]); };
    const less = 1 - (1 - small) * Math.max(0, k), one = loop(which ? less : 1, 1), raw = [...one.slice(120), [0, 0], ...loop(which ? 1 : less, -1), [0, 0], ...one.slice(0, 120)];   // from the far end of a loop, so that the crossing is not where the line is closed
    const turned = raw.map(([x, z]) => [x * Math.cos(tilt) - z * Math.sin(tilt), x * Math.sin(tilt) + z * Math.cos(tilt)]), box = [0, 1].map((c) => [Math.min(...turned.map((p) => p[c])), Math.max(...turned.map((p) => p[c]))]), scale = 2 * lim / Math.max(box[0][1] - box[0][0], box[1][1] - box[1][0]);
    const placed = turned.map((p) => p.map((c, n) => (c - (box[n][0] + box[n][1]) / 2) * scale)), P = even([...placed, placed[0]]), far = along(P), round = far[far.length - 1], at = crossingOf(P);
    if (k > 0 && (!at || tightest(lapped(P)) < turn + 2)) continue;
    if (!at) return [[2 * half, 0], [2 * half, 1]];   // no eight came of it: grow gives this up, for it is off the pad
    const m = P.length - 1, w = Math.round(12 / STEP), way = (i) => { const [a, b] = [P[((i % m) + m) % m], P[(((i + 1) % m) + m) % m]]; return Math.atan2(b[0] - a[0], b[1] - a[1]); }, off = (i) => Math.min(...[at[2], at[3]].map((s) => { const d = Math.abs(far[i] - s); return Math.min(d, round - d); }));
    let best = 0, least = Infinity; for (let i = 0; i < m; i++) { let d = way(i + w) - way(i - w); d = Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); if (off(i) >= CROSS && d < least - 1e-9) { least = d; best = i; } }
    const from = P.slice(0, m); return [...from.slice(best), ...from.slice(0, best), from[best]];
  }
}

/**
 * The centre line of a hill climb: one leg from the foot of the pad to its top, that sways to one side and the other, as far as its turns leave room for: none is tighter than `turn`.
 * It is straight where it begins and where it ends.
 */
function leg(half, rand, turn) {
  const lim = half - EDGE, long = 2 * lim, waves = [[long * (0.55 + 0.25 * rand()), 1, rand() * 2 * Math.PI], [long * (0.3 + 0.15 * rand()), 0.35, rand() * 2 * Math.PI]], lean = (rand() - 0.5) * 0.3 * lim;
  for (let wide = 0.16 * long; ; wide -= 0.01 * long) {
    const n = Math.ceil(long / STEP), P = even(Array.from({ length: n + 1 }, (_, i) => { const s = long * i / n, ends = smooth(0, 30, s) * smooth(0, 30, long - s); return [lean * (2 * s / long - 1) + Math.max(0, wide) * ends * waves.reduce((sum, [l, w, at]) => sum + w * Math.sin(2 * Math.PI * s / l + at), 0), s - lim]; }));
    if (wide <= 0 || tightest(P) >= turn + 3) return P;
  }
}

/**
 * The centre lines of a trials course: `n` sections side by side, each in a strip of its own, SPACE from the next. They go up the hillside and down it by turns, the first whichever way the seed says,
 * and each ends level with where the next begins, at the top or at the foot. How far up and down that is, the seed says for each anew, and so how long a section is. Each sways from side to side as far
 * as its strip is wide, and as tightly as its turns may be: none is tighter than `turn`. It is straight where it begins and where it ends.
 */
function strips(half, rand, n, turn) {
  const lim = half - EDGE, wide = (2 * lim - (n - 1) * SPACE) / n, most = Math.min(lim, SECTION[1] / 2), play = most - SECTION[0] / 2, first = rand() < 0.5 ? 1 : -1;
  const ends = Array.from({ length: n + 1 }, (_, i) => (i % 2 ? first : -first) * (most - play * rand()));   // where one section ends and the next begins, by turns at the top and at the foot
  return Array.from({ length: n }, (_, i) => {
    const mid = -lim + wide / 2 + i * (wide + SPACE), from = ends[i], way = Math.sign(ends[i + 1] - from), long = Math.abs(ends[i + 1] - from), wave = 2 * Math.PI * Math.sqrt((turn + 1.5) * wide / 2);   // so long a wave fills the strip with turns that are just wide enough
    const waves = [[wave * (0.8 + 0.4 * rand()), 1, rand() * 2 * Math.PI], [wave * (0.45 + 0.2 * rand()), 0.3, rand() * 2 * Math.PI]], points = Math.ceil(long / STEP);
    for (let sway = wide / 2; ; sway -= wide / 40) {
      const P = even(Array.from({ length: points + 1 }, (_, k) => { const s = long * k / points, straight = smooth(4, 22, s) * smooth(4, 22, long - s); return [mid + Math.max(0, sway) * straight * waves.reduce((sum, [l, w, at]) => sum + w * Math.sin(2 * Math.PI * s / l + at), 0) / 1.3, from + way * s]; }));
      if (sway <= 0 || tightest(P) >= turn + 1.5) return P;
    }
  });
}

/**
 * The heights along one section of a trials course, P in the frame of its line: at both ends that of the hillside, which rises by `slope` for every metre of v, and in between steep pitches with gentler
 * stretches between them, as uneven as the steepest it may be and DRIFT leave room for. Where the truck starts and where it finishes it is nearly level. k: which section it is, so that no two have their pitches at the same places.
 */
function pitches(P, slope, steepest, noise, k) {
  const far = along(P), total = far[far.length - 1], ends = (s) => smooth(HEAD - 2, HEAD + 12, s) * smooth(HEAD - 2, HEAD + 12, total - s), from = P[0][1], to = P[P.length - 1][1];   // nearly level where the truck starts and where it finishes, so that it stands there
  // In a bend the inner wheels have a shorter way up than the middle of the road, so that is planned as much flatter there: 0.8 m is from the middle to a wheel.
  const cap = P.map((p, i) => { const a = P[Math.max(0, i - 2)], c = P[Math.min(P.length - 1, i + 2)], twice = Math.abs((p[0] - a[0]) * (c[1] - a[1]) - (p[1] - a[1]) * (c[0] - a[0])); return EASY * steepest * (1 - 0.8 * 2 * twice / (Math.hypot(p[0] - a[0], p[1] - a[1]) * Math.hypot(c[0] - p[0], c[1] - p[1]) * Math.hypot(c[0] - a[0], c[1] - a[1]) || 1)); });
  for (let uneven = 4; ; uneven -= 0.1) {
    const rate = far.map((s) => 0.15 + 0.85 * ends(s) * Math.exp(Math.max(0, uneven) * noise(s / 42, 3.7 + 11.3 * k))), sum = [0];
    for (let i = 1; i < far.length; i++) sum.push(sum[i - 1] + (rate[i] + rate[i - 1]) / 2 * (far[i] - far[i - 1]));
    const h = sum.map((q) => slope * (from + (to - from) * q / sum[sum.length - 1]));
    if (uneven <= 0 || h.every((y, i) => Math.abs(y - slope * P[i][1]) <= DRIFT && (!i || Math.abs(y - h[i - 1]) <= Math.min(cap[i], cap[i - 1]) * (far[i] - far[i - 1])))) return h;
  }
}

/** The path from the end of the line A to the beginning of the line B, which lie side by side: a quarter turn out of A, straight across, and a quarter turn into B. Points in the frame of the lines. */
function link(A, B) {
  const [au, av] = A[A.length - 1], [bu] = B[0], on = Math.sign(av - A[A.length - 2][1]), to = Math.sign(bu - au), r = Math.min(ROUND, Math.abs(bu - au) / 2), n = Math.ceil(Math.PI * r / 2 / STEP), out = [];
  for (let k = 0; k <= n; k++) { const a = Math.PI / 2 * k / n; out.push([au + to * r * (1 - Math.cos(a)), av + on * r * Math.sin(a)]); }
  for (let k = n; k >= 0; k--) { const a = Math.PI / 2 * k / n; out.push([bu - to * r * (1 - Math.cos(a)), av + on * r * Math.sin(a)]); }
  return even(out);
}

/** The radius of the tightest turn of a line of points, metres: that of the circle through every three spots 5 m apart. */
function tightest(P) {
  const far = along(P); let least = Infinity;
  for (let i = 0, j = 0, k = 0; ; i++) {
    while (far[j] < far[i] + 5) j++;
    while (far[k] < far[j] + 5) k++;
    if (k >= P.length || j >= P.length) return least;
    const [ax, az] = P[i], bx = P[j][0] - ax, bz = P[j][1] - az, cx = P[k][0] - ax, cz = P[k][1] - az;
    least = Math.min(least, Math.hypot(bx, bz) * Math.hypot(cx, cz) * Math.hypot(cx - bx, cz - bz) / (2 * Math.abs(bx * cz - bz * cx)));
  }
}

/**
 * Forks: every 350 to 500 m a second way leaves the line P, whose heights are h, and joins it again further on. Each is { from, to, line }: the places in P it shares its first and its last point with,
 * and its points, [u, v, the place in P beside it]. How long it is and how far aside it goes is drawn anew every 4 m, until it fits on one side of the trail or the other. Where none does in
 * 150 m, a short one that keeps close to the trail is tried there. turn: the tightest turn they may have, metres.
 */
function forks(P, h, lim, turn, rand) {
  const far = along(P), total = far[far.length - 1], short = 2 * ramp(FORK.near) + 2, out = [];
  const fits = (line, from, to) => line && line.every(([u, v]) => Math.abs(u) < lim && Math.abs(v) < lim) && tightest(line) >= turn + 1 && clear(line, h, P, h, from, to) && out.every((f) => clear(line, h, f.line, f.line.map((p) => h[Math.round(p[2])])));
  const lay = (s, long, aside) => { const from = far.findIndex((f) => f >= s), to = far.findIndex((f) => f >= s + long), line = to < 0 || to > P.length - 15 ? null : swing(P, far, from, to, aside); return fits(line, from, to) ? { from, to, line } : null; };
  for (let next = 40 + rand() * 120; next < total - 90;) {
    const end = Math.min(next + 150, total - 90); let made = null;
    for (let s = next; s < end && !made; s += 4) { const long = 80 + rand() * Math.min(170, 0.25 * total), aside = (25 + rand() * 35) * (rand() < 0.5 ? 1 : -1); made = lay(s, long, aside) || lay(s, long, -aside); }
    for (let s = next; s < end && !made; s += 4) made = lay(s, short, FORK.near) || lay(s, short, -FORK.near);
    if (made) { out.push(made); next = far[made.from] + 350 + rand() * 150; } else next = end;
  }
  return out;
}

/** Over how many metres a fork goes `aside` metres to one side: with `smooth` the turn is tightest at both ends, where its radius is this squared / (6 aside). */
const ramp = (aside) => Math.sqrt(6 * FORK.turn * Math.abs(aside));

/** Such a way from P[from] to P[to], `aside` metres to one side in between; null where the trail does not run straight enough there, or the way is too short to go that far aside without a sharp turn. */
function swing(P, far, from, to, aside) {
  const [a, b] = [P[from], P[to]], du = b[0] - a[0], dv = b[1] - a[1], chord = Math.hypot(du, dv), long = far[to] - far[from], away = ramp(aside);
  if (chord < 0.96 * long || 2 * away > long) return null;
  const line = [];
  for (let i = from; i <= to; i++) { const s = far[i] - far[from], off = aside * smooth(0, away, s) * smooth(0, away, long - s); line.push([P[i][0] - dv / chord * off, P[i][1] + du / chord * off, i]); }
  return even(line);
}

/**
 * Does a way beside P (heights h, `line` as swing gives it) keep its distance from Q (heights k)? From the part of Q between two places, and 30 m before and after it, it need not.
 * The more one is above the other, the further they have to be apart, or the ground between them would be a wall.
 */
function clear(line, h, Q, k, from = Infinity, to = 0) {
  for (let n = 0; n < line.length; n += 3) {
    const [u, v, i] = line[n], y = h[Math.round(i)];
    for (let j = 0; j < Q.length; j += 2) {
      if (j > from - 15 && j < to + 15) continue;
      const du = Q[j][0] - u, dv = Q[j][1] - v, d = Math.max(APART, 2.5 * Math.abs(k[j] - y));
      if (du * du + dv * dv <= d * d) return false;
    }
  }
  return true;
}

// --- the profile --------------------------------------------------------------------------------------

/** The height of the trail at each of its points, from 0 at its lowest end (for one that goes up and down: about 0 on the whole), metres. short: how long its pitches are, 1 for those of a trail. level: whether its climb is spread evenly. */
function climbs(far, way, steepest, [slope, high], up, noise, short = 1, level = false) {
  const total = far[far.length - 1], ends = (s) => smooth(0, 30 * short, s) * smooth(0, 30 * short, total - s);
  if (way !== 0) {   // level where it starts and ends, and in between as uneven as the climb leaves room for: on a long trail steep pitches with gentle stretches between them, and on one with short pitches more so, or its climb would be spread too thin to be steep anywhere
    for (let uneven = level ? 0 : short < 1 ? 4 : 2; ; uneven -= 0.1) {   // `level`: as even as can be, steep all the way
      const rate = far.map((s) => (0.15 + 0.85 * ends(s)) * Math.exp(uneven * noise(s / (140 * short), 3.7))), sum = [0];
      for (let i = 1; i < far.length; i++) sum.push(sum[i - 1] + (rate[i] + rate[i - 1]) / 2 * (far[i] - far[i - 1]));
      const all = sum[sum.length - 1], most = EASY * steepest * all / Math.max(...rate), climb = Math.min(CLIMB, slope * up, most);
      if (most >= climb + 1e-9 || uneven < 0.4) return sum.map((s) => (way > 0 ? s : all - s) * climb / all);
    }
  }
  const h = far.map((s) => (noise(s / (170 * short), 3.7) + 0.45 * noise(s / (80 * short), 9.1)) * ends(s)), mean = h.reduce((a, b) => a + b, 0) / h.length;
  let steep = 0, off = 0; h.forEach((v, i) => { off = Math.max(off, Math.abs(v - mean)); if (i) steep = Math.max(steep, Math.abs(v - h[i - 1]) / (far[i] - far[i - 1])); });
  const k = Math.min(EASY * steepest / steep, high / off);
  return h.map((v) => (v - mean) * k);
}

/**
 * The heights along a fork: those of the trail beside it, and in between over or under them as the country lies there, as far as its ground lets it. Where the two run close together they are
 * level with each other, or the ground under the wheels would lean from the one to the other. line: its points; beside: for each the trail's spot beside it, [x, z, height].
 */
function detour(line, beside, steepest, country) {
  const far = along(line), total = far[far.length - 1];
  const extra = line.map(([x, z], i) => (country(x, z) - country(beside[i][0], beside[i][1])) * smooth(12, 50, far[i]) * smooth(12, 50, total - far[i]));
  for (let share = 1; ; share -= 0.1) {
    const h = extra.map((e, i) => beside[i][2] + Math.max(0, share) * e);
    if (share <= 0 || h.every((y, i) => i === 0 || Math.abs(y - h[i - 1]) <= EASY * steepest * (far[i] - far[i - 1]))) return h;
  }
}

// --- the country --------------------------------------------------------------------------------------

/**
 * The country bent to the trail, as a grid of heights with a point every 4 m over the pad. marks: spots on the trail, [x, z, how far the trail is above or below the country there].
 * Along the trail the country gives way by that much. Between two legs it goes over from the one to the other, and 90 m from the trail it is as it was. ridge: what else stands on it at (x, z), metres,
 * but not by the trail, where it would be a wall next to the ruts: it begins 10 m away and is as high as it gets from 40 m on.
 */
function bend(size, marks, country, ridge) {
  const n = size / 4 + 1, E = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i * 4 - size / 2, z = j * 4 - size / 2; let near = Infinity, sum = 0, all = 0;
    for (const m of marks) { const dx = m[0] - x, dz = m[1] - z, d = dx * dx + dz * dz, w = 1 / ((d + 6) * Math.sqrt(d + 6)); if (d < near) near = d; sum += w * m[2]; all += w; }
    E[j * n + i] = country(x, z) + (near < 8100 ? sum / all * (1 - smooth(25, 90, Math.sqrt(near))) : 0);
    if (ridge) E[j * n + i] += ridge(x, z) * smooth(10, 40, Math.sqrt(near));
  }
  return E;
}

/** One row of that grid, or one between two rows, at every point of the ground's grid: out[ix] for z = iz * CELL from the pad's edge. Smooth both ways (a Catmull-Rom spline), so that no fold shows. */
function bentRow(E, n, iz, out, line) {
  const s = 4 / CELL, at = (k, w) => { const t = k / s; const i = Math.min(n - 2, t | 0), q = t - i; w[0] = q * (q * (2 - q) - 1) / 2; w[1] = (q * q * (3 * q - 5) + 2) / 2; w[2] = q * (q * (4 - 3 * q) + 1) / 2; w[3] = q * q * (q - 1) / 2; return i; };
  const w = [0, 0, 0, 0], j = at(iz, w), r = [-1, 0, 1, 2].map((d) => clamp(j + d, 0, n - 1) * n);
  for (let i = 0; i < n; i++) line[i] = w[0] * E[r[0] + i] + w[1] * E[r[1] + i] + w[2] * E[r[2] + i] + w[3] * E[r[3] + i];
  for (let ix = 0; ix < out.length; ix++) { const i = at(ix, w); out[ix] = w[0] * line[Math.max(0, i - 1)] + w[1] * line[i] + w[2] * line[i + 1] + w[3] * line[Math.min(n - 1, i + 2)]; }
}

/**
 * Pits of deep mud beside the roads, `most` at most, and spread over the whole way: one in each stretch of 70 m or more that has a level spot for it. Each lies in a hollow. Where the ground
 * has none the spot is dug down to the lowest of what is round it, so that no mud stands above the country beside it. Nothing of a pit touches a road, and none is near `free`, the spots
 * [x, z] where the truck starts and finishes.
 */
function pits(t, most, free, rand) {
  const way = t.roads.flat(), n = Math.min(most, Math.round(way.length * STEP / 70)), o = new Float64Array(3), y = (x, z) => { t.bare(x, z, o); return o[0]; }, far = (x, z) => (p) => Math.hypot((p.x ?? p[0]) - x, (p.z ?? p[1]) - z);
  for (let k = 0; k < n; k++) {
    let best = null, least = 0.8;   // from the lowest to the highest of the ground round it, metres: more would leave a bank as steep as a wall
    for (let j = 0; j < 30; j++) {
      const i = Math.floor((k + rand()) / n * (way.length - 1)), r = 2 + 1.4 * rand(), rim = 1.6 * r, off = (rim + LIMIT.pit + 0.5 + 3 * rand()) * (rand() < 0.5 ? 1 : -1);
      const [ax, az] = way[i], dx = way[i + 1][0] - ax, dz = way[i + 1][1] - az, l = Math.hypot(dx, dz) || 1, [x, z] = [ax + dz / l * off, az - dx / l * off].map((c) => Math.round(c * 100) / 100), d = far(x, z);
      if (way.some((p) => d(p) < rim + LIMIT.pit + 0.4) || free.some((p) => d(p) < rim + 12) || t.mudPits.some((p) => d(p) < 1.6 * p.rx + rim + 2)) continue;
      let low = y(x, z), high = low; for (let a = 0; a < 24; a++) { const h = y(x + rim * Math.cos(a * Math.PI / 12), z + rim * Math.sin(a * Math.PI / 12)); low = Math.min(low, h); high = Math.max(high, h); }
      if (high - low < least) { least = high - low; best = [x, z, r, low]; }
    }
    if (best) { const [x, z, r, low] = best; flatten(t, x, z, 1.6 * r, 0.8, low, 1); digMudPit(t, x, z, r, 0.45 + 0.25 * rand()); }
  }
}

/** The trees: thick here and thin there, off the road and out of the mud pits, thinner along the road, none on steep ground. Where more than TREES would grow the woods are thinner all over: the ones stay that would grow in thinner woods too. Returns for each tree how thick the woods have to be for it to grow, 0 .. 1. */
function wood(t, biome, rand, noise) {
  const { kinds, thin, thick } = biome.trees, step = 7, o = new Float64Array(3), reach = 10, near = new Map(), found = [];   // near: the roads' points by squares of 10 m
  for (const P of t.roads) for (const p of P) { const k = `${Math.floor(p[0] / reach)},${Math.floor(p[1] / reach)}`; if (near.has(k)) near.get(k).push(p); else near.set(k, [p]); }
  const off = (x, z) => { let d = reach; const a = Math.floor(x / reach), b = Math.floor(z / reach); for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) for (const p of near.get(`${i},${j}`) || []) d = Math.min(d, Math.hypot(p[0] - x, p[1] - z)); return d; };
  for (let z = 4 - t.half; z < t.half; z += step) for (let x = 4 - t.half; x < t.half; x += step) {
    const px = Math.fround(x + (rand() - 0.5) * step * 0.95), pz = Math.fround(z + (rand() - 0.5) * step * 0.95), pick = rand(), which = rand(), fat = rand(), tall = rand(), turn = rand();
    if (Math.max(Math.abs(px), Math.abs(pz)) > t.half - 4) continue;
    const d = off(px, pz), share = thin + (thick - thin) * smooth(-0.5, 0.35, noise(px * 0.011 + 300, pz * 0.011 - 200));
    if (pick > share * smooth(3, 9, d) || d < 3.6 || t.mudPits.some((p) => Math.hypot(p.x - px, p.z - pz) < 1.5 * p.rx + 0.5)) continue;
    t.bare(px, pz, o);
    if (o[1] * o[1] + o[2] * o[2] > 0.3 || (t.surf[Math.round((pz + t.half) * t.inv) * t.nv + Math.round((px + t.half) * t.inv)] & 7) === SURF.ROCK && biome.floor[0] !== SURF.ROCK) continue;
    let k = 0; for (let s = kinds[0][1]; k < kinds.length - 1 && which > s; s += kinds[k][1]) k++;
    const p = PROPS[kinds[k][0]];
    found.push([pick / share, { x: px, z: pz, y: 0, r: Math.fround(p.r[0] + fat * p.r[1]), h: Math.fround(p.h[0] + tall * p.h[1]), kind: kinds[k][0], rot: Math.fround(turn * 40) }]);
  }
  const last = found.length > TREES ? found.map((f) => f[0]).sort((a, b) => a - b)[TREES] : Infinity;
  const stay = found.filter((f) => f[0] < last); t.trees = stay.map((f) => f[1]); t.treesEdited = true; t.indexTrees();
  return stay.map((f) => f[0]);
}

// --- what lies on the trail ---------------------------------------------------------------------------

/** How far (x, z) is from the line of points P, metres. */
function off(P, x, z) {
  let d = Infinity;
  for (let i = 1; i < P.length; i++) { const [ax, az] = P[i - 1], dx = P[i][0] - ax, dz = P[i][1] - az, q = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1); d = Math.min(d, Math.hypot(ax + q * dx - x, az + q * dz - z)); }
  return d;
}
/** The spots [x, z] that stay clear on a trail with obstacles: where the truck starts and finishes, where the roads end, which is also where forks leave the trail and join it, and where a figure of eight crosses itself. */
const kept = (t) => [...t.zones.flatMap((z) => [[z.x, z.z], z.goal]), ...t.roads.flatMap((P) => [P[0], P[P.length - 1]]), ...(kindOf(t.lab.trail)?.cross ? [crossingOf(t.roads[0])].filter(Boolean).map((c) => c.slice(0, 2)) : [])];
/** What lies on the trail of a map and on its forks: the entries of terrain.trees that reach nearer to the middle of a road than LIMIT.tree. */
export const onTrail = (t) => t.trees.filter((q) => PROPS[q.kind].lies && t.roads.some((P) => off(P, q.x, q.z) - q.r < LIMIT.tree));
/** How far a lying thing keeps from (x, z), metres; below 0 it lies on it. A log is as long as it is, everything else round. */
function gap(o, x, z) {
  if (!PROPS[o.kind].long) return Math.hypot(o.x - x, o.z - z) - o.r;
  const sn = Math.sin(o.rot), cs = Math.cos(o.rot), s = clamp((x - o.x) * sn + (z - o.z) * cs, -o.r, o.r);
  return Math.hypot(o.x + sn * s - x, o.z + cs * s - z) - o.h / 2;
}

/**
 * The sorts of spots there are. Each puts its things down with put(kind, s, o, turn, r, h): s metres along the trail from the spot and o across it, turned by `turn` from the way the trail runs.
 * high(what): how high such a thing is here, from the level's own range. side: 1 or -1, whichever side the spot is on. On the open ones there is a way round or between the wheels; a log, two of them and strewn rocks go right across.
 */
const SPOTS = {
  log: ({ put, high, rand }) => put(PROP.TIMBER, 0, (rand() - 0.5) * 1.6, Math.PI / 2 + (rand() - 0.5) * 0.7, 3 + rand() * 1.2, high('log')),
  twin: ({ put, high, rand }) => { const turn = Math.PI / 2 + (rand() - 0.5) * 0.4, far = 4.5 + rand() * 2; for (const s of [-far / 2, far / 2]) put(PROP.TIMBER, s, (rand() - 0.5) * 1.2, turn, 3 + rand(), 0.75 * high('log')); },   // never a wheelbase apart: with an axle on each of two high logs the truck goes over, also at a crawl
  half: ({ put, high, rand, side }) => { const r = 1.5 + rand() * 0.5; put(PROP.TIMBER, 0, side * (r - 0.2 + rand() * 0.4), Math.PI / 2 + (rand() - 0.5) * 0.5, r, high('log')); },
  stump: ({ put, high, rand, side }) => { const o = side * (2.5 + rand() * 0.5); put(PROP.STUB, 0, o, rand() * 40, 0.4 + rand() * 0.2, high('stump')); put(PROP.ROOTS, 0, o, rand() * 40, 2.3 + rand() * 0.2, high('roots')); },
  rocks: ({ put, high, rand, side }) => { for (let k = 0, n = 1 + Math.floor(rand() * 3); k < n; k++) { const h = high('rock'); put(PROP.STONE, k * 3 - 3, side * (0.7 + rand() * 0.9) * (k % 2 ? -1 : 1), rand() * 40, h * (1 + 0.4 * rand()), h); } },
  gate: ({ put, high, rand, side }) => { const mid = side * (0.3 + rand() * 0.5); for (const e of [-1, 1]) { const h = high('rock'), r = h * (1.1 + 0.4 * rand()); put(PROP.STONE, (rand() - 0.5) * 1.2, mid + e * (1.25 + r), rand() * 40, r, h); } },
  slab: ({ put, high, rand, side }) => put(PROP.FLAGSTONE, 0, side * (0.6 + rand() * 0.7), rand() * 40, 0.6 + rand() * 0.4, high('rock')),
  strewn: ({ put, high, rand }) => { for (let k = 0, n = 10 + Math.floor(rand() * 13); k < n; k++) { const h = high('strewn', rand() * rand()); put(PROP.STONE, (rand() - 0.5) * 12, (rand() - 0.5) * 5, rand() * 40, Math.max(0.1, h * (1 + 0.6 * rand())), h); } },
};

/**
 * What lies on a rock crawl. Along either edge of the road P, and across its end behind the start, boulders so near to each other that no truck gets out between them, some further forward and some further back; behind them a bank of rocks of every size,
 * more small ones than large ones and some of them broad and flat, that is wide in one place and narrow in the next; and rubble at their foot. And in the road slabs of all sizes. free: where nothing may lie in it.
 * all: how long the roads of the map are together, metres. open: nothing stands behind its start, for a path leads in there.
 * Returns how many slabs there are, and all of it.
 */
function gully(P, { apart, rock, broad, boulder }, rand, free, all, open) {
  const far = along(P), total = far[far.length - 1], things = [], of = ([least, more], part = rand()) => least + part * more; let slabs = 0;
  const at = (s, o) => { let i = far.findIndex((f) => f >= s); i = i < 0 ? P.length - 1 : Math.max(1, i); const [ax, az] = P[i - 1], l = far[i] - far[i - 1], ux = (P[i][0] - ax) / l, uz = (P[i][1] - az) / l, d = s - far[i - 1]; return [ax + ux * d + uz * o, az + uz * d - ux * o]; };
  const stone = ([x, z], r, h) => things.push(lying(PROP.STONE, x, z, rand() * 40, r, h)), wall = () => { const h = of(boulder); return [h * (1 + 0.45 * rand() ** 2), h]; };
  for (const e of [-1, 1]) {   // whatever would reach into the road where it bends is left out: the walk would find it, and the map would be grown again with another line
    for (let s = 0, [r, h] = wall(); s < total;) { const q = at(s, e * (BESIDE + 0.05 + 0.9 * rand() ** 1.6 + r)); if (off(P, ...q) - r > BESIDE + 0.01) stone(q, r, h); const next = wall(); s += 0.68 * (r + next[0]); [r, h] = next; }
    const [a, b] = [rand() * 6.3, rand() * 6.3], deep = (s) => 3.6 + 2.2 * Math.sin(s / 6 + a) * Math.sin(s / 15 + b) + 0.6 * rand();   // how wide the bank is there, metres
    for (let s = 0; s < total; s += BANK * Math.max(1, all / 250) * (0.4 + 1.2 * rand())) {
      const flat = rand() < 0.2, r = flat ? 0.8 + 1.1 * rand() : 0.25 + 1.25 * rand() ** 1.7, h = r * (flat ? 0.4 : 0.55 + 0.4 * rand()), q = at(s, e * (BESIDE + 1.2 + deep(s) * rand() + 0.4 * r));
      if (off(P, ...q) - r > BESIDE + 0.5 && !things.some((o) => Math.hypot(o.x - q[0], o.z - q[1]) < 0.55 * Math.max(o.r, r))) things.push(lying(flat ? PROP.FLAGSTONE : PROP.STONE, ...q, rand() * 40, r, h));   // not one inside the other, and none in the road, also not in the next bend
    }
    for (let s = 0; s < total; s += 1 + 3 * rand()) { const r = 0.12 + 0.2 * rand(), q = at(s, e * (BESIDE - 0.25 + 0.5 * rand() + r)); if (!free.some(([x, z]) => Math.hypot(x - q[0], z - q[1]) < CLEAR + r)) stone(q, r, Math.min(r * 0.8, rock[0] + rock[1])); }
  }
  if (!open) for (const o of [-1.9, 0, 1.9]) { const [r, h] = wall(); stone(at(-BESIDE - 0.1 - 0.5 * rand() - r, o), r, h); }
  for (let k = 0; k < (open ? 0 : 9); k++) { const r = 0.25 + 0.7 * rand() ** 2; stone(at(-BESIDE - 2.4 - 1.6 * rand() - r, (rand() - 0.5) * 7), r, r * (0.6 + 0.35 * rand())); }
  for (let s = CLEAR; s < total - CLEAR; s += of(apart)) {
    const h = of(rock), r = Math.max(of(broad, rand() ** 1.5), h / PROPS[PROP.FLAGSTONE].ratio), [x, z] = at(s, (rand() - 0.5) * 2 * 1.4);   // more small ones than large ones
    if (free.some(([a, b]) => Math.hypot(a - x, b - z) < CLEAR + r)) continue;
    things.push(lying(PROP.FLAGSTONE, x, z, rand() * 40, r, h)); slabs++;
  }
  return [slabs, things];
}

/**
 * Lay things on the trail and its forks, and larger ones off it for the look of the place. No two spots in a row are of one sort. Trees that one of them would lie in are taken out, and where trees and things
 * together would be more than TREES, those that go first in thinner woods; ranks: what wood gave. Neither the ground nor the line is touched. paths: the ways from one section of a course to the next, which nothing may lie in.
 * Returns how many spots there are on the trail and its forks.
 */
function strew(t, kind, biome, { soft = { apart: 1, high: 1 } }, level, ranks, rand, paths = []) {
  const things = [], free = kept(t), { lies } = biome, sorts = Object.keys(lies), all = t.roads.reduce((sum, P) => sum + along(P)[P.length - 1], 0); let spots = 0, last = '';
  t.roads.forEach((P, own) => {
    if (kind.gully) { const [n, laid] = gully(P, level, rand, free, all, !!kind.sections && own > 0); spots += n; things.push(...laid); return; }
    const others = t.roads.filter((_, i) => i !== own); let next = 15 + rand() * level.apart[0] / 2, gone = 0;
    for (let i = 1; i < P.length; i++) {
      const [x, z] = P[i], dx = x - P[i - 1][0], dz = z - P[i - 1][1], l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
      gone += l;
      if (gone < next || free.some(([a, b]) => Math.hypot(a - x, b - z) < CLEAR + 7) || others.some((Q) => off(Q, x, z) < 10)) continue;   // 7: how far the things of one spot reach along the trail
      next = gone + (level.apart[0] + rand() * level.apart[1]) * soft.apart;
      const open = sorts.filter((k) => k !== last); let pick = rand() * open.reduce((s, k) => s + lies[k], 0), n = 0; while (n < open.length - 1 && pick >= lies[open[n]]) pick -= lies[open[n++]];
      const way = Math.atan2(ux, uz), high = (what, part = rand()) => (level[what][0] + part * level[what][1]) * soft.high;
      SPOTS[last = open[n]]({ rand, high, side: rand() < 0.5 ? 1 : -1, put: (kind, s, o, turn, r, h) => things.push(lying(kind, x + ux * s + uz * o, z + uz * s - ux * o, way + turn, r, h)) });
      spots++;
    }
  });
  // Off the trail: where a tree could stand, and not in one.
  const lim = t.half - 6, o = new Float64Array(3), more = (t.size / 256) ** 2, meet = kind.cross ? free[free.length - 1] : null;   // the crossing of a figure of eight (kept): nothing lies in sight of it
  biome.aside.forEach((many, k) => {
    for (let n = Math.round(many * more), tries = 12 * n; n > 0 && tries > 0; tries--) {
      const x = (rand() - 0.5) * 2 * lim, z = (rand() - 0.5) * 2 * lim, turn = rand() * 40, big = rand(), tall = rand(), thing = k ? lying(big < 0.3 ? PROP.FLAGSTONE : PROP.STONE, x, z, turn, 0.6 + big * 0.8, 0.3 + tall * 0.6) : lying(PROP.TIMBER, x, z, turn, 1.6 + big * 2.4, 0.2 + tall * 0.35);
      t.bare(x, z, o);
      if (o[1] * o[1] + o[2] * o[2] > 0.2 || meet && Math.hypot(meet[0] - x, meet[1] - z) < SIGHT || paths.some((L) => off(L, x, z) < 4 + thing.r) || t.roads.some((P) => off(P, x, z) < LIMIT.tree + 1.5 + thing.r) || t.mudPits.some((p) => gap(thing, p.x, p.z) < 1.5 * p.rx) || t.trees.some((q) => gap(thing, q.x, q.z) < 0.6) || things.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + thing.r)) continue;
      things.push(thing); n--;
    }
  });
  let trees = t.trees.map((q, i) => [ranks[i], q]).filter(([, q]) => !things.some((s) => gap(s, q.x, q.z) < q.r + 0.3));
  const over = trees.length + things.length - TREES; if (over > 0) { const cut = trees.map((q) => q[0]).sort((a, b) => b - a)[over - 1]; trees = trees.filter((q) => q[0] < cut); }
  t.trees = trees.map((q) => q[1]).concat(things); t.indexTrees();
  return spots;
}

// --- the walk -----------------------------------------------------------------------------------------

/**
 * Walk the trail and its forks and see that they can be driven: on the ground as it is, a quarter of a metre at a time.
 * `terrain` is a trail map's: its roads are the trail, first, and the forks. Returns what was found at the worst spot,
 *   grade   the steepest the way is, along its middle or where the wheels run, rise over run over 2 m   limit: that of its ground, for its kind
 *   side    how much the way leans to one side, rise over run         LIMIT.side
 *   turn    the radius of its tightest turn, metres                    that of its kind
 *   tree    how near to the centre line something solid stands, metres; on a trail without obstacles also a rock, a log or the like that lies there  LIMIT.tree
 *   high    how high the highest thing is that lies that near on a trail with obstacles, metres    what its level has, see the levels of its kind
 *   clear   how near such a thing comes to where the trail has to be clear (kept), metres          CLEAR
 *   edge    how near the road's own edge is to that of the pad, metres  LIMIT.edge
 *   pit     how near to the centre line a mud pit comes, metres         LIMIT.pit
 *   pits    how many of those there are                                 as many as the trail's ground may have
 * Deep ruts are looked past: where a fork's run out of the trail's they make a step in the middle of the road, which no wheel gets to. Light ruts are not, as they never were: which line of a hardpack
 * trail passes hangs on it. The holes under the mud are looked past as well, and those are where the wheels run: the bottom of a muddy trail is steeper by patches than `grade` says, by up to a quarter
 * of it. So a muddy trail that passes is not sure to be one that can be driven. That it is, the drives in test/trail.test.mjs show. And `faults`, a sentence for each of these that is over its limit: none when all is well.
 */
export function walkTrail(terrain) {
  const { kind, biome, ground, level } = rowsOf(terrain.lab.trail), { wear, pits: most = 0 } = ground, steepest = steepestOf(kind, ground, biome), pits = terrain.mudPits, laid = onTrail(terrain);
  const road = wear > 0.5 ? Object.assign(Object.create(terrain), { heights: terrain.heights.map((h, k) => h + dugDepth(terrain, k)) }) : terrain, o = new Float64Array(3), y = (x, z) => { road.bare(x, z, o); return o[0]; };
  const out = { grade: 0, side: 0, turn: Infinity, tree: Infinity, edge: Infinity, pit: Infinity, pits: pits.length, high: 0, clear: Infinity, faults: [] }, tall = { [PROP.LOG]: 'log', [PROP.TIMBER]: 'log', [PROP.ROCK]: 'rock', [PROP.SLAB]: 'rock', [PROP.STONE]: 'rock', [PROP.FLAGSTONE]: 'rock', [PROP.STUMP]: 'stump', [PROP.STUB]: 'stump', [PROP.ROOTS]: 'roots' }, large = [];
  const free = kept(terrain);
  for (const q of laid) {
    if (!level.apart) { out.tree = Math.min(out.tree, ...terrain.roads.map((P) => off(P, q.x, q.z) - q.r)); continue; }
    if (level.boulder && q.h <= level.boulder[0] + level.boulder[1] + 1e-6 && Math.min(...terrain.roads.map((P) => off(P, q.x, q.z))) - q.r >= BESIDE) continue;   // one of the rocks along its edge
    const most = level[tall[q.kind]]; out.high = Math.max(out.high, q.h); if (!most || q.h > Math.max(most[0] + most[1], level.strewn && (q.kind === PROP.STONE || q.kind === PROP.ROCK) ? level.strewn[0] + level.strewn[1] : 0) + 1e-6) large.push(q);
    for (const [x, z] of free) out.clear = Math.min(out.clear, gap(q, x, z));
  }
  for (const P of terrain.roads) {
    out.turn = Math.min(out.turn, tightest(closed(P) ? lapped(P) : P));
    for (let i = 0; i < P.length - 1; i++) {
      const [ax, az] = P[i], l = Math.hypot(P[i + 1][0] - ax, P[i + 1][1] - az) || 1, ux = (P[i + 1][0] - ax) / l, uz = (P[i + 1][1] - az) / l, rise = (x, z) => Math.abs(y(x + ux, z + uz) - y(x - ux, z - uz)) / 2;
      for (let s = 0; s < l; s += 0.25) {
        const x = ax + ux * s, z = az + uz * s;
        out.grade = Math.max(out.grade, rise(x, z), rise(x + uz * 0.8, z - ux * 0.8), rise(x - uz * 0.8, z + ux * 0.8));
        out.side = Math.max(out.side, Math.abs(y(x + uz * 2, z - ux * 2) - y(x - uz * 2, z + ux * 2)) / 4);   // 2 m out is beside the ruts
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) for (const q of terrain.propsNear(clamp(x + a * 3, -terrain.half, terrain.half - 0.01), clamp(z + b * 3, -terrain.half, terrain.half - 0.01))) out.tree = Math.min(out.tree, Math.hypot(q.x - x, q.z - z) - q.r);
        out.edge = Math.min(out.edge, terrain.half - 2.6 - Math.max(Math.abs(x), Math.abs(z)));
        for (const p of pits) out.pit = Math.min(out.pit, Math.hypot(p.x - x, p.z - z) - 1.18 * p.rx);   // as far as digMudPit lays mud
      }
    }
  }
  const percent = (v) => `${(v * 100).toFixed(1)} %`;
  if (out.grade > steepest) out.faults.push(`it climbs ${percent(out.grade)} where ${percent(steepest)} is the most`);
  if (out.side > LIMIT.side) out.faults.push(`it leans ${percent(out.side)} to one side where ${percent(LIMIT.side)} is the most`);
  if (out.turn < kind.turn) out.faults.push(`it turns with a radius of ${out.turn.toFixed(1)} m where ${kind.turn} m is the least`);
  if (out.tree < LIMIT.tree) out.faults.push(`a tree stands, or something lies, ${out.tree.toFixed(1)} m from its middle where ${LIMIT.tree} m is the least`);
  if (large.length) out.faults.push(`a ${PROPS[large[0].kind].name.toLowerCase()} lies on it that comes ${(large[0].h * 100).toFixed(0)} cm out of the ground, more than one may with ${level.name.toLowerCase()} obstacles`);
  if (out.clear < CLEAR) out.faults.push(`something lies ${Math.max(0, out.clear).toFixed(1)} m from where the truck starts or finishes or a fork begins, where ${CLEAR} m is the least`);
  if (out.edge < LIMIT.edge) out.faults.push(`it comes within ${out.edge.toFixed(1)} m of the pad's edge where ${LIMIT.edge} m is the least`);
  if (out.pit < LIMIT.pit) out.faults.push(`a mud pit comes within ${out.pit.toFixed(1)} m of its middle where ${LIMIT.pit} m is the least`);
  if (out.pits > most) out.faults.push(`it has ${out.pits} mud pits beside it where ${most} is the most`);
  return out;
}

/** A length in kilometres as a player reads it: to 100 m, and a short one to 10 m. length: metres. */
export const inKm = (length) => `${(length / 1000).toFixed(length < 500 ? 2 : 1)} km`;

// --- the map ------------------------------------------------------------------------------------------

/**
 * Grow a trail map. opts: { name, id (made from the name when left out), kind (an id from KINDS, a trail when left out), size (one of its pads), seed (a whole number, 0 to 4294967295), biome, ground, profile, obstacles (ids from
 * what the kind goes with, the first when left out; without the last nothing lies on the trail), laps (for a kind that is raced over laps: one of those it offers, the first when left out) }. The two numbers may be text, as a form has them.
 * progress(0 .. 1) is told how far it is. Returns
 *   terrain, base   as buildLab gives them: the ground, and the bare pad it is measured against. labDef(terrain, base) is the map's file
 *   length, climb   of the trail, metres; the climb is the way up in all, on a trail that goes down the way down. Of a course of sections: how long they are together, and how far its highest spot is above its lowest
 *   forks           how many ways leave it and join it again
 *   laps            how many laps its race has, 0 for a track that is not closed. `length` is one of them
 *   obstacles       at how many spots something lies on the trail or on a fork
 *   heights         the trail's profile: [metres along it, height] at each of its points. Of a course: its sections one after the other
 *   sections        of a course, for each of them: { length, climb (below 0 for one that goes down), steep: the steepest it was planned, rise over run, heights }. Its road, its start and its lane have the same place in the map's lists
 *   paths           of a course: the ways from the end of each section to the beginning of the next, as points [x, z]. They are not roads: the ground is level and clear there, and shows a track without ruts
 *   walk            what walkTrail found
 *   tries           how many lines were laid until one passed that walk
 * Throws an Error that says what to do when the recipe cannot be read, or when no trail came of it.
 */
export async function generateTrail(opts, progress) {
  const number = (v) => (typeof v === 'string' && v.trim() ? Number(v) : v), rows = rowsOf(opts), { kind, biome, ground, profile, level } = rows, what = kind.name.toLowerCase(), pads = padsOf(kind), size = number(opts.size ?? pads[0]), seed = number(opts.seed);
  if (!pads.includes(size)) throw new Error(`A ${what} cannot be laid on a pad of ${size} m. Choose ${pads.slice(0, -1).join(', ')} or ${pads[pads.length - 1]} m.`);
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error(`The seed of a ${what} is a whole number from 0 to 4294967295. Type one of those.`);
  const recipe = { v: 1, ...(kind !== KINDS[0] && { kind: kind.id }), seed, biome: biome.id, ground: ground.id, profile: profile.id, ...(level.apart && { obstacles: level.id }) }; let made;
  for (let k = 0; k < TRIES; k++) {
    made = await grow(size, recipe, rows, (seed + 7919 * k) >>> 0, (f) => progress && progress(f));
    if (made && !made.walk.faults.length) { made.tries = k + 1; break; }
    made = null;
  }
  if (!made) throw new Error(`No ${what} came of the seed ${seed}. Try another seed.`);
  const { terrain, length, climb } = made, name = opts.name || kind.name;
  const rises = { 1: `climbing ${climb.toFixed(0)} m`, '-1': `dropping ${climb.toFixed(0)} m`, 0: `up and down with ${climb.toFixed(0)} m of climbs` }[profile.way], n = made.forks;
  const parts = made.sections?.map((q) => q.length), said = parts ? `${parts.length} sections of ${Math.min(...parts).toFixed(0)} to ${Math.max(...parts).toFixed(0)} m, side by side on a hillside in ${biome.name.toLowerCase()}, on ${ground.name.toLowerCase()}, up and down by turns.${level.apart ? ` ${level.say}` : ''}` : null;
  Object.assign(terrain.lab, { id: opts.id || slug(name), name, tip: said ?? `${inKm(length)}${rows.laps ? ' a lap' : ''} through ${biome.name.toLowerCase()} on ${ground.name.toLowerCase()}, ${rises}.${level.apart ? ` ${level.say}` : ''}${kind.forks ? ` It forks ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`}, and the ways join again.` : ''}${rows.laps ? ` A race over ${rows.laps} laps.` : ''}` });
  if (progress) progress(1);
  return made;
}

/** One try at a trail, from the streams of `seed`. Returns what generateTrail does, or null when the line did not come out. */
async function grow(size, recipe, { kind, biome, ground, profile, level, laps }, seed, progress) {
  const t = Terrain.flat({ size, cell: CELL, level: LEVEL, surface: biome.floor[0] }), base = snapshotBase(t), { nv, half, heights: H, surf: S } = t, lim = half - EDGE, steepest = steepestOf(kind, ground, biome);
  const [lay, split, plant, dig, litter] = [0, 1, 2, 7, 8].map((k) => mulberry32(seed + k)), [hills, small, rise, sway] = [3, 4, 5, 6].map((k) => simplex(seed + k)), tick = async (f) => { progress(f); await pause(); };   // a stream for each stage, so that one of them can change without reshuffling the others

  // 1. The line. Which edge the trail starts from, and on which side, is up to the seed as well.
  const side = lay() < 0.5 ? 1 : -1, turn = Math.floor(lay() * 4), lines = kind.sections ? strips(half, lay, kind.sections[size], kind.turn) : [kind.line(half, lay, sway)], [line] = lines, far = along(line);
  if (lines.some((P) => P.some(([u, v]) => Math.max(Math.abs(u), Math.abs(v)) > lim + 0.01))) return null;
  const place = ([u, v]) => [[side * u, v], [v, -side * u], [-side * u, -v], [-v, side * u]][turn].map((c) => Math.round(c * 100) / 100);   // to the centimetre, as a file keeps it
  const up = (x, z) => [z, x, -z, -x][turn];

  // 2. How high it is all along, and its forks. The hill under it is as high as the trail climbs, and flattens out before its foot and past its top.
  // A course of sections has a hillside of its own, as steep as its ground lets it be, and each section its own pitches on it.
  const slope = PITCH * EASY * steepest, tops = kind.sections ? lines.map((P, i) => pitches(P, slope, steepest, rise, i)) : null, reach = 40 + Math.max(...lines.map((P) => Math.max(Math.abs(P[0][1]), Math.abs(P[P.length - 1][1]))));
  const way = tops ? tops[0] : climbs(far, profile.way, steepest, kind.rise ?? biome.rise, 2 * lim, rise, kind.short, kind.even), climb = profile.way * (Math.max(...way) - Math.min(...way));
  const met = kind.cross ? crossingOf(line) : null;
  if (kind.cross && !met) return null;
  if (met) {   // both passes of the crossing at one height, and level there for more than a truck's length to either side: the ground has one height at every spot, so anything else would be a step across the other way
    const round = far[far.length - 1], apart = (s, to) => { const d = Math.abs(s - to); return Math.min(d, round - d); }, was = [met[2], met[3]].map((s) => between(clamp(far.findIndex((f) => f >= s) - 1, 0, far.length - 2) + 0.5, way.map((y) => [y]))[0]), level = (was[0] + was[1]) / 2;
    far.forEach((s, i) => [met[2], met[3]].forEach((to, k) => { const d = apart(s, to); way[i] += (level - was[k]) * (1 - smooth(8, 110, d)); way[i] += (level - way[i]) * (1 - smooth(6, 18, d)); }));
    let steep = 0; for (let i = 1; i < way.length; i++) steep = Math.max(steep, Math.abs(way[i] - way[i - 1]) / (far[i] - far[i - 1]));   // what that made steeper than the ground allows is made as much flatter all round
    if (steep > EASY * steepest) way.forEach((y, i) => { way[i] = level + (y - level) * EASY * steepest / steep; });
  }
  const ways = kind.forks ? forks(line, way, lim, kind.turn, split) : [];
  if (kind.forks && !ways.length) return null;
  const soft = (q) => (q < -40 ? 0 : q > 40 ? q : (q + 40) * (q + 40) / 160), hill = tops ? (v) => slope * (soft(v + reach) - soft(v - reach) - reach) : (v) => (climb < 0 ? -climb : 0) + climb * (soft(v + lim) - soft(v - lim)) / (2 * lim);   // that of a course: `slope` wherever a section is, and level 40 m further up and down
  const { high, often, octaves, ridges, hollows } = biome.relief, hollow = (x, z) => smooth(0.2, 0.65, hills(x * 0.022 + 80, z * 0.022 - 60));
  const country = (x, z) => hill(up(x, z)) + high * fbm(hills, x * often, z * often, octaves) - (hollows ? hollows * hollow(x, z) : 0), ridge = ridges && ((x, z) => ridges * ridged(hills, x * 0.011 - 50, z * 0.011 + 70, 2));
  const rounds = tops ? lines.slice(1).map((B, i) => link(lines[i], B)) : [], paths = rounds.map((L) => L.map(place));   // from the end of each section to the beginning of the next
  const roads = [...lines, ...ways.map((w) => w.line)].map((P) => P.map(place)), profiles = tops ?? [way, ...ways.map((w, i) => detour(roads[i + 1], w.line.map((p) => between(p[2], roads[0].map((q, k) => [...q, way[k]]))), steepest, country))];

  // 3. The country, bent to the trail and with its lumps; then all of it lifted to where the lowest spot of the pad's edge is at the pad's level. No bare patch by the road: the trail has to show.
  const marks = roads.flatMap((P, r) => P.flatMap(([x, z], i) => (i % 3 ? [] : [[x, z, profiles[r][i] - country(x, z)]]))), n = size / 4 + 1;
  paths.forEach((L, i) => L.forEach(([x, z], k) => { if (k % 3 === 1) marks.push([x, z, slope * rounds[i][0][1] - country(x, z)]); }));   // a path is level, at the height of the two ends it joins
  const E = bend(size, marks, country, ridge), bent = new Float64Array(nv), cut = new Float64Array(n);
  await tick(0.1);
  for (let iz = 0; iz < nv; iz++) {
    const z = iz * CELL - half; bentRow(E, n, iz, bent, cut);
    for (let ix = 0, k = iz * nv; ix < nv; ix++, k++) {
      const x = ix * CELL - half;
      H[k] = bent[ix] + biome.lumps * fbm(small, x * 0.075 + 31, z * 0.075 - 17, 2) + 0.03 * small(x * 0.6, z * 0.6);
      S[k] = (hollows ? hollow(x, z) > 0.5 : small(x * 0.02 + 7, z * 0.02 + 3) > 0.45) ? biome.floor[1] : biome.floor[0];
    }
    if ((iz & 63) === 0) await tick(0.1 + 0.5 * iz / nv);
  }
  let low = Infinity, least = Infinity; for (let i = 0; i < nv; i++) low = Math.min(low, H[i], H[(nv - 1) * nv + i], H[i * nv], H[i * nv + nv - 1]);
  for (let k = 0; k < H.length; k++) least = Math.min(least, H[k]);
  const lift = Math.max(LEVEL - low, DRY - least); for (let k = 0; k < H.length; k++) H[k] += lift;
  for (let iz = 1; iz < nv - 1; iz++) for (let k = iz * nv + 1, e = k + nv - 2; k < e; k++) { const gx = (H[k + 1] - H[k - 1]) * t.inv / 2, gz = (H[k + nv] - H[k - nv]) * t.inv / 2; if (gx * gx + gz * gz > 0.4) S[k] = SURF.ROCK; }
  for (const P of roads) for (const [x, z] of P) t._stamp(x - 9, x + 9, z - 9, z + 9, (a, b, k) => { if (S[k] === biome.floor[1] && Math.hypot(a - x, b - z) < 9) S[k] = biome.floor[0]; });
  await tick(0.65);

  // 4. The road, its ruts and what is in them, the pits beside it, and the woods.
  carveRoads(t, roads, { profiles: profiles.map((h) => h.map((y) => y + lift)), surface: ground.surface, ...(kind.gully && { wide: LEDGE }) });
  await tick(0.8);
  if (paths.length) { carveRoads(t, paths, { profiles: paths.map((L, i) => L.map(() => slope * rounds[i][0][1] + lift)), surface: ground.surface }); t.roads.length = roads.length; }   // a path is levelled like a road and shows as one, but it is none: nothing follows it, and it has no ruts
  roads.forEach((P, i) => ruts(t, P, ground.wear, (i && !tops) || laps ? { fade: [false, false] } : {}));   // a fork's ruts stop square on the trail's, so that they wear as one road, and so do those of a closed road on their own beginning
  const spot = (P, far, s) => { const i = clamp(far.findIndex((f) => f >= s), 1, far.length - 1), [a, b] = [P[i - 1], P[i]], q = (s - far[i - 1]) / (far[i] - far[i - 1]); return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q, Math.atan2(b[0] - a[0], b[1] - a[1])]; }, at = (s) => spot(roads[0], far, s);
  const length = far[far.length - 1], [x, z, heading] = at(HEAD), [gx, gz] = laps ? roads[0][0] : at(length - HEAD), sum = way.reduce((s, y, i) => s + (i ? Math.max(0, y - way[i - 1]) : 0), 0);
  if (ground.mud) for (const P of roads) layMudAlong(t, P, ground.mud);
  const meet = met ? place(met) : null;   // the crossing, on the pad
  if (ground.pits) pits(t, ground.pits, [[x, z], [gx, gz], ...(meet ? [meet] : [])], dig);
  for (let k = 0; k < H.length; k++) H[k] = Math.round(H[k] * 256) / 256;   // in steps of 4 mm, which makes the file half as large
  await tick(0.9);
  let ranks = wood(t, biome, plant, hills);
  if (meet) { const stay = t.trees.map((q) => Math.hypot(q.x - meet[0], q.z - meet[1]) > SIGHT); ranks = ranks.filter((_, i) => stay[i]); t.trees = t.trees.filter((_, i) => stay[i]); t.indexTrees(); }   // nothing stands where it would hide the other way
  if (paths.length) { const stay = t.trees.map((q) => paths.every((L) => off(L, q.x, q.z) > 4 + q.r)); ranks = ranks.filter((_, i) => stay[i]); t.trees = t.trees.filter((_, i) => stay[i]); t.indexTrees(); }   // nor in the way from one section to the next
  settle(t);

  t.lab = { id: 'trail', name: 'Trail', tip: '', size, cell: CELL, level: LEVEL, surface: biome.floor[0], trail: recipe, starts: [{ name: laps ? 'Start line' : 'Trail head', x, z, heading, tip: `${laps ? `Follow the ruts round, ${laps} laps. The green poles are the line.` : 'Follow the ruts to the green poles.'}${kind.forks ? ' Where the trail forks, both ways lead on. With Challenges on, keep to the one between the low poles.' : ''}${kind.tip ?? ''}`, goal: [gx, gz, 4], side: 4, follow: true, ...(laps && { laps }), ...(kind.run && { run: { ...kind.run } }) }] };
  // A course has a start for every section, in their order: the number keys pick them.
  const sections = tops && lines.map((P, i) => { const far = along(P), long = far[far.length - 1], h = tops[i], steep = Math.max(...h.map((y, k) => (k ? Math.abs(y - h[k - 1]) / (far[k] - far[k - 1]) : 0))); return { length: long, climb: h[h.length - 1] - h[0], steep, heights: far.map((q, k) => [q, h[k] + lift]) }; });
  if (sections) t.lab.starts = sections.map(({ length: long, climb: up, steep }, i) => { const P = roads[i], far = along(lines[i]), [x, z, heading] = spot(P, far, HEAD), [gx, gz] = spot(P, far, long - HEAD);
    return { name: `Section ${i + 1}`, x, z, heading, tip: `${long.toFixed(0)} m ${up > 0 ? 'up' : 'down'} the hillside, as steep as ${(Math.atan(steep) / DEG).toFixed(0)}°. Follow the ruts to the green poles${i < sections.length - 1 ? `: from there a path leads round to section ${i + 2}` : ''}.${kind.tip ?? ''}`, goal: [gx, gz, 4], side: 4, follow: true, ...(kind.run && { run: { ...kind.run } }) }; });
  t.zones = labZones(t.lab);

  // 5. What lies on it, once the trail itself is known to be good: so the level changes nothing about the line, the ground and the woods, but for the trees that make room.
  let walk = walkTrail(t), obstacles = 0;
  if (level.apart && !walk.faults.length) { obstacles = strew(t, kind, biome, ground, level, ranks, litter, paths); settle(t); walk = walkTrail(t); }
  if (sections) { const all = sections.flatMap((q) => q.heights.map((p) => p[1])); let gone = 0; return { terrain: t, base, length: sections.reduce((q, c) => q + c.length, 0), climb: Math.max(...all) - Math.min(...all), forks: 0, laps, obstacles, sections, paths, heights: sections.flatMap((q) => { const from = gone; gone += q.length; return q.heights.map(([a, y]) => [from + a, y]); }), walk }; }
  return { terrain: t, base, length, climb: Math.abs(climb) || sum, forks: ways.length, laps, obstacles, heights: far.map((s, i) => [s, way[i] + lift]), walk };
}

/** Grow a trail map and bake it into a lab file: opts and progress as for generateTrail. */
export async function newTrailDef(opts, progress) {
  const { terrain, base } = await generateTrail(opts, progress);
  return labDef(terrain, base);
}
