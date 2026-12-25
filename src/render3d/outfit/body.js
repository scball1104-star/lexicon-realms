// Outfit body analysis: what the garment builder needs to know about one base body (Quaternius Universal Base,
// T-pose bind space, mesh space = bind space because the body's bind matrix is identity).
//
//   const A = analyseBody(skinnedMesh, key)   (cached per key: 'male' / 'female')
//   A.pos / A.nrm   Float32Array per body vertex, bind space; normals welded across UV seams (so a shell offset along
//                   them never cracks at a seam)
//   A.j / A.w       skin indices and weights (4 per vertex, as the glTF has them)
//   A.weld          vertex -> welded group id (seam duplicates share one id)
//   A.tris          the body's own index (Uint32Array)
//   A.L             landmarks from the bones' bind positions: pelvis, waist, chest, neck, head, shoulderX, elbowX,
//                   wristX, armY, knee, ankle, crotch, top, frontZ(y) ...
//   A.bone(name)    a bone's skin index
//   A.section(y, band) -> { r: Float32Array(SECT), cz }  the body's outline at height y (radius per angle round the
//                   trunk axis, arms left out): the generated pieces (skirts, belts, collars) are fitted to it
import * as THREE from '../../vendor/three/three.module.min.js';

export const SECT = 32;   // angles in a cross-section (0 = front, +z; increasing towards +x)
const cache = new Map();

