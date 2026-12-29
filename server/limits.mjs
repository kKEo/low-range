// How much one address may ask for, and how much may be on its way at once. Counted in memory only, and forgotten within the hour: no list of addresses is kept.
import net from 'node:net';

/** An IPv6 customer has a whole network of addresses, so there the network is what counts. */
export function place(address) {
  let a = String(address || '');
  if (a.startsWith('::ffff:') && net.isIPv4(a.slice(7))) a = a.slice(7);
  if (!net.isIPv6(a)) return a;
  const [front, back] = a.split('%')[0].split('::'), left = front ? front.split(':') : [], right = back ? back.split(':') : [];
  const all = back === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return all.slice(0, 4).map((x) => parseInt(x || '0', 16).toString(16)).join(':');
}

export class Limits {
  /** rules: { what: [how many, in how many seconds] } */
  constructor(rules, now = () => Date.now()) { this.rules = rules; this.now = now; this.seen = new Map(); this.hit = () => {}; }   // hit(what): told each time somebody may not

  /** May `who` do `what` once more, or n times? It counts when they may. */
  take(what, who, n = 1) {
    const [most, seconds] = this.rules[what], key = `${what} ${who}`, now = this.now(), rate = most / (seconds * 1000);
    const b = this.seen.get(key) || { left: most, at: now };
    b.left = Math.min(most, b.left + (now - b.at) * rate); b.at = now;
    this.seen.set(key, b);
    if (b.left < n) { this.hit(what); return false; }
    b.left -= n;
    return true;
  }

  /** The seconds until `who` may do `what` again, or 0 when they may now. It does not count; when they have to wait, it is told as a hit. */
  wait(what, who) {
    const [most, seconds] = this.rules[what], b = this.seen.get(`${what} ${who}`), rate = most / seconds, left = b ? b.left + (this.now() - b.at) / 1000 * rate : most;
    if (left >= 1) return 0;
    this.hit(what);
    return Math.ceil((1 - left) / rate);
  }

  tidy() { const now = this.now(); for (const [key, b] of this.seen) { const [, seconds] = this.rules[key.split(' ')[0]]; if (now - b.at > seconds * 1000) this.seen.delete(key); } }
}

/** Bytes that are on their way: `all` of them at most, and `each` from one address, so that nobody can fill the memory with what never quite gets there. */
export class Room {
  constructor(all, each) { this.all = all; this.each = each; this.held = 0; this.by = new Map(); }
  /** Is there room for n more bytes of `who`? They are held when there is, until give(who, n). */
  take(who, n) { const had = this.by.get(who) || 0; if (this.held + n > this.all || had + n > this.each) return false; this.held += n; this.by.set(who, had + n); return true; }
  give(who, n) { this.held -= n; const left = this.by.get(who) - n; if (left > 0) this.by.set(who, left); else this.by.delete(who); }
}
