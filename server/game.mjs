// One online game: its trucks, on one piece of ground, all simulated here. What the pages send are inputs; what they
// get back is where the trucks are (see src/online.js). It knows nothing of connections: say(id, message) and
// sendBytes(id, bytes) take what is for driver `id` (or for everyone, with id 0).
import { World } from '../src/world.js';
import { TruckContacts } from '../src/physics/contact.js';
import { Tally } from '../src/tally.js';
import { Harm } from '../src/together.js';
import { ENV } from '../src/physics/config.js';
import { BUILT_IN } from '../src/tuning.js';
import { TICK, TICK_STEPS, TICKS_PER_SNAPSHOT, NEUTRAL, checkInput, packTruck, packSnapshot } from '../src/online.js';

const HOLD = 12;              // ticks for which the last input goes on when none comes
const MOST_WAITING = 90;      // ticks of input kept for a truck
const LATE = 0.25;            // seconds the game may lag behind the clock before it lets time go
export const LINGER = 30;     // seconds a truck stays when its page is gone
export const IDLE = 15 * 60;  // seconds without touching anything after which a driver is sent home
export const NOTE = 2000;     // characters that something the rules of a mod note may have, as JSON, and
export const NOTES = 32;      // how many things they may note of one truck in a tick. Over either, the rules are taken off the game

export class Game {
  /**
   * happened(e), for whoever keeps count: { type: 'run', id, ..., lane, car, kit }, { type: 'left', id, why }, and, unless record is
   * false, what a driver did since the last time (see tally.js): { type: 'tally', id, totals, route, events }.
   * { type: 'trouble', why, stack }: something went wrong that does not end the game.
   * damage: do hard hits wear the trucks and break their parts? tuning: by which numbers (src/tuning.js), for as long as the game lasts.
   * rules: [[id, make], ...], the rules of the game's mods (rules.js of each), which are put on every driver's world: there they see what the server sees.
   * What they note of a truck is told as { type: 'note', id, mod, data }, and rules that fail and are taken off the game as { type: 'rules failed', mod, why, stack }.
   */
  constructor({ code, terrain, contact = true, damage = false, tuning = BUILT_IN, drivers = 8, record = true, rules = [], say, sendBytes, happened = () => {} }) {
    Object.assign(this, { code, terrain, damage, env: { ...ENV, tuning }, limit: drivers, record, rules: [...rules], say, sendBytes, happened });
    this.contacts = new TruckContacts(); this.contacts.on = contact;
    this.drivers = new Map();      // id -> what is kept of a driver
    this.tick = 0; this.clock = null; this.lost = 0;
    this.results = new Map();      // `${key} ${zone}` -> the driver's best run there
  }

  get size() { return this.drivers.size; }
  /** Drivers with a page behind them. */
  get here() { let n = 0; for (const d of this.drivers.values()) if (!d.gone) n++; return n; }
  /** A driver as the others are told of them, with how worn the truck is. */
  _peer({ id, name, car, kit, harm }) { return { id, name, car, kit, ...(harm.told.length ? { d: harm.told } : {}) }; }
  peers(except) { return [...this.drivers.values()].filter((d) => d.id !== except).map((d) => this._peer(d)); }

  /**
   * A driver comes, or comes back: with the key of one who is here, the page takes that truck over.
   * Returns the id the driver goes by, or null when there is no room. `id` is a fresh one, for a new driver.
   * other: somebody else is at that page now, who gets the truck all the same; for the record it is another drive.
   */
  join(id, { name, car, kit, key, cfg, other = false }) {
    for (const d of this.drivers.values()) {
      if (d.key !== key) continue;
      if (d.car !== car || d.kit !== kit) { this.leave(d.id, 'other vehicle'); break; }   // back in another truck
      if (other) { this._tell(d, true); this.happened({ type: 'left', id: d.id, why: 'other account' }); d.tally = this._tally(d.vehicle); }
      d.gone = 0; d.line = id; d.waiting.clear(); d.idle = 0;
      if (d.name !== name) { d.name = name; this._others(d.id, { t: 'peer', ...this._peer(d) }); }
      this._welcome(d);
      return d.id;
    }
    if (this.size >= this.limit) return null;
    const world = new World(this.terrain, this.env); world.damage = this.damage; const vehicle = world.add(cfg);
    for (const [mod, make] of this.rules) this._use(world, mod, make);
    const d = { id, line: id, name, car, kit, key, world, vehicle, tally: this._tally(vehicle), entry: this.contacts.add(vehicle.chassis, cfg, vehicle), waiting: new Map(), next: 1, axes: NEUTRAL, missed: 0, gone: 0, idle: 0, noted: 0, harm: new Harm(), state: new Float64Array(vehicle.stateSize) };
    this._others(id, { t: 'peer', id, name, car, kit });
    this.drivers.set(id, d);
    this._welcome(d);
    return id;
  }

