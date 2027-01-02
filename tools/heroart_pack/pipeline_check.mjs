// heroart2: the pack's bodies through the game's whole hero pipeline in node (turntable.js heroBody: assemble, dress,
// finishApp; npcSpec townsfolk), the way ?heroart=pack builds them in the browser: hero.js BASES pointed at the pack
// bodies and the clip library joined by heroart/pack.js. Run in its own process (the outfit, mask and clip caches are
// keyed by 'male' / 'female': a test process that built Superhero bodies first must not share them).
//   node tools/heroart_pack/pipeline_check.mjs [--base]    --base: the game's own bodies (for the before numbers)
// Prints PACK_PIPELINE: <json> (machine-read by qa/tests/heroart_pack.test.mjs).
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { GLTFLoader } from '../../src/vendor/three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../../src/vendor/three/addons/libs/meshopt_decoder.module.js';
import { loadGltf, ROOT } from '../outfitforge/node_gltf.mjs';

const BASE = process.argv.includes('--base');
if (!globalThis.document) {
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
/** a .glb with its images dropped (node decodes no images), meshopt decoded as the game's loader does */
function loadGlb(rel) {
  const b = fs.readFileSync(path.resolve(ROOT, rel));
  const jl = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + jl).toString('utf8'));
  delete j.images; delete j.textures; delete j.samplers;
  for (const m of j.materials || []) { const p = m.pbrMetallicRoughness || {}; delete p.baseColorTexture; delete p.metallicRoughnessTexture; delete m.normalTexture; }
  let js = Buffer.from(JSON.stringify(j), 'utf8'); if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  const rest = b.subarray(20 + jl), out = Buffer.alloc(20 + js.length + rest.length);
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8); out.writeUInt32LE(js.length, 12); out.writeUInt32LE(0x4e4f534a, 16);
  js.copy(out, 20); rest.copy(out, 20 + js.length);
  const gl = new GLTFLoader(); gl.setMeshoptDecoder(MeshoptDecoder);
  return gl.parseAsync(out.buffer.slice(out.byteOffset, out.byteOffset + out.length), '');
}
const { decodeClips } = await import('../../src/render3d/anim_clips.js');
const cache = new Map();
const { hairUrl } = await import('../../src/render3d/heroart/pack_rules.js');
// (hero.js asks for 'hair/<name>.gltf' in node, where its flag hook is off: the pack's own hairstyles come from the pack)
const packRel = (rel) => { const m = /^hair\/(.+)\.gltf$/.exec(rel); return !BASE && m ? hairUrl(m[1]) : rel; };
const gltf = (rel) => { rel = packRel(rel); if (!cache.has(rel)) cache.set(rel, /^heroart_pack\/.*\.glb$/.test(rel) ? loadGlb('assets3d/' + rel) : loadGltf('assets3d/' + rel)); return cache.get(rel); };
let cp = null;
const clips = () => cp || (cp = gltf('ual/UAL_clips.glb').then((g) => {
  let pel = null; g.scene.traverse((b) => { if (b.name === 'pelvis') pel = b; });
  const m = new Map(g.animations.map((c) => [c.name, c])); m.pelvisLen = pel ? pel.position.length() : 1;
  for (const [k, c] of decodeClips(THREE, JSON.parse(fs.readFileSync(path.join(ROOT, 'assets3d/anim/lr_clips.json'), 'utf8')), m.pelvisLen)) if (!m.has(k)) m.set(k, c);
  return m;
}));
const L = { gltf, clips, tex: async () => new THREE.Texture(), progress: { done: 0, total: 0, failed: [] }, shared: new Map() };

