// Leg push-out (outfit4, 2026-11-29): skirts and tassets never sink into a raised thigh or a bent shin.
//
// In a crouch, a sit, a fall or a big swing a skirt vertex blended between the hips and a thigh lands on the chord
// between them, inside the thigh, and a hem carried by the thigh past a bent knee cuts through the shin (outfit2 and
// outfit3: no set of skin weights fixes it, and outfit3's lap fold, which PRESSED the cloth down onto the thigh, let
// the layers under it show through). This only ever pushes OUT: after skinning, a skirt vertex closer to a leg bone's
// axis (thigh or calf, each side) than its floor is moved straight out from that axis to the floor. The floor is the
// body's own radius round that bone (limbTable) plus a clearance that grows with the piece's own rest offset, so a
// robe's layers keep their rest order over the leg (an inner layer's floor is always under an outer layer's, and
// pushing out never moves a vertex inwards, so two layers in order stay in order; between knees held together a
// vertex pushed out of one thigh can land in the other, a handful per sit, qa/tests/outfit4.test.mjs). It is also
// never more than the vertex's own rest distance from that axis, so a vertex that rides the bone rigidly (every
// vertex at rest, and nearly all of them in a walk) is never moved.
//
//   pushRig(A)                          -> { bones: [thigh_l, thigh_r, calf_l, calf_r], axes: [{ h, u, len }] } (bind)
//   pushRadii(A, data, { off })         -> Float32Array(4 per vertex: the floor round each of those bones) or null
//   applyPush(out, M, R, i, rig)        the push on one skinned vertex (M: flattened bone offset matrices), as the GPU
//   applyDrape(out, M, i, P, J, W, rig, lrig)  the knee drape on one skinned vertex (before the push), as the GPU
//   PUSH_VERT_PARS / PUSH_VERT_MAIN     the shader side (material.js), after the skinning and the lap fold
//   PUSH_NORMAL_MAIN                    the knee drape on the normal (after three's skinnormal_vertex)
//
// The knee drape: a long skirt rides its thigh rigidly, so in a sit or a crouch everything below the knee stood out
// level in front of the hero like a board (and in a sit on the ground, a wall in front of the face), and a bent shin
// cut up through it. As a thigh swings forward from the pelvis (lap.js lapLift: nothing in a walk, all of it from
// about 90 degrees), the thigh's share of a skirt vertex below the knee is handed to the calf on that side, so the
// cloth past the knee falls along the shin the way a robe falls off a seated knee. Skin blending is linear, so this
// is the skinned vertex plus share x (calf - thigh) x bind position. Every layer of a robe takes the same share at the
// same place, so the layers keep their order.

import { lapLift } from './lap.js';

// gap: the clearance over the body for a piece with no offset; layer: the share of the piece's own rest offset added
// to it (1: a robe's layers stay as far apart over the leg as at rest); s0 / s1: where down each axis (metres from its
// joint) the push starts and is whole (thighs: above it the hip crease and the seat, where the table holds the buttock
// and pushing would bulge the waist; calves: from the knee); past: how far past the next joint the bone still pushes.
export const PUSH = { gap: 0.004, layer: 1, thigh: { s0: 0.05, s1: 0.14, past: 0.05 }, calf: { s0: -0.02, s1: 0.04, past: 0.0 } };
// the knee drape: on, and where along the thigh (metres from the knee joint, bind space) the hand-over to the calf
// starts and is whole (a wider band, from 10 cm above the knee, bent the Mender's overskirt above the knee across the
// short top skirt and showed white teeth through it in a side view of a sit: stills). The shader takes PUSH and DRAPE
// when this module loads; flipping them later changes the CPU side (clipcheck, tests) only.
export const DRAPE = { on: true, k0: -0.04, k1: 0.04 };
const LIMBS = [['thigh_l', 'calf_l', 'thigh'], ['thigh_r', 'calf_r', 'thigh'], ['calf_l', 'foot_l', 'calf'], ['calf_r', 'foot_r', 'calf']];
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const S0 = -0.1, SB = 0.02, NS = 36, NA = 24;