  _others(id, m) { for (const d of this.drivers.values()) if (d.id !== id) this.say(d.id, m); }

  _welcome(d) {
    this.say(d.id, { t: 'welcome', id: d.id, tick: d.next, peers: this.peers(d.id), results: [...this.results.values()], contact: this.contacts.on });
    this._snapshot([d]);
  }

  /** The page is gone. Its truck waits a while for it to come back. line: the id its page came with; when another one has taken over since, nothing is lost. */
  lose(id, line) { const d = this.drivers.get(id); if (d && (line === undefined || d.line === line)) { d.gone = this.tick + 1; d.waiting.clear(); } }

  leave(id, why = 'left') {
    const d = this.drivers.get(id);
    if (!d) return;
    this.drivers.delete(id); this.contacts.remove(d.entry);
    this._tell(d, true);
    this.say(0, { t: 'left', id });
    this.happened({ type: 'left', id, why });
  }

  /** Tell what each driver did since the last time. last: the game is over. */
  tell(last = false) { for (const d of this.drivers.values()) this._tell(d, last); }
  _tell(d, last) { const t = this._look(d, 'take', last); if (t) this.happened({ type: 'tally', id: d.id, ...t }); }

  _tally(vehicle) { return this.record ? new Tally(vehicle, this.terrain.zones) : null; }
  /** The record only looks on. Should it stumble, the game goes on without it. */
  _look(d, what, a, b) {
    if (!d.tally) return null;
    try { return d.tally[what](a, b); } catch (e) { d.tally = null; this.happened({ type: 'trouble', why: 'What a driver does is not recorded any further. The game goes on.', stack: String(e?.stack ?? e) }); return null; }
  }

  // --- the rules of the game's mods. A driver's world has that driver's truck alone, so to the rules it is truck 0.

  _use(world, id, make) { try { world.use(id, make(world), (e) => this._broke(id, e)); } catch (e) { this._broke(id, e); } }

  /** The rules of a mod threw, or noted what cannot be passed on: they are taken off this game, once, and whoever keeps count is told. The trucks drive on. */
  _broke(id, e) {
    if (!this.rules.some(([mod]) => mod === id)) return;
    this.dropRules(id);
    this.happened({ type: 'rules failed', mod: id, why: String(e?.message ?? e), stack: String(e?.stack ?? e) });
  }

  /** Take the rules of a mod off every truck, and give them to nobody who comes later: as when they failed, or when the mod's part on the main thread has stopped. */
  dropRules(id) { this.rules = this.rules.filter(([mod]) => mod !== id); for (const d of this.drivers.values()) d.world.drop(id); }

  /** Something for the rules of one mod on one driver's world, from the mod's part on the main thread (room.rule in tools/modRooms.mjs). */
  rule(id, mod, m) { this.drivers.get(id)?.world.tell(mod, m); }

  /**
   * What the rules of a mod noted of a truck goes to whoever keeps count, as plain data. Something that is none, or too much of it, ends those rules for this
   * game: it could not cross to the main thread, or would hold that up for every game.
   */
  _note(d, e) {
    if (!this.rules.some(([mod]) => mod === e.mod)) return;   // of rules that came off the game in this very tick
    let text; try { text = JSON.stringify(e.data); } catch { /* it holds itself, or the like */ }
    const why = text === undefined ? 'They noted something that is no plain data.' : text.length > NOTE ? `They noted ${text.length} characters at once, and ${NOTE} are the most.` : ++d.noted > NOTES ? `They noted more than ${NOTES} things of one truck in one tick of the game.` : '';
    if (why) this._broke(e.mod, new Error(why)); else this.happened({ type: 'note', id: d.id, mod: e.mod, data: JSON.parse(text) });
  }

