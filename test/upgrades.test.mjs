// Checks the upgrades: what a pick may say, what each option does to the way the truck drives, that every one of
// them sits still and level, and that a vehicle without upgrades is the one it always was.
// Run: node test/upgrades.test.mjs
import { Vehicle } from '../src/physics/vehicle.js';
import { analyticGround } from '../src/physics/ground.js';
import { STOCK, VEHICLE, ENV } from '../src/physics/config.js';
import { SURF } from '../src/surfaces.js';
import { stockVehicle } from '../src/vehicles.js';
import { OPTIONS, KITS, cleanPick, parseKit, kitText, kitNamed, applyUpgrades, tyreRoom, summary } from '../src/upgrades.js';
import { ROOT, loadVehicle, rebuildIndex } from '../tools/vehicles.mjs';

const said = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
const saidAsync = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const DT = ENV.substep, DEG = 180 / Math.PI;
const cfgOf = (kit) => stockVehicle(kit).cfg;

// The list of options, and a pick as text and back.
{
  const ids = OPTIONS.map((o) => o.id).join(' '), stock = cleanPick(null);
  const round = [...KITS.map((k) => k.pick), ...OPTIONS.flatMap((o) => o.choices.map((c) => cleanPick({ [o.id]: c.id })))];
  const same = round.every((p) => JSON.stringify(parseKit(kitText(p))) === JSON.stringify(p) && /^[a-z0-9.-]*$/.test(kitText(p)));
  const worded = OPTIONS.every((o) => o.name && o.tip && o.choices.every((c) => c.name && c.tip)) && KITS.every((k) => k.name && k.tip);
  check(ids === 'lift springs dampers bars tyres spacers gears' && kitText(stock) === '' && same && worded, `pick: ${round.length} picks survive the way into an address and back; the rock kit reads "${kitText(KITS[2].pick)}"`);
  const odd = parseKit('lift-7.tyres-35.__proto__-5.constructor-1.<b>'), lost = said(() => kitNamed('lift-7'));
  check(kitText(odd) === 'tyres-35' && kitText(parseKit(42)) === '' && kitText({ lift: 5, nonsense: 1 }) === 'lift-5' && kitText(kitNamed('trail')) === kitText(KITS[1].pick) && /Use one of stock, trail, rock/.test(lost), `odd picks: what is not known is left as it comes; on the command line "${lost.slice(0, 64)}…"`);
}

// Without upgrades: the very same config, for the stock truck and for a vehicle file. With them: the spec given is not touched.
{
  const before = JSON.stringify(STOCK), none = applyUpgrades(STOCK, {}), all = applyUpgrades(STOCK, KITS[2].pick), built = stockVehicle('lift-5');
  const swb = await loadVehicle(ROOT, 'swb'), again = await loadVehicle(ROOT, 'swb', 'nothing-known');
  check(none.spec === STOCK && !none.fitted.length && !none.faults.length && !('fit' in STOCK) && stockVehicle().cfg === VEHICLE && stockVehicle('').cfg === VEHICLE && (await loadVehicle(ROOT, 'stock', KITS[0].pick)).cfg === VEHICLE
    && JSON.stringify(again.cfg) === JSON.stringify(swb.cfg) && !('fit' in swb.cfg) && JSON.stringify(STOCK) === before && all.spec !== STOCK, 'stock pick: the stock truck and the vehicle files are built exactly as without upgrades, and no spec is changed in place');
  check(built.cfg.id === 'stock' && built.cfg.fit.lift === 0.05 && kitText(built.pick) === 'lift-5' && Array.isArray(built.fitted) && (await loadVehicle(ROOT, 'truck-model', 'lift-5')).cfg.model === 'truck' && (await loadVehicle(ROOT, 'truck-model', kitNamed('rock'))).cfg.fit.lift === 0.10,
    'fitted: an upgraded vehicle keeps its id and carries what was fitted; a vehicle drawn from a model takes a lift and spacers too');
}

// The mounts on the body stay put under a lift, whatever is fitted.
{
  const top = (c) => c.axles.map((a) => a.y + a.springBy + a.springLen), a = top(VEHICLE), ok = ['5', '10'].every((l) => top(cfgOf(`lift-${l}`)).every((y, i) => Math.abs(y - a[i]) < 1e-12));
  const links = cfgOf('lift-10').axles[0].links, was = VEHICLE.axles[0].links;
  check(ok && links.every((l, i) => l[0] === was[i][0] && l[2] === was[i][2] && l[3] === was[i][3]) && links[0][1] < was[0][1] && links[2][1] === was[2][1] && Math.abs(was[0][1] - links[0][1] - 0.10) < 1e-12 && cfgOf('lift-5').fit.brackets && !cfgOf('springs-soft').fit.brackets, 'mounts: a lift leaves the tops of the struts where they are on the body; the lower links and the Panhard rod get drop brackets as long as the lift, and keep their slope');
}

