// Outfit seventh pass (outfit7, 2026-11-30): the open outfit follow-ups.
// - The Far Tether legendary bow is held at its grip like gear.js bow() (outfit3 moved the grip to the socket; this
//   checks the belly of the bow sits in the fist and both bows use the same hand socket).
// - Inkblade capes wore the look colour nearly raw (#1c1c28 lifted only to #242433) and read black beside a coat of
//   the same look colour that the catalog lightens: an Inkblade cape now wears its coat's own colour.
// - Warden tassets: the plates followed the thigh 85% at the hem, so a raised thigh carried them into the belly and
//   the crease (crouch 33%, sit 26% of their vertices sank). They now hang more from the hips (60% at the hem, the
//   blend down the whole plate) and outfit4's leg push lifts them over a raised thigh like a hinged plate.
// - Brannoch (lf_brannoch, Lampfall) had no NPC look, so the id hash drew him on the female body.
// outfit8 (2026-11-30): the tasset check said it bounded the sinking per clip but only bounded the three clips together;
// each clip now has its own ceiling (share and depth), set just above the 2026-11-30 numbers.
import fs from 'node:fs';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { buildContent } from '../../src/data/maps/index.js';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();
const ITEMS = buildContent().items;
const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const lum = (h) => { const p = parseInt(h.slice(1), 16); return (0.2126 * ((p >> 16) & 255) + 0.7152 * ((p >> 8) & 255) + 0.0722 * (p & 255)) / 255; };

