// The lens: what is laid over the picture after the scene is drawn. Sun shafts: the light that stands in the air, and the shade
// between it. Motion blur: what moves across the picture while the shutter is open leaves a streak. With nothing of it switched on, the scene goes straight to the canvas.

import * as THREE from '../../vendor/three.module.js';
import { cloud, CLOUD, LUMPS } from './grain.js';

export const REACH = 40;            // metres of air that are looked through; the sun's shadow map reaches 26 m round the truck
const STEPS = 8;                    // looks at the shadow map along the way
const THICK = 0.022;                // how much of the light a metre of air scatters
const STRENGTH = 1.4;               // how much of that shows, looking into the sun
const HIGH = 7;                      // the haze lies on the ground: this many metres up there is a third of it
const PATCH = 9, UNEVEN = 0.95;     // the haze is not the same everywhere: patches so many metres large, and how much thicker or thinner they are than it is on average
const WIND = [0.55, 0.04, 0.32];    // metres a second at which they drift
const OPEN = 0.97, WOOD = 0.66;     // the share of sunlit air that the picture is taken to show already, in the open and in a wood: with more sun the air is brighter, with less it is darker
const AROUND = 24;                  // metres round the truck in which trees count for a wood
const CROWN = 10;                   // a crown is this many times as wide as its trunk, which is what `r` of a tree says (see world.js)
/** How thick the haze is where the noise is n, against what it is on average. As in the shader, for the test. */
export const thickAt = (n) => { const q = Math.min(1, Math.max(0, (n - 0.22) / 0.56)); return 1 + UNEVEN * (2 * q * q * (3 - 2 * q) - 1); };
const TINT = [1.0, 0.93, 0.78];
export const EXPOSURE = 0.012;      // seconds the shutter is open: a time, not a share of a frame, so that speed looks the same at 30 and at 120 frames a second
export const LONGEST = 0.025;       // the longest streak, of the picture's width
const TURN = 0.6;                   // radians a wheel turns at most in that time: a fast one smears, and does not break up
const TAPS = 6;                     // looks at the picture along a streak
const TRUCKS = 4, WHEELS = 4, KINDS = 1 + TRUCKS * (1 + WHEELS);   // what moves in a way of its own: the world, then for each truck its body and its wheels
const FAR = 3;                      // metres in one frame: that was no motion, something was put somewhere else
const SAMPLES = 4;                  // antialiasing, as the canvas has it

const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _p = new THREE.Vector3(), _v = new THREE.Vector3(), _e = new THREE.Vector3(), _q = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1);
const PLAIN = { depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false };
const vertexShader = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (uniforms, fragmentShader) => new THREE.ShaderMaterial({ ...PLAIN, uniforms, vertexShader, fragmentShader });

// Where a point of the picture is, in metres from the eye along the axes of the world. Not from the middle of the world: that would shake far out on the map.
const PLACE = `
  uniform sampler2D tDepth; uniform mat4 uUnproject;
  vec3 placeOf(vec2 uv) { vec4 p = uUnproject * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }`;

// r: the light met on the way to what is seen there, of what REACH metres of level ground in full sun hold. b: the same if no shade stood in the way. g: how far it is, of REACH.
const SHAFTS = `
  uniform highp sampler2DShadow tShadow, tFar; uniform mat4 uShadow, uFar; uniform float uUp, uTrees; uniform vec3 uDrift;
  ${LUMPS} varying vec2 vUv;
  ${PLACE}
  float lit(vec3 p) {
    vec3 s = (uShadow * vec4(p, 1.0)).xyz; vec2 off = abs(s.xy - 0.5);
    float known = 1.0 - smoothstep(0.38, 0.49, max(off.x, off.y)), beyond = 1.0;   // beyond the shadow map there is the one of the trees far off; without that all counts as lit there
    if (known < 1.0 && uTrees > 0.0) beyond = texture(tFar, (uFar * vec4(p, 1.0)).xyz);
    return known <= 0.0 || s.z >= 1.0 ? beyond : mix(beyond, texture(tShadow, s), known);
  }
  void main() {
    vec3 to = placeOf(vUv); float far = length(to), way = min(far, ${REACH.toFixed(1)}); vec3 dir = to / far;
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), sum = 0.0, all = 0.0;
    for (int i = 0; i < ${STEPS}; i++) {
      float t = way * (float(i) + grain) / ${STEPS.toFixed(1)}, w = exp(-${THICK} * t - max(uUp + dir.y * t, 0.0) / ${HIGH.toFixed(1)}) * (1.0 + ${UNEVEN} * (2.0 * smoothstep(0.22, 0.78, lumps(dir * t / ${PATCH.toFixed(1)} + uDrift)) - 1.0));   // as much more here as less there, in sun and shade alike
      sum += w * lit(dir * t); all += w;
    }
    float each = way / ${(STEPS * (1 - Math.exp(-THICK * REACH)) / THICK).toFixed(3)};
    gl_FragColor = vec4(sum * each, way / ${REACH.toFixed(1)}, all * each, 1.0);
  }`;

