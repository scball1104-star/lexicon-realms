// The Wayfinder's quiver, seated on the back of the body that wears it (propfix, 2026-12-17, backlog 174).
//
// The old mount put one fixed point on the chest bone, and that point was the quiver's BOTTOM, so half a metre of tube
// and arrows stood up from the shoulder blade past the head, a fist's width clear of the back. Here the quiver hangs
// from its mouth, behind the right shoulder (the string hand's side), and everything else is read off the wearer:
//
//   fitQuiver(ch)   -> { pos, quat, strap }   in the chest bone's (spine_03) own space, at rest
//     the drawn surface (body, outfit, and the cape if one is worn) is cut along the quiver's slant; the tube lies on
//     the cut's back, touching it; the strap is the taut line (convex hull) round the same cut, over the right shoulder
//     and under the left arm. Its points take the skin weights of the surface they lie on, so it bends with the body,
//     and a build's bone scales carry quiver and strap out with the chest.
//   wearQuiver(ch, quiver) -> the socket      hangs `quiver` (its origin at the mouth, its tube down -y) and the strap
//
// Costs one draw call for the strap. Fits are cached per body and outfit. Geometry only; no rules.
import * as THREE from '../vendor/three/three.module.min.js';
import { leatherTex } from './textures.js';

export const TUBE = Object.freeze({ len: 0.46, r0: 0.05, r1: 0.064 });   // bottom and mouth radius, metres
const MOUTH = [-0.105, 0.185], FOOT = [0.135, -0.208];                      // the slant, in the chest bone's x (left), y (up)
const FALLBACK_Z = -0.2;                                                  // a body with no mesh to measure (tests, placeholders)
const STRAP_W = 0.042, GAP = 0.009, RING = 44;
const TORSO = /^(spine_0\d|pelvis|clavicle_[lr])$/;
const cache = new Map();

const D = (() => { const x = FOOT[0] - MOUTH[0], y = FOOT[1] - MOUTH[1], l = Math.hypot(x, y); return [x / l, y / l]; })();   // down the slant
const N = [-D[1], D[0]];                                                                                                     // across it
const uOf = (p) => p.x * D[0] + p.y * D[1], nOf = (p) => p.x * N[0] + p.y * N[1];
const N0 = MOUTH[0] * N[0] + MOUTH[1] * N[1], U0 = MOUTH[0] * D[0] + MOUTH[1] * D[1];

/** Where the surface's triangles cross the slant plane moved `off` sideways: [{ u, z, w: [[boneName, weight]...] }] */
function cut(tris, off) {
  const out = [], at = N0 + off;
  for (const t of tris) for (let e = 0; e < 3; e++) {
    const a = t[e], b = t[(e + 1) % 3], da = a.n - at, db = b.n - at;
    if (da * db > 0 || da === db) continue;
    const k = da / (da - db);
    out.push({ u: a.u + (b.u - a.u) * k, z: a.z + (b.z - a.z) * k, w: k < 0.5 ? a.w : b.w, t });
  }
  return out;
}

/** The torso's drawn triangles in the chest bone's rest space. */
function surface(ch) {
  const list = [...((ch.outfit && ch.outfit.meshes) || [])];
  for (const [slot, ms] of Object.entries(ch.meshes || {})) if (slot !== 'hair' && slot !== 'beard') for (const p of ms) p.traverse((m) => { if (m.isSkinnedMesh) list.push(m); });
  const tris = [], v = new THREE.Vector3(), m4 = new THREE.Matrix4();
  for (const m of list) {
    const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, P = g.attributes.position;
    const s3 = m.skeleton.bones.findIndex((b) => b.name === 'spine_03');
    if (s3 < 0 || !si || !P) continue;
    m4.multiplyMatrices(m.skeleton.boneInverses[s3], m.bindMatrix);
    const seen = new Map();
    const vert = (i) => {
      let o = seen.get(i);
      if (o !== undefined) return o;
      let best = 0, name = '', w = [];
      for (let k = 0; k < 4; k++) { const x = sw.getComponent(i, k); if (!(x > 0)) continue; const nm = m.skeleton.bones[si.getComponent(i, k)].name; w.push([nm, x]); if (x > best) { best = x; name = nm; } }
      if (!TORSO.test(name)) o = null;
      else { v.fromBufferAttribute(P, i).applyMatrix4(m4); o = { u: uOf(v), n: nOf(v), z: v.z, w }; }
      seen.set(i, o);
      return o;
    };
    const n = g.index ? g.index.count : P.count;
    for (let i = 0; i + 2 < n; i += 3) {
      const t = [0, 1, 2].map((k) => vert(g.index ? g.index.getX(i + k) : i + k));
      if (t[0] && t[1] && t[2]) tris.push(t);
    }
  }
  return tris;
}

