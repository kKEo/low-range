// A match: several drivers, one lane a round, everyone at the same time. This is the referee. It knows no
// network and no clock but the one it is given, so the tests can play a match in no time; server.js puts it
// on the wire. The pages drive and report their attempts; the referee counts. Where the server drives the trucks, the mod's
// rules are on each truck there, and the referee counts the attempts that those rules ended (`seen` in report).
//
//   lobby    someone opened a match; others join; the host begins
//   count    everyone stands at the start of the round's lane
//   drive    as many attempts as fit in the time; the best one counts
//   pick     the points are shown, and whoever is last picks the next lane
//   podium   the end
import { EGGS, total, better } from './score.js';
import { levelOf } from '../../src/trail.js';

export const SECONDS = { count: 6, drive: 90, pick: 15, last: 8, podium: 45 };   // drive: a round, on a lane that needs no longer (ROUND); last: how long the points of the last round stand
// What a lane needs. SECONDS.drive is enough for one of `metres`, which is 12 km/h, or one with a result to beat of `best` seconds. A lane that takes longer by either of the
// two, or by its `pace` where that is less than 12 km/h, gets as much more time, but never more than `most` times as much: a quarter of an hour, so that nobody is held in a round for an hour.
export const ROUND = { metres: 300, best: 60, most: 10 };
/** The pace that a round leaves time for on a map grown from this recipe (lab.trail), by its level of obstacles, km/h: half of what the bench driver may do there, for a person steers round things, backs out and tries again. On a large pad ROUND.most ends the round before that. undefined where nothing lies. */
export const paceOn = (recipe) => { const most = levelOf(recipe)?.pace; return most && most / 2; };
/** How much more time than SECONDS.drive a round on a lane of this length, with this result to beat and at this pace gets: 1 or more. */
export const needs = ({ length = 0, best, pace = Infinity } = {}) => Math.min(ROUND.most, Math.max(1, length / ROUND.metres, length * 3.6 / pace / SECONDS.drive, (best || 0) / ROUND.best));
export const ROUNDS = [3, 5, 7];
export const POINTS = [5, 3, 2];   // for the three best of a round; 1 for everyone else who tried
export const MOST = 16;

const number = (x, lo, hi) => (typeof x === 'number' && x >= lo && x <= hi ? x : null);

export class Match {
  /**
   * lanes: [{ index, name, length, best, pace }], the timed lanes of the lab: how long each is, metres, the result to beat on it, seconds, where there is one, and the pace to leave time for (paceOn), where something lies on it. now(): seconds. changed(): something to show changed.
   * at(key, lane): is this driver's truck at the finish of that lane? Left out, everyone is believed.
   */
  constructor({ lanes, now, changed = () => {}, at = () => true, seconds = SECONDS, random = Math.random }) {
    this.lanes = lanes; this.now = now; this.changed = changed; this.at = at; this.random = random; this.seconds = { ...SECONDS, ...seconds };
    this._clear();
  }

  _clear() { this.phase = 'idle'; this.players = new Map(); this.host = null; this.round = 0; this.rounds = 5; this.lane = -1; this.picker = null; this.driven = []; this.until = Infinity; this.began = 0; this.numbers = 0; this.empty = null; }

  get on() { return this.phase === 'count' || this.phase === 'drive' || this.phase === 'pick'; }
  _to(phase) { this.phase = phase; this.until = this.now() + (this.seconds[phase] ?? Infinity) * (phase === 'drive' ? this._needs() : 1); if (phase === 'drive') this.began = this.now(); this.changed(); }
  _needs() { return needs(this.lanes.find((l) => l.index === this.lane)); }
  _humans() { return [...this.players.values()].filter((p) => p.here && !p.robot); }

  /** Open a match on a lane, as its host. Returns false when one is on already. */
  open(key, name, rounds, lane) {
    if (this.phase !== 'idle' && this.phase !== 'podium') return false;
    this._clear();
    this.rounds = ROUNDS.includes(rounds) ? rounds : 5; this.host = key;
    this.lane = this.lanes.some((l) => l.index === lane) ? lane : this.lanes[0].index;
    this.phase = 'lobby'; this.join(key, name);
    return true;
  }

  /** Join, or come back after a reload. A robot plays but does not host or pick. */
  join(key, name, robot = false) {
    if (this.phase === 'idle' || this.phase === 'podium') return false;
    let p = this.players.get(key);
    if (!p) { if (this.players.size >= MOST) return false; this.players.set(key, p = { key, n: ++this.numbers, robot: !!robot, points: 0, gained: 0, best: null, tries: 0, tried: 0, whole: 0, here: true }); }
    p.name = name; p.here = true;
    if (!robot && !this.players.has(this.host)) this.host = key;
    this.changed();
    return true;
  }

  /** Leave for good (quit), or for the moment: a page that was closed or reloaded. */
  leave(key, quit = false) {
    const p = this.players.get(key);
    if (!p) return;
    p.here = false; p.gone = this.now();
    if (quit) this.players.delete(key);
    if (!this.players.size || (quit && !this._humans().length)) { this._clear(); this.changed(); return; }
    if (this.host === key && quit) this._newHost();
    this.changed();
  }

  _newHost() { this.host = this._humans()[0]?.key ?? this.host; }

