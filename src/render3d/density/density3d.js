// Density, the three.js half (density lane, BACKLOG 247, 2026-12-26). Fetched only with the HD flag on (index.js), and
// every entry returns at once unless densityOn(quality) (plan.js: HD on, desktop, not Low quality, grass and ground on).
// Render only: no colliders, nothing in the sim; the plans are in plan.js (pure, tested in node).
//
//   attachDense(kit, group, o)    ground_kit.js attach: the fill grass (one instanced draw: the HD grass clump and
//                                 shader, shorter, its own reach and fade) and the clutter by biome (six instanced draws:
//                                 flowers, ferns, heather, branches, mossy stones, reeds). Returns { cull(x, z, dens),
//                                 dispose(), stats } or null. Chunks of 16 m round the hero, refilled when the set changes;
//                                 every kind shrinks away toward its reach (LOD by distance), never past CAPS
//   denseZoneProps(o)             zone3d.js buildPart: the scatter's bushes, rocks, fences, ferns, barrels, crates, sacks,
//                                 buckets (kit models through the zone batcher: instanced per chunk, culled by cell)
//                                 and lamp posts (merged, lit at night like the map's own)
//   denseDungeon(o)               zone3d.js buildPart, a dungeon or cave: rubble and bones along the walls (two draws)
import * as THREE from '../../vendor/three/three.module.min.js';
import { mergeGeometries } from '../../vendor/three/addons/utils/BufferGeometryUtils.js';
import { HD } from '../gfx_hd.js';
import { CAPS, CLUTTER_KINDS, CLUTTER_R, DUNGEON_KINDS, denseClutterChunk, denseGrassChunk, denseKeep, denseProps, densityLevel, densityOn, dungeonClutter } from './plan.js';

export const DSTATS = { level: densityLevel(), on: false, grass: 0, clutter: {}, props: 0, propKinds: {}, dungeon: {}, chunks: 0, missing: [], ms: { props: 0, chunks: 0 } };
if (typeof window !== 'undefined') window.__density = DSTATS;

// the wind clock: the HD grass's own (world_hd.js uHdT, picked up when the fill grass compiles); 0 until then
const CLK = { src: null };
const UD = {
  uDnT: { get value() { return CLK.src ? CLK.src.value : 0; }, set value(v) { /* read only */ } },
  uDnC: { value: new THREE.Vector3(0, 0, CLUTTER_R) },      // the clutter's ring: centre x, z and reach
};
const UD_DUN = { uDnT: UD.uDnT, uDnC: { value: new THREE.Vector3(0, 0, 1e6) } };   // dungeons: no fade

// ---------- clutter geometry (code-built, vertex coloured; lrTint: how much the instance colour applies, lrSway: wind) ----------
function attrs(g, col, tint, sway) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const p = g.attributes.position, n = p.count, c = new Float32Array(n * 3), t = new Float32Array(n), s = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const v = typeof col === 'function' ? col(x, y, z) : col;
    c[i * 3] = v[0] ** 2.2; c[i * 3 + 1] = v[1] ** 2.2; c[i * 3 + 2] = v[2] ** 2.2;   // written as sRGB
    t[i] = typeof tint === 'function' ? tint(x, y, z) : tint;
    s[i] = typeof sway === 'function' ? sway(x, y, z) : sway;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('lrTint', new THREE.BufferAttribute(t, 1));
  g.setAttribute('lrSway', new THREE.BufferAttribute(s, 1));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}
