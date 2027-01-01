// The game server's parts of the start card (startCard.js): in the Company sheet joining a game, making one on the picked track and the
// open games, and in a game its code, its link and the best times; in the Track sheet the tabs for the tracks players share and for one's
// own on the server; and the question whether the server may recognise this browser, at the card's foot, with its state in Set-up.
// The page is served by the game server then (server/); anywhere else none of this is shown. The markup is in index.html.

import { hosted, askServer } from './editor/labs.js';
import { MAX_DRIVERS, CODE, pageKey } from './online.js';
import { h, segments, first, trackOf, aboutTrack } from './startCard.js';

const at = (p) => new URL(`../${p}`, import.meta.url).href;
const $ = (id) => document.getElementById(id);
/**
 * A lesser button that does fn(button) when pressed, and not again before that is done. It is not disabled meanwhile: the keyboard would lose it.
 * more: { cls, title, label: what it is called for whoever does not see what stands beside it, key: by which it is found again when its list is drawn anew }.
 */
const button = (text, fn, { cls = 'chip small', title = '', label = '', key = '' } = {}) => {
  const b = h('button', { type: 'button', class: cls, title, ...(label ? { 'aria-label': label } : {}), data: key ? { k: key } : {} }, text); let busy = false;
  b.addEventListener('click', async () => { if (busy) return; busy = true; try { await fn(b); } finally { busy = false; } });
  return b;
};
const seconds = (t) => `${t.toFixed(1)} s`;
const upper = (text) => text.replace(/^./, (x) => x.toUpperCase());
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Which tab asks, so that the server can tell what one player did from what another did. */
const from = () => ({ 'X-Low-Range-Tab': pageKey() });

/**
 * What to do when the game server gave no answer of its own words: the proxy in front of it spoke, or the line broke. code: of the answer, or 0
 * when none came; sent: how many letters were sent. A proxy has a limit of its own on what is sent, and may say anything when it is passed.
 */
export function unanswered(code, sent = 0) {
  const track = `The track has ${(sent / 1e6).toFixed(1)} MB`, large = sent > 1e6;   // nothing else a page sends comes near that
  if (code === 413) return `${track}, which is more than this server takes. Use a smaller pad, or shape less of it, then save it again.`;
  if (code >= 200 && code < 300) return 'The answer of the game server did not arrive whole. Check your connection, then try again.';
  if (large) return `${track} and did not get through to the game server. Check your connection and try again in a minute. If that does not help, it is more than this server takes: use a smaller pad, or shape less of it.`;
  return code ? 'The game server could not do that. Try again in a minute.' : 'The game server does not answer. Check your connection, then try again.';
}

/** Ask the game server. Throws an Error that can be shown as it is, with the answer in `answer`. */
export async function ask(method, path, body) {
  let r, answer = null; const text = body && JSON.stringify(body);
  try { r = await fetch(at(`api/${path}`), { method, cache: 'no-store', headers: { ...from(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: text } : {}) }); answer = await r.json().catch(() => null); } catch { throw new Error(unanswered(0, text?.length)); }
  if (!r.ok || !answer) throw Object.assign(new Error((answer && answer.error) || unanswered(r.status, text?.length)), { answer: answer || {}, code: r.status });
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
async function copy(text, say) { try { await navigator.clipboard.writeText(text); say('Link copied.'); } catch { say(`The browser did not let the link be copied. Copy it from here: ${text}`); } }

/** Go to another address of this page: it is loaded afresh. */
function go(hash, up = false) { if (up) { location.href = `../#${hash}`; return; } location.hash = hash; location.reload(); }
const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(`low-range-${k}`)); } catch { return null; } }, set: (k, v) => { try { if (v === null) localStorage.removeItem(`low-range-${k}`); else localStorage.setItem(`low-range-${k}`, JSON.stringify(v)); } catch { /* no storage: it is asked for again */ } } };

