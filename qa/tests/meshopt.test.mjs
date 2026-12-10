// Meshopt lane (2026-12-09): the site build packs every .glb it ships with the vendored gltfpack 1.3.0
// (EXT_meshopt_compression; tools/build/build_site.mjs MESHOPT_FLAGS) and the loader decodes it with the three r170
// meshopt_decoder. These tests build the site once and read each packed .glb back next to what main ships for it
// (the slimmed .gltf + .bin the build still writes beside it, or the slimmed .glb):
//   - the vendored files are the pinned ones (sha256), and the loader sets the decoder at its one GLTFLoader
//   - every model: every named object, mesh, material, attribute type, skin (bone names, the 65-bone rig) and animation
//     (names, tracks, durations, playback) the same; positions within 1 mm of the model's size per metre, triangles kept
//   - our own readers on packed files give the same result as on main's: the loader's clip library (UAL + AnimForge),
//     hero assembly (named-node lookups, body mask, merge, dye hooks), the mounts, the animal beasts and humanoid foes
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { GLTFLoader } from '../../src/vendor/three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../../src/vendor/three/addons/libs/meshopt_decoder.module.js';
import { slimGlb } from '../../tools/build/gltfslim.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');

// pinned: gltfpack-1.3.0.tgz sha256 56e6e7c435e347b32980767826ab425fdff2339ba3250c6e900f612460ae9839 (npm, MIT), and
// three@0.170.0 examples/jsm/libs/meshopt_decoder.module.js
const PINNED = {
  'tools/vendor/gltfpack/cli.js': 'c7f3a81fa93a3609847fb75817e4777c339bd5f94963bdbb9aa224a6fdb038ce',
  'tools/vendor/gltfpack/library.js': 'fdeee2ee7b3828939fc6d346b4f6452201e0c9cd0994e0dd743f2a4d86704ee9',
  'tools/vendor/gltfpack/library.wasm': 'ddd1658ec64b95916dc2b8d5ecff906501c178b5aa2df2fbf22eb8ae5422a417',
  'tools/vendor/gltfpack/LICENSE.md': 'f03037ca7bad1e3eb7f4a63fa6084a8baabd5ba30d3c239a9a7f35705d873e26',
  'src/vendor/three/addons/libs/meshopt_decoder.module.js': '01f48524f4bac6141eaba07e94cc36e7ee56f311796fa6117c159842941b0468',
};

/** A canvas 2D context that accepts every call (paint is not checked here; the creature kit test does the same). */
function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : k === 'getImageData' || k === 'createImageData' ? (...a) => ({ data: new Uint8ClampedArray(4 * (a[2] || 1) * (a[3] || 1)), width: a[2] || 1, height: a[3] || 1 }) : k === 'measureText' ? () => ({ width: 1 }) : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}

/** eq for two multi-line summaries: names the first lines that differ. */
function eqLines(b, a, msg) {
  if (a === b) return;
  const x = a.split('\n'), y = b.split('\n');
  const d = [];
  for (let i = 0; i < Math.max(x.length, y.length) && d.length < 4; i++) if (x[i] !== y[i]) d.push(`line ${i}: main ${x[i]} | packed ${y[i]}`);
  throw new Error(`${msg}: ${d.join(' ;; ')}`);
}
function readGlb(b) {
  let o = 12, json = null, bin = null;
  while (o < b.length) { const L = b.readUInt32LE(o), T = b.readUInt32LE(o + 4); const body = b.subarray(o + 8, o + 8 + L); if (T === 0x4e4f534a) json = JSON.parse(body.toString('utf8')); else if (T === 0x004e4942) bin = body; o += 8 + L; }
  return { json, bin };
}
/** Parse a glTF (JSON + its buffer) headless: textures left out (node has no image decoder), everything else as the game. */
function parse(json, bin) {
  const j = JSON.parse(JSON.stringify(json));
  delete j.images; delete j.textures; delete j.samplers;
  for (const m of j.materials || []) {
    for (const k of Object.keys(m)) if (/Texture$/.test(k)) delete m[k];
    if (m.pbrMetallicRoughness) for (const k of Object.keys(m.pbrMetallicRoughness)) if (/Texture$/.test(k)) delete m.pbrMetallicRoughness[k];
    if (m.extensions) for (const e of Object.values(m.extensions)) for (const k of Object.keys(e)) if (/Texture$/.test(k)) delete e[k];
  }
  if (j.buffers[0].uri) delete j.buffers[0].uri;
  let js = Buffer.from(JSON.stringify(j), 'utf8');
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  const bp = (4 - (bin.length % 4)) % 4, b = bp ? Buffer.concat([bin, Buffer.alloc(bp)]) : bin;
  const h = Buffer.alloc(28);
  h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + b.length, 8);
  h.writeUInt32LE(js.length, 12); h.writeUInt32LE(0x4e4f534a, 16);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(b.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  const glb = Buffer.concat([h.subarray(0, 20), js, bh, b]);
  const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder);
  return new Promise((res, rej) => l.parse(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '', res, rej));
}

