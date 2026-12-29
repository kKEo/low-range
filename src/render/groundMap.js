// The ground seen from above, as a small picture: the map of the terrain editor, and the preview of the New trail form.
// +X is to the left and +Z is up, as seen from above with the truck's heading 0 pointing up the map.

import { TONES, RUT_TONES, MUD_TONES, rutShow, snowy } from './terrainMesh.js';
import { PROPS } from '../props.js';
import { dugDepth, poolDepth } from '../terrainEdit.js';
import { mudBelow, mudThin } from '../rutMud.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Draw the ground of terrain t, its water, and the rocks and logs that lie on it, over the whole of a square canvas. */
export function drawGround(canvas, t) {
  const N = canvas.width, g = canvas.getContext('2d'), img = g.createImageData(N, N), d = img.data, step = t.n / N;
  for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) {
    const ix = Math.round(t.n - (u + 0.5) * step), iz = Math.round(t.n - (v + 0.5) * step), k = iz * t.nv + ix, h = t.heights[k];
    const gx = (t.heights[k + (ix <= t.n - 4 ? 4 : 0)] - t.heights[k - (ix >= 4 ? 4 : 0)]) / 4, gz = (t.heights[k + (iz <= t.n - 4 ? 4 * t.nv : 0)] - t.heights[k - (iz >= 4 ? 4 * t.nv : 0)]) / 4;
    const sf = t.surf[k] & 7, a = TONES[sf][0], b = TONES[sf][1], shade = clamp(0.95 - 0.9 * (gx * 0.52 + gz * 0.64), 0.45, 1.5);
    let r = (a.r + b.r) * 0.5, gr = (a.g + b.g) * 0.5, bl = (a.b + b.b) * 0.5;
    if (t.surf[k] > 7) { const m = rutShow(t.surf[k] >> 3), c = RUT_TONES[sf][0], e = RUT_TONES[sf][1]; r += ((c.r + e.r) * 0.5 - r) * m; gr += ((c.g + e.g) * 0.5 - gr) * m; bl += ((c.b + e.b) * 0.5 - bl) * m; }
    if (t.mud[k] !== 0 && dugDepth(t, k) > mudBelow(t.mud[k])) { const q = mudThin(t.mud[k]), c = MUD_TONES[0], e = MUD_TONES[1]; r = c.r + (e.r - c.r) * q; gr = c.g + (e.g - c.g) * q; bl = c.b + (e.b - c.b) * q; }
    if (h > 70 && snowy(sf)) { const s = clamp((h - 70) / 45, 0, 1); r += (0.9 - r) * s; gr += (0.92 - gr) * s; bl += (0.93 - bl) * s; }
    if (h < t.waterY || poolDepth(t, k) > 0) { r = 0.05; gr = 0.22; bl = 0.26; }
    const o = (v * N + u) * 4;   // tones are linear light; the square root is near enough to the screen curve
    d[o] = Math.sqrt(r) * shade * 255; d[o + 1] = Math.sqrt(gr) * shade * 255; d[o + 2] = Math.sqrt(bl) * shade * 255; d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // A dot for each pool that holds water, and for what lies on the ground; a log is as long as it is.
  const s = N / t.size, [X, Y] = onMap(t, N);
  g.fillStyle = '#36727c'; t.pools.forEach((p, i) => { if (t.poolY[i + 1] > -Infinity) { g.beginPath(); g.arc(X(p.x), Y(p.z), 1.1, 0, 6.3); g.fill(); } });   // a puddle may be smaller than what one point of the map stands for
  g.lineCap = 'round';
  for (const o of t.trees) {
    const p = PROPS[o.kind]; if (!p?.lies) continue;
    const half = p.lies === 'log' ? o.r : 0, dx = Math.sin(o.rot) * half, dz = Math.cos(o.rot) * half;
    g.strokeStyle = p.of === 'wood' ? '#5a3d22' : '#d9d4c8'; g.lineWidth = Math.max(1.6, (half ? o.h : 1.6 * o.r) * s);
    g.beginPath(); g.moveTo(X(o.x - dx), Y(o.z - dz)); g.lineTo(X(o.x + dx) + 0.01, Y(o.z + dz)); g.stroke();
  }
}

/** Where a place [x, z] of terrain t is on a square map of so many pixels: two functions, one for x and one for z. */
export const onMap = (t, pixels) => { const s = pixels / t.size; return [(x) => (t.half - x) * s, (z) => (t.half - z) * s]; };

/** Trace a road, a list of points [x, z], on the map; the caller has set how the line looks. */
export function traceRoad(g, P, [X, Y]) { g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])))); g.stroke(); }