const { BASES } = await import('../../src/render3d/hero.js');
const { npcSpec, dress } = await import('../../src/render3d/gear.js');
const { assemble } = await import('../../src/render3d/hero.js');
const { heroBody } = await import('../../src/render3d/turntable.js');
const { buildContent } = await import('../../src/data/maps/index.js');
const out = { base: BASE, heroes: [], npcs: [], clips: {}, errors: [] };
let pack = null;
if (!BASE) {
  const P = await import('../../src/render3d/heroart/pack.js');
  pack = await P.packFor(L);
  if (!pack) { console.log('PACK_PIPELINE: ' + JSON.stringify({ errors: ['packFor failed: ' + P.dev.failed] })); process.exit(1); }
  Object.assign(BASES.male, pack.bases.male); Object.assign(BASES.female, pack.bases.female);   // what hero.js does with the flag on
  out.swapped = P.dev.swapped; out.joined = P.dev.joined;
}
const content = buildContent();
const v = new THREE.Vector3();
const wpos = (o) => o.getWorldPosition(v).toArray().map((x) => +x.toFixed(3));
function look(ch, spec) {
  ch.o.updateMatrixWorld(true);
  const names = [];
  ch.o.traverse((m) => { if (m.isSkinnedMesh && m.visible) names.push(m.name); });
  const bodyName = (pack ? pack.bases : BASES)[spec.base || 'male'].body;
  const body = []; ch.o.traverse((m) => { if (m.isSkinnedMesh && (m.name === bodyName || (m.parent && m.parent.name === bodyName))) body.push(m); });
  // what hangs off the hands and the head (weapons, shields, books, helms), by bone
  const held = {};
  for (const bn of ['hand_r', 'hand_l', 'Head', 'spine_03', 'lowerarm_l']) {
    const b = ch.bones[bn]; if (!b) continue;
    let n = 0; b.traverse((o) => { if (o !== b && !o.isBone && (o.isMesh || o.isGroup) && o.visible) n++; });
    held[bn] = n;
  }
  const box = new THREE.Box3();
  for (const m of body) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); }
  let tris = 0; ch.o.traverse((m) => { if (m.isMesh && m.visible && m.geometry.index) tris += m.geometry.index.count / 3; });
  return { body: body.length, bodyTris: body.reduce((s, m) => s + (m.geometry.index ? m.geometry.index.count / 3 : 0), 0), tris, meshes: names.length,
    outfit: names.filter((n) => /^outfit_/.test(n)).length, held, shoulderW: +(wpos(ch.bones.upperarm_r)[0] - wpos(ch.bones.upperarm_l)[0]).toFixed(3),
    head: wpos(ch.bones.Head), bodyBox: box.isEmpty() ? null : [box.min.toArray(), box.max.toArray()].map((p) => p.map((x) => +x.toFixed(3))) };
}
const GEAR = {
  warden: [{ main: 'gate_sword', off: 'plank_shield', chest: 'padded_jerkin' }, { main: 'gate_sword', off: 'gate_guard_shield', chest: 'kept_plate', head: 'old_fold_helm', legs: 'fold_gate_greaves' }],
};
for (const cls of ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade']) {
  const sets = [content.classes[cls].startGear || {}, ...((GEAR[cls] || []).slice(1))];
  for (let look0 = 0; look0 < 3; look0++) for (let gi = 0; gi < (look0 === 0 ? sets.length : 1); gi++) {
    try {
      const b = await heroBody(L, { cls, look: look0, equip: sets[gi] }, { items: content.items });
      const r = { cls, look: look0, gear: gi, base: b.spec.base, cape: !!b.ch.cape, helm: !!b.spec.helm, hood: !!(b.spec.parts && b.spec.parts.head), main: b.spec.main && b.spec.main.kind, off: b.spec.off && b.spec.off.kind, ...look(b.ch, b.spec) };
      const c = b.ch.clip('LR_Sword_Slash'); r.slash = c ? +c.duration.toFixed(3) : null;
      out.heroes.push(r);
    } catch (e) { out.errors.push(`${cls}/${look0}/${gi}: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')}`); }
  }
}
for (const t of ['holt', 'hazel', 'tess', 'garrick', 'townsfolk_a', 'townsfolk_b', 'townsfolk_c', 'townsfolk_d', 'townsfolk_e', 'townsfolk_f', 'child_b', 'baker_wren']) {
  try {
    const spec = pack ? pack.spec(npcSpec(t, t)) : npcSpec(t, t);
    const ch = await assemble(L, spec);
    const local = new THREE.Group();
    await dress(L, ch, spec, local, { low: false });
    const r = { t, base: spec.base, hair: ch.spec.hair, beard: ch.spec.beard, ...look(ch, spec) };
    if (pack) r.idle = pack.idle(spec);
    out.npcs.push(r);
  } catch (e) { out.errors.push(`npc ${t}: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')}`); }
}
// the retimed blows on the male rig: when does the sword hand move fastest (the game's contact is ev.hit)?
{
  const { buildRig } = await import('../animforge/rig.mjs');
  const lib = await clips();
  const rig = buildRig(THREE, JSON.parse(fs.readFileSync(path.join(ROOT, 'assets3d/ubc/Superhero_Male_FullBody.gltf'), 'utf8')));
  const k = rig.pelvisLen / lib.pelvisLen;
  for (const n of ['LR_Sword_Slash', 'LR_Sword_Backhand', 'Mining_Loop', 'Farm_Harvest', 'Idle_FoldArms_Loop']) {
    const src = lib.get(n); if (!src) { out.clips[n] = null; continue; }
    const tr = src.tracks.filter((t) => !/\.scale$/.test(t.name) && (!/\.position$/.test(t.name) || /^(pelvis|root)\./.test(t.name))).map((t) => { const c = t.clone(); if (/position/.test(t.name)) for (let i = 0; i < c.values.length; i++) c.values[i] *= k; return c; });
    const clip = new THREE.AnimationClip(n, src.duration, tr);
    rig.reset();
    const mx = new THREE.AnimationMixer(rig.o); const act = mx.clipAction(clip); act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; act.play();
    const F = 300, dt = clip.duration / F; let prev = null, best = 0, bt = 0;
    for (let f = 0; f <= F; f++) { mx.setTime(Math.min(f * dt, clip.duration - 1e-4)); rig.update(); const p = rig.world('hand_r').clone(); if (prev) { const s = p.distanceTo(prev) / dt; if (s > best) { best = s; bt = f * dt; } } prev = p; }
    out.clips[n] = { dur: +src.duration.toFixed(3), peak: +bt.toFixed(3), hit: src.userData && src.userData.ev ? src.userData.ev.hit : null, pack: (src.userData && src.userData.pack) || null };
  }
}
console.log('PACK_PIPELINE: ' + JSON.stringify(out));
