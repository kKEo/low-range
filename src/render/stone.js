// What rocks are made of, drawn: a texture of stone and moss, reckoned here when the first rock is drawn, the material that lays it on,
// and which stone a rock is of, by the country it lies in. None of it changes a shape: a rock is as large as the ground query says
// (../lying.js), and only the light on it and its colour are other ones. No canvas, so the tests run it under Node.

import * as THREE from '../../vendor/three.module.js';
import { SURFACES, SURF } from '../surfaces.js';

const SIZE = 512;
/** How much of a rock one picture covers, metres. A large rock shows more of the picture, not a larger one. */
export const SPAN = 1.25;
/** The pictures, in the order of the texture's layers. Each goes on without a seam. */
export const LAYERS = ['granite', 'sandstone', 'slate', 'cleft', 'moss'];
const layer = (name) => LAYERS.indexOf(name);

// The stones. side, top: the pictures of the faces that look sideways, and of those that look up, for in layers a stone looks different from there.
// tones: its two colours; each rock has one between them. rough: how dull it is, 0 .. 1.
export const STONES = [
  { id: 'granite', side: 'granite', top: 'granite', tones: [0x74736f, 0x9a9892], rough: 0.88 },
  { id: 'sandstone', side: 'sandstone', top: 'cleft', tones: [0xa67c54, 0xc2a078], rough: 0.95 },
  { id: 'slate', side: 'slate', top: 'cleft', tones: [0x55575a, 0x6d6e6c], rough: 0.7 },
];
const STONE = Object.fromEntries(STONES.map((s, i) => [s.id, i]));

// --- the pictures -----------------------------------------------------------------------------------

