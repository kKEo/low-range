// Upgrades: lifts, springs, dampers, tyres and so on, fitted to any vehicle on top of its spec.
//
// A pick says which choice is taken for each option: { lift: '5', tyres: '35', ... }. applyUpgrades turns a
// vehicle's spec and a pick into a new spec, from which buildVehicle works out the rest as for any vehicle: the
// spring preload, the ride height, the load on each axle. What was fitted is kept in the spec as `fit`, which is
// what the drawing reads. With nothing picked the spec comes back as it went in, so the truck drives as before.
// Plain data in, plain data out: no drawing and no browser here, so the tools and the tests run it under Node.
//
// Where the figures come from (looked up in December 2026):
// - Springs: aftermarket coils for a solid-axle Jeep Wrangler ride at about 150 lb/in (26 N/mm), so the stock truck,
//   at 35 and 39 N/mm, is already on the firm side; a fifth softer and a quarter stiffer span what is sold.
// - Tyres: the sizes are the nominal ones; a mounted tyre measures about half an inch less. A 33x12.50R17 all-terrain
//   weighs 61 lb (BFGoodrich KO2), a 35x12.50R17 mud tyre 74 lb and a 37x12.50R17 77 lb (BFGoodrich KM3).
// - Wheel spacers: 30 mm is the common size for a Land Rover Defender, 1.25 inch (32 mm) for a Jeep. The 5 cm one is
//   the thick end of what is made.
// - Axle gears: 4.10 suits 32 and 33 inch tyres, 4.56 a 35, 4.88 a 37 (Jeep re-gearing charts).
// What the parts weigh and how they are fitted beyond that is this simulator's own estimate.

const choice = (id, name, tip) => ({ id, name, tip });

/** What can be fitted. The first choice of every option is the vehicle as it comes. */
export const OPTIONS = [
  { id: 'lift', name: 'Lift', tip: 'Longer springs and dampers that raise the body over the axles.', choices: [
    choice('0', 'None', 'The height it comes with.'),
    choice('5', '+5 cm', 'More clearance under the body, and room for bigger tyres. It leans over a little sooner.'),
    choice('10', '+10 cm', 'The most clearance under the body. The higher centre of gravity makes it tip sooner on side slopes.'),
  ] },
  { id: 'springs', name: 'Springs', tip: 'How stiff the coils are. The dampers are matched to them.', choices: [
    choice('stock', 'Stock', 'The coils it comes with.'),
    choice('soft', 'Soft', '20 % softer: the axles follow the ground better, and the body leans more.'),
    choice('heavy', 'Heavy duty', '25 % stiffer: less lean and dive, and less grip on broken ground.'),
  ] },
  { id: 'dampers', name: 'Dampers', tip: 'How far a wheel can drop before its damper is fully out.', choices: [
    choice('stock', 'Stock', 'The dampers it comes with.'),
    choice('long', 'Long travel', '6 cm more droop, so a wheel stays on the ground longer.'),
  ] },
  { id: 'bars', name: 'Anti-roll bars', tip: 'The bars that tie the left and the right side together.', choices: [
    choice('on', 'Connected', 'Less lean in corners.'),
    choice('off', 'Disconnected', 'The axles twist more easily over rocks, and the body leans more in corners.'),
  ] },
  { id: 'tyres', name: 'Tyres', tip: 'Bigger tyres raise the axles too, which a lift does not. They are heavier and slower to spin up.', choices: [
    choice('32', 'Stock size', 'The tyres it comes with, about 32 inch on the stock truck.'),
    choice('33', '33 inch', 'A little taller and wider. They fit without a lift.'),
    choice('35', '35 inch', '3 cm more clearance under the axles. They need a lift.'),
    choice('37', '37 inch', '6 cm more clearance under the axles, and a good deal of weight. They need a lift and lower axle gears.'),
  ] },
  { id: 'spacers', name: 'Wheel spacers', tip: 'Rings behind the wheels that move them outwards.', choices: [
    choice('0', 'None', 'The track it comes with.'),
    choice('3', '+3 cm a side', 'A steadier stance, and room for wide tyres at full lock.'),
    choice('5', '+5 cm a side', 'The widest stance. The wheels stand out past the arches.'),
  ] },
  { id: 'gears', name: 'Axle gears', tip: 'The ratio in the axles. Lower gears win back the pull that big tyres take away.', choices: [
    choice('410', 'Stock', 'The gears it comes with, 4.10 on the stock truck.'),
    choice('456', '4.56', 'About right for 35 inch tyres.'),
    choice('488', '4.88', 'About right for 37 inch tyres. The engine turns faster on the road.'),
  ] },
];

