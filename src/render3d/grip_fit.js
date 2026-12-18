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

export const GRIP = { curl: 0.82, maxHandle: 0.06, thumb: 0.45 };
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const J = { '01': 0.75, '02': 1.05, '03': 0.8 };   // anim_kit.js finger weights per joint

/** The rest data to curl one hand (the body must be in its bind pose: dress() runs before any clip). */
function handRig(ch, side) {
  const key = `grip_${side}`;
  if (ch[key]) return ch[key];
  const oInv = new THREE.Quaternion();
  ch.o.updateMatrixWorld(true);
  ch.o.getWorldQuaternion(oInv); oInv.invert();
  const fingers = [];
  for (const f of [...FINGERS, 'thumb']) for (const j of ['01', '02', '03']) {
    const b = ch.bones[`${f}_${j}_${side}`]; if (!b) continue;
    const pw = new THREE.Quaternion(); b.parent.getWorldQuaternion(pw); pw.premultiply(oInv);
    fingers.push({ b, thumb: f === 'thumb', k: J[j], pw, pwi: pw.clone().invert(), q: b.quaternion.clone() });
  }
  const rig = { side, fingers, holders: [], fist: null, eul: new THREE.Euler(0, 0, 0, 'YXZ'), dq: new THREE.Quaternion(), tq: new THREE.Quaternion() };
  ch[key] = rig;
  return rig;
}

/** Curl one hand's fingers to grip g (0 open, 1 fist), as the anim kit writes it. */
export function curlHand(rig, g = GRIP.curl) {
  const { eul, dq, tq } = rig;
  for (const f of rig.fingers) {
    const a = g * f.k * (f.thumb ? GRIP.thumb : 1.25);
    if (f.thumb) eul.set(-a, 0, 0, 'YXZ'); else eul.set(0, 0, rig.side === 'l' ? -a : a, 'YXZ');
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

/**
 * Seat what `sock` holds in the closed hand. Call right after the socket is made (dress time, bind pose).
 * opts.curl: close the hand every frame (default on); opts.seat: move the handle onto the fist (default on).
 * Returns the fit record (sock.userData.grip): { handle width, offset applied } or null when not seated.
 */
export function holdInHand(ch, sock, obj, side, { curl = true, seat = true } = {}) {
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
  if (curl) {
    rig.holders.push(sock);
    if (!rig.hook) {
      // the first holder on this hand adds the curl; it closes the hand while anything it holds is shown
      rig.hook = () => {
        let shown = false;
        for (const s of rig.holders) if (s.visible && s.children.some((c) => c.visible)) { shown = true; break; }
        if (shown) { curlHand(rig); hand.updateMatrixWorld(true); }
      };
      ch.post.push(rig.hook);
    }
  }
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
    d.addScaledVector(A, -d.dot(A));   // across the handle only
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
