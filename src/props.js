// Things on the ground: the trees, a post and a bush that stand on it, and the rocks, slabs, logs, stumps and roots
// that lie on it. One entry per kind says how it is drawn, how large
// planting makes it, and what the truck meets when it drives into one. Plain data and no drawing, so the
// physics, the editor, the tools and the tests all read the same list.
//
// To add a kind, add an entry at the END of PROPS. A planted thing stores its kind as the entry's place in
// the list. Files do not depend on the order: they carry the list of ids they were written with (see
// propTable and propMap), as they do for the ground surfaces.
//
// shape   one of the shapes built into render/world.js, or
// model   the id of a file in models/ to draw it from (see ../model.js)
// r, h    the radius and the height planting gives it, metres: [smallest, how much more at most]
// drawn   the radius and the height the shape or the model is made at; each one is scaled from there
// solid   how much of its height stops the truck: a tree's trunk is bare to about half way up, a post is solid to its top,
//         and a bush, at 0, gives way
// apart   how close two may stand, metres
//
// What lies on the ground is ground to the truck: it drives over it, and grounds on it (see lying.js). Such a kind has no
// shape or model, and stops no bumper (solid is 0). It has instead:
// lies    the recipe in lying.js that it is made by. It is drawn from the same
// of      what it is made of: the id of a surface in surfaces.js
// size    the smallest and the largest it may be: { r: [from, to], h: [from, to] }, metres. r is how far it reaches
//         from its middle, for a log half its length; h is how high it comes out of the ground, for a log its thickness
// ratio   the most its height may be of its radius, so that no face of it is steeper than STEEP
// looks   how many variants there are; which one it is goes by its turn (lookOf)
// narrow  the narrowest that one may be across, as a share of its length. How narrow each one is goes by its turn as well (slimOf), so that no two are alike. Without it they are as wide as long
// long    it lies along its turn from end to end, as a log does, and its size is half its length and its thickness
// varies  how much it tapers and bends goes by its turn as well (partOf)
// old     put down no more: it stays for the files that have it, for another shape would be another ground to drive on
export const PROPS = [
  { id: 'conifer', name: 'Conifer', shape: 'conifer', r: [0.17, 0.14], h: [7, 8], drawn: [0.2, 10], solid: 0.5, apart: 3 },
  { id: 'broadleaf', name: 'Broadleaf', shape: 'broadleaf', r: [0.17, 0.14], h: [7, 8], drawn: [0.2, 10], solid: 0.5, apart: 3 },
  { id: 'post', name: 'Post', model: 'post', r: [0.12, 0], h: [1.5, 0], drawn: [0.12, 1.5], solid: 1, apart: 1 },
  { id: 'bush', name: 'Bush', shape: 'bush', r: [0.6, 0.5], h: [1.1, 1.1], drawn: [0.8, 1.5], solid: 0, apart: 1.2 },
  { id: 'rock', name: 'Rock', lies: 'rock', of: 'rock', r: [0.18, 0.32], h: [0.1, 0.25], size: { r: [0.08, 1.5], h: [0.04, 1.2] }, ratio: 1.6, looks: 6, solid: 0, apart: 0.7, old: true },
  { id: 'slab', name: 'Slab', lies: 'slab', of: 'rock', r: [0.4, 0.6], h: [0.08, 0.17], size: { r: [0.2, 2], h: [0.04, 0.8] }, ratio: 0.8, looks: 4, solid: 0, apart: 1.6, old: true },
  { id: 'log', name: 'Log', lies: 'log', of: 'wood', r: [1, 1], h: [0.15, 0.15], size: { r: [0.4, 5], h: [0.08, 0.8] }, ratio: 1, looks: 3, long: true, solid: 0, apart: 3, old: true },
  { id: 'stump', name: 'Stump', lies: 'stump', of: 'wood', r: [0.4, 0.25], h: [0.2, 0.2], size: { r: [0.25, 1.2], h: [0.1, 0.8] }, ratio: 1.1, looks: 4, solid: 0, apart: 2, old: true },
  { id: 'roots', name: 'Roots', lies: 'roots', of: 'wood', r: [0.8, 0.7], h: [0.06, 0.1], size: { r: [0.5, 2.5], h: [0.04, 0.35] }, ratio: 0.3, looks: 4, solid: 0, apart: 2 },
  { id: 'stone', name: 'Rock', lies: 'stone', of: 'rock', r: [0.2, 0.32], h: [0.1, 0.2], size: { r: [0.08, 1.5], h: [0.04, 1.2] }, ratio: 1, looks: 24, narrow: 0.6, solid: 0, apart: 0.7 },
  { id: 'flagstone', name: 'Slab', lies: 'flagstone', of: 'rock', r: [0.4, 0.6], h: [0.08, 0.17], size: { r: [0.2, 2], h: [0.04, 0.8] }, ratio: 0.6, looks: 12, narrow: 0.6, solid: 0, apart: 1.6 },
  { id: 'timber', name: 'Log', lies: 'timber', of: 'wood', r: [1, 1], h: [0.15, 0.15], size: { r: [0.4, 5], h: [0.08, 0.8] }, ratio: 1, looks: 12, long: true, varies: true, solid: 0, apart: 3 },
  { id: 'stub', name: 'Stump', lies: 'stub', of: 'wood', r: [0.4, 0.25], h: [0.2, 0.2], size: { r: [0.25, 1.2], h: [0.1, 0.8] }, ratio: 1.1, looks: 12, narrow: 0.8, solid: 0, apart: 2 },
];
/** The steepest face of anything that lies on the ground, rise over run: 76 degrees. */
export const STEEP = 4;
/** The place of each kind in the list, by name: PROP.POST and so on. */
export const PROP = Object.fromEntries(PROPS.map((p, i) => [p.id.toUpperCase(), i]));
/** For planting: conifers and broadleaves mixed, about seven to three. */
export const MIXED = -1;

