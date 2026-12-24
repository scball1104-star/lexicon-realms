// Body guard (bodyfit, 2026-12-21): what a hero holds does not pass through the hero.
//
// Playtest 12/21: "in game weapons go through your own body". The clips were made for empty hands (the walk and run)
// or for one prop, so a round shield cut the raised thigh in a run, a sword the hip and the helm, a bow the legs, the
// off-hand dagger the belly (tools/gearfit/pen.py measures it: up to 14 cm).
//
// The body is a handful of capsules (head, trunk, thighs, shins, arms), as thick as this wearer: measured once per base
// body from its own skin, scaled each frame by the live bones (custom_kit.js builds and heights). A held thing is about
// 20 points over its surface, taken once from its own triangles, the part inside the fist left out. Every frame, after
// the clips, the grip and the upright staff, the point deepest in a capsule turns the thing out: a weapon by the wrist
// that holds it (the fist stays shut on the handle), a shield a little away from the forearm and then about it. The way
// out is always the side the hand is on, so a blade does not flip from one side of a leg to the other between frames.
// No allocation per frame; nothing near the body costs only the distance checks.
import * as THREE from '../vendor/three/three.module.min.js';
import { turnWrist } from './grip_fit.js';

export const GUARD = { skin: 0.026, passes: 3, settle: 10, retry: 20, pace: 0.12, wrist: 1.9, tilt: 1.2, lift: 0.08 };
// [name, from bone, to bone, sideways offset (share of the shoulder's half width), bones whose skin it covers, radius cap]
const CAPS = [
  ['trunk_l', 'pelvis', 'spine_03', 0.42, /^(pelvis|spine_0[123])$/, 0.15],
  ['trunk_r', 'pelvis', 'spine_03', -0.42, /^(pelvis|spine_0[123])$/, 0.15],
  ['chest', 'clavicle_l', 'clavicle_r', 0, /^clavicle_[lr]$/, 0.13],
  ['head', 'neck_01', 'Head', 0, /^(neck_01|Head)$/, 0.12],
  ['thigh_l', 'thigh_l', 'calf_l', 0, /^thigh_l$/, 0.13], ['thigh_r', 'thigh_r', 'calf_r', 0, /^thigh_r$/, 0.13],
  ['calf_l', 'calf_l', 'foot_l', 0, /^calf_l$/, 0.09], ['calf_r', 'calf_r', 'foot_r', 0, /^calf_r$/, 0.09],
  ['arm_l', 'upperarm_l', 'lowerarm_l', 0, /^upperarm_l$/, 0.08], ['arm_r', 'upperarm_r', 'lowerarm_r', 0, /^upperarm_r$/, 0.08],
  ['fore_l', 'lowerarm_l', 'hand_l', 0, /^lowerarm_l$/, 0.06], ['fore_r', 'lowerarm_r', 'hand_r', 0, /^lowerarm_r$/, 0.06],
];
const HEAD_UP = 0.13;   // the head's capsule runs on from the Head joint to the middle of the skull
const V = () => new THREE.Vector3();
const radiiCache = new Map();

/** closest point on segment ab to p, into out; returns the distance */
export function toSegment(p, a, b, out) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l2 = dx * dx + dy * dy + dz * dz;
  let h = l2 > 1e-9 ? ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l2 : 0;
  h = h < 0 ? 0 : h > 1 ? 1 : h;
  out.set(a.x + dx * h, a.y + dy * h, a.z + dz * h);
  return out.distanceTo(p);
}