function rng(seed) { let s = seed >>> 0; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; return { r, R: (a, b) => a + (b - a) * r() }; }
function jitter(g, k, seed) {
  const p = g.attributes.position, { r } = rng(seed), map = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!map.has(key)) map.set(key, 1 + (r() - 0.5) * k);
    const s = map.get(key); p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
  }
  g.computeVertexNormals();
  return g;
}
const merge = (parts) => { const g = mergeGeometries(parts, false); g.computeBoundingSphere(); return g; };
/** A tapered strip from the base along a curve: n segments, width w0 to w1, bending by lean over its length. */
function strip(len, w0, w1, n, lean, yaw, up = 1, zig = 0) {
  const pos = [], idx = [];
  for (let s = 0; s <= n; s++) {
    const t = s / n, w = (w0 + (w1 - w0) * t) * (zig && s % 2 ? 1 + zig : 1);
    const along = len * t, y = up * len * t - lean * len * t * t, fx = Math.cos(yaw), fz = Math.sin(yaw);
    const cx = fx * along * 0.75, cz = fz * along * 0.75, px = -fz * w, pz = fx * w;
    pos.push(cx - px, Math.max(0.005, y), cz - pz, cx + px, Math.max(0.005, y), cz + pz);
  }
  for (let s = 0; s < n; s++) { const q = s * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const GEO = {
  bloom() {
    const parts = [], { R } = rng(4101);
    for (let i = 0; i < 4; i++) {
      const h = R(0.14, 0.3), x = R(-0.12, 0.12), z = R(-0.12, 0.12);
      parts.push(attrs(new THREE.CylinderGeometry(0.005, 0.007, h, 3, 1, true).translate(x, h / 2, z), [0.3, 0.45, 0.2], 0, (_x, y) => y * 3));
      const head = new THREE.CircleGeometry(R(0.03, 0.045), 5).rotateX(-Math.PI / 2 + R(-0.4, 0.4)).translate(x, h, z);
      parts.push(attrs(head, [0.95, 0.95, 0.95], 1, h * 3));
      parts.push(attrs(new THREE.IcosahedronGeometry(0.012, 0).translate(x, h + 0.008, z), [0.95, 0.8, 0.25], 0, h * 3));
    }
    return merge(parts);
  },
  fern() {
    const parts = [], { R } = rng(4202);
    for (let i = 0; i < 7; i++) {
      const len = R(0.3, 0.48);
      parts.push(attrs(strip(len, 0.035, 0.004, 6, R(0.9, 1.3), i * 0.9 + R(-0.2, 0.2), 0.9, 0.6), (x, y) => { const k = 0.5 + 0.45 * Math.min(1, Math.hypot(x, y) / 0.4); return [k, k, k]; }, 1, (x, y, z) => Math.min(1, Math.hypot(x, z) * 2.5)));
    }
    return merge(parts);
  },
  heather() {
    const parts = [], { R } = rng(4303);
    for (let i = 0; i < 4; i++) {
      const rr = R(0.07, 0.12), x = R(-0.12, 0.12), z = R(-0.12, 0.12);
      const g = jitter(new THREE.IcosahedronGeometry(rr, 1).scale(1, 0.8, 1).translate(x, rr * 0.7, z), 0.5, 4310 + i);
      parts.push(attrs(g, (_x, y) => (y > rr * 0.9 ? [0.95, 0.95, 0.95] : [0.32, 0.36, 0.22]), (_x, y) => (y > rr * 0.9 ? 1 : 0), (_x, y) => y * 2));
    }
    return merge(parts);
  },
  branch() {
    const a = new THREE.CylinderGeometry(0.012, 0.022, 1.1, 5, 1).rotateZ(Math.PI / 2).translate(0, 0.02, 0);
    const b = new THREE.CylinderGeometry(0.007, 0.012, 0.42, 4, 1).rotateZ(Math.PI / 2).rotateY(0.6).translate(0.22, 0.02, 0.12);
    const c = new THREE.CylinderGeometry(0.006, 0.01, 0.3, 4, 1).rotateZ(Math.PI / 2).rotateY(-0.8).translate(-0.25, 0.02, -0.08);
    return merge([a, b, c].map((g) => attrs(g, [0.95, 0.95, 0.95], 1, 0)));
  },
  rockm() {
    const g = jitter(new THREE.IcosahedronGeometry(0.16, 1).scale(1.1, 0.62, 0.9), 0.32, 4404);
    g.translate(0, 0.04, 0);
    return merge([attrs(g, (_x, y) => (y > 0.1 ? [0.3, 0.38, 0.18] : [1, 1, 1]), (_x, y) => (y > 0.1 ? 0.3 : 1), 0)]);
  },
  reed() {
    const parts = [], { R } = rng(4505);
    for (let i = 0; i < 8; i++) parts.push(attrs(strip(R(0.5, 0.85), 0.012, 0.002, 4, R(0.05, 0.25), R(0, 6.28), 1.3), (_x, y) => { const k = 0.55 + y * 0.7; return [k, k, k]; }, 1, (_x, y) => y * 1.5));
    for (let i = 0; i < 2; i++) { const h = R(0.6, 0.8), x = R(-0.06, 0.06); parts.push(attrs(new THREE.CylinderGeometry(0.016, 0.016, 0.1, 5).translate(x, h, R(-0.06, 0.06)), [0.36, 0.24, 0.14], 0, h * 1.5)); }
    return merge(parts);
  },
  rubble() {
    const parts = [], { R } = rng(4606);
    for (let i = 0; i < 4; i++) { const rr = R(0.04, 0.11); parts.push(attrs(jitter(new THREE.IcosahedronGeometry(rr, 0).scale(1, 0.6, 0.85).translate(R(-0.18, 0.18), rr * 0.3, R(-0.18, 0.18)), 0.35, 4610 + i), [0.95, 0.95, 0.95], 1, 0)); }
    return merge(parts);
  },
  bone() {
    const parts = [];
    for (const [ry, dx] of [[0.3, 0], [-0.9, 0.05]]) {
      parts.push(attrs(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 5).rotateZ(Math.PI / 2).rotateY(ry).translate(dx, 0.02, 0), [1, 1, 1], 1, 0));
      for (const e of [-1, 1]) parts.push(attrs(new THREE.SphereGeometry(0.022, 5, 3).translate(Math.cos(ry) * 0.16 * e + dx, 0.022, -Math.sin(ry) * 0.16 * e), [1, 1, 1], 1, 0));
    }
    parts.push(attrs(new THREE.SphereGeometry(0.06, 7, 5).scale(1, 0.85, 1.2).translate(0.2, 0.05, 0.12), [1, 1, 1], 1, 0));
    return merge(parts);
  },
};

// ---------- clutter material: instance colour by lrTint, wind by lrSway, shrinks away toward the ring's reach ----------
function clutterMat(side, U) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, side, name: 'lr_dense_clutter' });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float lrTint; attribute float lrSway; uniform float uDnT; uniform vec3 uDnC;')
      .replace('#include <color_vertex>', `#if defined( USE_COLOR_ALPHA )
  vColor = vec4( 1.0 );
#else
  vColor = vec3( 1.0 );
#endif
  vColor.xyz *= color.xyz;
#ifdef USE_INSTANCING_COLOR
  vColor.xyz *= mix( vec3( 1.0 ), instanceColor.xyz, lrTint );
#endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  {
    vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
    transformed *= 1.0 - smoothstep(uDnC.z * 0.6, uDnC.z * 0.98, length(ip - uDnC.xy));
    float w = lrSway * (sin(uDnT * 2.2 + ip.x * 0.7 + ip.y * 0.5) * 0.6 + sin(uDnT * 5.1 + ip.x * 2.3 - ip.y * 1.7) * 0.25);
    transformed.x += w * 0.05; transformed.z += w * 0.035;
  }`);
  };
  m.customProgramCacheKey = () => 'lr_dense_clutter1';
  return m;
}
const MATS = {};
const matFor = (kind, dun = false) => {
  const two = kind === 'bloom' || kind === 'fern' || kind === 'reed';
  const k = (dun ? 'd' : 'w') + (two ? '2' : '1');
  return MATS[k] || (MATS[k] = clutterMat(two ? THREE.DoubleSide : THREE.FrontSide, dun ? UD_DUN : UD));
};