// ---- one site build, shared by the tests below ----
let SITE = null;
async function site() {
  if (SITE) return SITE;
  const { buildSite } = await import('../../tools/build/build_site.mjs');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lr_meshopt_site_'));
  let line = '';
  const r = buildSite({ out, check: false, log: (s) => { if (/^SITE_BUILD_DONE:/.test(s)) line = s; } });
  const code = fs.readFileSync(path.join(out, 'src', 'render3d', 'loader.js'), 'utf8');
  const packed = JSON.parse(/const GLB_PACKED = (\[[^\]]*\]);/.exec(code)[1]);
  const glbs = fs.readdirSync(path.join(ROOT, 'assets3d'), { recursive: true }).map((p) => p.replace(/\\/g, '/')).filter((p) => p.endsWith('.glb') && !p.startsWith('_build/'));
  // rel (the name the game asks for) -> { packed: () => gltf, main: () => gltf } ; main = what main ships for it
  const pairs = new Map();
  for (const rel of packed) pairs.set(rel, {
    packed: () => { const { json, bin } = readGlb(fs.readFileSync(path.join(out, 'assets3d', rel.replace(/\.gltf$/, '.glb')))); return parse(json, bin); },
    main: () => { const j = JSON.parse(fs.readFileSync(path.join(out, 'assets3d', rel), 'utf8')); return parse(j, fs.readFileSync(path.join(out, 'assets3d', path.posix.dirname(rel), decodeURIComponent(j.buffers[0].uri)))); },
  });
  for (const rel of glbs) pairs.set(rel, {
    packed: () => { const { json, bin } = readGlb(fs.readFileSync(path.join(out, 'assets3d', rel))); return parse(json, bin); },
    main: () => { const { json, bin } = readGlb(slimGlb(fs.readFileSync(path.join(ROOT, 'assets3d', rel)), rel).buf); return parse(json, bin); },
  });
  const loaderOf = (kind) => {
    const cache = new Map();
    const gltf = (rel) => { if (!cache.has(rel)) { const p = pairs.get(rel); assert(p, `${rel}: not a shipped model`); cache.set(rel, p[kind]()); } return cache.get(rel); };
    let clipsP = null;
    const clips = () => clipsP || (clipsP = gltf('ual/UAL_clips.glb').then(async (g) => {
      const { decodeClips } = await import('../../src/render3d/anim_clips.js');
      let pel = null; g.scene.traverse((b) => { if (b.name === 'pelvis') pel = b; });
      const m = new Map(g.animations.map((c) => [c.name, c]));
      m.pelvisLen = pel ? pel.position.length() : 1;
      const J = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets3d', 'anim', 'lr_clips.json'), 'utf8'));
      for (const [k, c] of decodeClips(THREE, J, m.pelvisLen)) if (!m.has(k)) m.set(k, c);
      return m;
    }));
    return { gltf, clips, tex: async () => new THREE.Texture(), progress: { done: 0, total: 0, failed: [] }, shared: new Map() };
  };
  SITE = { out, line, r, pairs, loaderOf, dispose: () => fs.rmSync(out, { recursive: true, force: true }) };
  process.on('exit', () => { try { SITE.dispose(); } catch { /* gone */ } });
  return SITE;
}

