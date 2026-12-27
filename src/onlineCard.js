// Online games on the start card: making one, joining one, the tracks players share, and one's own tracks on the server.
// The page is served by the game server then (server/); anywhere else none of this is shown.

import { hosted, askServer, listLabs } from './editor/labs.js';
import { MAX_DRIVERS, CODE, pageKey } from './online.js';

const at = (p) => new URL(`../${p}`, import.meta.url).href;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...inside) => { const e = Object.assign(document.createElement(tag), props); e.append(...inside); return e; };
const button = (text, fn, title = '') => { const b = el('button', { type: 'button', className: 'ghost small', textContent: text, title }); b.addEventListener('click', async () => { b.disabled = true; try { await fn(b); } finally { b.disabled = false; } }); return b; };
const option = (value, text) => el('option', { value, textContent: text });
const seconds = (t) => `${t.toFixed(1)} s`;

/** Which tab asks, so that the server can tell what one player did from what another did. */
const from = () => ({ 'X-Low-Range-Tab': pageKey() });

/** Ask the game server. Throws an Error that can be shown as it is, with the answer in `answer`. */
export async function ask(method, path, body) {
  let r, answer = null;
  try { r = await fetch(at(`api/${path}`), { method, cache: 'no-store', headers: { ...from(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); answer = await r.json().catch(() => null); } catch { throw new Error('The game server does not answer. Check your connection, then try again.'); }
  if (!r.ok || !answer) throw Object.assign(new Error((answer && answer.error) || 'The game server could not do that. Try again in a minute.'), { answer: answer || {}, code: r.status });
  return answer;
}

/**
 * Hand the server a report of this page (report.js), also while the page is being left. Resolves to the number of the answer, or to 0
 * when none came. It goes to whichever copy of the server is the active one, for the copy this page came from may be gone by then.
 */
export const tell = (text) => fetch('/api/visit', { method: 'POST', keepalive: true, cache: 'no-store', headers: { ...from(), 'Content-Type': 'application/json' }, body: text, signal: AbortSignal.timeout?.(20e3) }).then((r) => r.text().then(() => r.status)).catch(() => 0);

/** What the game server says about itself, or null when the page is served by something else. */
export async function askOnline() {
  if (hosted || await askServer()) return null;
  try { const r = await fetch(at('api/online'), { cache: 'no-store', headers: from() }), j = r.ok ? await r.json() : null; return j && j.online ? j : null; } catch { return null; }
}

/** The address of a game or a shared track, to hand on. It names no copy of the server, since a newer one may have taken over by then. */
const linkTo = (what) => `${location.origin}/#${what}`;
async function copy(text, say) { try { await navigator.clipboard.writeText(text); say('Link copied.'); } catch { say(text); } }

/** Go to another address of this page: it is loaded afresh. */
function go(hash, up = false) { if (up) { location.href = `../#${hash}`; return; } location.hash = hash; location.reload(); }
const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(`low-range-${k}`)); } catch { return null; } }, set: (k, v) => { try { if (v === null) localStorage.removeItem(`low-range-${k}`); else localStorage.setItem(`low-range-${k}`, JSON.stringify(v)); } catch { /* no storage: it is asked for again */ } } };

export class OnlineCard {
  /**
   * info: from askOnline. page: { game, track, lab, truck(), driver(), def(), leave(), erased() }   the game or the shared track this page is on, or null; the lab
   * that is open; the picked vehicle as { car, kit }; the driver's name; the open lab as a def, as it stands; the driver leaves the game; the account and all that was on record was deleted.
   */
  constructor(info, page) {
    this.info = info; this.page = page; this.results = new Map(); this.refused = false;
    $('online').hidden = false; $('driver-row').hidden = false;
    $('online-notice').textContent = info.notice; $('online-notice').hidden = !info.notice;
    $('online-legal').append(el('a', { href: './terms', textContent: 'Terms' }), ' · ', el('a', { href: './privacy', textContent: 'Privacy' }));   // pages of the game server's own
    if (page.game) this._inGame(); else this._outside();
    for (const [id, yes] of [['follow-yes', true], ['follow-no', false]]) $(id).addEventListener('click', (e) => this._answer(yes, e.target));
    $('follow-more').href = './privacy';   // not in the page itself, for on GitHub Pages it leads nowhere
    $('follow-change').addEventListener('click', (e) => this._answer(!this.info.activity.follow, e.target));
    this._follow();
  }

  say(text, warn = false) { $('online-note').textContent = text; $('online-note').classList.toggle('warn', warn); }
  async _try(fn) { try { await fn(); } catch (e) { console.warn(e); this.say(e instanceof Error ? e.message : 'That did not work. Try again.', true); } }

  _truck() { const { car, kit } = this.page.truck(); return `${car && car !== 'stock' ? `&car=${car}` : ''}${kit ? `&kit=${kit}` : ''}`; }

