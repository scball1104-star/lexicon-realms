// Grip fit (gearfit, 2026-12-17): a held weapon sits in the wearer's own closed hand.
//
// Before this, wield() (gear.js) pinned every held thing to the hand bone by a fixed offset, chosen by eye on one body.
// The hand the clip posed was often open (the bow hand, the dagger idles, the casting hands), and where the curled
// fingers met, the handle was 2 to 6 cm away: a sword's grip lay on top of the fingers, the lantern staff stood beside
// the fist (gearfit audit, D:\LQOnline\roadmap\done\gearfit.md).
//
// Now, as quiver_fit.js does for the back, the wearer is measured:
//   1. the hand that holds something is closed round it every frame, after the clips and the anim kit (ch.post): the
//      fingers' rest rotations curled toward the palm by the anim kit's own grip rule (anim_kit.js 'grip'), so a pose
//      that opens the hand still shows a fist. A hand whose prop is hidden (weapons away, the chair-sit stow) is left alone.
//   2. the centre of that fist, in the hand bone's frame, is found from the finger bones (the middle of the ring the
//      four curled fingers make, knuckle to tip), once.
//   3. the held thing's handle is found from its own triangles: cut by the plane through the fist across the thing's
//      long axis, the outline nearest the fist is the handle there. Its centre is moved onto the fist, across the axis
//      only (the authored slide along the handle and the authored angle are kept). A cut wider than 6 cm is not a
//      handle (a book, a lamp's shade): the thing is left where it was authored.
// A socket kept upright in the world (upright(), gear.js) turns every frame, so upright() re-centres its handle every
// frame after the turn (sock.userData.grip.place); that is a few vector operations.
import * as THREE from '../vendor/three/three.module.min.js';

export const GRIP = { curl: 0.82, maxHandle: 0.06 };
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const J = { '01': 0.75, '02': 1.05, '03': 0.8 };   // anim_kit.js finger weights per joint
const TX = { '01': 0.75, '02': 0.35, '03': 0.25 }, TY = { '01': 0.2, '02': 0.65, '03': 0.75 };   // the thumb: under the palm, then across

/** The rest data to curl one hand (the body must be in its bind pose: dress() runs before any clip). */
export function handRig(ch, side) {
  const key = `grip_${side}`;
  if (ch[key]) return ch[key];
  const oInv = new THREE.Quaternion();
  ch.o.updateMatrixWorld(true);
  ch.o.getWorldQuaternion(oInv); oInv.invert();
  const fingers = [];
  for (const f of [...FINGERS, 'thumb']) for (const j of ['01', '02', '03']) {
    const b = ch.bones[`${f}_${j}_${side}`]; if (!b) continue;
    const pw = new THREE.Quaternion(); b.parent.getWorldQuaternion(pw); pw.premultiply(oInv);
    fingers.push({ b, thumb: f === 'thumb', k: J[j], tx: TX[j], ty: TY[j], pw, pwi: pw.clone().invert(), q: b.quaternion.clone() });
  }
  const rig = { side, fingers, holders: [], fist: null, eul: new THREE.Euler(0, 0, 0, 'YXZ'), dq: new THREE.Quaternion(), tq: new THREE.Quaternion() };
  // bodyfit: the hand's own frame (the line of the knuckles, little finger to first; the way the fingers point), so a
  // bow can be held across the palm and a wrist turned to what it holds
  const hand = ch.bones[`hand_${side}`], pk = ch.bones[`pinky_01_${side}`], ix = ch.bones[`index_01_${side}`], md = ch.bones[`middle_01_${side}`];
  if (hand && pk && ix && md) {
    const H = hand.getWorldPosition(new THREE.Vector3()), K = ix.getWorldPosition(new THREE.Vector3()).sub(pk.getWorldPosition(new THREE.Vector3())), F = md.getWorldPosition(new THREE.Vector3()).sub(H).normalize();
    K.addScaledVector(F, -K.dot(F)).normalize();
    const hq = hand.getWorldQuaternion(new THREE.Quaternion());
    rig.frame = hq.clone().invert().multiply(basis(K, F, new THREE.Quaternion()));   // hand local: y = knuckles, z = fingers
    rig.keep = keepWrist(ch, hand);
  }
  ch[key] = rig;
  return rig;
}

