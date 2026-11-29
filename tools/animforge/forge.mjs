// AnimForge: our own animation maker (Scott 2026-11-28: no animation packs, "create our own").
// Clips are written in code as keyframe timelines of poses on the game's real rig, solved offline (IK, foot planting,
// mirroring), checked (loop seams, pops, foot slide) and exported as small quantized JSON that the game turns into
// THREE.AnimationClip at load (src/render3d/anim_clips.js decodeClips).
//
//   const F = createForge(THREE, rig)                 rig: tools/animforge/rig.mjs buildRig()
//   F.bake(def) -> baked { name, dur, fps, frames: [{ q: Float32Array(4 per track bone), p: [x,y,z] }], checks }
//   F.encode([baked...]) -> the assets3d/anim/lr_clips.json object
//
// A clip definition (tools/animforge/clips/*.mjs):
//   { name: 'LR_Bow_Draw', dur, loop: false, mask: 'auto'|'full'|'upper', additive: false, ref: pose (additive only),
//     fps: 30, plant: pose | null (feet locked where this pose puts them), mirror: false, events: { hit: 0.2 },
//     keys: [ { t, pose, ease: 'inOut', ik: { L_hand: { p:[x,y,z], y:[..], z:[..], pole:[..], w:1 }, R_foot: {...} } } ] }
//   pose: the anim kit's pose language (src/render3d/anim_kit.js): radians about the BODY axes of the rest pose
//         (x = the hero's left, y = up, z = forward) at each joint, carried by its parent; 'L_'/'R_' one side (R is
//         mirrored for you), a plain key both; 'root' moves the pelvis in metres; 'grip' curls the fingers 0..1.
//   ik:   two-bone IK in body space (metres, the feet's ground point at the origin, facing +z). p = where the hand (or
//         the ankle) goes; y / z = where that bone's local y and z axes point (its orientation; the weapon follows);
//         pole = which way the elbow or knee bends (default: where the authored pose put it). w blends IK over FK.
//   Root motion is always off: the sim moves heroes, so the pelvis never travels (only bobs, dips and leans).
import { pose as compilePose, mirrorPose, BONES, EASE } from '../../src/render3d/anim_kit.js';

const NB = BONES.length, ROOT = NB * 3, GRIP = ROOT + 3;
const BI = Object.fromEntries(BONES.map((b, i) => [b, i]));
const FINGER_BONES = [];
for (const side of ['l', 'r']) for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) for (const j of ['01', '02', '03']) FINGER_BONES.push(`${f}_${j}_${side}`);
/** every bone a clip carries (the anim kit's 20 plus the finger joints); the clip library's own bones keep the rest */
export const TRACK_BONES = [...BONES, ...FINGER_BONES];
const CHAINS = {
  L_hand: ['upperarm_l', 'lowerarm_l', 'hand_l'], R_hand: ['upperarm_r', 'lowerarm_r', 'hand_r'],
  L_foot: ['thigh_l', 'calf_l', 'foot_l'], R_foot: ['thigh_r', 'calf_r', 'foot_r'],
};
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const UPPER = new Set(['spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', ...FINGER_BONES]);

/** mirror an IK target: x flips, the sides swap (done by the caller), orientation axes reflect */
const mx = (v) => (v ? [-v[0], v[1], v[2]] : v);
function mirrorIk(ik) {
  if (!ik) return ik;
  const o = {};
  for (const [k, v] of Object.entries(ik)) {
    const nk = k.startsWith('L_') ? 'R_' + k.slice(2) : k.startsWith('R_') ? 'L_' + k.slice(2) : k;
    const rel = v.rel ? (v.rel.startsWith('L_') ? 'R_' + v.rel.slice(2) : 'L_' + v.rel.slice(2)) : undefined;
    o[nk] = { ...v, p: mx(v.p), y: mx(v.y), z: mx(v.z), pole: mx(v.pole), rel, roll: v.roll ? { axis: v.roll.axis, to: mx(v.roll.to) } : undefined };
  }
  return o;
}