  // --- may the server recognise this browser when it comes back? Only a yes makes the server set its cookie (server/api.mjs). A no is
  // remembered here, in this browser, for no other reason than not to ask again.

  /**
   * Ask, or say how it stands, with a button to change it. Not asked: whoever has an account, for the server knows them by that
   * already, and a no would not change it; and whose browser says no to every site (Global Privacy Control).
   */
  _follow() {
    const { activity, me } = this.info, box = $('follow'), line = $('follow-state');
    box.hidden = line.hidden = true;
    if (!activity) return;
    const never = activity.gpc || navigator.globalPrivacyControl === true, yes = activity.follow && !never;
    if (!yes && !me && !never && !this.refused && store.get('follow') !== 'no') {
      $('follow-days').textContent = `${activity.days} ${activity.days === 1 ? 'day' : 'days'}`; box.hidden = false;
      return;
    }
    $('follow-text').textContent = yes ? 'This server recognises this browser when you come back.' : me ? 'This server knows you by your account when you come back, for as long as you have one.'
      : never ? 'Your browser asks sites not to track you, so this server does not recognise it when you come back.' : 'This server does not recognise this browser when you come back.';
    $('follow-change').textContent = yes ? 'Stop recognising it' : 'Allow it'; $('follow-change').hidden = !yes && (!!me || never);
    line.hidden = false;
  }

  /** refused: for as long as this page is open, in case the browser stores nothing. */
  _remember(refused) { this.refused = refused; store.set('follow', refused ? 'no' : null); }

  /** The question was answered, or the answer changed. */
  _answer(yes, pressed) {
    const buttons = ['follow-yes', 'follow-no', 'follow-change'].map($), was = this.info.activity.follow;
    for (const b of buttons) b.disabled = true;
    return this._try(async () => {
      const { follow } = await ask('POST', 'follow', { follow: yes });
      this._remember(!follow); this.info.activity.follow = follow;
      this._follow(); this.say(follow ? 'Thank you. This browser is recognised from now on.' : !was ? 'This browser will not be recognised.'
        : this.info.me ? 'The cookie is deleted. Visits made with your account still belong to it. To have them erased, use "Delete my account" under My tracks.' : 'The cookie is deleted, and the server can no longer tell which earlier visits were made with this browser.');
    }).finally(() => { for (const b of buttons) b.disabled = false; (!$('follow').hidden ? pressed : $('follow-change').hidden ? $('follow-text') : $('follow-change')).focus(); });   // a button that has worked may be gone
  }

  // --- in a game

  _inGame() {
    const { game } = this.page;
    $('game-in').hidden = false;
    $('game-name').textContent = `${game.track.name}${game.track.author ? `, by ${game.track.author}` : ''}`; $('game-code').textContent = game.code;
    $('game-copy').addEventListener('click', () => copy(linkTo(`game=${game.code}`), (t) => this.say(t)));
    $('game-leave').addEventListener('click', () => { this.page.leave(); go(game.track.kind === 'lab' ? `lab=${game.track.id}${this._truck()}` : game.track.kind === 'shared' ? `track=${game.track.id}${this._truck()}` : this._truck().slice(1)); });
  }

  /** Who is in the game, for the start card. */
  company(text) { if (this.page.game) $('game-company').textContent = text; }

  /** A result to show: each driver's best time in each lane. */
  result({ id, name, zone, time }, zones) {
    const key = `${zone} ${id}`, had = this.results.get(key);
    if (!had || time < had.time) this.results.set(key, { name, zone, time });
    const rows = [...this.results.values()].sort((a, b) => a.zone - b.zone || a.time - b.time);
    $('game-results').replaceChildren(...rows.slice(0, 40).map((r) => el('li', {}, el('span', { textContent: `${zones[r.zone]?.name ?? 'Lane'} · ${r.name}` }), el('b', { textContent: seconds(r.time) }))));
    $('game-results').hidden = !rows.length;
  }

  // --- outside

