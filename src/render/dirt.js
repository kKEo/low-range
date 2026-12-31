// What lies on a truck besides its paint: mud that its wheels throw up, dust, and the water that takes both off again; and less light from the sky under its body.
// It goes over whatever the truck is drawn with, the built-in shapes and a model alike, and is reckoned in the truck's own directions. Like the tyre marks it goes by
// where the wheels are and how they turn and by nothing else, so it is the same for this page's truck and for those of others. How a truck drives, dirt does not change.

import * as THREE from '../../vendor/three.module.js';
import { SURFACES, SURF, FLUID } from '../surfaces.js';
import { cloud, LUMPS } from './grain.js';
import { boxOf } from './lens.js';

const BANDS = 8, LOW = -0.65, TALL = 0.26;   // the body in bands, one over the other from LOW up, each TALL metres: water takes off only what it reaches
const MOST = 0.88;                           // the most mud a panel holds: some paint always shows
const FAST = 45;                             // metres a second: that was no driving, the truck was put somewhere else
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _hub = new Float64Array(3), _g = new Float64Array(3), _o = new Float64Array(3);

const PARS = `
  uniform vec3 uLow, uHigh, uDust; uniform vec2 uAxles; varying vec3 vOnTruck, vFaces;
  ${LUMPS}
  #ifdef COAT_WHEEL
    uniform vec3 uTyre; varying vec3 vOnWheel;
  #else
    uniform vec3 uBands[${BANDS}];
  #endif`;
const LAY = `
  { vec3 faces = normalize(vFaces);
  #ifdef COAT_WHEEL
    vec3 lies = uTyre, spot = vOnWheel; float outside = 1.0, close = 1.0;
  #else
    float band = clamp((vOnTruck.y - ${LOW.toFixed(2)}) / ${TALL.toFixed(2)} - 0.5, 0.0, ${(BANDS - 1).toFixed(1)}); int under = int(band);
    vec3 lies = mix(uBands[under], uBands[min(under + 1, ${BANDS - 1})], fract(band)), spot = vOnTruck;
    float outside = abs(vOnTruck.x) < 0.77 && vOnTruck.y > -0.292 && vOnTruck.y < 0.975 && vOnTruck.z > uLow.z + 0.27 && vOnTruck.z < uHigh.z - 1.37 && !(faces.z < -0.5 && vOnTruck.z < uLow.z + 0.45) ? 0.0 : 1.0;   // not in the cab
    vec2 off = vOnTruck.z - uAxles; float close = exp(-min(off.x * off.x, off.y * off.y) * 1.6);   // behind and over the wheels most of it lands
  #endif
    spot = mat3(0.36, 0.48, -0.80, -0.80, 0.60, 0.00, 0.48, 0.64, 0.60) * spot; vec3 turned = spot.yzx * mat3(0.60, 0.00, 0.80, 0.48, 0.80, -0.36, -0.64, 0.60, 0.48);   // askew, or the noise would show its rows along the panels
    float clots = lumps(spot * 2.6) * 0.34 + lumps(turned * 7.3) * 0.28 + lumps(spot * 19.0) * 0.21 + lumps(turned * 47.0) * 0.17, here = lies.x * (0.72 + 0.5 * close);
    float mud = outside * smoothstep(0.0, 0.12, here * 0.86 - 0.08 - clots) * step(0.01, lies.x), splash = outside * smoothstep(0.70, 0.76, lumps(spot * 31.0 + 9.0) + 0.40 * here - 0.17) * step(0.02, lies.x);
    float dust = outside * lies.y * clamp(0.45 + 0.5 * faces.y + 0.35 * close, 0.15, 1.0) * (0.7 + 0.6 * clots), wet = lies.z;
    vec3 brown = mix(vec3(0.088, 0.052, 0.029), vec3(0.046, 0.027, 0.015), wet) * (0.7 + 0.7 * clots);
    diffuseColor.rgb = mix(diffuseColor.rgb, uDust, min(0.8, dust) * (1.0 - 0.6 * wet)); diffuseColor.rgb = mix(diffuseColor.rgb, brown, max(mud, 0.9 * splash)) * (1.0 - 0.18 * wet * (1.0 - mud));
    lain = max(max(mud, splash), min(0.8, dust)); damp = wet; }`;
