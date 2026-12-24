// The outfit material: three.js MeshStandardMaterial with one shader hook, shared by every garment kind.
// - colour by dye channel (per vertex aDye.x): 0 primary, 1 secondary, 2 trim, 3 metal fittings, 4 stitching
// - the kind's detail texture (tex.js) sampled tri-planar in BIND space (the mesh's own position attribute before
//   skinning), so the weave, grain or rings stick to the garment while it moves and no garment needs UVs
// - a bump from the detail's height, roughness and metal from the kind and the detail, wear and dirt (aDye.y)
// - an optional rarity glow on trim and fittings (slow pulse) and a rim light
// Every material has its OWN uniforms (read live, so a re-dye shows at once); the program key is a hash of the hook's
// code, so materials share one program per shader variant and never each other's values.
import * as THREE from '../../vendor/three/three.module.min.js';
import { detailTex } from './tex.js';
import { LAP_VERT_PARS, LAP_VERT_MAIN } from './lap.js';
import { PUSH_VERT_PARS, PUSH_VERT_MAIN, PUSH_NORMAL_MAIN } from './push.js';

// PBR by kind (tuned by eye against the game's noon and dusk lights; see tools/outfitforge/preview.html)
export const KIND = {
  cloth: { tex: 'cloth', scale: 7.0, bump: 0.9, rough: 0.9, metal: 0.0, dirt: 1.0 },
  quilt: { tex: 'quilt', scale: 5.0, bump: 1.6, rough: 0.92, metal: 0.0, dirt: 1.0 },
  leather: { tex: 'leather', scale: 4.0, bump: 0.8, rough: 0.6, metal: 0.0, dirt: 0.8 },
  // metals (outfit2, 2026-11-29): plate read as a mirror under the room light and the sky, so both are rougher and
  // less metallic (worked steel, not chrome), and the brushed detail varies the roughness more than it did
  mail: { tex: 'mail', scale: 16.0, bump: 2.2, rough: 0.5, metal: 0.78, dirt: 0.6 },
  plate: { tex: 'plate', scale: 2.5, bump: 0.45, rough: 0.56, metal: 0.72, dirt: 0.5 },
  fur: { tex: 'fur', scale: 6.0, bump: 1.4, rough: 0.95, metal: 0.0, dirt: 0.6 },
};
// dye channels: one set of four per slot (aDye.x = slot * 4 + role), plus the metal fittings
export const SLOTS = ['chest', 'legs', 'feet', 'hands', 'head'];
export const ROLES = { primary: 0, secondary: 1, trim: 2, stitch: 3 };
export const METAL_CH = 20;
export const channelOf = (slot, role) => (role === 'metal' ? METAL_CH : Math.max(0, SLOTS.indexOf(slot || 'chest')) * 4 + (ROLES[role || 'primary'] || 0));
export const CHANNELS = ROLES;

const VERT_PARS = `
attribute vec2 aDye; varying vec2 vDye; varying vec3 vBP; varying vec3 vBN;`;
const VERT_MAIN = `
vDye = aDye; vBP = position; vBN = normal;`;
const FRAG_PARS = `
uniform vec3 uC[21]; uniform float uM[21]; uniform vec3 uGl[5]; uniform sampler2D uDetail; uniform float uScale, uBump, uRough, uDirt, uRimPow, uTime, uMask;
uniform vec3 uRim; varying vec2 vDye; varying vec3 vBP; varying vec3 vBN;
vec4 lr_tri(vec3 p, vec3 n) {
  vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z + 1e-5);
  return texture2D(uDetail, p.zy) * w.x + texture2D(uDetail, p.xz) * w.y + texture2D(uDetail, p.xy) * w.z;
}
vec3 lr_bump(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
  vec3 vSigmaX = normalize(dFdx(surf_pos)); vec3 vSigmaY = normalize(dFdy(surf_pos));
  vec3 R1 = cross(vSigmaY, surf_norm); vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}`;
const FRAG_COLOR = `
vec4 lrT = lr_tri(vBP * uScale, normalize(vBN));
int lrCi = int(vDye.x + 0.5); int lrSlot = min(lrCi / 4, 4); int lrRole = lrCi - (lrCi / 4) * 4;
float lrCh = float(lrRole);
vec3 lrBase = uC[lrCi];
float lrMet = uM[lrCi];
if (lrCi < 20 && lrRole == 3) { float dash = step(0.45, fract(dot(vBP, vec3(61.0, 67.0, 59.0)))); lrBase = mix(uC[lrSlot * 4] * 0.45, uC[lrSlot * 4 + 2] * 1.1, dash); }
if (lrCi >= 20) lrCh = 2.0;
float lrDirt = clamp(vDye.y * uDirt, 0.0, 1.0);
vec3 lrCol = lrBase * (0.5 + lrT.r);
lrCol = mix(lrCol, lrCol * vec3(0.55, 0.5, 0.44), lrDirt * 0.75);
diffuseColor.rgb *= lrCol;`;
const FRAG_ROUGH = `
roughnessFactor = clamp(uRough + (lrT.b - 0.5) * 0.7 + lrDirt * 0.25 - lrMet * 0.06 * (1.0 - lrDirt), 0.3, 1.0);`;
const FRAG_METAL = `
metalnessFactor = lrMet * mix(1.0, lrT.a, uMask * step(lrCh, 0.5) * step(float(lrCi), 19.5)) * (1.0 - lrDirt * 0.5);`;
const FRAG_NORMAL = `
{ float lrH = lrT.g; normal = lr_bump(-vViewPosition, normal, vec2(dFdx(lrH), dFdy(lrH)) * uBump * 0.02, faceDirection); }`;
const FRAG_EMIT = `
{ float lrTrim = (lrCi < 20 && lrRole == 2) ? 1.0 : 0.0;
  totalEmissiveRadiance += uGl[lrSlot] * lrTrim * (0.75 + 0.25 * sin(uTime * 2.2 + vBP.y * 7.0));
  float fr = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), uRimPow); totalEmissiveRadiance += uRim * fr; }`;

