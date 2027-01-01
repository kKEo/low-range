// The lab tracks as the page sees them: the files in the project's labs/ folder, the drafts kept in this
// browser, and saving. A lab file is a module, so it is fetched only when its lab is picked.

import { checkLab, trailMark } from '../lab.js';
import { loadDraft, listDrafts, keepDraft, clearDraft, notKept } from './store.js';

const at = (p) => new URL(`../../${p}`, import.meta.url).href;
// Hosted as a Claude artifact there is no dev server behind the page, so there is nobody to ask.
export const hosted = typeof window.claude?.use === 'function' || window.self !== window.top;

let server = null;
/** What the dev server says about the labs folder: { writable, labs }, and of .data/tuning.json: tuning, { numbers, faults }; or null when the page is served by something else. */
export function askServer(fresh = false) {
  if (hosted) return Promise.resolve(null);
  if (!server || fresh) server = fetch(at('api/labs'), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.writable && Array.isArray(j.labs) ? j : null)).catch(() => null);
  return server;
}

/** The project's labs as its list has them, or null when the list could not be read: a line that dropped, for one. */
async function projectLabs() {
  const s = await askServer(true);
  if (s) return s.labs;
  try { const list = (await import(`${at('labs/index.js')}?t=${Date.now()}`)).default; return Array.isArray(list) ? list : null; } catch (e) { console.warn('List of labs not read:', e); return null; }
}

/** Every lab there is: { labs, writable, unread }. Of a lab, `inProject`: it has a file in labs/, and `draft`: this browser holds a version not yet saved there. `unread`: the project's list could not be read, so its labs are missing here. */
export async function listLabs() {
  const found = await projectLabs(), out = (found || []).map((f) => ({ ...f, inProject: true, draft: false }));
  let drafts = [];
  try { drafts = await listDrafts(); } catch { /* this browser keeps no storage for the page: there are no drafts */ }
  for (const d of drafts) {
    if (!d || typeof d.id !== 'string') continue;
    const e = out.find((o) => o.id === d.id);
    if (e) e.draft = true; else out.push({ id: d.id, name: d.name || d.id, tip: d.tip || '', size: d.size, cell: d.cell, trail: trailMark(d), inProject: false, draft: true });
  }
  return { labs: out, writable: !!(await askServer()), unread: !found };
}

/**
 * One lab. `def` is what to show: the draft kept in this browser if there is one, else the project's file.
 * `saved` is the project's file (null for a lab that is only in this browser). Throws an Error that says what to do.
 */
export async function loadLab(id) {
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) throw new Error(`"${id}" is not the name of a lab track. Pick another track under Track on the start card.`);
  let saved = null, draft = null;
  const list = await projectLabs();
  if (list?.some((l) => l.id === id)) {
    let mod;
    try { mod = await import(`${at(`labs/${id}.js`)}?t=${Date.now()}`); } catch (e) { console.warn(e); throw new Error(`The lab file labs/${id}.js could not be loaded. Check that the file is there and whole, or run "make labs" to refresh the list.`); }
    saved = checkLab(mod.default);
  }
  try { const d = await loadDraft(id); if (d) draft = checkLab(d); } catch (e) { console.warn('Lab draft not loaded:', e); }
  if (!saved && !draft && !list) throw new Error(`The lab track "${id}" could not be loaded. Check your connection, then reload the page.`);
  if (!saved && !draft) throw new Error(`There is no lab track called "${id}". Pick another track under Track on the start card.`);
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
  try { await keepDraft(def); } catch (e) { console.warn(e); throw new Error(notKept(e)); }
  return 'browser';
}

/** An id no lab in `labs` has yet: `id`, or `id-2`, `id-3` and so on. */
function freeId(id, labs) {
  const taken = new Set(labs.map((l) => l.id));
  if (!taken.has(id)) return id;
  for (let n = 2; ; n++) { const next = `${id.slice(0, 40 - String(n).length - 1)}-${n}`; if (!taken.has(next)) return next; }
}

/**
 * The id for a new lab: `id` if no lab has it yet, else one like it. Every lab counts, the test labs that players do not see in their list as well: a new
 * lab with the id of one of those would hide it. So without the project's list there is no id, but an Error that says what to do.
 */
export async function newId(id) {
  const { labs, unread } = await listLabs();
  if (unread) throw new Error('The new lab could not be kept, because the list of labs did not load. Check your connection, then try again.');
  return freeId(id, labs);
}

const inAddress = (name) => new URLSearchParams(location.hash.slice(1)).get(name) || '';
/** Load a lab ('' for the open world) by reloading the page at its address. The vehicle, its upgrades and the game mods stay those in the address unless `car`, `kit` and `mods` name others. */
export function openLab(id, edit = false, car = inAddress('car'), kit = inAddress('kit'), mods = inAddress('mods')) {
  location.hash = [id ? `lab=${id}` : '', car && car !== 'stock' ? `car=${car}` : '', kit ? `kit=${kit}` : '', mods ? `mods=${mods}` : '', edit ? 'edit' : ''].filter(Boolean).join('&');
  location.reload();
}
