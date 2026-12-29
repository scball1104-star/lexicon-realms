// scanned lane (2026-12-26, BACKLOG 248): the HD far-view backdrop (src/render3d/backdrop/). The splat loaders read the
// two tiny in-repo test files (assets3d/backdrop/test), the point budget holds, every outdoor zone has a plan in test
// mode and none without assets, the sky cut keeps the land, and with the flag off nothing of it is fetched.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { ZONES } from '../../src/data/maps/index.js';
import { parseSplat, parsePly, encodeSplat, splatBudget, placeSplats, proceduralRidge, depthOrder, createSplatMesh } from '../../src/render3d/backdrop/splat.js';
import { backdropPlan, openSky, ZONE_EDGES, EDGE_KINDS, BACKDROP_ASSETS, splatPlace, classifyEdge } from '../../src/render3d/backdrop/plan.js';
import { skyCutAlpha, testRidge, stripGeometry, seaGeometry, createMatteMaterial } from '../../src/render3d/backdrop/matte.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const bin = (f) => new Uint8Array(fs.readFileSync(path.join(ROOT, f)));
const near = (a, b, e, m) => assert(Math.abs(a - b) <= e, `${m}: ${a} vs ${b}`);
const OUTDOOR = ['world', 'larchhill', 'drovers_reach', 'emberpeak', 'valewyn', 'millrace', 'keepers_terrace', 'lampfall', 'far_margin', 'saffron'];