const mB = new THREE.Matrix4(), xB = new THREE.Vector3();
/** the turn whose y axis is Y and z axis is Z (unit, square to each other) */
function basis(Y, Z, out) { xB.crossVectors(Y, Z); mB.makeBasis(xB, Y, Z); return out.setFromRotationMatrix(mB); }
/** bodyfit: the wrist turns made here (after the clips) are taken back before the clips run again: three's mixer only
 *  writes a bone when its clip's value changes, so a turn left on the bone would add up. */
export function keepWrist(ch, hand) {
  const K = { was: new THREE.Quaternion(), wrote: new THREE.Quaternion(), on: false };
  K.begin = () => { if (!K.on) { K.was.copy(hand.quaternion); K.on = true; } };
  K.end = () => { K.wrote.copy(hand.quaternion); };
  K.restore = () => { if (K.on && hand.quaternion.equals(K.wrote)) hand.quaternion.copy(K.was); K.on = false; };
  ch.post.push(K.restore);   // and before the hooks run twice on one pose
  (ch.wristKeep || (ch.wristKeep = [])).push(K);
  if (ch.mixer && !ch.mixer.wristKept) {
    ch.mixer.wristKept = true;
    const up = ch.mixer.update.bind(ch.mixer);
    ch.mixer.update = (dt) => { for (const k of ch.wristKeep) k.restore(); return up(dt); };
  }
  return K;
}
const wq = new THREE.Quaternion(), wp = new THREE.Quaternion();
/** Turn a hand by a world rotation about its wrist. */
export function turnWrist(rig, hand, Q) {
  if (rig.keep) rig.keep.begin();
  hand.getWorldQuaternion(wq).premultiply(Q); hand.parent.getWorldQuaternion(wp);
  hand.quaternion.copy(wp.invert().multiply(wq));
  if (rig.keep) rig.keep.end();
  hand.updateMatrixWorld(true);
}
const kA = new THREE.Vector3(), kQ = new THREE.Quaternion(), kI = new THREE.Quaternion();
/** Turn the wrist (at most `max` radians) so the knuckles lie along the world axis A: a staff kept upright is held
 *  across the palm, not laid over the fingers. */
export function wristTo(rig, hand, A, max = 0.9, oneWay = false) {
  if (!rig || !rig.frame) return 0;
  hand.getWorldQuaternion(wq).multiply(rig.frame); kA.set(0, 1, 0).applyQuaternion(wq);
  const s = !oneWay && kA.dot(A) < 0 ? -1 : 1;   // a staff has no wrong end; a bow keeps its upper limb up kA.multiplyScalar(s);
  const ang = Math.acos(Math.min(1, kA.dot(A)));
  if (ang < 1e-3) return 0;
  kQ.setFromUnitVectors(kA, A); if (ang > max) kQ.slerp(kI.identity(), 1 - max / ang);
  turnWrist(rig, hand, kQ);
  return ang;
}
const aF = new THREE.Vector3(), aU = new THREE.Vector3(), aQ = new THREE.Quaternion(), aW = new THREE.Quaternion();
/** The bow arm while drawing (ch.aimW, set by the clip layer while a bow clip plays): the fist in line with the forearm,
 *  knuckles upright, so the bow stands across the palm. The clips pose that hand flat, fingers up beside the riser. */
function bowWrist(ch, rig, side, turn = 0) {
  const hand = ch.bones[`hand_${side}`], lo = ch.bones[`lowerarm_${side}`];
  const yaw = new THREE.Quaternion();
  return () => {
    const w = ch.aimW || 0; if (!rig.frame) return;
    // not drawing: the bow is carried beside the leg, the upper limb forward, a little up and out
    if (w < 0.99) { ch.o.getWorldQuaternion(yaw); aU.set(side === 'l' ? 0.05 : -0.05, 0.45, 0.89).normalize().applyQuaternion(yaw); wristTo(rig, hand, aU, 1.2 * (1 - w), true); }
    if (!(w > 0.01)) return;
    hand.getWorldPosition(aF).sub(lo.getWorldPosition(aU)).normalize();
    aU.set(0, 1, 0).addScaledVector(aF, -aF.y); if (aU.lengthSq() < 0.02) return; aU.normalize();
    if (turn) aF.applyAxisAngle(aU, -turn);   // the bow, not the hand, looks along the arrow
    aF.addScaledVector(aU, -aF.dot(aU)).normalize();
    basis(aU, aF, aQ).multiply(kI.copy(rig.frame).invert());   // the hand's world turn wanted
    hand.getWorldQuaternion(aW); aQ.slerp(aW, 1 - Math.min(1, w)).multiply(aW.invert());
    turnWrist(rig, hand, aQ);
  };
}

