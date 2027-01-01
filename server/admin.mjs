// For whoever runs the game server: look tracks over, take them down, turn switches, take a player off the record. It works on
// the server's files while the server runs. Run: node server/admin.mjs [command], with the server's DATA_DIR; without a command
// it says what there is.
import path from 'node:path';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { readConfig } from './config.mjs';
import { Store, SWITCHES } from './store.mjs';
import { ActivityStore } from './activityStore.mjs';
import { ROOM } from './api.mjs';
import { tuningCommand, FILE as TUNING } from './tuning.mjs';
import { clean } from '../src/online.js';

const HELP = `Tracks
  results <track>            the best results that stand in the tables of a track, each with its number; a lab goes by its id, for example steps
  strike <number>            take the player of that result out of all tables, for good
  queue                      tracks waiting for the library
  show <track>               one track: its facts, its reports
  file <track> [to]          write the track's lab file, to look at in the editor (Import)
  approve <track> <version>  put the version you looked at into the library; show and file say its number
  decline <track> <reason>   its maker sees the reason
  hide <track> <reason>      take a track down everywhere; its games end within half a minute
  unhide <track>
  reports                    open reports
  done <report>              a report is dealt with
  ban <track>                its maker may make nothing more here; their tracks are taken down
  room [n]                   how much room the tracks take, and the n that take the most (30 unless told)
  delete <track> [more]      delete tracks for good, with all their versions, which makes room. Hiding and banning do not
  delete <track> all         every track of its maker. To keep them out as well, ban them first
Players
  erase <player>             take a player off the record of activity, for good. The dashboard has the whole line to type
                             on the player's page. Their account and tracks stay
Server
  switch                     how the switches stand
  switch <name> <on|off>     games, uploads or contact
  notice [text]              a line for everyone on the start card; nothing takes it away
  tuning                     the numbers that can be changed, as how much damage a hit does, and which ones are
  tuning set <name> <number> change one. It counts for pages loaded from half a minute later on
  tuning reset [name]        have one as built in again, or all of them
  numbers [days]             games, drivers and tracks a day
  backup <file>              a copy of the whole file, safe while the server runs`;

const day = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
class Wrong extends Error {}

const PATIENCE = 15e3;           // ms to try while the server is writing. It never writes for long
const KNOWN = { a: 'known by an account', g: 'a browser that agreed to be recognised', v: 'one browser tab' };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const mega = (n) => `${(n / 1e6).toFixed(1)} MB`;
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * Take a player off the record of activity while the server goes on writing to it. store: for the account they may have.
 * file, days: where the record is and how long things stay in it.
 */
