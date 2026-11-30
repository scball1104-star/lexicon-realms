// Outfit ninth pass (outfit9, 2026-11-30): the crouch walk (Crouch_Fwd_Loop, the stealth walk in actors.js) had no
// ceiling on Warden tasset sinking. outfit8 showed a chair-sit fix can quietly move the sinking into this clip, so it
// now has its own, male and female, by the same method as outfit7.test.mjs (clipcheck, band3 + raid, tasset vertices
// only, share sunk and the deepest sunk vertex), set just above the numbers of the day, and the tassets now hang a
// little more from the hips so the crouch walk sinks about half as much (shapes.js SKIRT_SKIN.tassetBlend).
// Two samples of a walk cycle see only two phases of the stride (a quarter and three quarters of the loop), so the
// same clip is also held at 8 samples, which sees the steps in between.
import { assert } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();
const ITEMS = buildContent().items;

// [samples, share, mm] per body, 568 tasset vertices per body. On int17 9760112 (before this pass):
//   2 samples: male 13.2% (75) at most 41.5 mm, female 7.9% (45) at most 26.7 mm
//   8 samples: male 6.7% (38) at most 63.3 mm, female 7.0% (40) at most 25.9 mm
// outfit9's blend past the hem (shapes.js SKIRT_SKIN.tassetBlend 1.4) took them to, and the ceilings sit just above:
//   2 samples: male 5.3% (30) at most 23.9 mm, female 2.1% (12) at most 26.7 mm
//   8 samples: male 2.1% (12) at most 12.9 mm, female 1.4% (8) at most 17.1 mm
export const CROUCH_WALK_CAP = {
  male: [[2, 0.06, 26], [8, 0.026, 15]],
  female: [[2, 0.026, 29], [8, 0.018, 19]],
};

export const tests = [
  {
    name: 'outfit9: Warden tassets in the crouch walk (Crouch_Fwd_Loop) stay under their own ceiling, male and female',
    async fn() {
      const { checkOutfit } = await import('../../tools/outfitforge/clipcheck.mjs');
      const { outfitFor } = await import('../../src/render3d/outfit/catalog.js');
      const { equipFor } = await import('../../tools/outfitforge/looks.js');
      for (const [base, caps] of Object.entries(CROUCH_WALK_CAP)) for (const [samples, share, mm] of caps) {
        let n = 0, k = 0, worstMm = 0;
        for (const tier of ['band3', 'raid']) {
          const o = outfitFor({ cls: 'warden', base, equip: equipFor('warden', tier, ITEMS), items: ITEMS, lk: {} });
          const r = await checkOutfit(base, o, { clips: ['Crouch_Fwd_Loop'], samples });
          for (const p of r.pieces) if (p.open === 'tassets') { n += p.verts; k += p.sunk; worstMm = Math.max(worstMm, p.worstMm); }
        }
        assert(n > 500, `${base}: the tassets are there (${n} vertices)`);
        assert(k / n <= share, `${base} x${samples}: ${(100 * k / n).toFixed(1)}% of tasset vertices sink in the crouch walk (ceiling ${(100 * share).toFixed(1)}%)`);
        assert(worstMm <= mm, `${base} x${samples}: the deepest tasset vertex is ${worstMm} mm inside (ceiling ${mm} mm)`);
      }
    },
  },
];
