// The running gear, drawn as it would be built: a ladder frame that rises over the axles, brackets where every
// link and spring meets it, axle housings with their own brackets, and between the two the links, coil-overs,
// anti-roll bars, prop shafts and steering rods. What moves is placed from the physics points every frame, so the
// mechanism on screen is the simulated one; nothing here feeds back into the driving.
//
// Who draws what: the frame (frameParts) belongs to the body and the housing (housingParts) to the axle, so a
// model may bring its own. The brackets are worked out from the vehicle's mounting points and drawn here for the
// built-in truck and for models alike, so they fit any wheelbase, lift or track.
// The vehicle's upgrades are read from cfg.fit (see upgrades.js); a vehicle without it is as it left the factory.
//
// Signs: d points from an axle to the middle of the truck (-1 for the front axle, 1 for the rear), s to the side
// (1 left, -1 right).

import * as THREE from '../../vendor/three.module.js';
import { merged } from './world.js';

export const FRAME = 0x2d2e31, IRON = 0x36352f, STEEL = 0x8d8d8a, CHROME = 0xd9dbdc, SWIVEL = 0xa3a4a2, UNDERSEAL = 0x3b372f, RUBBER = 0x121212, ALLOY = 0xb4b7b9, DUST = 0x7c6a4e;
const STOCK_FIT = { lift: 0, springs: 'stock', dampers: 'stock', bars: 'on', tyres: '32', spacers: 0, gears: '410', brackets: false, stops: 0 };
export const fitOf = (cfg) => ({ ...STOCK_FIT, ...cfg.fit });
// Paint of the coils by rate, thickness of their wire, and how many turns they have.
const COILS = { soft: { colour: 0x2f6da3, wire: 0.0062 }, stock: { colour: 0xa32c1f, wire: 0.0078 }, heavy: { colour: 0xd8a818, wire: 0.0102 } };

// The rails: how far out their middle is, half their width and half their height.
const RAIL = { x: 0.36, half: 0.035, tall: 0.055 };
const HUB = 0.10;            // the housing ends this far inside the middle of the wheel
const ARM = 0.19;            // the steering arms end this far inside the middle of the wheel, clear of the tyre
const TIE_IN = 0.07;         // the tie rod ends inside the rim: the closer to the pivot, the less its length has to give
const BAR = { y: -0.15, z: 0.38, x: 0.41, arm: 0.26, drop: 0.28, atY: 0.03, atZ: 0.13 };   // anti-roll bar: through the rails, arms outside them
const BOX = { x: 0.44, y: -0.30, z: 0.42, arm: 0.16 };   // steering box: the pitman shaft, z from the front axle

// --- shapes ----------------------------------------------------------------------------------------------------

export const box = (w, h, d, x, y, z, rx = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); return g.translate(x, y, z); };
export const cylX = (r, len, x, y, z, seg = 14) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, z);
export const cylZ = (r1, r2, len, x, y, z, seg = 14) => new THREE.CylinderGeometry(r1, r2, len, seg).rotateX(Math.PI / 2).translate(x, y, z);
const cylY = (r1, r2, len, x, y, z, seg = 14) => new THREE.CylinderGeometry(r1, r2, len, seg).translate(x, y, z);
/** A plate standing along the truck: its outline in (z, y), t thick, its middle at x. */
const plateYZ = (pts, t, x) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), { depth: t, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x + t / 2, 0, 0);
/** A plate standing across the truck: its outline in (x, y), t thick, its middle at z. */
const plateXY = (pts, t, z) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: t, bevelEnabled: false }).translate(0, 0, z - t / 2);
const UP = new THREE.Vector3(0, 1, 0);
/** A round bar from p to q. */
const bar = (p, q, r, seg = 10, r2 = r) => {
  const a = new THREE.Vector3(...p), b = new THREE.Vector3(...q), dir = b.clone().sub(a), len = dir.length();
  return new THREE.CylinderGeometry(r2, r, len, seg).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.divideScalar(len))).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
};
/** A bar bent through several points, smooth between them. */
const bent = (pts, r, n = 24, seg = 8) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal'), n, r, seg, false);

/** Merge parts and lay dust on what faces up, unevenly, the same at corners that share a place. */
function dusty(parts, amount = 0.45) {
  const g = merged(parts), p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color, dust = new THREE.Color(DUST);
  for (let i = 0; i < p.count; i++) {
    const h = Math.sin(Math.round(p.getX(i) * 500) * 12.99 + Math.round(p.getY(i) * 500) * 78.23 + Math.round(p.getZ(i) * 500) * 37.72) * 43758.5453, k = amount * (0.35 + 0.65 * (h - Math.floor(h))) * (0.3 + 0.7 * Math.max(0, n.getY(i)));
    c.setXYZ(i, c.getX(i) + (dust.r - c.getX(i)) * k, c.getY(i) + (dust.g - c.getY(i)) * k, c.getZ(i) + (dust.b - c.getZ(i)) * k);
  }
  return g;
}

// --- the frame, part of the body ---------------------------------------------------------------------------------