/** A full pick: every option, with anything missing or unknown set to the vehicle as it comes. */
export function cleanPick(pick) {
  const out = {};
  for (const o of OPTIONS) { const want = pick && Object.hasOwn(pick, o.id) ? String(pick[o.id]) : ''; out[o.id] = o.choices.some((c) => c.id === want) ? want : o.choices[0].id; }
  return out;
}

/** Ready-made sets. */
export const KITS = [
  { id: 'stock', name: 'Stock', tip: 'The vehicle as it comes.', pick: cleanPick({}) },
  { id: 'trail', name: 'Trail', tip: 'A 5 cm lift, long-travel dampers and 33 inch tyres: more clearance, and still at home on the road.', pick: cleanPick({ lift: '5', dampers: 'long', tyres: '33' }) },
  { id: 'rock', name: 'Rock crawler', tip: 'A 10 cm lift on soft springs, 37 inch tyres on spacers, 4.88 gears and the anti-roll bars off: for climbing over things slowly.', pick: cleanPick({ lift: '10', springs: 'soft', dampers: 'long', bars: 'off', tyres: '37', spacers: '5', gears: '488' }) },
];

/** A pick as a short text that can stand in an address: 'lift-5.tyres-35', and '' for the vehicle as it comes. */
export function kitText(pick) {
  const p = cleanPick(pick);
  return OPTIONS.filter((o) => p[o.id] !== o.choices[0].id).map((o) => `${o.id}-${p[o.id]}`).join('.');
}

/** The pick a text stands for. What it does not know is left as the vehicle comes. */
export function parseKit(text) {
  const pick = {};
  if (typeof text === 'string') for (const part of text.slice(0, 200).split('.')) { const m = /^([a-z]+)-([a-z0-9]+)$/.exec(part); if (m) pick[m[1]] = m[2]; }
  return cleanPick(pick);
}

/**
 * The pick a person means on a command line: the id of a ready-made kit ("rock") or a text like "lift-5.tyres-35".
 * Throws an Error that says what can be written when it is neither.
 */
export function kitNamed(text) {
  if (!text) return cleanPick({});
  const kit = KITS.find((k) => k.id === text), pick = kit ? kit.pick : parseKit(text);
  if (!kit && kitText(pick).split('.').length !== text.split('.').length || !kit && !kitText(pick)) throw new Error(`"${text}" is not a set of upgrades. Use one of ${KITS.map((k) => k.id).join(', ')}, or parts joined by dots, for example lift-5.tyres-35. The parts: ${OPTIONS.map((o) => o.choices.slice(1).map((c) => `${o.id}-${c.id}`).join(' ')).join(' ')}.`);
  return pick;
}

// --- what the choices are worth ----------------------------------------------------------------------------

const LIFT = { 0: 0, 5: 0.05, 10: 0.10 };
const SPRINGS = { stock: 1, soft: 0.8, heavy: 1.25 };
const DROOP = 0.06;                    // how much longer the long-travel dampers are
// radius and width in metres, the weight of the tyre in kg, the final ratio its size asks for.
const OWN_TYRE_KG = 23;                // the stock 32 inch all-terrain
const TYRES = { 33: { radius: 0.419, width: 0.29, kg: 27.7 }, 35: { radius: 0.4445, width: 0.318, kg: 33.7 }, 37: { radius: 0.470, width: 0.318, kg: 36 } };
const SPACERS = { 0: 0, 3: 0.03, 5: 0.05 };
const WHEEL_KG = 40;                   // a wheel with its stock tyre and brake, for what moving it outwards does to the axle's inertia
const GEARS = { 456: 4.56, 488: 4.88 };
// A lift comes with drop brackets for the lower links and the Panhard rod, as long as the lift is high: they keep the
// slope the links had. Without them the push of the prop shaft steers the axles, and the truck veers under throttle.
const BRACKET_DROP = 1;                // of the lift

// --- does it fit? ------------------------------------------------------------------------------------------

