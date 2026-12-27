// The ground from above with the ways that were driven on it.
//
//   routeMap(ctx, { routes, track, mode }) → an element, which draws itself and says what it waits for
//     ctx      what a page gets (app.js): the ground comes by ctx.ask('ground', { kind, id, version }), and with ctx.signal the map stops listening when the page is left
//     routes   the answer to the question `routes`: [{ drive, player, name, car, kit, started, points, rough, marks: [{ at, type, x, z }], stood: [[x, z, seconds]] }]
//     track    { kind, id, version, name }: whose ground to draw. 'own' and version 1 of 'world' are not on the server: then a plain grid, and a word why
//     mode     'drive'   the ways of one drive or one game, coloured by speed or by driver, with what happened marked on them
//              'track'   many ways over each other, so that those used much stand out, and the places where trucks stood longest or were recovered most
//
// The ways are there at once, and the ground comes under them when it is made (ground.js). It is made in a thread of its own and kept until
// the page is closed, so the open world, which takes some seconds, is made only once. Up on the map is +Z and left is +X, as in the game's editor.
//
// Names of starts and drivers were typed by players: they stand on the map as elements of their own, put there by el(), and not in the picture.
import { el, svg, table, choice, fold, empty, number, count, duration, speed, distance, moment, time, vehicle, playerName } from './kit.js';

const DRIVER = 'Driver', EDGES = [5, 10, 20, 40];     // km/h: where one colour ends and the next begins. The same on every map, so that maps can be compared
const LONG = 20;                 // seconds from which it is marked on a single way that the truck stood
const CAP = 120;                 // seconds that a truck counts at most each time it stands: whoever goes to make tea is not stuck
const PLACES = 10;               // on the list of a track
const COLOURED = 8;              // drivers with a colour of their own; more cannot be told apart
const REACH = 16;                // pixels from which the pointer finds something
const KEPT = 8;                  // labs whose ground is kept
/** What can be marked: its name, how it is drawn (from -1 to 1, +1 is down), what it is called when one is pointed at, and by how many pixels it is moved aside: a truck rolls over, stands and is recovered on one spot. */
const MARKS = {
  start: ['Put at a start', [[-0.75, -0.75], [0.75, -0.75], [0.75, 0.75], [-0.75, 0.75]], 'Put at a start'],
  recovered: ['Recovered', [[0, -1], [1, 0.8], [-1, 0.8]], 'Recovered: put on its wheels', [4, 0]],
  'rolled over': ['Rolled over', [[-1, -0.8], [1, -0.8], [0, 1]], 'Rolled over', [-4, 0]],
  edge: ['Over the edge', [[0, -1.1], [1.1, 0], [0, 1.1], [-1.1, 0]], 'Drove over the edge'],
  stood: [`Stood over ${LONG} s`, [[-0.9, -0.9], [-0.25, -0.9], [-0.25, 0.9], [0.25, 0.9], [0.25, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]], 'Stood here', [0, 10]],
};

// --- the ways, out of the flat lists of the record

/** One way: { x, z, v (km/h), t (seconds since it began): a list each, cuts: where each line begins }. A point with the speed -1 is where the truck was put, and no line goes to it (tally.js). */
export function wayOf(points) {
  const n = Math.floor(points.length / 4), way = { n, x: new Float32Array(n), z: new Float32Array(n), v: new Float32Array(n), t: new Float32Array(n), cuts: [] };
  for (let i = 0, t = 0; i < n; i++) {
    t += points[4 * i] / 10; way.t[i] = t; way.x[i] = points[4 * i + 1] / 10; way.z[i] = points[4 * i + 2] / 10; way.v[i] = Math.max(0, points[4 * i + 3] / 10);
    if (!i || points[4 * i + 3] < 0) way.cuts.push(i);
  }
  return way;
}
/** Which of the colours a speed has, 0 for the slowest. */
export const paceOf = (kmh) => { let i = 0; while (i < EDGES.length && kmh >= EDGES[i]) i++; return i; };

/**
 * The places where the most time was stood, or where the most trucks were recovered: [{ x, z, seconds, times, recovered, over, drivers }], the first the worst.
 *   by       'stood' or 'recovered'
 *   zones    of the ground, if it is known: who stands within a finish has arrived and is not stuck
 *   reach    metres from its middle that belong to a place
 */
