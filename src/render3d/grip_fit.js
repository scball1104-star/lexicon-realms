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
