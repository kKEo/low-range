// Runs the tests of test/list.mjs one after another, all of them or a part, and picks the ones a change concerns.
// Run: node tools/test.mjs                             all of them (make test)
//      node tools/test.mjs --only editor,server        categories and tests by name (make test ONLY=editor,server)
//      node tools/test.mjs --changed [--base <commit>] what the changes on this branch concern (make test-changed BASE=<commit>)
//      node tools/test.mjs --list                      the categories and their tests (make test-list)
// --dry says what would run and runs nothing (DRY=1).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, TESTS, RULES } from '../test/list.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const words = (s) => s.split(/[\s,]+/).filter(Boolean), sum = (tests) => tests.reduce((s, t) => s + t.seconds, 0);
/** Seconds in words: 40 s, 2 min 10 s. */
export const time = (seconds) => { const s = Math.round(seconds); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`; };
/** What names this test and no category: server.test.mjs where "server" is the category. */
export const nameOf = (t) => (Object.hasOwn(CATEGORIES, t.name) ? `${t.name}.test.mjs` : t.name);

/** The tests that these names stand for, categories and tests mixed, in the order of the list: { tests, unknown }. */
export function named(names) {
  const got = new Set(), unknown = [];
  for (const name of words(names)) {
    const n = name.replace(/^\.?\/?test\//, '').toLowerCase(), is = (s) => s.toLowerCase() === n;
    const category = Object.keys(CATEGORIES).find(is), found = TESTS.filter((t) => (category ? t.category === category : is(t.name) || is(`${t.name}.test.mjs`) || t.brings?.test(name)));
    if (!found.length) unknown.push(name);
    for (const t of found) got.add(t);
  }
  return { tests: TESTS.filter((t) => got.has(t)), unknown };
}

/** The files of the project that this source loads, from their paths. `file` is where the source stands. */
const loads = (file, source) => [...source.matchAll(/\b(?:from|import)\s*\(?\s*['"`](\.{1,2}\/[^'"`?$]+)/g)].map((m) => path.posix.join(path.posix.dirname(file), m[1]));
/** Whether this source names the file as text to read: its path in quotes, or its parts as path.join takes them. A name without a folder counts only where it is the project's own. */
function reads(source, file) {
  const parts = file.split('/'), s = source.replace(/["`]/g, "'");
  return parts.length > 1 ? s.includes(`'${file}'`) || s.includes(`'../${file}'`) || s.includes(`'${parts.join("', '")}'`) : ["ROOT, '", "text('", "'../"].some((before) => s.includes(`${before}${file}'`));
}

/**
 * Who loads what, read from the source of the tests each time. files: every file of the project. read(file): its text, '' for none.
 * Returns a function: ask(test, file) gives '' or how the test comes to the file: 'is', 'loads', 'reads', or 'through' for one that others load for it.
 */
export function usage(files, read) {
  const texts = new Map(), text = (f) => { if (!texts.has(f)) texts.set(f, read(f)); return texts.get(f); };
  const made = new Map(TESTS.map((t) => {
    const own = t.brings ? files.filter((f) => t.brings.test(f)) : t.run.filter((f) => f.endsWith('.mjs')), near = new Set(own), all = new Set(own);
    // What a helper in test/ loads, the test loads itself; what lies further off only counts for `through`.
    for (const f of near) if (own.includes(f) || f.startsWith('test/')) for (const g of loads(f, text(f))) near.add(g);
    for (const f of all) if (/\.m?js$/.test(f)) for (const g of loads(f, text(f))) all.add(g);
    return [t, { own, near, all }];
  }));
  return (t, file) => { const u = made.get(t); return u.own.includes(file) ? 'is' : u.near.has(file) ? 'loads' : u.own.some((f) => reads(text(f), file)) ? 'reads' : u.all.has(file) ? 'through' : ''; };
}

const holds = (rule, file) => words(rule.files).some((p) => (p.endsWith('/') ? file.startsWith(p) : file === p));
/** The rule that a file falls under, or undefined. */
export const ruleOf = (file) => RULES.find((r) => holds(r, file));

/**
 * The tests that a change concerns. changes: [{ file, how }], how being 'changed', 'new' or 'deleted' (a renamed file is both of the last two). uses: from usage().
 * Returns { picked: [{ test, why: [text] }], files: [{ file, how, rule, tests }], unknown: [file] }: with a file under no rule that no test loads, every test is picked.
 */
export function choose(changes, uses) {
  const why = new Map(TESTS.map((t) => [t, []])), files = [], unknown = [];
  for (const { file, how } of changes) {
    const rule = ruleOf(file), byRule = rule ? named(rule.run).tests : [], got = [];
    for (const t of TESTS) {
      const use = uses(t, file), said = use === 'is' ? `${file} is this test` : byRule.includes(t) ? `${file}: ${rule.why}` : (use === 'loads' || use === 'reads') && !rule?.only ? `${use} ${file}`
        : use && how === 'deleted' ? `still loads ${file}, which is gone` : use === 'through' && (t.through || !rule) ? `loads ${file} through others` : '';
      if (said) { got.push(t); why.get(t).push(said); }
    }
    if (!rule && !got.length) { unknown.push(file); for (const t of TESTS) why.get(t).push(`${file} is under no rule`); }
    files.push({ file, how, rule, tests: got });
  }
  return { picked: TESTS.filter((t) => why.get(t).length).map((test) => ({ test, why: why.get(test) })), files, unknown };
}

class Wrong extends Error {}
const gitIn = (root) => (...args) => { const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 }); return r.status === 0 ? r.stdout : null; }, git = gitIn(ROOT);

/** What changed since the branch left the main one, committed or not: { changes, since }. root: the folder of the repository. Throws a Wrong that says what to do. */
export function changesSince(base, root = ROOT) {
  const git = gitIn(root);
  if (git('rev-parse', '--git-dir') === null) throw new Wrong('There is no git history here to find the changes in. Run some tests by name (make test ONLY=...), or all of them: make test');
  const names = base ? [base] : ['origin/master', 'master'], from = names.find((n) => git('rev-parse', '--verify', '--quiet', '--end-of-options', `${n}^{commit}`));
  if (!from) throw new Wrong(base ? `There is no commit "${base}" here. Give one that git log shows, for example: make test-changed BASE=HEAD~1` : 'Neither origin/master nor master is here to compare with. Say which commit to compare with: make test-changed BASE=<commit>');
  const left = git('merge-base', from, 'HEAD')?.trim();
  if (!left) throw new Wrong(`This branch and ${from} have no commit in common here, so the changes cannot be told. Fetch the whole history (git fetch --unshallow), or say another commit: make test-changed BASE=<commit>`);
  const got = new Map(), diff = git('diff', '--name-status', '--no-renames', '-z', left, '--').split('\0'), HOW = { A: 'new', D: 'deleted' };
  for (let i = 0; i + 1 < diff.length; i += 2) got.set(diff[i + 1], HOW[diff[i][0]] || 'changed');
  for (const f of git('ls-files', '--others', '--exclude-standard', '-z').split('\0')) if (f) got.set(f, got.has(f) ? 'changed' : 'new');
  return { changes: [...got].map(([file, how]) => ({ file, how })), since: `${from} (${left.slice(0, 7)})` };
}

const some = (list, n = 3) => (list.length > n + 1 ? `${list.slice(0, n).join(', ')} and ${list.length - n} more` : list.join(', '));

/** Tells what changed, what is picked and why, and what is left out. */
function tell({ picked, files, unknown }, since, uses) {
  console.log(`Changed since ${since}: ${files.length} file${files.length === 1 ? '' : 's'}`);
  const groups = new Map(); for (const f of files) { const k = f.rule || (f.tests.length ? 'loaded' : 'unknown'); groups.set(k, [...(groups.get(k) || []), f]); }
  for (const [rule, list] of groups) console.log(`  ${some(list.map((f) => (f.how === 'changed' ? f.file : `${f.file} (${f.how})`)))}: ${rule === 'loaded' ? 'under no rule, so every test that loads it runs, also through others' : rule === 'unknown' ? 'nothing knows which tests this concerns, so all of them run. Give it a rule in test/list.mjs' : rule.why}`);
  if (!picked.length) { console.log('No test looks at any of this, so none is run. All of them, before merging: make test'); return; }
  const tests = picked.map((p) => p.test), out = TESTS.filter((t) => !tests.includes(t));
  console.log(`\n${unknown.length ? `All tests, because of ${some(unknown)}` : `Picked ${tests.length} of ${TESTS.length} tests`}, about ${time(sum(tests))}:`);
  if (!unknown.length) for (const { test, why } of picked) console.log(`  ${nameOf(test).padEnd(16)} ${`${test.seconds} s`.padStart(5)}  ${some(why.map((w) => w.split(': ')[0]), 2)}`);
  const near = out.filter((t) => files.some((f) => /^(loads|reads)$/.test(uses(t, f.file))));
  if (out.length) console.log(`Left out, about ${time(sum(out))}: ${out.map(nameOf).join(', ')}${near.length ? `\n  Of these ${near.map(nameOf).join(', ')} load${near.length === 1 ? 's' : ''} a changed file too, but only to have a ground or a truck to work on (see "only" in test/list.mjs)` : ''}`);
}

/** Runs the tests one after another, shows what they print, and says at the end how it went. Returns the exit code. */
export async function run(tests) {
  const start = Date.now(), failed = []; let child = null, stopped = '';
  // Each test has a process group of its own, so that whatever it has started goes with it.
  const kill = (signal) => { if (child) try { process.kill(-child.pid, signal); } catch { child.kill(signal); } };
  const stop = (signal) => { if (stopped) return; stopped = signal; kill(signal); setTimeout(() => kill('SIGKILL'), 2000).unref(); };
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']) process.on(s, stop);
  // The keys of the terminal do not reach that group either: Ctrl-Z has to hold the test as well, and fg to let it go on. SIGSTOP, since a group without a terminal does not heed SIGTSTP.
  process.on('SIGTSTP', () => { kill('SIGSTOP'); process.kill(process.pid, 'SIGSTOP'); });
  process.on('SIGCONT', () => kill('SIGCONT'));
  process.on('exit', () => kill('SIGKILL'));
  for (const t of tests) {
    console.log(`node ${t.run.join(' ')}`);
    child = spawn(process.execPath, t.run, { cwd: ROOT, stdio: 'inherit', detached: process.platform !== 'win32' });
    const code = await new Promise((done) => child.on('exit', (c, signal) => done(c ?? signal)).on('error', (e) => done(e.message)));
    if (stopped) { kill('SIGKILL'); console.log(`\nStopped during ${nameOf(t)}. The tests after it were not run.`); return 130; }
    child = null;
    if (code !== 0) failed.push([t, code]);
  }
  const names = (list) => list.map(nameOf).join(', '), bad = failed.map(([t]) => t), good = tests.filter((t) => !bad.includes(t));
  console.log(`\n${good.length} of ${tests.length} test files passed in ${time((Date.now() - start) / 1000)}${good.length && tests.length < TESTS.length ? `: ${names(good)}` : ''}`);
  if (bad.length) console.log(`Failed: ${failed.map(([t, code]) => `${nameOf(t)} (${code})`).join(', ')}. What is wrong stands in what ${bad.length === 1 ? 'it' : 'they'} printed above. Run just ${bad.length === 1 ? 'this one' : 'these'} again: make test ONLY=${bad.map(nameOf).join(',')}`);
  if (tests.length < TESTS.length) console.log('This was a part of the tests. The final pass before merging is all of them: make test');
  return bad.length ? 1 : 0;
}

/** The categories with their tests, and how long each takes. */
function list() {
  for (const [id, what] of Object.entries(CATEGORIES)) {
    const tests = TESTS.filter((t) => t.category === id);
    console.log(`${id}: ${what}. About ${time(sum(tests))}`);
    for (const t of tests) console.log(`  ${nameOf(t).padEnd(16)} ${`${t.seconds} s`.padStart(5)}  ${t.what}`);
  }
  console.log(`\nAll of them take about ${time(sum(TESTS))}: make test\nSome, by category or name: make test ONLY=editor,server\nThose that your changes concern: make test-changed`);
}

async function main(args) {
  const opt = {}; let only = null, base = '';
  for (let i = 0; i < args.length; i++) {
    const [flag, value] = args[i].split(/=(.*)/s);
    if (flag === '--only') only = value ?? args[++i] ?? '';
    else if (flag === '--base') base = value ?? args[++i] ?? '';
    else if (['--changed', '--list', '--dry'].includes(args[i])) opt[args[i].slice(2)] = true;
    else throw new Wrong(`"${args[i]}" is not something this knows. Usage: node tools/test.mjs [--only <names> | --changed [--base <commit>] | --list] [--dry]`);
  }
  if (opt.list) return list();
  if (only !== null && opt.changed) throw new Wrong('Say either which tests to run (make test ONLY=...) or that the changes pick them (make test-changed), not both.');
  if (base && !opt.changed) throw new Wrong('BASE goes with the tests that the changes pick: make test-changed BASE=<commit>');
  let tests = TESTS;
  if (only !== null) {
    const got = named(only), { unknown } = got; tests = got.tests;
    if (unknown.length || !tests.length) throw new Wrong(`${unknown.length ? `There is no category or test called ${unknown.map((n) => `"${n}"`).join(', ')}` : 'No test was named'}, so nothing was run.\nCategories: ${Object.keys(CATEGORIES).join(', ')}\nTests: ${TESTS.map(nameOf).join(', ')}`);
  } else if (opt.changed) {
    const { changes, since } = changesSince(base);
    if (!changes.length) return console.log(`Nothing has changed since ${since}, so there is nothing to test. For the last commit: make test-changed BASE=HEAD~1. For tests by name: make test ONLY=<name>, with the names from make test-list. All of them: make test`);
    const files = [...new Set([...git('ls-files', '-z').split('\0'), ...changes.map((c) => c.file)])], uses = usage(files, (f) => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { return ''; } }), got = choose(changes, uses);
    tell(got, since, uses); tests = got.picked.map((p) => p.test);
    if (!tests.length) return;
    console.log('');
  }
  if (opt.dry) { console.log(opt.changed ? 'Nothing was run (DRY=1).' : `Would run, about ${time(sum(tests))}: ${tests.map(nameOf).join(', ')}`); return; }
  process.exitCode = await run(tests);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch((e) => { if (!(e instanceof Wrong)) throw e; console.error(e.message); process.exitCode = 2; });
