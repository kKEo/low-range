// What the game server is told by its environment. Every setting has a value to develop with; deploy/low-range.env.example
// lists the ones that matter in public.
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stop = (text) => { throw Object.assign(new Error(text), { friendly: true }); };

export function readConfig(env = process.env) {
  const number = (name, otherwise, lo, hi) => {
    const text = env[name];
    if (text === undefined || text === '') return otherwise;
    const n = Number(text);
    if (!Number.isInteger(n) || n < lo || n > hi) stop(`${name} is "${text}". Set it to a whole number from ${lo} to ${hi}, or leave it out.`);
    return n;
  };
  const port = number('PORT', 8400, 1, 65535), host = env.HOST || '127.0.0.1';
  let site;
  try { site = new URL(env.PUBLIC_URL || `http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`); } catch { stop(`PUBLIC_URL is "${env.PUBLIC_URL}". Set it to the full address players open, for example https://play.example.com`); }
  if (!/^https?:$/.test(site.protocol) || site.pathname !== '/') stop('PUBLIC_URL must be an address without a path, for example https://play.example.com');
  const provider = (name) => { const id = env[`${name}_CLIENT_ID`], secret = env[`${name}_CLIENT_SECRET`]; if (!id !== !secret) stop(`${name}_CLIENT_ID and ${name}_CLIENT_SECRET must be set together.`); return id ? { id, secret } : null; };
  return {
    port, host, site: site.origin, secure: site.protocol === 'https:',
    data: path.resolve(env.DATA_DIR || path.join(ROOT, '.data')),
    slot: /^[a-z]$/.test(env.SLOT || '') ? env.SLOT : '',              // the folder this server answers at behind the proxy, see deploy/
    proxied: env.BEHIND_PROXY === '1',                                 // take the client's address from the proxy on this machine
    workers: number('WORKERS', Math.max(1, Math.min(8, os.availableParallelism() - 1)), 1, 64),
    driversPerWorker: number('DRIVERS_PER_WORKER', 32, 1, 200),
    games: number('MAX_GAMES', 60, 1, 1000),
    drainMinutes: number('DRAIN_MINUTES', 90, 0, 1440),
    invites: (env.INVITE_CODES || '').split(',').map((s) => s.trim()).filter(Boolean),
    operator: env.OPERATOR || '', contact: env.CONTACT || '',
    signIn: { google: provider('GOOGLE'), discord: provider('DISCORD') },
    endpoints: {},                                                     // the tests put a sign-in service of their own here
  };
}