const ARCH = 0.60;                     // the wheel arch: its radius, about where the axle sits before a lift (drawn in render/truck.js)
const ARCH_GAP = 0.01, COIL_GAP = 0.004;   // the least room left over
const COIL = 0.08;                     // outer radius of a spring with its wire
const CRUSH = 0.06;                    // how far a bump stop is squeezed before it is flat (strut.hardAt in the stock spec)

/** How far the wheel centre comes up when one side is on its bump stop and the other hangs at full droop. */
const rise = (a, track) => (a.bumpTravel - a.droopTravel) / 2 + (a.bumpTravel + a.droopTravel) / 2 * (track / 2 / a.springX);
/** The angle of the inside wheel at full lock (see Steering in physics/components.js). */
const inside = (lock, L, half) => { const t = Math.tan(lock); return Math.atan(L * t / (L - half * t)); };

/**
 * The room the tyres of a spec have, in metres, at the worst spot: { arch, coil }. arch: between the tread and
 * the wheel arch, with the axle twisted as far as it goes or both wheels on crushed bump stops. coil: between
 * the inner face of the tyre and the spring, at full steering lock. Below zero they rub.
 */
export function tyreRoom(spec) {
  const lift = spec.fit ? spec.fit.lift : 0, L = spec.axles[0].z - spec.axles[1].z, half = spec.track / 2;
  let arch = Infinity, coil = Infinity;
  for (const a of spec.axles) {
    arch = Math.min(arch, ARCH + lift - spec.tire.radius - Math.max(rise(a, spec.track), a.bumpTravel + CRUSH));
    const turn = a.steer ? inside(spec.steer.max, L, half) : 0;
    coil = Math.min(coil, (half - a.springX) * Math.cos(turn) - spec.tire.width / 2 - COIL);
  }
  return { arch, coil };
}

const copy = (v) => (Array.isArray(v) ? v.map(copy) : v !== null && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v);
const nameOf = (id, value) => OPTIONS.find((o) => o.id === id).choices.find((c) => c.id === value).name;

/**
 * Fit the picked upgrades to a spec, which is left as it was. Returns { spec, fitted, faults }: `fitted` names
 * the parts that had to go on along with them, `faults` says what does not fit and what to pick instead.
 */
export function applyUpgrades(spec, pick) {
  const p = cleanPick(pick);
  if (!kitText(p)) return { spec, fitted: [], faults: [] };
  const s = build(spec, p), fitted = [], faults = [];
  if (p.tyres !== '32' && TYRES[p.tyres].radius <= spec.tire.radius) faults.push(`This vehicle already has tyres as big as ${nameOf('tyres', p.tyres)} ones: pick bigger tyres, or leave its own on`);
  else if (s.short) {
    // Say which lift would do it, or that none does.
    const lifts = OPTIONS[0].choices.filter((c) => LIFT[c.id] > LIFT[p.lift] && !build(spec, { ...p, lift: c.id }).short);
    const alone = p.tyres !== '32' && build(spec, cleanPick({ tyres: p.tyres, lift: p.lift })).short, what = alone ? `${nameOf('tyres', p.tyres)} tyres` : 'These upgrades together';
    faults.push(lifts.length ? `${what} need a ${p.lift === '0' ? '' : 'higher '}lift: pick ${lifts[0].name}${lifts[0].id === '10' ? '' : ' or more'}` : `${what} do not fit under the wheel arches of this vehicle, not even with a lift: pick smaller tyres or thinner wheel spacers`);
  }
  const fit = s.spec.fit;
  if (fit.stops > 0) fitted.push(`bump stops ${Math.round(fit.stops * 1000)} mm longer, to keep the tyres off the wheel arches`);
  if (fit.brackets) fitted.push(`link drop brackets, ${Math.round(BRACKET_DROP * fit.lift * 100)} cm, so that it still runs straight under throttle`);
  if (s.lockLost > 0.004) fitted.push(`steering stops set ${Math.max(1, Math.round(s.lockLost * 180 / Math.PI))}° in, to keep the wide tyres off the springs${p.spacers === '5' ? '' : ' (wheel spacers give it back)'}`);
  return { spec: s.spec, fitted, faults };
}

