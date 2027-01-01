// Checks the list of tests (test/list.mjs) and what tools/test.mjs makes of it: that no test and no file of the project is forgotten, which
// tests a change picks, how the changes are read from git, what the make targets run, and that the runner goes on after a failure and leaves nothing running. Run: node test/tests.test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { CATEGORIES, TESTS, RULES } from './list.mjs';
import { ROOT, changesSince, choose, named, nameOf, ruleOf, usage } from '../tools/test.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const read = (file) => { try { return fs.readFileSync(path.join(ROOT, file), 'utf8'); } catch { return ''; } };

// The files of the project: as git has them, without asking for its history, or the folder where there is no git.
const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (/^(\.git|\.claude|\.data|\.stack|\.terraform|node_modules|_site|\.DS_Store)$/.test(e.name) ? [] : e.isDirectory() ? walk(`${dir}${e.name}/`) : [`${dir}${e.name}`]));
const tracked = (spawnSync('git', ['-C', ROOT, 'ls-files', '-z'], { encoding: 'utf8' }).stdout || '').split('\0').filter((f) => f && fs.existsSync(path.join(ROOT, f))), files = tracked.length ? tracked : walk('');
// A change is told here as "changed src/world.js". The paths do not stand alone in quotes, or this test would be taken for one that reads them.
const uses = usage(files, read), pick = (changes) => choose(changes.split(', ').map((c) => ({ how: c.split(' ')[0], file: c.split(' ')[1] })), uses), names = (got) => got.picked.map((p) => nameOf(p.test));

// The list against the folder.
{
  const there = fs.readdirSync(path.join(ROOT, 'test')).filter((f) => f.endsWith('.test.mjs')).map((f) => `test/${f}`), runs = TESTS.flatMap((t) => t.run.filter((f) => f.startsWith('test/')));
  const missing = there.filter((f) => !runs.includes(f)), gone = runs.filter((f) => !there.includes(f)), twice = TESTS.filter((t, i) => TESTS.findIndex((u) => u.name === t.name || u.run.join() === t.run.join()) !== i).map((t) => t.name);
  const mods = files.filter((f) => /^mods\/.*\btest\b.*\.mjs$/.test(f)), lost = mods.filter((f) => TESTS.filter((t) => t.brings?.test(f)).length !== 1);
  check(!missing.length && !gone.length && !twice.length && mods.length && !lost.length, missing.length ? `list: ${missing.join(', ')} would never run. Put it in TESTS of test/list.mjs, with a category` : gone.length ? `list: ${gone.join(', ')} is not there any more. Take it out of TESTS in test/list.mjs`
    : twice.length ? `list: ${twice.join(', ')} is in TESTS of test/list.mjs more than once` : !mods.length || lost.length ? `list: the mods' own tests (${lost.join(', ') || 'none found'}) have to be brought by one test of the list` : `list: each of the ${there.length} files test/*.test.mjs and the mods' own tests (${mods.join(', ')}) is in it once`);
  const odd = TESTS.filter((t) => !Object.hasOwn(CATEGORIES, t.category) || !(t.seconds > 0) || !t.what).map((t) => t.name), empty = Object.keys(CATEGORIES).filter((c) => !TESTS.some((t) => t.category === c));
  check(!odd.length && !empty.length, odd.length ? `list: ${odd.join(', ')} needs a category there is, its seconds and what it holds` : empty.length ? `list: no test is in the category ${empty.join(', ')}` : `list: every test has one of the ${Object.keys(CATEGORIES).length} categories, and every category a test`);
}

