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
import { lapRig } from './lap.js';
import { pushUniforms } from './push.js';

const geoCache = new Map(), maskCache = new Map();
const srcOf = new WeakMap();   // body mesh -> its unmasked geometry

const pieceCache = new Map();   // base|piece def -> built piece (every outfit with the same piece shares it)
const pieceOf = (A, d, key) => {
  const k = key + '|' + JSON.stringify(d);
  let r = pieceCache.get(k);
  if (!r) { r = buildPiece(A, d); pieceCache.set(k, r); }
  return r;
};
export function outfitGeometry(A, pieces, key = '') {
  const built = pieces.map((d) => ({ d, r: pieceOf(A, d, key) }));
  const cover = new Set();
  for (const { d, r } of built) if (d.cover !== false && !d.sheer) for (const v of r.cover) cover.add(v);
  const skirts = built.filter((b) => b.r.prof).map((b) => b.r.prof);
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
  return { kinds: out, cover, skirts };
}

function toBuffer(d) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(d.N, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(d.J, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(d.W, 4));
  g.setAttribute('aDye', new THREE.Float32BufferAttribute(d.D, 2));
  if (d.Q) {   // the lap fold (lap.js): towards the left thigh, towards the right thigh, the vertex's share
    const n = d.P.length / 3, L = new Float32Array(n * 3), R = new Float32Array(n * 3), K = new Float32Array(n);
    for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { L[i * 3 + k] = d.Q[i * 7 + k]; R[i * 3 + k] = d.Q[i * 7 + 3 + k]; } K[i] = d.Q[i * 7 + 6]; }
    g.setAttribute('aLapL', new THREE.Float32BufferAttribute(L, 3));
    g.setAttribute('aLapR', new THREE.Float32BufferAttribute(R, 3));
    g.setAttribute('aLapK', new THREE.Float32BufferAttribute(K, 1));
  }
  if (d.R) {   // the leg push-out floors (push.js): the thighs, the calves (two vec2: a missing vec4 would read w = 1)
    const n = d.P.length / 3, T = new Float32Array(n * 2), C = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { T[i * 2] = d.R[i * 4]; T[i * 2 + 1] = d.R[i * 4 + 1]; C[i * 2] = d.R[i * 4 + 2]; C[i * 2 + 1] = d.R[i * 4 + 3]; }
    g.setAttribute('aPushT', new THREE.Float32BufferAttribute(T, 2));
    g.setAttribute('aPushC', new THREE.Float32BufferAttribute(C, 2));
  }
  if (d.K) g.setAttribute('aDrape', new THREE.Float32BufferAttribute(d.K, 2));
  if (d.RA) g.setAttribute('aPushA', new THREE.Float32BufferAttribute(d.RA, 2));   // the upper arm push floors (push.js, fit4)   // the knee drape's shares (push.js, outfit5)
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

// ---------- off the frame (outfit2, 2026-11-29) ----------
// A new outfit was built in one go inside assemble: 100 to 250 ms of geometry on the main thread, a visible hitch when
// a hero changed gear (or a new hero walked into view). prepareOutfit builds the same caches a piece at a time and
// gives the frame back whenever a slice has run past its budget, so buildOutfit afterwards only finds cached work.
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const yieldFrame = () => new Promise((res) => {
  if (typeof scheduler !== 'undefined' && scheduler.yield) scheduler.yield().then(res, res);
  else setTimeout(res, 0);
});
export const SLICE_MS = 6;
/** Build an outfit's pieces, merged geometry and masked body into the caches in slices (await it before buildOutfit).
 *  Returns { slices, longest } (ms of the longest slice), for the hitch check. */
export async function prepareOutfit(body, outfit, base = 'male', { budget = SLICE_MS } = {}) {
  const gk = base + '|' + outfit.shapeKey;
  if (geoCache.has(gk) && maskCache.has(gk)) return { slices: 0, longest: 0 };
  let t0 = now(), slices = 1, longest = 0;
  const tick = async () => {
    const dt = now() - t0;
    if (dt < budget) return;
    longest = Math.max(longest, dt); slices++;
    await yieldFrame();
    t0 = now();
  };
  const A = analyseBody(body, base);
  await tick();
  for (const d of outfit.pieces) { pieceOf(A, d, base); await tick(); }
  if (!geoCache.has(gk)) {
    const { kinds, cover, skirts } = outfitGeometry(A, outfit.pieces, base);   // every piece cached: the join only
    await tick();
    const geos = new Map();
    for (const [k, d] of kinds) { geos.set(k, toBuffer(d)); await tick(); }
    if (!geoCache.has(gk)) geoCache.set(gk, { geos, cover, skirts });
  }
  if (!srcOf.has(body)) srcOf.set(body, body.geometry);
  maskedBody(A, srcOf.get(body), geoCache.get(gk).cover, gk);
  longest = Math.max(longest, now() - t0);
  return { slices, longest };
}

export function buildOutfit(ch, outfit, body, base = 'male') {
  const A = analyseBody(body, base);
  const gk = base + '|' + outfit.shapeKey;
  let G = geoCache.get(gk);
  if (!G) {
    const { kinds, cover, skirts } = outfitGeometry(A, outfit.pieces, base);
    G = { geos: new Map([...kinds].map(([k, d]) => [k, toBuffer(d)])), cover, skirts };
    geoCache.set(gk, G);
  }
  if (!srcOf.has(body)) srcOf.set(body, body.geometry);
  body.geometry = maskedBody(A, srcOf.get(body), G.cover, gk);
  const meshes = [], mats = [];
  for (const [kind, geo] of G.geos) {
    const mat = outfitMaterial(kind, { dyes: outfit.dyes, metal: outfit.metal, rim: outfit.rim });
    const rig = lapRig(A), U = mat.userData.outfit;   // the lap fold's bones and thigh axes (lap.js)
    U.uLapB.value.set(rig.bones[0], rig.bones[1], rig.bones[2]); U.uLapUL.value.fromArray(rig.axes[0].u); U.uLapUR.value.fromArray(rig.axes[1].u);
    pushUniforms(A, U);   // the leg push-out's bones and axes (push.js)
    const m = new THREE.SkinnedMesh(geo, mat);
    m.name = 'outfit_' + kind;
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    m.bind(body.skeleton, body.bindMatrix);
    body.parent.add(m);
    meshes.push(m); mats.push(mat);
  }
  ch.outfit = { meshes, mats, spec: outfit };
  // the skirts' outlines (hero.js addCape hangs the cape just clear of them, outfit2: it used to swell every leg
  // capsule by the widest hem, so the cape flared out sideways over robes), relative to the pelvis joint
  ch.capeSkirts = G.skirts.map((p) => ({ ...p, pelvisY: A.bind.pelvis[1], pelvisZ: A.bind.pelvis[2] }));
  if (outfit.glowing) ch.fx.push((dt, c, t) => { for (const m of mats) m.userData.outfit.uTime.value = t; });
  return ch.outfit;
}

/** Drop the caches (the preview's rebuild button). */
export function clearOutfitCache() { geoCache.clear(); maskCache.clear(); pieceCache.clear(); }
