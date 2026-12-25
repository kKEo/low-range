// The page's line to the game server while it is in an online game (see online.js for what is said over it).
// When the line drops it is taken up again, and the driver gets the truck back where it stands.

import { readSnapshot, unroll } from './online.js';

const TRIES = [0.5, 1, 2, 4, 8, 8, 8, 8];   // seconds between tries to take the line up again

export class GameLine {
  /**
   * url: ws(s)://<host>/api/play. hello: { game, name, car, kit, key }. on: what to do with what comes in:
   * snapshot(s), down(again: true when it is tried again), and one for each message of the server that is named there (a dash in a name becomes a capital)
   */
  constructor(url, hello, on) {
    this.url = url; this.hello = hello; this.on = on;
    this.ws = null; this.joined = false; this.over = false; this.tries = 0; this.timer = 0; this.last = new Map();
    this.delay = 0.1;       // seconds for a message there and back
    this._open();
  }

  _open() {
    const ws = this.ws = new WebSocket(this.url); ws.binaryType = 'arraybuffer';
    ws.addEventListener('open', () => { this.say({ t: 'ping', at: performance.now() }); this.say({ t: 'hello', ...this.hello }); });
    ws.addEventListener('message', (e) => {
      if (this.ws !== ws) return;
      if (typeof e.data !== 'string') {
        const s = readSnapshot(e.data);
        if (!s) return;
        for (const o of s.others) { unroll(o, this.last.get(o.id)); this.last.set(o.id, o); }
        this.on.snapshot(s);
        return;
      }
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'pong') { const d = (performance.now() - m.at) / 1000; if (d >= 0 && d < 5) this.delay = d; return; }
      if (m.t === 'welcome') { this.joined = true; this.tries = 0; this.last.clear(); }
      else if (m.t === 'left') this.last.delete(m.id);
      else if (m.t === 'refused' || m.t === 'bye') { this.joined = false; this.over = m.why !== 'busy' && m.why !== 'closing'; }
      this.on[m.t.replace(/-(.)/g, (_, c) => c.toUpperCase())]?.(m);
    });
    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      this.ws = null; this.joined = false;
      const wait = this.over ? undefined : TRIES[this.tries++];
      this.on.down(wait !== undefined);
      if (wait !== undefined) this.timer = setTimeout(() => this._open(), wait * 1000);
    });
  }

  say(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  /** A message of a game mod to its part on the server. Returns false when there is no line to it. */
  mod(id, m) { if (!this.joined) return false; this.say({ t: 'mod', mod: id, m }); return true; }
  /** Leave the game for good: the truck goes at once. */
  leave() { this.over = true; clearTimeout(this.timer); this.say({ t: 'leave' }); this.ws?.close(); }
}
