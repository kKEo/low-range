// Things that stand on the ground: the trees, a post and a bush. One entry per kind says how it is drawn, how large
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
export const PROPS = [
  { id: 'conifer', name: 'Conifer', shape: 'conifer', r: [0.17, 0.14], h: [7, 8], drawn: [0.2, 10], solid: 0.5, apart: 3 },
  { id: 'broadleaf', name: 'Broadleaf', shape: 'broadleaf', r: [0.17, 0.14], h: [7, 8], drawn: [0.2, 10], solid: 0.5, apart: 3 },
  { id: 'post', name: 'Post', model: 'post', r: [0.12, 0], h: [1.5, 0], drawn: [0.12, 1.5], solid: 1, apart: 1 },
  { id: 'bush', name: 'Bush', shape: 'bush', r: [0.6, 0.5], h: [1.1, 1.1], drawn: [0.8, 1.5], solid: 0, apart: 1.2 },
];
/** The place of each kind in the list, by name: PROP.POST and so on. */
export const PROP = Object.fromEntries(PROPS.map((p, i) => [p.id.toUpperCase(), i]));
/** For planting: conifers and broadleaves mixed, about seven to three. */
export const MIXED = -1;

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
