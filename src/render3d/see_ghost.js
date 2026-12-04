// Soft cutaway (look4, 2026-12-02; the look critic's rescore D:\LQOnline\rc\look\rescore.md rows 19 to 22 and Top 10
// item 1: the see-through's Bayer dither read as a screen-door stipple over a third of a horizon frame, and as a checker
// box round the hero at the start realms' spawn).
//
// The see-through (zone3d.js seeThrough) still decides, per fragment, how much of a roof, wall, canopy or lamp post
// between the camera and the hero shows (lrC, 0..1). What changes is how a thinned fragment is drawn:
//   - the opaque pass drops it outright once the material's soft switch is on (cutaway.js softUniform, SOFT_DISCARD);
//   - this module draws the scenery pieces that can hold such fragments a second time, after everything opaque, with
//     two light twins of their material: a depth twin (no colour) that keeps the nearest thinned surface, then a colour
//     twin that blends that surface over what is behind at alpha lrC (its depth test LessEqual, writing none). So a wall
//     fades as one smooth pane, never shows its own back faces or the rooms inside it, and needs no sorting: the hero
//     and everything behind are already in the frame when the panes go on.
// Which pieces: a mesh's world bounds against the places the shader can thin anything (the cone to the hero and to the
// target, a capsule of their radius; the lens sphere of the horizon camera; the box of a building whose roof is cut).
// That test is a superset of the shader's, so a piece left out never holds a thinned fragment. A merged piece (a whole
// town of one material is one mesh) draws only its runs that reach those places (zone3d.js pieceRuns, as draw groups the
// twins alone read), and an instanced chunk only its instances that do (their own small matrix copy), so the extra
// triangles stay near the cut (Willowmere's low view: about 0.27 million, against 1.1 million for whole pieces).
// A material goes soft only
// in a frame where every piece of it that needs a ghost has one with its programs compiled (three.js compileAsync, in
// the background): until then it keeps the old dither, so nothing ever vanishes and no frame waits on a shader link.
// Shadows are untouched (the twins cast none; the depth pass of the sun was never patched).
//
//   const ghost = createSeeGhost(scene, { precompile })
//   ghost.frame({ on, roots, see, buildings, cutLo })   once a frame after the SEE uniforms and the building fades are set
//       on: false turns every material back to the dither (?seefade=dither, the A/B switch)
//       roots: the zone groups drawn this frame; see: zone3d.js SEE; buildings: [{ x0, z0, w, d, top, k }] (renderer3d.js)
//   ghost.info   { on, cand, ghosts, runs, inst, soft, warming } for dev.seeGhost
//   seeRegions(see, buildings, cutLo) / touches(sphere, regions)   the bounds test (pure; tests)
import * as THREE from '../vendor/three/three.module.min.js';
import { GHOST_END, SEE_DISCARD, SOFT_DISCARD, softUniform } from './cutaway.js';

export const GHOST_ORDER = 2000;        // after every other transparent (the highest elsewhere is 1000): depth, then colour
const BLD_PAD = 1.5;                    // m: a roof's eaves and a chimney stand a little outside a building's footprint

/** The places the see-through can thin anything this frame, from the SEE uniform values. */
export function seeRegions(see, buildings = null, cutLo = 1.3) {
  const out = [];
  const cam = see.uCam.value;
  const cone = (F, R) => { if (R > 0) out.push({ kind: 'cap', a: cam, b: F, r: R }); };
  cone(see.uFocus.value, see.uSeeR.value);
  cone(see.uFocus2.value, see.uSeeR2.value);
  if (see.uNearR.value > 0) out.push({ kind: 'ball', c: cam, r: see.uNearR.value });
  for (const bb of buildings || []) {
    if (!(bb.k > 0.001)) continue;
    out.push({ kind: 'box', x0: bb.x0 - BLD_PAD, x1: bb.x0 + bb.w + BLD_PAD, y0: cutLo, y1: (bb.top || 12) + BLD_PAD, z0: bb.z0 - BLD_PAD, z1: bb.z0 + bb.d + BLD_PAD });
  }
  return out;
}