export function createForge(THREE, rig) {
  const { o, bones } = rig;
  rig.reset();
  // rest data relative to the body root (identity), the anim kit's exact math (createAnimKit)
  const rest = BONES.map((n) => {
    const b = bones[n];
    const pw = new THREE.Quaternion(); b.parent.getWorldQuaternion(pw);
    return { b, pw, pwi: pw.clone().invert(), q: b.quaternion.clone(), p: b.position.clone() };
  });
  const fingers = [];
  for (const n of FINGER_BONES) {
    const b = bones[n]; if (!b) continue;
    const side = n.slice(-1), f = n.split('_')[0], j = n.split('_')[1];
    const pw = new THREE.Quaternion(); b.parent.getWorldQuaternion(pw);
    fingers.push({ n, b, side, thumb: f === 'thumb', k: j === '01' ? 0.75 : j === '02' ? 1.05 : 0.8, pw, pwi: pw.clone().invert(), q: b.quaternion.clone() });
  }
  const pelvisParentInv = rest[BI.pelvis].pwi;
  const ankleY = rig.world('foot_l').y;   // the rest pose's ankle height: planted feet stand on the ground
  const eul = new THREE.Euler(0, 0, 0, 'YXZ'), dq = new THREE.Quaternion(), tq = new THREE.Quaternion(), v3 = new THREE.Vector3();

  function apply(P) {
    rig.reset();
    for (let i = 0; i < NB; i++) {
      const r = rest[i];
      eul.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], 'YXZ'); dq.setFromEuler(eul);
      tq.copy(r.pwi).multiply(dq).multiply(r.pw);
      r.b.quaternion.copy(tq).multiply(r.q);
    }
    v3.set(P[ROOT], P[ROOT + 1], P[ROOT + 2]).applyQuaternion(pelvisParentInv);
    bones.pelvis.position.copy(rest[BI.pelvis].p).add(v3);
    for (const f of fingers) {
      const g = f.side === 'l' ? P[GRIP] : P[GRIP + 1];
      const a = g * f.k * (f.thumb ? 0.45 : 1.25);
      if (f.thumb) eul.set(-a, 0, 0, 'YXZ'); else eul.set(0, 0, f.side === 'l' ? -a : a, 'YXZ');
      dq.setFromEuler(eul); tq.copy(f.pwi).multiply(dq).multiply(f.pw);
      f.b.quaternion.copy(tq).multiply(f.q);
    }
    o.updateMatrixWorld(true);
  }

  // ---------- two-bone IK ----------
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), T = new THREE.Vector3(), Pl = new THREE.Vector3();
  const u = new THREE.Vector3(), n = new THREE.Vector3(), Bn = new THREE.Vector3(), d1 = new THREE.Vector3(), d2 = new THREE.Vector3();
  const qw = new THREE.Quaternion(), qp = new THREE.Quaternion(), qd = new THREE.Quaternion(), keepQ = new THREE.Quaternion();
  const m4 = new THREE.Matrix4(), ax = new THREE.Vector3(), ay = new THREE.Vector3(), az = new THREE.Vector3();
  /** rotate bone b (world) by delta qd, keeping the parent; then refresh the subtree */
  function turnWorld(b, delta) {
    b.getWorldQuaternion(qw); b.parent.getWorldQuaternion(qp);
    b.quaternion.copy(qp.invert().multiply(delta.multiply(qw)));
    b.updateMatrixWorld(true);
  }
  /** a world rotation whose local y and z axes point along y and z (z wins, y is made square to it) */
  function basis(yv, zv, out) {
    az.fromArray(zv).normalize();
    ay.fromArray(yv); ay.addScaledVector(az, -ay.dot(az)).normalize();
    ax.crossVectors(ay, az).normalize();
    m4.makeBasis(ax, ay, az);
    return out.setFromRotationMatrix(m4);
  }
  function solve(chain, tgt, soft = true) {
    const [a, b, c] = chain.map((nm) => bones[nm]);
    a.getWorldPosition(A); b.getWorldPosition(B); c.getWorldPosition(C);
    c.getWorldQuaternion(keepQ);
    const la = A.distanceTo(B), lb = B.distanceTo(C);
    T.fromArray(tgt.p);
    // the bend plane: from the pole (or where the pose already bends)
    if (tgt.pole) Pl.fromArray(tgt.pole); else Pl.copy(A).add(C).multiplyScalar(-0.5).add(B).multiplyScalar(4).add(B);
    u.copy(T).sub(A); let dist = u.length(); u.normalize();
    // soft reach: past 92% of the chain the limb eases toward (never reaches) 98%, so the elbow or knee never locks
    // straight (a straight limb has no bend plane, and its twist flips between frames: a pop)
    const L0 = (la + lb) * 0.92, L1 = (la + lb) * 0.98;
    if (soft && dist > L0) dist = L0 + (L1 - L0) * (1 - Math.exp(-(dist - L0) / (L1 - L0)));
    if (!soft) dist = Math.min(dist, (la + lb) * 0.999);
    dist = Math.max(dist, Math.abs(la - lb) + 1e-3);
    n.copy(Pl).sub(A); n.addScaledVector(u, -n.dot(u));
    if (n.lengthSq() < 1e-8) n.set(0, -1, 0).addScaledVector(u, -u.y);
    n.normalize();
    const cosA = clamp((la * la + dist * dist - lb * lb) / (2 * la * dist), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
    Bn.copy(A).addScaledVector(u, la * cosA).addScaledVector(n, la * sinA);
    d1.copy(B).sub(A).normalize(); d2.copy(Bn).sub(A).normalize();
    turnWorld(a, qd.setFromUnitVectors(d1, d2));
    b.getWorldPosition(B); c.getWorldPosition(C);
    T.copy(A).addScaledVector(u, dist);
    d1.copy(C).sub(B).normalize(); d2.copy(T).sub(B).normalize();
    turnWorld(b, qd.setFromUnitVectors(d1, d2));
    // roll: twist the forearm (shin) about itself so one of its local axes faces a direction (the shield's face is
    // the forearm's local z: roll: { axis: [0, 0, 1], to: [0, 0, 1] } turns the shield to the front)
    if (tgt.roll) {
      b.getWorldPosition(B); c.getWorldPosition(C); d1.copy(C).sub(B).normalize();
      b.getWorldQuaternion(qp);
      d2.fromArray(tgt.roll.axis || [0, 0, 1]).applyQuaternion(qp); d2.addScaledVector(d1, -d2.dot(d1));
      Bn.fromArray(tgt.roll.to); Bn.addScaledVector(d1, -Bn.dot(d1));
      if (d2.lengthSq() > 1e-6 && Bn.lengthSq() > 1e-6) {
        d2.normalize(); Bn.normalize();
        const ang = Math.atan2(n.crossVectors(d2, Bn).dot(d1), d2.dot(Bn));
        turnWorld(b, qd.setFromAxisAngle(d1, ang));
      }
    }
    // the end bone: the authored orientation (y / z), or the one the FK pose gave
    const want = tgt.q || (tgt.z ? basis(tgt.y || [0, 1, 0], tgt.z, new THREE.Quaternion()) : keepQ);
    b.getWorldQuaternion(qp);
    c.quaternion.copy(qp.invert().multiply(want));
    c.updateMatrixWorld(true);
  }

  // ---------- timeline ----------
  function prepare(def) {
    const mir = !!def.mirror;
    const keys = def.keys.map((k) => {
      const P = k.pose instanceof Float32Array ? k.pose : compilePose(k.pose || {});
      return { t: k.t, P: mir ? mirrorPose(P) : P, e: EASE[k.ease || 'inOut'] || EASE.inOut, ik: mir ? mirrorIk(k.ik) : (k.ik || null) };
    });
    // plant: lock both feet where the plant pose puts them (a key can still move a foot with its own ik)
    let plant = null;
    if (def.plant) {
      const P0 = compilePose(def.plant);
      apply(mir ? mirrorPose(P0) : P0);
      plant = {};
      for (const s of ['L', 'R']) {
        const f = bones[s === 'L' ? 'foot_l' : 'foot_r'];
        const p = f.getWorldPosition(new THREE.Vector3()), q = f.getWorldQuaternion(new THREE.Quaternion());
        p.y = ankleY + (def.plantLift ? def.plantLift[s] || 0 : 0);
        plant[s + '_foot'] = { p: p.toArray(), q };
      }
    }
    const names = new Set();
    for (const k of keys) for (const nm of Object.keys(k.ik || {})) names.add(nm);
    if (plant) { names.add('L_foot'); names.add('R_foot'); }
    const relLast = (nm) => (keys.some((k) => k.ik && k.ik[nm] && k.ik[nm].rel) ? 1 : 0);
    return { keys, plant, ikNames: [...names].sort((x, y) => relLast(x) - relLast(y)), dur: def.dur ?? keys[keys.length - 1].t };
  }
  const Pcur = new Float32Array(compilePose({}).length);
  function ikAt(prep, nm, a, b, k) {
    const ta = (a.ik && a.ik[nm]) || (prep.plant && prep.plant[nm]) || null;
    const tb = (b.ik && b.ik[nm]) || (prep.plant && prep.plant[nm]) || null;
    if (!ta && !tb) return null;
    const wa = ta ? (ta.w ?? 1) : 0, wb = tb ? (tb.w ?? 1) : 0;
    const pa = (ta || tb).p, pb = (tb || ta).p;
    const lerp = (x, y) => (x && y ? x.map((v, i) => v + (y[i] - v) * k) : x || y);
    const ra = (ta || tb).roll, rb = (tb || ta).roll;
    const out = { roll: ra ? { axis: ra.axis, to: lerp(ra.to, rb.to) } : null, p: lerp(pa, pb), w: wa + (wb - wa) * k, pole: lerp((ta || tb).pole, (tb || ta).pole), rel: (ta && ta.rel) || (tb && tb.rel), off: lerp((ta || tb).off, (tb || ta).off) };
    // a hand moving onto (or off) the other hand: blend from its own point to the followed one
    out.relW = ta && tb ? (ta.rel && tb.rel ? 1 : tb.rel ? k : ta.rel ? 1 - k : 0) : 1;
    if (out.rel && out.relW < 1) out.p = (ta && !ta.rel ? ta : tb).p;
    // orientation: both ends as rotations, slerped (lerping two axis vectors can pass near zero and flip)
    const qOf = (t) => (!t ? null : t.q ? t.q : t.z ? (t._q || (t._q = basis(t.y || [0, 1, 0], t.z, new THREE.Quaternion()))) : null);
    const qa = qOf(ta), qb = qOf(tb);
    if (qa && qb) out.q = qa === qb ? qa : qa.clone().slerp(qb, k);
    else out.q = qa || qb || null;
    return out;
  }
  /** pose the rig at time t of a prepared clip (FK, then IK over it) */
  function poseAt(prep, t) {
    const ks = prep.keys;
    let a = ks[0], b = ks[0], k = 0;
    if (t > ks[0].t) {
      for (let i = 1; i < ks.length; i++) {
        if (t <= ks[i].t || i === ks.length - 1) { a = ks[i - 1]; b = ks[i]; k = b.e(clamp((t - a.t) / Math.max(1e-4, b.t - a.t))); break; }
      }
    }
    for (let j = 0; j < Pcur.length; j++) Pcur[j] = a.P[j] + (b.P[j] - a.P[j]) * k;
    apply(Pcur);
    for (const nm of prep.ikNames) {
      const tg = ikAt(prep, nm, a, b, k);
      if (!tg || tg.w <= 0.001) continue;
      // rel: a hand that follows the other hand (two hands on one hilt): off is in that hand's own space
      if (tg.rel) {
        const hb = bones[CHAINS[tg.rel][2]]; hb.updateMatrixWorld(true);
        const rp = new THREE.Vector3().fromArray(tg.off || [0, 0, 0]).applyMatrix4(hb.matrixWorld);
        tg.p = tg.p && tg.relW < 1 ? new THREE.Vector3().fromArray(tg.p).lerp(rp, tg.relW).toArray() : rp.toArray();
      }
      const chain = CHAINS[nm].map((x) => bones[x]);
      const fk = chain.map((x) => x.quaternion.clone());
      solve(CHAINS[nm], tg, nm.endsWith('_hand'));
      if (tg.w < 0.999) { chain.forEach((x, i) => x.quaternion.copy(fk[i]).slerp(x.quaternion.clone(), tg.w)); o.updateMatrixWorld(true); }
    }
    o.updateMatrixWorld(true);
  }

  // ---------- bake + checks ----------
  function bake(def) {
    const prep = prepare(def);
    const fps = def.fps || 30, dur = prep.dur;
    const nF = Math.max(2, Math.round(dur * fps) + 1);
    const refQ = def.additive ? refPose(def.ref || {}, !!def.mirror) : null;
    const frames = [];
    const feet = { L: [], R: [] };
    for (let i = 0; i < nF; i++) {
      const t = Math.min(dur, i / fps);
      poseAt(prep, t);
      const q = new Float32Array(TRACK_BONES.length * 4);
      TRACK_BONES.forEach((nm, bi) => {
        const bq = bones[nm].quaternion;
        if (refQ) { tq.copy(bq).multiply(refQ.q[bi].clone().invert()); tq.toArray(q, bi * 4); } else bq.toArray(q, bi * 4);
      });
      const p = bones.pelvis.position.toArray();
      if (refQ) for (let j = 0; j < 3; j++) p[j] -= refQ.p[j];
      frames.push({ q, p });
      feet.L.push(rig.world('foot_l').toArray()); feet.R.push(rig.world('foot_r').toArray());
    }
    const checks = checksOf(def, frames, feet, fps);
    return { name: def.name, dur, fps, loop: !!def.loop, mask: def.mask || 'auto', additive: !!def.additive, events: def.events || null, frames, checks, group: def.group || '' };
  }
  function refPose(src, mir) {
    const P = compilePose(src);
    apply(mir ? mirrorPose(P) : P);
    return { q: TRACK_BONES.map((nm) => bones[nm].quaternion.clone()), p: bones.pelvis.position.toArray() };
  }
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  function angle(qa1, qb1) { return 2 * Math.acos(clamp(Math.abs(qa1.dot(qb1)), 0, 1)); }
  function checksOf(def, frames, feet, fps) {
    // speed: the fastest any bone turns (rad/s); pop: a one-frame spike, a frame turning far faster than both
    // neighbours (what reads as a snap on screen; a fast cut is smooth on both sides of its peak)
    let pop = 0, popAt = '', speed = 0;
    const w = BONES.map(() => []);
    for (let i = 1; i < frames.length; i++) for (let bi = 0; bi < BONES.length; bi++) {
      qa.fromArray(frames[i - 1].q, bi * 4); qb.fromArray(frames[i].q, bi * 4);
      const s = angle(qa, qb) * fps; w[bi].push(s); speed = Math.max(speed, s);
    }
    for (let bi = 0; bi < BONES.length; bi++) for (let i = 1; i < w[bi].length; i++) {   // frame 1 is covered by the fade in
      const nb = Math.max(w[bi][i - 1] ?? 0, w[bi][i + 1] ?? 0), spike = w[bi][i] - 2.5 * nb;
      if (spike > pop) { pop = spike; popAt = `${TRACK_BONES[bi]}@${((i + 1) / fps).toFixed(2)}s`; }
    }
    // loop seam: first vs last frame (a loop must close)
    let seam = 0;
    const f0 = frames[0], f1 = frames[frames.length - 1];
    for (let bi = 0; bi < BONES.length; bi++) { qa.fromArray(f0.q, bi * 4); qb.fromArray(f1.q, bi * 4); seam = Math.max(seam, angle(qa, qb)); }
    const seamP = Math.hypot(f0.p[0] - f1.p[0], f0.p[1] - f1.p[1], f0.p[2] - f1.p[2]);
    // foot slide (planted clips): how far either ankle wanders, metres
    let slide = 0;
    if (def.plant) for (const s of ['L', 'R']) { const a0 = feet[s][0]; for (const p of feet[s]) slide = Math.max(slide, Math.hypot(p[0] - a0[0], p[1] - a0[1], p[2] - a0[2])); }
    const lowest = Math.min(...feet.L.map((p) => p[1]), ...feet.R.map((p) => p[1]));
    return { pop: +pop.toFixed(2), popAt, speed: +speed.toFixed(1), seam: +seam.toFixed(4), seamP: +seamP.toFixed(4), slide: +slide.toFixed(4), lowestAnkle: +lowest.toFixed(3) };
  }

  return { bake, apply, poseAt: (def, t) => poseAt(prepare(def), t), prepare, poseAtPrepared: poseAt, rest, rig };
}

