// HD material layer (lane gfxmat, 2026-12-24). Loaded ONLY when gfxHD() is on (gfx_flag.js): renderer3d.js imports this
// file dynamically behind the flag, so with the flag off nothing here is fetched, compiled or run.
//
//   const hd = createMaterialsHD({ renderer, scene, base: 'assets3d/tex_hd/' })   async manifest, textures stream in
//   hd.tick(now)       once per frame: every half second it walks the scene and upgrades materials it has not seen
//   hd.apply(root)     upgrade one object tree now (also done for everything passed to renderer.compile / compileAsync,
//                      so zones built in the background are upgraded before their shaders are compiled)
//   hd.dev             counts by set and mode, textures loaded, bytes, the size in use (drivers, notes)
//   classifyMaterial(mat, ctx)   the pure rule table (node tests)
//
// The texture sets are made by our own tool, tools/texforge (procedural, tileable, assets3d/tex_hd/manifest.json).
// How a material is upgraded (always in place: the same material object, so every reference the game holds, fades,
// re-dyes, the cutaway's ghosts, stealth opacity, keeps working):
//   tri     the set replaces the surface: base colour, normal, roughness, AO and metal sampled tri-planar (world space for
//           scenery, the mesh's own space for anything that moves), so no UVs are needed and the scale is real metres.
//           The material's own colour (and its old map's mean colour) tints the set, so the art keeps its palette.
//   detail  the material keeps its own maps (a kit's trim sheet, a body's skin texture) and gets the set's fine relief,
//           roughness and cavity on top (skinned meshes: a screen-space bump from the set's height, no tangent frame).
//   uv      kit textures that are tiles themselves (the round roof tiles): the set's maps on the mesh's UVs.
//   phys    gear metals, gems and capes turn MeshPhysicalMaterial in place (clearcoat on metal and gems, sheen on cloth).
// Never touched: the ground and its splat shader (lane gfxworld), water, glass, glows, leaves, hair, eyes, sky, post.
import * as THREE from '../vendor/three/three.module.min.js';