/** Up to n points spread over what `obj` draws, in `frame`'s space; those within `skip` metres of `from` are left out. */
export function propPoints(obj, frame, from, skip = 0.075, n = 20) {
  obj.updateWorldMatrix(true, true); frame.updateWorldMatrix(true, false);
  const inv = new THREE.Matrix4().copy(frame.matrixWorld).invert(), M = new THREE.Matrix4(), all = [], t = [V(), V(), V()];
  obj.traverse((m) => {
    if (!m.isMesh || !m.geometry || !m.geometry.attributes.position) return;
    M.multiplyMatrices(inv, m.matrixWorld);
    const P = m.geometry.attributes.position, I = m.geometry.index, c = I ? I.count : P.count;
    for (let i = 0; i + 2 < c; i += 3) {
      for (let k = 0; k < 3; k++) t[k].fromBufferAttribute(P, I ? I.getX(i + k) : i + k).applyMatrix4(M);
      // the corners, and points along the long edges (a blade is two triangles from the guard to the tip)
      for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3], s = Math.min(24, Math.ceil(a.distanceTo(b) / 0.05)); for (let q = 0; q < s; q++) all.push(a.clone().lerp(b, q / s)); }
    }
  });
  const pts = from ? all.filter((p) => p.distanceTo(from) > skip) : all;
  if (!pts.length) return [];
  // farthest point first, then always the point farthest from those taken
  const out = [], d = new Float32Array(pts.length).fill(Infinity);
  let best = 0; const c = from || V(); for (let i = 1; i < pts.length; i++) if (pts[i].distanceTo(c) > pts[best].distanceTo(c)) best = i;
  while (out.length < n) {
    const p = pts[best]; out.push(p);
    let bd = -1; for (let i = 0; i < pts.length; i++) { d[i] = Math.min(d[i], pts[i].distanceToSquared(p)); if (d[i] > bd) { bd = d[i]; best = i; } }
    if (bd < 0.0004) break;
  }
  return out;
}

const thickOf = (b) => { const e = b.matrixWorld.elements; return (Math.hypot(e[0], e[1], e[2]) + Math.hypot(e[8], e[9], e[10])) / 2; };

/** The capsules of this body (bind pose: dress time). Radii once per base body. */
function capsules(ch, key) {
  const B = ch.bones, list = [];
  if (!B.pelvis || !B.upperarm_l || !B.Head) return null;
  ch.o.updateMatrixWorld(true);
  const halfW = B.upperarm_l.getWorldPosition(V()).distanceTo(B.upperarm_r.getWorldPosition(V())) / 2;
  let radii = radiiCache.get(key);
  for (const [name, a, b, side, re, cap] of CAPS) {
    if (!B[a] || !B[b]) continue;
    list.push({ name, A: B[a], B: B[b], off: side * halfW * 0.9, up: name === 'head' ? HEAD_UP : 0, re, cap, r: cap * 0.85, a: V(), b: V(), k: 1 });
  }
  if (!radii) {
    radii = {};
    let body = null, most = 0;
    ch.o.traverse((m) => { if (m.isSkinnedMesh && !/^outfit_/.test(m.name) && m.geometry.attributes.position.count > most) { body = m; most = m.geometry.attributes.position.count; } });
    if (body) {
      place(ch, list);
      const P = body.geometry.attributes.position, SI = body.geometry.attributes.skinIndex, SW = body.geometry.attributes.skinWeight, t = V(), q = V();
      const names = body.skeleton.bones.map((x) => x.name), ds = list.map(() => []);
      for (let i = 0; i < P.count; i += 2) {
        let bi = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (w > bw) { bw = w; bi = SI.getComponent(i, k); } }
        if (bw < 0.55) continue;
        let near = -1, nd = Infinity;
        for (let c = 0; c < list.length; c++) if (list[c].re.test(names[bi])) { body.getVertexPosition(i, t); t.applyMatrix4(body.matrixWorld); const d = toSegment(t, list[c].a, list[c].b, q); if (d < nd) { nd = d; near = c; } }
        if (near >= 0) ds[near].push(nd);
      }
      list.forEach((c, i) => { const s = ds[i].sort((x, y) => x - y); if (s.length > 12) radii[c.name] = Math.min(c.cap, s[Math.floor(s.length * 0.88)]); });
    }
    radiiCache.set(key, radii);
  }
  for (const c of list) { if (radii[c.name]) c.r = radii[c.name]; c.k0 = thickOf(c.A) || 1; }
  return list;
}
const sR = V(), sU = V();
function place(ch, list) {
  const B = ch.bones;
  // (straight from the matrices: applyPost and the hooks before have brought them up to date)
  sR.setFromMatrixPosition(B.upperarm_l.matrixWorld).sub(sU.setFromMatrixPosition(B.upperarm_r.matrixWorld)).normalize();
  for (const c of list) {
    c.a.setFromMatrixPosition(c.A.matrixWorld); c.b.setFromMatrixPosition(c.B.matrixWorld);
    c.k = c.k0 ? thickOf(c.A) / c.k0 : 1;
    if (c.off) { c.a.addScaledVector(sR, c.off * c.k); c.b.addScaledVector(sR, c.off * c.k); }
    if (c.up) { sU.setFromMatrixColumn(c.B.matrixWorld, 1).normalize(); c.b.addScaledVector(sU, c.up); }
  }
}

