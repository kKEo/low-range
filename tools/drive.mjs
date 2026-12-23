// Driving together: the dev server's part. It keeps who is on which ground and passes each driver's pose on
// to the others there. It simulates nothing: every driver's own page drives that driver's truck, and the
// others draw it from the poses (see src/together.js for the messages).
import { checkJoin, checkPose } from '../src/together.js';

export class Drive {
  constructor({ roomSize = 16, drivers = 64, posesPerSecond = 40 } = {}) {
    this.rooms = new Map();   // room name -> { ground, members: Map(id -> member) }
    this.limit = { roomSize, drivers, posesPerSecond };
    this.all = new Set();     // every client, on a ground or not yet
    this.count = 0; this.nextId = 1;
  }

  /** Take a client on. conn: something with send(text), close() and 'message' and 'close' events (ws.mjs). */
  attach(conn) {
    if (this.count >= this.limit.drivers) { conn.send(JSON.stringify({ t: 'refused', why: 'busy' })); conn.close(1013, 'too many drivers'); return; }
    this.count++;
    const me = { conn, id: this.nextId++, room: null, name: '', car: '', kit: '', sent: 0, second: 0 };
    this.all.add(me);
    conn.on('message', (text) => {
      let m; try { m = JSON.parse(text); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'join') this._join(me, m);
      else if (m.t === 'pose') this._pose(me, m);
      else if (m.t === 'leave') this._leave(me);
    });
    conn.on('close', () => { this._leave(me); this.all.delete(me); this.count--; });
  }

  _join(me, m) {
    const j = checkJoin(m);
    if (!j) { me.conn.send(JSON.stringify({ t: 'refused', why: 'malformed' })); return; }
    this._leave(me);
    let room = this.rooms.get(j.room);
    if (room && room.ground !== j.ground) { me.conn.send(JSON.stringify({ t: 'refused', why: 'ground', drivers: room.members.size })); return; }
    if (room && room.members.size >= this.limit.roomSize) { me.conn.send(JSON.stringify({ t: 'refused', why: 'full', drivers: room.members.size })); return; }
    if (!room) this.rooms.set(j.room, room = { ground: j.ground, members: new Map() });
    me.room = j.room; me.name = j.name; me.car = j.car; me.kit = j.kit;
    me.conn.send(JSON.stringify({ t: 'welcome', id: me.id, peers: [...room.members.values()].map((p) => ({ id: p.id, name: p.name, car: p.car, kit: p.kit })) }));
    this._tell(room, me, { t: 'peer', id: me.id, name: me.name, car: me.car, kit: me.kit });
    room.members.set(me.id, me);
  }

  _pose(me, m) {
    const room = this.rooms.get(me.room);
    if (!room) return;
    // No more than the limit in any one second: a page sends twenty.
    const second = Math.floor(Date.now() / 1000);
    if (second !== me.second) { me.second = second; me.sent = 0; }
    if (++me.sent > this.limit.posesPerSecond) return;
    const p = checkPose(m.p);
    if (p) this._tell(room, me, { t: 'pose', id: me.id, p });
  }

  _leave(me) {
    const room = this.rooms.get(me.room);
    me.room = null;
    if (!room || !room.members.delete(me.id)) return;
    if (!room.members.size) { for (const [name, r] of this.rooms) if (r === room) this.rooms.delete(name); return; }
    this._tell(room, me, { t: 'left', id: me.id });
  }

  _tell(room, from, message) {
    const text = JSON.stringify(message);
    for (const p of room.members.values()) if (p !== from) p.conn.send(text);
  }

  /** Hang up on clients that did not answer the last ping, and ping the rest. Call every 20 s or so. */
  sweep() {
    for (const p of [...this.all]) { if (!p.conn.alive) p.conn.close(1001, 'no answer'); else p.conn.ping(); }
  }
}
