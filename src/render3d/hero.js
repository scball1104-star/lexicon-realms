// Character assembler, ported from the approved hero mockup (D:\LQOnline\mockups3d_hero\js\hero.js).
// One skeleton (Quaternius Universal Base, 65 joints) drives the base body (head kept, covered parts cut away), hair,
// every outfit part (rebound by bone name) and every Universal Animation Library clip (same bone names; only the pelvis
// and root positions move, scaled to the wearer's hip height, so proportions stay the wearer's own).
//
//   const ch = await assemble(L, spec)   spec: { base: 'male'|'female', hair, beard, hairColor, skinTint,
//                                                parts: { head, body, arms, legs, feet, shoulders }, dye: { slot: opts },
//                                                map: { slot: 'tex/...jpg' } }
//   ch.o (root object), ch.bones, ch.mixer, ch.clip(name) -> AnimationClip for this body, ch.socket(bone, opts)
//   ch.post: [fn(ch)] after-animation fixes (cape re-shape, upright staff), ch.fx: [fn(dt, ch)] per-frame effects
import * as THREE from '../vendor/three/three.module.min.js';
import * as SkeletonUtils from '../vendor/three/addons/utils/SkeletonUtils.js';
import { buildOutfit, prepareOutfit } from './outfit/index.js';
import { gfxHD } from './gfx_flag.js';

// heroart2 (?gfx=hd&heroart=pack, desktop only): the bought Quaternius packs (heroart/pack.js). The module is asked for
// only when the flag is on; every assemble then waits for it, so no body is ever built on the old bodies in that page.
// Flag off: PACK is null and assemble runs exactly as before.
const PACK = (() => {
  try {
    if (typeof location === 'undefined' || !gfxHD() || !/(^|[?&])heroart=([^&]*,)?pack(,|&|$)/.test(location.search)) return null;
    if (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches) return null;   // phones: never
  } catch (e) { return null; }
  return import('./heroart/pack.js').catch((e) => { console.warn('heroart pack', e); return null; });
})();

export const BASES = {
  male: { url: 'ubc/Superhero_Male_FullBody.gltf', body: 'SuperHero_Male' },
  female: { url: 'ubc/Superhero_Female_FullBody.gltf', body: 'Superhero_Female' },
};
// which body region a slot covers (base-body triangles whose main bone is in a covered region are cut away)
const COVER = { body: 'torso', arms: 'arms', legs: 'legs', feet: 'feet' };
function regionOf(j) {
  if (/^(neck_01|Head)$/.test(j)) return 'head';
  if (/^(pelvis|spine_0\d|clavicle_[lr]|root)$/.test(j)) return 'torso';
  if (/^(upperarm|lowerarm|hand|index|middle|pinky|ring|thumb)/.test(j)) return 'arms';
  if (/^(thigh|calf)/.test(j)) return 'legs';
  return 'feet';
}
const maskCache = new Map();   // base|covered -> masked geometry (shared by every body with the same cover)
function maskBody(sm, covered, key) {
  if (maskCache.has(key)) { sm.geometry = maskCache.get(key); return; }
  const g = sm.geometry.clone();
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const names = sm.skeleton.bones.map((b) => b.name);
  const reg = new Array(si.count);
  for (let v = 0; v < si.count; v++) {
    let best = 0, bw = -1;
    for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); if (w > bw) { bw = w; best = si.getComponent(v, k); } }
    reg[v] = regionOf(names[best]);
  }
  const idx = g.index.array, out = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    if (covered.has(reg[a]) && covered.has(reg[b]) && covered.has(reg[c])) continue;
    out.push(a, b, c);
  }
  g.setIndex(out);
  maskCache.set(key, g);
  sm.geometry = g;
}
function rebind(piece, bones) {
  piece.traverse((sm) => {
    if (!sm.isSkinnedMesh) return;
    const sk = new THREE.Skeleton(sm.skeleton.bones.map((b) => bones[b.name]), sm.skeleton.boneInverses.map((m) => m.clone()));
    sm.bind(sk, sm.bindMatrix.clone());
  });
}