// Even out the grain that the few steps leave, but not across the edge of a thing nearer or farther.
const SMOOTH = `
  uniform sampler2D tAir; uniform vec2 uStep; varying vec2 vUv;
  void main() {
    vec4 mid = texture2D(tAir, vUv); vec2 sum = mid.rb; float n = 1.0;
    for (int y = -3; y <= 3; y += 2) for (int x = -3; x <= 3; x += 2) {
      vec3 s = texture2D(tAir, vUv + uStep * vec2(x, y) * 0.75).rgb; float w = exp(-float(x * x + y * y) / 12.0) * max(0.0, 1.0 - abs(s.g - mid.g) / (0.02 + 0.08 * mid.g));
      sum += s.rb * w; n += w;
    }
    gl_FragColor = vec4(sum.x / n, mid.g, sum.y / n, 1.0);
  }`;

// rg: how far what is seen here moves while the shutter is open, of LONGEST, about 128. b: which of the KINDS it is.
const MOTION = `
  uniform mat4 uWas[${KINDS}], uIn[${TRUCKS}]; uniform vec3 uLow[${TRUCKS}], uHigh[${TRUCKS}]; uniform vec4 uHub[${TRUCKS * WHEELS}], uAxle[${TRUCKS * WHEELS}];
  uniform int uTrucks; uniform float uShare, uWide; varying vec2 vUv;
  ${PLACE}
  int kindOf(vec3 p) {
    for (int t = 0; t < uTrucks; t++) {
      vec3 q = (uIn[t] * vec4(p, 1.0)).xyz;
      if (dot(q, q) > 16.0) continue;
      for (int w = t * ${WHEELS}; w < t * ${WHEELS} + ${WHEELS}; w++) {
        vec3 d = p - uHub[w].xyz; float along = dot(d, uAxle[w].xyz);
        if (abs(along) < uAxle[w].w && dot(d, d) - along * along < uHub[w].w * uHub[w].w) return 1 + ${TRUCKS} + w;
      }
      if (all(greaterThan(q, uLow[t])) && all(lessThan(q, uHigh[t]))) return 1 + t;
    }
    return 0;
  }
  void main() {
    vec3 p = placeOf(vUv); int kind = kindOf(p); vec4 was = uWas[kind] * vec4(p, 1.0);
    vec2 go = was.w > 0.0 ? (vUv - (was.xy / was.w * 0.5 + 0.5)) * uShare * vec2(1.0, uWide) / ${LONGEST} : vec2(0.0);   // in widths of the picture both ways
    go /= max(1.0, length(go));
    gl_FragColor = vec4((floor(go * 127.0 + 0.5) + 128.0) / 255.0, float(kind) / 255.0, 1.0);
  }`;

