// The leaves, needles, grass and bark that the realistic level of nature is drawn from: one texture, painted
// here when it is first needed, and the material that lets plants move in the wind and give way to the truck.

import * as THREE from '../../vendor/three.module.js';

const TILE = 256, ACROSS = 4;
/** The place of each picture in the texture. Plants stand on the lower edge of theirs. */
export const PICTURE = { leaves: 0, birch: 1, spray: 2, fern: 3, grass: 4, reed: 5, bark: 6, birchbark: 7, heather: 8, daisies: 9, bluebells: 10, needles: 11, stone: 12, wood: 13, cap: 14, moss: 15 };
const SOLID = new Set(['bark', 'birchbark', 'stone', 'wood', 'cap', 'moss']);
/** Texture coordinates of (u, v) in a picture, both 0 .. 1, v from its lower edge up. */
export function inPicture(name, u, v) {
  const k = PICTURE[name], pad = 3 / TILE, a = pad + u * (1 - 2 * pad), b = pad + v * (1 - 2 * pad);
  return [(k % ACROSS + a) / ACROSS, (Math.floor(k / ACROSS) + b) / ACROSS];
}

const random = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const hsl = (h, s, l) => `hsl(${h.toFixed(0)} ${s.toFixed(0)}% ${l.toFixed(0)}%)`;

function leaf(g, x, y, angle, len, wide, fill, vein) {
  g.save(); g.translate(x, y); g.rotate(angle);
  g.fillStyle = fill; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * 0.35, -wide, len, 0); g.quadraticCurveTo(len * 0.35, wide, 0, 0); g.fill();
  if (vein) { g.strokeStyle = vein; g.lineWidth = 1; g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.9, 0); g.stroke(); }
  g.restore();
}

/** A sprig: twigs from the lower edge up, with leaves along them. */
function sprig(g, r, { twigs, leaves, len, wide, hue, sat, light, spread = 1 }) {
  for (let t = 0; t < twigs; t++) {
    const a = -Math.PI / 2 + ((t + 0.5) / twigs - 0.5) * 2.5 * spread + (r() - 0.5) * 0.3, L = 120 + r() * 105 - Math.abs(a + Math.PI / 2) * 22, bend = (r() - 0.5) * 0.5;
    const at = (s) => [128 + Math.cos(a + bend * s) * L * s, 236 + Math.sin(a + bend * s) * L * s];
    g.strokeStyle = '#4b3a22'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(...at(0)); for (let s = 0.2; s <= 1.01; s += 0.2) g.lineTo(...at(s)); g.stroke();
    for (let k = 0; k < leaves; k++) {
      const s = 0.18 + 0.82 * (k + r() * 0.6) / leaves, [x, y] = at(s), side = k & 1 ? 1 : -1, l = light + (r() - 0.5) * 16;
      leaf(g, x, y, a + bend * s + side * (0.5 + r() * 0.7), len * (0.7 + r() * 0.5), wide * (0.8 + r() * 0.4), hsl(hue + (r() - 0.5) * 22, sat, l), hsl(hue, sat * 0.8, l + 9));
    }
  }
}

function blades(g, r, { n, width, hues, sat, light, lean, tall = [120, 230] }) {
  for (let k = 0; k < n; k++) {
    const x = 128 + (r() - 0.5) * 150, h = tall[0] + r() * (tall[1] - tall[0]), dx = (x - 128) * 0.45 + (r() - 0.5) * lean, w = width * (0.7 + r() * 0.6);
    const grad = g.createLinearGradient(0, 256, 0, 256 - h), hue = hues[0] + r() * (hues[1] - hues[0]), l = light + (r() - 0.5) * 12;
    grad.addColorStop(0, hsl(hue, sat, l * 0.72)); grad.addColorStop(0.6, hsl(hue, sat, l)); grad.addColorStop(1, hsl(hue - 12, sat, l + 14));
    g.fillStyle = grad; const foot = 128 + (x - 128) * 0.5;   // they fan out from a narrower foot
    g.beginPath(); g.moveTo(foot - w, 256); g.quadraticCurveTo(x - w * 0.6, 256 - h * 0.6, x + dx, 256 - h); g.quadraticCurveTo(x + w * 0.9, 256 - h * 0.55, foot + w, 256); g.fill();
  }
}

