// Low props in the see-through cutaway (look1, 2026-12-01: the critic's "dither square at the spawn", rescore Top 10
// item 1). The start realms spawn the hero just behind a well, and the see-through cone (zone3d.js SEE: static scenery
// between the camera and the hero faded to about 25% in a soft cone) cut the well's roof and ring into a checker box
// round the hero's feet. A prop no taller than LOW.top (a well with its roof 2.55 m, carts and stalls 2.4 m, fences,
// barrels, signs, bushes, rocks) now stays solid where it only hides the hero's legs or the ground round the hero. It
// thins (to LOW.floor coverage, soft edged) only where it covers the hero's upper body, chest to the top of the head
// (LOW.lo..hi m, LOW.r0..r1 m off it, seen at the hero's depth), which a low prop does only when the hero stands right
// behind or under it (Emberpeak's spawn is under the well roof's eave). Taller scenery (roofs, trees, lamp posts,
// walls) keeps today's cone, so Willowmere's roofs and trees still fade.
//
// Marked per object when the zone is built (zone3d.js batcher): merged pieces carry lrBld = LOW_BLD (building slots
// are 1 and up, everything else 0), and an instanced chunk that holds any low instance gets a light copy of its
// geometry with a per-instance lrBld (lowCopy). The shader reads both through the same vLrBld and calls lrLow.
// DOM free (three.js only), so the tests can build boxes and geometries and check the cover with lowCover.
//
//   isLow(box3) -> bool                    a prop's world box: low enough to stay solid round the hero
//   lowCopy(geo, [0 | -1 per instance])    a copy sharing the model's buffers, plus a per-instance lrBld
//   disposeLowCopy(geo)                    frees only that lrBld buffer (the model's buffers stay cached)
//   lowCover(P, cam, focus) -> 0..1        the coverage lrLow gives a low prop's point P (JS twin of LOW_GLSL)
//   LOW_GLSL                               the fragment function (uses the SEE uniforms uCam, uFocus, uSeeR)
import * as THREE from '../vendor/three/three.module.min.js';

export const LOW = { top: 2.7, lo: 1.2, hi: 1.75, r0: 0.12, r1: 0.3, floor: 0.12 };
export const LOW_BLD = -1;

/** A prop's world box (or null) -> is it low enough to stay solid round the hero. */
export function isLow(box) {
  if (!box || box.isEmpty()) return false;
  const h = box.max.y - box.min.y;
  return h > 0 && h <= LOW.top;
}

/** A light copy of a kit geometry (its buffers shared, never re-uploaded) with a per-instance lrBld: -1 low, 0 not. */
export function lowCopy(geo, low) {
  const g = new THREE.BufferGeometry();
  g.index = geo.index;
  for (const n of Object.keys(geo.attributes)) g.attributes[n] = geo.attributes[n];
  g.groups = geo.groups; g.boundingBox = geo.boundingBox; g.boundingSphere = geo.boundingSphere;
  g.setAttribute('lrBld', new THREE.InstancedBufferAttribute(new Float32Array(low), 1));
  g.userData.lowCopy = true;
  return g;
}

/** Free only a lowCopy's own lrBld buffer: the shared kit buffers stay with the cached model (zone3d.js dispose). */
export function disposeLowCopy(g) {
  if (!g || !g.userData || !g.userData.lowCopy) return;
  const own = g.attributes.lrBld;
  g.attributes = own ? { lrBld: own } : {};
  g.index = null;
  g.dispose();
}

const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** JS twin of lrLow: the coverage (LOW.floor..1) of a low prop's point P, with the camera at cam and the hero's
 *  focus (its position at 1.0 m, as renderer3d.js sets uFocus) at focus. 1 = drawn solid. Plain {x, y, z} objects. */
