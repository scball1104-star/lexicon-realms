// Helm fit (helmfit, 2026-12-20): a playtester (12/20): "the armor and mainly helmets they don't fit well on the
// characters". Every helm sat on the Head bone at one fixed offset and size (pos [0, 0.165, 0.01], scale 0.9): its
// crown floated 5 to 6 cm over the head, its brim 6 cm over the eyes, a closed helm's slit 3 to 5 cm over them, and
// the dome faced inward (see-through from outside). helm_fit.js measures the head once per body and head piece and
// shapes the helm onto it. These tests build the real male and female base bodies in node (no browser) and measure
// the helm on them with the audit's own measure (tools/gearfit/helm_measure.js), the old seat and the new one.
// Before / after numbers: D:\LQOnline\roadmap\done\helmfit.md.
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();

const bodies = new Map();
/** the base body as a minimal assembled hero (hero.js assemble's ch: o, bones, meshes), at rest */
async function hero(base) {
  if (!bodies.has(base)) {
    const { loadGltf } = await import('../../tools/outfitforge/node_gltf.mjs');
    bodies.set(base, await loadGltf(`assets3d/ubc/Superhero_${base === 'female' ? 'Female' : 'Male'}_FullBody.gltf`));
  }
  const o = bodies.get(base).scene.clone(true);
  // a clone shares bones by name only through SkeletonUtils; rebind each skinned mesh to the clone's bones
  const bones = {}; o.traverse((b) => { if (b.isBone) bones[b.name] = b; });
  const own = [];
  o.traverse((m) => { if (m.isSkinnedMesh) own.push(m); });
  for (const m of own) m.bind(new THREE.Skeleton(m.skeleton.bones.map((b) => bones[b.name]), m.skeleton.boneInverses.map((x) => x.clone())), m.bindMatrix.clone());
  o.updateMatrixWorld(true);
  const ch = { o, bones, meshes: { base: own }, spec: { base } };
  ch.socket = (n, { pos = [0, 0, 0], scale = 1 } = {}) => { const h = new THREE.Group(); h.position.set(...pos); h.scale.setScalar(scale); bones[n].add(h); return h; };
  return ch;
}
/** a helm on the hero: the old fixed seat, or fitted */
async function wear(ch, style, fitted) {
  const { helm } = await import('../../src/render3d/gear.js');
  const { helmFit, shapeHelm } = await import('../../src/render3d/helm_fit.js');
  const hm = helm(style, style === 'nasal' ? {} : { color: '#3d3846', trim: '#c08a3a' });
  if (!fitted) ch.socket('Head', { pos: [0, 0.165, 0.01], scale: 0.9 }).add(hm);
  else { const f = helmFit(ch, null, style); assert(f, 'the head is measured'); shapeHelm(hm, f); ch.socket('Head', { pos: [0, f.y0, f.cz] }).add(hm); }
  ch.o.updateMatrixWorld(true);
  const { measureHelm } = await import('../../tools/gearfit/helm_measure.js');
  return measureHelm(ch);
}
const ok = (m, style) => {
  const brim = m.eyes[0] && m.eyes[0].brimMm;
  const out = [];
  if (m.worstPokeMm > 5) out.push(`head through the steel ${m.worstPokeMm} mm`);
  if (!(m.gaps.crown && m.gaps.crown.mean < 20)) out.push(`crown floats ${m.gaps.crown && m.gaps.crown.mean} mm`);
  if (style === 'nasal' && !(brim > 15 && brim < 40 && m.eyes.every((e) => e.ahead === 'open'))) out.push(`brim ${brim} mm over the eye, ${m.eyes.map((e) => e.ahead)}`);
  if (style !== 'nasal' && !m.eyes.every((e) => e.ahead === 'slit')) out.push(`eyes ${m.eyes.map((e) => e.ahead)} (the slit is not at the eyes)`);
  return out;
};

export const tests = [
  {
    name: 'helmfit: the old fixed seat floats and blinds; the fitted helm sits on the head (male and female, open and closed)',
    async fn() {
      for (const base of ['male', 'female']) for (const style of ['nasal', 'great']) {
        const old = await wear(await hero(base), style, false);
        assert(ok(old, style).length > 0, `${base} ${style}: the old seat should fail the fit (crown ${old.gaps.crown && old.gaps.crown.mean} mm)`);
        const now = await wear(await hero(base), style, true);
        const bad = ok(now, style);
        assert(!bad.length, `${base} ${style}: ${bad.join('; ')}`);
      }
    },
  },
  {
    name: 'helmfit: the fit is the body\'s own (female head smaller), cached per key, and the dome faces out',
    async fn() {
      const { helmFit, fitFromPoints, headPoints } = await import('../../src/render3d/helm_fit.js');
      const m = await hero('male'), f = await hero('female');
      const fm = helmFit(m, 'test|male', 'nasal'), ff = helmFit(f, 'test|female', 'nasal');
      assert(fm && ff, 'both measured');
      assert(Math.abs(fm.y0 - ff.y0) > 0.002 || Math.abs(fm.A - ff.A) > 0.002, 'male and female fits differ');
      eq(helmFit(m, 'test|male', 'nasal'), fm, 'the same key gives the cached fit');
      assert(fitFromPoints({ skin: [], eyes: [], beard: [], coif: [], chin: [] }) === null, 'no eyes: no fit (the old seat is kept)');
      const hp = headPoints(m);
      assert(hp.eyes.length && hp.skin.length, 'head points from the body');
      // the dome's outer side faces away from the head: a dome normal near the crown points up
      const { helm } = await import('../../src/render3d/gear.js');
      const g = helm('nasal'); let up = 0, n = 0;
      g.traverse((o) => { if (!o.isMesh || o.material.metalness >= 0.88) return; const P = o.geometry.attributes.position, N = o.geometry.attributes.normal; for (let i = 0; i < P.count; i++) if (P.getY(i) > 0.13) { up += N.getY(i); n++; } });
      assert(n && up / n > 0.5, `the dome faces out (mean normal y at the crown ${(up / n).toFixed(2)})`);
    },
  },
  {
    name: 'helmfit: a face plate takes the beard off (dress time, the spec unchanged); an open helm keeps it',
    async fn() {
      const { underHelm, CLOSED_HELMS } = await import('../../src/render3d/gear.js');
      assert(CLOSED_HELMS.has('great') && CLOSED_HELMS.has('crested') && CLOSED_HELMS.has('horned') && !CLOSED_HELMS.has('nasal') && !CLOSED_HELMS.has('sallet'), 'closed: the face plates only');
      const toy = () => { const o = new THREE.Group(), b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), new THREE.MeshBasicMaterial()); o.add(b); return { o, meshes: { beard: [b] } }; };
      const a = toy(); eq(underHelm(a, 'nasal'), false, 'nasal: kept'); eq(a.meshes.beard.length, 1, 'still worn'); assert(a.meshes.beard[0].parent === a.o, 'on the body');
      const c = toy(), beard = c.meshes.beard[0]; eq(underHelm(c, 'horned'), true, 'horned: taken off'); eq(c.meshes.beard.length, 0, 'none listed'); eq(beard.parent, null, 'off the body');
      // the spec itself keeps its beard: old saves and the signature are unchanged (custom_kit.test.mjs's golden)
    },
  },
];