export const tests = [
  {
    name: 'outfit7: the Far Tether bow sits in the fist like the plain bow (grip and belly at the socket, same socket offset)',
    async fn() {
      const { farTetherBow } = await import('../../src/render3d/legend_kit.js');
      const g = farTetherBow(); g.updateMatrixWorld(true);
      const limb = g.children.find((m) => m.isMesh && m.geometry.type === 'TubeGeometry');
      const P = limb.geometry.attributes.position;
      // the belly: the limb's tube points nearest the grip height lie on the grip (within the tube radius and a little)
      let near = Infinity;
      for (let i = 0; i < P.count; i++) if (Math.abs(P.getY(i)) < 0.02) near = Math.min(near, Math.hypot(P.getX(i), P.getZ(i)));
      assert(near < 0.03, `the bow's belly is at the grip (${(near * 100).toFixed(1)} cm)`);
      const grip = g.children.find((m) => m.isMesh && m.geometry.type === 'CylinderGeometry');
      assert(grip.position.length() < 1e-6, 'the grip is at the socket origin');
      const lk = read('src/render3d/legend_kit.js'), gear = read('src/render3d/gear.js');
      // bodyfit: both are now held across the palm by the same grip (it was the same fixed offset)
      assert(/farTetherBow\(\); wield\(ch, b, 'L', \{ grip: \{ across: true, aim: true, slide: true, turn: 0\.7 \} \}\)/.test(lk), 'Far Tether is held by the plain bow grip');
      assert(/BOW_GRIP = \{ across: true, aim: true, slide: true, turn: 0\.7 \}/.test(gear) && /bow\(\{ glow: gc \}\); wield\(ch, b, 'L', \{ grip: BOW_GRIP \}\)/.test(gear), 'the plain bow uses the same grip');
    },
  },
  {
    name: 'outfit7: an Inkblade cape wears its coat\'s colour (no longer near black); other classes keep the lifted look colour',
    async fn() {
      const { heroSpec } = await import('../../src/render3d/gear.js');
      const { equipFor } = await import('../../tools/outfitforge/looks.js');
      for (const tier of ['band1', 'band3', 'dungeon', 'raid']) for (const look of [0, 1, 2]) {
        const spec = heroSpec('inkblade', look, equipFor('inkblade', tier, ITEMS), ITEMS, null);
        if (!spec.cape) continue;
        const coat = spec.outfit.dyes.chest.primary;
        assert(lum(coat) > 0.17, `inkblade ${tier} look ${look}: the coat colour ${coat} reads (${lum(coat).toFixed(3)})`);
      }
      const src = read('src/render3d/gear.js');
      assert(/const coat = spec\.cls === 'inkblade' && spec\.outfit && spec\.outfit\.dyes && spec\.outfit\.dyes\.chest \? spec\.outfit\.dyes\.chest\.primary : null;/.test(src), 'gear.js takes the Inkblade coat colour');
      assert(/const capeCol = coat \|\| liftTo\(c\.color, LUM_FLOOR\.primary \/ 0\.9\)/.test(src) && src.includes('woolTex(capeCol'), 'the cape is dyed with it, others with the lift');
    },
  },
  {
    name: 'outfit7: Warden tassets sink far less in a crouch and a sit (and each of the three under its own ceiling, outfit8), and not at all in a walk or a jog',
    async fn() {
      const { checkOutfit } = await import('../../tools/outfitforge/clipcheck.mjs');
      const { SKIRT_SKIN } = await import('../../src/render3d/outfit/shapes.js');
      const { outfitFor } = await import('../../src/render3d/outfit/catalog.js');
      const { equipFor } = await import('../../tools/outfitforge/looks.js');
      eq(SKIRT_SKIN.tassetFollow, 0.6, 'tassets follow the thigh up to 60% (48% at the hem with the outfit9 blend)'); eq(SKIRT_SKIN.tassetBlend, 1.4, 'blended down the whole plate and past the hem (outfit9)');
      const run = async (clips) => {
        let n = 0, k = 0, worstMm = 0;
        for (const tier of ['band3', 'raid']) {
          const o = outfitFor({ cls: 'warden', base: 'male', equip: equipFor('warden', tier, ITEMS), items: ITEMS, lk: {} });
          const r = await checkOutfit('male', o, { clips, samples: 2 });
          for (const p of r.pieces) if (p.open === 'tassets') { n += p.verts; k += p.sunk; worstMm = Math.max(worstMm, p.worstMm); }
        }
        return { share: n ? k / n : 0, worstMm };
      };
      const hard = ['Crouch_Idle_Loop', 'LR_Sit_Down', 'Sitting_Idle_Loop'];
      const now = (await run(hard)).share;
      const keep = { f: SKIRT_SKIN.tassetFollow, b: SKIRT_SKIN.tassetBlend };
      SKIRT_SKIN.tassetFollow = null; SKIRT_SKIN.tassetBlend = null;   // the catalog's 0.85 and the 0.6 blend: before outfit7
      let before;
      try { before = (await run(hard)).share; } finally { SKIRT_SKIN.tassetFollow = keep.f; SKIRT_SKIN.tassetBlend = keep.b; }
      // the three clips together: well under the old weights (this sum alone let one clip get worse unseen, outfit8)
      assert(now < before * 0.6, `tasset sinking in crouch and sit ${(100 * now).toFixed(1)}% vs ${(100 * before).toFixed(1)}% before`);
      // outfit8: each clip on its own, held just above where it is now (2026-11-30, band3 + raid, male, 2 samples:
      // crouch 0.5%, floor sit 0.0%, chair sit 9.7% of 568 tasset vertices, chair sit at most 17.9 mm deep). The chair sit
      // is the price of the hip-hung plates: their top inner corners ride the pelvis and the raised thigh swallows them at
      // the groin. These ceilings keep it from drifting further; outfit4.test.mjs bounds how far the leg push leaves a
      // tasset vertex inside the other leg in the same sit.
      // outfit9 (2026-11-30): the blend past the hem (tassetBlend 1.4) lowered them to crouch 0.0%, floor sit 0.0%, chair
      // sit 5.5% (31 of 568) at most 16.7 mm; the ceilings follow (the crouch walk's are in outfit9.test.mjs).
      const cap = { Crouch_Idle_Loop: [0.005, 12], LR_Sit_Down: [0.005, 12], Sitting_Idle_Loop: [0.06, 18] };   // [share, mm]
      for (const [clip, [share, mm]] of Object.entries(cap)) {
        const r = await run([clip]);
        assert(r.share <= share, `${clip}: ${(100 * r.share).toFixed(1)}% of tasset vertices sink (ceiling ${(100 * share).toFixed(1)}%)`);
        assert(r.worstMm <= mm, `${clip}: the deepest tasset vertex is ${r.worstMm} mm inside (ceiling ${mm} mm)`);
      }
      const move = (await run(['Walk_Loop', 'Jog_Fwd_Loop'])).share;
      eq(move, 0, 'no tasset vertex sinks in a walk or a jog');
    },
  },
  {
    name: 'outfit7: Brannoch the elk herder is drawn on the male peasant body',
    async fn() {
      const { npcSpec } = await import('../../src/render3d/gear.js');
      const s = npcSpec('lf_brannoch', 'npc_elder');
      eq(s.base, 'male', 'male body');
      for (const k of ['body', 'arms', 'legs', 'feet']) assert(/^Male_Peasant_/.test(s.parts[k]), `${k}: ${s.parts[k]}`);
    },
  },
];