  /** The host starts the match. */
  begin(key) {
    if (this.phase !== 'lobby' || key !== this.host || [...this.players.values()].filter((p) => p.here).length < 2) return false;
    this._round(this.lane);
    return true;
  }

  _round(lane) { this.round++; this.lane = lane; this.driven.push(lane); this.picker = null; for (const p of this.players.values()) { p.best = null; p.tries = 0; p.gained = 0; } this._to('count'); }

  /**
   * An attempt, as a page reports it: { round, cleared, time, eggs, along }. seen: it is one that the rules ended on a truck the server drives, with its `lane`, and not a page's word:
   * such a one needs no look at where the truck is. Returns why it was not taken, or ''.
   */
  report(key, m, seen = false) {
    const p = this.players.get(key);
    if (!p || m.round !== this.round) return 'round';
    // the last ones may come in a moment after the bell
    if (this.phase !== 'drive' && !(this.phase === 'pick' && this.now() < this.bell + 1.5)) return 'phase';
    const since = (this.phase === 'drive' ? this.now() : this.bell + 1.5) - this.began, time = number(m.time, 0, since + 1), eggs = number(m.eggs, 0, EGGS), along = number(m.along, 0, 1);
    if (time === null || eggs === null || !Number.isInteger(eggs) || along === null) return 'numbers';
    const lane = this.lanes.find((l) => l.index === this.lane), cleared = m.cleared === true;
    if (seen ? m.lane !== this.lane : cleared && (time < lane.length / 70 || !this.at(key, lane))) return 'finish';   // no truck does 250 km/h from a standstill
    const a = { cleared, time, eggs, along: cleared ? 1 : Math.min(0.99, along), total: cleared ? total(time, eggs) : 0 };
    p.tries++; p.tried++;
    if (!p.best || better(a, p.best) < 0) p.best = a;
    if (this.phase === 'pick') this._score();
    this.changed();
    return '';
  }

  /** The drivers in the order of this round: the best first, those who did not try last. */
  _order() { return [...this.players.values()].sort((a, b) => (a.best && b.best ? better(a.best, b.best) : a.best ? -1 : b.best ? 1 : 0) || a.n - b.n); }

  _score() {
    const order = this._order();
    order.forEach((p, i) => {
      p.points -= p.gained; p.gained = 0;
      if (!p.best) return;
      let place = i; while (place > 0 && better(order[place - 1].best, p.best) === 0) place--;   // equal results share the better place
      p.gained = POINTS[place] ?? 1; p.points += p.gained;
    });
    if (this.phase === 'pick' && this.round < this.rounds) {   // the last in the table picks; of equals, the one who did worse just now
      const last = this._humans().sort((a, b) => a.points - b.points || order.indexOf(b) - order.indexOf(a))[0];
      this.picker = last ? last.key : null;
    }
  }

  /** The picker chooses the next lane. */
  pick(key, lane) {
    if (this.phase !== 'pick' || key !== this.picker || this.now() < this.bell + 1.5 || !this.lanes.some((l) => l.index === lane)) return false;
    this._next(lane);
    return true;
  }

  _next(lane) { this._whole(); if (this.round >= this.rounds) { this.picker = null; this._to('podium'); } else this._round(lane); }
  _whole() { for (const p of this.players.values()) if (p.best) p.whole += p.best.cleared ? p.best.eggs : 0; }

  /** Call a few times a second. */
  tick() {
    const t = this.now();
    if (this.phase === 'idle') return;
    if (!this._humans().length) {   // everybody is reloading, or gone: wait a minute, then stop, whatever the robots think
      if (this.empty === null) this.empty = t; else if (t - this.empty > 60) { this._clear(); this.changed(); }
      return;
    }
    this.empty = null;
    const host = this.players.get(this.host);
    if (host && !host.here && t - host.gone > 5) { this._newHost(); this.changed(); }   // time enough for a reload
    if (t < this.until) return;
    if (this.phase === 'podium') { this._clear(); this.changed(); } else if (this.phase === 'count') this._to('drive');
    else if (this.phase === 'drive') { this.bell = t; this._to('pick'); this._score(); if (this.round >= this.rounds) this.until = t + this.seconds.last; this.changed(); }
    else if (this.phase === 'pick') {   // nobody picked: a lane not driven yet, if there is one
      const fresh = this.lanes.filter((l) => !this.driven.includes(l.index)), from = fresh.length ? fresh : this.lanes.filter((l) => l.index !== this.lane || this.lanes.length === 1);
      this._next(from[Math.floor(this.random() * from.length)].index);
    }
  }

  /** What the page of driver `key` shows. Times are given as seconds left, so that clocks need not agree. */
  view(key) {
    const me = this.players.get(key), n = (k) => this.players.get(k)?.n ?? 0, round = this.phase === 'lobby' ? 0 : this.round;
    const table = this._order().map((p) => ({ n: p.n, name: p.name, robot: p.robot, here: p.here, points: p.points, gained: p.gained, best: p.best, tries: p.tries, tried: p.tried, whole: p.whole }));
    return { phase: this.phase, left: Number.isFinite(this.until) ? Math.max(0, this.until - this.now()) : null, round, rounds: this.rounds, lane: this.lane, me: me ? me.n : 0, host: n(this.host), picker: n(this.picker), table };
  }
}