/** The cape's rest shape as loose points, so the quiver hangs outside it. */
function capePoints(ch) {
  if (!ch.cape || !ch.bones.spine_03) return [];
  ch.o.updateMatrixWorld(true); ch.cape.reshape();
  const inv = ch.bones.spine_03.matrixWorld.clone().invert(), P = ch.cape.mesh.geometry.attributes.position, v = new THREE.Vector3(), out = [];
  for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(inv); out.push({ u: uOf(v), n: nOf(v), z: v.z }); }
  return out;
}

/** The tube's axis depth at the mouth and its slope down the slant: as far forward as the surface lets it lie. */
export function restLine(pts) {
  // each surface point holds the tube off: z(t) + reach <= point.z, t from the mouth (0) to the foot (1)
  const hold = [];
  for (const p of pts) {
    const t = (p.u - U0) / TUBE.len, dn = p.n - N0;
    if (t < 0 || t > 1 || p.z > 0) continue;
    const r = TUBE.r1 + (TUBE.r0 - TUBE.r1) * t;
    if (Math.abs(dn) < r) hold.push([t, p.z - Math.sqrt(r * r - dn * dn)]);
  }
  if (hold.length < 6) return null;
  let best = null;
  for (let b = -0.2; b <= 0.2; b += 0.005) {
    let a = Infinity;
    for (const [t, z] of hold) a = Math.min(a, z - b * t);
    if (!best || a + b / 2 > best.a + best.b / 2) best = { a, b };
  }
  return best;
}

function hull(pts) {
  const p = [...pts].sort((a, b) => a.u - b.u || a.z - b.z), half = (src) => {
    const h = [];
    for (const q of src) {
      while (h.length > 1) { const a = h[h.length - 2], b = h[h.length - 1]; if ((b.u - a.u) * (q.z - a.z) - (b.z - a.z) * (q.u - a.u) > 0) break; h.pop(); }
      h.push(q);
    }
    h.pop(); return h;
  };
  return [...half(p), ...half(p.reverse())];
}
/** The hull's edge seen from (cu, cz) in direction (du, dz): the distance out to it. */
function reach(h, cu, cz, du, dz) {
  let best = 0;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length], eu = b.u - a.u, ez = b.z - a.z, den = du * ez - dz * eu;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a.u - cu) * ez - (a.z - cz) * eu) / den, s = ((a.u - cu) * dz - (a.z - cz) * du) / den;
    if (t > best && s >= -1e-6 && s <= 1 + 1e-6) best = t;
  }
  return best;
}

/** A triangle's face normal in (u, n, z), pointing away from (cu, cz). */
function faceNormal([a, b, c], cu, cz) {
  const p = [b.u - a.u, b.n - a.n, b.z - a.z], q = [c.u - a.u, c.n - a.n, c.z - a.z];
  const f = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], l = Math.hypot(...f) || 1;
  const s = f[0] * (a.u - cu) + f[2] * (a.z - cz) < 0 ? -1 / l : 1 / l;
  return f.map((x) => x * s);
}

/** The strap: a band of three rows round the cut. Its middle is the taut line; its width lies flat on the cloth there
 *  (where the side runs almost along the cut, a band of fixed slant would spread to twice its width). */
