// Writes the stock truck out as a model, models/truck.glb: the shapes the simulator draws it from, as the
// named parts a rig needs, with the body's contact points as empties. It shows what a vehicle model must
// hold, and it is the check that a model loaded through the rig looks and drives like the built-in truck.
// Run: node tools/make-model.mjs     (or: make truck-model)
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from '../vendor/three.module.js';
import { truckPieces } from '../src/render/truck.js';
import { STOCK, VEHICLE } from '../src/physics/config.js';
import { writeGlb, RIG } from '../src/model.js';
import { ROOT } from './labs.mjs';

/** A glTF being put together: one buffer, and the lists that point into it. */
class Gltf {
  constructor() {
    this.json = { asset: { version: '2.0', generator: 'Low Range tools/make-model.mjs' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }] };
    this.chunks = []; this.length = 0; this.byName = new Map();
  }

  view(bytes, target) {
    const pad = (4 - (this.length & 3)) & 3;
    if (pad) { this.chunks.push(new Uint8Array(pad)); this.length += pad; }
    this.json.bufferViews.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.byteLength, target });
    this.chunks.push(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)); this.length += bytes.byteLength;
    return this.json.bufferViews.length - 1;
  }

  accessor(array, type, extra = {}) {
    const index = array instanceof Uint16Array || array instanceof Uint32Array;
    this.json.accessors.push({ bufferView: this.view(array, index ? 34963 : 34962), componentType: array instanceof Uint16Array ? 5123 : array instanceof Uint32Array ? 5125 : 5126, count: array.length / (type === 'VEC3' ? 3 : 1), type, ...extra });
    return this.json.accessors.length - 1;
  }

  /** A material by the name of its look. A colour given here is the piece's own; without one the vertices carry the colours. */
  material(name, look, colour) {
    if (this.byName.has(name)) return this.byName.get(name);
    const lin = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
    const base = colour !== undefined ? colour : look.color;
    const m = { name, pbrMetallicRoughness: { baseColorFactor: base !== undefined ? [...lin(base), 1] : [1, 1, 1, 1], metallicFactor: look.metalness ?? 0, roughnessFactor: look.roughness ?? 1 } };
    if (look.emissive !== undefined) m.emissiveFactor = lin(look.emissive, look.emissiveIntensity ?? 1);
    if (look.doubleSided) m.doubleSided = true;
    this.json.materials.push(m); this.byName.set(name, this.json.materials.length - 1);
    return this.json.materials.length - 1;
  }

  /** One piece as a primitive. Corners that are the same in place, direction and colour are written once. */
  primitive({ name, geo, look, colour }) {
    const P = geo.attributes.position.array, N = geo.attributes.normal.array, C = colour === undefined && look.vertexColors && geo.attributes.color ? geo.attributes.color.array : null;
    const seen = new Map(), pos = [], nor = [], col = [], idx = [], r = (v) => Math.round(v * 1e5);
    for (let i = 0; i < P.length; i += 3) {
      const key = `${r(P[i])},${r(P[i + 1])},${r(P[i + 2])},${r(N[i])},${r(N[i + 1])},${r(N[i + 2])}${C ? `,${r(C[i])},${r(C[i + 1])},${r(C[i + 2])}` : ''}`;
      let k = seen.get(key);
      if (k === undefined) { k = pos.length / 3; seen.set(key, k); pos.push(P[i], P[i + 1], P[i + 2]); nor.push(N[i], N[i + 1], N[i + 2]); if (C) col.push(C[i], C[i + 1], C[i + 2]); }
      idx.push(k);
    }
    const p = new Float32Array(pos), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i++) { min[i % 3] = Math.min(min[i % 3], p[i]); max[i % 3] = Math.max(max[i % 3], p[i]); }
    const attributes = { POSITION: this.accessor(p, 'VEC3', { min, max }), NORMAL: this.accessor(new Float32Array(nor), 'VEC3') };
    if (C) attributes.COLOR_0 = this.accessor(new Float32Array(col), 'VEC3');
    return { attributes, indices: this.accessor(pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 'SCALAR'), material: this.material(name, look, colour) };
  }

  mesh(name, pieces) { this.json.meshes.push({ name, primitives: pieces.map((p) => this.primitive(p)) }); return this.json.meshes.length - 1; }
  node(n, parent = null) { this.json.nodes.push(n); const i = this.json.nodes.length - 1; if (parent === null) this.json.scenes[0].nodes.push(i); else (this.json.nodes[parent].children ||= []).push(i); return i; }

  glb() {
    const bin = new Uint8Array(this.length); let o = 0;
    for (const c of this.chunks) { bin.set(c, o); o += c.length; }
    this.json.buffers[0].byteLength = bin.length;
    return writeGlb(this.json, bin);
  }
}

/** The stock truck as a .glb, as bytes. */
export function truckModel() {
  const cfg = VEHICLE, pieces = truckPieces(cfg), g = new Gltf(), two = (n) => String(n).padStart(2, '0');
  const body = g.node({ name: RIG.body, mesh: g.mesh('body_mesh', pieces.body) });
  // The contact points of the body, exactly as the spec has them.
  STOCK.chassis.hull.forEach((p, i) => g.node({ name: `hull_${two(i)}`, translation: p }, body));
  STOCK.chassis.perimeter.forEach((p, i) => g.node({ name: `perimeter_${two(i)}`, translation: p }, body));
  STOCK.chassis.floats.forEach((p, i) => g.node({ name: `float_${two(i)}`, translation: p }, body));
  cfg.axles.forEach((a, i) => g.node({ name: RIG.axles[i], translation: [0, a.y, a.z], mesh: g.mesh(`${RIG.axles[i]}_mesh`, [pieces.axles[i]]) }));
  const wheel = g.mesh('wheel_mesh', [pieces.wheel]);
  cfg.axles.forEach((a, i) => [1, -1].forEach((side, s) => {
    const at = { name: RIG.wheels[i * 2 + s], translation: [side * cfg.track / 2, a.y, a.z] };
    if (side > 0) g.node({ ...at, mesh: wheel });
    else g.node({ name: `${at.name}_turned`, rotation: [0, 1, 0, 0], mesh: wheel }, g.node(at));   // the right-hand wheels face the other way
  }));
  return new Uint8Array(g.glb());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const bytes = truckModel(), file = path.join(ROOT, 'models', 'truck.glb');
  await fs.mkdir(path.dirname(file), { recursive: true });
  const old = await fs.readFile(file).catch(() => null);
  if (old && Buffer.compare(old, bytes) === 0) console.log(`kept   models/truck.glb (already as the simulator draws the truck, ${(bytes.length / 1024).toFixed(0)} KB)`);
  else { await fs.writeFile(file, bytes); console.log(`wrote  models/truck.glb  ${(bytes.length / 1024).toFixed(0)} KB`); }
}
