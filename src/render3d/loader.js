// 3D asset loading: glTF files from assets3d/ (built by assets3d/_build/build_assets3d.py), shared materials, the
// animation clips, and a progress count the renderer shows while the title screen keeps running.
//
//   const L = createLoader('assets3d/')
//   await L.gltf('village/Wall_Plaster_Straight.gltf')  -> the loaded glTF (cached; materials of static kits shared)
//   await L.tex('tex/T_Ranger_3_BaseColor.jpg')          -> THREE.Texture (sRGB, flipY false, cached)
//   await L.clips()                                       -> Map(name -> AnimationClip) of the Universal Animation Library
//                                                            plus our own LR_* clips (animforge; absent if that file fails)
//   L.progress                                            -> { done, total, failed: [urls] }
import * as THREE from '../vendor/three/three.module.min.js';
import { GLTFLoader } from '../vendor/three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/three/addons/libs/meshopt_decoder.module.js';   // three r170, unmodified
import { decodeClips } from './anim_clips.js';   // animforge: our own clips (assets3d/anim/lr_clips.json), joined to the library

THREE.Cache.enabled = true;   // one download and one decode per texture, however many glTF files point at it

export const WINDOW_LIT = new THREE.MeshStandardMaterial({ color: '#ffcf8a', emissive: '#ff9a3a', emissiveIntensity: 0.0, roughness: 0.4, name: 'lr_window' });

// load lane (2026-11-28): the site build (tools/build/build_site.mjs) fills this with WebP copies of the textures
// ('tex/X.jpg' -> 'tex/X.webp'; the glTF files it ships point at them too). The dev site keeps it empty.
const TEX_SWAP = {};
// loadtrim lane (2026-11-29): the site build also ships each .gltf with its own .bin packed as one .glb of the same name
// and lists them here ('nature/Pine_1.gltf'), so a model costs one request, not two. The cache key stays the .gltf name.
// The dev site keeps it empty.
const GLB_PACKED = [];
const GLB = new Set(GLB_PACKED);

