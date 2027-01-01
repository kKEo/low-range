// From a vehicle's spec to the config the physics runs on.
//
// A spec says what a vehicle is: masses, the points of its body, where the axles sit, springs, tyres, engine,
// gearing, and what it is fitted with. buildVehicle works out what follows from that: the wheelbase, the ride
// height, the load each spring carries at rest, where the links meet the chassis, and the points on the tyre
// sidewalls. A vehicle file (see ../vehicles.js) is a spec to start from plus the values that differ, put
// together by mergeSpec. Plain data in, plain data out, so it runs under Node.
//
// Frame: +X left, +Y up, +Z forward, metres. Chassis coordinates are relative to the sprung-mass centre of
// gravity, so the axles' z say how the weight is shared: move the rear axle forward and the front carries less.

import { TYRE_MODELS } from './tyres.js';

/** The layout this simulator can drive: two solid axles, four wheels. */
export const AXLES = 2;

// Around each axle the body is cut out for the wheels. That much of it, to either side of an axle, moves with
// the axle when the wheelbase changes; the middle of the body stretches or shrinks to fit.
const ARCH = 0.65;

/** The wheel arches: their radius, about where the axle sits before a lift (drawn in render/body.js), and the least room a tyre has under one when its axle is as far up as it goes. */
export const ARCH_RADIUS = 0.60, ARCH_GAP = 0.01;

/**
 * Where a point of a body made for axles at f0 (front) and r0 (rear) goes when the axles are at f1 and r1:
 * a function of z. The overhangs keep their length, the middle takes up the difference.
 */
