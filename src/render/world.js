// Sky, sun, trees, zone markers and particles.

import * as THREE from '../../vendor/three.module.js';
import { PROPS, MARKERS, lookOf } from '../props.js';
import { lanesOf } from '../lanes.js';
import { loadModel } from './models.js';
import { REAL } from './plants.js';
import { meshOf, placeOf } from './lying.js';
import { living, leafMaterial } from './leaves.js';
import { grainMaterial, picturesOf, logShadow, stoneOf, woodOf, dressing, dress, dressed } from './grain.js';
import { formOf } from '../lying.js';
import { Habitat } from '../habitat.js';

const FAR_LAYER = 1;      // what is only there to throw a shadow into the far shadow map, and is never seen itself
const FAR_REACH = 120, FAR_STEP = 20;   // that map reaches so many metres round the truck, and is drawn again when it has gone so far from its middle

export const SUN_DIR = new THREE.Vector3(0.52, 0.56, 0.64).normalize();
const HORIZON = new THREE.Color(0xc9d9df);

/** Merge pre-transformed geometries into one, painting each part with a flat vertex colour. */
export function merged(parts) {
  const list = parts.map(([g, c]) => [g.index ? g.toNonIndexed() : g, new THREE.Color(c)]);
  const n = list.reduce((s, [g]) => s + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const [g, c] of list) {
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    for (let i = 0; i < g.attributes.position.count; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; }
    o += g.attributes.position.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(0x3f78b8) }, uHorizon: { value: HORIZON.clone() }, uGround: { value: new THREE.Color(0x6f6a5c) },
      uSun: { value: SUN_DIR.clone() }, uSunCol: { value: new THREE.Color(0xfff1d0) }, uTime: { value: 0 },
    },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 uTop, uHorizon, uGround, uSun, uSunCol; uniform float uTime; varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec3 d = normalize(vDir);
        vec3 c = mix(uHorizon, uTop, pow(clamp(d.y, 0.0, 1.0), 0.5));
        c = mix(c, uGround, smoothstep(0.0, -0.3, d.y));
        float s = max(dot(d, uSun), 0.0);
        c += uSunCol * (pow(s, 700.0) * 8.0 + pow(s, 10.0) * 0.16);
        if (d.y > 0.0) {
          vec2 p = d.xz / (d.y + 0.12) * 1.6 + vec2(uTime * 0.006, 0.0);
          float n = vnoise(p) * 0.5 + vnoise(p * 2.1) * 0.3 + vnoise(p * 4.3) * 0.2;
          c = mix(c, vec3(1.0, 0.98, 0.95), smoothstep(0.55, 0.85, n) * 0.75 * smoothstep(0.0, 0.25, d.y));
        }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * Let a second shadow map shade the sun beyond the first one. A light without brightness carries it, and three.js would only take that light's own shine away with it; so its light shader is
 * changed here, before any material is compiled: where a scene has two such maps, the second one is the first light's too. Returns false where the text it looks for is another one.
 */