function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
export const OUTFIT_PROGRAM_KEY = 'lr_outfit_' + hashStr(VERT_PARS + VERT_MAIN + LAP_VERT_PARS + LAP_VERT_MAIN + PUSH_VERT_PARS + PUSH_VERT_MAIN + PUSH_NORMAL_MAIN + FRAG_PARS + FRAG_COLOR + FRAG_ROUGH + FRAG_METAL + FRAG_NORMAL + FRAG_EMIT);

const col = (c) => new THREE.Color(c);
const DEF = { primary: '#808080', secondary: '#5a4a3a', trim: '#c9a24c' };
/** One garment material for one hero. dyes: { chest: { primary, secondary, trim, trimMetal, glow: [hex, k] }, legs, ... },
 *  metal: hex (buckles, rivets, fittings); rim: [hex, k, pow] or null. */
export function outfitMaterial(kind, { dyes = {}, metal = '#b9c0c8', rim = null } = {}) {
  const K = KIND[kind] || KIND.cloth;
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: K.rough, metalness: K.metal, name: 'lr_outfit_' + kind });
  const metalKind = K.metal > 0.5;
  const C = [], Mt = [], Gl = [];
  for (const s of SLOTS) {
    const d = { ...DEF, ...(dyes[s] || {}) };
    C.push(col(d.primary), col(d.secondary), col(d.trim), col(d.trim));
    Mt.push(K.metal, metalKind ? K.metal * 0.7 : 0.0, d.trimMetal || metalKind ? 0.85 : 0.0, 0.0);
    Gl.push(d.glow ? col(d.glow[0]).multiplyScalar(d.glow[1]) : new THREE.Color(0, 0, 0));
  }
  C.push(col(metal)); Mt.push(0.78);
  const U = {
    uC: { value: C }, uM: { value: Mt }, uGl: { value: Gl },
    uDetail: { value: detailTex(K.tex) }, uScale: { value: K.scale }, uBump: { value: K.bump }, uRough: { value: K.rough }, uDirt: { value: K.dirt },
    uRim: { value: rim ? col(rim[0]).multiplyScalar(rim[1]) : new THREE.Color(0, 0, 0) }, uRimPow: { value: rim ? rim[2] || 3 : 3 },
    uTime: { value: 0 }, uMask: { value: K.tex === 'mail' ? 1 : 0 },
    // the lap fold (lap.js): pelvis and thigh bone indices, the thighs' bind axes (index.js buildOutfit sets them)
    uLapB: { value: new THREE.Vector3(0, 0, 0) }, uLapUL: { value: new THREE.Vector3(0, -1, 0) }, uLapUR: { value: new THREE.Vector3(0, -1, 0) },
    // the leg push-out (push.js, outfit4): thigh and calf bone indices, their joints, axes, lengths and fades (bind space;
    // index.js buildOutfit sets them)
    uPushB: { value: new THREE.Vector4(0, 0, 0, 0) }, uPushH: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) }, uPushU: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, -1, 0)) },
    uPushL: { value: new THREE.Vector4() }, uPushS0: { value: new THREE.Vector4() }, uPushS1: { value: new THREE.Vector4(1, 1, 1, 1) },
    // the upper arm push (push.js, fit4): upper arm bones, joints, axes, lengths, fade; the chest bone and its trunk
    // ellipse (a, b, centre z), the gate's fade (e0, e1) and its heights (y0, y1)
    uArmB: { value: new THREE.Vector2(0, 0) }, uArmH: { value: [0, 1].map(() => new THREE.Vector3()) }, uArmU: { value: [0, 1].map(() => new THREE.Vector3(1, 0, 0)) },
    uArmL: { value: new THREE.Vector2() }, uArmS: { value: new THREE.Vector3(0, 1, 0.025) }, uTrB: { value: 0 }, uTrE: { value: new THREE.Vector3(1, 1, 0) }, uTrK: { value: new THREE.Vector4(0, 1, 9, 10) },
  };
  mat.userData.outfit = U;
  mat.userData.kind = kind;
  mat.onBeforeCompile = (sh) => {
    const own = mat.userData.outfit;           // the material's own uniform objects, never another's
    for (const k of Object.keys(own)) sh.uniforms[k] = own[k];
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + VERT_PARS + LAP_VERT_PARS + PUSH_VERT_PARS).replace('#include <begin_vertex>', '#include <begin_vertex>' + VERT_MAIN)
      .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>' + PUSH_NORMAL_MAIN)
      .replace('#include <skinning_vertex>', '#include <skinning_vertex>' + LAP_VERT_MAIN + PUSH_VERT_MAIN);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + FRAG_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>' + FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>' + FRAG_ROUGH)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>' + FRAG_METAL)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + FRAG_NORMAL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + FRAG_EMIT);
  };
  mat.customProgramCacheKey = () => OUTFIT_PROGRAM_KEY;
  return mat;
}

/** Re-dye a built outfit material in place (shows next frame, no shader rebuild). */
export function redyeOutfit(mat, slot, { primary, secondary, trim } = {}) {
  const U = mat.userData.outfit;
  if (!U) return mat;
  const b = SLOTS.indexOf(slot) * 4;
  [primary, secondary, trim, trim].forEach((c, i) => { if (c) U.uC.value[b + i].set(c); });
  return mat;
}