/** A material as the renderer sees it (alpha test, sides, blending, colours, PBR numbers, vertex colours). */
const matSig = (x) => `${x.name}{a${x.alphaTest} t${x.transparent} o${x.opacity} s${x.side} vc${x.vertexColors} c${x.color ? x.color.getHexString() : ''} e${x.emissive ? x.emissive.getHexString() : ''} r${x.roughness} m${x.metalness} ${x.type}}`;
/** Every named object, mesh, material, attribute, skin and clip of a loaded glTF, as a comparable summary. */
function summary(g) {
  g.scene.updateMatrixWorld(true);
  const names = [], meshes = [];
  g.scene.traverse((o) => { if (o.name) names.push(o.name); if (o.isMesh) meshes.push(o); });
  const mesh = meshes.map((m) => {
    const geo = m.geometry, p = geo.attributes.position;
    const box = new THREE.Box3(), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld));
    const attrs = Object.fromEntries(Object.entries(geo.attributes).map(([k, a]) => [k, `${a.array.constructor.name}x${a.itemSize}${a.normalized ? 'n' : ''}`]));
    return { key: `${m.name}|${[].concat(m.material).map(matSig).join('+')}|${m.isSkinnedMesh ? 'skinned' : 'mesh'}|${geo.index ? 'indexed' : 'plain'}`, attrs,
      tris: (geo.index ? geo.index.count : p.count) / 3, box,
      bones: m.isSkinnedMesh ? m.skeleton.bones.map((b) => b.name).join() : '', inv: m.isSkinnedMesh ? m.skeleton.boneInverses : [] };
  });
  return { names: names.join('\n'), mesh, anims: g.animations };
}

// Attribute types: the same as main's, except what gltfpack always quantizes (read the same through getComponent/getX
// and by the GPU, normalized): skin weights to 8-bit normalized, joint indices to 8 or 16 bit, vertex colours to 16-bit
// normalized (-vc 16: never fewer bits than main). Extra attribute sets three.js never binds (joints_1, weights_1,
// texcoord_4) may be dropped; nothing in src reads them (hero.js mergeGroup says so too).
const QUANT = { skinWeight: /^Uint(8|16)Arrayx4n$/, skinIndex: /^Uint(8|16)Arrayx4$/, color: /^Uint16Arrayx[34]n$/ };
const DROPPABLE = /^(joints_[1-9]|weights_[1-9]|texcoord_\d+)$/;
function attrsOk(rel, m, n) {
  for (const [k, t] of Object.entries(m.attrs)) {
    const u = n.attrs[k];
    if (u === undefined) { assert(DROPPABLE.test(k), `${rel} ${m.key}: attribute ${k} dropped`); continue; }
    if (u === t) continue;
    const q = QUANT[k] || QUANT[k.replace(/_\d+$/, '')];
    assert(q && q.test(u) && t.split('x')[1].replace('n', '') === u.split('x')[1].replace('n', ''), `${rel} ${m.key}: ${k} ${t} -> ${u}`);
  }
  for (const k of Object.keys(n.attrs)) assert(k in m.attrs, `${rel} ${m.key}: new attribute ${k}`);
}