/** Curl one hand's fingers to grip g (0 open, 1 fist), as the anim kit writes it. */
export function curlHand(rig, g = GRIP.curl) {
  const { eul, dq, tq } = rig;
  for (const f of rig.fingers) {
    const a = g * f.k * 1.25;
    // bodyfit: the thumb folds over the fingers, across the palm (it turned the other way and stood up like a hitcher's)
    if (f.thumb) eul.set(g * f.tx, (rig.side === 'l' ? 1 : -1) * g * f.ty, 0, 'YXZ'); else eul.set(0, 0, rig.side === 'l' ? -a : a, 'YXZ');
    dq.setFromEuler(eul); tq.copy(f.pwi).multiply(dq).multiply(f.pw);
    f.b.quaternion.copy(tq).multiply(f.q);
  }
}

/** The centre of the curled hand in the hand bone's own frame (world fist -> hand local). */
export function fistCentre(ch, side, out = new THREE.Vector3()) {
  const hand = ch.bones[`hand_${side}`], t = new THREE.Vector3();
  out.set(0, 0, 0); let k = 0;
  for (const f of FINGERS) for (const j of ['01', '02', '03', '04_leaf']) {
    const b = ch.bones[`${f}_${j}_${side}`]; if (!b) continue;
    out.add(b.getWorldPosition(t)); k++;
  }
  if (!k) return hand.worldToLocal(hand.getWorldPosition(out));
  out.multiplyScalar(1 / k);
  return hand.worldToLocal(out);
}

// ---------- the wrist's own range (ccphone, BACKLOG 233, 2026-12-24) ----------
// Scott's phone, New Character, the Warden: "Wrist is bent backwards." Our own clips (AnimForge, tools/animforge) set the
// sword hand by IK from a hand position, the blade's direction and the way the fingers point (warden.mjs SW_READY:
// fingers to the hero's left), and the elbow from a pole: nothing ties the hand to the forearm. In LR_Sword_Ready (the
// creation screen's turntable and the Warden's combat stance) the hand stood 97 degrees off the forearm's line, folded
// toward the palm, and 113 with the turntable's blade lean; the cuts, the daggers, the staff and the book went 70 to 170
// (tools/gearfit/wrist.py, done/ccphone.md). The library's own clips mostly stay within 30.
// Now, for each hand that holds something shown, after the clips, the anim kit and the hand's other turns (bladeOut,
// upright, the bow's carry) and before the body guard (gear.js dress):
//   1. a hand bent more than WRIST.roll turns about the held thing's own long axis (through the wrist) only as far as
//      brings it in line with the forearm: the blade, staff, quill or bell keeps the way it points, the fist comes
//      round the handle to where the forearm runs. (Not a bow: turning about its length would swing the string into
//      the forearm; nor a shield's strap or a book, which have no handle.)
//   2. what is left past the wrist's range (an ellipse: WRIST.flex toward the palm, WRIST.ext back, WRIST.dev to either
//      side) is taken back toward the forearm's line, keeping the bend's direction. Not an upright staff (it stays
//      vertical; its roll in 1 is enough), nor the book (held by its spine, on the palm: its cast brings it up against
//      the other forearm, and a straighter wrist only put it deeper there).
//   3. the turn is taken (whole, or half) only where it puts the held thing no deeper in the body than the clip has it
//      (both with the guard's last turn on, where the guard will start); otherwise the clip's wrist stays and the body
//      guard works from it as before. (Without this a straighter wrist put the sword 13 cm into the head in
//      LR_Shield_Bash, where the guard, starting from there, could not get it out.) The hand eases to what is taken at
//      WRIST.pace a frame, so it never jumps.
//   4. none of it inside an attack, cast, loose or block (a one-shot on the clip layer, the anim kit's combat moments,
//      ch.armBusy): those arcs stay as authored, the limit fades out and back in with them. It is for the stances:
//      New Character, the mirror, idle, combat idle, walk and run.
// A bow while drawing (ch.aimW) and the two-hand grip (twohand.js) are their own. Hands that hold nothing are the clip's.
// Only the hand bone turns (keepWrist undoes it before the next clip frame); the sim and the clips' timing are untouched.
export const WRIST = { roll: 25 * Math.PI / 180, flex: 55 * Math.PI / 180, ext: 45 * Math.PI / 180, dev: 30 * Math.PI / 180, clear: 0.008, pace: 0.25 };
const smooth01 = (x) => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };
const lR = new THREE.Quaternion(), lS = new THREE.Vector3(), lH = new THREE.Vector3(), lP = new THREE.Vector3(), lQ = new THREE.Quaternion(), lW = new THREE.Quaternion(), lv = new THREE.Vector3();
/** The palm's side in the hand bone's frame: the curled fist off the hand's line (hand -> middle knuckle). */
function palmLocal(ch, side, rig) {
  const m = ch.bones[`middle_01_${side}`]; if (!m || !rig.fist) return null;
  const F = m.position.clone().normalize(), N = rig.fist.clone(); N.addScaledVector(F, -N.dot(F));
  return N.lengthSq() > 1e-8 ? N.normalize() : null;
}
/** The wrist now, from the bones: bend (radians off the forearm's line), split by its direction into flex (toward the
 *  palm +, back -) and dev (to the side); A, F, N, S: forearm, hand, palm and side directions in the world. */
