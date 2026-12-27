// What the game server is told by its environment. Every setting has a value to develop with; deploy/low-range.env.example
// lists the ones that matter in public.
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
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
  // BEHIND_PROXY=1: the proxy is on this machine. Or the proxy's own addresses, separated by commas, when it runs in
  // another container (deploy/compose.yaml). Only a proxy named here is believed when it says where a request comes from.
  const proxy = (env.BEHIND_PROXY || '').split(',').map((s) => s.trim()).filter(Boolean);
  const proxies = new Set(proxy.flatMap((a) => (a === '1' ? ['127.0.0.1', '::1', '::ffff:127.0.0.1'] : net.isIPv4(a) ? [a, `::ffff:${a}`] : net.isIPv6(a) ? [a] : stop(`BEHIND_PROXY is "${env.BEHIND_PROXY}". Set it to 1 for a proxy on this machine, or to the proxy's addresses separated by commas, or leave it out.`))));
  const provider = (name) => { const id = env[`${name}_CLIENT_ID`], secret = env[`${name}_CLIENT_SECRET`]; if (!id !== !secret) stop(`${name}_CLIENT_ID and ${name}_CLIENT_SECRET must be set together.`); return id ? { id, secret } : null; };
  // Opens the dashboard at /admin/. Without it there is none.
  const adminToken = env.ADMIN_TOKEN || '';
  if (adminToken && (adminToken.length < 24 || /\s/.test(adminToken))) stop('ADMIN_TOKEN is too short or has spaces in it. It has to be 24 characters or more, without spaces. Make one with: openssl rand -hex 24');
  // MODS: the game mods a game may have. Left out or empty: all there are. none: none of them. Or their names, with commas between.
  // A name stays as it was written, also one that could be no mod's: the start stops for a name that is no mod, and has to name it (server.mjs).
  const names = [...new Set((env.MODS || '').split(',').map((s) => s.trim()).filter(Boolean))], mods = !names.length ? null : names.join() === 'none' ? [] : names;
  return {
    port, host, site: site.origin, secure: site.protocol === 'https:',
    data: path.resolve(env.DATA_DIR || path.join(ROOT, '.data')),
    slot: /^[a-z]$/.test(env.SLOT || '') ? env.SLOT : '',              // the folder this server answers at behind the proxy, see deploy/
    proxies,                                                           // addresses whose X-Forwarded-For is believed
    workers: number('WORKERS', Math.max(1, Math.min(8, os.availableParallelism() - 1)), 1, 64),
    driversPerWorker: number('DRIVERS_PER_WORKER', 32, 1, 200),
    games: number('MAX_GAMES', 60, 1, 1000),
    drainMinutes: number('DRAIN_MINUTES', 90, 0, 1440),
    invites: (env.INVITE_CODES || '').split(',').map((s) => s.trim()).filter(Boolean),
    mods,                                                              // the game mods that are offered: null for all of them, or their ids
    activityDays: number('ACTIVITY_DAYS', 90, 0, 400),                 // how long the record of games and drives is kept; 0: there is none, and an old one is deleted
    adminToken, version: env.VERSION || '',                            // version: which one this is, for the record
    operator: env.OPERATOR || '', contact: env.CONTACT || '',
    signIn: { google: provider('GOOGLE'), discord: provider('DISCORD') },
    endpoints: {},                                                     // the tests put a sign-in service of their own here
  };
}
