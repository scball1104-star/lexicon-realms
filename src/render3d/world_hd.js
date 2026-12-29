// World HD (gfxworld lane, 2026-12-24, backlog 241): terrain, grass, ground clutter, trees, rocks and water for the HD
// graphics tier. Everything here runs only behind the HD flag (gfx_flag.js: ?gfx=hd or localStorage lr_gfx = 'hd') and
// only where the ground kit is on (desktop quality, outdoors); with the flag off no function here is called and every
// frame draws exactly as before. Render only: nothing here touches the sim, the tile map, the walkable cells or the
// collisions (the hills, the clutter and the water's depth are visual; bodies stand on kit.h as they always have).
//
//   HDW                               { on, stats }: the flag (read once) and dev counters (window.__gfxworld)
//   hdHeightField(zone, masks)        the kit's hills, finer (1 m) and with more relief: same shape as ground_plan.js
//                                     heightField ({ nx, ny, sx, sz, h, at, amp }), still flat on and near every road,
//                                     square, door, water, cliff, prop and town (masks.flat), so the walk is unchanged
//   hdZone(zone, masks, terr, tilesDb) per-tile facts the HD layers share (wet banks, scree, leaf litter, trees), cached
//   hdGroundMaterial(mat, kit)        the ground shader: height-blended splat of the map's ground classes plus scree by
//                                     cliffs and on slopes, leaf litter under trees, wet dark banks; two-scale sampling
//                                     against tiling; per-pixel relief (bump) from the layers' heights; roughness per layer
//   hdGrass(groundTex, W, H)          the dense grass: 9 curved blades a clump, rolling wind gusts, flutter, pushed aside
//                                     round the hero, faded out toward the ring's edge (one instanced draw call)
//   hdClutter(kit, group)             pebbles, stones, twigs, leaf litter and mushrooms, scattered by rule per 16 m chunk
//                                     with the grass (kit.cull): never on a road's middle, a square, water or a prop
//   hdProtoGeometry(url, mat, geo)    a kit tree's crown gets a second, turned shell of leaf cards (a fuller crown)
//   hdPatchSceneMaterial(mat, kind)   instanced scenery: trees and plants sway in the wind (leaves flutter), crowns get
//                                     per-tree colour, inner shade and light through the leaves; rocks get world-space
//                                     triplanar detail, relief and moss on their tops (cliffs read as rock, not a stretch)
//   hdWaterSetup(wkit, zone, terr, tilesDb) / hdWaterPatch(sh)
//                                     water: the river bed drawn under the surface (refracted through the ripples, light
//                                     absorbed with depth, moving caustics), reflections of the banks' trees, cliffs and
//                                     houses (a ray marched over a per-tile height map of them), opaque where it is deep
//   tickWorldHD(t)                    the wind clock (ground_kit.js tickGround)
//   setHdGroundSet(set)               gfxmat's texture sets plug in here (see HD_SET below)
//
// Textures are procedural placeholders made here (no downloads): until lane gfxmat's generated sets land, hdGroundSet()
// paints 512 px tileable sets. Each is RGBA: RGB the detail (a multiplier around 0.5 for the map's own classes, an
// absolute albedo for rock and litter), A its height (0..1) for the height blend and the relief. setHdGroundSet() takes
// gfxmat's maps in the same layout and every HD shader picks them up at its next compile.
import * as THREE from '../vendor/three/three.module.min.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { gfxHD } from './gfx_flag.js';
import { tileNoise, seeded, groundDetail } from './textures.js';
import { WK } from './water_kit.js';
import { treeDims } from './flora.js';
import { footprintTiles, hash2 } from './ground_plan.js';

export const HDW = { on: gfxHD(), stats: { zones: 0, grass: 0, clutter: 0, trees: 0, rocks: 0, water: 0, missing: [] } };
if (typeof window !== 'undefined' && HDW.on) window.__gfxworld = HDW;
// dev only, for frame-cost attribution: ?hdx=crown,clutter,grass,ground,trees,water turns those HD layers off
const HDX = new Set();
try { if (typeof location !== 'undefined') for (const k of (new URLSearchParams(location.search).get('hdx') || '').split(',')) if (k) HDX.add(k); } catch (e) { /* no location */ }
HDW.off = [...HDX];

// shared uniforms: the wind clock and direction, the grass ring (cx, cz, r) and the hero (grass pushed aside)
const HU = {
  uHdT: { value: 0 }, uHdWind: { value: new THREE.Vector2(0.83, 0.56) },
  uHdRing: { value: new THREE.Vector3(0, 0, 36) }, uHdHero: { value: new THREE.Vector3(0, 0, 0) },
};
/** The wind clock (s): ground_kit.js tickGround passes the fx clock (a pinned clock pins the wind). */
export function tickWorldHD(t) { HU.uHdT.value = t; }
/** The marks an HD patch leaves on the vertex source: a hook that finds its mark already there has run once (a copied
 *  hook inside a clone's hook) and leaves the shader as it is. A cache key alone cannot tell. */
export const HD_MARK_SCENE = '// lr_hd_scene', HD_MARK_GROUND = '// lr_hd_ground';

/** The cache key a material had before a patch: its own key, else (three's default) its hook's source, else none. */
function ownKey(mat) {
  if (Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey')) return mat.customProgramCacheKey.bind(mat);
  const prev = mat.onBeforeCompile;
  return prev && prev !== THREE.Material.prototype.onBeforeCompile ? () => prev.toString() : null;
}
/** Replace anchor in src (string or RegExp); a missing anchor is recorded (dev) and leaves src as it was. */
function rep(src, anchor, by, tag, optional = false) {
  const hit = typeof anchor === 'string' ? src.includes(anchor) : anchor.test(src);
  if (!hit) { if (!optional && !HDW.stats.missing.includes(tag)) HDW.stats.missing.push(tag); return src; }
  return src.replace(anchor, by);
}

// ---------- procedural texture sets (placeholders for gfxmat) ----------
const TS = 512;
function wrapI(v) { return ((v % TS) + TS) % TS; }
// tileable noise at TS px: a few fields made once and shared, each use shifted by its seed (painting 6 sets from fresh
// fields cost about 2 s at load; shared ones about a quarter of that)
const NOISE = new Map();
function tnoise(cells, seed, oct) {
  const c = cells <= 6 ? 6 : cells <= 10 ? 10 : 16, o = Math.min(3, oct), k = c * 10 + o;
  if (!NOISE.has(k)) NOISE.set(k, tileNoise(TS, c, 31 + k, o));
  const n = NOISE.get(k), sx = (seed * 73) % TS, sy = (seed * 151) % TS, out = new Float32Array(TS * TS);
  for (let y = 0; y < TS; y++) { const ry = ((y + sy) % TS) * TS; for (let x = 0; x < TS; x++) out[y * TS + x] = n[ry + ((x + sx) % TS)]; }
  return out;
}
/** A tileable RGBA texture painter: stamps blend into colour and height with wrap-around. */
function painter() {
  const col = new Float32Array(TS * TS * 3), hgt = new Float32Array(TS * TS);
  const P = {
    col, hgt,
    fillNoise(cells, seed, c0, c1, h0, h1, oct = 3) {
      const n = tnoise(cells, seed, oct);
      for (let i = 0; i < TS * TS; i++) { const t = n[i]; for (let k = 0; k < 3; k++) col[i * 3 + k] = c0[k] + (c1[k] - c0[k]) * t; hgt[i] = h0 + (h1 - h0) * t; }
    },
    /** multiply colour by a noise field (cells, seed) between lo and hi */
    modNoise(cells, seed, lo, hi, oct = 3) {
      const n = tnoise(cells, seed, oct);
      for (let i = 0; i < TS * TS; i++) { const k = lo + (hi - lo) * n[i]; col[i * 3] *= k; col[i * 3 + 1] *= k; col[i * 3 + 2] *= k; }
    },
    /** an ellipse blob: colour c, a domed height top (over the max of what is there), a soft dark rim */
    blob(cx, cy, rx, ry, ang, c, top, shade = 0.35) {
      const R = Math.ceil(Math.max(rx, ry)) + 2, ca = Math.cos(ang), sa = Math.sin(ang);
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const u = (dx * ca + dy * sa) / rx, v = (-dx * sa + dy * ca) / ry, d = u * u + v * v;
        const i = wrapI(Math.round(cy) + dy) * TS + wrapI(Math.round(cx) + dx);
        if (d < 1) {
          const dome = Math.sqrt(1 - d), lit = 0.82 + 0.3 * (-(u * 0.5 + v * 0.7)) * dome + 0.12 * dome;   // lit from the north west
          for (let k = 0; k < 3; k++) col[i * 3 + k] = c[k] * lit;
          hgt[i] = Math.max(hgt[i], top * (0.55 + 0.45 * dome));
        } else if (d < 1.7 && shade > 0) {
          const s = 1 - shade * (1 - (d - 1) / 0.7) * 0.6;
          for (let k = 0; k < 3; k++) col[i * 3 + k] *= s;
        }
      }
    },
    /** a stroke from (x0, y0) to (x1, y1), width w0 to w1, colour c0 to c1, height h0 to h1 (over what is there) */
    stroke(x0, y0, x1, y1, w0, w1, c0, c1, h0, h1) {
      const minx = Math.floor(Math.min(x0, x1) - Math.max(w0, w1) - 1), maxx = Math.ceil(Math.max(x0, x1) + Math.max(w0, w1) + 1);
      const miny = Math.floor(Math.min(y0, y1) - Math.max(w0, w1) - 1), maxy = Math.ceil(Math.max(y0, y1) + Math.max(w0, w1) + 1);
      const dx = x1 - x0, dy = y1 - y0, L2 = Math.max(1e-6, dx * dx + dy * dy);
      for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
        let t = ((x - x0) * dx + (y - y0) * dy) / L2; t = Math.max(0, Math.min(1, t));
        const px = x0 + dx * t - x, py = y0 + dy * t - y, d = Math.sqrt(px * px + py * py), w = w0 + (w1 - w0) * t;
        if (d > w) continue;
        const a = Math.min(1, (w - d) * 1.5), i = wrapI(y) * TS + wrapI(x), h = h0 + (h1 - h0) * t;
        if (h < hgt[i] - 0.05) continue;                     // under something taller: hidden
        for (let k = 0; k < 3; k++) col[i * 3 + k] += ((c0[k] + (c1[k] - c0[k]) * t) - col[i * 3 + k]) * a;
        hgt[i] = Math.max(hgt[i], h * a + hgt[i] * (1 - a));
      }
    },
    /** jittered-grid Voronoi over the tile: returns { f1, f2, id } per pixel (cells per side) */
    voronoi(cells, seed) {
      const f1 = new Float32Array(TS * TS), f2 = new Float32Array(TS * TS), id = new Float32Array(TS * TS);
      const { r } = seeded(seed), jx = new Float32Array(cells * cells), jy = new Float32Array(cells * cells);
      for (let i = 0; i < cells * cells; i++) { jx[i] = 0.12 + r() * 0.76; jy[i] = 0.12 + r() * 0.76; }
      const cs = TS / cells;
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        const gx = Math.floor(x / cs), gy = Math.floor(y / cs);
        let a = 1e9, b = 1e9, ai = 0;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          const cx = gx + ox, cy = gy + oy, wx = ((cx % cells) + cells) % cells, wy = ((cy % cells) + cells) % cells, k = wy * cells + wx;
          const px = (cx + jx[k]) * cs, py = (cy + jy[k]) * cs, d = Math.hypot(px - x, py - y) / cs;
          if (d < a) { b = a; a = d; ai = k; } else if (d < b) b = d;
        }
        const i = y * TS + x; f1[i] = a; f2[i] = b; id[i] = ai / (cells * cells);
      }
      return { f1, f2, id };
    },
    /** a multiplier set: each channel scaled to a mean of 0.47 (the zone's own ground colour is kept on average) */
    texture(neutral = false) {
      if (neutral) for (let k = 0; k < 3; k++) {
        let m = 0; for (let i = 0; i < TS * TS; i++) m += col[i * 3 + k];
        const f = 0.47 / Math.max(1e-3, m / (TS * TS)); for (let i = 0; i < TS * TS; i++) col[i * 3 + k] *= f;
      }
      const d = new Uint8Array(TS * TS * 4);
      for (let i = 0; i < TS * TS; i++) {
        for (let k = 0; k < 3; k++) d[i * 4 + k] = Math.max(0, Math.min(255, Math.round(col[i * 3 + k] * 255)));
        d[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(hgt[i] * 255)));
      }
      const t = new THREE.DataTexture(d, TS, TS, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
      return t;
    },
  };
  return P;
}
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mulc = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

