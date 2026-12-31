// Draws the heightfield as 64 x 64 cell chunks at four levels of detail.
// The finest level uses exactly the triangles the physics samples.

import * as THREE from '../../vendor/three.module.js';
import { simplex } from '../terrain.js';
import { RUT } from '../physics/config.js';
import { SURFACES, SURF } from '../surfaces.js';
import { mudBelow, mudThin } from '../rutMud.js';
import { dugDepth, mudAt, poolDepth } from '../terrainEdit.js';
import { poolMesh, farPools, poolMaterial, lakeMaterial, MURKY } from './pools.js';
import { Kinds, soilMaterial, rutMudMaterial, pitMudMaterial, plainSoil } from './soil.js';

const CH = 64;
const STRIDE = [1, 2, 4, 8], DIST = [70, 180, 400];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// The two tones of each surface, and of what the wheels leave in its ruts, as colours. The numbers are in surfaces.js.
export const TONES = SURFACES.map((s) => s.tones.map((h) => new THREE.Color(h)));
export const RUT_TONES = SURFACES.map((s) => s.rutTones.map((h) => new THREE.Color(h)));
/** How strongly a rut `wear` levels worn (of RUT.levels) shows: lightly worn tracks already read as a road. */
export const rutShow = (wear) => Math.min(1, 1.8 * wear / RUT.levels);
/** The mud in ruts, from stiff to thin. */
export const MUD_TONES = [new THREE.Color(0x5e432b), new THREE.Color(0x4a3320)];
const LAST = 1;   // the ground is drawn after all else that is solid: it takes the longest for a pixel, and so none is reckoned that a tree or the truck hides
const CHURNED = 0.3;   // how thin the mud of muddy ground is, 0 stiff .. 1 thin; in its ruts thinner
const PAINT = new THREE.Color(0xd8d2bd), SNOW = new THREE.Color(0xeef1f2);

/** How much snow lies at (x, z) on ground more than 70 m high, 0 .. 1. up: how far its normal points up. */
const snow = (noise, x, z, h, up) => clamp((h - 70 + 25 * noise(x * 0.02, z * 0.02)) / 45, 0, 1) * clamp(up * 2.4 - 0.9, 0, 1);
/** Does snow stay on this surface? On the country, grass and rock, it does. A road is of something else and is driven clear, or one could not see where it goes. */
export const snowy = (surface) => surface === SURF.GRASS || surface === SURF.ROCK;
/**
 * How much of the snow stays at point (i, j) of the ground's grid, 0 .. 1: all of it on the country, and from the edge of a road inwards less and less, to none 1.5 m from it.
 * With all or nothing at every point the edge would be a row of teeth, as large as the cells of the grid.
 */
function snowLeft(t, i, j) {
  const S = t.surf, N = t.n, step = Math.max(1, Math.round(0.5 / t.cell)), row = (b) => clamp(j + b * step, 0, N) * t.nv; let all = 0, on = 0;
  if (snowy(S[row(0) + i] & 7)) return 1;
  for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (a * a + b * b < 11) { all++; if (snowy(S[row(b) + clamp(i + a * step, 0, N)] & 7)) on++; }
  return clamp(2 * on / all, 0, 1);
}

