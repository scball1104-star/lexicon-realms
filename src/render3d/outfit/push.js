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
//   pushRadii(A, data, { off, shinAround }) -> Float32Array(4 per vertex: the floor round each of those bones) or null
//   applyPush(out, M, R, i, rig)        the push on one skinned vertex (M: flattened bone offset matrices), as the GPU
//   drapeShares(A, data, { yTrim })    -> Float32Array(2 per vertex: the knee drape's share, left and right) or null
//   applyDrape(out, M, i, P, J, W, rig, lrig, K)  the knee drape on one skinned vertex (before the push), as the GPU
//   PUSH_VERT_PARS / PUSH_VERT_MAIN     the shader side (material.js), after the skinning and the lap fold
//   PUSH_NORMAL_MAIN                    the leg bones once and the knee drape on the normal (after skinnormal_vertex)
//
// outfit5 (2026-11-29): the drape's share is worked out per vertex when the piece is built (drapeShares, the attribute
// aDrape), not in the shader: the shader is cheaper (no skin-weight compare, no smoothstep down the axis), and the hem's
// trim rows take the share of the row where the trim starts. A skirt that ends at the knee (Wayfinder) had its last
// band of rows half on the thigh and half on the shin, which stretched the hem trim over the knee as a hand-wide
// stripe ("teal patches" in a sit); now the trim turns down in one piece and the stretch is in the plain cloth above.
// A robe that ends below the knee band (Mender) gets exactly the shares it had.
//
// outfit10 (2026-11-30): a tasset plate rides the hips and the thigh, so when the knee folds the shin can meet it from
// any side, not only from the side under the plate at rest. Its floor round each calf was the shin's radius under the
// plate at rest (a thin front of the shin, about 4.5 cm on the female body), and in the female Sword_Attack the back of
// the right calf (about 11 cm round the axis there) swung through the outer corner of the right plate's hem, 14 mm deep
// (6 raid vertices, the price of outfit9's tassetBlend 1.4). With shinAround a tasset's calf floor is at least the
// shin's widest radius all round plus the gap. It is still never more than the vertex's own rest distance from that
// axis, and the calf push only acts from 2 cm above the knee down, where no tasset vertex is at rest or in a walk.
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
  const rig = pushRig(A);
  A[key] = boneTable(A, rig.axes[li], rig.bones[li]);
  return A[key];
}
// (fit4: the table for any bone's axis; the arms use it too)
function boneTable(A, ax, bi) {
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
  return { R, e1, e2 };
}
// the radius at distance s down the axis and angle a round it (bilinear between bin centres)
function radiusAt(T, s, a) {
  const fs = Math.max(0, Math.min(NS - 1, (s - S0) / SB - 0.5)), s0 = Math.min(NS - 2, Math.floor(fs)), ts = Math.min(1, fs - s0);
  const fa = ((((a / (Math.PI * 2)) % 1) + 1) % 1) * NA - 0.5, a0 = Math.floor(fa), ta = fa - a0;
  const A0 = (a0 + NA) % NA, A1 = (a0 + 1 + NA) % NA, R = T.R;
  const r0 = R[s0 * NA + A0] * (1 - ta) + R[s0 * NA + A1] * ta, r1 = R[(s0 + 1) * NA + A0] * (1 - ta) + R[(s0 + 1) * NA + A1] * ta;
  return r0 * (1 - ts) + r1 * ts;
}

// the shin's widest radius all round, down the part of the calf axis that pushes (outfit10, cached on the body analysis)
function shinRound(A, li) {
  const key = '_pushShin' + li;
  if (A[key] != null) return A[key];
  const ax = pushRig(A).axes[li], T = limbTable(A, li);
  let m = 0;
  for (let s = ax.s1; s <= ax.len + 1e-6; s += SB) for (let k = 0; k < NA; k++) m = Math.max(m, radiusAt(T, s, (k + 0.5) / NA * Math.PI * 2));
  A[key] = m;
  return m;
}

/** The floors of a built piece round each leg bone (bind space, 4 per vertex), or null when nothing could sink.
 *  shinAround (outfit10, tassets): the floor round each calf is at least the shin's widest radius all round plus the gap. */
