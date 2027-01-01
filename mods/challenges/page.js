// The page's part: the eggs and the result in a panel, low poles along the lane, and the medals in the Game mods sheet of the start card.

import { EGGS, PER_EGG, MEDALS, medal, toBeat as wordsOf, total, inWords } from './score.js';
import { Poles, POLES } from './poles.js';
import gold from './gold.js';
import { matchView, STYLE as MATCH_STYLE } from './matchView.js';
import { stands, sent } from './said.js';
import { line as resultOf } from './tables.js';

const STYLE = `
.ch-side { position: absolute; top: 64px; right: 16px; width: 268px; display: flex; flex-direction: column; gap: 8px; }
.ch { padding: 10px 14px 9px; font: 15px/1.3 var(--body); color: var(--bone); }
.ch h3 { margin: 0; font: 700 13px/1.2 var(--body); letter-spacing: 0.14em; text-transform: uppercase; color: var(--amber); }
.ch p { margin: 0; }
.ch small { display: block; font-size: 13px; line-height: 1.3; color: var(--khaki); }
.ch-eggs { display: flex; gap: 5px; margin: 8px 0 7px; }
.ch-eggs i { width: 18px; height: 24px; border-radius: 50% 50% 50% 50% / 62% 62% 38% 38%; background: var(--bone); transition: background 0.4s, transform 0.4s; }
.ch-eggs i.broken { background: none; box-shadow: inset 0 0 0 2px var(--signal); transform: scale(0.8); }
.ch-now { font: 700 20px/1.2 var(--mono); font-variant-numeric: tabular-nums; }
.ch-now span { font-size: 13px; font-weight: 400; color: var(--khaki); }
.ch-medal { display: inline-block; width: 11px; height: 11px; margin-right: 6px; border-radius: 50%; box-shadow: inset 0 0 0 1px var(--khaki); }
.ch-medal.bronze { background: #c07a45; box-shadow: none; } .ch-medal.silver { background: #cfd4d6; box-shadow: none; } .ch-medal.gold { background: #ffc93c; box-shadow: none; }
.ch-list { display: grid; align-items: center; grid-template-columns: auto 1fr auto; gap: 3px 10px; margin: 6px 0 0; font-size: 14px; line-height: 1.3; }
.ch-list span:nth-child(3n) { color: var(--khaki); font: 12px/1.5 var(--mono); }
.ch-bests:not(:empty) { margin-top: 12px; } .ch-best { margin: 10px 0 0; } .ch-best b { font-weight: 600; } .ch-best ol { margin: 3px 0 0; padding: 0; list-style: none; }
.ch-best li { display: grid; grid-template-columns: 1.8em 1fr auto; gap: 8px; font-size: 14px; line-height: 1.4; } .ch-best li > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ch-best li :last-child { font: 12px/1.6 var(--mono); color: var(--khaki); } .ch-best .me { font-weight: 700; color: var(--amber); }
.mod-card[data-mod="challenges"] { padding-top: 10px; border-top: 1px solid rgba(236, 229, 208, 0.18); font-size: 15px; line-height: 1.3; }
.mod-card[data-mod="challenges"] p:not(.ch-best) { margin: 0; }
@media (max-width: 900px) { .ch-side { top: 16px; width: 226px; } .ch-eggs i { width: 14px; height: 19px; } }
/* Where the driver uses touch, the panels keep clear of the controls (#touch in index.html): they stand under the buttons, above the pedals. A low screen, a phone's above all, has no room there. On one they stand below the truck, between the side the left thumb steers on and the handbrake, and are as small as that takes. */
body.touching .ch-side { top: calc(172px + var(--safe-t)); right: calc(12px + var(--safe-r)); max-height: calc(100% - 396px - var(--safe-t) - var(--safe-b)); }
@media (max-height: 700px) {
  body.touching .ch-side { top: auto; bottom: calc(14px + var(--safe-b)); left: calc(40% + 8px); width: min(226px, 60% - 254px - var(--safe-r)); max-height: calc(100% - 182px - var(--safe-t) - var(--safe-b)); gap: 4px; }
  body.touching .ch { padding: 6px 8px 5px; }
  body.touching .ch > h3 { display: none; }
  body.touching .ch-eggs { gap: 3px; margin: 0 0 4px; } body.touching .ch-eggs i { flex: 1; max-width: 14px; height: auto; aspect-ratio: 14 / 19; }
  body.touching .ch-now { font-size: 15px; } body.touching .ch-now span { font: 11px var(--body); white-space: nowrap; }
  body.touching .ch small { font-size: 12px; line-height: 1.2; }
}
@media (prefers-reduced-motion: reduce) { .ch-eggs i { transition: none; } }
`;