// What fits: every pick that is let through has room for its tyres, and one that is refused is told what to pick.
{
  const base = tyreRoom(STOCK), all = [];
  const walk = (i, p) => { if (i === OPTIONS.length) { all.push(p); return; } for (const c of OPTIONS[i].choices) walk(i + 1, { ...p, [OPTIONS[i].id]: c.id }); };
  walk(0, {});
  let fits = 0, tight = 0, vague = 0, wrongAdvice = 0;
  for (const p of all) {
    const u = applyUpgrades(STOCK, p), r = tyreRoom(u.spec);
    if (!u.faults.length) { fits++; if (r.arch < Math.min(0.01, base.arch) - 1e-6 || r.coil < Math.min(0.004, base.coil) - 1e-6) tight++; continue; }
    const m = /pick \+(\d+) cm/.exec(u.faults[0]);
    if (!/pick/.test(u.faults[0])) vague++;
    if (m && applyUpgrades(STOCK, { ...p, lift: m[1] }).faults.length) wrongAdvice++;
  }
  const no = said(() => stockVehicle('tyres-37')), file = await saidAsync(() => loadVehicle(ROOT, 'swb', 'tyres-35')), bigger = applyUpgrades({ ...STOCK, tire: { ...STOCK.tire, radius: 0.45 } }, { tyres: '35', lift: '5' }).faults;
  check(fits > 0 && fits < all.length && !tight && !vague && !wrongAdvice && /37 inch tyres need a lift: pick \+5 cm or more/.test(no) && /Short wheelbase.*35 inch tyres need a lift/.test(file) && /already has tyres/.test(bigger[0]),
    `fit: of ${all.length} possible picks ${fits} fit with room at the arches and the springs, and following the advice makes the others fit: "${no}"`);
  const lock = (k) => cfgOf(k).steer.max * DEG, wide = stockVehicle('lift-5.tyres-35');
  check(lock('lift-5.tyres-35') < lock('') - 2 && Math.abs(lock('lift-5.tyres-35.spacers-5') - lock('')) < 1e-9 && wide.fitted.some((f) => /steering stops/.test(f)), `steering: 35 inch tyres on the stock track turn ${lock('lift-5.tyres-35').toFixed(0)}° instead of ${lock('').toFixed(0)}°, and on spacers all the way again`);
}

// --- driving ------------------------------------------------------------------------------------------------

const flat = analyticGround(() => 0, SURF.ASPHALT);
const run = (v, seconds, input) => { for (let i = 0, n = Math.round(seconds / DT); i < n; i++) { if (i % 16 === 0) { const [f, b, s] = input(v); v.applyDriver(f, b, s, 0, 0.016); } v.step(DT); } return v; };
const rest = () => [0, 0, 0];
const picks = [...KITS.map((k) => kitText(k.pick)), ...OPTIONS.flatMap((o) => o.choices.slice(1).map((c) => `${c.id === '35' || c.id === '37' ? 'lift-5.' : ''}${o.id}-${c.id}`))];