export function pushRadii(A, data, { off = 0.014, shinAround = false } = {}) {
  const floor = PUSH.gap + PUSH.layer * Math.max(0.008, off);
  const rig = pushRig(A), n = data.P.length / 3, R = new Float32Array(n * 4);
  let any = false;
  for (let li = 0; li < 4; li++) {
    const ax = rig.axes[li], T = limbTable(A, li);
    const round = shinAround && li >= 2 ? shinRound(A, li) + PUSH.gap : 0;
    for (let i = 0; i < n; i++) {
      const d = [data.P[i * 3] - ax.h[0], data.P[i * 3 + 1] - ax.h[1], data.P[i * 3 + 2] - ax.h[2]];
      const s = d[0] * ax.u[0] + d[1] * ax.u[1] + d[2] * ax.u[2];
      const r = [d[0] - s * ax.u[0], d[1] - s * ax.u[1], d[2] - s * ax.u[2]], rho = Math.hypot(r[0], r[1], r[2]);
      // the body's radius under the vertex, read inside the part of the axis that pushes (above a thigh's push the
      // table is the seat)
      const sc = Math.max(ax.s1, Math.min(ax.len, s));
      const x = r[0] * T.e1[0] + r[1] * T.e1[1] + r[2] * T.e1[2], y = r[0] * T.e2[0] + r[1] * T.e2[1] + r[2] * T.e2[2];
      const f = Math.min(Math.max(radiusAt(T, sc, Math.atan2(y, x)) + floor, round), rho);   // never further out than at rest
      if (f > 0.02) { R[i * 4 + li] = f; any = true; }
    }
  }
  return any ? R : null;
}

/** The knee drape's share of each vertex of a built piece for the left and the right thigh (2 per vertex), or null.
 *  yTrim: the bind height where the hem's trim colour starts (shapes.js skirtPiece); rows below it take the share of
 *  that height on their own column, so the trim moves in one piece. */
export function drapeShares(A, data, { yTrim = null } = {}) {
  if (!DRAPE.on) return null;
  const rig = pushRig(A), n = data.P.length / 3, K = new Float32Array(n * 2);
  let any = false;
  for (let side = 0; side < 2; side++) {
    const it = rig.bones[side], ax = rig.axes[side];
    for (let i = 0; i < n; i++) {
      let w = 0;
      for (let q = 0; q < 4; q++) if (data.J[i * 4 + q] === it) w += data.W[i * 4 + q];
      if (!(w > 0)) continue;
      const y = data.P[i * 3 + 1];
      let s = (data.P[i * 3] - ax.h[0]) * ax.u[0] + (y - ax.h[1]) * ax.u[1] + (data.P[i * 3 + 2] - ax.h[2]) * ax.u[2];
      if (yTrim != null && y < yTrim) s += (yTrim - y) * ax.u[1];   // up the column to where the trim starts
      const f = w * sm(ax.len + DRAPE.k0, ax.len + DRAPE.k1, s);
      if (f > 1e-4) { K[i * 2 + side] = f; any = true; }
    }
  }
  return any ? K : null;
}