export function farShade(chunks = THREE.ShaderChunk) {
  if (chunks.lights_fragment_begin.includes('farShade')) return true;
  const two = 'defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2 && defined( SHADOWMAP_TYPE_PCF )', L = chunks.lights_fragment_begin, loop = L.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), rest = L.slice(loop);
  const body = /(for \( int i = 0; i < NUM_DIR_LIGHTS; i \+\+ \) \{)([\s\S]+?)(RE_Direct\([^;]+;)(\s+\}\s+#pragma unroll_loop_end)/, coord = 'varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];', sum = 'vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * shadowWorldPosition;', F = chunks.shadowmap_pars_fragment, at = F.lastIndexOf('#endif');
  if (loop < 0 || !body.test(rest) || at < 0 || !F.includes('uniform sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];') || ![F, chunks.shadowmap_pars_vertex].every((c) => c.includes(coord)) || !chunks.shadowmap_vertex?.includes(sum)) return false;
  chunks.lights_fragment_begin = L.slice(0, loop) + rest.replace(body, (_, head, all, light, end) => `${head}
    #if !( ${two} ) || UNROLLED_LOOP_INDEX == 0${all}
      #if ${two} && ! defined( NO_FAR_SHADE )
        if ( receiveShadow ) directLight.color *= farShade();
      #endif
      ${light}
    #endif${end}`);
  // What is marked NO_FAR_SHADE has no use for the place in the second map, and leaves have so many corners that working it out for each would tell.
  const less = `#ifdef NO_FAR_SHADE\n varying vec4 vDirectionalShadowCoord[ 1 ];\n #else\n ${coord}\n #endif`;
  chunks.shadowmap_pars_vertex = chunks.shadowmap_pars_vertex.replace(coord, () => less);
  chunks.shadowmap_vertex = chunks.shadowmap_vertex.replace(sum, () => `\n#if ! defined( NO_FAR_SHADE ) || UNROLLED_LOOP_INDEX == 0\n ${sum}\n #endif\n`);
  chunks.shadowmap_pars_fragment = `${F.slice(0, at).replace(coord, () => less)}
  #if NUM_DIR_LIGHT_SHADOWS == 2 && defined( SHADOWMAP_TYPE_PCF ) && ! defined( NO_FAR_SHADE )
    float farShade() {
      vec2 in1 = abs( vDirectionalShadowCoord[ 0 ].xy - 0.5 ), in2 = abs( vDirectionalShadowCoord[ 1 ].xy - 0.5 );
      float there = smoothstep( 0.42, 0.5, max( in1.x, in1.y ) ) * ( 1.0 - smoothstep( 0.42, 0.5, max( in2.x, in2.y ) ) );
      if ( there <= 0.0 ) return 1.0;
      return mix( 1.0, texture( directionalShadowMap[ 1 ], vDirectionalShadowCoord[ 1 ].xyz + vec3( 0.0, 0.0, directionalLightShadows[ 1 ].shadowBias ) ), there );   // one look: they are far off, and soft as they are
    }
  #endif
  #endif`;
  return true;
}

/** The shadows of trees far off. Neither the trees nor the sun move, so their map is drawn again only now and then. light: the one that carries it. */
export function farShadows(scene) {
  const light = new THREE.DirectionalLight(0xffffff, 0), shadow = light.shadow, c = shadow.camera, can = farShade();
  light.castShadow = true; light.visible = false; shadow.mapSize.set(2048, 2048); shadow.autoUpdate = false; shadow.bias = -0.001; shadow.normalBias = 0.3;
  c.left = c.bottom = -FAR_REACH; c.right = c.top = FAR_REACH; c.near = 1; c.far = 700; c.layers.set(FAR_LAYER); scene.add(light, light.target);
  if (!can) console.warn('Trees far off are drawn without shadows: the light shader of three.js is another one than farShade in src/render/world.js expects.');
  let drawn = -1; const at = light.target.position;
  return {
    light,
    set(on) { if (light.visible === (on && can)) return; light.visible = on && can; drawn = -1; if (!light.visible) { shadow.map?.depthTexture?.dispose(); shadow.map?.dispose(); shadow.map = null; } },
    /** focus: where the truck is; trees: how often the trees have changed (buildTrees). */
    update(focus, trees) {
      if (!light.visible || (trees === drawn && Math.max(Math.abs(at.x - focus.x), Math.abs(at.z - focus.z)) <= FAR_STEP)) return;
      drawn = trees; at.copy(focus); light.position.copy(focus).addScaledVector(SUN_DIR, 350); shadow.needsUpdate = true;
    },
  };
}

export function buildAtmosphere(scene, renderer) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), skyMaterial());
  sky.scale.setScalar(4000); sky.frustumCulled = false; sky.renderOrder = -10;
  scene.add(sky);
  scene.fog = new THREE.FogExp2(HORIZON.getHex(), 0.0015);

  // Image-based ambient light from the same sky.
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(sky.geometry, sky.material); envSky.scale.setScalar(50); envScene.add(envSky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.02, 0.1, 200).texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();

  const sun = new THREE.DirectionalLight(0xfff0d8, 3.1);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -26; sc.right = 26; sc.top = 26; sc.bottom = -26; sc.near = 1; sc.far = 260;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);
  const distant = farShadows(scene);
  scene.add(new THREE.HemisphereLight(0xcfe2f5, 0x5d5040, 0.35));

  let span = 26;
  return {
    sky, sun, far: distant.light,
    /** With shadows of trees far off, or without. */
    distant(on) { distant.set(on); },
    /** trees: how often what stands on the ground has changed (buildTrees), for its shadows far off. */
    update(camera, focus, time, trees = 0) {
      distant.update(focus, trees);
      sky.position.copy(camera.position); sky.material.uniforms.uTime.value = time;
      sun.target.position.copy(focus); sun.position.copy(focus).addScaledVector(SUN_DIR, 120 * span / 26);
    },
    /** Half-width in metres of the square around the focus that gets shadows: 26 for driving, more for the editor's wide views. */
    shadowSpan(half) {
      if (Math.abs(half - span) < span * 0.08) return;
      span = half;
      sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.far = 260 * half / 26;
      sc.updateProjectionMatrix();
    },
    /** The side of the shadow map, pixels. */
    shadowSize(size) {
      if (sun.shadow.mapSize.x === size) return;
      sun.shadow.mapSize.set(size, size);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }   // the next frame makes one of the new size
    },
  };
}

