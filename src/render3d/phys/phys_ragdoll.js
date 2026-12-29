// A ragdoll for the rigged human foes (phys lane, 2026-12-26; foe_human.js: the heroes' Universal Base rig). Eleven
// capsules on the rig's bones, joined at the hips, knees, shoulders, elbows, waist and neck, start from the pose the foe
// had alive and fall with the blow that killed it. Render only (?phys=1): the bones are posed from the bodies after the
// clip player has run, so the snapshot and the sim never see it.
//
//   const rd = makeRagdoll(RAP, THREE, world, o, root, { v, w, groups })   null if the rig is not the expected one
//   rd.pose()       bones from the bodies (every frame after the physics step)
//   rd.bodies       [RigidBody] (rd.bodies[0] is the pelvis)
//   rd.free()       remove the bodies (and their joints)
//   rd.bake()       the pose now, kept: returns hold() to put the bones back in it every frame (past the corpse cap)
//   rd.shift(dx, dz) every body moved (out of a wall)

// [name, from bone, to bone (or '+' an extension), radius m, parent segment, joint]
const SEGS = [
  ['pelvis', 'pelvis', 'spine_02', 0.12, null, null],
  ['chest', 'spine_02', 'neck_01', 0.14, 'pelvis', 'ball'],
  ['head', 'neck_01', 'Head+', 0.1, 'chest', 'ball'],
  ['upperarm_l', 'upperarm_l', 'lowerarm_l', 0.05, 'chest', 'ball'],
  ['lowerarm_l', 'lowerarm_l', 'hand_l', 0.045, 'upperarm_l', 'elbow'],
  ['upperarm_r', 'upperarm_r', 'lowerarm_r', 0.05, 'chest', 'ball'],
  ['lowerarm_r', 'lowerarm_r', 'hand_r', 0.045, 'upperarm_r', 'elbow'],
  ['thigh_l', 'thigh_l', 'calf_l', 0.075, 'pelvis', 'ball'],
  ['calf_l', 'calf_l', 'foot_l', 0.06, 'thigh_l', 'knee'],
  ['thigh_r', 'thigh_r', 'calf_r', 0.075, 'pelvis', 'ball'],
  ['calf_r', 'calf_r', 'foot_r', 0.06, 'thigh_r', 'knee'],
];
export const RAGDOLL_BONES = [...new Set(SEGS.flatMap((s) => [s[1], s[2].replace('+', '')]))];
// joint limits about the body's own side axis (x: the foe faces +z). A knee folds the shin back, an elbow the forearm
// forward; a little the other way so a straight limb is not held against the stop.
const LIMIT = { knee: [-0.05, 2.3], elbow: [-2.3, 0.05] };