const FINISH = `
  uniform sampler2D tMotion; uniform float uBlur, uWide;
  uniform sampler2D tScene, tAir; uniform vec2 uAir; uniform vec3 uTint, uSun; uniform float uShafts, uUsual; varying vec2 vUv;
  ${PLACE}
  // The air in front of what is seen here, over the usual or under it, from the four nearest points of its half-size picture that are as far away.
  float air(vec3 to) {
    float way = min(length(to) / ${REACH.toFixed(1)}, 1.0), sum = 0.0, n = 0.0; vec2 at = vUv * uAir - 0.5, base = floor(at), f = at - base;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(i & 1, i >> 1), near = mix(1.0 - f, f, o);
      vec3 s = texture2D(tAir, (base + o + 0.5) / uAir).rgb; float w = (near.x * near.y + 0.001) / (0.01 + abs(s.g - way)); sum += (s.r - uUsual * s.b) * w; n += w;
    }
    return sum / n;
  }
  void main() {
    vec3 c = texture2D(tScene, vUv).rgb;
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
    if (uBlur > 0.0) {
      vec3 m = texture2D(tMotion, vUv).rgb; vec2 go = (floor(m.rg * 255.0 + 0.5) - 128.0) / 127.0 * ${LONGEST} / vec2(1.0, uWide);
      if (dot(go * uAir, go * uAir) > 0.1) {   // uAir: half the picture, in pixels
        vec3 sum = c * c; float n = 1.0;       // squared: light adds up as light
        for (int i = 0; i < ${TAPS}; i++) {
          vec2 at = vUv + go * ((float(i) + 0.5 + grain) / ${TAPS.toFixed(1)} - 0.5);
          if (abs(texture2D(tMotion, at).b - m.b) > 0.002) continue;   // of another thing: a truck does not run into the ground behind it
          vec3 s = texture2D(tScene, at).rgb; sum += s * s; n += 1.0;
        }
        c = sqrt(sum / n);
      }
    }
    if (uShafts > 0.0) {
      vec3 to = placeOf(vUv);
      float towards = dot(normalize(to), uSun) * 0.5 + 0.5;                       // the air throws more of the light on than back
      float a = uShafts * mix(0.35, 1.0, towards * towards) * air(to);
      c = (a > 0.0 ? 1.0 - (1.0 - c) * (1.0 - uTint * a) : c * (1.0 + 0.35 * a)) + grain / 255.0;   // the grain hides the steps between shades
    }
    gl_FragColor = vec4(c, 1.0);
  }`;

/**
 * How much of the ground round (x, z) lies in the shade of trees, 0 .. 1, by their size and the height of the sun (up: the sine of it).
 * Laid down, the shadow of a crown is a triangle; where shadows meet they count for less.
 */
export function shadeAt(trees, x, z, up) {
  const long = Math.sqrt(1 - up * up) / up; let area = 0;
  for (const t of trees) if (t.h > 2.5 && Math.hypot(t.x - x, t.z - z) < AROUND) area += CROWN * t.r * t.h * long;
  return 1 - Math.exp(-area / (Math.PI * AROUND * AROUND));
}
/** The share of sunlit air the picture is taken to show already, for that much shade. */
export const usualFor = (shade) => Math.max(WOOD, OPEN - shade);

/**
 * How everything moves across the picture. For each of the KINDS a matrix, in `was`: from where a point is now, seen from the eye, to where it was
 * in the picture of the frame before. With it the uniforms that tell which kind a point is of. No drawing in here, so it runs under Node.
 */
export class Motion {
  constructor() {
    const many = (n, make) => ({ value: Array.from({ length: n }, make) }), M = () => new THREE.Matrix4();
    this.uniforms = { uWas: many(KINDS, M), uIn: many(TRUCKS, M), uLow: many(TRUCKS, () => new THREE.Vector3()), uHigh: many(TRUCKS, () => new THREE.Vector3()),
      uHub: many(TRUCKS * WHEELS, () => new THREE.Vector4()), uAxle: many(TRUCKS * WHEELS, () => new THREE.Vector4()), uTrucks: { value: 0 }, uShare: { value: 0 } };
    this.before = null;
  }

  /** The view is a new one: the next frame has nothing to be blurred against. */
  cut() { this.before = null; }

