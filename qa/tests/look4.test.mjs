// look4 (2026-12-02): the look critic's horizon-camera items (D:\LQOnline\rc\look\rescore.md rows 19 to 22, Top 10
// items 1 and 8).
//   1. the see-through fades as smooth alpha, not a Bayer screen door: a material's thinned fragments leave the opaque
//      pass (cutaway.js SOFT_DISCARD) and see_ghost.js draws them again as depth-then-colour panes at alpha lrC, only for
//      the pieces (merged runs, instances) whose bounds reach the places the shader can thin anything; until a
//      material's twins are compiled it keeps the dither, so nothing ever vanishes
//   2. the map edge: cliff and crag rocks are a pale, per-rock varied stone (no black slab fence), and outdoors the
//      apron rises past the edge into low hills that run out into the fog (zone3d.js apronGeometry)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert, eq } from './_helpers.mjs';
import { GHOST_END, SEE_DISCARD, SOFT_DISCARD, softUniform } from '../../src/render3d/cutaway.js';
import { createSeeGhost, ghostFragment, GHOST_ORDER, seeRegions, touches } from '../../src/render3d/see_ghost.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

/** A do-nothing canvas for the code-built textures (as lazy3d.test.mjs: textures.js paints at import time). */
function stubDocument() {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document'), prev = globalThis.document;
  const fn = () => ctx;
  const ctx = new Proxy(fn, {
    get: (t, k) => (k === 'data' ? new Uint8ClampedArray(4 * 512 * 512) : k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : ctx),
    set: () => true,
    apply: () => ctx,
  });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => ctx, toDataURL: () => '' }) };
  return () => { if (had) globalThis.document = prev; else delete globalThis.document; };
}
async function withZone3d(fn) {
  const undo = stubDocument();
  try { return await fn(await import('../../src/render3d/zone3d.js')); } finally { undo(); }
}
// zone3d.js pulls a large module graph: load it once here, outside any one test's time ceiling
const Z = await withZone3d(async (z) => z);

// the SEE uniforms as renderer3d.js sets them (a plain copy, so the tests never touch the live ones)
function see({ cam = [0, 9, 12], focus = [0, 1, 0], R = 3.2, focus2 = null, R2 = 0, nearR = 0 } = {}) {
  const V = (a) => new THREE.Vector3(...a);
  return { uCam: { value: V(cam) }, uFocus: { value: V(focus) }, uSeeR: { value: R }, uFocus2: { value: V(focus2 || [0, 0, 0]) }, uSeeR2: { value: R2 }, uNearR: { value: nearR } };
}
// JS twin of zone3d.js lrCover (the cone to the hero): the coverage of a point P
function lrCover(P, F, R, cam) {
  if (R <= 0) return 1;
  const d = F.clone().sub(cam), L = d.length(), n = d.divideScalar(L), t = P.clone().sub(cam).dot(n);
  if (t <= 0 || t > L - 0.45) return 1;
  const sm = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  const Rt = R * sm(0.2, 0.75, t / L);
  const dist = P.clone().sub(cam.clone().addScaledVector(n, t)).length();
  return 0.25 + 0.75 * sm(Rt * 0.55, Rt, dist);
}
const ball = (x, y, z, r = 0) => new THREE.Sphere(new THREE.Vector3(x, y, z), r);