export function makeRagdoll(RAP, THREE, world, o, root, { v = [0, 0, 0], w = [0, 0, 0], groups = 0xffffffff, damping = 0.5 } = {}) {
  const bones = {};
  o.traverse((b) => { if (b.isBone && !bones[b.name]) bones[b.name] = b; });
  for (const n of RAGDOLL_BONES) if (!bones[n]) return null;
  o.updateMatrixWorld(true);
  // every bone's pose alive, put back each frame before the driven ones are set (the clip player keeps running)
  const all = []; o.traverse((b) => { if (b.isBone) all.push({ b, p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() }); });
  const P = (n) => new THREE.Vector3().setFromMatrixPosition(bones[n].matrixWorld);
  const rq = root.getWorldQuaternion(new THREE.Quaternion()), rqi = rq.clone().invert();
  const com = P('pelvis'), up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), mid = new THREE.Vector3();
  const segs = new Map(), bodies = [];
  const tmpQ = new THREE.Quaternion(), m4 = new THREE.Matrix4(), B0 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  for (const [name, fromN, toN, r0, parent, joint] of SEGS) {
    const a = P(fromN);
    let b;
    if (toN.endsWith('+')) { const h = P(toN.slice(0, -1)); b = h.clone().add(h.clone().sub(a).multiplyScalar(0.9)); } else b = P(toN);
    dir.subVectors(b, a); const len = Math.max(0.04, dir.length()); dir.normalize();
    const scale = new THREE.Vector3().setFromMatrixScale(bones[fromN].matrixWorld).y || 1;
    const r = Math.max(0.025, Math.min(r0 * Math.min(1.4, Math.max(0.6, scale)), len * 0.45));
    mid.addVectors(a, b).multiplyScalar(0.5);
    // every body starts in the root's frame (so a hinge's side axis is the same x in both), its capsule turned along the bone
    const vel = new THREE.Vector3(w[0], w[1], w[2]).cross(mid.clone().sub(com)).add(new THREE.Vector3(v[0], v[1], v[2]));
    const rb = world.createRigidBody(RAP.RigidBodyDesc.dynamic().setTranslation(mid.x, mid.y, mid.z).setRotation({ x: rq.x, y: rq.y, z: rq.z, w: rq.w })
      .setLinearDamping(0.2).setAngularDamping(name === 'head' ? damping * 3 : damping).setCanSleep(true).setLinvel(vel.x, vel.y, vel.z).setAngvel({ x: w[0], y: w[1], z: w[2] }));
    const local = dir.clone().applyQuaternion(rqi);
    tmpQ.setFromUnitVectors(up, local);
    world.createCollider(RAP.ColliderDesc.capsule(Math.max(0.005, len / 2 - r), r).setRotation({ x: tmpQ.x, y: tmpQ.y, z: tmpQ.z, w: tmpQ.w })
      .setFriction(0.9).setRestitution(0.05).setDensity(name === 'pelvis' || name === 'chest' ? 1.2 : 1).setCollisionGroups(groups), rb);
    B0.compose(mid, rq, one);
    const off = new THREE.Matrix4().copy(B0).invert().multiply(bones[fromN].matrixWorld);   // bone = body * off
    const seg = { name, rb, bone: bones[fromN], off, start: a.clone() };
    if (parent) {
      const pa = segs.get(parent), A1 = toLocal(pa.rb, a), A2 = toLocal(rb, a);
      const data = joint === 'ball' ? RAP.JointData.spherical(A1, A2) : RAP.JointData.revolute(A1, A2, { x: 1, y: 0, z: 0 });
      const j = world.createImpulseJoint(data, pa.rb, rb, true);
      if (joint !== 'ball' && j.setLimits) j.setLimits(LIMIT[joint][0], LIMIT[joint][1]);
      if (j.setContactsEnabled) j.setContactsEnabled(false);
    }
    segs.set(name, seg); bodies.push(rb);
  }
  function toLocal(rb, p) {
    const t = rb.translation(), q = rb.rotation();
    const v3 = new THREE.Vector3(p.x - t.x, p.y - t.y, p.z - t.z).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w).invert());
    return { x: v3.x, y: v3.y, z: v3.z };
  }
  const order = SEGS.map((s) => segs.get(s[0]));
  const W = new THREE.Matrix4(), Bm = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  function pose() {
    for (const x of all) { x.b.position.copy(x.p); x.b.quaternion.copy(x.q); x.b.scale.copy(x.s); }
    o.updateMatrixWorld(true);
    for (const s of order) {
      const t = s.rb.translation(), r = s.rb.rotation();
      Bm.compose(pos.set(t.x, t.y, t.z), q.set(r.x, r.y, r.z, r.w), one);
      W.multiplyMatrices(Bm, s.off);
      m4.copy(s.bone.parent.matrixWorld).invert().multiply(W);
      m4.decompose(s.bone.position, s.bone.quaternion, sc);
      s.bone.updateMatrixWorld(true);
    }
  }
  return {
    bodies,
    pose,
    /** The pelvis' world position (for the ground patches and the fade). */
    at: () => bodies[0].translation(),
    asleep: () => bodies.every((b) => b.isSleeping()),
    free() { for (const b of bodies) world.removeRigidBody(b); bodies.length = 0; },
    restore() { for (const x of all) { x.b.position.copy(x.p); x.b.quaternion.copy(x.q); x.b.scale.copy(x.s); } },
    /** The pose the bodies hold now, kept: returns hold(), which puts every bone back in it (a ragdoll retired past the
     *  cap is held there after the clip player each frame, so it stays where it lies until the fade; verify 12/27). */
    bake() {
      if (bodies.length) pose();   // from the bodies, not the bones (the clip player may have run on them this frame)
      const held = []; o.traverse((b) => { if (b.isBone) held.push({ b, p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() }); });
      return () => { for (const x of held) { x.b.position.copy(x.p); x.b.quaternion.copy(x.q); x.b.scale.copy(x.s); } };
    },
    /** Move every body by dx, dz (out of a wall it starts in). */
    shift(dx, dz) { for (const b of bodies) { const t = b.translation(); b.setTranslation({ x: t.x + dx, y: t.y, z: t.z + dz }, true); } },
  };
}
