// The best results on each lane of a track, kept on the game server over all the games on it (room.store in tools/modRooms.mjs). Only what the server counted itself goes in, and
// only of players who agreed to stand there: room.store takes nothing of anybody else. Of each player a lane has the best result alone: the name they drove under, the time and the eggs.
import { EGGS } from './score.js';

/** How many results a lane keeps, and how many of them a page is told. */
export const KEPT = 50, SHOWN = 5;

const keyOf = (lane) => `best/${lane}`;
const sound = (v) => v && typeof v.name === 'string' && Number.isFinite(v.total) && Number.isInteger(v.eggs);

export class Tables {
  /** store: room.store. lanes: the timed lanes of the track. mark: a fingerprint of the track: results from before it was changed do not count any more. */
  constructor({ store, lanes, mark }) { this.store = store; this.lanes = lanes.map((l) => l.index); this.mark = mark; this.rows = new Map(); this.read(); }

  /** Read them afresh, for another game on the same track may have brought new ones, and a player may have left the tables. Returns whether anything is different. */
  read() { const was = JSON.stringify([...this.rows]); for (const lane of this.lanes) this.rows.set(lane, this._of(lane)); return JSON.stringify([...this.rows]) !== was; }
  _of(lane) { return this.store.all(keyOf(lane)).filter((r) => sound(r.value) && r.value.mark === this.mark).map(({ account, value: { name, total, eggs } }) => ({ account, name, total, eggs })).sort((a, b) => a.total - b.total); }

  /** An attempt { lane, cleared, total, eggs } of this driver ended, as the server counted it. Returns the place it has in the table, from 1, when it is the driver's best there, or 0. */
  offer(driver, { lane, cleared, total, eggs }) {
    if (!cleared || !driver.account || !this.rows.has(lane) || !(total > 0) || !(eggs >= 0 && eggs <= EGGS)) return 0;
    const key = keyOf(lane), had = this.store.get(key, driver), all = this._of(lane), sum = Math.round(total * 10) / 10;
    if (had && had.mark === this.mark && had.total <= sum) return 0;
    if (all.length >= KEPT && sum >= all[KEPT - 1].total) return 0;
    // Make room first: for what comes after the last place, and what is from before the track was changed.
    const keep = new Set(all.slice(0, KEPT - 1).map((r) => r.account)).add(driver.account);
    for (const r of this.store.all(key)) if (!keep.has(r.account)) this.store.drop(key, r.account);
    if (!this.store.set(key, { mark: this.mark, name: driver.name, total: sum, eggs }, driver)) return 0;
    this.rows.set(lane, this._of(lane));
    return this._place(lane, driver.account);
  }
  _place(lane, account) { return account ? this.rows.get(lane).findIndex((r) => r.account === account) + 1 : 0; }

  /** What the page of a driver is told: for each lane that has results the first few, which place is the driver's own, and how many there are. No account is in it. in: does the driver stand in the tables? */
  view(driver) {
    return { in: !!driver.account, lanes: this.lanes.filter((l) => this.rows.get(l).length).map((lane) => ({ lane, top: this.rows.get(lane).slice(0, SHOWN).map(({ name, total, eggs }) => ({ name, total, eggs })), own: this._place(lane, driver.account), of: this.rows.get(lane).length })) };
  }
}

/** A result in one line of a table: "92.1 s", and the eggs that broke. */
export const line = ({ total, eggs }) => `${total.toFixed(1)} s${eggs < EGGS ? `, ${EGGS - eggs} broken` : ''}`;
