// Checks the start card: which choices wait to be loaded, the words of its main button and of its rows, the address a
// choice is loaded at, when a load goes straight to the wheel and when the card stays up instead, and, read as text, that the page hands the card what it reads and has every element that the
// card, the game mods and the game server's parts reach for.
// Run: node test/startCard.test.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { WORLD, first, trackOf, aboutTrack, listName, theName, kitLine, modNames, waiting, mainWords, addressOf, companyWords, MARK, MARK_LASTS, markOf, marked, staysFor } from '../src/startCard.js';
import { KITS, kitText, parseKit } from '../src/upgrades.js';
import { STOCK } from '../src/physics/config.js';
import { ROOT } from '../tools/labs.mjs';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const text = (file) => fs.readFile(path.join(ROOT, file), 'utf8');
const list = async (file) => (await import(`../${file}`)).default;

// The names come from the lists the game has: the labs, the vehicles with the stock truck first (as garage.js lists them), and the mods.
const labs = await list('labs/index.js'), vehicles = [{ id: 'stock', name: STOCK.name, tip: STOCK.tip }, ...await list('vehicles/index.js')], mods = await list('mods/index.js');
const known = { tracks: [WORLD, ...labs.map((l) => ({ ...l, kind: 'lab' })), { id: 'shared:QUARRY', kind: 'shared', name: 'Quarry steps', by: 'Marta' }], vehicles, mods };
const trail = kitText(KITS.find((k) => k.id === 'trail').pick), rock = kitText(KITS.find((k) => k.id === 'rock').pick), at = { track: 'steps', car: 'stock', kit: '', mods: [] }, pick = (patch) => ({ ...at, ...patch });

// The main button says what it will do.
{
  const cases = [
    [at, pick({}), 'Drive'],
    [at, pick({ track: 'climbs' }), 'Load Climbs and drive'],
    [at, pick({ track: '' }), 'Load the open world and drive'],
    [at, pick({ track: 'shared:QUARRY' }), 'Load Quarry steps and drive'],
    [at, pick({ track: 'not-in-the-list' }), 'Load the track and drive'],
    [at, pick({ car: 'swb' }), 'Load the short wheelbase and drive'],
    [at, pick({ car: 'truck-model' }), 'Load the Low Range from a model and drive'],
    [pick({ car: 'swb' }), at, 'Load the Low Range and drive'],
    [at, pick({ kit: trail }), 'Fit the Trail kit and drive'],
    [at, pick({ kit: rock }), 'Fit the Rock crawler kit and drive'],
    [at, pick({ kit: 'tyres-33' }), 'Fit the upgrades and drive'],
    [pick({ kit: trail }), pick({ kit: 'lift-5.tyres-33' }), 'Fit the upgrades and drive'],
    [pick({ kit: trail }), at, 'Take the upgrades off and drive'],
    [pick({ car: 'swb', kit: trail }), pick({ car: 'swb' }), 'Take the upgrades off and drive'],
    [at, pick({ car: 'swb', kit: trail }), 'Load the short wheelbase and drive'],
    [pick({ kit: trail }), pick({ car: 'swb', kit: trail }), 'Load the short wheelbase and drive'],
    [pick({ car: 'swb', kit: trail }), at, 'Load the Low Range and drive'],
    [at, pick({ mods: ['challenges'] }), 'Load Challenges and drive'],
    [at, pick({ mods: ['horn', 'challenges'] }), 'Load Challenges and Horn and drive'],
    [pick({ mods: ['horn'] }), at, 'Load without game mods and drive'],
    [at, pick({ track: 'climbs', car: 'swb' }), 'Load both and drive'],
    [at, pick({ track: 'climbs', mods: ['horn'] }), 'Load both and drive'],
    [at, pick({ kit: trail, mods: ['horn'] }), 'Load both and drive'],
    [at, pick({ track: '', car: 'swb', kit: trail, mods: ['challenges'] }), 'Load all three and drive'],
  ];
  const wrong = cases.filter(([loaded, picked, words]) => mainWords(loaded, picked, known) !== words).map(([loaded, picked, words]) => `"${mainWords(loaded, picked, known)}" where it should say "${words}"`);
  check(!wrong.length, wrong.length ? `words: the main button says ${wrong.join(', ')}. See mainWords in src/startCard.js.` : `words: the main button says what it will do in each of ${cases.length} cases: "Drive" with nothing changed, the name of the one thing that was, what is fitted when only the upgrades were, "Load both and drive" and "Load all three and drive"`);
  // Upgrades alone do not name the vehicle, which stays the loaded one; with another vehicle the truck is one choice, and the vehicle names it.
  const kits = KITS.map((k) => [k.id, mainWords(at, pick({ kit: kitText(k.pick) }), known)]), named = kits.filter(([, words]) => /Low Range|Load/.test(words)).map(([id, words]) => `${id}: "${words}"`);
  check(kits.length === KITS.length && !named.length && kits[0][1] === 'Drive', named.length ? `words: with only the upgrades changed the main button names the vehicle or says "Load": ${named.join(', ')}. See fitWords in src/startCard.js.` : `words: each of the ${KITS.length} ready-made kits of src/upgrades.js, fitted to the loaded vehicle, is said by what is fitted: ${kits.slice(1).map(([, words]) => `"${words}"`).join(', ')}`);
  const unnamed = labs.filter((l) => mainWords(at, pick({ track: l.id }), known) !== (l.id === 'steps' ? 'Drive' : `Load ${l.name} and drive`)).map((l) => l.id);
  check(labs.length > 3 && !unnamed.length, unnamed.length ? `words: these labs of labs/index.js are not named by the main button: ${unnamed.join(', ')}` : `words: each of the ${labs.length} labs in labs/index.js is loaded by its name`);
  check(theName('Short wheelbase') === 'the short wheelbase' && theName('Low Range') === 'the Low Range' && theName('Low Range, from a model') === 'the Low Range from a model' && theName('Defender 90') === 'the Defender 90' && theName('') === 'the truck',
    'words: a vehicle that is named by what it is loses its capital in a sentence, one with a name of its own keeps it, and one without a name is "the truck"');
}

