// The stock truck, drawn from a model instead of from the shapes built into the simulator. "model" names a file
// in models/: the rig pins its body, axles and wheels to the physics, and the body's contact points are read
// from the model's hull_*, perimeter_* and float_* empties. models/truck.glb is written by "make built-in-models";
// swap in a model of your own with the same part names (see src/model.js) to change how the truck looks.
export default {
  format: 'low-range-vehicle',
  version: 1,
  id: 'truck-model',
  name: 'Low Range, from a model',
  tip: 'The stock truck drawn from models/truck.glb through the rig. It should look and drive like the built-in one.',
  order: 2,
  base: 'stock',
  model: 'truck',
};