// Every option and kit, on every vehicle: level at rest, on springs loaded right, still, and straight ahead under full throttle.
for (const id of ['stock', ...(await rebuildIndex(ROOT, false)).vehicles.filter((e) => !e.model).map((e) => e.id)]) {
  let pitch = 0, sag = 0, creep = 0, shake = 0, drift = 0, worst = '', bad = [];
  for (const kit of picks) {
    const { cfg } = await loadVehicle(ROOT, id, kit), v = new Vehicle(flat, cfg);
    run(v, 4, rest);
    const y = v.chassis.py, x = v.chassis.px, z = v.chassis.pz, p = Math.abs(v.pitch) * DEG, s = Math.max(...v.axles.map((ax) => Math.abs(ax.struts[0].len - ax.cfg.springLen)));
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 2000; i++) { if (i % 16 === 0) v.applyDriver(0, 0, 0, 0, 0.016); v.step(DT); lo = Math.min(lo, v.chassis.py); hi = Math.max(hi, v.chassis.py); }
    const c = Math.hypot(v.chassis.px - x, v.chassis.pz - z);
    run(v, 7, () => [1, 0, 0]);
    const d = Math.abs(v.heading) * DEG;
    if (p > 0.5 || s > 0.008 || c > 0.005 || hi - lo > 0.0005 || Math.abs(y - cfg.rideHeight) > 0.012 || d > 1.5 || v.kmh < 45 || v.reseats || !Number.isFinite(y)) bad.push(`${kit}: pitch ${p.toFixed(2)}°, springs off by ${(s * 1000).toFixed(0)} mm, creep ${(c * 1000).toFixed(1)} mm, height off by ${((y - cfg.rideHeight) * 1000).toFixed(0)} mm, shaking ${((hi - lo) * 1000).toFixed(2)} mm, turned ${d.toFixed(1)}°, ${v.kmh.toFixed(0)} km/h`);
    pitch = Math.max(pitch, p); sag = Math.max(sag, s); creep = Math.max(creep, c); shake = Math.max(shake, hi - lo); if (d > drift) { drift = d; worst = kit; }
  }
  if (process.argv.includes('--print')) console.log(id, 'drift', drift.toFixed(2), worst);
  for (const b of bad) console.log(`     ${b}`);
  check(!bad.length, `${id}: all ${picks.length} options and kits rest level (at most ${pitch.toFixed(2)}° pitch), their springs within ${(sag * 1000).toFixed(1)} mm of their set length, creep ${(creep * 1000).toFixed(1)} mm in 2 s, and keep straight on to 7 s of full throttle (at most ${drift.toFixed(1)}° off, ${worst || 'stock'})`);
}