// ---------- dye and glow: one shader hook on the pack's own PBR material ----------
// The 2026-11-28 dye bug: every dyed material used the program key 'lr_dye' and its hook copied a snapshot of its
// uniforms, so (1) a re-dye of a material that already had a program kept the old colour until some later rebuild
// (a shadow or light change) suddenly showed the new one, and (2) the branchless rgb->hsv (step/mix with a 1e-10 guard)
// compiled to different hues in the shadows-on and shadows-off programs on the Intel GPU, so a runtime rebuild turned
// some dyed cloth from teal to purple. Now: the hook reads the material's OWN live uniforms at every compile (the
// uniform objects its closure holds; which material owns which is kept in a WeakMap, dyeOwned below, because
// Material.clone() copies userData as plain data; mat.userData.dye only mirrors them for readers and tests), a
// re-dye writes into those same objects, the hsv code is the plain max/min form, and the program key is a hash of
// the hook code (it changes when the code does, never with the dye). qa/tests/outfit_dye.test.mjs.
export const DYE_GLSL = `
      uniform float uHue, uSat, uVal; uniform vec3 uGlow, uRim; uniform float uRimPow;
      vec3 lr_rgb2hsv(vec3 c){ float mx = max(c.r, max(c.g, c.b)); float mn = min(c.r, min(c.g, c.b)); float d = mx - mn; float h = 0.0;
        if (d > 1.0e-5) { if (mx == c.r) h = (c.g - c.b) / d; else if (mx == c.g) h = 2.0 + (c.b - c.r) / d; else h = 4.0 + (c.r - c.g) / d; h = fract(h / 6.0 + 1.0); }
        return vec3(h, mx > 1.0e-5 ? d / mx : 0.0, mx); }
      vec3 lr_hsv2rgb(vec3 c){ vec4 K = vec4(1.0,2.0/3.0,1.0/3.0,3.0); vec3 p = abs(fract(c.xxx + K.xyz)*6.0 - K.www); return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y); }`;
const DYE_COLOR = `
      { vec3 h = lr_rgb2hsv(max(diffuseColor.rgb, 0.0)); h.x = fract(h.x + uHue); h.y = clamp(h.y * uSat, 0.0, 1.0); h.z *= uVal; diffuseColor.rgb = lr_hsv2rgb(h); }`;
const DYE_EMIT = `
      totalEmissiveRadiance += uGlow * smoothstep(0.35, 0.8, metalnessFactor);
      { float fr = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), uRimPow); totalEmissiveRadiance += uRim * fr; }`;
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
export const DYE_PROGRAM_KEY = 'lr_dye_' + hashStr(DYE_GLSL + DYE_COLOR + DYE_EMIT);
export const DYE_KEY = DYE_PROGRAM_KEY;   // speed2's name for the same key (qa/tests/dye_rebuild.test.mjs)
function dyeValues(U, { hue = 0, sat = 1, val = 1, metalGlow = null, rim = null }) {
  U.uHue.value = hue; U.uSat.value = sat; U.uVal.value = val;
  U.uGlow.value.set(metalGlow ? metalGlow[0] : '#000').multiplyScalar(metalGlow ? metalGlow[1] : 0);
  U.uRim.value.set(rim ? rim[0] : '#000').multiplyScalar(rim ? rim[1] : 0); U.uRimPow.value = rim ? (rim[2] || 2.5) : 2.5;
}
const dyeOwned = new WeakMap();   // material -> its own live dye uniforms
export function dyeMaterial(mat, opts = {}) {
  if (opts.tint) mat.color.multiply(new THREE.Color(opts.tint));
  // a material dyed before keeps its uniform objects: the new values show at once, with no rebuild. Ownership is a
  // WeakMap, not userData: Material.clone() JSON-copies userData, so a clone's userData.dye is a dead plain copy.
  const own = dyeOwned.get(mat);
  if (own) { dyeValues(own, opts); mat.userData.dye = own; return mat; }
  const U = { uHue: { value: 0 }, uSat: { value: 1 }, uVal: { value: 1 }, uGlow: { value: new THREE.Color(0, 0, 0) }, uRim: { value: new THREE.Color(0, 0, 0) }, uRimPow: { value: 2.5 } };
  dyeValues(U, opts);
  mat.userData.dye = U;
  mat.userData.dyeHook = true;
  dyeOwned.set(mat, U);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);   // this material's own, live uniforms (never a snapshot, never another's)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + DYE_GLSL)
      .replace('#include <color_fragment>', '#include <color_fragment>' + DYE_COLOR)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + DYE_EMIT);
  };
  mat.customProgramCacheKey = () => DYE_PROGRAM_KEY;
  mat.needsUpdate = true;
  return mat;
}

// ---------- clips: the library's clips for one body (pelvis height scaled) ----------
const clipCache = new Map();
export function clipFor(lib, name, pelvisLen) {
  const ck = name + '|' + pelvisLen.toFixed(4);
  if (clipCache.has(ck)) return clipCache.get(ck);
  const src = lib.get(name);
  if (!src) return null;
  const k = pelvisLen / lib.pelvisLen;
  const tracks = [];
  for (const t of src.tracks) {
    const [node, prop] = t.name.split('.');
    if (prop === 'scale') continue;
    if (prop === 'position') {
      if (node !== 'pelvis' && node !== 'root') continue;
      const c = t.clone();
      for (let i = 0; i < c.values.length; i++) c.values[i] *= k;
      tracks.push(c);
      continue;
    }
    tracks.push(t);
  }
  const clip = new THREE.AnimationClip(name, src.duration, tracks);
  clipCache.set(ck, clip);
  return clip;
}