// The shapes the built-in kinds of tree are drawn from (see "shape" in props.js).
const cone = (r, h, y) => new THREE.ConeGeometry(r, h, 7).translate(0, y + h / 2, 0);
const blob = (r, x, y, z) => new THREE.IcosahedronGeometry(r, 1).translate(x, y, z);
const SHAPES = {
  conifer: () => merged([[new THREE.CylinderGeometry(0.12, 0.22, 3.4, 6).translate(0, 1.7, 0), 0x4a3524],
    [cone(2.1, 3.4, 2.4), 0x2c4a2a], [cone(1.65, 3.0, 4.5), 0x325230], [cone(1.2, 2.6, 6.3), 0x375a33], [cone(0.72, 2.2, 7.8), 0x3d6338]]),
  broadleaf: () => merged([[new THREE.CylinderGeometry(0.13, 0.22, 4.8, 6).translate(0, 2.4, 0), 0x5a4630],
    [blob(2.3, 0, 6.3, 0), 0x5d7a2c], [blob(1.7, 1.3, 5.3, 0.4), 0x6a8733], [blob(1.6, -1.0, 5.6, -0.9), 0x55702a]]),
  bush: () => merged([[blob(0.66, 0, 0.84, 0), 0x55742c], [blob(0.5, 0.45, 0.52, 0.15), 0x648535], [blob(0.48, -0.4, 0.5, 0.3), 0x4b6828], [blob(0.44, -0.08, 0.46, -0.48), 0x5d7c30]]),
};

// The same trees from afar, for light graphics: a tenth to a fifth of the triangles.
const stem = (top, bottom, h) => new THREE.CylinderGeometry(top, bottom, h, 3, 1, true).translate(0, h / 2, 0);
const FAR_SHAPES = {
  conifer: () => merged([[stem(0.12, 0.22, 3.4), 0x4a3524], [new THREE.ConeGeometry(2.0, 5.2, 6, 1, true).translate(0, 5.0, 0), 0x2f4e2d], [new THREE.ConeGeometry(1.2, 4.2, 6, 1, true).translate(0, 7.9, 0), 0x395e35]]),
  broadleaf: () => merged([[stem(0.13, 0.22, 4.8), 0x5a4630], [new THREE.IcosahedronGeometry(2.4, 0).translate(0, 6.3, 0), 0x5d7a2c], [new THREE.IcosahedronGeometry(2.0, 0).translate(0.4, 5.3, -0.2), 0x64822f]]),
};

