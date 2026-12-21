// A Low Range vehicle. It starts from "base" and changes the values under "overrides", which have the shape of
// the spec in src/physics/config.js. Everything else follows: the spring preload for its weight, its ride
// height, and where the body sits over its axles. After adding or renaming a vehicle file, run "make vehicles".
export default {
  format: 'low-range-vehicle',
  version: 1,
  id: 'swb',
  name: 'Short wheelbase',
  tip: 'Two-door truck, 40 cm shorter between the axles and 250 kg lighter. Turns tighter and clears crests the long one grounds on; it has a rear locker only.',
  order: 1,
  base: 'stock',
  paint: '#55693b',
  overrides: {
    // Sprung mass and its inertia about X (pitch), Y (yaw) and Z (roll): the stock values scaled by mass, and by length squared for pitch and yaw.
    chassis: { mass: 1650, ix: 1820, iy: 1950, iz: 665 },
    // z: where each axle sits from the centre of gravity. 2.35 m apart, against 2.75 m.
    // Softer springs and dampers, in step with the lighter load, keep the ride frequency of the long truck.
    axles: [
      { z: 1.14, k: 29900, cBump: 1800, cReb: 4800 },
      { z: -1.21, k: 34600, cBump: 1900, cReb: 5000 },
    ],
    features: { lockers: ['rear'] },
  },
};