  /**
   * One frame of dt seconds. vehicles: this page's own first, then the others that are drawn. Returns whether there is anything to blur by:
   * not on the first frame of a view.
   */
  frame(camera, vehicles, dt) {
    const U = this.uniforms, was = this.before, eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const now = { eye, view: new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), trucks: new Map() };
    const near = vehicles.slice(0, 1).concat(vehicles.slice(1).filter((v) => away(v, eye) < 60).sort((a, b) => away(a, eye) - away(b, eye)).slice(0, TRUCKS - 1));
    for (const v of vehicles) now.trucks.set(v, stand(v));   // all of them: one that comes near has to have been somewhere
    this.before = now;
    if (!was || !(dt > 0) || was.eye.distanceTo(eye) > FAR) return false;
    const share = EXPOSURE / dt, here = new THREE.Matrix4().makeTranslation(eye.x, eye.y, eye.z), still = new THREE.Matrix4().multiplyMatrices(was.view, here);
    U.uShare.value = share; U.uTrucks.value = near.length; U.uWas.value[0].copy(still);
    near.forEach((v, t) => {
      const n = now.trucks.get(v), p = was.trucks.get(v), moved = p && _p.setFromMatrixPosition(p.body).distanceTo(_v.setFromMatrixPosition(n.body)) < FAR ? p : n;
      const back = _m.copy(n.body).invert().multiply(here);
      U.uIn.value[t].copy(back); U.uWas.value[1 + t].multiplyMatrices(was.view, moved.body).multiply(back);
      boxOf(v, U.uLow.value[t], U.uHigh.value[t]);
      for (let w = 0; w < WHEELS; w++) {
        const i = t * WHEELS + w, wheel = v.wheels[w];
        if (!wheel || wheel.off) { U.uHub.value[i].set(0, 0, 0, 0); U.uAxle.value[i].set(0, 0, 0, 0); continue; }
        const most = TURN / share, turn = Math.max(-most, Math.min(most, n.angles[w] - moved.angles[w])), hub = n.hubs[w], { radius, width } = v.cfg.tire;
        U.uWas.value[1 + TRUCKS + i].multiplyMatrices(was.view, moved.hubs[w]).multiply(_m.makeRotationX(-turn)).multiply(_m.copy(hub).invert()).multiply(here);
        _p.setFromMatrixPosition(hub).sub(eye); _v.setFromMatrixColumn(hub, 0);
        U.uHub.value[i].set(_p.x, _p.y, _p.z, radius + 0.02); U.uAxle.value[i].set(_v.x, _v.y, _v.z, width / 2 + 0.03);   // a little over, for the tread
      }
    });
    return true;
  }
}
const away = (v, eye) => Math.hypot(v.chassis.px - eye.x, v.chassis.py - eye.y, v.chassis.pz - eye.z), _at = new Float64Array(3);
const pose = (b, x, y, z) => new THREE.Matrix4().compose(_p.set(x, y, z), _q.set(b.qx, b.qy, b.qz, b.qw), _one);
/** Where a truck is: its body, the middle of each wheel with +X along its axle (as TruckView.update stands them), and how far each has turned. */
const stand = (v) => ({
  body: pose(v.chassis, v.chassis.px, v.chassis.py, v.chassis.pz), angles: v.wheels.map((w) => w.angle),
  hubs: v.wheels.map((w) => { const b = v.axles[w.axle].body; b.toWorld(w.lx, 0, 0, _at); return pose(b, _at[0], _at[1], _at[2]).multiply(_r.makeRotationY(w.steer)); }),
});
/** The box round a truck's body, in chassis coordinates, down to its axles and not to the ground. The measures are the drawn truck's (body.js), and what is fitted to it. */
export function boxOf(v, low, high) {
  const c = v.chassis, [front, rear] = [v.cfg.axles[0].z, v.cfg.axles[v.cfg.axles.length - 1].z]; let floor = -0.44;
  for (const { body: b } of v.axles) floor = Math.min(floor, (b.px - c.px) * c.r01 + (b.py - c.py) * c.r11 + (b.pz - c.pz) * c.r21 - 0.14);
  low.set(-1.02, floor, rear - 1.12); high.set(1.02, 1.25, front + 1.05);
}