// What the realistic level draws the same kinds as. A kind with two looks is shared out between them.
const LOOKS = { conifer: ['spruce', 'spruce', 'pine'], broadleaf: ['oak', 'birch'], bush: ['bush'] };
const NEAR = 60, STEP = 6;   // trees within NEAR metres get all their leaves, and rocks and logs all their faces; looked at again every STEP metres
const NEAR_LIGHT = 20;       // for rocks and logs with light graphics: far enough that the truck stands on the faces the tyres feel

/** What share of the trees around a place are conifers, 0 .. 1, or NaN where there are no trees: a function of x and z. */
function coniferShare(t) {
  const n = Math.ceil(t.size / 16), all = new Uint16Array(n * n), con = new Uint16Array(n * n), at = (v) => Math.min(n - 1, Math.max(0, Math.floor((v + t.half) / 16)));
  for (const o of t.trees) if (PROPS[o.kind].solid === 0.5) { const k = at(o.z) * n + at(o.x); all[k]++; if (PROPS[o.kind].shape === 'conifer') con[k]++; }
  return (x, z) => { let a = 0, c = 0; for (let j = at(z - 16); j <= at(z + 16); j++) for (let i = at(x - 16); i <= at(x + 16); i++) { a += all[j * n + i]; c += con[j * n + i]; } return c / a; };
}