// A^-1 (t) for the 3x3 part of the flattened column-major matrix M at e (cofactors / determinant)
function inv3(M, e, tx, ty, tz) {
  const a = M[e], b = M[e + 1], c = M[e + 2], d = M[e + 4], f = M[e + 5], g = M[e + 6], h = M[e + 8], k = M[e + 9], l = M[e + 10];
  // columns (a b c), (d f g), (h k l); rows of the inverse are the cross products of column pairs over the determinant
  const r0 = [f * l - g * k, g * h - d * l, d * k - f * h], r1 = [c * k - b * l, a * l - c * h, b * h - a * k], r2 = [b * g - c * f, c * d - a * g, a * f - b * d];
  const det = a * r0[0] + b * r0[1] + c * r0[2] || 1;
  return [(r0[0] * tx + r0[1] * ty + r0[2] * tz) / det, (r1[0] * tx + r1[1] * ty + r1[2] * tz) / det, (r2[0] * tx + r2[1] * ty + r2[2] * tz) / det];
}
// one bone: p (posed, skeleton space) back into the bone's bind frame, out to the floor, and posed again.
// M: flattened bone offset matrices (rotation x scale + translation; a build's scale is not uniform)
function pushOne(p, M, bi, ax, f) {
  if (!(f > 0)) return;
  const e = bi * 16;
  const tx = p[0] - M[e + 12], ty = p[1] - M[e + 13], tz = p[2] - M[e + 14];
  // gearfit: the exact inverse of the bone's 3x3 (a build, appearance.js BUILDS, scales a leg bone across its
  // thickness only, so transpose(A) / s^2, right for a uniform scale, put a Strong or Stout thigh's floor inside it)
  const b = inv3(M, e, tx, ty, tz);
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
/** The knee drape on one skinned vertex (out), as the shader does it. rig: pushRig, lrig: lap.js lapRig (pelvis).
 *  K: the piece's drapeShares (data.K), what the GPU reads; without it, the share from the knee band alone. */
export function applyDrape(out, M, i, P, J, W, rig, lrig, K = undefined) {
  if (!DRAPE.on || K === null) return out;
  const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
  for (let side = 0; side < 2; side++) {
    const it = rig.bones[side], ic = rig.bones[2 + side], ax = rig.axes[side];
    let f;
    if (K) f = K[i * 2 + side];
    else {
      let w = 0;
      for (let q = 0; q < 4; q++) if (J[i * 4 + q] === it) w += W[i * 4 + q];
      if (!(w > 0)) continue;
      const s = (x - ax.h[0]) * ax.u[0] + (y - ax.h[1]) * ax.u[1] + (z - ax.h[2]) * ax.u[2];
      f = w * sm(ax.len + DRAPE.k0, ax.len + DRAPE.k1, s);
    }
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
  if (U.uArmB) {   // fit4: the upper arm push and the trunk it keeps out of
    const ar = armRig(A), T = ar.trunkE;
    U.uArmB.value.set(...ar.bones);
    ar.axes.forEach((ax, i) => { U.uArmH.value[i].fromArray(ax.h); U.uArmU.value[i].fromArray(ax.u); });
    U.uArmL.value.set(...ar.axes.map((ax) => ax.len + ax.past)); U.uArmS.value.set(ARM_PUSH.s0, ARM_PUSH.s1, ARM_PUSH.cap);
    U.uTrB.value = T.bone; U.uTrE.value.set(T.a, T.b, T.cz); U.uTrK.value.set(ARM_PUSH.e0, ARM_PUSH.e1, T.y0, T.y1);
  }
}

// the shader side: the same maths after three's skinning. three ends the skinning with bindMatrixInverse (the mesh's
// world inverse), so the bone matrix is taken into that same space (bindMatrixInverse x bone, still a rotation with a
// uniform scale) and the vertex is pushed there; the function gets the matrix as an argument because it is declared
// before three's skinning uniforms. Two vec2 attributes, not one vec4: a mesh without the attribute reads WebGL's
// default (0, 0, 0, 1), and a vec4's w of 1 pushed every boot and gauntlet a metre out (seen in the first stills). Pieces
// without them read 0 and skip the push.
export const PUSH_VERT_PARS = `
attribute vec2 aPushT; attribute vec2 aPushC; attribute vec2 aDrape; uniform vec4 uPushB; uniform vec3 uPushH[4]; uniform vec3 uPushU[4]; uniform vec4 uPushL; uniform vec4 uPushS0; uniform vec4 uPushS1;
vec3 lr_push(vec3 p, mat4 T, vec3 h, vec3 u, float len, float s0, float s1, float f) {
  if (f <= 0.0) return p;
  mat3 A = mat3(T);
  vec3 b = inverse(A) * (p - T[3].xyz);
  vec3 d = b - h; float s = dot(d, u);
  float k = smoothstep(s0, s1, s) * step(s, len);
  vec3 r = d - s * u; float rho = length(r);
  if (k <= 0.0 || rho >= f || rho < 1e-5) return p;
  b += r * ((f / rho - 1.0) * k);
  return A * b + T[3].xyz;
}
// fit4: the upper arm push (armRadii), faded out where it would end inside the trunk ellipse deeper than it started
attribute vec2 aPushA; uniform vec2 uArmB; uniform vec3 uArmH[2]; uniform vec3 uArmU[2]; uniform vec2 uArmL; uniform vec3 uArmS; uniform float uTrB; uniform vec3 uTrE; uniform vec4 uTrK;
vec3 lr_armpush(vec3 p, mat4 T, vec3 h, vec3 u, float len, float f, mat4 S) {
  if (f <= 0.0) return p;
  vec3 p1 = lr_push(p, T, h, u, len, uArmS.x, uArmS.y, f);
  mat3 SI = inverse(mat3(S));
  vec3 q0 = SI * (p - S[3].xyz), q1 = SI * (p1 - S[3].xyz);
  float e0 = (q0.x / uTrE.x) * (q0.x / uTrE.x) + ((q0.z - uTrE.z) / uTrE.y) * ((q0.z - uTrE.z) / uTrE.y);
  float e1 = (q1.x / uTrE.x) * (q1.x / uTrE.x) + ((q1.z - uTrE.z) / uTrE.y) * ((q1.z - uTrE.z) / uTrE.y);
  float k = e1 >= e0 ? 1.0 : max(smoothstep(uTrK.x, uTrK.y, e1), smoothstep(uTrK.z, uTrK.w, q1.y));
  float g = length(p1 - p) * k;
  if (g > uArmS.z) k *= uArmS.z / g;
  return mix(p, p1, k);
}`;
// outfit5: the four leg bone matrices are read once per vertex, in the normal chunk (three's skinnormal_vertex comes
// before its skinning_vertex in the standard material), and the drape and all four pushes share them (outfit4 read
// them 14 times: 5 for the drape's normal, 5 for its position, 4 for the pushes). The drape's shares come from aDrape.
export const PUSH_NORMAL_MAIN = `
#ifdef USE_SKINNING
bool lrOn = aPushT.x + aPushT.y + aPushC.x + aPushC.y > 0.0;
mat4 lrTL = mat4(1.0), lrTR = mat4(1.0), lrCL = mat4(1.0), lrCR = mat4(1.0);
float lrFl = 0.0, lrFr = 0.0;
if (lrOn) {
  lrTL = getBoneMatrix(uPushB.x); lrTR = getBoneMatrix(uPushB.y); lrCL = getBoneMatrix(uPushB.z); lrCR = getBoneMatrix(uPushB.w);${DRAPE.on ? `
  if (aDrape.x + aDrape.y > 0.0) {
    mat3 lrPel = mat3(getBoneMatrix(uLapB.x));
    if (aDrape.x > 0.0) lrFl = aDrape.x * lr_lift(lrPel, mat3(lrTL), uPushU[0]);
    if (aDrape.y > 0.0) lrFr = aDrape.y * lr_lift(lrPel, mat3(lrTR), uPushU[1]);
    if (lrFl + lrFr > 0.0) objectNormal = normalize(objectNormal + mat3(bindMatrixInverse) * (lrFl * (mat3(lrCL) - mat3(lrTL)) + lrFr * (mat3(lrCR) - mat3(lrTR))) * mat3(bindMatrix) * normal);
  }` : ''}
}
#endif`;
// outfit8: the pushes run in the skeleton's (world) space: the skinned vertex goes out once by modelMatrix and comes
// back once by bindMatrixInverse, and each bone matrix is used as it is instead of being multiplied by
// bindMatrixInverse first. The same maths (bindMatrixInverse x bone x b), two matrix x vector products in place of four
// matrix x matrix products per pushed vertex. It needs bindMatrixInverse = inverse(modelMatrix), which three keeps for
// an 'attached' SkinnedMesh (every outfit mesh: index.js buildOutfit binds them so); bindMatrix itself is the identity
// there and would NOT undo bindMatrixInverse (a first try with it moved every pushed skirt: stills).
export const PUSH_VERT_MAIN = `
#ifdef USE_SKINNING
if (lrOn) {
  if (lrFl + lrFr > 0.0) transformed += (bindMatrixInverse * vec4(((lrFl * (lrCL - lrTL) + lrFr * (lrCR - lrTR)) * (bindMatrix * vec4(position, 1.0))).xyz, 0.0)).xyz;
  vec3 lrQ = (modelMatrix * vec4(transformed, 1.0)).xyz;
  lrQ = lr_push(lrQ, lrTL, uPushH[0], uPushU[0], uPushL.x, uPushS0.x, uPushS1.x, aPushT.x);
  lrQ = lr_push(lrQ, lrTR, uPushH[1], uPushU[1], uPushL.y, uPushS0.y, uPushS1.y, aPushT.y);
  lrQ = lr_push(lrQ, lrCL, uPushH[2], uPushU[2], uPushL.z, uPushS0.z, uPushS1.z, aPushC.x);
  lrQ = lr_push(lrQ, lrCR, uPushH[3], uPushU[3], uPushL.w, uPushS0.w, uPushS1.w, aPushC.y);
  transformed = (bindMatrixInverse * vec4(lrQ, 1.0)).xyz;
}
if (aPushA.x + aPushA.y > 0.0) {
  mat4 lrS = getBoneMatrix(uTrB);
  vec3 lrA = (modelMatrix * vec4(transformed, 1.0)).xyz;
  lrA = lr_armpush(lrA, getBoneMatrix(uArmB.x), uArmH[0], uArmU[0], uArmL.x, aPushA.x, lrS);
  lrA = lr_armpush(lrA, getBoneMatrix(uArmB.y), uArmH[1], uArmU[1], uArmL.y, aPushA.y, lrS);
  transformed = (bindMatrixInverse * vec4(lrA, 1.0)).xyz;
}
#endif`;

// ---------------------------------------------------------------- the upper arm push (fit4, 2026-12-23)
// Peyton (12/23): "making sure armor doesn't clip through the body". The shoulder pieces (pauldrons, mantles, hoods)
// stand 2 to 6 cm off the T-pose body, and a shell that far out on blended skin weights folds INTO the shoulder when
// the arm leaves the T-pose: the arms down at the sides (idle) drop a mantle into the deltoid, the arms forward (aim,
// cast) and up (shield overhead) bring the deltoid up through a pauldron (fit3 #13, #15, #17: 19 to 30% of a pauldron
// sunk, the bone the clipping check finds under every sunk vertex is the upper arm). No set of weights fixes all three
// poses (helmfit tuned the pauldron's to the limit). This is the leg push turned to the arms: after skinning, a shoulder
// piece's vertex closer to an upper arm's axis than its floor (the arm's own radius there plus the piece's offset,
// never more than its own rest distance) is moved straight out from that axis. It only ever pushes out, and never
// deeper into the trunk (pushArmTrunk): where the arm lies against the chest (held forward, hanging down) the push
// that would go in is faded out. The armpit, where arm and chest close on each other, is cut from the mantle and the
// hood's drape instead (shapes.js noArmpit).
//   armRig(A)                       -> { bones: [upperarm_l, upperarm_r], axes } (bind)
//   armRadii(A, data, { off })      -> Float32Array(2 per vertex) or null
//   applyArmPush(out, M, RA, i, rig) the push on one skinned vertex, as the GPU
// s0 / s1: where down the axis from the shoulder joint the push starts and is whole (the deltoid caps the joint, so it
// starts just inside it); sr: where the radius is first read (above it, inside the shoulder, the table is the trunk).
// cap: the most one arm's push moves a vertex (metres; 2.5 to 6 cm tried: past 2.5 cm a few vertices carried round the
// arm (a bow drawn back, a dagger cut) were pushed deeper into the shoulder's back than they had sunk in the arm).
// e0 / e1: the trunk gate's fade (the trunk ellipse's value where a push that goes deeper is faded out and kept whole:
// tried 0.2 to 1.3, best at 0.6 to 0.9); y0 / y1: over the shoulder line (bind metres above the arm) no trunk.
export const ARM_PUSH = { on: true, cap: 0.025, e0: 0.6, e1: 0.9, y0: 0.01, y1: 0.06, gap: 0.004, layer: 0.8, s0: -0.03, s1: 0.015, sr: 0.0, past: 0.0 };
const ARM_LIMBS = [['upperarm_l', 'lowerarm_l'], ['upperarm_r', 'lowerarm_r']];
export function armRig(A) {
  if (A._armRig) return A._armRig;
  const axes = ARM_LIMBS.map(([b, c]) => {
    const h = A.bind[b], k = A.bind[c];
    const u = [k[0] - h[0], k[1] - h[1], k[2] - h[2]], l = Math.hypot(u[0], u[1], u[2]) || 1;
    return { h, u: u.map((x) => x / l), len: l, s0: ARM_PUSH.s0, s1: ARM_PUSH.s1, past: ARM_PUSH.past };
  });
  A._armRig = { bones: ARM_LIMBS.map(([b]) => A.bone(b)), axes, trunkE: trunkEllipse(A) };
  return A._armRig;
}
function armTable(A, li) {
  const key = '_armT' + li;
  if (A[key]) return A[key];
  const rig = armRig(A);
  A[key] = boneTable(A, rig.axes[li], rig.bones[li]);
  return A[key];
}
/** The floors of a built piece round each upper arm (bind space, 2 per vertex), or null. */
export function armRadii(A, data, { off = 0.03 } = {}) {
  if (!ARM_PUSH.on) return null;
  const floor = ARM_PUSH.gap + ARM_PUSH.layer * Math.max(0.008, off);
  const rig = armRig(A), n = data.P.length / 3, R = new Float32Array(n * 2);
  let any = false;
  for (let li = 0; li < 2; li++) {
    const ax = rig.axes[li], T = armTable(A, li);
    for (let i = 0; i < n; i++) {
      const d = [data.P[i * 3] - ax.h[0], data.P[i * 3 + 1] - ax.h[1], data.P[i * 3 + 2] - ax.h[2]];
      const s = d[0] * ax.u[0] + d[1] * ax.u[1] + d[2] * ax.u[2];
      if (s < ax.s0 - 0.02 || s > ax.len + 0.02) continue;
      const r = [d[0] - s * ax.u[0], d[1] - s * ax.u[1], d[2] - s * ax.u[2]], rho = Math.hypot(r[0], r[1], r[2]);
      const sc = Math.max(ARM_PUSH.sr, Math.min(ax.len, s));
      const x = r[0] * T.e1[0] + r[1] * T.e1[1] + r[2] * T.e1[2], y = r[0] * T.e2[0] + r[1] * T.e2[1] + r[2] * T.e2[2];
      const f = Math.min(radiusAt(T, sc, Math.atan2(y, x)) + floor, rho);
      if (f > 0.02) { R[i * 2 + li] = f; any = true; }
    }
  }
  return any ? R : null;
}
// the radial push, but never into the trunk: an arm held forward or hanging down has its inner side against the chest,
// and pushing a vertex out of the arm there sent it into the chest (the first try: 13.7% sunk instead of 24.7%, but
// 98 mm deep into the collarbone). The trunk is an ellipse round the spine in the chest's bind frame (trunkEllipse); a
// push that ends inside it and deeper than it started is faded out. Above the shoulders (an arm overhead) no trunk.
function pushArmTrunk(p, M, bi, ax, f, T) {
  if (!(f > 0)) return;
  const b0 = [p[0], p[1], p[2]];
  pushOne(p, M, bi, ax, f);
  if (p[0] === b0[0] && p[1] === b0[1] && p[2] === b0[2]) return;
  const e = T.bone * 16;
  const q0 = inv3(M, e, b0[0] - M[e + 12], b0[1] - M[e + 13], b0[2] - M[e + 14]), q1 = inv3(M, e, p[0] - M[e + 12], p[1] - M[e + 13], p[2] - M[e + 14]);
  const el = (q) => (q[0] / T.a) ** 2 + ((q[2] - T.cz) / T.b) ** 2;
  const e0 = el(q0), e1 = el(q1);
  let k = e1 >= e0 ? 1 : Math.max(sm(ARM_PUSH.e0, ARM_PUSH.e1, e1), sm(T.y0, T.y1, q1[1]));
  const g = Math.hypot(p[0] - b0[0], p[1] - b0[1], p[2] - b0[2]) * k;
  if (g > ARM_PUSH.cap) k *= ARM_PUSH.cap / g;   // never more than cap: a vertex carried round to the far side of the arm (a bow drawn back) was pushed into the back
  if (k >= 1) return;
  for (let r = 0; r < 3; r++) p[r] = b0[r] + (p[r] - b0[r]) * k;
}
/** The trunk round the spine at the chest (bind space, cached): half-width a, half-depth b, centre cz, and the heights
 *  (y0 to y1) over which it fades out above the shoulders. */
export function trunkEllipse(A) {
  if (A._trunkE) return A._trunkE;
  const L = A.L;
  let a = 0, b = 0, cz = 0, n = 0;
  for (let y = L.chest - 0.04; y <= L.armY - 0.04; y += 0.02) {
    const s = A.section(y, 0.02, L.shoulderX * 0.82), K = s.r.length;
    a = Math.max(a, s.r[K / 4], s.r[(3 * K) / 4]); b = Math.max(b, s.r[0], s.r[K / 2]); cz += s.cz; n++;
  }
  A._trunkE = { bone: A.bone('spine_03'), a, b, cz: cz / n, y0: L.armY + ARM_PUSH.y0, y1: L.armY + ARM_PUSH.y1 };
  return A._trunkE;
}
/** The upper arm push on one skinned vertex, as the shader does it. (P: the piece's bind positions, unused: kept so
 *  the call matches the other pushes'.) */
export function applyArmPush(out, M, RA, i, rig, P) {
  for (let li = 0; li < 2; li++) pushArmTrunk(out, M, rig.bones[li], rig.axes[li], RA[i * 2 + li], rig.trunkE);
  return out;
}
