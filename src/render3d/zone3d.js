// Zone builder: turns a zone's tile and map data (docs/CONTRACTS.md section 6) into a 3D scene. A rough first pass at
// the zone shape: the ground is painted per tile, water and cobbles are meshes, fences follow the fence tiles, cliffs
// become rock walls, buildings are assembled from Medieval Village MegaKit wall and roof pieces sized to their map
// footprint, and trees, bushes, rocks and props come from the Stylized Nature and Fantasy Props kits.
//
//   const z = await buildZone(L, zone, { tilesDb, quality, yieldFn })   tilesDb: assets/tiles/tiles.json
//   z.group (add to the scene), z.lamps ([{ pos: Vector3, color, k }] light spots), z.halo (lamp halos: .opacity), z.dispose()
//   z.buildings ([{ id, x0, z0, w, d, top }]: footprint in m and roof top, id = its fade slot for setBuildingFade), z.town
//
// One world unit is one metre and one tile (16 px). Repeated models are instanced per 48 m chunk and one-off groups
// are merged per material per chunk, so the town is a few dozen draw calls and off-screen chunks are culled.
// The one world (zone.regions, 2026-11-21): area looks go by tile (underAt, regionInfo), deep forest is a cheap canopy,
// instanced models use 16 m chunks and every mesh sits in a 48 m cell group the renderer switches off by distance (cull).
// The ground is one plane with a splat shader: per-tile colour and class weights (grass, dirt, stone, sand) from the
// tile data, tileable detail textures per class, noise-broken edges and large-scale colour patches. The build yields
// to the frame loop every few milliseconds (yieldFn) so a zone can be built while the player walks.
import * as THREE from '../vendor/three/three.module.min.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { WINDOW_LIT } from './loader.js';
import { dyeMaterial } from './hero.js';
import { canvasTex, groundDetail, radial, waterNormal, woodTex } from './textures.js';
import { treeDims, edgeCell } from './flora.js';
import { r2CanopyProto, r2DomeHouse } from './realms2_3d.js';   // wave 3 realms2: dunes, roofs, saffron domes
import { regionInfo, underAt } from '../data/maps/compose.js';
// dungeons and caves (zone kind 'dungeon' | 'cave'): walls, cut, props; the world's doors into them
import { buildPlaceWalls, buildDoorMouths, cutMat, doorAt, dressPlace } from './dungeon3d.js';
import { dungeonPlan, isPlaceZone } from '../render/dungeon_plan.js';
import { deckGround } from './ground_plan.js';   // propfix: bodies stand on a pier's planks
import { buildRealm3d } from './realm3d.js';   // wave 3: the start realms' props, lava crossings and tide water
// cap 35 mill3d.js (the Millrace's code-built wheel, board, ledgers, chain, undercroft door) and cap 40 terrace3d.js
// (Keepers' Terrace and the Sealed Stacks' code-built props, the root knots) load only when a zone that needs them is
// built: see loadZoneDress below (lazy3d lane, 2026-11-29)
import { poolCells, waterPlan, surfaceUniforms, patchSurface, buildFalls, tickWaterKit } from './water_kit.js';   // wave 7 water kit
import { createGroundKit, dressSquareLite } from './ground_kit.js';   // wave 5 ground kit: hills, cobbles, grass, square dressing (desktop; with no kit, dressSquareLite)
import { plazaTilesWithoutKit } from './low_ground.js';   // look3: which plazas the Low tier still draws as tiles (planks only)
import { barkPart, lodCell, unLodCell, trunkFirst, trimOn, trimOff } from './lod_kit.js';   // wave 8: the horizon camera's level of detail (off for today's camera)
import { LOW_BLD, LOW_GLSL, disposeLowCopy, isLow, lowCopy } from './cutaway.js';   // look1: low props stay solid round the hero
import { GHOST_END, softUniform } from './cutaway.js';   // look4: the soft cutaway (see_ghost.js)
import { HD } from './gfx_hd.js';
import { PHYS_GATE } from './phys_flag.js';   // phys lane (?phys=1): loose props stay instances so src/render3d/phys/ can move them
import { DN } from './density/index.js';   // density lane: denser HD worlds (?gfx=hd, desktop high tier); null with the flag off
const { HDW, hdPatchSceneMaterial, hdProtoGeometry, hdSceneKind, hdWaterPatch, hdWaterSetup } = HD.world;   // gfxworld: the HD tier (?gfx=hd), off by default (world_hd.js fetched only with it)

// ---- the zone dressing modules, loaded on demand (lazy3d lane, 2026-11-29). Since cap 40 the title loaded mill3d.js and
// terrace3d.js up front for four zones: the Millrace, the Weir Works, Keepers' Terrace and the Sealed Stacks. Now
// buildZone asks for a module only when its zone needs it (a dynamic import, once; a failed load is dropped so the next
// build tries again). The neighbour prebuild (renderer3d.js: a zone next door is built in the background once the hero
// nears its edge) starts that build, so the module is in before the step across. tickMill3d and tickTerrace3d do
// nothing until their module is in: no zone group carries their handles before then.
let millP = null, terraceP = null, millM = null, terraceM = null;
let lampP = null, lampM = null;   // cap 45: lampfall3d.js (Lampfall and the Lampblack Mine), the same lazy way
let scrP = null, scrM = null;     // s4dun: scriptorium3d.js (the List-Writer's Scriptorium), the same lazy way
let marginP = null, marginM = null;   // cap 50: margin3d.js (the Far Margin), the same lazy way
let uwP = null, uwM = null;           // Under the Water (?underwater=1): underwater3d.js, loaded when an underwater zone is first built
/** Which dressing modules a zone needs: { mill, terrace, lampfall, scriptorium, margin } (booleans). */
export function zoneDressNeeds(zone) {
  const decor = (zone && zone.decor) || [];
  const mill = !!(zone && ((Array.isArray(zone.millProps) && zone.millProps.length) || (zone.style === 'mill' && decor.some((d) => d.t === 'x1_trough'))));
  const terrace = !!(zone && (zone.wet3d || (Array.isArray(zone.rootGates) && zone.rootGates.length) || decor.some((d) => /^(kt|ss)_/.test(d.t))));
  const lampfall = !!(zone && ((Array.isArray(zone.lamps) && zone.lamps.length) || decor.some((d) => /^lf_/.test(d.t))));
  const scriptorium = decor.some((d) => /^sc_/.test(d.t));   // s4dun
  const margin = !!(zone && ((Array.isArray(zone.marks) && zone.marks.length) || decor.some((d) => /^fm_/.test(d.t))));
  const underwater = !!(zone && zone.underwater);   // Under the Water: only the underwater zones (?underwater=1)
  return { mill, terrace, lampfall, scriptorium, margin, underwater };
}
/** Loads the dressing modules a zone needs; resolves { mill, terrace, lampfall, margin } (each a module or null). */
export function loadZoneDress(zone) {
  const n = zoneDressNeeds(zone), jobs = [];
  if (n.mill) jobs.push(millP || (millP = import('./mill3d.js').then((m) => (millM = m), (e) => { millP = null; throw e; })));
  if (n.terrace) jobs.push(terraceP || (terraceP = import('./terrace3d.js').then((m) => (terraceM = m), (e) => { terraceP = null; throw e; })));
  if (n.lampfall) jobs.push(lampP || (lampP = import('./lampfall3d.js').then((m) => (lampM = m), (e) => { lampP = null; throw e; })));
  if (n.scriptorium) jobs.push(scrP || (scrP = import('./scriptorium3d.js').then((m) => (scrM = m), (e) => { scrP = null; throw e; })));   // s4dun
  if (n.margin) jobs.push(marginP || (marginP = import('./margin3d.js').then((m) => (marginM = m), (e) => { marginP = null; throw e; })));
  if (n.underwater) jobs.push(uwP || (uwP = import('./underwater3d.js').then((m) => (uwM = m), (e) => { uwP = null; throw e; })));
  return Promise.all(jobs).then(() => ({ mill: n.mill ? millM : null, terrace: n.terrace ? terraceM : null, lampfall: n.lampfall ? lampM : null, scriptorium: n.scriptorium ? scrM : null, margin: n.margin ? marginM : null,
    underwater: n.underwater ? uwM : null }));
}
/** Which dressing modules are in so far (tests, dev). */
export function zoneDressLoaded() { return { mill: !!millM, terrace: !!terraceM, lampfall: !!lampM, margin: !!marginM }; }
/** Every frame for the shown zone (renderer3d.js): the Millrace's wheels turn (mill3d.js). */
export function tickMill3d(group, now, fast = false) { if (millM) millM.tickMill3d(group, now, fast); }
/** Every frame for the shown zone (renderer3d.js): Keepers' Terrace's root knots, the Stacks' drip rings (terrace3d.js). */
export function tickTerrace3d(group, tick, now = 0) { if (terraceM) terraceM.tickTerrace3d(group, tick, now); }
/** Every frame for the shown zone (renderer3d.js): Lampfall's lamps and rings, the mine's cages and snuff rings (lampfall3d.js). */
export function tickLampfall3d(group, snap, now = 0, zoneId = null, followId = null) { if (lampM) lampM.tickLampfall3d(group, snap, now, zoneId, followId); }
/** Every frame for the shown zone (renderer3d.js): the Far Margin's inked and drafted ground for the followed hero (margin3d.js). */
export function tickMargin3d(group, snap, now = 0, zoneId = null, followId = null) { if (marginM) marginM.tickMargin3d(group, snap, now, zoneId, followId); }
/** Every frame for the shown zone (renderer3d.js): Under the Water's bubbles, kelp and floor light (underwater3d.js). */
export function tickUnderwater3d(group, now = 0) { if (uwM) uwM.tickUnderwater3d(group, now); }

const STILL = () => {};   // a built cell's updateMatrixWorld: nothing in it moves
const CH = 48;   // chunk size (m): the town is one chunk, the big fields a few
// Instanced models (trees, rocks, grass and the like) in a big zone (the one world, 296 x 196 m) go in 16 m chunks
// instead: a chunk is drawn whole once any of it is in view (or in the sun's shadow box), and at 48 m the grass and the
// pines of chunks barely on screen were most of the triangles. More, smaller chunks cost a few more draw calls.
const CH_INST_BIG = 16;
const BIG_ZONE = 150 * 150;   // tiles: the old zones (at most 160 x 100) keep their 48 m chunks
const FLOOR_H = 3.12;

// ground colours per terrain id (linear-ish sRGB hex); unknown ids fall back to the zone's `under`
const GROUND = {
  grass: '#4d6a33', tallgrass: '#44602c', dirt: '#7a603f', plaza: '#6e675d', sand: '#b19c70', water: '#1d3242', shallow: '#3a5a62',
  ink: '#241a3a', moss: '#3d5a2a', x1_moor_turf: '#59603a', x1_heath: '#5e4a52', x1_bracken: '#76592c', x1_peat: '#3b2b1f',
  x1_tarn: '#1f2f3a', x1_drystone: '#6a6660', cliff_top: '#4d6a33', cliff_face: '#5a5048', x1_crag_top: '#66604f', x1_crag_face: '#4a4440',
  cliff_stairs_top: '#7a603f', cliff_stairs_mid: '#7a603f', cliff_stairs_bot: '#7a603f', ledge_s_a: '#4d6a33', ledge_s_m: '#4d6a33', ledge_s_b: '#4d6a33',
  // dungeons and caves: rock under the walls (near black), a dungeon's dressed floor (cobbles cover it), a cave's earth
  lr_rock: '#0a0908', lr_dfloor: '#4e463e', lr_cave: '#6e5a46',
};
const WATER = new Set(['water', 'shallow', 'x1_tarn']);

