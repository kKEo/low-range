// The page's side of the game mods (see mods.js): the list under Game mods on the start card, loading the ones that are on, and
// a game object for each, through which it draws, listens to keys and talks to its part on the server.
//
// Everything a mod puts on the page goes into a layer, a section and a group of its own, but for the buttons of its keys, which stand
// among the touch controls, and every call into it is guarded. A mod that throws is taken out with all of that, the driver is told, and the game goes on.

import * as THREE from '../vendor/three.module.js';
import { checkMod, parseMods, pageGame, buttonText, BUTTONS, KEYS_TAKEN, ID } from './mods.js';
import { askServer } from './editor/labs.js';

const at = (p) => new URL(`../${p}`, import.meta.url).href;

/** The mods a driver may switch on here: those the dev server allows, or, on a site without one, those that do without it. */
export async function listMods() {
  try {
    if (await askServer()) { const r = await fetch(at('api/mods'), { cache: 'no-store' }); return r.ok ? (await r.json()).mods : []; }
    const list = (await import(`${at('mods/index.js')}?t=${Date.now()}`)).default;
    return Array.isArray(list) ? list.filter((m) => m && !m.needs) : [];
  } catch { return []; }   // no mods folder: there are none
}

export class Mods {
  constructor() { this.on = []; this.notes = []; this.offered = []; this.game = null; this.failed = () => {}; }   // failed(error): told when a mod stopped with one

  get ids() { return this.on.map((m) => m.id); }

  /** Load the mods named in `text`, from the address. What could not be loaded is said in `notes`; the rest goes on. offered: the mods there are to pick, when the page knows better than the mods folder. */
  async load(text, offered = null) {
    this.offered = offered || await listMods();
    for (const id of parseMods(text)) {
      if (!this.offered.some((m) => m.id === id)) { this.notes.push(`The game mod "${id}" is not available here, so it is off, and you can drive without it. If this is your server, check that mods/${id} exists and that it was not started with MODS=none.`); continue; }
      try {
        const def = checkMod((await import(at(`mods/${id}/mod.js`))).default, id), mod = { id, def, make: {}, page: null, rules: null, keys: new Map(), buttons: new Map() };
        for (const part of ['rules', 'page']) if (def.parts.includes(part)) mod.make[part] = (await import(at(`mods/${id}/${part}.js`))).default;
        this.on.push(mod);
      } catch (e) { console.warn(`Mod ${id} not loaded:`, e); this.notes.push(`The game mod "${id}" could not be loaded, so it is off. Check the files in mods/${id}, then reload the page.`); this.failed(e); }
    }
  }

  /** Give the world the rules of the mods that have some. */
  join(world) {
    this.world = world;
    for (const mod of [...this.on]) this._guard(mod, () => { if (mod.make.rules) mod.rules = world.use(mod.id, mod.make.rules(world), (e) => this._fail(mod, e)); });
  }

  /** Start the page parts. game: what the page has for all of them (see main.js). What each one is handed is put together from it, and from what is its own, in pageGame (mods.js). */
  start(game) {
    this.game = game;
    for (const mod of [...this.on]) {
      const { id } = mod, wrap = (fn) => (...args) => this._guard(mod, () => fn(...args));
      const layer = mod.layer = Object.assign(document.createElement('div'), { className: 'mod-layer' }); layer.dataset.mod = id; document.body.insertBefore(layer, document.getElementById('card'));
      const card = mod.card = Object.assign(document.createElement('div'), { className: 'mod-card' }); card.dataset.mod = id; document.getElementById('mods-cards').append(card);
      const scene = mod.scene = new THREE.Group(); game.scene.add(scene);
      const box = `low-range-mod-${id}`;
      mod.net = { online: false, me: 0, send: (m) => !!game.line() && mod.net.online && game.line().mod(id, m) };
      this._guard(mod, () => {
        if (!mod.make.page) return;
        mod.page = mod.make.page(pageGame(game, {
          THREE, layer, card, scene, rules: mod.rules, net: mod.net,
          /** Call fn when this key goes down while driving. With a label it is a button too while the driver uses touch (BUTTONS in mods.js), which does what the key does. Returns false for a key the game or another mod has. */
          key: (code, fn, options) => {
            if (KEYS_TAKEN.test(code) || this.on.some((o) => o.keys.has(code))) { console.warn(`Mod ${id}: the key ${code} is taken.`); return false; }
            mod.keys.set(code, fn);
            const words = this.on.includes(mod) && buttonText(options?.label), full = this.on.reduce((n, o) => n + o.buttons.size, 0) >= BUTTONS;   // a mod that has stopped may have a timer running still
            if (words && full) console.warn(`Mod ${id}: the key ${code} gets no button "${words}". A touch screen has room for ${BUTTONS}, for all mods together, and they are taken. The key works all the same; for a button, take the label off another key.`);
            else if (words) mod.buttons.set(code, game.button(words, () => this.key(code)));
            return true;
          },
          /** Listen to an element of the mod's own. Errors in fn end the mod, not the game. */
          listen: (el, type, fn) => el.addEventListener(type, wrap(fn)),
          /** Keep the driver out of the editor, with a word why; null lets them back in. */
          lockEditor: (why) => game.lockEditor(id, why),
          /** Draw other trucks see-through while they are this near, metres; 0 for never. */
          fadeOthers: (near) => game.fadeOthers(id, near),
          /** What the mod keeps in this browser. It stays when the mod is switched off. */
          store: {
            get: (key, otherwise = null) => { try { return JSON.parse(localStorage.getItem(box) || '{}')[key] ?? otherwise; } catch { return otherwise; } },
            set: (key, value) => { try { localStorage.setItem(box, JSON.stringify({ ...JSON.parse(localStorage.getItem(box) || '{}'), [key]: value })); return true; } catch { return false; } },
          },
        })) || {};
      });
    }
  }