function compareModel(rel, a, b) {
  const A = summary(a), B = summary(b);
  eq(B.names, A.names, `${rel}: named objects`);
  eq(B.mesh.map((m) => m.key).join('\n'), A.mesh.map((m) => m.key).join('\n'), `${rel}: meshes and materials`);
  A.mesh.forEach((m, i) => attrsOk(rel, m, B.mesh[i]));
  let size = 0;
  for (const m of A.mesh) size = Math.max(size, m.box.getSize(new THREE.Vector3()).length());
  A.mesh.forEach((m, i) => {
    const n = B.mesh[i];
    eq(n.tris, m.tris, `${rel} ${m.key}: triangles`);
    const err = Math.max(m.box.min.distanceTo(n.box.min), m.box.max.distanceTo(n.box.max));
    assert(err <= 0.001 * Math.max(1, size), `${rel} ${m.key}: bounds moved ${err.toFixed(5)} (model ${size.toFixed(2)})`);
    eq(n.bones, m.bones, `${rel}: bone names`);
    m.inv.forEach((M, k) => { for (let e = 0; e < 16; e++) assert(Math.abs(M.elements[e] - n.inv[k].elements[e]) < 1e-4 * Math.max(1, Math.abs(M.elements[e])), `${rel}: inverse bind ${k}`); });
  });
  eq(B.anims.map((c) => c.name).join(), A.anims.map((c) => c.name).join(), `${rel}: animations`);
  let rot = 0, pos = 0;
  A.anims.forEach((c0, i) => {
    const c1 = B.anims[i];
    assert(Math.abs(c1.duration - c0.duration) < 1e-5, `${rel} ${c0.name}: duration ${c1.duration} vs ${c0.duration}`);
    eq(c1.tracks.map((t) => t.name).join(), c0.tracks.map((t) => t.name).join(), `${rel} ${c0.name}: tracks`);
    c0.tracks.forEach((t0, k) => {
      const I0 = t0.createInterpolant(), I1 = c1.tracks[k].createInterpolant();
      let mx = 0; for (const v of t0.values) mx = Math.max(mx, Math.abs(v));
      for (const t of t0.times) {
        const x = Array.from(I0.evaluate(t)), y = Array.from(I1.evaluate(t));
        if (t0.ValueTypeName === 'quaternion') {
          const nx = Math.hypot(...x) || 1, ny = Math.hypot(...y) || 1;
          rot = Math.max(rot, 2 * Math.acos(Math.min(1, Math.abs(x[0] * y[0] + x[1] * y[1] + x[2] * y[2] + x[3] * y[3]) / (nx * ny))));
        } else for (let c = 0; c < x.length; c++) pos = Math.max(pos, Math.abs(x[c] - y[c]) / Math.max(1e-9, mx));
      }
    });
  });
  return { rot, pos, meshes: A.mesh.length, anims: A.anims.length, bones: Math.max(0, ...A.mesh.map((m) => (m.bones ? m.bones.split(',').length : 0))) };
}