export class Lens {
  /** sun: the DirectionalLight whose shadows stand in the air. failed(error): told once if this browser cannot do it; from then on the scene is drawn plain. far: the light that carries the shadows of trees far off (world.js). */
  constructor(renderer, sun, failed = () => {}, far = null) {
    this.renderer = renderer; this.sun = sun; this.far = far; this.failed = failed;
    this.on = { shafts: false, blur: false }; this.strength = STRENGTH;
    this.broken = false; this.targets = null; this.seen = null; this.proven = new Set(); this.motion = new Motion(); this.size = new THREE.Vector2();
    this.eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.sheet = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)));
    this.sheet.frustumCulled = false;
    const place = { tDepth: { value: null }, uUnproject: { value: new THREE.Matrix4() } };   // shared by the passes
    this.shafts = pass({ ...place, tShadow: { value: null }, tFar: { value: null }, uShadow: { value: new THREE.Matrix4() }, uFar: { value: new THREE.Matrix4() }, uTrees: { value: 0 }, uDrift: { value: new THREE.Vector3() }, uLumps: { value: cloud() }, uUp: { value: 0 } }, SHAFTS);
    this.smooth = pass({ tAir: { value: null }, uStep: { value: new THREE.Vector2() } }, SMOOTH);
    const wide = { value: 1 };   // the height of the picture over its width
    this.moves = pass({ ...place, ...this.motion.uniforms, uWide: wide }, MOTION);
    this.finish = pass({ ...place, tMotion: { value: null }, uBlur: { value: 0 }, uWide: wide, tScene: { value: null }, tAir: { value: null }, uAir: { value: new THREE.Vector2(1, 1) }, uTint: { value: new THREE.Vector3(...TINT) }, uSun: { value: new THREE.Vector3() }, uShafts: { value: 0 }, uUsual: { value: OPEN } }, FINISH);
  }

  /** Is anything laid over the picture? */
  get active() { return !this.broken && (this.on.shafts || this.on.blur); }

  /** Switch the parts on or off. What the lens draws into is freed when all are off. */
  set({ shafts, blur }) { this.on = { shafts, blur }; if (!this.active) this._free(); }

  /** Go by the trees round (x, z), where the truck is. Looks again every few metres, and lets the picture follow slowly. dt: seconds since the last frame. */
  among(trees, x, z, dt) {
    if (!this.on.shafts) { this.seen = null; return; }
    const u = this.finish.uniforms.uUsual, S = this.seen, far = S ? Math.hypot(S.x - x, S.z - z) : Infinity;
    if (far > 4) { this.seen = { x, z, usual: usualFor(shadeAt(trees, x, z, this.sun.position.clone().sub(this.sun.target.position).normalize().y)) }; if (far > 30) u.value = this.seen.usual; }
    u.value += (this.seen.usual - u.value) * (1 - Math.exp(-dt * 0.8));
  }

  /**
   * Draw the scene to the canvas, through the lens if something of it is on. moving: { dt, vehicles } while the truck is driven, see
   * Motion.frame; without it nothing is blurred. cut: the view is not the one of the frame before.
   */
  render(scene, camera, moving = null, cut = false) {
    const { renderer, on } = this;
    if (!moving || !on.blur || cut) this.motion.cut();
    if (this.active && (on.shafts || moving)) {
      const what = `${on.shafts} ${on.blur && !!moving}`;   // each pass is compiled when it is first run
      try {
        const draw = () => this._draw(scene, camera, on.blur ? moving : null);
        if (this.proven.has(what) && this.targets) draw(); else if (this._proof(draw) || !moving || !on.blur) this.proven.add(what);
        return;
      } catch (e) { this.broken = true; renderer.setRenderTarget(null); this._free(); this.failed(e); }
    }
    renderer.render(scene, camera);
  }

  /** Returns whether anything was blurred. */
  _draw(scene, camera, moving) {
    const { renderer, sun, on } = this, T = this._fit(), f = this.finish.uniforms;
    renderer.setRenderTarget(T.scene); renderer.render(scene, camera);
    // Seen from the eye: the camera without its place, so all the numbers stay small.
    const { x, y, z } = _e.setFromMatrixPosition(camera.matrixWorld);
    f.uUnproject.value.copy(camera.matrixWorld).setPosition(0, 0, 0).multiply(camera.projectionMatrixInverse);
    f.tDepth.value = T.scene.depthTexture; f.tScene.value = T.scene.texture; f.uAir.value.set(T.air.width, T.air.height); f.uWide.value = T.scene.height / T.scene.width;
    const shafts = on.shafts && sun.shadow.map, blur = !!moving && this.motion.frame(camera, moving.vehicles, moving.dt);
    f.uShafts.value = shafts ? this.strength : 0; f.uSun.value.copy(sun.position).sub(sun.target.position).normalize();
    f.uBlur.value = blur ? 1 : 0;
    if (blur) { this._pass(this.moves, T.motion); f.tMotion.value = T.motion.texture; }
    if (shafts) {
      const s = this.shafts.uniforms, m = this.smooth.uniforms, { width: w, height: h } = T.air;
      s.tShadow.value = sun.shadow.map.depthTexture; s.uShadow.value.copy(sun.shadow.matrix).multiply(_m.makeTranslation(x, y, z));   // read anew each frame: shadowSize() replaces the map
      const far = this.far?.visible && this.far.shadow.map; s.uTrees.value = far ? 1 : 0; s.tFar.value = far ? far.depthTexture : s.tShadow.value; if (far) s.uFar.value.copy(this.far.shadow.matrix).multiply(_m.makeTranslation(x, y, z));
      const now = performance.now() / 1000; [x, y, z].forEach((q, i) => s.uDrift.value.setComponent(i, (((q - WIND[i] * now) / PATCH) % CLOUD + CLOUD) % CLOUD));   // within the noise's first repeat, or it would be too large a number
      s.uUp.value = y - sun.target.position.y;   // the target of the sun is the truck: how high the eye is over the ground there
      this._pass(this.shafts, T.air);
      m.tAir.value = T.air.texture; m.uStep.value.set(1 / w, 1 / h); this._pass(this.smooth, T.air2);
      f.tAir.value = T.air2.texture;
    }
    this._pass(this.finish, null);
    return blur;
  }

  /** Lay a sheet of `material` over all of `target` (null: the canvas). renderer.info goes on saying what the scene took, with one triangle more for each pass. */
  _pass(material, target) {
    const { renderer } = this, { info } = renderer, was = info.autoReset;
    this.sheet.material = material; renderer.setRenderTarget(target); info.autoReset = false; renderer.render(this.sheet, this.eye); info.autoReset = was;
  }

  /** The targets, as large as the canvas. */
  _fit() {
    const { x: w, y: h } = this.renderer.getDrawingBufferSize(this.size), hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    if (!this.targets) {
      // The scene is drawn into this as onto the canvas: three.js tone-maps and encodes for a target only if it is marked as one of a headset. So the
      // picture, and whatever is blended in it, stays what it is without the lens, and no material is compiled twice. The format is named, since
      // three.js would otherwise pick two different ones for the samples and for what they are resolved into.
      const picture = new THREE.WebGLRenderTarget(w, h, { samples: SAMPLES, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8', depthTexture: new THREE.DepthTexture(w, h) });
      picture.isXRRenderTarget = true;
      const bare = (...size) => new THREE.WebGLRenderTarget(...size, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      this.targets = { scene: picture, motion: bare(w, h), air: bare(hw, hh), air2: bare(hw, hh) };   // three.js makes one on the graphics card when it is first drawn into
    }
    const T = this.targets;
    if (T.scene.width !== w || T.scene.height !== h) { T.scene.setSize(w, h); T.motion.setSize(w, h); T.air.setSize(hw, hh); T.air2.setSize(hw, hh); }
    return T;
  }

  _free() { if (this.targets) for (const t of Object.values(this.targets)) { t.depthTexture?.dispose(); t.dispose(); } this.targets = null; const f = this.finish.uniforms; f.tAir.value = f.tMotion.value = null; }

  /** Run a draw and see that the browser took it: WebGL says so only when asked. Returns what the draw did. */
  _proof(draw) {
    const { debug } = this.renderer, gl = this.renderer.getContext(), was = debug.onShaderError; let fault = '', did;
    for (let i = 0; i < 8 && gl.getError() !== gl.NO_ERROR; i++);   // not of our making
    debug.onShaderError = (c, program, vs, fs) => { fault = c.getShaderInfoLog(fs) || c.getShaderInfoLog(vs) || c.getProgramInfoLog(program) || 'A shader did not compile.'; };
    try { did = draw(); } finally { debug.onShaderError = was; }
    const error = gl.getError();
    if (fault || (error !== gl.NO_ERROR && !gl.isContextLost())) throw new Error(fault || `WebGL error ${error}`);
    return did;
  }
}