// ---------------------------------------------------------------- the rule table (pure)
// A rule: { set, mode: 'tri' | 'detail' | 'uv', ns (normal strength), ao, alb (detail albedo mix), rmix, rep (uv repeat),
//           phys: { clearcoat, clearcoatRoughness, sheen, sheenRoughness, ior } }
const SKIP = /WindowGlass|window|glass|lamp|flame|ember|glow|eye|hole|puddle|water|tide|ink|fog|cone|spark|fire|coal|halo|ghost|shade|sky|far\b|^far|cloud|ring|loot|beam|telegraph|leaf|leaves|flower|grass|mushroom|hair|beard|lr_ground|^lr_hd_|apron|canopy|r2sand|wash|skirt|mote|glint|wax|drip|wet|paper|page|names|ruled|lancet|feather|red_ink|hand\b|warm|cold/i;
const NAMED = [
  [/Regular|Superhero|SuperHero/, { set: 'skin', mode: 'detail', ns: 0.7, ao: 0.15, alb: 0.12, rmix: 0.5 }],
  [/MI_Peasant|MI_Ranger/, { set: 'cloth_linen', mode: 'detail', ns: 0.8, ao: 0.3, alb: 0.2, rmix: 0.4 }],
  [/Plaster/i, { set: 'plaster', mode: 'tri', ns: 1, ao: 0.55, kit: true }],
  // the kit's modelled roof keeps its own painted tiles (with moss) and gets clay grain only: a roof_tile set laid on
  // its UVs did not follow the modelled rows (looked at, town stills 2026-12-25: chunky offset tiles, black gaps)
  [/RoundTiles/, { set: 'plaster', mode: 'detail', ns: 0.7, ao: 0.35, alb: 0.15, rmix: 0.5 }],
  [/wellroof|roof/i, { set: 'roof_tile', mode: 'tri', ns: 1, ao: 0.6, kit: true, dset: 'plaster' }],
  [/UnevenBrick|RockTrim|^dg_brick$|^dg_trim$/, { set: 'stone', mode: 'detail', ns: 0.85, ao: 0.4, alb: 0.3, rmix: 0.5 }],
  [/Brick/i, { set: 'brick', mode: 'tri', ns: 1, ao: 0.5, dset: 'stone' }],
  [/WoodTrim|Trim_Furniture|Trim_Props/, { set: 'wood', mode: 'detail', ns: 0.8, ao: 0.3, alb: 0.25, rmix: 0.5 }],
  [/Trim_Metal|MetalOrnaments/, { set: 'iron', mode: 'detail', ns: 0.7, ao: 0.3, alb: 0.2, rmix: 0.6 }],
  [/Trim_Cloth|Banner/, { set: 'cloth_linen', mode: 'detail', ns: 0.8, ao: 0.3, alb: 0.2, rmix: 0.4 }],
  [/Bark/, { set: 'bark', mode: 'detail', ns: 1, ao: 0.5, alb: 0.35, rmix: 0.5 }],
  [/PathRocks|^Rocks|^dg_cave$/, { set: 'stone', mode: 'detail', ns: 0.9, ao: 0.45, alb: 0.35, rmix: 0.5 }],
  [/iron|grate/i, { set: 'iron', mode: 'tri', ns: 1, ao: 0.5 }],
  [/brass|gold|paid/i, { set: 'gold', mode: 'tri', ns: 1, ao: 0.4 }],
  [/steel/i, { set: 'steel', mode: 'tri', ns: 1, ao: 0.3 }],
  [/stone|rock|crag|cliff|well|pebble|drystone/i, { set: 'stone', mode: 'tri', ns: 1, ao: 0.6 }],
  [/plank|deck|boat|door|crate|barrel/i, { set: 'planks', mode: 'tri', ns: 1, ao: 0.55, dset: 'wood' }],
  [/wood|frame|stem/i, { set: 'wood', mode: 'tri', ns: 1, ao: 0.5 }],
  [/cloth|linen|yard_cloth|r2_linen|banner|flag/i, { set: 'cloth_linen', mode: 'tri', ns: 1, ao: 0.35 }],
  [/turf|moss/i, { set: 'grass_ground', mode: 'tri', ns: 1, ao: 0.5 }],
  [/leather/i, { set: 'leather', mode: 'tri', ns: 1, ao: 0.35 }],
  [/bone/i, { set: 'plaster', mode: 'tri', ns: 0.6, ao: 0.5 }],
];
const PHYS_METAL = { steel: { clearcoat: 0.25, clearcoatRoughness: 0.18 }, gold: { clearcoat: 0.6, clearcoatRoughness: 0.08 }, iron: { clearcoat: 0.0 } };
const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/** Which set and mode a material gets, or null (left alone). ctx: { skinned, onActor }. Pure: reads plain fields only. */
export function classifyMaterial(mat, ctx = {}) {
  if (!mat || !mat.isMeshStandardMaterial) return null;              // basic, lambert, shader, points, sprites: never
  if (mat.userData && (mat.userData.outfit || mat.userData.U || mat.userData.hdSkip)) return null;   // outfit shader, the ground
  if (mat.transparent || mat.opacity < 1 || mat.alphaTest > 0 || mat.alphaMap || mat.transmission > 0) return null;
  const name = mat.name || '';
  const emis = mat.emissive ? Math.max(mat.emissive.r, mat.emissive.g, mat.emissive.b) * (mat.emissiveIntensity ?? 1) : 0;
  // gems: small bright stones on gear (an emissive, smooth, non-metal material on an actor)
  if (ctx.onActor && emis > 0.02 && emis < 1.2 && (mat.metalness || 0) < 0.3 && (mat.roughness ?? 1) <= 0.4 && !mat.map) {
    return { set: null, mode: 'phys', phys: { clearcoat: 1, clearcoatRoughness: 0.04, ior: 1.75, specularIntensity: 1 } };
  }
  if (emis > 0.3) return null;                                        // glows stay as they are
  if (name && SKIP.test(name)) return null;
  for (const [re, rule] of NAMED) {
    if (!re.test(name)) continue;
    // a named surface that already has its own texture keeps it (detail) unless the rule is for its kit texture
    // (a set with a strong pattern of its own, bricks, boards, then lends its pattern-free sibling, dset: no double bricks)
    if (rule.mode === 'tri' && !rule.kit && mat.map && !(mat.map.userData && mat.map.userData.lrKind)) return withPhys({ ...rule, set: rule.dset || rule.set, mode: 'detail', ns: 0.8, ao: 0.35, alb: 0.25, rmix: 0.5 }, ctx);
    if (rule.mode === 'uv' && !mat.map) return { ...rule, mode: 'tri', ns: 1, ao: 0.6 };
    return withPhys({ ...rule }, ctx);
  }
  // code-built pieces with no name: the canvas textures (textures.js tags them), then metals by colour
  const kind = mat.map && mat.map.userData ? mat.map.userData.lrKind : null;
  if (kind === 'wood') return withPhys({ set: 'wood', mode: 'tri', ns: 1, ao: 0.5 }, ctx);
  if (kind === 'leather') return withPhys({ set: 'leather', mode: 'tri', ns: 1, ao: 0.35 }, ctx);
  if (kind === 'wool') return withPhys({ set: 'cloth_wool', mode: 'detail', ns: 1, ao: 0.35, alb: 0.3, rmix: 0.6, sheen: true }, ctx);
  if (mat.map) return null;
  if ((mat.metalness || 0) >= 0.5) {
    const c = mat.color, L = lum(c), sat = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
    let set = 'steel';
    if (c.r > c.b * 1.6 && sat > 0.15) set = 'gold';                  // gold, bronze, brass (the colour tints it)
    else if (L < 0.05) set = 'iron';                                   // dark iron fittings
    return withPhys({ set, mode: 'tri', ns: 1, ao: 0.35 }, ctx);
  }
  if (mat.flatShading && (mat.roughness ?? 1) >= 0.9 && !mat.vertexColors) return withPhys({ set: 'stone', mode: 'tri', ns: 1, ao: 0.6 }, ctx);   // code-built stones
  return null;
}
function withPhys(rule, ctx) {
  if (!ctx.onActor) return rule;
  if (PHYS_METAL[rule.set] && PHYS_METAL[rule.set].clearcoat > 0) rule.phys = { ...PHYS_METAL[rule.set] };
  if (rule.sheen || /^cloth/.test(rule.set || '')) rule.phys = { sheen: 1, sheenRoughness: 0.55 };
  return rule;
}

