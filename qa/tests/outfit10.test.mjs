// Outfit tenth pass (outfit10, 2026-11-30): outfit9's tasset blend (shapes.js SKIRT_SKIN.tassetBlend 1.4) left the
// outer corner of the right plate's hem in the back of the right calf in the female Sword_Attack (6 raid tasset
// vertices, 14.4 mm at 4 samples), and no test bounded that clip. It now has its own ceiling, male and female, by the
// same method as outfit7.test.mjs and outfit9.test.mjs (clipcheck, band3 + raid, tasset vertices only, share sunk and
// the deepest sunk vertex). Two samples of this clip miss the swing (0 sunk even with the corner in the calf), so it
// is held at 4 and 8 samples. The fix: a tasset's floor round each calf is the shin's widest radius all round
// (push.js pushRadii shinAround, shapes.js SKIRT_SKIN.tassetShin), because a plate that rides the hips and the thigh
// can meet the shin from any side when the knee folds; the floor under the plate at rest was the thin front of the shin.
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();
const ITEMS = buildContent().items;

// [samples, share, mm] per body, 568 tasset vertices per body. On 5e11d14 (outfit9, before this pass):
//   female 4 samples 1.06% (6) at most 14.4 mm, 8 samples 1.06% (6) at most 13.9 mm (all 6 in the raid plates);
//   male 0 at 4 and 8 samples
// with the shin floor all round: 0 sunk on both bodies at 4 and 8 samples. The ceilings are outfit7's for a clip that
// sinks nothing (0.5%, 12 mm), under the 5e11d14 numbers.
export const SWORD_CAP = {
  male: [[4, 0.005, 12], [8, 0.005, 12]],
  female: [[4, 0.005, 12], [8, 0.005, 12]],
};

async function swordRow(base, samples) {
  const { checkOutfit } = await import('../../tools/outfitforge/clipcheck.mjs');
  const { outfitFor } = await import('../../src/render3d/outfit/catalog.js');
  const { equipFor } = await import('../../tools/outfitforge/looks.js');
  let n = 0, k = 0, worstMm = 0;
  for (const tier of ['band3', 'raid']) {
    const o = outfitFor({ cls: 'warden', base, equip: equipFor('warden', tier, ITEMS), items: ITEMS, lk: {} });
    const r = await checkOutfit(base, o, { clips: ['Sword_Attack'], samples });
    for (const p of r.pieces) if (p.open === 'tassets') { n += p.verts; k += p.sunk; worstMm = Math.max(worstMm, p.worstMm); }
  }
  return { n, k, worstMm };
}

export const tests = [
  {
    name: 'outfit10: Warden tassets in the sword swing (Sword_Attack) stay under their own ceiling, male and female, at 4 and 8 samples',
    async fn() {
      const { SKIRT_SKIN } = await import('../../src/render3d/outfit/shapes.js');
      eq(SKIRT_SKIN.tassetShin, true, 'tassets keep clear of the whole shin');
      eq(SKIRT_SKIN.tassetBlend, 1.4, 'outfit9\'s blend past the hem stays');
      for (const [base, caps] of Object.entries(SWORD_CAP)) for (const [samples, share, mm] of caps) {
        const { n, k, worstMm } = await swordRow(base, samples);
        assert(n > 500, `${base}: the tassets are there (${n} vertices)`);
        assert(k / n <= share, `${base} x${samples}: ${(100 * k / n).toFixed(1)}% of tasset vertices sink in the sword swing (ceiling ${(100 * share).toFixed(1)}%)`);
        assert(worstMm <= mm, `${base} x${samples}: the deepest tasset vertex is ${worstMm} mm inside (ceiling ${mm} mm)`);
      }
      // the ceiling sees the outfit9 corner: without the shin floor the female swing goes over it again
      SKIRT_SKIN.tassetShin = false;
      let off;
      try { off = await swordRow('female', 4); } finally { SKIRT_SKIN.tassetShin = true; }
      assert(off.k / off.n > SWORD_CAP.female[0][1] && off.worstMm > SWORD_CAP.female[0][2], `without the shin floor: ${off.k} of ${off.n} sink, up to ${off.worstMm} mm`);
    },
  },
  {
    name: 'outfit10: the shin floor changes only tasset calf floors, and moves nothing at rest',
    async fn() {
      const { loadGltf } = await import('../../tools/outfitforge/node_gltf.mjs');
      const { analyseBody } = await import('../../src/render3d/outfit/body.js');
      const { SKIRT_SKIN, buildPiece } = await import('../../src/render3d/outfit/shapes.js');
      const { applyPush, pushRig } = await import('../../src/render3d/outfit/push.js');
      const { outfitFor } = await import('../../src/render3d/outfit/catalog.js');
      const { equipFor } = await import('../../tools/outfitforge/looks.js');
      const g = await loadGltf('assets3d/ubc/Superhero_Female_FullBody.gltf');
      let sm = null; g.scene.traverse((m) => { if (m.isSkinnedMesh && m.geometry.attributes.position.count > 5000) sm = m; });
      const A = analyseBody(sm, 'female'), rig = pushRig(A);
      const I = new Float32Array(A.names.length * 16);
      for (let i = 0; i < A.names.length; i++) I.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], i * 16);
      const o = outfitFor({ cls: 'warden', base: 'female', equip: equipFor('warden', 'raid', ITEMS), items: ITEMS, lk: {} });
      let raised = 0;
      for (const d of o.pieces.filter((p) => p.shape === 'skirt')) {
        const on = buildPiece(A, d).data;
        SKIRT_SKIN.tassetShin = false;
        let off;
        try { off = buildPiece(A, d).data; } finally { SKIRT_SKIN.tassetShin = true; }
        for (let i = 0; i < on.R.length; i++) {
          const dr = on.R[i] - off.R[i];
          if (d.open !== 'tassets' || i % 4 < 2) { assert(Math.abs(dr) < 1e-7, `${d.open || 'closed'} skirt floor ${i % 4} unchanged`); continue; }
          assert(dr > -1e-7, 'a calf floor only ever grows');
          if (dr > 1e-6) raised++;
        }
        for (let i = 0; i < on.P.length / 3; i++) {
          const p = [on.P[i * 3], on.P[i * 3 + 1], on.P[i * 3 + 2]], q = p.slice();
          applyPush(q, I, on.R, i, rig);
          assert(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 1e-6, `${d.open || 'closed'} skirt vertex ${i} does not move at rest`);
        }
      }
      assert(raised > 50, `the raid tassets' calf floors are raised (${raised})`);
    },
  },
];
