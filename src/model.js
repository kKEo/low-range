// Model files: reading and writing a binary glTF (.glb), and what the simulator needs to know of one without
// drawing it. No three.js and no browser here, so the tools and the bench read models under Node.
//
// A vehicle model is laid out in chassis coordinates with the truck at rest: +X left, +Y up, +Z forward,
// metres, the sprung centre of gravity at the origin. glTF's own axes are the same, so nothing is turned.
// The rig finds its parts by name:
//   body                      everything that moves with the chassis
//   axle_front, axle_rear     each axle housing, with its origin at the axle's centre
//   wheel_0 .. wheel_3        front left, front right, rear left, rear right, each about its own centre
// and the physics takes its contact points from empties (nodes with nothing to draw) named
//   hull_*        points of the body shell that can touch the ground
//   perimeter_*   bumper-height points tested against tree trunks
//   float_*       the bottoms of the columns that carry the body when wading
// in the order of their names. A model without them keeps the points of the vehicle it is used on.

const MAGIC = 0x46546c67, JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;   // 'glTF', 'JSON', 'BIN'
export const RIG = { body: 'body', axles: ['axle_front', 'axle_rear'], wheels: ['wheel_0', 'wheel_1', 'wheel_2', 'wheel_3'] };
/** What a model may weigh: drawing, not physics, is what a phone runs out of. */
export const BUDGET = { bytes: 3 * 1024 * 1024, triangles: 60000 };
const NOT_MODEL = 'This is not a binary glTF model (.glb). Export the model as "glTF Binary (.glb)".';
const DAMAGED = 'The model file is cut short or damaged. Export it again.';

/** Split a .glb into its JSON part and its binary part. Throws an Error that says what to do. */
export function readGlb(buffer) {
  const buf = buffer instanceof ArrayBuffer ? buffer : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  if (buf.byteLength < 20) throw new Error(NOT_MODEL);
  const view = new DataView(buf);
  if (view.getUint32(0, true) !== MAGIC) throw new Error(NOT_MODEL);
  if (view.getUint32(4, true) !== 2) throw new Error('The model is glTF version 1. Export it as glTF 2.0.');
  let json = null, bin = null;
  for (let o = 12; o + 8 <= buf.byteLength;) {
    const len = view.getUint32(o, true), type = view.getUint32(o + 4, true);
    if (o + 8 + len > buf.byteLength) throw new Error(DAMAGED);
    if (type === JSON_CHUNK) { try { json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, o + 8, len))); } catch { throw new Error(DAMAGED); } }
    else if (type === BIN_CHUNK && !bin) bin = new Uint8Array(buf, o + 8, len);
    o += 8 + len + ((4 - (len & 3)) & 3);
  }
  if (!json || !json.asset) throw new Error(DAMAGED);
  return { json, bin };
}

/** Put a glTF's JSON and its one binary buffer together as a .glb. */
export function writeGlb(json, bin) {
  const pad = (n) => (4 - (n & 3)) & 3, text = new TextEncoder().encode(JSON.stringify(json));
  const jl = text.length + pad(text.length), bl = bin.length + pad(bin.length), out = new ArrayBuffer(12 + 8 + jl + 8 + bl), view = new DataView(out), bytes = new Uint8Array(out);
  view.setUint32(0, MAGIC, true); view.setUint32(4, 2, true); view.setUint32(8, out.byteLength, true);
  view.setUint32(12, jl, true); view.setUint32(16, JSON_CHUNK, true); bytes.fill(0x20, 20, 20 + jl); bytes.set(text, 20);
  view.setUint32(20 + jl, bl, true); view.setUint32(24 + jl, BIN_CHUNK, true); bytes.set(bin, 28 + jl);
  return out;
}