// ---------- instanced fills ----------
const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), cc = new THREE.Color();
function instanced(geo, mat, name) {
  const m = new THREE.InstancedMesh(geo, mat, 1);
  m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3).fill(1), 3);
  m.count = 0; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.name = name;
  return m;
}
function grow(mesh, n) {
  if (n <= mesh.instanceMatrix.count) return mesh;
  const cap = Math.ceil(n * 1.25), nm = new THREE.InstancedMesh(mesh.geometry, mesh.material, cap);
  nm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  nm.frustumCulled = false; nm.castShadow = false; nm.receiveShadow = true; nm.name = mesh.name;
  mesh.parent.add(nm); mesh.parent.remove(mesh); mesh.dispose();
  return nm;
}
/** Fill a mesh from a list of arrays (stride floats each; [x, y, z, ry, s, ...colour]) up to cap. */
function fill(mesh, arrays, stride, cap, colOf) {
  let a = 0;
  for (const A of arrays) {
    for (let k = 0; k < A.length && a < cap; k += stride) {
      qq.setFromAxisAngle(UP, A[k + 3]); const s = A[k + 4];
      mesh.setMatrixAt(a, m4.compose(pv.set(A[k], A[k + 1], A[k + 2]), qq, sv.set(s, s * (stride === 6 ? 0.9 : 1), s)));
      mesh.setColorAt(a, colOf(A, k, cc)); a++;
    }
    if (a >= cap) break;
  }
  mesh.count = a;
  mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return a;
}

