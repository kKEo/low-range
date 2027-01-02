// Tuning: the numbers that whoever runs a server may change without changing the code. By now: how much damage a hit does.
//
// This is the one place they are written down. A file tuning.json in the server's data folder names those that are to be others
// (server/tuning.mjs); the server hands all of them to the page, which builds its world with them: new World(ground, { ...ENV, tuning }).
// They are fixed for as long as a world lasts. Plain data and nothing of a browser or of Node.js, so every side can check them.

const row = (name, value, lo, hi, unit, what) => ({ name, value, lo, hi, unit, what });
const part = (id, name, from, takes, what) => [
  row(`damage.${id}.from`, from, 1000, 1e7, 'N', `${name}: a load counts only above this. ${what}`),
  row(`damage.${id}.takes`, takes, 10, 1e7, 'N s', `${name}: how much of that breaks it. Twice as high is half the damage`),
];

/** Every number there is: its name, what it is built in as, the least and the most it may be, its unit, and what it does. */
export const TABLE = [
  ...part('wheel', 'Wheel', 6.5e4, 3200, 'The ground or a tree against a wheel'),
  ...part('spring', 'Spring', 1.15e5, 1200, 'The spring on its bump stop, or the tyre in its arch'),
  ...part('steering', 'Steering', 3.5e4, 2000, 'A front wheel pushed across or back'),
  ...part('engine', 'Engine', 4.5e4, 18000, 'The nose against anything'),
  ...part('body', 'Body', 3.2e4, 22000, 'The body against anything, but for what its frame bears from below'),
  row('damage.trees', 1, 0, 10, '', 'The share of a tree\'s push that counts as damage. The crash itself stays the same'),
  row('damage.repair.least', 1, 0, 60, 's', 'How long the repair of a scratch takes, and how long a whole truck stands that is recovered'),
  row('damage.repair.most', 5, 0, 60, 's', 'How long the repair of a broken part takes'),
];

/** The numbers as they are built in, by name. */
export const BUILT_IN = Object.freeze(Object.fromEntries(TABLE.map((r) => [r.name, r.value])));
const ROWS = new Map(TABLE.map((r) => [r.name, r]));

/** What is wrong with this value for that number, in words that say what to do, or ''. */
export function faultOf(name, value) {
  const r = ROWS.get(name);
  if (!r) return `There is no number called "${String(name).slice(0, 60)}". Correct the name: README.md lists them under Damage, and so does the command "tuning".`;
  if (typeof value !== 'number' || !(value >= r.lo && value <= r.hi)) return `${name} has to be a number from ${r.lo} to ${r.hi}${r.unit && ` ${r.unit}`}, and not ${String(JSON.stringify(value)).slice(0, 60)}.`;
  return '';
}

/**
 * All the numbers, with those of `given` in place of the built-in ones: { numbers, faults }. given: { name: number }, as it came from a file or over the line.
 * What makes no sense in it is left out, and faults says so, a sentence or two each. The rest of it counts.
 */
export function tuned(given = {}) {
  const numbers = { ...BUILT_IN }, faults = [], LEAST = 'damage.repair.least', MOST = 'damage.repair.most';
  if (!given || typeof given !== 'object' || Array.isArray(given)) return { numbers, faults: ['The numbers have to stand in braces, each by its name, as in { "damage.trees": 0.6 }.'] };
  for (const [name, value] of Object.entries(given)) { const f = faultOf(name, value); if (f) faults.push(f); else numbers[name] = value; }
  if (numbers[LEAST] > numbers[MOST]) {
    faults.push(`${LEAST} is ${numbers[LEAST]} and ${MOST} is ${numbers[MOST]}, but a scratch cannot take longer than a broken part. Set ${LEAST} to ${numbers[MOST]} or less, or ${MOST} higher.`);
    numbers[LEAST] = BUILT_IN[LEAST]; numbers[MOST] = BUILT_IN[MOST];
  }
  return { numbers, faults };
}
