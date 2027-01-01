// Builds the public site for GitHub Pages: the landing page at the front, the simulator one folder down in drive/.
// Run: node tools/site.mjs [--out _site] [--url https://<user>.github.io/<repo>]
// --url is where the site will be; with it the page gets its link preview (a preview needs full addresses).
// Everything is linked relatively, so the site works at any address. It stops when a link in it leads nowhere.
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from './labs.mjs';

const SIMULATOR = ['index.html', 'manifest.webmanifest', 'icons', 'src', 'labs', 'vehicles', 'models', 'mods', 'vendor'];   // what the simulator needs to run
const LEAVE_OUT = new Set(['three.cdn.js', '.DS_Store']);
const stop = (text) => { console.error(text); process.exit(1); };
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback; };

const out = path.resolve(ROOT, arg('out', '_site')), url = arg('url', '').replace(/\/+$/, '');
if (url && !/^https?:\/\/[^\s"<>]+$/.test(url)) stop(`"${url}" is not a web address. Use the full one, for example: --url https://name.github.io/low-range`);
// The folder is emptied first, so it must be one this tool made, or a new one.
const MARK = '.low-range-site';
const there = await fs.readdir(out).catch((e) => (e.code === 'ENOENT' ? [] : stop(`${out} cannot be used as a folder (${e.code}). Choose another one with --out.`)));
if (there.length && !there.includes(MARK)) stop(`${out} already holds files this tool did not make. Choose a new or empty folder with --out.`);
await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(out, { recursive: true });
await fs.writeFile(path.join(out, MARK), 'Made by tools/site.mjs, which empties this folder on every build.\n');

const copy = (from, to) => fs.cp(path.join(ROOT, from), path.join(out, to), { recursive: true, filter: (f) => !LEAVE_OUT.has(path.basename(f)) && !/[\\/]mods[\\/][^\\/]+[\\/](server\.js|robot\.js|track\.js|.*\.mjs)$/.test(f) });   // a mod's parts for the server, and its tools and tests, have no use there
await copy('landing', '.');
for (const f of SIMULATOR) await copy(f, path.join('drive', f));

// In the project the landing page sits beside the simulator's files; in the site it sits above them.
let html = await fs.readFile(path.join(ROOT, 'landing/index.html'), 'utf8');
html = html.replaceAll('"../', '"drive/').replaceAll("'../", "'drive/");
if (url) {
  const pick = (re, what) => (html.match(re) || stop(`landing/index.html has no ${what}, which the link preview needs. Put it back in the page's head.`))[1];
  const title = pick(/<title>([^<]+)<\/title>/, 'title'), about = pick(/<meta name="description" content="([^"]+)">/, 'description');
  html = html.replace('</title>', () => `</title>
<link rel="canonical" href="${url}/">
<meta property="og:type" content="website">
<meta property="og:url" content="${url}/">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${about}">
<meta property="og:image" content="${url}/shots/hero.jpg">
<meta name="twitter:card" content="summary_large_image">`);
}
await fs.writeFile(path.join(out, 'index.html'), html);

// Every file a page or module names must be in the site, in the same upper and lower case: GitHub's server minds.
const files = (await fs.readdir(out, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => path.relative(out, path.join(e.parentPath, e.name)).split(path.sep).join('/'));
const have = new Set(files), missing = [];
const need = (from, ref) => {
  if (/^(?:[a-z]+:|#|\/\/)/i.test(ref)) return;
  let to = path.posix.join(path.posix.dirname(from), ref.replace(/[?#].*$/, ''));
  if (to.endsWith('/')) to += 'index.html';
  if (!have.has(to)) missing.push(`  ${from} asks for ${ref}`);
};
for (const f of files) {
  if (f.endsWith('.html')) {
    const text = await fs.readFile(path.join(out, f), 'utf8');
    for (const m of text.matchAll(/(?:href|src|srcset)[=:]\s*["']([^"'\s]+)["']/g)) need(f, m[1]);
    for (const m of text.matchAll(/#lab=([a-z0-9-]+)/g)) if (!have.has(`drive/labs/${m[1]}.js`)) missing.push(`  ${f} links to the lab "${m[1]}"`);
  } else if (/^drive\/(src|mods)\//.test(f) && f.endsWith('.js')) {
    const text = await fs.readFile(path.join(out, f), 'utf8');
    for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) need(f, m[1]);
  }
}
if (missing.length) stop(`The site is not complete. These lead nowhere:\n${missing.join('\n')}\nAdd the missing files or correct the links (upper and lower case count), then build again.`);

let size = 0;
for (const f of files) size += (await fs.stat(path.join(out, f))).size;
console.log(`Built ${path.relative(process.cwd(), out) || out}/: ${files.length} files, ${(size / 1e6).toFixed(1)} MB${url ? `, for ${url}/` : ''}`);
