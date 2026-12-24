// Fit 4 (fit4, 2026-12-23): Peyton (12/23) asked that armour not clip through the body and that helmets fit the head.
// fit3 left the shoulder pieces sinking: pauldrons up to 30% of their points inside the shoulder with an arm raised,
// mantles 26%, hoods 19% (tools/gearfit/armourcheck.mjs). These pin the cause fixed here, on the real base bodies in
// node: the upper arm push (outfit/push.js armRadii, applyArmPush, the shader's lr_armpush) and the armpit cut of the
// mantle and the hood's drape (outfit/shapes.js noArmpit), the cape's seat (hero.js addCape) and the helm's brim ring
// (helm_fit.js BRIM_RING). Before / after
// numbers, the in-motion audits and the strips: D:\LQOnline\roadmap\done\fit4.md.
import { assert, eq } from './_helpers.mjs';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();

const piece = async (base, cls, tier, shape) => {
  const { loadBody } = await import('../../tools/outfitforge/clipcheck.mjs');
  const { outfitFor } = await import('../../src/render3d/outfit/catalog.js');
  const { equipFor } = await import('../../tools/outfitforge/looks.js');
  const { buildContent } = await import('../../src/data/maps/index.js');
  const { buildPiece } = await import('../../src/render3d/outfit/shapes.js');
  const items = buildContent().items, B = await loadBody(base);
  const o = outfitFor({ cls, base, equip: equipFor(cls, tier, items), items, lk: {} });
  const d = o.pieces.find((p) => p.shape === shape);
  return { A: B.A, d, data: d ? buildPiece(B.A, d).data : null, outfit: o };
};