function paintGrass() {
  // multiplier on the zone's grass colour: dark soil in the gaps, blades lighter and darker, a few clover leaves
  const P = painter(), { R, r } = seeded(9101);
  P.fillNoise(7, 201, [0.36, 0.3, 0.24], [0.5, 0.42, 0.32], 0.05, 0.25);
  for (let i = 0; i < 2600; i++) {   // clover and small leaves
    if (r() > 0.18) continue;
    const x = R(0, TS), y = R(0, TS), c = mulc([0.5, 0.56, 0.42], R(0.85, 1.15));
    for (let k = 0; k < 3; k++) { const a = k * 2.09 + R(0, 1); P.blob(x + Math.cos(a) * 3, y + Math.sin(a) * 3, 3.2, 2.6, a, c, 0.55, 0.2); }
  }
  for (let i = 0; i < 16000; i++) {  // blades: lying and standing, from the root (dark) to the tip (light)
    const x = R(0, TS), y = R(0, TS), a = R(0, 6.283), len = R(6, 18), lit = r();
    const c0 = mulc([0.36, 0.4, 0.3], R(0.8, 1.1)), c1 = lit < 0.6 ? mulc([0.62, 0.64, 0.42], R(0.9, 1.2)) : mulc([0.5, 0.56, 0.38], R(0.8, 1.05));
    P.stroke(x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, R(1.1, 1.8), 0.4, c0, c1, R(0.35, 0.6), R(0.75, 1.0));
  }
  P.modNoise(5, 202, 0.86, 1.12);
  return P.texture(true);
}
function paintDirt() {
  const P = painter(), { R } = seeded(9202);
  P.fillNoise(6, 301, [0.4, 0.38, 0.35], [0.58, 0.55, 0.5], 0.1, 0.3);
  P.modNoise(14, 302, 0.88, 1.1, 2);
  for (let i = 0; i < 40; i++) {     // cracks and ruts
    let x = R(0, TS), y = R(0, TS), a = R(0, 6.283);
    for (let s = 0; s < 6; s++) { const l = R(8, 22), nx = x + Math.cos(a) * l, ny = y + Math.sin(a) * l; P.stroke(x, y, nx, ny, 0.9, 0.7, [0.26, 0.24, 0.22], [0.26, 0.24, 0.22], 0.0, 0.0); x = nx; y = ny; a += R(-0.7, 0.7); }
  }
  for (let i = 0; i < 900; i++) {    // gravel and pebbles, a few big ones
    const big = i < 60, rx = big ? R(5, 11) : R(1.6, 4.5), v = R(0.5, 0.78), warm = R(0.94, 1.06);
    P.blob(R(0, TS), R(0, TS), rx, rx * R(0.6, 0.95), R(0, 3.14), [v * warm, v, v / warm * 0.96], big ? R(0.75, 1.0) : R(0.45, 0.75), 0.45);
  }
  return P.texture(true);
}
function paintStone() {
  const P = painter(), V = P.voronoi(13, 9303), n = tnoise(12, 404, 3);
  for (let i = 0; i < TS * TS; i++) {
    const e = V.f2[i] - V.f1[i], s = 0.72 + 0.5 * ((V.id[i] * 7.31) % 1), crack = Math.min(1, e / 0.07);
    const v = (0.3 + 0.32 * s * (0.85 + 0.3 * n[i])) * (0.75 + 0.25 * crack);
    P.col[i * 3] = v * 1.02; P.col[i * 3 + 1] = v; P.col[i * 3 + 2] = v * 0.95;
    P.hgt[i] = 0.25 + 0.6 * Math.min(1, e / 0.25) * (0.8 + 0.2 * n[i]);
  }
  return P.texture(true);
}
function paintSand() {
  const P = painter(), { R, r } = seeded(9404), n = tnoise(10, 505, 3);
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
    const i = y * TS + x, rip = 0.5 + 0.5 * Math.sin((y + n[i] * 26) * 2 * Math.PI / (TS / 22));
    const v = 0.46 + 0.07 * rip + 0.08 * (n[i] - 0.5) + (r() - 0.5) * 0.06;
    P.col[i * 3] = v * 1.02; P.col[i * 3 + 1] = v; P.col[i * 3 + 2] = v * 0.94; P.hgt[i] = 0.3 + 0.35 * rip;
  }
  for (let i = 0; i < 160; i++) { const v = R(0.5, 0.72); P.blob(R(0, TS), R(0, TS), R(1.5, 4), R(1.2, 3), R(0, 3), [v, v * 0.97, v * 0.9], 0.8, 0.3); }
  return P.texture(true);
}
function paintRock() {
  // absolute albedo: grey-brown rubble, every stone its own shade, dark gaps, a little lichen
  const P = painter(), V = P.voronoi(11, 9505), n = tnoise(16, 606, 3), m = tnoise(5, 607, 3);
  for (let i = 0; i < TS * TS; i++) {
    const e = V.f2[i] - V.f1[i], h = (V.id[i] * 13.7) % 1, dome = Math.min(1, e / 0.32);
    let v = (0.3 + 0.24 * h) * (0.86 + 0.28 * n[i]) * (0.5 + 0.5 * Math.min(1, e / 0.05));
    const warm = h > 0.6 ? 1.08 : h < 0.2 ? 0.95 : 1.0;
    let c = [v * warm, v, v * (2 - warm) * 0.94];
    const lich = Math.max(0, m[i] - 0.62) * 2.6 * dome;
    c = mixc(c, [0.44, 0.46, 0.3], Math.min(0.6, lich));
    P.col[i * 3] = c[0]; P.col[i * 3 + 1] = c[1]; P.col[i * 3 + 2] = c[2];
    P.hgt[i] = 0.15 + 0.85 * Math.sqrt(dome) * (0.85 + 0.15 * n[i]);
  }
  return P.texture();
}
function paintLitter() {
  // absolute albedo: dark humus, fallen leaves (brown, rust, ochre, a few still green), twigs and needles
  const P = painter(), { R, r } = seeded(9606);
  P.fillNoise(8, 707, [0.07, 0.055, 0.04], [0.14, 0.11, 0.075], 0.05, 0.2);
  const LEAF = [[0.32, 0.18, 0.08], [0.42, 0.22, 0.07], [0.46, 0.34, 0.12], [0.26, 0.17, 0.1], [0.24, 0.3, 0.1]];
  for (let i = 0; i < 2400; i++) {
    const c = mulc(LEAF[Math.floor(r() * LEAF.length)], R(0.7, 1.15)), x = R(0, TS), y = R(0, TS), a = R(0, 6.28), s = R(4, 9);
    P.blob(x, y, s, s * 0.45, a, c, R(0.4, 1.0), 0.5);
    P.stroke(x - Math.cos(a) * s, y - Math.sin(a) * s, x + Math.cos(a) * s, y + Math.sin(a) * s, 0.45, 0.3, mulc(c, 0.7), mulc(c, 0.7), 1.0, 1.0);
  }
  for (let i = 0; i < 260; i++) {
    const x = R(0, TS), y = R(0, TS), a = R(0, 6.28), l = R(10, 40);
    P.stroke(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, R(0.8, 1.6), 0.6, [0.2, 0.15, 0.1], [0.26, 0.2, 0.13], 0.9, 0.9);
  }
  return P.texture();
}

