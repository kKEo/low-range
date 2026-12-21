// All physical parameters of the simulator live here, in SI units.
// Frame: +X left, +Y up, +Z forward. Chassis coordinates are relative to the sprung-mass centre of gravity.

// The ground itself (surfaces, ruts, water and mud) is described in ../surfaces.js.

// The world the truck drives in.
export const ENV = {
  gravity: 9.81,
  airDensity: 1.2,   // kg/m³
  substep: 1 / 1000, // the fixed step of the simulation, seconds
};

const FRONT_Z = 1.32, REAR_Z = -1.43, AXLE_Y = -0.49;

export const VEHICLE = {
  // Sprung mass (body, frame, engine, gearbox, people, fuel and kit). With the axles the truck weighs 2260 kg.
  chassis: {
    mass: 1900, ix: 2870, iy: 3070, iz: 765,   // inertia about X (pitch), Y (yaw), Z (roll)
    cdA: 1.25,
    // Points of the body shell that can touch the ground.
    hull: [
      [0.55, -0.36, 1.05], [-0.55, -0.36, 1.05], [0.55, -0.36, 0.3], [-0.55, -0.36, 0.3],
      [0.55, -0.36, -0.45], [-0.55, -0.36, -0.45], [0.55, -0.36, -1.15], [-0.55, -0.36, -1.15],
      [0, -0.35, 0.75], [0, -0.37, -0.1], [0, -0.35, -0.95],
      [0.88, -0.30, 0.45], [-0.88, -0.30, 0.45], [0.88, -0.30, -0.6], [-0.88, -0.30, -0.6],
      [0.80, -0.24, 2.10], [-0.80, -0.24, 2.10], [0, -0.26, 2.14], [0.80, 0.10, 2.12], [-0.80, 0.10, 2.12],
      [0.80, -0.22, -2.16], [-0.80, -0.22, -2.16], [0, -0.22, -2.20], [0.82, 0.20, -2.18], [-0.82, 0.20, -2.18],
      [0.82, 0.30, 1.95], [-0.82, 0.30, 1.95], [0.92, 0.28, 0.6], [-0.92, 0.28, 0.6], [0.92, 0.28, -1.5], [-0.92, 0.28, -1.5],
      [0.70, 1.00, 0.45], [-0.70, 1.00, 0.45], [0.72, 1.02, -2.05], [-0.72, 1.02, -2.05], [0.72, 1.02, -0.8], [-0.72, 1.02, -0.8],
    ],
    // Bumper-height points tested against tree trunks.
    perimeter: [
      [0.85, 0, 2.12], [0, 0, 2.15], [-0.85, 0, 2.12], [0.92, 0, 0.7], [-0.92, 0, 0.7],
      [0.92, 0, -0.9], [-0.92, 0, -0.9], [0.85, 0, -2.18], [0, 0, -2.2], [-0.85, 0, -2.18],
    ],
    // Bottom of six columns of the hull, used for buoyancy and drag when wading.
    floats: [[0.5, -0.34, 1.4], [-0.5, -0.34, 1.4], [0.5, -0.34, 0], [-0.5, -0.34, 0], [0.5, -0.34, -1.4], [-0.5, -0.34, -1.4]],
    floatArea: 1.2, floatHeight: 0.9, floatLeak: 0.35,
  },

  track: 1.60,
  wheelbase: FRONT_Z - REAR_Z,
  rideHeight: 0.389 - AXLE_Y,   // height of the sprung centre of gravity above flat ground at rest

  // Solid axles. Each is its own rigid body, held by a three-link and a Panhard rod (stiff rubber bushings),
  // and carried by two coil-over struts. Link rows: chassis point (x, y, z), then axle-local point (x, y, z).
  // The lower links slope just enough to cancel the roll steer that prop-shaft torque would otherwise cause.
  axles: [
    {
      name: 'front', z: FRONT_Z, y: AXLE_Y, steer: true,
      mass: 185, ix: 4.0, iy: 62, iz: 62,
      springX: 0.50, springBy: 0.08, springLen: 0.36,
      k: 34800, load: 4846, cBump: 2100, cReb: 5600,
      bumpTravel: 0.105, droopTravel: 0.135,
      kArb: 16000, cArb: 350,
      links: [
        [0.38, -0.532, FRONT_Z - 0.95, 0.42, -0.06, 0],
        [-0.38, -0.532, FRONT_Z - 0.95, -0.42, -0.06, 0],
        [0, -0.25, FRONT_Z - 0.80, 0, 0.22, 0],
        [0.45, -0.40, FRONT_Z + 0.12, -0.45, 0.05, 0.12],
      ],
      ground: [[0.22, -0.20, 0], [0.55, -0.10, 0], [-0.55, -0.10, 0]],   // diff housing, axle tubes
    },
    {
      name: 'rear', z: REAR_Z, y: AXLE_Y, steer: false,
      mass: 175, ix: 4.0, iy: 60, iz: 60,
      springX: 0.50, springBy: 0.08, springLen: 0.36,
      k: 39400, load: 4474, cBump: 2200, cReb: 5800,
      bumpTravel: 0.105, droopTravel: 0.135,
      kArb: 4600, cArb: 230,
      links: [
        [0.40, -0.53, REAR_Z + 0.95, 0.45, -0.06, 0],
        [-0.40, -0.53, REAR_Z + 0.95, -0.45, -0.06, 0],
        [0, -0.24, REAR_Z + 0.80, 0, 0.22, 0],
        [-0.45, -0.40, REAR_Z - 0.12, 0.45, 0.05, -0.12],
      ],
      ground: [[0, -0.21, 0], [0.55, -0.10, 0], [-0.55, -0.10, 0]],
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
  trees: { k: 6.0e5, c: 1.5e4, mu: 0.4 },                      // bumper against a tree trunk: stiffness, damping, friction
};

// levels: steps of wear a ground point can hold. gauge: the ruts are one wheel track apart.
// fade: the ruts of a road that ends in the open run out over this many metres.
export const RUT = { levels: 31, gauge: VEHICLE.track, fade: 2.5 };

// Sidewall points: four on the outer face of each wheel, so a truck on its side rests on its tyres and body.
for (const a of VEHICLE.axles) {
  for (const s of [1, -1]) {
    for (const [y, z] of [[0.21, 0.21], [0.21, -0.21], [-0.21, 0.21], [-0.21, -0.21]]) a.ground.push([s * (VEHICLE.track / 2 + 0.13), y, z]);
  }
}
