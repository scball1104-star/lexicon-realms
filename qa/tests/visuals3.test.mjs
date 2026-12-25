// Visuals 3 (visuals3, 2026-12-24): the rest of Peyton's visuals text (12/23: combat and running animations, armour not
// clipping through the body, helmets fitting the head) after fit3, fit4 and animpolish. These pin what was changed:
// the Inkblade's crouch cape (hero.js CAPE_SEAT), the hood's drape (outfit/shapes.js HOOD, ARM_SHAPES.hood), the
// Mender's and the Scribe's own auto blows (tools/animforge/clips/cast.mjs, anim_clips.js CASTER_AUTO, gear.js
// upright's staffTilt) and the Inkblade's combo chain (anim_clips.js INK_CHAIN). Render side only: no sim value moves.
// Before / after numbers and the strips: D:\LQOnline\roadmap\done\visuals3.md.
import { assert, eq } from './_helpers.mjs';
import fs from 'node:fs';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();
const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

const outfit = async (base, cls, tier) => {
  const { outfitFor } = await import('../../src/render3d/outfit/catalog.js');
  const { equipFor } = await import('../../tools/outfitforge/looks.js');
  const { buildContent } = await import('../../src/data/maps/index.js');
  const items = buildContent().items;
  return outfitFor({ cls, base, equip: equipFor(cls, tier, items), items, lk: {} });
};