const _ab = new THREE.Vector3(), _ac = new THREE.Vector3();
/** Does a world sphere ({ center, radius }) reach any region? */
export function touches(s, regions) {
  const c = s.center, r = s.radius;
  for (const g of regions) {
    if (g.kind === 'cap') {
      _ab.subVectors(g.b, g.a); _ac.subVectors(c, g.a);
      const L2 = _ab.lengthSq();
      const t = L2 > 1e-9 ? Math.max(0, Math.min(1, _ac.dot(_ab) / L2)) : 0;
      _ac.addScaledVector(_ab, -t);
      if (_ac.length() <= g.r + r) return true;
    } else if (g.kind === 'ball') {
      if (c.distanceTo(g.c) <= g.r + r) return true;
    } else {
      const dx = Math.max(g.x0 - c.x, 0, c.x - g.x1), dy = Math.max(g.y0 - c.y, 0, c.y - g.y1), dz = Math.max(g.z0 - c.z, 0, c.z - g.z1);
      if (dx * dx + dy * dy + dz * dz <= r * r) return true;
    }
  }
  return false;
}

const GHOST_CUT = 'if (lrGA >= 0.999 || lrGA < 0.004) discard;';
/** The fragment shader of a twin, from the patched material's (exported for the tests). depth: the depth twin. */
export function ghostFragment(frag, { depth = false, alphaTest = false } = {}) {
  let f = frag.replace(SOFT_DISCARD, '').replace(SEE_DISCARD, '');
  if (depth && !alphaTest) return f.replace(GHOST_END, `${GHOST_CUT} gl_FragColor = vec4(0.0); return;`);
  f = f.replace(GHOST_END, GHOST_CUT);
  return f.replace('#include <alphatest_fragment>', depth ? '#include <alphatest_fragment>\n\tgl_FragColor = vec4(0.0); return;' : '#include <alphatest_fragment>\n\tdiffuseColor.a *= lrGA;');
}

