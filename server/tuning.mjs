// The file tuning.json in the server's data folder: the numbers that are to be others than built in (src/tuning.js), as
// { "damage.wheel.takes": 6400 }. The game server looks at it every now and then (server.mjs), the dev server whenever a page
// asks (tools/serve.mjs), and "tuning" in admin.mjs shows and changes it. A mistake in it stops nobody: see readTuning.
import fs from 'node:fs/promises';
import path from 'node:path';
import { BUILT_IN, TABLE, faultOf, tuned } from '../src/tuning.js';

export const FILE = 'tuning.json';
const no = (text) => { throw Object.assign(new Error(text), { friendly: true }); };

/**
 * What the file says: { given, numbers, faults, broken }. given: what stands in it; numbers: all there are, with these in place of the built-in ones;
 * faults: what is wrong, in words that say what to do; broken: nothing in it could be read. No file is as good as an empty one.
 */
export async function readTuning(file) {
  const broken = (fault) => ({ given: {}, numbers: { ...BUILT_IN }, faults: [fault], broken: true });
  let text;
  try { text = await fs.readFile(file, 'utf8'); } catch (e) { return e.code === 'ENOENT' ? { given: {}, ...tuned(), broken: false } : broken(`The file could not be read. See that it is a file and that the server may read it. (${e.code || e.message})`); }
  let given;
  try { given = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) { return broken(`It is not valid JSON. Look for a missing comma or quote, or a comma too many after the last number. (${e.message})`); }
  const { numbers, faults } = tuned(given);
  return given && typeof given === 'object' && !Array.isArray(given) ? { given, numbers, faults, broken: false } : broken(faults[0]);
}

/** The numbers as a server that runs has them. */
export class Tuning {
  /** say: where it is said what is wrong with the file. */
  constructor(file, say) { this.file = file; this.say = say; this.numbers = { ...BUILT_IN }; this.said = ''; }

  /** Look at the file again. Of one that cannot be read nothing is taken, and the numbers stay as they are. What is wrong is said once, until it is something else. */
  async look() {
    const { numbers, faults, broken } = await readTuning(this.file), said = faults.join(' ');
    if (!broken) this.numbers = numbers;
    if (said !== this.said && said) this.say(`${FILE} in the server's data folder has a mistake in it. ${broken ? 'The numbers stay as they were.' : 'The rest of it counts.'} ${said}`);
    this.said = said;
  }
}

/** Write it whole: whoever reads it meanwhile gets the old one or the new one. */
async function write(file, given) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.new`, `${JSON.stringify(given, null, 2)}\n`); await fs.rename(`${file}.new`, file);
}

const WHEN = 'It counts for every page that is loaded half a minute from now or later. Whoever is driving keeps the numbers they have until they load the page again.';
const withUnit = (r, value) => `${value}${r.unit && ` ${r.unit}`}`;

/** The command "tuning" of admin.mjs: what it does with the file, and what to print. Throws what is wrong, in words. */
export async function tuningCommand(file, [what, name, value, ...more]) {
  const { given, numbers, faults, broken } = await readTuning(file), names = () => `The names are:\n${TABLE.map((r) => `  ${r.name}`).join('\n')}`;
  if (what === undefined) {
    const wide = (k, n) => String(k).padEnd(n);
    return [...TABLE.map((r) => `${numbers[r.name] === r.value ? ' ' : '*'} ${wide(r.name, 22)} ${wide(withUnit(r, numbers[r.name]), 12)} ${numbers[r.name] === r.value ? '' : `(built in: ${withUnit(r, r.value)}) `}${r.what}.`), '',
      `* is another one than built in. They are set in ${file}, by hand or with: tuning set <name> <number>`, ...faults.map((f) => `WRONG IN THE FILE: ${f}`)].join('\n');
  }
  if (what === 'set') {
    const n = value === undefined || value.trim() === '' ? NaN : Number(value);
    if (!Object.hasOwn(BUILT_IN, name ?? '')) no(`${name === undefined ? 'Say which number, for example: tuning set damage.trees 0.6' : `There is no number called "${name}".`} ${names()}`);
    if (Number.isNaN(n) || more.length) no(`Say one number, without a unit or a comma, for example: tuning set ${name} ${BUILT_IN[name]}`);
    if (broken) no(`${file} has to be put right first. ${faults[0]} Or begin afresh with: tuning reset`);
    const next = { ...given, [name]: n }, wrong = faultOf(name, n) || tuned(next).faults.find((f) => !faults.includes(f));
    if (wrong) no(`${wrong} Nothing was changed.`);
    await write(file, next);
    return `${name} is ${n}, and was ${numbers[name]}. ${WHEN}`;
  }
  if (what === 'reset') {
    if (name === undefined) {
      try { await fs.rename(file, `${file}.old`); } catch (e) { if (e.code === 'ENOENT') return 'All numbers are as built in already.'; throw e; }
      return `All numbers are as built in. What was set is kept in ${file}.old. ${WHEN}`;
    }
    if (broken) no(`${file} has to be put right first. ${faults[0]} Or begin afresh with: tuning reset`);
    if (!Object.hasOwn(given, name)) { if (Object.hasOwn(BUILT_IN, name)) return `${name} is ${BUILT_IN[name]}, as built in, already.`; no(`There is no number called "${name}". ${names()}`); }
    const { [name]: was, ...next } = given, wrong = tuned(next).faults.find((f) => !faults.includes(f));
    if (wrong) no(`${wrong} Nothing was changed.`);
    await write(file, next);
    return Object.hasOwn(BUILT_IN, name) ? `${name} is ${BUILT_IN[name]} again, as built in, and was ${JSON.stringify(was)}. ${WHEN}` : `"${name}" is no longer in the file.`;
  }
  return no('Say "tuning" to see the numbers, "tuning set <name> <number>" to change one, or "tuning reset [name]" to have one or all as built in.');
}