// shared materials for code-built props (shared so the merger can batch them)
const MAT = {
  iron: new THREE.MeshStandardMaterial({ color: '#25211f', roughness: 0.55, metalness: 0.6 }),
  glass: new THREE.MeshStandardMaterial({ color: '#ffd9a0', emissive: '#ffae4a', emissiveIntensity: 1.0, roughness: 0.3, name: 'lr_lampglass' }),
  wood: new THREE.MeshStandardMaterial({ color: '#ffffff', map: woodTex('#6a4a2c'), roughness: 0.85 }),
  darkWood: new THREE.MeshStandardMaterial({ color: '#ffffff', map: woodTex('#3e2a1a'), roughness: 0.85 }),
  stone: new THREE.MeshStandardMaterial({ color: '#6a655e', roughness: 0.95, flatShading: true }),
  darkStone: new THREE.MeshStandardMaterial({ color: '#46423e', roughness: 0.95, flatShading: true }),
  hay: new THREE.MeshStandardMaterial({ color: '#c8a050', roughness: 1 }),
  water: new THREE.MeshStandardMaterial({ color: '#3d6f8c', roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.8, normalMap: waterNormal(), normalScale: new THREE.Vector2(0.55, 0.55) }),
  shallow: new THREE.MeshStandardMaterial({ color: '#6aa0b0', roughness: 0.14, metalness: 0.05, transparent: true, opacity: 0.55, normalMap: waterNormal(), normalScale: new THREE.Vector2(0.35, 0.35) }),
  ink: new THREE.MeshStandardMaterial({ color: '#2a1a50', roughness: 0.08, metalness: 0.2, emissive: '#3a1a7a', emissiveIntensity: 0.25, transparent: true, opacity: 0.88, normalMap: waterNormal(), normalScale: new THREE.Vector2(0.4, 0.4) }),
  cloth: new THREE.MeshStandardMaterial({ color: '#8a3a2a', roughness: 0.9 }),
  fire: new THREE.MeshBasicMaterial({ color: '#ffb050' }),
  // wellroof (backlog 45): the well's roof in fired clay tiles (canvas, no first-load asset); the dark wood cone read as
  // a near-black square on the hero from the top camera in the start plazas
  roofTile: new THREE.MeshStandardMaterial({ color: '#dcd0c8', map: roofTileTex(), roughness: 0.8, name: 'lr_wellroof' }),
};
export const LAMP_GLASS = MAT.glass;
// water ripples: one shared normal map scrolled every frame (the renderer calls tickWater with the fx clock)
const RIPPLE = waterNormal();
RIPPLE.repeat.set(0.25, 0.25);
/** Scroll the water ripples (t: seconds). */
export function tickWater(t) {
  RIPPLE.offset.set(t * 0.011, t * 0.017);
  FALL.offset.y = (t * 0.9) % 1;
  tickWaterKit(t);
  SPARK.opacity = 0.25 + 0.65 * Math.max(0, Math.sin(t * 2.3)) * Math.max(0, Math.sin(t * 0.7 + 1));
}
// Secrets (landscape pass, zone `secrets`): a waterfall curtain (streaks scrolling down, see-through, drawn both sides)
// over a passage the sim walks through, and a small twinkle at each secret's hint spot (tickWater animates both)
const FALL = (() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(120,170,200,0.7)'; g.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 46; i++) {
    const x = Math.floor(hashXY(i, 1, 71) * 64), y = Math.floor(hashXY(i, 2, 71) * 128), h = 16 + Math.floor(hashXY(i, 3, 71) * 48);
    g.fillStyle = `rgba(255,255,255,${(0.35 + hashXY(i, 4, 71) * 0.5).toFixed(2)})`; g.fillRect(x, y, 1 + (i % 2), h); g.fillRect(x, y - 128, 1 + (i % 2), h);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();
const FALL_MAT = new THREE.MeshBasicMaterial({ map: FALL, color: '#d8ecf4', transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
const SPARK = new THREE.PointsMaterial({ map: radial('rgba(255,255,240,1)', 'rgba(255,240,190,0.2)'), color: '#fff4c8', size: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.5 });


// See-through, the action-RPG cutaway: static scenery between the camera and the hero (and the hero's target) is
// faded to about 25% coverage inside a soft cone that widens toward them, so canopies, roofs and walls never hide the
// fight. Ordered (Bayer 4x4) dithering stood in for alpha so merged and instanced meshes need no sorting; since look4
// (2026-12-02) a material whose ghost is ready drops those fragments here and see_ghost.js draws them as real alpha
// (cutaway.js "soft cutaway"), so the dither is only the fallback for the first frames of a new material. The ground
// layer (below 0.3 m) never fades. Shadows are untouched (the depth pass is not patched).
//
// Building cutaway (every zone with houses): each merged building piece carries its building's slot (vertex
// attribute lrBld, 0 for everything else). The renderer sets a fade per building (setBuildingFade, 0..1) when the
// hero, the target or a quest NPC stands behind or beside it; the same dither then thins that building's roof and upper walls (above about 1.3 m)
// as a whole, so its lower walls still show what blocks the way.
const BLD_N = 32;                       // fade slots: a 32x32 texture, slot 0 unused (ids cycle 1..1023 across zones)
const bldData = new Uint8Array(BLD_N * BLD_N * 4);
const BLD_TEX = new THREE.DataTexture(bldData, BLD_N, BLD_N, THREE.RGBAFormat, THREE.UnsignedByteType);
BLD_TEX.magFilter = BLD_TEX.minFilter = THREE.NearestFilter; BLD_TEX.generateMipmaps = false; BLD_TEX.needsUpdate = true;
let bldNext = 1, bldDirty = false;
const bldSlot = () => { const id = bldNext; bldNext = bldNext >= BLD_N * BLD_N - 1 ? 1 : bldNext + 1; bldData[id * 4] = 0; bldDirty = true; return id; };
/** Fade one building's roof and upper walls: k 0 (solid) .. 1 (cut away). */
export function setBuildingFade(id, k) {
  const v = Math.max(0, Math.min(255, Math.round(k * 255)));
  if (id > 0 && bldData[id * 4] !== v) { bldData[id * 4] = v; bldDirty = true; }
}
/** Upload the building fades changed this frame (once per frame, before rendering). */
export function flushBuildingFade() { if (bldDirty) { BLD_TEX.needsUpdate = true; bldDirty = false; } }
export const BLD_CUT = { lo: 1.3, hi: 1.8, floor: 0.12 };   // the cut starts at lo..hi m; a fully faded roof keeps 12% coverage
const lowBox = new THREE.Box3();   // look1: low props (cutaway.js)
// look4 (the critic's "ring of identical black rock slabs", rescore rows 21 and 22): the cliff and crag rocks were tinted
// #9a9286 over a texture that is already mid grey and moss green, about a third of its brightness in linear light, so a
// cliff line read as a black fence. A paler tint, and per rock (instance colour, no extra draw calls) a brightness and a
// warm, cool or mossy cast, and a little width: neighbours no longer read as one repeated slab.
const ROCK_TINT = '#f2ece2';
const ROCK_CASTS = ['#ffffff', '#f4ead8', '#e2e6ea', '#dde6cc'].map((c) => new THREE.Color(c));
export function rockJit(x, y) {
  const k = 0.92 + hashXY(x, y, 11) * 0.34;
  return { c: ROCK_CASTS[Math.floor(hashXY(x, y, 13) * ROCK_CASTS.length)].clone().multiplyScalar(k), s: 0.86 + hashXY(x, y, 17) * 0.2 };
}
export const SEE = {
  uCam: { value: new THREE.Vector3() }, uFocus: { value: new THREE.Vector3() }, uSeeR: { value: 2.8 },
  uFocus2: { value: new THREE.Vector3() }, uSeeR2: { value: 0 }, uBld: { value: BLD_TEX },
  uNearR: { value: 0 },   // wave 5b horizon camera: scenery within this many m of the camera fades out (0: off, today)
};
const patched = new WeakSet();
function seeThrough(mat) {
  if (patched.has(mat)) return;
  patched.add(mat);
  mat.userData.lrSee = true;   // wave 8: the horizon camera's depth prepass may draw it (lod_kit.js preEligible)
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : null;
  const soft = softUniform(mat);   // look4: 1 = this material's thinned fragments are drawn by its ghost (see_ghost.js)
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, SEE);
    sh.uniforms.uSeeSoft = soft;
    if (sh.vertexShader.includes('vLrW')) return;   // a clone that copied an already patched hook (tinted kit pieces)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
varying vec3 vLrW; varying float vLrBld;
attribute float lrBld;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 lrW = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        lrW = instanceMatrix * lrW; vLrBld = min(lrBld, 0.0);   // per instance: ${LOW_BLD} a low prop (a chunk without the attribute reads 0 or more)
      #else
        vLrBld = lrBld;
      #endif
        vLrW = (modelMatrix * lrW).xyz; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vLrW; varying float vLrBld; uniform sampler2D uBld;
uniform vec3 uCam; uniform vec3 uFocus; uniform float uSeeR; uniform vec3 uFocus2; uniform float uSeeR2; uniform float uNearR; uniform float uSeeSoft;
float lrB2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
float lrBayer(vec2 a) { return lrB2(0.5 * a) * 0.25 + lrB2(a); }
float lrCover(vec3 P, vec3 F, float R) {
  if (R <= 0.0) return 1.0;
  vec3 d = F - uCam; float L = length(d); vec3 n = d / L; float t = dot(P - uCam, n);
  if (t <= 0.0 || t > L - 0.45) return 1.0;
  float Rt = R * smoothstep(0.2, 0.75, t / L);
  return mix(0.25, 1.0, smoothstep(Rt * 0.55, Rt, length(P - (uCam + n * t))));
}
${LOW_GLSL}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      float lrGA = 1.0;
      if (vLrW.y > 0.3) {
        float lrC = vLrBld < -0.5 ? lrLow(vLrW) : min(lrCover(vLrW, uFocus, uSeeR), lrCover(vLrW, uFocus2, uSeeR2));
        if (uNearR > 0.0) lrC = min(lrC, smoothstep(uNearR * 0.45, uNearR, length(vLrW - uCam)));
        if (vLrBld > 0.5) {
          float lrI = floor(vLrBld + 0.5);
          float lrF = texture2D(uBld, (vec2(mod(lrI, ${BLD_N}.0), floor(lrI / ${BLD_N}.0)) + 0.5) / ${BLD_N}.0).r;
          lrC = min(lrC, 1.0 - lrF * (1.0 - ${BLD_CUT.floor.toFixed(3)}) * smoothstep(${BLD_CUT.lo.toFixed(2)}, ${BLD_CUT.hi.toFixed(2)}, vLrW.y));
        }
        lrGA = lrC;
        if (uSeeSoft > 0.5 && lrC < 0.999) discard;
        if (lrC < 0.999 && lrC <= lrBayer(gl_FragCoord.xy) + 0.001) discard;
      }
      ${GHOST_END}`);
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|lr_see5';
  mat.needsUpdate = true;
}

function hashXY(x, y, s = 0) { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1103515245)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

/** Geometry + material pieces of a loaded model (cached), with its bounding box. */
function makeProtoCache(L) {
  const protos = new Map();
  return async (url) => {
    if (!protos.has(url)) {
      protos.set(url, L.gltf(url).then((g) => {
        const root = g.scene; root.updateMatrixWorld(true);
        const parts = [];
        // the nature kit keeps wind data in its vertex colours: never draw them as colour
        const wind = /^(nature|cave)\//.test(url);
        root.traverse((m) => {
          if (!m.isMesh || m.isSkinnedMesh) return;
          let geometry = m.geometry;
          if (wind && geometry.attributes.color) { geometry = geometry.clone(); geometry.deleteAttribute('color'); m.material.vertexColors = false; }
          // the twisted tree's leaves are autumn red: one hue turn makes them the willow and hedge green of the valley
          if (m.material.name === 'Leaves_TwistedTree' && !m.material.userData.dye) dyeMaterial(m.material, { hue: 0.26, sat: 0.75, val: 0.8 });
          parts.push({ geometry: HDW.on ? hdProtoGeometry(url, m.material, geometry) : geometry, material: m.material, matrix: m.matrixWorld.clone() });   // gfxworld HD: fuller kit crowns
        });
        const box = new THREE.Box3().setFromObject(root);
        return { parts, box, url };
      }));
    }
    return protos.get(url);
  };
}

/** look4: the ground round the map (world metres, y up): flat just under the map's own ground inside it, and outside
 *  (hills) rising from about 8 m past the edge into low rolling hills (3 to 19 m by 140 m out, up to about 40 m at APRON_E m),
 *  past the far fog of the horizon camera (220 m), so the map's edge meets ground that climbs away into haze instead of
 *  a flat sheet's rim against the sky. wetAt(x, z) 0..1: how much water lies at the nearest edge (none there: no hill).
 *  A vertex colour darkens the slopes a little with height. Without hills: today's flat sheet, 80 m round the map. */
export const APRON_E = 400;
const APRON_OUT = [0, 3, 6, 10, 15, 21, 28, 37, 48, 61, 77, 96, 120, 150, 190, 240, 310, APRON_E];
export function apronGeometry(W, H, { hills = true, wetAt = null, seed = 0 } = {}) {
  const E = hills ? APRON_E : 80;
  const outs = hills ? APRON_OUT : [0, 80];
  const axis = (L) => {
    const a = outs.slice(1).reverse().map((d) => -d);
    const n = Math.max(1, Math.round(L / 16));
    for (let i = 0; i <= n; i++) a.push((L * i) / n);
    for (const d of outs.slice(1)) a.push(L + d);
    return a;
  };
  const xs = axis(W), zs = axis(H);
  const nx = xs.length, nz = zs.length;
  const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), col = new Float32Array(nx * nz * 3);
  const vn = (x, z, p) => {        // smooth value noise, period p m, 0..1
    const fx = x / p, fz = z / p, ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz);
    const h = (a, b) => hashXY(a, b, 41 + seed);
    return (h(ix, iz) * (1 - sx) + h(ix + 1, iz) * sx) * (1 - sz) + (h(ix, iz + 1) * (1 - sx) + h(ix + 1, iz + 1) * sx) * sz;
  };
  const sst = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = xs[i], z = zs[j], k = j * nx + i;
      const dx = Math.max(0 - x, 0, x - W), dz = Math.max(0 - z, 0, z - H), d = Math.hypot(dx, dz);
      let y = -0.03, r = 0;
      if (hills && d > 0) {
        r = sst(8, 140, d) * (1 - (wetAt ? wetAt(x, z) : 0));
        y += r * (3 + 11 * vn(x, z, 90) + 5 * vn(x + 500, z + 500, 37)) + sst(140, E, d) * 22 * r;
      }
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      uv[k * 2] = (x + E) / 2; uv[k * 2 + 1] = (z + E) / 2;
      const c = (1 - 0.22 * r) * (1 - 0.16 * r * vn(x + 900, z, 23));   // patchy, a little darker up the slopes
      col[k * 3] = c; col[k * 3 + 1] = c; col[k * 3 + 2] = c * 1.02;
    }
  }
  const idx = [];
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** look4: consecutive merged pieces as runs no wider than RUN_W m: Float32Array of [first vertex, vertices, the run's
 *  bounding sphere x, y, z, r] per run (pieces already world placed, each with its boundingBox computed). */
const RUN_W = 8;
export function pieceRuns(geos) {
  const out = [];
  let s = 0, run = null;
  const box = new THREE.Box3(), sph = new THREE.Sphere();
  const flush = () => { if (!run) return; run.box.getBoundingSphere(sph); out.push(run.s, run.n, sph.center.x, sph.center.y, sph.center.z, sph.radius); };
  for (const g of geos) {
    const n = g.attributes.position.count;
    if (!g.boundingBox) g.computeBoundingBox();
    if (run) {
      box.copy(run.box).union(g.boundingBox);
      if (box.max.x - box.min.x <= RUN_W && box.max.z - box.min.z <= RUN_W) { run.box.copy(box); run.n += n; s += n; continue; }
    }
    flush();
    run = { s, n, box: g.boundingBox.clone() };
    s += n;
  }
  flush();
  return new Float32Array(out);
}

/** Collects instances per (model part, tint, chunk) and one-off meshes per (material, chunk); builds them at the end. */
function makeBatcher(group, { shadows, chInst = CH }) {
  const inst = new Map(), merge = new Map(), tinted = new Map();
  const chunk = (x, z) => `${Math.floor(x / CH)},${Math.floor(z / CH)}`;
  const tintMat = (mat, tint) => {
    if (!tint) return mat;
    const k = mat.uuid + tint;
    if (!tinted.has(k)) { const m = mat.clone(); m.color.multiply(new THREE.Color(tint)); if (mat.userData.dye) { m.onBeforeCompile = mat.onBeforeCompile; m.customProgramCacheKey = mat.customProgramCacheKey; m.userData.dye = mat.userData.dye; } tinted.set(k, m); }
    return tinted.get(k);
  };
  const tmp = new THREE.Matrix4(), pos = new THREE.Vector3();
  return {
    /** an instance of a model: world matrix of its root */
    instance(proto, m4, { tint = null, cast = true, tintMatch = null, small = false, col = null } = {}) {   // col: a per-instance colour (look4 rock jitter)
      pos.setFromMatrixPosition(m4);
      const c = `${Math.floor(pos.x / chInst)},${Math.floor(pos.z / chInst)}`;
      const low = isLow(proto.box ? lowBox.copy(proto.box).applyMatrix4(m4) : null);   // look1: a low prop (fence, bush, rock) is not cut round the hero
      proto.parts.forEach((p, i) => {
        const tm = !tint || !tintMatch || tintMatch.test(p.material.name) ? tint : null;
        const k = `${proto.url}#${i}|${tm}|${c}|${cast}|${small}`;
        if (!inst.has(k)) {
          const tree = !small && barkPart(proto) >= 0;
          inst.set(k, { geometry: p.geometry, material: tintMat(p.material, tm), list: [], cast, small, lo: tree && i === barkPart(proto) ? { proto, part: i } : null,
            leaf: tree && /^Leaves/i.test(p.material.name) ? { proto, part: i } : null });   // speed2: far crowns thinned (lod_kit.js leafLo)
        }
        const e = inst.get(k);
        e.list.push(tmp.multiplyMatrices(m4, p.matrix).clone());
        (e.low || (e.low = [])).push(low ? LOW_BLD : 0);
        if (col || e.cols) { if (!e.cols) e.cols = new Array(e.list.length - 1).fill(null); e.cols.push(col); }
      });
    },
    /** merge a one-off model or a code-built group (world matrix applied). remap(material) may hand back a stand-in
     *  material for a part (rooftex: re-coloured roof tiles), which then skips the tint. */
    mergeModel(proto, m4, { tint = null, bld = 0, remap = null } = {}) {
      if (!bld && proto.box && isLow(lowBox.copy(proto.box).applyMatrix4(m4))) bld = LOW_BLD;   // look1: a low prop (cart, stall, barrel)
      for (const p of proto.parts) this.mergeGeo(p.geometry, (remap && remap(p.material)) || tintMat(p.material, tint), tmp.multiplyMatrices(m4, p.matrix), true, bld);
    },
    mergeGroup(g) {
      g.updateMatrixWorld(true);
      const bld = isLow(lowBox.setFromObject(g)) ? LOW_BLD : 0;   // look1: a low prop (well and its roof, sign, trough)
      g.traverse((m) => { if (m.isMesh) this.mergeGeo(m.geometry, m.material, m.matrixWorld, true, bld); });
    },
    mergeGeo(geo, mat, m4, cast = true, bld = 0) {
      pos.setFromMatrixPosition(m4);
      const k = `${mat.uuid}|${chunk(pos.x, pos.z)}|${cast}`;
      if (!merge.has(k)) merge.set(k, { material: mat, geos: [], cast });
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(n)) g.deleteAttribute(n);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      g.setAttribute('lrBld', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(bld), 1));   // building slot (cutaway)
      g.applyMatrix4(m4);
      merge.get(k).geos.push(g);
    },
    /** Build the meshes. Each goes into a 48 m cell group by where its bounds sit, so the renderer can switch whole cells
     *  off by distance (cull): an invisible group is skipped with all its children, which keeps the per-frame scene walk
     *  (view and shadow passes) to the cells near the hero in the one world. Returns { calls, cells }. */
    async finish(step = null) {
      let calls = 0;
      const cells = new Map(), sp = new THREE.Sphere();
      const add = (m) => {
        if (m.isInstancedMesh) sp.copy(m.boundingSphere); else { if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); sp.copy(m.geometry.boundingSphere); }
        const k = chunk(sp.center.x, sp.center.z);
        if (!cells.has(k)) { const [i, j] = k.split(',').map(Number); const g = new THREE.Group(); g.name = `cell:${k}`; group.add(g); cells.set(k, { g, key: k, x: (i + 0.5) * CH, z: (j + 0.5) * CH, r: 0, small: [], smallOn: true }); }
        const c = cells.get(k);
        c.r = Math.max(c.r, Math.hypot(sp.center.x - c.x, sp.center.z - c.z) + sp.radius);
        c.g.add(m);
        if (m.userData.small) c.small.push(m);
        if (m.userData.loSrc || m.userData.leafSrc) (c.lo || (c.lo = [])).push(m);   // a kit tree's bark and leaves: lighter far off (horizon camera only, lod_kit.js)
      };
      if (HDW.on) for (const v of inst.values()) hdPatchSceneMaterial(v.material, hdSceneKind(v.material, { tree: !!v.leaf, bark: !!v.lo }), v.geometry);   // gfxworld HD: wind, leaves, rocks
      for (const v of inst.values()) seeThrough(v.material);
      for (const v of merge.values()) seeThrough(v.material);
      for (const v of inst.values()) {
        // look1: a chunk with low props carries a per-instance lrBld (-1 low, 0 not) on its own light copy of the
        // geometry (the model's buffers shared, never disposed with the zone). Trees (lod swaps) are never low.
        const lowGeo = !v.lo && !v.leaf && v.low && v.low.some((x) => x) ? lowCopy(v.geometry, v.low) : null;
        const im = new THREE.InstancedMesh(lowGeo || v.geometry, v.material, v.list.length);
        if (lowGeo) im.userData.lowGeo = true;
        v.list.forEach((m, i) => im.setMatrixAt(i, m));
        im.instanceMatrix.needsUpdate = true;
        if (v.cols) { const w = new THREE.Color(1, 1, 1); v.cols.forEach((c, i) => im.setColorAt(i, c || w)); im.instanceColor.needsUpdate = true; }
        im.computeBoundingSphere(); im.computeBoundingBox();
        im.castShadow = shadows && v.cast; im.receiveShadow = true;
        if (v.small) im.userData.small = true;          // grass, pebbles, ferns, flowers: off past SMALL_R (far detail)
        if (v.lo) { im.userData.loSrc = v.lo; im.userData.hiGeo = v.geometry; }
        if (v.leaf) { im.userData.leafSrc = v.leaf; im.userData.hiGeo = v.geometry; }
        // speed lane: a tree's bark casts only its trunk below the top Quality step (lod_kit.js SHADOW_TRIM)
        if (v.lo && im.castShadow) { const n = trunkFirst(v.lo.proto, v.lo.part); if (n) { im.userData.trunkN = n; im.onBeforeShadow = trimOn; im.onAfterShadow = trimOff; } }
        add(im); calls++;
        if (step) await step();
      }
      for (const v of merge.values()) {
        // geometries must share attribute sets: add a white colour to those without one when any has it
        const hasColor = v.geos.some((g) => g.attributes.color);
        for (const g of v.geos) {
          if (hasColor && !g.attributes.color) { const c = new Float32Array(g.attributes.position.count * 3).fill(1); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
          if (!hasColor && g.attributes.color) g.deleteAttribute('color');
          if (g.attributes.color && g.attributes.color.itemSize !== 3) {
            const a = g.attributes.color, c = new Float32Array(a.count * 3);
            for (let i = 0; i < a.count; i++) { c[i * 3] = a.getX(i); c[i * 3 + 1] = a.getY(i); c[i * 3 + 2] = a.getZ(i); }
            g.setAttribute('color', new THREE.BufferAttribute(c, 3));
          }
        }
        // look4: the pieces in a street order (8 m rows), and their runs kept on the merged geometry (see_ghost.js draws
        // only the runs near the cutaway again as smooth alpha, not the whole merged town)
        const pk = (g) => { g.computeBoundingBox(); const b = g.boundingBox; return Math.floor((b.min.z + b.max.z) / 16) * 4096 + Math.floor((b.min.x + b.max.x) / 16); };
        const keyed = v.geos.map((g) => [pk(g), g]).sort((p, q) => p[0] - q[0]);
        v.geos = keyed.map((p) => p[1]);
        let geo = null;
        try { geo = mergeGeometries(v.geos, false); } catch { geo = null; }
        if (!geo) { for (const g of v.geos) { const m = new THREE.Mesh(g, v.material); m.castShadow = shadows && v.cast; m.receiveShadow = true; add(m); calls++; } continue; }
        geo.userData.lrRuns = pieceRuns(v.geos);
        const m = new THREE.Mesh(geo, v.material);
        m.castShadow = shadows && v.cast; m.receiveShadow = true;
        add(m); calls++;
        if (step) await step();
      }
      // speed lane: the batched scenery never moves, so its world matrices are worked out once here and the per-frame
      // scene walk skips every cell (about 1,900 objects at Lantern Square) instead of recomposing each matrix each frame
      for (const c of cells.values()) {
        c.g.updateMatrixWorld(true);
        c.g.traverse((o) => { o.matrixAutoUpdate = false; });
        c.g.matrixWorldAutoUpdate = false;
        c.g.updateMatrixWorld = STILL;   // perf60: the flag alone does not stop three.js r170's walk going into the children
      }
      return { calls, cells: [...cells.values()] };
    },
  };
}