const n0 = V(), q0 = V(), l0 = V(), rv = V(), dq = new THREE.Quaternion(), H = new Float64Array(16), near = [], G = new Float64Array(4), J = new Float64Array(4);
/** solve the small symmetric system H x = G in place (Gauss, no pivoting: H is positive definite); x in G */
function solve(k) {
  for (let i = 0; i < k; i++) {
    const d = H[i * 4 + i] || 1e-9;
    for (let r = i + 1; r < k; r++) { const f = H[r * 4 + i] / d; if (!f) continue; for (let c = i; c < k; c++) H[r * 4 + c] -= f * H[i * 4 + c]; G[r] -= f * G[i]; }
  }
  for (let i = k - 1; i >= 0; i--) { let v = G[i]; for (let c = i + 1; c < k; c++) v -= H[i * 4 + c] * G[c]; G[i] = v / (H[i * 4 + i] || 1e-9); }
}
/** a turn as axis times angle */
function logQ(q, out) { const w = q.w < 0 ? -1 : 1, s = Math.hypot(q.x, q.y, q.z); if (s < 1e-6) return out.set(0, 0, 0); const k = 2 * Math.atan2(s, q.w * w) * w / s; return out.set(q.x * k, q.y * k, q.z * k); }
function expQ(v, out) { const a = v.length(); if (a < 1e-7) return out.identity(); const s = Math.sin(a / 2) / a; return out.set(v.x * s, v.y * s, v.z * s, Math.cos(a / 2)); }

/**
 * The smallest turn Q about `piv` (and for a shield a shift S along `lift`) that keeps the points `src` out of the
 * capsules `caps`: damped least squares over every point that is in too deep, started from the Q and S handed in (last
 * frame's answer, so it moves smoothly and is found in a pass or two). side: a point on the holder's own side (the
 * fist, the shield's face): a point past a bone's middle is brought back that way, never through to the far side.
 * Returns { deep: metres still inside, S }.
 */
