// Ground kit (wave 5 Track B, approved by Scott 2026-11-24 from the stills in D:\LQOnline\wave5\lookdev\ground_stills.png;
// grown from the look-dev prototype D:\lr_lookdev\proto\ground_kit.js). The three.js half; the plans are pure in
// ground_plan.js. zone3d.js calls it through a few hook lines, and only when the kit is on (kitOn: desktop quality):
// Low quality, phones and ?ground=off keep today's ground exactly.
//
//   const kit = createGroundKit(zone, { terr, quality, place, tilesDb })        null when off (or a dungeon or cave)
//   kit.geometry()        the ground plane with gentle visual-only hills (flat on roads, squares, water and near props)
//   kit.material(mat)     adds per-pixel cobbles with colour variety on plaza tiles and a worn road rim to today's shader;
//                         on a start square also its second ground (look2): worn paths, flagstones, moss or ash seams
//   kit.cobbles           true: the plaza is drawn by the shader (zone3d skips its cobble tiles there)
//   kit.h(x, z)           the visible ground height (m); bodies, grass, props and ground marks stand on it
//   kit.tree(t, x, y, edge, under)  a model url for a little tree variety (kit oaks among the pines), or null
//   kit.dress(B, lamp)    a start-realm square's dressing (ground_plan.js planSquare): stalls, carts, barrels, lamps,
//                         the realm's own scenes (planters, braziers, jars, stall lamps), drains or rugs lying flat
//   kit.attach(group)     the swaying grass and the flower patches: two instanced meshes (two draw calls) for the
//                         chunks near the hero, refilled when the hero crosses into a new chunk (kit.cull)
//   kit.cull(x, z)        keep the grass round (x, z) m        kit.dispose()
//   kit.view              null (today) or { r, dx, dz }: the horizon camera's wider grass ring, centred ahead (wave 5b)
//   kit.density           1 (all) or less: the share of grass clumps and flowers drawn (the renderer's Quality steps)
//   tickGround(t)         the wind clock (the renderer calls it with the fx clock, so a pinned clock pins the grass)
import * as THREE from '../vendor/three/three.module.min.js';
import { groundMasks, grassChunk, hash2, heightField, kitOn, planGround, planSquare } from './ground_plan.js';
import { HD } from './gfx_hd.js';
import { DN } from './density/index.js';   // density lane: denser HD worlds (?gfx=hd, desktop high tier); null with the flag off
const { HDW, hdClutter, hdGrass, hdGrassRing, hdGroundMaterial, hdHeightField, hdKitExtras, tickWorldHD } = HD.world;   // gfxworld: the HD tier (?gfx=hd), off by default (world_hd.js fetched only with it)

const U_TIME = { value: 0 };
/** The wind clock (s). */
export function tickGround(t) { U_TIME.value = t; if (HDW.on) tickWorldHD(t); }

const GCH = 16;          // grass chunk (m)
const thin = (i) => { const v = Math.sin(i * 12.9898) * 43758.5453; return v - Math.floor(v); };   // a fixed 0..1 per clump (density cut)
const GRASS_R = 36;      // grass is kept for chunks within this reach of the hero (m); the fog closes in about here