export function pushRig(A) {
  if (A._pushRig) return A._pushRig;
  const axes = LIMBS.map(([b, c, kind]) => {
    const h = A.bind[b], k = A.bind[c];
    const u = [k[0] - h[0], k[1] - h[1], k[2] - h[2]], l = Math.hypot(u[0], u[1], u[2]) || 1;
    return { h, u: u.map((x) => x / l), len: l, ...PUSH[kind] };
  });
  A._pushRig = { bones: LIMBS.map(([b]) => A.bone(b)), axes };
  return A._pushRig;
}
// a frame round an axis: e1 is the body's front (+z) made square to the axis
function frame(u) {
  let e1 = [-u[0] * u[2], -u[1] * u[2], 1 - u[2] * u[2]];
  const l = Math.hypot(e1[0], e1[1], e1[2]) || 1; e1 = e1.map((x) => x / l);
  const e2 = [u[1] * e1[2] - u[2] * e1[1], u[2] * e1[0] - u[0] * e1[2], u[0] * e1[1] - u[1] * e1[0]];
  return { e1, e2 };
}
// the body's radius round a bone's axis, by distance down the axis and angle round it (the body vertices that ride
// that bone), grown by its neighbours and averaged once so it is smooth (the same table as lap.js thighTable, for any
// leg bone), cached on the body analysis
function limbTable(A, li) {
  const key = '_pushT' + li;
  if (A[key]) return A[key];
  const rig = pushRig(A), ax = rig.axes[li], bi = rig.bones[li];
  const { e1, e2 } = frame(ax.u);
  const R = new Float32Array(NS * NA);
  for (let v = 0; v < A.count; v++) {
    let w = 0;
    for (let q = 0; q < 4; q++) if (A.j[v * 4 + q] === bi) w += A.w[v * 4 + q];
    if (w < 0.3) continue;
    const d = [A.pos[v * 3] - ax.h[0], A.pos[v * 3 + 1] - ax.h[1], A.pos[v * 3 + 2] - ax.h[2]];
    const s = d[0] * ax.u[0] + d[1] * ax.u[1] + d[2] * ax.u[2];
    const si = Math.floor((s - S0) / SB);
    if (si < 0 || si >= NS) continue;
    const x = d[0] * e1[0] + d[1] * e1[1] + d[2] * e1[2], y = d[0] * e2[0] + d[1] * e2[1] + d[2] * e2[2];
    const ai = Math.floor(((Math.atan2(y, x) / (Math.PI * 2)) + 1) % 1 * NA) % NA;
    const r = Math.hypot(x, y);
    if (r > R[si * NA + ai]) R[si * NA + ai] = r;
  }
  for (let pass = 0; pass < 3; pass++) for (let si = 0; si < NS; si++) for (let ai = 0; ai < NA; ai++) {
    if (R[si * NA + ai]) continue;
    const nb = [R[si * NA + (ai + 1) % NA], R[si * NA + (ai + NA - 1) % NA], si > 0 ? R[(si - 1) * NA + ai] : 0, si < NS - 1 ? R[(si + 1) * NA + ai] : 0].filter((x) => x > 0);
    if (nb.length) R[si * NA + ai] = Math.max(...nb);
  }
  for (let i = 0; i < R.length; i++) if (!R[i]) R[i] = 0.05;
  const D = new Float32Array(R.length);
  for (let si = 0; si < NS; si++) for (let ai = 0; ai < NA; ai++) {
    let m = 0;
    for (let ds = -1; ds <= 1; ds++) for (let da = -1; da <= 1; da++) { const s2 = si + ds; if (s2 < 0 || s2 >= NS) continue; m = Math.max(m, R[s2 * NA + (ai + da + NA) % NA]); }
    D[si * NA + ai] = m;
  }
  for (let si = 0; si < NS; si++) for (let ai = 0; ai < NA; ai++) {
    let t = 0, c = 0;
    for (let ds = -1; ds <= 1; ds++) for (let da = -1; da <= 1; da++) { const s2 = si + ds; if (s2 < 0 || s2 >= NS) continue; t += D[s2 * NA + (ai + da + NA) % NA]; c++; }
    R[si * NA + ai] = t / c;
  }
  const out = { R, e1, e2 };
  A[key] = out;
  return out;
}
// the radius at distance s down the axis and angle a round it (bilinear between bin centres)
function radiusAt(T, s, a) {
  const fs = Math.max(0, Math.min(NS - 1, (s - S0) / SB - 0.5)), s0 = Math.min(NS - 2, Math.floor(fs)), ts = Math.min(1, fs - s0);
  const fa = ((((a / (Math.PI * 2)) % 1) + 1) % 1) * NA - 0.5, a0 = Math.floor(fa), ta = fa - a0;
  const A0 = (a0 + NA) % NA, A1 = (a0 + 1 + NA) % NA, R = T.R;
  const r0 = R[s0 * NA + A0] * (1 - ta) + R[s0 * NA + A1] * ta, r1 = R[(s0 + 1) * NA + A0] * (1 - ta) + R[(s0 + 1) * NA + A1] * ta;
  return r0 * (1 - ts) + r1 * ts;
}

