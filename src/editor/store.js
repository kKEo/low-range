// Keeps the edited terrain between visits (in the browser's IndexedDB) and moves it in and out of files.

import { encode, decode } from '../terrainEdit.js';

const DB = 'low-range', STORE = 'terrain', KEY = 'current';

function open() {
  return new Promise((resolve, reject) => {
    let req;
    try { req = indexedDB.open(DB, 1); } catch (e) { reject(e); return; }
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('The browser refused to open its storage.'));
    req.onblocked = () => reject(new Error('The storage is held open by another tab.'));
  });
}

async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('The browser did not finish writing.'));
    });
  } finally { db.close(); }
}

export const saveEdits = (edits) => run('readwrite', (s) => s.put(encode(edits), KEY));
export const clearEdits = () => run('readwrite', (s) => s.delete(KEY));

/** The terrain saved in this browser, or null. Rejects when storage is unavailable or the record is unreadable. */
export async function loadEdits() {
  const buf = await run('readonly', (s) => s.get(KEY));
  return buf ? decode(buf) : null;
}

// Lab drafts: a lab as it stands in this browser, kept until Save lab writes it into the project's labs/ folder.
// The value is the lab itself, in the shape of its file (see lab.js).
const draftKey = (id) => `lab:${id}`;
export const saveDraft = (def) => run('readwrite', (s) => s.put(def, draftKey(def.id)));
export const clearDraft = (id) => run('readwrite', (s) => s.delete(draftKey(id)));
export const loadDraft = async (id) => (await run('readonly', (s) => s.get(draftKey(id)))) || null;
export const listDrafts = async () => (await run('readonly', (s) => s.getAll(IDBKeyRange.bound('lab:', 'lab:\uffff')))) || [];

const pipe = (buf, Stream) => new Response(new Blob([buf]).stream().pipeThrough(new Stream('gzip'))).arrayBuffer();
const packed = async (edits) => { const raw = encode(edits); return typeof CompressionStream === 'function' ? pipe(raw, CompressionStream) : raw; };
const DAMAGED = 'The terrain file is cut short or damaged. Export it again from the editor.';

/** A file for Export: the record, gzip-packed where the browser can. */
export async function toFile(edits) {
  return new Blob([await packed(edits)], { type: 'application/octet-stream' });
}

/** The same file wrapped in JSON text, for places that only let a page save common file types. */
export async function toJsonText(edits) {
  const bytes = new Uint8Array(await packed(edits));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return JSON.stringify({ format: 'low-range-terrain', note: 'Made with Export in the Low Range terrain editor. Import reads it back.', data: btoa(bin) });
}

/** Read a file made by toFile or toJsonText. Throws an Error whose message says what to do. */
export async function fromFile(file) {
  let buf = await file.arrayBuffer();
  if (new Uint8Array(buf, 0, Math.min(1, buf.byteLength))[0] === 0x7b) {   // '{': the JSON form
    try {
      const bin = atob(JSON.parse(new TextDecoder().decode(buf)).data), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      buf = bytes.buffer;
    } catch { throw new Error('This is not a Low Range terrain file. Pick a file made with Export in the terrain editor.'); }
  }
  const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (head[0] === 0x1f && head[1] === 0x8b) {
    if (typeof DecompressionStream !== 'function') throw new Error('This browser cannot unpack terrain files. Open the editor in a current Chrome, Edge, Firefox or Safari.');
    try { buf = await pipe(buf, DecompressionStream); } catch { throw new Error(DAMAGED); }
  }
  return decode(buf);
}