// ---------- one draw per material per body (speed2 lane, 2026-11-28) ----------
// A body is a dozen skinned meshes, and several share a material once dressed: a peasant outfit's body, arms, legs and
// feet are all MI_Peasant with the slot's own dye, a ranger is eight MI_Ranger pieces, hair and beard one hair colour.
// Each was its own draw (twice with the sun's shadow) and its own 65-bone skeleton update per frame. Parts that would
// end with the same material are merged here, before materials are cloned and dyed, into one skinned mesh with its own
// skeleton: the parts' used bones (the same Bone objects) each with that part's own inverse bind matrix, folded onto
// one bind matrix. Every vertex keeps its position and weights and is skinned by exactly the matrices it had, so the
// picture is the same (the outfit files' bind poses differ from the body's by a few cm per bone, so a shared skeleton
// would not be exact). Merges stay inside a class (base body / hair and beard / outfit), because callers treat those
// differently (foe cracks skip hair); spec.merge false keeps every part apart (a legless ghost hides two slots).
const mergeCache = new Map();   // part geometries -> { geometry, slots: [[part, boneIndex, inverse]] } (shared by bodies)
const objIds = new WeakMap();
let nextId = 1;
const idOf = (o) => { if (!o) return 0; let i = objIds.get(o); if (!i) { i = nextId++; objIds.set(o, i); } return i; };
const texSig = (t) => (t ? `${idOf(t.source && t.source.data ? t.source.data : t.source || t)}:${t.channel | 0}:${t.flipY ? 1 : 0}:${t.offset.x},${t.offset.y},${t.repeat.x},${t.repeat.y}` : '-');
function matSig(m) {
  return [m.type, m.name, m.color && m.color.getHex(), m.emissive && m.emissive.getHex(), m.emissiveIntensity, m.roughness, m.metalness, m.opacity, m.transparent, m.alphaTest,
    m.side, m.vertexColors, m.flatShading, m.depthWrite, texSig(m.map), texSig(m.normalMap), texSig(m.roughnessMap), texSig(m.metalnessMap), texSig(m.emissiveMap),
    texSig(m.aoMap), texSig(m.alphaMap)].join('|');
}
function slotClass(slot) { return slot === 'base' ? 'base' : slot === 'hair' || slot === 'beard' ? 'hair' : 'outfit'; }
const near = (a, b) => { for (let e = 0; e < 16; e++) if (Math.abs(a.elements[e] - b.elements[e]) > 1e-6) return false; return true; };
/** One geometry for the group, and for each skeleton slot of the merged mesh: which part, which of its bones, and the
 *  inverse bind matrix that skins it as before (part inverse * part bind matrix * inverse of the merged bind matrix). */
