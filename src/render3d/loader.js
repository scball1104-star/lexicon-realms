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

export function createLoader(base = 'assets3d/') {
  const progress = { done: 0, total: 0, failed: [] };
  const manager = new THREE.LoadingManager();
  manager.onProgress = (url, loaded, total) => { progress.done = loaded; progress.total = total; };
  manager.onError = (url) => { progress.failed.push(url); };
  const gl = new GLTFLoader(manager);
  const tl = new THREE.TextureLoader(manager);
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

  function gltf(rel, { shareMaterials = !/^(ubc|hair|mco|animals|monsters)\//.test(rel) } = {}) {
    if (!cache.has(rel)) {
      cache.set(rel, limited(gl, base + (GLB.has(rel) ? rel.slice(0, -5) + '.glb' : rel)).then((g) => { if (shareMaterials) share(g.scene); return g; }));
    }
    return cache.get(rel);
  }
  function tex(rel, srgb = true) {
    rel = TEX_SWAP[rel] || rel;
    if (!texCache.has(rel)) {
      texCache.set(rel, limited(tl, base + rel).then((t) => { t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }));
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
