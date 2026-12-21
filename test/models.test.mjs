// Checks the model files: reading and writing .glb, and what the simulator reads from one without drawing it.
// Run: node test/models.test.mjs
import { readGlb, writeGlb, modelInfo } from '../src/model.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };
const said = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };

// A .glb goes out and comes back the same; what is not one is refused in words.
{
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'a', translation: [1, 2, 3], children: [1] }, { name: 'b', translation: [0, 0, 1], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] }, { name: 'loose' }] };
  const glb = writeGlb(json, new Uint8Array([1, 2, 3, 4, 5])), back = readGlb(glb), info = modelInfo(back.json);
  const turned = modelInfo({ ...json, nodes: [{ name: 'a', rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2], scale: [2, 2, 2], children: [1] }, { name: 'b', translation: [0, 0, 1] }] }).at.b;
  check(JSON.stringify(back.json) === JSON.stringify(json) && back.bin[4] === 5 && glb.byteLength % 4 === 0 && info.at.b.join() === '1,2,4' && !('loose' in info.at) && Math.abs(turned[0] - 2) < 1e-9 && Math.abs(turned[2]) < 1e-9,
    `glb: ${glb.byteLength} bytes written and read back; a part inside a turned, doubled parent is found where it ends up (${turned.map((v) => v.toFixed(1)).join(', ')})`);
  const a = said(() => readGlb(new TextEncoder().encode('{"asset":{"version":"2.0"}} and some more text').buffer)), b = said(() => readGlb(glb.slice(0, glb.byteLength - 6))), c = said(() => readGlb(new ArrayBuffer(4)));
  check(/not a binary glTF model/.test(a) && /cut short or damaged/.test(b) && /not a binary glTF model/.test(c), `bad models: "${a.slice(0, 44)}…", "${b}"`);
}
