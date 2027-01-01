// A match in the page: opening and joining one, the countdown, the table while driving, the points, and the end.
// The referee is on the server (match.js); this shows what it says and reports this truck's attempts. In a game on the game server nothing is
// reported: the server drives the truck with the mod's rules on it, and counts the attempts they end.
import { inWords } from './score.js';
import { ROUNDS } from './match.js';

export const STYLE = `
.ch-match { pointer-events: auto; }
.ch-menu { margin-top: 12px; }
.ch-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
.ch-head b { font: 700 20px/1 var(--mono); font-variant-numeric: tabular-nums; }
.ch-head b.last { color: var(--signal); }
.ch-table { display: grid; grid-template-columns: 1.4em 1fr auto auto; gap: 3px 9px; margin: 8px 0; font-size: 15px; line-height: 1.25; }
.ch-table > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ch-table .n { color: var(--khaki); } .ch-table .t { font: 13px/1.5 var(--mono); text-align: right; } .ch-table .p { min-width: 2ch; font: 700 13px/1.5 var(--mono); text-align: right; color: var(--amber); }
.ch-table .me { font-weight: 700; color: var(--amber); } .ch-table .gone { opacity: 0.5; }
.ch-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; }
.ch-row button { padding: 8px 11px 6px; border: 1px solid var(--khaki); font: 700 13px/1 var(--body); letter-spacing: 0.08em; text-transform: uppercase; color: var(--bone); background: none; cursor: pointer; }
.ch-row button.main { color: var(--soot); background: var(--amber); border-color: var(--amber); }
.ch-row button:hover { background: rgba(236, 229, 208, 0.16); } .ch-row button.main:hover { background: var(--bone); }
.ch-row button:focus-visible, .ch-row select:focus-visible { outline: 2px solid var(--bone); outline-offset: 2px; }
.ch-row select { padding: 6px 8px 4px; border: 1px solid var(--khaki); border-radius: 0; font: 600 15px/1.2 var(--body); color: var(--bone); background: var(--soot); }
.ch-big { position: absolute; top: 24%; left: 50%; transform: translateX(-50%); text-align: center; text-shadow: 0 2px 10px rgba(0, 0, 0, 0.7); }
.ch-big b { display: block; font: 400 130px/0.95 var(--display); color: var(--amber); }
.ch-big span { font: 700 22px/1.2 var(--body); letter-spacing: 0.06em; color: var(--bone); }
.ch-board { position: absolute; top: 122px; left: 50%; transform: translateX(-50%); width: min(520px, calc(100% - 32px)); max-height: calc(100% - 330px); overflow: auto; padding: 16px 22px 14px; pointer-events: auto; background: rgba(20, 20, 15, 0.86); border-left: 4px solid var(--amber); font-size: 16px; }
.ch-board h2 { margin: 0; font: 400 30px/1 var(--display); letter-spacing: 0.04em; text-transform: uppercase; }
.ch-board p { margin: 8px 0 0; line-height: 1.35; } .ch-board .ch-table { font-size: 17px; gap: 5px 12px; margin: 12px 0 4px; }
/* With fingers on the screen (see page.js): when the names do not fit they scroll, and the buttons stay in sight. */
body.touching .ch-match { display: flex; flex-direction: column; min-height: 0; } body.touching .ch-match .ch-table { min-height: 0; overflow: auto; grid-auto-rows: max-content; } body.touching .mod-layer .ch-row button { min-height: 44px; }
body.touching .ch-board { top: calc(172px + var(--safe-t)); max-height: calc(100% - 380px); }
/* On a low screen what is marked "roomy" (draw) is left out: a driver in a round sees its clock alone, and one who is not in the match the button to join it alone. The lobby, and the board between rounds, take the place of the eggs, and the board says first what there is to do. On a screen narrower than 640 px the board lies over a part of the stick as well: nobody has to steer in that pause. */
@media (max-height: 700px) {
  body.touching .roomy { display: none; }
  body.touching .mod-layer:has(:is(.lobby, .ch-board):not([hidden])) .ch:not(.ch-match) { display: none; }
  body.touching .ch-head h3 { font-size: 11px; letter-spacing: 0.04em; } body.touching .ch-head b { font-size: 15px; }
  body.touching .ch-table { grid-template-columns: 1.2em minmax(4.5em, 1fr) auto auto; gap: 1px 8px; margin: 4px 0; font-size: 14px; }
  body.touching .mod-layer .ch-row { gap: 4px; margin-top: 6px; } body.touching .mod-layer .ch-row button { padding: 2px 7px 0; letter-spacing: 0.02em; }
  body.touching .ch-board { top: auto; bottom: calc(46px + var(--safe-b)); left: min(40% + 8px, 100% - 466px - var(--safe-r)); right: calc(246px + var(--safe-r)); width: auto; max-height: calc(100% - 214px - var(--safe-t) - var(--safe-b)); transform: none; padding: 8px 12px; display: flex; flex-direction: column; background: var(--soot); }
  body.touching .ch-board > * { flex: none; } body.touching .ch-board h2 { font-size: 20px; } body.touching .ch-board p { margin-top: 3px; font-size: 14px; line-height: 1.2; }
  body.touching .ch-board .ch-table { order: 1; } body.touching .ch-more { order: 2; }
}
`;