/** The floors of a built piece round each leg bone (bind space, 4 per vertex), or null when nothing could sink. */
export function pushRadii(A, data, { off = 0.014 } = {}) {
  const floor = PUSH.gap + PUSH.layer * Math.max(0.008, off);
  const rig = pushRig(A), n = data.P.length / 3, R = new Float32Array(n * 4);
  let any = false;
  for (let li = 0; li < 4; li++) {
    const ax = rig.axes[li], T = limbTable(A, li);
    for (let i = 0; i < n; i++) {
      const d = [data.P[i * 3] - ax.h[0], data.P[i * 3 + 1] - ax.h[1], data.P[i * 3 + 2] - ax.h[2]];
      const s = d[0] * ax.u[0] + d[1] * ax.u[1] + d[2] * ax.u[2];
      const r = [d[0] - s * ax.u[0], d[1] - s * ax.u[1], d[2] - s * ax.u[2]], rho = Math.hypot(r[0], r[1], r[2]);
      // the body's radius under the vertex, read inside the part of the axis that pushes (above a thigh's push the
      // table is the seat)
      const sc = Math.max(ax.s1, Math.min(ax.len, s));
      const x = r[0] * T.e1[0] + r[1] * T.e1[1] + r[2] * T.e1[2], y = r[0] * T.e2[0] + r[1] * T.e2[1] + r[2] * T.e2[2];
      const f = Math.min(radiusAt(T, sc, Math.atan2(y, x)) + floor, rho);   // never further out than at rest
      if (f > 0.02) { R[i * 4 + li] = f; any = true; }
    }
  }
  return any ? R : null;
}