/** The ladder frame, gearbox, transfer case and tank, for axles at fz and rz (the body stretches it to the wheelbase). */
export function frameParts(fz, rz) {
  const line = [[2.08, -0.215], [fz + 0.55, -0.215], [fz + 0.38, -0.17], [fz - 0.40, -0.17], [fz - 0.62, -0.36], [rz + 0.62, -0.36], [rz + 0.40, -0.17], [rz - 0.38, -0.17], [rz - 0.55, -0.24], [-2.14, -0.24]];
  const outline = [...line.map(([z, y]) => [z, y + RAIL.tall]), ...line.slice().reverse().map(([z, y]) => [z, y - RAIL.tall])];
  const parts = [];
  for (const s of [1, -1]) {
    parts.push([plateYZ(outline, RAIL.half * 2, s * RAIL.x), FRAME]);
    for (const z of [fz - 1.02, rz + 1.02, -0.05]) parts.push([box(0.16, 0.05, 0.07, s * 0.44, -0.335, z), FRAME]);   // body mounts
  }
  const across = (z, y, r = 0.024) => parts.push([cylX(r, 2 * RAIL.x, 0, y, z, 12), FRAME]);
  across(1.94, -0.215); across(-2.04, -0.24);
  // Gearbox and transfer case, on a crossmember of their own; the prop shafts leave from the two flanges.
  parts.push(
    [box(2 * RAIL.x, 0.035, 0.11, 0, -0.405, -0.27), FRAME],
    [cylZ(0.17, 0.12, 0.16, 0, -0.27, 0.40, 18), IRON], [cylZ(0.115, 0.095, 0.34, -0.02, -0.29, 0.15, 14), IRON],
    [box(0.34, 0.15, 0.26, 0.02, -0.32, -0.14), IRON], [cylX(0.095, 0.30, 0.03, -0.32, -0.10, 16), IRON], [cylX(0.08, 0.32, 0.03, -0.32, -0.22, 16), IRON],
    [cylZ(0.045, 0.058, 0.24, 0.03, -0.36, 0.13, 12), IRON], [cylZ(0.058, 0.045, 0.24, 0.03, -0.36, -0.38, 12), IRON],
    [cylZ(0.052, 0.052, 0.022, 0.03, -0.36, 0.255, 16), STEEL], [cylZ(0.052, 0.052, 0.022, 0.03, -0.36, -0.505, 16), STEEL],
    [box(0.60, 0.17, 0.32, 0, -0.325, -1.95), FRAME], [box(0.03, 0.175, 0.33, 0.18, -0.325, -1.95), STEEL], [box(0.03, 0.175, 0.33, -0.18, -0.325, -1.95), STEEL],
    [box(1.60, 0.006, fz - rz - 1.24, 0, -0.337, (fz + rz) / 2), UNDERSEAL],   // the floor, sealed underneath
  );
  return parts;
}

// --- the axles -----------------------------------------------------------------------------------------------------

/** An axle housing about its centre: cast differential with cover and ribs, tapered tubes, end flanges. half: half the track. */
export function housingParts(a, d, half) {
  const dx = a.ground[0][0], end = half - HUB, parts = [];
  for (const s of [1, -1]) {
    const from = dx + s * 0.10;
    parts.push([bar([s * end, 0, 0], [from, 0, 0], 0.041, 16, 0.052), IRON], [cylX(0.066, 0.018, s * end, 0, 0, 16), IRON]);
    parts.push([cylX(0.075, 0.03, dx + s * 0.135, 0, 0, 16), IRON]);
  }
  parts.push([new THREE.SphereGeometry(0.17, 20, 14).scale(0.86, 0.98, 0.78).translate(dx, 0, d * 0.035), IRON]);
  parts.push([cylZ(0.128, 0.128, 0.016, dx, 0, -d * 0.092, 24), IRON], [new THREE.SphereGeometry(0.108, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.26, 1).rotateX(-d * Math.PI / 2).translate(dx, 0, -d * 0.099), IRON]);
  for (let i = 0; i < 10; i++) { const t = (i + 0.5) / 10 * Math.PI * 2; parts.push([cylZ(0.0075, 0.0075, 0.014, dx + 0.118 * Math.cos(t), 0.118 * Math.sin(t), -d * 0.104, 6), STEEL]); }
  parts.push([bar([dx, 0, d * 0.13], [dx, 0, d * 0.32], 0.088, 16, 0.05), IRON], [cylZ(0.052, 0.052, 0.022, dx, 0, d * 0.330, 16), STEEL]);
  for (let i = 0; i < 6; i++) { const t = (i + 0.5) / 6 * Math.PI * 2, c = Math.cos(t), n = Math.sin(t); parts.push([bar([dx + 0.125 * c, 0.125 * n, d * 0.09], [dx + 0.050 * c, 0.050 * n, d * 0.30], 0.008, 5), IRON]); }
  parts.push([cylZ(0.012, 0.012, 0.012, dx + 0.03, 0.03, -d * 0.128, 6), STEEL]);
  return parts;
}
export const housingGeometry = (a, d, half) => dusty(housingParts(a, d, half));

/** Two plates and a bolt that hold the eye of a link. at: the eye. The plates reach from it to y1, spread to wide there. */
function clevis(at, y1, wide = 0.05, colour = FRAME) {
  const [x, y, z] = at, up = y1 > y ? 1 : -1, tip = y - up * 0.036, parts = [];
  for (const s of [1, -1]) parts.push([plateYZ([[z - 0.032, tip], [z + 0.032, tip], [z + wide, y1], [z - wide, y1]], 0.009, x + s * 0.037), colour]);
  parts.push([cylX(0.010, 0.106, x, y, z, 8), STEEL]);
  return parts;
}
/** The same for a rod that runs across the truck: the plates stand in front of and behind it. xs: from and to where they reach at y1. */
function clevisAcross(at, y1, xs, colour = FRAME) {
  const [x, y, z] = at, up = y1 > y ? 1 : -1, tip = y - up * 0.036, parts = [];
  for (const s of [1, -1]) parts.push([plateXY([[x - 0.032, tip], [x + 0.032, tip], [xs[1], y1], [xs[0], y1]], 0.008, z + s * 0.031), colour]);
  parts.push([cylZ(0.010, 0.010, 0.088, x, y, z, 8), STEEL]);
  return parts;
}