async function erase(store, id, { file, days, patience = PATIENCE }) {
  if (!/^[agv]:[\w.-]{1,70}$/.test(id)) throw new Wrong('Say whom: erase <player>. The dashboard has the whole line to type on the player\'s page; look there for the name or the time they played.');
  if (!await fs.stat(file).catch(() => null)) throw new Wrong(days ? `There is no record of activity at ${file}. Set DATA_DIR to the server's data folder, if that is another one. Otherwise nothing has been recorded yet, and there is nothing to erase.` : 'This server keeps no record of activity (ACTIVITY_DAYS is 0), so there is nothing to erase.');
  let record = null, was, gone;
  try {
    for (const end = Date.now() + patience; !gone;) try {
      record ??= new ActivityStore(file, { days, now: store.now });
      was = record.ask('player', { id });
      if (!was) throw new Wrong(`Nobody on record has the id ${id}. They were erased already, or were here more than ${many(days, 'day')} ago, or the id is not whole: copy it from the player's page in the dashboard.`);
      gone = record.erase(id);
    } catch (e) {
      if (![5, 6].includes((e.errcode ?? 0) & 255)) throw e;   // busy, locked
      if (Date.now() > end) throw new Wrong(`The record of activity, ${file}, is held by another program, so nothing was erased. Close whatever else has it open (only the server may), then try again.`);
      await sleep(100);
    }
    // What was erased stays in the journal beside the file until nobody reads from that any more.
    for (let i = 0; record.wipe && i < 30; i++) { await sleep(100); try { record._wipe(); } catch { break; } }
  } catch (e) {
    if (e instanceof Wrong || e.errcode === undefined) throw e;
    throw new Wrong(`The record of activity, ${file}, could not be changed, so nothing was erased. See that it is not damaged, that the disk is not full and that you may write to it, then try again. (${e.message})`);
  } finally { record?.close(); }
  const { player, visits, drives } = gone, account = player.startsWith('a:') && store.account(Number(player.slice(2).split('.')[0])), day2 = (ms) => day(ms).slice(0, 10);
  return [
    `Erased ${was.name ? `"${was.name}"` : 'a player without a name'}, ${KNOWN[player[0]]}, first seen ${day2(was.first)}, last seen ${day2(was.last)}${player === id ? '' : `. The id is ${player} by now`}.`,
    was.names.length > 1 && `Names they used: ${was.names.map((n) => n.name).join(', ')}.`,
    `Gone: ${many(visits, 'visit')} with ${many(drives, 'drive')}, and the timed runs, ways and events in them.`,
    'Still there: the games they made, without who made them, what others did in them, and their points in the tables of matches, without their name.',
    account && account.who === player.slice(2) && `Also their account, with ${many(store.tracksOf(account.id).length, 'track')}. The player deletes it in the game: My tracks, Delete my account. "ban <track>" keeps them out and takes their tracks down, but deletes nothing.`,
    player[0] === 'v' && 'Other visits of the same person cannot be found by this one. Look in the dashboard for the name they used.',
    'If they play here again, that goes on record again.',
    record.wipe && `What was erased may still be found in ${file}-wal for a while, for the server is reading. It is overwritten by itself, at the latest when a new version is put on the air.`,
  ].filter(Boolean).join('\n');
}