/** Everything on the ground (terrain.trees), each kind drawn as props.js says: from a built-in shape, from a model, or, for what lies there, from its stamp. */
export function buildTrees(scene, terrain) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0 }); mat.defines.NO_FAR_SHADE = 1;   // a tree in the shade of another one far off does not show
  // Per kind, the pieces to draw at every one of them. A kind with a model has none until the model has loaded.
  const pieces = PROPS.map((k) => (k.shape ? [{ geo: SHAPES[k.shape](), mat: k.solid ? mat : living(mat.clone(), { bends: true }), at: null, tint: true }] : []));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  let changes = 0, thrown = null;   // thrown: what throws the shadows far off, by the shape of the tree
  let meshes = [], real = false, light = false, leaves = null, soft = null;   // soft: leaves that lie down under the truck
  const looks = new Map();   // the realistic shapes, made when they are first drawn: look -> { near, far, size }
  const farGeo = new Map();   // the simple shapes, made when they are first drawn
  let groups = [], seen = null;
  // What lies on the ground is drawn in stone or in wood: one material for all rocks, one for all logs and one for stumps and roots, by how much is drawn. Made when the first of them is,
  // and its pictures with it: while the page still loads, and not in the first frame.
  const grains = new Map(), setOf = (k) => (k.of === 'rock' ? 'stone' : 'wood'); let shadow = null;
  const grainOf = (k) => { const set = setOf(k), log = !!k.long, key = `${set} ${log} ${real} ${light}`; if (!grains.has(key)) { picturesOf(set); grains.set(key, grainMaterial(set, { log, grown: real, light })); } return grains.get(key); };
  let pooled = null;   // the pools that the rocks were last looked at with
  /** What each thing is of and what grows on it: by the ground and the woods round it, and the water it stands in. */
  const lookAround = () => {
    pooled = terrain.pooled; seen = null;
    const mine = groups.filter((g) => g.things); if (!mine.length) return;
    const habitat = new Habitat(terrain), near = coniferShare(terrain);
    for (const g of mine) g.things = g.list.map((o) => { const wood = habitat.woodAt(o.x, o.z); return setOf(g.k) === 'stone' ? stoneOf(terrain, o, wood) : woodOf(terrain, o, wood, near(o.x, o.z)); });
  };
  const shade = (t) => c.setScalar(0.8 + ((t.rot * 7.3) % 1) * 0.4);
  const place = (mesh, i, t, k, at, tint, size = 1) => {
    const wide = t.r / k.drawn[0];
    p.set(t.x, t.y, t.z); q.setFromAxisAngle(up, t.rot); s.set(wide * size, t.h / k.drawn[1] * size, wide * size);
    m.compose(p, q, s); if (at) m.multiply(at);
    mesh.setMatrixAt(i, m);
    if (tint) mesh.setColorAt(i, shade(t));
  };
  const instanced = (geo, material, n, shadow) => {
    const mesh = new THREE.InstancedMesh(geo, material, Math.max(1, n));
    mesh.castShadow = shadow; mesh.frustumCulled = false;
    scene.add(mesh); meshes.push(mesh);
    return mesh;
  };
  /** Draw terrain.trees as it is now. Call again after trees are planted, removed or moved. */
  const refresh = () => {
    for (const old of meshes) { scene.remove(old); old.dispose(); }
    meshes = []; groups = []; seen = null;
    PROPS.forEach((k, kind) => {
      if (k.lies) {   // solid ground to the truck, so it is drawn whatever is left out of nature
        for (let look = 0; look < k.looks; look++) {
          const mine = terrain.trees.filter((t) => t.kind === kind && lookOf(k, t.rot) === look);
          if (!mine.length) continue;
          const { near, far } = meshOf(kind, look), draw = (geo, casts) => { const mesh = instanced(dressing(geo, mine.length), grainOf(k), mine.length, casts); mesh.receiveShadow = true; if (k.long) mesh.customDepthMaterial = shadow ||= logShadow(); return mesh; };
          groups.push({ k, list: mine, things: [], forms: k.long ? mine.map(formOf) : null, reach: light ? NEAR_LIGHT : NEAR, near: draw(near, true), far: draw(far, false) });
        }
        return;
      }
      const list = terrain.trees.filter((t) => t.kind === kind), names = real && LOOKS[k.id];
      if (names) {
        names.forEach((name, j) => {
          const mine = list.filter((t) => Math.floor((t.rot * 3.7 % 1) * names.length) === j);
          if (!mine.length) return;
          if (!looks.has(name)) { const L = REAL[name]; looks.set(name, L.near ? { near: L.near(), far: L.far(), size: 1 } : { near: L(), far: null, size: k.drawn[1] }); }
          const L = looks.get(name);
          groups.push({ k, size: L.size, list: mine, near: instanced(L.near, k.solid ? leaves : soft, mine.length, true), far: L.far && instanced(L.far, leaves, mine.length, false) });
        });
        return;
      }
      if (light && list.length && FAR_SHAPES[k.shape]) {
        if (!farGeo.has(k.shape)) farGeo.set(k.shape, FAR_SHAPES[k.shape]());
        const [{ geo, mat: own }] = pieces[kind];
        groups.push({ k, size: 1, list, near: instanced(geo, own, list.length, true), far: instanced(farGeo.get(k.shape), own, list.length, false) });
        return;
      }
      for (const piece of pieces[kind]) {
        const mesh = instanced(piece.geo, piece.mat, list.length, true);
        mesh.count = list.length;
        list.forEach((t, i) => place(mesh, i, t, k, piece.at, piece.tint));
      }
    });
    lookAround();
    if (thrown) for (const old of thrown) { scene.remove(old); old.dispose(); }
    thrown = []; changes++;
    if (!light) PROPS.forEach((k, kind) => {
      if (!FAR_SHAPES[k.shape]) return;
      const list = terrain.trees.filter((t) => t.kind === kind); if (!list.length) return;
      if (!farGeo.has(k.shape)) farGeo.set(k.shape, FAR_SHAPES[k.shape]());
      const mesh = new THREE.InstancedMesh(farGeo.get(k.shape), mat, list.length); mesh.layers.set(FAR_LAYER); mesh.castShadow = true; mesh.frustumCulled = false;
      list.forEach((t, i) => place(mesh, i, t, k, null, false)); scene.add(mesh); thrown.push(mesh);
    });
  };
  const settled = (g, a, b) => { for (const [mesh, n] of [[g.near, a], [g.far, b]]) if (mesh) { mesh.count = n; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; if (g.things) dressed(mesh); } };
  /** Where things come in two shapes (trees when realistic or with light graphics, rocks and logs always): the full one near the eye, the simpler one far off. */
  const update = (eye) => {
    if (terrain.pooled !== pooled) lookAround();
    if (!groups.length || (seen && Math.hypot(seen.x - eye.x, seen.z - eye.z) < STEP)) return;
    seen = { x: eye.x, z: eye.z };
    for (const g of groups) {
      let a = 0, b = 0;
      if (g.things) {
        g.list.forEach((t, j) => { const near = Math.hypot(t.x - eye.x, t.z - eye.z) < g.reach, mesh = near ? g.near : g.far, i = near ? a++ : b++; mesh.setMatrixAt(i, placeOf(t, m)); dress(mesh, i, g.things[j], g.forms && g.forms[j], t.h); });
        settled(g, a, b); continue;
      }
      for (const t of g.list) if (!g.far || Math.hypot(t.x - eye.x, t.z - eye.z) < NEAR) place(g.near, a++, t, g.k, null, true, g.size); else place(g.far, b++, t, g.k, null, true, g.size);
      settled(g, a, b);
    }
  };
  /** Trees with leaves and bark (true), or as plain shapes. */
  const setReal = (on) => { if (on === real) return; real = on; if (on && !leaves) { leaves = leafMaterial(); soft = leafMaterial({ bends: true }); } refresh(); };
  /** Light graphics: plain trees far off are drawn simpler, and only those near the eye throw a shadow. */
  const setLight = (on) => { if (on === light) return; light = on; refresh(); };
  PROPS.forEach((k, kind) => {
    if (!k.model) return;
    loadModel(k.model).then((root) => {
      root.updateMatrixWorld(true);
      root.traverse((o) => { if (o.isMesh) pieces[kind].push({ geo: o.geometry, mat: o.material, at: o.matrixWorld.clone(), tint: false }); });
      refresh();
    }).catch((e) => console.warn(`${k.name} is not drawn:`, e.message));
  });
  refresh();
  /** Get ready for rocks and logs where there are none yet, or the first one laid in the editor would hold up the page. */
  const prepare = () => { picturesOf('stone'); setTimeout(() => picturesOf('wood'), 300); };   // not both at once: each takes a tenth of a second or more
  return { refresh, update, setReal, setLight, prepare, get changes() { return changes; } };
}