export class OnlineCard {
  /**
   * info: from askOnline. page: { card, game, track, lab, truck(), driver(), def(), leave(), erased() }   the start card; the game or the shared track this page is on, or null; the lab
   * that is open; the picked vehicle as { car, kit }; the driver's name; the open lab as a def, as it stands; the driver leaves the game; the account and all that was on record was deleted.
   */
  constructor(info, page) {
    this.info = info; this.page = page; this.card = page.card; this.results = new Map(); this.refused = false; this.sort = 'new'; this.asked = 0;
    const pages = () => [['terms', 'Terms'], ['privacy', 'Privacy']].map(([to, text]) => h('a', { href: `./${to}`, target: '_blank', rel: 'noopener' }, text));   // pages of the game server's own. Not in the page itself, for on GitHub Pages they lead nowhere
    this.card.notice(info.notice);
    $('legal').append(...pages()); $('legal').hidden = false;
    $('setup-legal').append(...pages()); $('server-sec').hidden = false;
    if (page.game) this._inGame(); else this._outside();
    for (const [id, yes] of [['ask-yes', true], ['ask-no', false]]) $(id).addEventListener('click', () => this._answer(yes));
    $('ask-why').addEventListener('click', () => { const on = $('ask-more').hidden; $('ask-more').hidden = !on; $('ask-why').setAttribute('aria-expanded', String(on)); this.card.place(); });
    $('ask-privacy').href = $('tell-privacy').href = './privacy';
    $('follow-change').addEventListener('click', () => this._answer(!this.info.activity.follow, true));
    for (const [id, yes] of [['tell-yes', true], ['tell-no', false]]) $(id).addEventListener('click', () => this._show(yes));
    $('tell-change').addEventListener('click', () => this._show(this.info.me?.results !== 'yes', true));
    this._follow();
  }

  /** Say something in the card's one place for notes. wrong: it is about something that went wrong, and says what to do. */
  say(text, wrong = false) { this.card.note(text, wrong); }
  async _try(fn) { try { await fn(); } catch (e) { console.warn(e); this.say(e instanceof Error ? e.message : 'That did not work. Try again.', true); } }

  _truck() { const { car, kit } = this.page.truck(); return `${car && car !== 'stock' ? `&car=${car}` : ''}${kit ? `&kit=${kit}` : ''}`; }

  // --- may the server recognise this browser when it comes back? Only a yes makes the server set its cookie (server/api.mjs). A no is
  // remembered here, in this browser, for no other reason than not to ask again.

  /**
   * Ask, in one line at the card's foot, and say in Set-up how it stands, with a button to change it. Not asked: whoever has an account,
   * for the server knows them by that already, and a no would not change it; and whose browser says no to every site (Global Privacy Control).
   */
  _follow() {
    this._shown();
    const { activity, me } = this.info, box = $('ask'), line = $('follow-state');
    box.hidden = line.hidden = true;
    if (!activity) return;
    const never = activity.gpc || navigator.globalPrivacyControl === true, yes = activity.follow && !never;
    box.hidden = yes || !!me || never || this.refused || store.get('follow') === 'no';
    $('ask-days').textContent = count(activity.days, 'day', 'days');
    $('follow-text').textContent = yes ? 'This server recognises this browser when you come back.' : me ? 'This server knows you by your account when you come back, for as long as you have one.'
      : never ? 'Your browser asks sites not to track you, so this server does not recognise it when you come back.' : 'This server does not recognise this browser when you come back.';
    $('follow-change').textContent = yes ? 'Stop recognising it' : 'Allow it'; $('follow-change').hidden = !yes && (!!me || never);
    line.hidden = false;
  }

  /**
   * May game mods keep the results of whoever is signed in, and show them to others? Asked once, at the card's foot, where a game mod does that; Set-up says how it stands. The server keeps
   * the answer with the account, and nothing without a yes (Store.show in server/store.mjs).
   */
  _shown() {
    const { me, mods } = this.info, on = !!me?.signedIn && mods.some((m) => m.keeps === 'results'), now = me?.results || '';
    $('tell').hidden = !on || now !== ''; $('tell-state').hidden = !on;
    $('tell-text').textContent = now === 'yes' ? 'Your best results in online games are shown to others, with your driver name.' : now === 'barred' ? 'Whoever runs this server took your results out of the tables. The Terms say where to write if that is a mistake.' : 'Your results are not shown in the tables of best results.';
    $('tell-change').textContent = now === 'yes' ? 'Take them out' : 'Show them'; $('tell-change').hidden = now === 'barred';
  }

  /** That question was answered, at the card's foot or in Set-up (there). */
  _show(yes, there = false) {
    const buttons = ['tell-yes', 'tell-no', 'tell-change'].map($), was = this.info.me?.results;
    for (const b of buttons) b.disabled = true;
    return this._try(async () => {
      const { results } = await ask('POST', 'results', { show: yes });
      if (this.info.me) this.info.me.results = results;
      this._shown(); this.say(yes ? 'Thank you. Your best results in online games count for the tables from now on.' : was === 'yes' ? 'Your results are deleted from the tables.' : 'Your results will not be shown.');
    }).finally(() => { for (const b of buttons) b.disabled = false; (there ? $('tell-change') : $('tell').hidden ? this.card.go : $(yes ? 'tell-yes' : 'tell-no')).focus(); });
  }