/** One command. Returns the text to print. record: { file, days }, the record of activity; only "erase" needs it. tuning: where tuning.json is; only "tuning" needs it, and nothing else. */
export async function admin(store, [what, ...rest], record = {}, tuning = '') {
  const wrong = (text) => { throw new Wrong(text); };
  const track = (id = rest[0] || '') => store.track(String(id).toUpperCase()) || wrong(`There is no track "${id}".`);
  const reason = () => clean(rest.slice(1).join(' '), 300) || wrong('Give a reason: the track\'s maker sees it.');
  const row = (t) => `${t.id}  ${t.name}  by ${t.author}  version ${t.version}`;
  switch (what) {
    case 'queue': return store.list("SELECT * FROM tracks WHERE listing = 'waiting' AND hidden = '' ORDER BY changed").map(row).join('\n') || 'No track is waiting.';
    case 'show': {
      const t = track(), v = store.version(t.id, t.version), f = JSON.parse(v.facts);
      return [row(t), t.tip, `sharing ${t.sharing}, listing ${t.listing}${t.listed ? `, version ${t.listed} is in the library` : ''}${t.hidden ? `, TAKEN DOWN: ${t.hidden}` : ''}, ${t.plays} games`,
        `${f.size} m pad, ${f.starts} starts, ${f.lanes} timed, ${f.trees} trees, ${f.pits} mud pits, costs ${f.cost} ms a second`, v.proof === null ? 'not yet driven to a finish by its maker' : `driven by its maker in ${v.proof} s (${v.proof_car})`, v.mods ? `measured for the game mods ${Object.keys(JSON.parse(v.mods)).join(', ') || 'with nothing found'}` : v.mods_by ? 'could not be measured for the game mods: see the server\'s log' : 'not yet measured for the game mods: that is done once it is sent in',
        ...store.list('SELECT * FROM reports WHERE track = ? ORDER BY made DESC LIMIT 20', t.id).map((r) => `report ${r.id}${r.done ? ' (done)' : ''}, ${day(r.made)}: ${r.why}. ${r.said}`)].filter(Boolean).join('\n');
    }
    case 'file': { const t = track(), to = rest[1] || `${t.id}.json`; await fs.writeFile(to, store.version(t.id, t.version).def); return `Version ${t.version} is in ${to}. To look at it: L, then Import, in the simulator.`; }
    case 'approve': {
      const t = track(), seen = Number(rest[1]);
      if (!Number.isInteger(seen) || seen < 1) wrong(`Say which version you looked at, for example: approve ${t.id} 1. "show" and "file" tell its number.`);
      if (t.listing !== 'waiting' || t.hidden) wrong('This track is not waiting. If its maker changed it since, they have to send it in again.');
      // The maker may have changed it and sent it in again since it was looked at, even between the line above and this one.
      if (!store.run("UPDATE tracks SET listing = 'approved', listed = version, note = '' WHERE id = ? AND version = ? AND listing = 'waiting' AND hidden = ''", t.id, seen).changes) wrong(`Version ${seen} is not the one that waits: its maker has sent in version ${store.track(t.id)?.version ?? 'none'}. Look at that one first.`);
      return `Version ${seen} of "${t.name}" is in the library.`;
    }
    case 'decline': { const t = track(), why = reason(); if (t.listing !== 'waiting') wrong('This track is not waiting.'); store.run("UPDATE tracks SET listing = 'declined', note = ? WHERE id = ?", why, t.id); return `Declined "${t.name}".`; }
    case 'hide': { const t = track(), why = reason(); store.run('UPDATE tracks SET hidden = ? WHERE id = ?', why, t.id); return `"${t.name}" is taken down.`; }
    case 'unhide': { const t = track(); store.run("UPDATE tracks SET hidden = '' WHERE id = ?", t.id); return `"${t.name}" is back.`; }
    case 'reports': return store.list('SELECT r.*, t.name FROM reports r JOIN tracks t ON t.id = r.track WHERE done = 0 ORDER BY made').map((r) => `${r.id}  ${day(r.made)}  ${r.track}  ${r.name}: ${r.why}. ${r.said}`).join('\n') || 'No open reports.';
    case 'results': {
      const id = String(rest[0] || ''), t = store.track(id.toUpperCase());
      if (!id) wrong('Say which track, for example: results steps, or results <track> with the ten letters of a track that players share.');
      const rows = store.list('SELECT id, key, value FROM modkeeps WHERE track = ? AND account IS NOT NULL ORDER BY key, id', t ? `shared:${t.id}` : `lab:${id.toLowerCase()}`).map((r) => ({ ...r, value: JSON.parse(r.value) }));
      return rows.sort((a, b) => a.key.localeCompare(b.key) || (a.value?.total ?? 0) - (b.value?.total ?? 0)).map((r) => `${String(r.id).padStart(6)}  ${r.key}  ${r.value?.name ?? 'no name'}  ${r.value?.total ?? ''}`).join('\n') || `No results are kept for "${id}".`;
    }
    case 'strike': {
      const r = store.get('SELECT account, value FROM modkeeps WHERE id = ? AND account IS NOT NULL', Number(rest[0]) || 0) || wrong('There is no such result. "results <track>" tells the numbers.');
      store.show(r.account, 'barred'); return `"${JSON.parse(r.value)?.name ?? 'This player'}" is out of all tables, and cannot get back in.`;
    }
    case 'done': return store.run('UPDATE reports SET done = 1 WHERE id = ?', Number(rest[0]) || 0).changes ? 'Done.' : wrong('There is no such report.');
    case 'ban': { const t = track(); store.all(() => { store.run('UPDATE accounts SET banned = 1 WHERE id = ?', t.account); store.run("UPDATE tracks SET hidden = 'Account closed' WHERE account = ? AND hidden = ''", t.account); }); return `The maker of "${t.name}" is kept out.`; }
    case 'room': {
      const n = Math.max(1, Math.min(1000, Number(rest[0]) || 30)), rows = store.largest(n);
      return [`${mega(store.size())} of ${mega(ROOM.all)} are in use. When that is full, no track can be saved until some are deleted: "delete <track>".`,
        ...rows.map((t) => `${mega(t.bytes).padStart(9)}  ${row(t)}, saved ${day(t.changed)}, ${many(t.plays, 'game')}${t.listed ? ', in the library' : ''}${t.hidden ? ', taken down' : ''}${t.others ? `, and ${many(t.others, 'more track')} of its maker` : ''}`)].join('\n');
    }
    case 'delete': {
      const all = rest.at(-1) === 'all', names = all ? rest.slice(0, -1) : rest;
      if (!names.length) wrong('Say which tracks, for example: delete <track>, or delete <track> all for every track of its maker. "room" lists the largest.');
      // Each is found before the first is deleted, so that a slip of the pen deletes nothing.
      const found = names.map((id) => track(id)), gone = new Map((all ? found.flatMap((t) => store.tracksOf(t.account)) : found).map((t) => [t.id, t])), before = store.size();
      for (const id of gone.keys()) store.deleteTrack(id);   // one by one: the server waits while one goes
      return [...[...gone.values()].map((t) => `Deleted ${row(t)}`), `That made room for ${mega(Math.max(0, before - store.size()))}. Games on ${gone.size === 1 ? 'it' : 'them'} end within half a minute.`].join('\n');
    }
    case 'erase': return erase(store, rest[0] || '', record);
    case 'switch': {
      const names = Object.keys(SWITCHES).filter((n) => n !== 'notice');
      if (!rest.length) return names.map((n) => `${n.padEnd(8)} ${store.setting(n, SWITCHES[n])}`).join('\n');
      if (!names.includes(rest[0]) || !['on', 'off'].includes(rest[1])) wrong(`The switches are ${names.join(', ')}, each on or off.`);
      store.set(rest[0], rest[1]); return `${rest[0]} ${rest[1]}. It takes effect within half a minute.`;
    }
    case 'notice': store.set('notice', clean(rest.join(' '), 200)); return rest.length ? 'The notice is up.' : 'The notice is gone.';
    case 'tuning': return tuningCommand(tuning, rest);
    case 'numbers': {
      const days = Math.max(1, Math.min(400, Number(rest[0]) || 7)), out = new Map();
      for (const r of store.list('SELECT * FROM numbers WHERE day >= ? ORDER BY day, what', new Date(store.now() - days * 86400e3).toISOString().slice(0, 10))) out.set(r.day, [...(out.get(r.day) || []), `${r.what} ${r.n}`]);
      return [...out].map(([d, l]) => `${d}  ${l.join(', ')}`).join('\n') || 'Nothing has been counted yet.';
    }
    case 'backup': { const to = rest[0] || wrong('Say which file to write.'); if (await fs.stat(to).catch(() => null)) wrong(`${to} is already there.`); store.run('VACUUM INTO ?', path.resolve(to)); return `Written to ${to}.`; }
    default: return HELP;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (!args.length) console.log(HELP); else if (args[0] === 'tuning') console.log(await admin(null, args, {}, path.join(readConfig().data, TUNING)));   // also where no server has run yet
    else {
      const { data, activityDays: days } = readConfig(), file = path.join(data, 'low-range.db');
      if (!await fs.stat(file).catch(() => null)) throw new Wrong(`There is no server file at ${file}. Set DATA_DIR to the server's data folder.`);
      const store = new Store(file);
      try { console.log(await admin(store, args, { file: path.join(data, 'activity.db'), days })); } finally { store.close(); }
    }
  } catch (e) { console.error(e instanceof Wrong || e.friendly ? e.message : e); process.exitCode = 1; }
}
