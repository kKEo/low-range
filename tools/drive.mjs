// Driving together: the dev server's part. It keeps who is on which ground and passes each driver's pose on
// to the others there. It simulates nothing: every driver's own page drives that driver's truck, and the
// others draw it from the poses (see src/together.js for the messages).
import { checkJoin, checkPose, checkDamage } from '../src/together.js';

export class Drive {
  /** mods: the server's side of the game mods (ModRooms in modRooms.mjs), or null to do without. */
  constructor({ roomSize = 16, drivers = 64, posesPerSecond = 40, joinsPerSecond = 10, mods = null, say = console.error } = {}) {
    this.mods = mods; this.say = say;
    this.rooms = new Map();   // room name -> { ground, members: Map(id -> member) }
    this.limit = { roomSize, drivers, posesPerSecond, joinsPerSecond };
    this.all = new Set();     // every client, on a ground or not yet
    this.count = 0; this.nextId = 1;
  }

  /** Take a client on. conn: something with send(text), close() and 'message' and 'close' events (ws.mjs). */
  attach(conn) {
    if (this.count >= this.limit.drivers) { conn.send(JSON.stringify({ t: 'refused', why: 'busy' })); conn.close(1013, 'too many drivers'); return; }
    this.count++;
    const me = { conn, id: this.nextId++, room: null, name: '', car: '', kit: '', key: '', pose: null, damage: [], hurt: 0, sent: 0, said: 0, joins: 0, second: 0 };
    this.all.add(me);
    conn.on('message', (text) => {
      if (me.gone) return;   // what was still under way when the line was cut
      let m; try { m = JSON.parse(text); } catch { return; }
      if (!m || typeof m !== 'object') return;
      // Whatever a client sends, it can cost no more than its own line: the others drive on.
      try { this._take(me, m); } catch (e) { this.say(`A message from driver ${me.id} could not be handled, so that driver was disconnected; the others are not affected. Their page connects again by itself.\n  ${e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n  ') : e}`); conn.close(1008, 'message not understood'); }
    });
    conn.on('close', () => { me.gone = true; this._leave(me); this.all.delete(me); this.count--; });
  }

  _take(me, m) {
    if (m.t === 'join') this._join(me, m);
    else if (m.t === 'pose') this._pose(me, m);
    else if (m.t === 'damage') this._damage(me, m);
    else if (m.t === 'mod') this._mod(me, m);
    else if (m.t === 'leave') this._leave(me);
  }

  _join(me, m) {
    // A page joins when it loads, and again when its driver changes the name or the ground. More than that is no page.
    this._second(me);
    if (++me.joins > this.limit.joinsPerSecond) return;
    const j = checkJoin(m);
    if (!j) { me.conn.send(JSON.stringify({ t: 'refused', why: 'malformed' })); return; }
    this._leave(me);
    let room = this.rooms.get(j.room);
    if (room && room.ground !== j.ground) { me.conn.send(JSON.stringify({ t: 'refused', why: 'ground', drivers: room.members.size })); return; }
    if (room && room.members.size >= this.limit.roomSize) { me.conn.send(JSON.stringify({ t: 'refused', why: 'full', drivers: room.members.size })); return; }
    if (!room) this.rooms.set(j.room, room = { ground: j.ground, members: new Map() });
    me.room = j.room; me.name = j.name; me.car = j.car; me.kit = j.kit; me.key = j.key || `driver${me.id}`; me.pose = null; me.damage = [];
    me.conn.send(JSON.stringify({ t: 'welcome', id: me.id, peers: [...room.members.values()].map((p) => ({ id: p.id, name: p.name, car: p.car, kit: p.kit, ...(p.damage.length ? { d: p.damage } : {}) })) }));
    this._tell(room, me, { t: 'peer', id: me.id, name: me.name, car: me.car, kit: me.kit });
    room.members.set(me.id, me);
    if (this.mods) this.mods.join(me, j.room, j.ground, j.mods);
    else for (const id of j.mods) me.conn.send(JSON.stringify({ t: 'mod-off', mod: id, why: 'off' }));
  }

  _pose(me, m) {
    const room = this.rooms.get(me.room);
    if (!room) return;
    // No more than the limit in any one second: a page sends twenty.
    this._second(me);
    if (++me.sent > this.limit.posesPerSecond) return;
    const p = checkPose(m.p);
    if (p) { me.pose = p; this._tell(room, me, { t: 'pose', id: me.id, p }); }
  }

  // How worn a truck is, in the word of its own page, as with the poses. It is kept for whoever comes later.
  _damage(me, m) {
    const room = this.rooms.get(me.room), d = checkDamage(m.d);
    this._second(me);
    if (!room || !d || ++me.hurt > this.limit.posesPerSecond) return;
    me.damage = d; this._tell(room, me, { t: 'damage', id: me.id, d });
  }

  // A mod's message goes to that mod's part on the server, and to nobody else. The same limit holds.
  _mod(me, m) {
    this._second(me);
    if (this.mods && me.room && ++me.said <= this.limit.posesPerSecond) this.mods.message(me, m.mod, m.m);
  }

  _second(me) { const second = Math.floor(Date.now() / 1000); if (second !== me.second) { me.second = second; me.sent = me.said = me.joins = me.hurt = 0; } }

  _leave(me) {
    const room = this.rooms.get(me.room);
    me.room = null;
    if (this.mods) this.mods.leave(me);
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