  /** refused: for as long as this page is open, in case the browser stores nothing. */
  _remember(refused) { this.refused = refused; store.set('follow', refused ? 'no' : null); }

  /** The question was answered at the card's foot, or the answer changed in Set-up (there). */
  _answer(yes, there = false) {
    const buttons = ['ask-yes', 'ask-no', 'follow-change'].map($), was = this.info.activity.follow;
    for (const b of buttons) b.disabled = true;
    return this._try(async () => {
      const { follow } = await ask('POST', 'follow', { follow: yes });
      this._remember(!follow); this.info.activity.follow = follow;
      this._follow(); this.say(follow ? 'Thank you. This browser is recognised from now on.' : !was ? 'This browser will not be recognised.'
        : this.info.me ? 'The cookie is deleted. Visits made with your account still belong to it. To have them erased, use "Delete my account" under My tracks.' : 'The cookie is deleted, and the server can no longer tell which earlier visits were made with this browser.');
    }).finally(() => { for (const b of buttons) b.disabled = false; (there ? ($('follow-change').hidden ? $('follow-text') : $('follow-change')) : $('ask').hidden ? this.card.go : $(yes ? 'ask-yes' : 'ask-no')).focus(); });   // a button that has worked may be gone
  }

  // --- in a game: the Company sheet has its code, its link and the best times. Who is in it is the card's to say (startCard.js).

  _inGame() {
    const { game } = this.page, t = game.track;
    $('game-in').hidden = false;
    $('game-code').textContent = game.code;
    $('game-name').textContent = `${t.name}${t.author ? `, by ${t.author}` : ''}. ${count(game.limit, 'driver', 'drivers')} at most${game.contact ? '' : ', no contact'}${game.damage ? '' : ', no damage'}.`;
    $('game-copy').addEventListener('click', () => copy(linkTo(`game=${game.code}`), (text) => this.say(text)));
    $('game-leave').addEventListener('click', () => { this.page.leave(); go(t.kind === 'lab' ? `lab=${t.id}${this._truck()}` : t.kind === 'shared' ? `track=${t.id}${this._truck()}` : this._truck().slice(1)); });
  }

  /** A result to show: each driver's best time in each lane. */
  result({ id, name, zone, time }, zones) {
    const key = `${zone} ${id}`, had = this.results.get(key);
    if (!had || time < had.time) this.results.set(key, { name, zone, time });
    const rows = [...this.results.values()].sort((a, b) => a.zone - b.zone || a.time - b.time);
    $('game-results').replaceChildren(...rows.slice(0, 40).map((r) => h('li', {}, h('span', {}, `${zones[r.zone]?.name ?? 'Lane'} · ${r.name}`), h('tt', {}, seconds(r.time)))));
    $('game-results-sec').hidden = !rows.length;
  }

  // --- outside a game: the Company sheet joins one or makes one on the track that is picked on the card, and lists the open ones.
  // The Track sheet has the tracks players share and one's own in its tabs: a track is picked there like a lab, and driven with the main button.