let SET = null;
/** The HD ground sets (cached). Keys: grass, dirt, stone, sand (multipliers on the map's classes), rock, litter (albedo). */
export function hdGroundSet() {
  if (SET) return SET;
  const t0 = performance.now(), ms = {};
  const P = { grass: paintGrass, dirt: paintDirt, stone: paintStone, sand: paintSand, rock: paintRock, litter: paintLitter };
  SET = {};
  for (const k of Object.keys(P)) { const t = performance.now(); SET[k] = P[k](); ms[k] = Math.round(performance.now() - t); }
  HDW.stats.setMs = Math.round(performance.now() - t0); HDW.stats.setParts = ms;
  return SET;
}
/** gfxmat plug-in: override any of the sets (same layout: RGBA, A = height). Applies to every HD shader's uniforms. */
export function setHdGroundSet(over) {
  const s = hdGroundSet();
  for (const k of Object.keys(over || {})) if (s[k] && over[k]) { s[k] = over[k]; if (GU[k]) GU[k].value = over[k]; }
}
const GU = {};   // the shared texture uniforms, filled by hdGroundUniforms()
function hdGroundUniforms() {
  if (GU.grass) return GU;
  const s = hdGroundSet();
  for (const k of Object.keys(s)) GU[k] = { value: s[k] };
  return GU;
}

// ---------- the hills ----------
function vn(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** The HD hills: 1 m vertex grid, up to amp m of mounds and a little less of hollows, a fine surface roughness, faded
 *  to nothing wherever ground_plan.js says the ground must stay flat. Same fields as heightField; null when all flat. */
export function hdHeightField(zone, masks, { amp = 0.85, step = 1 } = {}) {
  const { W, H, flat } = masks;
  const nx = Math.max(1, Math.round(W / step)), ny = Math.max(1, Math.round(H / step));
  const sx = W / nx, sz = H / ny;
  const h = new Float32Array((nx + 1) * (ny + 1));
  const seed = [...String(zone.id || 'z')].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) | 0;
  let any = false;
  const flatAt = (x, z) => {
    const fx = Math.max(0, Math.min(W - 1, x - 0.5)), fz = Math.max(0, Math.min(H - 1, z - 0.5));
    const x0 = Math.floor(fx), z0 = Math.floor(fz), x1 = Math.min(W - 1, x0 + 1), z1 = Math.min(H - 1, z0 + 1), u = fx - x0, v = fz - z0;
    return (flat[z0 * W + x0] * (1 - u) + flat[z0 * W + x1] * u) * (1 - v) + (flat[z1 * W + x0] * (1 - u) + flat[z1 * W + x1] * u) * v;
  };
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const x = i * sx, z = j * sz;
    const w = (i === 0 || j === 0 || i === nx || j === ny) ? 0 : flatAt(x, z);
    if (w <= 0) continue;
    const big = vn(x / 21, z / 21, seed), mid = vn(x / 8.5, z / 8.5, seed + 1), fine = vn(x / 3.1, z / 3.1, seed + 2);
    const n = big * 0.58 + mid * 0.3 + fine * 0.12;
    let v = (n - 0.42) / 0.58;                                   // mounds up to 1, hollows down to about -0.7
    v = v > 0 ? v * amp : v * amp * 0.35;
    v *= w * w * (3 - 2 * w);
    v += (hash2(i, j, seed + 3) - 0.5) * 0.03 * w;               // a few cm of surface roughness
    h[j * (nx + 1) + i] = v;
    if (Math.abs(v) > 0.005) any = true;
  }
  if (!any) return null;
  const at = (x, z) => {
    const fx = Math.max(0, Math.min(nx, x / sx)), fz = Math.max(0, Math.min(ny, z / sz));
    const i0 = Math.min(nx - 1, Math.floor(fx)), j0 = Math.min(ny - 1, Math.floor(fz)), u = fx - i0, v = fz - j0;
    const r = nx + 1, a = h[j0 * r + i0], b = h[j0 * r + i0 + 1], c = h[(j0 + 1) * r + i0], d = h[(j0 + 1) * r + i0 + 1];
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
  return { nx, ny, sx, sz, h, at, amp };
}

// ---------- per-zone facts (cached per zone object) ----------
const WETT = new Set(['water', 'shallow', 'x1_tarn']);
const zoneCache = new WeakMap();
/** wet (bank), scree (by cliffs), litter (under trees) per tile 0..1, the trees (x, z, crown r, height), a tile packer. */
export function hdZone(zone, masks, terr, tilesDb = null) {
  if (zoneCache.has(zone)) return zoneCache.get(zone);
  const W = zone.w, H = zone.h, N = W * H;
  const wet = new Float32Array(N), scree = new Float32Array(N), litter = new Float32Array(N), water = new Uint8Array(N);
  const near = (src, out, ks) => {   // out = max over a chebyshev ring of src tiles: ks[d] at distance d
    const R = ks.length - 1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!src[y * W + x]) continue;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const a = x + dx, b = y + dy; if (a < 0 || b < 0 || a >= W || b >= H) continue;
        const k = ks[Math.max(Math.abs(dx), Math.abs(dy))]; if (k > out[b * W + a]) out[b * W + a] = k;
      }
    }
  };
  const cliff = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, t = terr[y][x], lg = zone.legend[zone.ground[y][x]] || '';
    if (WETT.has(t)) water[i] = 1;
    if (/_face$/.test(lg) || /crag/.test(lg)) cliff[i] = 1;
  }
  near(water, wet, [1, 0.85, 0.45, 0.15]);
  near(cliff, scree, [1, 0.8, 0.45, 0.15]);
  const trees = [];
  for (const d of zone.decor || []) {
    const t = d.t;
    if (t === 'tree_pine' || t === 'tree_willow') {
      if (d.deep) { trees.push({ x: d.x + 0.5, z: d.y + 0.5, r: 1.6 * (d.deep > 1 ? d.deep : 1), h: 4.6 * (d.deep > 1 ? 1.35 : 1), deep: true }); continue; }
      const dm = treeDims(t, d.x, d.y, false);
      trees.push({ x: d.x + (t === 'tree_willow' ? 1 : 0.5), z: d.y + 0.6, r: Math.max(1.0, dm.R * 1.15), h: dm.h, kind: t });
    } else if (t === 'root_column') trees.push({ x: d.x + 0.5, z: d.y + 0.5, r: 1.8, h: 5.5 });
    else if (t === 'bush' || /^x1_gorse|hedge_flowers/.test(t)) trees.push({ x: d.x + 0.5, z: d.y + 0.5, r: 0.8, h: 1.1, bush: true });
  }
  for (const tr of trees) {
    const R = Math.ceil(tr.r + 1);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const a = Math.floor(tr.x) + dx, b = Math.floor(tr.z) + dy; if (a < 0 || b < 0 || a >= W || b >= H) continue;
      const dd = Math.hypot(a + 0.5 - tr.x, b + 0.5 - tr.z) / (tr.r + 0.6);
      const k = Math.max(0, 1 - dd * dd) * (tr.bush ? 0.5 : 0.95);
      if (k > litter[b * W + a]) litter[b * W + a] = k;
    }
  }
  // no litter or scree on the map's water, roads and squares
  for (let i = 0; i < N; i++) {
    if (water[i]) { litter[i] = 0; scree[i] = 0; }
    if (masks && masks.cls[i] === 2) litter[i] *= 0.3;
    if (masks && masks.plaza[i]) { litter[i] = 0; scree[i] = 0; wet[i] *= 0.5; }
  }
  const z = { W, H, wet, scree, litter, water, trees, tilesDb };
  zoneCache.set(zone, z);
  return z;
}
/** The per-tile aux texture for the ground shader (R wet, G scree, B litter), rows flipped like the kit's mask. */
function auxTexture(Z) {
  const { W, H } = Z, d = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, o = ((H - 1 - y) * W + x) * 4;
    d[o] = Math.round(Z.wet[i] * 255); d[o + 1] = Math.round(Z.scree[i] * 255); d[o + 2] = Math.round(Z.litter[i] * 255); d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
  return t;
}