export function wristBend(ch, side, palm, out = {}) {
  const B = ch.bones, lo = B[`lowerarm_${side}`], hd = B[`hand_${side}`], md = B[`middle_01_${side}`];
  const A = out.A || (out.A = new THREE.Vector3()), F = out.F || (out.F = new THREE.Vector3()), N = out.N || (out.N = new THREE.Vector3()), S = out.S || (out.S = new THREE.Vector3());
  hd.getWorldPosition(lv); A.copy(lv).sub(lo.getWorldPosition(lP)).normalize();
  F.copy(md.getWorldPosition(lP)).sub(lv).normalize();
  N.copy(palm).applyQuaternion(hd.getWorldQuaternion(lW)); N.addScaledVector(F, -N.dot(F)).normalize();
  S.crossVectors(F, N);
  const bend = Math.acos(Math.max(-1, Math.min(1, A.dot(F)))), an = -A.dot(N), as = -A.dot(S), sn = Math.hypot(an, as) || 1;
  out.bend = bend; out.flex = bend * an / sn; out.dev = bend * as / sn;
  return out;
}
/** Keep each holding hand's wrist in its range (above). Call once in dress(), before guardProps. -> the hands, or null */
export function wristLimit(ch) {
  if (!ch || !ch.post || !ch.bones) return null;
  const hands = [];
  for (const side of ['r', 'l']) {
    const rig = ch[`grip_${side}`], hand = ch.bones[`hand_${side}`];
    if (!rig || !rig.frame || !hand || !ch.bones[`lowerarm_${side}`]) continue;
    const palm = palmLocal(ch, side, rig); if (!palm) continue;
    hands.push({ side, rig, hand, palm, w: {}, last: null });
  }
  if (!hands.length) return null;
  const limit = (h) => {
    const sock = h.rig.holders.find((k) => k.visible && k.children.some((c) => c.visible));
    h.last = null;
    if (!sock || sock.userData.twoHand) { h.t = 0; return; }
    const g = sock.userData.grip || {};
    if (g.aim && (ch.aimW || 0) > 0.01) { h.t = 0; return; }
    if (act >= 0.999) return;   // (4, below: a blow or a cast is the clip's own)
    const w = wristBend(ch, h.side, h.palm, h.w), rec = { before: w.bend, roll: 0, back: 0, t: 0 };
    lR.identity();
    // 1. round the handle, toward the forearm's line
    if (w.bend > WRIST.roll && g.axis && !g.aim && !g.book) {
      sock.getWorldQuaternion(lW); lH.copy(g.axis).applyQuaternion(lW).normalize();
      const fh = w.F.dot(lH), ah = w.A.dot(lH);
      lP.copy(w.F).addScaledVector(lH, -fh); lv.copy(w.A).addScaledVector(lH, -ah);
      const fp = lP.length(), ap = lv.length();
      // (a forearm or hand nearly along the held thing gives the roll no hold: it fades out there, so it never jumps)
      const k = smooth01((Math.min(fp, ap) - 0.1) / 0.2);
      if (k > 0) {
        const phi0 = Math.atan2(lH.dot(lS.crossVectors(lP, lv)), lP.dot(lv));
        const c = (Math.cos(WRIST.roll) - fh * ah) / (fp * ap);
        const room = c >= 1 ? 0 : Math.acos(Math.max(-1, c));
        const phi = (Math.abs(phi0) > room ? phi0 - Math.sign(phi0) * room : 0) * k;
        if (Math.abs(phi) > 1e-4) {
          lQ.setFromAxisAngle(lH, phi); lR.premultiply(lQ); rec.roll = phi;
          w.F.applyQuaternion(lQ); w.N.applyQuaternion(lQ); w.S.applyQuaternion(lQ);   // the hand as it will be
          w.bend = Math.acos(Math.max(-1, Math.min(1, w.A.dot(w.F))));
          const an = -w.A.dot(w.N), as = -w.A.dot(w.S), sn = Math.hypot(an, as) || 1;
          w.flex = w.bend * an / sn; w.dev = w.bend * as / sn;
        }
      }
    }
    // 2. past the wrist's range: back toward the forearm, the bend's direction kept
    if (!sock.userData.upright && !g.book && w.bend > 1e-3) {
      const r = Math.hypot(w.flex / (w.flex > 0 ? WRIST.flex : WRIST.ext), w.dev / WRIST.dev);
      if (r > 1) {
        lS.crossVectors(w.F, w.A); const sl = lS.length();
        const back = w.bend - w.bend / r;
        if (sl > 1e-6) { lR.premultiply(lQ.setFromAxisAngle(lS.multiplyScalar(1 / sl), back)); rec.back = back; }
      }
    }
    // 3. never into the body: whole, half or none of the turn, the first that leaves the held thing no deeper than the
    //    clip has it; the hand eases there at WRIST.pace a frame. The guard after this still has the final say.
    let want = Math.abs(lR.w) > 0.99999 ? 0 : 1;
    const guard = ch.guard, q0 = lW.copy(h.hand.quaternion);
    if (want && guard && guard.depth) {
      const d0 = guard.depth(sock);
      if (d0 >= 0) {
        want = 0;
        for (const t of [1, 0.5]) {
          turnWrist(h.rig, h.hand, lQ.identity().slerp(lR, t));
          const d = guard.depth(sock);
          h.hand.quaternion.copy(q0); if (h.rig.keep) h.rig.keep.end(); h.hand.updateMatrixWorld(true);
          if (d <= Math.max(d0, 0) + WRIST.clear) { want = t; break; }
        }
      }
    }
    const t0 = h.t || 0;
    h.t = want > t0 ? Math.min(want, t0 + WRIST.pace) : Math.max(want, t0 - WRIST.pace);
    const take = h.t * (1 - act);
    if (take > 1e-3) turnWrist(h.rig, h.hand, lQ.identity().slerp(lR, take));
    rec.t = take;
    h.last = rec;
  };
  let act = 0;
  const hook = () => {
    // 4. not in a blow, a cast, a loose or a block: those arcs are authored (verify_ccphone, 12/25: the limit turned the
    //    whole hand in LR_Sword_Slash and the blade hung point down by the body where it should lie forward across it).
    //    The layer's one-shots (anim_clips.js ch.lrAct), the anim kit's combat moments (ch.anim.weight), or a driver's
    //    or the range's ch.armBusy; the limit fades out as they fade in, and back
    act = Math.min(1, Math.max(0, ch.armBusy != null ? ch.armBusy : Math.max(ch.lrAct || 0, ch.anim ? ch.anim.weight : 0)));
    for (const h of hands) limit(h);
  };
  ch.post.push(hook);
  hands.hook = hook;   // (tests: the same pose without it, to compare)
  ch.wristLimit = hands;   // drivers and tests: each hand's last { before, roll, back } (radians) and t (how much was taken)
  return hands;
}

