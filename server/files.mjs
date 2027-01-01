// The page's files as the server hands them out: the ones the game needs, read once when it starts, and nothing else in
// the folder. A path that is not on the list does not exist.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const PAGE = ['index.html', 'manifest.webmanifest', 'icons', 'src', 'labs', 'vehicles', 'models', 'mods', 'vendor'];   // as in tools/site.mjs
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.glb': 'model/gltf-binary' };
const LEFT_OUT = (p) => p === 'vendor/three.cdn.js' || path.basename(p).startsWith('.') || /^mods\/[^/]+\/(server\.js|robot\.js|track\.js|.*\.mjs)$/.test(p) || !TYPES[path.extname(p)];

/** pages: the files and folders in `root` to read. The dashboard has a folder of its own (dashboard.mjs). */
export async function readFiles(root, pages = PAGE) {
  const files = new Map();
  const take = async (p) => {
    if ((await fs.stat(path.join(root, p))).isDirectory()) { for (const name of (await fs.readdir(path.join(root, p))).sort()) await take(`${p}/${name}`); return; }
    if (LEFT_OUT(p)) return;
    const body = await fs.readFile(path.join(root, p));
    files.set(`/${p}`, { body, type: TYPES[path.extname(p)], etag: `"${crypto.createHash('sha256').update(body).digest('base64url').slice(0, 22)}"` });
  };
  for (const p of pages) await take(p);
  files.set('/', files.get('/index.html'));
  return files;
}

/** What the page may load and from where. The one script written into the page itself is let through by its fingerprint. */
export function policy(html, site) {
  const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`);
  return ["default-src 'none'", `script-src 'self' ${inline.join(' ')}`, "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", 'font-src https://fonts.gstatic.com', "img-src 'self' data: blob:", `connect-src 'self' blob: ${site.replace(/^http/, 'ws')}`, "manifest-src 'self'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
}