/** A striped pole with a pennant at every place the number keys jump to, and a pair of green ones at each finish. */
export function buildMarkers(scene, terrain) {
  const pole = (flag) => merged([[new THREE.CylinderGeometry(0.035, 0.035, 3.2, 6).translate(0, 1.6, 0), MARKERS.pole], [new THREE.BoxGeometry(0.02, 0.42, 0.75).translate(0, 2.95, 0.4), flag]]);
  const start = pole(MARKERS.start), finish = pole(MARKERS.finish);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  let poles = [];
  const _b = new Float64Array(3), floor = (x, z) => { terrain.bare(x, z, _b); return _b[0]; };   // a pole stands on the ground, not on a log that lies there
  const put = (geo, x, z, rot) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, floor(x, z) - 0.1, z); m.rotation.y = rot; m.castShadow = true;
    scene.add(m); poles.push(m);
  };
  /** Set the poles out afresh, on the ground as it is now. Call again when the ground, a road, a start or a finish has changed. Returns the lanes it went by (lanesOf). */
  const rebuild = () => {
    for (const m of poles) scene.remove(m);
    poles = [];
    for (const z of terrain.zones) put(start, z.x - Math.cos(z.heading) * 4.5, z.z + Math.sin(z.heading) * 4.5, z.heading);
    const lanes = lanesOf(terrain);
    for (const { path, reach } of lanes) {   // a finish stands across the way that leads to it, which may be a road
      const [[x, z], [gx, gz]] = path.slice(-2), dir = Math.atan2(gx - x, gz - z), ox = Math.cos(dir) * (reach + 0.8), oz = -Math.sin(dir) * (reach + 0.8);
      put(finish, gx - ox, gz - oz, dir); put(finish, gx + ox, gz + oz, dir);
    }
    return lanes;
  };
  rebuild();
  return { rebuild };
}