// ---------------------------------------------------------------- the shader layer
const VERT_PARS = '\nvarying vec3 vHdP; varying vec3 vHdN; varying vec3 vHdX; varying vec3 vHdY; varying vec3 vHdZ;\n';
const vertMain = (world) => `
  { mat4 hdM = modelMatrix;
  #ifdef USE_INSTANCING
    hdM = hdM * instanceMatrix;
  #endif
    ${world ? 'vHdP = (hdM * vec4(position, 1.0)).xyz; vHdN = normalize(mat3(hdM) * normal); mat3 hdV = mat3(viewMatrix);'
    : 'vHdP = position; vHdN = normal; mat3 hdV = mat3(viewMatrix * hdM);'}
    vHdX = hdV[0]; vHdY = hdV[1]; vHdZ = hdV[2]; }`;
const FRAG_PARS = `
uniform sampler2D hdC; uniform sampler2D hdN; uniform sampler2D hdO; uniform sampler2D hdH;
uniform float hdScale; uniform vec3 hdTint; uniform float hdNs; uniform vec4 hdK; uniform float hdRm; uniform float hdDepth;
varying vec3 vHdP; varying vec3 vHdN; varying vec3 vHdX; varying vec3 vHdY; varying vec3 vHdZ;
vec3 hdW; vec2 hdUX; vec2 hdUY; vec2 hdUZ; vec4 hdC4; vec4 hdO4;
vec4 hdTri(sampler2D t) { return texture2D(t, hdUX) * hdW.x + texture2D(t, hdUY) * hdW.y + texture2D(t, hdUZ) * hdW.z; }
void hdSetup() {
  vec3 n = normalize(vHdN);
  hdW = pow(abs(n), vec3(4.0)); hdW /= (hdW.x + hdW.y + hdW.z + 1e-5);
  vec3 p = vHdP * hdScale;
  hdUX = p.zy; hdUY = p.xz; hdUZ = p.xy;
  hdC4 = hdTri(hdC); hdO4 = hdTri(hdO);
}
vec3 hdTriNormal() {
  vec3 n = normalize(vHdN);
  vec3 tx = texture2D(hdN, hdUX).xyz * 2.0 - 1.0, ty = texture2D(hdN, hdUY).xyz * 2.0 - 1.0, tz = texture2D(hdN, hdUZ).xyz * 2.0 - 1.0;
  tx = vec3(tx.xy + n.zy, abs(tx.z) * n.x); ty = vec3(ty.xy + n.xz, abs(ty.z) * n.y); tz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
  vec3 nd = normalize(tx.zyx * hdW.x + ty.xzy * hdW.y + tz.xyz * hdW.z);
  mat3 hdV = mat3(vHdX, vHdY, vHdZ);
  return normalize(hdV * nd) - normalize(hdV * n);
}
vec3 hdBump(vec3 surf_pos, vec3 surf_norm, float faceDir) {
  float h = hdTri(hdH).r * hdDepth;
  vec3 dpx = dFdx(surf_pos), dpy = dFdy(surf_pos);
  vec2 dHdxy = vec2(dFdx(h) / max(length(dpx), 1e-6), dFdy(h) / max(length(dpy), 1e-6)) * hdNs;
  vec3 vSigmaX = normalize(dpx), vSigmaY = normalize(dpy);
  vec3 R1 = cross(vSigmaY, surf_norm), R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}`;