export const tests = [
  {
    name: 'scanned: the .splat loader reads the tiny test file (8 splats: position, scale, colour, rotation)',
    fn() {
      const s = parseSplat(bin('assets3d/backdrop/test/tiny.splat'));
      eq(s.n, 8, 'count');
      for (let i = 0; i < 8; i++) {
        eq(s.pos[i * 3], i, `x ${i}`); eq(s.pos[i * 3 + 1], 2 * i, `y ${i}`); eq(s.pos[i * 3 + 2], -i, `z ${i}`);
        eq(s.scale[i * 3], 0.5 + i * 0.25, `sx ${i}`); eq(s.scale[i * 3 + 1], 0.25, `sy ${i}`);
        eq(s.rgba[i * 4], i * 30, `r ${i}`); eq(s.rgba[i * 4 + 1], 255 - i * 30, `g ${i}`); eq(s.rgba[i * 4 + 3], 128 + i * 16, `a ${i}`);
        const a = (i * Math.PI) / 8;
        near(s.rot[i * 4], Math.cos(a / 2), 0.02, `qw ${i}`); near(s.rot[i * 4 + 2], Math.sin(a / 2), 0.02, `qy ${i}`);
        near(Math.hypot(...s.rot.subarray(i * 4, i * 4 + 4)), 1, 1e-6, `unit ${i}`);
      }
      let threw = false; try { parseSplat(new Uint8Array(33)); } catch (e) { threw = /whole number/.test(e.message); }
      assert(threw, 'a torn file is refused');
    },
  },
  {
    name: 'scanned: the .ply loader reads the tiny 3DGS test file (SH colour, logit opacity, log scale, rotation)',
    fn() {
      const s = parsePly(bin('assets3d/backdrop/test/tiny.ply'));
      eq(s.n, 6, 'count'); eq(s.kind, 'gaussian', 'kind');
      for (let i = 0; i < 6; i++) {
        eq(s.pos[i * 3], i * 10, `x ${i}`); eq(s.pos[i * 3 + 2], -20 - i, `z ${i}`);
        near(s.rgba[i * 4], (i / 5) * 255, 1, `r ${i}`); near(s.rgba[i * 4 + 1], 127.5, 1, `g ${i}`);
        near(s.rgba[i * 4 + 3], 204, 1, `opacity ${i}`);
        near(s.scale[i * 3], 2, 1e-5, `sx ${i}`); near(s.scale[i * 3 + 1], 1, 1e-5, `sy ${i}`); near(s.scale[i * 3 + 2], 0.5, 1e-5, `sz ${i}`);
        eq(s.rot[i * 4], 1, `qw ${i}`);
      }
      // a plain coloured point cloud (photogrammetry) reads as round splats with no size of their own
      const head = 'ply\nformat binary_little_endian 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n';
      const body = new Uint8Array(2 * 15), dv = new DataView(body.buffer);
      for (let i = 0; i < 2; i++) { dv.setFloat32(i * 15, i + 1, true); dv.setFloat32(i * 15 + 4, 0, true); dv.setFloat32(i * 15 + 8, 3, true); body.set([10, 20, 30], i * 15 + 12); }
      const pc = parsePly(new Uint8Array([...new TextEncoder().encode(head), ...body]));
      eq(pc.kind, 'points'); eq(pc.n, 2); eq(pc.pos[3], 2); eq(pc.rgba[1], 20); eq(pc.scale[0], -1, 'no size of its own');
      const w = placeSplats(pc, { pointSize: 2 });
      near(w.cov[0], 4, 1e-6, 'round, 2 m'); near(w.cov[1], 0, 1e-6, 'round');
      let threw = false; try { parsePly(new TextEncoder().encode('ply\nformat ascii 1.0\nelement vertex 0\nend_header\n')); } catch (e) { threw = /binary_little_endian/.test(e.message); }
      assert(threw, 'ascii ply is refused with a reason');
    },
  },
  {
    name: 'scanned: the procedural test ridge goes through .splat bytes and back (the game path), and the point budget holds',
    fn() {
      const r = proceduralRidge({ n: 1000, seed: 3 });
      const back = parseSplat(encodeSplat(r));
      eq(back.n, 1000);
      for (let i = 0; i < 1000; i += 37) {
        eq(back.pos[i * 3 + 1], r.pos[i * 3 + 1], `y ${i}`);
        for (let k = 0; k < 4; k++) near(back.rot[i * 4 + k], r.rot[i * 4 + k], 0.02, `q ${i}.${k}`);
      }
      const b = splatBudget(back, 300);
      eq(b.n, 300, 'budget: 300 kept');
      eq(splatBudget(back, 5000), back, 'under the budget: the same scene');
      // the kept ones are the weightiest (opacity x largest face)
      const wt = (s, i) => (s.rgba[i * 4 + 3] / 255) * Math.max(s.scale[i * 3] * s.scale[i * 3 + 1], s.scale[i * 3 + 1] * s.scale[i * 3 + 2], s.scale[i * 3] * s.scale[i * 3 + 2]);
      const all = Array.from({ length: back.n }, (_, i) => wt(back, i)).sort((x, y) => y - x);
      const kept = Array.from({ length: b.n }, (_, i) => wt(b, i)).sort((x, y) => y - x);
      near(kept[kept.length - 1], all[299], 1e-6, 'the lightest kept is the 300th weightiest');
      // the draw holds it too: one instanced call of exactly the budget
      const sm = createSplatMesh(THREE, placeSplats(b, { at: [0, 0, -400] }), { uBdZ: { value: 0.9998 } });
      eq(sm.mesh.geometry.instanceCount, 300, 'instances = budget');
      eq(sm.mesh.material.depthWrite, false, 'no depth write'); eq(sm.mesh.material.transparent, true, 'see-through pass');
      assert(/uBdZ/.test(sm.mesh.material.vertexShader), 'pushed to the back of the depth range');
      sm.dispose();
    },
  },
  {
    name: 'scanned: placeSplats builds the world covariance (turn, scale, y flip) and depthOrder sorts back to front',
    fn() {
      const s = { n: 1, pos: new Float32Array([1, 2, 3]), scale: new Float32Array([2, 1, 0.5]), rot: new Float32Array([1, 0, 0, 0]), rgba: new Uint8Array([1, 2, 3, 4]) };
      const w = placeSplats(s, { at: [10, 0, 0], rotY: Math.PI / 2, scale: 2 });
      // Ry(90) * 2: x -> -z, z -> x; the 2 m axis now lies along z (sigma 4 m), the 0.5 m one along x (sigma 1 m)
      near(w.pos[0], 10 + 2 * 3, 1e-5, 'x'); near(w.pos[1], 4, 1e-5, 'y'); near(w.pos[2], -2 * 1, 1e-5, 'z');
      near(w.cov[0], 1, 1e-5, 'xx'); near(w.cov[3], 4, 1e-5, 'yy'); near(w.cov[5], 16, 1e-5, 'zz'); near(w.cov[2], 0, 1e-5, 'xz');
      const f = placeSplats(s, { flipY: true });
      near(f.pos[1], -2, 1e-6, 'flipped y'); near(f.cov[3], 1, 1e-6, 'still positive');
      const pos = new Float32Array([0, 0, -5, 0, 0, -50, 0, 0, -20]), out = new Float32Array(3);
      depthOrder(pos, 3, [0, 0, 0], [0, 0, -1], out, new Float32Array(3), new Uint32Array(65536));
      eq(Array.from(out).join(), '1,2,0', 'far first');
    },
  },
  {
    name: 'scanned: every outdoor zone has a test plan past its edges; places, the cavern and the Hollow have none; no zone draws without assets',
    fn() {
      for (const id of OUTDOOR) {
        const z = ZONES[id];
        assert(z && openSky(z), `${id} is under an open sky`);
        if (!BACKDROP_ASSETS[id]) eq(backdropPlan(z, 'auto'), null, `${id}: nothing without assets`);
        const p = backdropPlan(z, 'test');
        assert(p && p.layers.length >= 4 && p.splats.length === 1, `${id}: test layers and one splat ridge`);
        for (let i = 1; i < p.layers.length; i++) assert(p.layers[i - 1].dist >= p.layers[i].dist, `${id}: far first`);
        for (const L of p.layers) if (L.type === 'matte') assert(L.dist >= 200 && L.height > 0, `${id}: ${L.kind} stands past the fogged apron (${L.dist} m)`);
        const sp = splatPlace(p.rect, p.splats[0]);
        const out = sp.at[0] < 0 || sp.at[0] > z.w || sp.at[2] < 0 || sp.at[2] > z.h;
        assert(out, `${id}: the splat ridge stands outside the zone`);
        eq(backdropPlan(z, 'off'), null, `${id}: bd=off`);
        const m = backdropPlan(z, 'matte'), s = backdropPlan(z, 'splat');
        eq(m.splats.length, 0, `${id}: matte only`); eq(s.layers.length, 0, `${id}: splat only`);
      }
      eq(backdropPlan(ZONES.far_margin, 'test').layers.filter((L) => L.edge === 'n').length, 0, 'the Far Margin north stays the blank sheet');
      assert(backdropPlan(ZONES.far_margin, 'test').layers.some((L) => L.edge === 'e' && L.type === 'sea'), 'the Far Margin east is sea');
      for (const id of ['barrow', 'rootbound', 'hollow', 'larch_mine', 'sealed_stacks']) eq(backdropPlan(ZONES[id], 'test'), null, `${id}: no backdrop`);
      for (const id of Object.keys(ZONE_EDGES)) assert(ZONES[id], `ZONE_EDGES names a real zone: ${id}`);
      for (const row of Object.values(ZONE_EDGES)) for (const e of ['n', 's', 'e', 'w']) assert(EDGE_KINDS[row[e]], `known kind ${row[e]}`);
      eq(classifyEdge(ZONES.far_margin, 'e'), 'sea', 'read off the tiles: the Far Margin east is water');
    },
  },
  {
    name: 'scanned: the sky cut clears the sky down to the first land in each column and keeps sky-coloured water below it',
    fn() {
      const w = 8, h = 10, d = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, land = y >= 4 + (x % 3);
        const c = land ? [70, 90, 50] : [150 + y * 3, 180 + y * 2, 230];   // a sky that brightens down to the horizon
        if (land && y === 8) c.splice(0, 3, 155, 185, 230);              // a lake the colour of the sky, under the land line
        d.set([...c, 255], i);
      }
      const a = skyCutAlpha(d, w, h);
      for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) {
        const land = y >= 4 + (x % 3);
        if (land) eq(a[y * w + x], 255, `land solid ${x},${y}`); else eq(a[y * w + x], 0, `sky clear ${x},${y}`);
      }
    },
  },
  {
    name: 'scanned: the test mattes tile without a seam, the strips stand outside the zone, the shaders push to the back',
    fn() {
      for (const k of ['mountains', 'hills', 'forest', 'moor', 'dunes', 'headland']) near(testRidge(k, 5, 0, 2048), testRidge(k, 5, 2048, 2048), 1e-6, `${k} seamless`);
      const rect = { x0: 0, z0: 0, x1: 296, z1: 196 };
      for (const e of ['n', 's', 'e', 'w']) {
        const g = stripGeometry(THREE, e, rect, { dist: 250, height: 100 }), p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i), z = p.getZ(i);
          assert(x <= -250 + 1e-3 || x >= 546 - 1e-3 || z <= -250 + 1e-3 || z >= 446 - 1e-3, `${e}: vertex ${i} outside by 250 m (${x}, ${z})`);
        }
        const sg = seaGeometry(THREE, e, rect, { dist: 20, far: 4000 }); assert(sg.attributes.position.count === 4, 'sea quad');
      }
      const m = createMatteMaterial(THREE, new THREE.Texture(), { uBdZ: { value: 0.9998 } });
      assert(m.transparent && !m.depthWrite && m.depthTest, 'see-through, no depth write, depth tested');
      assert(/gl_Position\.z = uBdZ \* gl_Position\.w/.test(m.vertexShader), 'at the back of the depth range');
    },
  },
  {
    name: 'scanned: flag off nothing of the backdrop is fetched (no static import), and the renderer asks for it only behind gfxHD()',
    fn() {
      const seen = new Set(), todo = ['src/main.js', 'src/render3d/renderer3d.js'];
      while (todo.length) {
        const f = todo.pop();
        if (seen.has(f)) continue;
        seen.add(f);
        const s = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        for (const m of s.matchAll(/^\s*(?:import|export)\s[^'";]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|^\s*import\s*['"](\.{1,2}\/[^'"]+)['"]/gm)) {
          const to = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1] || m[2]));
          if (to.endsWith('.js')) todo.push(to);
        }
      }
      assert(seen.size > 100, `the walk found the game (${seen.size})`);
      eq([...seen].filter((f) => f.includes('/backdrop/')).join(), '', 'no static import of the backdrop');
      const r = read('src/render3d/renderer3d.js').split('\n');
      const dyn = r.filter((l) => /import\('\.\/backdrop\//.test(l));
      eq(dyn.length, 1, 'one dynamic import');
      assert(/if \(gfxHD\(\) && !low && skyKit && skyKit\.tier === 'full'\)/.test(dyn[0]), 'behind the HD flag, desktop and the full sky');
      const calls = r.filter((l) => /backdrop\.frame\(/.test(l));
      eq(calls.length, 1); assert(/if \(backdrop\)/.test(calls[0]), 'the frame call is guarded');
      for (const f of ['src/render3d/backdrop/backdrop.js', 'src/render3d/backdrop/splat.js', 'src/render3d/backdrop/matte.js', 'src/render3d/backdrop/plan.js']) assert(!/[\u2014]/.test(read(f)), `${f}: no em dash`);
    },
  },
  {
    name: 'scanned: createBackdrop builds a zone in test mode (stand-in canvas, image and fetch), hides underground and at Effects low, never picks',
    async fn() {
      const prev = { document: globalThis.document, Image: globalThis.Image, fetch: globalThis.fetch };
      const ctx = new Proxy({}, { get: (o, k) => (o[k] !== undefined ? o[k] : k === 'createPattern' ? () => ({ setTransform() {} }) : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
      globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
      globalThis.Image = class { set src(u) { this.naturalWidth = this.width = 64; this.naturalHeight = this.height = 64; setTimeout(() => this.onload && this.onload(), 0); } };
      globalThis.fetch = async (u) => ({ ok: true, arrayBuffer: async () => { const b = fs.readFileSync(path.join(ROOT, u)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } });
      try {
        const { createBackdrop } = await import('../../src/render3d/backdrop/backdrop.js');
        const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#888', 80, 212);
        const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 216); camera.position.set(60, 3, 24); camera.lookAt(60, 3, -100); camera.updateMatrixWorld();
        const hu = { uFog: { value: new THREE.Color(0.6, 0.7, 0.8) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uSky: { value: new THREE.Color(0.5, 0.6, 0.8) }, uGround: { value: new THREE.Color(0.2, 0.2, 0.2) }, uSunDir: { value: new THREE.Vector3(0, 1, 0) } };
        const hills = { name: 'sky:hills', visible: true, material: { uniforms: hu } };
        const kit = { objects: [hills], state: { phase: 'day' } };
        const B = createBackdrop(THREE, scene, { q: new URLSearchParams('bd=test&bdk=budget:5000') });
        const f = (o = {}) => B.frame({ zoneId: 'world', zone: ZONES.world, camera, kit, now: o.now || 0, under: !!o.under, fx: o.fx || null });
        f({ now: 0 });
        for (let i = 0; i < 400 && !B.dev.calls; i++) await new Promise((r) => setTimeout(r, 5));
        assert(B.dev.calls > 0, `built (${JSON.stringify(B.dev)})`);
        f({ now: 0.1 }); f({ now: 2 });
        eq(B.dev.ready, true, 'faded in'); eq(B.group.visible, true, 'shown');
        eq(B.dev.points, 5000, 'the point budget holds in the game path'); eq(B.dev.splats, 1);
        assert(B.dev.loaded.length === 2 && !B.dev.failed.length, `the tiny files fetched: ${B.dev.loaded} / ${B.dev.failed}`);
        assert(B.dev.z > 0.99 && B.dev.z <= 0.99988, `depth near the back, before the far hills (${B.dev.z})`);
        assert(B.dev.sort && B.dev.sort[0].sorts >= 1, 'sorted');
        for (const m of B.group.children) {
          assert(m.renderOrder <= -900, `${m.name}: drawn first of the see-through pass`);
          assert(!m.material.depthWrite && m.material.transparent && m.material.depthTest, `${m.name}: depth tested, no depth write`);
          const hits = []; m.raycast(new THREE.Raycaster(), hits); eq(hits.length, 0, `${m.name}: never picked`);
          eq(m.castShadow || m.receiveShadow, false, `${m.name}: no shadow`);
        }
        const orders = B.group.children.map((m) => m.renderOrder);
        eq(new Set(orders).size, orders.length, 'one draw slot each');
        f({ now: 3, under: true }); eq(B.group.visible, false, 'underground: hidden');
        f({ now: 3, fx: 'low' }); eq(B.group.visible, false, 'Effects low: hidden');
        hills.visible = false; f({ now: 3 }); eq(B.group.visible, false, 'no far hills (sky off): hidden');
        B.dispose();
        eq(scene.children.includes(B.group), false, 'disposed');
      } finally { Object.assign(globalThis, prev); if (!prev.document) delete globalThis.document; if (!prev.Image) delete globalThis.Image; }
    },
  },
];