// one bone: p (posed, skeleton space) back into the bone's bind frame, out to the floor, and posed again.
// M: flattened bone offset matrices (rotation x uniform scale + translation)
function pushOne(p, M, bi, ax, f) {
  if (!(f > 0)) return;
  const e = bi * 16;
  const tx = p[0] - M[e + 12], ty = p[1] - M[e + 13], tz = p[2] - M[e + 14];
  const s2 = M[e] * M[e] + M[e + 1] * M[e + 1] + M[e + 2] * M[e + 2] || 1;
  // transpose(A) / s^2 = A^-1 for a rotation with a uniform scale
  const b = [(M[e] * tx + M[e + 1] * ty + M[e + 2] * tz) / s2, (M[e + 4] * tx + M[e + 5] * ty + M[e + 6] * tz) / s2, (M[e + 8] * tx + M[e + 9] * ty + M[e + 10] * tz) / s2];
  const d = [b[0] - ax.h[0], b[1] - ax.h[1], b[2] - ax.h[2]];
  const s = d[0] * ax.u[0] + d[1] * ax.u[1] + d[2] * ax.u[2];
  if (s > ax.len + ax.past) return;
  const k = sm(ax.s0, ax.s1, s);
  if (!(k > 0)) return;
  const r = [d[0] - s * ax.u[0], d[1] - s * ax.u[1], d[2] - s * ax.u[2]], rho = Math.hypot(r[0], r[1], r[2]);
  if (rho >= f || rho < 1e-5) return;
  const g = (f / rho - 1) * k;   // out along r by the missing part (faded in from the joint)
  const q = [b[0] + r[0] * g, b[1] + r[1] * g, b[2] + r[2] * g];
  p[0] = M[e] * q[0] + M[e + 4] * q[1] + M[e + 8] * q[2] + M[e + 12];
  p[1] = M[e + 1] * q[0] + M[e + 5] * q[1] + M[e + 9] * q[2] + M[e + 13];
  p[2] = M[e + 2] * q[0] + M[e + 6] * q[1] + M[e + 10] * q[2] + M[e + 14];
}
/** The knee drape on one skinned vertex (out), as the shader does it. rig: pushRig, lrig: lap.js lapRig (pelvis). */
export function applyDrape(out, M, i, P, J, W, rig, lrig) {
  if (!DRAPE.on) return out;
  const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
  for (let side = 0; side < 2; side++) {
    const it = rig.bones[side], ic = rig.bones[2 + side], ax = rig.axes[side];
    let w = 0;
    for (let q = 0; q < 4; q++) if (J[i * 4 + q] === it) w += W[i * 4 + q];
    if (!(w > 0)) continue;
    const s = (x - ax.h[0]) * ax.u[0] + (y - ax.h[1]) * ax.u[1] + (z - ax.h[2]) * ax.u[2];
    const f = w * sm(ax.len + DRAPE.k0, ax.len + DRAPE.k1, s);
    if (!(f > 0)) continue;
    const k = f * lapLift(M, lrig.bones[0], it, ax.u);
    if (!(k > 0)) continue;
    const t = it * 16, c = ic * 16;
    for (let r = 0; r < 3; r++) out[r] += k * ((M[c + r] - M[t + r]) * x + (M[c + 4 + r] - M[t + 4 + r]) * y + (M[c + 8 + r] - M[t + 8 + r]) * z + (M[c + 12 + r] - M[t + 12 + r]));
  }
  return out;
}
/** The push on one skinned vertex, as the shader does it (thighs, then calves). */
export function applyPush(out, M, R, i, rig) {
  for (let li = 0; li < 4; li++) pushOne(out, M, rig.bones[li], rig.axes[li], R[i * 4 + li]);
  return out;
}
/** The shader's uniforms for a body (index.js sets them on every outfit material). */
export function pushUniforms(A, U) {
  const rig = pushRig(A);
  U.uPushB.value.set(...rig.bones);
  rig.axes.forEach((ax, i) => { U.uPushH.value[i].fromArray(ax.h); U.uPushU.value[i].fromArray(ax.u); });
  U.uPushL.value.set(...rig.axes.map((ax) => ax.len + ax.past));
  U.uPushS0.value.set(...rig.axes.map((ax) => ax.s0));
  U.uPushS1.value.set(...rig.axes.map((ax) => ax.s1));
}

