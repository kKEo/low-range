// What the ground is made of: the surfaces a ground point can have, and the fluids that can stand on it.
// One entry per kind holds everything the simulator knows about it: how a tyre grips it, how it ruts, how it
// is drawn and what the wheels throw up. Plain data and no drawing, so the physics, the editor, the tools and
// the tests all read the same list.
//
// To add a surface, add an entry at the END of SURFACES. A ground point stores its surface as the entry's
// place in the list, in three bits, so the list holds eight at most. Files do not depend on the order: they
// carry the list of ids they were written with (see surfaceTable and surfaceMap), so entries may be moved or
// removed later without changing what a saved lab or terrain means.
//
// The last entries, marked `thing`, are what things that lie on the ground are made of (see lying.js). No ground point
// can have them, the editor does not offer them and files do not list them. A new ground surface goes before them.

// muS   friction while the tread grips (low sliding speed)
// muK   friction once the tread slides fast; vSt is the sliding speed over which it fades from muS to muK
// ck    longitudinal slip stiffness per newton of load (per unit slip)
// ca    cornering stiffness per newton of load (per radian)
// crr   rolling resistance coefficient
// air   grip gained by airing the tyres down; soft: how much the ground gives way (0 hard .. 1 soft)
// dust  how much dust the wheels raise; dustTone is its colour (red, green, blue, 0 .. 1)
// wets  whether standing water makes it more slippery (mud is as wet as it gets already)
// rut   the pair of wheel tracks that traffic wears into a road of this surface:
//         depth  how deep a fully worn rut is, metres (rock does not rut)
//         half   half the width of one rut, metres; a coarse grid widens it to what it can show
//         mu     grip in a fully worn rut against the ground beside it; crr the same for rolling resistance
// tones     the two colours the ground is drawn in
// rutTones  what the wheels leave in a rut: bare soil in grass, damp packed dirt, gravel with the fines showing,
//           polished rock, wet slop in mud, firm damp sand, darkened asphalt
export const SURFACES = [
  { id: 'grass', name: 'Grass', muS: 0.62, muK: 0.50, vSt: 4, ck: 12, ca: 8.0, crr: 0.050, air: 0.05, soft: 0.3, dust: 0.1, wets: true,
    rut: { depth: 0.12, half: 0.34, mu: 1.25, crr: 0.70 },   // worn through to bare soil
    tones: [0x4d6a25, 0x76873a], rutTones: [0x644830, 0x826443], dustTone: [0.42, 0.40, 0.28] },
  { id: 'dirt', name: 'Dirt', muS: 0.82, muK: 0.68, vSt: 5, ck: 15, ca: 9.5, crr: 0.030, air: 0.05, soft: 0.2, dust: 1.0, wets: true,
    rut: { depth: 0.16, half: 0.34, mu: 1.00, crr: 0.85 },   // packed hard
    tones: [0x7a573a, 0x9a7650], rutTones: [0x573c27, 0x705238], dustTone: [0.55, 0.43, 0.31] },
  { id: 'gravel', name: 'Gravel', muS: 0.66, muK: 0.60, vSt: 5, ck: 10, ca: 7.5, crr: 0.040, air: 0.08, soft: 0.4, dust: 0.7, wets: true,
    rut: { depth: 0.08, half: 0.40, mu: 1.12, crr: 0.75 },   // the loose stones are swept aside
    tones: [0x8f877a, 0xaaa294], rutTones: [0x736b5f, 0x8b8477], dustTone: [0.60, 0.58, 0.54] },
  { id: 'rock', name: 'Rock', muS: 0.98, muK: 0.80, vSt: 5, ck: 18, ca: 11.0, crr: 0.020, air: 0.12, soft: 0.0, dust: 0.15, wets: true,
    rut: { depth: 0.00, half: 0.34, mu: 1.00, crr: 1.00 },
    tones: [0x77706a, 0x9d958b], rutTones: [0x827b74, 0xa39b91], dustTone: [0.60, 0.58, 0.55] },
  { id: 'mud', name: 'Mud', muS: 0.40, muK: 0.36, vSt: 3, ck: 6, ca: 5.0, crr: 0.120, air: 0.12, soft: 1.0, dust: 0, wets: false,
    rut: { depth: 0.30, half: 0.45, mu: 0.85, crr: 1.35 },   // churned to slop, deep enough to ground the axles
    tones: [0x3d2a1b, 0x533a25], rutTones: [0x24170e, 0x332216], dustTone: [0.2, 0.14, 0.09] },
  { id: 'sand', name: 'Sand', muS: 0.52, muK: 0.54, vSt: 4, ck: 6, ca: 5.0, crr: 0.160, air: 0.22, soft: 1.0, dust: 1.2, wets: true,
    rut: { depth: 0.18, half: 0.48, mu: 1.05, crr: 0.70 },   // packed by the wheels before, so it rolls easier
    tones: [0xcbb07a, 0xe0c998], rutTones: [0xa9905f, 0xc0a878], dustTone: [0.80, 0.70, 0.50] },
  { id: 'asphalt', name: 'Asphalt', muS: 1.00, muK: 0.82, vSt: 6, ck: 22, ca: 12.5, crr: 0.013, air: -0.03, soft: 0.0, dust: 0, wets: true,
    rut: { depth: 0.04, half: 0.45, mu: 0.95, crr: 1.00 },   // shallow, polished troughs
    tones: [0x2b2b2e, 0x38383b], rutTones: [0x1d1d20, 0x29292c], dustTone: [0.5, 0.5, 0.5] },
  // Bark, dry: an estimate between dirt and wet grass, tried on the Logs lab. A wheel that spins on it loses a fifth of its grip.
  { id: 'wood', name: 'Wood', thing: true, muS: 0.66, muK: 0.52, vSt: 4, ck: 14, ca: 9.0, crr: 0.020, air: 0.08, soft: 0.0, dust: 0, wets: true,
    rut: { depth: 0.00, half: 0.34, mu: 1.00, crr: 1.00 },
    tones: [0x5d4a36, 0x7a6248], rutTones: [0x5d4a36, 0x7a6248], dustTone: [0.45, 0.36, 0.26] },
];
/** The surfaces a ground point can have: all but what lying things are made of. They come first in SURFACES. */
export const GROUND_SURFACES = SURFACES.filter((s) => !s.thing);
if (SURFACES.findIndex((s) => s.thing) !== GROUND_SURFACES.length) throw new Error('src/surfaces.js lists a ground surface after one marked `thing`. Move it before them: a ground point stores the place of its surface in the list.');
if (GROUND_SURFACES.length > 8) throw new Error(`src/surfaces.js lists ${GROUND_SURFACES.length} ground surfaces, but a ground point has room for 8. Remove one, or widen the surface bits in terrain.js and terrainEdit.js first.`);