/** How much light from the sky gets there: least in the middle under the body, and less on what looks down. */
const SHUT = `
  { vec3 in3 = min(vOnTruck - uLow, uHigh - vOnTruck); float inside = smoothstep(0.0, 0.35, in3.x) * smoothstep(-0.05, 0.3, in3.z), low = 1.0 - smoothstep(-0.30, 0.16, vOnTruck.y);
    float sky = (1.0 - 0.75 * inside * low) * (1.0 - 0.45 * max(-normalize(vFaces).y, 0.0) * low);
    reflectedLight.indirectDiffuse *= sky; reflectedLight.indirectSpecular *= sky; }`;

/** Lay it on a material. uniforms: a Coat's. wheel: it is a wheel's, which turns, and the dirt with it. */
export function coated(material, uniforms, wheel = false) {
  if (wheel) material.defines.COAT_WHEEL = 1;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uLumps: { value: cloud() } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform mat4 uToTruck; varying vec3 vOnTruck, vFaces;${wheel ? ' varying vec3 vOnWheel;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvOnTruck = (uToTruck * modelMatrix * vec4(transformed, 1.0)).xyz; vFaces = mat3(uToTruck) * mat3(modelMatrix) * objectNormal;${wheel ? ' vOnWheel = transformed;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat lain = 0.0, damp = 0.0;${LAY}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, roughnessFactor * 0.6, damp), mix(0.95, 0.5, damp), lain);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - lain;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>${SHUT}`);
  };
  material.customProgramCacheKey = () => `coated${wheel ? ' wheel' : ''}`;
  return material;
}

/** The coat of one truck. */
export class Coat {
  /** view: a TruckView or a ModelView. Its materials are copied first, for trucks share them. Glass, lamps, dials, the cab and the driver are left as they are. */
  constructor(vehicle, view) {
    this.v = vehicle; this.at = null;
    // Of each band of the body, and of each wheel: how much mud there is, how much dust, and how wet it is, all 0 .. 1.
    this.bands = Array.from({ length: BANDS }, () => new THREE.Vector3()); this.tyres = vehicle.wheels.map(() => new THREE.Vector3());
    this.uniforms = { uToTruck: { value: new THREE.Matrix4() }, uLow: { value: new THREE.Vector3() }, uHigh: { value: new THREE.Vector3() }, uBands: { value: this.bands }, uDust: { value: new THREE.Color(0.42, 0.32, 0.22) },
      uAxles: { value: new THREE.Vector2(vehicle.cfg.axles[0].z, vehicle.cfg.axles[vehicle.cfg.axles.length - 1].z) } };
    const bare = view.bare; this.materials = [];
    const lay = (root, uniforms, wheel) => {
      const own = new Map(), mine = (m) => {
        if (m.transparent || m.emissiveMap || m.name === 'cab' || !m.isMeshStandardMaterial || (m.emissive && m.emissive.getHex() !== 0)) return m;
        if (!own.has(m)) { own.set(m, coated(m.clone(), uniforms, wheel)); this.materials.push(own.get(m)); } return own.get(m);
      };
      for (const r of root) r.traverse((o) => { if (o.isMesh && !bare.has(o)) o.material = Array.isArray(o.material) ? o.material.map(mine) : mine(o.material); });
    };
    const { body, wheels } = view.pieces();
    lay(body, this.uniforms, false); wheels.forEach((w, i) => lay([w], { ...this.uniforms, uTyre: { value: this.tyres[i] } }, true));
  }

  /** As it came out of the shed. */
  clean() { for (const q of [...this.bands, ...this.tyres]) q.set(0, 0, 0); }

  /** Where the truck is now; and with dt, seconds, and the ground t it drives on, what that does to it. */
  update(t = null, dt = 0) {
    const v = this.v, c = v.chassis, u = this.uniforms;
    u.uToTruck.value.compose(_p.set(c.px, c.py, c.pz), _q.set(c.qx, c.qy, c.qz, c.qw), _one).invert(); boxOf(v, u.uLow.value, u.uHigh.value);
    if (t && dt > 0) this._gather(t, Math.min(dt, 0.1));
  }

  _gather(t, dt) {
    const v = this.v, c = v.chassis, now = { x: c.px, z: c.pz, angles: v.wheels.map((w) => w.angle) }, was = this.at; this.at = now;
    if (!was) return;
    const speed = Math.hypot(now.x - was.x, now.z - was.z) / dt; if (speed > FAST) return;
    const band = (y) => (y - LOW) / TALL, bands = this.bands; let water = -Infinity, dusty = 0;
    v.wheels.forEach((w, i) => {
      const R = v.cfg.tire.radius, b = v.axles[w.axle].body, tyre = this.tyres[i]; b.toWorld(w.lx, 0, 0, _hub);
      const spin = Math.min(25, Math.abs(now.angles[i] - was.angles[i]) * R / dt), y = (_hub[0] - c.px) * c.r01 + (_hub[1] - c.py) * c.r11 + (_hub[2] - c.pz) * c.r21;   // y: of the hub, on the truck
      const fluid = t.fluidAt(_hub[0], _hub[2], _g), level = _g[0], thin = Math.max(0, _g[1]), sunk = fluid ? clamp((level - _hub[1] + R) / (2 * R)) : 0;
      if (fluid === FLUID.WATER && sunk > 0) {
        water = Math.max(water, y + level - _hub[1]); const off = Math.exp(-dt * (0.3 + 0.8 * spin) * sunk); tyre.x *= off; tyre.y *= off; tyre.z = 1; return;
      }
      t.probe(_hub[0], _hub[2], _g); const down = _hub[1] - _g[0] < R + 0.1, kind = down ? t.surfaceAt(_hub[0], _hub[2], _o) : SURF.ASPHALT, S = SURFACES[kind], muddy = fluid === FLUID.MUD && sunk > 0 ? 0.35 + sunk : kind === SURF.MUD && down ? 0.35 : 0;
      if (muddy > 0) {
        tyre.x += (1 - tyre.x) * (1 - Math.exp(-dt * muddy * (0.2 + spin))); tyre.z += (0.8 - tyre.z) * Math.min(1, dt * 2); tyre.y *= 1 - Math.min(1, dt);
        // What the wheel throws up: the faster, the higher it lands; what the body wades through sticks to it as well.
        const up = y + 0.15 + Math.min(1.5, 0.16 * spin * (1 + 0.4 * thin)), rate = muddy * Math.min(1, spin / 3) * 0.05 * dt, wade = fluid === FLUID.MUD ? y + level - _hub[1] : -Infinity;
        for (let k = 0; k < BANDS; k++) { const h = LOW + (k + 0.5) * TALL, q = bands[k], add = rate * clamp((up - h) / 0.95) + (h < wade ? dt * 0.05 * Math.min(1, speed) : 0); q.x += Math.max(0, MOST - q.x) * Math.min(1, add * 1.6); if (add > 0) q.z += (0.7 - q.z) * Math.min(1, add * 6); }
      } else {
        tyre.x *= Math.exp(-dt * spin * 0.02 * (down ? 1 : 0)); tyre.z *= Math.exp(-dt * 0.08);   // it comes off again on the road
        if (S.dust > 0 && down) { const more = S.dust * spin * dt * 0.0016 * (1 - tyre.z); tyre.y = Math.min(0.9, tyre.y + more * 3); dusty += more / v.wheels.length; for (const [j, k] of ['r', 'g', 'b'].entries()) this.uniforms.uDust.value[k] += (S.dustTone[j] * 0.75 - this.uniforms.uDust.value[k]) * Math.min(1, more * 6); }
      }
    });
    bands.forEach((q, k) => {
      const deep = clamp(band(water) - k); if (deep > 0) { const off = Math.exp(-dt * (0.12 + 0.35 * Math.min(3, speed)) * deep); q.x *= off; q.y *= off; q.z += (1 - q.z) * Math.min(1, deep * dt * 4); } else q.z *= Math.exp(-dt * 0.03);
      q.y = Math.min(0.75, q.y + dusty * (1.35 - 0.1 * k) * (1 - q.z));
    });
  }
}
