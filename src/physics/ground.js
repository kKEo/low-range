// What the physics needs of the ground it drives on. Anything with these four methods can be driven on: the
// generated world and the lab pads (terrain.js), and the plain slopes the tests use (analyticGround below).
//
//   probe(x, z, out)       the ground at (x, z): out[0] its height, out[1] and out[2] its slope along x and z
//   surfaceAt(x, z, out)   which surface is there, as a place in SURFACES (surfaces.js); out[0] how worn into ruts, 0 .. 1
//   fluidAt(x, z, out)     what stands on it, as a place in FLUIDS, 0 for dry; out[0] the level it stands at,
//                          out[1] for mud in a rut how thin it is, 0 stiff .. 1 slippery, and -1 for any other fluid
//   propsNear(x, z)        the trees and posts near (x, z): a list of { x, z, y, r, h, solid } (see props.js)
//
// What lies on the ground, such as a rock or a log, is part of these answers (see lying.js): probe gives its top and its
// slopes, surfaceAt what it is made of.
//
// Every answer is returned or written into the caller's own array. The ground keeps nothing between calls,
// so one ground can serve many vehicles, in any order.

export const GROUND = ['probe', 'surfaceAt', 'fluidAt', 'propsNear'];

/** Throws an Error that names what is missing when `ground` cannot be driven on. */
export function checkGround(ground) {
  const missing = GROUND.filter((m) => !ground || typeof ground[m] !== 'function');
  if (missing.length) throw new Error(`This ground cannot be driven on: it has no ${missing.join(', ')}. See src/physics/ground.js for what a ground must answer.`);
  return ground;
}

const NONE = [];

/**
 * Ground given by a formula, dry and bare: `height(x, z)` in metres, and one surface or a function `surface(x, z)`
 * that gives the place in SURFACES. For tests and experiments.
 */
export function analyticGround(height = () => 0, surface = 0) {
  const surf = typeof surface === 'function' ? surface : () => surface, e = 1e-3;
  return {
    probe(x, z, out) { const h = height(x, z); out[0] = h; out[1] = (height(x + e, z) - h) / e; out[2] = (height(x, z + e) - h) / e; },
    surfaceAt(x, z, out) { out[0] = 0; return surf(x, z); },
    fluidAt() { return 0; },
    propsNear() { return NONE; },
  };
}