export function createSeeGhost(scene, { precompile = null } = {}) {
  const root = new THREE.Group();
  root.name = 'see_ghosts'; root.matrixAutoUpdate = false;
  scene.add(root);
  const twins = new WeakMap();          // material -> { d, c }
  const twinOf = (mat) => {
    let t = twins.get(mat);
    if (t) return t;
    const key = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
    const make = (depth) => {
      const g = mat.clone();
      g.onBeforeCompile = (sh, r) => {
        mat.onBeforeCompile.call(mat, sh, r);
        sh.vertexShader = 'invariant gl_Position;\n' + sh.vertexShader;   // the two twins' depths must match exactly
        sh.fragmentShader = ghostFragment(sh.fragmentShader, { depth, alphaTest: mat.alphaTest > 0 });
      };
      g.customProgramCacheKey = () => key() + (depth ? '|lr_ghd1' : '|lr_ghc1');
      g.transparent = true; g.depthTest = true;
      if (depth) { g.colorWrite = false; g.depthWrite = true; } else { g.depthWrite = false; g.depthFunc = THREE.LessEqualDepth; }
      g.name = `${mat.name || ''}:${depth ? 'ghost_d' : 'ghost_c'}`;
      return g;
    };
    t = { d: make(true), c: make(false) };
    twins.set(mat, t);
    return t;
  };
  const pairs = new WeakMap();          // scenery mesh -> [depth proxy, colour proxy]
  const proxy = (m, mat, order) => {
    const p = m.isInstancedMesh ? new THREE.InstancedMesh(m.geometry, mat, 1) : new THREE.Mesh(m.geometry, mat);
    p.matrixAutoUpdate = false; p.castShadow = false; p.renderOrder = order; p.name = 'ghost';
    p.userData.ghost = true;
    return p;
  };
  const sync = (p, m, mat) => {
    p.geometry = m.geometry;        // a lod swap (lod_kit.js) changes the source's geometry: follow it
    p.material = m.geometry.userData.lrRuns && !m.isInstancedMesh ? [mat] : mat;   // a merged piece: only its runs near the cut (groups)
    p.receiveShadow = m.receiveShadow; p.frustumCulled = m.frustumCulled;
    if (m.isInstancedMesh) {
      const st = subs.get(m);        // only the instances near the cut (instSubset), else all of them
      if (st && st.n >= 0) { p.instanceMatrix = st.mat; p.instanceColor = st.col; p.count = st.n; if (st.view) p.geometry = st.view; }
      else { p.instanceMatrix = m.instanceMatrix; p.instanceColor = m.instanceColor; p.count = m.count; }
      p.boundingSphere = m.boundingSphere; p.boundingBox = m.boundingBox;
    }
    p.matrix.copy(m.matrixWorld); p.matrixWorld.copy(m.matrixWorld);
  };
  // an instanced chunk (48 m in a town): the twins draw only its instances near the cut, from their own small copies of
  // the instance matrices (and colours, and look1's per-instance low mark, on a light view of the geometry). Each
  // instance's world sphere is worked out once (the scenery never moves).
  const subs = new WeakMap();
  const _m4 = new THREE.Matrix4(), _s = new THREE.Sphere();
  function instSubset(m, regions) {
    let st = subs.get(m);
    const src = m.userData.hiGeo || m.geometry;
    if (!st) {
      const N = m.count, S = new Float32Array(N * 4);
      if (!src.boundingSphere) src.computeBoundingSphere();
      for (let i = 0; i < N; i++) {
        m.getMatrixAt(i, _m4); _s.copy(src.boundingSphere).applyMatrix4(_m4).applyMatrix4(m.matrixWorld);
        S[i * 4] = _s.center.x; S[i * 4 + 1] = _s.center.y; S[i * 4 + 2] = _s.center.z; S[i * 4 + 3] = _s.radius;
      }
      st = { S, idx: new Int32Array(N), prev: -1, n: -1, sum: 0,
        mat: new THREE.InstancedBufferAttribute(new Float32Array(N * 16), 16),
        col: m.instanceColor ? new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3) : null, view: null, viewOf: null, bld: null };
      st.mat.setUsage(THREE.DynamicDrawUsage); if (st.col) st.col.setUsage(THREE.DynamicDrawUsage);
      subs.set(m, st);
    }
    let n = 0, sum = 0;
    for (let i = 0; i < m.count; i++) {
      _s.center.set(st.S[i * 4], st.S[i * 4 + 1], st.S[i * 4 + 2]); _s.radius = st.S[i * 4 + 3];
      if (touches(_s, regions)) { st.idx[n++] = i; sum = (sum * 31 + i) | 0; }
    }
    if (!n) { st.n = 0; return 0; }
    // the light view: look1's low copy carries a per-instance mark (lrBld) that must follow the subset
    const bld = m.geometry.attributes.lrBld && m.geometry.attributes.lrBld.isInstancedBufferAttribute ? m.geometry.attributes.lrBld : null;
    if (bld && st.viewOf !== m.geometry) {
      const v = new THREE.BufferGeometry();
      v.index = m.geometry.index;
      for (const k of Object.keys(m.geometry.attributes)) if (k !== 'lrBld') v.attributes[k] = m.geometry.attributes[k];
      v.boundingSphere = m.geometry.boundingSphere; v.boundingBox = m.geometry.boundingBox;
      st.bld = new THREE.InstancedBufferAttribute(new Float32Array(m.count), 1); st.bld.setUsage(THREE.DynamicDrawUsage);
      v.setAttribute('lrBld', st.bld);
      v.userData.lowCopy = true;       // freed as a low copy (cutaway.js disposeLowCopy: only its own mark)
      st.view = v; st.viewOf = m.geometry; st.prev = -1;
      m.userData.lrGhostView = v;      // zone3d.js dispose frees it with the zone
    } else if (!bld) { st.view = null; st.viewOf = null; }
    if (n !== st.prev || sum !== st.sum) {
      const A = m.instanceMatrix.array, C = m.instanceColor ? m.instanceColor.array : null, B = bld ? bld.array : null;
      for (let j = 0; j < n; j++) {
        const i = st.idx[j];
        for (let e = 0; e < 16; e++) st.mat.array[j * 16 + e] = A[i * 16 + e];
        if (C && st.col) { st.col.array[j * 3] = C[i * 3]; st.col.array[j * 3 + 1] = C[i * 3 + 1]; st.col.array[j * 3 + 2] = C[i * 3 + 2]; }
        if (B && st.bld) st.bld.array[j] = B[i];
      }
      st.mat.clearUpdateRanges(); st.mat.addUpdateRange(0, n * 16); st.mat.needsUpdate = true;
      if (st.col) { st.col.clearUpdateRanges(); st.col.addUpdateRange(0, n * 3); st.col.needsUpdate = true; }
      if (st.bld) { st.bld.clearUpdateRanges(); st.bld.addUpdateRange(0, n); st.bld.needsUpdate = true; }
      st.prev = n; st.sum = sum;
    }
    st.n = n;
    return n;
  }
  const pairOf = (m) => {
    let pr = pairs.get(m);
    if (!pr) { const t = twinOf(m.material); pr = [proxy(m, t.d, GHOST_ORDER), proxy(m, t.c, GHOST_ORDER + 1)]; pairs.set(m, pr); }
    const t = twinOf(m.material);
    sync(pr[0], m, t.d); sync(pr[1], m, t.c);
    return pr;
  };
  // the twins' programs: one compile per (material, instancing, receive shadow), in the background
  const warm = new Set(), warming = new Set();
  const keyOf = (m) => `${m.material.uuid}|${m.isInstancedMesh ? (m.instanceColor ? 2 : 1) : 0}|${m.receiveShadow ? 1 : 0}`;
  function warmUp(k, m) {
    warming.add(k);
    const g = new THREE.Group();
    const t = twinOf(m.material);
    for (const mat of [t.d, t.c]) { const p = proxy(m, mat, 0); sync(p, m, mat); p.layers.enableAll(); g.add(p); }
    const done = () => { warming.delete(k); warm.add(k); };
    if (!precompile) { done(); return; }
    Promise.resolve().then(() => precompile(g)).then(done, done);
  }

  const softNow = new Set(), softNext = new Set();
  const want = new Map();
  const shown = [];
  const sp = new THREE.Sphere(), IDENT = new THREE.Matrix4();
  let cand = [];
  const info = { on: false, cand: 0, ghosts: 0, runs: 0, inst: 0, soft: 0, warming: 0 };
  const hideAll = () => { root.clear(); shown.length = 0; };   // (a piece's pair is kept with the piece, not in the scene)
  const softOff = () => { for (const mat of softNow) softUniform(mat).value = 0; softNow.clear(); };

  function frame({ on = true, roots = [], see, buildings = null, cutLo = 1.3 } = {}) {
    info.on = !!on; info.cand = 0; info.ghosts = 0; info.runs = 0; info.inst = 0;
    hideAll();
    const regions = on && see ? seeRegions(see, buildings, cutLo) : [];
    if (!regions.length) { softOff(); info.soft = 0; info.warming = warming.size; return info; }
    cand = [];
    for (const r of roots) {
      if (!r || !r.visible) continue;
      r.traverseVisible((m) => {
        if (!m.isMesh || m.userData.ghost) return;
        const mat = m.material;
        if (!mat || Array.isArray(mat) || !mat.userData || !mat.userData.lrSee || mat.transparent) return;
        if (m.isInstancedMesh) { if (!m.boundingSphere) m.computeBoundingSphere(); sp.copy(m.boundingSphere); }
        else { if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); sp.copy(m.geometry.boundingSphere); }
        sp.applyMatrix4(m.matrixWorld);
        if (!touches(sp, regions)) return;
        // a merged piece (zone3d.js pieceRuns): only its runs that reach the cut, as draw groups on its geometry. Only the
        // twins (a material list) read groups; the piece itself, its shadow and the prepass draw it whole as before.
        const runs = !m.isInstancedMesh && m.geometry.userData.lrRuns;
        if (runs && m.matrixWorld.equals(IDENT)) {
          const gs = m.geometry.groups; gs.length = 0;
          let last = null;
          for (let i = 0; i < runs.length; i += 6) {
            sp.center.set(runs[i + 2], runs[i + 3], runs[i + 4]); sp.radius = runs[i + 5];
            if (!touches(sp, regions)) continue;
            if (last && last.start + last.count === runs[i]) last.count += runs[i + 1];
            else { last = { start: runs[i], count: runs[i + 1], materialIndex: 0 }; gs.push(last); }
          }
          if (!gs.length) return;
          info.runs += gs.length;
        }
        if (m.isInstancedMesh) { const n = instSubset(m, regions); if (!n) return; info.inst += n; }
        cand.push(m);
      });
    }
    want.clear();
    for (const m of cand) {
      const k = keyOf(m);
      if (!warm.has(k)) { if (!warming.has(k)) warmUp(k, m); want.set(m.material, false); }
      else if (!want.has(m.material)) want.set(m.material, true);
    }
    softNext.clear();
    for (const [mat, ok] of want) if (ok) softNext.add(mat);
    for (const mat of softNow) if (!softNext.has(mat)) softUniform(mat).value = 0;
    softNow.clear();
    for (const mat of softNext) { softUniform(mat).value = 1; softNow.add(mat); }
    for (const m of cand) {
      if (!softNow.has(m.material)) continue;
      for (const p of pairOf(m)) { root.add(p); shown.push(p); }
    }
    info.cand = cand.length; info.ghosts = shown.length / 2; info.soft = softNow.size; info.warming = warming.size;
    return info;
  }
  /** Back to the dither everywhere and no ghosts (a zone change, the renderer shutting down). */
  function reset() { hideAll(); softOff(); }
  return { frame, reset, info, root };
}
