// Mud in the ruts: how the ground holds it. Every ground point has one 16-bit number (terrain.mud), 0 for dry:
//
//   bits 0-5    how far the mud's surface stands below the road beside the rut, in half centimetres, plus one
//   bits 6-10   the hole under the mud: how much deeper the bottom is than the wear alone makes it, centimetres
//   bits 11-15  how thin the mud is: 0 stiff and sticky .. 31 wet and slippery
//
// The road beside the rut is the ground as it was before anything was worn or dug (height + rut depth + hole).
// So the mud rides along when the ground under a road is reshaped, as the ruts do, and it lies level across the
// rut although each point of the rut's wall has a height of its own. Plain numbers, no drawing.

/** What a ground point can hold, in metres. */
export const MUD = { below: 0.31, hole: 0.31 };

const code = (v, top) => (v <= 0 ? 0 : v >= top ? top : Math.round(v));

/** One ground point's mud: its surface `below` the road (metres), the `hole` under it (metres), `thin` 0 .. 1. */
export const packMud = (below, hole, thin) => (code(below * 200, 62) + 1) | (code(hole * 100, 31) << 6) | (code(thin * 31, 31) << 11);

export const mudBelow = (m) => ((m & 63) - 1) / 200;
export const mudHole = (m) => ((m >> 6) & 31) / 100;
export const mudThin = (m) => (m >> 11) / 31;