// ---------- deep forest ----------
// The wilds (one world, 2026-11-21) hold about 4000 pines behind the tree lines. As kit pines they were most of the
// world's triangles (12 million in view outside the town gate, each 48 m chunk drawn whole once any of it was on
// screen). Decor marked deep: 1 is never walked near, so it is drawn as a canopy instead: four stacked open cones
// (56 triangles), dark at the base and lighter at the tips, wide enough that neighbours overlap into one mass over a
// darkened forest floor (paintGround). Tree-line pines (line: 1) stay kit pines, so the edge the hero sees up close is
// the real thing. Three colour variants keep the mass from reading as one flat green.
const CANOPY_MAT = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.9, name: 'lr_canopy' });
const FOREST_FLOOR = new THREE.Color('#1f2a16');
let canopyProtos = null;
function canopyProtos3() {
  if (canopyProtos) return canopyProtos;
  const TIERS = [[0.14, 0.5, 0.42], [0.3, 0.68, 0.34], [0.48, 0.86, 0.25], [0.66, 1.0, 0.15]];   // [bottom, top, radius] at height 1, a pine's stepped outline
  const LOOK = [['#1d3a17', '#3c6a2a'], ['#21401a', '#46722e'], ['#1a3416', '#355f28']];   // [base, tip] per variant
  canopyProtos = LOOK.map(([lo, hi], v) => {
    const parts = TIERS.map(([y0, y1, r], i) => {
      const g = new THREE.ConeGeometry(r, y1 - y0, 7, 1, true, v * 0.35 + i * 0.5);
      g.translate(0, (y0 + y1) / 2, 0);
      const ps = g.attributes.position, col = new Float32Array(ps.count * 3), c = new THREE.Color();
      for (let k = 0; k < ps.count; k++) {
        const t = (ps.getY(k) - y0) / (y1 - y0);                     // 0 at the tier's rim, 1 at its tip
        c.set(lo).lerp(new THREE.Color(hi), 0.15 + 0.85 * t * (0.6 + 0.4 * i / 3));
        col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g;
    });
    const geometry = mergeGeometries(parts, false);
    return { parts: [{ geometry, material: CANOPY_MAT, matrix: new THREE.Matrix4() }], box: new THREE.Box3(new THREE.Vector3(-0.42, 0, -0.42), new THREE.Vector3(0.42, 1, 0.42)), url: `lr:canopy${v}` };
  });
  return canopyProtos;
}

const M4 = (x, y, z, ry = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(sx, sy, sz));

// ---------- the ground ----------
// ground class per terrain id: 0 grass (the default), 1 dirt, 2 stone, 3 sand
const CLASS = {
  dirt: 1, x1_peat: 1, x1_bracken: 1, cliff_stairs_top: 1, cliff_stairs_mid: 1, cliff_stairs_bot: 1,
  plaza: 2, x1_drystone: 2, cliff_face: 2, x1_crag_face: 2, x1_crag_top: 2, lr_rock: 2, lr_dfloor: 2, lr_cave: 1,
  sand: 3, water: 3, shallow: 3, x1_tarn: 3, ink: 3,
};
const WORN = new THREE.Color('#3e3426');
/** Per-tile colour and per-tile class weights, one pixel per tile (the shader smooths and breaks the edges). */
function paintGround(zone, terrainAt, wear = null, shade = null) {
  const W = zone.w, H = zone.h;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const col = mk(), wts = mk();
  const cg = col.getContext('2d'), wg = wts.getContext('2d');
  const ci = cg.createImageData(W, H), wi = wg.createImageData(W, H);
  const c = new THREE.Color(), srgb = { r: 0, g: 0, b: 0 };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const id = terrainAt(x, y), i = (y * W + x) * 4;
    c.set((zone.palette && zone.palette[id]) || GROUND[id] || GROUND[underAt(zone, x, y)] || GROUND.grass);   // zone.palette: a realm's own ground colours
    c.offsetHSL((hashXY(x, y, 3) - 0.5) * 0.02, (hashXY(x, y, 5) - 0.5) * 0.06, (hashXY(x, y, 7) - 0.5) * 0.07);
    if (wear && wear[y * W + x] > 0) c.lerp(WORN, wear[y * W + x] * 0.45);
    if (shade && shade[y * W + x] > 0) c.lerp(FOREST_FLOOR, shade[y * W + x]);   // under the deep-forest canopy
    c.getRGB(srgb, THREE.SRGBColorSpace);
    ci.data[i] = srgb.r * 255; ci.data[i + 1] = srgb.g * 255; ci.data[i + 2] = srgb.b * 255; ci.data[i + 3] = 255;
    const k = CLASS[id] || 0;
    wi.data[i] = k === 1 ? 255 : 0; wi.data[i + 1] = k === 2 ? 255 : 0; wi.data[i + 2] = k === 3 ? 255 : 0; wi.data[i + 3] = 255;
  }
  cg.putImageData(ci, 0, 0); wg.putImageData(wi, 0, 0);
  const tc = new THREE.CanvasTexture(col); tc.colorSpace = THREE.SRGBColorSpace;
  const tw = new THREE.CanvasTexture(wts);
  for (const t of [tc, tw]) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4; }
  return { color: tc, weights: tw };
}
function groundMaterial({ color, weights }, W, H) {
  const D = groundDetail();
  const mat = new THREE.MeshStandardMaterial({ map: color, roughness: 0.96, metalness: 0 });
  const U = { tW: { value: weights }, tGrass: { value: D.grass }, tDirt: { value: D.dirt }, tStone: { value: D.stone }, tSand: { value: D.sand }, tMacro: { value: D.macro }, uSize: { value: new THREE.Vector2(W, H) } };
  mat.userData.U = U;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tW, tGrass, tDirt, tStone, tSand, tMacro; uniform vec2 uSize;')
      .replace('#include <map_fragment>', `
      {
        vec2 tc = vMapUv * uSize;                                   // tile coordinates (1 unit = 1 m)
        vec4 mac = texture2D(tMacro, tc * 0.035);
        vec4 jn = texture2D(tMacro, tc * 0.19 + vec2(0.31, 0.77));
        vec2 uv = vMapUv + (jn.rg - 0.5) * 1.15 / uSize;            // noise-broken class edges
        vec3 base = texture2D(map, uv).rgb;
        vec3 w = smoothstep(0.28, 0.72, texture2D(tW, uv).rgb);
        float wg = clamp(1.0 - w.r - w.g - w.b, 0.0, 1.0);
        vec2 q = tc * 0.5;
        vec3 det = texture2D(tGrass, q).rgb * wg + texture2D(tDirt, q * 0.85).rgb * w.r + texture2D(tStone, q * 0.6).rgb * w.g + texture2D(tSand, q).rgb * w.b;
        det /= max(0.001, wg + w.r + w.g + w.b);
        vec3 col = base * det * 2.0 * (0.8 + mac.r * 0.4);
        col *= mix(vec3(1.0), vec3(1.14, 1.05, 0.7), smoothstep(0.5, 0.78, mac.g) * wg * 0.7);   // dry grass patches
        col *= mix(vec3(1.0), vec3(0.78, 0.86, 0.74), smoothstep(0.55, 0.85, 1.0 - mac.g) * wg * 0.6); // lush dark patches
        col = mix(col, vec3(dot(col, vec3(0.3, 0.59, 0.11))) * vec3(1.02, 1.0, 0.92), 0.2 * wg) * mix(1.0, 0.9, wg);       // less candy green
        diffuseColor.rgb *= col;
      }`);
  };
  mat.customProgramCacheKey = () => 'lr_ground2';
  return mat;
}

/** The zone's water surface: colour per kind from the mask, alpha fading at the shore, a foam line, scrolling ripples. */
// silt: a zone's own water grade (zone.water3d = { silt: '#rrggbb', k }, cap 35 the Millrace): the water's colour is
// pulled toward that hue at its own brightness (depth and foam keep their light and dark), k of the way. Zones without
// it skip the branch and draw exactly as before.
function waterMaterial(mask, W, H, inkGlow = 0, lava = false, kit = null, silt = null) {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.1, metalness: 0.1, transparent: true, depthWrite: false, normalMap: RIPPLE, normalScale: new THREE.Vector2(0.5, 0.5) });
  const sc = silt && silt.silt ? new THREE.Color(silt.silt) : null;
  // lava (zone.style 'forge', Emberpeak): the ink channel is molten rock, orange and glowing
  const U = { tWM: { value: mask }, tJit: { value: groundDetail().macro }, uSize: { value: new THREE.Vector2(W, H) }, uInkGlow: { value: inkGlow },
    uInkCol: { value: lava ? new THREE.Vector3(0.62, 0.17, 0.03) : new THREE.Vector3(0.13, 0.07, 0.24) }, uInkEm: { value: lava ? new THREE.Vector3(1.0, 0.32, 0.04) : new THREE.Vector3(0.05, 0.11, 0.34) },
    uSilt: { value: sc ? new THREE.Vector4(sc.r, sc.g, sc.b, Math.max(0, Math.min(1, silt.k != null ? silt.k : 0.5))) : new THREE.Vector4(0, 0, 0, 0) } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 lrWorld; varying vec2 vWM; varying vec2 vWW;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvWM = uv; vWW = lrWorld;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tWM, tJit; uniform vec2 uSize; uniform float uInkGlow; uniform vec3 uInkCol, uInkEm; uniform vec4 uSilt; varying vec2 vWM; varying vec2 vWW; float lrInk = 0.0;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec4 j = texture2D(tJit, vWW * 0.17 + vec2(0.13, 0.61));
        vec3 m = texture2D(tWM, vWM + (j.rg - 0.5) * 1.1 / uSize).rgb;
        float a = max(m.r, max(m.g, m.b));
        float edge = smoothstep(0.32, 0.6, a);
        vec3 c = (vec3(0.11, 0.24, 0.31) * m.r + vec3(0.25, 0.42, 0.45) * m.g + uInkCol * m.b) / max(0.001, m.r + m.g + m.b);
        c *= mix(1.0, 0.7, smoothstep(0.75, 1.0, m.r));                    // deeper toward the middle
        float foam = (1.0 - smoothstep(0.0, 0.16, abs(a - 0.47))) * (0.55 + 0.45 * j.b);
        diffuseColor.rgb = mix(c, vec3(0.78, 0.84, 0.82), foam * 0.6);
        diffuseColor.a = edge * mix(0.84, 0.6, m.g / max(0.001, a));
        if (diffuseColor.a < 0.01) discard;
        lrInk = m.b * edge * (0.75 + 0.25 * j.g);
      }`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += lrInk * uInkGlow * uInkEm;   // a cavern's ink glows (zone.cavern); lava glows (zone.style 'forge')
      if (uSilt.a > 0.0) {   // a zone's silt grade (zone.water3d)
        float lrL = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)), lrS = max(0.001, dot(uSilt.rgb, vec3(0.3, 0.59, 0.11)));
        diffuseColor.rgb = mix(diffuseColor.rgb, uSilt.rgb * (lrL / lrS), uSilt.a * (1.0 - lrInk));
      }`);
    if (kit) { Object.assign(sh.uniforms, kit.U); patchSurface(sh, kit.tier); if (kit.hd) hdWaterPatch(sh); }   // gfxworld HD: the bed, caustics, the banks reflected
  };
  mat.customProgramCacheKey = () => (kit ? 'lr_water4k_' + kit.tier + (kit.hd ? '_hd1' : '') : 'lr_water4');
  return mat;
}