/** The held thing's longest side and its triangles, in the socket's frame. */
function propFrame(sock, obj) {
  obj.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(sock.matrixWorld).invert(), M = new THREE.Matrix4(), t = new THREE.Vector3();
  const tris = [], bb = new THREE.Box3();
  obj.traverse((m) => {
    if (!m.isMesh || !m.geometry || !m.geometry.attributes.position) return;
    M.multiplyMatrices(inv, m.matrixWorld);
    const P = m.geometry.attributes.position, I = m.geometry.index, n = I ? I.count : P.count;
    const pts = [];
    for (let i = 0; i < P.count; i++) { const p = t.fromBufferAttribute(P, i).applyMatrix4(M).clone(); pts.push(p); bb.expandByPoint(p); }
    for (let i = 0; i + 2 < n; i += 3) tris.push([pts[I ? I.getX(i) : i], pts[I ? I.getX(i + 1) : i + 1], pts[I ? I.getX(i + 2) : i + 2]]);
  });
  const s = bb.getSize(new THREE.Vector3());
  const axis = s.x >= s.y && s.x >= s.z ? new THREE.Vector3(1, 0, 0) : s.y >= s.z ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  return { tris, axis };
}

/** Cut the triangles by the plane (point p, normal a); the outline nearest p: its centre and width, or null. */
export function handleAt(tris, p, a) {
  // each triangle the plane crosses gives one segment of the outline; segments that share an end are one outline
  const seg = [], e = new THREE.Vector3();
  for (const T of tris) {
    const d = T.map((v) => e.subVectors(v, p).dot(a)), pts = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      if ((d[i] < 0) !== (d[j] < 0)) pts.push(new THREE.Vector3().lerpVectors(T[i], T[j], d[i] / (d[i] - d[j])));
    }
    if (pts.length === 2) seg.push(pts);
  }
  if (!seg.length) return null;
  const par = seg.map((_, i) => i), find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
  const key = (v) => `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`, at = new Map();
  seg.forEach((sg, i) => { for (const v of sg) { const k = key(v); if (at.has(k)) par[find(i)] = find(at.get(k)); else at.set(k, i); } });
  // the outline nearest p (the handle, not the string or the far limb of a bow)
  let best = 0, bd = Infinity;
  seg.forEach((sg, i) => { for (const v of sg) { const dd = v.distanceToSquared(p); if (dd < bd) { bd = dd; best = i; } } });
  const root = find(best), ring = [];
  seg.forEach((sg, i) => { if (find(i) === root) ring.push(...sg); });
  const c = new THREE.Vector3(); for (const q of ring) c.add(q); c.multiplyScalar(1 / ring.length);
  let w = 0; for (const q of ring) w = Math.max(w, q.distanceTo(c) * 2);
  return { c, w };
}