export function analyseBody(sm, key) {
  if (key && cache.has(key)) return cache.get(key);
  const g = sm.geometry;
  const P = g.attributes.position, N = g.attributes.normal, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
  const n = P.count;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), j = new Uint16Array(n * 4), w = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = P.getX(i); pos[i * 3 + 1] = P.getY(i); pos[i * 3 + 2] = P.getZ(i);
    for (let k = 0; k < 4; k++) { j[i * 4 + k] = SI.getComponent(i, k); w[i * 4 + k] = SW.getComponent(i, k); }
  }
  // weld: seam duplicates (same position) share one averaged normal
  const weld = new Int32Array(n), groups = new Map();
  let gid = 0;
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos[i * 3] * 1e4)},${Math.round(pos[i * 3 + 1] * 1e4)},${Math.round(pos[i * 3 + 2] * 1e4)}`;
    let id = groups.get(k);
    if (id === undefined) { id = gid++; groups.set(k, id); }
    weld[i] = id;
  }
  const acc = new Float32Array(gid * 3);
  for (let i = 0; i < n; i++) { acc[weld[i] * 3] += N.getX(i); acc[weld[i] * 3 + 1] += N.getY(i); acc[weld[i] * 3 + 2] += N.getZ(i); }
  for (let i = 0; i < n; i++) {
    const a = weld[i] * 3, l = Math.hypot(acc[a], acc[a + 1], acc[a + 2]) || 1;
    nrm[i * 3] = acc[a] / l; nrm[i * 3 + 1] = acc[a + 1] / l; nrm[i * 3 + 2] = acc[a + 2] / l;
  }
  // seam duplicates: one skin per welded group too (the first one's), so a shell never tears at a seam
  const firstOf = new Int32Array(gid).fill(-1);
  for (let i = 0; i < n; i++) {
    const f = firstOf[weld[i]];
    if (f < 0) firstOf[weld[i]] = i;
    else for (let k = 0; k < 4; k++) { j[i * 4 + k] = j[f * 4 + k]; w[i * 4 + k] = w[f * 4 + k]; }
  }
  const tris = new Uint32Array(g.index.array);
  const names = sm.skeleton.bones.map((b) => b.name);
  const bind = {};
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  sm.skeleton.bones.forEach((b, i) => { m.copy(sm.skeleton.boneInverses[i]).invert(); v.setFromMatrixPosition(m); bind[b.name] = v.toArray(); });
  const by = (nm) => bind[nm][1];
  let top = -1, minY = 9;
  for (let i = 0; i < n; i++) { top = Math.max(top, pos[i * 3 + 1]); minY = Math.min(minY, pos[i * 3 + 1]); }
  // the crotch: the highest height under the pelvis where nothing crosses the middle line
  // (outfit3: the triangles that cross the middle line are found once, with their height span; this search used to
  // walk every triangle at every 5 mm step, most of analyseBody's 20 to 30 ms first-build block. Same answer.)
  const midLo = [], midHi = [];
  {
    const ix = g.index.array;
    for (let t = 0; t < g.index.count; t += 3) {
      const a = ix[t], b = ix[t + 1], c = ix[t + 2];
      const x0 = pos[a * 3], x1 = pos[b * 3], x2 = pos[c * 3];
      if (Math.min(x0, x1, x2) > 0 || Math.max(x0, x1, x2) < 0) continue;
      const y0 = pos[a * 3 + 1], y1 = pos[b * 3 + 1], y2 = pos[c * 3 + 1];
      midLo.push(Math.min(y0, y1, y2)); midHi.push(Math.max(y0, y1, y2));
    }
  }
  let crotch = by('pelvis') - 0.05;
  for (let y = by('pelvis'); y > by('calf_l'); y -= 0.005) {
    // does any triangle at this height cross the middle line (x = 0)?
    let mid = false;
    for (let t = 0; t < midLo.length && !mid; t++) if (midLo[t] <= y && midHi[t] >= y) mid = true;
    if (!mid) { crotch = y + 0.005; break; }
  }
  const L = {
    pelvis: by('pelvis'), waist: by('spine_01'), belly: by('spine_02'), chest: by('spine_03'), neck: by('neck_01'), head: by('Head'),
    shoulderX: bind.upperarm_l[0], elbowX: bind.lowerarm_l[0], wristX: bind.hand_l[0], armY: by('upperarm_l'), armZ: bind.upperarm_l[2],
    clavX: bind.clavicle_l[0], knee: by('calf_l'), ankle: by('foot_l'), legX: bind.thigh_l[0], calfZ: bind.calf_l[2],
    crotch, top, floor: minY,
  };
  L.fingerX = L.wristX + 0.2;
  const A = { pos, nrm, j, w, weld, tris, L, names, bind, count: n, key: key || null };   // visuals4: key 'male' / 'female' (shapes.js CHEST)
  A.bone = (nm) => { const i = names.indexOf(nm); if (i < 0) throw new Error(`outfit: no bone ${nm}`); return i; };
  // trunk outline at a height: arms (|x| past the shoulder joint) left out
  const sectCache = new Map();
  A.section = (y, band = 0.02, xMax = L.shoulderX * 0.95) => {
    const ck = `${y.toFixed(3)}|${band}|${xMax.toFixed(3)}`;
    if (sectCache.has(ck)) return sectCache.get(ck);
    let zs = 0, zn = 0;
    for (let i = 0; i < n; i++) if (Math.abs(pos[i * 3 + 1] - y) < band && Math.abs(pos[i * 3]) < xMax) { zs += pos[i * 3 + 2]; zn++; }
    const cz = zn ? zs / zn : 0;
    const r = new Float32Array(SECT);
    for (let i = 0; i < n; i++) {
      const y0 = pos[i * 3 + 1];
      if (Math.abs(y0 - y) >= band || Math.abs(pos[i * 3]) >= xMax) continue;
      const x = pos[i * 3], z = pos[i * 3 + 2] - cz;
      const rr = Math.hypot(x, z);
      const a = Math.atan2(x, z);   // 0 = front
      // spread each point over the neighbouring angles it covers (a cosine falloff), so a sparse ring is still closed
      for (let k = 0; k < SECT; k++) {
        const ak = (k / SECT) * Math.PI * 2;
        let d = Math.abs(((a - ak + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        if (d > 0.6) continue;
        const proj = rr * Math.cos(d);
        if (proj > r[k]) r[k] = proj;
      }
    }
    // fill gaps with the neighbours' mean and smooth once
    for (let k = 0; k < SECT; k++) if (!r[k]) r[k] = (r[(k + 1) % SECT] + r[(k + SECT - 1) % SECT]) / 2 || 0.1;
    const s = new Float32Array(SECT);
    for (let k = 0; k < SECT; k++) s[k] = Math.max(r[k], (r[(k + 1) % SECT] + r[k] * 2 + r[(k + SECT - 1) % SECT]) / 4);
    const out = { r: s, cz };
    sectCache.set(ck, out);
    return out;
  };
  if (key) cache.set(key, A);
  return A;
}

/** Find the base body mesh of an assembled hero (hero.js BASES[...].body). */
export function bodyMeshOf(o, name) {
  let out = null;
  o.traverse((m) => { if (!out && m.isSkinnedMesh && (m.name === name || (m.parent && m.parent.name === name))) out = m; });
  return out;
}