  _outside() {
    const { info, page } = this;
    $('game-out').hidden = false;
    $('join-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = $('join-code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!CODE.test(code)) { this.say('A game code has six letters and digits, for example K7WQ3M.', true); return; }
      go(`game=${code}${this._truck()}`, info.draining);
    });
    const form = $('game-form'), pick = $('game-track');
    $('game-drivers').replaceChildren(...Array.from({ length: MAX_DRIVERS }, (_, i) => option(i + 1, i ? `${i + 1} drivers` : 'Only me')).reverse());
    $('game-contact-row').hidden = !info.contact;
    $('game-invite-row').hidden = !info.invite; $('game-invite').value = store.get('invite') || '';
    const modBoxes = info.mods.map((m) => { const box = el('input', { type: 'checkbox', value: m.id }); $('game-mods').append(el('label', { className: 'ed-check', title: m.tip }, box, m.name)); return box; });
    const fill = async (extra = null) => {
      const { labs } = await listLabs(), { tracks } = await ask('GET', 'tracks').catch(() => ({ tracks: [] })), list = [option('world:', 'Open world, 1 km²')];
      for (const l of labs) if (l.inProject) list.push(option(`lab:${l.id}`, l.name));
      for (const t of tracks) if (!t.hidden) list.push(option(`shared:${t.id}`, `${t.name} (yours)`));
      if (extra && !tracks.some((t) => t.id === extra.id)) list.push(option(`shared:${extra.id}`, `${extra.name}, by ${extra.author}`));
      pick.replaceChildren(...list);
      const want = extra ? `shared:${extra.id}` : page.lab ? `lab:${page.lab.id}` : 'world:';
      if (list.some((o) => o.value === want)) pick.value = want;
    };
    /** Open the form for a new game, on `track` if one is given. */
    this.newGame = async (track = null) => { form.hidden = false; await fill(track); $('game-create').focus(); };
    $('game-new').disabled = !info.games && !info.draining;
    $('game-new').addEventListener('click', () => { if (info.draining) { location.href = '../'; return; } if (form.hidden) this._try(() => this.newGame(page.track)); else form.hidden = true; });
    if (!info.games) this.say('No new games can be made just now. You can still join one.');
    form.addEventListener('submit', (e) => {
      e.preventDefault(); $('game-create').disabled = true;
      this._try(async () => {
        const [kind, id] = pick.value.split(':'), invite = $('game-invite').value.trim();
        const g = await ask('POST', 'games', { kind, id, drivers: Number($('game-drivers').value), contact: $('game-contact').checked, listed: $('game-listed').checked, mods: modBoxes.filter((b) => b.checked).map((b) => b.value), invite });
        if (invite) store.set('invite', invite);
        go(`game=${g.code}${this._truck()}`);
      }).finally(() => { $('game-create').disabled = false; });
    });
    $('games-more').addEventListener('toggle', () => { if ($('games-more').open) this._try(() => this._games()); });
    $('library-more').addEventListener('toggle', () => { if ($('library-more').open) this._try(() => this._library()); });
    $('library-form').addEventListener('submit', (e) => { e.preventDefault(); this._try(() => this._library()); });
    $('library-sort').addEventListener('change', () => this._try(() => this._library()));
    $('mine-more').addEventListener('toggle', () => { if ($('mine-more').open) this._try(() => this._mine()); });
    $('track-save').addEventListener('click', () => this._try(() => this._save()));
    $('track-save-row').hidden = !page.lab || !!page.track || !info.uploads;
    if (page.track) this.say(`${page.track.name}, by ${page.track.author}. Drive it alone, or make a game on it.`);
  }

  async _games() {
    const { games } = await ask('GET', 'games');
    $('games-list').replaceChildren(...games.map((g) => el('li', {}, el('span', { textContent: `${g.track.name} · ${g.drivers} of ${g.limit}${g.contact ? '' : ' · no contact'}` }), ...(g.drivers < g.limit ? [button('Join', () => go(`game=${g.code}${this._truck()}`))] : []))),
      ...(games.length ? [] : [el('li', { textContent: 'No open games just now. Make one and tick "Anyone may join".' })]));
  }

  async _library(from = 0) {
    const q = new URLSearchParams({ q: $('library-q').value, sort: $('library-sort').value, from }), { tracks, more } = await ask('GET', `library?${q}`), list = $('library-list');
    const rows = tracks.map((t) => el('li', { title: t.tip }, el('span', { textContent: `${t.name} · ${t.author} · ${t.plays} ${t.plays === 1 ? 'game' : 'games'}` }), button('Try', () => go(`track=${t.id}${this._truck()}`), 'Drive it alone'), button('Game', () => this._try(() => this.newGame(t)), 'Make a game on it'), button('Report', () => this._report(t), 'Tell whoever runs this server that something is wrong with it')));
    if (more) rows.push(el('li', {}, button('Show more', async (b) => { await this._library(from + tracks.length); b.parentNode.remove(); })));
    if (!rows.length) rows.push(el('li', { textContent: q.get('q') ? 'No track goes by that.' : 'Nobody has published a track yet. Yours can be the first: see My tracks.' }));
    if (from) list.append(...rows); else list.replaceChildren(...rows);
  }

  _report(t) {
    const form = $('report-form'), why = $('report-why');
    form.hidden = false; $('report-name').textContent = t.name; $('report-said').value = '';
    why.replaceChildren(...Object.entries(this.info.reasons).map(([id, text]) => option(id, text)));
    form.onsubmit = (e) => { e.preventDefault(); this._try(async () => { await ask('POST', `tracks/${t.id}/report`, { why: why.value, said: $('report-said').value }); form.hidden = true; this.say('Thank you. Somebody will look at it.'); }); };
    $('report-cancel').onclick = () => { form.hidden = true; };
    why.focus();
  }

  /** Save the open lab on the server: a new track, or a new version of the one it was saved as before. */
  async _save() {
    this.say('Checking the track…');
    const known = store.get('saved-tracks') || {}, def = await this.page.def(), author = this.page.driver(); let t;
    try { t = await ask('POST', 'tracks', { def, author, id: known[def.id] }); } catch (e) { if (e.code !== 404 || !known[def.id]) throw e; t = await ask('POST', 'tracks', { def, author }); }   // it was deleted there
    known[def.id] = t.id; store.set('saved-tracks', known);
    $('mine-more').open = true; await this._mine();
    this.say(`"${t.name}" is on the server, for you alone. Share its link, or make a game on it, under My tracks.`);
  }

  async _mine() {
    const { tracks } = await ask('GET', 'tracks'), change = (t, b, done) => this._try(async () => { await ask('POST', `tracks/${t.id}`, b); await this._mine(); this.say(done); });
    const state = (t) => (t.hidden ? `taken down: ${t.hidden}` : t.listing === 'waiting' ? 'waiting to be looked at for the library' : t.inLibrary ? (t.inLibrary === t.version ? 'in the library' : 'an older version is in the library') : t.listing === 'declined' ? `not taken into the library: ${t.note}` : t.sharing === 'link' ? 'shared by link' : 'only for you');
    $('mine-list').replaceChildren(...tracks.map((t) => el('li', {},
      el('span', {}, `${t.name} · `, el('i', { textContent: state(t) })),
      ...(t.hidden ? [] : [
        button('Game', () => this._try(() => this.newGame(t)), 'Make a game on it'),
        button('Copy link', () => this._try(async () => { if (t.sharing !== 'link') { await ask('POST', `tracks/${t.id}`, { sharing: 'link' }); await this._mine(); } await copy(linkTo(`track=${t.id}`), (x) => this.say(x)); }), 'Whoever has the link can drive it'),
        ...(t.sharing === 'link' ? [button('Stop sharing', () => change(t, { sharing: 'private' }, `"${t.name}" is only for you now.`))] : []),
        ...(t.lanes && t.listing !== 'waiting' && t.inLibrary !== t.version ? [button('Publish', () => change(t, { list: true }, 'Thank you. Somebody looks at it before it goes into the library.'), t.proof === null ? 'First drive one of its lanes to the finish, in a game on it' : 'Offer it for the library')] : []),
      ]),
      button('Delete', (b) => { if (b.dataset.sure) return this._try(async () => { await ask('DELETE', `tracks/${t.id}`); await this._mine(); this.say(`"${t.name}" is deleted.`); }); b.dataset.sure = '1'; b.textContent = 'Really delete'; return undefined; }))),
    ...(tracks.length ? [] : [el('li', { textContent: this.page.lab ? 'None yet. "Save this track" puts the open lab on the server.' : 'None yet. Make a lab with New lab, then save it here.' })]));
    const { me, signIn } = this.info = { ...this.info, ...(await ask('GET', 'online')) }, line = $('mine-account');
    line.replaceChildren(); this._follow();
    if (!me && !signIn.length) return;
    if (me?.signedIn) line.append(`Signed in${me.name ? ` as ${me.name}` : ''}. `, button('Sign out', () => this._try(async () => { await ask('POST', 'leave', {}); await this._mine(); })));
    else if (signIn.length) line.append(me ? 'Your tracks belong to this browser. Sign in to keep them and to publish: ' : 'Sign in to see your tracks: ', ...signIn.map((s) => button(s.name, () => { location.href = `/auth/${s.id}`; })));
    if (me) line.append(button('Delete my account', (b) => { if (b.dataset.sure) return this._try(async () => { await ask('DELETE', 'account'); this.page.erased(); store.set('saved-tracks', {}); this._remember(true); await this._mine(); this.say('Your account and its tracks are deleted, and so is what the server had on record of you.'); }); b.dataset.sure = '1'; b.textContent = 'Really delete everything'; return undefined; }));
  }
}

/** Load what the address names from the game server: { game, track, def }, with def null for the open world. */
export async function loadOnline(route) {
  const code = (route.get('game') || '').toUpperCase(), id = (route.get('track') || '').toUpperCase();
  if (code) { const [game, { def }] = await Promise.all([ask('GET', `games/${encodeURIComponent(code)}`), ask('GET', `games/${encodeURIComponent(code)}/track`)]); return { game, track: null, def }; }
  const [track, def] = await Promise.all([ask('GET', `tracks/${encodeURIComponent(id)}`), ask('GET', `tracks/${encodeURIComponent(id)}/file`)]);
  return { game: null, track, def };
}