const FADE_FROM = 'smoothstep(uHdRing.z * 0.6, uHdRing.z * 0.96, length(ip.xz - uHdRing.xy))';
/** The fill grass's material: the HD grass shader with its own ring (shorter reach, fading out from 55% of it). */
function fillGrassMat(hg, U) {
  const base = hg.mat.onBeforeCompile;
  hg.mat.onBeforeCompile = (sh, r) => {
    base(sh, r);
    if (!sh.vertexShader.includes(FADE_FROM)) { if (!DSTATS.missing.includes('grass.fade')) DSTATS.missing.push('grass.fade'); return; }
    Object.assign(sh.uniforms, U);
    if (sh.uniforms.uHdT) CLK.src = sh.uniforms.uHdT;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uDnR;')
      .replace(FADE_FROM, 'smoothstep(uDnR.z * 0.55, uDnR.z * 0.95, length(ip.xz - uDnR.xy))');
  };
  hg.mat.customProgramCacheKey = () => 'lr_dense_grass1';
  hg.mat.name = 'lr_dense_grass';
  return hg.mat;
}

/** ground_kit.js attach: o = { quality, groundTex, zone, terr, tilesDb, CH }. Null when the tier or level is off. */
export function attachDense(kit, group, o) {
  const lv = densityOn(o.quality);
  if (!lv || !kit || !kit.hd) return null;
  DSTATS.on = true;
  const { zone, terr, tilesDb, CH } = o, { masks, hf } = kit, Z = kit.hd.Z;
  const K = denseKeep(zone, terr, masks, tilesDb);
  const W = masks.W, H = masks.H;
  const hg = HD.world.hdGrass ? HD.world.hdGrass(o.groundTex, W, H) : null;
  const UG = { uDnR: { value: new THREE.Vector3(0, 0, lv.grassR) } };
  let grass = null;
  if (hg) { grass = instanced(hg.geo, fillGrassMat(hg, UG), 'lr_dense_grass'); group.add(grass); }
  const meshes = {};
  for (const k of CLUTTER_KINDS) { meshes[k] = instanced(GEO[k](), matFor(k), 'lr_dense_' + k); group.add(meshes[k]); }
  const cache = new Map();   // 'i,j' -> { grass, clutter, used }
  let live = '', liveDens = -1;
  const keysWithin = (x, z, R) => {
    const out = [];
    const i0 = Math.max(0, Math.floor((x - R) / CH)), i1 = Math.min(Math.ceil(W / CH) - 1, Math.floor((x + R) / CH));
    const j0 = Math.max(0, Math.floor((z - R) / CH)), j1 = Math.min(Math.ceil(H / CH) - 1, Math.floor((z + R) / CH));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot((i + 0.5) * CH - x, (j + 0.5) * CH - z);
      if (d - CH * 0.71 < R) out.push([d, i, j]);
    }
    return out.sort((a, b) => a[0] - b[0]);   // nearest first, so a cap drops the far chunks
  };
  const chunk = (i, j) => {
    const k = `${i},${j}`;
    let ch = cache.get(k);
    if (!ch) {
      const t0 = performance.now();
      ch = { grass: denseGrassChunk(K, masks, hf, i, j, CH, lv), clutter: denseClutterChunk(K, masks, hf, Z, zone, terr, i, j, CH, lv) };
      DSTATS.ms.chunks += performance.now() - t0;
      cache.set(k, ch);
    }
    ch.used = performance.now();
    return ch;
  };
  const api = {
    lv, K, meshes, get grass() { return grass; },
    /** keep the fill grass and clutter round (x, z) m; dens: the Quality steps' dressing share (1 all) */
    cull(x, z, dens = 1) {
      UG.uDnR.value.set(x, z, lv.grassR * (dens < 1 ? 0.7 : 1));
      UD.uDnC.value.set(x, z, CLUTTER_R * (dens < 1 ? 0.7 : 1));
      const gk = keysWithin(x, z, lv.grassR), ck = keysWithin(x, z, CLUTTER_R);
      const key = gk.map((q) => q[1] + ',' + q[2]).join(';') + '|' + ck.map((q) => q[1] + ',' + q[2]).join(';');
      if (key === live && dens === liveDens) return;
      live = key; liveDens = dens;
      const gch = gk.map(([, i, j]) => chunk(i, j)), cch = ck.map(([, i, j]) => chunk(i, j));
      if (cache.size > 90) [...cache.entries()].sort((a, b) => a[1].used - b[1].used).slice(0, cache.size - 60).forEach(([k]) => cache.delete(k));
      // the Quality steps (autoquality.js dress) under 1: half the fill grass and clutter, and the nearer reach above
      const share = dens >= 1 ? 1 : dens > 0 ? 0.5 : 0;
      if (grass) {
        let n = 0; for (const ch of gch) n += ch.grass.length / 6;
        const cap = Math.min(CAPS.grass, Math.ceil(n * share));
        grass = grow(grass, cap);
        DSTATS.grass = fill(grass, share < 1 ? gch.slice(0, Math.ceil(gch.length * share)).map((c) => c.grass) : gch.map((c) => c.grass), 6, cap, (A, k, c) => c.setRGB(A[k + 5], A[k + 5], A[k + 5] * 0.96));
      }
      for (const kind of CLUTTER_KINDS) {
        let n = 0; for (const ch of cch) n += ch.clutter[kind].length / 8;
        const cap = Math.min(CAPS.clutter, Math.ceil(n * share));
        meshes[kind] = grow(meshes[kind], cap);
        DSTATS.clutter[kind] = fill(meshes[kind], cch.map((c) => c.clutter[kind]), 8, cap, (A, k, c) => c.setRGB(A[k + 5] ** 2.2, A[k + 6] ** 2.2, A[k + 7] ** 2.2));
      }
      DSTATS.chunks = cache.size;
    },
    dispose() {
      if (grass) { grass.geometry.dispose(); grass.material.dispose(); grass.dispose(); }
      for (const m of Object.values(meshes)) { m.geometry.dispose(); m.dispose(); }
      cache.clear();
    },
    stats: DSTATS,
  };
  return api;
}

