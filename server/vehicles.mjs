// The vehicles as the game server uses them. Unlike the dev server's (tools/vehicles.mjs) each file is read once: the
// server may run for months, and every import of a changed address stays in memory for good.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkVehicle, resolveVehicle, stockVehicle, STOCK_ID } from '../src/vehicles.js';
import { readModel } from '../tools/models.mjs';

const KEPT = 64;

export class Vehicles {
  constructor(root) { this.root = root; this.cfgs = new Map(); }

  async _raw(id) { return (await import(pathToFileURL(path.join(this.root, 'vehicles', `${id}.js`)).href)).default; }

  /** The config of a vehicle with its upgrades. Throws for a vehicle there is not. */
  async cfg(id, kit = '') {
    const key = `${id} ${kit}`;
    let c = this.cfgs.get(key);
    if (!c) {
      if (id === STOCK_ID) c = stockVehicle(kit).cfg;
      else c = (await resolveVehicle(checkVehicle(await this._raw(id)), (base) => this._raw(base), undefined, [], (model) => readModel(this.root, model), kit)).cfg;
    } else this.cfgs.delete(key);
    this.cfgs.set(key, c);   // the one used last is the last to go
    if (this.cfgs.size > KEPT) this.cfgs.delete(this.cfgs.keys().next().value);
    return c;
  }
}