// The rules against the project.
{
  const lost = files.filter((f) => !ruleOf(f) && !pick(`changed ${f}`).files[0].tests.length);
  check(files.length > 100 && !lost.length, lost.length ? `rules: ${lost.length} file${lost.length === 1 ? ' falls' : 's fall'} under no rule and no test loads ${lost.length === 1 ? 'it' : 'them'}, so a change there runs every test: ${lost.slice(0, 5).join(', ')}. Say in RULES of test/list.mjs which tests stand for ${lost.length === 1 ? 'it' : 'them'}, or that none does` : `rules: each of the ${files.length} files of the project falls under a rule or is loaded by a test`);
  const stale = RULES.flatMap((r) => r.files.split(/\s+/)).filter((p) => !fs.existsSync(path.join(ROOT, p))), wrong = [...new Set(RULES.flatMap((r) => named(r.run).unknown))], mute = RULES.filter((r) => !r.why).map((r) => r.files);
  check(!stale.length && !wrong.length && !mute.length, stale.length ? `rules: ${stale.join(', ')} in RULES of test/list.mjs is not there any more` : wrong.length ? `rules: RULES in test/list.mjs asks for ${wrong.join(', ')}, which is neither a category nor a test` : mute.length ? `rules: no reason is given for ${mute.join(', ')}` : `rules: the ${RULES.length} rules name files and tests that there are, and say why`);
}

// What typical changes pick: at least these, and none of those.
{
  const ALL = TESTS.map(nameOf), CASES = [
    ['the start card', 'changed src/startCard.js', 'startCard trailForm touch', 'baseline server.test.mjs trail physics'],
    ['the tyres', 'changed src/physics/tyres.js', 'baseline physics commands upgrades vehicles world labs.test.mjs', 'server.test.mjs activity startCard'],
    ['the drivetrain, which no test loads itself', 'changed src/physics/drivetrain.js', 'baseline physics', 'server.test.mjs'],
    ['the drawn truck', 'changed src/render/truck.js', 'vehicles suspension powertrain driver models', 'baseline server.test.mjs trail'],
    ['the shapes that lie on the ground', 'changed src/lying.js', 'baseline props world labs.test.mjs', 'server.test.mjs'],
    ['the terrain', 'changed src/terrain.js', 'baseline world editor labs.test.mjs trail', 'server.test.mjs'],
    ['a lab', 'changed labs/steps.js', 'baseline labs.test.mjs modsOwn mods.test.mjs', 'server.test.mjs trail'],
    ['the server\'s API', 'changed server/api.mjs', 'server.test.mjs dashboard report', 'baseline physics trail'],
    ['the proxy, which a test reads', 'changed deploy/caddy/Caddyfile', 'server.test.mjs', 'baseline activity'],
    ['the clock of the world, and how a slow frame is cut short', 'changed src/world.js', 'graphics commands baseline', 'server.test.mjs trail'],
    ['the lab files, and how much a small one may unpack to', 'changed src/lab.js', 'online.test.mjs server.test.mjs labs.test.mjs baseline', 'activity world'],
    ['the terrain files, and how much of one is read', 'changed src/terrainEdit.js', 'server.test.mjs editor baseline', 'activity'],
    ['what makes modules of the files', 'changed package.json', 'tests startCard', 'baseline'],
    ['the icons, without which the server does not start', 'deleted icons/512.png', 'dashboard', 'baseline'],
    ['the README, which a test reads', 'changed README.md', 'mods.test.mjs', 'baseline modsOwn server.test.mjs'],
    ['the page', 'changed index.html', 'startCard touch modsOwn', 'baseline'],
    ['the page\'s main module', 'changed src/main.js', 'startCard touch mods.test.mjs server.test.mjs', 'baseline'],
    ['the record of the driving', 'changed test/baseline.json', 'baseline modsOwn', 'server.test.mjs'],
    ['a helper of the tests', 'changed test/layout.mjs', 'touch modsOwn', 'baseline physics'],
    ['a test', 'changed test/editor.test.mjs', 'editor', 'baseline world'],
    ['a new test that is not in the list', 'new test/fresh.test.mjs', 'tests', 'baseline'],
    ['a deleted file that others still load', 'deleted src/upgrades.js', 'baseline server.test.mjs labs.test.mjs', 'nature graphics'],
    ['a picture and the infrastructure', 'changed landing/shots/hero.jpg, changed infra/main.tf', '', ALL.join(' ')],
    ['a file that nothing knows', 'changed somewhere/new.js', ALL.join(' '), ''],
    ['two files at once', 'changed src/startCard.js, changed server/api.mjs', 'startCard server.test.mjs', 'baseline'],
  ];
  const wrong = CASES.flatMap(([what, changes, some, none]) => {
    const got = names(pick(changes)), lacks = some.split(' ').filter((n) => n && !got.includes(n)), extra = none.split(' ').filter((n) => got.includes(n));
    return lacks.length || extra.length ? [`${what} (${changes})${lacks.length ? ` does not run ${lacks.join(', ')}` : ''}${extra.length ? ` runs ${extra.join(', ')} for nothing` : ''}`] : [];
  });
  check(!wrong.length, wrong.length ? `picked: ${wrong.join('; ')}. See RULES in test/list.mjs, and choose in tools/test.mjs` : `picked: ${CASES.length} kinds of changes run the tests they should, and not those they need not`);
  const reached = names(choose([{ file: 'src/fresh.js', how: 'new' }], usage(files, (f) => (f.endsWith('/terrain.js') ? `import './fresh.js';\n${read(f)}` : read(f)))));
  check(reached.includes('world') && reached.includes('baseline') && reached.length < TESTS.length, `picked: a new module that has no rule yet runs the ${reached.length} tests that come to it through the modules that load it`);
  check(pick('new somewhere/new.js, changed src/startCard.js').unknown.join(' ') === 'somewhere new.js'.replace(' ', '/') && !pick('changed infra/main.tf').unknown.length, 'picked: the file that nothing knows is named as the reason for running everything');
}