/** Noise from 0 to 1 that repeats: `across` lumps from side to side and `up` from the lower edge to the upper one, both a power of two. */
function noise(seed, across, up = across) {
  let s = (seed * 2654435761) >>> 0; const out = new Float32Array(SIZE * SIZE), P = new Float32Array(across * up);
  for (let i = 0; i < P.length; i++) P[i] = (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const step = SIZE / across, rise = SIZE / up, soft = (n) => Float32Array.from({ length: n }, (_, i) => { const t = i / n; return t * t * (3 - 2 * t); }), U = soft(step), V = soft(rise);
  for (let y = 0; y < SIZE; y++) {
    const j = y / rise | 0, v = V[y % rise], a = j * across, b = (j + 1) % up * across, row = y * SIZE;
    for (let i = 0; i < across; i++) {
      const n = (i + 1) % across, l = P[a + i] + (P[b + i] - P[a + i]) * v, r = P[a + n] + (P[b + n] - P[a + n]) * v;
      for (let x = 0; x < step; x++) out[row + i * step + x] = l + (r - l) * U[x];
    }
  }
  return out;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), ramp = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** A crack runs where a noise passes its middle: 1 in it, 0 beside it. */
const crack = (n, wide) => 1 - Math.min(1, Math.abs(n - 0.5) / wide);

// Each puts the height h of a point and how light it is, both 0 .. 1 and about 0.5 in the middle. bump: how strongly its heights tell on the light.
let _h = 0, _light = 0, _relief = 0;
const put = (h, light, relief = h) => { _h = h; _light = light; _relief = relief; };   // no list for each of a million points
const PAINT = {
  granite: () => {   // grains of three minerals, worn round, with a few cracks
    const a = noise(11, 8), b = noise(12, 32), c = noise(13, 128), d = noise(14, 256), e = noise(15, 4), f = noise(16, 16);
    return { bump: 5, at: (k) => { const gap = crack(e[k] * 0.7 + f[k] * 0.3, 0.012) * ramp(0.4, 0.6, a[k]), grain = c[k] * 0.6 + d[k] * 0.4; put(0.35 * a[k] + 0.35 * b[k] + 0.3 * grain - 0.5 * gap, 0.5 + 0.22 * (a[k] - 0.5) + 0.75 * (grain - 0.5) - 0.3 * ramp(0.66, 0.74, c[k]) + 0.22 * ramp(0.68, 0.8, d[k]) - 0.35 * gap); } };
  },
  sandstone: () => {   // laid down in bands, some harder than others, with holes worn into them
    const a = noise(21, 2, 16), b = noise(22, 4, 64), c = noise(23, 128), d = noise(24, 16), e = noise(25, 256);
    return { bump: 5, at: (k) => { const hole = ramp(0.74, 0.84, d[k]); put(0.45 * a[k] + 0.25 * b[k] + 0.15 * c[k] + 0.08 * e[k] - 0.3 * hole + 0.05, 0.5 + 0.55 * (a[k] - 0.5) + 0.4 * (b[k] - 0.5) + 0.3 * (e[k] - 0.5) - 0.2 * hole); } };
  },
  slate: () => {   // thin sheets, broken off one behind the other
    const a = noise(31, 4, 32), b = noise(32, 8, 128), c = noise(33, 16, 64), d = noise(34, 128), e = noise(35, 2, 8);
    return { bump: 7, at: (k) => { const sheet = Math.floor((a[k] * 0.6 + e[k] * 0.4) * 9) / 9, gap = crack(b[k], 0.06); put(0.55 * sheet + 0.25 * c[k] + 0.12 * b[k] + 0.06 * d[k] - 0.18 * gap, 0.5 + 0.35 * (sheet - 0.45) + 0.35 * (b[k] - 0.5) + 0.16 * (d[k] - 0.5) - 0.18 * gap); } };
  },
  cleft: () => {   // where a stone has come apart along its layers: nearly even, with steps and cracks
    const a = noise(41, 4), b = noise(42, 16), c = noise(43, 128), d = noise(44, 256), e = noise(45, 8);
    return { bump: 5, at: (k) => { const step = Math.floor((a[k] * 0.75 + b[k] * 0.25) * 6) / 6, gap = crack(e[k] * 0.6 + b[k] * 0.4, 0.014) * ramp(0.45, 0.65, a[k]); put(0.6 * step + 0.2 * b[k] + 0.12 * c[k] - 0.12 * gap, 0.5 + 0.25 * (step - 0.45) + 0.3 * (b[k] - 0.5) + 0.35 * (c[k] - 0.5) + 0.25 * (d[k] - 0.5) - 0.16 * gap); } };
  },
  moss: () => {   // cushions
    const a = noise(51, 8), b = noise(52, 32), c = noise(53, 128), d = noise(54, 256), e = noise(55, 16);
    return { bump: 6, at: (k) => put(0.45 * a[k] + 0.35 * e[k] + 0.2 * b[k], 0.5 + 0.35 * (b[k] - 0.5) + 0.7 * (c[k] - 0.5) + 0.5 * (d[k] - 0.5), 0.3 * b[k] + 0.45 * c[k] + 0.25 * d[k]) };
  },
};

let pictures = null;
/** All pictures, one after the other: for each point how its face leans across and up (127.5: not at all), how light it is, and its height. */
export function stonePictures() {
  if (pictures) return pictures;
  const data = new Uint8Array(SIZE * SIZE * 4 * LAYERS.length), H = new Float32Array(SIZE * SIZE), last = SIZE - 1, byte = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : v * 255 + 0.5 | 0);
  LAYERS.forEach((name, l) => {
    const { at, bump } = PAINT[name](), base = l * SIZE * SIZE * 4;
    for (let k = 0; k < H.length; k++) { at(k); H[k] = _relief; data[base + k * 4 + 2] = byte(_light); data[base + k * 4 + 3] = byte(_h); }
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const row = y * SIZE, i = base + (row + x) * 4, dx = (H[row + (x + 1 & last)] - H[row + (x - 1 & last)]) * bump, dy = (H[(y + 1 & last) * SIZE + x] - H[(y - 1 & last) * SIZE + x]) * bump, long = Math.sqrt(1 + dx * dx + dy * dy);
      data[i] = byte(0.5 - 0.5 * dx / long); data[i + 1] = byte(0.5 - 0.5 * dy / long);
    }
  });
  return pictures = { data, size: SIZE, layers: LAYERS.length };
}