/** 'a/b/../c/./d.webp' -> 'a/c/d.webp' (relative or absolute; data: and blob: URLs, and URLs with no dot segment, as given). */
export function tidyUrl(u) {
  if (typeof u !== 'string' || /^(data|blob):/i.test(u) || !/(^|\/)\.\.?\//.test(u)) return u;
  const m = u.match(/^([a-z][a-z0-9+.-]*:\/\/[^/]*)?([^?#]*)(.*)$/i);
  const out = [];
  for (const s of m[2].split('/')) {
    if (s === '.') continue;
    if (s === '..' && out.length && out[out.length - 1] !== '..' && out[out.length - 1] !== '') { out.pop(); continue; }
    out.push(s);
  }
  return (m[1] || '') + out.join('/') + m[3];
}

export function createLoader(base = 'assets3d/') {
  const progress = { done: 0, total: 0, failed: [] };
  const manager = new THREE.LoadingManager();
  manager.onProgress = (url, loaded, total) => { progress.done = loaded; progress.total = total; };
  manager.onError = (url) => { progress.failed.push(url); };
  // lazy3d lane (2026-11-29): a glTF's image path is joined to the file's folder as is ('assets3d/village/../tex/X.webp'),
  // and THREE.Cache keys by that string, so the same texture under two spellings was fetched twice. Every URL the loaders
  // ask for is tidied first ('assets3d/tex/X.webp'): one key, one request. The file fetched is the same.
  manager.setURLModifier(tidyUrl);
  const gl = new GLTFLoader(manager);
  // meshopt lane (2026-12-09): the site build packs every .glb it ships with gltfpack (EXT_meshopt_compression,
  // tools/build/build_site.mjs MESHOPT_FLAGS); this decodes them. The dev site's plain files never need it.
  gl.setMeshoptDecoder(MeshoptDecoder);
  const tl = new THREE.TextureLoader(manager);
  // lazy3d lane (2026-11-29): a texture asked for by name (the dungeon kit's brick and rock, the hair maps) is often a
  // file a glTF points at too. GLTFLoader reads images with an ImageBitmapLoader, which keeps its fetch in THREE.Cache
  // from the start; the TextureLoader made a second request (an <img>) for the same URL. tex() now reads through an
  // ImageBitmapLoader with GLTFLoader's options, so a file is fetched and decoded once. Where GLTFLoader itself falls
  // back to a TextureLoader (no createImageBitmap, Safari before 17, Firefox before 98) tex() does too.
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const safari = /^((?!chrome|android).)*safari/i.test(ua) ? +((ua.match(/Version\/(\d+)/) || [])[1] || -1) : null;
  const firefox = ua.indexOf('Firefox') > -1 ? +((ua.match(/Firefox\/([0-9]+)\./) || [])[1] || -1) : null;
  const bl = typeof createImageBitmap === 'undefined' || (safari != null && safari < 17) || (firefox != null && firefox < 98) ? null : new THREE.ImageBitmapLoader(manager);
  const texOf = (img) => { if (img && img.isTexture) return img; const t = new THREE.Texture(img); t.needsUpdate = true; return t; };
  const cache = new Map(), texCache = new Map();
  const shared = new Map();      // material name -> material (static kits only)

  /** Static kit pieces: one material per name across every file (fewer programs, fewer texture uploads). */
  function share(root) {
    root.traverse((m) => {
      if (!m.isMesh) return;
      const list = Array.isArray(m.material) ? m.material : [m.material];
      const out = list.map((mat) => {
        if (/WindowGlass/i.test(mat.name)) return WINDOW_LIT;
        if (!shared.has(mat.name)) shared.set(mat.name, mat);
        return shared.get(mat.name);
      });
      m.material = Array.isArray(m.material) ? out : out[0];
    });
  }

  // At most 8 downloads at once, and one retry: the one world asks for every area's models together, and a burst of
  // hundreds of requests can run a phone (or a busy PC's network stack) out of sockets (ERR_NO_BUFFER_SPACE).
  const MAX_LOADS = 8;
  let loading = 0;
  const waiting = [];
  const slot = () => (loading < MAX_LOADS ? (loading++, Promise.resolve()) : new Promise((res) => waiting.push(res)));
  const free = () => { const next = waiting.shift(); if (next) next(); else loading--; };
  const fetchOne = (loader, url) => slot().then(() => loader.loadAsync(url)).finally(free);
  const limited = (loader, url) => fetchOne(loader, url).catch(() => new Promise((res) => setTimeout(res, 400)).then(() => fetchOne(loader, url)));

  function gltf(rel, { shareMaterials = !/^(ubc|hair|mco|animals|monsters|heroart_pack)\//.test(rel) } = {}) {
    if (!cache.has(rel)) {
      cache.set(rel, limited(gl, base + (GLB.has(rel) ? rel.slice(0, -5) + '.glb' : rel)).then((g) => { if (shareMaterials) share(g.scene); return g; }));
    }
    return cache.get(rel);
  }
  function tex(rel, srgb = true) {
    rel = TEX_SWAP[rel] || rel;
    if (!texCache.has(rel)) {
      texCache.set(rel, (bl ? limited(bl, base + rel).then(texOf) : limited(tl, base + rel)).then((t) => { t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }));
    }
    return texCache.get(rel);
  }
  let clipsP = null;
  function clips() {
    if (!clipsP) {
      const ours = typeof fetch === 'function' && !/[?&]lrclips=0(&|$)/.test(typeof location !== 'undefined' ? location.search : '') ? fetch(base + 'anim/lr_clips.json').then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null);
      clipsP = gltf('ual/UAL_clips.glb', { shareMaterials: false }).then(async (g) => {
        let pel = null;
        g.scene.traverse((b) => { if (b.name === 'pelvis') pel = b; });
        const m = new Map(g.animations.map((c) => [c.name, c]));
        m.pelvisLen = pel ? pel.position.length() : 1;
        // animforge: our clips join the library (never replacing a library name); ?lrclips=0 leaves them out
        try { const J = await ours; if (J) for (const [k, c] of decodeClips(THREE, J, m.pelvisLen)) if (!m.has(k)) m.set(k, c); } catch (e) { /* today's moves */ }
        return m;
      });
    }
    return clipsP;
  }
  return { gltf, tex, clips, progress, shared };
}