/**
 * What to tell a driver while the page has no line to the referee: `key` when J is pressed, `card` in the mod's section of the Game mods sheet on the start card, and `invite` there while there is a line
 * and no match. `silent`, in both places, is for a line on which the referee has said nothing: the dev server has none for a lab that is not in the project.
 * server: where the page is (game.server); lab: the id of the lab that is driven on. In an online game the driver runs no server and can start no robot,
 * and the page tries for a while to take a line that dropped up again (src/gameLine.js); once it has given up, reloading the page is what is left.
 */
export function hints(server, lab) {
  if (server === 'game') return {
    key: 'The game server cannot be reached just now, and a match needs it. If the line does not come back by itself, reload the page.',
    card: 'The game server cannot be reached just now, and matches against others need it. If the line does not come back by itself, reload the page.',
    invite: 'Or drive a match against the others in this game.',
    silent: 'The game server has not said yet how the match stands. Try again in a moment. If this stays, reload the page.',
  };
  return {
    key: 'A match needs the dev server. Start it with "make dev", then reload the page.',
    card: 'Matches against others need the dev server ("make dev").',
    invite: 'Or drive a match against the others on this track. A robot plays too: make robot LAB=' + lab + ' MODS=challenges.',
    silent: 'A match needs a lab that is saved in the project: open the editor (L), press Save lab, then reload the page.',
  };
}

/**
 * What to tell a driver whose page has no timed start in the place of the round's lane. The referee goes by the starts of the lab as the server read it when it opened
 * the mod's room for the track (server.js), and reads them once. The page goes by the ones it was loaded with or the editor left, and a reload alone brings a draft
 * kept in the browser back as it is. So on the dev server it takes three things for all to agree again: Save lab puts the page's starts into the project, a server
 * started again reads them, and the other pages load them. In an online game the page gets its track from the game, and fetches it again when it is reloaded.
 */
