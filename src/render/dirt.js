// What lies on a truck besides its paint. So far: less light from the sky on what is under the body and between the wheels.
// It goes over whatever the truck is drawn with, the built-in shapes and a model alike, and is reckoned in the truck's own directions.

import * as THREE from '../../vendor/three.module.js';
import { boxOf } from './lens.js';

const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);

const PARS = 'uniform vec3 uLow, uHigh; varying vec3 vOnTruck, vFaces;';
/** How much light from the sky gets there: least in the middle under the body, and less on what looks down. */
const SHUT = `
  { vec3 in3 = min(vOnTruck - uLow, uHigh - vOnTruck); float inside = smoothstep(0.0, 0.35, in3.x) * smoothstep(-0.05, 0.3, in3.z), low = 1.0 - smoothstep(-0.30, 0.16, vOnTruck.y);
    float sky = (1.0 - 0.75 * inside * low) * (1.0 - 0.45 * max(-normalize(vFaces).y, 0.0) * low);
    reflectedLight.indirectDiffuse *= sky; reflectedLight.indirectSpecular *= sky; }`;

/** Lay it on a material. uniforms: a Coat's. */
export function coated(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uToTruck; varying vec3 vOnTruck, vFaces;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvOnTruck = (uToTruck * modelMatrix * vec4(transformed, 1.0)).xyz; vFaces = mat3(uToTruck) * mat3(modelMatrix) * objectNormal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>${SHUT}`);
  };
  material.customProgramCacheKey = () => 'coated';
  return material;
}

/** The coat of one truck. */
export class Coat {
  /** view: a TruckView or a ModelView. Its materials are copied first, for trucks share them. Glass, lamps, dials, the cab and the driver are left as they are. */
  constructor(vehicle, view) {
    this.v = vehicle; this.uniforms = { uToTruck: { value: new THREE.Matrix4() }, uLow: { value: new THREE.Vector3() }, uHigh: { value: new THREE.Vector3() } };
    const own = new Map(), mine = (m) => {
      if (m.transparent || m.emissiveMap || m.name === 'cab' || !m.isMeshStandardMaterial || (m.emissive && m.emissive.getHex() !== 0)) return m;
      if (!own.has(m)) own.set(m, coated(m.clone(), this.uniforms)); return own.get(m);
    };
    const bare = view.bare;
    for (const root of view.pieces()) root.traverse((o) => { if (o.isMesh && !bare.has(o)) o.material = Array.isArray(o.material) ? o.material.map(mine) : mine(o.material); });
    this.materials = [...own.values()];
  }

  /** Where the truck is now. */
  update() {
    const c = this.v.chassis, u = this.uniforms;
    u.uToTruck.value.compose(_p.set(c.px, c.py, c.pz), _q.set(c.qx, c.qy, c.qz, c.qw), _one).invert(); boxOf(this.v, u.uLow.value, u.uHigh.value);
  }
}