/** Dust, mud clods and spray: a fixed pool of soft sprites. */
export class Particles {
  constructor(scene, count = 900) {
    this.n = count; this.next = 0;
    this.pos = new Float32Array(count * 3); this.vel = new Float32Array(count * 3);
    this.col = new Float32Array(count * 4); this.size = new Float32Array(count);
    this.life = new Float32Array(count); this.age = new Float32Array(count).fill(1e9);
    this.floor = new Float32Array(count).fill(-1e4);   // the ground a cloud of dust stands on: it thins out towards that, and is not cut off by it
    this.grow = new Float32Array(count); this.grav = new Float32Array(count); this.alpha = new Float32Array(count);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1)); geo.setAttribute('aFloor', new THREE.BufferAttribute(this.floor, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uScale: { value: 600 }, tShadow: { value: null }, uShadow: { value: new THREE.Matrix4() }, uShade: { value: 0 } },
      vertexShader: `attribute vec4 aCol; attribute float aSize, aFloor; uniform float uScale, uShade; uniform mat4 uShadow; uniform highp sampler2DShadow tShadow; varying vec4 vCol; varying vec2 vOver;
        void main() { vCol = aCol; vOver = vec2(position.y - aFloor, aSize);
          if (uShade > 0.0) { vec3 s = (uShadow * vec4(position, 1.0)).xyz; vec2 off = abs(s.xy - 0.5); if (max(off.x, off.y) < 0.49 && s.z < 1.0) vCol.rgb *= mix(0.4, 1.0, texture(tShadow, vec3(s.xy, s.z - 0.002))); }   // in the shade it is dark
          vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uScale / max(-mv.z, 0.3); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec4 vCol; varying vec2 vOver; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = vCol.a * smoothstep(1.0, 0.25, d) * smoothstep(0.0, 0.3 * vOver.y, vOver.x + (0.5 - gl_PointCoord.y) * vOver.y); if (a < 0.004) discard; gl_FragColor = vec4(vCol.rgb, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false; this.points.renderOrder = 5;
    scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, r, g, b, alpha, size, life, grow, grav) {
    const i = this.next; this.next = (i + 1) % this.n;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b;
    this.alpha[i] = alpha; this.size[i] = size; this.life[i] = life; this.age[i] = 0; this.grow[i] = grow; this.grav[i] = grav; this.floor[i] = grav < 0 ? y - 0.12 : -1e4;
  }

  /** sun: the light whose shadow map says where there is shade; without it all of it is in the sun. */
  update(dt, viewportHeight, sun = null) {
    const { pos, vel, col, age, life, size, grow, grav, alpha } = this;
    for (let i = 0; i < this.n; i++) {
      if (age[i] >= life[i]) { if (col[i * 4 + 3] !== 0) { col[i * 4 + 3] = 0; size[i] = 0; } continue; }
      age[i] += dt;
      const drag = grav[i] > 0 ? 0.4 : 1.6, k = Math.max(0, 1 - drag * dt);
      vel[i * 3] *= k; vel[i * 3 + 1] = vel[i * 3 + 1] * k - grav[i] * dt; vel[i * 3 + 2] *= k;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      size[i] += grow[i] * dt;
      const t = age[i] / life[i];
      col[i * 4 + 3] = alpha[i] * Math.min(1, t * 8) * (1 - t) * (1 - t);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = true; a.aCol.needsUpdate = true; a.aSize.needsUpdate = true; a.aFloor.needsUpdate = true;
    const u = this.mat.uniforms, map = sun && sun.shadow.map; u.uScale.value = viewportHeight * 0.9;
    u.uShade.value = map ? 1 : 0; u.tShadow.value = map ? map.depthTexture : null; if (map) u.uShadow.value = sun.shadow.matrix;   // the matrix itself: three.js sets it just before the map is drawn
  }
}