/** What a truck does, in numbers: each measured in a small test of its own. */
function measure(kit) {
  const cfg = cfgOf(kit), out = summary(cfg);
  // A steady bend at 40 km/h: how far the body leans over against its axles.
  let v = new Vehicle(flat, cfg);
  run(v, 1, rest); run(v, 8, (t) => [t.kmh < 40 ? 0.7 : 0, 0, 0.35]);
  out.lean = Math.abs(v.axles[0].roll + v.axles[1].roll) / 2 * DEG;
  // Standing across a 25° bank: how much of the weight the uphill wheels still carry.
  v = new Vehicle(analyticGround((x) => x * Math.tan(25 / DEG), SURF.ASPHALT), cfg);
  run(v, 3, rest);   // held by the brakes
  const N = v.wheels.reduce((s, w) => s + w.N, 0);
  out.uphill = v.wheels.reduce((s, w) => s + (w.side > 0 ? w.N : 0), 0) / N;
  // Opposite corners up, 26 cm and then 42, which is about as far as an axle can twist under the wheel arches: how much the least loaded wheel still carries, and how far the axles twist against each other.
  const ramp = (q) => Math.max(0, Math.min(1, 0.5 + q / 0.8));
  const twisted = (h) => run(new Vehicle(analyticGround((x, z) => h * (ramp(x) * ramp(z) + ramp(-x) * ramp(-z)), SURF.ASPHALT), cfg), 4, rest);
  v = twisted(0.42); out.far = Math.min(...v.wheels.map((w) => w.N)) / 1000;
  v = twisted(0.26);
  out.least = Math.min(...v.wheels.map((w) => w.N)) / 1000; out.twist = Math.abs(v.axles[0].roll - v.axles[1].roll) * DEG;
  // How far a hanging wheel drops: the truck held up by its body.
  out.droop = Math.max(...v.axles.map((ax) => ax.struts[0].max - ax.cfg.springLen));
  // From rest to 80 km/h in 4H, then a full stop.
  v = new Vehicle(flat, cfg); v.drive.transfer = 1;
  run(v, 1, rest);
  let t = 0; while (v.kmh < 80 && t < 20) { run(v, 0.02, () => [1, 0, 0]); t += 0.02; }
  out.to80 = t; out.rpm80 = v.drive.rpm;
  const z = v.chassis.pz; while (v.kmh > 1 && t < 60) { run(v, 0.02, () => [0, 1, 0]); t += 0.02; }
  out.stop = v.chassis.pz - z;
  // Pull at a crawl in low range: how hard the wheels push in first gear at full throttle, from the engine's torque through the gears.
  out.pull = 360 * out.gearing / cfg.tire.radius / 1000;
  return out;
}
const M = new Map(), of = (kit) => { if (!M.has(kit)) M.set(kit, measure(kit)); return M.get(kit); };
if (process.argv.includes('--print')) for (const kit of picks) console.log((kit || 'stock').padEnd(72), Object.entries(of(kit)).map(([k, x]) => `${k} ${x.toFixed(3)}`).join('  '));
{
  const s = of(''), l5 = of('lift-5'), l10 = of('lift-10'), cm = (x) => (x * 100).toFixed(0);
  check(l5.clearance - s.clearance > 0.045 && l10.clearance - s.clearance > 0.095 && Math.abs(l10.axleClearance - s.axleClearance) < 0.002 && s.uphill > l5.uphill + 0.005 && l5.uphill > l10.uphill + 0.005,
    `lift: ${cm(s.clearance)}, ${cm(l5.clearance)} and ${cm(l10.clearance)} cm under the body, the axles as low as before; across a 25° bank the uphill wheels carry ${cm(s.uphill)}, ${cm(l5.uphill)} and ${cm(l10.uphill)} % of the weight`);
  const soft = of('springs-soft'), heavy = of('springs-heavy');
  check(soft.lean > s.lean * 1.05 && heavy.lean < s.lean * 0.95 && soft.least > s.least && heavy.least < s.least, `springs: soft, stock and heavy lean ${[soft, s, heavy].map((m) => m.lean.toFixed(1)).join(', ')}° in a bend at 40 km/h, and leave ${[soft, s, heavy].map((m) => m.least.toFixed(2)).join(', ')} kN on the lightest wheel on twisted ground`);
  const off = of('bars-off');
  check(off.lean > s.lean * 1.05 && off.least > s.least && off.twist > s.twist, `anti-roll bars: disconnected, the truck leans ${off.lean.toFixed(1)}° instead of ${s.lean.toFixed(1)}°, and the lightest wheel on twisted ground keeps ${off.least.toFixed(2)} kN instead of ${s.least.toFixed(2)}`);
  const long = of('dampers-long');
  check(Math.abs(long.droop - s.droop - 0.06) < 1e-9 && long.far > s.far + 0.1, `long-travel dampers: a wheel can drop ${(long.droop * 100).toFixed(1)} cm instead of ${(s.droop * 100).toFixed(1)}, and on ground twisted by 42 cm the lightest wheel keeps ${long.far.toFixed(2)} kN instead of ${s.far.toFixed(2)}`);
  const t33 = of('tyres-33'), t35 = of('lift-5.tyres-35'), t37 = of('lift-5.tyres-37');
  check(t33.axleClearance > s.axleClearance + 0.005 && t35.axleClearance > s.axleClearance + 0.03 && t37.axleClearance > s.axleClearance + 0.055 && t35.to80 > l5.to80 + 0.05 && t37.to80 > t35.to80 && t37.pull < s.pull * 0.9,
    `tyres: ${cm(s.axleClearance)}, ${cm(t33.axleClearance)}, ${cm(t35.axleClearance)} and ${cm(t37.axleClearance)} cm under the axles for 32, 33, 35 and 37 inch; to 80 km/h takes ${[s, t33, t35, t37].map((m) => m.to80.toFixed(1)).join(', ')} s`);
  const s3 = of('spacers-3'), s5 = of('spacers-5');
  check(s3.uphill > s.uphill + 0.003 && s5.uphill > s3.uphill + 0.003, `wheel spacers: across a 25° bank the uphill wheels carry ${cm(s.uphill)}, ${cm(s3.uphill)} and ${cm(s5.uphill)} % of the weight`);
  const g4 = of('gears-456'), g8 = of('gears-488'), back = of('lift-5.tyres-37.gears-488');
  check(g4.pull > s.pull * 1.1 && g8.pull > g4.pull && Math.abs(back.pull / s.pull - 1) < 0.05 && back.to80 < t37.to80, `axle gears: 4.88 gears give 37 inch tyres ${(back.pull / s.pull * 100).toFixed(0)} % of the stock pull (${(t37.pull / s.pull * 100).toFixed(0)} % without them), and 80 km/h in ${back.to80.toFixed(1)} s instead of ${t37.to80.toFixed(1)}`);
  const rock = of(kitText(KITS[2].pick)), trail = of(kitText(KITS[1].pick));
  check(rock.clearance > trail.clearance && trail.clearance > s.clearance + 0.05 && rock.least > s.least && rock.gearing > s.gearing && rock.cgHeight > s.cgHeight + 0.1,
    `kits: ${[s, trail, rock].map((m) => `${cm(m.clearance)}/${cm(m.axleClearance)} cm clearance, crawl ratio ${m.gearing.toFixed(0)}, centre of gravity at ${cm(m.cgHeight)} cm`).join('; ')}`);
}