/** bodyfit: a closed book is pinched by its spine: the fingers flat along one cover, the thumb on the other, the pages
 *  running on past the fingertips (it used to float beside the wrist, the empty hand inside it). `obj`: gear.js bookInHand. */
export const BOOK = { curl: 0.2, in: 0.02 };
function seatBook(ch, sock, obj, rig, rec) {
  const hand = rec.hand, n = `_${rig.side}`, P = (b) => ch.bones[b + n].getWorldPosition(new THREE.Vector3());
  hand.updateMatrixWorld(true);
  sock.quaternion.copy(rig.frame);
  const T = (obj.userData.thick || 0.05) / 2, k = P('middle_01'), x = new THREE.Vector3(1, 0, 0).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).multiply(rig.frame)), z = new THREE.Vector3(0, 0, 1).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).multiply(rig.frame));
  // the palm's side: down in the bind pose (both arms out, palms to the floor)
  const palm = x.y > 0 ? x.clone().negate() : x.clone();
  k.addScaledVector(palm, T + 0.016).addScaledVector(z, -BOOK.in);
  sock.position.copy(hand.worldToLocal(k)); sock.updateMatrixWorld(true);
  rec.seated = true; rec.width = +(T * 2).toFixed(3); rec.curl = BOOK.curl; rec.book = true;
  return rec;
}

/**
 * Seat what `sock` holds in the closed hand. Call right after the socket is made (dress time, bind pose).
 * opts.curl: close the hand every frame (default on); opts.seat: move the handle onto the fist (default on).
 * Returns the fit record (sock.userData.grip): { handle width, offset applied } or null when not seated.
 */
