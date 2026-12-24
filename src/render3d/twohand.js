// A sword held in both hands (greatbag, playtest 12/22): the Warden's Greatblade (src/sim/hands.js marks the main weapon
// `twoHand` in every snapshot, so friends' views and the turntable draw it too).
//
//   greatsword(mesh)            the same sword made long: a longer grip for two fists, a longer and broader blade
//   const H = twoHandGrip(ch, sock)   dress(): the stance (right arm) goes in now, H.left() after the body guard, so the
//                                     left hand closes on the grip where the blade ended up
//
// The clip library has no two-hand idle, walk or run, and our own cuts (LR_TwoHand_*) only join the hands mid-swing. So
// the arms are posed here, after the clips: the right hand carries the hilt before the belt, blade up and forward, riding
// with the chest; while one of our cuts plays it leads and the stance steps aside. The left hand is on the grip through
// all of it (two-bone IK). ch.oneHand (actors.js) lets go: riding, sitting, flying, at work, fallen. On the turntable
// (ch.bladeOut) the blade leans the other way, clear of the face.
import * as THREE from '../vendor/three/three.module.min.js';
import { handRig, keepWrist, curlHand, fistCentre } from './grip_fit.js';

export const TWO = { grip: 1.7, blade: 1.24, width: 1.3, left: -0.135, hand: [-0.03, 0.99, 0.35], dir: [-0.24, 0.7, 0.67], show: [0.12, 0.8, 0.58], fingers: [1, 0, 0], poleR: [-0.75, 0.8, -0.25], poleL: [0.75, 0.75, -0.1] };
const GUARD_Y = 0.1;             // Sword_Bronze: the crossguard's height over the middle of the grip (m)
const longer = new WeakMap();    // geometry -> its long copy (one per file, shared by every hero who wields it)

export function greatsword(mesh) {
  mesh.traverse((m) => {
    if (!m.isMesh) return;
    let g = longer.get(m.geometry);
    if (!g) {
      g = m.geometry.clone();
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i), up = y > GUARD_Y - 0.03;
        p.setXYZ(i, p.getX(i) * (up ? TWO.width : 1.1), y > GUARD_Y ? GUARD_Y + (y - GUARD_Y) * TWO.blade : y < 0 ? y * TWO.grip : y, p.getZ(i) * (up ? 1.15 : 1.1));
      }
      g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
      g.userData.shared = true;
      longer.set(m.geometry, g);
    }
    m.geometry = g;
  });
  return mesh;
}

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const A = V(), B = V(), C = V(), T = V(), E = V(), D = V(), N = V(), P = V(), S = V(), X = V(), Y = V(), Z = V(), q1 = Q(), q2 = Q(), q3 = Q(), mx = new THREE.Matrix4();
/** the world turn whose y is as near `y` as it can be and whose z is `z` */
function facing(y, z, out) { Z.copy(z).normalize(); Y.copy(y).addScaledVector(Z, -y.dot(Z)).normalize(); X.crossVectors(Y, Z); return out.setFromRotationMatrix(mx.makeBasis(X, Y, Z)); }
/** turn a bone by the world rotation that takes direction a to b */
function swing(bone, a, b) {
  q1.setFromUnitVectors(a.normalize(), b.normalize());
  bone.getWorldQuaternion(q2).premultiply(q1); bone.parent.getWorldQuaternion(q3);
  bone.quaternion.copy(q3.invert().multiply(q2)); bone.updateMatrixWorld(true);
}

/** Two-bone reach: the wrist to `t`, the elbow toward `pole` (world), by weight w. Returns how far short it fell (m). */
function reach(arm, t, pole, w) {
  A.setFromMatrixPosition(arm.up.matrixWorld); B.setFromMatrixPosition(arm.lo.matrixWorld); C.setFromMatrixPosition(arm.hand.matrixWorld);
  T.copy(C).lerp(t, w); P.copy(B).lerp(pole, w);
  const a = A.distanceTo(B), b = B.distanceTo(C), far = A.distanceTo(T), d = Math.max(Math.abs(a - b) + 0.01, Math.min(a + b - 0.004, far));
  D.copy(T).sub(A).normalize();
  N.copy(P).sub(A); N.addScaledVector(D, -N.dot(D));
  if (N.lengthSq() < 1e-8) N.set(0, -1, 0).addScaledVector(D, D.y);
  N.normalize();
  const c = Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d)));
  E.copy(A).addScaledVector(D, a * c).addScaledVector(N, a * Math.sqrt(1 - c * c));
  arm.keepUp.begin(); swing(arm.up, B.sub(A), S.copy(E).sub(A)); arm.keepUp.end();
  B.setFromMatrixPosition(arm.lo.matrixWorld); C.setFromMatrixPosition(arm.hand.matrixWorld);
  T.copy(A).addScaledVector(D, d);
  arm.keepLo.begin(); swing(arm.lo, C.sub(B), S.copy(T).sub(B)); arm.keepLo.end();
  return Math.max(0, far - d);
}
function setHand(arm, q, w) {
  arm.rig.keep.begin();
  arm.hand.getWorldQuaternion(q2).slerp(q, w); arm.hand.parent.getWorldQuaternion(q3);
  arm.hand.quaternion.copy(q3.invert().multiply(q2));
  arm.rig.keep.end();
  arm.hand.updateMatrixWorld(true);
}