let texture = null;
function stoneTexture() {
  if (texture) return texture;
  const { data, size, layers } = stonePictures();
  texture = new THREE.DataArrayTexture(data, size, size, layers);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.anisotropy = 4; texture.needsUpdate = true;
  return texture;
}

// --- the material -----------------------------------------------------------------------------------

const list = (values) => `(${values.join(', ')})`, floats = (values) => list(values.map((v) => v.toFixed(3)));
const HEAD = `
  varying vec3 vStone, vSoil; varying vec4 vKind; varying mat3 vTurn;   // vStone: the place on the rock, metres, in the rock's own directions; vTurn: from those to the camera's`;

/**
 * The material of every rock; what differs from one to the next is told by attributes of the instance (see dress).
 * grown: with moss, lichen, soil at the foot, and dark where it is wet. light: one look into the texture for a pixel instead of three or four.
 */
export function stoneMaterial({ grown = false, light = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uStone = { value: stoneTexture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aStone; attribute vec3 aSoil;   // which stone, a number of its own, moss (over 0) or lichen (under 0), how high the water stands${HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 across = instanceMatrix[0].xyz, up = instanceMatrix[1].xyz, along = instanceMatrix[2].xyz, big = vec3(length(across), length(up), length(along));
        vStone = position * big; vSoil = aSoil; vTurn = mat3(viewMatrix) * mat3(across / big.x, up / big.y, along / big.z);
        vKind = vec4(aStone.xyz, (instanceMatrix * vec4(position, 1.0)).y - aStone.w);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2DArray uStone;${HEAD}
        const float SIDE[${STONES.length}] = float[]${floats(STONES.map((s) => layer(s.side)))}, TOP[${STONES.length}] = float[]${floats(STONES.map((s) => layer(s.top)))}, DULL[${STONES.length}] = float[]${floats(STONES.map((s) => s.rough))};
        ${grown ? `float speck(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float lumps(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(speck(i), speck(i + vec3(1, 0, 0)), f.x), mix(speck(i + vec3(0, 1, 0)), speck(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(speck(i + vec3(0, 0, 1)), speck(i + vec3(1, 0, 1)), f.x), mix(speck(i + vec3(0, 1, 1)), speck(i + vec3(1, 1, 1)), f.x), f.y), f.z); }` : ''}
        vec4 stoneAt(vec2 p, float layer) { vec4 t = texture(uStone, vec3(p, layer)); t.xy = t.xy * 2.0 - 1.0; return t; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        int kind = int(vKind.x + 0.5); float own = vKind.y${grown ? ', growth = vKind.z' : ''};
        vec3 face = normalize(cross(dFdx(vStone), dFdy(vStone))), share = abs(face);   // which way this face looks, which is the same all over it
        vec3 q = vStone + vec3(0.0, vStone.x * (fract(own * 7.13) - 0.5) * 0.5 + vStone.z * (fract(own * 3.71) - 0.5) * 0.5, 0.0);   // no two lie with their layers the same way
        q = q / ${SPAN.toFixed(2)} + fract(vec3(own * 17.3, own * 5.9, own * 11.1));
        vec4 grain; vec3 lean;   // lean: how the light falls on it otherwise than on the bare face
        ${light ? `
        if (share.y > max(share.x, share.z)) { grain = stoneAt(q.xz, TOP[kind]); lean = vec3(grain.x, 0.0, grain.y); }
        else { grain = stoneAt(share.x > share.z ? q.zy : q.xy, SIDE[kind]); lean = share.x > share.z ? vec3(0.0, grain.y, grain.x) : vec3(grain.xy, 0.0); }` : `
        share *= share; share *= share; share /= share.x + share.y + share.z;
        { vec4 a = stoneAt(q.zy, SIDE[kind]), b = stoneAt(q.xz, TOP[kind]), c = stoneAt(q.xy, SIDE[kind]);
          grain = a * share.x + b * share.y + c * share.z; lean = vec3(0.0, a.y, a.x) * share.x + vec3(b.x, 0.0, b.y) * share.y + vec3(c.xy, 0.0) * share.z; }`}
        diffuseColor.rgb *= 0.45 + 1.1 * grain.z;
        float dull = DULL[kind];
        ${grown ? `
        float settled = lumps(vStone * 3.1 + own * 40.0) * 0.65 + lumps(vStone * 9.0 + own * 90.0) * 0.35;   // where things settle and where not, reckoned in space: laid on from a side it would smear over the others
        { float low = vStone.y - (settled - 0.5) * 0.22 - (grain.w - 0.5) * 0.06;   // soil that rain has thrown up against its foot
          diffuseColor.rgb = mix(diffuseColor.rgb, vSoil * (0.6 + 0.8 * grain.z), 0.7 * (1.0 - smoothstep(-0.02, 0.10, low))); }
        if (growth > 0.0) {   // moss holds on where rain stays: on what looks up, and in the hollows
          float on = smoothstep(0.0, 0.14, 0.75 * face.y + 1.3 * (settled - 0.5) + 0.35 * (0.5 - grain.w) + 0.55 * growth - 0.92);
          ${light ? 'vec4 green = vec4(lean.xz, grain.zw); vec3 soft = lean;' : `vec4 green = stoneAt(1.6 * (share.y > max(share.x, share.z) ? q.xz : share.x > share.z ? q.zy : q.xy), ${layer('moss').toFixed(1)});
          vec3 soft = share.y > max(share.x, share.z) ? vec3(green.x, 0.0, green.y) : share.x > share.z ? vec3(0.0, green.y, green.x) : vec3(green.xy, 0.0);`}
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.028, 0.044, 0.010), vec3(0.130, 0.165, 0.038), green.z) * (0.8 + 0.4 * settled), on);
          lean = mix(lean, soft, on); dull = mix(dull, 1.0, on);
        } else {   // lichen makes small flat spots, here and there many
          float on = smoothstep(0.66, 0.72, lumps(vStone * 21.0 + own * 70.0) * 0.7 + 0.3 * settled + 0.12 * (grain.w - 0.5) + 0.35 * (settled - 0.62)) * -growth;
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.33, 0.34, 0.27), vec3(0.36, 0.25, 0.07), step(0.72, fract(own * 5.3))) * (0.6 + 0.7 * grain.z), 0.7 * on);
        }
        { float wet = 1.0 - smoothstep(0.0, 0.07, vKind.w + (grain.w - 0.5) * 0.06);
          diffuseColor.rgb *= 1.0 - 0.5 * wet; dull = mix(dull, 0.22, wet); }` : ''}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = dull;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + vTurn * lean);');
  };
  m.customProgramCacheKey = () => `stone${grown ? 1 : 0}${light ? 1 : 0}`;
  return m;
}

// --- which stone, and what grows on it --------------------------------------------------------------

const OWN = new THREE.Color(), BASE = SURFACES[SURF.ROCK].tones.map((h) => new THREE.Color(h)), TONES = STONES.map((s) => s.tones.map((h) => new THREE.Color(h)));
const SOILS = SURFACES.map((s) => { const c = new THREE.Color(s.id === 'grass' ? s.rutTones[0] : s.tones[0]); return s.id === 'rock' ? c : c.multiplyScalar(0.8); });   // under grass it is bare soil
const ROUND = Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4) * 10, Math.sin(k * Math.PI / 4) * 10]);