  _outside() {
    const { info, page, card } = this;
    for (const id of ['join-form', 'game-form', 'games-sec']) $(id).hidden = false;
    $('join-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = $('join-code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!CODE.test(code)) { this.say('A game code has six letters and digits, for example K7WQ3M.', true); $('join-code').focus(); return; }
      go(`game=${code}${this._truck()}`, info.draining);
    });
    const form = $('game-form');
    segments($('game-drivers'), 'game-drivers', Array.from({ length: MAX_DRIVERS }, (_, i) => [i + 1, i ? String(i + 1) : 'Only me']), MAX_DRIVERS);
    $('game-contact-row').hidden = !info.contact;
    $('game-invite-row').hidden = !info.invite; $('game-invite').value = store.get('invite') || '';
    const modBoxes = info.mods.map((m) => { const box = h('input', { type: 'checkbox', value: m.id }); $('game-mods').append(h('label', { class: 'check', title: m.tip }, box, m.name)); return box; });
    $('game-mods-row').hidden = !info.mods.length;
    let making = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (info.draining) { location.href = '../'; return; }   // the copy of the server that takes new games
      const t = this._target();
      if (making || !info.games || t.why) return;
      making = true;
      try {
        const invite = $('game-invite').value.trim();
        const g = await ask('POST', 'games', { kind: t.kind, id: t.id, drivers: Number(form.querySelector('input[name="game-drivers"]:checked').value), contact: $('game-contact').checked, damage: $('game-damage').checked, listed: $('game-listed').checked, mods: modBoxes.filter((b) => b.checked).map((b) => b.value), invite });
        if (invite) store.set('invite', invite);
        go(`game=${g.code}${this._truck()}`);
      } catch (err) {
        console.warn(err); this.say(err instanceof Error ? err.message : 'The game could not be made. Try again.', true);
        if (err.answer?.invite) { $('game-invite-row').hidden = false; $('game-invite').focus(); }
      } finally { making = false; }
    });
    // the tracks players share: found as one types, and when the order changes
    let typing = 0;
    segments($('library-sort'), 'library-sort', [['new', 'Newest'], ['played', 'Most played']], this.sort, (v) => { this.sort = v; this._try(() => this._library()); });
    $('library-q').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => this._try(() => this._library()), 300); });
    $('library-form').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(typing); this._try(() => this._library()); });
    $('report-cancel').addEventListener('click', () => card.form(''));
    $('track-save').addEventListener('click', () => this._try(() => this._save()));
    $('track-save-row').hidden = !page.lab || !!page.track || !info.uploads;
    card.onShow = (sheet, tab) => this._try(() => (sheet === 'company' ? this._games() : sheet === 'track' && tab === 'players' ? this._library() : sheet === 'track' && tab === 'mine' ? this._mine() : null));
    card.onDraw = () => this._draw();
    this._draw();
    if (page.track && !card.said) this.say(`${page.track.name}, by ${page.track.author}. Drive it alone, or make a game on it under Company.`);
  }

  /**
   * What a new game would be on: the track that is picked on the card, as { kind, id, name } for the server. why: no game can be made on it,
   * and what to do instead. note: something to know about a game on it.
   */
  _target() {
    const id = this.card.picked.track, t = trackOf(id, this.card.known.tracks);
    if (!id) return { kind: 'world', id: '', name: 'the open world' };
    if (t.kind === 'shared') return { kind: 'shared', id: id.slice(7), name: t.name || 'the picked track', why: t.off ? `${t.name} was taken down, so no game can be made on it. Pick another track under Track.` : '' };
    return {
      kind: 'lab', id, name: t.name || 'the picked track',
      why: t.inProject === false ? `${t.name} is kept in this browser. Save it under Track, My tracks, to make a game on it.` : '',
      note: t.draft ? `The game is on ${t.name} as the server has it, without your changes. To play on those, save the track under Track, My tracks, and pick it there.` : '',
    };
  }

  /** The form for a new game follows the card: it names the picked track, and says so when no game can be made. */
  _draw() {
    const { info } = this, t = this._target(), shut = info.draining || !info.games;
    const text = info.draining ? 'The server is being updated, and new games are made on the updated one.' : !info.games ? 'No new games can be made just now. You can still join one.' : t.why || t.note || '';
    $('game-on').textContent = `Make a game on ${t.name}`;
    $('game-cannot').textContent = text; $('game-cannot').hidden = !text;
    $('game-fields').hidden = $('game-hint').hidden = shut;
    $('game-create').textContent = info.draining ? 'Open the updated server' : 'Create and join';
    $('game-create').disabled = !info.draining && (!info.games || !!t.why);
  }

  /** The open games: whoever made one ticked "Anyone may join". */
  async _games() {
    const { games } = await ask('GET', 'games');
    $('games-list').replaceChildren(...games.map((g) => {
      const full = g.drivers >= g.limit;
      return h('li', {}, h('span', {}, `${g.track.name} `, h('i', {}, `· ${g.drivers} of ${g.limit}${g.contact ? '' : ' · no contact'}${g.damage ? '' : ' · no damage'}${full ? ' · full' : ''}`)), full ? null : button('Join', () => go(`game=${g.code}${this._truck()}`, this.info.draining), { label: `Join the game on ${g.track.name}` }));
    }));
    $('games-none').hidden = games.length > 0;
  }

  /** The tracks players share, from the one numbered `from` on. Each is picked like a lab; "Report" tells whoever runs the server that something is wrong with it. */
  async _library(from = 0) {
    const n = from ? this.asked : ++this.asked, q = new URLSearchParams({ q: $('library-q').value, sort: this.sort, from }), { tracks, more } = await ask('GET', `library?${q}`), list = $('library-list');
    if (n !== this.asked) return;   // another search was begun meanwhile
    const known = tracks.map((t) => ({ id: `shared:${t.id}`, kind: 'shared', name: t.name, tip: t.tip, by: t.author, plays: t.plays }));
    const rows = known.map((t, i) => h('div', { class: 'opt-wrap' }, this.card.option('track', t, [aboutTrack(t), first(t.tip)].filter(Boolean).join('. '), 'track-players'),
      button('Report', (b) => this._report(tracks[i], b), { title: 'Tell whoever runs this server that something is wrong with it', label: `Report ${t.name}` })));
    if (more) rows.push(h('div', { class: 'btns' }, button('Show more', async (b) => { const had = list.querySelectorAll('input').length; await this._library(from + tracks.length); if (!b.isConnected) return; b.parentNode.remove(); list.querySelectorAll('input')[had]?.focus(); }, { cls: 'btn' })));
    if (!rows.length) rows.push(h('p', { class: 'say' }, q.get('q') ? 'No track goes by that. Try another name, or a part of one.' : 'Nobody has published a track yet. Yours can be the first: see My tracks.'));
    if (from) list.append(...rows); else list.replaceChildren(...rows);
    this.card.know(known);
  }

  /** What is wrong with a player's track: the form opens in the place of the lists. back: what gets the keyboard afterwards. */
  _report(t, back) {
    const form = $('report-form'), why = $('report-why');
    $('report-name').textContent = t.name; $('report-said').value = '';
    why.replaceChildren(...Object.entries(this.info.reasons).map(([id, text], i) => h('label', { class: 'opt' }, h('input', { type: 'radio', name: 'report-why', value: id, checked: !i }), h('span', { class: 'opt-text' }, h('span', { class: 'opt-name' }, text)))));
    form.onsubmit = (e) => { e.preventDefault(); this._try(async () => { await ask('POST', `tracks/${t.id}/report`, { why: why.querySelector('input:checked').value, said: $('report-said').value }); this.card.form(''); this.say('Thank you. Somebody will look at it.'); }); };
    this.card.form('report', why.querySelector('input'), back);
  }

  /** Save the open lab on the server: a new track, or a new version of the one it was saved as before. Pressed again while that goes on, it does nothing: the track would be there twice. */
  async _save() {
    if (this.saving) return;
    this.saving = true;
    try { await this._send(); } finally { this.saving = false; }
  }

  async _send() {
    this.say('Sending the track. Then the server checks it, which can take a minute.');
    const known = store.get('saved-tracks') || {}, def = await this.page.def(), author = this.page.driver(); let t;
    try { t = await ask('POST', 'tracks', { def, author, id: known[def.id] }); } catch (e) { if (e.code !== 404 || !known[def.id]) throw e; t = await ask('POST', 'tracks', { def, author }); }   // it was deleted there
    known[def.id] = t.id; store.set('saved-tracks', known);
    await this._mine();
    this.say(`"${t.name}" is on the server, for you alone. Share its link here, or pick it and make a game on it under Company.`);
  }

  /** One's own tracks on the server, each to pick like a lab, with what can be done with it; and under them the account they belong to. */
  async _mine() {
    const { card } = this, list = $('mine-list'), line = $('mine-account'), inside = () => list.contains(document.activeElement) || line.contains(document.activeElement), was = inside() ? document.activeElement.dataset.k || ' ' : '';
    const { tracks } = await ask('GET', 'tracks'), change = (t, b, done) => this._try(async () => { await ask('POST', `tracks/${t.id}`, b); await this._mine(); this.say(done); });
    const state = (t) => (t.hidden ? `taken down: ${t.hidden}` : t.listing === 'waiting' ? 'waiting to be looked at for the library' : t.inLibrary ? (t.inLibrary === t.version ? 'in the library' : 'an older version is in the library') : t.listing === 'declined' ? `not taken into the library: ${t.note}` : t.sharing === 'link' ? 'shared by link' : 'only for you');
    const known = tracks.map((t) => ({ id: `shared:${t.id}`, kind: 'shared', name: t.name, tip: t.tip, mine: true, state: state(t), off: t.hidden ? 'taken down' : '' }));
    /** A track of one's own is gone: a choice of it goes back to what is loaded. */
    const unpick = (gone) => { if (gone.includes(card.picked.track) && !gone.includes(card.loaded.track)) card.pick({ track: card.loaded.track }); };
    list.replaceChildren(...tracks.map((t, i) => h('div', {}, card.option('track', known[i], upper(known[i].state), 'track-mine'), h('div', { class: 'opt-acts' },
      ...(t.hidden ? [] : [
        button('Copy link', () => this._try(async () => { if (t.sharing !== 'link') { await ask('POST', `tracks/${t.id}`, { sharing: 'link' }); await this._mine(); } await copy(linkTo(`track=${t.id}`), (x) => this.say(x)); }), { title: 'Whoever has the link can drive it', label: `Copy the link to ${t.name}`, key: `${t.id} link` }),
        ...(t.sharing === 'link' ? [button('Stop sharing', () => change(t, { sharing: 'private' }, `"${t.name}" is only for you now.`), { label: `Stop sharing ${t.name}`, key: `${t.id} stop` })] : []),
        ...(t.lanes && t.listing !== 'waiting' && t.inLibrary !== t.version ? [button('Publish', () => change(t, { list: true }, 'Thank you. Somebody looks at it before it goes into the library.'), { title: t.proof === null ? 'First drive one of its lanes to the finish, in a game on it' : 'Offer it for the library', label: `Publish ${t.name}`, key: `${t.id} publish` })] : []),
      ]),
      button('Delete', (b) => { if (b.dataset.sure) return this._try(async () => { await ask('DELETE', `tracks/${t.id}`); unpick([known[i].id]); await this._mine(); this.say(`"${t.name}" is deleted.`); }); b.dataset.sure = '1'; b.textContent = 'Really delete'; return undefined; }, { label: `Delete ${t.name}`, key: `${t.id} delete` })))),
    ...(tracks.length ? [] : [h('p', { class: 'say' }, !this.info.uploads ? 'None yet, and no tracks can be saved on the server just now. Yours are kept in this browser: try again later.' : this.page.lab && !this.page.track ? 'None yet. "Save this track" puts the open lab on the server.' : 'None yet. Open a trail map under Trails, or make a track of your own there with New trail or New lab, then save it here.')]));
    const { me, signIn } = this.info = Object.assign(this.info, await ask('GET', 'online'));
    line.replaceChildren(); this._follow();
    if (me?.signedIn) line.append(h('p', { class: 'hint' }, `Signed in${me.name ? ` as ${me.name}` : ''}.`), button('Sign out', () => this._try(async () => { await ask('POST', 'leave', {}); await this._mine(); }), { cls: 'btn', key: 'sign out' }));
    else if (signIn.length) line.append(h('p', { class: 'hint' }, me ? 'Your tracks belong to this browser. Sign in to keep them and to publish:' : 'Sign in to see your tracks:'), ...signIn.map((s) => button(s.name, () => { location.href = `/auth/${s.id}`; }, { cls: 'btn', label: `Sign in with ${s.name}`, key: `sign in ${s.id}` })));
    if (me) line.append(h('p', { class: 'wide' }, button('Delete my account', (b) => { if (b.dataset.sure) return this._try(async () => { await ask('DELETE', 'account'); this.page.erased(); store.set('saved-tracks', {}); this._remember(true); unpick(known.map((t) => t.id)); await this._mine(); this.say('Your account and its tracks are deleted, and so is what the server had on record of you.'); }); b.dataset.sure = '1'; b.textContent = 'Really delete everything'; return undefined; }, { cls: 'link', key: 'delete account' })));
    card.know(known);
    // The button that was pressed may be gone with the list it stood in: the keyboard goes to the one in its place, or to what is nearest.
    if (was && !inside()) ([...list.querySelectorAll('[data-k]'), ...line.querySelectorAll('[data-k]')].find((b) => b.dataset.k === was) || list.querySelector('input:not(:disabled)') || line.querySelector('button') || $('tab-mine')).focus();
  }
}

/** Load what the address names from the game server: { game, track, def }, with def null for the open world. */
export async function loadOnline(route) {
  const code = (route.get('game') || '').toUpperCase(), id = (route.get('track') || '').toUpperCase();
  if (code) { const [game, { def }] = await Promise.all([ask('GET', `games/${encodeURIComponent(code)}`), ask('GET', `games/${encodeURIComponent(code)}/track`)]); return { game, track: null, def }; }
  const [track, def] = await Promise.all([ask('GET', `tracks/${encodeURIComponent(id)}`), ask('GET', `tracks/${encodeURIComponent(id)}/file`)]);
  return { game: null, track, def };
}