// ---------- buildings from the kit ----------
const STYLE = {
  brick: { ground: { win: 'Wall_UnevenBrick_Window_Wide_Round', door: 'Wall_UnevenBrick_Door_Round', wall: 'Wall_UnevenBrick_Straight', glass: 'Window_Wide_Round1' }, corner: 'Corner_Exterior_Brick' },
  plaster: { ground: { win: 'Wall_Plaster_Window_Wide_Round', door: 'Wall_Plaster_Door_Round', wall: 'Wall_Plaster_Straight', glass: 'Window_Wide_Round1' }, corner: 'Corner_Exterior_Wood' },
};
const UPPER = { win: 'Wall_Plaster_Window_Wide_Flat', grid: 'Wall_Plaster_WoodGrid', wall: 'Wall_Plaster_Straight', glass: 'Window_Wide_Flat1' };
const ROOFS = ['Roof_RoundTiles_4x4', 'Roof_RoundTiles_4x6', 'Roof_RoundTiles_4x8', 'Roof_RoundTiles_6x6', 'Roof_RoundTiles_6x8', 'Roof_RoundTiles_6x10', 'Roof_RoundTiles_8x8', 'Roof_RoundTiles_8x10', 'Roof_RoundTiles_8x12'];
const BUILDING = {
  house_small: { style: 'brick', floors: 1 }, house_medium: { style: 'brick', floors: 1 }, house_large: { style: 'brick', floors: 2 },
  hero_home: { style: 'plaster', floors: 1 }, bakery: { style: 'plaster', floors: 1, chimney: true }, item_shop: { style: 'brick', floors: 1 },
  smithy: { style: 'brick', floors: 1, chimney: true }, inn: { style: 'brick', floors: 2, chimney: true }, library: { style: 'brick', floors: 2 },
  chapel_bell_tower: { style: 'plaster', floors: 1, tower: true }, x1_cottage_a: { style: 'plaster', floors: 1 }, x1_cottage_b: { style: 'plaster', floors: 1, chimney: true },
  x1_loomhouse: { style: 'plaster', floors: 2 }, x1_turf_hut: { style: 'plaster', floors: 1, low: true }, x1_watchtower: { style: 'brick', floors: 3, tower: true, solidTower: true },
};

// Towns are drawn lower than the kit's 3.12 m storeys so the lanes stay readable from above: the ground floor keeps
// most of its height (the doors stay taller than the hero), the upper floors and the roof give up more. About 0.78 of
// the full height overall. The footprint never changes, so the walls still stand where the collision map blocks.
const TOWN_H = { ground: 0.85, upper: 0.72, roof: 0.75 };

// Style kits for Larchhill and Drovers' Reach: the same CC0 village pieces (plaster, brick, wood floors, round-tile
// roofs), tinted and chosen so the two towns no longer share Willowmere's look. No new pack files.
function styleKit(zone) {
  if (!zone || !zone.style) return null;
  if (zone.style === 'larch') return {
    house: (t, def) => (t === 'x1_watchtower' ? def : { ...def, style: 'plaster' }),
    wallTint: '#f0e4c8', roofTint: '#6a7a38', plaza: 'wood', plazaTint: '#8a7048',
    farWall: '#d2c4a0', farRoof: '#4a5a28',
  };
  if (zone.style === 'drove') return {
    house: (t, def) => (t === 'x1_turf_hut' ? def : { ...def, style: 'brick' }),
    wallTint: '#d8c4b0', roofTint: '#5a463c', plaza: 'cobble', plazaTint: '#6e5e50',
    farWall: '#6a4e42', farRoof: '#3a322c',
  };
  // cap 35: the Millrace (BRIEF_cap35_millrace.md): plaster washed khaki, dark wet brown roofs, a plank plaza
  if (zone.style === 'mill') return {
    house: (t, def) => ({ ...def, style: 'brick' }),   // millyard3: a stone ground storey (the kit's uneven masonry) under the plaster upper floors
    wallTint: '#d4c8b0', roofTint: '#5e4a3c', roofTiles: [150, 96, 66], plaza: 'wood', plazaTint: null,   // the planks as the kit ships them (the approved still); millyard3: weathered brown-clay tiles whose courses read (rooftex), not a dark multiply
    farWall: '#a09480', farRoof: '#6a4634',   // millyard3: far boxes match the stone storey and clay roofs
  };
  // cap 40: Keepers' Terrace (BRIEF_cap40_terrace_stacks.md): brick washed grey-green, round-tile roofs gone to moss, a
  // cobbled courtyard
  if (zone.style === 'cloister') return {
    house: (t, def) => ({ ...def, style: 'brick' }),
    wallTint: '#c4c8b4', roofTint: '#4e5e3a', plaza: 'cobble', plazaTint: '#9a9c8a',
    farWall: '#8a8e80', farRoof: '#3e4a30',
  };
  // cap 50: Unmarked's houses (BRIEF_cap50_far_margin.md 1.1; the mock's tints, under the bloom threshold): whitewash,
  // blue-grey slate, a pale flagged yard
  if (zone.style === 'salt') return {
    house: (t, def) => ({ ...def, style: 'plaster' }),
    wallTint: '#d4d2cc', roofTint: '#4a5462', roofTiles: [92, 106, 132], plaza: 'cobble', plazaTint: '#c8c6be',   // rooftex: slate tiles, not a dark multiply
    farWall: '#d8d6d0', farRoof: '#3c4450',
  };
  // cap 45: Lampfall's crofts (BRIEF_cap45_lampfall.md 1.1): dark granite walls, slate roofs, a flagged yard
  if (zone.style === 'croft') return {
    house: (t, def) => (t === 'x1_turf_hut' ? def : { ...def, style: 'brick' }),
    wallTint: '#8e8e8c', roofTint: '#3a4048', roofTiles: [78, 86, 100], plaza: 'cobble', plazaTint: '#66686c',   // rooftex: darker slate than Unmarked's
    farWall: '#5e6064', farRoof: '#2e3238',
  };
  return null;
}
const EAVE = 0.12;   // roof overhang past the footprint (m per side): a sliver over the lane, no more

// rooftex (backlog 52): the kit's round roof tiles are orange clay (MI_RoundTiles, T_RoundTiles_BaseColor.jpg, mean RGB
// 178,84,48). A roofTint MULTIPLIES that, so it can only darken it: a cool tint (Unmarked's slate, Lampfall's crofts)
// went near-black brown. A style's roofTiles [r, g, b] instead repaints the tile texture by its own luminance onto that
// colour (the colour at the texture's mean luminance, 108), under a white material colour: the courses and relief stay,
// the hue becomes the style's. One canvas per (texture, colour), one material per (kit material, colour). The roof's
// other parts (wood trim, chimney brick) keep roofTint. No new file.
const TILE_LUM = 108;
/** Repaints RGBA pixels in place: each pixel's luminance over TILE_LUM times rgb. */
export function retilePixels(p, rgb) {
  for (let i = 0; i < p.length; i += 4) {
    const l = (p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11) / TILE_LUM;
    p[i] = Math.min(255, rgb[0] * l); p[i + 1] = Math.min(255, rgb[1] * l); p[i + 2] = Math.min(255, rgb[2] * l);
  }
  return p;
}
const retiledTex = new Map(), retiledMat = new Map();
function retileTex(src, rgb) {
  const k = `${(src.source && src.source.uuid) || src.uuid}|${rgb}`;   // the kit's roofs share one image
  if (retiledTex.has(k)) return retiledTex.get(k);
  const img = src.image;
  if (!img || !img.width || typeof document === 'undefined') return null;
  const w = Math.min(512, img.width), h = Math.min(512, img.height);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h);
  retilePixels(d.data, rgb);
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.flipY = src.flipY; t.wrapS = src.wrapS; t.wrapT = src.wrapT;
  t.repeat.copy(src.repeat); t.offset.copy(src.offset); t.rotation = src.rotation; t.anisotropy = src.anisotropy; t.channel = src.channel || 0;
  retiledTex.set(k, t);
  return t;
}
/** The stand-in for a kit roof-tile material in roofTiles colour rgb, or null (not a tile material, or no image yet:
 *  the caller then tints as before). */
export function roofTileMat(mat, rgb) {
  if (!rgb || !mat || mat.name !== 'MI_RoundTiles' || !mat.map) return null;
  const k = `${mat.uuid}|${rgb}`;
  if (retiledMat.has(k)) return retiledMat.get(k);
  const t = retileTex(mat.map, rgb);
  if (!t) return null;
  const m = mat.clone(); m.map = t; m.color.set('#ffffff'); m.userData.roofTiles = rgb.join(',');
  retiledMat.set(k, m);
  return m;
}

/** One house from kit pieces on the footprint (x0, z0, w, d). Returns its bounds for the cutaway. */
async function buildHouse(P, B, def, x0, z0, w, d, doorCol, seed, { town = false, bld = 0, tints = null } = {}) {
  const lrPh = globalThis.__lrPhotoP ? await globalThis.__lrPhotoP : null; if (lrPh && lrPh.api.houses && !tints) { const r = await lrPh.api.house({ B, def, x0, z0, w, d, doorCol, seed, town, bld, FLOOR_H, TOWN_H }); if (r) return r; }   // photoreal: the slice's houses rebuilt (?gfx=hd&photo=1 only)
  const st = STYLE[def.style];
  const nx = Math.max(1, Math.round(w / 2)), nz = Math.max(1, Math.round(d / 2));
  const sx = w / (nx * 2), sz = d / (nz * 2);
  const low = def.low ? 0.8 : 1;
  // storey heights (world m) and the y scale each storey's pieces get
  const fy = [];
  let top = 0;
  for (let f = 0; f < def.floors; f++) { const k = low * (town ? (f === 0 ? TOWN_H.ground : TOWN_H.upper) : 1); fy.push({ y: top, k }); top += FLOOR_H * k; }
  const roofK = low * (town ? TOWN_H.roof : 1);
  const cx = x0 + w / 2, cz = z0 + d / 2;
  const floorRoot = (f) => new THREE.Matrix4().compose(new THREE.Vector3(cx, fy[f].y, cz), new THREE.Quaternion(), new THREE.Vector3(sx, fy[f].k, sz));
  const put = async (f, name, lx, ly, lz, ry, tint = null) => { const pr = await P(`village/${name}.gltf`); B.mergeModel(pr, floorRoot(f).multiply(M4(lx, ly, lz, ry)), { bld, tint: tint || (tints && tints.wallTint) || null }); };
  const roofTint = (tints && tints.roofTint) || null;
  const roofTiles = (tints && tints.roofTiles) || null;   // rooftex: re-coloured tiles in place of a tint multiply
  const remap = roofTiles ? (mat) => roofTileMat(mat, roofTiles) : null;
  const putRoof = (pr, m) => B.mergeModel(pr, m, { bld, tint: roofTint, remap });
  const W2 = nx, D2 = nz;
  const door = Math.max(0, Math.min(nx - 1, Math.floor(doorCol / 2)));
  const jobs = [];
  for (let f = 0; f < def.floors; f++) {
    for (let i = 0; i < nx; i++) {
      const lx = -W2 + 1 + i * 2;
      let nm, glass = null;
      if (f === 0) { nm = i === door ? st.ground.door : (hashXY(i, seed) < 0.75 ? st.ground.win : st.ground.wall); if (nm === st.ground.win) glass = st.ground.glass; }
      else { nm = (i + f) % 2 ? UPPER.grid : UPPER.win; if (nm === UPPER.win) glass = UPPER.glass; }
      jobs.push(put(f, nm, lx, 0, D2, 0));
      // window frames sit back so they stand out of the wall face by a sliver, not over the lane
      if (glass) jobs.push(P(`village/${glass}.gltf`).then((pr) => put(f, glass, lx, 0, D2 - Math.max(0, pr.box.max.z - 0.12) / sz, 0)));
      if (f === 0 && i === door) jobs.push(put(f, 'Door_1_Round', lx - 0.53, 0, D2, 0));
      jobs.push(put(f, f === 0 ? st.ground.wall : UPPER.wall, lx, 0, -D2, Math.PI));
    }
    for (let j = 0; j < nz; j++) {
      const lz = -D2 + 1 + j * 2;
      jobs.push(put(f, f === 0 ? st.ground.wall : UPPER.wall, W2, 0, lz, Math.PI / 2));
      jobs.push(put(f, f === 0 ? st.ground.wall : UPPER.wall, -W2, 0, lz, -Math.PI / 2));
    }
    // corner posts turned to wrap each corner (the brick post is built for the south-west one) and, for the chunky
    // brick post, set in a little so it stands flush with the walls instead of jutting into the lane
    const ins = st.corner === 'Corner_Exterior_Brick' ? 0.24 : 0;
    for (const [ccx, ccz, ry] of [[-W2, D2, 0], [W2, D2, Math.PI / 2], [W2, -D2, Math.PI], [-W2, -D2, -Math.PI / 2]]) jobs.push(put(f, st.corner, ccx - Math.sign(ccx) * ins, 0, ccz - Math.sign(ccz) * ins, ry));
  }
  await Promise.all(jobs);
  // roof: the kit roof whose plan best fits the house, scaled to the footprint plus a small eave, sitting on the walls
  let roofTop = top;
  if (def.tower) {
    const pr = await P('village/Roof_Tower_RoundTiles.gltf');
    const b = pr.box, bw = b.max.x - b.min.x, bd = b.max.z - b.min.z;
    const kx = (w + EAVE * 2) / bw, kz = (d + EAVE * 2) / bd, ky = Math.min(kx, kz) * roofK;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(cx - (b.min.x + b.max.x) / 2 * kx, top - b.min.y * ky, cz - (b.min.z + b.max.z) / 2 * kz), new THREE.Quaternion(), new THREE.Vector3(kx, ky, kz));
    putRoof(pr, m);
    roofTop = top + (b.max.y - b.min.y) * ky;
  } else {
    const want = [w + EAVE * 2, d + EAVE * 2];
    let best = null;
    for (const name of ROOFS) {
      const pr = await P(`village/${name}.gltf`);
      const b = pr.box, bw = b.max.x - b.min.x, bd = b.max.z - b.min.z;
      for (const rot of [0, 1]) {
        const [rw, rd] = rot ? [bd, bw] : [bw, bd];
        const err = Math.abs(Math.log((rw / rd) / (want[0] / want[1]))) + Math.abs(Math.log(rw / want[0])) * 0.3;
        if (!best || err < best.err) best = { pr, rot, err, rw, rd };
      }
    }
    const b = best.pr.box;
    const kx = want[0] / best.rw, kz = want[1] / best.rd, ky = Math.min(kx, kz) * roofK;
    const bcx = (b.min.x + b.max.x) / 2, bcz = (b.min.z + b.max.z) / 2;
    const rot = new THREE.Matrix4().makeRotationY(best.rot ? Math.PI / 2 : 0);
    const scl = new THREE.Matrix4().makeScale(best.rot ? kz : kx, ky, best.rot ? kx : kz);
    const cen = new THREE.Matrix4().makeTranslation(-bcx, -b.min.y, -bcz);
    const at = new THREE.Matrix4().makeTranslation(cx, top, cz);
    putRoof(best.pr, at.multiply(rot).multiply(scl).multiply(cen));
    roofTop = top + (b.max.y - b.min.y) * ky;
  }
  if (def.chimney) {
    const pr = await P('village/Prop_Chimney.gltf');
    const k = roofK, m = new THREE.Matrix4().compose(new THREE.Vector3(cx + (W2 - 0.8) * sx, top + 0.6 * k, cz + (-D2 + 0.8) * sz), new THREE.Quaternion(), new THREE.Vector3(1, k, 1));
    putRoof(pr, m);
  }
  return { id: bld, x0, z0, w, d, top: roofTop };
}