/** A number from 0 to 1 for a place, to the centimetre. By the place and not by the turn: in the editor a rock is turned while it is aimed, and must stay the one it is. */
const place = (x, z) => { let h = Math.imul(Math.round(x * 100), 374761393) + Math.imul(Math.round(z * 100), 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };

/**
 * What the rock `o` (an entry of terrain.trees) is made of and looks like. It goes by the country it lies in, and that by the ground ten metres around it, so
 * that a rock on a trail is of the same stone as those beside it: granite on grass, slate or sandstone on rock and gravel, sandstone on dry soil and sand, slate in mud.
 * wood: how deep in the woods it is, 0 .. 1 (Habitat.woodAt). Returns { stone: its place in STONES, own: a number of its own, by where it lies, growth: moss over 0, lichen under it, both up to 1,
 * water: how high water stands at it, metres, tint: what the colours of its mesh are multiplied by, soil: the colour of the ground at its foot }.
 */
export function stoneOf(t, o, wood) {
  const at = (x, z) => t.surf[clamp(Math.round((z + t.half) / t.cell), 0, t.n) * t.nv + clamp(Math.round((x + t.half) / t.cell), 0, t.n)] & 7, own = place(o.x, o.z), second = own * 61.7 % 1, third = own * 23.9 % 1;
  let grass = 0, hard = 0, dry = 0, mud = 0;
  for (const [x, z] of ROUND) { const s = at(o.x + x, o.z + z); if (s === SURF.GRASS) grass++; else if (s === SURF.ROCK || s === SURF.GRAVEL) hard++; else if (s === SURF.MUD) mud++; else dry++; }
  const most = Math.max(grass, hard, dry, mud), region = Math.sin(o.x * 0.013 + 1.7) + Math.sin(o.z * 0.011 + 0.4 + 0.6 * Math.sin(o.x * 0.007));   // hard country is of one stone here and of the other there
  const stone = wood > 0.3 || grass === most ? STONE.granite : hard === most ? (region > 0 ? STONE.slate : STONE.sandstone) : dry === most ? STONE.sandstone : STONE.slate;
  const growth = wood > 0.15 ? (0.3 + 0.7 * wood) * (0.35 + 0.65 * second) : mud === most ? 0.3 + 0.4 * second : grass === most ? (second < 0.4 ? 0.25 + 0.5 * second : -0.4 - 0.5 * third) : -0.3 - 0.7 * second;
  let water = t.waterY;
  for (const [x, z] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const px = o.x + x * o.r, pz = o.z + z * o.r; if (Math.abs(px) < t.half && Math.abs(pz) < t.half) water = Math.max(water, t.poolLevel(px, pz)); }
  const [a, b] = TONES[stone], tint = OWN.copy(a).lerp(b, third).multiplyScalar(0.88 + 0.24 * second), base = (k) => (BASE[0][k] + BASE[1][k]) / 2;
  return { stone, own, growth, water, tint: new THREE.Color(tint.r / base('r'), tint.g / base('g'), tint.b / base('b')), soil: SOILS[at(o.x, o.z)] };
}

/** Make room on a mesh's geometry for what tells `n` rocks apart. A geometry is drawn by one mesh at a time. */
export function dressing(geo, n) {
  const had = geo.attributes.aStone?.count || 0; if (had >= n) return geo;
  n = Math.max(n, 2 * had);   // or each rock that is planted would leave the buffers of the one before
  geo.setAttribute('aStone', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)); geo.setAttribute('aSoil', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
  return geo;
}
/** Tell the material what rock number i of a mesh is like. s: from stoneOf. */
export function dress(mesh, i, s) {
  mesh.geometry.attributes.aStone.setXYZW(i, s.stone, s.own, s.growth, s.water); mesh.geometry.attributes.aSoil.setXYZ(i, s.soil.r, s.soil.g, s.soil.b);
  mesh.setColorAt(i, s.tint);
}
