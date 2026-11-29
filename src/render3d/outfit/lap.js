// Lap fold (outfit3, 2026-11-29): a pose-driven corrective for skirts and tassets.
//
// In a crouch, a sit or a fall the thigh swings 60 to 110 degrees forward. A skirt column skinned to the thigh keeps
// its rest distance from the thigh (the hem stands well clear of the knee at rest), so once the thigh is up that
// distance points into the belly and the chest; a column blended with the hips lands on the chord, inside the thigh.
// No set of skin weights fixes both (outfit2 tried several; clipcheck). Real cloth is pressed onto the lap, so here it
// is: every skirt vertex carries, per thigh, the bind-space offset that would bring it from its rest distance off that
// thigh's axis down to just over the thigh (the body's own radius there plus a share of the old gap, so layers keep
// their order). As a thigh swings forward from the pelvis (nothing in a walk, all of it from about 90 degrees), the
// vertex shader moves the skinned vertex towards that pressed point carried rigidly by its thighs, so the hips' share
// of the blend no longer drags it onto the chord. tools/outfitforge/clipcheck.mjs applies the same fold on the CPU
// (applyLap), so its numbers are what the GPU draws.
//
//   lapOffsets(A, data)                  -> Float32Array(7 per vertex: towards the left thigh's axis xyz, the right
//                                           thigh's xyz, the share of the fold the vertex takes) or null
//   lapRig(A)                            -> { bones: [pelvis, thigh_l, thigh_r], axes: [{ h, u, len }] } (bind space)
//   applyLap(out, M, Q, i, rig, P, J, W) the fold on one skinned vertex (M: flattened bone offset matrices)
//   LAP_VERT_PARS / LAP_VERT_MAIN        the shader side (material.js)

// keep: the share of the rest gap (over the floor) left over the thigh when it is fully raised (0.3 sank more in
// clipcheck, 0 no less than 0.1); gap: the floor, never closer than this; layer: the floor rises by this share of a
// piece's own rest offset past 14 mm, so a robe's layers stay apart over the thigh (a shared floor made them z-fight
// in a sit; 1.0 gives back most of the gain, clipcheck); front: null presses all round the thigh;
// deg0 / deg1: the thigh's forward swing where the fold starts and where it is whole; full: the thigh weight from
// which a vertex takes the whole fold (the hips' columns take less); kFade / pFade: where down the thigh axis (metres
// from the hip joint) the fold and the press start and are whole; smooth: passes over the radius table; off0: the
// rest offset from which the floor rises.
// outfit3 fix pass: the fold is OFF by default (shapes.js SKIRT_SKIN.lap); these are the values of its last, layer-safe
// trial (layers keep their rest order, shells pressed too, faded at the hip crease), for a later pass.
export const LAP = { keep: 0.1, gap: 0.008, layer: 1, deg0: 35, deg1: 90, front: null, full: 0.5, kFade: [0.05, 0.2], pFade: [-1, -0.9], smooth: 1, off0: 0 };
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const S0 = -0.1, SB = 0.02, NS = 36, NA = 24;

export function lapRig(A) {
  if (A._lapRig) return A._lapRig;
  const axis = (side) => {
    const h = A.bind['thigh_' + side], k = A.bind['calf_' + side];
    const u = [k[0] - h[0], k[1] - h[1], k[2] - h[2]], l = Math.hypot(u[0], u[1], u[2]) || 1;
    return { h, u: u.map((x) => x / l), len: l };
  };
  A._lapRig = { bones: [A.bone('pelvis'), A.bone('thigh_l'), A.bone('thigh_r')], axes: [axis('l'), axis('r')] };
  return A._lapRig;
}
// a frame round a thigh axis: e1 is the body's front (+z) made square to the axis
function frame(u) {
  let e1 = [-u[0] * u[2], -u[1] * u[2], 1 - u[2] * u[2]];
  const l = Math.hypot(e1[0], e1[1], e1[2]) || 1; e1 = e1.map((x) => x / l);
  const e2 = [u[1] * e1[2] - u[2] * e1[1], u[2] * e1[0] - u[0] * e1[2], u[0] * e1[1] - u[1] * e1[0]];
  return { e1, e2 };
}
// the body's radius round each thigh axis, by distance down the axis and angle round it (the body vertices that ride
// that thigh), cached on the body analysis
function thighTable(A, side) {
  const key = '_lapT' + side;
  if (A[key]) return A[key];
  const rig = lapRig(A), ax = rig.axes[side === 'l' ? 0 : 1], bi = rig.bones[side === 'l' ? 1 : 2];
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
  // gaps: the neighbours round the axis, then the rows above and below, then a thigh's typical radius
  for (let pass = 0; pass < 3; pass++) for (let si = 0; si < NS; si++) for (let ai = 0; ai < NA; ai++) {
    if (R[si * NA + ai]) continue;
    const nb = [R[si * NA + (ai + 1) % NA], R[si * NA + (ai + NA - 1) % NA], si > 0 ? R[(si - 1) * NA + ai] : 0, si < NS - 1 ? R[(si + 1) * NA + ai] : 0].filter((x) => x > 0);
    if (nb.length) R[si * NA + ai] = Math.max(...nb);
  }
  for (let i = 0; i < R.length; i++) if (!R[i]) R[i] = 0.07;
  // outfit3 fix pass: each bin's maximum jumps from bin to bin (a knee or buttock vertex in one bin, none in the next),
  // so two layers of a robe that fell in different bins were pressed to radii a centimetre or more apart and crossed
  // (the inner robe showed through the outer one in a sit). The table is grown by its neighbours' maximum and then
  // averaged, and read with bilinear interpolation (radiusAt), so the pressed surface is smooth.
  for (let pass = 0; pass < LAP.smooth; pass++) {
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
  }
  const out = { R, e1, e2 };
  A[key] = out;
  return out;
}

