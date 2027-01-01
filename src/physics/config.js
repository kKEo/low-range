// The world's constants and the stock truck, in SI units. The truck is given as a spec (what it is), and
// buildVehicle in build.js works out the config the physics runs on. Other vehicles are files in vehicles/
// that start from this spec and change some of it (see ../vehicles.js).
// Frame: +X left, +Y up, +Z forward. Chassis coordinates are relative to the sprung-mass centre of gravity.

import { buildVehicle } from './build.js';

// The ground itself (surfaces, ruts, water and mud) is described in ../surfaces.js.

// The world the truck drives in.
export const ENV = {
  gravity: 9.81,
  airDensity: 1.2,   // kg/m³
  substep: 1 / 1000, // the fixed step of the simulation, seconds
};

export const STOCK = {
  id: 'stock', name: 'Low Range', tip: 'The long-wheelbase truck everything here was tuned on: 4.0 litre V8, two lockers, low range.',
  paint: 0xd4571b, roof: 0xe8e0c8,

  // What it is fitted with. The keys, the dash and the commands follow this list.
  features: {
    transfer: ['2H', '4H', '4L'],        // the positions of its transfer case; one entry means there is nothing to shift
    lockers: ['front', 'rear'],          // the axles with a differential lock
    abs: true,
    airDown: { road: 2.4, low: 1.2 },    // tyre pressures, bar; null when the tyres stay at road pressure
  },

  // Sprung mass (body, frame, engine, gearbox, people, fuel and kit). With the axles the truck weighs 2260 kg.
  chassis: {
    mass: 1900, ix: 2870, iy: 3070, iz: 765,   // inertia about X (pitch), Y (yaw), Z (roll)
    cdA: 1.25,
    // Points of the body shell that can touch the ground. What is narrower than the gap between two of them can come
    // up inside it unfelt, so they stand closest where the truck grounds: under the belly.
    hull: [
      [0.55, -0.36, 1.05], [-0.55, -0.36, 1.05], [0.55, -0.36, 0.3], [-0.55, -0.36, 0.3],
      [0.55, -0.36, -0.45], [-0.55, -0.36, -0.45], [0.55, -0.36, -1.15], [-0.55, -0.36, -1.15],
      [0, -0.35, 0.75], [0, -0.37, -0.1], [0, -0.35, -0.95],
      [0.88, -0.30, 0.45], [-0.88, -0.30, 0.45], [0.88, -0.30, -0.6], [-0.88, -0.30, -0.6],
      [0.80, -0.24, 2.10], [-0.80, -0.24, 2.10], [0, -0.26, 2.14], [0.80, 0.10, 2.12], [-0.80, 0.10, 2.12],
      [0.80, -0.22, -2.16], [-0.80, -0.22, -2.16], [0, -0.22, -2.20], [0.82, 0.20, -2.18], [-0.82, 0.20, -2.18],
      [0.82, 0.30, 1.95], [-0.82, 0.30, 1.95], [0.92, 0.28, 0.6], [-0.92, 0.28, 0.6], [0.92, 0.28, -1.5], [-0.92, 0.28, -1.5],
      [0.70, 1.00, 0.45], [-0.70, 1.00, 0.45], [0.72, 1.02, -2.05], [-0.72, 1.02, -2.05], [0.72, 1.02, -0.8], [-0.72, 1.02, -0.8],
      [0.28, -0.36, 1.05], [-0.28, -0.36, 1.05], [0.28, -0.36, 0.3], [-0.28, -0.36, 0.3],
      [0.28, -0.36, -0.45], [-0.28, -0.36, -0.45], [0.28, -0.36, -1.15], [-0.28, -0.36, -1.15],
    ],
    // Bumper-height points: how far the body reaches against tree trunks.
    perimeter: [
      [0.85, 0, 2.12], [0, 0, 2.15], [-0.85, 0, 2.12], [0.92, 0, 0.7], [-0.92, 0, 0.7],
      [0.92, 0, -0.9], [-0.92, 0, -0.9], [0.85, 0, -2.18], [0, 0, -2.2], [-0.85, 0, -2.18],
    ],
    // Bottom of six columns of the hull, used for buoyancy and drag when wading.
    floats: [[0.5, -0.34, 1.4], [-0.5, -0.34, 1.4], [0.5, -0.34, 0], [-0.5, -0.34, 0], [0.5, -0.34, -1.4], [-0.5, -0.34, -1.4]],
    floatArea: 1.2, floatHeight: 0.9, floatLeak: 0.35,
  },

  track: 1.60,

  // Solid axles. Each is its own rigid body, held by a three-link and a Panhard rod (stiff rubber bushings),
  // and carried by two coil-over struts. z and y: where the axle sits under the centre of gravity.
  // Link rows: chassis point (x, y, and z measured from the axle), then axle-local point (x, y, z).
  // The lower links slope just enough to cancel the roll steer that prop-shaft torque would otherwise cause.
  axles: [
    {
      name: 'front', z: 1.32, y: -0.49, steer: true,
      mass: 185, ix: 4.0, iy: 62, iz: 62,
      springX: 0.50, springBy: 0.08, springLen: 0.36,
      k: 34800, cBump: 2100, cReb: 5600,
      bumpTravel: 0.105, droopTravel: 0.135,
      kArb: 16000, cArb: 350,
      links: [
        [0.38, -0.532, -0.95, 0.42, -0.06, 0],
        [-0.38, -0.532, -0.95, -0.42, -0.06, 0],
        [0, -0.25, -0.80, 0, 0.22, 0],
        [0.45, -0.40, 0.12, -0.45, 0.05, 0.12],
      ],
      // The diff housing, then the axle tubes, a point every 10 to 13 cm from wheel to wheel.
      ground: [
        [0.22, -0.20, 0], [0.55, -0.10, 0], [-0.55, -0.10, 0],
        [0.10, -0.17, 0], [0.34, -0.17, 0], [0.45, -0.10, 0], [-0.03, -0.10, 0], [-0.16, -0.10, 0], [-0.29, -0.10, 0], [-0.42, -0.10, 0],
      ],
    },
    {
      name: 'rear', z: -1.43, y: -0.49, steer: false,
      mass: 175, ix: 4.0, iy: 60, iz: 60,
      springX: 0.50, springBy: 0.08, springLen: 0.36,
      k: 39400, cBump: 2200, cReb: 5800,
      bumpTravel: 0.105, droopTravel: 0.135,
      kArb: 4600, cArb: 230,
      links: [
        [0.40, -0.53, 0.95, 0.45, -0.06, 0],
        [-0.40, -0.53, 0.95, -0.45, -0.06, 0],
        [0, -0.24, 0.80, 0, 0.22, 0],
        [-0.45, -0.40, -0.12, 0.45, 0.05, -0.12],
      ],
      ground: [
        [0, -0.21, 0], [0.55, -0.10, 0], [-0.55, -0.10, 0],
        [0.13, -0.18, 0], [-0.13, -0.18, 0], [0.27, -0.10, 0], [-0.27, -0.10, 0], [0.41, -0.10, 0], [-0.41, -0.10, 0],
      ],
    },
  ],
  linkK: 3.0e6, linkC: 1.2e4,
  // Dampers are digressive (the slope drops past the knee speed) and much firmer in rebound than in bump,
  // like a real off-road damper: about 0.9 kN in bump and 2.9 kN in rebound at 0.52 m/s.
  // stopReturn: share of its force a crushed bump stop gives back on the way out (rubber and foam soak up the rest).
  strut: {
    knee: 0.35, highSpeed: 0.5, rebKnee: 0.5, rebHighSpeed: 0.7,
    kBump: 60000, kBump2: 3.0e6, cBumpStop: 6000, stopReturn: 0.4, hardAt: 0.06, kHard: 2.0e6, cHard: 20000,
    kDroop: 2.5e5, cDroop: 4000,
  },

  tire: {
    model: 'brush',              // how the tread turns slip into grip: one of the models in tyres.js
    radius: 0.41, width: 0.28,
    k: 255000, c: 2200,          // radial stiffness and damping at road pressure
    kRim: 9.0e5, cRim: 9000, rimAt: 0.14,    // the rim bottoms out on the ground past this deflection
    N0: 5650,                    // reference load for load sensitivity
    relaxX: 0.14, relaxY: 0.45,  // relaxation lengths
    shearDamp: 1.5,              // carcass shear damping per newton of load, fades out with rolling speed
    inertia: 3.6,                // wheel, tyre, brake disc and half shaft
    airedK: 0.62, airedCa: 0.85,
  },

  brakes: { front: 3850, rear: 2350, hand: 2900 },   // maximum torque per wheel, N·m
  steer: { max: 0.62, rate: 1.7, grip: 21 },         // lock at speed is limited to about 0.78 g of cornering demand

  engine: {
    inertia: 0.22,
    idle: 750, limit: 5600,
    // 4.0 litre petrol V8: rpm, N·m at full throttle
    curve: [[0, 120], [500, 220], [1000, 285], [1500, 320], [2000, 342], [2500, 356], [3000, 362], [3500, 358], [4000, 345], [4500, 322], [5000, 288], [5500, 245], [6000, 190], [7000, 60]],
    fricA: 28, fricB: 0.016,      // closed-throttle drag: fricA + fricB * rpm
    idleKp: 0.012, idleKi: 0.06,
  },
  converter: { k0: 0.0049, tr0: 1.95, coupling: 0.86, inertia: 0.08, lockCap: 900 },
  gears: [3.52, 2.04, 1.40, 1.00, 0.72],
  reverse: 3.22,
  final: 4.10,
  low: 2.72,

  body: { k: 2.0e5, c: 9000, kt: 1.5e5, ct: 2000, mu: 0.5 },   // shell-to-ground contact
  // The body and a wheel against a tree trunk: stiffness, damping, friction, and the most it can push, N. On the way out each gives
  // the share `back` of its push, less the faster it goes, and nothing from `free` m/s on.
  trees: { k: 6.0e5, c: 1.5e4, mu: 0.4, most: 5.0e5, back: 0.3, free: 1 },
  wheelTrees: { k: 1.2e6, c: 1.5e4, mu: 0.3, most: 2.5e5, back: 0.3, free: 1 },
  // What its parts stand before they wear (damage.js): a load counts above `from`, N, and `takes`, N s, of that break the part.
  tough: {
    wheel: { from: 6.5e4, takes: 3200 },       // the ground or a tree against a wheel
    spring: { from: 1.15e5, takes: 1200 },      // the spring on its bump stop, or the tyre in its arch
    steering: { from: 3.5e4, takes: 2000 },    // a front wheel pushed across or back
    engine: { from: 4.5e4, takes: 18000 },      // the nose against anything
    body: { from: 3.2e4, takes: 22000 },       // the body against anything, but for what its frame bears from below
  },
  arch: { k: 3.0e6, c: 2.0e4, back: 0.15 },                     // a tyre against its wheel arch. back: the share of its push it gives on the way out
};

// Three values of the stock truck were set by hand when it was tuned, and differ from what buildVehicle would
// derive in the third digit: the height of the axles at rest, the load on each spring, and where the points
// on the tyre sidewalls sit. They are kept so that the truck drives exactly as recorded in test/baseline.json.
// Drop them the next time the baseline is recorded afresh; vehicles built from files never get them.
export const STOCK_TYPED = { axleHeight: 0.389, loads: [4846, 4474], sidewall: [0.13, 0.21] };

/** The stock truck, ready for the physics. */
export const VEHICLE = buildVehicle(STOCK, ENV, STOCK_TYPED);

// levels: steps of wear a ground point can hold. gauge: the ruts are one wheel track of the stock truck apart.
// fade: the ruts of a road that ends in the open run out over this many metres.
export const RUT = { levels: 31, gauge: 1.60, fade: 2.5 };