export function placesOf(routes, { by = 'stood', zones = [], reach = 4, most = PLACES } = {}) {
  const goals = zones.map((z) => z.goal).filter(Boolean), arrived = (x, z) => goals.some((g) => Math.hypot(x - g[0], z - g[1]) < g[2] + 2);
  let all = [];
  for (const r of routes) {
    const who = r.player || r.drive;
    for (const [x, z, s] of r.stood || []) if (!arrived(x, z)) all.push({ x, z, who, sort: 'stood', seconds: Math.min(CAP, s) });
    for (const m of r.marks) if (m.type === 'recovered' || m.type === 'rolled over') all.push({ x: m.x, z: m.z, who, sort: m.type, seconds: 0 });
  }
  const weight = (i) => (by === 'stood' ? i.seconds : i.sort === 'recovered' ? 1 : 0), out = [];
  while (out.length < most) {
    const cells = new Map(); let best = null;
    for (const i of all) { const w = weight(i); if (!w) continue; const key = `${Math.floor(i.x / reach)} ${Math.floor(i.z / reach)}`; let c = cells.get(key); if (!c) cells.set(key, c = { w: 0, x: 0, z: 0 }); c.w += w; c.x += w * i.x; c.z += w * i.z; if (!best || c.w > best.w) best = c; }
    if (!best) break;
    let x = best.x / best.w, z = best.z / best.w; const near = (i) => Math.hypot(i.x - x, i.z - z) <= reach;
    // Once more round its own middle, for the squares were drawn without looking.
    { let w = 0, sx = 0, sz = 0; for (const i of all) if (near(i)) { const k = weight(i); w += k; sx += k * i.x; sz += k * i.z; } if (w) { x = sx / w; z = sz / w; } }
    const here = all.filter(near), mine = here.filter((i) => weight(i));
    if (!mine.length) break;
    out.push({ x, z, seconds: here.reduce((n, i) => n + i.seconds, 0), times: here.filter((i) => i.sort === 'stood').length, recovered: here.filter((i) => i.sort === 'recovered').length, over: here.filter((i) => i.sort === 'rolled over').length, drivers: new Set(mine.map((i) => i.who)).size });
    all = all.filter((i) => !near(i));
  }
  const worth = (p) => (by === 'stood' ? p.seconds : p.recovered);
  return out.sort((a, b) => worth(b) - worth(a));
}

const fromLine = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz, u = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l)) : 0; return Math.hypot(x - ax - u * dx, z - az - u * dz); };

// --- the ground: made once, by a thread of its own