export function holdInHand(ch, sock, obj, side, { curl = true, seat = true, across = false, aim = false, slide = false, turn = 0, book = false } = {}) {
  if (!ch || !ch.bones || !ch.bones[`hand_${side}`] || !ch.post) return null;
  const rig = handRig(ch, side);
  const hand = ch.bones[`hand_${side}`];
  // the fist, once, with the fingers curled in the bind pose (then back as they were)
  if (!rig.fist) {
    const keep = rig.fingers.map((f) => f.b.quaternion.clone());
    curlHand(rig);
    hand.updateMatrixWorld(true);
    rig.fist = fistCentre(ch, side);
    rig.fingers.forEach((f, i) => f.b.quaternion.copy(keep[i]));
    hand.updateMatrixWorld(true);
  }
  const rec = { side, seated: false, width: null, moved: 0 };
  sock.userData.grip = rec;
  rec.rig = rig; rec.hand = hand;
  if (aim) rec.aim = true;   // ccphone: a bow (its draw is bowWrist's; wristLimit only steadies the carry)
  // bodyfit: held across the palm: the thing's y along the knuckles (little finger to first), its z where the fingers point
  // turn: round the thing's own length (a bow's string swung clear of the forearm)
  if (across && rig.frame) { sock.quaternion.copy(rig.frame); if (turn) sock.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn)); sock.updateMatrixWorld(true); }
  if (aim) ch.post.push(bowWrist(ch, rig, side, turn * 0.7));
  if (curl) {
    rig.holders.push(sock); rec.curl = typeof curl === 'number' ? curl : GRIP.curl;
    if (!rig.hook) {
      // the first holder on this hand adds the curl; it closes the hand while anything it holds is shown
      rig.hook = () => {
        let g = 0;
        for (const s of rig.holders) if (s.visible && s.children.some((c) => c.visible)) { g = s.userData.grip.curl; break; }
        if (g) { curlHand(rig, g); hand.updateMatrixWorld(true); }
      };
      ch.post.push(rig.hook);
    }
  }
  if (book && rig.frame) return seatBook(ch, sock, obj, rig, rec);
  if (!seat) return rec;
  hand.updateMatrixWorld(true);
  const { tris, axis } = propFrame(sock, obj);
  if (!tris.length) return rec;
  rec.axis = axis.clone();   // ccphone: the long axis (socket frame), the line wristLimit rolls the hand about
  // the fist in the socket's frame, and the handle there
  const f = sock.worldToLocal(hand.localToWorld(rig.fist.clone()));
  const h = handleAt(tris, f, axis);
  if (!h || h.w > GRIP.maxHandle) { rec.width = h ? +h.w.toFixed(3) : null; return rec; }
  // handle centre and axis in the socket frame (g, a); in the hand frame they turn with the socket
  const g = h.c.clone(), a = axis.clone(), p0 = sock.position.clone(), F = rig.fist.clone();
  const G = new THREE.Vector3(), A = new THREE.Vector3(), d = new THREE.Vector3();
  const place = () => {
    G.copy(g).multiply(sock.scale).applyQuaternion(sock.quaternion); A.copy(a).applyQuaternion(sock.quaternion).normalize();
    d.copy(F).sub(p0).sub(G);
    if (!slide) d.addScaledVector(A, -d.dot(A));   // across the handle only
    sock.position.copy(p0).add(d);
    return d.length();
  };
  rec.seated = true; rec.width = +h.w.toFixed(3); rec.moved = +place().toFixed(3);
  rec.place = place;   // a socket turned every frame (gear.js upright) calls it again after the turn
  return rec;
}

// ---------- a shield on the forearm (gearfit) ----------
// The shield socket (gear.js, lowerarm_l, authored by eye) put the shield's inner face on the forearm's axis: half the
// arm, and the gauntlet over it, inside the shield, plain to the third-person camera behind the hero (gearfit audit:
// shield face 0.5 mm from the forearm's centre line). Now the forearm is measured: the body's and the clothes' skinned
// vertices that ride the forearm give its radius (in the bind pose, at dress time); the shield's surface over the arm
// gives the room there is; the shield moves out along its own normal (the socket's z, its thin side) until its inner
// face clears the arm by FOREARM.gap. The socket rides the forearm bone, so a build (custom_kit.js applyBuild, after
// dress) scales the arm and the room alike. Only ever moves out.
export const FOREARM = { gap: 0.006 };
const bthick = (b) => { const e = b.matrixWorld.elements; return (Math.hypot(e[0], e[1], e[2]) + Math.hypot(e[8], e[9], e[10])) / 2; };
export function onForearm(ch, sock, obj, side = 'l') {
  const lo = ch.bones[`lowerarm_${side}`], hd = ch.bones[`hand_${side}`];
  if (!lo || !hd || !ch.post) return null;
  ch.o.updateMatrixWorld(true);
  const A = lo.getWorldPosition(new THREE.Vector3()), B = hd.getWorldPosition(new THREE.Vector3()), ab = B.clone().sub(A), L2 = ab.lengthSq();
  // how far the forearm (flesh and whatever is worn on it) stands out toward the shield: the skinned vertices that ride
  // the forearm most, the middle of it (not the elbow or the cuff), their height over the arm's line along the
  // shield's normal (the socket's z), 95th percentile
  sock.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(sock.matrixWorld).invert();
  const a = A.clone().applyMatrix4(inv), b = B.clone().applyMatrix4(inv), d = b.clone().sub(a);
  const zs = [], t = new THREE.Vector3();
  ch.o.traverse((m) => {
    if (!m.isSkinnedMesh || !m.visible || !m.geometry.attributes.skinIndex) return;
    const bi = m.skeleton.bones.indexOf(lo); if (bi < 0) return;
    const P = m.geometry.attributes.position, SI = m.geometry.attributes.skinIndex, SW = m.geometry.attributes.skinWeight;
    for (let i = 0; i < P.count; i++) {
      let w = 0; for (let q = 0; q < 4; q++) if (SI.getComponent(i, q) === bi) w += SW.getComponent(i, q);
      if (w < 0.6) continue;
      m.getVertexPosition(i, t); t.applyMatrix4(m.matrixWorld);
      const h = t.clone().sub(A).dot(ab) / L2; if (h < 0.3 || h > 0.8) continue;
      t.applyMatrix4(inv);
      zs.push(t.z - (a.z + d.z * h));
    }
  });
  if (zs.length < 8) return null;
  zs.sort((x, y) => x - y);
  const r = Math.max(0, zs[Math.floor(zs.length * 0.95)]);
  // the shield's lowest surface (socket z) over the arm's footprint, against the arm's own z there
  let zmin = Infinity;
  obj.updateMatrixWorld(true);
  obj.traverse((m) => {
    if (!m.isMesh) return;
    const M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld), P = m.geometry.attributes.position;
    for (let i = 0; i < P.count; i++) {
      t.fromBufferAttribute(P, i).applyMatrix4(M);
      const h = THREE.MathUtils.clamp(((t.x - a.x) * d.x + (t.y - a.y) * d.y) / (d.x * d.x + d.y * d.y || 1), 0, 1);
      const px = a.x + d.x * h, py = a.y + d.y * h;
      if (Math.hypot(t.x - px, t.y - py) > 0.06) continue;   // over the arm (a forearm is about 10 cm across)
      zmin = Math.min(zmin, t.z - (a.z + d.z * h));
    }
  });
  if (!isFinite(zmin)) return null;
  // the socket is the forearm bone's child, so in its frame the arm's flesh and the shield both scale with a build:
  // the room measured here holds on every build and height, and the move is made once, now
  const out = Math.max(0, r + FOREARM.gap - zmin);
  sock.position.addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(sock.quaternion), out);
  const rec = { r: +r.toFixed(4), room: +zmin.toFixed(4), moved: +out.toFixed(4) };
  sock.userData.forearm = rec;
  return rec;
}