// the body's radius round a thigh axis at distance s down it and angle a round it (bilinear between bin centres)
function radiusAt(T, s, a) {
  const fs = Math.max(0, Math.min(NS - 1, (s - S0) / SB - 0.5)), s0 = Math.min(NS - 2, Math.floor(fs)), ts = Math.min(1, fs - s0);
  const fa = ((((a / (Math.PI * 2)) % 1) + 1) % 1) * NA - 0.5, a0 = Math.floor(fa), ta = fa - a0;
  const A0 = (a0 + NA) % NA, A1 = (a0 + 1 + NA) % NA, R = T.R;
  const r0 = R[s0 * NA + A0] * (1 - ta) + R[s0 * NA + A1] * ta, r1 = R[(s0 + 1) * NA + A0] * (1 - ta) + R[(s0 + 1) * NA + A1] * ta;
  return r0 * (1 - ts) + r1 * ts;
}
/** The lap offsets of a built piece (bind space, 7 floats per vertex), or null when nothing in it rides a thigh. */
export function lapOffsets(A, data, { keep = LAP.keep, gap = LAP.gap, front = LAP.front, full = LAP.full, off = 0 } = {}) {
  // off: the piece's own rest offset from the body (catalog def.off): the layers of a robe stay that far apart over
  // the thigh, so an outer layer never sinks under an inner one (a shared floor made them z-fight in a sit)
  const floor = gap + LAP.layer * Math.max(0, off - LAP.off0);
  const rig = lapRig(A), n = data.P.length / 3, Q = new Float32Array(n * 7);
  const ws = new Float32Array(n), fade = new Float32Array(n);
  for (let side = 0; side < 2; side++) {
    const ax = rig.axes[side], bi = rig.bones[1 + side], T = thighTable(A, side ? 'r' : 'l');
    for (let i = 0; i < n; i++) {
      let w = 0;
      for (let q = 0; q < 4; q++) if (data.J[i * 4 + q] === bi) w += data.W[i * 4 + q];
      if (w < 0.02) continue;
      const d = [data.P[i * 3] - ax.h[0], data.P[i * 3 + 1] - ax.h[1], data.P[i * 3 + 2] - ax.h[2]];
      const s = d[0] * ax.u[0] + d[1] * ax.u[1] + d[2] * ax.u[2];
      ws[i] += w; fade[i] = Math.max(fade[i], sm(LAP.kFade[0], LAP.kFade[1], s));   // fades out above the hip joint
      const r = [d[0] - s * ax.u[0], d[1] - s * ax.u[1], d[2] - s * ax.u[2]], rho = Math.hypot(r[0], r[1], r[2]);
      if (rho < 1e-4 || s > ax.len + 0.06) continue;   // past the knee: carried, not pressed
      const x = r[0] * T.e1[0] + r[1] * T.e1[1] + r[2] * T.e1[2], y = r[0] * T.e2[0] + r[1] * T.e2[1] + r[2] * T.e2[2];
      // (front: only the cloth in front of the thigh is pressed, when set)
      const fr = front == null ? 1 : sm(front, front + 0.3, x / rho);
      const rb = radiusAt(T, s, Math.atan2(y, x));
      const target = rb + floor + Math.max(0, rho - rb - floor) * keep;
      if (rho <= target) continue;
      const k = ((target - rho) / rho) * fr * sm(LAP.pFade[0], LAP.pFade[1], s);
      Q[i * 7 + side * 3] = r[0] * k; Q[i * 7 + side * 3 + 1] = r[1] * k; Q[i * 7 + side * 3 + 2] = r[2] * k;
    }
  }
  let any = false;
  for (let i = 0; i < n; i++) { const k = sm(0, full, ws[i]) * fade[i]; Q[i * 7 + 6] = k; if (k > 0) any = true; }
  return any ? Q : null;
}

