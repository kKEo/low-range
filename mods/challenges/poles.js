// The low poles along both sides of a lane: which of them stand, and where. page.js draws them; nothing here draws, so the test can ask too.
//
// A pair stands every 3 m or so along the way, and only those within 150 m of the truck, for a trail may be kilometres long. There is a fixed number of
// them: as the truck gets on, the pair that falls behind is put up again in front, so there is never much to do at once.
import { spot, where } from '../../src/lanes.js';

const APART = 3, AHEAD = 50, PAIRS = 2 * AHEAD + 1;   // metres from one pair to the next, about; pairs that stand ahead of the truck, and as many behind it; and how many there are
export const POLES = 2 * PAIRS;

const at = new Float64Array(4), there = new Float64Array(2);

export class Poles {
  /** put(i, x, z): stand pole i of the POLES there are at (x, z); put(i): it is not needed now. */
  constructor(put) { this.put = put; this.lane = null; this.first = this.next = 0; }

  /** Stand them along `lane`, one of world.lanes or null for none, for a truck that is `along` metres on its way. Returns whether any was moved. */
  stand(lane, along) {
    const same = lane === this.lane, { first, next } = this, n = lane ? Math.max(2, Math.round(lane.length / APART) + 1) : 0, k = Math.round(along / (n ? lane.length / (n - 1) || 1 : 1)) || 0;   // n pairs on this lane, and the truck is by number k
    this.lane = lane; this.n = n; this.first = Math.max(0, Math.min(n, k - AHEAD)); this.next = Math.max(0, Math.min(n, k + AHEAD + 1));   // those from `first` up to `next` are to stand
    if (same && this.first === first && this.next === next) return false;
    // Both count to PAIRS and not from the one number to the other: where a lane says it is so long that adding 1 to a number of that size changes nothing, that would never end.
    for (let j = 0; j < PAIRS; j++) { const i = (same ? first : 0) + j; if (same && (i >= next || (i >= this.first && i < this.next))) continue; this.put(2 * (i % PAIRS)); this.put(2 * (i % PAIRS) + 1); }
    for (let j = 0; j < PAIRS; j++) { const i = this.first + j; if (i < this.next && (!same || i < first || i >= next)) this._pair(i); }
    return true;
  }

  // The truck is about 2 m wide and its middle is what counts, so they stand 1 m outside of the lane's width. One that would be in the way all the same is left out: on the inside of
  // a tight bend, or where another leg of the lane runs close by.
  _pair(i) {
    const { lane } = this, out = lane.side + 1;
    spot(lane, i * lane.length / (this.n - 1), at);
    for (let j = 0; j < 2; j++) {
      const o = j ? out : -out, x = at[0] + at[3] * o, z = at[1] - at[2] * o;
      where(lane, x, z, 0, there, Infinity);
      if (there[1] > out - 0.3) this.put(2 * (i % PAIRS) + j, x, z);
    }
  }
}