// ---------- the field's look (gfxlook2) ----------
// gfxlook2 (2026-12-27): after gfxlook cleared the haze, the HD open field was still only about even with the plain look
// (verify_gfxlook): its ground read flat and a little dark, its grass blades did not read at all. Measured on the
// stills (roadmap notes/gfxlook2): the fine detail on the ground (luminance minus its 8 px blur) was 7 there against
// the plain look's 9.5, and the grass ground 6 to 8 L darker. The causes, in the HD path only:
//   gain   the painted sets' value range is half the plain set's (grass luminance std about 8% of the mean at the mip
//          the camera samples): the splat widens it about the sets' mean, for the classes whose sets are multipliers
//   lift   the HD ground's albedo, a little up (the plain look's base * 0.9 dims the grass under both)
//   blade  the HD clumps' blades were 2 to 3 cm wide at the root: under 2 px at the game's camera, they read as a dark
//          speckle, not grass. Wider, with a brighter tip and a more upright shading normal (lit by a high sun as the
//          plain look's are)
export const HD_FIELD = Object.freeze({
  gain: 2.5,               // the ground detail's value range about the sets' mean, 0.47 (1: as painted; 1.9 in the first
                           // try left the noon grass about even with the plain look, notes/gfxlook2)
  lift: 1.12,              // the ground's albedo (1: the zone's own colour on average, as before; 1.08 first try)
  bladeW: [0.034, 0.055],  // a grass blade's width at the root, m (was 0.018 to 0.03)
  bladeTip: 0.82,          // root to tip brightness ramp: 0.42 at the root, 0.42 + bladeTip at the tip (was 0.7)
  bladeLean: 0.15,         // how far the blade's shading normal leans off the vertical toward its face (was 0.3)
});

// ---------- shared GLSL ----------
// relief: a height (m) perturbs the shading normal through its screen derivatives (Mikkelsen's surface gradient, as
// three.js's bump map does, with the unnormalised derivatives so the relief keeps its size in metres)
const RELIEF_GLSL = `
vec3 lrHdRelief(vec3 surfPos, vec3 n, float hM, float face) {
  vec3 sx = dFdx(surfPos), sy = dFdy(surfPos);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  vec2 dh = vec2(dFdx(hM), dFdy(hM));
  vec3 g = sign(det) * (dh.x * r1 + dh.y * r2);
  return normalize(abs(det) * n - g);
}`;

// ---------- the ground ----------
const SPLAT_GLSL = `
#define LR_GAIN ${HD_FIELD.gain.toFixed(3)}
#define LR_LIFT ${HD_FIELD.lift.toFixed(3)}
float lrHdHeight = 0.5; float lrHdBumpK = 0.03; float lrHdRough = 0.96;
vec4 lrHd2(sampler2D t, vec2 p) {            // two scales, the far one turned, against visible tiling
  vec4 a = texture2D(t, p);
  vec4 b = texture2D(t, vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8) * 0.29 + vec2(0.37, 0.11));
  return vec4(mix(a.rgb, b.rgb * (dot(a.rgb, vec3(0.333)) / max(0.05, dot(b.rgb, vec3(0.333)))), 0.3), mix(a.a, b.a, 0.25));
}
vec3 lrHdSplat(vec2 tc, vec3 w, float wg, vec3 base, vec2 uvA) {
  vec4 aux = texture2D(tHdAux, uvA);
  vec3 wn = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz);
  float slope = clamp(1.0 - wn.y, 0.0, 1.0);
  vec2 q = tc * 0.42;
  vec4 G = lrHd2(tHdGrass, q), D = lrHd2(tHdDirt, q * 0.82), S = lrHd2(tHdStone, q * 0.55), N = lrHd2(tHdSand, q * 0.7);
  vec4 R = lrHd2(tHdRock, q * 0.62), L = lrHd2(tHdLitter, q * 0.9);
  // rock and litter are albedo: turned into a multiplier on the tile colour so the result is their own colour
  vec3 b2 = max(base * 2.0, vec3(0.04));
  R.rgb = R.rgb * vec3(0.36, 0.35, 0.33) / b2; L.rgb = L.rgb * 0.8 / b2;
  float wR = clamp(aux.g * 1.15 + smoothstep(0.06, 0.2, slope) * 0.8, 0.0, 1.0) * (1.0 - w.g) * (1.0 - w.b) * (1.0 - aux.r * 0.6);
  float wL = smoothstep(0.08, 0.75, aux.b) * clamp(wg + w.r * 0.6, 0.0, 1.0) * 0.85 * (1.0 - wR);
  float wG = wg * (1.0 - wR) * (1.0 - wL), wD = w.r * (1.0 - wR) * (1.0 - wL * 0.6), wS = w.g, wN = w.b;
  float hg = G.a + wG * 1.6, hd = D.a + wD * 1.6, hs = S.a + wS * 1.6, hn = N.a + wN * 1.6, hr = R.a + wR * 1.6, hl = L.a * 0.6 + wL * 1.1;
  float ma = max(max(max(hg, hd), max(hs, hn)), max(hr, hl)) - 0.42;
  float bg = max(hg - ma, 0.0) * step(0.002, wG), bd = max(hd - ma, 0.0) * step(0.002, wD), bs = max(hs - ma, 0.0) * step(0.002, wS);
  float bn = max(hn - ma, 0.0) * step(0.002, wN), br = max(hr - ma, 0.0) * step(0.002, wR), bl = max(hl - ma, 0.0) * step(0.002, wL);
  float sum = bg + bd + bs + bn + br + bl;
  if (sum < 1e-4) { bg = 1.0; sum = 1.0; }
  vec4 c = (G * bg + D * bd + S * bs + N * bn + R * br + L * bl) / sum;
  // gfxlook2: the detail's value range about the sets' mean (0.47), where the set is a multiplier (not rock or litter)
  float lrMul = (bg + bd + bs + bn) / sum, lrLum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  c.rgb *= mix(1.0, max(0.47 + (lrLum - 0.47) * LR_GAIN, 0.05) / max(lrLum, 0.05), lrMul);
  lrHdHeight = c.a;
  lrHdBumpK = (bg * 0.018 + bd * 0.03 + bs * 0.04 + bn * 0.012 + br * 0.05 + bl * 0.02) / sum;
  lrHdRough = (bg * 0.93 + bd * 0.95 + bs * 0.86 + bn * 0.92 + br * 0.82 + bl * 0.9) / sum;
  // a wet bank: darker and glossier, more so right at the water
  float wet = aux.r * (1.0 - wS * 0.5);
  c.rgb *= mix(1.0, 0.62, wet);
  lrHdRough = mix(lrHdRough, 0.38, wet * 0.85);
  // the hills: drier, paler grass up on the mounds, lusher in the hollows
  float hy = clamp(vHdY / 0.85, -1.0, 1.0);
  c.rgb *= mix(vec3(1.0), hy > 0.0 ? vec3(1.07, 1.04, 0.88) : vec3(0.88, 0.95, 0.86), abs(hy) * bg / sum);
  return c.rgb * (0.5 / 0.47 * LR_LIFT);  // the sets average about 0.47: the zone's ground colour, LR_LIFT up (gfxlook2)
}`;

