// What the game mods want to know of a track that players publish, such as the result to beat for gold. It may take minutes of computing, so it is found out once,
// in a process of its own that gives way to the games, one track after another. A mod brings the part that does it: mods/<id>/track.js (see src/mods.js).
//
// It is kept beside the version of the track it was found on, and handed out with it, under `mods` in the track's file. Its maker cannot write it: what a file that is
// sent in says for such a mod is dropped (Measurer.clean).
// Run by the server: node server/measure.mjs --one <mod id,mod id>      with { def } on the standard input
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ROOT } from './config.mjs';
import { buildLab, checkMods, SHARED_HEADER } from '../src/lab.js';
import { trackPart } from '../src/mods.js';

const SELF = fileURLToPath(import.meta.url);
const COMPUTING = 300;              // seconds of computing for one track, after which a part is told that the time is up
const LONGEST = 45 * 60e3;          // ms after which the process is ended, however busy the games keep the computer
/** The files that decide how a truck drives over a track. When one of them changes, or one of the mod's own, its tracks are measured again. */
const DRIVING = ['driver.js', 'lab.js', 'lanes.js', 'pools.js', 'props.js', 'surfaces.js', 'terrain.js', 'terrainEdit.js', 'world.js'];

export class Measurer {
  /** mods: the mods the server offers, as their mod.js describes them. may(): may it begin with a track now? */
  constructor({ store, mods, root = ROOT, say = console.error, may = () => true, computing = COMPUTING, longest = LONGEST }) {
    Object.assign(this, { store, root, say, may, computing, longest });
    this.ids = mods.filter((m) => m.parts.includes('track')).map((m) => m.id);
    this.child = null; this.closed = false; this.busy = null;
    this.mark = this.ids.length ? this._mark() : Promise.resolve('');
    this.mark.catch(() => {});   // look() hears of it
  }

  /** One fingerprint of the files above: what was measured with others is out of date. */
  async _mark() {
    const sum = createHash('sha256'), under = async (dir) => (await fs.readdir(path.join(this.root, dir))).filter((f) => f.endsWith('.js')).sort().map((f) => `${dir}/${f}`);
    for (const f of [...DRIVING.map((n) => `src/${n}`), ...await under('src/physics'), ...(await Promise.all(this.ids.map((id) => under(`mods/${id}`)))).flat()]) sum.update(`${f}\n`).update(await fs.readFile(path.join(this.root, f)));
    return sum.digest('hex').slice(0, 16);
  }

  /** Take out of a track that is sent in what only the server may say. */
  clean(def) { if (def.mods) { for (const id of this.ids) delete def.mods[id]; if (!Object.keys(def.mods).length) delete def.mods; } return def; }

  /** Measure the published tracks that are due, one after another. Resolves when none is left. Call it now and then; while it is at it, a further call waits with the first. */
  look() { return this.busy ??= this._all().catch((e) => this.say('The published tracks could not be measured for the game mods. They can be driven all the same, but have no gold. This is tried again in a moment:', e)).finally(() => { this.busy = null; }); }

  async _all() {
    if (!this.ids.length) return;
    const mark = await this.mark;
    for (let t; !this.closed && this.may() && (t = this.store.unmeasured(mark));) {
      const def = JSON.parse(t.def), got = await this._one(def).catch((e) => e);
      if (this.closed) return;
      if (got instanceof Error) this.say(`The track ${t.track}, version ${t.version}, could not be measured for the game mods, so it has no gold. It can be driven all the same. It is measured again after the next update that changes how the trucks drive. ${got.message}`);
      this.store.measured(t.track, t.version, mark, got instanceof Error ? null : JSON.stringify({ ...def.mods, ...got }));
    }
  }

  _one(def) {
    return new Promise((resolve, reject) => {
      const p = this.child = spawn(process.execPath, ['--no-warnings', '--max-old-space-size=256', SELF, '--one', this.ids.join(','), String(this.computing), this.root], { stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '', wrong = '', late = false; const t = setTimeout(() => { late = true; p.kill('SIGKILL'); }, this.longest);
      p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { if (wrong.length < 2000) wrong += d; });
      p.stdin.on('error', () => { /* it has ended already, and says why below */ });
      p.once('error', reject);
      p.once('close', (code) => {
        clearTimeout(t); this.child = null;
        if (code === 0) try { resolve(JSON.parse(out)); return; } catch { /* as below */ }
        reject(new Error(late ? 'It took too long.' : wrong.trim() || `The process ended with ${code}.`));
      });
      p.stdin.end(JSON.stringify(def));
    });
  }

  async close() { this.closed = true; this.child?.kill('SIGKILL'); await this.busy; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === '--one') {
  try { os.setPriority(os.constants.priority.PRIORITY_LOW); } catch { /* then it does not give way, and is done sooner */ }
  const [ids, seconds, root] = process.argv.slice(3), parts = []; for await (const c of process.stdin) parts.push(c);
  const { terrain } = await buildLab(JSON.parse(Buffer.concat(parts).toString('utf8')), SHARED_HEADER), over = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1e6 > Number(seconds); }, out = {};
  for (const id of ids.split(',')) {
    const data = await (await import(pathToFileURL(path.join(root, 'mods', id, 'track.js')).href)).default(trackPart(terrain, over));
    if (data) Object.assign(out, checkMods({ [id]: data }));
  }
  process.stdout.write(JSON.stringify(out));
}