/** The nearest size to r and h that a lying kind may have: [r, h]. As a file stores it, in single precision, so that it comes back the same: asked again of what it gave, it gives that, or the server would turn a track down for its sizes. */
export function sizeOf(p, r, h) {
  const fit = (v, [a, b]) => (v > a ? (v < b ? v : b) : a);   // NaN: the smallest
  r = Math.fround(fit(r, p.size.r)); h = Math.min(fit(h, p.size.h), r * p.ratio);
  return [Math.fround(r), Math.fround(h)];
}
/** Which of its kind's variants a lying thing is, 0 .. looks - 1. */
export const lookOf = (p, rot) => Math.floor(Math.abs(rot) * 3.7 % 1 * p.looks);
/** What lookOf cuts off, 0 .. 1: where no two of a kind are alike, this tells those of one look apart. */
export const partOf = (p, rot) => Math.abs(rot) * 3.7 % 1 * p.looks % 1;
/** How wide it is across, as a share of its length: 1 to p.narrow. */
export const slimOf = (p, rot) => (p.narrow ? 1 - (1 - p.narrow) * partOf(p, rot) : 1);
/** The turn that lies the same way as `turn` (radians) and gives look `look`: whole turns are added until it does. So a thing can be turned without becoming another. Where no two are alike (narrow, varies) `look` has a fraction, which says how narrow it is, or how it tapers and bends; that comes out to a few hundredths. */
export function turnFor(p, turn, look) {
  const from = ((turn % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  if (p.narrow || p.varies) {
    const want = Number.isInteger(look) ? look + 0.5 : Math.min(Math.max(look, Math.floor(look) + 0.02), Math.floor(look) + 0.98); let best = from, off = Infinity;
    for (let k = 0; k < 1500; k++) { const rot = Math.fround(from + 2 * Math.PI * k), q = Math.abs(rot) * 3.7 % 1 * p.looks, d = Math.abs(q - want); if (d < off && Math.floor(q) === Math.floor(want)) { off = d; best = rot; } }
    return Math.fround(best);
  }
  look = Math.floor(look);
  for (let k = 0; k < 400; k++) { const rot = Math.fround(from + 2 * Math.PI * k), q = Math.abs(rot) * 3.7 % 1 * p.looks; if (Math.floor(q) === look && q % 1 > 0.01 && q % 1 < 0.99) return rot; }
  return Math.fround(from);
}

// The poles that mark where the number keys put the truck, and where a timed run ends.
export const MARKERS = { pole: 0xe9e2cd, start: 0xff7a1a, finish: 0x4fc46a };

// --- kinds in files -----------------------------------------------------------------------------------

/** The ids in the order files were written in before they carried a list of their own. Never change this one. */
export const LEGACY_PROPS = ['conifer', 'broadleaf'];
/** The list a file written now carries: the id of every kind, in today's order. */
export const propTable = () => PROPS.map((p) => p.id);
/** True when a simulator from before the lists reads this kind number as the same kind. */
export const oldKind = (kind) => kind < LEGACY_PROPS.length && PROPS[kind].id === LEGACY_PROPS[kind];

const PLACE = new Map(PROPS.map((p, i) => [p.id, i]));

/**
 * From a file's kind numbers to today's: map[number in the file] is the place in PROPS. `table` is the list
 * of ids the file carries; a file without one was written in the old order.
 * Throws an Error that says what to do; its `named` is true, so a caller can tell it from a damaged file.
 */
export function propMap(table) {
  const stop = (text) => { throw Object.assign(new Error(text), { named: true }); };
  if (table == null) table = LEGACY_PROPS;
  if (!Array.isArray(table) || !table.length || table.length > 64 || table.some((id) => typeof id !== 'string')) stop('The list of trees and posts in this file is damaged. Save or export it again from the editor.');
  return table.map((id) => PLACE.get(id) ?? stop(`This file has a kind of tree or post, "${id.replace(/[^a-z0-9-]/gi, '').slice(0, 20)}", that this version of the simulator does not have. Update the simulator to open it.`));
}