// Names, and who calls the runner.
{
  const of = (s) => named(s).tests.map(nameOf).join(), ok = of('page') === 'trailForm,touch,startCard' && of('editor') === 'editor' && of('server.test.mjs, test/editor.test.mjs') === 'editor,server.test.mjs' && of('server') === 'server.test.mjs,activity,report,dashboard' && of('startcard page') === of('page') && named('editor,nope').unknown.join() === 'nope';
  check(ok, ok ? 'names: categories and tests may be mixed, "server" is the category and "server.test.mjs" the test, and an unknown name is told' : 'names: named in tools/test.mjs does not give the tests that were asked for');
  const own = ['Makefile', 'package.json'].filter((f) => (f === 'Makefile' ? !read(f).includes('node tools/test.mjs') : JSON.parse(read(f)).scripts.test !== 'node tools/test.mjs') || /\.test\.mjs|mods\.mjs test/.test(read(f)));
  const about = /\n## Tests\n([\s\S]*?)\n## /.exec(read('README.md'))?.[1] || '', rows = Object.keys(CATEGORIES).filter((c) => { const row = new RegExp(`\\n\\| \`${c}\` \\| ([^|]+) \\|`).exec(about)?.[1] || ''; return TESTS.some((t) => t.category === c && !new RegExp(`\\b${t.name}\\b`).test(row)); });
  check(!rows.length, rows.length ? `README: its table under "Tests" does not name every test of ${rows.join(', ')}` : 'README: its table names every category with its tests');
  check(!own.length, own.length ? `one list: ${own.join(' and ')} should run node tools/test.mjs and name no test itself` : 'one list: make test and npm test both run tools/test.mjs, and name no test themselves');
}