// What waits to be loaded.
{
  const rows = (picked, loaded = at) => waiting(loaded, picked).join();
  check(rows(pick({})) === '' && rows(pick({ track: 'climbs' })) === 'track' && rows(pick({ car: 'swb' })) === 'truck' && rows(pick({ kit: trail })) === 'truck' && rows(pick({ car: 'swb', kit: trail })) === 'truck' && rows(pick({ mods: ['horn'] })) === 'mods'
    && rows(pick({ mods: ['horn'], kit: trail, track: '' })) === 'track,truck,mods', 'waiting: a track, a vehicle or its upgrades, and the mods each make their row wait, and the rows come in the order of the card');
  check(rows(pick({ mods: ['challenges', 'horn'] }), pick({ mods: ['horn', 'challenges'] })) === '' && rows(pick({ mods: ['horn'] }), pick({ mods: ['horn', 'challenges'] })) === 'mods', 'waiting: the same mods in another order are the same choice, as an address may name them in any order');
  const loaded = pick({ mods: ['horn'] }), before = JSON.stringify(loaded); waiting(loaded, pick({ mods: ['challenges', 'horn'] }));
  check(JSON.stringify(loaded) === before, 'waiting: asking changes nothing in the choices it is asked about');
}

// The address of a choice means what main.js reads from it: lab, car, kit, mods, game, track and edit.
{
  const read = (hash) => { const q = new URLSearchParams(hash); return `${q.get('lab') || ''}|${q.get('track') || ''}|${q.get('game') || ''}|${q.get('car') || ''}|${q.get('kit') || ''}|${q.get('mods') || ''}|${q.has('edit')}`; };
  const all = addressOf({ track: 'steps', car: 'swb', kit: trail, mods: ['challenges', 'horn'] });
  check(all === `lab=steps&car=swb&kit=${trail}&mods=challenges,horn` && read(all) === `steps|||swb|${trail}|challenges,horn|false` && addressOf(at) === 'lab=steps' && addressOf(pick({ track: '' })) === '' && addressOf(pick({ track: '', car: 'swb' })) === 'car=swb',
    `address: a choice is loaded at #${all}; the stock truck, no upgrades and no mods are left out, and the open world has no name`);
  check(addressOf(pick({ track: 'shared:K7WQ3M', car: 'swb' })) === 'track=K7WQ3M&car=swb' && addressOf(pick({ car: 'swb', kit: trail, mods: ['horn'] }), { game: 'KXT4QP' }) === `game=KXT4QP&car=swb&kit=${trail}` && addressOf(at, { edit: true }) === 'lab=steps&edit' && read(addressOf(at, { edit: true })).endsWith('true'),
    'address: a player\'s track is named by track=, an online game keeps its own track and mods and takes the vehicle along, and "edit" opens the editor');
  check(kitText(parseKit(new URLSearchParams(all).get('kit'))) === trail, 'address: the upgrades come back from it as they went in');
}