const sitOut = (server) => (server === 'game' ? 'This round is on a lane this page does not have, so you sit it out. Reload the page to fetch the game\'s track again.'
  : 'This round is on a lane this page does not have, so you sit it out: the match goes by the starts of the lab as the dev server read it from the project, and this page has other ones. To drive every round, open the editor (L) after the match and press Save lab, then start the dev server again ("make dev") and have everyone reload the page.');

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** el: makes elements; rules: the rules of this page's world; side: the column the panel goes into; lanes: the timed lanes, the page part's own list, which it fills again when the ground changed. */
export function matchView(game, { el, rules, side, lanes }) {
  const me = game.car, hint = hints(game.server, game.lab.id);
  const panel = el('section', 'ch panel ch-match'), big = el('div', 'ch-big'), board = el('section', 'ch-board'), menu = el('div');
  panel.setAttribute('aria-label', 'Match'); board.setAttribute('aria-label', 'Results'); big.setAttribute('role', 'status');
  panel.hidden = big.hidden = board.hidden = true;
  side.append(panel); game.layer.append(big, board); menu.className = 'ch-menu'; game.card.append(menu);

  let view = null, got = 0, round = 0, going = 0, rounds = 5, drawn = '', out = false;   // out: the round is on a lane this page does not have, and is sat out
  const clock = () => performance.now() / 1000, left = () => (view && view.left !== null ? Math.max(0, view.left - (clock() - got)) : 0);
  const mine = () => !!view && view.me > 0, player = (n) => view.table.find((p) => p.n === n), alone = () => view.table.filter((p) => p.here).length < 2;
  /** A lane's name. The referee names lanes by their place among the starts of the saved lab, and the page may have fewer: the editor takes a start away without saving. */
  const laneName = (i) => game.zones[i]?.name ?? 'the lane';
  const orJ = () => el('span', 'for-keys', ' (J)');   // named only where there are keys: a touch screen has the button "Match" (index.html hides it there)
  const button = (text, fn, main = false) => { const b = el('button', main ? 'main' : '', text); b.type = 'button'; game.listen(b, 'click', () => { b.blur(); fn(); }); return b; };
  const open = () => { const at = rules.attempt(me).lane; game.net.send({ do: 'open', rounds, lane: at >= 0 ? at : lanes[0] }); };
  const send = (what) => () => game.net.send({ do: what });

  /** What J does, and the button that says so. */
  const next = () => {
    if (!game.net.online || !view) return null;
    if (view.phase === 'idle' || view.phase === 'podium') return ['Open a match', open];
    if (!mine()) return ['Join the match', send('join')];
    if (view.phase === 'lobby' && view.host === view.me && !alone()) return ['Begin', send('begin')];
    return null;
  };
  /** What is waited for while J does nothing although the line is up. */
  const wait = () => {
    if (!view) return hint.silent;
    if (view.phase === 'lobby') return alone() ? 'Waiting for others to join.' : `Waiting for ${player(view.host)?.name || 'the host'} to begin.`;
    return view.phase === 'pick' && view.picker === view.me ? 'You pick the next lane: choose it on the board.' : 'You are in this match, and it goes on by itself. To leave it, go back to the start card and open Game mods.';
  };
  // A page with neither server can never have a line, so there the key has no label: a button that cannot do anything would only take the place of another.
  game.key('KeyJ', () => { const n = next(); if (n) n[1](); else if (game.net.online) game.toast(wait(), view ? 4 : 7); else game.toast(hint.key, game.server === 'game' ? 6 : 4); }, game.server ? { label: 'Match' } : {});

  const release = () => { rules.only = null; rules.held = false; rules.round = 0; round = 0; out = false; game.fadeOthers(0); };
  /**
   * Stand at the start of the round's lane, with fresh eggs. Where the page has no timed start in that place, the round is sat out: the truck stays, and the rules are left
   * as outside a match, for with `only` on a lane that is not there R and the number keys would do nothing until the bell. `round` is set all the same, so that the driver is told once.
   */
  const line = () => {
    if (!game.zones[view.lane]?.goal) { release(); round = view.round; out = true; game.toast(sitOut(game.server), 14); return; }
    round = view.round; out = false; rules.only = view.lane; rules.held = true; rules.round = round;   // the attempt the truck was on is of no round, or of the last one: the start ends it, and it is not reported
    game.send({ type: 'start', value: view.lane });
    game.behind(); game.drive(); game.fadeOthers(5);
  };
  const report = (n) => { if (game.server !== 'game' && round && !out && n.round === round && (n.cleared || n.along > 0.02)) game.net.send({ do: 'attempt', round, cleared: n.cleared, time: n.time, eggs: n.eggs, along: n.along }); };

  function take(v) {
    const was = view; view = v; got = clock();
    game.lockEditor(mine() && v.phase !== 'podium' && v.phase !== 'idle' ? 'You are in a match, and its ground has to stay as it is. Leave the match first, then open the editor.' : null);
    if (!mine() || v.phase === 'idle' || v.phase === 'podium' || v.phase === 'lobby') { if (round) release(); }
    else if (v.phase === 'count' || v.phase === 'drive') {
      if (v.round !== round) line();
      if (v.phase === 'drive' && rules.held) { rules.held = false; going = clock(); }
    } else if (v.phase === 'pick' && round) {
      if (!out) {   // a round that is sat out has no attempt: what the truck is on is its own, and goes on
        const end = rules.close(me);   // the bell: what this attempt got counts
        if (end) report(end);
      }
      release();
    }
    if (was && v.phase === 'lobby' && was.phase !== 'lobby' && !mine()) game.toast(`${player(v.host)?.name || 'Someone'} opens a match. Press J to join.`, 8);
    if (was && was.phase !== 'idle' && v.phase === 'idle' && was.phase !== 'podium') game.toast('The match is over: nobody is left in it.', 4);
    draw();
  }

  const result = (b) => (!b ? 'no attempt' : b.cleared ? `${b.total.toFixed(1)} s` : `${Math.round(b.along * 100)} % of the way`);
  const table = (rows, points) => {
    const t = el('div', 'ch-table');
    rows.forEach((p, i) => {
      const c = `${p.n === view.me ? ' me' : ''}${p.here ? '' : ' gone'}`;
      t.append(el('span', `n${c}`, String(i + 1)), el('span', c.trim(), `${p.name}${p.here ? '' : ' (away)'}`), el('span', `t${c}`, view.phase === 'lobby' ? '' : result(p.best)), el('span', `p${c}`, view.phase === 'lobby' ? '' : points(p)));
    });
    return t;
  };

  /** Everything but the clocks: drawn when the referee has something new. */
  function draw() {
    const n = next(), key = JSON.stringify([view && { ...view, left: 0 }, game.net.online, game.driving, rounds]);
    if (key === drawn) return;
    drawn = key;
    menu.replaceChildren(); board.replaceChildren(); panel.replaceChildren(); board.hidden = true; panel.hidden = true;
    if (!view || !game.net.online) { menu.append(el('p', '', game.net.online ? hint.silent : hint.card)); return; }
    const on = view.phase !== 'idle' && view.phase !== 'podium', drive = game.driving;

    // the mod's section in the Game mods sheet of the start card
    const row = el('div', 'ch-row');
    if (!on) {
      const pick = el('select'); pick.setAttribute('aria-label', 'Rounds'); for (const r of ROUNDS) { const o = el('option', '', `${r} rounds`); o.value = r; o.selected = r === rounds; pick.append(o); }
      game.listen(pick, 'change', () => { rounds = Number(pick.value); }); row.append(pick);
    }
    if (n) row.append(button(n[0], n[1]));
    if (mine() && on) row.append(button('Leave the match', send('quit')));
    menu.append(el('p', '', on ? `A match is on: ${view.table.map((p) => p.name).join(', ')}.` : hint.invite), row);
    if (!drive) return;

    // the panel at the side
    if (on) {
      panel.classList.toggle('lobby', view.phase === 'lobby' && mine());
      const head = el('div', 'ch-head', [el('h3', '', view.phase === 'lobby' ? `Match, ${view.rounds} rounds` : `Round ${view.round} of ${view.rounds}`), el('b')]), foot = el('div', 'ch-row');
      const names = table(view.table, (p) => String(p.points)), roomy = (node) => { node.className += ' roomy'; };   // roomy: not shown on a low touch screen (STYLE)
      if (view.phase !== 'lobby' || !mine()) roomy(names);
      if (!mine()) roomy(head); else if (view.phase !== 'lobby') roomy(foot);
      panel.append(head, names);
      if (view.phase === 'lobby') panel.append(el('small', mine() ? '' : 'roomy', !mine() ? 'You can still join.' : n ? 'Everyone here? Then begin.' : wait()));
      if (n) foot.append(button([n[0], orJ()], n[1], true));
      if (mine()) foot.append(button('Leave', send('quit')));
      panel.append(foot); panel.hidden = false;
    }

    // the board in the middle, between rounds and at the end
    if ((view.phase === 'pick' || view.phase === 'podium') && mine()) {
      if (view.phase === 'pick') {
        const mineNow = player(view.me), picks = view.picker > 0, my = view.picker === view.me;
        board.append(el('h2', '', laneName(view.lane)), table(view.table, (p) => `+${p.gained} (${p.points})`));
        if (mineNow?.best?.cleared) board.append(el('p', 'ch-more', `Your best: ${inWords(mineNow.best)}.`));
        if (picks) board.append(el('p', '', my ? 'You are last, so you pick the next lane:' : `${player(view.picker)?.name || 'Someone'} is last and picks the next lane.`));
        if (my) board.append(el('div', 'ch-row', lanes.map((i) => button(laneName(i), () => game.net.send({ do: 'pick', lane: i })))));
      } else {
        const by = [...view.table].sort((a, b) => b.points - a.points), top = by.filter((p) => p.points === by[0].points), most = (f) => { const m = Math.max(...view.table.map(f)); return m > 0 ? `${view.table.filter((p) => f(p) === m).map((p) => p.name).join(' and ')} (${m})` : ''; };
        board.append(el('h2', '', top.length > 1 ? `${top.map((p) => p.name).join(' and ')} share the win` : `${top[0].name} wins`));
        const t = el('div', 'ch-table'); by.forEach((p) => { const c = p.n === view.me ? ' me' : ''; t.append(el('span', `n${c}`, String(1 + by.filter((q) => q.points > p.points).length)), el('span', c.trim(), p.name), el('span', 't', ''), el('span', `p${c}`, `${p.points} points`)); });
        board.append(t);
        if (most((p) => p.whole)) board.append(el('p', 'ch-more', `Most eggs brought home: ${most((p) => p.whole)}. Most attempts: ${most((p) => p.tried)}.`));
        board.append(el('div', 'ch-row', [button(['Open another match', orJ()], open, true), button('Close', () => { board.hidden = true; })]));
      }
      board.hidden = false;
    }
  }

  let bigText = '';
  /** Every frame: the clocks. */
  function tick() {
    draw();
    const s = left(), b = panel.querySelector('.ch-head b');
    if (b) { const text = !view || view.phase === 'lobby' ? '' : view.phase === 'pick' ? `${Math.ceil(s)} s` : mmss(Math.ceil(s)); if (b.textContent !== text) b.textContent = text; b.classList.toggle('last', view.phase === 'drive' && s < 10); }
    const text = !mine() || !game.driving ? '' : view.phase === 'count' ? String(Math.max(1, Math.ceil(s))) : view.phase === 'drive' && clock() - going < 1.2 ? 'Go' : '';
    if (text !== bigText) { bigText = text; big.replaceChildren(...(text ? [el('b', '', text), el('span', '', text === 'Go' ? '' : `Round ${view.round}: ${laneName(view.lane)}`)] : [])); big.hidden = !text; }
  }

  return {
    take, tick, report,
    /** In a round just now, and driving it? Then R and the number keys lead to its lane. */
    get racing() { return round > 0 && !out; },
    get hint() { const n = next(); return n && view.phase === 'idle' ? 'J opens a match.' : ''; },
    line(online) { if (!online) { view = null; if (round) release(); game.lockEditor(null); } drawn = ''; draw(); },
  };
}
