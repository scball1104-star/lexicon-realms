// Outfits: our own garments, built in code on the base body (Scott 2026-11-28: no outfit packs, "create our own").
//
//   buildOutfit(ch, outfit, body) -> { meshes, mats, cover }
//     ch      an assembled hero (hero.js), bones at rest; body = its base SkinnedMesh
//     outfit  catalog.js outfitFor(...): { key, shapeKey, pieces: [def], dyes: { slot: { primary, secondary, trim, glow } }, metal, rim, fx }
//   The pieces are merged into ONE skinned mesh per material kind (cloth, leather, mail, plate, ...) on the body's own
//   skeleton, so a dressed hero costs a few draw calls whatever it wears. The geometry is cached per body and outfit
//   shape (every hero in the same kit shares it); materials are per hero (its dyes). The body triangles under opaque
//   garments are cut away (cached per cover).
//
//   outfitGeometry(A, pieces) -> Map(kind -> { data, count })   (node tests and the clipping check use this directly)
import * as THREE from '../../vendor/three/three.module.min.js';
import { analyseBody } from './body.js';
import { buildPiece } from './shapes.js';
import { joinPieces } from './soup.js';
import { outfitMaterial } from './material.js';

const geoCache = new Map(), maskCache = new Map();
const srcOf = new WeakMap();   // body mesh -> its unmasked geometry

const pieceCache = new Map();   // base|piece def -> built piece (every outfit with the same piece shares it)
export function outfitGeometry(A, pieces, key = '') {
  const built = pieces.map((d) => {
    const k = key + '|' + JSON.stringify(d);
    let r = pieceCache.get(k);
    if (!r) { r = buildPiece(A, d); pieceCache.set(k, r); }
    return { d, r };
  });
  const cover = new Set();
  for (const { d, r } of built) if (d.cover !== false && !d.sheer) for (const v of r.cover) cover.add(v);
  // a shell under another shell that sits clearly further out is culled there (the mail under a cuirass, a shirt
  // under a tunic): fewer triangles, nothing that could show through
  const hiddenFor = (i) => {
    const me = built[i];
    if (me.r.nominal == null) return null;
    let h = null;
    built.forEach((o, j) => {
      if (j === i || o.r.nominal == null || o.d.sheer || o.d.cover === false) return;
      if (o.r.nominal < me.r.nominal + 0.006) return;
      if (!h) h = new Set();
      for (const v of o.r.cover) h.add(v);
    });
    return h;
  };
  const byKind = new Map();
  built.forEach((b, i) => {
    const k = b.d.mat || 'cloth';
    if (!byKind.has(k)) byKind.set(k, { list: [], hidden: [] });
    byKind.get(k).list.push(b.r.data); byKind.get(k).hidden.push(hiddenFor(i));
  });
  const out = new Map();
  for (const [k, e] of byKind) out.set(k, joinPieces(e.list, e.hidden));
  return { kinds: out, cover };
}

function toBuffer(d) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(d.N, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(d.J, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(d.W, 4));
  g.setAttribute('aDye', new THREE.Float32BufferAttribute(d.D, 2));
  g.setIndex(d.P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(d.I, 1) : new THREE.Uint16BufferAttribute(d.I, 1));
  g.computeBoundingSphere();
  g.userData.shared = true;   // actors.js detach: cached, never disposed with one hero
  return g;
}

/** The body with the covered triangles cut away (cached per base and cover). */
function maskedBody(A, srcGeo, cover, key) {
  if (maskCache.has(key)) return maskCache.get(key);
  const g = srcGeo.clone();
  const idx = A.tris, out = [];
  for (let i = 0; i < idx.length; i += 3) if (!(cover.has(idx[i]) && cover.has(idx[i + 1]) && cover.has(idx[i + 2]))) out.push(idx[i], idx[i + 1], idx[i + 2]);
  g.setIndex(out);
  g.userData.shared = true;
  maskCache.set(key, g);
  return g;
}

export function buildOutfit(ch, outfit, body, base = 'male') {
  const A = analyseBody(body, base);
  const gk = base + '|' + outfit.shapeKey;
  let G = geoCache.get(gk);
  if (!G) {
    const { kinds, cover } = outfitGeometry(A, outfit.pieces, base);
    G = { geos: new Map([...kinds].map(([k, d]) => [k, toBuffer(d)])), cover };
    geoCache.set(gk, G);
  }
  if (!srcOf.has(body)) srcOf.set(body, body.geometry);
  body.geometry = maskedBody(A, srcOf.get(body), G.cover, gk);
  const meshes = [], mats = [];
  for (const [kind, geo] of G.geos) {
    const mat = outfitMaterial(kind, { dyes: outfit.dyes, metal: outfit.metal, rim: outfit.rim });
    const m = new THREE.SkinnedMesh(geo, mat);
    m.name = 'outfit_' + kind;
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    m.bind(body.skeleton, body.bindMatrix);
    body.parent.add(m);
    meshes.push(m); mats.push(mat);
  }
  ch.outfit = { meshes, mats, spec: outfit };
  // how far skirts stand out from the hips (hero.js addCape hangs the cape clear of them)
  ch.capeBulk = Math.max(0, ...outfit.pieces.filter((d) => d.shape === 'skirt').map((d) => (d.off || 0.014) + 0.035 + (d.flare == null ? 0.08 : d.flare) * 0.8));
  if (outfit.glowing) ch.fx.push((dt, c, t) => { for (const m of mats) m.userData.outfit.uTime.value = t; });
  return ch.outfit;
}

/** Drop the caches (the preview's rebuild button). */
export function clearOutfitCache() { geoCache.clear(); maskCache.clear(); pieceCache.clear(); }