export function lowCover(P, cam, focus) {
  const V = (o) => new THREE.Vector3(o.x, o.y, o.z);
  const c = V(cam), f = V(focus), p = V(P);
  const d = f.clone().sub(c), L = d.length(), n = d.clone().divideScalar(L), t = p.clone().sub(c).dot(n);
  if (t <= 0 || t > L - 0.3) return 1;
  let r = n.clone().cross(new THREE.Vector3(0, 1, 0));
  r = r.lengthSq() > 1e-6 ? r.normalize() : new THREE.Vector3(1, 0, 0);
  const u = r.clone().cross(n);
  const A = new THREE.Vector3(f.x, f.y + LOW.lo - 1, f.z).sub(c), B = new THREE.Vector3(f.x, f.y + LOW.hi - 1, f.z).sub(c);
  const pc = p.clone().sub(c);
  const sp = [pc.dot(r) / t, pc.dot(u) / t], sa = [A.dot(r) / A.dot(n), A.dot(u) / A.dot(n)], sb = [B.dot(r) / B.dot(n), B.dot(u) / B.dot(n)];
  const ab = [sb[0] - sa[0], sb[1] - sa[1]], ap = [sp[0] - sa[0], sp[1] - sa[1]];
  const k = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1]) / Math.max(ab[0] * ab[0] + ab[1] * ab[1], 1e-8)));
  const dist = Math.hypot(ap[0] - ab[0] * k, ap[1] - ab[1] * k) * L;
  return LOW.floor + (1 - LOW.floor) * sm(LOW.r0, LOW.r1, dist);
}

/** The fragment function (zone3d.js seeThrough): a low prop's coverage, as lowCover. */
export const LOW_GLSL = `float lrLow(vec3 P) {
  if (uSeeR <= 0.0) return 1.0;
  vec3 d = uFocus - uCam; float L = length(d); vec3 n = d / L; float t = dot(P - uCam, n);
  if (t <= 0.0 || t > L - 0.3) return 1.0;
  vec3 r = cross(n, vec3(0.0, 1.0, 0.0)); r = dot(r, r) > 1e-6 ? normalize(r) : vec3(1.0, 0.0, 0.0); vec3 u = cross(r, n);
  vec3 A = vec3(uFocus.x, uFocus.y + ${(LOW.lo - 1).toFixed(2)}, uFocus.z) - uCam, B = vec3(uFocus.x, uFocus.y + ${(LOW.hi - 1).toFixed(2)}, uFocus.z) - uCam;
  vec2 sp = vec2(dot(P - uCam, r), dot(P - uCam, u)) / t, sa = vec2(dot(A, r), dot(A, u)) / dot(A, n), ab = vec2(dot(B, r), dot(B, u)) / dot(B, n) - sa;
  float k = clamp(dot(sp - sa, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
  return mix(${LOW.floor.toFixed(2)}, 1.0, smoothstep(${LOW.r0.toFixed(2)}, ${LOW.r1.toFixed(2)}, length(sp - sa - ab * k) * L));
}`;

// ---- soft cutaway (look4, 2026-12-02: the critic's rescore rows 19 to 22 and Top 10 item 1, "screen-door dither")
// The see-through used to thin scenery with an ordered (Bayer) dither: no sorting needed, but at 25% it reads as a
// screen-door stipple over a third of a horizon frame. Now each patched material has its own switch (softUniform): on,
// the opaque pass drops every fragment the cutaway would thin (SOFT_DISCARD, before the dither line, which then never
// fires), and see_ghost.js draws the pieces that can hold such fragments a second time as real alpha (lrGA = the
// coverage the dither stood in for), depth first so only the nearest faded surface shows. A material whose ghost
// programs are not compiled yet keeps the dither (its switch stays off), so nothing ever vanishes.
//   softUniform(mat)  the material's own { value: 0 | 1 } (zone3d.js seeThrough puts it on the shader as uSeeSoft)
//   SEE_DISCARD       the dither line (lod_kit.js twins strip it, and SOFT_DISCARD; the ghosts strip both)
//   GHOST_END         a marker right after the see-through block: the ghosts put their own discard there
const softU = new WeakMap();
export function softUniform(mat) {
  let u = softU.get(mat);
  if (!u) { u = { value: 0 }; softU.set(mat, u); }
  return u;
}
export const SEE_DISCARD = 'if (lrC < 0.999 && lrC <= lrBayer(gl_FragCoord.xy) + 0.001) discard;';
export const SOFT_DISCARD = 'if (uSeeSoft > 0.5 && lrC < 0.999) discard;';
export const GHOST_END = '/*lrGhostEnd*/';