  /** Inputs from a page: a list as it came over the wire. */
  input(id, list) {
    const d = this.drivers.get(id);
    if (!d || !Array.isArray(list)) return;
    for (const raw of list.slice(0, MOST_WAITING)) {
      const m = checkInput(raw);
      if (!m) continue;
      if (m.n < d.next) { for (const c of m.commands) this._command(d, c); continue; }   // too late to steer by, but a switch is a switch
      if (m.n < d.next + MOST_WAITING) d.waiting.set(m.n, m);
    }
  }

  setContact(on) { if (this.contacts.on !== on) { this.contacts.on = on; this.say(0, { t: 'contact', on }); } }

  _command(d, c) { d.idle = 0; const result = d.world.send({ ...c }); this._look(d, 'command', c, result); }

  /** Bring the game up to `now`, seconds. Returns the ticks run. */
  advance(now) {
    if (!this.size) { this.clock = null; return 0; }
    if (this.clock === null) this.clock = now;
    if (now - this.clock > LATE) { this.lost += now - this.clock - LATE; this.clock = now - LATE; }
    let n = 0;
    while (this.clock + TICK <= now) { this.clock += TICK; this.step(); n++; }
    return n;
  }

  /** One tick: everyone's input, then the fixed steps. */
  step() {
    const all = [...this.drivers.values()];
    for (const d of all) {
      const m = d.waiting.get(d.next);
      if (m) {
        d.waiting.delete(d.next); d.missed = 0;
        d.idle = m.axes.every((x, i) => x === d.axes[i]) && !m.axes[0] && !m.axes[1] ? d.idle + 1 : 0;
        d.axes = m.axes;
        for (const c of m.commands) this._command(d, c);
      } else { d.idle++; if (++d.missed > HOLD) d.axes = NEUTRAL; }
      d.next++;
      const [fwd, back, steer, hand] = d.axes;
      d.world.send({ type: 'drive', fwd, back, steer, hand, dt: TICK });
    }
    for (let i = 0; i < TICK_STEPS; i++) { this.contacts.solve(); for (const d of all) d.world.tick(); }
    this.tick++;
    for (const d of all) {
      d.noted = 0;
      for (const e of d.world.events) this._event(d, e);
      d.world.events.length = 0;
      this._look(d, 'step', TICK, !d.gone);   // a truck that waits for its page is not being driven
      if (d.gone && (this.tick - d.gone) * TICK > LINGER) this.leave(d.id, 'line lost');
      else if (d.idle * TICK > IDLE) { this.say(d.id, { t: 'bye', why: 'idle' }); this.leave(d.id, 'idle'); }
    }
    if (this.tick % TICKS_PER_SNAPSHOT !== 0) return;
    if (this.damage) for (const d of this.drivers.values()) { const worn = d.harm.news(d.vehicle, this.tick * TICK); if (worn) this._others(d.id, { t: 'damage', id: d.id, d: worn }); }
    this._snapshot([...this.drivers.values()]);
  }

  _event(d, e) {
    if (e.type === 'edge') { this._look(d, 'event', e); this.say(0, { t: 'edge', id: d.id }); return; }
    if (e.type === 'mod') { this._note(d, e); return; }
    if (e.type !== 'run') return;
    const zone = this.terrain.zones.indexOf(e.run.zone), round = (x) => Math.round(x * 1000) / 1000, key = `${d.key} ${zone}`, had = this.results.get(key);
    const run = { id: d.id, name: d.name, zone, outcome: e.outcome, time: round(e.run.time), roll: round(e.run.roll), pitch: round(e.run.pitch), recoveries: e.run.recoveries };
    run.best = e.outcome === 'cleared' && (!had || run.time < had.time);
    if (run.best) this.results.set(key, { id: d.id, name: d.name, zone, time: run.time });
    this.say(0, { t: 'run', ...run });
    this.happened({ type: 'run', ...run, lane: e.run.zone.name, car: d.car, kit: d.kit });
  }

  _snapshot(to) {
    const all = [...this.drivers.values()], packed = new Map(all.map((d) => [d.id, packTruck(d.id, d.vehicle)]));
    for (const d of to) {
      if (d.gone) continue;
      const others = [];
      for (const [id, p] of packed) if (id !== d.id) others.push(p);
      d.vehicle.getState(d.state);
      this.sendBytes(d.id, packSnapshot(this.tick, d.next - 1, d.waiting.size - (d.missed ? d.missed : 0), d.state, others));
    }
  }
}
