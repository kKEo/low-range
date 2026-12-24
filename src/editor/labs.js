// The lab tracks as the page sees them: the files in the project's labs/ folder, the drafts kept in this
// browser, and saving. A lab file is a module, so it is fetched only when its lab is picked.

import { checkLab } from '../lab.js';
import { loadDraft, listDrafts, saveDraft, clearDraft } from './store.js';

const at = (p) => new URL(`../../${p}`, import.meta.url).href;
// Hosted as a Claude artifact there is no dev server behind the page, so there is nobody to ask.
export const hosted = typeof window.claude?.use === 'function' || window.self !== window.top;

let server = null;
/** What the dev server says about the labs folder: { writable, labs }, or null when the page is served by something else. */
export function askServer(fresh = false) {
  if (hosted) return Promise.resolve(null);
  if (!server || fresh) server = fetch(at('api/labs'), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.writable && Array.isArray(j.labs) ? j : null)).catch(() => null);
  return server;
}

async function projectLabs() {
  const s = await askServer(true);
  if (s) return s.labs;
  try { const list = (await import(`${at('labs/index.js')}?t=${Date.now()}`)).default; return Array.isArray(list) ? list : []; } catch { return []; }
}

/** Every lab there is. `inProject`: it has a file in labs/. `draft`: this browser holds a version not yet saved there. */
export async function listLabs() {
  const out = (await projectLabs()).map((f) => ({ ...f, inProject: true, draft: false }));
  let drafts = [];
  try { drafts = await listDrafts(); } catch { /* this browser keeps no storage for the page: there are no drafts */ }
  for (const d of drafts) {
    if (!d || typeof d.id !== 'string') continue;
    const e = out.find((o) => o.id === d.id);
    if (e) e.draft = true; else out.push({ id: d.id, name: d.name || d.id, tip: d.tip || '', size: d.size, cell: d.cell, inProject: false, draft: true });
  }
  return { labs: out, writable: !!(await askServer()) };
}

/**
 * One lab. `def` is what to show: the draft kept in this browser if there is one, else the project's file.
 * `saved` is the project's file (null for a lab that is only in this browser). Throws an Error that says what to do.
 */
export async function loadLab(id) {
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) throw new Error(`"${id}" is not the name of a lab track. Pick one from the track list on the start card.`);
  let saved = null, draft = null;
  if ((await projectLabs()).some((l) => l.id === id)) {
    let mod;
    try { mod = await import(`${at(`labs/${id}.js`)}?t=${Date.now()}`); } catch (e) { console.warn(e); throw new Error(`The lab file labs/${id}.js could not be loaded. Check that the file is there and whole, or run "make labs" to refresh the list.`); }
    saved = checkLab(mod.default);
  }
  try { const d = await loadDraft(id); if (d) draft = checkLab(d); } catch (e) { console.warn('Lab draft not loaded:', e); }
  if (!saved && !draft) throw new Error(`There is no lab track called "${id}". Pick one from the track list on the start card.`);
  return { def: draft || saved, saved, draft: !!draft };
}

/** Write a lab into the project's labs/ folder through the dev server. Throws an Error that says what to do. */
export async function saveToProject(def) {
  let res, answer = null;
  try {
    res = await fetch(at(`api/labs/${def.id}`), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(def) });
    answer = await res.json().catch(() => null);
  } catch (e) { console.warn(e); throw new Error('The dev server is not answering. Start it again with "make dev", then save once more. Your work is kept in this browser meanwhile.'); }
  if (!res.ok || !answer || !answer.ok) throw new Error((answer && answer.error) || 'The dev server did not save the lab. Check that "make dev" is still running, then save once more.');
  server = null;
}

/** Keep a lab: in the project when the dev server can write there, else as a draft in this browser. Returns 'project' or 'browser'. */
export async function keepLab(def) {
  if (await askServer()) {
    await saveToProject(def);
    try { await clearDraft(def.id); } catch { /* no storage, so no draft to clear */ }
    return 'project';
  }
  try { await saveDraft(def); } catch (e) { console.warn(e); throw new Error('This browser will not store data for this page, so the lab cannot be kept here. Run the simulator with "make dev", which saves labs into the project folder.'); }
  return 'browser';
}

/** An id no lab in `labs` has yet: `id`, or `id-2`, `id-3` and so on. */
export function freeId(id, labs) {
  const taken = new Set(labs.map((l) => l.id));
  if (!taken.has(id)) return id;
  for (let n = 2; ; n++) { const next = `${id.slice(0, 40 - String(n).length - 1)}-${n}`; if (!taken.has(next)) return next; }
}

const inAddress = (name) => new URLSearchParams(location.hash.slice(1)).get(name) || '';
/** Load a lab ('' for the open world) by reloading the page at its address. The vehicle, its upgrades and the game mods stay those in the address unless `car`, `kit` and `mods` name others. */
export function openLab(id, edit = false, car = inAddress('car'), kit = inAddress('kit'), mods = inAddress('mods')) {
  location.hash = [id ? `lab=${id}` : '', car && car !== 'stock' ? `car=${car}` : '', kit ? `kit=${kit}` : '', mods ? `mods=${mods}` : '', edit ? 'edit' : ''].filter(Boolean).join('&');
  location.reload();
}
