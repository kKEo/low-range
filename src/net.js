// The page's line to the dev server for driving together (see together.js for what is said over it).
// It keeps the line up: when the server goes away it tries again every few seconds and joins afresh.

import { POSES_PER_SECOND, packPose } from './together.js';

export class Together {
  /**
   * url: the server's address, ws://<host>/api/drive. on: what to do with what comes in, each optional:
   * welcome(id, peers), peer(peer), left(id), pose(id, p), refused(why, drivers), down()
   */
  constructor(url, on = {}) {
    this.url = url; this.on = on;
    this.ws = null; this.want = null; this.joined = false; this.sentAt = -1; this.closed = false; this.retry = 0;
    this._open();
  }

  _open() {
    if (this.closed) return;
    let ws;
    try { ws = new WebSocket(this.url); } catch { return; }
    this.ws = ws;
    ws.addEventListener('open', () => { if (this.want) ws.send(JSON.stringify({ t: 'join', ...this.want })); });
    ws.addEventListener('message', (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      const on = this.on;
      if (m.t === 'welcome') { this.joined = true; on.welcome?.(m.id, m.peers || []); }
      else if (m.t === 'peer') on.peer?.(m);
      else if (m.t === 'left') on.left?.(m.id);
      else if (m.t === 'pose') on.pose?.(m.id, m.p);
      else if (m.t === 'refused') { this.joined = false; on.refused?.(m.why, m.drivers || 0); }
    });
    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      const was = this.joined; this.ws = null; this.joined = false;
      if (was) this.on.down?.();
      if (!this.closed) this.retry = setTimeout(() => this._open(), 4000);
    });
    ws.addEventListener('error', () => { /* 'close' follows, and tries again */ });
  }

  /** Say which track this page is on, with which ground, as whom, in what and with which upgrades. Say it again when any of it changes. */
  join(room, ground, name, car, kit = '') {
    this.want = { room, ground, name, car, kit }; this.joined = false;
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ t: 'join', ...this.want }));
  }

  /** Tell the others where this page's truck is: call every frame, it sends twenty times a second. now: seconds. */
  send(vehicle, now) {
    if (!this.joined || now - this.sentAt < 1 / POSES_PER_SECOND - 0.004) return;
    this.sentAt = now;
    this.ws.send(JSON.stringify({ t: 'pose', p: packPose(vehicle, now) }));
  }

  close() { this.closed = true; clearTimeout(this.retry); if (this.ws) this.ws.close(); }
}