export const tests = [
  {
    name: 'look4 soft cutaway: the see-through shader keeps the dither line, adds the soft drop before it and the ghost marker after',
    fn() {
      const z = src('src/render3d/zone3d.js'), l = src('src/render3d/lod_kit.js');
      assert(z.includes(SEE_DISCARD), 'the dither line (the fallback, and the line lod_kit.js twins strip)');
      assert(z.includes(SOFT_DISCARD), 'the soft drop');
      assert(z.indexOf(SOFT_DISCARD) < z.indexOf(SEE_DISCARD), 'the soft drop comes first, so the dither never fires on a soft material');
      assert(z.includes('lrGA = lrC;') && z.includes('${GHOST_END}'), 'the coverage kept for the ghost, the marker after the block');
      assert(z.includes('sh.uniforms.uSeeSoft = soft;') && z.indexOf('sh.uniforms.uSeeSoft = soft;') < z.indexOf("if (sh.vertexShader.includes('vLrW')) return;"),
        'the material\'s own switch is set before the clone guard (a tinted clone of a patched kit material gets its own)');
      assert(/replace\(SEE_DISCARD, ''\)\.replace\(SOFT_DISCARD, ''\)/.test(l), 'the prepass twins strip both drops (no discard left in the real pass)');
      const m = new THREE.MeshStandardMaterial();
      eq(softUniform(m), softUniform(m), 'one switch per material'); eq(softUniform(m).value, 0, 'off (dither) until its ghost is ready');
    },
  },
  {
    name: 'look4 soft cutaway: the twins strip both drops; the colour twin fades by lrGA after the alpha test, the depth twin stops early',
    fn() {
      const frag = `void main() {\n#include <clipping_planes_fragment>\nfloat lrGA = 1.0; { float lrC = 0.5; lrGA = lrC;\n${SOFT_DISCARD}\n${SEE_DISCARD}\n}\n${GHOST_END}\n#include <map_fragment>\n#include <alphatest_fragment>\n#include <opaque_fragment>\n}`;
      const c = ghostFragment(frag), d = ghostFragment(frag, { depth: true }), da = ghostFragment(frag, { depth: true, alphaTest: true });
      for (const f of [c, d, da]) {
        assert(!f.includes(SOFT_DISCARD) && !f.includes(SEE_DISCARD) && !f.includes(GHOST_END), 'drops and marker gone');
        assert(f.includes('if (lrGA >= 0.999 || lrGA < 0.004) discard;'), 'only the thinned fragments are drawn again');
      }
      assert(/#include <alphatest_fragment>\n\tdiffuseColor\.a \*= lrGA;/.test(c), 'colour: alpha = coverage, after the leaves\' alpha cut');
      assert(d.indexOf('gl_FragColor = vec4(0.0); return;') < d.indexOf('#include <map_fragment>'), 'depth: no texture, no lighting');
      assert(da.indexOf('gl_FragColor = vec4(0.0); return;') > da.indexOf('#include <alphatest_fragment>'), 'depth of an alpha cut: after its cut');
    },
  },
  {
    name: 'look4 soft cutaway: the bounds test reaches every point the cone, the lens or a cut roof can thin (a superset)',
    fn() {
      const S = see({ nearR: 5 });
      const R = seeRegions(S, [{ x0: 20, z0: 20, w: 6, d: 5, top: 7, k: 1 }, { x0: 40, z0: 40, w: 6, d: 5, top: 7, k: 0 }], 1.3);
      eq(R.length, 3, 'the hero cone, the lens, the one cut roof (not the solid one)');
      const cam = S.uCam.value, F = S.uFocus.value;
      let thin = 0;
      for (let i = 0; i < 4000; i++) {
        const P = new THREE.Vector3((Math.sin(i * 12.9898) * 43758.5453 % 1) * 8, 0.3 + Math.abs(Math.sin(i * 78.233) * 9631.1 % 1) * 9, Math.abs(Math.sin(i * 39.425) * 1234.5 % 1) * 14);
        if (lrCover(P, F, S.uSeeR.value, cam) < 0.999) { thin++; assert(touches(ball(P.x, P.y, P.z), R), `a thinned point left out: ${P.toArray()}`); }
      }
      assert(thin > 100, `the sample hits the cone (${thin})`);
      assert(touches(ball(cam.x + 3, cam.y, cam.z), R), 'inside the lens sphere');
      assert(touches(ball(23, 4, 22), R), 'inside the cut roof\'s box');
      assert(!touches(ball(43, 4, 42), R), 'not a roof that is solid');
      assert(!touches(ball(0, 1, -30, 2), R), 'not 30 m beyond the hero');
      eq(seeRegions(see({ R: 0, nearR: 0 })).length, 0, 'photo mode (no cone, no lens): nothing to draw');
    },
  },
  {
    name: 'look4 soft cutaway: a material goes soft only once its twins compiled; then only the pieces near the cut get depth and colour panes',
    async fn() {
      const scene = new THREE.Scene();
      const zone = new THREE.Group(); zone.name = 'zone:test'; scene.add(zone);
      const mat = new THREE.MeshStandardMaterial(); mat.userData.lrSee = true;
      const near = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), mat); near.position.set(0, 1.5, 6);
      const far = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), mat); far.position.set(30, 1.5, -30);
      const other = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), new THREE.MeshStandardMaterial()); other.position.copy(near.position);   // never patched
      zone.add(near, far, other); scene.updateMatrixWorld(true);
      let compiles = 0, release = null;
      const gate = new Promise((r) => { release = r; });
      const g = createSeeGhost(scene, { precompile: () => { compiles++; return gate; } });
      const S = see();
      let info = g.frame({ roots: [zone], see: S });
      await Promise.resolve();
      eq(info.cand, 1, 'one piece reaches the cone'); eq(compiles, 1, 'its twins compile in the background');
      eq(softUniform(mat).value, 0, 'meanwhile the dither'); eq(g.root.children.length, 0, 'and no panes');
      release(); await gate; await new Promise((r) => setTimeout(r, 0));
      info = g.frame({ roots: [zone], see: S });
      eq(softUniform(mat).value, 1, 'soft now'); eq(info.ghosts, 1);
      const [d, c] = g.root.children;
      eq(d.renderOrder, GHOST_ORDER); eq(c.renderOrder, GHOST_ORDER + 1, 'depth first, then colour');
      assert(d.material.colorWrite === false && d.material.depthWrite === true, 'the depth twin');
      assert(c.material.transparent && c.material.depthWrite === false && c.material.depthFunc === THREE.LessEqualDepth, 'the colour twin');
      eq(d.castShadow, false, 'no shadows'); assert(d.geometry === near.geometry && d.matrixWorld.equals(near.matrixWorld), 'on the piece');
      info = g.frame({ on: false, roots: [zone], see: S });
      eq(softUniform(mat).value, 0, '?seefade=dither: back to the dither'); eq(g.root.children.length, 0);
    },
  },
  {
    name: 'look4 soft cutaway: a merged piece draws only its runs near the cut; an instanced chunk only its instances near it',
    async fn() {
      const scene = new THREE.Scene();
      const zone = new THREE.Group(); zone.name = 'zone:test'; scene.add(zone);
      const mat = new THREE.MeshStandardMaterial(); mat.userData.lrSee = true;
      const { pieceRuns } = Z;
      // three 1 m boxes merged: one at the hero's cone, two 20 m off (all separate runs)
      const at = (x, z) => { const b = new THREE.BoxGeometry(1, 3, 1).toNonIndexed(); b.translate(x, 1.5, z); b.computeBoundingBox(); return b; };
      const parts = [at(30, 0), at(0, 6), at(-30, 0)];
      const runs = pieceRuns(parts);
      eq(runs.length / 6, 3, 'three runs (each over 8 m from the next)');
      eq(runs[6], parts[0].attributes.position.count, 'runs follow the vertex order');
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(parts.reduce((n, p) => n + p.attributes.position.array.length, 0)); let o = 0;
      for (const p of parts) { pos.set(p.attributes.position.array, o); o += p.attributes.position.array.length; }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.computeBoundingSphere();
      geo.userData.lrRuns = runs;
      const merged = new THREE.Mesh(geo, mat);
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 2, 1), mat, 4);
      [[0, 1, 5], [40, 1, 0], [0, 1, 4], [-40, 1, 0]].forEach(([x, y, z], i) => im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y, z)));
      im.setColorAt(0, new THREE.Color(1, 0, 0)); im.setColorAt(2, new THREE.Color(0, 0, 1));
      im.computeBoundingSphere();
      zone.add(merged, im); scene.updateMatrixWorld(true);
      const g = createSeeGhost(scene, { precompile: () => Promise.resolve() });
      const S = see();
      g.frame({ roots: [zone], see: S }); await new Promise((r) => setTimeout(r, 0));
      const info = g.frame({ roots: [zone], see: S });
      eq(info.cand, 2);
      eq(geo.groups.length, 1, 'one draw group'); eq(geo.groups[0].start, runs[6]); eq(geo.groups[0].count, runs[7], 'the middle run only');
      const pm = g.root.children.find((p) => !p.isInstancedMesh);
      assert(Array.isArray(pm.material), 'the twin reads the groups (a material list); the piece itself draws whole');
      const pi = g.root.children.find((p) => p.isInstancedMesh);
      eq(pi.count, 2, 'two of the four instances');
      assert(pi.instanceMatrix !== im.instanceMatrix && pi.instanceMatrix.array[14] === 5 && pi.instanceMatrix.array[16 + 14] === 4, 'their own matrices, in order');
      eq(pi.instanceColor.array[0], 1, 'colours follow'); eq(pi.instanceColor.array[3 + 2], 1);
    },
  },
  {
    name: 'look4 map edge: cliff, crag and ledge rocks are a pale tint with a per-rock colour and width (no black slab fence)',
    async fn() {
      const z = src('src/render3d/zone3d.js');
      assert(!z.includes("tint: fake ? '#b4a890' : '#9a9286'") && !z.includes("{ tint: '#8e877c' }"), 'the old dark tints are gone');
      assert(z.includes('{ tint: ROCK_TINT, col: rockJit(x, y).c }'), 'faces: the pale tint and a per-rock colour');
      assert(z.includes('if (v.cols) {') && z.includes('im.setColorAt(i, c || w)'), 'the batcher writes instance colours (no extra draw calls)');
      await (async ({ rockJit }) => {
        const seen = new Set();
        for (let x = 0; x < 12; x++) {
          const a = rockJit(x, 3), b = rockJit(x, 3);
          assert(a.c.equals(b.c) && a.s === b.s, 'the same rock every build');
          assert(a.s >= 0.86 && a.s <= 1.06, 'width within the tile rule (never wider than today\'s)');
          const L = (a.c.r + a.c.g + a.c.b) / 3;
          assert(L > 0.55 && L < 1.4, `brightness ${L} (linear; the old tint was about 0.3)`);
          seen.add(a.c.getHexString());
        }
        assert(seen.size >= 8, `neighbours differ (${seen.size} of 12)`);
      })(Z);
    },
  },
  {
    name: 'look4 map edge: the apron is flat under the map and rises outside it into hills past the fog, but not out of water',
    async fn() {
      await (async ({ apronGeometry, APRON_E }) => {
        const W = 60, H = 40;
        const g = apronGeometry(W, H, { hills: true });
        const p = g.attributes.position;
        let inside = 0, maxOut = 0, maxNear = 0, minX = 0, maxX = 0;
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i), y = p.getY(i), zz = p.getZ(i);
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          const d = Math.hypot(Math.max(-x, 0, x - W), Math.max(-zz, 0, zz - H));
          if (d === 0) { inside++; assert(Math.abs(y + 0.03) < 1e-6, 'flat just under the map ground'); }
          if (d > 0 && d <= 6) maxNear = Math.max(maxNear, y);
          if (d >= 140) maxOut = Math.max(maxOut, y);
        }
        assert(inside >= 15, 'the map rectangle is covered');
        assert(maxNear < 0.05, `the first metres past the edge stay level (${maxNear.toFixed(2)})`);
        assert(maxOut > 8 && maxOut < 60, `hills out past the edge (${maxOut.toFixed(1)} m)`);
        assert(-minX >= 220 && maxX - W >= 220, 'out past the horizon camera\'s far fog (220 m)'); eq(-minX, APRON_E);
        const wet = apronGeometry(W, H, { hills: true, wetAt: () => 1 }).attributes.position;
        let maxWet = -1; for (let i = 0; i < wet.count; i++) maxWet = Math.max(maxWet, wet.getY(i));
        assert(Math.abs(maxWet + 0.03) < 1e-6, 'water at the edge: no hills');
        const flat = apronGeometry(W, H, { hills: false }).attributes.position;
        let fmax = -1, fmin = 0; for (let i = 0; i < flat.count; i++) { fmax = Math.max(fmax, flat.getY(i)); fmin = Math.min(fmin, flat.getX(i)); }
        assert(Math.abs(fmax + 0.03) < 1e-6, 'underground: today\'s flat sheet'); eq(fmin, -80, 'and its 80 m');
      })(Z);
      const z = src('src/render3d/zone3d.js');
      assert(z.includes('const hills = !place && !roots;'), 'hills outdoors only (not in a dungeon or under the roots)');
    },
  },
  {
    name: 'look4: the renderer runs the ghost pass (horizon camera only) after the cutaway is set, and the desktop default camera is unchanged',
    fn() {
      const r = src('src/render3d/renderer3d.js');
      assert(r.includes("const ghostOn = seeFade === 'soft' || (seeFade !== 'dither' && !!hpose);") && r.includes('seeGhost.frame({ on: ghostOn,'), 'the panes in the horizon camera; ?seefade=dither / soft switch them');
      const a = r.indexOf('cutBuildings(snap, view'), b = r.indexOf('seeGhost.frame({'), c = r.indexOf('composer.render();\n    else renderer.render(scene, camera);');
      assert(a > 0 && b > a && c > b, 'after the building fades, before the frame is drawn');
      // first load unchanged: see_ghost.js is not in the static import graph, only a dynamic import outside a photo (title)
      assert(!/^import [^\n]*see_ghost\.js/m.test(r), 'no static import of see_ghost.js');
      assert(r.includes("if (ghostOn && !photoClean && !seeGhostP) seeGhostP = import('./see_ghost.js')"), 'loaded on demand, never for the title square');
      const staticGraph = new Set(), walk = (f) => {
        if (staticGraph.has(f)) return; staticGraph.add(f);
        for (const m of src(f).matchAll(/^import [^'"]*['"](\.{1,2}\/[^'"]+)['"]/gm)) walk(path.posix.join(path.posix.dirname(f), m[1]));
      };
      walk('src/main.js'); walk('src/render3d/renderer3d.js');   // main.js loads the 3D renderer (the title's) with import()
      assert(staticGraph.has('src/render3d/zone3d.js') && staticGraph.has('src/render3d/cutaway.js'), 'the walk follows the renderer imports');
      assert(!staticGraph.has('src/render3d/see_ghost.js'), 'see_ghost.js is not in the first load');
      const m = src('src/main.js');
      assert(!m.includes('look4'), 'main.js (the default camera) untouched by this lane');
    },
  },
];