// ---------- the shield arm (bodyfit, 2026-12-21) ----------
// The library's idle, walk and run swing an empty left arm: with a shield strapped to it the elbow went back past the
// ribs and the round of the shield came through the chest, the back and the raised thigh (up to 14 cm,
// tools/gearfit/pen.py), which no turn of the shield alone can clear. A shield is carried: while one is shown, the arm
// takes our own sword-and-shield stance (LR_Sword_Ready's left arm, relative to the chest) over the clip, keeping a
// little of the clip's swing. It steps aside for our own combat clips and the anim kit's moments (they pose the arm).
export const SHIELD_ARM = { keep: 0.12, clip: 'LR_Sword_Ready', bones: ['clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l'] };
export function shieldArm(ch, sock) {
  if (!ch.clip || !ch.bones || !(ch.lib && ch.lib.get && ch.lib.get(SHIELD_ARM.clip))) return null;
  const clip = ch.clip(SHIELD_ARM.clip), parts = [];
  for (const n of SHIELD_ARM.bones) {
    const t = clip.tracks.find((x) => x.name === `${n}.quaternion`), b = ch.bones[n];
    if (t && b) parts.push({ b, q: new THREE.Quaternion(t.values[0], t.values[1], t.values[2], t.values[3]), keep: keepWrist(ch, b) });
  }
  if (!parts.length) return null;
  let round = false;
  ch.post.push(() => {
    // a build thickens the forearm across its length only, and stretched the round of the shield with it: undone once
    if (!round) { round = true; const e = sock.parent.matrixWorld.elements, x = Math.hypot(e[0], e[1], e[2]), y = Math.hypot(e[4], e[5], e[6]), z = Math.hypot(e[8], e[9], e[10]); if (x && z) sock.scale.set(sock.scale.x * y / x, sock.scale.y, sock.scale.z * y / z); }
    if (!sock.visible || !sock.children.some((c) => c.visible)) return;
    const busy = ch.armBusy != null ? ch.armBusy : Math.max(ch.lr ? ch.lr.weight : 0, ch.anim ? ch.anim.weight : 0);
    const w = (1 - SHIELD_ARM.keep) * (1 - Math.min(1, busy)); if (w < 0.01) return;
    for (const p of parts) { p.keep.begin(); p.b.quaternion.slerp(p.q, w); p.keep.end(); }
    parts[0].b.updateMatrixWorld(true);
  });
  return parts;
}