export const tests = [
  {
    name: 'fit4 arm push: pauldron, mantle and (visuals3) hood carry two floors per vertex (never past their own rest distance from the arm); nothing else does',
    async fn() {
      const { armRig } = await import('../../src/render3d/outfit/push.js');
      // (visuals3: the hood's drape takes it too, drawn in off the arm: qa/tests/visuals3.test.mjs)
      for (const [cls, tier, shape] of [['warden', 'raid', 'pauldron'], ['mender', 'band3', 'mantle'], ['inkblade', 'raid', 'pauldron'], ['wayfinder', 'band3', 'hood']]) {
        const { A, data } = await piece('male', cls, tier, shape);
        assert(data && data.RA && data.RA.length === data.P.length / 3 * 2, `${cls} ${shape}: two arm floors per vertex`);
        const rig = armRig(A);
        let on = 0;
        for (let i = 0; i < data.P.length / 3; i++) for (let li = 0; li < 2; li++) {
          const f = data.RA[i * 2 + li]; if (!(f > 0)) continue;
          on++;
          const ax = rig.axes[li], d = [0, 1, 2].map((k) => data.P[i * 3 + k] - ax.h[k]), s = d[0] * ax.u[0] + d[1] * ax.u[1] + d[2] * ax.u[2];
          const rho = Math.hypot(d[0] - s * ax.u[0], d[1] - s * ax.u[1], d[2] - s * ax.u[2]);
          assert(f <= rho + 1e-6, `${cls} ${shape}: a floor ${(f * 1000).toFixed(1)} mm past its rest ${(rho * 1000).toFixed(1)} mm`);
        }
        assert(on > 50, `${cls} ${shape}: ${on} floors set`);
      }
      for (const [cls, tier, shape] of [['warden', 'raid', 'cuirass'], ['mender', 'raid', 'skirt'], ['warden', 'raid', 'boots']]) {
        const { data } = await piece('male', cls, tier, shape);
        assert(data && !data.RA, `${cls} ${shape}: no arm floors`);
      }
    },
  },
  {
    name: 'fit4 arm push: at rest nothing moves; posed, it only ever moves a vertex out from the arm\'s axis, and never deeper into the trunk',
    async fn() {
      const THREE = await import('../../src/vendor/three/three.module.min.js');
      const { armRig, applyArmPush, trunkEllipse } = await import('../../src/render3d/outfit/push.js');
      const { A, data } = await piece('male', 'inkblade', 'raid', 'pauldron');
      const rig = armRig(A), nb = A.names.length, I = new Float32Array(nb * 16);
      for (let b = 0; b < nb; b++) I.set(new THREE.Matrix4().elements, b * 16);
      for (let i = 0; i < data.P.length / 3; i += 7) {
        const p = [data.P[i * 3], data.P[i * 3 + 1], data.P[i * 3 + 2]], q = p.slice();
        applyArmPush(q, I, data.RA, i, rig, data.P);
        assert(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 1e-6, `vertex ${i} moved at rest`);
      }
      // the left upper arm raised 100 degrees about the shoulder (the shield overhead): the arm's bone matrix only
      const M = I.slice(), bi = rig.bones[0], h = rig.axes[0].h;
      const R = new THREE.Matrix4().makeTranslation(h[0], h[1], h[2]).multiply(new THREE.Matrix4().makeRotationZ(100 * Math.PI / 180)).multiply(new THREE.Matrix4().makeTranslation(-h[0], -h[1], -h[2]));
      M.set(R.elements, bi * 16);
      const T = trunkEllipse(A), el = (q) => (q[0] / T.a) ** 2 + ((q[2] - T.cz) / T.b) ** 2;
      const toArm = (q) => { const inv = new THREE.Matrix4().copy(R).invert(), v = new THREE.Vector3(...q).applyMatrix4(inv), d = [v.x - h[0], v.y - h[1], v.z - h[2]], u = rig.axes[0].u, s = d[0] * u[0] + d[1] * u[1] + d[2] * u[2]; return Math.hypot(d[0] - s * u[0], d[1] - s * u[1], d[2] - s * u[2]); };
      let moved = 0;
      for (let i = 0; i < data.P.length / 3; i++) {
        if (!(data.RA[i * 2] > 0)) continue;
        // skin by the piece's own weights (upper arm and collarbone, the rest identity)
        const p = [0, 0, 0];
        for (let k = 0; k < 4; k++) { const w = data.W[i * 4 + k]; if (!w) continue; const e = data.J[i * 4 + k] * 16, x = data.P[i * 3], y = data.P[i * 3 + 1], z = data.P[i * 3 + 2]; for (let r = 0; r < 3; r++) p[r] += w * (M[e + r] * x + M[e + 4 + r] * y + M[e + 8 + r] * z + M[e + 12 + r]); }
        const q = p.slice(); applyArmPush(q, M, data.RA, i, rig, data.P);
        if (Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 1e-6) continue;
        moved++;
        assert(toArm(q) >= toArm(p) - 1e-6, `vertex ${i}: pushed towards the arm`);
        assert(el(q) >= Math.min(el(p), 0.6) - 1e-6 || q[1] > T.y0, `vertex ${i}: pushed into the trunk`);
      }
      assert(moved > 20, `${moved} vertices pushed out with the arm raised`);
    },
  },
  {
    name: 'fit4 shader: the outfit material reads aPushA (vec2) and the arm and trunk uniforms, set from the body',
    async fn() {
      const { PUSH_VERT_PARS, PUSH_VERT_MAIN, pushUniforms, armRig, ARM_PUSH } = await import('../../src/render3d/outfit/push.js');
      assert(PUSH_VERT_PARS.includes('attribute vec2 aPushA') && PUSH_VERT_PARS.includes('vec3 lr_armpush('), 'the arm push in the vertex shader');
      assert(PUSH_VERT_MAIN.includes('lr_armpush(lrA, getBoneMatrix(uArmB.x)') && PUSH_VERT_MAIN.includes('getBoneMatrix(uArmB.y)'), 'both arms pushed');
      const { outfitMaterial } = await import('../../src/render3d/outfit/material.js');
      const { loadBody } = await import('../../tools/outfitforge/clipcheck.mjs');
      const A = (await loadBody('female')).A, mat = outfitMaterial('plate', { dyes: {} }), U = mat.userData.outfit;
      pushUniforms(A, U);
      const rig = armRig(A);
      eq(U.uArmB.value.x, rig.bones[0], 'left upper arm'); eq(U.uArmB.value.y, rig.bones[1], 'right upper arm');
      eq(U.uTrB.value, A.bone('spine_03'), 'the chest bone');
      assert(U.uTrE.value.x > 0.08 && U.uTrE.value.y > 0.06, `trunk ellipse ${U.uTrE.value.x.toFixed(3)} x ${U.uTrE.value.y.toFixed(3)}`);
      eq(U.uArmS.value.x, ARM_PUSH.s0, 'fade start');
      assert(!('ENV' in ARM_PUSH) && typeof ARM_PUSH.mode === 'undefined', 'no tuning switches left');
    },
  },
  {
    name: 'fit4 armpit: the mantle and the hood drape keep out from under the arm (at least 80% fewer points there than uncut)',
    async fn() {
      const { buildPiece, ARMPIT } = await import('../../src/render3d/outfit/shapes.js');
      let checked = 0;
      for (const base of ['male', 'female']) for (const [cls, tier, shape] of [['mender', 'band3', 'mantle'], ['warden', 'raid', 'mantle'], ['wayfinder', 'band3', 'hood']]) {
        const { A, d, data } = await piece(base, cls, tier, shape);
        const L = A.L, under = (D) => { let n = 0; for (let i = 0; i < D.P.length / 3; i++) if (Math.abs(D.P[i * 3]) > L.shoulderX - 0.03 && D.P[i * 3 + 1] < L.armY - 0.035 - (d.off || 0.03)) n++; return n; };   // (below the cut by more than the piece's own offset)
        ARMPIT.on = false;
        let uncut;
        try { uncut = under(buildPiece(A, d).data); } finally { ARMPIT.on = true; }
        const now = under(data);
        if (uncut < 30) continue;   // (a short mantle that hardly reaches under the arm on this body)
        checked++;
        assert(now <= 0.2 * uncut, `${base} ${cls} ${shape}: ${now} points under the arm (uncut ${uncut})`);
      }
      // (visuals3: the hood's drape now ends 4 cm inside the shoulder joint, HOOD.wide, and no longer reaches under the
      // arm even uncut: the mantles are what is left to check here; the hood is pinned in qa/tests/visuals3.test.mjs)
      assert(checked >= 3, `${checked} pieces reach under the arm uncut`);
    },
  },
  {
    name: 'fit4 clip check: the worst fit3 cells sink far less (pauldron arm raised, mantle; the hood a little, by its armpit cut)',
    async fn() {
      const { checkOutfit } = await import('../../tools/outfitforge/clipcheck.mjs');
      const { BUILDS } = await import('../../src/data/appearance.js');
      const clips = ['Idle_Loop', 'Jog_Fwd_Loop', 'Sword_Attack', 'LR_Shield_Overhead', 'LR_Staff_Big', 'Spell_Simple_Shoot', 'Pistol_Aim_Neutral'];
      // [base, class, tier, build, shape, fit3's %, at most now]
      for (const [base, cls, tier, b, shape, was, max] of [['male', 'inkblade', 'band3', 0, 'pauldron', 30.2, 15], ['male', 'mender', 'band3', 2, 'mantle', 26.4, 12], ['female', 'wayfinder', 'band3', 3, 'hood', 18.8, 17.5]]) {
        const { outfit } = await piece(base, cls, tier, shape);
        const r = await checkOutfit(base, outfit, { clips, samples: 4, build: BUILDS[b] });
        const p = r.pieces.find((x) => x.shape === shape);
        assert(p.pct <= max, `${base} ${cls} ${tier} ${BUILDS[b].name} ${shape}: ${p.pct}% sunk (fit3 ${was}%, at most ${max}%)`);
      }
    },
  },
  {
    name: 'fit4 cape: below the hips the cape keeps behind the seat when the hips sit back (a crouch), and standing it hangs as before',
    async fn() {
      const src = (await import('node:fs')).readFileSync(new URL('../../src/render3d/hero.js', import.meta.url), 'utf8');
      assert(/CAPE_SEAT = \{ lean: \[/.test(src) && src.includes('seatK') && src.includes('p.addScaledVector(seatB'), 'the seat in addCape');
      // the seat is faded in by how far the hips sit behind the neck: none standing
      const m = src.match(/CAPE_SEAT = \{ lean: \[([\d.]+), ([\d.]+)\]/);
      assert(m && +m[1] >= 0.04 && +m[2] > +m[1], 'no seat while standing (lean under 4 cm)');
    },
  },
  {
    name: 'fit4 helms: the brim ring closes in at the temples and the back (33 to 38 mm off before), whole in front, nothing pokes',
    async fn() {
      const THREE = await import('../../src/vendor/three/three.module.min.js');
      if (!globalThis.document) {
        const grad = { addColorStop() {} };
        const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
        globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
      }
      const { loadGltf } = await import('../../tools/outfitforge/node_gltf.mjs');
      const { helm } = await import('../../src/render3d/gear.js');
      const { helmFit, shapeHelm, BRIM_RING } = await import('../../src/render3d/helm_fit.js');
      const { measureHelm } = await import('../../tools/gearfit/helm_measure.js');
      assert(BRIM_RING.on && BRIM_RING.floor >= 0.85 && BRIM_RING.front >= 30, 'the brim ring: whole 30 degrees or more either side of ahead, never under 0.85');
      for (const base of ['male', 'female']) {
        const g = await loadGltf(`assets3d/ubc/Superhero_${base === 'female' ? 'Female' : 'Male'}_FullBody.gltf`);
        for (const style of ['nasal', 'great', 'sallet']) {
          const o = g.scene.clone(true), bones = {}; o.traverse((b) => { if (b.isBone) bones[b.name] = b; });
          const own = []; o.traverse((m) => { if (m.isSkinnedMesh) own.push(m); });
          for (const m of own) m.bind(new THREE.Skeleton(m.skeleton.bones.map((b) => bones[b.name]), m.skeleton.boneInverses.map((x) => x.clone())), m.bindMatrix.clone());
          o.updateMatrixWorld(true);
          const ch = { o, bones, meshes: { base: own }, spec: { base }, post: [] };
          const hm = helm(style, style === 'nasal' ? {} : { color: '#3d3846', trim: '#c08a3a' });
          const f = helmFit(ch, null, style); assert(f, 'the head is measured');
          shapeHelm(hm, f);
          const h = new THREE.Group(); h.position.set(0, f.y0, f.cz); bones.Head.add(h); h.add(hm); o.updateMatrixWorld(true);
          const m = measureHelm(ch), at = `${base} ${style}`;
          assert(m.worstPokeMm <= 2, `${at}: head through the steel ${m.worstPokeMm} mm`);
          // fit3 left the temples' widest 33.0 to 38.4 mm off (the brim ring, set by the ears behind); now under 30
          assert(m.gaps.temple.max < 30, `${at}: temples ${m.gaps.temple.max} mm off at the widest`);
          assert(m.gaps.temple.min > 5, `${at}: temples ${m.gaps.temple.min} mm at the closest`);
          if (style === 'sallet') assert(m.band != null && m.band <= 12, `${at}: the sallet's band ${m.band} mm off the steel (17.7 before)`);
        }
      }
    },
  },
];