/** An element with a class and a text, or with children. */
const el = (tag, cls = '', inside = '') => { const n = document.createElement(tag); if (cls) n.className = cls; if (Array.isArray(inside)) n.append(...inside); else n.textContent = inside; return n; };
const dot = (m) => { const n = el('i', `ch-medal ${MEDALS[m]}`); n.title = m ? `${MEDALS[m]} medal` : 'no medal yet'; return n; };

/** A short crack for a broken egg. */
function crack(ctx, out) {
  const t = ctx.currentTime, n = Math.round(ctx.sampleRate * 0.09), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / n * 7);
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = buf; f.type = 'highpass'; f.frequency.value = 1700; g.gain.value = 0.7;
  s.connect(f); f.connect(g); g.connect(out); s.start(t);
}

export default (game) => {
  // The starts are asked of the game (game.zones) wherever they are used, and no copy is kept: the editor makes a new list of them.
  const { rules, terrain, lab } = game, lanes = [];   // the timed lanes, by their place among the starts. One list for good, emptied and filled again: matchView holds it too
  let measured = {};                                  // the results to beat for gold, by the lane's name: only those that were measured on the ground and the lanes as they are now
  let own = null;                                     // those of a track that players share, which the server measured
  /** Read the timed lanes and the results to beat off the starts and the ground as they are now: at the start, and whenever the editor may have changed them (ground). */
  const read = () => {
    lanes.length = 0; lanes.push(...game.lanes.map((l) => l.index));
    own = lanes.length && sent(lab) && stands(sent(lab), terrain, game.lanes) ? sent(lab) : null;
    measured = own ? own.lanes : lanes.length && gold[lab.id] && stands(gold[lab.id], terrain, game.lanes) ? gold[lab.id].lanes : {};
  };
  const none = () => el('p', '', `Challenges are driven on tracks with timed lanes. ${lab ? 'This one has none: give a start a finish in the lab editor (L). Or pick' : 'Pick'} one under Track, for example Pine forest, and press the main button, which then loads it.`);
  read();
  game.layer.append(el('style', '', STYLE + MATCH_STYLE));
  if (!lanes.length) {
    game.card.append(none());
    return {};
  }

  // --- medals: kept in this browser, by lab and lane ------------------------------------------------
  const bestOf = (i) => measured[game.zones[i].name]?.best, keyOf = (i) => `${lab.id}${own ? `@${own.ground}` : ''}/${game.zones[i].name}`;   // two players may give their tracks the same id, so there the ground goes with it
  let medals = game.store.get('medals', {});
  /** Take note of a cleared lane. Returns { medal, isBest }. */
  const keep = (a) => {
    const had = medals[keyOf(a.lane)], m = medal(a, bestOf(a.lane)), isBest = !had || a.total < had.total;
    medals = { ...game.store.get('medals', {}), [keyOf(a.lane)]: { medal: Math.max(m, had?.medal || 0), total: isBest ? a.total : had.total } };
    game.store.set('medals', medals); fillCard();
    return { medal: m, more: m > (had?.medal || 0), isBest };
  };
  const toBeat = (i) => wordsOf(bestOf(i), game.server);

  // --- the best results on this track, over all games on it: the server keeps them, and tells them in a game (tables.js)
  let tables = null;
  const tableOf = (i) => tables?.lanes.find((t) => t.lane === i);
  function fillTables() {
    if (game.server !== 'game' || !tables || !lanes.length) { best.replaceChildren(); return; }
    const some = lanes.map((i) => [i, tableOf(i)]).filter(([, t]) => t);
    best.replaceChildren(el('p', '', some.length ? 'The best results in online games on this track:' : 'Nobody stands in the table of best results on this track yet.'),
      ...some.map(([i, t]) => el('div', 'ch-best', [el('b', '', game.zones[i]?.name || ''), el('ol', '', t.top.map((r, n) => el('li', n + 1 === t.own ? 'me' : '', [el('span', '', `${n + 1}.`), el('span', '', r.name), el('span', '', resultOf(r))]))), ...(t.own > t.top.length ? [el('p', '', `You are number ${t.own} of ${t.of}.`)] : [])])),
      ...(tables.in ? [] : [el('p', 'ch-best', 'Yours do not count there. For that, sign in under Track, My tracks, before you join a game, and allow it under Set-up.')]));
  }

  function fillCard() {
    if (!lanes.length) { solo.replaceChildren(none()); return; }   // the editor took the last timed lane away: the mod's section says what it says of a lab without one
    const all = Object.values(medals), n = (m) => all.filter((x) => x.medal === m).length, list = el('div', 'ch-list');
    for (const i of lanes) { const had = medals[keyOf(i)]; list.append(dot(had?.medal || 0), el('span', '', game.zones[i].name), el('span', '', had ? `${had.total.toFixed(1)} s` : toBeat(i).startsWith('Gold: under') ? `gold ${bestOf(i).toFixed(1)} s` : '')); }
    solo.replaceChildren(el('p', '', `Ten eggs on board. A hard knock breaks some, and each broken egg adds ${PER_EGG} s. Medals so far: ${n(3)} gold, ${n(2)} silver, ${n(1)} bronze.`), list);
  }
  const solo = el('div'), best = el('div', 'ch-bests'); game.card.append(solo, best); fillCard();

  // --- the panel ------------------------------------------------------------------------------------
  const title = el('h3'), eggs = el('div', 'ch-eggs', Array.from({ length: EGGS }, () => el('i'))), now = el('p', 'ch-now'), beat = el('span'), keys = el('span', 'for-keys'), panel = el('section', 'ch panel', [title, eggs, now, el('small', '', [beat, keys])]);   // for-keys: not shown where the driver uses touch (index.html)
  panel.setAttribute('aria-label', 'Challenge'); eggs.setAttribute('role', 'img'); panel.hidden = true;
  const side = el('div', 'ch-side', [panel]); game.layer.append(side);
  const set = (n, text) => { if (n.textContent !== text) n.textContent = text; };

  // --- low poles along both sides of the lane being driven ------------------------------------------
  const { THREE } = game, stick = new THREE.CylinderGeometry(0.03, 0.03, 0.7, 6).translate(0, 0.35, 0), red = new THREE.MeshStandardMaterial({ color: 0xe8e2cf, roughness: 0.8 }), cap = new THREE.CylinderGeometry(0.034, 0.034, 0.2, 6).translate(0, 0.62, 0), hot = new THREE.MeshStandardMaterial({ color: 0xff5a36, roughness: 0.8 });
  const _b = new Float64Array(3), floor = (x, z) => { terrain.bare(x, z, _b); return _b[0]; };   // the poles stand on the ground, not on a rock or a log that lies there
  const drawn = [[stick, red], [cap, hot]].map(([geo, mat]) => { const all = new THREE.InstancedMesh(geo, mat, POLES); all.frustumCulled = all.visible = false; game.scene.add(all); return all; }), m = new THREE.Matrix4();
  const poles = new Poles((i, x, z) => { if (x === undefined) m.makeScale(0, 0, 0); else m.makeTranslation(x, floor(x, z) - 0.03, z); for (const all of drawn) all.setMatrixAt(i, m); });
  const setPoles = (a) => { if (poles.stand(a.way, a.at)) for (const all of drawn) { all.visible = !!a.way; all.instanceMatrix.needsUpdate = true; } };

  const match = matchView(game, { el, rules, side, lanes });

  let slow = 0, broke = false;
  /** Does the server count? In a game on the game server it has these rules on the truck it drives, and tells this page what they note there. Without a line to it the page counts by itself, as everywhere else. */
  const refereed = () => game.server === 'game' && game.net.online;
  /**
   * What the rules noted of this truck: an egg, the side of the lane, the end of an attempt. theirs: the rules on the server noted it, of the truck as the server drives it; otherwise
   * those of this page, at once, of the truck as it is predicted. The page shows its own count while an attempt goes on, and the server's wherever the two differ.
   */
  const heard = (n, theirs = false) => {
    if (theirs && !refereed()) return;   // nobody referees here
    const a = rules.attempt(game.car);
    if (n.type === 'egg') {
      if (theirs) { if (!a.on || a.ended || n.eggs >= a.eggs) return; a.eggs = n.eggs; }   // a knock that only the server saw. One that only this page saw is put right when the attempt ends
      broke = true; return;
    }
    if (!theirs && refereed()) return;   // of how an attempt went one word is said: the server's where it counts, this page's own elsewhere
    if (theirs && n.type === 'end' && a.ended && a.lane === n.lane) { a.eggs = n.eggs; a.time = n.time; }   // the panel then shows what counted
    if (n.type === 'end' && match.racing) match.report(n);
    if (n.type === 'out') game.toast('You left the lane, so this attempt does not count. Press R to start again.', 5);
    else if (n.type === 'void') game.toast('You reached the finish, but left the lane on the way. Press R to start again.', 5);
    else if (n.type === 'end' && n.how === 'over') game.toast('The truck went over, and the eggs with it. Press R to start again.', 5);
    else if (n.type === 'end' && n.cleared) {
      const k = keep(n);
      game.toast(`${game.zones[n.lane].name}: ${inWords(n)}. ${k.more ? `${MEDALS[k.medal][0].toUpperCase()}${MEDALS[k.medal].slice(1)} medal!` : k.isBest ? 'Your best so far.' : ''} ${k.medal < 3 ? `${toBeat(n.lane)}.`.replace('..', '.') : ''}`.trim(), 9);
    }
  };
  const show = () => {
    const a = rules.attempt(game.car);
    panel.hidden = a.lane < 0 || !game.driving; setPoles(a);
    for (const all of drawn) all.castShadow = !game.light;   // the graphics may change while the poles stand
    if (panel.hidden) return;
    const had = medals[keyOf(a.lane)];
    set(title, game.zones[a.lane].name);
    [...eggs.children].forEach((n, i) => n.classList.toggle('broken', i >= a.eggs)); eggs.setAttribute('aria-label', `${a.eggs} of ${EGGS} eggs whole`);
    if (a.out) set(now, 'Out of the lane'); else now.replaceChildren(`${total(a.time, a.eggs).toFixed(1)} s`, el('span', '', a.eggs < EGGS ? `  ${a.time.toFixed(1)} + ${(EGGS - a.eggs) * PER_EGG}` : ''));
    const first = tableOf(a.lane)?.top[0];
    set(beat, `${toBeat(a.lane)}${had ? `. Your best: ${had.total.toFixed(1)} s` : ''}${first ? `. First here: ${first.name}, ${first.total.toFixed(1)} s` : ''}.`.replace('..', '.')); set(keys, ` R starts again. ${match.hint}`);
  };

  return {
    message(m) { if (m.view) match.take(m.view); if (m.note) heard(m.note, true); if (m.tables) { tables = m.tables; fillTables(); } if (m.place) game.toast(`${game.zones[m.lane]?.name}: you are ${m.place === 1 ? 'first' : `number ${m.place}`} in the table of best results.`, 7); },
    line(online) { match.line(online); if (!online) { tables = null; fillTables(); } },
    /** The driver is back from the editor, and the ground or its starts may be other ones. The rules were told first, so the poles are stood afresh along a lane of the ground as it is now. */
    ground() { read(); fillCard(); fillTables(); show(); },
    /** Of the driver's own truck: what the rules noted of it comes here, in the frame it happened in. */
    event(e) { if (e.type === 'mod') heard(e.data); },
    frame(dt) {
      if (broke) game.play(crack);
      match.tick();
      if ((slow += dt) > 0.08 || broke) { slow = 0; show(); }
      broke = false;
    },
  };
};