// ---------- code-built props ----------
function lampPost(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.35, 8), MAT.iron); base.position.y = 0.17; g.add(base);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 3.0, 8), MAT.iron); post.position.y = 1.6; g.add(post);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.62), MAT.iron); arm.position.set(0, 2.95, 0.3); g.add(arm);
  const lb = new THREE.Group(); lb.position.set(0, 2.62, 0.56); g.add(lb);
  lb.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.28, 0.2), MAT.glass));
  for (const [bx, bz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.32, 0.03), MAT.iron); b.position.set(bx * 0.1, 0, bz * 0.1); lb.add(b); }
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.16, 4), MAT.iron); cap.rotation.y = Math.PI / 4; cap.position.y = 0.22; lb.add(cap);
  return { g, light: new THREE.Vector3(x, 2.62, z + 0.56) };
}
function well(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.8, 0.8, 12, 1, true), MAT.stone); ring.position.y = 0.4; g.add(ring);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.1, 6, 12), MAT.stone); rim.rotation.x = Math.PI / 2; rim.position.y = 0.8; g.add(rim);
  const water = new THREE.Mesh(new THREE.CircleGeometry(0.7, 12), MAT.water); water.rotation.x = -Math.PI / 2; water.position.y = 0.5; g.add(water);
  for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.9, 0.12), MAT.darkWood); p.position.set(sx * 0.7, 1.0, 0); g.add(p); }
  wellRoof(g);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.5, 6), MAT.wood); beam.rotation.z = Math.PI / 2; beam.position.y = 1.55; g.add(beam);
  return g;
}
// wellroof (backlog 45): a hipped roof of clay tiles (courses run along the eaves, flat-shaded faces so each side takes
// its own light), a dark wood fascia and soffit under the tile edge (the eave's shadow line from above and below) and
// red clay hip caps. Same footprint class and height as the old cone (apex 2.55 m), so the cutaway LOW test still holds.
const WR = { h: 0.92, eave: 1.97, top: 2.55, course: 0.6, span: 0.8 };   // half-width, eave and apex height (m); texture tile (m)
const WELL_ROOF_GEO = (() => {
  const { h, eave, top, course, span } = WR, slant = Math.hypot(h, top - eave);
  const pos = [], uv = [];
  const corners = [[-h, h], [h, h], [h, -h], [-h, -h]];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i], [bx, bz] = corners[(i + 1) % 4];
    pos.push(ax, eave, az, bx, eave, bz, 0, top, 0);
    uv.push(0, 0, (2 * h) / span, 0, h / span, slant / course);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();   // non-indexed: one flat normal per face
  return g;
})();
function wellRoof(g) {
  const { h, eave, top } = WR;
  g.add(new THREE.Mesh(WELL_ROOF_GEO, MAT.roofTile));
  const soffit = new THREE.Mesh(new THREE.BoxGeometry(2 * h - 0.04, 0.05, 2 * h - 0.04), MAT.darkWood); soffit.position.y = eave - 0.04; g.add(soffit);
  for (const [px, pz, w, d] of [[0, h, 2 * h, 0.05], [0, -h, 2 * h, 0.05], [h, 0, 0.05, 2 * h], [-h, 0, 0.05, 2 * h]]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), MAT.darkWood); f.position.set(px, eave - 0.05, pz); g.add(f);
  }
  const hipLen = Math.hypot(h * Math.SQRT2, top - eave), tilt = Math.atan2(top - eave, h * Math.SQRT2);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, hip = new THREE.Mesh(new THREE.BoxGeometry(hipLen, 0.06, 0.07), MAT.cloth);   // ridge tiles: plain red clay
    hip.position.set(Math.cos(a) * h * Math.SQRT1_2, (eave + top) / 2 + 0.02, -Math.sin(a) * h * Math.SQRT1_2);
    hip.rotation.set(0, a, -tilt); hip.rotation.order = 'YZX'; g.add(hip);
  }
}
/** Clay roof tiles: courses of staggered tiles, each course's lower lip throwing a thin shadow on the one below, a few
 *  lichen flecks. One 128 px canvas (no file). Canvas top = apex side (v 1), so the shadow sits under each lip. */
function roofTileTex() {
  return canvasTex(128, 128, (g, w, ht) => {
    const rows = 6, cols = 8, rh = ht / rows, cw = w / cols;
    g.fillStyle = '#8a4a30'; g.fillRect(0, 0, w, ht);
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * cw / 2;
      for (let c = -1; c <= cols; c++) {
        const k = 0.86 + hashXY(r, c, 45) * 0.28, x = c * cw + off, y = r * rh;
        const col = (a, b, f) => `rgb(${Math.round(a * f)},${Math.round(b * f)},${Math.round(b * 0.62 * f)})`;
        const gr = g.createLinearGradient(0, y, 0, y + rh);
        gr.addColorStop(0, col(150 * k, 82 * k, 0.82)); gr.addColorStop(0.75, col(176 * k, 98 * k, 1)); gr.addColorStop(1, col(190 * k, 110 * k, 1.04));
        g.fillStyle = gr; g.fillRect(x + 1, y, cw - 2, rh - 1);
        g.fillStyle = 'rgba(40,18,10,0.55)'; g.fillRect(x, y, 1, rh);   // the joint
      }
      g.fillStyle = 'rgba(30,14,8,0.6)'; g.fillRect(0, (r + 1) * rh - 2, w, 2);   // the lip's shadow on the course below
    }
    for (let i = 0; i < 70; i++) {   // lichen and grime
      const x = hashXY(i, 7, 46) * w, y = hashXY(i, 8, 46) * ht, s = 1 + hashXY(i, 9, 46) * 2.5;
      g.fillStyle = i % 3 ? `rgba(110,120,70,${(0.25 + hashXY(i, 10, 46) * 0.3).toFixed(2)})` : 'rgba(40,30,20,0.25)';
      g.fillRect(x, y, s, s);
    }
  }, { repeat: [1, 1] });
}
function post(x, z, h = 1.6, board = true) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, h, 0.1), MAT.darkWood); p.position.y = h / 2; g.add(p);
  if (board) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.45, 0.06), MAT.wood); b.position.set(0, h - 0.3, 0.07); g.add(b); }
  return g;
}
function hay(x, z, kind) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  if (kind === 'bale') { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.8, 12), MAT.hay); b.rotation.z = Math.PI / 2; b.position.y = 0.45; g.add(b); }
  else { const b = new THREE.Mesh(new THREE.SphereGeometry(1.0, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), MAT.hay); b.scale.set(1, 1.5, 1); g.add(b); }
  return g;
}
function trough(x, z, wet) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const b = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 0.6), MAT.darkWood); b.position.y = 0.25; g.add(b);
  if (wet) { const w = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.45), MAT.water); w.rotation.x = -Math.PI / 2; w.position.y = 0.46; g.add(w); }
  return g;
}
function hearth(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), MAT.darkStone); s.position.set(Math.cos(a) * 0.7, 0.12, Math.sin(a) * 0.7); g.add(s); }
  for (let i = 0; i < 4; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.9, 5), MAT.darkWood); l.rotation.set(Math.PI / 2, i * Math.PI / 4, 0.3); l.position.y = 0.15; g.add(l); }
  const f = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.7, 6), MAT.fire); f.position.y = 0.45; g.add(f);
  return g;
}
function chimePost(x, z) {
  const g = post(x, z, 2.2, false);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 0.06), MAT.darkWood); arm.position.set(0.2, 2.1, 0); g.add(arm);
  for (let i = 0; i < 3; i++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.3 + i * 0.08, 5), MAT.iron); c.position.set(0.05 + i * 0.15, 1.85 - i * 0.04, 0); g.add(c); }
  return g;
}
function chainGate(x, z, w) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  for (const px of [-w / 2 + 0.2, w / 2 - 0.2]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.2, 0.2), MAT.darkWood); p.position.set(px, 0.6, 0); g.add(p); }
  const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, w - 0.4, 5), MAT.iron); ch.rotation.z = Math.PI / 2; ch.position.y = 0.85; g.add(ch);
  return g;
}
function scarecrow(x, z) {
  const g = post(x, z, 2.0, false);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.07, 0.07), MAT.darkWood); arm.position.y = 1.5; g.add(arm);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), MAT.hay); head.position.y = 2.05; g.add(head);
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.3, 8), MAT.darkWood); hat.position.y = 2.3; g.add(hat);
  const coat = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.9, 6), MAT.cloth); coat.position.y = 1.2; g.add(coat);
  return g;
}
function townGate(x0, z, w) {
  const g = new THREE.Group(); g.position.set(x0, 0, z);
  for (const px of [1, w - 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(1.6, 3.6, 1.0), MAT.stone); p.position.set(px, 1.8, 0); g.add(p); const c = new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.8, 4), MAT.darkWood); c.rotation.y = Math.PI / 4; c.position.set(px, 4.0, 0); g.add(c); }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(w - 1, 0.4, 0.5), MAT.darkWood); beam.position.set(w / 2, 3.3, 0); g.add(beam);
  return g;
}
function barrowMound(x, z, w) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const m = new THREE.Mesh(new THREE.SphereGeometry(w / 2, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#4d5a34', roughness: 1 })); m.scale.set(1, 0.6, 0.8); g.add(m);
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.6, 0.3), MAT.darkStone); door.position.set(0, 0.8, w * 0.38); g.add(door);
  return g;
}

/** Ground dressing from the tile data: grass clumps on open grass, pebbles, ferns and small stones along road edges.
 *  All of it is small and low (never reads as a blocker) and keeps off decor footprints, water, cliffs and fences. */
async function dressGround({ zone, terr, legendAt, W, H, P, B, quality, step, isTerrain, inPart = null, busy0 = null, gy = null }) {
  // busy0: the same mask from an earlier part of this zone's build (big zones build near the hero first, buildZone)
  const busy = busy0 || new Uint8Array(W * H);
  const mark = (x, y) => { if (x >= 0 && y >= 0 && x < W && y < H) busy[y * W + x] = 1; };
  if (!busy0) {
    for (const d of zone.decor || []) for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 3; dx++) mark(d.x + dx, d.y + dy);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const id = legendAt[y][x]; if (id && !isTerrain(id)) mark(x, y); }   // fences, walls
    for (const o of zone.overlays || []) if (!isTerrain(o.t) && !/^(tuft|pebbles|flowers)/.test(o.t)) mark(o.x, o.y);
  }
  const isGrass = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !CLASS[terr[y][x]] && !WATER.has(terr[y][x]) && !/cliff|ledge/.test(terr[y][x]);
  const isRoad = (x, y) => x >= 0 && y >= 0 && x < W && y < H && CLASS[terr[y][x]] === 1;
  const [grass, wisp, peb1, peb3, fern, rock] = await Promise.all(['nature/Grass_Common_Short.gltf', 'nature/Grass_Wispy_Tall.gltf', 'nature/Pebble_Round_1.gltf', 'nature/Pebble_Round_3.gltf', 'nature/Fern_1.gltf', 'nature/Rock_Medium_2.gltf'].map((u) => P(u)));
  const hOf = (pr) => Math.max(0.05, pr.box.max.y - pr.box.min.y);
  const put = (pr, x, z, h, ry, tint = null) => { const k = h / hOf(pr); B.instance(pr, M4(x, -pr.box.min.y * k + (gy ? gy(x, z) : 0), z, ry, k), { tint, cast: false, small: true }); };
  const dense = quality.grass ? 1 : 0.35;     // phones: a third of the dressing
  // the moor's paler dressing goes by area (one world: zone.regions), so it stops at the moor's edge
  const moorZone = /moor/.test(zone.id) || zone.under === 'x1_moor_turf';
  for (let y = 0; y < H; y++) {
    if (inPart && !inPart.row(y)) continue;
    for (let x = 0; x < W; x++) {
      if (busy[y * W + x] || (inPart && !inPart(x, y))) continue;
      const moor = moorZone || underAt(zone, x, y) === 'x1_moor_turf';
      const r = (s) => hashXY(x, y, 40 + s);
      if (isGrass(x, y)) {
        const edge = isRoad(x - 1, y) || isRoad(x + 1, y) || isRoad(x, y - 1) || isRoad(x, y + 1);
        if (edge && r(1) < 0.3 * dense) {           // the verge: pebbles, a fern, now and then a stone
          const k = r(2);
          if (k < 0.45) put(r(3) < 0.5 ? peb1 : peb3, x + r(4), y + r(5), 0.1 + r(6) * 0.1, r(7) * 6.28, '#b8b0a0');
          else if (k < 0.8) put(fern, x + r(4), y + r(5), 0.35 + r(6) * 0.25, r(7) * 6.28, moor ? '#b8b090' : null);
          else put(rock, x + r(4), y + r(5), 0.25 + r(6) * 0.2, r(7) * 6.28, '#9a9488');
        } else if (r(8) < 0.16 * dense) {           // clumps on open grass
          const n = 1 + Math.floor(r(9) * 3);
          for (let i = 0; i < n; i++) put(r(10 + i) < 0.75 ? grass : wisp, x + r(13 + i), y + r(16 + i), (r(10 + i) < 0.75 ? 0.28 : 0.42) + r(19 + i) * 0.14, r(22 + i) * 6.28, moor ? '#c8c090' : null);
        }
      } else if (isRoad(x, y) && r(30) < 0.07 * dense) put(r(31) < 0.5 ? peb1 : peb3, x + r(32), y + r(33), 0.07 + r(34) * 0.06, r(35) * 6.28, '#c0b6a4');
    }
    await step();
  }
  return busy;
}

// ---------- big zones: near the hero first, a far version for long views (big world piece 1, 2026-11-22) ----------
// A zone bigger than BIG_ZONE builds in parts by distance from a focus (the hero's landing spot): everything within
// PART_R[0] m first (the zone is shown then), the rest ring by ring behind it while the hero walks (z.more). A small
// zone is one part, built exactly as before.
// Far detail: each 48 m cell also gets one cheap merged mesh (a cone per tree, a box per building, vertex colours, no
// shadow): the renderer shows it for cells past the full-detail reach (cull(x, z, r, farR)) when the view reaches that far
// (a long view, flight). Small instanced props (grass, pebbles, ferns, flowers) are switched off past SMALL_R in any cell.
export const PART_R = [100, 200, Infinity];
export const SMALL_R = 70;
// the Rootbound's ink bridges: thin tiles of pale written light over the ink
const INK_BRIDGE_MAT = new THREE.MeshStandardMaterial({ color: '#6a80b0', emissive: '#2a4ab0', emissiveIntensity: 0.22, roughness: 0.5, name: 'lr_inkbridge' });
const INK_TILE = new THREE.BoxGeometry(1.02, 0.06, 1.02);
const FAR_MAT = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 1, flatShading: true, name: 'lr_far' });
const FAR_CONE = (() => { const g = new THREE.ConeGeometry(0.42, 1, 6, 1, true).toNonIndexed(); g.translate(0, 0.5, 0); return g; })();
const FAR_BOX = (() => { const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(); g.translate(0, 0.5, 0); return g; })();
const FAR_ROOF = (() => { const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).toNonIndexed(); g.rotateY(Math.PI / 4); g.translate(0, 0.5, 0); return g; })();
// the canopy as roots (zone.canopy 'roots': the Rootbound): dark bark brown at the base, a mossy tip
const ROOT_LOOK = [['#2a1c12', '#4a3a22'], ['#24180f', '#3c4424'], ['#2e2014', '#52422a']];
let rootProtos = null;
function rootCanopyProtos() {
  if (rootProtos) return rootProtos;
  rootProtos = ROOT_LOOK.map(([lo, hi], v) => {
    // a twisted root mass: three leaning trunks fused at the base, narrow at the top
    const parts = [0, 1, 2].map((i) => {
      const g = new THREE.CylinderGeometry(0.06 + 0.04 * i, 0.32 - 0.05 * i, 1, 6, 3, true);
      const a = (i / 3) * Math.PI * 2 + v;
      const lean = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), 0.18 + 0.08 * i);
      g.translate(0, 0.5, 0); g.applyMatrix4(lean); g.translate(Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12);
      const ps = g.attributes.position, col = new Float32Array(ps.count * 3), c = new THREE.Color();
      for (let k = 0; k < ps.count; k++) { c.set(lo).lerp(new THREE.Color(hi), Math.max(0, Math.min(1, ps.getY(k)))); col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g;
    });
    const geometry = mergeGeometries(parts, false);
    return { parts: [{ geometry, material: CANOPY_MAT, matrix: new THREE.Matrix4() }], box: new THREE.Box3(new THREE.Vector3(-0.42, 0, -0.42), new THREE.Vector3(0.42, 1, 0.42)), url: `lr:rootmass${v}` };
  });
  return rootProtos;
}
// a library bookcase (zone.style 'library': the map's x1_blank_slab is a shelf there), code-built so it merges
const BOOK_COLS = ['#7a2a22', '#2a4a6a', '#3a5a2a', '#8a6a2a', '#5a2a5a', '#2a2a3a', '#a08050'];
function bookcase(x, z, seed) {
  const g = new THREE.Group();
  const wood = MAT.darkWood;
  const side = (dx) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 0.5), wood); m.position.set(x + dx, 1.2, z); g.add(m); };
  side(-0.46); side(0.46);
  for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.06, 0.5), wood); m.position.set(x, 0.05 + i * 0.58, z); g.add(m); }
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.4, 0.04), wood); back.position.set(x, 1.2, z - 0.23); g.add(back);
  for (let s = 0; s < 4; s++) {
    let bx = -0.4;
    for (let b = 0; b < 9 && bx < 0.38; b++) {
      const w = 0.05 + hashXY(seed + s, b, 81) * 0.05, h = 0.32 + hashXY(seed + s, b, 82) * 0.18;
      const col = BOOK_COLS[Math.floor(hashXY(seed + s, b, 83) * BOOK_COLS.length)];
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.36), bookMat(col));
      m.position.set(x + bx + w / 2, 0.08 + s * 0.58 + h / 2, z + 0.02); g.add(m);
      bx += w + 0.012;
    }
  }
  return g;
}
const bookMats = new Map();
const bookMat = (c) => { if (!bookMats.has(c)) bookMats.set(c, new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, name: `lr_book_${c}` })); return bookMats.get(c); };

