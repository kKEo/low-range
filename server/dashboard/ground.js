// Makes the ground of a track and paints it from above, in a thread of its own, so that the page can be used while it works: the
// open world takes some seconds. The ground is the game's own (terrain.js, lab.js), and so are its colours (surfaces.js). map.js starts
// one of these for each ground and puts the ways on top.
//
//   in    { kind: 'world' } or { def: the lab file, as the question `ground` gives it }
//   out   { progress: 0 … 1 }, then { ground } or { error }
//         ground: { image, size (metres), n (squares along an edge), floor, floors, zones: [{ name, x, z, goal: [x, z, radius] or null, at }], lab }
//         image is n × n, as map.js lays it: +X to the left and +Z up, as in the editor. floors[floor[iz * n + ix]] is the name of what one drives on there
import { Terrain } from './src/terrain.js';
import { checkLab, buildLab } from './src/lab.js';
import { GROUND_SURFACES as SURFACES, SURFACES as ALL } from './src/surfaces.js';
import { PROPS } from './src/props.js';
import { RUT } from './src/physics/config.js';
import { mudBelow } from './src/rutMud.js';
import { dugDepth } from './src/terrainEdit.js';

const FLOORS = [...SURFACES.map((s) => s.name), 'Water', 'Standing mud'], WATER = SURFACES.length, MUD = WATER + 1;
const mix = ([a, b]) => [16, 8, 0].map((s) => (((a >> s) & 255) + ((b >> s) & 255)) / 2);
const TONES = SURFACES.map((s) => mix(s.tones)), WORN = SURFACES.map((s) => mix(s.rutTones)), WET = [46, 74, 78], PIT = WORN[SURFACES.findIndex((s) => s.id === 'mud')];
const TREE = [38, 48, 30], LYING = PROPS.map((p) => (p.lies ? mix(ALL.find((s) => s.id === p.of).tones).map((c) => c * 1.15) : null));   // a rock or a log, in the colour of what it is made of
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function paint(t) {
  const { n, nv, cell, half, heights: H, surf, mud } = t, pixels = new Uint8ClampedArray(4 * n * n), floor = new Uint8Array(n * n);
  // Two reliefs: the lumps a wheel feels, and the hills, which a slope over a few metres shows better. Light comes from the upper left.
  const far = Math.max(2, Math.round((t.size > 300 ? 6 : 1.5) / cell)), slope = (i, step, room, by) => { const a = room >= by ? by : 0, b = n - room >= by ? by : 0; return a + b ? (H[i + b * step] - H[i - a * step]) / ((a + b) * cell) : 0; };
  for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
    const i = iz * nv + ix, s = surf[i] & 7, worn = (surf[i] >> 3) / RUT.levels; let [r, g, b] = TONES[s], on = s;
    if (worn) { const w = WORN[s]; r += (w[0] - r) * worn; g += (w[1] - g) * worn; b += (w[2] - b) * worn; }
    if (mud[i] && dugDepth(t, i) > mudBelow(mud[i])) { [r, g, b] = PIT; on = MUD; }
    const level = t.pooled && t.pooled[i] ? t.poolY[t.pooled[i]] : t.waterY;
    if (H[i] < level) { const deep = clamp((level - H[i]) / 1.5, 0, 1); [r, g, b] = WET.map((c) => c * (1.15 - 0.5 * deep)); on = WATER; }
    const near = slope(i, 1, ix, 1) * 0.6 + slope(i, nv, iz, 1) * 0.8, wide = slope(i, 1, ix, far) * 0.6 + slope(i, nv, iz, far) * 0.8, light = on === WATER ? 1 : clamp(1 - 0.55 * near - 0.75 * wide, 0.35, 1.7);
    const o = 4 * ((n - 1 - iz) * n + (n - 1 - ix));
    pixels[o] = r * light; pixels[o + 1] = g * light; pixels[o + 2] = b * light; pixels[o + 3] = 255; floor[iz * n + ix] = on;
  }
  /** Something round that lies on the ground: each square in it goes to put(its place in the picture, its place in floor). */
  const round = (x, z, rx, rz, put) => {
    for (let iz = Math.max(0, Math.ceil((z - rz + half) / cell)); iz <= Math.min(n - 1, (z + rz + half) / cell); iz++) for (let ix = Math.max(0, Math.ceil((x - rx + half) / cell)); ix <= Math.min(n - 1, (x + rx + half) / cell); ix++) {
      const a = (ix * cell - half - x) / rx, b = (iz * cell - half - z) / rz;
      if (a * a + b * b < 1) put(4 * ((n - 1 - iz) * n + (n - 1 - ix)), iz * n + ix, iz * nv + ix);
    }
  };
  for (const p of t.mudPits) round(p.x, p.z, p.rx, p.rz, (o, f, i) => { if (H[i] < p.y) { pixels.set(PIT, o); floor[f] = MUD; } });
  for (const p of t.trees) {
    if (LYING[p.kind]) { if (p.r > cell) round(p.x, p.z, p.r, p.r, (o, f, i) => { const l = t.lyingAt((i % nv) * cell - half, Math.floor(i / nv) * cell - half); if (l) pixels.set(LYING[l.kind], o); }); else round(p.x, p.z, cell, cell, (o) => pixels.set(LYING[p.kind], o)); continue; }
    const r = Math.max(cell, Math.min(2, (p.h || 1) * 0.16)); round(p.x, p.z, r, r, (o) => { for (let c = 0; c < 3; c++) pixels[o + c] = 0.35 * pixels[o + c] + 0.65 * TREE[c]; });
  }
  return { pixels, floor };
}

self.onmessage = async ({ data }) => {
  try {
    let terrain;
    if (data.def) ({ terrain } = await buildLab(checkLab(data.def))); else { terrain = new Terrain(); await terrain.generate((f) => self.postMessage({ progress: 0.9 * f })); }
    const { pixels, floor } = paint(terrain), { n, size } = terrain, image = await createImageBitmap(new ImageData(pixels, n, n));
    const zones = terrain.zones.map((z) => ({ name: z.name, x: z.x, z: z.z, goal: z.goal || null, at: z.at || null }));
    self.postMessage({ ground: { image, size, n, floor, floors: FLOORS, zones, lab: !!terrain.lab } }, [image, floor.buffer]);
  } catch (e) { self.postMessage({ error: String(e?.message ?? e) }); }
};
