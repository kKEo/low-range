// The dev server: serves the project folder, lets the lab editor save lab tracks into labs/, and passes the
// poses of everyone driving on the same track between their pages (WebSocket at /api/drive, see drive.mjs).
// Run: node tools/serve.mjs [--port 8377] [--host 127.0.0.1] [--root <folder>] [--mods none]
//      --mods   the game mods drivers may switch on: none, or a list such as horn,challenges. All of them when left out.
// It answers only requests addressed to this machine, and takes writes only from its own pages.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, writeLab, rebuildIndex } from './labs.mjs';
import { rebuildIndex as rebuildVehicles } from './vehicles.mjs';
import { upgrade, refuse } from './ws.mjs';
import { Drive } from './drive.mjs';
import { ModRooms, guard } from './modRooms.mjs';
import { rebuildIndex as rebuildMods } from './mods.mjs';
import { parseMods } from '../src/mods.js';
import { readTuning, FILE as TUNING } from '../server/tuning.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon' };
const MAX_BODY = 32e6;
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

const send = (res, code, body, type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(body); };
const json = (res, code, value) => send(res, code, JSON.stringify(value), 'application/json; charset=utf-8');
const hostOf = (h) => String(h || '').toLowerCase().replace(/:\d+$/, '');
const hostPort = (h) => { try { return new URL(`http://${h}`).host; } catch { return null; } };
/** Whether a request comes from a page this server serves: the Origin must name the same host and port. Tools that send no Origin are let through; one that does not parse (such as "null") is refused. */
const sameOrigin = (req) => {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try { return new URL(origin).host === hostPort(req.headers.host); } catch { return false; }
};

function body(req) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('The lab is too large to save (over 32 MB). Use a smaller pad or the 0.5 m grid.')); req.destroy(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}

