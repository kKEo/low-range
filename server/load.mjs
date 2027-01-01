// Fills a game server with robots that drive, to see how many drivers it carries. Each robot costs next to nothing here,
// since it simulates no truck: it sends inputs and looks at how the snapshots come. Point it only at a server of your own.
// Run: node server/load.mjs --url http://localhost:8400 [--drivers 32] [--per-game 8] [--seconds 30] [--track steps] [--mods challenges] [--damage off] [--invite <code>]
// --mods: the game mods of every game, whose rules the server then has on each truck: what they cost shows in how the workers keep up.
// The server's record leaves robots out only when they come from its own computer, or with its ADMIN_TOKEN: set that here too.
import { pathToFileURL } from 'node:url';
import { readSnapshot, TICK, TICKS_PER_SNAPSHOT } from '../src/online.js';

/** A driver without a page: keeps a few ticks of input waiting at the server, and drives in circles unless steer(tick) says otherwise. */
export class Robot {
  constructor(url, { game, name = 'Robot', car = 'stock', kit = '', key = `robot${Math.random().toString(36).slice(2, 14)}`, headers = {}, drive = (n) => [0.4, 0, Math.sin(n / 200) * 0.6, 0] }) {
    this.drive = drive; this.next = 1; this.said = []; this.snapshots = 0; this.gaps = []; this.last = 0; this.state = null; this.others = []; this.bytes = 0; this.commands = [];
    const at = new URL(url);
    this.ws = new WebSocket(`${at.protocol === 'https:' ? 'wss' : 'ws'}://${at.host}${at.pathname}api/play`, { headers: { Origin: at.origin, ...headers } });
    this.ws.binaryType = 'arraybuffer';
    this.closed = new Promise((r) => { this.ws.addEventListener('close', r); });
    this.ws.addEventListener('error', () => { /* 'close' follows */ });
    this.ws.addEventListener('open', () => this.say({ t: 'hello', game, name, car, kit, key }));
    this.ws.addEventListener('message', (e) => (typeof e.data === 'string' ? this._heard(JSON.parse(e.data)) : this._snapshot(e.data)));
  }

  say(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  _heard(m) { this.said.push(m); if (m.t === 'welcome') { this.id = m.id; this.next = m.tick; } }
  /** Resolves to the first message for which test is true, whether it came already or not. */
  async hear(test, ms = 10000) { const until = Date.now() + ms; for (;;) { const m = this.said.find(test); if (m) return m; if (Date.now() > until) throw new Error(`The server did not say it. It said: ${JSON.stringify(this.said).slice(0, 400)}`); await new Promise((r) => { setTimeout(r, 10); }); } }

  _snapshot(data) {
    const s = readSnapshot(data), now = performance.now();
    this.bytes += data.byteLength;
    if (this.last) this.gaps.push(now - this.last);
    this.last = now; this.snapshots++; this.state = s.state; this.others = s.others; this.ack = s.ack;
    const list = [], upto = s.ack + 6 + Math.max(2, TICKS_PER_SNAPSHOT);
    if (this.next <= s.ack) this.next = s.ack + 1;
    while (this.next <= upto) { const n = this.next++, input = [n, ...this.drive(n, s)]; if (this.commands.length) input.push(this.commands.splice(0)); list.push(input); }
    if (list.length) this.say({ t: 'in', l: list });
  }

  close() { this.ws.close(); }
}

export async function newGame(url, options, headers = {}) {
  const at = new URL(url), r = await fetch(new URL('api/games', at), { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: at.origin, ...headers }, body: JSON.stringify(options) }), j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error), { code: r.status });
  return j;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (name, otherwise) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : otherwise; };
  const url = arg('url', 'http://localhost:8400/').replace(/\/?$/, '/'), drivers = Number(arg('drivers', 32)), per = Number(arg('per-game', 8)), seconds = Number(arg('seconds', 30)), track = arg('track', 'steps'), mods = arg('mods', '').split(',').filter(Boolean), damage = arg('damage', 'on') !== 'off';
  const headers = process.env.ADMIN_TOKEN ? { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` } : {}, robots = [], sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
  try {
    for (let left = drivers; left > 0; left -= per) {
      const g = await newGame(url, { kind: track === 'world' ? 'world' : 'lab', id: track === 'world' ? '' : track, drivers: per, mods, damage, invite: arg('invite', '') }, { ...headers, 'X-Low-Range-Tab': `robot${process.pid}load` });
      for (let i = 0; i < Math.min(per, left); i++) robots.push(new Robot(url, { game: g.code, name: `Robot ${robots.length + 1}`, headers }));
    }
    await Promise.all(robots.map((r) => r.hear((m) => m.t === 'welcome' || m.t === 'refused')));
    await sleep(3000);
    for (const r of robots) { r.gaps = []; r.bytes = 0; r.from = r.ack; }
    await sleep(seconds * 1000);
  } catch (e) { console.error(`Stopped with ${robots.length} robots: ${e.message}`); process.exitCode = 1; }
  const gaps = robots.flatMap((r) => r.gaps).sort((a, b) => a - b), at = (p) => (gaps[Math.floor(gaps.length * p)] || 0).toFixed(0);
  const speed = robots.reduce((s, r) => s + (r.ack - r.from) * TICK / seconds, 0) / (robots.length || 1);
  console.log(`The trucks take ${damage ? '' : 'no '}damage.`);
  if (mods.length) console.log(`With the game mods ${mods.join(', ')} in every game.`);
  console.log(`${robots.filter((r) => r.id).length} of ${drivers} drivers on, ${robots.filter((r) => r.ws.readyState === 1).length} still there after ${seconds} s.`);
  console.log(`A snapshot every ${at(0.5)} ms (it should be ${Math.round(TICK * TICKS_PER_SNAPSHOT * 1000)}), 99 of 100 within ${at(0.99)} ms, the longest wait ${at(0.99999)} ms.`);
  console.log(`The games ran at ${(speed * 100).toFixed(1)} % of real time. ${(robots.reduce((s, r) => s + r.bytes, 0) / (robots.length || 1) / seconds / 1000).toFixed(0)} kB a second to each driver.`);
  const health = await fetch(new URL('healthz', url)).then((r) => r.json()).catch(() => null);
  if (health && health.workers) console.log(`Workers: ${health.workers.map((w) => `${w.drivers} drivers, ${Math.round(w.busy * 100)} % busy, ${w.late.toFixed(0)} ms late`).join('; ')}. Memory ${health.memory} MB.`);
  for (const r of robots) r.close();
  await sleep(200);
}