/** What is bolted to an axle: spring perches, link brackets, swivel balls or rear hubs and brakes. Lists of [shape, colour] per group. */
export function axleMounts(cfg, i) {
  const a = cfg.axles[i], fit = fitOf(cfg), d = i === 0 ? -1 : 1, half = cfg.track / 2, out = [], [lo1, lo2, top, pan] = a.links.map((l) => [l[3], l[4], l[5]]);
  for (const s of [1, -1]) {
    const x = s * a.springX, y = a.springBy;
    const perch = [[box(0.12, 0.012, 0.13, x, 0.036, 0), FRAME], [cylZ(0.010, 0.010, 0.10, x, y, 0, 8), STEEL]];
    for (const k of [1, -1]) perch.push([plateXY([[x - 0.045, 0.0], [x + 0.045, 0.0], [x + 0.026, y + 0.026], [x - 0.026, y + 0.026]], 0.009, k * 0.036), FRAME]);
    out.push(perch);
    out.push([[box(0.08, 0.02, 0.09, s * RAIL.x, 0.044, 0), FRAME]]);   // where the bump stop lands
    if (fit.bars) out.push([[box(0.03, 0.03, BAR.atZ, s * BAR.x, 0.018, d * BAR.atZ / 2), FRAME], [cylX(0.009, 0.05, s * BAR.x, BAR.atY, d * BAR.atZ, 8), STEEL], [box(0.03, 0.03, 0.03, s * BAR.x, BAR.atY - 0.005, d * BAR.atZ), FRAME]]);
  }
  out.push(clevis(lo1, 0.012, 0.045), clevis(lo2, 0.012, 0.045));
  out.push([...clevis(top, 0.02, 0.085), [plateXY([[top[0] - 0.041, 0.02], [top[0] + 0.041, 0.02], [top[0] + 0.041, top[1] - 0.045], [top[0] - 0.041, top[1] - 0.045]], 0.008, -d * 0.045), FRAME]]);
  const pz = Math.sign(pan[2]) * (Math.abs(pan[2]) - 0.031);
  out.push([...clevisAcross(pan, -0.03, [pan[0] - 0.05, pan[0] + 0.05]), [box(0.09, 0.055, Math.abs(pz), pan[0], -0.005, pz / 2), FRAME]]);
  // A ratio tag under one of the cover bolts when the axle has other gears.
  if (String(fit.gears) !== '410') { const dx = a.ground[0][0]; out.push([[box(0.075, 0.042, 0.004, dx - 0.075, -0.105, -d * 0.116), String(fit.gears) === '488' ? 0xd23b22 : 0xe8c23a], [box(0.05, 0.006, 0.006, dx - 0.075, -0.100, -d * 0.117), 0x1a1a1a], [box(0.05, 0.006, 0.006, dx - 0.075, -0.112, -d * 0.117), 0x1a1a1a]]); }
  for (const s of [1, -1]) {
    // A stub of the tube comes along, so that a wider track never leaves the hub away from the housing.
    const stub = [[cylX(0.041, 0.26, s * (half - HUB - 0.12), 0, 0, 16), IRON]];
    if (a.steer) stub.push([bar([s * (half - HUB - 0.03), 0, 0], [s * (half - 0.06), 0, 0], 0.045, 18, 0.072), IRON], [new THREE.SphereGeometry(0.096, 20, 14).translate(s * half, 0, 0), SWIVEL]);
    else stub.push(...hubParts(cfg, s).map(([g, c]) => [g.translate(s * half, 0, 0), c]), [cylX(0.058, 0.10, s * (half - 0.05), 0, 0, 16), IRON]);
    out.push(stub);
  }
  return out;
}

/** Brake disc, caliper, hub, and the spacer if there is one, about the middle of the wheel. */
function hubParts(cfg, s) {
  const sp = fitOf(cfg).spacers, x = s * (0.045 - sp), face = s * 0.067;
  const parts = [[cylX(0.165, 0.009, x - 0.007, 0, 0, 28), STEEL], [cylX(0.165, 0.009, x + 0.007, 0, 0, 28), STEEL], [cylX(0.150, 0.008, x, 0, 0, 20), IRON], [cylX(0.088, 0.030, x, 0, 0, 18), IRON],
    [cylX(0.05, Math.abs(face - x) + 0.02, (x + face) / 2, 0, 0, 14), IRON],
    [box(0.074, 0.125, 0.062, x - s * 0.006, 0.02, -0.148), IRON], [box(0.085, 0.06, 0.045, x - s * 0.018, 0.02, -0.158), 0x4a4a46], [box(0.03, 0.05, 0.12, x - s * 0.034, 0.02, -0.095), IRON]];
  if (sp > 0) { const w = Math.abs(face - x) - 0.012; parts.push([cylX(0.150, w, x + s * (0.012 + w / 2), 0, 0, 28), ALLOY]); }
  return parts;
}

