// Outfit third pass (outfit3, 2026-11-29): what outfit2 left open stays fixed. The lap fold (outfit/lap.js, the same
// correction in the vertex shader and in clipcheck) is built but OFF (fix pass: it let robe layers show through in a
// sit), so the skirts are outfit2's; switched on it is nothing at rest or in a stride; the Far Tether bow's grip
// sits in the hand like gear.js bow(); a near black cape colour is lifted to the garments' brightness floor; the
// crotch search in analyseBody is faster and gives the same answer.
import { assert, eq } from './_helpers.mjs';
import fs from 'node:fs';
import { buildContent } from '../../src/data/maps/index.js';
import { outfitFor, liftTo, LUM_FLOOR } from '../../src/render3d/outfit/catalog.js';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();
const { equipFor } = await import('../../tools/outfitforge/looks.js');
const ITEMS = buildContent().items;
const lum = (h) => { const p = parseInt(h.slice(1), 16); return (0.2126 * ((p >> 16) & 255) + 0.7152 * ((p >> 8) & 255) + 0.0722 * (p & 255)) / 255; };

// outfit2's weights: no fold, no calf share, the tassets' bare pelvis blend (outfit4: and no leg push-out or knee
// drape, push.js, which are on by default now)
async function withOutfit2Weights(fn) {
  const { SKIRT_SKIN } = await import('../../src/render3d/outfit/shapes.js');
  const { DRAPE } = await import('../../src/render3d/outfit/push.js');
  const keep = { ...SKIRT_SKIN }, drape = DRAPE.on;
  Object.assign(SKIRT_SKIN, { lap: false, calf: 0, calfFront: 0, tasset: 'old', push: false }); DRAPE.on = false;
  try { return await fn(); } finally { Object.assign(SKIRT_SKIN, keep); DRAPE.on = drape; }
}
const skirtsOf = (cls, tier, base = 'male') => {
  const o = outfitFor({ cls, base, equip: equipFor(cls, tier, ITEMS), items: ITEMS });
  o.pieces = o.pieces.filter((p) => p.shape === 'skirt');
  return o;
};