export function stretch(f0, r0, f1, r1) {
  const df = f1 - f0, dr = r1 - r0;
  if (df === 0 && dr === 0) return (z) => z;
  const a = r0 + ARCH, b = f0 - ARCH;
  return (z) => (z >= b ? z + df : z <= a ? z + dr : z + dr + (df - dr) * (z - a) / (b - a));
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const copy = (v) => (Array.isArray(v) ? v.map(copy) : isObject(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v);

/**
 * A spec with some of its values replaced. `over` has the shape of the spec and holds only what differs.
 * A list in it replaces the whole list, except `axles`: there entry n changes axle n and the rest of that
 * axle stays. When the axles move, the points of the body (hull, perimeter, floats) move with them, unless
 * `over` brings its own.
 */
export function mergeSpec(base, over = {}) {
  const merge = (b, o, path) => {
    if (o === undefined) return copy(b);
    if (path === 'axles' && Array.isArray(b) && Array.isArray(o)) return b.map((axle, i) => merge(axle, o[i], 'axles[]'));
    if (isObject(b) && isObject(o)) { const out = {}; for (const k of new Set([...Object.keys(b), ...Object.keys(o)])) out[k] = merge(b[k], o[k], path ? `${path}.${k}` : k); return out; }
    return copy(o);
  };
  const spec = merge(base, over, '');
  const zOf = stretch(base.axles[0].z, base.axles[1].z, spec.axles[0].z, spec.axles[1].z);
  for (const k of ['hull', 'perimeter', 'floats']) if (!(over.chassis && over.chassis[k])) spec.chassis[k] = base.chassis[k].map((p) => [p[0], p[1], zOf(p[2])]);
  return spec;
}

/**
 * Compare `over` with the spec it would change. Returns a list of what is wrong with it, in words: a name the
 * spec does not have (most often a typing slip), or a value of another kind than the one it replaces.
 */
export function overrideFaults(base, over, path = '') {
  const faults = [], at = (k) => (path ? `${path}.${k}` : k), kind = (v) => (Array.isArray(v) ? 'a list' : v === null ? 'nothing' : isObject(v) ? 'a group of values' : typeof v === 'number' ? 'a number' : typeof v === 'boolean' ? 'true or false' : 'text');
  if (!isObject(over)) return [`${path || 'overrides'} must be a group of values in braces`];
  const optional = (name) => name === 'features.airDown';   // may be given as null: the vehicle does not have it
  for (const [k, v] of Object.entries(over)) {
    const b = base[k];
    if (b === undefined) { faults.push(`"${at(k)}" is not a value a vehicle has. The names it has there are: ${Object.keys(base).join(', ')}`); continue; }
    if (k === 'axles' && !path) {
      if (!Array.isArray(v) || v.length > AXLES) faults.push(`"axles" must be a list of at most ${AXLES} entries, front first`);
      else v.forEach((a, i) => { if (a != null) faults.push(...overrideFaults(b[i], a, `axles[${i}]`)); });
    } else if (v === null && optional(at(k))) continue;
    else if (isObject(b)) faults.push(...(isObject(v) ? overrideFaults(b, v, at(k)) : [`"${at(k)}" must be ${kind(b)}, not ${kind(v)}`]));
    else if (b !== null && kind(b) !== kind(v)) faults.push(`"${at(k)}" must be ${kind(b)}, not ${kind(v)}`);
  }
  return faults;
}

/**
 * The config of a vehicle, from its spec. `env` is the world it is built for (its gravity sets the spring
 * preload). `typed` holds values set by hand that take the place of derived ones: { axleHeight, loads, sidewall }.
 */
export function buildVehicle(spec, env, typed = null) {
  const front = spec.axles[0], rear = spec.axles[1], tire = spec.tire;
  const wheelbase = front.z - rear.z, weight = spec.chassis.mass * env.gravity;
  // Each spring carries half of its axle's share of the sprung weight; the share follows from where the axles sit.
  const loads = typed && typed.loads ? typed.loads : [weight * -rear.z / wheelbase / 2, weight * front.z / wheelbase / 2];
  // Four points on the outer face of each tyre, so a truck on its side rests on its tyres and body.
  const [out, r] = typed && typed.sidewall ? typed.sidewall : [tire.width / 2 - 0.01, tire.radius * 0.5];
  // Height of the axle centres above flat ground at rest: the tyre radius less what the tyres give under the truck.
  const squash = (i) => (loads[i] + spec.axles[i].mass * env.gravity / 2) / tire.k;
  const axleHeight = typed && typed.axleHeight !== undefined ? typed.axleHeight : tire.radius - (squash(0) + squash(1)) / 2;
  const axles = spec.axles.map((a, i) => {
    const ground = a.ground.map((p) => p.slice());
    for (const s of [1, -1]) for (const [y, z] of [[r, r], [r, -r], [-r, r], [-r, -r]]) ground.push([s * (spec.track / 2 + out), y, z]);
    return { ...copy(a), load: loads[i], links: a.links.map((l) => [l[0], l[1], a.z + l[2], l[3], l[4], l[5]]), ground };
  });
  // How far a wheel may come up before its tyre meets the arch. A lift raises the body, and the arches with it.
  const archRoom = ARCH_RADIUS - ARCH_GAP + (spec.fit ? spec.fit.lift : 0) - tire.radius;
  return { ...copy(spec), wheelbase, rideHeight: axleHeight - front.y, archRoom, axles };
}

/**
 * Look a built config over before anything drives it. Returns a list of what is wrong, in words. It catches
 * what would make the physics blow up or the drawing fall apart, not what merely drives badly: the bench
 * tells that.
 */
export function configFaults(cfg) {
  const faults = [], within = (name, v, lo, hi, unit = '') => { if (!(v >= lo && v <= hi)) faults.push(`${name} is ${v}${unit}; it must be between ${lo} and ${hi}${unit}`); };
  const walk = (v, path) => {
    if (typeof v === 'number') { if (!Number.isFinite(v)) faults.push(`${path} is not a number`); }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (isObject(v)) for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k);
  };
  walk(cfg, '');
  if (faults.length) return faults.slice(0, 6);
  within('The wheelbase', Math.round(cfg.wheelbase * 1000) / 1000, 2.0, 3.4, ' m');
  within('The track', cfg.fit ? cfg.track - 2 * cfg.fit.spacers : cfg.track, 1.45, 1.75, ' m');   // of the axles themselves, without wheel spacers
  if (!Object.hasOwn(TYRE_MODELS, cfg.tire.model)) faults.push(`"tire.model" is "${cfg.tire.model}"; the tyre models are: ${Object.keys(TYRE_MODELS).join(', ')}`);
  within('The tyre radius', cfg.tire.radius, 0.36, 0.48, ' m');
  within('The tyre width', cfg.tire.width, 0.20, 0.36, ' m');
  within('The sprung mass (chassis.mass)', cfg.chassis.mass, 900, 4000, ' kg');
  for (const k of ['ix', 'iy', 'iz']) within(`chassis.${k}`, cfg.chassis[k], 100, 20000);
  if (!(cfg.axles[0].z > 0.6 && cfg.axles[1].z < -0.6)) faults.push('The centre of gravity must lie between the axles, at least 0.6 m from each: the front axle needs a "z" above 0.6 and the rear one below -0.6');
  cfg.axles.forEach((a, i) => { within(`The mass of axle ${i + 1}`, a.mass, 60, 500, ' kg'); within(`The spring rate of axle ${i + 1} (k)`, a.k, 10000, 200000, ' N/m'); });
  if (!Array.isArray(cfg.gears) || !cfg.gears.length || cfg.gears.length > 8 || cfg.gears.some((g) => !(g > 0.3 && g < 8))) faults.push('"gears" must list 1 to 8 ratios, each between 0.3 and 8, lowest gear first');
  within('The final drive (final)', cfg.final, 2, 7); within('The low-range ratio (low)', cfg.low, 1, 5);
  const curve = cfg.engine.curve;
  if (!Array.isArray(curve) || curve.length < 2 || curve.some((p, i) => !Array.isArray(p) || p.length !== 2 || !(p[1] >= 0 && p[1] < 2000) || (i > 0 && !(p[0] > curve[i - 1][0])))) faults.push('"engine.curve" must be a list of [rpm, N·m] pairs with the rpm rising and the torque between 0 and 2000');
  within('The idle speed (engine.idle)', cfg.engine.idle, 400, 1500, ' rpm');
  if (!(cfg.engine.limit > cfg.engine.idle + 1000)) faults.push('The rev limit (engine.limit) must be at least 1000 rpm above the idle speed');
  const f = cfg.features, modes = ['2H', '4H', '4L'];
  if (!Array.isArray(f.transfer) || !f.transfer.length || f.transfer.some((m) => !modes.includes(m)) || new Set(f.transfer).size !== f.transfer.length) faults.push('"features.transfer" must list the positions of the transfer case, out of "2H", "4H" and "4L", each once; a vehicle with no transfer case lists the one it always drives in');
  if (!Array.isArray(f.lockers) || f.lockers.some((a) => a !== 'front' && a !== 'rear')) faults.push('"features.lockers" must list the axles with a differential lock: "front", "rear", both or none');
  if (f.airDown !== null && !(f.airDown.road > f.airDown.low && f.airDown.low > 0.3)) faults.push('"features.airDown" needs a "road" pressure above its "low" pressure, in bar, or null for tyres that stay at road pressure');
  for (const k of ['hull', 'perimeter', 'floats']) if (!Array.isArray(cfg.chassis[k]) || !cfg.chassis[k].length || cfg.chassis[k].length > 80 || cfg.chassis[k].some((p) => !Array.isArray(p) || p.length !== 3)) faults.push(`"chassis.${k}" must be a list of 1 to 80 points, each [x, y, z]`);
  return faults.slice(0, 6);
}