// One press: the main button leaves a mark, the page loads itself again, and the driver is at the wheel. The card stays up when there is something to read first.
{
  const now = 1.8e12, to = addressOf(pick({ track: 'climbs', car: 'swb', mods: ['challenges'] })), mark = markOf(to, now);
  check(marked(mark, to, now + 900) && marked(markOf('', now), '', now) && marked(markOf(addressOf(pick({ car: 'swb' }), { game: 'KXT4QP' }), now), 'game=KXT4QP&car=swb', now + 2000),
    `mark: the mark that the main button leaves counts for the address it was left for, a moment later: #${to}, the open world with the stock truck, and an online game with another vehicle`);
  check(!marked(mark, 'lab=climbs&car=swb', now + 900) && !marked(mark, `${to}&edit`, now + 900) && !marked(mark, '', now + 900) && !marked(mark, to, now + MARK_LASTS) && !marked(mark, to, now - 1) && MARK_LASTS >= 30e3 && MARK_LASTS <= 300e3,
    `mark: it says nothing at another address (a link opened in the same tab, the editor), nor ${MARK_LASTS / 1000} s later (a tab the browser brought back), nor from a clock that went back`);
  check(!marked(null, to, now) && !marked('', to, now) && !marked('yes', to, now) && !marked('null', to, now) && !marked(JSON.stringify({ to }), to, now) && !marked(JSON.stringify({ at: now }), to, now) && !marked('{', to, now),
    'mark: no mark, an empty one and anything that is not one say nothing: the card comes up');

  // Each case: what the page is like when it is loaded, and why the card stays up, '' for straight to the wheel. The texts are what the game says there.
  const yes = { asked: true }, game = { asked: true, game: true };
  const cases = [
    ['a link, a bookmark, "Copy link" or a reload by hand', {}, 'link'],
    ['a link to a track that is not there', { notes: ['No lab track is called "nope". Pick one under Track. The open world is loaded instead.'] }, 'link'],
    ['a link into an online game that took the driver in', { game: true, line: 'welcome' }, 'link'],
    ['the main button, and all is well', yes, ''],
    ['the main button, with nothing said and no game', { ...yes, notes: [], said: null, game: false, line: '' }, ''],
    ['a track that could not be loaded', { ...yes, notes: ['No lab track is called "nope". The open world is loaded instead.'] }, 'loading'],
    ['a player\'s track that is gone', { ...yes, notes: ['This track is no longer shared. The open world is loaded instead: pick another under Track.'] }, 'loading'],
    ['a game that has ended', { ...yes, notes: ['There is no game with this code. You are driving alone: make or join a game under Company.'] }, 'loading'],
    ['a game mod that is not available', { ...yes, notes: ['The game mod "nope" is not available here, so it is off, and you can drive without it.'] }, 'loading'],
    ['a game mod that could not be loaded, or stopped with an error', { ...yes, notes: ['Challenges hit an error and was switched off. You can keep driving.'] }, 'loading'],
    ['a vehicle that is not there', { ...yes, notes: ['No vehicle is called "nope". The stock truck is loaded instead.'] }, 'loading'],
    ['upgrades that could not be fitted', { ...yes, notes: ['37 inch tyres need a lift of 10 cm. The vehicle is loaded without upgrades.'] }, 'loading'],
    ['a model that could not be drawn', { ...yes, notes: ['The model could not be loaded. The truck is drawn from the built-in shapes instead.'] }, 'loading'],
    ['a simulator that stopped', { ...yes, failed: true }, 'stopped'],
    ['signing in that did not work', { ...yes, said: { text: 'You were not signed in. To try again, open Track, My tracks.', wrong: true } }, 'note'],
    ['a line to the server that dropped', { ...yes, said: { text: 'The line to the server dropped. Trying again every few seconds.', wrong: true } }, 'note'],
    ['what the game server says to everyone', { ...yes, said: { text: 'The server is restarted at 22:00.' } }, ''],
    ['whose track a player\'s track is', { ...yes, said: { text: 'Quarry steps, by Marta. Drive it alone, or make a game on it under Company.', wrong: false } }, ''],
    ['an online game that took the driver in', { ...game, line: 'welcome' }, ''],
    ['an online game that took the driver in, on a server that says something to everyone', { ...game, line: 'welcome', said: { text: 'The server is restarted at 22:00.' } }, ''],
    ['an online game that is full', { ...game, line: 'full' }, 'game'],
    ['an online game that has ended', { ...game, line: 'gone' }, 'game'],
    ['an online game on a server that does not have the vehicle', { ...game, line: 'vehicle' }, 'game'],
    ['an online game on a server that is full just now', { ...game, line: 'busy' }, 'game'],
    ['an online game whose line dropped', { ...game, line: 'down' }, 'game'],
    ['an online game whose line has not said a word yet', game, 'game'],
  ];
  const wrong = cases.filter(([, page, why]) => staysFor(page) !== why).map(([name, page, why]) => `${name}: "${staysFor(page)}" where it should be "${why}"`);
  const stay = cases.filter(([, , why]) => why).length;
  check(!wrong.length && staysFor() === 'link', wrong.length ? `one press: staysFor in src/startCard.js is wrong for ${wrong.join('; ')}` : `one press: of ${cases.length} cases the card stays up in ${stay}, each with something to read first or not asked for by the main button (${cases.filter(([, , why]) => why).map(([name]) => name).join('; ')}), and the driver goes straight to the wheel in ${cases.length - stay} (${cases.filter(([, , why]) => !why).map(([name]) => name).join('; ')})`);

  // Read as text: who leaves the mark, who takes it, and when the page goes to the wheel.
  const card = await text('src/startCard.js'), main = await text('src/main.js'), others = (await Promise.all(['src/onlineCard.js', 'src/editor/labs.js', 'src/workshop.js'].map(text))).join('\n');
  const load = (/\n\s*load: async \(pick\) => \{([^\n]*)\},\n/.exec(main) || ['', ''])[1], steps = ['editor.flush()', 'location.hash = addressOf(pick', 'card.depart()', 'location.reload()'].map((x) => load.indexOf(x));
  check(steps.every((i, n) => i >= 0 && (n === 0 || i > steps[n - 1])) && main.split('card.depart()').length === 2 && !/depart\(|sessionStorage|MARK\b/.test(others) && /sessionStorage\.getItem\(MARK\);\s*sessionStorage\.removeItem\(MARK\)/.test(card) && MARK.startsWith('low-range-'),
    'one press: read as text, only what the main button does (load in src/main.js) leaves the mark, once the address is the choice\'s and just before the page loads again; the new lab\'s form, the editor and the game server\'s buttons leave none; and src/startCard.js takes the mark away as it reads it');
  const at = (x) => main.indexOf(x), arrive = at('card.arrive(');
  check(arrive > at('mods.start({') && arrive > at("if (route.has('edit')) openEditor();") && at("if (route.has('edit')) openEditor();") > 0 && arrive > at('if (card.asked)') && at('if (card.asked)') > 0 && main.split('card.arrive(').length === 2 && /if \(this\.asked\) this\.refresh\(\); else this\._ready\(\);/.test(card),
    'one press: read as text, the page decides at the end of its start, with the game mods started while the card was still up as after any other load, and after the editor that "edit" in the address opens; without the mark the card is ready as soon as the world is built');
}

// The rows.
{
  check(kitLine('') === 'Stock' && kitLine(trail) === 'Trail kit: lift +5 cm, long travel dampers, 33 inch tyres' && kitLine('tyres-33') === '33 inch tyres' && kitLine('lift-5.bars-off') === 'Lift +5 cm, anti-roll bars disconnected' && kitLine('nonsense') === 'Stock'
    && kitLine(rock) === 'Rock crawler kit: lift +10 cm, soft springs, long travel dampers, anti-roll bars disconnected, 37 inch tyres, spacers +5 cm a side, 4.88 axle gears', `truck: the upgrades read as a line, a ready-made kit by its name: "${kitLine(trail)}"`);
  const steps = trackOf('steps', known.tracks), bare = { kind: 'lab', name: 'Logs', tip: '', size: 96, cell: 0.25, starts: 0 };
  check(first(steps.tip) === 'One square step per lane, 20 to 50 cm, on rock.' && first('No full stop') === 'No full stop' && first('') === '' && first('A 0.25 m grid. More.') === 'A 0.25 m grid.' && aboutTrack(steps) === first(steps.tip) && aboutTrack(WORLD) === WORLD.tip
    && aboutTrack(bare) === '96 m pad on a 0.25 m grid, no start yet' && aboutTrack({ ...bare, starts: 2 }) === '96 m pad on a 0.25 m grid' && aboutTrack(trackOf('shared:QUARRY', known.tracks)) === 'by Marta' && trackOf('', []).name === 'Open world' && trackOf('gone', known.tracks).name === '',
    'track: a row shows the first sentence of a tip, a lab without one its pad and grid, and a player\'s track its maker');
  check(modNames(['horn', 'challenges'], mods).join() === 'Challenges,Horn' && modNames([], mods).length === 0, 'mods: the mods that are on are named in the order they are offered in');
  const alone = companyWords({}), two = companyWords({ names: ['Ola', 'Driver 412'] }), one = companyWords({ names: ['Ola'] }), lost = companyWords({ text: 'The line to the server dropped. Trying again every few seconds.', problem: true }), quiet = companyWords({ text: 'Nobody else is on this track yet. Open this address in another window.' });
  const game = companyWords({ game: 'KXT4QP', names: ['Ola', 'Driver 412'] }), empty = companyWords({ game: 'KXT4QP', text: 'Nobody else is here yet. Send a friend the link.' });
  check(alone.value === 'Alone' && alone.sub === '' && two.value === '2 others here' && two.sub === 'Ola, Driver 412' && one.value === '1 other here' && lost.value === 'Alone' && lost.sub === 'The line to the server dropped.' && quiet.sub === ''
    && game.value === 'Game KXT4QP' && game.sub === '3 drivers. With you: Ola, Driver 412.' && empty.sub === 'Nobody else is here yet. Send a friend the link.', 'company: "Alone", "2 others here" with their names, the first sentence of what went wrong with the line, and in an online game its code and who is in it');
  const dropped = companyWords({ game: 'KXT4QP', text: 'The line to the server dropped. Trying again every few seconds.', problem: true });
  check(game.who === 'With you: Ola, Driver 412.' && two.who === 'With you: Ola, Driver 412.' && empty.who === 'Nobody else is here yet. Send a friend the link.' && alone.who === '' && lost.who === 'The line to the server dropped. Trying again every few seconds.'
    && dropped.value === 'Game KXT4QP' && dropped.sub === 'The line to the server dropped.' && companyWords({ game: 'KXT4QP', names: ['Ola'] }).sub === '2 drivers. With you: Ola.',
    'company: the sheet says who is here in the same words as the row, in full where the row has only the first sentence');
  check(aboutTrack({ kind: 'shared', name: 'Quarry steps', by: 'Marta', plays: 31, tip: 'Three ledges.' }) === 'by Marta, 31 games' && aboutTrack({ kind: 'shared', name: 'Hairpins', by: 'Ola', plays: 1 }) === 'by Ola, 1 game' && aboutTrack({ kind: 'shared', name: 'New', by: 'Ines', plays: 0 }) === 'by Ines, 0 games'
    && aboutTrack({ kind: 'shared', name: 'Mud', mine: true, state: 'shared by link', by: 'Driver 169' }) === 'Yours, shared by link' && aboutTrack({ kind: 'shared', name: 'Old', tip: 'A ford.' }) === 'A ford.',
    'track: a player\'s track says who made it and how many games were played on it, and one of your own how it is shared');
  check(listName({ kind: 'lab', name: 'Ridge run', trail: true }) === 'Trail: Ridge run' && listName({ kind: 'lab', name: 'Steps' }) === 'Steps' && listName(WORLD) === WORLD.name && mainWords(at, pick({ track: 'ridge' }), { tracks: [{ id: 'ridge', name: 'Ridge run', trail: true }] }) === 'Load Ridge run and drive', 'track: the list says "Trail: Ridge run" of a trail map, and the main button its name alone');
}

// The page, read as text: it cannot be run under Node. What is at the top of an object that is written out in a file, as test/mods.test.mjs reads it.
const namesIn = (code, opener) => {
  const from = code.indexOf(opener), names = [];
  if (from < 0) return names;
  let depth = 0, item = '';
  for (const ch of code.slice(from + opener.length).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, '')) {
    if (depth === 0 && (ch === ',' || ch === '}')) { const m = /^\s*(?:get\s+|async\s+)?([A-Za-z_$][\w$]*)\s*(?:[:(]|$)/.exec(item); if (m) names.push(m[1]); item = ''; if (ch === '}') break; continue; }
    if ('({['.includes(ch)) depth++; else if (')}]'.includes(ch)) depth--;
    item += ch;
  }
  return names;
};
{
  const card = await text('src/startCard.js'), main = await text('src/main.js'), html = await text('index.html');
  // What the card reads of the page is what main.js hands it: what is known early in "about", for the rows while the page loads, and the rest in card.begin({ ... }).
  const reads = [...new Set([...card.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '').matchAll(/\bpage\.([A-Za-z_$][\w$]*)/g)].map((m) => m[1]))], handed = [...namesIn(main, 'const about = {'), ...namesIn(main, 'card.begin({')].filter((n, i, all) => all.indexOf(n) === i), lost = reads.filter((n) => !handed.includes(n)), idle = handed.filter((n) => !reads.includes(n));
  check(main.includes('new StartCard()') && main.includes('card.expect(about)') && main.includes('...about') && reads.length > 20 && !lost.length && !idle.length, lost.length || idle.length ? `page: read as text, ${[lost.length ? `"about" and card.begin({ ... }) in src/main.js do not hand over ${lost.join(', ')}, which src/startCard.js reads of the page` : '', idle.length ? `they hand over ${idle.join(', ')}, which src/startCard.js never reads` : ''].filter(Boolean).join(', and ')}. Hand the card each name it reads and no other; begin in src/startCard.js lists them.`
    : `page: read as text, src/main.js makes the card and hands it, in "about" while the page loads and in card.begin({ ... }) afterwards, the ${reads.length} names that src/startCard.js reads of the page, and no other`);

  // Once card.begin is called the main button can be pressed, and a press needs what boot sets up further down. So boot itself (two spaces in) may not wait for anything until it says "One press".
  const from = main.indexOf('  card.begin({'), upTo = main.indexOf('  // One press:'), waits = from > 0 && upTo > from ? main.slice(from, upTo).split('\n').filter((l) => /^ {2}\S/.test(l) && /\bawait\b/.test(l) && !/\basync\b/.test(l)).map((l) => l.trim().slice(0, 80)) : ['card.begin or the comment "One press" is not where this check looks for it'];
  check(!waits.length, waits.length ? `page: read as text, src/main.js waits after it has switched the main button on, and Drive pressed meanwhile stops the page: ${waits.join('; ')}. Wait before card.begin.` : 'page: read as text, src/main.js waits for nothing between switching the main button on and having set up all that it needs');
  // The New trail form is made with the lab list's own ways to keep and to open a lab, and the lists say what a trail map is. test/trailForm.test.mjs presses the form's buttons.
  const made = /new TrailForm\(card, \{[^\n]*\bkeep: keepLab\b[^\n]*\bopenLab\(id, true\)/.test(main), listed = /class: 'opt-name' \}, listName\(t\)/.test(card);
  check(made && listed, `page: read as text, ${made ? '' : 'src/main.js does not make the New trail form with keepLab and openLab, so the button does nothing. '}${listed ? '' : 'option in src/startCard.js does not write a name with listName, so the Track sheet does not say which labs are trail maps. '}${made && listed ? 'src/main.js makes the New trail form, which keeps a trail as every lab is kept and opens its editor, and the lists write a name with listName' : ''}`);
  // A new lab, too, is there once it is written: Cancel is shut for as long, and open again when nothing came of it. What was said of a missing name goes when one is typed.
  const labForm = card.slice(card.indexOf("$('lab-cancel').addEventListener"), card.indexOf('_company() {')), shut = /this\.leave\(\);\s*try \{ await page\.makeLab/.test(labForm) && /catch \(err\)[^\n]*this\.leave\(false\)/.test(labForm), goes = /form\.addEventListener\('input', \(\) => this\.settle\(\)\)/.test(labForm);
  check(shut && goes, shut && goes ? 'page: read as text, the New lab form cannot be left while its lab is written, and a message goes once something is typed' : `page: the New lab form in src/startCard.js ${shut ? '' : 'can be cancelled while its lab is written, and the lab is kept and opened all the same (leave)'}${!shut && !goes ? ', and it ' : ''}${goes ? '' : 'goes on saying that a name is missing after one was typed (settle)'}`);

  // Every element that the page's modules reach for by its id is in index.html, once.
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]), twice = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))], gone = [];
  for (const file of ['src/main.js', 'src/startCard.js', 'src/trailForm.js', 'src/onlineCard.js', 'src/hud.js', 'src/editor/editor.js']) {
    const code = await text(file);
    for (const m of code.matchAll(/\$\('([\w-]+)'\)|\[((?:'[\w-]+',\s*)+'[\w-]+')\]\.map\(\$\)/g)) for (const id of m[1] ? [m[1]] : m[2].split(',').map((x) => x.trim().slice(1, -1))) if (!ids.includes(id) && !gone.includes(`${id} (${file})`)) gone.push(`${id} (${file})`);
  }
  check(ids.length > 150 && !twice.length && !gone.length, twice.length ? `page: index.html has these ids more than once: ${twice.join(', ')}. Give each element an id of its own.` : gone.length ? `page: these elements are asked for by id and are not in index.html: ${gone.join(', ')}. Put each back, or take the line that asks for it out.`
    : `page: read as text, every element that src/main.js, src/startCard.js, src/trailForm.js, src/onlineCard.js, src/hud.js and src/editor/editor.js ask for by id is in index.html, and none of its ${ids.length} ids is there twice`);

  // What the game mods count on (src/modHost.js): #card to put their layer before, and #mods-cards for their section, which stands in the Game mods sheet.
  const sheet = (/<section id="sheet"[\s\S]*?<\/section>/.exec(html) || [''])[0], host = await text('src/modHost.js');
  check(ids.includes('card') && sheet.includes('id="mods-cards"') && sheet.includes('id="pane-mods"') && /\.mod-card\b[^{]*\{/.test(html) && /\.mod-layer\s*\{[^}]*pointer-events:\s*none/.test(html) && host.includes("getElementById('card')") && host.includes("getElementById('mods-cards')"),
    'mods: the page has #card and, in the Game mods sheet, #mods-cards, where src/modHost.js puts each mod\'s section; .mod-card and .mod-layer keep their styles');

  // Each sheet a row or a button opens has its pane, and the old card's rows are gone.
  const opened = [...new Set([...html.matchAll(/data-sheet="([\w-]+)"/g)].map((m) => m[1]))], panes = opened.filter((n) => !ids.includes(`pane-${n}`)), old = ['lab-pick', 'lab-load', 'car-pick', 'lede', 'mods-list'].filter((id) => ids.includes(id));
  check(opened.length >= 5 && !panes.length && !old.length, panes.length ? `sheets: these sheets are opened by a row and have no pane in index.html: ${panes.join(', ')}` : old.length ? `sheets: these parts of the old card are still in index.html: ${old.join(', ')}` : `sheets: each of the ${opened.length} sheets a row or a button opens has its pane in index.html: ${opened.join(', ')}`);

  // Saving a track on the game server (src/onlineCard.js): what a proxy in front refuses in its own words, and a button pressed twice.
  globalThis.window ??= {}; const { OnlineCard, unanswered, ask } = await import('../src/onlineCard.js');
  const proxy = [[413, 2.7e6], [502, 2.7e6], [0, 2.7e6]].map((a) => unanswered(...a)), others2 = [unanswered(502, 90), unanswered(0, 90), unanswered(200, 90)], real = globalThis.fetch, sent = [];
  let through; try {
    globalThis.fetch = async () => new Response('', { status: 413 }); through = await ask('POST', 'tracks', { def: 'x'.repeat(2.7e6) }).catch((e) => e.message);
    globalThis.fetch = async (at, { body }) => { sent.push(body); await new Promise((r) => { setTimeout(r, 20); }); return Response.json({ id: 'T', name: 'Twice' }); };
    const lab = Object.assign(Object.create(OnlineCard.prototype), { page: { def: async () => ({ id: 'twice' }), driver: () => 'Ann' }, say() {}, _mine: async () => {} });
    await Promise.all([lab._save(), lab._save()]); const once = sent.length; await lab._save(); sent.push(once);
  } finally { globalThis.fetch = real; }
  check(proxy.every((t) => /The track has 2\.7 MB/.test(t) && /smaller pad, or shape less/.test(t)) && !/minute/.test(proxy[0]) && /in a minute/.test(proxy[1]) && through === proxy[0] && others2.every((t) => !/track/.test(t) && /try again/i.test(t)), `online: a track that a proxy in front refuses for its size is told so, and what to do ("${through}")`);
  check(sent.at(-1) === 1 && sent.length === 3, `online: "Save this track" pressed twice in a row sends the track once, and once more when it is pressed later (${sent.at(-1)}, then ${sent.length - 1})`);

  // The Truck row opens no sheet but the garage (src/workshop.js), which has the vehicles as a group above the kits, the card's main button and "Back".
  const garage = (/<section id="workshop"[\s\S]*?<\/section>/.exec(html) || [''])[0], shop = await text('src/workshop.js'), row = (/<button[^>]*id="row-truck"[^>]*>/.exec(html) || [''])[0];
  const parts = (/\[((?:'[\w-]+',\s*)+'[\w-]+')\]\.map\(\(n\) => \[n, \$\(n\)\]\)/.exec(shop) || ['', ''])[1].split(',').map((x) => x.trim().slice(1, -1)).filter(Boolean), absent = parts.filter((n) => !garage.includes(`data-ws="${n}"`));
  const interim = ['pane-truck', 'car-list', 'ws-open', 'kit-note'].filter((id) => ids.includes(id));
  check(parts.length >= 10 && !absent.length && garage.indexOf('data-ws="cars"') > 0 && garage.indexOf('data-ws="cars"') < garage.indexOf('data-ws="kits"') && />Back</.test(garage) && !/Fit and load|>Close</.test(garage),
    absent.length ? `garage: src/workshop.js asks for these parts, which the garage in index.html does not have: ${absent.join(', ')}. Give each an element with data-ws="<name>" in <section id="workshop">.` : `garage: read as text, the garage in index.html has the ${parts.length} parts that src/workshop.js asks for, the vehicles above the kits, and "Back" beside its main button`);
  check(row.includes('aria-controls="workshop"') && !row.includes('data-sheet') && !interim.length && card.includes("$('row-truck').addEventListener('click', () => this.garage())") && /words:\s*\(\)\s*=>\s*card\.words/.test(main) && /onTake:\s*\(\)\s*=>\s*card\.act\(\)/.test(main),
    interim.length ? `garage: these parts of the Truck sheet that stood in for the garage are still in index.html: ${interim.join(', ')}` : 'garage: the Truck row opens the garage and no sheet, and the garage\'s main button has the card\'s words (card.words) and does what the card\'s does (card.act)');
}