// ---------- props ----------
const PROP_URL = {
  bush: 'nature/Bush_Common.gltf', bushf: 'nature/Bush_Common_Flowers.gltf', fernL: 'nature/Fern_1.gltf',
  rock: ['nature/Rock_Medium_1.gltf', 'nature/Rock_Medium_2.gltf', 'nature/Rock_Medium_3.gltf'],
  barrel: 'props/Barrel.gltf', apples: 'props/Barrel_Apples.gltf', crate: 'props/Crate_Wooden.gltf', fcrate: 'props/FarmCrate_Apple.gltf',
  sack: 'props/Bag.gltf', bucket: 'props/Bucket_Wooden_1.gltf', fence: 'village/Prop_WoodenFence_Single.gltf',
};
const LAMP_MAT = {
  iron: new THREE.MeshStandardMaterial({ color: '#2c2a2a', roughness: 0.6, metalness: 0.5, name: 'lr_dense_iron' }),
  glass: new THREE.MeshStandardMaterial({ color: '#ffd08a', emissive: '#ffb35c', emissiveIntensity: 0.6, roughness: 0.3, name: 'lr_dense_glass' }),
};
// the wooden bucket's iron hoops are a full-metal trim material: with no reflections to show it renders solid black.
// A matte copy (its own key in the batcher) keeps the wood and greys the hoops
const matteCache = new WeakMap();
export function matteProto(pr) {
  if (matteCache.has(pr)) return matteCache.get(pr);
  const parts = pr.parts.map((q) => {
    const m = q.material.clone();
    m.metalness = 0; m.metalnessMap = null; m.roughness = Math.max(0.75, m.roughness ?? 1);
    if (/metal/i.test(m.name || '') && m.color) m.color.multiplyScalar(0.8);
    return { ...q, material: m };
  });
  const out = { ...pr, parts, url: `lr:dense_matte:${pr.url}` };
  matteCache.set(pr, out);
  return out;
}
function lampGroup(x, y, z) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  const add = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); g.add(m); return m; };
  add(new THREE.CylinderGeometry(0.1, 0.14, 0.3, 8), LAMP_MAT.iron, 0, 0.15, 0);
  add(new THREE.CylinderGeometry(0.04, 0.055, 2.6, 8), LAMP_MAT.iron, 0, 1.4, 0);
  add(new THREE.BoxGeometry(0.2, 0.26, 0.2), LAMP_MAT.glass, 0, 2.78, 0);
  add(new THREE.ConeGeometry(0.18, 0.16, 4), LAMP_MAT.iron, 0, 3.0, 0).rotation.y = Math.PI / 4;
  g.updateMatrixWorld(true);
  return g;
}
/** zone3d.js buildPart (outdoors): o = { zone, terr, tilesDb, quality, kit, P, B, placeModel, lamp, inPart, step }. */
export async function denseZoneProps(o) {
  const lv = densityOn(o.quality);
  if (!lv || !o.kit || !o.kit.hd) return 0;
  const fence = await o.P(PROP_URL.fence);
  const fb = fence.box, fLen = Math.max(fb.max.x - fb.min.x, fb.max.z - fb.min.z), fAlongX = (fb.max.x - fb.min.x) >= (fb.max.z - fb.min.z);
  const rocks = await Promise.all(PROP_URL.rock.map((u) => o.P(u)));
  const bucket = matteProto(await o.P(PROP_URL.bucket));
  const jobs = [], st = {}, H = o.zone.h;
  let n = 0, total = 0, ms = 0;
  // a band of rows at a time, yielding between bands (a big zone's far part is built while the hero walks)
  for (let y0 = 0; y0 < H; y0 += 32) {
    const t0 = performance.now();
    const plan = denseProps(o.zone, o.terr, o.kit.masks, o.tilesDb, lv, o.inPart, [y0, y0 + 32], st);
    ms += performance.now() - t0;
    total += plan.length;
    for (const p of plan) {
      const y = o.kit.h(p.x, p.z);
      if (p.kind === 'lamp') {
        o.B.mergeGroup(lampGroup(p.x, y, p.z));
        o.lamp({ pos: new THREE.Vector3(p.x, y + 2.78, p.z), color: '#ffb35c', k: 0.9 });
      } else if (p.kind === 'fence') {
        const ry = p.ry + (fAlongX ? 0 : Math.PI / 2);
        o.B.instance(fence, new THREE.Matrix4().compose(new THREE.Vector3(p.x, y, p.z), new THREE.Quaternion().setFromAxisAngle(UP, ry), new THREE.Vector3(1 / fLen, 1, 1 / fLen)));
      } else if (p.kind === 'rock') {
        const i = Math.floor((p.x * 7 + p.z * 13) % 3), pr = rocks[i];
        const bw = Math.max(0.3, pr.box.max.x - pr.box.min.x, pr.box.max.z - pr.box.min.z), bh = Math.max(0.1, pr.box.max.y - pr.box.min.y);
        const xz = Math.min(1, (0.95 / bw) / (p.h / bh));   // no wider than about a tile
        jobs.push(o.placeModel(PROP_URL.rock[i], p.x, p.z, { h: p.h, xz, ry: p.ry, tint: p.tint, y: -0.04 }));
      } else if (p.kind === 'bucket') {
        const k = p.h / Math.max(0.05, bucket.box.max.y - bucket.box.min.y);
        o.B.instance(bucket, new THREE.Matrix4().compose(new THREE.Vector3(p.x, y - bucket.box.min.y * k, p.z), new THREE.Quaternion().setFromAxisAngle(UP, p.ry), new THREE.Vector3(k, k, k)), { cast: false, small: true });
      } else {
        const small = p.kind === 'fernL';
        jobs.push(o.placeModel(PROP_URL[p.kind], p.x, p.z, { h: p.h, ry: p.ry, tint: p.tint || null, cast: !small, small }));
      }
      DSTATS.propKinds[p.kind] = (DSTATS.propKinds[p.kind] || 0) + 1;
      if (++n % 64 === 0) { await Promise.all(jobs.splice(0)); if (o.step) await o.step(); }
    }
    if (o.step) await o.step();
  }
  await Promise.all(jobs);
  DSTATS.props += total;
  DSTATS.ms.props += ms;
  return total;
}

/** zone3d.js buildPart, a dungeon or cave: o = { zone, quality, group }. */
export function denseDungeon(o) {
  const lv = densityOn(o.quality);
  if (!lv) return 0;
  DSTATS.on = true;
  const d = dungeonClutter(o.zone, lv);
  let total = 0;
  for (const kind of DUNGEON_KINDS) {
    const A = d[kind], n = Math.min(CAPS.dungeon, A.length / 8);
    if (!n) continue;
    let m = instanced(GEO[kind](), matFor(kind, true), 'lr_dense_' + kind);
    o.group.add(m); m = grow(m, n);
    DSTATS.dungeon[kind] = fill(m, [A], 8, n, (B, k, c) => c.setRGB(B[k + 5] ** 2.2, B[k + 6] ** 2.2, B[k + 7] ** 2.2));
    total += DSTATS.dungeon[kind];
  }
  return total;
}

export const _test = { matteProto, fillGrassMat, clutterMat, GEO, FADE_FROM, UD };