export const tests = [
  {
    name: 'meshopt: the vendored gltfpack and meshopt decoder are the pinned files; the loader sets the decoder at its one GLTFLoader',
    fn: () => {
      for (const [f, h] of Object.entries(PINNED)) eq(sha256(f), h, `${f} sha256`);
      const src = fs.readFileSync(path.join(ROOT, 'src', 'render3d', 'loader.js'), 'utf8');
      eq(src.split('new GLTFLoader(').length, 2, 'one GLTFLoader in the loader');
      assert(/gl\.setMeshoptDecoder\(MeshoptDecoder\)/.test(src), 'setMeshoptDecoder on it');
      assert(/from '\.\.\/vendor\/three\/addons\/libs\/meshopt_decoder\.module\.js'/.test(src), 'the vendored decoder');
      const build = fs.readFileSync(path.join(ROOT, 'tools', 'build', 'build_site.mjs'), 'utf8');
      assert(!/npm|https?:\/\/|fetch\(/.test(build.replace(/^\s*\/\/.*$/gm, '')), 'the build has no install and no network');
    },
  },
  {
    name: 'meshopt: the site build packs every shipped .glb (only the structure guards fall back), each EXT_meshopt_compression',
    fn: async () => {
      const S = await site();
      const n = +(/ meshopt=(\d+)/.exec(S.line) || [])[1], f = +(/ meshoptFail=(\d+)/.exec(S.line) || [])[1];
      // a model ships unpacked only when the build's guard saw gltfpack change what three builds from it (today: the Anvil's
      // two same-material primitives merged, the unused Chest_Wood clips folded to length 0); those ship exactly as on main
      const why = S.r.meshoptFail;
      assert(why.every((w) => /primitives \d+ -> \d+|changes length/.test(w)), `only the structure guards fall back: ${why.join('; ')}`);
      assert(f <= 4, `fallbacks ${f}: ${why.join('; ')}`);
      eq(n + f, S.pairs.size, 'every model the loader asks for is packed or guarded');
      const unpacked = new Set(why.map((w) => w.replace(/^assets3d\//, '').split(' ')[0]));
      for (const rel of S.pairs.keys()) {
        const file = path.join(S.out, 'assets3d', rel.replace(/\.gltf$/, '.glb'));
        const { json } = readGlb(fs.readFileSync(file));
        if (unpacked.has(rel.replace(/\.gltf$/, '.glb'))) { assert(!(json.extensionsRequired || []).includes('EXT_meshopt_compression'), `${rel}: guarded, plain`); continue; }
        assert((json.extensionsRequired || []).includes('EXT_meshopt_compression'), `${rel}: compressed`);
        for (const im of json.images || []) assert(im.uri && !/^data:/.test(im.uri) && im.mimeType, `${rel}: image ${im.name} keeps its file and type`);
        // materials and textures as main ships them (the texture maps, by image file)
        const main = rel.endsWith('.gltf') ? JSON.parse(fs.readFileSync(path.join(S.out, 'assets3d', rel), 'utf8')) : readGlb(slimGlb(fs.readFileSync(path.join(ROOT, 'assets3d', rel)), rel).buf).json;
        const maps = (g) => (g.materials || []).map((m) => JSON.stringify(m, (k, v) => (v && typeof v === 'object' && typeof v.index === 'number' && /Texture$/.test(k) ? { ...v, index: g.images[g.textures[v.index].source].uri } : v))).sort().join('\n');
        eq(maps(json), maps(main), `${rel}: materials`);
      }
    },
  },
  {
    name: 'meshopt: every packed model reads back as main ships it (names, meshes, materials, attribute types, skins, clips)',
    fn: async () => {
      const S = await site();
      let rot = 0, pos = 0;
      const counts = {};
      const bad = [];
      let worst = '';
      for (const [rel, p] of S.pairs) {
        const [a, b] = await Promise.all([p.main(), p.packed()]);
        let r;
        try { r = compareModel(rel, a, b); } catch (e) { bad.push(e.message.slice(0, 400)); continue; }
        if (r.rot > rot) worst = rel;
        rot = Math.max(rot, r.rot); pos = Math.max(pos, r.pos);
        counts[rel] = r;
      }
      assert(!bad.length, `${bad.length} models differ:\n${bad.slice(0, 8).join('\n')}`);
      // gltfpack folds a track that holds still to within its tolerance into one key: up to 0.0053 rad (0.3 degrees) on a
      // few UAL and Wolf keys; every other key is within the 14-bit rotation rounding (about 0.0003 rad)
      assert(rot <= 0.006, `rotation error ${rot.toFixed(5)} rad (${worst})`);
      assert(pos <= 0.0002, `translation error ${pos.toFixed(6)} of range`);
      // the trial's counts on the source files (26, 8, 23); main ships the Horse with its 13 bare duplicates dropped
      eq(counts['animals/Horse.glb'].anims, 13, 'Horse clips (26 in the source, 13 shipped by main and packed)');
      eq(counts['monsters/Ghost_Skull.glb'].anims, 8, 'Ghost clips');
      eq(counts['ual/UAL_clips.glb'].anims, 23, 'UAL clips');
      eq(counts['ubc/Superhero_Male_FullBody.gltf'].bones, 65, 'the 65-bone rig');
      eq(counts['ubc/Superhero_Female_FullBody.gltf'].bones, 65, 'the 65-bone rig (female)');
    },
  },
  {
    name: 'meshopt: our readers give the same result on packed files (clip library, hero assembly + dye, mounts, beasts, humanoid foes)',
    fn: async () => {
      stubDocument();
      const S = await site();
      const { assemble } = await import('../../src/render3d/hero.js');
      const { heroSpec, LOOKS } = await import('../../src/render3d/gear.js');
      const { createMount } = await import('../../src/render3d/mount3d.js');
      const { MOUNTS } = await import('../../src/data/mounts.js');
      const { createCreature } = await import('../../src/render3d/creatures.js');
      const { RECIPES } = await import('../../src/render3d/creature_recipes.js');
      const shape = (o) => {
        o.updateMatrixWorld(true);
        const out = [];
        o.traverse((m) => {
          let s = `${m.type}:${m.name}`;
          if (m.isMesh) {
            const geo = m.geometry;
            s += `|${[].concat(m.material).map((x) => `${x.name}#${x.color ? x.color.getHexString() : ''}${x.userData && x.userData.dye ? '+dye' : ''}`).join('+')}|v${geo.attributes.position.count > 0 ? 1 : 0}|t${(geo.index ? geo.index.count : geo.attributes.position.count) / 3}`;
            s += `|${Object.keys(geo.attributes).filter((k) => !/^(joints|weights|texcoord)_\d+$/.test(k)).sort().join(' ')}`;   // types: see attrsOk
            // a merged body's skeleton lists the bones with weight above 0; 8-bit weights round a few 1/1000 weights to 0
            if (m.isSkinnedMesh) s += m.userData.merged ? `|merged ${m.userData.merged}` : `|bones ${m.skeleton.bones.length}`;
          }
          out.push(s);
        });
        return out.join('\n');
      };
      const box = (o) => { o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o, true); return b; };
      const near = (a, b, what) => assert(a.min.distanceTo(b.min) < 0.01 && a.max.distanceTo(b.max) < 0.01, `${what}: bounds ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
      const LA = S.loaderOf('main'), LB = S.loaderOf('packed');
      // the clip library: UAL + AnimForge, same names, tracks, durations
      const [ca, cb] = await Promise.all([LA.clips(), LB.clips()]);
      eq([...cb.keys()].join(), [...ca.keys()].join(), 'clip library names');
      assert(Math.abs(ca.pelvisLen - cb.pelvisLen) < 1e-5, 'pelvis length (AnimForge scale)');
      for (const [k, c] of ca) { eq(cb.get(k).tracks.map((t) => t.name).join(), c.tracks.map((t) => t.name).join(), `${k} tracks`); assert(Math.abs(cb.get(k).duration - c.duration) < 1e-5, `${k} duration`); }
      // heroes: every class and look (named-node lookups: Armature, the body mesh, pelvis; body mask, merge, dye hooks), with and without outfits
      let heroes = 0;
      for (const cls of Object.keys(LOOKS)) for (let look = 0; look < 3; look++) for (const outfit of [true, false]) {
        const spec = heroSpec(cls, look, {}, null);
        if (!outfit) delete spec.outfit;
        const [a, b] = [await assemble(LA, spec), await assemble(LB, spec)];
        eqLines(shape(b.o), shape(a.o), `${cls} look ${look}${outfit ? '' : ' (no outfit)'}: hero`);
        eq(Object.keys(b.bones).length, Object.keys(a.bones).length, 'bones');
        assert(Math.abs(a.pelvisLen - b.pelvisLen) < 1e-5, 'pelvisLen');
        eq(b.mats.filter((m) => m.userData && m.userData.dye).length, a.mats.filter((m) => m.userData && m.userData.dye).length, `${cls} ${look}: dyed materials`);
        // the same pose on both: an idle clip at 0.4 s
        for (const ch of [a, b]) { const c = ch.clip('Idle_Loop'); if (c) { ch.mixer.clipAction(c).play(); ch.mixer.update(0.4); } }
        near(box(a.o), box(b.o), `${cls} ${look}: posed hero`);
        heroes++;
      }
      // mounts: hoof bones (named-node lookups), tack merge, recolours
      for (const kind of Object.keys(MOUNTS)) {
        const [a, b] = [await createMount(LA, kind), await createMount(LB, kind)];
        eqLines(shape(b.o), shape(a.o), `${kind}: mount`);
        near(box(a.o), box(b.o), `${kind}: mount bounds`);
        eq(b.mats.length, a.mats.length, `${kind}: materials`);
        a.dispose(); b.dispose();
      }
      // beasts and the shade (Wolf, Deer, Ghost_Skull) and humanoid foes (the hero rig), no kit recipe for the first three
      for (const [t, sprite, kit] of [['wolf', 'wolf', false], ['ram', 'ram', false], ['shade', 'shade', false]]) {
        const [a, b] = [await createCreature(LA, t, sprite, { kit }), await createCreature(LB, t, sprite, { kit })];
        eq(b.family, a.family, `${t}: family`);
        eqLines(shape(b.o), shape(a.o), `${t}: creature`);
      }
      const humanoid = Object.entries(RECIPES).filter(([, r]) => r.body === 'humanoid').map(([id]) => id).slice(0, 4);
      for (const id of humanoid) {
        const [a, b] = [await createCreature(LA, id, ''), await createCreature(LB, id, '')];
        eqLines(shape(b.o), shape(a.o), `${id}: humanoid foe`);
      }
      assert(heroes >= 12, `heroes checked: ${heroes}`);
    },
  },
];