/** The spec with a full pick fitted: { spec, short: the tyres rub on the arches whatever is done, lockLost: radians of steering lock given up }. */
function build(base, p) {
  const s = copy(base), t = s.tire, lift = LIFT[p.lift], rate = SPRINGS[p.springs], out = SPACERS[p.spacers], brackets = lift > 0, drop = BRACKET_DROP * lift;
  const before = tyreRoom(base);
  const fit = s.fit = { lift, springs: p.springs, dampers: p.dampers, bars: p.bars, tyres: p.tyres, spacers: out, gears: p.gears, brackets, stops: 0 };

  // Tyres: a bigger one weighs more, most of it far out; carries more before its grip fades; and has more sidewall to give.
  let heavier = 0;
  if (p.tyres !== '32') {
    const n = TYRES[p.tyres], r0 = t.radius, w0 = t.width;
    heavier = n.kg - OWN_TYRE_KG;
    t.inertia += n.kg * (0.8 * n.radius) ** 2 - OWN_TYRE_KG * (0.8 * r0) ** 2;
    t.N0 *= n.radius * n.width / (r0 * w0);
    t.rimAt += (n.radius - r0) * 0.8;
    t.radius = n.radius; t.width = n.width;
  }
  const half0 = base.track / 2, half = half0 + out;
  s.track = base.track + 2 * out;
  if (GEARS[p.gears]) s.final = GEARS[p.gears];

  s.axles.forEach((a) => {
    // The mounts of the struts stay where they are on the body; the axle goes down, and the spring is that much longer.
    a.y -= lift; a.springLen += lift;
    if (brackets) { for (const i of [0, 1, 3]) a.links[i][1] -= drop; }
    a.k *= rate; a.cBump *= Math.sqrt(rate); a.cReb *= Math.sqrt(rate);   // the same share of critical damping
    if (p.dampers === 'long') a.droopTravel += DROOP;
    if (p.bars === 'off') { a.kArb = 0; a.cArb = 0; }
    const swing = 2 * ((WHEEL_KG + heavier) * half * half - WHEEL_KG * half0 * half0);
    a.mass += 2 * heavier; a.iy += swing; a.iz += swing;
  });

  // Longer bump stops keep the tyres off the arches. How much longer they can be grows with the lift.
  const most = 0.02 + lift / 2, need = Math.min(ARCH_GAP, before.arch);
  while (tyreRoom(s).arch < need - 1e-9 && fit.stops < most - 1e-9) { fit.stops = Math.round((fit.stops + 0.005) * 1000) / 1000; for (const a of s.axles) a.bumpTravel -= 0.005; }
  const short = tyreRoom(s).arch < need - 1e-9;

  // The steering stops keep the tyres off the springs.
  const lock = s.steer.max, room = Math.min(COIL_GAP, before.coil);
  if (tyreRoom(s).coil < room - 1e-9) {
    const a = s.axles.find((x) => x.steer), L = s.axles[0].z - s.axles[1].z, c = (room + COIL + t.width / 2) / (half - a.springX);
    if (c < 1) { const T = Math.tan(Math.acos(c)); s.steer.max = Math.min(lock, Math.atan(L * T / (L + half * T))); }
  }
  return { spec: s, short, lockLost: lock - s.steer.max };
}

/**
 * What a built vehicle measures at rest, in SI units: clearance under the body and frame, axleClearance under
 * the lowest part of the axles, tyre (diameter), gearing (first gear in low range, all the way to the wheels),
 * cgHeight (centre of gravity of the whole truck) and lock (steering lock, radians).
 */
export function summary(cfg) {
  const low = (points) => points.reduce((m, p) => Math.min(m, p[1]), Infinity), half = cfg.track / 2 - cfg.tire.width / 2;
  const total = cfg.axles.reduce((m, a) => m + a.mass, cfg.chassis.mass);
  return {
    clearance: cfg.rideHeight + low(cfg.chassis.hull),
    axleClearance: Math.min(...cfg.axles.map((a) => cfg.rideHeight + a.y + low(a.ground.filter((g) => Math.abs(g[0]) < half)))),
    tyre: 2 * cfg.tire.radius,
    gearing: cfg.gears[0] * cfg.final * (cfg.features.transfer.includes('4L') ? cfg.low : 1),
    cgHeight: cfg.axles.reduce((m, a) => m + a.mass * (cfg.rideHeight + a.y), cfg.chassis.mass * cfg.rideHeight) / total,
    lock: cfg.steer.max,
  };
}
