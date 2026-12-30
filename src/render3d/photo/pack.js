// The photo pack's loader (lane photoreal): assets3d/photo/pack.json and the files it lists, fetched on demand, each
// once. Only imported by photo/photo.js (?gfx=hd&photo=1).
//
//   const pack = loadPack(THREE, renderer, base)
//   pack.man                      the manifest once loaded (null before)
//   pack.set(id)                  { c, n, m, size } textures of one PBR set (colour sRGB, normal, AO/rough/height), loading
//   pack.tex(file, { srgb })      one texture (repeat wrap, mipmaps, the GPU's best anisotropy)
//   pack.glb(id)                  Promise<gltf scene> of one packed model (meshopt, WebP)
//   pack.ready()                  every file asked for so far has arrived (or failed)
export function loadPack(THREE, renderer, base) {
  const loader = new THREE.TextureLoader();
  const aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const want = new Map();
  let pending = 0;
  const pack = { man: null, failed: [] };
  pending++;
  const manP = fetch(base + 'pack.json').then((r) => r.json()).then((m) => { pack.man = m; }, (e) => { pack.failed.push('pack.json ' + e); }).finally(() => { pending--; });
  pack.manP = manP;
  pack.tex = (file, { srgb = false, repeat = true } = {}) => {
    const key = file + (srgb ? '|s' : '');
    if (want.has(key)) return want.get(key);
    pending++;
    const t = loader.load(base + file, () => { pending--; }, undefined, () => { pending--; pack.failed.push(file); });
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
    t.anisotropy = aniso;
    want.set(key, t);
    return t;
  };
  pack.set = (id) => {
    const k = 'set:' + id;
    if (want.has(k)) return want.get(k);
    const s = { id, c: pack.tex(`tex/${id}_c.webp`, { srgb: true }), n: pack.tex(`tex/${id}_n.webp`), m: pack.tex(`tex/${id}_m.webp`),
      size: pack.man && pack.man.tex[id] ? pack.man.tex[id].size : 2 };
    want.set(k, s);
    return s;
  };
  let gltfP = null;
  pack.glb = (id) => {
    const k = 'glb:' + id;
    if (want.has(k)) return want.get(k);
    pending++;
    if (!gltfP) gltfP = Promise.all([import('../../vendor/three/addons/loaders/GLTFLoader.js'), import('../../vendor/three/addons/libs/meshopt_decoder.module.js')])
      .then(([G, M]) => { const l = new G.GLTFLoader(); l.setMeshoptDecoder(M.MeshoptDecoder); return l; });
    const p = gltfP.then((l) => new Promise((res, rej) => l.load(`${base}mdl/${id}.glb`, (g) => res(g.scene), undefined, rej)))
      .then((s) => { pending--; return s; }, (e) => { pending--; pack.failed.push(id + ' ' + e); return null; });
    want.set(k, p);
    return p;
  };
  pack.ready = () => pending === 0;
  pack.pending = () => pending;
  return pack;
}