/** HD ground shader on the zone's ground material (after the kit's own patch, if any). */
export function hdGroundMaterial(mat, kit) {
  if (!kit || !kit.hd || HDX.has('ground')) return mat;
  const prev = mat.onBeforeCompile, prevKey = ownKey(mat);
  const U = { ...hdGroundUniforms(), tHdAux: { value: kit.hd.aux } };
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.tHdGrass = U.grass; sh.uniforms.tHdDirt = U.dirt; sh.uniforms.tHdStone = U.stone; sh.uniforms.tHdSand = U.sand;
    sh.uniforms.tHdRock = U.rock; sh.uniforms.tHdLitter = U.litter; sh.uniforms.tHdAux = U.tHdAux;
    if (sh.vertexShader.includes(HD_MARK_GROUND)) return;   // a copy that kept an already patched hook: patch once
    sh.vertexShader = HD_MARK_GROUND + '\n' + sh.vertexShader;
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', '#include <common>\nvarying float vHdY;', 'g.vc');
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvHdY = (modelMatrix * vec4(transformed, 1.0)).y;', 'g.vb');
    let f = sh.fragmentShader;
    f = rep(f, '#include <common>', `#include <common>
uniform sampler2D tHdGrass, tHdDirt, tHdStone, tHdSand, tHdRock, tHdLitter, tHdAux; varying float vHdY;`, 'g.fc');
    f = rep(f, 'void main() {', `${SPLAT_GLSL}
${RELIEF_GLSL}
void main() {`, 'g.main');
    f = rep(f, /vec3 det = texture2D\(tGrass, q\)[^\n]*\n\s*det \/= max\(0\.001, wg \+ w\.r \+ w\.g \+ w\.b\);/, 'vec3 det = lrHdSplat(tc, w, wg, base, uv);', 'g.det');
    // the kit's cobbles: each stone domed, the mortar sunk, a little glossier
    f = rep(f, '          col = mix(col, cob, pm);', '          col = mix(col, cob, pm); lrHdHeight = mix(lrHdHeight, 0.15 + 0.85 * smoothstep(0.0, 0.2, e), pm); lrHdBumpK = mix(lrHdBumpK, 0.045, pm); lrHdRough = mix(lrHdRough, 0.8, pm);', 'g.cob', true);   // only where the kit draws cobbles
    f = rep(f, '#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = lrHdRough;', 'g.rough');
    f = rep(f, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = lrHdRelief(-vViewPosition, normal, lrHdHeight * lrHdBumpK * (1.0 - smoothstep(22.0, 60.0, length(vViewPosition))), faceDirection);`, 'g.nrm');
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|lr_hdground2';
  mat.needsUpdate = true;
  return mat;
}

/** The HD part of a ground kit (createGroundKit, flag on): per-zone facts, the aux texture. */
export function hdKitExtras(zone, masks, hf, terr, tilesDb) {
  const Z = hdZone(zone, masks, terr, tilesDb);
  HDW.stats.zones++;
  return { Z, aux: auxTexture(Z), masks, hf, clutter: null };
}

// ---------- grass ----------
function hdClumpGeo() {
  // 9 blades, 3 segments each, curved, tapering; colour from a dark root to a light tip; a blade normal (lrBN)
  const pos = [], col = [], bn = [], idx = [];
  const { r, R } = seeded(5309);
  for (let b = 0; b < 9; b++) {
    const a = r() * 6.283, d0 = Math.sqrt(r()) * 0.14, ox = Math.cos(a) * d0, oz = Math.sin(a) * d0;
    const h = R(0.22, 0.43), w0 = R(HD_FIELD.bladeW[0], HD_FIELD.bladeW[1]), face = r() * 6.283, la = a + R(-0.6, 0.6), lean = R(0.04, 0.16);
    const fx = Math.cos(face), fz = Math.sin(face);
    const nx = -fz, nz = fx;            // blade normal (flat side)
    const base = pos.length / 3, shade = R(0.9, 1.1), dry = r() < 0.15 ? 1 : 0;
    for (let s = 0; s <= 3; s++) {
      const t = s / 3, y = h * t, bend = lean * t * t;
      const cx = ox + Math.cos(la) * bend, cz = oz + Math.sin(la) * bend;
      const w = s === 3 ? 0.0015 : w0 * (1 - t * 0.7);
      pos.push(cx - fx * w, y, cz - fz * w, cx + fx * w, y, cz + fz * w);
      const k = (0.42 + HD_FIELD.bladeTip * Math.pow(t, 0.9)) * shade;
      const c = dry ? [k * 1.18, k * 1.08, k * 0.72] : [k, k * 1.03, k * 0.9];
      col.push(...c, ...c);
      const tilt = 0.35 + t * 0.4;
      bn.push(nx, tilt, nz, nx, tilt, nz);
    }
    for (let s = 0; s < 3; s++) { const q = base + s * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('lrBN', new THREE.Float32BufferAttribute(bn, 3));
  g.setIndex(idx); g.computeVertexNormals();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.2, 0), 1);
  return g;
}
/** The HD grass: { geo, mat } (ground_kit.js attach makes the instanced mesh). */
export function hdGrass(groundTex, W, H) {
  if (HDX.has('grass')) return null;   // the kit's own grass (ground_kit.js: hg ? ... : base)
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#ffffff', roughness: 0.78, side: THREE.DoubleSide, name: 'lr_hd_grass' });
  const U = { ...HU, tGround: { value: groundTex }, uGSize: { value: new THREE.Vector2(W, H) }, tHdMacro: { value: groundDetail().macro },
    uSunCol: WK.uSunCol, uSun: WK.uSun, uDay: WK.uDay };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    let v = sh.vertexShader;
    v = rep(v, '#include <common>', `#include <common>
uniform float uHdT; uniform vec2 uHdWind; uniform vec3 uHdRing, uHdHero; uniform sampler2D tGround, tHdMacro; uniform vec2 uGSize;
attribute vec3 lrBN; varying float vHdTip;`, 'gr.vc');
    v = rep(v, '#include <color_vertex>', `#include <color_vertex>
      {
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        vec3 gc = texture2D(tGround, vec2(ip.x / uGSize.x, 1.0 - ip.z / uGSize.y)).rgb;
        float dryF = smoothstep(0.55, 0.8, texture2D(tHdMacro, ip.xz * 0.011 + vec2(0.3, 0.7)).g);
        vec3 dry = mix(vec3(1.0), vec3(1.16, 1.06, 0.7), dryF * smoothstep(0.3, 1.0, position.y / 0.46));
        vColor.rgb *= gc * 1.7 * instanceColor.rgb * dry;
        vHdTip = clamp(position.y / 0.46, 0.0, 1.0);
      }`, 'gr.col');
    v = rep(v, '#include <beginnormal_vertex>', `vec3 objectNormal = normalize(mix(vec3(0.0, 1.0, 0.0), lrBN, ${HD_FIELD.bladeLean.toFixed(3)}));`, 'gr.nrm');
    v = rep(v, '#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        float t = clamp(position.y / 0.46, 0.0, 1.2), k = t * t;
        // the ring's edge: clumps shrink away instead of ending in a line
        float fade = 1.0 - smoothstep(uHdRing.z * 0.6, uHdRing.z * 0.96, length(ip.xz - uHdRing.xy));
        transformed *= fade;
        // wind: big gusts rolling over the field, a faster flutter
        float g = smoothstep(0.2, 0.85, texture2D(tHdMacro, ip.xz * 0.04 - uHdWind * uHdT * 0.07).r);
        float fl = sin(uHdT * 6.3 + ip.x * 2.9 + ip.z * 2.1 + position.x * 17.0) * 0.6 + sin(uHdT * 3.7 + ip.z * 1.3 - position.z * 13.0) * 0.4;
        vec2 bendW = uHdWind * (0.05 + 0.24 * g) + vec2(fl * 0.03, fl * 0.022);
        // the hero walks through it: blades pushed out and down round the feet
        vec2 dh = ip.xz - uHdHero.xz; float rh = length(dh);
        bendW += (dh / max(rh, 0.001)) * (1.0 - smoothstep(0.3, 1.15, rh)) * 0.34;
        mat3 im = mat3(instanceMatrix);
        vec3 dl = transpose(im) * vec3(bendW.x, 0.0, bendW.y);
        dl /= vec3(max(1e-4, dot(im[0], im[0])), 1.0, max(1e-4, dot(im[2], im[2])));
        transformed.xz += dl.xz * k * 0.46;
        transformed.y *= 1.0 - min(0.55, length(bendW) * k * 0.9);
      }`, 'gr.bv');
    sh.vertexShader = v;
    let f = sh.fragmentShader;
    f = rep(f, '#include <common>', '#include <common>\nvarying float vHdTip; uniform vec3 uSunCol, uSun; uniform float uDay;', 'gr.fc');
    f = rep(f, '#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);', 'gr.fn');
    // light through the blade tips (sun behind or beside them): a soft glow, no bloom halo
    f = rep(f, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec3 sv = normalize((viewMatrix * vec4(uSun, 0.0)).xyz); float bk = pow(max(dot(normalize(vViewPosition), -sv) * 0.5 + 0.5, 0.0), 3.0);
        totalEmissiveRadiance += diffuseColor.rgb * uSunCol * (0.05 + 0.22 * bk) * vHdTip * uDay * smoothstep(-0.05, 0.2, uSun.y); }`, 'gr.em');
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => 'lr_hd_grass2';
  HDW.stats.grass++;
  return { geo: hdClumpGeo(), mat: m };
}
/** The grass ring this frame (centre x, z and reach, m) and the hero (ground_kit.js cull). */
export function hdGrassRing(cx, cz, r, hx, hy, hz) { HU.uHdRing.value.set(cx, cz, r); HU.uHdHero.value.set(hx, hy, hz); }

// ---------- ground clutter ----------
function jitterGeo(g, k, seed) {
  const p = g.attributes.position, { r } = seeded(seed);
  const map = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!map.has(key)) map.set(key, 1 + (r() - 0.5) * k);
    const s = map.get(key); p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
  }
  g.computeVertexNormals();
  return g;
}
function vcol(g, fn) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  // the colours below are written as sRGB; vertex colours are linear
  for (let i = 0; i < p.count; i++) { const v = fn(p.getX(i), p.getY(i), p.getZ(i)); c[i * 3] = v[0] ** 2.2; c[i * 3 + 1] = v[1] ** 2.2; c[i * 3 + 2] = v[2] ** 2.2; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
const CLUTTER = {
  pebble: () => vcol(jitterGeo(new THREE.IcosahedronGeometry(1, 0).scale(1, 0.55, 0.8), 0.35, 11), (x, y) => { const k = 0.55 + 0.45 * (y + 0.55) / 1.1; return [k * 0.52, k * 0.5, k * 0.46]; }),
  stone: () => vcol(jitterGeo(new THREE.IcosahedronGeometry(1, 1).scale(1, 0.62, 0.85), 0.3, 12), (x, y) => { const t = (y + 0.62) / 1.24, k = 0.45 + 0.55 * t; const m = t > 0.72 ? 1 : 0; return [k * (0.5 - m * 0.22), k * (0.49 - m * 0.12), k * (0.45 - m * 0.26)]; }),
  twig: () => {
    const parts = [];
    const a = new THREE.CylinderGeometry(0.012, 0.02, 1, 5, 1).rotateZ(Math.PI / 2); parts.push(a);
    const b = new THREE.CylinderGeometry(0.006, 0.011, 0.36, 4, 1).rotateZ(Math.PI / 2).rotateY(0.7).translate(0.16, 0, 0.1); parts.push(b);
    const g = mergeGeometries(parts.map((p) => p.toNonIndexed()), false);
    return vcol(g, () => [0.2, 0.15, 0.1]);
  },
  leaves: () => {
    const parts = [], { r, R } = seeded(77);
    const LEAF = [[0.34, 0.19, 0.08], [0.44, 0.24, 0.07], [0.48, 0.36, 0.12], [0.28, 0.18, 0.1], [0.26, 0.32, 0.11]];
    for (let i = 0; i < 7; i++) {
      const q = new THREE.CircleGeometry(1, 5).scale(0.07, 0.035, 1).rotateX(-Math.PI / 2 + R(-0.25, 0.25)).rotateY(R(0, 6.28)).translate(R(-0.22, 0.22), 0.006 + i * 0.002, R(-0.22, 0.22));
      const c = LEAF[Math.floor(r() * LEAF.length)].map((v) => v * R(0.75, 1.15));
      parts.push(vcol(q.toNonIndexed(), () => c));
    }
    return mergeGeometries(parts, false);
  },
  mushroom: () => {
    const parts = [], { R } = seeded(91);
    for (let i = 0; i < 3; i++) {
      const s = R(0.6, 1.1), x = R(-0.08, 0.08), z = R(-0.08, 0.08);
      const st = new THREE.CylinderGeometry(0.008 * s, 0.011 * s, 0.05 * s, 5).translate(x, 0.025 * s, z).toNonIndexed();
      const cap = new THREE.SphereGeometry(0.028 * s, 7, 3, 0, 6.283, 0, Math.PI / 2).scale(1, 0.6, 1).translate(x, 0.05 * s, z).toNonIndexed();
      for (const a of [st, cap]) if (a.attributes.uv) a.deleteAttribute('uv');
      parts.push(vcol(st, () => [0.72, 0.68, 0.6]), vcol(cap, () => (i === 1 ? [0.62, 0.22, 0.12] : [0.55, 0.4, 0.26])));
    }
    return mergeGeometries(parts, false);
  },
};
for (const k of ['pebble', 'stone']) { const f = CLUTTER[k]; CLUTTER[k] = () => { const g = f(); g.deleteAttribute('uv'); return g; }; }
const CLUTTER_R = 30;   // m: clutter is kept for chunks within this reach (a smaller ring than the grass)

/** One chunk's clutter (deterministic): { kind: Float32Array [x, y, z, ry, s, shade] * n } */
export function clutterChunk(H, ci, cj, CH) {
  const { masks, hf, Z } = H, { W } = masks, Hh = masks.H;
  const out = { pebble: [], stone: [], twig: [], leaves: [], mushroom: [] };
  const x0 = ci * CH, z0 = cj * CH;
  const y = (x, z) => (hf ? hf.at(x, z) : 0);
  const road = (x, z) => x >= 0 && z >= 0 && x < W && z < Hh && masks.cls[z * W + x] === 1;
  for (let tz = z0; tz < Math.min(Hh, z0 + CH); tz++) for (let tx = x0; tx < Math.min(W, x0 + CH); tx++) {
    const i = tz * W + tx, cls = masks.cls[i];
    if (masks.busy[i] || masks.plaza[i] || Z.water[i] || cls === 2) continue;
    const r = (s) => hash2(tx, tz, 400 + s);
    const edge = cls === 1 && !(road(tx - 1, tz) && road(tx + 1, tz) && road(tx, tz - 1) && road(tx, tz + 1));
    const lit = Z.litter[i], scr = Z.scree[i], wet = Z.wet[i];
    // pebbles: the ragged edges of roads, sand and banks, a few in the grass; never the middle of a road
    let np = cls === 1 ? (edge ? 2.2 : 0) : cls === 3 ? 1.2 : 0.12 + scr * 2.5 + wet * 1.4;
    np = Math.floor(np + r(1));
    for (let k = 0; k < np; k++) { const px = tx + r(10 + k), pz = tz + r(20 + k); out.pebble.push(px, y(px, pz), pz, r(30 + k) * 6.28, 0.025 + r(40 + k) * 0.05, 0.75 + r(50 + k) * 0.45); }
    if (cls === 1) continue;
    // stones: scree under cliffs, the odd one on a bank or out in the grass
    const ns = Math.floor(scr * 1.6 + wet * 0.25 + 0.03 + r(2));
    for (let k = 0; k < ns; k++) { const px = tx + r(60 + k), pz = tz + r(70 + k), s = 0.1 + r(80 + k) * (0.16 + scr * 0.2); out.stone.push(px, y(px, pz) - s * 0.25, pz, r(90 + k) * 6.28, s, 0.8 + r(95 + k) * 0.35); }
    if (lit > 0.05) {
      const nl = Math.floor(lit * 2.4 + r(3));
      for (let k = 0; k < nl; k++) { const px = tx + r(100 + k), pz = tz + r(110 + k); out.leaves.push(px, y(px, pz), pz, r(120 + k) * 6.28, 0.7 + r(130 + k) * 0.6, 0.8 + r(140 + k) * 0.4); }
      if (r(4) < lit * 0.22) { const px = tx + r(150), pz = tz + r(151); out.twig.push(px, y(px, pz) + 0.01, pz, r(152) * 6.28, 0.3 + r(153) * 0.5, 0.85 + r(154) * 0.3); }
      if (r(5) < lit * 0.05 && cls === 0) { const px = tx + r(160), pz = tz + r(161); out.mushroom.push(px, y(px, pz), pz, r(162) * 6.28, 0.8 + r(163) * 0.5, 1); }
    }
  }
  for (const k of Object.keys(out)) out[k] = new Float32Array(out[k]);
  return out;
}
const CLUTTER_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, name: 'lr_hd_clutter' });
const CLUTTER_MAT2 = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, name: 'lr_hd_litter' });
/** The clutter meshes for one kit (attach). Returns { cull(keys, ch), dispose() }; ch: the grass chunk size. */
export function hdClutter(H, group, CH) {
  if (HDX.has('clutter')) return { meshes: {}, cull() {}, dispose() {} };
  const meshes = {}, cache = new Map();
  for (const k of Object.keys(CLUTTER)) {
    const m = new THREE.InstancedMesh(CLUTTER[k](), k === 'leaves' ? CLUTTER_MAT2 : CLUTTER_MAT, 1);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3).fill(1), 3);
    m.count = 0; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.name = 'lr_hd_clutter_' + k;
    group.add(m); meshes[k] = m;
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  let live = '';
  const api = {
    meshes,
    cull(x, z) {
      const keys = [], R = CLUTTER_R, W = H.masks.W, Hh = H.masks.H;
      const i0 = Math.floor((x - R) / CH), i1 = Math.floor((x + R) / CH), j0 = Math.floor((z - R) / CH), j1 = Math.floor((z + R) / CH);
      for (let j = Math.max(0, j0); j <= Math.min(Math.ceil(Hh / CH) - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(Math.ceil(W / CH) - 1, i1); i++) {
        if (Math.hypot((i + 0.5) * CH - x, (j + 0.5) * CH - z) - CH * 0.71 < R) keys.push(`${i},${j}`);
      }
      const key = keys.join(';');
      if (key === live) return;
      live = key;
      const got = keys.map((k) => { let ch = cache.get(k); if (!ch) { const [i, j] = k.split(',').map(Number); ch = clutterChunk(H, i, j, CH); cache.set(k, ch); } ch.used = performance.now(); return ch; });
      if (cache.size > 120) [...cache.entries()].sort((a, b) => a[1].used - b[1].used).slice(0, cache.size - 80).forEach(([k]) => cache.delete(k));
      let total = 0;
      for (const kind of Object.keys(meshes)) {
        let n = 0; for (const ch of got) n += ch[kind].length / 6;
        let mesh = meshes[kind];
        if (n > mesh.instanceMatrix.count) {
          const cap = Math.ceil(n * 1.25), nm = new THREE.InstancedMesh(mesh.geometry, mesh.material, cap);
          nm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
          nm.frustumCulled = false; nm.castShadow = false; nm.receiveShadow = true; nm.name = mesh.name;
          mesh.parent.add(nm); mesh.parent.remove(mesh); mesh.dispose(); meshes[kind] = mesh = nm;
        }
        let a = 0;
        for (const ch of got) {
          const A = ch[kind];
          for (let k = 0; k < A.length; k += 6) {
            q.setFromAxisAngle(up, A[k + 3]); const s = A[k + 4];
            mesh.setMatrixAt(a, m4.compose(pv.set(A[k], A[k + 1], A[k + 2]), q, sv.set(s, s, s)));
            mesh.setColorAt(a, c.setScalar(A[k + 5])); a++;
          }
        }
        mesh.count = a; total += a;
        mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      HDW.stats.clutter = total;
    },
    dispose() { for (const m of Object.values(meshes)) { m.geometry.dispose(); m.dispose(); } cache.clear(); },
  };
  return api;
}

// ---------- trees and rocks ----------
/** A fuller crown for the kit trees: the leaf cards again, turned about the trunk and drawn in a little. */
export function hdProtoGeometry(url, mat, geo) {
  if (HDX.has('crown') || !/^nature\/(Pine|CommonTree|TwistedTree)_/.test(url) || !/^Leaves/i.test(mat && mat.name)) return geo;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const b = geo.boundingBox, cy = (b.min.y + b.max.y) / 2;
  const g2 = geo.clone();
  g2.translate(0, -cy, 0); g2.rotateY(0.83); g2.scale(0.86, 0.93, 0.86); g2.translate(0, cy + (b.max.y - b.min.y) * 0.02, 0);
  let out = null;
  try { out = mergeGeometries([geo, g2], false); } catch { out = null; }
  if (!out) return geo;
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

// sway in metres at the top of the model (LR_H: its height in its own units), gusts per tree, a leaf flutter
const SWAY_GLSL_V = `
vHdAo = 1.0; vHdVar = 0.5;
#ifdef USE_INSTANCING
{
  vec3 lrIp = instanceMatrix[3].xyz;
  float lrK = clamp((position.y - LR_H * 0.08) / (LR_H * 0.92), 0.0, 1.0);
  float lrG = 0.6 + 0.4 * sin(uHdT * LR_RATE + lrIp.x * 0.13 + lrIp.z * 0.07) * sin(uHdT * 0.31 + lrIp.z * 0.05 + 1.3);
  vec2 lrD = uHdWind * lrK * lrK * LR_SWAY * lrG;
#ifdef LR_LEAF
  float lrF = sin(uHdT * 4.7 + dot(position, vec3(3.1, 2.3, 4.7))) * 0.035 * lrK;
  lrD += vec2(lrF, lrF * 0.7);
#endif
  mat3 lrM = mat3(instanceMatrix);
  vec3 lrL = transpose(lrM) * vec3(lrD.x, 0.0, lrD.y);
  lrL /= vec3(max(1e-4, dot(lrM[0], lrM[0])), max(1e-4, dot(lrM[1], lrM[1])), max(1e-4, dot(lrM[2], lrM[2])));
  transformed += lrL;
  vHdVar = fract(sin(dot(lrIp.xz, vec2(12.9898, 78.233))) * 43758.5453);
  vHdAo = clamp(0.25 + 0.45 * smoothstep(LR_H * 0.05, LR_H * 0.32, length(position.xz)) + 0.4 * smoothstep(LR_H * 0.35, LR_H * 0.95, position.y), 0.0, 1.0);
}
#endif`;
const ROCK_GLSL_F = `
{
  vec3 lrN = normalize(vHdWN); vec3 lrB = pow(abs(lrN), vec3(4.0)); lrB /= dot(lrB, vec3(1.0));
  vec3 lrP = vHdWP * 0.5;
  vec4 lrT = texture2D(tHdRock, lrP.zy) * lrB.x + texture2D(tHdRock, lrP.xz + 0.31) * lrB.y + texture2D(tHdRock, lrP.xy + 0.67) * lrB.z;
  diffuseColor.rgb *= mix(vec3(1.0), lrT.rgb * 2.3, 0.75);
  lrHdHeight = lrT.a;
  float lrMs = texture2D(tHdMacro, vHdWP.xz * 0.19).g;
  float lrMoss = smoothstep(0.74, 0.96, lrN.y + (lrMs - 0.5) * 0.45) * uHdMoss;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.12, 0.05) * (0.7 + 0.6 * lrT.r), lrMoss * 0.5);
}`;
const patchedMats = new WeakSet();
/** The HD kind of an instanced scenery batch (zone3d.js makeBatcher finish): 'leaf' and 'bark' (a kit tree's parts),
 *  'rock', 'plant' (kit grass, flowers, ferns, bushes), or null (left as it is). */
export function hdSceneKind(mat, { tree = false, bark = false } = {}) {
  const name = (mat && mat.name) || '';
  if (tree) return 'leaf';
  if (bark) return 'bark';
  if (name === 'Rocks') return 'rock';
  if (/^(Grass|Flowers|Leaves)/.test(name)) return 'plant';
  return null;
}
/** Instanced scenery materials (zone3d.js makeBatcher finish, before the see-through patch): trees and plants sway in
 *  the wind, leaves get per-tree colour, inner shade and light through them, rocks get triplanar detail and moss.
 *  geo: the batch's geometry (its height sets the sway). One patch per material (shared across zones). */
export function hdPatchSceneMaterial(mat, kind, geo = null) {
  if (!kind || !mat || patchedMats.has(mat) || !mat.isMeshStandardMaterial || HDX.has('trees')) return;
  patchedMats.add(mat);
  let hM = 1;
  if (geo) { if (!geo.boundingBox) geo.computeBoundingBox(); hM = Math.max(0.2, geo.boundingBox.max.y); }
  const prev = mat.onBeforeCompile, prevKey = ownKey(mat);
  const G = hdGroundUniforms();
  const U = { ...HU, uSunCol: WK.uSunCol, uSun: WK.uSun, uDay: WK.uDay, tHdRock: G.rock, tHdMacro: { value: groundDetail().macro }, uHdMoss: { value: 1 } };
  // metres of sway at the top in a gust: crowns about 0.3, a trunk less (its top is in the crown), plants a few cm
  const sway = kind === 'leaf' ? 0.32 : kind === 'bark' ? 0.3 : 0.07, rate = kind === 'plant' ? 2.1 : 0.83;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, U);
    // a clone that copied an already patched hook (zone3d.js tintMat: a dyed kit part) runs that hook first: patch once
    // (gfxint F2: 'uHdT' redefinition, the leaves' program invalid). patchedMats only knows the original material.
    if (sh.vertexShader.includes(HD_MARK_SCENE)) return;
    let v = HD_MARK_SCENE + '\n' + sh.vertexShader, f = sh.fragmentShader;
    if (kind === 'rock') {
      v = rep(v, '#include <common>', '#include <common>\nvarying vec3 vHdWP; varying vec3 vHdWN;', 'r.vc');
      v = rep(v, '#include <begin_vertex>', `#include <begin_vertex>
{ vec4 lrW = vec4(transformed, 1.0); vec3 lrN = objectNormal;
#ifdef USE_INSTANCING
  lrW = instanceMatrix * lrW; lrN = mat3(instanceMatrix) * lrN;
#endif
  vHdWP = (modelMatrix * lrW).xyz; vHdWN = normalize(mat3(modelMatrix) * lrN); }`, 'r.vb');
      f = rep(f, '#include <common>', `#include <common>
varying vec3 vHdWP; varying vec3 vHdWN; uniform sampler2D tHdRock, tHdMacro; uniform float uHdMoss; float lrHdHeight = 0.5;`, 'r.fc');
      f = rep(f, 'void main() {', `${RELIEF_GLSL}
void main() {`, 'r.main');
      f = rep(f, '#include <map_fragment>', '#include <map_fragment>\n' + ROCK_GLSL_F, 'r.map');
      f = rep(f, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = lrHdRelief(-vViewPosition, normal, lrHdHeight * 0.07 * (1.0 - smoothstep(25.0, 60.0, length(vViewPosition))), faceDirection);`, 'r.nrm');
    } else {
      v = rep(v, '#include <common>', `#include <common>
uniform float uHdT; uniform vec2 uHdWind; varying float vHdAo; varying float vHdVar;
#define LR_SWAY ${sway.toFixed(3)}
#define LR_RATE ${rate.toFixed(3)}
#define LR_H ${hM.toFixed(3)}
${kind === 'leaf' ? '#define LR_LEAF' : ''}`, 't.vc');
      v = rep(v, '#include <begin_vertex>', '#include <begin_vertex>\n' + SWAY_GLSL_V, 't.vb');
      if (kind === 'leaf') {
        f = rep(f, '#include <common>', `#include <common>
varying float vHdAo; varying float vHdVar; uniform vec3 uSunCol, uSun; uniform float uDay;`, 't.fc');
        f = rep(f, '#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb *= mix(vec3(0.84, 0.92, 0.8), vec3(1.08, 1.05, 0.9), vHdVar) * mix(0.6, 1.05, vHdAo);`, 't.col');
        // light through the leaves: the sides turned from the sun glow a little in its colour
        f = rep(f, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ vec3 lrSv = normalize((viewMatrix * vec4(uSun, 0.0)).xyz); float lrBk = max(-dot(normal, lrSv), 0.0);
  totalEmissiveRadiance += diffuseColor.rgb * uSunCol * (0.04 + 0.2 * lrBk) * vHdAo * uDay * smoothstep(-0.05, 0.2, uSun.y); }`, 't.em');
      }
    }
    sh.vertexShader = v; sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|lr_hd_' + kind + '1_' + hM.toFixed(2);   // LR_H is a define: one program per height
  mat.needsUpdate = true;
  HDW.stats[kind === 'rock' ? 'rocks' : 'trees']++;
}

// ---------- water ----------
const OCC_H = 10;   // m: the occluder map's height scale
/** The banks as the water sees them: per tile the tallest thing standing there (trees, cliffs, houses), its colour. */
function occluderTexture(zone, terr, tilesDb, Z) {
  const W = zone.w, H = zone.h, N = W * H;
  const hg = new Float32Array(N), col = new Float32Array(N * 3);
  const put = (x, y, h, c) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = y * W + x; if (h > hg[i]) { hg[i] = h; col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2]; } };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const lg = zone.legend[zone.ground[y][x]] || '';
    if (/_face$/.test(lg)) put(x, y, 1.9 + hash2(x, y, 5) * 1.1, [0.2, 0.19, 0.17]);
    else if (/_top$/.test(lg) && !/stairs/.test(lg) && zone.collision[y] && zone.collision[y][x] === '#') put(x, y, 1.1, [0.2, 0.19, 0.16]);
    else if (/fence|wall_low|drystone/.test(lg)) put(x, y, 0.6, [0.22, 0.2, 0.17]);
  }
  for (const tr of Z.trees) {
    const R = Math.ceil(tr.r + 1);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const a = Math.floor(tr.x) + dx, b = Math.floor(tr.z) + dy, d = Math.hypot(a + 0.5 - tr.x, b + 0.5 - tr.z) / tr.r;
      if (d > 1.05) continue;
      const k = hash2(a, b, 7);
      put(a, b, tr.h * (tr.bush ? 1 : 0.55 + 0.45 * Math.sqrt(Math.max(0, 1 - d * d))), tr.bush ? [0.06, 0.1, 0.04] : [0.035 + k * 0.02, 0.07 + k * 0.03, 0.03]);
    }
  }
  const objs = (tilesDb && tilesDb.objects) || {};
  for (const d of zone.decor || []) {
    if (/^tree_|^root_|bush|gorse|hedge/.test(d.t)) continue;
    const meta = objs[d.t];
    const tiles = footprintTiles(d, tilesDb);
    const big = tiles.length >= 6;
    for (const [x, y] of tiles) put(x, y, big ? 4.2 : 0.9, big ? [0.32, 0.26, 0.21] : [0.24, 0.19, 0.14]);
    if (big && meta) for (const [x, y] of tiles) put(x, y, 5.2, [0.26, 0.12, 0.08]);   // the roof over it
  }
  const d = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    d[i * 4] = Math.round(Math.min(1, col[i * 3]) * 255); d[i * 4 + 1] = Math.round(Math.min(1, col[i * 3 + 1]) * 255); d[i * 4 + 2] = Math.round(Math.min(1, col[i * 3 + 2]) * 255);
    d[i * 4 + 3] = Math.round(Math.min(1, hg[i] / OCC_H) * 255);
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
  return t;
}
/** HD water for one zone's water kit (zone3d.js, after surfaceUniforms): the uniforms the HD surface reads. */
export function hdWaterSetup(wkit, zone, terr, tilesDb, kit) {
  const Z = kit && kit.hd ? kit.hd.Z : hdZone(zone, null, terr, tilesDb);
  const occ = occluderTexture(zone, terr, tilesDb, Z);
  Object.assign(wkit.U, { tHdOcc: { value: occ }, uHdOccH: { value: OCC_H }, tHdBed: hdGroundUniforms().dirt });
  wkit.hd = { occ };
  HDW.stats.water++;
  return wkit;
}
/** Add HD to the water surface shader (zone3d.js waterMaterial, after patchSurface). */
export function hdWaterPatch(sh) {
  if (HDX.has('water')) return;
  let f = sh.fragmentShader;
  f = rep(f, 'void main() {', `uniform sampler2D tHdOcc, tHdBed; uniform float uHdOccH; float lrHdEdge = 1.0;
float lrHdCaustic(vec2 p, float t) {
  float a = texture2D(tJit, p * 0.47 + vec2(t * 0.023, t * 0.011)).r;
  float b = texture2D(tJit, p * 0.61 + vec2(-t * 0.017, t * 0.021) + 0.5).g;
  float c = clamp(1.0 - abs(a - b) * 4.0, 0.0, 1.0);
  return c * c * c * c;
}
void main() {`, 'w.main');
  f = rep(f, 'float edge = smoothstep(0.32, 0.6, a);', 'float edge = smoothstep(0.32, 0.6, a); lrHdEdge = a;', 'w.edge');
  // under the surface: the bed (silt and pebbles) seen through the ripples, light taken away with depth, caustics
  f = rep(f, '#include <emissivemap_fragment>', `{
        vec3 lrP = vec3(vWW.x, 0.035, vWW.y);
        vec3 lrV = normalize(lrP - cameraPosition);
        vec3 lrNw = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
        float lrDm = 0.08 + lrD * 2.4;
        vec3 lrR = refract(lrV, normalize(mix(vec3(0.0, 1.0, 0.0), lrNw, 0.7)), 0.75);
        vec2 lrBed = lrP.xz + lrR.xz * (lrDm / max(0.25, -lrR.y));
        vec3 lrBt = texture2D(tHdBed, lrBed * 0.38).rgb;
        vec3 lrBedC = vec3(0.34, 0.31, 0.24) * lrBt * 1.3;
        float lrCs = lrHdCaustic(lrBed, uT) * uDay * smoothstep(-0.05, 0.2, uSun.y);
        float lrPath = lrDm * (1.0 + 1.0 / max(0.3, -lrR.y));
        vec3 lrTr = exp(-vec3(0.75, 0.3, 0.22) * lrPath);
        vec3 lrSc = vec3(0.028, 0.085, 0.1);
        vec3 lrUnder = lrBedC * (1.0 + lrCs * 0.7 * lrTr.g) * lrTr + lrSc * (1.0 - lrTr);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(lrUnder, vec3(0.86, 0.9, 0.9), lrFoam), lrK);
        diffuseColor.a = mix(diffuseColor.a, max(diffuseColor.a, smoothstep(0.42, 0.62, lrHdEdge)), lrK);
      }
      #include <emissivemap_fragment>`, 'w.bed');
  // the banks in the water: march the reflected ray over the occluder map
  f = rep(f, 'outgoingLight = mix(outgoingLight, skyc, F * k) + glint * k;', `{
          vec3 lrP0 = vec3(vWW.x, 0.035, vWW.y); float lrS = 0.3, lrHit = 0.0; vec3 lrOc = vec3(0.0);
          vec3 lrRw = normalize(vec3(rw.x, max(rw.y, 0.02), rw.z));
          for (int i = 0; i < 16; i++) {   // a fixed loop, no gradients in it (D3D unrolls it)
            vec3 p = lrP0 + lrRw * lrS;
            vec4 o = textureLod(tHdOcc, p.xz / uSize, 0.0);
            float oh = o.a * uHdOccH * (0.85 + 0.3 * textureLod(tJit, p.xz * 0.6, 0.0).r);
            if (lrHit == 0.0 && oh > p.y) { lrHit = max(0.001, smoothstep(0.0, 0.35, oh - p.y)); lrOc = o.rgb * (0.55 + 0.45 * clamp(p.y / max(0.1, oh), 0.0, 1.0)); }
            lrS *= 1.27;
          }
          skyc = mix(skyc, lrOc * (uLight * 0.9 + uHor * 0.25), lrHit);
          glint *= 1.0 - lrHit;
        }
        outgoingLight = mix(outgoingLight, skyc, F * k) + glint * k;`, 'w.refl');
  sh.fragmentShader = f;
}