const speckle = (g, r, base, spots) => { g.fillStyle = base; g.fillRect(0, 0, 256, 256); for (const [n, color, size, alpha] of spots) { g.fillStyle = color; for (let k = 0; k < n; k++) { g.globalAlpha = alpha * r(); g.beginPath(); g.ellipse(r() * 256, r() * 256, size * r(), size * r(), r() * 3, 0, 6.3); g.fill(); } g.globalAlpha = 1; } };

const PAINT = {
  leaves: (g, r) => sprig(g, r, { twigs: 7, leaves: 13, len: 40, wide: 17, hue: 88, sat: 42, light: 31 }),
  birch: (g, r) => sprig(g, r, { twigs: 9, leaves: 17, len: 23, wide: 11, hue: 78, sat: 48, light: 38, spread: 0.8 }),
  /** A spruce branch: a stem with side twigs, needles on all of them. */
  spray(g, r) {
    const needle = (x, y, a, l) => { g.strokeStyle = hsl(100 + r() * 28, 32, 22 + r() * 20); g.lineWidth = 1.7; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); };
    const twig = (x, y, a, L) => {
      g.strokeStyle = '#3d2c1a'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); g.stroke();
      for (let s = 0; s < L; s += 3.1) { const px = x + Math.cos(a) * s, py = y + Math.sin(a) * s, l = 9 + r() * 6; needle(px, py, a - 0.75 - r() * 0.3, l); needle(px, py, a + 0.75 + r() * 0.3, l); }
    };
    twig(128, 254, -Math.PI / 2, 238);
    for (let k = 0; k < 8; k++) { const y = 238 - k * 27, L = (108 * Math.pow(1 - k / 9, 0.8) + 12) * (0.8 + r() * 0.35); twig(128, y, -Math.PI / 2 - 0.85 - r() * 0.3, L); twig(128, y - 12, -Math.PI / 2 + 0.85 + r() * 0.3, L); }
  },
  fern(g, r) {
    g.strokeStyle = '#4c5a22'; g.lineWidth = 3; g.beginPath(); g.moveTo(128, 256); g.lineTo(128, 6); g.stroke();
    for (let y = 236, k = 0; y > 8; y -= 8.5, k++) {
      const t = (236 - y) / 228, L = 112 * Math.sin(Math.PI * Math.min(1, 0.22 + t * 0.78)) * (1 - t * 0.35) + 6;
      for (const s of [-1, 1]) leaf(g, 128, y, s > 0 ? -0.32 : Math.PI + 0.32, L, 6.5, hsl(84 + r() * 14, 46, 27 + r() * 10 + t * 6), null);
    }
  },
  grass: (g, r) => blades(g, r, { n: 46, width: 3.4, hues: [68, 96], sat: 40, light: 32, lean: 80 }),
  reed(g, r) {
    blades(g, r, { n: 22, width: 4, hues: [66, 88], sat: 34, light: 34, lean: 34, tall: [150, 246] });
    for (let k = 0; k < 6; k++) { const x = 60 + k * 27 + r() * 8, h = 175 + r() * 60; g.strokeStyle = '#7d7a45'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, 256); g.lineTo(x, 256 - h); g.stroke(); g.fillStyle = '#5a3a20'; g.beginPath(); g.ellipse(x, 256 - h + 20, 6, 21, 0, 0, 6.3); g.fill(); }
  },
  bark(g, r) {
    speckle(g, r, '#5b4632', [[260, '#7a6148', 12, 0.5], [200, '#2f2318', 9, 0.6]]);
    for (let k = 0; k < 95; k++) { let x = r() * 256, y = r() * 256; g.strokeStyle = k % 3 ? 'rgba(28,20,13,0.65)' : 'rgba(150,125,98,0.4)'; g.lineWidth = 1.5 + r() * 3; g.beginPath(); g.moveTo(x, y); for (let s = 0; s < 5; s++) { x += (r() - 0.5) * 12; y += 12 + r() * 14; g.lineTo(x, y); } g.stroke(); }
  },
  birchbark(g, r) {
    speckle(g, r, '#d9d6cc', [[160, '#ffffff', 16, 0.5], [90, '#a8a294', 14, 0.4]]);
    for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(38,33,28,${0.35 + r() * 0.6})`; g.beginPath(); g.ellipse(r() * 256, r() * 256, 4 + r() * 26, 1 + r() * 4, 0, 0, 6.3); g.fill(); }
  },
  heather(g, r) {
    for (let k = 0; k < 26; k++) {
      const x = 128 + (r() - 0.5) * 150, h = 120 + r() * 115, dx = (x - 128) * 0.4 + (r() - 0.5) * 20;
      g.strokeStyle = '#4b4a2a'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(128 + (x - 128) * 0.7, 256); g.lineTo(x + dx, 256 - h); g.stroke();
      for (let s = 0.15; s < 1; s += 0.045) { const px = 128 + (x - 128) * 0.7 + (x + dx - 128 - (x - 128) * 0.7) * s, py = 256 - h * s, top = s > 0.5; g.fillStyle = top ? hsl(312 + r() * 18, 34, 42 + r() * 18) : hsl(86, 28, 24 + r() * 10); for (const o of [-1, 1]) { g.beginPath(); g.ellipse(px + o * 4, py, top ? 4.6 : 3.6, 3.6, 0, 0, 6.3); g.fill(); } }
    }
  },
  daisies(g, r) {
    blades(g, r, { n: 14, width: 2.6, hues: [76, 96], sat: 38, light: 32, lean: 40, tall: [60, 140] });
    for (let k = 0; k < 9; k++) {
      const x = 32 + k * 24 + r() * 8, y = 30 + r() * 90, yellow = k % 3 === 2;
      g.strokeStyle = '#5b7030'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(128 + (x - 128) * 0.6, 256); g.quadraticCurveTo(x, 190, x, y); g.stroke();
      for (let p = 0; p < 11; p++) leaf(g, x, y, p * 0.571, 15, 4.4, yellow ? '#e8bd2c' : '#f2efe4', null);
      g.fillStyle = yellow ? '#a8741a' : '#e2b02a'; g.beginPath(); g.arc(x, y, 5.5, 0, 6.3); g.fill();
    }
  },
  bluebells(g, r) {
    blades(g, r, { n: 14, width: 2.6, hues: [80, 100], sat: 36, light: 30, lean: 40, tall: [60, 150] });
    for (let k = 0; k < 8; k++) {
      const x = 34 + k * 26 + r() * 8, y = 24 + r() * 60;
      g.strokeStyle = '#4f6a30'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(128 + (x - 128) * 0.6, 256); g.quadraticCurveTo(x, 190, x, y); g.stroke();
      for (let p = 0; p < 9; p++) { g.fillStyle = hsl(248 + r() * 22, 46, 50 + r() * 16); g.beginPath(); g.ellipse(x + (p & 1 ? 6 : -6), y + p * 10, 6.5, 7, 0, 0, 6.3); g.fill(); }
    }
  },
  /** A tuft of long pine needles. */
  needles(g, r) {
    for (let c = 0; c < 9; c++) {
      const cx = 60 + r() * 136, cy = 60 + r() * 136;
      for (let k = 0; k < 74; k++) { const a = r() * 6.3, l = 26 + r() * 30; g.strokeStyle = hsl(96 + r() * 30, 28, 20 + r() * 20); g.lineWidth = 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l); g.stroke(); }
    }
  },
  stone: (g, r) => speckle(g, r, '#8b867d', [[320, '#aaa59a', 14, 0.5], [240, '#5d5952', 10, 0.5], [50, '#7c8558', 18, 0.6]]),
  wood(g, r) { speckle(g, r, '#b08d5e', [[120, '#8a6a42', 10, 0.4]]); for (let k = 1; k < 15; k++) { g.strokeStyle = `rgba(92,66,38,${0.35 + r() * 0.4})`; g.lineWidth = 2; g.beginPath(); g.arc(128, 128, k * 8.5 + r() * 2, 0, 6.3); g.stroke(); } },
  cap: (g, r) => speckle(g, r, '#8a5630', [[160, '#a86f42', 14, 0.5], [60, '#5e3a20', 12, 0.4]]),
  moss: (g, r) => speckle(g, r, '#4f5f2a', [[420, '#6f8238', 7, 0.8], [300, '#33401a', 6, 0.7]]),
};

/** What share of the pixels are leaf rather than gap, at a cut of `cut` and with the alpha made `k` times stronger. */
const cover = (d, k, cut) => { let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] * k > cut) n++; return n / (d.length / 4); };

let atlas = null;
export const CUT = 0.42;   // the alpha below which a pixel is a gap

/** The texture. Its smaller sizes are made by hand: averaged plainly, leaves far away would thin out to nothing. */
export function leafTexture() {
  if (atlas) return atlas;
  const size = TILE * ACROSS, levels = [], tiles = [], cut = CUT * 255;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = TILE;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.lineCap = 'round';
  for (const [name, k] of Object.entries(PICTURE)) {
    g.clearRect(0, 0, TILE, TILE); g.save(); PAINT[name](g, random(71 + k * 977)); g.restore();
    const px = g.getImageData(0, 0, TILE, TILE).data, d = new Uint8Array(px.length);
    let r = 0, gr = 0, b = 0, n = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 200) { r += px[i]; gr += px[i + 1]; b += px[i + 2]; n++; }
    r /= n; gr /= n; b /= n;
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {   // upside up for the graphics card; the gaps take the mean colour, so no dark rims
      const i = (y * TILE + x) * 4, o = ((TILE - 1 - y) * TILE + x) * 4, on = px[i + 3] > 40;
      d[o] = on ? px[i] : r; d[o + 1] = on ? px[i + 1] : gr; d[o + 2] = on ? px[i + 2] : b; d[o + 3] = SOLID.has(name) ? 255 : px[i + 3];
    }
    tiles.push({ k, d, full: cover(d, 1, cut), solid: SOLID.has(name) });
  }
  for (let s = size, t = TILE; s >= 1; s >>= 1, t >>= 1) {
    if (t < 1) {   // smaller than a pixel a picture: whatever, it is never that small on screen
      const last = levels.at(-1), d = new Uint8Array(s * s * 4); for (let i = 0; i < d.length; i++) d[i] = last.data[i]; levels.push({ data: d, width: s, height: s }); continue;
    }
    const data = new Uint8Array(s * s * 4);
    for (const q of tiles) {
      if (t < TILE) {
        const p = q.d, w = t * 2, d = new Uint8Array(t * t * 4);
        for (let y = 0; y < t; y++) for (let x = 0; x < t; x++) for (let c = 0; c < 4; c++) d[(y * t + x) * 4 + c] = (p[(2 * y * w + 2 * x) * 4 + c] + p[(2 * y * w + 2 * x + 1) * 4 + c] + p[((2 * y + 1) * w + 2 * x) * 4 + c] + p[((2 * y + 1) * w + 2 * x + 1) * 4 + c] + 2) >> 2;
        q.d = d;
      }
      let k = 1;
      if (!q.solid && t < TILE) { let lo = 0.5, hi = 6; for (let i = 0; i < 10; i++) { k = (lo + hi) / 2; if (cover(q.d, k, cut) < q.full) lo = k; else hi = k; } }
      const ox = (q.k % ACROSS) * t, oy = Math.floor(q.k / ACROSS) * t;
      for (let y = 0; y < t; y++) for (let x = 0; x < t; x++) { const i = (y * t + x) * 4, o = ((oy + y) * s + ox + x) * 4; data[o] = q.d[i]; data[o + 1] = q.d[i + 1]; data[o + 2] = q.d[i + 2]; data[o + 3] = Math.min(255, q.d[i + 3] * k); }
    }
    levels.push({ data, width: s, height: s });
  }
  atlas = new THREE.DataTexture(levels[0].data, size, size);
  atlas.mipmaps = levels; atlas.generateMipmaps = false; atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.magFilter = THREE.LinearFilter; atlas.minFilter = THREE.LinearMipmapLinearFilter; atlas.anisotropy = 4; atlas.needsUpdate = true;
  return atlas;
}

/** Shared by all plants: the time for the wind, the middle of what is drawn, and where trucks press plants down (x, z, how wide; 0: none). */
export const LIFE = {
  uTime: { value: 0 }, uEye: { value: new THREE.Vector3() },
  uPress: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
};

/**
 * Let a material's plants live: they sway by their aSway (metres per metre of size), shrink away beyond `reach`
 * metres (0: never), and with `bends` lie down under the truck.
 */
export function living(material, { reach = 0, bends = false, leaves = false } = {}) {
  const uReach = { value: reach };
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, LIFE, { uReach });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float aSway; uniform float uTime, uReach; uniform vec3 uEye; uniform vec3 uPress[6];`)
      .replace('#include <project_vertex>', `
      vec4 lp = vec4(transformed, 1.0); vec3 root = vec3(0.0); float big = 1.0;
      #ifdef USE_INSTANCING
        lp = instanceMatrix * lp; root = instanceMatrix[3].xyz; big = length(instanceMatrix[1].xyz);
      #endif
      lp = modelMatrix * lp;
      if (uReach > 0.0) lp.xyz = mix(root, lp.xyz, 1.0 - smoothstep(uReach * 0.8, uReach, distance(root.xz, uEye.xz)));
      float gust = 0.6 + 0.4 * sin(uTime * 0.7 + root.x * 0.05 + root.z * 0.04);
      lp.xz += aSway * big * gust * vec2(0.7 + 0.6 * sin(uTime * 1.9 + root.x * 0.6 + lp.y * 0.9), 0.4 + 0.6 * cos(uTime * 1.5 + root.z * 0.7 + lp.x * 0.8));
      ${bends ? `for (int i = 0; i < 6; i++) {
        vec2 off = lp.xz - uPress[i].xy; float d = length(off), w = uPress[i].z;
        if (w > 0.0) { float k = 1.0 - smoothstep(w * 0.8, w * 1.35, d); lp.y = mix(lp.y, root.y + 0.08 * (lp.y - root.y), k); lp.xz += off / max(d, 0.1) * k * 0.25 * aSway * 10.0 * big; }
      }` : ''}
      vec4 mvPosition = viewMatrix * lp;
      gl_Position = projectionMatrix * mvPosition;`);
    // Leaves are lit as part of the whole crown, from whichever side they are seen.
    if (leaves) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularColor = vec3(0.0); material.specularColorBlended = vec3(0.0); material.specularF90 = 0.0;');   // dull: a card has no gloss of its own
  };
  material.customProgramCacheKey = () => `living${bends ? 1 : 0}${leaves ? 1 : 0}`;
  return material;
}

/** The material of the realistic plants. */
export function leafMaterial(opts) {
  const m = living(new THREE.MeshStandardMaterial({ map: leafTexture(), vertexColors: true, alphaTest: CUT, side: THREE.DoubleSide, roughness: 0.88, metalness: 0, envMapIntensity: 0.8 }), { ...opts, leaves: true });
  m.defines.NO_FAR_SHADE = 1;   // see farShade in world.js: on leaves far off it would not show, and there are many of them
  return m;
}