const grounds = new Map();       // key → { done: promise, progress, heard: who wants to know how far it is }
function make(job) {
  const g = { progress: 0, heard: new Set() };
  g.done = new Promise((ok, not) => {
    const worker = new Worker(new URL('./ground.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.progress !== undefined) { g.progress = data.progress; for (const f of g.heard) f(g.progress); return; }
      worker.terminate(); if (data.ground) ok(data.ground); else not(new Error(data.error));
    };
    worker.onerror = (e) => { e.preventDefault(); worker.terminate(); not(new Error(e.message || 'The part of the page that makes the ground could not be started.')); };
    worker.postMessage(job);
  });
  return g;
}
async function groundOf(ctx, { kind, id = '', version = '' }, heard) {
  const key = kind === 'world' ? 'world' : `${kind} ${id} ${version}`;
  let g = grounds.get(key);
  if (!g) {
    const job = kind === 'world' ? { kind } : { def: await ctx.ask('ground', { kind, id, version }) };
    g = grounds.get(key) || make(job);
    grounds.set(key, g); g.done.catch(() => grounds.delete(key));
    const labs = [...grounds.keys()].filter((k) => k !== 'world'); if (labs.length > KEPT) grounds.delete(labs[0]);
  }
  g.heard.add(heard); if (g.progress) heard(g.progress);
  try { return await g.done; } finally { g.heard.delete(heard); }
}
/** Why there is no ground to be had, or '' when there should be one. */
const without = ({ kind, version }) => (kind === 'own' ? 'The player has this lab only in the browser. Its ground never reached the server, so there is only a grid here.'
  : kind === 'world' && version ? 'The open world was changed here in the player\'s browser. The changed ground never reached the server, so there is only a grid here.'
    : ['world', 'lab', 'shared'].includes(kind) ? '' : 'The ground of this track is not known, so there is only a grid here.');

// --- the map

const shape = (type) => svg('svg.shape', { class: `m-${type.replace(' ', '-')}`, viewBox: '-1.4 -1.4 2.8 2.8', 'aria-hidden': 'true' }, svg('path', { d: `M${MARKS[type][1].map((p) => p.join(' ')).join('L')}Z` }));
const round125 = (x) => { const ten = 10 ** Math.floor(Math.log10(x)); return [5, 2, 1].map((m) => m * ten).find((s) => s <= x) || ten; };
const kept = new WeakMap();      // what was looked at, by the page's signal: a page that loads its map anew every few seconds keeps it so

export function routeMap(ctx, { routes, track, mode }) {
  const many = mode === 'track', list = routes.filter((r) => r.points.length >= 8);
  if (!list.length) return empty('No way was written down.', 'That begins once a truck has got half a metre away from where it was put, and it takes a few seconds to arrive here.');
  const memory = kept.get(ctx.signal) || new Map(), name = `${mode} ${track.kind} ${track.id} ${track.version} ${many ? '' : list[0].drive}`, keep = memory.get(name) || { view: null, colour: 'speed', by: 'stood', only: '', off: new Set(many ? Object.keys(MARKS) : []) };
  kept.set(ctx.signal, memory.set(name, keep));

  // What there is to draw.
  const ways = list.map((r) => ({ ...wayOf(r.points), route: r, who: r.player || r.drive })), drivers = [], byWho = new Map();
  for (const w of ways) { let d = byWho.get(w.who); if (!d) { byWho.set(w.who, d = { who: w.who, name: playerName(w.route.name), slot: drivers.length < COLOURED ? drivers.length + 1 : 0, ways: [] }); drivers.push(d); } d.ways.push(w); w.driver = d; }
  for (const w of ways) {
    w.all = new Path2D(); w.paces = [];
    w.cuts.forEach((from, c) => {
      const to = w.cuts[c + 1] ?? w.n; w.all.moveTo(w.x[from], w.z[from]); if (to === from + 1) w.all.lineTo(w.x[from] + 0.01, w.z[from]);
      for (let i = from + 1; i < to; i++) {
        w.all.lineTo(w.x[i], w.z[i]); if (many) continue;
        // Between two points the truck was about as fast as at both of them; where it was put it stood.
        const p = paceOf((w.v[i] + w.v[i - 1]) / 2), path = (w.paces[p] ||= new Path2D()); path.moveTo(w.x[i - 1], w.z[i - 1]); path.lineTo(w.x[i], w.z[i]);
      }
    });
  }
  const marks = ways.flatMap((w) => [...w.route.marks.filter((m) => Object.hasOwn(MARKS, m.type)).map((m) => ({ ...m, way: w })), ...(many ? [] : (w.route.stood || []).filter((s) => s[2] >= LONG).map(([x, z, seconds]) => ({ type: 'stood', x, z, seconds, way: w })))]);
  const box0 = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity }, into = (b, x, z) => { if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (z < b.z0) b.z0 = z; if (z > b.z1) b.z1 = z; };
  for (const w of ways) for (let i = 0; i < w.n; i++) into(box0, w.x[i], w.z[i]);

  // The elements. What is pressed or read stands above and beside the picture.
  const canvas = el('canvas', { 'aria-hidden': 'true' }), names = el('div.map-names', { 'aria-hidden': 'true' }), tip = el('div.tip', { hidden: true }), hint = el('p.map-hint', { 'aria-hidden': 'true' }), wait = el('div.map-wait', { role: 'status', hidden: true });
  const button = (text, label, fn) => el('button', { type: 'button', 'aria-label': label, title: label, onclick: fn }, text);
  const view = el('div.map-view', { tabindex: 0, role: 'application', 'data-key': 'map', 'aria-label': `Map of ${track.name || 'the track'}. The arrow keys move it, plus and minus zoom, 0 shows all of it. What is on it stands in the lists beside it too.` }, canvas, names, tip, wait, hint, el('div.map-zoom', button('+', 'Zoom in', () => zoom(1.6)), button('−', 'Zoom out', () => zoom(1 / 1.6)), button('⤢', 'Show all', () => fit(true))));
  const why = el('p.note', { role: 'status', hidden: true }), tools = el('div.map-tools'), side = el('div.map-side'), box = el(`div.map${many ? '.with-side' : ''}`, el('div.map-main', tools, view, list.some((r) => r.rough) && el('p.note', 'There is a point every two seconds, but the longest drives are drawn from fewer than that. Their lines may cut across a bend.'), why), side);
  const g = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1, ground = null, colours = null, due = 0, lit = null, places = [], tags = [], at = keep.view, moving = 0;   // at: { x, z in the middle, s: pixels a metre, all: nobody moved it yet }

  // --- where things are

  const X = (x) => W / 2 - (x - at.x) * at.s, Y = (z) => H / 2 - (z - at.z) * at.s, toX = (px) => at.x - (px - W / 2) / at.s, toZ = (py) => at.z - (py - H / 2) / at.s;
  /** What "all" is: as much of the ground as was driven on, and the lanes of a lab. */
  const bounds = () => {
    const b = { ...box0 }; for (const m of marks) into(b, m.x, m.z);
    if (many && ground?.lab) for (const z of ground.zones) { into(b, z.x, z.z); if (z.goal) into(b, z.goal[0], z.goal[1]); }
    const more = Math.max(6, 0.06 * Math.max(b.x1 - b.x0, b.z1 - b.z0)), wide = Math.max(0, 40 - (b.x1 - b.x0)) / 2, high = Math.max(0, 30 - (b.z1 - b.z0)) / 2;
    return { x0: b.x0 - more - wide, x1: b.x1 + more + wide, z0: b.z0 - more - high, z1: b.z1 + more + high };
  };
  const whole = () => { const b = bounds(); return { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, s: Math.min(W / (b.x1 - b.x0), H / (b.z1 - b.z0)), all: true }; };
  const least = () => Math.min(whole().s, ground ? Math.min(W, H) / ground.size : Infinity) * 0.8;
  function set(next) {
    next.s = Math.max(least(), Math.min(80, next.s));
    const b = bounds(), half = ground ? ground.size / 2 : 0;
    next.x = Math.max(Math.min(b.x0, -half || b.x0), Math.min(Math.max(b.x1, half || b.x1), next.x)); next.z = Math.max(Math.min(b.z0, -half || b.z0), Math.min(Math.max(b.z1, half || b.z1), next.z));
    at = keep.view = next; view.classList.toggle('whole', !!at.all); say(null); draw();
  }
  function fit(now = false) { cancelAnimationFrame(moving); if (W && (now || !at || at.all)) set(whole()); }
  /** Zoom by so much, with what is under (px, py) staying there. */
  function zoom(by, px = W / 2, py = H / 2) { if (!at) return; cancelAnimationFrame(moving); const x = toX(px), z = toZ(py), s = Math.max(least(), Math.min(80, at.s * by)); set({ x: x + (px - W / 2) / s, z: z + (py - H / 2) / s, s }); }
  function pan(dx, dy) { if (!at) return; cancelAnimationFrame(moving); set({ x: at.x + dx / at.s, z: at.z + dy / at.s, s: at.s }); }
  /** Go to a place, so that what is around it can be made out. */
  function go(x, z) {
    if (!at) return;
    const from = { ...at }, s = Math.max(at.s, Math.min(W, H) / 45), begin = performance.now(), long = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 280;
    view.scrollIntoView({ block: 'nearest' }); cancelAnimationFrame(moving);
    const step = (now) => { const u = long ? Math.min(1, Math.max(0, now - begin) / long) : 1, k = u * u * (3 - 2 * u); set({ x: from.x + (x - from.x) * k, z: from.z + (z - from.z) * k, s: from.s * (s / from.s) ** k }); if (u < 1) moving = requestAnimationFrame(step); };
    step(begin);
  }

  // --- drawing

  const read = () => { const style = getComputedStyle(document.documentElement), get = (v) => style.getPropertyValue(`--${v}`).trim(); colours = { card: get('card'), line: get('line'), axis: get('axis'), ink: get('ink'), soft: get('soft'), accent: get('accent'), way: get('way'), dim: Number(get('ground')) || 0.5, pace: [1, 2, 3, 4, 5].map((i) => get(`v${i}`)), slot: [get('soft'), ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => get(`s${i}`))], start: get('ink'), recovered: get('warn'), 'rolled over': get('bad'), edge: get('bad'), stood: get('ink') }; };
  const thick = () => Math.max(many ? 1.6 : 2.2, Math.min(6, 0.5 * at.s)), one = Math.max(0.13, Math.min(0.8, 1.6 / Math.sqrt(ways.length)));   // one: how strongly a single one of many ways shows
  const draw = () => { due ||= requestAnimationFrame(() => { due = 0; if (W && at && !ctx.signal.aborted) paint(); }); };
  const mine = (m) => !keep.only || m.way.who === keep.only, shown = (m) => !keep.off.has(m.type) && mine(m);   // of the driver who is picked, or of all
  const markX = (m) => X(m.x) + (MARKS[m.type][3]?.[0] ?? 0), markY = (m) => Y(m.z) + (MARKS[m.type][3]?.[1] ?? 0);
  function sign(m, size, ring) {
    const x = markX(m), y = markY(m); if (x < -10 || y < -10 || x > W + 10 || y > H + 10) return;
    g.beginPath(); MARKS[m.type][1].forEach(([a, b], i) => (i ? g.lineTo(x + a * size, y + b * size) : g.moveTo(x + a * size, y + b * size))); g.closePath();
    g.lineWidth = ring; g.strokeStyle = colours.card; g.stroke(); g.fillStyle = colours[m.type]; g.fill();
  }
  function paint() {
    colours || read();
    const c = colours, s = at.s, plain = () => g.setTransform(dpr, 0, 0, dpr, 0, 0), world = () => g.setTransform(-s * dpr, 0, 0, -s * dpr, (W / 2 + at.x * s) * dpr, (H / 2 + at.z * s) * dpr);
    plain(); g.globalAlpha = 1; g.fillStyle = c.card; g.fillRect(0, 0, W, H); g.lineJoin = g.lineCap = 'round';
    if (ground) {
      const { size, n, image } = ground, cell = size / n, left = X(size / 2 - cell / 2), top = Y(size / 2 - cell / 2);
      g.globalAlpha = c.dim; g.imageSmoothingEnabled = cell * s < 6; g.imageSmoothingQuality = 'high'; g.drawImage(image, left, top, size * s, size * s); g.globalAlpha = 1;
    } else {
      const step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((m) => m * s >= 36) || 1000; g.strokeStyle = c.line; g.lineWidth = 1; g.beginPath();
      for (let x = Math.ceil(toX(W) / step) * step; x <= toX(0); x += step) { const px = Math.round(X(x)) + 0.5; g.moveTo(px, 0); g.lineTo(px, H); }
      for (let z = Math.ceil(toZ(H) / step) * step; z <= toZ(0); z += step) { const py = Math.round(Y(z)) + 0.5; g.moveTo(0, py); g.lineTo(W, py); }
      g.stroke();
    }

    const wide = thick();
    world();
    if (many) { g.lineWidth = wide / s; g.strokeStyle = c.way; g.globalAlpha = one; for (const w of ways) g.stroke(w.all); g.globalAlpha = 1; } else {
      const picked = (w) => !keep.only || w.who === keep.only;
      for (const w of ways) if (!picked(w)) { g.globalAlpha = 0.35; g.lineWidth = 1.2 / s; g.strokeStyle = c.soft; g.stroke(w.all); g.globalAlpha = 1; }
      g.lineWidth = (wide + 2.4) / s; g.strokeStyle = c.card; for (const w of ways) if (picked(w)) g.stroke(w.all);
      g.lineWidth = wide / s;
      for (const w of keep.colour === 'speed' ? ways : [...ways].sort((a, b) => !!a.driver.slot - !!b.driver.slot)) if (picked(w)) { if (keep.colour === 'speed') w.paces.forEach((path, i) => { g.strokeStyle = c.pace[i]; g.stroke(path); }); else { g.strokeStyle = c.slot[w.driver.slot]; g.stroke(w.all); } }
    }

    plain();
    for (const z of ground?.zones || []) {
      if (z.goal) { const r = Math.max(5, z.goal[2] * s); for (const [colour, w] of [[c.card, 4], [c.ink, 1.5]]) { g.strokeStyle = colour; g.lineWidth = w; g.setLineDash(w < 3 ? [4, 4] : []); g.beginPath(); g.arc(X(z.goal[0]), Y(z.goal[1]), r, 0, 7); g.stroke(); } g.setLineDash([]); }
      g.beginPath(); g.arc(X(z.x), Y(z.z), 4, 0, 7); g.lineWidth = 3; g.strokeStyle = c.card; g.stroke(); g.fillStyle = c.ink; g.fill();
    }
    // Many marks of one kind fall on the same spot: one there is enough.
    const there = new Set();
    for (const type of Object.keys(MARKS)) for (const m of marks) if (m.type === type && shown(m)) { const key = `${type}${Math.round(X(m.x) / 3)} ${Math.round(Y(m.z) / 3)}`; if (!there.has(key)) { there.add(key); sign(m, many ? 4 : type === 'start' ? 4 : 6, 3); } }
    if (lit && !lit.place) { g.beginPath(); g.arc(markX(lit), markY(lit), 11, 0, 7); g.lineWidth = 2; g.strokeStyle = c.accent; g.stroke(); }
    places.forEach((p, i) => {
      const x = X(p.x), y = Y(p.z), on = lit === p, r = Math.max(12, p.reach * s);
      g.beginPath(); g.arc(x, y, r, 0, 7); g.lineWidth = on ? 3.5 : 2; g.strokeStyle = on ? c.accent : c.ink; g.stroke();
      const a = x + r * 0.71, b = y - r * 0.71; g.beginPath(); g.arc(a, b, 9, 0, 7); g.fillStyle = on ? c.accent : c.ink; g.fill(); g.lineWidth = 1.5; g.strokeStyle = c.card; g.stroke();
      g.fillStyle = c.card; g.font = '600 11px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), a, b + 0.5);
    });

    // How long a metre is.
    const m = round125(Math.min(130, W / 3) / s), long = m * s, y = H - 14, text = m < 1 ? `${Math.round(m * 100)} cm` : distance(m);
    for (const [colour, w] of [[c.card, 5], [c.ink, 2]]) { g.strokeStyle = colour; g.lineWidth = w; g.lineCap = 'butt'; g.beginPath(); g.moveTo(14, y - 5); g.lineTo(14, y); g.lineTo(14 + long, y); g.lineTo(14 + long, y - 5); g.stroke(); }
    g.font = '12px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.lineWidth = 4; g.lineJoin = 'round'; g.strokeStyle = c.card; g.strokeText(text, 20, y - 6); g.fillStyle = c.ink; g.fillText(text, 20, y - 6);
    layNames();
  }

  /** The names: as many as there is room for, the starts first. */
  function label() {
    tags = [];
    for (const z of ground?.zones || []) tags.push({ text: z.name, x: z.x, z: z.z, sort: 'start' });
    if (!many && keep.colour === 'driver') for (const w of ways) if (w.driver.slot && w.n) tags.push({ text: w.driver.name, x: w.x[w.n - 1], z: w.z[w.n - 1], sort: `who.s${w.driver.slot}`, who: w.who });
    for (const z of ground?.zones || []) if (z.goal) tags.push({ text: `finish of ${z.name}`, x: z.goal[0], z: z.goal[1], r: z.goal[2], sort: 'finish' });
    for (const t of tags) t.node = el(`span.${t.sort}`, t.text);
    names.replaceChildren(...tags.map((t) => t.node));
    for (const t of tags) { t.w = t.node.offsetWidth; t.h = t.node.offsetHeight; }
  }
  function layNames() {
    if (tags.length && !tags[0].w) for (const t of tags) { t.w = t.node.offsetWidth; t.h = t.node.offsetHeight; }
    const put = [[W - 48, 0, W, 130], [0, H - 40, 160, H], ...places.map((p) => { const r = 0.71 * Math.max(12, p.reach * at.s), x = X(p.x) + r, y = Y(p.z) - r; return [x - 9, y - 9, x + 9, y + 9]; })], free = (a) => a[0] >= 0 && a[1] >= 0 && a[2] <= W && a[3] <= H && put.every((b) => a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
    // No name goes over another start or finish, nor right beside it, or it would seem to be that one's.
    for (const z of ground?.zones || []) { put.push([X(z.x) - 9, Y(z.z) - 8, X(z.x) + 9, Y(z.z) + 8]); if (z.goal) { const k = Math.max(5, z.goal[2] * at.s) + 7, a = X(z.goal[0]), b = Y(z.goal[1]); put.push([a - k, b - k, a + k, b + k]); } }
    for (const t of tags) {
      const x = X(t.x), y = Y(t.z), off = (t.r || 0) * at.s + 9, beside = [[x + off, y - t.h / 2], [x - off - t.w, y - t.h / 2]], left = Math.max(0, Math.min(W - t.w, x - t.w / 2)), below = [[left, y + off], [left, y + off + t.h + 2]], above = [[left, y - off - t.h], [left, y - off - 2 * t.h - 2]];
      const spots = t.sort === 'start' ? [...below, ...beside, ...above] : t.sort === 'finish' ? [above[0], ...beside] : [...beside, ...above, ...below];   // on most lanes one drives up the map
      const spot = x < 0 || y < 0 || x > W || y > H || (t.who && keep.only && t.who !== keep.only) ? null : spots.find(([a, b]) => free([a, b, a + t.w, b + t.h]));
      t.node.classList.toggle('gone', !spot);
      if (spot) { put.push([spot[0] - 2, spot[1], spot[0] + t.w + 2, spot[1] + t.h]); t.node.style.transform = `translate(${Math.round(spot[0])}px, ${Math.round(spot[1])}px)`; }
    }
  }

  // --- what is under the pointer

  const floor = (x, z) => { if (!ground) return ''; const cell = ground.size / ground.n, ix = Math.round((x + ground.size / 2) / cell), iz = Math.round((z + ground.size / 2) / cell); return ix >= 0 && iz >= 0 && ix < ground.n && iz < ground.n ? ground.floors[ground.floor[iz * ground.n + ix]].toLowerCase() : ''; };
  /** In words where a place is: by the lane it is on, or how far it is from the nearest start. */
  function whereIs(x, z) {
    const zones = ground?.zones || []; let best = null, d = Infinity;
    for (const q of zones) { const e = q.goal ? fromLine(x, z, q.x, q.z, q.goal[0], q.goal[1]) : q.at?.[2] ? Math.max(0, Math.hypot(x - q.at[0], z - q.at[1]) - q.at[2]) : Math.hypot(x - q.x, z - q.z); if (e < d) { d = e; best = q; } }
    if (!best) return `${Math.abs(Math.round(x))} m ${x < 0 ? 'right' : 'left'}, ${Math.abs(Math.round(z))} m ${z < 0 ? 'down' : 'up'} from the middle`;
    const far = Math.hypot(x - best.x, z - best.z), along = best.goal && d < 5;
    return along ? (far < 3 ? `${best.name}, at the start` : `${best.name}, ${Math.round(far)} m from the start`) : d === 0 ? best.name : `${distance(d)} from ${best.name}`;
  }
  const since = (m) => `${duration(Math.max(0, m.at - m.way.route.started) / 1000)} after the drive began`;
  const tell = {
    mark: (m) => [el('b', m.type === 'stood' ? `Stood ${duration(m.seconds)}` : MARKS[m.type][2]), el('span', many || drivers.length > 1 ? playerName(m.way.route.name) : ''), m.at && el('span.when', `${since(m)}, ${moment(m.at)}`)],
    place: (p) => [el('b', keep.by === 'stood' ? `Stood ${duration(p.seconds)} in all` : `Recovered ${count(p.recovered, 'time')}`), el('span.when', `Place ${places.indexOf(p) + 1}, ${whereIs(p.x, p.z)}`)],
    way: ({ way: w, i }) => [el('b', speed((w.v[i] + w.v[Math.max(0, i - 1)]) / 2)), el('span', drivers.length > 1 ? w.driver.name : ''), el('span.when', `${duration(w.t[i])} into the drive${drivers.length > 1 ? `, ${vehicle(w.route)}` : ''}`)],
    passed: ({ n, within }) => [el('b', `${number(n)} of ${count(ways.length, 'drive')}`), el('span', `came within ${distance(within)}`)],
  };
  function say(what, x = 0, y = 0) {
    tip.hidden = !what; if (!what) return;
    tip.replaceChildren(...what.filter(Boolean)); const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.transform = `translate(${Math.round(x + 14 + w > W ? Math.max(0, x - 14 - w) : x + 14)}px, ${Math.round(Math.max(0, Math.min(H - h, y - h / 2)))}px)`;
  }
  function look(px, py) {
    if (!at) return;
    let best = null, d = 13; const before = lit;
    for (const m of marks) if (shown(m)) { const e = Math.hypot(markX(m) - px, markY(m) - py); if (e < d) { d = e; best = m; } }
    lit = best; if (!best) lit = places.find((p) => Math.hypot(X(p.x) - px, Y(p.z) - py) < Math.max(12, p.reach * at.s)) || null;
    if (lit !== before) draw();
    const x = toX(px), z = toZ(py), on = floor(x, z), under = on && el('span.when', `on ${on}`);
    if (lit) { say([...(best ? tell.mark(best) : tell.place(lit)), under], px, py); return; }
    if (many) {
      const within = Math.max(2, 8 / at.s); let n = 0;
      for (const w of ways) { let c = 0; for (let i = 0; i < w.n; i++) { if (i === w.cuts[c]) { c++; if (Math.hypot(w.x[i] - x, w.z[i] - z) < within) { n++; break; } continue; } if (fromLine(x, z, w.x[i - 1], w.z[i - 1], w.x[i], w.z[i]) < within) { n++; break; } } }
      say(n ? [...tell.passed({ n, within }), under] : on ? [under] : null, px, py); return;
    }
    let near = null, e = REACH / at.s;
    for (const w of ways) { if (keep.only && w.who !== keep.only) continue; let c = 0; for (let i = 0; i < w.n; i++) { const a = i === w.cuts[c] ? (c++, Math.hypot(w.x[i] - x, w.z[i] - z)) : fromLine(x, z, w.x[i - 1], w.z[i - 1], w.x[i], w.z[i]); if (a < e) { e = a; near = { way: w, i }; } } }
    say(near ? [...tell.way(near), under] : on ? [under] : null, px, py);
  }

  // --- moving it about

  const down = new Map(), here = (e) => { const r = view.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  let looked = 0, wrote = 0;
  const control = (e) => e.target.closest('button');
  view.addEventListener('pointerdown', (e) => { if (control(e) || e.button) return; if (!down.size) cancelAnimationFrame(moving); down.set(e.pointerId, here(e)); view.setPointerCapture(e.pointerId); view.classList.add('held'); });
  view.addEventListener('pointermove', (e) => {
    const p = here(e), was = down.get(e.pointerId);
    if (!was) { if (control(e)) { say(null); return; } cancelAnimationFrame(looked); looked = requestAnimationFrame(() => look(...p)); return; }
    if (down.size === 1) { if (was.far || Math.hypot(p[0] - was[0], p[1] - was[1]) > 3) { p.far = true; down.set(e.pointerId, p); pan(p[0] - was[0], p[1] - was[1]); } return; }
    const other = [...down].find(([id]) => id !== e.pointerId)[1], gap = (a) => Math.hypot(a[0] - other[0], a[1] - other[1]) || 1, mid = (a) => [(a[0] + other[0]) / 2, (a[1] + other[1]) / 2], [ax, ay] = mid(was), [bx, by] = mid(p);
    p.far = other.far = true; down.set(e.pointerId, p); pan(bx - ax, by - ay); zoom(gap(p) / gap(was), bx, by);
  });
  const up = (e) => { const p = down.get(e.pointerId); if (!p) return; down.delete(e.pointerId); if (!down.size) view.classList.remove('held'); if (e.type === 'pointerup' && !p.far) look(...p); };
  view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  view.addEventListener('pointerleave', (e) => { cancelAnimationFrame(looked); if (e.pointerType === 'mouse' && !down.size) { say(null); if (lit) { lit = null; draw(); } } });
  view.addEventListener('dblclick', (e) => { if (!control(e)) zoom(2, ...here(e)); });
  // The wheel goes on scrolling the page until the map was clicked, or Ctrl is held, which is also what two fingers on a trackpad send.
  view.addEventListener('wheel', (e) => {
    const by = Math.exp(-Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 20 : 1))) * (e.ctrlKey ? 0.012 : 0.004));
    if (!e.ctrlKey && !e.metaKey && document.activeElement !== view) { hint.textContent = 'Click the map first, then the wheel zooms.'; clearTimeout(wrote); wrote = setTimeout(() => { hint.textContent = ''; }, 1500); return; }
    if (!at || (by < 1 && at.s <= least() * 1.001 && !e.ctrlKey)) return;
    e.preventDefault(); zoom(by, ...here(e));
  }, { passive: false });
  view.addEventListener('keydown', (e) => {
    if (control(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const far = e.shiftKey ? 200 : 60, act = { ArrowLeft: () => pan(far, 0), ArrowRight: () => pan(-far, 0), ArrowUp: () => pan(0, far), ArrowDown: () => pan(0, -far), '+': () => zoom(1.4), '=': () => zoom(1.4), '-': () => zoom(1 / 1.4), _: () => zoom(1 / 1.4), 0: () => fit(true), Home: () => fit(true) }[e.key];
    if (act) { e.preventDefault(); act(); }
  });

  // --- what stands above it and beside it

  const point = (m, text) => el('button.point', { type: 'button', title: 'Show it on the map', onclick: () => { lit = m; go(m.x, m.z); }, onpointerenter: () => { lit = m; draw(); }, onpointerleave: () => { if (lit === m) { lit = null; draw(); } }, onfocus: () => { lit = m; draw(); } }, text);
  const toggles = () => el('div.map-marks', Object.keys(MARKS).map((type) => {
    const n = marks.filter((m) => m.type === type && mine(m)).length; if (!n) return null;
    const i = el('input', { type: 'checkbox', checked: !keep.off.has(type), 'data-key': `mark ${type}`, onchange: () => { if (i.checked) keep.off.delete(type); else keep.off.add(type); say(null); lit = null; draw(); } });
    return el('label', i, shape(type), `${MARKS[type][0]} `, el('span.note', number(n)));
  }));
  function above() {
    if (many) {
      const some = [1, 3, 10, 30].filter((n) => n === 1 || n <= ways.length);
      tools.replaceChildren(el('ul.legend', { 'aria-label': 'How often a way was driven' }, some.map((n) => { const k = el('i.key.line.way'); k.style.opacity = 1 - (1 - one) ** n; return el('li', k, n === some.at(-1) && n > 1 ? `${n} or more drives over each other` : count(n, 'drive')); })), toggles());
      return;
    }
    const picks = drivers.length > 1 && choice('map colour', 'Colour by', [['speed', 'Speed'], ['driver', DRIVER]], keep.colour, (v) => { keep.colour = v; above(); label(); draw(); });
    const alone = drivers.length > 1 && choice('map driver', 'Show', [['', 'All drivers'], ...drivers.map((d) => [d.who, d.ways.length > 1 ? `${d.name} (${d.ways.length} drives)` : d.name])], keep.only, (v) => { keep.only = v; say(null); lit = null; above(); beside(); draw(); });
    const legend = keep.colour === 'speed' ? el('ul.legend', { 'aria-label': 'Speed' }, [...EDGES, null].map((e, i) => el('li', el(`i.key.line.v${i + 1}`), i === 0 ? `under ${e}` : e === null ? `over ${EDGES.at(-1)} km/h` : `${EDGES[i - 1]} to ${e}`)))
      : el('ul.legend', { 'aria-label': 'Drivers' }, drivers.filter((d) => d.slot).map((d) => el('li', el(`i.key.line.s${d.slot}`), d.name)), drivers.length > COLOURED && el('li', el('i.key.line'), `${count(drivers.length - COLOURED, 'other')}: pick one under Show to tell them apart`));
    tools.replaceChildren(...[picks || alone ? el('div.filters', picks, alone) : null, legend, toggles()].filter(Boolean));
  }
  function beside() {
    if (!many) {
      const told = marks.filter((m) => m.type !== 'start' && mine(m)).sort((a, b) => (a.at ?? 1e15) - (b.at ?? 1e15)); side.replaceChildren(); if (!told.length) return;
      side.append(fold(keep, 'list', `${count(told.length, 'mark')} as a list`, table([{ head: 'What', cell: (m) => point(m, [shape(m.type), m.type === 'stood' ? `Stood ${duration(m.seconds)}` : MARKS[m.type][0]]) }, drivers.length > 1 && { head: DRIVER, cell: (m) => m.way.driver.name }, { head: 'When', cell: (m) => (m.at ? time(m.at, 'moment') : null) }, { head: 'Where', wide: true, cell: (m) => whereIs(m.x, m.z) }].filter(Boolean), told, { caption: 'What happened on the way' })));
      return;
    }
    const reach = ground ? (ground.size > 300 ? 10 : 4) : Math.max(box0.x1 - box0.x0, box0.z1 - box0.z0) > 300 ? 10 : 4, stood = keep.by === 'stood';
    places = placesOf(list, { by: keep.by, zones: ground?.zones, reach }).map((p) => ({ ...p, reach, place: true }));
    const columns = [{ head: 'Place', wide: true, cell: (p) => [point(p, `${places.indexOf(p) + 1}. ${whereIs(p.x, p.z)}`), floor(p.x, p.z) && el('span.note', ` ${floor(p.x, p.z)}`)] }, { head: 'Stood', num: true, title: `Added up, each time counting for ${duration(CAP)} at most`, cell: (p) => duration(p.seconds) }, { head: 'Times', num: true, title: 'How often a truck stood there', cell: (p) => number(p.times) }, { head: 'Recovered', num: true, cell: (p) => number(p.recovered) }, { head: 'Drivers', num: true, title: stood ? 'How many different drivers stood there' : 'How many different drivers were recovered there', cell: (p) => number(p.drivers) }];
    side.replaceChildren(el('div.map-head', el('h3', 'Where trucks got stuck'), choice('map places', 'First', [['stood', 'Stood longest'], ['recovered', 'Recovered most']], keep.by, (v) => { keep.by = v; lit = null; beside(); draw(); })),
      el('p.note', `Within ${reach} m of each place, in the ${count(ways.length, 'drive')} on the map. ${stood ? `Standing counts from 5 seconds on, and for ${duration(CAP)} at most each time. Waiting where the truck was put${ground?.zones.some((z) => z.goal) ? ' or in a finish' : ''} does not count.` : 'Recovered means that the driver had the truck put on its wheels.'}`),
      table(columns, places, { caption: 'Where trucks got stuck', empty: stood ? 'No truck stood anywhere for long.' : 'No truck had to be recovered.' }));
  }

  // --- the ground comes, the room changes, the page is left

  async function lay() {
    why.hidden = true; const no = without(track);
    const bar = el('progress', { max: 1 }), said = el('span', 'Making the ground…');
    if (no) { why.textContent = no; why.hidden = false; return; }
    wait.replaceChildren(said, bar); wait.hidden = false;
    try {
      const got = await groundOf(ctx, track, (f) => { bar.value = f; said.textContent = `Making the ground of the open world… ${Math.round(f * 100)} %`; });
      if (ctx.signal.aborted) return;
      ground = got; label(); beside(); if (at) { if (at.all) fit(); else draw(); }
    } catch (e) {
      if (ctx.signal.aborted) return;
      // Not there at all, with a sentence of the server's why; or something went wrong, and it is worth another try.
      why.replaceChildren(...(e.code === 404 ? [`${e.message} So there is only a grid here.`] : [e.code === undefined ? 'The ground could not be drawn, so there is only a grid here. Try it again, or load the page again in a current browser. ' : e.code === 0 ? 'The server did not answer when it was asked for the ground, so there is only a grid here. ' : `${e.message} Until then there is only a grid here. `, el('button', { type: 'button', onclick: lay }, 'Try again'), e.code === undefined && ` (${e.message})`].filter(Boolean)));
      why.hidden = false;
    } finally { wait.hidden = true; }
  }
  const room = new ResizeObserver(([e]) => {
    const w = Math.floor(e.contentRect.width), h = Math.floor(e.contentRect.height), sharp = Math.min(3, devicePixelRatio || 1); if (!w || !h || (w === W && h === H && sharp === dpr)) return;
    W = w; H = h; dpr = sharp; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    if (!at || at.all) fit(true); else set(at);
  });
  room.observe(view);
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { colours = null; draw(); }, { signal: ctx.signal });
  ctx.signal.addEventListener('abort', () => { room.disconnect(); cancelAnimationFrame(due); cancelAnimationFrame(looked); cancelAnimationFrame(moving); clearTimeout(wrote); });
  above(); beside(); lay();
  return box;
}