  /** Call a function of every page part that has it. */
  tell(hook, ...args) { for (const mod of [...this.on]) this._call(mod, hook, ...args); }

  /** The rules of a mod noted something of the driver's own truck (world.note): its own page part is told, and no other. */
  noted(e) { const mod = this.on.find((o) => o.id === e.mod); if (mod) this._call(mod, 'event', e); }

  /** The ground, the water on it or its starts were changed under the trucks, as in the editor. The rules are told first, through the world, so that a page part that asks them gets what holds now. */
  ground() { if (this.world) this.world.groundChanged(); this.tell('ground'); }

  /** A key went down, or its button was pressed. Returns true when it is a mod's. */
  key(code) { const mod = this.on.find((m) => m.keys.has(code)); if (mod) this._guard(mod, mod.keys.get(code)); return !!mod; }

  /** A message for a driver who uses touch: "Press J" reads "Tap Match" where J has a button that says so. */
  tapped(text) { return text.replace(/\bPress ([A-Z])\b/g, (was, key) => { const b = this.on.map((m) => m.buttons.get(`Key${key}`)).find((x) => x); return b ? `Tap ${b.textContent}` : was; }); }

  /** The line to the server is up, as driver `id`, or down (0). */
  line(id) { for (const mod of [...this.on]) { mod.net.online = id > 0 && mod.def.parts.includes('server'); mod.net.me = id; this._call(mod, 'line', mod.net.online); } }
  message(id, m) { const mod = this.on.find((o) => o.id === id); if (mod) this._call(mod, 'message', m); }

  /** The server has this mod's part switched off ('off'), or it stopped with an error there ('failed'). */
  offline(id, why) {
    const mod = this.on.find((o) => o.id === id);
    if (!mod) return;
    mod.net.online = false;
    this.game.toast(why === 'off' ? `${mod.def.name} is switched off on this server, so it works for you alone at most.` : `${mod.def.name} hit an error on the server and stopped there. You can keep driving. To use it again, start the server afresh.`, 9);
    this._call(mod, 'line', false);
  }

  /** An error nobody caught. Returns true when it came from a mod, which is then switched off. */
  caught(file, error) { const id = (/\/mods\/([a-z0-9-]+)\//.exec(String(file)) || [])[1], mod = id && ID.test(id) && this.on.find((m) => m.id === id); if (mod) this._fail(mod, error); return !!mod; }

  _call(mod, hook, ...args) { if (mod.page && mod.page[hook]) this._guard(mod, () => mod.page[hook](...args)); }

  _guard(mod, fn) {
    try { const r = fn(); if (r && typeof r.catch === 'function') r.catch((e) => this._fail(mod, e)); return r; } catch (e) { this._fail(mod, e); return undefined; }
  }

  _fail(mod, e) {
    if (!this.on.includes(mod)) return;
    console.error(`Mod ${mod.id} stopped:`, e); this.failed(e);
    this.on = this.on.filter((m) => m !== mod);
    if (this.world) this.world.drop(mod.id);
    const { page } = mod; mod.page = null;
    try { page?.stop?.(); } catch { /* it is going anyway */ }
    mod.layer?.remove(); mod.card?.remove(); mod.scene?.removeFromParent(); for (const b of mod.buttons.values()) b.remove();
    const text = `${mod.def.name} hit an error and was switched off. You can keep driving. Reload the page to try it again, or switch it off under Game mods.`;
    if (this.game) { this.game.release(mod.id); this.game.toast(text, 9); } else this.notes.push(text);
  }
}
