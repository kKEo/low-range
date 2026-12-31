// For the tests: what a material puts into three.js's own shader, looked at without a graphics card.
import * as THREE from '../vendor/three.module.js';

/** Words the shader language keeps for itself. One of them used as a name, and the thing is not drawn. */
export const KEPT = /\b(patch|sample|buffer|shared|resource|common|partition|active|filter|input|output|superp|noise|half|fixed|namespace|using|cast|union|enum|typedef|template|this|goto|inline|noinline|public|static|extern|external|interface|long|short|double|unsigned|sizeof|class|coherent|volatile|restrict|readonly|writeonly|atomic_uint|subroutine|smooth|noperspective)\b/;

/** Let a material change the shader it is made from. Returns { vertex, fragment } as it leaves them, without comments and three.js's own parts, `missing`: the places it looked for that three.js does not have, and its uniforms. */
export function changed(material, lib = 'standard') {
  const missing = [], own = (of) => String(of).replace(/\/\*[\s\S]*?\*\/|\/\/.*|#include <.*>/g, '');
  const watch = (text) => ({ replace(a, b) { if (!text.includes(a)) missing.push(a); return watch(text.replace(a, () => b)); }, toString: () => text });
  const sh = { vertexShader: watch(THREE.ShaderLib[lib].vertexShader), fragmentShader: watch(THREE.ShaderLib[lib].fragmentShader), uniforms: {} };
  material.onBeforeCompile(sh);
  return { vertex: own(sh.vertexShader), fragment: own(sh.fragmentShader), missing, uniforms: sh.uniforms };
}
