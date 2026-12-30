// The photo slice's plants (lane photoreal, 2026-12-30). The kit's toy foliage in the slice (card grass tufts, hexagon
// flowers, the low-poly trees and bushes) is taken out of the picture, render only (its instances scaled to nothing
// inside the slice, nowhere else; the map, the blocked cells and every body are the game's), and real plants stand in:
//  - grass: blades, not cards. Clumps of thin curved blades, each blade lit as a blade (its colour from the lawn set
//    under it, darker at the root, paler and yellower at the tip, light through it when the sun is behind), short on
//    the lawn ('.'), long and seeding in the long grass (','), thinning out onto paths, never on paving; a slow wind;
//  - trees: Poly Haven's tree_small_02 (CC0) where the kit had a tree, its size from the kit tree's;
//  - bushes: shrub_02 / shrub_04 where the kit had a bush.
//
//   const F = createPhotoFlora(THREE, { scene, pack, slice })
//   F.frame({ on, t }) -> dev
import { groundY } from '../ground_plan.js';
import { WORLD } from '../../data/maps/index.js';
import { cellInstances } from './cells.js';

const NEAR_M = 18;   // m: grass cells nearer the camera than this draw the full clump, the rest a light one

const KIT_GRASS = /^(lr_dense_grass|lr_kit_grass|lr_dense_bloom|lr_dense_fern)$/;
const KIT_MAT_GRASS = /^(Grass|Flowers|lr_hd_grass)(:ghost_[a-z])?$/;
const KIT_TREE = /^(Bark_|Leaves_)/;
const KIT_BUSH = /^(Leaves|lr_canopy)(:ghost_[a-z])?$/;
const hash = (a, b, s = 0) => { const v = Math.sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };

// one clump: N blades round a centre, each a curved strip of SEG segments, width tapering to the tip. Attributes:
// position (blade at unit height), aT (0 root .. 1 tip), aSide (-1 / 1), aBlade (per blade random)
function clumpGeometry(THREE, N, SEG, seed) {
  const pos = [], aT = [], aR = [], idx = [];
  for (let b = 0; b < N; b++) {
    const r1 = hash(b, seed, 1), r2 = hash(b, seed, 2), r3 = hash(b, seed, 3), r4 = hash(b, seed, 4);
    const ang = r1 * Math.PI * 2, rad = Math.sqrt(r2) * 0.09;
    const bx = Math.cos(ang) * rad, bz = Math.sin(ang) * rad;
    const face = r3 * Math.PI * 2, fx = Math.cos(face), fz = Math.sin(face);
    const lean = 0.15 + r4 * 0.45, lx = Math.cos(ang + 0.6 * (r3 - 0.5)) * lean, lz = Math.sin(ang + 0.6 * (r3 - 0.5)) * lean;
    const h = 0.55 + 0.45 * hash(b, seed, 5), w = 0.006 + 0.005 * hash(b, seed, 6);
    const base = pos.length / 3;
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG, bend = t * t;
      const cx = bx + lx * bend * h, cz = bz + lz * bend * h, cy = h * (t - 0.18 * bend * lean);
      const ww = w * (1 - t * 0.92);
      pos.push(cx - fz * ww, cy, cz + fx * ww, cx + fz * ww, cy, cz - fx * ww);
      aT.push(t, t); aR.push(r1, r1);
      if (s < SEG) { const i = base + s * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1));
  g.setAttribute('aR', new THREE.Float32BufferAttribute(aR, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function createPhotoFlora(THREE, { scene, pack, slice }) {
  const dev = { hidden: 0, kitMeshes: 0, clumps: 0, trees: 0, bushes: 0, on: false };
  const group = new THREE.Group(); group.name = 'photo:flora'; group.visible = false; scene.add(group);
  const inSlice = (x, z) => x >= slice.x0 && x < slice.x1 && z >= slice.z0 && z < slice.z1;
  const U = { uT: { value: 0 }, uLawn: { value: null }, uLawnS: { value: 0.5 }, uSun: { value: new THREE.Vector3(0, 1, 0) } };

  // ---- grass
  let grass = null;
  function buildGrass() {
    const rows = WORLD.ground, legend = WORLD.legend, col = WORLD.collision;
    const kindAt = (x, z) => { const r = rows[Math.floor(z)]; return r ? legend[r[Math.floor(x)]] : null; };
    const list = [];
    for (let z = slice.z0; z < slice.z1; z += 0.22) for (let x = slice.x0; x < slice.x1; x += 0.22) {
      const jx = x + (hash(x * 3.1, z * 1.7, 1) - 0.5) * 0.22, jz = z + (hash(x * 3.1, z * 1.7, 2) - 0.5) * 0.22;
      const k = kindAt(jx, jz);
      if (k !== 'grass' && k !== 'tallgrass' && k !== 'moss') continue;
      // thin out within 0.4 m of a path or paving (the edge is worn), and under walls (blocked cells keep a few)
      let near = 0;
      for (const [dx, dz] of [[0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) { const kk = kindAt(jx + dx, jz + dz); if (kk !== 'grass' && kk !== 'tallgrass' && kk !== 'moss') near++; }
      if (near && hash(jx, jz, 3) < 0.35 * near) continue;
      const blk = col[Math.floor(jz)] && col[Math.floor(jz)][Math.floor(jx)] === '#';
      if (blk && hash(jx, jz, 4) < 0.6) continue;
      const tall = k === 'tallgrass';
      const n1 = hash(Math.floor(jx * 0.5), Math.floor(jz * 0.5), 5);   // patchy height: a lawn is never one length
      const h = tall ? 0.28 + 0.38 * n1 + 0.15 * hash(jx, jz, 6) : 0.07 + 0.07 * n1 + 0.04 * hash(jx, jz, 6);
      list.push(jx, jz, h, hash(jx, jz, 7) * 6.283);
    }
    const n = list.length / 4;
    const geo = clumpGeometry(THREE, 26, 4, 7);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
    mat.name = 'photo_grass'; mat.userData.hdSkip = true;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute float aT; attribute float aR; uniform float uT; varying float vT; varying float vR; varying vec2 vXZ; varying float vH;`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  objectNormal = normalize(mix(objectNormal, vec3(0.0, 1.0, 0.0), 0.55));   // a blade lit half as the ground it stands on (soft, no black backs)`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  vT = aT; vR = aR;
  { vec4 w0 = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float ph = uT * 1.3 + w0.x * 0.35 + w0.z * 0.27;
    float gust = sin(ph) * 0.6 + sin(ph * 2.3 + aR * 6.0) * 0.4;
    transformed.x += gust * 0.08 * aT * aT; transformed.z += gust * 0.05 * aT * aT;
    vXZ = w0.xz; vH = length(instanceMatrix[1].xyz); }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform sampler2D uLawn; uniform float uLawnS; uniform vec3 uSun; varying float vT; varying float vR; varying vec2 vXZ; varying float vH;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
  { vec3 lawn = texture2D(uLawn, vXZ * uLawnS).rgb;
    vec3 c = lawn * mix(0.85, 1.25, vR);
    c = mix(c, c * vec3(1.15, 1.05, 0.6) + vec3(0.03, 0.025, 0.0), smoothstep(0.55, 1.0, vT) * (0.35 + 0.5 * smoothstep(0.25, 0.6, vH)));
    diffuseColor.rgb = c * mix(0.35, 1.0, smoothstep(0.0, 0.55, vT)); }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  { // light through the blade when the sun is behind it (and low): a thin leaf glows
    vec3 V = normalize(cameraPosition - vWPos); float back = pow(clamp(dot(-V, normalize(uSun)), 0.0, 1.0), 4.0);
    totalEmissiveRadiance += diffuseColor.rgb * back * 0.6 * smoothstep(0.2, 1.0, vT); }`)
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>');
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <project_vertex>', '#include <project_vertex>\n  vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;');
    };
    mat.customProgramCacheKey = () => 'photo_grass_v1';
    const geoFar = clumpGeometry(THREE, 11, 2, 7);   // far: fewer blades, one bend (each still a blade, not a card)
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
    const mats = [], matsFar = [];
    for (let i = 0; i < n; i++) {
      const x = list[i * 4], z = list[i * 4 + 1], h = list[i * 4 + 2], ry = list[i * 4 + 3];
      q.setFromAxisAngle(up, ry); s.set(1 + h * 0.6, h, 1 + h * 0.6); v.set(x, groundY(x, z) + 0.02, z);
      mats.push(m4.compose(v, q, s).clone());
      s.set((1 + h * 0.6) * 1.35, h, (1 + h * 0.6) * 1.35); matsFar.push(new THREE.Matrix4().compose(v, q, s));
    }
    const near = cellInstances(THREE, geo, mat, mats, { cell: 6, name: 'photo:grass' });
    const far = cellInstances(THREE, geoFar, mat, matsFar, { cell: 6, name: 'photo:grassFar' });
    const byKey = new Map(far.map((m) => [`${m.userData.cell.x},${m.userData.cell.z}`, m]));
    grass = near.map((m) => ({ near: m, far: byKey.get(`${m.userData.cell.x},${m.userData.cell.z}`) }));
    for (const g of grass) { group.add(g.near); if (g.far) group.add(g.far); }
    dev.clumps = n;
  }

  // ---- the kit's foliage in the slice: hidden; its trees and bushes remembered for the real ones
  const done = new WeakMap();
  const trees = [], bushes = [];
  function hideKit() {
    const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), sc = new THREE.Vector3(), q = new THREE.Quaternion(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    let found = 0;
    scene.traverse((o) => {
      if (!o.isInstancedMesh || o.name.startsWith('photo:')) return;
      const mn = (Array.isArray(o.material) ? o.material[0] : o.material);
      const name = (mn && mn.name) || '';
      const isGrass = KIT_GRASS.test(o.name) || KIT_MAT_GRASS.test(name);
      const isTree = KIT_TREE.test(name), isBush = !isTree && KIT_BUSH.test(name);
      if (!isGrass && !isTree && !isBush) return;
      found++;
      if (done.get(o) === o.instanceMatrix.version) return;
      const bark = /^Bark_/.test(name), ghost = /:ghost_/.test(name) || o.name === 'ghost';
      let n = 0, live = 0;
      if (o.userData.pkCount != null) o.count = o.userData.pkCount;   // a mesh emptied before and written again by the kit
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m4);
        p.setFromMatrixPosition(m4).applyMatrix4(o.matrixWorld);
        if (!inSlice(p.x, p.z)) { live++; continue; }
        if (m4.elements[0] === 0 && m4.elements[5] === 0) continue;
        m4.decompose(p, q, sc); p.applyMatrix4(o.matrixWorld);
        if (!ghost && bark && done.get(o) == null) trees.push({ x: p.x, z: p.z, s: sc.y });
        if (!ghost && isBush && /^Leaves$/.test(name) && done.get(o) == null) bushes.push({ x: p.x, z: p.z, s: sc.y });
        o.setMatrixAt(i, zero); n++;
      }
      if (n) { o.instanceMatrix.needsUpdate = true; dev.hidden += n; }
      // a mesh with every instance hidden draws nothing at all (count 0: no draw call, no vertex work, in every pass)
      if (!live && o.count) { o.userData.pkCount = o.count; o.count = 0; dev.emptied = (dev.emptied || 0) + 1; }
      done.set(o, o.instanceMatrix.version);
    });
    dev.kitMeshes = found;
    return found;
  }

  // ---- real trees and bushes where the kit had them
  let placed = false;
  function placeReal() {
    placed = true;
    const put = (id, list, k) => {
      if (!list.length) return;
      pack.glb(id).then((root) => {
        if (!root) return;
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root), h0 = box.max.y - box.min.y;
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
        root.traverse((m) => {
          if (!m.isMesh) return;
          m.material.userData.hdSkip = true;
          const mats = list.map((t) => {
            const sc = Math.max(0.7, Math.min(1.5, k * t.s));
            q.setFromAxisAngle(up, hash(t.x, t.z, 9) * 6.283); s.setScalar(sc * (0.85 + 0.3 * hash(t.x, t.z, 8))); v.set(t.x, groundY(t.x, t.z), t.z);
            return new THREE.Matrix4().compose(v, q, s).multiply(m.matrixWorld);
          });
          for (const im of cellInstances(THREE, m.geometry, m.material, mats, { name: 'photo:' + id, cast: true })) group.add(im);
        });
      });
    };
    put('tree_small_02', trees, 1);
    put(trees.length % 2 ? 'shrub_02' : 'shrub_04', bushes, 1);
    dev.trees = trees.length; dev.bushes = bushes.length;
  }

  const F = { dev };
  let tick = 0, lawnSet = false;
  F.ready = () => !!grass;
  F.frame = ({ on, t, sunDir, camera }) => {
    dev.on = on; group.visible = on;
    if (!on) return dev;
    if (!lawnSet && pack.man) { const s = pack.set('grass004'); U.uLawn.value = s.c; U.uLawnS.value = 1 / pack.man.tex.grass004.size; lawnSet = true; }
    if (!grass && lawnSet) buildGrass();
    if (tick++ % 30 === 0) { const f = hideKit(); if (f && !placed && tick > 60) placeReal(); }
    U.uT.value = t || 0;
    if (grass && camera) {
      const cx = camera.position.x, cz = camera.position.z;
      let nn = 0;
      for (const g of grass) { const c = g.near.userData.cell, d = Math.hypot(c.x - cx, c.z - cz); const isNear = d < NEAR_M; g.near.visible = isNear; if (g.far) g.far.visible = !isNear; if (isNear) nn++; }
      dev.nearCells = nn; dev.cells = grass.length;
    }
    if (sunDir) U.uSun.value.copy(sunDir);
    return dev;
  };
  return F;
}
