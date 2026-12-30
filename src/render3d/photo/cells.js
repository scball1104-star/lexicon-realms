// Instances split into square cells (lane photoreal, 2026-12-30): one InstancedMesh per CELL m square of the ground, so
// three's frustum culling (the view and each shadow cascade) drops the cells out of sight instead of drawing a whole
// slice's worth of plants for every pass. Render only.
//
//   cellInstances(THREE, geometry, material, matrices, { cell, name, cast, receive }) -> [InstancedMesh]
//       matrices: world Matrix4s (an instance's cell is its translation's)
export function cellInstances(THREE, geometry, material, matrices, { cell = 8, name = '', cast = false, receive = true } = {}) {
  const by = new Map();
  for (const m of matrices) {
    const k = `${Math.floor(m.elements[12] / cell)},${Math.floor(m.elements[14] / cell)}`;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(m);
  }
  const out = [];
  for (const [k, list] of by) {
    const im = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    im.computeBoundingSphere();
    im.castShadow = cast; im.receiveShadow = receive; im.name = name;
    const [i, j] = k.split(',').map(Number);
    im.userData.cell = { x: (i + 0.5) * cell, z: (j + 0.5) * cell };
    out.push(im);
  }
  return out;
}