// Drawn into the ground shader for the terrain editor: contour lines, a tint on steep ground, and the brush.
// All of it is off (zero) while driving.
function addOverlay(material, u) {
  const own = material.onBeforeCompile;
  material.onBeforeCompile = (shader) => {
    own(shader);
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEdPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEdPos; uniform vec3 uEd; uniform vec4 uBrush; uniform vec3 uMark; uniform vec3 uBrushCol;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uEd.x > 0.0) {   // a line every metre, a heavier one every five; offset so level pads do not sit on a line
          float h = vEdPos.y - 0.25, w = fwidth(h), on = step(2e-4, w);
          float minor = (1.0 - smoothstep(0.0, 1.5 * w, abs(fract(h + 0.5) - 0.5))) * (1.0 - smoothstep(0.12, 0.3, w));
          float major = (1.0 - smoothstep(0.0, 2.2 * w, abs(fract(h / 5.0 + 0.5) - 0.5) * 5.0)) * (1.0 - smoothstep(0.7, 1.6, w));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.06, 0.04), on * max(minor * 0.3, major * 0.55));
        }
        if (uEd.y > 0.0) {   // amber above 25 degrees, red above 40
          vec3 fn = normalize(cross(dFdx(vEdPos), dFdy(vEdPos)));
          float steep = degrees(acos(clamp(abs(fn.y), 0.0, 1.0)));
          vec3 tint = mix(vec3(1.0, 0.66, 0.1), vec3(0.95, 0.16, 0.1), smoothstep(36.0, 42.0, steep));
          diffuseColor.rgb = mix(diffuseColor.rgb, tint, 0.62 * smoothstep(23.0, 27.0, steep));
        }
        if (uEd.z > 0.0) {   // brush: outer ring, a fainter ring where the full effect ends, and a wash between
          float d = distance(vEdPos.xz, uBrush.xy), px = fwidth(d);
          float ring = 1.0 - smoothstep(px, px * 2.5, abs(d - uBrush.z));
          float core = (1.0 - smoothstep(px * 0.5, px * 1.5, abs(d - uBrush.w))) * 0.4;
          float wash = (1.0 - smoothstep(uBrush.w, uBrush.z, d)) * 0.12;
          float dm = distance(vEdPos.xz, uMark.xy), pm = fwidth(dm);
          float mark = uMark.z > 0.0 ? 1.0 - smoothstep(pm, pm * 2.5, abs(dm - uMark.z)) : 0.0;
          float a = max(max(ring, mark), max(core, wash));
          diffuseColor.rgb = mix(diffuseColor.rgb, uBrushCol, a);
          totalEmissiveRadiance += uBrushCol * max(ring, mark) * 0.7;
        }`);
  };
}

// Where the sky is looked for from a point of the ground: in four directions and against each of them, at these distances, metres.
const AROUND = [0.5, 1, 2, 3], WAYS = [[1, 0], [0, 1], [Math.SQRT1_2, Math.SQRT1_2], [Math.SQRT1_2, -Math.SQRT1_2]], LOOKS = WAYS.length * AROUND.length;
const steps = new Map();   // for a grid, by its cell and its width: how many points on that is, as [across, along, both in one]
function stepsOf(t) {
  const key = `${t.cell} ${t.nv}`; let l = steps.get(key);
  if (!l) { l = new Int32Array(LOOKS * 3); WAYS.forEach(([x, z], w) => AROUND.forEach((r, k) => { const a = Math.round(x * r / t.cell), b = Math.round(z * r / t.cell); l.set([a, b, b * t.nv + a], (w * AROUND.length + k) * 3); })); steps.set(key, l); }
  return l;
}
/** How much of the sky the point (i, j) of the ground's grid sees, 0 .. 1, at height y: all of it on the level and on an even slope, less in a rut, a ditch or at the foot of a step. l: stepsOf(t). */
export function openSky(t, i, j, y, l = stepsOf(t)) {
  const H = t.heights, N = t.n, nv = t.nv, k = j * nv + i, far = Math.ceil(AROUND[AROUND.length - 1] / t.cell), inside = i >= far && j >= far && i <= N - far && j <= N - far; let shut = 0, most = 0;
  for (let n = 0; n < LOOKS; n++) {
    const a = l[n * 3], b = l[n * 3 + 1], both = l[n * 3 + 2], q = n % AROUND.length;
    const h = inside ? H[k + both] + H[k - both] : H[clamp(j + b, 0, N) * nv + clamp(i + a, 0, N)] + H[clamp(j - b, 0, N) * nv + clamp(i - a, 0, N)];   // both ways together, so that a slope takes nothing
    const s = (h / 2 - y) / AROUND[q]; if (s > most) most = s;
    if (q === AROUND.length - 1) { if (most > 0) shut += most / (0.6 + most); most = 0; }
  }
  return 1 - 0.9 * shut / WAYS.length;
}

export class TerrainView {
  constructor(terrain, scene) {
    this.t = terrain; this.noise = simplex(977); this.scene = scene;
    this.material = soilMaterial();
    // uEd: contours on, steepness on, brush on. uBrush: x, z, radius, inner radius. uMark: x, z, radius of a second ring.
    this.overlay = { uEd: { value: new THREE.Vector3() }, uBrush: { value: new THREE.Vector4() }, uMark: { value: new THREE.Vector3() }, uBrushCol: { value: new THREE.Color(0xffb320) } };
    addOverlay(this.material, this.overlay);
    this.rutMud = rutMudMaterial();
    this.water = poolMaterial(scene.environment); addOverlay(this.water, this.overlay);   // the brush shows on the water too, for what is under it does not
    this.pooled = terrain.pooled; this.poolY = terrain.poolY;   // the water of the pools as it was last looked at (see _syncPools)
    this.group = new THREE.Group(); scene.add(this.group);
    this.detail = 1;   // how far each level of detail reaches, times DIST: less with light graphics
    this.chunks = []; this.dirty = [];
    const nc = this.nc = terrain.n / CH;
    for (let cz = 0; cz < nc; cz++) for (let cx = 0; cx < nc; cx++) {
      const mesh = new THREE.Mesh(undefined, this.material);
      mesh.matrixAutoUpdate = false; mesh.receiveShadow = true; mesh.visible = false; mesh.renderOrder = LAST;
      this.group.add(mesh);
      this.chunks.push({ cx, cz, mesh, lod: -1, geos: [null, null, null, null], wx: (cx + 0.5) * CH * terrain.cell - terrain.half, wz: (cz + 0.5) * CH * terrain.cell - terrain.half });
    }

    this.apron = terrain.lab ? this._apron(terrain.lab) : null; if (this.apron) this.group.add(this.apron);

    const water = new THREE.Mesh(new THREE.PlaneGeometry(terrain.size, terrain.size), lakeMaterial());
    water.rotation.x = -Math.PI / 2; water.position.y = terrain.waterY; water.renderOrder = 2; scene.add(water);
    this.mudGeo = new THREE.CircleGeometry(1, 48);
    this.mudMat = pitMudMaterial(); addOverlay(this.mudMat, this.overlay);   // and on a mud pit
    this.mud = [];
    this.syncMud();
  }

  // A lab pad is small, so its edge would be in plain view: level ground at the pad's height carries on to the horizon. Where the pad's
  // edge is at another height, as on a trail map, the country goes on beyond it and comes down (or up) to that level in the distance.
  _apron(lab) {
    const { half: h, n: N, nv, heights: H } = this.t, R = 3000, y = lab.level, a = TONES[lab.surface][0], b = TONES[lab.surface][1];
    const pos = [], col = [], idx = [], rim = [];   // rim: the pad's border, all the way round; edge: those of its grid points that every level of detail has
    for (const [x, z, dx, dz] of [[0, 0, 0, 1], [0, N, 1, 0], [N, N, 0, -1], [N, 0, -1, 0]]) for (let i = 0; i < N; i++) rim.push([x + dx * i, z + dz * i]);
    const edge = rim.filter((_, i) => i % 8 === 0);
    const off = edge.map(([x, z]) => H[z * nv + x] - y), most = Math.max(...off.map(Math.abs)), far = most > 0.01 ? clamp(3.5 * most, 60, 450) : 0, m = edge.length;
    const soft = off.map((_, i) => { let s = 0; for (let j = -12; j <= 12; j++) s += off[(i + j + m) % m]; return s / 25; });   // further out the bumps of the edge are gone, or they would run away from it as spokes
    const rings = far ? [0, 0.05, 0.1, 0.17, 0.25, 0.35, 0.47, 0.6, 0.75, 1].map((q) => q * far) : [0];
    for (const d of [...rings, R]) edge.forEach(([x, z], i) => {
      const s = (h + d) / h, wx = (x * this.t.cell - h) * s, wz = (z * this.t.cell - h) * s, q = far ? clamp(d / far, 0, 1) : 1, fade = 1 - q * q * (3 - 2 * q), k = clamp(q * 6, 0, 1);
      const tone = d < far ? clamp(0.5 + 0.42 * this.noise(wx * 0.03, wz * 0.03), 0, 1) : 0.5;
      pos.push(wx, y + (off[i] + (soft[i] - off[i]) * k) * fade * (1 + 0.12 * k * this.noise(wx * 0.013, wz * 0.013)), wz);
      col.push(a.r + (b.r - a.r) * tone, a.g + (b.g - a.g) * tone, a.b + (b.b - a.b) * tone);
    });
    for (let r = 0; r < rings.length; r++) for (let i = 0; i < m; i++) { const p = r * m + i, q = r * m + (i + 1) % m; idx.push(p, p + m, q, q, p + m, q + m); }
    // Between those points the pad's edge is up to some centimetres off the apron's. Where the pad is the lower one the sky would show through, so a strip hangs from the apron there, down to below the pad.
    if (far) edge.forEach(([x, z], i) => { let low = Infinity; for (let j = -8; j <= 8; j++) { const [a, b] = rim[(i * 8 + j + rim.length) % rim.length]; low = Math.min(low, H[b * nv + a]); } pos.push(x * this.t.cell - h, low - 0.5, z * this.t.cell - h); col.push(0, 0, 0); });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    const kinds = new Kinds(pos.length / 3);
    for (let i = 0, up = geo.attributes.normal; i < pos.length; i += 3) { const sn = pos[i + 1] > 70 ? snow(this.noise, pos[i], pos[i + 2], pos[i + 1], up.getY(i / 3)) : 0; kinds.set(i / 3, lab.surface, 0, 0, sn, lab.surface === SURF.MUD ? CHURNED : 0); col[i] += (SNOW.r - col[i]) * sn; col[i + 1] += (SNOW.g - col[i + 1]) * sn; col[i + 2] += (SNOW.b - col[i + 2]) * sn; }
    if (far) {   // the strip is lit and coloured like the edge it hangs from
      const n = geo.attributes.normal, p = pos.length / 3 - m, hang = []; for (let i = 0; i < m; i++) { const j = (i + 1) % m; n.setXYZ(p + i, n.getX(i), n.getY(i), n.getZ(i)); for (let c = 0; c < 3; c++) col[(p + i) * 3 + c] = col[i * 3 + c]; hang.push(p + i, i, p + j, p + j, i, j); }
      geo.setIndex([...idx, ...hang]);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); kinds.on(geo);
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.matrixAutoUpdate = false; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.renderOrder = LAST;
    return mesh;
  }

  /** Light graphics: the ground with one look into its pictures for a pixel. */
  plain(on) { for (const m of [this.material, this.rutMud, this.mudMat]) plainSoil(m, on); }

  /** One wet disc per mud pit. Call again when the pits change. */
  syncMud() {
    for (const m of this.mud) this.scene.remove(m);
    this.mud = this.t.mudPits.map((p) => {
      const m = new THREE.Mesh(this.mudGeo, this.mudMat);
      m.rotation.x = -Math.PI / 2; m.scale.set(p.rx, p.rz, 1); m.position.set(p.x, p.y, p.z); m.receiveShadow = true; m.renderOrder = LAST - 0.5;   // before the ground, which lies under it and is as costly
      this.scene.add(m);
      return m;
    });
  }

  /**
   * Show one of a chunk's meshes, with the water of its pools and, when it is the finest one, the mud in its ruts. Both are drawn before all else that
   * is seen through, whose order is 0 or more: a name tag, a truck drawn thin, the windows. Those stand over the ground and hide nothing, so they would be painted over.
   */
  _show(ch, geo) {
    ch.mesh.geometry = geo;
    this._cover(ch, 'mud', geo.userData.mud, this.rutMud, -2); this._cover(ch, 'water', geo.userData.water, this.water, -1);
  }

  _cover(ch, what, geo, material, order) {
    if (!geo) { if (ch[what]) ch[what].visible = false; return; }
    if (!ch[what]) {
      const m = ch[what] = new THREE.Mesh(geo, material);
      m.matrixAutoUpdate = false; m.receiveShadow = true; m.renderOrder = order;
      this.group.add(m);
    }
    ch[what].geometry = geo; ch[what].visible = true;
  }

  /** The water of the pools was found again. It may have changed far from where the ground did, so what shows it is redrawn wherever a level is another one now. */
  _syncPools() {
    const { pooled: A, poolY: a, nv } = this.t, B = this.pooled, b = this.poolY, nc = this.nc, rects = new Map();
    this.pooled = A; this.poolY = a;
    for (let k = 0; k < nv * nv; k++) {
      const p = A === null ? 0 : A[k], q = B === null ? 0 : B[k];
      if ((p | q) === 0 || (p && q && a[p] === b[q])) continue;
      const i = k % nv, j = (k - i) / nv, c = Math.floor(j / CH) * (nc + 1) + Math.floor(i / CH), rc = rects.get(c);
      if (!rc) rects.set(c, [i, j, i, j]); else { rc[0] = Math.min(rc[0], i); rc[2] = Math.max(rc[2], i); rc[3] = j; }
    }
    for (const rc of rects.values()) this.invalidate(rc);
  }

  /**
   * The heights or surfaces in grid rectangle rc = [ix0, iz0, ix1, iz1] changed. The chunks that show them
   * are redrawn by the next update() calls, nearest first, a few per frame so a huge brush stays fluid.
   */
  invalidate(rc) {
    if (this.onChange) this.onChange(rc);
    if (this.apron && (rc[0] <= 0 || rc[1] <= 0 || rc[2] >= this.t.n || rc[3] >= this.t.n)) { const old = this.apron; this.group.remove(old); old.geometry.dispose(); this.group.add(this.apron = this._apron(this.t.lab)); }   // the edge it goes on from has moved
    const reach = Math.max(9, Math.ceil(AROUND[AROUND.length - 1] / this.t.cell) + 1), nc = this.nc;   // a vertex's shading looks up to 8 cells to each side at the coarsest detail, and for the sky (openSky)
    const cx0 = Math.max(0, Math.floor((rc[0] - reach) / CH)), cx1 = Math.min(nc - 1, Math.floor((rc[2] + reach) / CH));
    const cz0 = Math.max(0, Math.floor((rc[1] - reach) / CH)), cz1 = Math.min(nc - 1, Math.floor((rc[3] + reach) / CH));
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const ch = this.chunks[cz * nc + cx];
      for (let k = 0; k < 4; k++) if (k !== ch.lod && ch.geos[k]) { ch.geos[k].dispose(); ch.geos[k] = null; }
      if (ch.lod >= 0 && !ch.dirty) { ch.dirty = true; this.dirty.push(ch); }
    }
  }

  _redraw(p, most = 10) {
    const list = this.dirty;
    if (list.length > most) list.sort((a, b) => Math.hypot(a.wx - p.x, a.wz - p.z) - Math.hypot(b.wx - p.x, b.wz - p.z));
    for (const ch of list.splice(0, most)) {
      if (!ch.dirty) continue;   // already rebuilt by a change of detail
      ch.dirty = false;
      const old = ch.geos[ch.lod];
      this._show(ch, ch.geos[ch.lod] = this._build(ch.cx, ch.cz, STRIDE[ch.lod]));
      if (old) old.dispose();
    }
  }

  /**
   * Pick a level of detail for every chunk around the camera. Builds at most `budget` meshes per call.
   * `near` is an optional second point that also gets full detail: the spot the editor is working on, or the truck.
   */
  update(cam, budget = 6, near = null) {
    if (this.t.pooled !== this.pooled) this._syncPools();
    if (this.dirty.length) this._redraw(near || cam);
    let built = 0;
    for (const ch of this.chunks) {
      let d = Math.hypot(cam.x - ch.wx, cam.z - ch.wz) - 23;
      if (near) d = Math.min(d, Math.hypot(near.x - ch.wx, near.z - ch.wz) - 23);
      const f = d / this.detail, lod = f < DIST[0] ? 0 : f < DIST[1] ? 1 : f < DIST[2] ? 2 : 3;
      if (lod === ch.lod) continue;
      if (!ch.geos[lod]) {
        if (built >= budget && ch.lod >= 0) continue;
        ch.geos[lod] = this._build(ch.cx, ch.cz, STRIDE[lod]); built++;
      }
      if (ch.dirty) { ch.dirty = false; if (ch.geos[ch.lod]) { ch.geos[ch.lod].dispose(); ch.geos[ch.lod] = null; } }   // what it showed was out of date
      this._show(ch, ch.geos[lod]); ch.mesh.visible = true; ch.lod = lod;
      if (lod >= 2) for (const k of [0, 1]) if (ch.geos[k]) { ch.geos[k].dispose(); ch.geos[k] = null; }
    }
    return built;
  }

  /**
   * The surface of the mud in the ruts of one chunk, or null when it has none. It is cut into the same triangles as
   * the ground and the physics, so it meets the walls of the rut where the tyres find it.
   */
  _buildMud(cx, cz) {
    const t = this.t, H = t.heights, M = t.mud, nv = t.nv, N = t.n, cell = t.cell, half = t.half, noise = this.noise, x0 = cx * CH, z0 = cz * CH, looks = stepsOf(t);
    let any = false;
    for (let j = 0; j <= CH && !any; j++) for (let k = (z0 + j) * nv + x0, e = k + CH; k <= e; k++) if (M[k] !== 0) { any = true; break; }
    if (!any) return null;
    const at = new Map(), pos = [], nor = [], col = [], mud = [], idx = [];
    const point = (i, j) => {
      const k = j * nv + i;
      if (at.has(k)) return at.get(k);
      const [y, thin] = mudAt(t, k);   // a point without mud takes the level of the mud round it, and lies under the ground there
      const y1 = (a, b) => { const q = clamp(j + b, 0, N) * nv + clamp(i + a, 0, N); return M[q] !== 0 ? mudAt(t, q)[0] : y; };
      const gx = (y1(1, 0) - y1(-1, 0)) / (2 * cell), gz = (y1(0, 1) - y1(0, -1)) / (2 * cell), il = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
      const wx = i * cell - half, wz = j * cell - half, shade = 1 + 0.16 * noise(wx * 0.9, wz * 0.9), a = MUD_TONES[0], b = MUD_TONES[1], v = pos.length / 3;
      pos.push(wx, y, wz); nor.push(-gx * il, il, -gz * il); mud.push(y - H[k], thin, openSky(t, i, j, y, looks));
      col.push((a.r + (b.r - a.r) * thin) * shade, (a.g + (b.g - a.g) * thin) * shade, (a.b + (b.b - a.b) * thin) * shade);
      at.set(k, v);
      return v;
    };
    for (let j = z0; j < z0 + CH; j++) for (let i = x0; i < x0 + CH; i++) {
      for (const [a, b, c] of [[[i, j], [i, j + 1], [i + 1, j]], [[i + 1, j], [i, j + 1], [i + 1, j + 1]]]) {
        if (M[a[1] * nv + a[0]] === 0 && M[b[1] * nv + b[0]] === 0 && M[c[1] * nv + c[0]] === 0) continue;
        const p = point(...a), q = point(...b), r = point(...c);
        if (mud[p * 3] > 0 || mud[q * 3] > 0 || mud[r * 3] > 0) idx.push(p, q, r);
      }
    }
    if (!idx.length) return null;
    const geo = new THREE.BufferGeometry(), put = (name, list, n) => geo.setAttribute(name, new THREE.Float32BufferAttribute(list, n));
    put('position', pos, 3); put('normal', nor, 3); put('color', col, 3); put('aMud', mud, 3);
    geo.setIndex(idx); geo.computeBoundingSphere();
    return geo;
  }

  _build(cx, cz, s) {
    const t = this.t, H = t.heights, S = t.surf, M = t.mud, nv = t.nv, cell = t.cell, half = t.half, N = t.n, noise = this.noise;
    const P = t.pooled, looks = stepsOf(t), n = CH / s, w = n + 1, base = w * w, count = base + 4 * w;
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3), kinds = new Kinds(count);
    let share = null;   // far off, how much of what each corner stands for the water of a pool hides
    const x0 = cx * CH, z0 = cz * CH, id = 1 / (2 * s * cell);
    for (let j = 0, v = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++, v++) {
        const gi = x0 + i * s, gj = z0 + j * s, k = gj * nv + gi, h = H[k], wx = gi * cell - half, wz = gj * cell - half;
        pos[v * 3] = wx; pos[v * 3 + 1] = h; pos[v * 3 + 2] = wz;
        const gx = (H[gj * nv + Math.min(N, gi + s)] - H[gj * nv + Math.max(0, gi - s)]) * id;
        const gz = (H[Math.min(N, gj + s) * nv + gi] - H[Math.max(0, gj - s) * nv + gi]) * id;
        const il = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
        nor[v * 3] = -gx * il; nor[v * 3 + 1] = il; nor[v * 3 + 2] = -gz * il;
        const sf = S[k] & 7, a = TONES[sf][0], b = TONES[sf][1];
        const tone = clamp(0.5 + 0.42 * noise(wx * 0.03, wz * 0.03) + 0.2 * noise(wx * 0.8 + 50, wz * 0.8), 0, 1);
        let r = a.r + (b.r - a.r) * tone, g = a.g + (b.g - a.g) * tone, bl = a.b + (b.b - a.b) * tone;
        // Ruts. A coarser mesh skips ground points, so it takes the wear of all those it stands for: a road
        // far off is a faint band, not a row of dots.
        let wear = S[k] >> 3;
        if (s > 1) {
          let sum = 0;
          for (let dj = -s / 2; dj < s / 2; dj++) { const row = clamp(gj + dj, 0, N) * nv; for (let di = -s / 2; di < s / 2; di++) sum += S[row + clamp(gi + di, 0, N)] >> 3; }
          wear = sum / (s * s);
        }
        const worn = wear > 0 ? rutShow(wear) : 0; let muddy = 0, white = 0, damp = sf === SURF.MUD ? CHURNED + (1 - CHURNED) * 0.35 * worn : 0;   // for the picture of the ground (soil.js)
        if (wear > 0) {
          const m = worn, c = RUT_TONES[sf][0], d = RUT_TONES[sf][1];
          r += (c.r + (d.r - c.r) * tone - r) * m; g += (c.g + (d.g - c.g) * tone - g) * m; bl += (c.b + (d.b - c.b) * tone - bl) * m;
        }
        // Mud in the rut: seen from afar it is a tint on the ground, and close by the ground at its edge is wet from it.
        if (M[k] !== 0) {
          const m = clamp((dugDepth(t, k) - mudBelow(M[k]) + 0.01) / 0.04, 0, 1) * 0.85, th = mudThin(M[k]), c = MUD_TONES[0], d = MUD_TONES[1]; muddy = m; damp += (th - damp) * m;
          r += (c.r + (d.r - c.r) * th - r) * m; g += (c.g + (d.g - c.g) * th - g) * m; bl += (c.b + (d.b - c.b) * th - bl) * m;
        }
        if (sf === 6 && !t.lab && Math.abs(wz + 80) < 0.3 && (Math.floor(wx / 6) & 1) === 0) { r = PAINT.r; g = PAINT.g; bl = PAINT.b; }
        if (h > 70) { const sn = snow(noise, wx, wz, h, il) * snowLeft(t, gi, gj) * (1 - worn); white = sn;   // none lies in ruts
          r += (SNOW.r - r) * sn; g += (SNOW.g - g) * sn; bl += (SNOW.b - bl) * sn; }
        if (h < 0.2) { const wet = 1 - 0.5 * clamp((0.2 - h) / 0.5, 0, 1); damp = Math.max(damp, 2 - 2 * wet); r *= wet; g *= wet; bl *= wet; }
        // A pool. Close by the ground under it is wet up to its edge. Far off the ground takes the level of the water, which then lies on it as a
        // layer (pools.js): so it goes on without a step from a finer chunk to a coarser one.
        if (P !== null && s === 1) {
          if (P[k] !== 0) { const wet = 1 - 0.4 * clamp((t.poolY[P[k]] - h) / 0.03, 0, 1); damp = Math.max(damp, 2.5 - 2.5 * wet); r *= wet; g *= wet; bl *= wet; }
        } else if (P !== null) {
          let sum = 0;
          for (let dj = -s / 2; dj < s / 2; dj++) { const row = clamp(gj + dj, 0, N) * nv; for (let di = -s / 2; di < s / 2; di++) sum += Math.min(poolDepth(t, row + clamp(gi + di, 0, N)), MURKY); }
          if (sum > 0) (share ||= new Float32Array(count))[v] = sum / (s * s * MURKY);
          if (P[k] !== 0) pos[v * 3 + 1] = Math.max(h, t.poolY[P[k]]);
        }
        col[v * 3] = r; col[v * 3 + 1] = g; col[v * 3 + 2] = bl; kinds.set(v, sf, worn, muddy, white, damp, openSky(t, gi, gj, h, looks));
      }
    }
    const idx = new Uint16Array(n * n * 6 + 4 * n * 12);
    let q = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
      idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
    }
    // Skirts hide the cracks between neighbours of different detail.
    const drop = 1 + s * 0.8;
    const edges = [(m) => m, (m) => n * w + m, (m) => m * w, (m) => m * w + n];
    for (let e = 0; e < 4; e++) {
      for (let m = 0; m <= n; m++) {
        const src = edges[e](m), dst = base + e * w + m;
        for (let a = 0; a < 3; a++) { pos[dst * 3 + a] = pos[src * 3 + a]; nor[dst * 3 + a] = nor[src * 3 + a]; col[dst * 3 + a] = col[src * 3 + a]; }
        pos[dst * 3 + 1] -= drop; kinds.copy(src, dst);
        if (m < n) {
          const a = src, b = edges[e](m + 1), c = dst, d = dst + 1;
          idx[q++] = a; idx[q++] = b; idx[q++] = c; idx[q++] = b; idx[q++] = d; idx[q++] = c;
          idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    kinds.on(geo);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    const mud = s === 1 ? this._buildMud(cx, cz) : null, water = s === 1 ? poolMesh(t, x0, z0, CH) : share && farPools(geo.attributes.position, w, share);
    for (const [what, own] of [['mud', mud], ['water', water]]) if (own) { geo.userData[what] = own; geo.addEventListener('dispose', () => own.dispose()); }
    return geo;
  }
}