/** mods: the ids of the game mods drivers may switch on, or null for all of them. */
export function createServer({ root = ROOT, host = '127.0.0.1', mods = null } = {}) {
  root = path.resolve(root);
  const allowed = new Set([...LOCAL, host.toLowerCase()]);

  async function api(req, res, rest) {
    if (rest === '' && req.method === 'GET') {
      const { numbers, faults } = await readTuning(path.join(root, '.data', TUNING));   // afresh each time: a page that is loaded again has what was changed
      return json(res, 200, { writable: true, tuning: { numbers, faults }, ...(await rebuildIndex(root)) });
    }
    const id = rest.slice(1);
    if (req.method !== 'PUT' || !/^\/[a-z0-9][a-z0-9-]{0,39}$/.test(rest)) return json(res, 404, { error: 'The dev server has nothing at this address. Labs are saved with PUT /api/labs/<id>.' });
    // Only this server's own pages may write: another site open in the browser must not be able to.
    if (!sameOrigin(req)) return json(res, 403, { error: 'Labs can only be saved from the simulator page this server serves. Open the simulator at this server\'s address and save again.' });
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'The lab must be sent as JSON. Reload the simulator page and save again.' });
    let raw;
    try { raw = JSON.parse(await body(req)); } catch (e) { return json(res, 400, { error: /too large/.test(e.message) ? e.message : 'The lab did not arrive whole. Save it again.' }); }
    if (!raw || raw.id !== id) return json(res, 400, { error: 'The lab was sent to the wrong address. Reload the simulator page and save again.' });
    try {
      const def = await writeLab(root, raw), { labs } = await rebuildIndex(root);
      console.log(`saved labs/${def.id}.js  (${def.name}, ${def.size} m pad)`);
      return json(res, 200, { ok: true, file: `labs/${def.id}.js`, labs });
    } catch (e) {
      if (e.code) { console.error(e); return json(res, 500, { error: `The server could not write into the labs folder (${e.code}). Check that the folder exists and that you may write to it, then save again.` }); }
      return json(res, 400, { error: e.message });
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (!allowed.has(hostOf(req.headers.host))) return send(res, 403, 'This dev server answers only at localhost or 127.0.0.1. Open it at that address.');
      let pathname;
      try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(res, 400, 'That address is not valid.'); }
      if (pathname === '/api/mods' && req.method === 'GET') return json(res, 200, { mods: (await rebuildMods(root)).mods.filter((m) => !mods || mods.includes(m.id)) });
      if (pathname === '/api/labs' || pathname.startsWith('/api/labs/')) return await api(req, res, pathname.slice(9));
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'This server only serves files, and saves labs at /api/labs/<id>.');
      const parts = pathname.split('/').filter(Boolean);
      if (parts.some((p) => p.startsWith('.') || p === 'node_modules')) return send(res, 404, 'There is no such file in the project.');
      let file = path.join(root, ...parts);
      if (file !== root && !file.startsWith(root + path.sep)) return send(res, 404, 'There is no such file in the project.');
      let stat = await fs.promises.stat(file).catch(() => null);
      if (stat && stat.isDirectory()) { file = path.join(file, 'index.html'); stat = await fs.promises.stat(file).catch(() => null); }
      if (!stat || !stat.isFile()) return send(res, 404, `There is no file at ${pathname} in the project.`);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': stat.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) send(res, 500, 'The dev server hit an error while answering. See its terminal for the details, then reload the page.'); else res.destroy();
    }
  });

  // Driving together. Only this server's own pages may connect, as with saving labs.
  const drive = new Drive({ mods: new ModRooms({ root, allowed: mods }) });
  server.drive = drive;
  // An error nobody caught that comes from a mod's server part switches that mod off; any other ends the server, once it has been said (guard in modRooms.mjs).
  const unguard = guard(drive.mods);
  server.on('upgrade', (req, socket) => {
    socket.on('error', () => socket.destroy());
    if (!allowed.has(hostOf(req.headers.host)) || !sameOrigin(req)) return refuse(socket, 403, 'Only the simulator page this server serves may connect here.');
    if (new URL(req.url, 'http://x').pathname !== '/api/drive') return refuse(socket, 404, 'The dev server has nothing at this address. Pages driving together connect at /api/drive.');
    const conn = upgrade(req, socket);
    if (conn) drive.attach(conn);
  });
  const sweep = setInterval(() => drive.sweep(), 20000);
  sweep.unref();
  // Closing the server hangs up on everyone driving together first: an open connection would keep it from closing.
  const close = server.close.bind(server);
  server.close = (done) => { clearInterval(sweep); for (const p of [...drive.all]) p.conn.close(1001, 'server closing'); drive.mods.close(); unguard(); return close(done); };
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback; };
  const port = Number(arg('port', process.env.PORT || 8377)), host = arg('host', process.env.HOST || '127.0.0.1'), root = arg('root', ROOT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) { console.error(`"${arg('port', '')}" is not a port number. Use one between 1024 and 65535, for example: --port 8400`); process.exit(1); }
  const { labs, skipped } = await rebuildIndex(root);
  for (const s of skipped) console.log(`Lab left out of the list, ${s.file}: ${s.why}`);
  for (const s of (await rebuildVehicles(root)).skipped) console.log(`Vehicle left out of the list, ${s.file}: ${s.why}`);
  const picked = arg('mods', process.env.MODS || ''), found = await rebuildMods(root), mods = picked ? (picked === 'none' ? [] : parseMods(picked)) : null;
  for (const s of found.skipped) console.log(`Mod left out of the list, ${s.file}: ${s.why}`);
  for (const id of mods || []) if (!found.mods.some((m) => m.id === id)) console.log(`There is no mod called "${id}" in mods/. The mods are: ${found.mods.map((m) => m.id).join(', ') || 'none'}.`);
  const open = found.mods.filter((m) => !mods || mods.includes(m.id));
  const server = createServer({ root, host, mods });
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') console.error(`Port ${port} is already in use. If that is this server, just open http://${host}:${port}/\nOtherwise start it on a free port, for example: make dev PORT=8400`);
    else if (e.code === 'EACCES') console.error(`This account may not listen on port ${port}. Use a port above 1024, for example: make dev PORT=8400`);
    else console.error(`The dev server could not start (${e.code || e.message}). Check the --host and --port values and try again.`);
    process.exit(1);
  });
  server.listen(port, host, () => console.log(`Low Range is at http://${host}:${port}/  with ${labs.length} lab track${labs.length === 1 ? '' : 's'}  (Ctrl-C stops the server)${open.length ? `\nGame mods to switch on from the start card: ${open.map((m) => m.name).join(', ')}` : found.mods.length ? '\nGame mods are switched off.' : ''}`));
}