function mergeGroup(list) {
  // only what the material's program reads (the files also carry color_1, joints_1/weights_1, uv1 that three.js never
  // binds here); a part missing one of these, or with another layout, keeps the group apart
  const mat = list[0].sm.material, g0 = list[0].sm.geometry;
  const tex = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap'].map((k) => mat[k]).filter(Boolean);
  const names = ['position', 'normal', 'skinIndex', 'skinWeight'];
  if (tex.some((t) => (t.channel | 0) === 0)) names.push('uv');
  if (tex.some((t) => (t.channel | 0) === 1)) names.push('uv1');
  if (tex.some((t) => (t.channel | 0) > 1)) return null;
  if (mat.vertexColors) names.push('color');
  if (mat.normalMap && g0.attributes.tangent) names.push('tangent');
  let nv = 0, ni = 0;
  for (const { sm } of list) {
    const g = sm.geometry;
    if (Object.keys(g.morphAttributes).length || !g.index || (mat.normalMap && !!g.attributes.tangent !== !!g0.attributes.tangent)) return null;
    for (const n of names) {
      const a = g.attributes[n], b = g0.attributes[n];
      if (!a || !b || a.isInterleavedBufferAttribute || a.itemSize !== b.itemSize || a.normalized !== b.normalized || a.array.constructor !== b.array.constructor) return null;
    }
    nv += g.attributes.position.count; ni += g.index.count;
  }
  const invBM = list[0].sm.bindMatrix.clone().invert();
  const slots = [];        // [partIndex, boneIndex, inverse]
  const remaps = list.map(({ sm }, p) => {
    const si = sm.geometry.attributes.skinIndex, sw = sm.geometry.attributes.skinWeight, sk = sm.skeleton;
    const map = new Map();
    for (let v = 0; v < si.count; v++) for (let k = 0; k < 4; k++) {
      const i = si.getComponent(v, k);
      if (map.has(i) || !(sw.getComponent(v, k) > 0)) continue;
      const inv = sk.boneInverses[i].clone().multiply(sm.bindMatrix).multiply(invBM);
      let s = slots.findIndex(([q, j, m]) => list[q].sm.skeleton.bones[j] === sk.bones[i] && near(m, inv));
      if (s < 0) { s = slots.length; slots.push([p, i, inv]); }
      map.set(i, s);
    }
    return map;
  });
  if (!slots.length || slots.length > 255) return null;
  const out = new THREE.BufferGeometry();
  const arrays = {};
  for (const n of names) arrays[n] = new g0.attributes[n].array.constructor(nv * g0.attributes[n].itemSize);
  const index = new (nv > 65535 ? Uint32Array : Uint16Array)(ni);
  let vo = 0, io = 0;
  list.forEach(({ sm }, p) => {
    const g = sm.geometry, cnt = g.attributes.position.count, map = remaps[p];
    for (const n of names) {
      const a = g.attributes[n], s = a.itemSize;
      if (n === 'skinIndex') for (let v = 0; v < cnt * 4; v++) arrays[n][vo * 4 + v] = map.get(a.array[v]) ?? 0;
      else arrays[n].set(a.array.subarray(0, cnt * s), vo * s);
    }
    const ix = g.index.array;
    for (let i = 0; i < g.index.count; i++) index[io + i] = ix[i] + vo;
    vo += cnt; io += g.index.count;
  });
  for (const n of names) out.setAttribute(n, new THREE.BufferAttribute(arrays[n], g0.attributes[n].itemSize, g0.attributes[n].normalized));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingBox(); out.computeBoundingSphere();
  return { geometry: out, slots };
}
/** Merge a freshly assembled body's same-material parts (hero.js assemble). Returns how many meshes it saved. */
export function mergeBody(meshes, spec, maps) {
  const groups = new Map();
  for (const [slot, list] of Object.entries(meshes)) {
    for (const p of list) p.traverse((sm) => {
      if (!sm.isSkinnedMesh || Array.isArray(sm.material) || !sm.visible || !sm.skeleton || /Eyes/.test(sm.material.name)) return;   // eyes: custom_kit measures the head by them
      const isSkin = /Regular|Superhero|SuperHero/.test(sm.material.name);
      const own = !isSkin && maps[slot] && /Peasant|Ranger/.test(sm.material.name) ? (spec.map || {})[slot] : '';
      const dye = !isSkin && spec.dye && spec.dye[slot] ? JSON.stringify(spec.dye[slot]) : '';
      const k = `${slotClass(slot)}#${matSig(sm.material)}#${own}#${dye}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push({ slot, sm });
    });
  }
  let saved = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const ck = list.map((e) => e.sm.geometry.uuid).join(',');
    let m = mergeCache.get(ck);
    if (m === undefined) { m = mergeGroup(list); mergeCache.set(ck, m); }
    if (!m) continue;
    const first = list[0].sm;
    const merged = new THREE.SkinnedMesh(m.geometry, first.material);
    merged.name = first.name; merged.renderOrder = first.renderOrder; merged.userData.merged = list.length;
    const sk = new THREE.Skeleton(m.slots.map(([q, j]) => list[q].sm.skeleton.bones[j]), m.slots.map(([, , inv]) => inv.clone()));
    merged.bind(sk, first.bindMatrix.clone());
    first.parent.add(merged);
    for (const e of list) e.sm.removeFromParent();
    // the merged mesh stands for the group in the first part's slot; a part that was itself a list entry drops out
    const gone = new Set(list.map((e) => e.sm));
    for (const slot of new Set(list.map((e) => e.slot))) meshes[slot] = meshes[slot].filter((p) => !gone.has(p));
    meshes[list[0].slot].push(merged);
    saved += list.length - 1;
  }
  return saved;
}

// ---------- assemble ----------
export async function assemble(L, spec = {}) {
  const pack = PACK ? await PACK.then((m) => (m ? m.packFor(L) : null)) : null;   // heroart2: null with the flag off
  if (pack) spec = pack.spec(spec);
  const B = (pack ? pack.bases : BASES)[spec.base || 'male'];
  const [g, lib] = await Promise.all([L.gltf(B.url), pack ? pack.lib : L.clips()]);
  const parts = spec.parts || {};
  const urls = [];
  if (spec.hair) urls.push(['hair', pack ? pack.hairUrl(spec.hair) : `hair/${spec.hair}.gltf`]);
  if (spec.beard) urls.push(['beard', pack ? pack.hairUrl(spec.beard) : `hair/${spec.beard}.gltf`]);
  // our own outfits (src/render3d/outfit): no pack parts, the garments are built on the body below
  if (!spec.outfit) for (const [slot, file] of Object.entries(parts)) if (file) urls.push([slot, `mco/${file}.gltf`]);
  const loaded = await Promise.all(urls.map(([, u]) => L.gltf(u)));
  const maps = {};
  await Promise.all(Object.entries(spec.map || {}).map(async ([slot, u]) => { maps[slot] = await L.tex(u); }));

  // our own outfit: its geometry is built in slices first (the frame keeps running), so the assembly below is quick
  if (spec.outfit) {
    let src = null;
    g.scene.traverse((m) => { if (!src && m.isSkinnedMesh && (m.name === B.body || (m.parent && m.parent.name === B.body))) src = m; });
    if (src) await prepareOutfit(src, spec.outfit, spec.base || 'male');
  }
  const o = SkeletonUtils.clone(g.scene);
  const bones = {};
  o.traverse((b) => { if (b.isBone) bones[b.name] = b; });
  const arm = o.getObjectByName('Armature') || o;
  const covered = spec.outfit ? new Set() : new Set(Object.entries(parts).filter(([k, v]) => v && COVER[k]).map(([k]) => COVER[k]));
  const own = [];
  o.traverse((m) => { if (m.isSkinnedMesh) own.push(m); });
  if (!spec.outfit) for (const m of own) if (m.name === B.body || (m.parent && m.parent.name === B.body)) maskBody(m, covered, `${spec.base}|${[...covered].sort().join(',')}`);
  const meshes = { base: own };
  urls.forEach(([slot], i) => {
    const src = loaded[i].scene.getObjectByName('Armature') || loaded[i].scene;
    const list = [];
    for (const c of src.children) {
      if (c.isBone || c.type === 'Bone' || c.name === 'root') continue;
      const piece = c.clone(true);
      rebind(piece, bones);
      arm.add(piece);
      list.push(piece);
    }
    meshes[slot] = list;
  });
  if (spec.merge !== false) mergeBody(meshes, spec, maps);
  const mats = [];
  for (const [slot, list] of Object.entries(meshes)) {
    for (const p of list) p.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      m.material = m.material.clone();
      mats.push(m.material);
      const isSkin = /Regular|Superhero|SuperHero/.test(m.material.name);
      if (isSkin && spec.skinTint) m.material.color.multiply(new THREE.Color(spec.skinTint));
      if ((slot === 'hair' || slot === 'beard' || /Hair/.test(m.material.name)) && spec.hairColor && !/Eyes/.test(m.material.name)) m.material.color.set(spec.hairColor);
      if (!isSkin && maps[slot] && /Peasant|Ranger/.test(m.material.name)) m.material.map = maps[slot];
      if (!isSkin && spec.dye && spec.dye[slot]) dyeMaterial(m.material, spec.dye[slot]);
    });
  }
  const mixer = new THREE.AnimationMixer(o);
  const ch = { o, bones, mixer, meshes, mats, post: [], fx: [], spec, lib };
  if (spec.outfit) {
    const body = own.find((m) => m.name === B.body || (m.parent && m.parent.name === B.body));
    const of = buildOutfit(ch, spec.outfit, body, spec.base || 'male');
    for (const m of of.mats) mats.push(m);
  }
  ch.pelvisLen = bones.pelvis.position.length();
  ch.clip = (name) => clipFor(lib, name, ch.pelvisLen);
  ch.applyPost = () => { if (!ch.post.length) return; o.updateMatrixWorld(true); for (const f of ch.post) f(ch); };
  ch.socket = (boneName, { pos = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = {}) => {
    const h = new THREE.Group(); h.position.set(...pos); h.rotation.set(...rot); h.scale.setScalar(scale);
    bones[boneName].add(h);
    return h;
  };
  return ch;
}

// ---------- cape: built in code, re-shaped every frame from the live skeleton and pushed out of the body ----------
// Not a cloth simulation: it hangs from the shoulders, flares back by a drag amount (more when running), and every
// vertex is pushed out of capsules round the torso and legs. The mesh lives in world space (parent: `layer`).
// fit4: the cape's seat in a crouch or a lunge (addCape). back: from where down the neck-to-hips line (0 the neck, 1 the
// hips) the cape keeps behind it; k: how far behind, of the hip bar's radius. visuals3: back was [0.2, 0.55]. In the
// Inkblade's crouch (its fighting stance) the trunk leans 55 degrees and the upper back is the highest point, above
// the neck: the cape, hanging straight down from the shoulders, came out through the upper back there (220 mm on the
// male Stout by the node check, 286 mm by gearfit's pen), where the line had not started. It starts at the neck now,
// whole by a fifth of the way down (its top row, at the neck, moves a tenth of what the rest does).
export const CAPE_SEAT = { lean: [0.05, 0.14], k: 0.9, top: 0.06, full: -0.08, back: [-0.05, 0.2] };
export function addCape(ch, layer, { map = null, color = '#ffffff', len = 1.08, top = 0.36, bottom = 0.62, flare = 0.15, cols = 8, rows = 12, emissive = null } = {}) {
  const geo = new THREE.PlaneGeometry(1, 1, cols, rows);
  const mat = new THREE.MeshStandardMaterial({ color, map, roughness: 0.92, side: THREE.DoubleSide });
  if (emissive) { mat.emissive = new THREE.Color(emissive); mat.emissiveMap = map; mat.emissiveIntensity = 0.14; }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
  layer.add(mesh);
  const B = ch.bones;
  const P = geo.attributes.position, W = cols + 1;
  const tmp = new THREE.Vector3(), c = new THREE.Vector3();
  const pts = Array.from({ length: (rows + 1) * W }, () => new THREE.Vector3());
  const wp = {}; const names = ['upperarm_l', 'upperarm_r', 'neck_01', 'spine_01', 'spine_03', 'pelvis', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r'];
  for (const n of names) wp[n] = new THREE.Vector3();
  const caps = [['spine_01', 'spine_03', 0.175], ['pelvis', 'spine_01', 0.185],   // bodyfit: the clothes stand off the trunk now (outfit/shapes.js looseFill)
    ['thigh_l', 'calf_l', 0.105], ['thigh_r', 'calf_r', 0.105], ['calf_l', 'foot_l', 0.08], ['calf_r', 'foot_r', 0.08]];
  const capA = [], capV = caps.map(() => new THREE.Vector3()), capL = [], capR = [];
  const state = { flare, sway: 0 };
  // bodyfit: the cape hangs outside the thickest thing worn on the back, and over a skirt it clears the cloth on the thighs too
  const wornP = ch.outfit && ch.outfit.spec && ch.outfit.spec.pieces ? ch.outfit.spec.pieces : [];
  const coat = Math.max(0.008, ...wornP.filter((p) => ['cuirass', 'mantle', 'torso'].includes(p.shape) || (p.shape === 'panel' && p.back)).map((p) => p.off || 0));
  const backing = 0.13 + 2 * coat;
  caps[0][2] += Math.max(0, coat - 0.01); caps[1][2] += Math.max(0, coat - 0.02) / 2;
  if (ch.capeSkirts && ch.capeSkirts.length) { caps[2][2] += 0.03; caps[3][2] += 0.03; }
  // a bone's thickness scale in the world (the mean of its x and z axes' lengths; y runs along the bone)
  const thick = caps.map(() => 1);
  let kb = 1;
  const boneThick = (bn) => { const e = bn.matrixWorld.elements; return (Math.hypot(e[0], e[1], e[2]) + Math.hypot(e[8], e[9], e[10])) / 2; };
  // outfit2: the skirts' outlines (outfit/index.js ch.capeSkirts, bind space round the pelvis): a point of the cape
  // below the skirt's top is pushed out to that skirt's radius at its height and angle, round the hips' own axis
  const skirts = ch.capeSkirts && ch.capeSkirts.length ? ch.capeSkirts : null;
  const pv = new THREE.Vector3(), ws = new THREE.Vector3();
  let scl = 1;
  const skirtPush = (p) => {
    tmp.copy(p).sub(pv);
    const dn = -tmp.dot(hipU) / scl, xb = -tmp.dot(hipR) / scl, zb = -tmp.dot(hipB) / scl;
    for (const S of skirts) {
      const yb = S.pelvisY - dn;   // this point's height in the bind pose
      if (yb > S.y[0] + 0.02 || yb < S.y[2] - 0.06) continue;
      const t = Math.min(1, Math.max(0, (S.y[0] - yb) / (S.y[0] - S.y[2])));
      const z = zb - (S.cz - S.pelvisZ), rr = Math.hypot(xb, z);
      const f = (((Math.atan2(xb, z) / (Math.PI * 2)) % 1 + 1) % 1) * 16, b0 = Math.floor(f) % 16, b1 = (b0 + 1) % 16, u = f - Math.floor(f);
      const at = (q) => S.r[q][b0] * (1 - u) + S.r[q][b1] * u;
      let R = (t < 0.5 ? at(0) + (at(1) - at(0)) * t * 2 : at(1) + (at(2) - at(1)) * (t - 0.5) * 2);
      if (!(R > 0) || rr >= R + 0.025 || rr < 1e-4) continue;
      R *= kb;   // gearfit: a Strong or Stout body's skirts stand wider (the thighs' and trunk's own thickness)
      if (rr >= R + 0.025) continue;
      const k = (R + 0.025) / rr - 1;   // out along the horizontal from the hips' axis
      p.addScaledVector(hipR, -xb * k * scl).addScaledVector(hipB, -z * k * scl);
    }
  };
  // bodyfit: the skirt's outline turns with the hips, not the shoulders: in a cast or a swing the two are twisted apart
  // and the robe came through the cape in a patch
  const hipR = new THREE.Vector3(), hipU = new THREE.Vector3(), hipB = new THREE.Vector3();
  const right = new THREE.Vector3(), up = new THREE.Vector3(), back = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0), mid = new THREE.Vector3();
  const tw = new THREE.Vector3(), f1 = new THREE.Vector3(), hk = new Float32Array(rows + 1), q0 = new THREE.Quaternion(), qT = new THREE.Quaternion(), qk = new THREE.Quaternion();
  const sm = (a, b, x) => { const q = Math.max(0, Math.min(1, (x - a) / (b - a))); return q * q * (3 - 2 * q); };
  const CAPE_TWIST = [25 * Math.PI / 180, 45 * Math.PI / 180];
  // fit4: the seat. In a deep crouch or a lunge the hips go back behind the shoulders, and the cape, hanging from the
  // shoulders, fell in front of the seat: the thigh bars pushed it down between the legs and its hem showed between the
  // knees from the front (Inkblade crouch, 289 mm through the body on the male Stout after fit3). Below the hips the
  // cape is kept behind the seat (the hips' back made level, the hip bar's own radius) as far as the hips sit behind
  // the neck (CAPE_SEAT lean: nothing standing, all of it from a crouch's lean).
  const seatB = new THREE.Vector3(); let seatK = 0, seatR = 0;
  const reshape = () => {
    for (const n of names) wp[n].setFromMatrixPosition(B[n].matrixWorld);   // applyPost has just brought them up to date
    right.copy(wp.upperarm_r).sub(wp.upperarm_l); const shoulderW = right.length() * 0.75; right.normalize();
    up.copy(wp.neck_01).sub(wp.spine_01).normalize();
    back.crossVectors(right, up).normalize();
    mid.copy(wp.upperarm_l).add(wp.upperarm_r).multiplyScalar(0.5); mid.y = wp.neck_01.y - 0.02;
    hipR.copy(wp.thigh_r).sub(wp.thigh_l).normalize(); hipU.copy(wp.spine_01).sub(wp.pelvis).normalize(); hipB.crossVectors(hipR, hipU).normalize(); hipU.crossVectors(hipB, hipR);
    ch.o.getWorldScale(ws); scl = ws.y || 1;   // (fit4: always; the seat uses it too)
    if (skirts) pv.copy(wp.pelvis);
    // gearfit: the capsules are as thick as the wearer (height and build: custom_kit.js applyBuild scales a bone across
    // its thickness), measured from the live bones, so a Strong or Stout trunk and thighs never show through the cape
    for (let q = 0; q < caps.length; q++) thick[q] = Math.max(1, boneThick(B[caps[q][0]]), boneThick(B[caps[q][1]]));   // never thinner than tuned
    for (let q = 0; q < caps.length; q++) { capA[q] = wp[caps[q][0]]; capV[q].copy(wp[caps[q][1]]).sub(capA[q]); capL[q] = 1 / (capV[q].lengthSq() || 1); capR[q] = caps[q][2] * thick[q] + 0.03; }
    kb = Math.max(1, Math.max(boneThick(B.thigh_l), boneThick(B.thigh_r), boneThick(B.spine_01)) / scl);
    tmp.copy(wp.spine_03).sub(mid); mid.addScaledVector(back, Math.max(0.1, tmp.dot(back) + backing));
    seatB.copy(hipB); seatB.y = 0;
    if (seatB.lengthSq() > 1e-6) { seatB.normalize(); tmp.copy(wp.pelvis).sub(wp.neck_01); seatK = sm(CAPE_SEAT.lean[0] * scl, CAPE_SEAT.lean[1] * scl, tmp.dot(seatB)); } else seatK = 0;
    seatR = capR[1] * CAPE_SEAT.k;
    const segLen = len / rows;
    // the turn from the shoulders' frame to the hips' (about the vertical only: a lean is the shoulders')
    tw.copy(back); tw.y = 0; f1.copy(hipB); f1.y = 0;
    let twist = 0;
    if (tw.lengthSq() > 1e-6 && f1.lengthSq() > 1e-6) { qT.setFromUnitVectors(tw.normalize(), f1.normalize()); twist = Math.acos(Math.max(-1, Math.min(1, tw.dot(f1)))); } else qT.identity();
    // only a big turn (a cut's wind-up, 25 to 45 degrees and more) standing: on the move (the flare up) the run's own
    // shoulder swing keeps the old hang, which the flare carries well behind the legs (turned, the hem swung into them)
    const tk = sm(CAPE_TWIST[0], CAPE_TWIST[1], twist) * (1 - sm(0.2, 0.45, state.flare));
    for (let i = 0; i <= rows; i++) hk[i] = tk * sm(0.3, 0.8, i / rows);
    for (let j = 0; j < W; j++) {
      const u = j / cols - 0.5;
      pts[j].copy(mid).addScaledVector(right, u * Math.max(top, shoulderW * 0.9)).addScaledVector(back, -Math.cos(u * Math.PI) * 0.04 + 0.04);
    }
    for (let i = 1; i <= rows; i++) {
      const t = i / rows, w = top + (bottom - top) * Math.min(1, t * 1.4);
      for (let j = 0; j < W; j++) {
        const u = j / cols - 0.5, prev = pts[(i - 1) * W + j];
        const fold = Math.sin(u * Math.PI * 4 + 0.6) * 0.035 * t;
        const p = pts[i * W + j];
        p.copy(pts[j]).addScaledVector(right, u * (w - top)).addScaledVector(down, t * len * 0.98)
          .addScaledVector(back, state.flare * t * t * len + fold + 0.02 * t).addScaledVector(right, state.sway * t * t);
        // fit3: below the waist the cape hangs square to the hips, not the shoulders: in a cut the shoulders turn far
        // from the hips and the cape's lower edge swung round in front of the back leg (slivers of cape through it)
        // (the shoulders' hang turned about the cape's top by the turn from the shoulders' frame to the hips', in
        // part: square, the turn is nothing and nothing changes)
        if (hk[i] > 0) { qk.slerpQuaternions(q0, qT, hk[i]); p.sub(mid).applyQuaternion(qk).add(mid); }
        tmp.copy(p).sub(prev); const d = tmp.length(); if (d > segLen * 1.06) p.copy(prev).addScaledVector(tmp, segLen * 1.06 / d);
        for (let q = 0; q < caps.length; q++) {
          // (bodyfit: the bars' numbers once a frame, plain arithmetic for the many points that are clear)
          const A = capA[q], s = capV[q], rr = capR[q], ax = p.x - A.x, ay = p.y - A.y, az = p.z - A.z;
          let h = (ax * s.x + ay * s.y + az * s.z) * capL[q]; h = h < 0 ? 0 : h > 1 ? 1 : h;
          const dx = ax - s.x * h, dy = ay - s.y * h, dz = az - s.z * h, d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < rr * rr) {
            const dd = Math.sqrt(d2); tmp.set(dx, dy, dz); c.set(A.x + s.x * h, A.y + s.y * h, A.z + s.z * h); if (dd < 1e-4) tmp.copy(back); else tmp.multiplyScalar(1 / dd);
            // fit3: out to the back, never the front: in a crouch or a lunge the shoulders come forward over the hips and
            // the cape fell inside the trunk, so it was pushed out the front and the hips stood 40 cm out through it
            const fb = tmp.dot(back); if (fb < 0) tmp.addScaledVector(back, -2 * fb);
            p.copy(c).addScaledVector(tmp, rr); }
        }
        if (seatK > 0) {   // fit4: behind the back and the seat in a crouch or a lunge
          // the nearest point of the line from the neck to the hips: down the back (past the shoulders' rows) the cape
          // keeps behind it, below the hips behind the seat (a deep crouch's trunk lies forward over the knees, and the
          // cape, hanging straight down from the shoulders, went through the chest and out between the knees)
          const vx = wp.pelvis.x - wp.neck_01.x, vy = wp.pelvis.y - wp.neck_01.y, vz = wp.pelvis.z - wp.neck_01.z;
          let h = ((p.x - wp.neck_01.x) * vx + (p.y - wp.neck_01.y) * vy + (p.z - wp.neck_01.z) * vz) / (vx * vx + vy * vy + vz * vz || 1);
          h = h < 0 ? 0 : h > 1 ? 1 : h;
          const fy = h < 1 ? sm(CAPE_SEAT.back[0], CAPE_SEAT.back[1], h) : sm(wp.pelvis.y + CAPE_SEAT.top * scl, wp.pelvis.y + CAPE_SEAT.full * scl, p.y);
          const dz = (p.x - wp.neck_01.x - vx * h) * seatB.x + (p.z - wp.neck_01.z - vz * h) * seatB.z;
          if (fy > 0 && dz < seatR) p.addScaledVector(seatB, (seatR - dz) * seatK * fy);
        }
        if (state.floor != null && p.y < state.floor) p.y = state.floor;
        if (skirts) skirtPush(p);   // a robe or coat under it: hang just clear of its own outline
      }
    }
    for (let k = 0; k < pts.length; k++) P.setXYZ(k, pts[k].x, pts[k].y, pts[k].z);
    P.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere();
  };
  ch.post.push(reshape);
  ch.cape = { mesh, state, reshape };
  return mesh;
}
