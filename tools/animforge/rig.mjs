// AnimForge rig: the game's own skeleton (Quaternius Universal Base Characters, CC0, 65 joints, rest pose a T-pose,
// facing +z, x = the hero's left) built as plain three.js bones from the glTF's node list. No loader, no DOM, so the
// same code runs in Node (tools/animforge/build.mjs) and in the browser (tools/animforge/preview.html).
//
//   const R = buildRig(THREE, gltfJson)      gltfJson: the parsed assets3d/ubc/Superhero_Male_FullBody.gltf
//   R.o (the body root, identity: body space = world space), R.bones { name: THREE.Bone }, R.names (skin joint order)
//   R.reset()                                every bone back to its rest transform
//   R.world(name, out) / R.worldQ(name, out) world position / rotation of a bone (call R.update() first)
//   R.pelvisLen                              length of the pelvis rest offset (the clip library's scale reference)

export function buildRig(THREE, g) {
  const nodes = g.nodes;
  const objs = nodes.map((n) => {
    const b = new THREE.Bone();
    b.name = n.name || '';
    if (n.translation) b.position.fromArray(n.translation);
    if (n.rotation) b.quaternion.fromArray(n.rotation);
    if (n.scale) b.scale.fromArray(n.scale);
    return b;
  });
  nodes.forEach((n, i) => { for (const c of n.children || []) objs[i].add(objs[c]); });
  const o = new THREE.Group();
  const joints = new Set(g.skins[0].joints);
  const rootIdx = g.skins[0].joints.find((j) => !nodes.some((n) => (n.children || []).includes(j) && joints.has(nodes.indexOf(n))));
  // the Armature node (if any) carries no transform in this pack; hang the joint tree straight off the body root
  o.add(objs[rootIdx]);
  const bones = {};
  for (const j of g.skins[0].joints) bones[objs[j].name] = objs[j];
  const names = g.skins[0].joints.map((j) => objs[j].name);
  const rest = Object.fromEntries(names.map((n) => [n, { p: bones[n].position.clone(), q: bones[n].quaternion.clone() }]));
  o.updateMatrixWorld(true);
  const R = {
    o, bones, names,
    pelvisLen: bones.pelvis.position.length(),
    reset() { for (const n of names) { bones[n].position.copy(rest[n].p); bones[n].quaternion.copy(rest[n].q); } o.updateMatrixWorld(true); },
    update() { o.updateMatrixWorld(true); },
    world(n, out = new THREE.Vector3()) { return bones[n].getWorldPosition(out); },
    worldQ(n, out = new THREE.Quaternion()) { return bones[n].getWorldQuaternion(out); },
    rest,
  };
  return R;
}
