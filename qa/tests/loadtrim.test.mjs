// Loadtrim lane (2026-11-29): first load back under 7.6 MB and the Courser's tack in one draw per material.
//   - the site build drops animation keys the keys either side already give back: every clip of the shipped animal
//     and UAL files replays within the stated bounds of the original, with the same tracks and durations
//   - a .gltf with its own .bin also ships as one .glb (one request), the loader asks for it, the bytes are the same
//   - byte-identical WebP copies ship once
//   - the mounts' code-built tack, bridle and the hitching rail: one mesh per material and parent, nothing moved
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { GLTFLoader } from '../../src/vendor/three/addons/loaders/GLTFLoader.js';
import { slimGlb, slimGltf, packGlb, isPlainGltf } from '../../tools/build/gltfslim.mjs';
import { createMount, mergeByMaterial } from '../../src/render3d/mount3d.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const A3 = path.join(ROOT, 'assets3d');
const readAb = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const parseGlb = (buf) => new Promise((res, rej) => new GLTFLoader().parse(readAb(buf), '', res, rej));

/** Largest error over every clip: each track sampled at every original key and halfway between keys. */
function clipError(orig, slim) {
  const by = new Map(slim.animations.map((c) => [c.name, c]));
  let rot = 0, pos = 0, keys0 = 0, keys1 = 0;
  const names = orig.animations.map((c) => c.name);
  for (const c0 of orig.animations) {
    const c1 = by.get(c0.name);
    // the load lane's rule 2: a bare clip with an armature-prefixed twin ("Idle" beside "AnimalArmature|Idle") goes
    if (!c1) { assert(names.some((n) => n.endsWith('|' + c0.name)), `clip ${c0.name} kept`); continue; }
    assert(Math.abs(c1.duration - c0.duration) < 1e-6, `${c0.name}: duration ${c1.duration} vs ${c0.duration}`);
    eq(c1.tracks.map((t) => t.name).join(), c0.tracks.map((t) => t.name).join(), `${c0.name}: tracks`);
    c0.tracks.forEach((t0, i) => {
      const t1 = c1.tracks[i], I0 = t0.createInterpolant(), I1 = t1.createInterpolant();
      keys0 += t0.times.length; keys1 += t1.times.length;
      let mx = 0;
      for (const v of t0.values) mx = Math.max(mx, Math.abs(v));
      const ts = [];
      for (let k = 0; k < t0.times.length; k++) { ts.push(t0.times[k]); if (k + 1 < t0.times.length) ts.push((t0.times[k] + t0.times[k + 1]) / 2); }
      for (const t of ts) {
        const a = Array.from(I0.evaluate(t)), b = Array.from(I1.evaluate(t));
        if (t0.ValueTypeName === 'quaternion') {
          // as directions: the files' keys are unit only to about 1e-4 (and rounding moves the length a little), and acos
          // near 1 would read a length change as an angle
          const na = Math.hypot(...a) || 1, nb = Math.hypot(...b) || 1;
          const d = Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]) / (na * nb));
          rot = Math.max(rot, 2 * Math.acos(d));
        } else for (let c = 0; c < a.length; c++) pos = Math.max(pos, Math.abs(a[c] - b[c]) / Math.max(1e-9, mx));
      }
    });
  }
  return { rot, pos, keys0, keys1 };
}