export function solveOut(src, pts, caps, piv, side, Q, S = 0, { max = 1.5, skin = GUARD.skin, passes = GUARD.passes, lift = null, liftMax = 0 } = {}, out = { deep: 0, S: 0 }) {
  const k = lift ? 4 : 3;
  let deep = 0;
  // nothing within reach however it turns: most frames of most heroes end here
  let far = 0; for (const p of src) far = Math.max(far, p.distanceToSquared(piv)); far = Math.sqrt(far) + (lift ? liftMax : 0);
  near.length = 0; for (const c of caps) if (toSegment(piv, c.a, c.b, q0) < far + c.r * c.k + skin) near.push(c);
  for (let pass = 0; pass <= passes; pass++) {
    H.fill(0); G.fill(0); deep = 0;
    for (let i = 0; i < src.length; i++) {
      const p = pts[i].copy(src[i]).sub(piv).applyQuaternion(Q).add(piv); if (lift) p.addScaledVector(lift, S);
      for (const c of near) {
        const R = c.r * c.k + skin, dist = toSegment(p, c.a, c.b, q0);
        if (dist >= R) continue;
        let need = R - dist;
        n0.copy(p).sub(q0); if (dist > 1e-5) n0.multiplyScalar(1 / dist);
        l0.copy(side).sub(q0); const sl = l0.length() || 1, dot = n0.dot(l0) / sl;
        if (dot < 0 || dist < 1e-4) {   // past the middle: back towards the hand
          l0.multiplyScalar(1 / sl); need = Math.sqrt(Math.max(0, R * R - dist * dist * (1 - dot * dot))) - dist * dot; n0.copy(l0);
        }
        deep = Math.max(deep, R - dist);
        l0.copy(p).sub(piv); if (lift) l0.addScaledVector(lift, -S);
        J[0] = l0.y * n0.z - l0.z * n0.y; J[1] = l0.z * n0.x - l0.x * n0.z; J[2] = l0.x * n0.y - l0.y * n0.x; J[3] = lift ? n0.dot(lift) : 0;
        const w = 1 + need * 20;   // the deepest count most
        for (let r = 0; r < k; r++) { G[r] += w * J[r] * need; for (let q = 0; q < k; q++) H[r * 4 + q] += w * J[r] * J[q]; }
      }
    }
    logQ(Q, rv);
    if (pass === passes || (deep < 0.001 && rv.lengthSq() < 1e-6 && S < 1e-4)) break;
    // a light pull back to the clip's own pose, so a thing that is clear goes back to it
    const lam = 0.004, mu = 0.004;
    G[0] -= lam * rv.x; G[1] -= lam * rv.y; G[2] -= lam * rv.z; for (let r = 0; r < 3; r++) H[r * 5] += lam + mu;
    if (lift) { G[3] -= 0.02 * S; H[15] += 0.06; }
    solve(k);
    rv.set(G[0], G[1], G[2]); const a = rv.length(); if (a > 0.5) rv.multiplyScalar(0.5 / a);
    Q.premultiply(expQ(rv, dq)); logQ(Q, rv); const t = rv.length(); if (t > max) expQ(rv.multiplyScalar(max / t), Q);
    if (lift) S = Math.max(0, Math.min(liftMax, S + G[3]));
  }
  out.deep = deep; out.S = S;
  return out;
}