// ---------- encode (quantized, keyframe-reduced) ----------
function b64(u8) {
  if (typeof Buffer !== 'undefined') return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
  let s = ''; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s);
}
/** greedy keyframe reduction: keep a frame only where linear interpolation from the last kept one drifts past eps */
function reduce(n, err) {
  const keep = [0];
  let a = 0;
  while (a < n - 1) {
    let b = a + 1;
    while (b + 1 < n && err(a, b + 1) === false) b++;
    keep.push(b); a = b;
  }
  return keep;
}
export function encode(THREE, baked, { pelvisLen, eps = 0.0035, epsP = 0.0015 } = {}) {
  const q16 = [], p16 = [];
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qm = new THREE.Quaternion(), qx = new THREE.Quaternion();
  const clips = [];
  for (const c of baked) {
    const n = c.frames.length, tracks = [];
    for (let bi = 0; bi < TRACK_BONES.length; bi++) {
      const Q = (i, out) => out.fromArray(c.frames[i].q, bi * 4);
      // constant track: one key
      let constant = true;
      Q(0, qa); for (let i = 1; i < n && constant; i++) { Q(i, qb); if (2 * Math.acos(clamp(Math.abs(qa.dot(qb)), 0, 1)) > eps * 0.5) constant = false; }
      const keep = constant ? [0] : reduce(n, (a, b) => {
        Q(a, qa); Q(b, qb);
        for (let i = a + 1; i < b; i++) { qm.copy(qa).slerp(qb, (i - a) / (b - a)); Q(i, qx); if (2 * Math.acos(clamp(Math.abs(qm.dot(qx)), 0, 1)) > eps) return true; }
        return false;
      });
      const off = q16.length / 3;
      for (const i of keep) {
        Q(i, qa); if (qa.w < 0) qa.set(-qa.x, -qa.y, -qa.z, -qa.w);
        q16.push(Math.round(qa.x * 32767), Math.round(qa.y * 32767), Math.round(qa.z * 32767));
      }
      tracks.push(keep.length === 1 ? [bi, off, 1] : keep.length === n ? [bi, off, -1] : [bi, off, 0, keep]);
    }
    // pelvis: mm
    const P = (i) => c.frames[i].p;
    let constP = true; for (let i = 1; i < n && constP; i++) if (Math.hypot(...P(i).map((v, j) => v - P(0)[j])) > epsP * 0.5) constP = false;
    const keepP = constP ? [0] : reduce(n, (a, b) => {
      for (let i = a + 1; i < b; i++) { const k = (i - a) / (b - a); const m = P(a).map((v, j) => v + (P(b)[j] - v) * k); if (Math.hypot(...m.map((v, j) => v - P(i)[j])) > epsP) return true; }
      return false;
    });
    const offP = p16.length / 3;
    for (const i of keepP) p16.push(...P(i).map((v) => Math.round(v * 1000)));
    const pel = keepP.length === 1 ? [offP, 1] : keepP.length === n ? [offP, -1] : [offP, 0, keepP];
    const out = { n: c.name, d: +c.dur.toFixed(4), f: c.fps, fr: n, t: tracks, p: pel };
    if (c.loop) out.l = 1;
    if (c.mask !== 'auto') out.m = c.mask;
    if (c.additive) out.a = 1;
    if (c.events) out.ev = c.events;
    clips.push(out);
  }
  // tracks: [boneIndex, offset (in 3-value keys), mode, frames]: mode -1 every frame, 1 one key (constant), 0 the listed frames
  return {
    v: 1, by: 'tools/animforge (Lexicon Realms, original work, CC0)', rig: 'Quaternius Universal Base Characters (CC0), 65 joints',
    pelvisLen: +pelvisLen.toFixed(6), bones: TRACK_BONES, clips,
    q: b64(new Uint8Array(new Int16Array(q16).buffer)), pos: b64(new Uint8Array(new Int16Array(p16).buffer)),
  };
}