export const tests = [
  {
    name: 'visuals3 caster autos: the Mender strikes with the staff and the Scribe slashes with the quill, each as long as the kit swing with the same contact',
    async fn() {
      const THREE = await import('../../src/vendor/three/three.module.min.js');
      const { decodeClips, attackClipFor, CASTER_AUTO } = await import('../../src/render3d/anim_clips.js');
      const { CLIPS } = await import('../../src/render3d/anim_kit.js');
      const kit = CLIPS.melee, kitDur = kit[kit.length - 1][0], kitHit = kit.find((k) => k[1] === 'SWING_HIT' || k[0] === 0.31)[0];
      const M = decodeClips(THREE, JSON.parse(read('assets3d/anim/lr_clips.json')));
      for (const [cls, n] of [['mender', 'LR_Staff_Strike'], ['scribe', 'LR_Quill_Slash']]) {
        eq(CASTER_AUTO[cls], n, `${cls}: its own auto`);
        const c = M.get(n);
        assert(c, `${n} is baked`);
        assert(Math.abs(c.duration - kitDur) < 0.02, `${n}: ${c.duration} s long, the kit swing ${kitDur} s (the sim's swing time does not move)`);
        eq(c.userData.ev.hit, kitHit, `${n}: contact where the kit swing's was`);
        const a = {};
        eq(attackClipFor(cls, 'auto', a, 0), n, `${cls} auto`);
        eq(attackClipFor(cls, null, a, 1), n, `${cls} auto (no ability)`);
        eq(attackClipFor(cls, cls + '_some_spell', a, 2), null, `${cls}: a spell keeps the cast clips`);
      }
      // the strike leans the staff forward and brings it back upright
      const T = M.get('LR_Staff_Strike').userData.ev.tilt;
      assert(Array.isArray(T) && T[0][1] === 0 && T[T.length - 1][1] === 0 && Math.max(...T.map((k) => k[1])) > 0.4, 'the staff leans into the strike and back');
    },
  },
  {
    name: 'visuals3 staff tilt: eased key to key, held past the ends; the clip layer hands it to gear.js upright',
    async fn() {
      const { staffTiltAt } = await import('../../src/render3d/anim_clips.js');
      const K = [[0, 0], [0.3, 0.6], [0.9, 0]];
      eq(staffTiltAt(K, -1), 0, 'before the first key');
      eq(staffTiltAt(K, 0.3), 0.6, 'on a key');
      assert(Math.abs(staffTiltAt(K, 0.15) - 0.3) < 1e-9, 'halfway, eased');
      eq(staffTiltAt(K, 2), 0, 'after the last key');
      eq(staffTiltAt(null, 0.5), 0, 'no curve');
      const g = read('src/render3d/gear.js');
      assert(/tilt \+ \(ch\.staffTilt \|\| 0\)/.test(g), 'upright adds the clip\'s lean');
      assert(read('src/render3d/anim_clips.js').includes('ch.staffTilt = tiltOf(prev) + tiltOf(cur)'), 'the clip layer sets it every frame');
    },
  },
  {
    name: 'visuals3 Inkblade combo: back-to-back autos at the dagger\'s 1.6 s swing chain 1, 2, 3 (it restarted at 1.6 s before); a pause starts it again',
    async fn() {
      const { attackClipFor, INK_CHAIN } = await import('../../src/render3d/anim_clips.js');
      const { WEAPON_TYPES } = await import('../../src/data/items.js');
      const swing = WEAPON_TYPES.dagger.speed;
      eq(swing, 1.6, 'the dagger\'s swing (a sim value: this pins what the window was sized for, not a value to tune)');
      assert(INK_CHAIN > swing * 1.25, `the window (${INK_CHAIN} s) clears an unhasted dagger swing (${swing} s) with room for a late tick`);
      const a = {};
      eq([0, 1, 2, 3, 4].map((k) => attackClipFor('inkblade', 'auto', a, 10 + k * swing)).join(), 'LR_Dagger_Combo1,LR_Dagger_Combo2,LR_Dagger_Combo3,LR_Dagger_Combo1,LR_Dagger_Combo2', 'unhasted autos chain');
      eq(attackClipFor('inkblade', 'auto', a, 10 + 4 * swing + INK_CHAIN + 0.1), 'LR_Dagger_Combo1', 'after a pause it starts again');
    },
  },
  {
    name: 'visuals3 crouch cape: in the Inkblade\'s crouch the cape keeps out of the male Stout body\'s back (220 mm through it before, node check)',
    async fn() {
      const src = read('src/render3d/hero.js');
      const m = src.match(/CAPE_SEAT = \{[^}]*back: \[(-?[\d.]+), (-?[\d.]+)\]/);
      assert(m && +m[1] <= 0 && +m[2] <= 0.25, 'the seat starts at the neck (the upper back is the top of a 55 degree lean)');
      const THREE = await import('../../src/vendor/three/three.module.min.js');
      const { loadBody, setBuild } = await import('../../tools/outfitforge/clipcheck.mjs');
      const { loadGltf, ROOT } = await import('../../tools/outfitforge/node_gltf.mjs');
      const { decodeClips } = await import('../../src/render3d/anim_clips.js');
      const { addCape, clipFor } = await import('../../src/render3d/hero.js');
      const { BUILDS } = await import('../../src/data/appearance.js');
      const path = await import('node:path');
      const g0 = await loadGltf('assets3d/ual/UAL_clips.glb');
      let pel = null; g0.scene.traverse((b) => { if (b.name === 'pelvis') pel = b; });
      const LIB = new Map(g0.animations.map((c) => [c.name, c])); LIB.pelvisLen = pel.position.length();
      for (const [n, c] of decodeClips(THREE, JSON.parse(fs.readFileSync(path.join(ROOT, 'assets3d/anim/lr_clips.json'), 'utf8')), LIB.pelvisLen)) if (!c.userData.add) LIB.set(n, c);
      const B = await loadBody('male');
      setBuild(B.sm, BUILDS[3]);
      try {
        const bones = {}; B.sm.skeleton.bones.forEach((x) => { bones[x.name] = x; });
        const o = await outfit('male', 'inkblade', 'band3');
        const ch = { bones, o: B.g.scene, post: [], outfit: { spec: { pieces: o.pieces } } };
        const mesh = addCape(ch, new THREE.Group(), { len: 1.08, bottom: 0.62 });
        const clip = clipFor(LIB, 'Crouch_Idle_Loop', B.pelvisLen);
        B.mixer.stopAllAction(); B.mixer.clipAction(clip).reset().play();
        const v = () => new THREE.Vector3();
        let worst = 0, seen = 0;
        for (const f of [0.42, 0.75]) {   // the two deepest moments before (204 and 220 mm)
          B.mixer.setTime(clip.duration * f); B.g.scene.updateMatrixWorld(true);
          ch.cape.state.flare = 0.15;
          for (const p of ch.post) p();
          const P = mesh.geometry.attributes.position, idx = mesh.geometry.index, T = [];
          for (let i = 0; i < idx.count; i += 3) T.push([idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)].map((k) => v().fromBufferAttribute(P, k)));
          const sp = bones.spine_02.getWorldPosition(v()), fwd = v().set(0, 0, 1), sm = B.sm;
          const G = sm.geometry.attributes.position, SI = sm.geometry.attributes.skinIndex, SW = sm.geometry.attributes.skinWeight;
          const t = v(), hit = v(), ray = new THREE.Ray();
          for (let i = 0; i < G.count; i += 3) {
            let bi = 0, bw = -1; for (let q = 0; q < 4; q++) { const w = SW.getComponent(i, q); if (w > bw) { bw = w; bi = SI.getComponent(i, q); } }
            if (!/^(spine|pelvis|thigh)/.test(sm.skeleton.bones[bi].name)) continue;
            sm.getVertexPosition(i, t); t.applyMatrix4(sm.matrixWorld);
            if (t.y < 0.35 || t.y > sp.y + 0.25 || v().subVectors(t, sp).dot(fwd) > -0.02) continue;
            seen++;
            ray.set(t, fwd);
            for (const [a, b, c] of T) if (ray.intersectTriangle(a, b, c, false, hit)) worst = Math.max(worst, hit.distanceTo(t));
          }
        }
        assert(seen > 50, `${seen} back points looked at`);
        assert(worst < 0.012, `the crouch cape is ${(worst * 1000).toFixed(0)} mm inside the back (was 220 mm)`);
      } finally { setBuild(B.sm, null); }
    },
  },
  {
    name: 'visuals3 hoods: the drape is drawn in off the shoulder and pushed off the upper arm, so far fewer points sink with the arms forward',
    async fn() {
      const { ARM_SHAPES, HOOD, buildPiece } = await import('../../src/render3d/outfit/shapes.js');
      const { loadBody, checkOutfit } = await import('../../tools/outfitforge/clipcheck.mjs');
      const { BUILDS } = await import('../../src/data/appearance.js');
      assert(HOOD.wide < 0 && ARM_SHAPES.hood > 0, 'the drape ends inside the shoulder joint and takes the arm push');
      // nothing of the drape is left under the arm (fit4's armpit cut had to take it away)
      const B = await loadBody('male'), L = B.A.L;
      const o = await outfit('male', 'wayfinder', 'band3'), d = o.pieces.find((p) => p.shape === 'hood');
      const { data } = buildPiece(B.A, d);
      let under = 0; for (let i = 0; i < data.P.length / 3; i++) if (Math.abs(data.P[i * 3]) > L.shoulderX - 0.03 && data.P[i * 3 + 1] < L.armY - 0.035 - (d.off || 0.03)) under++;
      eq(under, 0, 'hood points under the arm');
      // [base, class, tier, build, before %]: aiming, a staff blow, a dagger cut, an overhead swing
      const clips = ['Pistol_Aim_Neutral', 'LR_Staff_Big', 'LR_Dagger_Combo1', 'LR_Shield_Overhead'];
      for (const [base, cls, tier, b, was] of [['female', 'wayfinder', 'band3', 3, 19.32], ['male', 'mender', 'starter', 3, 10.75]]) {
        const r = await checkOutfit(base, await outfit(base, cls, tier), { clips, samples: 4, build: BUILDS[b] });
        const p = r.pieces.find((x) => x.shape === 'hood');
        assert(p.pct <= was * 0.6, `${base} ${cls} ${tier} ${BUILDS[b].name} hood: ${p.pct}% sunk (${was}% before visuals3)`);
      }
    },
  },
];