// the shader side: the same maths after three's skinning. three ends the skinning with bindMatrixInverse (the mesh's
// world inverse), so the bone matrix is taken into that same space (bindMatrixInverse x bone, still a rotation with a
// uniform scale) and the vertex is pushed there; the function gets the matrix as an argument because it is declared
// before three's skinning uniforms. Two vec2 attributes, not one vec4: a mesh without the attribute reads WebGL's
// default (0, 0, 0, 1), and a vec4's w of 1 pushed every boot and gauntlet a metre out (seen in the first stills). Pieces
// without them read 0 and skip the push.
export const PUSH_VERT_PARS = `
attribute vec2 aPushT; attribute vec2 aPushC; uniform vec4 uPushB; uniform vec3 uPushH[4]; uniform vec3 uPushU[4]; uniform vec4 uPushL; uniform vec4 uPushS0; uniform vec4 uPushS1;
vec3 lr_push(vec3 p, mat4 T, vec3 h, vec3 u, float len, float s0, float s1, float f) {
  if (f <= 0.0) return p;
  mat3 A = mat3(T); float s2 = max(dot(A[0], A[0]), 1e-12);
  vec3 b = (transpose(A) * (p - T[3].xyz)) / s2;
  vec3 d = b - h; float s = dot(d, u);
  float k = smoothstep(s0, s1, s) * step(s, len);
  vec3 r = d - s * u; float rho = length(r);
  if (k <= 0.0 || rho >= f || rho < 1e-5) return p;
  b += r * ((f / rho - 1.0) * k);
  return A * b + T[3].xyz;
}`;
// the knee drape's share for each side (lap.js lr_lift is declared before this), shared by the normal and the position
const DRAPE_SHARE = (pre) => `
  float ${pre}Wl = dot(skinWeight, vec4(equal(skinIndex, vec4(uPushB.x)))), ${pre}Wr = dot(skinWeight, vec4(equal(skinIndex, vec4(uPushB.y))));
  vec3 ${pre}Bp = (bindMatrix * vec4(position, 1.0)).xyz;
  mat4 ${pre}TL = getBoneMatrix(uPushB.x), ${pre}TR = getBoneMatrix(uPushB.y), ${pre}CL = getBoneMatrix(uPushB.z), ${pre}CR = getBoneMatrix(uPushB.w);
  mat3 ${pre}Pel = mat3(getBoneMatrix(uLapB.x));
  float ${pre}Fl = ${pre}Wl > 0.0 ? ${pre}Wl * smoothstep(uPushL.x - ${(PUSH.thigh.past - DRAPE.k0).toFixed(4)}, uPushL.x - ${(PUSH.thigh.past - DRAPE.k1).toFixed(4)}, dot(${pre}Bp - uPushH[0], uPushU[0])) : 0.0;
  float ${pre}Fr = ${pre}Wr > 0.0 ? ${pre}Wr * smoothstep(uPushL.y - ${(PUSH.thigh.past - DRAPE.k0).toFixed(4)}, uPushL.y - ${(PUSH.thigh.past - DRAPE.k1).toFixed(4)}, dot(${pre}Bp - uPushH[1], uPushU[1])) : 0.0;
  if (${pre}Fl > 0.0) ${pre}Fl *= lr_lift(${pre}Pel, mat3(${pre}TL), uPushU[0]);
  if (${pre}Fr > 0.0) ${pre}Fr *= lr_lift(${pre}Pel, mat3(${pre}TR), uPushU[1]);`;
export const PUSH_NORMAL_MAIN = DRAPE.on ? `
#ifdef USE_SKINNING
if (aPushT.x + aPushT.y > 0.0) {${DRAPE_SHARE('lrN')}
  objectNormal = normalize(objectNormal + mat3(bindMatrixInverse) * (lrNFl * (mat3(lrNCL) - mat3(lrNTL)) + lrNFr * (mat3(lrNCR) - mat3(lrNTR))) * mat3(bindMatrix) * normal);
}
#endif` : '';
export const PUSH_VERT_MAIN = `
#ifdef USE_SKINNING
if (aPushT.x + aPushT.y + aPushC.x + aPushC.y > 0.0) {${DRAPE.on ? `
  if (aPushT.x + aPushT.y > 0.0) {${DRAPE_SHARE('lrD')}
    transformed += (bindMatrixInverse * vec4(((lrDFl * (lrDCL - lrDTL) + lrDFr * (lrDCR - lrDTR)) * vec4(lrDBp, 1.0)).xyz, 0.0)).xyz;
  }` : ''}
  transformed = lr_push(transformed, bindMatrixInverse * getBoneMatrix(uPushB.x), uPushH[0], uPushU[0], uPushL.x, uPushS0.x, uPushS1.x, aPushT.x);
  transformed = lr_push(transformed, bindMatrixInverse * getBoneMatrix(uPushB.y), uPushH[1], uPushU[1], uPushL.y, uPushS0.y, uPushS1.y, aPushT.y);
  transformed = lr_push(transformed, bindMatrixInverse * getBoneMatrix(uPushB.z), uPushH[2], uPushU[2], uPushL.z, uPushS0.z, uPushS1.z, aPushC.x);
  transformed = lr_push(transformed, bindMatrixInverse * getBoneMatrix(uPushB.w), uPushH[3], uPushU[3], uPushL.w, uPushS0.w, uPushS1.w, aPushC.y);
}
#endif`;