// ---------- grass and flowers ----------
function clumpGeo() {
  // one clump: five tapered blades, base dark to tip light (vertex colour is a multiplier on the ground's own colour)
  const pos = [], col = [], idx = [];
  for (let b = 0; b < 5; b++) {
    const a = b * 1.26 + 0.3, ox = Math.cos(a * 2.1) * 0.09, oz = Math.sin(a * 1.7) * 0.09, h = 0.3 + 0.16 * ((b * 37) % 5) / 5;
    const cx = Math.cos(a) * 0.055, cz = Math.sin(a) * 0.055, lean = 0.08;
    const base = pos.length / 3, la = a + 1.6;
    pos.push(ox - cx, 0, oz - cz, ox + cx, 0, oz + cz,
      ox + cx * 0.4 + Math.cos(la) * lean, h * 0.6, oz + cz * 0.4 + Math.sin(la) * lean,
      ox - cx * 0.4 + Math.cos(la) * lean, h * 0.6, oz - cz * 0.4 + Math.sin(la) * lean,
      ox + Math.cos(la) * lean * 2.2, h, oz + Math.sin(la) * lean * 2.2);
    col.push(0.5, 0.5, 0.46, 0.5, 0.5, 0.46, 0.85, 0.9, 0.8, 0.85, 0.9, 0.8, 1.12, 1.16, 0.95);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3, base + 3, base + 2, base + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function flowerGeo() {
  const stem = new THREE.CylinderGeometry(0.012, 0.014, 0.32, 4, 1, true); stem.translate(0, 0.16, 0);
  const head = new THREE.IcosahedronGeometry(0.09, 0); head.scale(1, 0.6, 1); head.translate(0, 0.33, 0);
  const parts = [stem.toNonIndexed(), head.toNonIndexed()];
  const pos = [], hd = [];
  parts.forEach((p, k) => { for (let i = 0; i < p.attributes.position.count; i++) { pos.push(p.attributes.position.getX(i), p.attributes.position.getY(i), p.attributes.position.getZ(i)); hd.push(k); } });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aHead', new THREE.Float32BufferAttribute(hd, 1));
  g.computeVertexNormals();
  return g;
}
const FLOWER_COLS = ['#f2e3a0', '#e88aa8', '#a8b8f0', '#d8c8e8', '#f0a050'].map((c) => new THREE.Color(c).multiplyScalar(0.75));   // a touch under white: no bloom halo

function swayMat({ groundTex, W, H, flower = false }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: !flower, color: '#ffffff', roughness: 0.85, side: THREE.DoubleSide });
  const U = { uTime: U_TIME, tGround: { value: groundTex }, uGSize: { value: new THREE.Vector2(W, H) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      uniform float uTime; uniform sampler2D tGround; uniform vec2 uGSize;${flower ? ' attribute float aHead;' : ''}`)
      .replace('#include <color_vertex>', `#include <color_vertex>
      {
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        ${flower
    ? 'vColor = vec3(mix(vec3(0.13, 0.24, 0.07), instanceColor.rgb, aHead));'
    : `vec3 gc = texture2D(tGround, vec2(ip.x / uGSize.x, 1.0 - ip.z / uGSize.y)).rgb;   // the ground's own colour here
        vColor.rgb *= gc * 1.7 * instanceColor.rgb;`}
      }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        float gust = sin(ip.x * 0.15 + uTime * 1.3) * 0.5 + sin(ip.z * 0.23 + ip.x * 0.07 + uTime * 2.1) * 0.35;
        float k = position.y * position.y * 1.8;
        transformed.x += (0.10 + 0.12 * gust) * k; transformed.z += 0.05 * gust * k;
      }`)
      // blades light like the ground under them (normal up), never flipped on the back face (no black blades)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);');
  };
  m.customProgramCacheKey = () => (flower ? 'lr_kit_flower1' : 'lr_kit_grass1');
  return m;
}

/// ---------- square props (code-built) ----------
// look2 (2026-12-01): every piece is coloured per vertex on ONE shared material (cloth and flat pieces on a second,
// two-sided one), so the zone batcher merges a whole square's dressing into one or two draw calls per 48 m cell
// instead of one per colour. The lamp glass keeps its own glowing material.
const PROP_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, name: 'lr_kit_prop' });
const CLOTH_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide, name: 'lr_kit_cloth' });
const GLOW_MAT = new THREE.MeshStandardMaterial({ color: '#ffd890', roughness: 0.3, emissive: '#ffb050', emissiveIntensity: 1.2, name: 'lr_kit_lampglass' });
const EMBER_MAT = new THREE.MeshStandardMaterial({ color: '#c85a28', roughness: 0.7, emissive: '#e04810', emissiveIntensity: 0.75, name: 'lr_kit_ember' });
const C = {
  wood: '#7a5434', woodD: '#4e3420', iron: '#3a3a40', hay: '#d8b860', sack: '#b8a070', stone: '#8a8478', soil: '#3a2c20',
  leaf: ['#3e6a2a', '#4e7a32', '#35602a'], fruit: ['#d84a2a', '#e8c040', '#7ab040', '#a83a6a'], bloom: ['#e84a6a', '#f0d040', '#ffffff', '#a060e0'],
  pot: ['#b8683a', '#a85a30', '#c8906a'], ore: '#4a4440', log: '#6a4a2e', logEnd: '#b08a5a',
};
const CLOTH_DEF = ['#b8402e', '#2e6ab8', '#d8b040', '#3e8a4a', '#8a3a8a'];
const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(1, 1, 1, 10), cyl12: new THREE.CylinderGeometry(1, 1, 1, 12), ball: new THREE.SphereGeometry(1, 8, 6),
  ico: new THREE.IcosahedronGeometry(1, 1), bowl: new THREE.CylinderGeometry(1, 0.55, 1, 10), cone: new THREE.ConeGeometry(1, 1, 8), plane: new THREE.PlaneGeometry(1, 1),
};
const tintCache = new Map();
/** geo with every vertex coloured hex (cached per geometry and colour). */
function tinted(geo, hex) {
  const k = geo.uuid + hex;
  let g = tintCache.get(k);
  if (!g) {
    g = geo.clone();
    const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    tintCache.set(k, g);
  }
  return g;
}
const GLOW = 'glow', EMBER = 'ember';
function piece(g, geo, col, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, cloth = false) {
  const m = col === GLOW ? new THREE.Mesh(geo, GLOW_MAT) : col === EMBER ? new THREE.Mesh(geo, EMBER_MAT) : new THREE.Mesh(tinted(geo, col), cloth ? CLOTH_MAT : PROP_MAT);
  m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, rz); g.add(m); return m;
}
const pick = (a, r) => a[Math.floor(r * a.length) % a.length];
const MAKE = {
  barrel(g, R) { const k = 0.9 + R(1) * 0.2; piece(g, GEO.cyl12, C.wood, 0, 0.4 * k, 0, 0.32 * k, 0.8 * k, 0.32 * k); for (const y of [0.15, 0.65]) piece(g, GEO.cyl12, C.iron, 0, y * k, 0, 0.335 * k, 0.05, 0.335 * k); },
  crate(g, R) { const s = 0.5 + R(2) * 0.25; piece(g, GEO.box, R(3) < 0.5 ? C.wood : C.woodD, 0, s / 2, 0, s, s, s); piece(g, GEO.box, C.woodD, 0, s / 2, s / 2, s * 1.02, 0.06, 0.06, 0, 0, 0.78); },
  sack(g, R) { piece(g, GEO.ball, C.sack, 0, 0.36, 0, 0.3, 0.39, 0.27); if (R(4) < 0.6) piece(g, GEO.ball, C.sack, 0.35, 0.3, 0.1, 0.26, 0.33, 0.24); },
  stall(g, R, L) {
    piece(g, GEO.box, C.wood, 0, 0.9, 0, 2.2, 0.08, 1.1);
    for (const [x, z] of [[-1, -0.5], [1, -0.5], [-1, 0.5], [1, 0.5]]) piece(g, GEO.box, C.woodD, x, z < 0 ? 1.15 : 0.95, z, 0.08, z < 0 ? 2.3 : 1.9, 0.08);
    piece(g, GEO.plane, pick(L.cloth, R(5)), 0, 2.1, 0, 2.4, 1.4, 1, -Math.PI / 2 + 0.35, 0, 0, true);
    for (let i = 0; i < 6; i++) piece(g, GEO.ball, C.fruit[i % 4], -0.8 + i * 0.32, 1.0, (R(10 + i) - 0.5) * 0.5, 0.09, 0.09, 0.09);
  },
  cart(g) {
    piece(g, GEO.box, C.wood, 0, 0.7, 0, 1.6, 0.12, 1.0);
    for (const z of [-0.5, 0.5]) piece(g, GEO.box, C.woodD, 0, 0.9, z, 1.6, 0.35, 0.06);
    for (const z of [-0.58, 0.58]) piece(g, GEO.cyl, C.woodD, -0.2, 0.45, z, 0.45, 0.08, 0.45, Math.PI / 2);
    piece(g, GEO.box, C.woodD, 1.4, 0.55, 0, 1.4, 0.06, 0.06, 0, 0, 0.25);
    piece(g, GEO.ico, C.hay, 0, 1.0, 0, 0.7, 0.28, 0.44);
  },
  banner(g, R, L) {
    piece(g, GEO.cyl, C.woodD, 0, 1.8, 0, 0.055, 3.6, 0.055);
    piece(g, GEO.plane, pick(L.cloth, R(6)), 0.38, 2.7, 0, 0.7, 1.5, 1, 0, 0, 0, true);
    piece(g, GEO.box, C.woodD, 0.38, 3.45, 0, 0.9, 0.05, 0.05);
  },
  lamp(g) {
    piece(g, GEO.cyl, C.iron, 0, 1.4, 0, 0.075, 2.8, 0.075);
    piece(g, GEO.box, C.iron, 0.22, 2.75, 0, 0.5, 0.05, 0.05);
    piece(g, GEO.box, GLOW, 0.45, 2.55, 0, 0.22, 0.3, 0.22);
  },
  flowerbox(g, R) {
    piece(g, GEO.box, C.woodD, 0, 0.2, 0, 1.2, 0.4, 0.4);
    for (let i = 0; i < 7; i++) piece(g, GEO.ico, C.bloom[i % 4], -0.5 + i * 0.17, 0.48 + R(20 + i) * 0.08, (R(30 + i) - 0.5) * 0.2, 0.11, 0.11, 0.11);
  },
  bench(g) { piece(g, GEO.box, C.wood, 0, 0.45, 0, 1.5, 0.08, 0.45); for (const x of [-0.6, 0.6]) piece(g, GEO.box, C.woodD, x, 0.22, 0, 0.08, 0.44, 0.4); piece(g, GEO.box, C.wood, 0, 0.75, -0.2, 1.5, 0.3, 0.05); },
  hay(g) { piece(g, GEO.cyl, C.hay, 0, 0.35, 0, 0.4, 0.7, 0.4, 0, 0, Math.PI / 2); },
  well(g) { piece(g, GEO.cyl, C.stone, 0, 0.4, 0, 1.0, 0.8, 1.0); },
  // look2 pieces
  planter(g, R, L) {
    piece(g, GEO.box, L.planter || C.stone, 0, 0.28, 0, 0.82, 0.56, 0.82);
    piece(g, GEO.box, C.soil, 0, 0.57, 0, 0.7, 0.04, 0.7);
    for (let i = 0; i < 3; i++) piece(g, GEO.ico, C.leaf[i], (R(40 + i) - 0.5) * 0.35, 0.8 + R(43 + i) * 0.15, (R(46 + i) - 0.5) * 0.35, 0.3, 0.26 + R(49 + i) * 0.1, 0.3);
    const fl = L.blooms || C.bloom;
    for (let i = 0; i < 5; i++) piece(g, GEO.ico, fl[i % fl.length], (R(50 + i) - 0.5) * 0.5, 0.95 + R(55 + i) * 0.12, (R(60 + i) - 0.5) * 0.5, 0.07, 0.07, 0.07);
  },
  brazier(g) {
    for (let i = 0; i < 3; i++) { const a = i * 2.09; piece(g, GEO.cyl, C.iron, Math.cos(a) * 0.22, 0.4, Math.sin(a) * 0.22, 0.03, 0.8, 0.03, Math.sin(a) * 0.15, 0, -Math.cos(a) * 0.15); }
    piece(g, GEO.bowl, C.iron, 0, 0.88, 0, 0.36, 0.22, 0.36);
    piece(g, GEO.cyl, '#1e1a18', 0, 0.97, 0, 0.3, 0.06, 0.3);                        // a bed of dark coal
    for (let i = 0; i < 4; i++) piece(g, GEO.ico, EMBER, (i % 2 - 0.5) * 0.18, 1.0, ((i >> 1) - 0.5) * 0.18, 0.08, 0.05, 0.08);
  },
  jars(g, R) {
    const n = 2 + Math.floor(R(70) * 2);
    for (let i = 0; i < n; i++) {
      const s = 0.75 + R(71 + i) * 0.45, x = (i - (n - 1) / 2) * 0.36, z = (R(75 + i) - 0.5) * 0.3, c = pick(C.pot, R(78 + i));
      piece(g, GEO.ball, c, x, 0.26 * s, z, 0.2 * s, 0.26 * s, 0.2 * s);
      piece(g, GEO.cyl, c, x, 0.52 * s, z, 0.08 * s, 0.12 * s, 0.08 * s);
    }
  },
  orecart(g, R) {
    MAKE.cart(g, R);
    g.children[g.children.length - 1].removeFromParent();      // no hay: ore
    for (let i = 0; i < 6; i++) piece(g, GEO.ico, C.ore, -0.5 + (i % 3) * 0.45, 1.0, (i < 3 ? -0.2 : 0.2), 0.24, 0.2, 0.22, R(80 + i), R(86 + i), 0);
    piece(g, GEO.ico, EMBER, 0.1, 1.12, 0.05, 0.09, 0.07, 0.09);
  },
  lampstall(g, R, L) {
    MAKE.stall(g, R, L);
    piece(g, GEO.box, C.iron, 1.0, 2.05, 0.75, 0.04, 0.04, 0.5);
    piece(g, GEO.box, GLOW, 1.0, 1.85, 0.95, 0.2, 0.28, 0.2);
  },
  woodpile(g, R) {
    for (let i = 0; i < 6; i++) {
      const row = i < 3 ? 0 : i < 5 ? 1 : 2, k = row === 0 ? i : row === 1 ? i - 3 + 0.5 : 1;
      piece(g, GEO.cyl, C.log, 0, 0.13 + row * 0.22, -0.3 + k * 0.27, 0.12, 1.6 + R(90 + i) * 0.2, 0.12, 0, 0, Math.PI / 2);
    }
  },
  // flat pieces: no shadow, walkable
  drain(g, R, L) {
    piece(g, GEO.box, L.drainRim || '#3a3836', 0, 0.012, 0, 0.9, 0.024, 0.56);
    piece(g, GEO.box, '#141210', 0, 0.02, 0, 0.74, 0.012, 0.42);
    for (let i = 0; i < 5; i++) piece(g, GEO.box, C.iron, -0.3 + i * 0.15, 0.03, 0, 0.05, 0.02, 0.44);
  },
  rug(g, R, L) {
    const n = L.cloth.length, i = Math.floor(R(95) * n) % n, a = L.cloth[i], b = L.cloth[(i + 2) % n];   // two different cloths
    piece(g, GEO.box, a, 0, 0.012, 0, 1.9, 0.02, 0.95, 0, 0, 0, true);
    for (const z of [-0.3, 0.3]) piece(g, GEO.box, b, 0, 0.024, z, 1.7, 0.01, 0.1, 0, 0, 0, true);
    piece(g, GEO.box, b, 0, 0.024, 0, 0.3, 0.01, 0.3, 0, Math.PI / 4, 0, true);
  },
};
/** Lights: where a square prop's flame or glass is (relative to the prop, before its turn), and its colour. */
const PROP_LIGHT = {
  lamp: { at: [0.45, 2.5, 0], color: '#ffb35c', k: 0.9 },
  lampstall: { at: [1.0, 1.85, 0.95], color: '#ffb35c', k: 0.8 },
  brazier: { at: [0, 1.3, 0], color: '#ff7a30', k: 0.9, fire: true },
};
/** A square prop as a group at (x, z), turned ry (code-built, deterministic by position); look: SQUARE_LOOK colours. */
export function squareProp(kind, x, z, ry = 0, y = 0, look = null, lite = false) {
  const g = new THREE.Group();
  const R = (s) => hash2(Math.round(x * 8), Math.round(z * 8), 300 + s);
  const L = { cloth: CLOTH_DEF, ...(look || {}) };
  (MAKE[kind] || MAKE.crate)(g, R, L);
  // lite (Low quality, phones): the same shape without its fine detail (fruit on a stall, blooms, embers: every piece
  // under LITE_MIN m across), so the body a hero bumps into reads the same at a fraction of the triangles
  if (lite) for (const m of [...g.children]) if (Math.max(m.scale.x, m.scale.y, m.scale.z) < LITE_MIN) m.removeFromParent();
  g.position.set(x, y, z); g.rotation.y = ry;
  return g;
}
export const LITE_MIN = 0.12;
/** squaresolid (BACKLOG 196): a start square's dressing where the ground kit is off (Low quality, phones, ?ground=off).
 *  The map build bakes these props solid (tools/maps/square_solid.mjs), so they are drawn at every quality and nobody
 *  walks into an invisible wall. The same plan and pieces as the kit's dress(), merged by the zone batcher the same way
 *  (shared materials, no new textures), on flat ground, without the fine detail (squareProp lite), the flat drains and
 *  rugs (walked over) and the light spots (Low quality keeps its two lights for the lanterns). Returns the pieces drawn. */
export function dressSquareLite(zone, terr, tilesDb, B) {
  const plan = planSquare(zone, terr, tilesDb);
  if (!plan) return 0;
  for (const it of plan.items) B.mergeGroup(squareProp(it.kind, it.x, it.z, it.ry, 0, plan.look, true));
  return plan.items.length;
}
/** The materials the square props draw with (tests: the dressing stays within a few draw calls). */
export const PROP_MATERIALS = [PROP_MAT, CLOTH_MAT, GLOW_MAT, EMBER_MAT];

// ---------- the ground material: cobbles with colour variety, a worn road rim, the square's second ground ----------
// The mask: R plaza (cobbles), and on a start realm's square (ground_plan.js planGround) G worn path, B flagstones,
// A moss or ash in the gaps. Every other zone has G, B and A at 0 and draws exactly as before.
function kitMask(masks, sq = null) {
  const { W, H, plaza } = masks;
  const d = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    d[i * 4] = plaza[i] ? 255 : 0;
    if (sq) { d[i * 4 + 1] = sq.path[i]; d[i * 4 + 2] = sq.flag[i]; d[i * 4 + 3] = sq.seam[i]; }
  }
  // DataTexture rows run bottom-up against the ground's canvas textures (flipY): store row y at H - 1 - y
  const f = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) f.set(d.subarray(y * W * 4, (y + 1) * W * 4), (H - 1 - y) * W * 4);
  const t = new THREE.DataTexture(f, W, H, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
  return t;
}
const COBBLE_GLSL = `
      {
        // cobbles (ground kit): a stone per Voronoi cell, each its own shade (warm, cool, dark, pale), dark mortar with a
        // little moss in it, a bevel at the stone's rim; the mask's edge is broken by the same jitter as the classes
        vec4 kk = texture2D(tKit, uv);
        float pm = smoothstep(0.32, 0.68, kk.r);
        if (pm > 0.002) {
          vec2 cp = tc * 1.9;
          vec2 ci = floor(cp), cf = fract(cp);
          float d1 = 8.0, d2 = 8.0; vec2 id = ci;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 g = vec2(float(x), float(y));
            vec2 o = vec2(lrH(ci + g), lrH(ci + g + 7.7)) * 0.8 + 0.1;
            float d = length(g + o - cf);
            if (d < d1) { d2 = d1; d1 = d; id = ci + g; } else if (d < d2) d2 = d;
          }
          float e = d2 - d1, h1 = lrH(id + 3.1), h2 = lrH(id + 9.4), h3 = lrH(id + 1.7);
          vec3 stone = col * vec3(1.16, 1.06, 0.9) * (0.78 + 0.46 * h1);                                    // today's plaza colour, stone by stone
          stone *= mix(vec3(1.0), vec3(1.12, 1.0, 0.82), step(0.62, h2));        // warm sandstone
          stone *= mix(vec3(1.0), vec3(0.93, 0.97, 1.02), step(h2, 0.18));       // cool slate
          stone *= mix(1.0, 0.72, step(0.88, h3));                                 // the odd dark stone
          stone *= mix(1.0, 0.9, smoothstep(0.55, 0.85, mac.g));                  // big soft patches: wear and damp
          vec3 mort = mix(col * 0.5, vec3(0.16, 0.2, 0.1), 0.3 * smoothstep(0.4, 0.8, jn.b));
          vec3 cob = mix(mort, stone * (0.8 + 0.2 * smoothstep(0.05, 0.3, e)), smoothstep(0.02, 0.06, e));
          // look2: a start square's second ground (ground_plan.js planGround; tints SQUARE_LOOK, on the plaza's own colour: base, the zone3d.js ground colour)
          if (kk.g + kk.b + kk.a > 0.004) {
            vec3 pl = base * (0.85 + 0.3 * mac.r);              // the plaza's own colour without the stone detail picture
            // moss, grass, ash or drifted sand: the gaps fill first, then whole patches
            float sm = kk.a * (0.55 + 0.9 * jn.g);
            vec3 seamC = uSqSeam * (0.7 + 0.6 * mac.b) * (0.85 + 0.3 * h2);
            float gap = 1.0 - smoothstep(0.02, 0.07 + 0.22 * sm, e);
            cob = mix(cob, seamC, clamp(sm, 0.0, 1.0) * gap);
            cob = mix(cob, seamC * (0.85 + 0.3 * h1), smoothstep(0.7, 1.15, sm) * 0.75);
            // worn earth along the walks to the doors and ways out: most cobbles gone, a few sunk in it, grit, pebbles
            float pa = clamp(kk.g * 1.3 - 0.12 + (jn.r - 0.5) * 0.5, 0.0, 1.0);
            if (pa > 0.002) {
              float gr = texture2D(tMacro, tc * 1.3 + vec2(0.11, 0.53)).r * 0.55 + texture2D(tMacro, tc * 3.7 + vec2(0.7, 0.2)).g * 0.45;
              vec3 dirt = pl * uSqPath * (0.58 + 0.84 * gr) * (0.88 + 0.24 * mac.r);
              vec2 pq = tc * 6.0, pc = floor(pq), pf = fract(pq) - 0.5 - (vec2(lrH(pc + 1.3), lrH(pc + 5.9)) - 0.5) * 0.4;
              float peb = smoothstep(0.24, 0.14, length(pf * vec2(1.0, 1.3))) * step(0.66, lrH(pc));
              dirt = mix(dirt, pl * (0.6 + 0.7 * lrH(pc + 3.7)), peb * 0.9);
              dirt *= 1.0 - 0.18 * smoothstep(0.55, 0.85, jn.g) * pa;                       // ruts, damp
              // stone by stone: a cobble is worn away where the path is stronger than its own hash (a crisp, broken
              // edge, a few stones left sunk in the middle), and the earth fills the gaps first
              float gone = step(h1, pa * 1.05 - 0.04) * smoothstep(0.0, 0.03, e + 0.01);
              float gapD = (1.0 - smoothstep(0.02, 0.05 + 0.25 * pa, e)) * smoothstep(0.05, 0.3, pa);
              cob = mix(cob * (1.0 - 0.12 * pa), dirt, max(gone, gapD));
            }
            // flagstones: big flat irregular slabs (a coarse Voronoi), each its own shade, worn rims, thin joints
            float fl = smoothstep(0.3, 0.6, kk.b + (jn.b - 0.5) * 0.35);
            if (fl > 0.002) {
              vec2 fp = tc * vec2(0.68, 0.82);
              vec2 fi = floor(fp), ff = fract(fp);
              float f1 = 8.0, f2 = 8.0; vec2 fid = fi;
              for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
                vec2 g = vec2(float(x), float(y));
                vec2 o = vec2(lrH(fi + g + 2.2), lrH(fi + g + 6.1)) * 0.7 + 0.15;
                vec2 dv = abs(g + o - ff);
                float d = max(dv.x, dv.y) * 0.6 + length(dv) * 0.4;                          // squarish slabs
                if (d < f1) { f2 = f1; f1 = d; fid = fi + g; } else if (d < f2) f2 = d;
              }
              float fe = f2 - f1, s1 = lrH(fid + 4.2), s2 = lrH(fid + 8.6);
              vec3 slab = pl * uSqFlag * (0.84 + 0.22 * s1) * (0.92 + 0.16 * mac.g);
              slab *= mix(vec3(1.0), vec3(1.05, 1.0, 0.9), step(0.72, s2));
              slab *= mix(vec3(1.0), vec3(0.94, 0.97, 1.02), step(s2, 0.2));
              slab *= 0.84 + 0.16 * smoothstep(0.02, 0.16, fe);                              // worn, darker rims
              vec3 joint = mix(pl * 0.32, seamC, clamp(kk.a * 1.5, 0.0, 1.0) * 0.6);
              slab = mix(joint, slab, smoothstep(0.014, 0.034, fe));
              cob = mix(cob, slab, fl);
            }
          }
          col = mix(col, cob, pm);
        }
        // a worn rim where a road meets the grass: a little darker, as if trodden
        float wr = texture2D(tW, uv).r;
        col *= 1.0 - 0.16 * smoothstep(0.12, 0.4, wr) * (1.0 - smoothstep(0.5, 0.8, wr));
      }
        diffuseColor.rgb *= col;`;

/** The ground kit for one zone, or null (kit off: Low quality, ?ground=off, or a dungeon or cave). */
export function createGroundKit(zone, { terr, quality, place = false, tilesDb = null } = {}) {
  if (!kitOn(quality) || place) return null;
  const W = zone.w, H = zone.h;
  const masks = groundMasks(zone, terr, { tilesDb });
  const hf = HDW.on ? hdHeightField(zone, masks) : heightField(zone, masks);   // gfxworld HD: finer hills, more relief (still flat where the walk is)
  const h = hf ? hf.at : () => 0;
  let hasPlaza = false;
  for (let i = 0; i < W * H; i++) if (masks.plaza[i]) { hasPlaza = true; break; }
  const plan = planSquare(zone, terr, tilesDb);            // a start realm's square (null elsewhere)
  const look = plan ? plan.look : null;
  const mask = hasPlaza ? kitMask(masks, plan ? planGround(zone, plan) : null) : null;
  let grassMesh = null, flowerMesh = null, groundTex = null, live = '';
  const chunks = new Map();   // 'i,j' -> { grass: Float32Array, flowers: Float32Array, used }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  const kit = {
    masks, hf, cobbles: hasPlaza, h, hd: HDW.on ? hdKitExtras(zone, masks, hf, terr, tilesDb) : null,
    geometry() {
      if (!hf) return new THREE.PlaneGeometry(W, H);
      const g = new THREE.PlaneGeometry(W, H, hf.nx, hf.ny);
      const p = g.attributes.position;
      for (let j = 0; j <= hf.ny; j++) for (let i = 0; i <= hf.nx; i++) p.setZ(j * (hf.nx + 1) + i, hf.h[j * (hf.nx + 1) + i]);
      g.computeVertexNormals();
      return g;
    },
    material(mat) {
      groundTex = mat.map;
      if (!mask) return kit.hd ? hdGroundMaterial(mat, kit) : mat;
      const prev = mat.onBeforeCompile;
      mat.onBeforeCompile = (sh, r) => {
        prev(sh, r);
        sh.uniforms.tKit = { value: mask };
        sh.uniforms.uSqPath = { value: new THREE.Vector3(...(look ? look.path : [0.92, 0.74, 0.52])) };
        sh.uniforms.uSqFlag = { value: new THREE.Vector3(...(look ? look.flag : [1, 0.98, 0.92])) };
        sh.uniforms.uSqSeam = { value: new THREE.Color(look ? look.seam : '#4a6a2a') };
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform sampler2D tKit; uniform vec3 uSqPath, uSqFlag, uSqSeam;\nfloat lrH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }')
          .replace('        diffuseColor.rgb *= col;', COBBLE_GLSL);
      };
      mat.customProgramCacheKey = () => 'lr_ground2_kit2';
      return kit.hd ? hdGroundMaterial(mat, kit) : mat;
    },
    /** A little tree variety: some inland pines on open grass become kit oaks (CommonTree), a few on the moor dead. */
    tree(t, x, y, edge, under) {
      if (t !== 'tree_pine' || edge || zone.canopy || zone.style) return null;
      const r = hash2(x, y, 61);
      if (/moor|heath/.test(under || '')) return r < 0.12 ? 'nature/DeadTree_3.gltf' : null;
      return r < 0.34 ? `nature/CommonTree_${1 + Math.floor(hash2(x, y, 62) * 5)}.gltf` : null;
    },
    /** The start-realm square's dressing, merged by the zone batcher (one shared vertex-coloured material, so a few
     *  draw calls per cell); lamps, stall lamps and braziers also give a light spot; drains and rugs lie flat. */
    dress(B, lamp) {
      if (!plan) return 0;
      for (const it of plan.items) {
        const g = squareProp(it.kind, it.x, it.z, it.ry, h(it.x, it.z), look);
        B.mergeGroup(g);
        const li = PROP_LIGHT[it.kind];
        if (li && lamp) {
          const [ax, ay, az] = li.at, c = Math.cos(it.ry), s = Math.sin(it.ry);
          lamp({ pos: new THREE.Vector3(it.x + ax * c + az * s, ay + h(it.x, it.z), it.z - ax * s + az * c), color: li.color, k: li.k, ...(li.fire ? { fire: true } : {}) });
        }
      }
      for (const f of plan.flats) {                         // flat on the ground: no shadow to cast
        const g = squareProp(f.kind, f.x, f.z, f.ry, h(f.x, f.z), look);
        g.updateMatrixWorld(true);
        g.traverse((m) => { if (m.isMesh) B.mergeGeo(m.geometry, m.material, m.matrixWorld, false); });
      }
      kit.plan = plan;
      return plan.items.length + plan.flats.length;
    },
    attach(group) {
      if (!quality.grass || !groundTex) return;
      const hg = kit.hd ? hdGrass(groundTex, W, H) : null;   // gfxworld HD: denser curved blades, gusts, pushed aside round the hero
      grassMesh = new THREE.InstancedMesh(hg ? hg.geo : clumpGeo(), hg ? hg.mat : swayMat({ groundTex, W, H }), 1);
      flowerMesh = new THREE.InstancedMesh(flowerGeo(), swayMat({ groundTex, W, H, flower: true }), 1);
      for (const m of [grassMesh, flowerMesh]) { m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3).fill(1), 3); m.count = 0; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.name = 'lr_kit_grass'; group.add(m); }
      if (kit.hd) kit.hd.clutter = hdClutter(kit.hd, group, GCH);   // gfxworld HD: pebbles, stones, twigs, litter, mushrooms
      if (kit.hd && DN) kit.hd.dense = DN.attachDense(kit, group, { quality, groundTex, zone, terr, tilesDb, CH: GCH });   // density: fill grass, clutter by biome
    },
    view: null,
    cull(x, z) {
      if (!grassMesh) return;
      const keys = [], v = kit.view, GR = v ? v.r : GRASS_R;
      if (kit.hd) { hdGrassRing(x + (v ? v.dx : 0), z + (v ? v.dz : 0), GR, x, h(x, z), z); if (kit.hd.clutter) kit.hd.clutter.cull(x, z); if (kit.hd.dense) kit.hd.dense.cull(x, z, kit.density == null ? 1 : kit.density); }
      if (v) { x += v.dx; z += v.dz; }
      const i0 = Math.floor((x - GR) / GCH), i1 = Math.floor((x + GR) / GCH), j0 = Math.floor((z - GR) / GCH), j1 = Math.floor((z + GR) / GCH);
      for (let j = Math.max(0, j0); j <= Math.min(Math.ceil(H / GCH) - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(Math.ceil(W / GCH) - 1, i1); i++) {
        const cx = (i + 0.5) * GCH, cz = (j + 0.5) * GCH;
        if (Math.hypot(cx - x, cz - z) - GCH * 0.71 < GR) keys.push(`${i},${j}`);
      }
      const dens = kit.density == null ? 1 : kit.density;   // speed lane: the Quality steps thin the grass and flowers
      const key = keys.join(';') + '|' + dens;
      if (key === live) return;
      live = key;
      let ng = 0, nf = 0;
      const got = keys.map((k) => {
        let ch = chunks.get(k);
        if (!ch) { const [i, j] = k.split(',').map(Number); ch = grassChunk(masks, hf, i, j, GCH, kit.hd ? { density: 3.1 } : undefined); chunks.set(k, ch); }
        ch.used = performance.now();
        ng += ch.grass.length / 6; nf += ch.flowers.length / 5;
        return ch;
      });
      // forget far chunks past a cap (they rebuild in well under a millisecond when the hero comes back)
      if (chunks.size > 160) [...chunks.entries()].sort((a, b) => a[1].used - b[1].used).slice(0, chunks.size - 120).forEach(([k]) => chunks.delete(k));
      const grow = (mesh, n) => {
        if (n <= mesh.instanceMatrix.count) return mesh;
        const cap = Math.ceil(n * 1.25);
        const nm = new THREE.InstancedMesh(mesh.geometry, mesh.material, cap);
        nm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
        nm.frustumCulled = false; nm.castShadow = false; nm.receiveShadow = true; nm.name = mesh.name;
        mesh.parent.add(nm); mesh.parent.remove(mesh); mesh.dispose();
        return nm;
      };
      grassMesh = grow(grassMesh, ng); flowerMesh = grow(flowerMesh, nf);
      let a = 0, b = 0;
      for (const ch of got) {
        const G = ch.grass, F = ch.flowers;
        for (let k = 0; k < G.length; k += 6) {
          if (dens < 1 && thin(k / 6) >= dens) continue;
          q.setFromAxisAngle(up, G[k + 3]); const s = G[k + 4];
          grassMesh.setMatrixAt(a, m4.compose(pv.set(G[k], G[k + 1], G[k + 2]), q, sv.set(s, s * (0.8 + 0.3 * ((k / 6) % 3) / 2), s)));
          grassMesh.setColorAt(a, c.setRGB(G[k + 5], G[k + 5], G[k + 5] * 0.96)); a++;
        }
        for (let k = 0; k < F.length; k += 5) {
          if (dens < 1 && thin(k / 5 + 0.5) >= dens) continue;
          q.setFromAxisAngle(up, k * 0.7); const s = F[k + 4];
          flowerMesh.setMatrixAt(b, m4.compose(pv.set(F[k], F[k + 1], F[k + 2]), q, sv.set(s, s, s)));
          flowerMesh.setColorAt(b, FLOWER_COLS[F[k + 3] | 0]); b++;
        }
      }
      grassMesh.count = a; flowerMesh.count = b;
      for (const m of [grassMesh, flowerMesh]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
      kit.stats = { chunks: keys.length, grass: a, flowers: b };
    },
    dispose() {
      if (mask) mask.dispose();
      if (kit.hd) { kit.hd.aux.dispose(); if (kit.hd.clutter) kit.hd.clutter.dispose(); if (kit.hd.dense) kit.hd.dense.dispose(); }
      for (const m of [grassMesh, flowerMesh]) if (m) { m.geometry.dispose(); m.material.dispose(); m.dispose(); }
      chunks.clear();
    },
  };
  return kit;
}