// colour: tri replaces the material's own map (tinted by hdTint), detail mixes the set's albedo variation in
const COLOR_TRI = `
  diffuseColor.rgb *= hdTint * hdC4.rgb;
  diffuseColor.rgb *= mix(1.0, hdO4.r, hdK.x * 0.6);`;
const COLOR_DETAIL = `
  diffuseColor.rgb *= mix(vec3(1.0), hdC4.rgb * hdTint, hdK.z);
  diffuseColor.rgb *= mix(1.0, hdO4.r, hdK.x * 0.6);`;
const ROUGH_TRI = `
  roughnessFactor = clamp(hdO4.g * hdK.y, 0.04, 1.0);`;
const ROUGH_DETAIL = `
  roughnessFactor = clamp(roughnessFactor * mix(1.0, hdO4.g / max(hdRm, 0.05), hdK.y), 0.04, 1.0);`;
const METAL = `
  metalnessFactor = mix(max(metalnessFactor, hdO4.b), metalnessFactor * hdO4.b, hdK.w);`;
const NORMAL_TRI = `
  normal = normalize(normal + hdTriNormal() * hdNs);`;
const NORMAL_BUMP = `
  normal = hdBump(-vViewPosition, normal, faceDirection);`;
const AO = `
  { float hdA = mix(1.0, hdO4.r, hdK.x); reflectedLight.indirectDiffuse *= hdA; reflectedLight.indirectSpecular *= hdA; }`;

const patched = new WeakSet();
/** Add the layer to a material's shader, keeping every hook it already has (cutaway, dungeon cut, dye, ...). */
export function patchShader(mat, U, { mode, world, bump }) {
  const prev = mat.onBeforeCompile;
  const own = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey');
  const prevKey = own ? mat.customProgramCacheKey.bind(mat) : (prev && prev !== THREE.Material.prototype.onBeforeCompile ? () => prev.toString() : () => '');
  const variant = `|lr_hd_${mode}${world ? 'W' : 'O'}${bump ? 'B' : 'N'}`;
  mat.onBeforeCompile = function (sh, r) {
    if (prev) prev.call(this, sh, r);
    Object.assign(sh.uniforms, U);
    if (sh.fragmentShader.includes('hdSetup')) return;
    const tri = mode === 'tri';
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + VERT_PARS)
      .replace('#include <project_vertex>', '#include <project_vertex>' + vertMain(world));
    let f = sh.fragmentShader.replace('#include <common>', '#include <common>' + FRAG_PARS).replace(/void main\(\) \{/, 'void main() {\n  hdSetup();');
    f = tri ? f.replace('#include <map_fragment>', COLOR_TRI) : f.replace('#include <map_fragment>', '#include <map_fragment>' + COLOR_DETAIL);
    f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>' + (tri ? ROUGH_TRI : ROUGH_DETAIL))
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>' + (tri ? METAL : ''))
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + (bump ? NORMAL_BUMP : NORMAL_TRI))
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>' + AO);
    sh.fragmentShader = f;
  };
  const key = () => prevKey() + variant;
  mat.customProgramCacheKey = key;
  // a clone made earlier that still uses three's default key (onBeforeCompile.toString(), see_ghost.js twins) must not
  // see the same text for every variant of this hook: the hook's text is its key. Guarded: an earlier hook's key that
  // is three's default bound to this material (zone3d.js seeThrough, dungeon3d.js cut) reads mat.onBeforeCompile
  // .toString() again, which without the guard calls this key forever (2026-12-24: a stack overflow in compile made
  // the 3D renderer fall back to 2D with the HD flag on). Inside the loop the hook answers with its own source text.
  const hook = mat.onBeforeCompile;
  let busy = false;
  hook.toString = () => {
    if (busy) return Function.prototype.toString.call(hook);
    busy = true;
    try { return key(); } finally { busy = false; }
  };
  mat.needsUpdate = true;
}