export const tests = [
  {
    name: 'loadtrim: fewer animation keys, every clip plays back within 0.0013 rad and 0.0003 of range (UAL, Horse, Stag)',
    fn: async () => {
      for (const rel of ['ual/UAL_clips.glb', 'animals/Horse.glb', 'animals/Stag.glb']) {
        const src = fs.readFileSync(path.join(A3, rel));
        const out = slimGlb(src, rel);
        assert(out.stats && out.stats.droppedKeys > 0, `${rel}: keys dropped`);
        const [g0, g1] = await Promise.all([parseGlb(src), parseGlb(out.buf)]);
        const e = clipError(g0, g1);
        // the key rule holds 0.001 rad / 0.0002 of range; step 3's 14 and 16 bit rounding adds a little on top
        assert(e.rot <= 0.0013, `${rel}: rotation error ${e.rot.toFixed(5)} rad`);
        assert(e.pos <= 0.0003, `${rel}: translation error ${e.pos.toFixed(6)} of range`);
        assert(e.keys1 < e.keys0 * 0.8, `${rel}: keys ${e.keys0} -> ${e.keys1}`);
      }
    },
  },
  {
    name: 'loadtrim: a packed .glb carries the slimmed .gltf JSON and buffer byte for byte',
    fn: () => {
      for (const rel of ['nature/Pine_1.gltf', 'village/Roof_RoundTiles_8x12.gltf', 'ubc/Superhero_Male_FullBody.gltf']) {
        const j = JSON.parse(fs.readFileSync(path.join(A3, rel), 'utf8'));
        assert(isPlainGltf(j), `${rel} plain`);
        const bin = fs.readFileSync(path.join(A3, path.dirname(rel), j.buffers[0].uri));
        const r = slimGltf(j, bin, rel);
        const glb = packGlb(r.json, r.bin);
        eq(glb.readUInt32LE(0), 0x46546c67, 'magic');
        eq(glb.readUInt32LE(8), glb.length, 'total length');
        const jl = glb.readUInt32LE(12);
        eq(glb.readUInt32LE(16), 0x4e4f534a, 'JSON chunk');
        const js = JSON.parse(glb.subarray(20, 20 + jl).toString('utf8'));
        eq(js.buffers.length, 1, 'one buffer');
        assert(js.buffers[0].uri === undefined, 'the buffer is the BIN chunk');
        eq(JSON.stringify({ ...js, buffers: null }), JSON.stringify({ ...r.json, buffers: null }), `${rel}: same JSON`);
        const bl = glb.readUInt32LE(20 + jl);
        eq(glb.readUInt32LE(24 + jl), 0x004e4942, 'BIN chunk');
        assert(bl % 4 === 0 && bl >= r.bin.length, 'BIN padded');
        assert(Buffer.compare(glb.subarray(28 + jl, 28 + jl + r.bin.length), r.bin) === 0, `${rel}: same buffer`);
        eq(js.images ? js.images.map((i) => i.uri).join() : '', r.json.images ? r.json.images.map((i) => i.uri).join() : '', 'image URIs unchanged');
      }
    },
  },
  {
    name: 'loadtrim: the built site ships each own-bin .gltf as a .glb the loader asks for, and duplicate WebPs once',
    fn: async () => {
      const { buildSite } = await import('../../tools/build/build_site.mjs');
      const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lr_loadtrim_site_'));
      try {
        let line = '';
        buildSite({ out, check: false, log: (s) => { if (/^SITE_BUILD_DONE:/.test(s)) line = s; } });
        const n = +(/ glb=(\d+)/.exec(line) || [])[1];
        assert(n > 100, `glb count in "${line}"`);
        const code = fs.readFileSync(path.join(out, 'src', 'render3d', 'loader.js'), 'utf8');
        const m = /const GLB_PACKED = (\[[^\]]*\]);/.exec(code);
        assert(m, 'GLB_PACKED filled in the built loader');
        const list = JSON.parse(m[1]);
        eq(list.length, n, 'every packed model is listed');
        for (const rel of list) {
          assert(fs.existsSync(path.join(out, 'assets3d', rel.replace(/\.gltf$/, '.glb'))), `${rel}: .glb shipped`);
          assert(fs.existsSync(path.join(out, 'assets3d', rel)), `${rel}: .gltf still shipped`);
        }
        for (const rel of ['nature/Pine_1.gltf', 'ubc/Superhero_Male_FullBody.gltf', 'village/Roof_RoundTiles_8x12.gltf']) assert(list.includes(rel), `${rel} packed`);
        // the two identical hair normals: one WebP, both names point at it
        const sw = JSON.parse(/const TEX_SWAP = (\{[^}]*\});/.exec(code)[1]);
        eq(sw['tex/T_Hair_1_Normal_png.jpg'], sw['tex/T_Hair_1_Normal.jpg'], 'hair normals share one WebP');
        eq(sw['tex/Bark_TwistedTree_Normal.jpg'] || sw['tex/Bark_TwistedTree_Normal.png'], sw['tex/Bark_DeadTree_Normal.jpg'] || sw['tex/Bark_DeadTree_Normal.png'], 'bark normals share one WebP');
        const webps = fs.readdirSync(path.join(out, 'assets3d', 'tex')).filter((f) => f.endsWith('.webp'));
        eq(new Set(Object.values(sw)).size, webps.length, 'one file per distinct WebP');
      } finally {
        fs.rmSync(out, { recursive: true, force: true });
      }
    },
  },
  {
    name: 'loadtrim: the dev loader asks for the .gltf (GLB_PACKED empty in the repo)',
    fn: () => {
      const src = fs.readFileSync(path.join(ROOT, 'src', 'render3d', 'loader.js'), 'utf8');
      eq(src.split('const GLB_PACKED = [];').length, 2, 'one empty GLB_PACKED marker');
      eq(src.split('const TEX_SWAP = {};').length, 2, 'one empty TEX_SWAP marker');
    },
  },
  {
    name: 'loadtrim: mergeByMaterial keeps every triangle where it was, one mesh per material, unmerged children kept',
    fn: () => {
      const root = new THREE.Group(); root.position.set(1, 2, 3); root.rotation.set(0.3, 0.5, 0.1); root.scale.setScalar(0.7);
      const a = new THREE.MeshStandardMaterial(), b = new THREE.MeshStandardMaterial(), c = new THREE.MeshStandardMaterial();
      const add = (par, geo, mat, x, y, z, r) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(r, r * 2, r * 3); m.castShadow = true; par.add(m); return m; };
      const rim = add(root, new THREE.TorusGeometry(0.1, 0.01, 6, 12), a, 0.4, 0, 0, 0.5);
      for (let i = 0; i < 5; i++) add(rim, new THREE.BoxGeometry(0.01, 0.2, 0.01), a, 0, 0, 0, i * 0.4);
      const lone = add(rim, new THREE.SphereGeometry(0.05, 8, 6), c, 0.05, 0.02, 0, 0.2);     // one of its kind, on a merged parent
      for (let i = 0; i < 4; i++) add(root, new THREE.CylinderGeometry(0.02, 0.03, 0.1, 7), b, i * 0.1, 0.2, 0, i);
      const soup = () => {
        root.updateMatrixWorld(true);
        const by = new Map();
        root.traverse((m) => {
          if (!m.isMesh) return;
          const p = m.geometry.attributes.position, idx = m.geometry.index, v = new THREE.Vector3();
          const arr = by.get(m.material) || []; by.set(m.material, arr);
          for (let k = 0; k < idx.count; k++) { v.fromBufferAttribute(p, idx.getX(k)).applyMatrix4(m.matrixWorld); arr.push(`${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)}`); }
        });
        return new Map([...by].map(([k, arr]) => [k, arr.sort().join(';')]));
      };
      const before = soup();
      const geos = mergeByMaterial(root);
      eq(geos.length, 2, 'two materials merged (a, b)');
      const after = soup();
      for (const mat of [a, b, c]) eq(after.get(mat), before.get(mat), 'same triangles in the same places');
      const meshes = []; root.traverse((m) => { if (m.isMesh) meshes.push(m); });
      eq(meshes.length, 3, 'one mesh for a, one for b, and the lone sphere');
      assert(meshes.includes(lone) && lone.parent === root, 'the lone child moved to root, not lost');
      assert(meshes.every((m) => m.castShadow), 'shadows kept');
    },
  },
  {
    name: 'loadtrim: every mount (Bay Horse, Grey Charger, Stag, Courser) draws its tack with one mesh per material and bone',
    fn: async () => {
      const glb = {};
      for (const f of ['Horse', 'Stag']) glb[`animals/${f}.glb`] = await parseGlb(fs.readFileSync(path.join(A3, 'animals', `${f}.glb`)));
      const L = { gltf: async (u) => glb[u] };
      const { MOUNTS } = await import('../../src/data/mounts.js');
      for (const kind of Object.keys(MOUNTS)) {
        const m = await createMount(L, kind);
        const seen = new Map();
        let code = 0;
        m.o.traverse((x) => {
          if (!x.isMesh || x.isSkinnedMesh || x.parent === m.o) return;       // the reins hang off the root on their own
          code++;
          let bone = x.parent; while (bone && !bone.isBone) bone = bone.parent;
          const k = `${bone ? bone.name : '-'}|${x.material.uuid}`;
          assert(!seen.has(k), `${kind}: two meshes share material and bone ${k}`);
          seen.set(k, true);
        });
        if (kind === 'millrace_courser') assert(code <= 20, `the Courser's code-built meshes: ${code} (86 before the merge)`);
        assert(m.mats.length > 0, 'materials still listed for setOpacity');
        m.dispose();
      }
    },
  },
];