function strapGeometry(tris, bones) {
  const pts = cut(tris, 0);
  if (pts.length < 12) return null;
  const h = hull(pts), us = h.map((p) => p.u), zs = h.map((p) => p.z);
  const cu = (Math.min(...us) + Math.max(...us)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  for (const p of pts) p.f = faceNormal(p.t, cu, cz);
  const bi = new Map(bones.map((b, i) => [b.name, i]).reverse()), ring = [];
  for (let j = 0; j < RING; j++) {
    const a = (j / RING) * Math.PI * 2, d = reach(h, cu, cz, Math.cos(a), Math.sin(a)), c = new THREE.Vector3(cu + Math.cos(a) * d, N0, cz + Math.sin(a) * d);
    // the cloth it lies on: the six nearest crossings, the nearer the stronger, give the weights and the way out
    const near = pts.map((p) => [(p.u - c.x) ** 2 + (p.z - c.z) ** 2, p]).sort((x, y) => x[0] - y[0]).slice(0, 6), sum = new Map(), out = new THREE.Vector3();
    for (const [d2, p] of near) { const k = 1 / (d2 + 1e-4); for (const [nm, w] of p.w) if (bi.has(nm)) sum.set(nm, (sum.get(nm) || 0) + w * k); out.x += p.f[0] * k; out.y += p.f[1] * k; out.z += p.f[2] * k; }
    const top = [...sum].sort((x, y) => y[1] - x[1]).slice(0, 4), tot = top.reduce((s, [, w]) => s + w, 0) || 1;
    ring.push({ c, out: out.normalize(), top: top.map(([nm, w]) => [bi.get(nm), w / tot]) });
  }
  const at = (j) => ring[(j + RING) % RING], pos = [], uv = [], si = [], sw = [], idx = [];
  const tan = new THREE.Vector3(), o = new THREE.Vector3(), wide = new THREE.Vector3(), p = new THREE.Vector3();
  for (let j = 0; j <= RING; j++) {
    const r = at(j);
    o.set(0, 0, 0); for (let k = -2; k <= 2; k++) o.addScaledVector(at(j + k).out, 3 - Math.abs(k));
    tan.subVectors(at(j + 1).c, at(j - 1).c).normalize(); o.addScaledVector(tan, -o.dot(tan)).normalize(); wide.crossVectors(o, tan);
    for (let k = -1; k <= 1; k++) {
      p.copy(r.c).addScaledVector(wide, k * STRAP_W / 2).addScaledVector(o, k ? GAP * 0.7 : GAP);
      pos.push(D[0] * p.x + N[0] * p.y, D[1] * p.x + N[1] * p.y, p.z);
      uv.push((k + 1) / 2 * 0.25, j / RING * 5);
      for (let q = 0; q < 4; q++) { si.push(r.top[q] ? r.top[q][0] : 0); sw.push(r.top[q] ? r.top[q][1] : 0); }
    }
    if (j < RING) for (let k = 0; k < 2; k++) { const q = j * 3 + k; idx.push(q, q + 3, q + 1, q + 1, q + 3, q + 4); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx); g.computeVertexNormals(); g.userData.shared = true;
  return g;
}

const bodyMesh = (ch) => {
  let m = ch.outfit && ch.outfit.meshes && ch.outfit.meshes[0];
  if (!m) for (const p of (ch.meshes && ch.meshes.base) || []) p.traverse((x) => { if (!m && x.isSkinnedMesh && x.skeleton.bones.some((b) => b.name === 'spine_03')) m = x; });
  return m || null;
};

export function fitQuiver(ch) {
  const s = ch.spec || {}, key = [s.base, s.outfit ? s.outfit.shapeKey : JSON.stringify(s.parts || null), ch.cape ? `${s.cape && s.cape.rank}` : ''].join('|');
  if (cache.has(key)) return cache.get(key);
  const tris = surface(ch), m = bodyMesh(ch);
  const pts = [-0.05, -0.025, 0, 0.025, 0.05].flatMap((o) => cut(tris, o).map((p) => ({ ...p, n: N0 + o })));
  const line = restLine([...pts, ...capePoints(ch)]);
  const a = line ? line.a - 0.004 : FALLBACK_Z, b = line ? line.b : 0;
  // the tube's own up is back up the slant, tilted by the line's slope
  const up = new THREE.Vector3(-D[0], -D[1], -b / TUBE.len).normalize();
  const x = new THREE.Vector3(N[0], N[1], 0), z = new THREE.Vector3().crossVectors(x, up).normalize();
  const fit = { pos: [MOUTH[0], MOUTH[1], a], quat: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x.crossVectors(up, z), up, z)),
    strap: m && tris.length ? strapGeometry(tris, m.skeleton.bones) : null, measured: !!line };
  if (m) cache.set(key, fit);
  return fit;
}

export function wearQuiver(ch, q) {
  const fit = fitQuiver(ch), s = ch.socket('spine_03', { pos: fit.pos });
  s.quaternion.copy(fit.quat); s.name = 'quiver'; s.add(q);
  const m = fit.strap && bodyMesh(ch);
  if (m) {
    const st = new THREE.SkinnedMesh(fit.strap, new THREE.MeshStandardMaterial({ color: '#ffffff', map: leatherTex('#4b3122'), roughness: 0.85, side: THREE.DoubleSide }));
    st.name = 'quiver_strap'; st.castShadow = false; st.receiveShadow = true; st.frustumCulled = false;
    // the strap is written in the chest bone's rest space: its bind matrix takes it to the skeleton's
    const s3 = m.skeleton.bones.findIndex((b) => b.name === 'spine_03');
    st.bind(m.skeleton, m.skeleton.boneInverses[s3].clone().invert());
    m.parent.add(st);
    if (ch.mats) ch.mats.push(st.material);
    s.userData.strap = st;
  }
  return s;
}