/** Guard every prop dress() put in the hands and on the forearm. Call last in dress(), the body in its bind pose. */
export function guardProps(ch, key = 'body') {
  if (!ch || !ch.post || !ch.bones) return null;
  const caps = capsules(ch, key); if (!caps) return null;
  const items = [];
  for (const [bone, side] of [['hand_r', 'r'], ['hand_l', 'l'], ['lowerarm_l', 'l']]) {
    const b = ch.bones[bone]; if (!b) continue;
    for (const s of b.children) {
      if (s.isBone || !s.isGroup || (!s.userData.grip && bone !== 'lowerarm_l')) continue;
      const g = s.userData.grip, arm = bone === 'lowerarm_l';
      if (!arm && !(g && g.rig && g.rig.frame)) continue;
      const from = arm ? null : s.worldToLocal(b.localToWorld(g.rig.fist.clone()));
      const pts = propPoints(s, s, from); if (!pts.length) continue;
      const own = new Set([`fore_${side}`]);
      if (s.userData.twoHand) own.add('arm_l').add('fore_l');   // greatbag: the left hand comes to this grip (twohand.js)
      items.push({ s, b, g, arm, side, local: pts, src: pts.map(V), pts: pts.map(V), Q: new THREE.Quaternion(), S: 0, wait: 0, fresh: true, shown: new THREE.Quaternion(), shownS: 0, caps: caps.filter((c) => !own.has(c.name)), p0: s.position.clone(), q0: s.quaternion.clone() });
    }
  }
  if (!items.length) return null;
  const piv = V(), fist = V(), face = V(), W = new THREE.Quaternion(), yaw = new THREE.Quaternion(), wq = new THREE.Quaternion(), W1 = new THREE.Quaternion(), M = new THREE.Matrix4(), STUCK = GUARD.skin + 0.004, res = { deep: 0, S: 0 };
  const rec = { items, caps, deep: 0, reset() { for (const it of items) { it.Q.identity(); it.S = 0; it.wait = 0; it.fresh = true; } } };
  const opt = (arm) => (arm ? { max: GUARD.tilt, lift: face, liftMax: GUARD.lift } : { max: GUARD.wrist });
  const oW = opt(false), oS = opt(true);
  const hook = () => {
    place(ch, caps); rec.deep = 0;
    ch.o.getWorldQuaternion(yaw);
    for (const it of items) {
      const s = it.s;
      if (!s.visible || !s.children.some((c) => c.visible)) continue;
      if (it.arm) { s.position.copy(it.p0); s.quaternion.copy(it.q0); }
      if (it.arm) s.updateMatrixWorld(true);
      for (let i = 0; i < it.src.length; i++) it.src[i].copy(it.local[i]).applyMatrix4(s.matrixWorld);
      if (it.arm) { piv.setFromMatrixPosition(s.matrixWorld); face.setFromMatrixColumn(s.matrixWorld, 2).normalize(); fist.copy(piv).addScaledVector(face, 0.3); }   // the shield's face looks along the socket's z
      else { piv.setFromMatrixPosition(it.b.matrixWorld); fist.copy(it.g.rig.fist).applyMatrix4(it.b.matrixWorld); }
      // last frame's turn, kept in the hero's own frame (it turns with him)
      W.copy(yaw).multiply(it.Q).multiply(wq.copy(yaw).invert());
      const o = it.arm ? oS : oW;
      o.passes = GUARD.passes; solveOut(it.src, it.pts, it.caps, piv, fist, W, it.S, o, res);
      if (res.deep <= STUCK) it.wait = 0;
      else if (--it.wait <= 0) {
        // stuck across a bone (a new pose, all at once): look for the way round from a few turns, keep the best. Tried
        // again only now and then while it stays stuck, so a pose with no way out costs no more than any other
        it.wait = GUARD.retry; o.passes = GUARD.settle;
        let best = res.deep + 0.028 * logQ(W, rv).length(), bS = res.S, bd = res.deep; W1.copy(W);
        for (let k = 0; k < 7; k++) {
          if (k) { rv.set(0, 0, 0).setComponent((k - 1) >> 1, k & 1 ? 1.2 : -1.2); expQ(rv, W); } else W.identity();
          solveOut(it.src, it.pts, it.caps, piv, fist, W, 0, o, res);
          const c = res.deep + 0.028 * logQ(W, rv).length();
          if (c < best - 0.003) { best = c; bS = res.S; bd = res.deep; W1.copy(W); }
        }
        W.copy(W1); res.S = bS; res.deep = bd;
      }
      it.S = res.S; rec.deep = Math.max(rec.deep, res.deep);
      it.Q.copy(wq.copy(yaw).invert()).multiply(W).multiply(yaw);
      // what is shown follows the answer at a hand's pace, so a new way round is a turn of the wrist, not a jump
      if (it.fresh) { it.fresh = false; it.shown.copy(it.Q); it.shownS = it.S; } else { it.shown.rotateTowards(it.Q, GUARD.pace); it.shownS += Math.max(-0.01, Math.min(0.01, it.S - it.shownS)); }
      W.copy(yaw).multiply(it.shown).multiply(wq.copy(yaw).invert());
      if (Math.abs(W.w) > 0.999999 && it.shownS < 1e-4) continue;
      if (it.arm) {
        s.getWorldQuaternion(wq).premultiply(W); it.b.getWorldQuaternion(dq); s.quaternion.copy(dq.invert().multiply(wq));
        M.copy(it.b.matrixWorld).invert(); s.position.copy(piv.addScaledVector(face, it.shownS)).applyMatrix4(M);
        s.updateMatrixWorld(true);
      } else turnWrist(it.g.rig, it.b, W);
    }
  };
  ch.post.push(hook);
  return (ch.guard = rec);
}
