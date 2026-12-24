// Outfit fifth pass (outfit5, 2026-11-29): a skirt's hem trim stays a hem in a sit. The Wayfinder raid's "teal
// patches" in a sit-down and a mounted sit were its own hem trim smeared over the knee: the dye channel is per vertex
// and blends across the last 6 cm band of quads, and the knee drape stretched that band. Now two rows 4 mm apart
// carry the colour step (on the old quads, so the skirt at rest is unchanged), and the drape's shares are worked out
// per vertex (aDrape), the trim rows taking the share of the row where the trim starts. The shader reads the leg
// bones once (outfit4 read them 14 times per skirt vertex).
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { outfitFor } from '../../src/render3d/outfit/catalog.js';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();
const { equipFor } = await import('../../tools/outfitforge/looks.js');
const ITEMS = buildContent().items;
const outfit = (cls, tier, base = 'female') => outfitFor({ cls, base, equip: equipFor(cls, tier, ITEMS), items: ITEMS, lk: {} });

export const tests = [
  {
    name: 'outfit5: the Wayfinder raid skirt\'s hem trim grows less than 1.5x in a sit-down, a mounted sit and a chair sit (it grew about 4x)',
    async fn() {
      const { checkHems } = await import('../../tools/outfitforge/hemcheck.mjs');
      for (const base of ['female', 'male']) {
        const r = await checkHems(base, outfit('wayfinder', 'raid', base), { clips: ['LR_Sit_Down', 'LR_Mount_Sit', 'Sitting_Idle_Loop'], samples: 4 });
        const split = r.pieces.find((p) => p.piece.startsWith('leather/split'));
        assert(split && split.worst < 1.5, `${base} split skirt trim grows ${split && split.worst}x`);
      }
    },
  },
  {
    name: 'outfit5: the hem split: whole channels, the trim rows of a column share one drape share; a primary hem and the Mender robe are left as they were',
    async fn() {
      const { buildPiece, HEM_SPLIT } = await import('../../src/render3d/outfit/shapes.js');
      const { drapeShares } = await import('../../src/render3d/outfit/push.js');
      const { body } = await import('../../tools/outfitforge/hemcheck.mjs');
      eq(HEM_SPLIT, true, 'hem split on');
      const A = (await body('female')).A;
      const split = outfit('wayfinder', 'raid').pieces.find((p) => p.open === 'split');
      const D = buildPiece(A, split).data, n = D.P.length / 3;
      for (let i = 0; i < n; i++) assert(Number.isInteger(D.D[i * 2]), 'whole channel');
      assert(D.K && D.K.length === n * 2, 'the skirt carries 2 drape shares per vertex');
      const trimCh = Math.max(...Array.from({ length: n }, (_, i) => D.D[i * 2]));
      const byCol = new Map();
      for (let i = 0; i < n; i++) if (D.D[i * 2] === trimCh) {
        const k = `${D.P[i * 3].toFixed(3)},${D.P[i * 3 + 2].toFixed(3)}`, f = D.K[i * 2] + D.K[i * 2 + 1];
        const e = byCol.get(k) || [Infinity, -Infinity]; e[0] = Math.min(e[0], f); e[1] = Math.max(e[1], f); byCol.set(k, e);
      }
      let spread = 0; for (const [, e] of byCol) spread = Math.max(spread, e[1] - e[0]);
      assert(byCol.size > 20 && spread < 0.02, `trim rows of one column share the drape (${byCol.size} columns, spread ${spread})`);
      // the Mender raid robe and overskirt end well below the knee: exactly the shares outfit4 gave them
      for (const d of outfit('mender', 'raid').pieces.filter((p) => p.shape === 'skirt')) {
        const M = buildPiece(A, d).data;
        if (!M.K) continue;
        const K0 = drapeShares(A, M, { yTrim: null });
        let m = 0; for (let i = 0; i < M.K.length; i++) m = Math.max(m, Math.abs(M.K[i] - K0[i]));
        assert(m < 1e-6, `mender ${d.open}: drape unchanged (${m})`);
      }
      // a primary hem (the Wayfinder's panels, the Warden's tabard) keeps its old rows: no extra rows, no clamp
      const panels = buildPiece(A, outfit('wayfinder', 'raid').pieces.find((p) => p.open === 'panels')).data;
      const chs = new Set(); for (let i = 0; i < panels.D.length; i += 2) chs.add(panels.D[i]);
      eq(chs.size, 2, 'panels: cloth and trim only');
    },
  },
  {
    name: 'outfit5: the shader reads aDrape (vec2) and the leg bones once; the CPU drape reads the same shares; boots carry none',
    async fn() {
      const { PUSH_VERT_PARS, PUSH_VERT_MAIN, PUSH_NORMAL_MAIN } = await import('../../src/render3d/outfit/push.js');
      assert(PUSH_VERT_PARS.includes('attribute vec2 aDrape') && !/attribute vec4 a(Push|Drape)/.test(PUSH_VERT_PARS), 'aDrape vec2, no vec4');
      const reads = (s) => (s.match(/getBoneMatrix\(/g) || []).length;
      // (fit4: the upper arm push has its own block, read only by the shoulder pieces: its three bones are counted apart)
      const armAt = PUSH_VERT_MAIN.indexOf('if (aPushA.x'), legMain = armAt >= 0 ? PUSH_VERT_MAIN.slice(0, armAt) : PUSH_VERT_MAIN;
      assert(reads(PUSH_NORMAL_MAIN) + reads(legMain) <= 5, `leg bone reads ${reads(PUSH_NORMAL_MAIN) + reads(legMain)} (outfit4: 14)`);
      if (armAt >= 0) assert(reads(PUSH_VERT_MAIN.slice(armAt)) <= 3, 'the arm push reads its two upper arms and the chest once each');
      assert(PUSH_NORMAL_MAIN.includes('aDrape') && !PUSH_VERT_MAIN.includes('skinWeight'), 'the shares come from the attribute');
      const { outfitGeometry } = await import('../../src/render3d/outfit/index.js');
      const { body } = await import('../../tools/outfitforge/hemcheck.mjs');
      const { kinds } = outfitGeometry((await body('male')).A, outfit('mender', 'raid', 'male').pieces, 'male|o5test');
      const cloth = kinds.get('cloth'), leather = kinds.get('leather');
      assert(cloth.K && cloth.K.length === cloth.P.length / 3 * 2, 'the joined robe carries the drape shares');
      assert(!leather || !leather.K, 'boots carry none');
    },
  },
];