/** Turn a MeshStandardMaterial into a MeshPhysicalMaterial in place (same object: every reference stays valid). */
function toPhysical(mat, p) {
  if (!mat.isMeshPhysicalMaterial) {
    const tmp = new THREE.MeshPhysicalMaterial();
    for (const k of Object.keys(tmp)) if (!(k in mat) || k === 'type' || k === 'isMeshPhysicalMaterial') mat[k] = tmp[k];
    Object.setPrototypeOf(mat, THREE.MeshPhysicalMaterial.prototype);
    mat.type = 'MeshPhysicalMaterial';
    mat.defines = { ...(mat.defines || {}), STANDARD: '', PHYSICAL: '' };
    tmp.dispose();
  }
  if (p.clearcoat != null) { mat.clearcoat = p.clearcoat; mat.clearcoatRoughness = p.clearcoatRoughness ?? 0.1; }
  if (p.sheen != null) {
    // the sheen takes the cloth's own colour, never white: a textured garment (an atlas: mat.color is white) gets its
    // texture's mean colour and a weaker sheen, else a dark coat turns pale grey under a top-down camera (looked at,
    // town stills 2026-12-25: every MI_Peasant / MI_Ranger NPC came out washed white)
    const m0 = mat.map ? meanColor(mat.map) : null;
    const base = mat.color.clone();
    if (m0) base.multiply(m0);
    else if (mat.map) base.multiplyScalar(0.25);   // image not in yet: a dim neutral sheen, never a white one
    mat.sheen = p.sheen * (mat.map ? 0.4 : 1);
    mat.sheenRoughness = p.sheenRoughness ?? 0.5;
    mat.sheenColor.copy(base).lerp(new THREE.Color(1, 1, 1), mat.map ? 0 : 0.1);
  }
  if (p.ior != null) mat.ior = p.ior;
  if (p.specularIntensity != null) mat.specularIntensity = p.specularIntensity;
  mat.needsUpdate = true;
}

// mean colour of a texture's image (linear), for the tint that keeps a surface's palette
const meanCache = new WeakMap();
function meanColor(tex) {
  const img = tex && tex.image;
  if (!img) return null;
  if (meanCache.has(img)) return meanCache.get(img);
  let out = null;
  try {
    const c = document.createElement('canvas'); c.width = c.height = 8;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, 8, 8);
    const d = g.getImageData(0, 0, 8, 8).data;
    let r = 0, gg = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4;
    out = new THREE.Color().setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace);
  } catch (e) { out = null; }
  meanCache.set(img, out);
  return out;
}

/** The size to load: 2K on a strong desktop GPU, 1K otherwise; ?gfxtex=1k|2k pins it. */
export function pickSize(gpu = '', { touch = false, maxTex = 4096, q = null } = {}) {
  if (q === '1k') return 1024;
  if (q === '2k') return 2048;
  if (touch || maxTex < 8192) return 1024;
  return /nvidia|geforce|rtx|gtx|radeon rx|amd/i.test(gpu) && !/intel|uhd|iris|mali|adreno|apple/i.test(gpu) ? 2048 : 1024;
}