/** A steered knuckle about the middle of its wheel: the housing over the swivel ball, its steering arms, hub and brake. */
function knuckleParts(cfg, s) {
  const p = [
    [new THREE.SphereGeometry(0.110, 20, 9, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(-s * Math.PI / 2), IRON], [cylX(0.116, 0.02, 0, 0, 0, 22), IRON],
    [cylY(0.036, 0.042, 0.035, 0, 0.118, 0, 12), IRON], [cylY(0.042, 0.036, 0.035, 0, -0.118, 0, 12), IRON],
    ...hubParts(cfg, s),
    [bar([0, -0.128, 0.0], [-s * TIE_IN, -0.132, 0.150], 0.019, 8, 0.014), IRON], [cylY(0.015, 0.015, 0.05, -s * TIE_IN, -0.122, 0.150, 10), STEEL],
  ];
  if (s < 0) p.push([bar([0, 0.128, 0.0], [ARM, 0.112, 0.25], 0.021, 8, 0.014), IRON], [cylY(0.016, 0.016, 0.05, ARM, 0.118, 0.25, 10), STEEL]);
  return p;
}
const TIE = (s) => [-s * TIE_IN, -0.110, 0.150], DRAG = [ARM, 0.133, 0.25];   // the ball joints, from the middle of the wheel

/** What is bolted to the frame around an axle. Lists of [shape, colour] per bracket. */
export function chassisMounts(cfg, i) {
  const a = cfg.axles[i], fit = fitOf(cfg), d = i === 0 ? -1 : 1, z = a.z, out = [], under = -0.17 - RAIL.tall, mid = -0.36 - RAIL.tall, inner = RAIL.x + RAIL.half;
  const [lo1, lo2, top, pan] = a.links, sy = a.y + a.springBy + a.springLen;
  for (const s of [1, -1]) {
    // The shock tower: a plate up the outside of the rail, a cap over the spring, a gusset on either side.
    const at = (pts) => pts.map(([x, y]) => [s * x, y]), xo = a.springX + 0.075, tower = [
      [box(0.014, sy + 0.055 - under, 0.156, s * (inner + 0.005), (sy + 0.055 + under) / 2, z), FRAME],
      [box(xo - inner, 0.012, 0.156, s * (inner + xo) / 2, sy + 0.050, z), FRAME], [cylZ(0.010, 0.010, 0.18, s * a.springX, sy, z, 8), STEEL]];
    for (const k of [1, -1]) tower.push([plateXY(at([[inner, under + 0.01], [inner, sy + 0.05], [xo, sy + 0.05], [xo, sy - 0.03], [inner + 0.045, under + 0.01]]), 0.007, z + k * 0.0745), FRAME]);
    for (const y of [under + 0.03, under + 0.08]) for (const k of [0.05, -0.05]) tower.push([cylX(0.008, 0.03, s * (inner + 0.012), y, z + k, 6), STEEL]);
    if (fit.dampers === 'long') {   // a gas reservoir strapped to the inside of the tower, its hose to the top of the damper
      const rx = inner - 0.045, ry = sy + 0.02, rz = z - d * 0.135;
      tower.push([cylY(0.031, 0.031, 0.21, s * rx, ry, rz, 16), ALLOY], [cylY(0.033, 0.033, 0.018, s * rx, ry + 0.10, rz, 16), 0x1c4f86], [cylY(0.033, 0.033, 0.018, s * rx, ry - 0.10, rz, 16), 0x1c4f86],
        [box(0.075, 0.016, 0.075, s * rx, ry + 0.05, rz), FRAME], [box(0.075, 0.016, 0.075, s * rx, ry - 0.05, rz), FRAME], [box(0.02, 0.12, 0.09, s * (inner - 0.002), ry, z - d * 0.10), FRAME],
        [bent([[s * rx, ry + 0.105, rz], [s * (rx + 0.03), ry + 0.15, rz + d * 0.02], [s * (inner + 0.05), sy + 0.085, z - d * 0.05], [s * a.springX, sy + 0.045, z]], 0.007, 16, 6), RUBBER]);
    }
    out.push(tower);
    // Bump stop: a rubber under the rail, as far above the axle as the spring may travel.
    const low = Math.min(under - 0.03, a.y + a.bumpTravel + 0.054), h = under - low, seat = Math.max(0.012, h - 0.075);
    out.push([[box(0.07, seat, 0.08, s * RAIL.x, under - seat / 2 + 0.002, z), FRAME], [cylY(0.034, 0.022, h - seat, s * RAIL.x, low + (h - seat) / 2, z, 12), fit.stops > 0 ? 0xc8b22a : RUBBER]]);
    // Anti-roll bar: bushes on the rail; the bar itself runs through both.
    out.push([[cylX(0.026, 0.10, s * RAIL.x, BAR.y, z + d * BAR.z, 14), RUBBER], [box(0.012, 0.075, 0.075, s * (inner + 0.004), BAR.y - 0.01, z + d * BAR.z), FRAME]]);
  }
  out.push([[cylX(0.013, 2 * BAR.x, 0, BAR.y, z + d * BAR.z, 10), STEEL]]);
  out.push([[cylX(0.019, 2 * inner, 0, sy + 0.030, z, 12), FRAME]]);   // a hoop from tower to tower, above the axle
  for (const l of [lo1, lo2]) {
    const s = Math.sign(l[0]), b = [...clevis(l, mid + 0.02, 0.085), [box(0.115, 0.014, 0.17, l[0], mid - 0.002, l[2]), FRAME], [box(0.074, 0.05, 0.010, l[0], (mid + l[1]) / 2 + 0.012, l[2] + d * 0.052), FRAME]];
    if (fit.brackets) b.push([bar([l[0], l[1] + 0.03, l[2] + d * 0.035], [s * RAIL.x, mid + 0.01, l[2] + d * 0.24], 0.012, 8), FRAME], [box(0.09, 0.035, 0.006, l[0], (mid + l[1]) / 2, l[2] - d * 0.056), 0xb8451c]);
    out.push(b);
  }
  const cz = top[2] + d * 0.075;
  out.push([[cylX(0.022, 2 * RAIL.x, 0, -0.305, cz, 12), FRAME], [cylX(0.010, 0.106, top[0], top[1], top[2], 8), STEEL],
    ...[1, -1].map((s) => [plateYZ([[top[2] - d * 0.034, top[1] + 0.032], [top[2] + d * 0.05, top[1] + 0.032], [cz + d * 0.02, -0.325], [cz - d * 0.03, -0.325], [top[2] - d * 0.034, top[1] - 0.032]], 0.009, top[0] + s * 0.037), FRAME])]);
  const ps = Math.sign(pan[0]);
  out.push([...clevisAcross(pan, under + 0.03, ps > 0 ? [RAIL.x - 0.03, inner + 0.045] : [-inner - 0.045, -RAIL.x + 0.03]), [plateYZ([[pan[2] - 0.034, pan[1] + 0.045], [pan[2] + 0.034, pan[1] + 0.045], [pan[2] + 0.034, under + 0.03], [pan[2] - 0.034, under + 0.03]], 0.008, ps * (inner + 0.002)), FRAME]]);
  if (a.steer) out.push([[box(0.085, 0.13, 0.13, BOX.x, -0.195, z + BOX.z), IRON], [cylY(0.045, 0.045, 0.02, BOX.x, -0.125, z + BOX.z, 14), STEEL], [cylY(0.022, 0.022, 0.06, BOX.x, -0.275, z + BOX.z, 12), STEEL], [bar([BOX.x, -0.17, z + BOX.z - 0.05], [BOX.x - 0.02, 0.10, z + BOX.z - 0.10], 0.012, 8), STEEL]]);
  return out;
}

// --- what moves ------------------------------------------------------------------------------------------------------

const eye = (y, r = 0.030, w = 0.060) => [[cylX(r, w, 0, y, 0, 14), IRON], [cylX(r * 0.72, w + 0.006, 0, y, 0, 12), RUBBER], [cylX(r * 0.42, w + 0.010, 0, y, 0, 8), STEEL]];
/** A link of length len along +Y from one eye to the other, bolts along X. bow: how far its middle is bent towards +X. */
function linkGeometry(len, r, bow = 0) {
  const tube = bow ? bent([[0, 0.02, 0], [0, len * 0.14, 0], [bow, len * 0.27, 0], [bow, len * 0.73, 0], [0, len * 0.86, 0], [0, len - 0.02, 0]], r, 40, 10) : cylY(r, r, len - 0.05, 0, len / 2, 0, 12);
  return dusty([[tube, FRAME], ...eye(0), ...eye(len), [cylY(r * 1.25, r * 1.25, 0.028, 0, 0.05, 0, 8), STEEL], [cylY(r * 1.25, r * 1.25, 0.028, 0, len - 0.05, 0, 8), STEEL]], 0.3);
}
const ball = (y) => [new THREE.SphereGeometry(0.021, 12, 9).translate(0, y, 0), IRON];
const rodGeometry = (len, r) => dusty([[cylY(r, r, len, 0, len / 2, 0, 10), STEEL], ball(0), ball(len), [cylY(r * 1.45, r * 1.45, 0.07, 0, 0.07, 0, 8), IRON], [cylY(r * 1.45, r * 1.45, 0.07, 0, len - 0.07, 0, 8), IRON]], 0.25);

// A coil at two lengths; the shape in between is a straight mix, so the coils close up while the wire stays round.
const SHORT = 0.10, LONG = 0.60;
function coilGeometry(turns, radius, wire) {
  const n = Math.round(turns * 18), ring = 7, index = [];
  for (let i = 0; i < n; i++) for (let k = 0; k < ring; k++) { const p = i * (ring + 1) + k, q = p + ring + 1; index.push(p, q, p + 1, q, q + 1, p + 1); }
  // The ring round the wire is set out from the coil's own radius, so the two lengths match corner for corner.
  const at = (len) => {
    const pos = [], nor = [], full = 2 * Math.PI * turns * radius, l = Math.hypot(full, len), rise = len / l, run = full / l;
    for (let i = 0; i <= n; i++) {
      const w = i / n * Math.PI * 2 * turns, c = Math.cos(w), s = Math.sin(w);
      for (let k = 0; k <= ring; k++) {
        const t = k / ring * Math.PI * 2, out = Math.cos(t), up = Math.sin(t), x = c * out + s * rise * up, y = run * up, z = s * out - c * rise * up;
        nor.push(x, y, z); pos.push(radius * c + wire * x, i / n * len + wire * y, radius * s + wire * z);
      }
    }
    return [new THREE.Float32BufferAttribute(pos, 3), new THREE.Float32BufferAttribute(nor, 3)];
  };
  const g = new THREE.BufferGeometry();
  g.setIndex(index); g.setAttribute('position', at(SHORT)[0]); g.setAttribute('normal', at(0.28)[1]); g.morphAttributes.position = [at(LONG)[0]];
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

/** Half a prop shaft from its joint at the origin along +Y: the tube, or the splined shaft that slides in it. */
function shaftGeometry(len, slides) {
  const parts = [[cylX(0.013, 0.092, 0, 0, 0, 8), STEEL], [cylZ(0.013, 0.013, 0.092, 0, 0, 0, 8), STEEL]];
  for (const s of [1, -1]) parts.push([box(0.016, 0.07, 0.034, s * 0.042, 0.022, 0), IRON], [box(0.034, 0.062, 0.016, 0, -0.018, s * 0.042), IRON]);
  parts.push([cylY(0.031, 0.045, 0.03, 0, 0.066, 0, 14), IRON]);
  if (slides) parts.push([cylY(0.021, 0.021, len - 0.07, 0, 0.07 + (len - 0.07) / 2, 0, 14), CHROME]);
  else parts.push([cylY(0.033, 0.033, len - 0.13, 0, 0.07 + (len - 0.13) / 2, 0, 16), 0x5a5b5c], [cylY(0.039, 0.036, 0.06, 0, len - 0.03, 0, 16), IRON], [box(0.012, 0.03, 0.03, 0.034, len * 0.45, 0), STEEL]);
  return merged(parts);
}

const _a = new Float64Array(3), _p = new THREE.Vector3(), _q = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4(), _r = new THREE.Quaternion();
const shade = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
const pose = (o, b) => { o.position.set(b.px, b.py, b.pz); o.quaternion.set(b.qx, b.qy, b.qz, b.qw); };

/**
 * The running gear of a vehicle, for a view of any kind: brackets, links, coil-overs, shafts, bars and steering.
 * `members` lists what stretches between two mounts, with `from` and `to` as last placed, in the world.
 */
export class Suspension {
  constructor(scene, vehicle) {
    this.v = vehicle;
    const cfg = vehicle.cfg, fit = this.fit = fitOf(cfg), std = (o) => new THREE.MeshStandardMaterial(o);
    const metal = std({ vertexColors: true, roughness: 0.62, metalness: 0.32 }), bright = std({ color: CHROME, roughness: 0.18, metalness: 0.55 });
    const coil = COILS[fit.springs] || COILS.stock, coilMat = std({ color: coil.colour, roughness: 0.42, metalness: 0.15 });
    this.root = new THREE.Group(); scene.add(this.root);
    const add = (geo, mat = metal) => { const m = shade(new THREE.Mesh(geo, mat)); m.frustumCulled = false; this.root.add(m); return m; };
    this.members = [];
    const member = (name, meshes, from, to, more = {}) => { const m = { name, meshes, fromAt: from, toAt: to, from: new THREE.Vector3(), to: new THREE.Vector3(), ...more }; this.members.push(m); return m; };

    this.onChassis = add(dusty(cfg.axles.flatMap((a, i) => chassisMounts(cfg, i).flat()), 0.22));
    this.onAxle = cfg.axles.map((a, i) => add(dusty(axleMounts(cfg, i).flat())));
    this.knuckles = vehicle.wheels.map((w) => (w.steers ? add(dusty(knuckleParts(cfg, w.side))) : null));

    const long = fit.dampers === 'long', rodGeo = cylY(long ? 0.0125 : 0.0105, long ? 0.0125 : 0.0105, 1, 0, 0.5, 0, 12);
    this.struts = []; this.bars = []; this.shafts = [];
    vehicle.axles.forEach((ax, i) => {
      const a = ax.cfg, d = i === 0 ? -1 : 1;
      ax.links.forEach((l, k) => {
        const across = k === 3, m = add(linkGeometry(l.L0, across ? 0.017 : k === 2 ? 0.020 : 0.024, across ? 0.058 : 0));
        member(`${a.name} ${['lower link', 'lower link', 'upper link', 'Panhard rod'][k]}`, [m], ['chassis', [l.cx, l.cy, l.cz]], [ax, [l.bx, l.by, l.bz]], { across, bow: across ? Math.sign(l.bz) : 1, L0: l.L0 });
      });
      // Coil-over: the body on the axle, the rod on the tower. The body is as long as the shortest the strut gets allows.
      const body = Math.max(0.13, a.springLen - a.bumpTravel - 0.052), r = long ? 0.032 : 0.026, turns = 5.2 + 9 * (a.springLen - 0.36);
      const lower = merged([...eye(0, 0.022, 0.046), [cylY(r, r, body - 0.02, 0, 0.02 + (body - 0.02) / 2, 0, 18), long ? ALLOY : 0x2e3136], [cylY(r + 0.004, r + 0.004, 0.012, 0, body - 0.004, 0, 18), long ? 0x1c4f86 : 0x202224],
        [cylY(0.069, 0.060, 0.010, 0, 0.044, 0, 22), FRAME], [cylY(r + 0.009, r + 0.009, 0.022, 0, 0.032, 0, 18), long ? 0x1c4f86 : STEEL]]);
      const upper = merged([...eye(0, 0.022, 0.046), [cylY(0.060, 0.069, 0.010, 0, 0.036, 0, 22), FRAME], [cylY(0.03, 0.03, 0.02, 0, 0.024, 0, 14), FRAME], [cylY(0.022, 0.017, 0.04, 0, 0.06, 0, 12), RUBBER]]);
      const coilGeo = coilGeometry(turns, 0.056, coil.wire);
      for (const s of ax.struts) {
        const parts = [add(lower), add(upper), add(rodGeo, bright), add(coilGeo, coilMat)];
        parts[3].morphTargetInfluences = [0];
        this.struts.push(member(`${a.name} coil-over`, parts, ['chassis', [s.cx, s.cy, s.cz]], [ax, [s.bx, s.by, s.bz]], { body }));
      }
      // Anti-roll bar: an arm on either end, and a drop link from it to the axle; unhooked, the link is tied up along the rail.
      const drop = BAR.drop + (a.springLen - 0.36) + Math.max(0, a.droopTravel - 0.135) * 0.7;
      const armGeo = dusty([[cylY(0.012, 0.012, BAR.arm, 0, BAR.arm / 2, 0, 10), STEEL], [cylX(0.024, 0.03, 0, 0, 0, 12), IRON], [cylX(0.018, 0.026, 0, BAR.arm, 0, 10), IRON]], 0.2), linkGeo = dusty([[cylY(0.009, 0.009, drop, 0, drop / 2, 0, 8), STEEL], [cylX(0.016, 0.026, 0, 0, 0, 10), RUBBER], [cylX(0.016, 0.026, 0, drop, 0, 10), RUBBER]], 0.2);
      for (const s of [1, -1]) {
        const strap = fit.bars === 'off' ? add(merged([[box(0.05, 0.028, 0.012, 0, 0, 0), 0xd86a1c]])) : null;
        this.bars.push({ ax, a, d, s, drop, strap, arm: add(armGeo), link: member(`${a.name} drop link`, [add(linkGeo)], null, null, { loose: fit.bars === 'off' }) });
      }
      // Prop shaft, from the transfer case to the pinion.
      const zOut = this._stretched(cfg, i === 0 ? 0.30 : -0.55), from = [0.03, -0.36, zOut], to = [a.ground[0][0], 0, d * 0.375], len = Math.hypot(from[0] - to[0], from[1] - a.y - to[1], from[2] - a.z - to[2]);
      this.shafts.push(member(`${a.name} prop shaft`, [add(shaftGeometry(len * 0.60, false)), add(shaftGeometry(len * 0.62, true))], ['chassis', from], [ax, to], { ax }));
    });

    // Steering: a tie rod from knuckle to knuckle, a drag link from the pitman arm to the right-hand one.
    this.steer = null;
    const steered = vehicle.wheels.filter((w) => w.steers);
    if (steered.length === 2) {
      const [L, R] = steered, a = cfg.axles[L.axle], half = cfg.track / 2, rest = [-half + DRAG[0], a.y + DRAG[1], a.z + DRAG[2]], end = [BOX.x, BOX.y - fit.lift, a.z + BOX.z - BOX.arm];   // a lift comes with a dropped pitman arm, so that the drag link keeps its slope
      this.steer = {
        L, R, a, reach: end[0] - rest[0],
        tie: member('tie rod', [add(rodGeometry(2 * (half - TIE_IN), 0.0145))], null, null, { L0: 2 * (half - TIE_IN) }),
        drag: member('drag link', [add(rodGeometry(Math.hypot(end[0] - rest[0], end[1] - rest[1], end[2] - rest[2]), 0.0145))], null, null, { L0: Math.hypot(end[0] - rest[0], end[1] - rest[1], end[2] - rest[2]) }),
        pitman: add(dusty([[bar([0, 0.008, 0], [0, 0.008 - fit.lift, -BOX.arm], 0.019, 8, 0.013), IRON], [cylY(0.028, 0.028, 0.036, 0, 0.012, 0, 12), IRON], [cylY(0.015, 0.015, 0.045, 0, -fit.lift, -BOX.arm, 10), STEEL]], 0.2)),
      };
    }
  }

  /** Where the body draws a point made for the stock wheelbase: the transfer case sits in the stretching middle. */
  _stretched(cfg, z) {
    const a = -1.43 + 0.65, b = 1.32 - 0.65, df = cfg.axles[0].z - 1.32, dr = cfg.axles[1].z + 1.43;
    return z + dr + (df - dr) * (z - a) / (b - a);
  }

  /** A point of a body, in the world. */
  _at(body, p, out) { body.toWorld(p[0], p[1], p[2], _a); return out.set(_a[0], _a[1], _a[2]); }
  _onKnuckle(w, p, out) { const k = this.knuckles[w.i]; return out.set(p[0], p[1], p[2]).applyQuaternion(k.quaternion).add(k.position); }

  /** Lay a mesh along from -> to, its X towards `side` as far as the line allows. */
  _lay(mesh, from, to, side, stretch = 1) {
    _y.subVectors(to, from).normalize(); _z.crossVectors(side, _y).normalize(); _x.crossVectors(_y, _z);
    mesh.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)); mesh.position.copy(from); mesh.scale.set(1, stretch, 1);
  }

  update() {
    const v = this.v, c = v.chassis, across = this._across ||= new THREE.Vector3(), along = this._along ||= new THREE.Vector3();
    pose(this.onChassis, c);
    v.axles.forEach((ax, i) => pose(this.onAxle[i], ax.body));
    for (const w of v.wheels) {
      const k = this.knuckles[w.i];
      if (!k) continue;
      const b = v.axles[w.axle].body;
      pose(k, b); this._at(b, [w.lx, 0, 0], k.position); k.quaternion.multiply(_r.setFromAxisAngle(UP, w.steer));
    }
    across.set(c.r00, c.r10, c.r20); along.set(c.r02, c.r12, c.r22);
    for (const m of this.members) {
      if (!m.fromAt) continue;
      this._at(c, m.fromAt[1], m.from); this._at(m.toAt[0].body, m.toAt[1], m.to);
      const len = m.from.distanceTo(m.to);
      if (m.L0) {   // a link; the bow of the Panhard rod points away from the differential
        if (m.across) this._lay(m.meshes[0], m.from, m.to, _p.copy(along).multiplyScalar(m.bow), len / m.L0);
        else this._lay(m.meshes[0], m.from, m.to, across, len / m.L0);
      }
    }
    for (const m of this.struts) {
      const [lower, upper, rod, coil] = m.meshes, len = m.from.distanceTo(m.to);
      this._lay(lower, m.to, m.from, along); this._lay(upper, m.from, m.to, along); this._lay(rod, m.from, m.to, along, Math.max(0.02, len - m.body + 0.015));
      this._lay(coil, m.to, m.from, along); coil.position.addScaledVector(_y, 0.050); coil.morphTargetInfluences[0] = (Math.max(0.03, len - 0.050 - 0.041) - SHORT) / (LONG - SHORT);
    }
    for (const m of this.shafts) {
      const w = m.ax.wheels, turn = (w[0].angle + w[1].angle) / 2 * v.cfg.final;
      this._lay(m.meshes[0], m.from, m.to, across); m.meshes[0].quaternion.multiply(_r.setFromAxisAngle(UP, turn));
      this._lay(m.meshes[1], m.to, m.from, across); m.meshes[1].quaternion.multiply(_r.setFromAxisAngle(UP, -turn));
    }
    for (const b of this.bars) this._bar(b, across);
    if (this.steer) this._steering(along);
  }

  // The arm turns about the bar until the drop link spans from its end to the bracket on the axle.
  _bar(b, across) {
    const c = this.v.chassis, by = BAR.y, bz = b.a.z + b.d * BAR.z, x = b.s * BAR.x, m = b.link;
    let ey, ez;
    if (m.loose) {   // tied up: arm level along the rail, the link folded back under it
      ey = by + 0.045; ez = bz - b.d * Math.sqrt(BAR.arm * BAR.arm - 0.045 * 0.045);
      this._at(c, [x, ey, ez], m.from); this._at(c, [x, by - 0.035, ez + b.d * Math.sqrt(b.drop * b.drop - (ey - by + 0.035) ** 2)], m.to);
      this._at(c, [x - b.s * 0.004, by + 0.012, bz - b.d * 0.13], b.strap.position); b.strap.quaternion.set(c.qx, c.qy, c.qz, c.qw); b.strap.scale.set(1, 3.2, 1);
    } else {
      this._at(b.ax.body, [x, BAR.atY, b.d * BAR.atZ], m.to);
      const rx = m.to.x - c.px, ry = m.to.y - c.py, rz = m.to.z - c.pz, py = rx * c.r01 + ry * c.r11 + rz * c.r21 - by, pz = rx * c.r02 + ry * c.r12 + rz * c.r22 - bz, px = rx * c.r00 + ry * c.r10 + rz * c.r20 - x;
      const D = Math.max(0.03, Math.hypot(py, pz)), l2 = Math.sqrt(Math.max(0.01, b.drop * b.drop - px * px)), k = Math.max(-1, Math.min(1, (BAR.arm * BAR.arm + D * D - l2 * l2) / (2 * BAR.arm * D)));
      const h = Math.sqrt(1 - k * k), uy = py / D, uz = pz / D, side = b.d < 0 ? 1 : -1;   // of the two ways to bend, the one with the arm above
      ey = by + BAR.arm * (uy * k + uz * h * side); ez = bz + BAR.arm * (uz * k - uy * h * side);
      this._at(c, [x, ey, ez], m.from);
    }
    this._at(c, [x, by, bz], _q);
    this._lay(b.arm, _p.copy(_q), m.from, across);
    this._lay(m.meshes[0], m.from, m.to, across, m.from.distanceTo(m.to) / b.drop);
  }

  _steering(along) {
    const { L, R, a, reach, tie, drag, pitman } = this.steer, c = this.v.chassis;
    this._onKnuckle(L, TIE(1), tie.from); this._onKnuckle(R, TIE(-1), tie.to);
    this._lay(tie.meshes[0], tie.from, tie.to, along, tie.from.distanceTo(tie.to) / tie.L0);
    this._onKnuckle(R, DRAG, drag.from);
    // The pitman arm swings to where the drag link, which keeps its length, puts it.
    const rx = drag.from.x - c.px, ry = drag.from.y - c.py, rz = drag.from.z - c.pz, x = rx * c.r00 + ry * c.r10 + rz * c.r20, th = Math.asin(Math.max(-0.96, Math.min(0.96, (x + reach - BOX.x) / BOX.arm)));
    this._at(c, [BOX.x, BOX.y, a.z + BOX.z], pitman.position); pitman.quaternion.set(c.qx, c.qy, c.qz, c.qw).multiply(_r.setFromAxisAngle(UP, -th));
    this._at(c, [BOX.x + BOX.arm * Math.sin(th), BOX.y - this.fit.lift, a.z + BOX.z - BOX.arm * Math.cos(th)], drag.to);
    this._lay(drag.meshes[0], drag.from, drag.to, along, drag.from.distanceTo(drag.to) / drag.L0);
  }
}