export const tests = [
  {
    name: 'outfit3 fix pass: the lap fold is off by default and the skirts are exactly those of outfit2 (no layer shows through a sit)',
    async fn() {
      const { SKIRT_SKIN, buildPiece } = await import('../../src/render3d/outfit/shapes.js');
      eq(SKIRT_SKIN.lap, false, 'fold off'); eq(SKIRT_SKIN.calf, 0, 'no calf share'); eq(SKIRT_SKIN.calfFront, 0, 'no calf share at the front'); eq(SKIRT_SKIN.tasset, 'old', 'tassets on the first pass blend');
      const { checkOutfit } = await import('../../tools/outfitforge/clipcheck.mjs');
      const o = skirtsOf('mender', 'raid', 'female');
      const now = await checkOutfit('female', o, { clips: ['Sitting_Idle_Loop'], samples: 2 });
      const old = await withOutfit2Weights(() => checkOutfit('female', o, { clips: ['Sitting_Idle_Loop'], samples: 2 }));
      // outfit4: the weights are still outfit2's, and the leg push-out (push.js) only ever takes sinking away
      assert(now.sunk <= old.sunk, `no more sinking than outfit2 in a sit: ${now.sunk} vs ${old.sunk}`);
      const { loadGltf } = await import('../../tools/outfitforge/node_gltf.mjs');
      const { analyseBody } = await import('../../src/render3d/outfit/body.js');
      const g = await loadGltf('assets3d/ubc/Superhero_Female_FullBody.gltf');
      let sm = null; g.scene.traverse((m) => { if (m.isSkinnedMesh && m.geometry.attributes.position.count > 5000) sm = m; });
      const A = analyseBody(sm, 'female');
      for (const d of outfitFor({ cls: 'mender', base: 'female', equip: equipFor('mender', 'raid', ITEMS), items: ITEMS }).pieces) assert(!buildPiece(A, d).data.Q, `${d.shape} carries no fold data`);
    },
  },
  {
    name: 'outfit3: when switched on, the fold is carried by the skirt data, does nothing at rest or in a small stride, and the shader has it',
    async fn() {
      const { lapLift, LAP_VERT_MAIN, LAP_VERT_PARS } = await import('../../src/render3d/outfit/lap.js');
      const { outfitGeometry } = await import('../../src/render3d/outfit/index.js');
      const { OUTFIT_PROGRAM_KEY } = await import('../../src/render3d/outfit/material.js');
      const { loadGltf } = await import('../../tools/outfitforge/node_gltf.mjs');
      const { analyseBody } = await import('../../src/render3d/outfit/body.js');
      const g = await loadGltf('assets3d/ubc/Superhero_Male_FullBody.gltf');
      let sm = null; g.scene.traverse((m) => { if (m.isSkinnedMesh && m.geometry.attributes.position.count > 5000) sm = m; });
      const A = analyseBody(sm, 'male');
      const o = outfitFor({ cls: 'mender', equip: equipFor('mender', 'band3', ITEMS), items: ITEMS });
      const { SKIRT_SKIN } = await import('../../src/render3d/outfit/shapes.js');
      SKIRT_SKIN.lap = true;   // the switch a later pass would turn on (geometry key 'lap3' keeps the piece cache apart)
      let kinds;
      try { ({ kinds } = outfitGeometry(A, o.pieces, 'male|lap3')); } finally { SKIRT_SKIN.lap = false; }
      const cloth = kinds.get('cloth');
      assert(cloth && cloth.Q, 'the robe carries the fold offsets');
      eq(cloth.Q.length, (cloth.P.length / 3) * 7, '7 per vertex');
      let k = 0; for (let i = 6; i < cloth.Q.length; i += 7) if (cloth.Q[i] > 0) k++;
      assert(k > 100, `robe vertices that take the fold: ${k}`);
      // identity matrices (rest): no lift; a thigh swung 30 degrees forward (a stride): no lift; 100 degrees: all
      const n = A.names.length, M = new Float32Array(n * 16);
      for (let i = 0; i < n; i++) M.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], i * 16);
      const ip = A.bone('pelvis'), it = A.bone('thigh_l'), u = [0, -1, 0];
      eq(lapLift(M, ip, it, u), 0, 'rest');
      const rotX = (deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
      M.set(rotX(-30), it * 16); eq(lapLift(M, ip, it, u), 0, 'a 30 degree stride');
      M.set(rotX(-100), it * 16); assert(lapLift(M, ip, it, u) > 0.99, 'a sit: the whole fold');
      M.set(rotX(30), it * 16); eq(lapLift(M, ip, it, u), 0, 'backwards: none');
      assert(LAP_VERT_PARS.includes('aLapK') && LAP_VERT_MAIN.includes('getBoneMatrix'), 'shader side present');
      const src = fs.readFileSync('src/render3d/outfit/material.js', 'utf8');
      assert(src.includes("'#include <skinning_vertex>' + LAP_VERT_MAIN") && OUTFIT_PROGRAM_KEY.startsWith('lr_outfit_'), 'the outfit material adds the fold after skinning');
    },
  },
  {
    name: 'outfit3: the Far Tether bow grip sits in the hand (the socket origin), its rope behind',
    async fn() {
      const THREE = await import('../../src/vendor/three/three.module.min.js');
      const { farTetherBow } = await import('../../src/render3d/legend_kit.js');
      const g = farTetherBow();
      g.updateMatrixWorld(true);
      // the limbs and the rope only (the hook on its swing group hangs at the upper tip and swings)
      const box = new THREE.Box3();
      for (const m of g.children) if (m !== g.userData.hook) box.expandByObject(m);
      assert(box.max.z < 0.04, `nothing of the bow sits far in front of the hand (max z ${box.max.z.toFixed(3)})`);
      assert(box.min.z < -0.15, 'the rope and tips sit behind the grip');
    },
  },
  {
    name: 'outfit3: a near black cape colour is lifted to the garments\' brightness floor, its hue kept; gear.js uses it',
    fn() {
      for (const c of ['#1c1c28', '#000000', '#0a0410']) {
        const l = liftTo(c, LUM_FLOOR.primary / 0.9);
        assert(lum(l) >= LUM_FLOOR.primary / 0.9 - 0.01, `${c} -> ${l} (${lum(l).toFixed(3)})`);
      }
      const p = parseInt(liftTo('#1c1c28', LUM_FLOOR.primary / 0.9).slice(1), 16);
      assert((p & 255) > ((p >> 16) & 255), 'the Inkblade blue-black stays blue-black');
      eq(liftTo('#2c3f6a', LUM_FLOOR.primary / 0.9), '#2c3f6a', 'a readable cape is untouched');
      const src = fs.readFileSync('src/render3d/gear.js', 'utf8');
      assert(/const capeCol = (coat \|\| )?liftTo\(c\.color, LUM_FLOOR\.primary \/ 0\.9\)/.test(src) && src.includes('woolTex(capeCol'), 'the cape is dyed with the lifted colour');
    },
  },
  {
    name: 'outfit3: the faster crotch search finds the same crotch on both bodies',
    async fn() {
      const { loadGltf } = await import('../../tools/outfitforge/node_gltf.mjs');
      const { analyseBody } = await import('../../src/render3d/outfit/body.js');
      for (const [b, want] of [['Male', 0.8991], ['Female', 0.8718]]) {
        const g = await loadGltf(`assets3d/ubc/Superhero_${b}_FullBody.gltf`);
        let sm = null; g.scene.traverse((m) => { if (m.isSkinnedMesh && m.geometry.attributes.position.count > 5000) sm = m; });
        const A = analyseBody(sm, null);   // uncached
        assert(Math.abs(A.L.crotch - want) < 0.0006, `${b} crotch ${A.L.crotch.toFixed(4)} (was ${want})`);
      }
    },
  },
];