const C0 = Math.cos((LAP.deg0 * Math.PI) / 180), C1 = Math.cos((LAP.deg1 * Math.PI) / 180);
/** How far a thigh has swung forward from the pelvis: 0 in a walk, 1 from about 90 degrees (M: offset matrices). */
export function lapLift(M, ip, it, u) {
  const p = ip * 16, t = it * 16;
  // the thigh axis now (the thigh's rotation), taken back into the pelvis's bind frame (transpose: rotation x scale)
  const a = [M[t] * u[0] + M[t + 4] * u[1] + M[t + 8] * u[2], M[t + 1] * u[0] + M[t + 5] * u[1] + M[t + 9] * u[2], M[t + 2] * u[0] + M[t + 6] * u[1] + M[t + 10] * u[2]];
  const b = [M[p] * a[0] + M[p + 1] * a[1] + M[p + 2] * a[2], M[p + 4] * a[0] + M[p + 5] * a[1] + M[p + 6] * a[2], M[p + 8] * a[0] + M[p + 9] * a[1] + M[p + 10] * a[2]];
  const l = Math.hypot(b[0], b[1], b[2]) || 1;
  const c = (b[0] * u[0] + b[1] * u[1] + b[2] * u[2]) / l;
  return (1 - sm(C1, C0, c)) * sm(0, 0.25, b[2] / l - u[2]);
}
const rigid = (M, b, x, y, z, o) => {
  const e = b * 16;
  o[0] = M[e] * x + M[e + 4] * y + M[e + 8] * z + M[e + 12];
  o[1] = M[e + 1] * x + M[e + 5] * y + M[e + 9] * z + M[e + 13];
  o[2] = M[e + 2] * x + M[e + 6] * y + M[e + 10] * z + M[e + 14];
  return o;
};
/** The lap fold on one skinned vertex, as the shader does it: out (the skinned position) moves towards the vertex
 *  carried rigidly by its thighs and pressed onto them, by how far they are raised. P, J, W: the piece's bind data. */
export function applyLap(out, M, Q, i, rig, P, J, W) {
  const k = Q[i * 7 + 6];
  if (!(k > 0)) return out;
  const [ip, il, ir] = rig.bones;
  let wl = 0, wr = 0;
  for (let q = 0; q < 4; q++) { if (J[i * 4 + q] === il) wl += W[i * 4 + q]; if (J[i * 4 + q] === ir) wr += W[i * 4 + q]; }
  const ws = Math.max(wl + wr, 1e-4);
  const fl = wl ? lapLift(M, ip, il, rig.axes[0].u) : 0, fr = wr ? lapLift(M, ip, ir, rig.axes[1].u) : 0;
  const f = ((wl * fl + wr * fr) / ws) * k;
  if (!f) return out;
  const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], a = [0, 0, 0], b = [0, 0, 0];
  rigid(M, il, x + Q[i * 7], y + Q[i * 7 + 1], z + Q[i * 7 + 2], a);
  rigid(M, ir, x + Q[i * 7 + 3], y + Q[i * 7 + 4], z + Q[i * 7 + 5], b);
  for (let c = 0; c < 3; c++) out[c] += f * ((wl * a[c] + wr * b[c]) / ws - out[c]);
  return out;
}

// the shader side: the same lift and fold, after three's skinning (bindMatrix is identity for these bodies, kept in
// for safety). Pieces without the attributes read aLapK = 0 and skip it.
export const LAP_VERT_PARS = `
attribute vec3 aLapL; attribute vec3 aLapR; attribute float aLapK; uniform vec3 uLapB; uniform vec3 uLapUL; uniform vec3 uLapUR;
float lr_lift(mat3 P, mat3 T, vec3 u) {
  vec3 b = transpose(P) * (T * u); float l = max(length(b), 1e-6);
  float c = dot(b, u) / l;
  return (1.0 - smoothstep(${C1.toFixed(6)}, ${C0.toFixed(6)}, c)) * smoothstep(0.0, 0.25, b.z / l - u.z);
}`;
export const LAP_VERT_MAIN = `
#ifdef USE_SKINNING
if (aLapK > 0.0) {
  float lrWl = dot(skinWeight, vec4(equal(skinIndex, vec4(uLapB.y))));
  float lrWr = dot(skinWeight, vec4(equal(skinIndex, vec4(uLapB.z))));
  float lrWs = max(lrWl + lrWr, 1e-4);
  mat4 lrTL = getBoneMatrix(uLapB.y); mat4 lrTR = getBoneMatrix(uLapB.z); mat3 lrP = mat3(getBoneMatrix(uLapB.x));
  float lrF = (lrWl * lr_lift(lrP, mat3(lrTL), uLapUL) + lrWr * lr_lift(lrP, mat3(lrTR), uLapUR)) / lrWs * aLapK;
  vec4 lrT = (lrWl * (lrTL * (bindMatrix * vec4(position + aLapL, 1.0))) + lrWr * (lrTR * (bindMatrix * vec4(position + aLapR, 1.0)))) / lrWs;
  transformed = mix(transformed, (bindMatrixInverse * lrT).xyz, lrF);
}
#endif`;