/** The place of each surface in the list, by name: SURF.MUD and so on. */
export const SURF = Object.fromEntries(SURFACES.map((s, i) => [s.id.toUpperCase(), i]));
/** The rut row of each surface, in the same order. */
export const RUTS = SURFACES.map((s) => s.rut);

// --- surfaces in files ------------------------------------------------------------------------------

/** The ids in the order files were written in before they carried a list of their own. Never change this one. */
export const LEGACY_SURFACES = ['grass', 'dirt', 'gravel', 'rock', 'mud', 'sand', 'asphalt'];

/** The list a file written now carries: the id of every ground surface, in today's order. */
export const surfaceTable = () => GROUND_SURFACES.map((s) => s.id);

// A file whose list is the old order reads the same in a simulator from before the lists, so it keeps
// version 1. Once the list differs, files say version 2 and an older simulator asks to be updated.
export const FILE_VERSION = surfaceTable().join() === LEGACY_SURFACES.join() ? 1 : 2;

const PLACE = new Map(GROUND_SURFACES.map((s, i) => [s.id, i]));

/**
 * From a file's surface numbers to today's: map[number in the file] is the place in SURFACES. `table` is the
 * list of ids the file carries; a file without one was written in the old order.
 * Throws an Error that says what to do; its `surface` is true, so a caller can tell it from a damaged file.
 */
export function surfaceMap(table) {
  const stop = (text) => { throw Object.assign(new Error(text), { surface: true, named: true }); };
  if (table == null) table = LEGACY_SURFACES;
  if (!Array.isArray(table) || !table.length || table.length > 8 || table.some((id) => typeof id !== 'string')) stop('The list of ground surfaces in this file is damaged. Save or export it again from the editor.');
  return table.map((id) => PLACE.get(id) ?? stop(`This file uses a ground surface, "${id.replace(/[^a-z0-9-]/gi, '').slice(0, 20)}", that this version of the simulator does not have. Update the simulator to open it.`));
}

// --- fluids -------------------------------------------------------------------------------------------
// What can stand on the ground. Terrain.fluid gives the place in this list (0: dry), and the level it stands at.
//
// drag, dragV        on a wheel in it: a force of (drag + dragV * speed) * speed, newtons, times the share of the wheel that is under
// tyreLift           buoyancy of a fully sunk air-filled tyre, newtons
// churn              torque that stirring it takes from a fully sunk wheel, N·m per rad/s
// hullDrag, hullDragV  the same drag on each float column of the body, per metre under
// hullLift           density that carries the body, kg/m³ (0: the truck sinks to the bottom, as in mud)
// grip               what it does to grip on a surface it wets
// covers             the dash names the fluid, not the ground under it
// spray, tone        what the wheels throw up, and its colour
// rut                the same mud when it stands in a rut, from stiff to thin (see rutMud.js). A mud pit is as the row above says.
//                      stir  its drag and churning against the row above: stiff mud holds a wheel back, thin mud lets it through
//                      mu    grip on the ground under it. A wet earth road grips at about 0.4 to 0.55 and thin wet clay is
//                            often likened to ice; no measured table was found for deep mud, so these two are estimates
//                      film  how deep the mud must be to keep the tread off the ground altogether, metres
export const FLUID = { NONE: 0, WATER: 1, MUD: 2 };
export const FLUIDS = [
  null,
  { id: 'water', name: 'Water', drag: 0, dragV: 115, tyreLift: 1450, churn: 6, hullDrag: 350, hullDragV: 420, hullLift: 1000, grip: 0.8, covers: true, spray: 'splash', tone: [0.86, 0.92, 0.95] },
  { id: 'mud', name: 'Mud', drag: 2600, dragV: 420, tyreLift: 0, churn: 45, hullDrag: 3200, hullDragV: 500, hullLift: 0, grip: 1, covers: false, spray: 'clods', tone: [0.2, 0.14, 0.09],
    rut: { stir: [1.6, 0.26], mu: [0.44, 0.16], film: 0.03 } },
];
