// The view that fits a vehicle: drawn from its model when it names one, else from the built-in shapes.

import { TruckView } from './truck.js';
import { ModelView } from './modelView.js';
import { loadModel } from './models.js';

/**
 * A view of `vehicle`, added to `target` (the scene, or a group). Resolves { view, error }: `error` says, in
 * words, why a model was not used, and the truck is then drawn from the built-in shapes.
 */
export async function vehicleView(target, vehicle) {
  if (vehicle.cfg.model) {
    try { return { view: new ModelView(target, vehicle, await loadModel(vehicle.cfg.model)), error: '' }; }
    catch (e) { console.warn('Model not used:', e); return { view: new TruckView(target, vehicle), error: `${e instanceof Error ? e.message : 'The model could not be loaded.'} The truck is drawn from the built-in shapes instead.` }; }
  }
  return { view: new TruckView(target, vehicle), error: '' };
}