// The way from git and make to the tests, in a small project made here: the list, the runner and the Makefile as they are, and in place of each test one that only says its name.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'low-range-tests-')), put = (list, text) => { for (const f of list.split(', ')) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); } };
  // Neither the settings of who runs this, nor what an outer make or a git hook hands on.
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|MAKE|MFLAGS|GNUMAKEFLAGS|ONLY$|DRY$|BASE$)/.test(k))), GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' };
  const sh = (cmd, args, more) => spawnSync(cmd, args, { cwd: dir, encoding: 'utf8', env: { ...env, ...more } }), git = (line) => { const r = sh('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', ...line.split(' ')]); if (r.status !== 0) throw new Error(`git ${line}: ${r.stderr}`); return r.stdout.trim(); };
  try {
    if (sh('git', ['--version']).error || sh('make', ['--version']).error) console.log('left out: git or make is not installed here, so how changes are read and what the make targets run was not checked');
    else {
      for (const f of 'tools/test.mjs, test/list.mjs, Makefile'.split(', ')) put(f, read(f));
      for (const t of TESTS) put(t.run[0], `console.log('ran ${nameOf(t)}');\n`);
      put('src/kept.js, src/edited.js, src/gone.js, src/lost.js, src/before.js, src/elsewhere.js', 'export const a = 1;\n'); put('.gitignore', 'ignored/\n');
      git('init -q'); git('symbolic-ref HEAD refs/heads/master'); git('add .'); git('commit -q -m one');
      const make = (args, more) => { const r = sh('make', args.split(' '), more); return { ...r, ran: [...r.stdout.matchAll(/^ran (.+)$/gm)].map((m) => m[1]).join() }; }, all = TESTS.map(nameOf).join();
      const idle = make('test-changed');
      check(idle.status === 0 && !idle.ran && /Nothing has changed since master .*make test/s.test(idle.stdout), `changes: on master with nothing changed make test-changed runs nothing and says what to do${idle.ran ? `. It ran ${idle.ran}` : ''}`);

      git('checkout -q -b work'); put('src/startCard.js', '1'); git('rm -q src/gone.js'); git('mv src/before.js src/after.js'); git('add .'); git('commit -q -m two');
      git('checkout -q master'); put('src/elsewhere.js', '2'); git('add .'); git('commit -q -m three'); git('checkout -q work');
      put('src/edited.js', '2'); fs.rmSync(path.join(dir, 'src/lost.js')); put('src/added.js', '1'); git('add src/added.js'); put('src/new one é.js, ignored/x.js', '1');
      const told = (base) => changesSince(base, dir).changes.map((c) => `${c.how} ${c.file}`).sort().join(', '), open = 'changed src/edited.js, deleted src/lost.js, new src/added.js, new src/new one é.js', every = 'changed src/edited.js, deleted src/before.js, deleted src/gone.js, deleted src/lost.js, new src/added.js, new src/after.js, new src/new one é.js, new src/startCard.js';
      const branch = told(''), since = told('HEAD'); git('update-ref refs/remotes/origin/master HEAD'); const origin = told(''); git('update-ref -d refs/remotes/origin/master');
      check(branch === every, `changes: ${branch === every ? 'all that a branch committed, edited, added, deleted and renamed is seen, and neither what master did since nor what git ignores' : `a branch should show "${every}" and shows "${branch}". See changesSince in tools/test.mjs`}`);
      check(since === open && origin === open, `changes: ${since === open && origin === open ? 'with BASE=HEAD, or where origin/master is that far, only what is not committed is left' : `with BASE=HEAD there should be "${open}" and is "${since}", with origin/master at the same commit "${origin}"`}`);

      git('add .'); git('commit -q -m four'); put('src/startCard.js', '2');
      const page = TESTS.filter((t) => t.category === 'page').map(nameOf).join(), picked = make('test-changed BASE=HEAD'), dry = make('test-changed BASE=HEAD DRY=1'), wide = make('test-changed DRY=1');
      check(picked.status === 0 && picked.ran === page && dry.status === 0 && !dry.ran && /Picked/.test(dry.stdout) && /All tests, because of/.test(wide.stdout) && !wide.ran, `make test-changed: runs what the changes pick (${picked.ran}), with BASE since that commit, and with DRY=1 only says it${dry.ran || wide.ran ? `. It ran ${dry.ran || wide.ran}` : ''}`);
      const full = make('test'), left = make('test', { DRY: '1', ONLY: 'touch' }), none = make('test DRY=1'), zero = make('test DRY=0 ONLY=touch,startCard');
      check(full.status === 0 && full.ran === all && left.ran === all, `make test: runs all ${TESTS.length} tests in the order of the list, also where the environment holds a DRY or an ONLY${full.ran === all && left.ran === all ? '' : `. It ran "${full.ran}", and with those "${left.ran}"`}`);
      check(none.status === 0 && !none.ran && zero.ran === 'touch,startCard', `make test: DRY=1 runs nothing, DRY=0 is not dry, and ONLY runs the tests it names${!none.ran && zero.ran === 'touch,startCard' ? '' : `. DRY=1 ran "${none.ran}", and DRY=0 with ONLY=touch,startCard "${zero.ran}"`}`);
      put('test/touch.test.mjs', 'process.exit(1);'); const bad = make('test ONLY=page');
      check(bad.status !== 0 && bad.ran === 'trailForm,startCard' && /Failed: touch/.test(bad.stdout), `make test: with a test that fails it runs the others too, names it, and ends with an exit code that is not 0 (${bad.status})`);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// The runner, with tests made up here: it goes on after a failure, and what it started ends with it.
{
  const code = (tests) => `import { run } from ${JSON.stringify(new URL('../tools/test.mjs', import.meta.url).href)}; process.exitCode = await run(${JSON.stringify(tests.map(([name, script]) => ({ name, seconds: 1, run: ['-e', script] })))});`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code([['one', 'process.exit(3)'], ['two', 'console.log("two ran")'], ['three', 'process.kill(process.pid, "SIGKILL")']])], { encoding: 'utf8' });
  check(r.status === 1 && /two ran/.test(r.stdout) && /1 of 3 test files passed/.test(r.stdout) && /one \(3\), three \(SIGKILL\)/.test(r.stdout) && /ONLY=one,three/.test(r.stdout), `runner: after a test that failed the others still run, and the end names those that failed, how to run them again, and gives the exit code 1 (it gave ${r.status})`);
  const none = spawnSync(process.execPath, [path.join(ROOT, 'tools/test.mjs'), '--only', 'tools,nope'], { encoding: 'utf8' });
  check(none.status === 2 && /"nope"/.test(none.stderr) && /Categories: driving/.test(none.stderr) && !none.stdout, 'runner: with a name it does not know it runs nothing, and says which names there are');
  if (process.platform !== 'win32') {
    // A test that has started a process of its own, and neither listens to being asked to stop. The runner is told what Ctrl-C and Ctrl-\ tell it: these keys do not reach the test itself.
    const deaf = 'for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => {}); setInterval(() => {}, 1000);', script = `${deaf} const { spawn } = require("node:child_process"); const c = spawn(process.execPath, ["-e", ${JSON.stringify(`${deaf} console.log("up");`)}], { stdio: ["ignore", "pipe", "ignore"] }); c.stdout.once("data", () => console.log("pids", process.pid, c.pid));`;
    const lives = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } }, wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    for (const [key, signal] of [['Ctrl-C', 'SIGINT'], ['Ctrl-\\', 'SIGQUIT']]) {
      const p = spawn(process.execPath, ['--input-type=module', '-e', code([['deaf', script], ['next', 'console.log("next ran")']])], { stdio: ['ignore', 'pipe', 'inherit'] }); let said = '', pids = [];
      p.stdout.on('data', (d) => { said += d; const m = /pids (\d+) (\d+)/.exec(said); if (m && !pids.length) { pids = [Number(m[1]), Number(m[2])]; p.kill(signal); } });
      const exit = await new Promise((done) => p.on('exit', (c, s) => done(c ?? s)));
      for (let i = 0; i < 40 && pids.some(lives); i++) await wait(50);
      const left = pids.filter(lives); for (const pid of left) process.kill(pid, 'SIGKILL');
      check(exit === 130 && pids.length === 2 && !left.length && !/next ran/.test(said), left.length ? `runner: stopped with ${key}, it leaves ${left.length} process${left.length === 1 ? '' : 'es'} of its test running` : `runner: stopped with ${key}, it ends the test and what that had started, and runs no more (exit code ${exit})`);
    }
    // Ctrl-Z, and fg after it: a test that prints all the time falls silent, and goes on.
    const p = spawn(process.execPath, ['--input-type=module', '-e', code([['ticking', 'setInterval(() => console.log("tick"), 20)']])], { stdio: ['ignore', 'pipe', 'inherit'] }); let ticks = 0;
    p.stdout.on('data', (d) => { ticks += String(d).split('tick\n').length - 1; });
    const more = async () => { const n = ticks; for (let i = 0; i < 100 && ticks < n + 5; i++) await wait(50); return ticks >= n + 5; };
    const began = await more(); p.kill('SIGTSTP'); await wait(400); const n = ticks; await wait(400); const held = ticks === n; p.kill('SIGCONT'); const on = await more(); p.kill('SIGTERM'); await new Promise((done) => (p.exitCode ?? p.signalCode) === null ? p.on('exit', done) : done());
    check(began && held && on, `runner: Ctrl-Z ${held ? 'holds the test too' : 'holds the runner, and the test goes on without it'}, and fg ${on ? 'lets it go on' : 'does not wake it'}`);
  }
}