// 4 x 4 matrices as glTF writes them: 16 numbers, column by column.
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
function local(node) {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) return node.matrix;
  const [x, y, z, w] = node.rotation || [0, 0, 0, 1], [sx, sy, sz] = node.scale || [1, 1, 1], [tx, ty, tz] = node.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + w * z) * sx, 2 * (x * z - w * y) * sx, 0, 2 * (x * y - w * z) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + w * x) * sy, 0,
    2 * (x * z + w * y) * sz, 2 * (y * z - w * x) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
}

/**
 * What a model holds, from its JSON part: where each named node sits ({ name: [x, y, z] }, in the model's own
 * space), how many triangles it draws, and how many meshes, materials and pictures it has.
 */
export function modelInfo(json) {
  const nodes = json.nodes || [], meshes = json.meshes || [], accessors = json.accessors || [], at = {}, names = [];
  let triangles = 0;
  const visit = (i, parent, depth) => {
    const n = nodes[i];
    if (!n || depth > 32) return;
    const m = mul(parent, local(n));
    if (typeof n.name === 'string' && n.name) { names.push(n.name); if (!(n.name in at)) at[n.name] = [m[12], m[13], m[14]]; }
    const mesh = meshes[n.mesh];
    if (mesh) for (const p of mesh.primitives || []) { const a = accessors[p.indices !== undefined ? p.indices : p.attributes && p.attributes.POSITION]; if (a && (p.mode === undefined || p.mode === 4)) triangles += Math.floor(a.count / 3); }
    for (const c of n.children || []) visit(c, m, depth + 1);
  };
  const scene = (json.scenes || [])[json.scene || 0];
  for (const i of scene ? scene.nodes || [] : nodes.map((_, k) => k)) visit(i, IDENTITY, 0);
  return { at, names, triangles, meshes: meshes.length, materials: (json.materials || []).map((m) => m.name || ''), images: (json.images || []).length };
}

/** The contact points a model carries, each list in the order of its names; null for a list it does not have. */
export function modelPoints(info) {
  const list = (prefix) => { const names = info.names.filter((n) => n.startsWith(prefix)).sort(); return names.length ? names.map((n) => info.at[n].slice()) : null; };
  return { hull: list('hull_'), perimeter: list('perimeter_'), floats: list('float_') };
}

/** Is the model within the budget? Returns what is over, in words. */
export function modelFaults(info, bytes) {
  const faults = [], kb = (n) => `${(n / 1024).toFixed(0)} KB`;
  if (bytes > BUDGET.bytes) faults.push(`the file is ${kb(bytes)}, over the limit of ${kb(BUDGET.bytes)}: reduce its pictures, or its detail`);
  if (info.triangles > BUDGET.triangles) faults.push(`it draws ${info.triangles} triangles, over the limit of ${BUDGET.triangles}: simplify the mesh`);
  return faults;
}

/** Does the model fit a vehicle? `spec` is the vehicle's spec. Returns what does not, in words. */
export function rigFaults(info, spec) {
  const faults = [], need = [RIG.body, ...RIG.axles, ...RIG.wheels], missing = need.filter((n) => !(n in info.at));
  if (missing.length) return [`it has no part named ${missing.map((n) => `"${n}"`).join(', ')}: name the parts of the model ${need.join(', ')}`];
  const off = (name, want) => { const p = info.at[name], d = Math.hypot(p[0] - want[0], p[1] - want[1], p[2] - want[2]); if (d > 0.03) faults.push(`its "${name}" sits at ${p.map((v) => v.toFixed(2)).join(', ')} but the vehicle's is at ${want.map((v) => v.toFixed(2)).join(', ')}: move the part, or change the vehicle's axles and track to match the model`); };
  off(RIG.body, [0, 0, 0]);
  spec.axles.forEach((a, i) => { off(RIG.axles[i], [0, a.y, a.z]); for (const s of [0, 1]) off(RIG.wheels[i * 2 + s], [(s ? -1 : 1) * spec.track / 2, a.y, a.z]); });
  return faults.slice(0, 3);
}
