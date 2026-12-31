// What the tests of the kinds of track with a gully share (test/kinds.test.mjs, test/trials.test.mjs): how far a spot is from a road, and whether a truck gets out between the boulders along one.
import { PROPS } from '../src/props.js';

/** How far (x, z) is from the line of points P, metres. */
export const off = (P, x, z) => { let d = Infinity; for (let i = 1; i < P.length; i++) { const [ax, az] = P[i - 1], dx = P[i][0] - ax, dz = P[i][1] - az, q = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); d = Math.min(d, Math.hypot(ax + q * dx - x, az + q * dz - z)); } return d; };

/** Can a truck 1.6 m wide (the stock one is wider) get out of the gully round the line P, between the rocks that are 60 cm high or more? It is let run over the pad from the middle of the road, 25 cm at a time, but not out past either end. The furthest it gets from the line, metres: 9 is out. */
export const escape = (t, P) => {
  const n = Math.round(t.size * 4), at = (i) => i / 4 - t.half, shut = new Uint8Array(n * n), stamp = (x, z, r, v) => { for (let j = Math.max(0, Math.ceil((z - r + t.half) * 4)); j <= Math.min(n - 1, (z + r + t.half) * 4); j++) for (let i = Math.max(0, Math.ceil((x - r + t.half) * 4)); i <= Math.min(n - 1, (x + r + t.half) * 4); i++) if (Math.hypot(at(i) - x, at(j) - z) < r) shut[j * n + i] = v; };
  for (const q of t.trees) if (PROPS[q.kind].lies && q.h >= 0.6) stamp(q.x, q.z, q.r + 0.8, 1);
  for (const [[x, z], [bx, bz]] of [[P[0], P[1]], [P[P.length - 1], P[P.length - 2]]]) { const l = Math.hypot(x - bx, z - bz); stamp(x + (x - bx) / l * 6, z + (z - bz) / l * 6, 7, 1); }
  const [x, z] = P[P.length >> 1], todo = [Math.round((z + t.half) * 4) * n + Math.round((x + t.half) * 4)]; let most = 0;
  while (todo.length && most < 9) { const k = todo.pop(), i = k % n, j = (k - i) / n; if (shut[k]) continue; shut[k] = 1; if ((i + j) % 4 === 0) most = Math.max(most, off(P, at(i), at(j))); if (i) todo.push(k - 1); if (i < n - 1) todo.push(k + 1); if (j) todo.push(k - n); if (j < n - 1) todo.push(k + n); }
  return most;
};