export function createMaterialsHD({ renderer, scene, base = 'assets3d/tex_hd/', size = null } = {}) {
  const dev = { ready: false, size: 0, sets: {}, cc0: {}, modes: {}, materials: 0, phys: 0, requested: 0, textures: 0, bytes: 0, failed: [], skipped: 0 };
  let man = null;
  const texLoader = new THREE.TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4);
  const setTex = new Map();      // set name -> { c, n, o, h } (placeholders until the images arrive)
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('gfxtex') : null;
  // ?gfxhdoff=phys,shader,compile,walk,outfit turns parts of the layer off (drivers: find which part a problem is in)
  const off = new Set(((typeof location !== 'undefined' && new URLSearchParams(location.search).get('gfxhdoff')) || '').split(','));
  dev.errors = [];
  const srcPick = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('gfxsrc') : null;
  const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const N = size || pickSize((renderer.userData && renderer.userData.gpu) || '', { touch, maxTex: renderer.capabilities.maxTextureSize, q });
  dev.size = N;

  const flat = (r, g, b, srgb = false) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  const FLAT_N = flat(128, 128, 255), FLAT_O = flat(255, 180, 0), FLAT_H = flat(128, 128, 128);
  // Until an image arrives its uniforms hold a flat stand-in (the set's mean colour, a flat normal); on load every
  // uniform that waits for it is pointed at the real texture.
  // (kept in a side table, not userData: Texture.clone() deep-copies userData through JSON)
  const waiting = new WeakMap();   // texture -> { users: [uniforms], standIn }
  function load(file, srgb, standIn) {
    dev.requested++;
    const w = { users: [], standIn };
    const t = texLoader.load(base + file, (tx) => {
      dev.textures++;
      for (const u of w.users) u.value = tx;
      w.users.length = 0;
    }, undefined, () => dev.failed.push(file));
    waiting.set(t, w);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  /** A uniform for texture t: the real one if loaded, else the stand-in until it is. */
  function uni(t) {
    if (!t) return { value: FLAT_H };
    if (t.image) return { value: t };
    const w = waiting.get(t), u = { value: w.standIn };
    w.users.push(u);
    return u;
  }
  /** The textures of one set, loaded on first use (only the sets a scene needs come down). */
  function texOf(name, needH) {
    if (!man || !man.sets[name]) return null;
    let e = setTex.get(name);
    if (!e) {
      // a scanned CC0 stand-in (texforge.py cc0) wins where the manifest says so; ?gfxsrc=tf keeps texforge's own
      const s0 = man.sets[name], cc = s0.prefer === 'cc0' && s0.cc0 && srcPick !== 'tf' ? s0.cc0 : null;
      const s = cc ? { ...s0, tile_m: cc.tile_m, meanLinear: cc.meanLinear, sizes: cc.sizes } : s0;
      const z = s.sizes[String(N)] || s.sizes['1024'] || Object.values(s.sizes)[0], f = z.files;
      if (cc) dev.cc0[name] = cc.asset;
      const m = s.meanLinear || [0.5, 0.5, 0.5], to8 = (x) => Math.round(new THREE.Color().setRGB(x, x, x).convertLinearToSRGB().r * 255);
      const meanTex = flat(to8(m[0]), to8(m[1]), to8(m[2]), true);
      e = { meta: s, z, c: load(f.c.file, true, meanTex), n: load(f.n.file, false, FLAT_N), o: load(f.orm.file, false, FLAT_O), h: null, f };
      dev.bytes += f.c.bytes + f.n.bytes + f.orm.bytes;
      setTex.set(name, e);
    }
    if (needH && !e.h && e.f.h) { e.h = load(e.f.h.file, false, FLAT_H); dev.bytes += e.f.h.bytes; }
    return e;
  }

  // the garment shader (outfit/material.js) keeps its own code: only its detail texture is swapped for texforge's HD
  // pack of the same format (4 x 4 of the old tiles at twice the texel density; uScale divided to keep real sizes)
  const outfitTex = new Map();
  function outfitDetail(mat) {
    const U = mat.userData.outfit, kind = mat.userData.kind, o = man.outfit;
    const m = U && U.uDetail && U.uDetail.value ? /^outfit_(\w+)$/.exec(U.uDetail.value.name || '') : null;   // tex.js names it outfit_<kind>
    const k = m ? m[1] : kind;
    if (!U || !o || !o.kinds[k]) return false;
    let p = outfitTex.get(k);
    if (!p) {
      dev.requested++;
      const f = o.kinds[k];
      dev.bytes += f.bytes;
      const bl = new THREE.ImageBitmapLoader();
      bl.setOptions({ premultiplyAlpha: 'none', imageOrientation: 'none' });   // A is a metal mask: never premultiplied
      p = new Promise((res) => bl.load(base + f.file, (img) => {
        const t = new THREE.Texture(img);
        t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.name = 'outfit_hd_' + k; t.needsUpdate = true;
        dev.textures++;
        res(t);
      }, undefined, () => { dev.failed.push(f.file); res(null); }));
      outfitTex.set(k, p);
    }
    p.then((t) => { if (t && U.uDetail.value !== t) { U.uDetail.value = t; U.uScale.value /= (o.rep || 4); } });
    dev.sets['outfit_' + k] = (dev.sets['outfit_' + k] || 0) + 1;
    dev.modes.outfit = (dev.modes.outfit || 0) + 1;
    return true;
  }

  function upgrade(mat, mesh) {
    if (patched.has(mat)) return;
    // faded for now (a zone fading in, a body in stealth): looked at again on a later walk, never decided on a fade
    if (mat.isMeshStandardMaterial && (mat.transparent || mat.opacity < 1) && !(mat.userData && mat.userData.outfit)) return;
    patched.add(mat);
    if (mat.userData && mat.userData.outfit) { if (off.has('outfit') || !outfitDetail(mat)) dev.skipped++; return; }
    let onActor = false;
    // anything that moves: bodies and their gear (actors.js puts them under the 'actors' and 'actor_fx' layers), bones
    for (let p = mesh; p; p = p.parent) { if (p.isBone || p.isSkinnedMesh || p.name === 'actors' || p.name === 'actor_fx') { onActor = true; break; } }
    const skinned = !!mesh.isSkinnedMesh;
    const rule = classifyMaterial(mat, { skinned, onActor });
    if (!rule) { dev.skipped++; return; }
    if (rule.mode === 'phys' && off.has('phys')) { dev.skipped++; return; }
    if (rule.mode !== 'phys' && off.has('shader')) { dev.skipped++; return; }
    if (rule.mode === 'phys') { toPhysical(mat, rule.phys); dev.phys++; dev.modes.phys = (dev.modes.phys || 0) + 1; return; }
    const bump = skinned && rule.mode !== 'uv';
    const e = texOf(rule.set, bump);
    if (!e) { dev.skipped++; return; }
    // UV mode clones the set's textures: a clone made before its image is in is uploaded empty (three warns "marked for
    // update but no image data" and the mesh draws black for a moment), so it waits for the images and a later walk
    if (rule.mode === 'uv' && !(e.c.image && e.n.image && e.o.image)) { patched.delete(mat); return; }
    const meta = e.meta, mean = new THREE.Color().fromArray(meta.meanLinear || [0.5, 0.5, 0.5]);
    const rough = e.z.roughMean || 0.7;
    if (rule.phys && !off.has('phys')) { toPhysical(mat, rule.phys); dev.phys++; }
    dev.materials++;
    dev.sets[rule.set] = (dev.sets[rule.set] || 0) + 1;
    dev.modes[rule.mode] = (dev.modes[rule.mode] || 0) + 1;
    if (rule.mode === 'uv') {
      // the kit's own tile texture swapped for the set's, on its UVs (one GPU upload per image: clones share the source)
      const m0 = meanColor(mat.map);
      const rep = rule.rep || 1;
      const cl = (t) => { const c = t.clone(); c.repeat.set(rep, rep); c.needsUpdate = true; return c; };
      if (m0) mat.color.multiply(new THREE.Color(m0.r / mean.r, m0.g / mean.g, m0.b / mean.b).multiplyScalar(0.9));
      mat.map = cl(e.c); mat.normalMap = cl(e.n); mat.roughnessMap = cl(e.o); mat.aoMap = cl(e.o);
      mat.metalnessMap = null; mat.roughness = 1; mat.aoMapIntensity = 0.8;
      mat.normalScale = new THREE.Vector2(1, 1);
      mat.needsUpdate = true;
      return;
    }
    // world space for scenery; the mesh's own space (scaled to metres) for anything that moves
    const world = !onActor;
    let scale = 1;
    if (!world) { mesh.updateWorldMatrix(true, false); scale = mesh.matrixWorld.getMaxScaleOnAxis() || 1; }
    let tint = new THREE.Color(1 / mean.r, 1 / mean.g, 1 / mean.b);
    if (rule.mode === 'tri' && mat.map) {
      const m0 = meanColor(mat.map);
      if (m0) tint = new THREE.Color(m0.r / mean.r, m0.g / mean.g, m0.b / mean.b);
    }
    const clampC = (c) => { c.r = Math.min(6, Math.max(0.15, c.r)); c.g = Math.min(6, Math.max(0.15, c.g)); c.b = Math.min(6, Math.max(0.15, c.b)); return c; };
    clampC(tint);
    const metalSet = (e.z.metalMean || 0) > 0.5;
    const U = {
      hdC: uni(e.c), hdN: uni(e.n), hdO: uni(e.o), hdH: uni(e.h),
      hdScale: { value: scale / meta.tile_m }, hdTint: { value: tint }, hdNs: { value: rule.ns ?? 1 },
      hdK: { value: new THREE.Vector4(rule.ao ?? 0.5, rule.mode === 'tri' ? Math.max(0.3, Math.min(2.5, (mat.roughness ?? rough) / rough * 0.5 + 0.5)) : (rule.rmix ?? 0.5), rule.alb ?? 0.25, metalSet ? 1 : 0) },
      hdRm: { value: rough }, hdDepth: { value: meta.depth_m || 0.01 },
    };
    // a material with no normal map of its own still needs the normal included: three always has normal_fragment_maps
    patchShader(mat, U, { mode: rule.mode, world, bump });
    mat.userData.hd = rule.set + ':' + rule.mode;
  }

  // by material, not by mesh: a mesh that is handed a new material later (a re-dye, a gear swap) is seen again
  function visit(o) {
    if (!o.isMesh || o.userData.ghost) return;   // see_ghost.js twins call their source's hook already
    const list = Array.isArray(o.material) ? o.material : [o.material];
    // never let one odd material stop the game: an error is kept for the drivers (dev.errors) and that material skipped
    for (const m of list) if (m) { try { upgrade(m, o); } catch (e) { if (dev.errors.length < 20) dev.errors.push(`${m.name || m.type}: ${e && e.message}`); } }
  }
  function apply(root) {
    if (!man || !root || !root.traverse) return;
    root.traverse(visit);
  }

  // zones and bodies compiled ahead of time get the layer before their programs are built
  for (const fn of (off.has('compile') ? [] : ['compile', 'compileAsync'])) {
    const orig = renderer[fn];
    if (typeof orig !== 'function') continue;
    renderer[fn] = function (o, ...rest) { try { apply(o); } catch (e) { /* never block a compile */ } return orig.call(this, o, ...rest); };
  }
  // the walk is sliced (at most WALK objects a frame) so a big world never costs one long frame
  const WALK = 1500, stack = [];
  let nextWalk = 0;
  const ready = fetch(base + 'manifest.json').then((r) => r.json()).then((m) => { man = m; dev.ready = true; apply(scene); })
    .catch((e) => { dev.failed.push('manifest: ' + e); });
  return {
    ready, dev, apply,
    tick() {
      if (!man || off.has('walk')) return;
      if (!stack.length) {
        const t = performance.now();
        if (t < nextWalk) return;
        nextWalk = t + 500;
        stack.push(scene);
      }
      for (let n = 0; n < WALK && stack.length; n++) {
        const o = stack.pop();
        visit(o);
        const ch = o.children;
        for (let i = 0; i < ch.length; i++) stack.push(ch[i]);
      }
    },
  };
}