/** Build one zone. near: { x, y } tiles, where the hero will land (big zones build out from there; default its arrival).
 *  Returns once the first part is built; z.more resolves when the whole zone is. */
export async function buildZone(L, zone, { tilesDb = null, quality = {}, yieldFn = null, progress = null, near = null } = {}) {
  const report = (k) => { if (progress) progress(Math.max(0, Math.min(1, k))); };
  const dressP = loadZoneDress(zone);   // lazy3d: mill3d.js / terrace3d.js, only for a zone that needs them (awaited before they draw)
  dressP.catch(() => null);            // the await below reports a failure; this only keeps an early one from showing as unhandled
  const place = isPlaceZone(zone), plan = place ? dungeonPlan(zone) : null;
  const group = new THREE.Group(); group.name = `zone:${zone.id}`;
  const P = makeProtoCache(L);
  const chInst = zone.w * zone.h > BIG_ZONE ? CH_INST_BIG : CH;
  const lamps = [];
  const buildings = [];            // [{ id, x0, z0, w, d, top }] for the building cutaway
  const town = zone.kind === 'town';
  // the one world is a 'field' with a town area in it: a building is a town building when its area is (regions[].kind)
  const townAt = (x, y) => town || (regionInfo(zone, x, y) || {}).kind === 'town';
  const W = zone.w, H = zone.h;
  const roots = zone.canopy === 'roots', library = zone.style === 'library';
  let waterTex = null;
  let wplan = null, wkit = null;   // the water kit's plan for this zone (water_kit.js), when quality.water is on
  const secretCells = new Set();   // passage cells of the zone's secrets (they draw solid; the sim walks them)
  const fallSide = new Map();      // face cells beside a waterfall: their rock is smaller and leans away (x shift), so the fall shows
  for (const s of zone.secrets || []) for (const [x, y] of s.passage) secretCells.add(`${x},${y}`);
  for (const s of zone.secrets || []) if (s.kind === 'waterfall') for (const [x, y] of s.passage) for (const dx of [-1, 1]) if (!secretCells.has(`${x + dx},${y}`)) fallSide.set(`${x + dx},${y}`, dx * 0.22);
  // yield to the frame loop whenever this build has held the thread for a few milliseconds (no hitch while walking)
  let slice = performance.now(), cancelled = false;
  const step = async () => {
    if (cancelled) throw new Error('lr: zone build cancelled');
    if (yieldFn && performance.now() - slice > 5) { await yieldFn(); slice = performance.now(); }
  };

  // terrain per tile (legend + terrain overlays)
  const terr = [], legendAt = [];
  const isTerrain = (id) => !!((tilesDb && tilesDb.terrains && tilesDb.terrains[id]) || GROUND[id]);
  for (let y = 0; y < H; y++) {
    const row = [], lr = [];
    for (let x = 0; x < W; x++) {
      const id = zone.legend[zone.ground[y][x]];
      lr.push(id || null);
      row.push(id && (isTerrain(id) || GROUND[id]) ? id : underAt(zone, x, y));
    }
    terr.push(row); legendAt.push(lr);
  }
  for (const o of zone.overlays || []) if (o.y >= 0 && o.y < H && o.x >= 0 && o.x < W && (isTerrain(o.t) || GROUND[o.t])) terr[o.y][o.x] = o.t;
  // a dungeon or cave: the ground goes by its collision (rock, floor, water), not the tile ids the map borrowed
  if (place) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = (zone.collision[y] || '')[x];
      if (c === '~') continue;
      terr[y][x] = c === '.' ? (zone.kind === 'cave' ? 'lr_cave' : 'lr_dfloor') : 'lr_rock';
    }
  }
  const terrainAt = (x, y) => terr[y][x];

  // ground plane (map) + a wide apron so the map edge fades into fog
  // wear: trodden, darker ground hugging the buildings (and a little round every other decor piece)
  const wear = new Float32Array(W * H);
  {
    const objs = (tilesDb && tilesDb.objects) || {};
    for (const d of zone.decor || []) {
      const meta = objs[d.t];
      let x0 = d.x, y0 = d.y, x1 = d.x, y1 = d.y;
      if (meta && Array.isArray(meta.footprint) && Array.isArray(meta.footprint[0])) { const xs = meta.footprint.map((p) => p[0]), ys = meta.footprint.map((p) => p[1]); x0 = d.x + Math.min(...xs); x1 = d.x + Math.max(...xs); y0 = d.y + Math.min(...ys); y1 = d.y + Math.max(...ys); }
      const k = BUILDING[d.t] ? 0.55 : 0.25;
      for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) if (x >= 0 && y >= 0 && x < W && y < H) wear[y * W + x] = Math.max(wear[y * W + x], (x < x0 || x > x1 || y < y0 || y > y1) ? k : k * 1.2);
    }
  }
  // forest floor: the ground under and right around the deep-forest canopy goes dark (no grass shows between crowns)
  const shade = new Float32Array(W * H);
  for (const d of zone.decor || []) {
    if (!d.deep) continue;
    const rr = d.deep > 1 ? d.deep + 1 : 1;
    for (let y = d.y - rr; y <= d.y + rr; y++) for (let x = d.x - rr; x <= d.x + rr; x++) if (x >= 0 && y >= 0 && x < W && y < H) shade[y * W + x] = Math.max(shade[y * W + x], x === d.x && y === d.y ? 0.75 : 0.5);
  }
  const gtex = paintGround(zone, terrainAt, wear, shade);
  const gmat = groundMaterial(gtex, W, H);
  const kit = createGroundKit(zone, { terr, quality, place, tilesDb });   // null at Low quality: today's ground exactly
  if (kit) { kit.material(gmat); kit.attach(group); }
  const ground = new THREE.Mesh(kit ? kit.geometry() : new THREE.PlaneGeometry(W, H), gmat);
  ground.rotation.x = -Math.PI / 2; ground.position.set(W / 2, 0, H / 2); ground.receiveShadow = true;
  group.add(ground);
  const apronMap = groundDetail().grass.clone(); apronMap.repeat.set(1, 1); apronMap.needsUpdate = true;   // (its uv is in 2 m units)
  const apronCol = place ? new THREE.Color('#050404') : roots ? new THREE.Color('#14100c') : new THREE.Color(GROUND[zone.under] || GROUND.grass).multiplyScalar(1.25);
  // look4: outdoors the apron rises past the map's edge into low rolling hills that run out into the fog (the horizon
  // camera saw a flat green sheet end in a hard line against the sky, behind the edge's rock wall); under water at
  // the edge it stays flat. Underground and under the roots it stays today's flat dark sheet.
  const hills = !place && !roots;
  const wetAt = (x, z) => {
    const cx = Math.max(0, Math.min(W - 1, Math.floor(x))), cy = Math.max(0, Math.min(H - 1, Math.floor(z)));
    let n = 0, w = 0;
    for (let y = Math.max(0, cy - 4); y <= Math.min(H - 1, cy + 4); y++) for (let xx = Math.max(0, cx - 4); xx <= Math.min(W - 1, cx + 4); xx++) { n++; if (WATER.has(terr[y][xx])) w++; }
    return n ? w / n : 0;
  };
  const apronGeo = apronGeometry(W, H, { hills, wetAt, seed: (zone.id || '').length });
  const apron = new THREE.Mesh(apronGeo, new THREE.MeshStandardMaterial({ map: apronMap, color: apronCol, roughness: 1, vertexColors: true }));
  apron.receiveShadow = true; apron.name = 'apron';
  group.add(apron);
  report(0.1);
  buildRealm3d(zone, group);       // wave 3 (src/render3d/realm3d.js): only a zone with realmProps, lava or tide
  const dress = await dressP;
  { const mh = dress.mill && dress.mill.buildMill3d(zone, group); if (mh) for (const l of mh.lights) lamps.push(l); }
  if (dress.terrace) dress.terrace.buildStacksWet(zone, group);    // s2polish (terrace3d.js): only a zone with wet3d (the Sealed Stacks): the wet floor, puddles, drip rings
  if (dress.terrace) dress.terrace.buildTerrace3d(zone, group);     // cap 40 (src/render3d/terrace3d.js): only a zone with rootGates (Keepers' Terrace): its root knots   // cap 35 (src/render3d/mill3d.js): only a zone with millProps (the Millrace, the Weir Works); their prop lights
  { const lh = dress.lampfall && dress.lampfall.buildLampfall3d(zone, group, kit ? kit : null, gmat); if (lh) for (const l of lh.lights) lamps.push(l); }   // cap 45 (lampfall3d.js): the lamp heads, rings, the mine's cages; look3: the heath's moonlight floor on gmat
  { const mh = dress.margin && dress.margin.buildMargin3d(zone, group, kit ? kit : null); if (mh) for (const l of mh.lights) lamps.push(l); }
  if (dress.underwater) dress.underwater.buildUnderwater3d(zone, group, kit ? kit : null, quality);   // Under the Water (underwater3d.js): kelp, bubbles, shafts, pockets, floor light   // cap 50 (margin3d.js): the marks, the paper over drafted ground, the sketched props
  await step();

  // water: one plane over the zone; a per-tile mask (R deep water, G shallows, B ink) with noise-broken edges gives a
  // soft shoreline and a pale foam line, and the shared ripple normal map scrolls (tickWater)
  const wtier0 = quality.water || 'off', wkitOn = wtier0 !== 'off' && !place && zone.style !== 'forge' && !zone.cavern;
  const wpool = wkitOn ? poolCells(terr, W, H, zone) : null;   // water kit: the falls pool tiles (map water, drawn deep)
  const wm = document.createElement('canvas'); wm.width = W; wm.height = H;
  const wmg = wm.getContext('2d'), wmi = wmg.createImageData(W, H);
  let wet = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = terr[y][x], i = (y * W + x) * 4;
    const k = t === 'shallow' ? 1 : t === 'ink' ? 2 : WATER.has(t) ? 0 : -1;
    if (k >= 0) { wmi.data[i + k] = 255; wet++; }
    wmi.data[i + 3] = 255;
  }
  if (wet) {
    wmg.putImageData(wmi, 0, 0);
    const mt = new THREE.CanvasTexture(wm); mt.wrapS = mt.wrapT = THREE.ClampToEdgeWrapping;
    const forge = zone.style === 'forge';
    const wtier = quality.water || 'off';
    if (wkitOn) { wplan = waterPlan(terr, W, H, zone, wpool); wkit = { tier: wtier, U: surfaceUniforms(wplan) }; if (kit && HDW.on) hdWaterSetup(wkit, zone, terr, tilesDb, kit); }
    const wmat = waterMaterial(mt, W, H, zone.cavern || forge ? (forge ? 0.75 : 1) : 0, forge, wkit, zone.water3d || null);
    const wgeo = new THREE.PlaneGeometry(W, H); wgeo.rotateX(-Math.PI / 2); wgeo.translate(W / 2, 0.035, H / 2);
    const uv2 = wgeo.attributes.uv, ps2 = wgeo.attributes.position;
    // uv: the mask lookup; lrWorld (world metres) breaks the shore edge
    const uw = new Float32Array(uv2.count * 2); for (let i = 0; i < uv2.count; i++) { uw[i * 2] = ps2.getX(i); uw[i * 2 + 1] = ps2.getZ(i); }
    wgeo.setAttribute('lrWorld', new THREE.BufferAttribute(uw, 2));
    const wmesh = new THREE.Mesh(wgeo, wmat); wmesh.receiveShadow = true; wmesh.renderOrder = 1; group.add(wmesh);
    waterTex = mt;
  }
  await step();

  // ---- the parts: distance rings round the focus (big zones), or the whole zone at once
  const big = W * H > BIG_ZONE && !place;
  const fc = near || { x: (zone.arrival || [W / 2, H / 2])[0], y: (zone.arrival || [W / 2, H / 2])[1] };
  const radii = big ? PART_R : [Infinity];
  const partOf = (x, y) => { const d = Math.hypot(x - fc.x, y - fc.y); for (let i = 0; i < radii.length; i++) if (d < radii[i]) return i; return radii.length - 1; };
  const cells = [], fars = [];
  const haloMats = [];
  let busy = null;
  const tiles = (tilesDb && tilesDb.objects) || {};
  const tree = { pine: [1, 2, 3, 4, 5].map((i) => `nature/Pine_${i}.gltf`), common: [1, 2, 3, 4, 5].map((i) => `nature/CommonTree_${i}.gltf`) };
  const stats = { parts: 0, partMs: [] };

  async function buildPart(pi) {
    const t0 = performance.now();
    const inPart = (x, y) => partOf(x, y) === pi;
    // rows a part can touch (cheap reject for whole rows outside a ring)
    inPart.row = (y) => Math.abs(y - fc.y) < radii[pi] + 1;
    const B = makeBatcher(group, { shadows: !!quality.shadows, chInst });
    const farGeo = new Map();          // 48 m cell -> [geometries] for its far version
    const farAdd = (geo, color, x, z, sx, sy, sz, ry = 0, y0 = 0) => {
      const k = `${Math.floor(x / CH)},${Math.floor(z / CH)}`;
      const g = geo.clone(); g.applyMatrix4(M4(x, y0, z, ry, sx, sy, sz));
      const c = new THREE.Color(color), col = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < g.attributes.position.count; i++) { const y = g.attributes.position.getY(i); const kk = 0.7 + 0.3 * Math.min(1, y / Math.max(0.1, sy)); col[i * 3] = c.r * kk; col[i * 3 + 1] = c.g * kk; col[i * 3 + 2] = c.b * kk; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(n)) g.deleteAttribute(n);
      if (!farGeo.has(k)) farGeo.set(k, []);
      farGeo.get(k).push(g);
    };
    const myLamps = [];
    const lamp = (l) => { lamps.push(l); myLamps.push(l); };

    // cobbles on the plaza, planks on bridges. Plaza tiles only where the ground kit's shader cobbles are off AND the
    // plaza is planks (low_ground.js, look3 2026-12-01): at Low quality (phones) a stone plaza is drawn by the ground
    // shader's own stone class, in the zone's plaza colour with noise-broken edges, as desktop draws its cobbles. The
    // old tiles' brick texture blurred to mush at phone size, and a dark style tint (Lampfall's granite) made the yard a
    // black, stair-stepped void at dusk.
    const cob = await P('village/Floor_UnevenBrick.gltf');
    const cobK = 1 / Math.max(0.01, cob.box.max.x - cob.box.min.x);
    const plank = await P('village/Floor_WoodDark.gltf');
    const plankK = 1 / Math.max(0.01, plank.box.max.x - plank.box.min.x);
    const plazaTiles = plazaTilesWithoutKit(zone);
    for (let y = 0; y < H; y++) {
      if (!inPart.row(y)) continue;
      for (let x = 0; x < W; x++) if ((terr[y][x] === 'plaza' ? !(kit && kit.cobbles) && plazaTiles : terr[y][x] === 'lr_dfloor') && inPart(x, y)) {
        const sk = styleKit(zone);
        const wood = terr[y][x] === 'plaza' && sk && sk.plaza === 'wood';
        const proto = wood ? plank : cob, pk = wood ? plankK : cobK;
        const tint = terr[y][x] === 'lr_dfloor' ? '#8a8078' : roots ? '#b0a890' : (sk && sk.plazaTint) || null;
        B.instance(proto, M4(x + 0.5, 0.0, y + 0.5, Math.floor(hashXY(x, y) * 4) * Math.PI / 2, pk, 1, pk), { cast: false, tint });
      }
    }
    for (const o of zone.overlays || []) {
      if (!inPart(o.x, o.y)) continue;
      if (/^bridge_/.test(o.t) && !/piles|arch/.test(o.t)) B.instance(plank, M4(o.x + 0.5, 0.12, o.y + 0.5, 0, plankK, 1, plankK), { cast: false });
      else if (/^ink_bridge_/.test(o.t)) B.mergeGeo(INK_TILE, INK_BRIDGE_MAT, M4(o.x + 0.5, 0.06, o.y + 0.5), false);   // a bridge written in light
    }
    await step();

    report(0.2);
    // a dungeon or cave: its walls, corners, rock tops and columns (dungeon3d.js)
    if (place) { await buildPlaceWalls(L, zone, B, plan); report(0.35); await step(); }

    // fences and low walls from the ground layer, cliffs and ledges as rock
    const fence = await P('village/Prop_WoodenFence_Single.gltf');
    const fb = fence.box, fLen = Math.max(fb.max.x - fb.min.x, fb.max.z - fb.min.z), fAlongX = (fb.max.x - fb.min.x) >= (fb.max.z - fb.min.z);
    const rocks = await Promise.all([1, 2, 3].map((i) => P(`nature/Rock_Medium_${i}.gltf`)));
    const rockH = rocks.map((r) => Math.max(0.1, r.box.max.y - r.box.min.y));
    // the rock models are about 3 m across: scale by footprint so a rock is sized to its 1 m tile, not three of them
    const rockW = rocks.map((r) => Math.max(0.5, r.box.max.x - r.box.min.x, r.box.max.z - r.box.min.z));
    const isF = (x, y) => x >= 0 && y >= 0 && x < W && y < H && legendAt[y][x] === 'fence_wood';
    // walkable by the sim (collision '.'): rocks keep off these tiles, and a blocked tile beside one must look blocked
    const walkAt = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !!zone.collision[y] && zone.collision[y][x] === '.';
    for (let y = 0; y < H; y++) {
      if (!inPart.row(y)) continue;
      for (let x = 0; x < W; x++) {
        const id = legendAt[y][x];
        if (!id || !inPart(x, y)) continue;
        if (id === 'fence_wood') {
          const horiz = isF(x - 1, y) || isF(x + 1, y) || !(isF(x, y - 1) || isF(x, y + 1));
          const ry = (horiz ? 0 : Math.PI / 2) + (fAlongX ? 0 : Math.PI / 2);
          B.instance(fence, M4(x + 0.5, 0, y + 0.5, ry, 1 / fLen, 1, 1 / fLen));
        } else if (id === 'wall_low') {
          const s = new THREE.Mesh(new THREE.BoxGeometry(1, 0.6, 0.5), MAT.stone); s.position.set(x + 0.5, 0.3, y + 0.5); s.updateMatrixWorld(); B.mergeGeo(s.geometry, MAT.stone, s.matrixWorld);
        } else if (id === 'x1_drystone' && zone.collision[y] && zone.collision[y][x] === '#') {
          // a dry-stone wall (the Downs' folds and field walls): knee-high so it reads as a wall, not paving (Scott, 2026-11-22)
          const isD = (a, c) => a >= 0 && c >= 0 && a < W && c < H && legendAt[c][a] === 'x1_drystone';
          const ew = isD(x - 1, y) || isD(x + 1, y), ns = isD(x, y - 1) || isD(x, y + 1);
          const h = 0.5 + hashXY(x, y, 7) * 0.15;
          const put = (sx, sz) => { const s = new THREE.Mesh(new THREE.BoxGeometry(sx, h, sz), MAT.stone); s.position.set(x + 0.5, h / 2, y + 0.5); s.updateMatrixWorld(); B.mergeGeo(s.geometry, MAT.stone, s.matrixWorld); };
          if (ew || !ns) put(1.02, 0.55);
          if (ns) put(0.55, 1.02);
        } else if (/_face$/.test(id)) {
          const i = Math.floor(hashXY(x, y, 3) * 3);
          const h = 1.6 + Math.pow(hashXY(x, y, 5), 1.4) * 1.3;   // look4: a ragged skyline, not a level fence
          // a false rock face (secret passage): the same rock, a little paler and split, so a sharp eye can tell
          const fake = secretCells.has(`${x},${y}`), side = fallSide.get(`${x},${y}`) || 0;
          // sized by footprint (it was 1.5x the raw ~3 m model, so a rock reached about 2 m onto walkable ground: Scott
          // 2026-11-26 "can go partway into the rocks"): about 1.9 m, so neighbours still overlap into one wall, and leaned
          // away from walkable ground so it stops at the tile's edge
          const sxz = (fake ? 1.6 : side ? 1.3 : 1.9) / rockW[i] * (fake ? 1 : rockJit(x, y).s);
          const wl = walkAt(x - 1, y), wr = walkAt(x + 1, y), wu = walkAt(x, y - 1), wd = walkAt(x, y + 1);
          const ox = fake ? 0 : (wl && !wr ? 0.4 : wr && !wl ? -0.4 : 0), oz = fake ? 0 : (wu && !wd ? 0.4 : wd && !wu ? -0.4 : 0);
          B.instance(rocks[i], M4(x + 0.5 + side + ox, -0.2, y + 0.5 + oz, hashXY(x, y, 9) * 6.28 + (fake ? 0.4 : 0), sxz, h / rockH[i], sxz), fake ? { tint: '#b4a890' } : { tint: ROCK_TINT, col: rockJit(x, y).c });
          farAdd(FAR_BOX, '#7a746a', x + 0.5, y + 0.5, 1.2, h, 1.2);
        } else if (!place && /_top$/.test(id) && !/stairs/.test(id) && zone.collision[y] && zone.collision[y][x] === '#'
          && !secretCells.has(`${x},${y}`) && (walkAt(x - 1, y) || walkAt(x + 1, y) || walkAt(x, y - 1) || walkAt(x, y + 1))) {
          // a plateau's rim with no face below it: the ground here is flat in 3D, so without rocks it looked like open
          // grass the hero could not walk on (Scott 2026-11-26, the Ridge's east edge). A low rock rim, kept in its tile.
          const i = Math.floor(hashXY(x, y, 3) * 3);
          const h = 0.9 + hashXY(x, y, 5) * 0.5;
          B.instance(rocks[i], M4(x + 0.5, -0.15, y + 0.5, hashXY(x, y, 9) * 6.28, 1.2 / rockW[i] * rockJit(x, y).s, h / rockH[i], 1.2 / rockW[i] * rockJit(x, y).s), { tint: ROCK_TINT, col: rockJit(x, y).c.clone().multiplyScalar(0.92) });
          farAdd(FAR_BOX, '#7a746a', x + 0.5, y + 0.5, 1, h, 1);
        } else if (/^ledge_/.test(id)) {
          const i = Math.floor(hashXY(x, y, 3) * 3);
          B.instance(rocks[i], M4(x + 0.5, -0.1, y + 0.7, hashXY(x, y, 9) * 6.28, 1.1, 0.5 / rockH[i], 0.7), { tint: ROCK_TINT, col: rockJit(x, y).c.clone().multiplyScalar(0.9) });
        }
      }
    }
    await step();

    // decor
    const placeModel = async (url, x, z, { h = null, s = 1, ry = 0, tint = null, tintMatch = null, merge = false, cast = true, y = 0, sy = null, xz = 1, small = false } = {}) => {
      const pr = await P(url);
      const bh = Math.max(0.05, pr.box.max.y - pr.box.min.y);
      const k = h ? h / bh : s;
      const m = M4(x, y - pr.box.min.y * k + (kit ? kit.h(x, z) : 0), z, ry, k * xz, sy != null ? sy * k : k, k * xz);
      if (merge && PHYS_GATE.on && /^props\/(Barrel|Barrel_Apples|Crate_Wooden|Bag)\.gltf$/.test(url)) { B.instance(pr, m, { tint }); (group.userData.physLoose || (group.userData.physLoose = [])).push({ url, pr, m4: m }); return; }   // phys lane
      if (merge) B.mergeModel(pr, m, { tint }); else B.instance(pr, m, { tint, tintMatch, cast, small });
    };
    const jobs = [];
    let n = 0;
    const decorN = (zone.decor || []).length;
    for (const d of zone.decor || []) {
      if (!inPart(d.x, d.y)) continue;
      const t = d.t;
      const meta = tiles[t] || null;
      const r = (s) => hashXY(d.x, d.y, s);
      // footprint box in tiles
      let fx0 = d.x, fz0 = d.y, fw = 1, fd = 1;
      if (meta && Array.isArray(meta.footprint) && Array.isArray(meta.footprint[0])) {
        const xs = meta.footprint.map((p) => p[0]), ys = meta.footprint.map((p) => p[1]);
        fx0 = d.x + Math.min(...xs); fz0 = d.y + Math.min(...ys); fw = Math.max(...xs) - Math.min(...xs) + 1; fd = Math.max(...ys) - Math.min(...ys) + 1;
      } else if (/bench|anvil|tree_willow/.test(t)) fw = 2; else if (/crates_barrels|hedge_flowers/.test(t)) fw = 3;
      const cx = fx0 + fw / 2, cz = fz0 + fd / 2;
      // realms2: Saffron Haven's deep dunes and the Hollow's walls of houses (code-built canopies), Saffron's domed houses
      if (zone.canopy === 'roofs' ? (d.deep || d.line) && t === 'tree_pine' : zone.canopy === 'dunes' && d.deep) {
        const dk = d.deep > 1 ? d.deep : 1, dunes = zone.canopy === 'dunes';
        const wk = (dunes ? 3.4 + r(5) * 1.6 : 2.3 + r(5) * 0.4) * dk, k = dunes ? 1.6 + r(4) * 1.8 : 3.2 + r(4) * 1.6;
        B.instance(r2CanopyProto(zone.canopy, Math.floor(r(1) * 3)), M4(d.x + 0.5, 0, d.y + 0.5, dunes ? r(3) * 0.6 : Math.floor(r(3) * 4) * Math.PI / 2, wk, k, wk));
        farAdd(FAR_CONE, dunes ? '#c8985a' : '#3a3a48', d.x + 0.5, d.y + 0.5, wk * 0.9, k, wk * 0.9);
      } else if (zone.style === 'saffron' && BUILDING[t]) {
        buildings.push(r2DomeHouse(B, fx0, fz0, fw, fd, bldSlot(), d.x * 7 + d.y));
        farAdd(FAR_BOX, '#e0c49a', cx, cz, fw, 2.6, fd);
      } else if (BUILDING[t]) {
        const sk = styleKit(zone);
        const def = sk && sk.house ? sk.house(t, BUILDING[t]) : BUILDING[t];
        const door = meta && meta.doorAt ? meta.doorAt[0] : Math.floor(fw / 2);
        const o = { town: townAt(d.x, d.y), bld: bldSlot(), tints: sk };
        const fd2 = def.solidTower ? Math.max(fd, 3) : fd;
        jobs.push(buildHouse(P, B, def, fx0, def.solidTower ? fz0 + fd - fd2 : fz0, fw, fd2, door, d.x * 7 + d.y, o).then((bb) => { buildings.push(bb); }));
        const hh = (def.floors || 1) * 2.6 * (o.town ? 0.85 : 1);
        farAdd(FAR_BOX, (sk && sk.farWall) || (def.style === 'brick' ? '#8a6a58' : '#c8b898'), cx, cz, fw, hh, fd2);
        farAdd(FAR_ROOF, (sk && sk.farRoof) || '#8a3a26', cx, cz, fw + 0.4, Math.min(fw, fd2) * 0.55, fd2 + 0.4, 0, hh);   // the roof
      } else if (t === 'town_gate') B.mergeGroup(townGate(fx0, d.y + 0.5, fw));
      else if (t === 'x1_barrow_door_closed') { if (!doorAt(zone, fx0, fz0, fw, fd)) B.mergeGroup(barrowMound(cx, cz, fw)); }   // an open door replaces it
      else if (t === 'well') B.mergeGroup(well(cx, cz));
      else if (t === 'lamp_post') { const lp = lampPost(d.x + 0.5, d.y + 0.5); B.mergeGroup(lp.g); lamp({ pos: lp.light, color: roots ? '#9fc4ff' : '#ffb35c', k: 1 }); }
      // trees (landscape pass, flora.js): inland pines 3.3 to 4.3 m with slim crowns, border pines taller; willows 4.6 to 5.2 m
      else if (t === 'tree_pine' && d.deep) {
        // deep: n: one crown standing for n x n trees (the sparse canopy of a big zone)
        const dk = d.deep > 1 ? d.deep : 1;
        const dm = treeDims(t, d.x, d.y, false), k = dm.h * (1.0 + r(4) * 0.25) * (dk > 1 ? 1.35 : 1), wk = dm.h * (0.85 + r(5) * 0.2) * dk;   // crown radius about 0.4 of the height
        const pr = roots ? rootCanopyProtos()[Math.floor(r(1) * 3)] : canopyProtos3()[Math.floor(r(1) * 3)];
        B.instance(pr, M4(d.x + 0.5, 0, d.y + 0.5, r(3) * 6.28, wk, roots ? k * 1.6 : k, wk));
        farAdd(FAR_CONE, roots ? '#3a2a1a' : '#2a4a20', d.x + 0.5, d.y + 0.5, wk * 0.9, roots ? k * 1.6 : k, wk * 0.9);
      }
      else if (t === 'tree_pine') { const dm = treeDims(t, d.x, d.y, edgeCell(zone, d.x, d.y)); jobs.push(placeModel((kit && kit.tree(t, d.x, d.y, edgeCell(zone, d.x, d.y), underAt(zone, d.x, d.y))) || tree.pine[Math.floor(r(1) * 5)], d.x + 0.5, d.y + 0.6, { h: dm.h, xz: dm.xz, ry: r(3) * 6.28 })); farAdd(FAR_CONE, '#2e5222', d.x + 0.5, d.y + 0.6, dm.h * 0.8, dm.h, dm.h * 0.8); }
      else if (t === 'tree_willow') { const dm = treeDims(t, d.x, d.y, edgeCell(zone, d.x, d.y)); jobs.push(placeModel('nature/TwistedTree_1.gltf', cx, d.y + 0.5, { h: dm.h, xz: dm.xz, ry: r(3) * 6.28, tint: '#d8f0b0', tintMatch: /Leaves/ })); farAdd(FAR_CONE, '#4a6a2a', cx, d.y + 0.5, dm.h * 1.1, dm.h, dm.h * 1.1); }
      else if (t === 'root_column' && d.line && roots) {
        // the root walls' tree line: the cheap code-built root mass (a twisted kit tree is about 1,400 triangles a piece)
        const hh = 5 + r(2) * 3, wk = 3.2 + r(5) * 1.6;
        B.instance(rootCanopyProtos()[Math.floor(r(1) * 3)], M4(cx, 0, d.y + 0.5, r(3) * 6.28, wk, hh, wk));
        farAdd(FAR_CONE, '#3a2a1a', cx, d.y + 0.5, wk * 0.8, hh, wk * 0.8);
      }
      else if (t === 'root_column') { const hh = roots ? 5.5 + r(2) * 2.5 : 5; jobs.push(placeModel('nature/TwistedTree_3.gltf', cx, d.y + 0.5, { h: hh, ry: r(3) * 6.28, ...(roots ? { tint: '#8a7a60' } : {}) })); farAdd(FAR_CONE, '#3a2a1a', cx, d.y + 0.5, 2.4, hh, 2.4); }
      else if (t === 'bush') jobs.push(placeModel(r(1) < 0.25 ? 'nature/Bush_Common_Flowers.gltf' : 'nature/Bush_Common.gltf', d.x + 0.5, d.y + 0.5, { h: 0.9 + r(2) * 0.5, ry: r(3) * 6.28 }));
      else if (/^x1_gorse/.test(t)) jobs.push(placeModel('nature/Bush_Common_Flowers.gltf', cx, d.y + 0.5, { h: 0.8 + r(2) * 0.4, ry: r(3) * 6.28, tint: '#c8b060' }));
      else if (t === 'hedge_flowers') for (let i = 0; i < 3; i++) jobs.push(placeModel('nature/Bush_Common_Flowers.gltf', d.x + 0.5 + i, d.y + 0.5, { h: 0.9, ry: r(i) * 6.28 }));
      else if (t === 'x1_boulder_a') { const i = Math.floor(r(1) * 3); jobs.push(placeModel(`nature/Rock_Medium_${i + 1}.gltf`, d.x + 0.5, d.y + 0.5, { h: 0.6 + r(2) * 0.6, ry: r(3) * 6.28, tint: roots ? '#5a5048' : zone.style === 'saffron' ? '#d8b088' : '#7a746a' })); }   // realms2: sandstone in Saffron
      else if (t === 'x1_blank_slab' && library) B.mergeGroup(bookcase(d.x + 0.5, d.y + 0.5, d.x * 31 + d.y));
      else if (/^x1_menhir|x1_blank_slab|prop_milestone/.test(t)) { const i = Math.floor(r(1) * 3); jobs.push(placeModel(`nature/Rock_Medium_${i + 1}.gltf`, d.x + 0.5, d.y + 0.5, { h: t === 'prop_milestone' ? 0.8 : 2.3, s: 1, ry: r(3) * 6.28, tint: '#7a766e' })); }
      else if (t === 'x1_cairn_moor') { for (let i = 0; i < 3; i++) jobs.push(placeModel(`nature/Pebble_Round_${i % 2 ? 3 : 1}.gltf`, d.x + 0.5, d.y + 0.5, { h: 0.4 - i * 0.08, y: i * 0.32, ry: i * 2, tint: '#8a8680' })); }
      else if (t === 'x1_fallen_oak') {
        const pr = await P('nature/DeadTree_1.gltf');
        const bh = pr.box.max.y - pr.box.min.y, k = (fw + 0.5) / bh;
        B.instance(pr, new THREE.Matrix4().compose(new THREE.Vector3(fx0 + 0.2, 0.3, d.y + 0.5), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -Math.PI / 2)), new THREE.Vector3(k, k, k)));
      }
      else if (t === 'bench') jobs.push(placeModel('props/Bench.gltf', cx, d.y + 0.5, { s: 1, ry: 0, merge: true }));
      else if (t === 'anvil') jobs.push(placeModel('props/Anvil.gltf', cx, d.y + 0.5, { h: 0.8, merge: true }));
      else if (t === 'barrel') jobs.push(placeModel('props/Barrel.gltf', d.x + 0.5, d.y + 0.5, { h: 1.0, ry: r(3) * 6, merge: true }));
      else if (t === 'crate') jobs.push(placeModel('props/Crate_Wooden.gltf', d.x + 0.5, d.y + 0.5, { h: 0.8, ry: r(3), merge: true }));
      else if (t === 'crates_barrels') { jobs.push(placeModel('props/Barrel.gltf', d.x + 0.5, d.y + 0.5, { h: 1.0, merge: true })); jobs.push(placeModel('props/Crate_Wooden.gltf', d.x + 1.5, d.y + 0.5, { h: 0.8, ry: 0.4, merge: true })); jobs.push(placeModel('props/Barrel_Apples.gltf', d.x + 2.5, d.y + 0.5, { h: 1.0, merge: true })); }
      else if (t === 'x1_sack_stack') jobs.push(placeModel('props/Bag.gltf', d.x + 0.5, d.y + 0.5, { h: 0.7, ry: r(2) * 6, merge: true }));
      else if (/^market_stall/.test(t)) jobs.push(placeModel(t === 'market_stall_fruit' ? 'props/Stall_Cart_Empty.gltf' : 'props/Stall_Empty.gltf', cx, d.y + 0.5, { h: 2.4, merge: true }));
      else if (/^signboard|^signpost/.test(t)) B.mergeGroup(post(d.x + 0.5, d.y + 0.5, 1.6, true));
      else if (t === 'x1_haybale') B.mergeGroup(hay(d.x + 0.5, d.y + 0.5, 'bale'));
      else if (/^x1_haystack/.test(t)) B.mergeGroup(hay(cx, d.y + 0.5, 'stack'));
      else if (/^x1_trough/.test(t)) B.mergeGroup(zone.style === 'mill' && t === 'x1_trough' && dress.mill ? dress.mill.millTrough(cx, d.y + 0.5) : trough(cx, d.y + 0.5, t === 'x1_trough'));   // cap 35: the mill's own trough (the plain box read as a dark block)
      else if (t === 'x1_hearth') { B.mergeGroup(hearth(cx, d.y + 0.5)); lamp({ pos: new THREE.Vector3(cx, 0.8, d.y + 0.5), color: '#ff9a40', k: 1.3, fire: true }); }
      else if (/^x1_chimepost/.test(t)) B.mergeGroup(chimePost(d.x + 0.5, d.y + 0.5));
      else if (/chain/.test(t)) B.mergeGroup(chainGate(cx, d.y + 0.5, fw));
      else if (t === 'x1_scarecrow') B.mergeGroup(scarecrow(d.x + 0.5, d.y + 0.5));
      else if (t === 'x1_roots_stile') jobs.push(placeModel('nature/TwistedTree_3.gltf', cx, d.y + 0.5, { h: 2.5, ry: 1 }));
      else if (/^(kt|ss)_/.test(t)) { const s2 = dress.terrace && dress.terrace.stage2Decor(t, d); if (s2) { B.mergeGroup(s2.g); for (const l of s2.lights || []) lamp(l); } }   // cap 40 (terrace3d.js)
      else if (/^lf_/.test(t)) { const s3 = dress.lampfall && dress.lampfall.stage3Decor(t, d); if (s3) { B.mergeGroup(s3.g); for (const l of s3.lights || []) lamp(l); } }   // cap 45 (lampfall3d.js)
      else if (/^sc_/.test(t)) { const s4 = dress.scriptorium && dress.scriptorium.scriptoriumDecor(t, d); if (s4) { B.mergeGroup(s4.g); for (const l of s4.lights || []) lamp(l); } }   // s4dun (scriptorium3d.js)
      else if (/^fm_/.test(t)) { const s4 = dress.margin && dress.margin.marginDecor(t, d); if (s4) { B.mergeGroup(s4.g); for (const l of s4.lights || []) lamp(l); } }   // cap 50 (margin3d.js; the live fm_sketch_* return null)
      if (++n % 20 === 0) { await Promise.all(jobs.splice(0)); await step(); if (pi === 0) report(0.35 + 0.3 * n / Math.max(1, decorN)); }
    }
    await Promise.all(jobs.splice(0));
    // dungeon and cave props (dungeon_plan.js), and the world's doors into them (the first part: few, and by the roads)
    if (pi === 0) {
      if (place) { const glow = await dressPlace(L, P, B, zone, plan, myLamps); for (const l of myLamps) if (!lamps.includes(l)) lamps.push(l); if (glow) group.add(glow); await step(); }
      if (place && DN) DN.denseDungeon({ zone, quality, group });   // density: rubble and bones along the walls (HD, desktop)
      if (zone.doors && zone.doors.length) { const dl = []; await buildDoorMouths(P, B, zone, dl); for (const l of dl) lamp(l); await step(); }
      report(0.7);
      // secrets: a waterfall curtain across its passage (from the cliff top down to the water), and a twinkle at every hint
      const sparks = [];
      for (const s of zone.secrets || []) {
        if (s.kind === 'waterfall' && wplan) continue;   // the water kit builds this falls (below)
        if (s.kind === 'waterfall') {
          const xs = s.passage.map((p) => p[0]), ys = s.passage.map((p) => p[1]);
          const x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, y0 = Math.min(...ys), y1 = Math.max(...ys) + 1;
          const w = x1 - x0 - 0.1, hgt = 2.7;
          for (const [z, k] of [[y1 + 0.05, 1], [(y0 + y1) / 2, 0.8]]) {
            const geo = new THREE.PlaneGeometry(w, hgt, 1, 1);
            geo.translate((x0 + x1) / 2, hgt / 2 - 0.05, z);
            const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w * 0.5, uv.getY(i) * k);
            const m = new THREE.Mesh(geo, FALL_MAT); m.renderOrder = 2; group.add(m);
          }
          sparks.push(new THREE.Vector3((x0 + x1) / 2, 0.25, y1 + 0.3));   // the spray at its foot
        }
        if (s.hint) sparks.push(new THREE.Vector3(s.hint[0] + 0.5, 0.9, s.hint[1] + 0.35));
      }
      if (wplan) {
        for (const s of zone.secrets || []) if (s.kind === 'waterfall' && s.hint) sparks.push(new THREE.Vector3(s.hint[0] + 0.5, 0.9, s.hint[1] + 0.35));
        let rs = 0x2a17; const rnd = () => { rs = (rs * 1103515245 + 12345) & 0x7fffffff; return rs / 0x7fffffff; };
        buildFalls(group, wplan.falls, wkit.tier, rnd);
      }
      if (sparks.length) { const pts = new THREE.Points(new THREE.BufferGeometry().setFromPoints(sparks), SPARK); pts.renderOrder = 3; group.add(pts); }
    }
    // lantern posts (the respawn lanterns) are lamp posts too
    for (const ln of zone.lanterns || []) {
      if (!ln.post || !inPart(ln.post[0], ln.post[1])) continue;
      const lp = lampPost(ln.post[0] + 0.5, ln.post[1] + 0.5); B.mergeGroup(lp.g); lamp({ pos: lp.light, color: roots ? '#bcd8ff' : '#ffc46b', k: 1.2 });
    }
    // a start-realm square's stalls, carts, barrels, lamps (ground_kit.js). squaresolid: they are solid in the map, so
    // with no kit (Low quality, phones) they are drawn too, lighter (dressSquareLite)
    if (pi === 0) { if (kit) kit.dress(B, lamp); else dressSquareLite(zone, terr, tilesDb, B); }
    // small ground dressing: flowers, tufts, tall grass (desktop quality only)
    if (quality.grass) {
      for (const o of zone.overlays || []) {
        if (!inPart(o.x, o.y)) continue;
        if (/^(flowers|hydrangea)/.test(o.t)) jobs.push(placeModel(hashXY(o.x, o.y) < 0.5 ? 'nature/Flower_3_Group.gltf' : 'nature/Flower_4_Group.gltf', o.x + 0.5, o.y + 0.5, { h: 0.35, ry: hashXY(o.x, o.y, 2) * 6, cast: false, small: true }));
        else if (/^tuft|^pebbles/.test(o.t)) jobs.push(placeModel(/^tuft/.test(o.t) ? 'nature/Grass_Common_Short.gltf' : 'nature/Pebble_Round_3.gltf', o.x + 0.5, o.y + 0.5, { h: /^tuft/.test(o.t) ? 0.35 : 0.12, ry: hashXY(o.x, o.y, 2) * 6, cast: false, small: true }));
      }
      for (let y = 0; y < H; y++) {
        if (!inPart.row(y)) continue;
        for (let x = 0; x < W; x++) {
          const t = terr[y][x];
          if (!(t === 'tallgrass' || t === 'x1_heath' || t === 'x1_bracken') || hashXY(x, y, 11) < 0.35 || !inPart(x, y)) continue;
          const tint = t === 'x1_heath' ? '#b090a0' : t === 'x1_bracken' ? '#c09050' : roots ? '#90b0a0' : null;
          jobs.push(placeModel('nature/Grass_Wispy_Tall.gltf', x + hashXY(x, y, 12), y + hashXY(x, y, 13), { h: 0.5 + hashXY(x, y, 14) * 0.3, ry: hashXY(x, y, 15) * 6, tint, cast: false, small: true }));
        }
        if (jobs.length > 400) { await Promise.all(jobs.splice(0)); await step(); }
      }
      await Promise.all(jobs.splice(0));
    }
    await step();
    if (!place) busy = await dressGround({ zone, terr, legendAt, W, H, P, B, quality, step, isTerrain, inPart: big ? inPart : null, busy0: busy, gy: kit ? kit.h : null });
    if (!place && kit && kit.hd && DN) await DN.denseZoneProps({ zone, terr, tilesDb, quality, kit, P, B, placeModel, lamp, inPart: big ? inPart : null, step });   // density: the scatter's props
    if (pi === 0) report(0.8);
    await step();
    const fin = await B.finish(step);
    for (const c of fin.cells) cells.push(c);
    // the far version of each cell this part touched: one merged mesh, no shadow
    for (const [k, geos] of farGeo) {
      let geo = null;
      try { geo = mergeGeometries(geos, false); } catch { geo = null; }
      for (const g of geos) g.dispose();
      if (!geo) continue;
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, FAR_MAT); m.name = `far:${k}`; m.visible = false; m.castShadow = false; m.receiveShadow = false;
      group.add(m);
      const [i, j] = k.split(',').map(Number);
      fars.push({ m, key: k, x: (i + 0.5) * CH, z: (j + 0.5) * CH, r: geo.boundingSphere.radius + Math.hypot(geo.boundingSphere.center.x - (i + 0.5) * CH, geo.boundingSphere.center.z - (j + 0.5) * CH) });
      if (fars.length % 8 === 0) await step();
    }
    // lamp halos: additive points (one draw call for every lamp, one for every fire), brightened at night by the renderer
    for (const [fire, wall] of [[false, false], [true, false], [true, true]]) {
      const ls = myLamps.filter((l) => !!l.fire === fire && !!l.wall === wall);
      if (!ls.length) continue;
      const m = new THREE.PointsMaterial({ map: radial('rgba(255,225,170,1)', 'rgba(255,170,70,0.35)'), color: roots ? '#a8c8ff' : '#ffb35c', size: fire ? 2.0 : 1.3, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: haloMats.length ? haloMats[0].opacity : 0 });
      if (wall) cutMat(m, 'hide');           // a torch on a wall cut away sinks with it (dungeon3d.js)
      const geo = new THREE.BufferGeometry().setFromPoints(ls.map((l) => l.pos));
      const pts = new THREE.Points(geo, m); pts.renderOrder = 3; group.add(pts); haloMats.push(m);
    }
    stats.parts++; stats.partMs.push(Math.round(performance.now() - t0));
    return fin.calls;
  }

  let calls = await buildPart(0);
  report(0.95);
  const halo = { set opacity(v) { for (const m of haloMats) m.opacity = v; } };
  let lastCull = null;
  const z = {
    group, lamps, halo, calls, buildings, town, place, kind: zone.kind || null, stats, done: radii.length === 1, more: null, kit, groundY: place ? (kit ? kit.h : null) : deckGround(zone, kit ? kit.h : null),
    /** Show only the cells within r m of (x, z) (ground, water and halos always draw); past r and within farR, the
     *  cell's far version. Small props are off past SMALL_R. Returns the full cells shown.
     *  lod (horizon camera only, lod_kit.js horizonLod): small props and far tree bark by distance from the camera. */
    cull(x, zz, r, farR = 0, lod = null, dress = 1) {   // dress (speed lane, Quality steps): under 1 the small props' reach shrinks
      let n = 0, nf = 0;
      if (kit) kit.cull(x, zz);       // the ground kit's grass round the focus
      for (const c of cells) {
        const d = Math.hypot(x - c.x, zz - c.z);
        c.g.visible = d - c.r < r;
        if (c.lodOn && !lod) unLodCell(c);
        if (!c.g.visible) continue;
        n++;
        if (lod) { lodCell(c, lod); continue; }
        const sm = d - 24 < SMALL_R * dress;
        if (sm !== c.smallOn) { c.smallOn = sm; for (const m of c.small) m.visible = sm; }
      }
      for (const f of fars) {
        const d = Math.hypot(x - f.x, zz - f.z);
        f.m.visible = farR > r && d - f.r >= r - 8 && d - f.r < farR;
        if (f.m.visible) nf++;
      }
      lastCull = { cells: n, far: nf };
      return n;
    },
    get lastCull() { return lastCull; },
    dispose() {
      cancelled = true;
      for (const bb of buildings) setBuildingFade(bb.id, 0);
      group.traverse((m) => { if (((m.isMesh && !m.isInstancedMesh) || m.isPoints) && m.geometry) m.geometry.dispose(); });
      group.traverse((m) => { if (m.isInstancedMesh && m.userData.lowGeo) disposeLowCopy(m.geometry); });   // look1: only its own lrBld buffer
      group.traverse((m) => { if (m.userData.lrGhostView) disposeLowCopy(m.userData.lrGhostView); });   // look4: a ghost's view (see_ghost.js), only its own mark
      gtex.color.dispose(); gtex.weights.dispose(); apronMap.dispose(); if (waterTex) waterTex.dispose(); if (wplan) wplan.tex.dispose(); if (wkit && wkit.hd) wkit.hd.occ.dispose(); if (kit) kit.dispose();
    },
  };
  if (radii.length > 1) {
    z.more = (async () => {
      for (let pi = 1; pi < radii.length; pi++) z.calls = (calls += await buildPart(pi));
      z.done = true;
      return z;
    })().catch((e) => { if (!cancelled) throw e; return z; });
  }
  return z;
}