export function twoHandGrip(ch, sock) {
  const b = ch.bones || {};
  if (!ch.post || !b.spine_03 || !b.upperarm_l || !b.upperarm_r) return null;
  const arm = (s) => { const rig = handRig(ch, s); return rig.frame && rig.keep ? { rig, up: b[`upperarm_${s}`], lo: b[`lowerarm_${s}`], hand: b[`hand_${s}`], keepUp: keepWrist(ch, b[`upperarm_${s}`]), keepLo: keepWrist(ch, b[`lowerarm_${s}`]) } : null; };
  const R = arm('r'), Lf = arm('l');
  if (!R || !Lf) return null;
  if (!Lf.rig.fist) {            // the left fist's middle, as holdInHand finds it (bind pose, fingers curled, then back)
    const keep = Lf.rig.fingers.map((f) => f.b.quaternion.clone());
    curlHand(Lf.rig); Lf.hand.updateMatrixWorld(true); Lf.rig.fist = fistCentre(ch, 'l');
    Lf.rig.fingers.forEach((f, i) => f.b.quaternion.copy(keep[i])); Lf.hand.updateMatrixWorld(true);
  }
  ch.o.updateMatrixWorld(true);
  const chest0 = ch.o.worldToLocal(b.spine_03.getWorldPosition(V())), at = V(), t = V(), pole = V(), y = V(), z = V(), yaw = Q(), want = Q(), frameInv = Lf.rig.frame.clone().invert(), sc = V();
  const held = () => !ch.oneHand && sock.visible && sock.children.some((c) => c.visible);
  sock.userData.twoHand = true;   // body_guard.js: the left arm is on this grip, not in its way
  ch.post.push(() => {
    if (!held()) return;
    const busy = ch.armBusy != null ? ch.armBusy : Math.max(ch.lr ? ch.lr.weight : 0, ch.anim ? ch.anim.weight : 0), w = 1 - Math.min(1, busy);
    if (w < 0.01) return;
    at.copy(ch.o.worldToLocal(b.spine_03.getWorldPosition(at))).sub(chest0);
    ch.o.getWorldQuaternion(yaw);
    const put = (v, p) => ch.o.localToWorld(v.set(p[0] + at.x, p[1] + at.y, p[2] + at.z));
    reach(R, put(t, TWO.hand), put(pole, TWO.poleR), w);
    setHand(R, facing(y.fromArray(TWO.fingers).applyQuaternion(yaw), z.fromArray(ch.bladeOut ? TWO.show : TWO.dir).applyQuaternion(yaw), want), w);
  });
  const rec = { short: 0 };
  ch.twoHand = rec;
  return { rec, left() {
    ch.post.push(() => {
      if (!held()) return;
      const obj = sock.children[0];
      obj.updateWorldMatrix(true, false);
      ch.o.getWorldQuaternion(yaw);
      // the blade's way is the knuckles' way (little finger to first); the fingers go round the front of the grip
      z.setFromMatrixColumn(obj.matrixWorld, 1).normalize();
      y.set(-1, 0, 0.25).applyQuaternion(yaw); y.addScaledVector(z, -y.dot(z));
      if (y.lengthSq() < 0.05) { y.set(0, 0, 1).applyQuaternion(yaw); y.addScaledVector(z, -y.dot(z)); }
      facing(z, y.normalize(), want).multiply(frameInv);
      t.copy(Lf.rig.fist).multiply(Lf.hand.getWorldScale(sc)).applyQuaternion(want);
      at.set(0, TWO.left, 0); obj.localToWorld(at).sub(t);
      ch.o.localToWorld(pole.fromArray(TWO.poleL));
      rec.short = reach(Lf, at, pole, 1);
      setHand(Lf, want, 1);
      curlHand(Lf.rig); Lf.hand.updateMatrixWorld(true);
    });
  } };
}
