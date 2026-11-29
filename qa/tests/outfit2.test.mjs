// Outfit second pass (outfit2, 2026-11-29): what the first pass's verify notes asked for stays fixed. The skirts keep
// out of the thighs in a crouch, a sit and a big swing better than the first pass's weights did, hoods have volume and
// fall to the shoulders, boots and gloves carry straps and soles, Mender shoes are leather, Inkblade and every other
// garment colour keeps above a luminance floor, plate is rougher, the cape hangs round a skirt's own outline, the
// outfit builds in slices off the frame, and the bow's grip sits in the hand.
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { outfitFor, pieceFor, liftTo, LUM_FLOOR, PALETTES } from '../../src/render3d/outfit/catalog.js';
import { KIND, channelOf } from '../../src/render3d/outfit/material.js';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();
const { equipFor, CLASSES } = await import('../../tools/outfitforge/looks.js');
const ITEMS = buildContent().items;
const lum = (h) => { const p = parseInt(h.slice(1), 16); return (0.2126 * ((p >> 16) & 255) + 0.7152 * ((p >> 8) & 255) + 0.0722 * (p & 255)) / 255; };

let BODY = null;
async function body(base = 'male') {
  BODY = BODY || {};
  if (BODY[base]) return BODY[base];
  const { loadGltf } = await import('../../tools/outfitforge/node_gltf.mjs');
  const { analyseBody } = await import('../../src/render3d/outfit/body.js');
  const g = await loadGltf(`assets3d/ubc/Superhero_${base === 'female' ? 'Female' : 'Male'}_FullBody.gltf`);
  let sm = null; g.scene.traverse((m) => { if (m.isSkinnedMesh && m.geometry.attributes.position.count > 5000) sm = m; });
  BODY[base] = { sm, A: analyseBody(sm, base) };
  return BODY[base];
}

export const tests = [
  {
    name: 'outfit2: garment colours keep above the luminance floor (Inkblade readable), Mender shoes are leather, plate is rough',
    fn() {
      for (const cls of CLASSES) for (const tier of ['starter', 'band2', 'band4', 'dungeon', 'set', 'raid', 'skill']) {
        for (const look of [{}, { cape: '#050505' }]) {
          const o = outfitFor({ cls, equip: equipFor(cls, tier, ITEMS), items: ITEMS, lk: look });
          for (const [s, d] of Object.entries(o.dyes)) {
            assert(lum(d.primary) >= LUM_FLOOR.primary - 0.01, `${cls} ${tier} ${s} primary ${d.primary} too dark`);
            assert(lum(d.secondary) >= LUM_FLOOR.secondary - 0.01, `${cls} ${tier} ${s} secondary ${d.secondary} too dark`);
          }
        }
      }
      // even a black dye picked by the player is lifted, its hue kept
      const red = liftTo('#200404', 0.13);
      assert(lum(red) >= 0.12 && parseInt(red.slice(1, 3), 16) > parseInt(red.slice(3, 5), 16) * 2, `lifted red stays red: ${red}`);
      // Inkblade's own palette is no longer near black
      for (const t of ['starter', 'dungeon', 'set', 'raid', 'legendary']) assert(lum(PALETTES.inkblade[t].primary) >= 0.2, `inkblade ${t} primary reads`);
      // Mender feet: the boots wear the feet slot's secondary, a leather well darker than the cream robes and skin
      for (const tier of ['band3', 'set', 'raid']) {
        const o = outfitFor({ cls: 'mender', equip: equipFor('mender', tier, ITEMS), items: ITEMS });
        const boot = o.pieces.find((p) => p.slot === 'feet' && p.shape === 'boots');
        eq(boot.ch, 'secondary', 'mender boots are the shoe leather');
        assert(lum(o.dyes.feet.secondary) < 0.3, `mender ${tier} shoes ${o.dyes.feet.secondary} read as leather, not skin`);
      }
      assert(KIND.plate.rough >= 0.5 && KIND.plate.metal <= 0.75, 'plate is worked steel, not a mirror');
      assert(KIND.mail.rough >= 0.45, 'mail is rougher too');
    },
  },
  {
    name: 'outfit2: boots have a sole welt and an ankle strap, gloves a cuff and strap, plate gauntlets lames (stepped bands)',
    async fn() {
      const { buildPiece } = await import('../../src/render3d/outfit/shapes.js');
      const { A } = await body('male');
      const boot = pieceFor('scribe', 'feet', 'band2', 1)[0];
      const b = buildPiece(A, boot).data;
      const trimCh = channelOf('feet', 'trim');
      let strap = 0, dirtySole = 0;
      for (let i = 0; i < b.P.length / 3; i++) {
        const y = b.P[i * 3 + 1];
        if (b.D[i * 2] === trimCh && y > A.L.ankle + 0.02 && y < A.L.ankle + 0.07) strap++;
        if (y < A.L.floor + 0.02 && b.D[i * 2 + 1] >= 0.8) dirtySole++;
      }
      assert(strap > 20, `an ankle strap in the trim colour (${strap} vertices)`);
      assert(dirtySole > 20, `a dark scuffed sole (${dirtySole} vertices)`);
      const g = buildPiece(A, pieceFor('scribe', 'hands', 'band4', 1)[0]).data;
      assert(g.D.some((c, i) => i % 2 === 0 && c === channelOf('hands', 'trim')), 'a glove strap in the trim colour');
      const pl = buildPiece(A, pieceFor('warden', 'hands', 'band4', 2)[0]).data;
      const xs = new Set();
      for (let i = 0; i < pl.N.length / 3; i++) if (Math.abs(pl.N[i * 3]) > 0.9 && Math.abs(pl.P[i * 3]) > A.L.wristX + 0.02) xs.add(Math.round(Math.abs(pl.P[i * 3]) * 100));
      assert(xs.size >= 2, `plate gauntlet lames step out across the hand (${[...xs]})`);
    },
  },
  {
    name: 'outfit2: a hood has volume and falls to the shoulders; under a helm it is worn close',
    async fn() {
      const { buildPiece } = await import('../../src/render3d/outfit/shapes.js');
      const { A } = await body('female');
      const L = A.L;
      const backAt = (D, y0) => { let z = 0; for (let i = 0; i < D.P.length / 3; i++) if (Math.abs(D.P[i * 3]) < 0.02 && Math.abs(D.P[i * 3 + 1] - y0) < 0.012) z = Math.min(z, D.P[i * 3 + 2]); return z; };
      let bodyNeck = 0;
      for (let v = 0; v < A.count; v++) if (Math.abs(A.pos[v * 3]) < 0.02 && Math.abs(A.pos[v * 3 + 1] - L.head) < 0.012) bodyNeck = Math.min(bodyNeck, A.pos[v * 3 + 2]);
      const hood = pieceFor('mender', 'head', 'band3', 1)[0];
      const H = buildPiece(A, hood).data;
      const fall = bodyNeck - backAt(H, L.head);
      assert(fall > 0.08, `the hood stands ${(fall * 100).toFixed(1)} cm off the back of the neck (a cowl, not a skull cap)`);
      const helmed = outfitFor({ cls: 'mender', equip: equipFor('mender', 'band3', ITEMS), items: ITEMS, helmed: true }).pieces.find((p) => p.shape === 'hood');
      assert(helmed.coif && !helmed.peak, 'under a helm the hood is a close coif');
      const C = buildPiece(A, helmed).data;
      assert(backAt(C, L.head + 0.1) > backAt(H, L.head + 0.1) + 0.01, 'the coif sits closer to the skull than the hood');
    },
  },
  {
    name: 'outfit2: skirts sink less than the first pass in a crouch, a sit and a big swing (clipcheck, one robe)',
    async fn() {
      const { checkOutfit } = await import('../../tools/outfitforge/clipcheck.mjs');
      const { SKIRT_SKIN } = await import('../../src/render3d/outfit/shapes.js');
      const { DRAPE } = await import('../../src/render3d/outfit/push.js');
      const o = outfitFor({ cls: 'mender', base: 'female', equip: equipFor('mender', 'raid', ITEMS), items: ITEMS });
      o.pieces = o.pieces.filter((p) => p.shape === 'skirt');
      const clips = ['Crouch_Idle_Loop', 'Sitting_Idle_Loop', 'LR_TwoHand_Sweep', 'Death01'];
      // the weights alone (outfit4's leg push-out and knee drape, push.js, are off for this comparison of weights)
      const push = SKIRT_SKIN.push, drape = DRAPE.on;
      SKIRT_SKIN.push = false; DRAPE.on = false;
      let now, old;
      const mode = SKIRT_SKIN.mode;
      try {
        now = await checkOutfit('female', o, { clips, samples: 2 });
        SKIRT_SKIN.mode = 'old';
        old = await checkOutfit('female', o, { clips, samples: 2 });
      } finally { SKIRT_SKIN.mode = mode; SKIRT_SKIN.push = push; DRAPE.on = drape; }
      assert(now.sunk < old.sunk * 0.9, `skirt vertices sinking: ${now.sunk} now vs ${old.sunk} with the first pass's weights`);
    },
  },
  {
    name: 'outfit2: skirts report their outline for the cape; the outfit builds in slices and is cached after',
    async fn() {
      const { outfitGeometry, prepareOutfit, clearOutfitCache } = await import('../../src/render3d/outfit/index.js');
      const { sm, A } = await body('male');
      const o = outfitFor({ cls: 'mender', equip: equipFor('mender', 'band4', ITEMS), items: ITEMS });
      const { skirts } = outfitGeometry(A, o.pieces, 'male');
      assert(skirts.length >= 2, `robe layers give outlines (${skirts.length})`);
      for (const p of skirts) {
        assert(p.y[0] > p.y[2], 'top above hem');
        const back = p.r[2][8];
        assert(back >= p.r[0][8] - 1e-6, 'the hem stands out at least as far as the top at the back');
      }
      clearOutfitCache();
      const r = await prepareOutfit(sm, o, 'male', { budget: 4 });
      assert(r.slices > 1, `built in ${r.slices} slices`);
      const again = await prepareOutfit(sm, o, 'male');
      eq(again.slices, 0, 'the second time is all cached');
      clearOutfitCache();
    },
  },
  {
    name: 'outfit2: the bow grip sits in the hand (the socket origin), its string behind',
    async fn() {
      const THREE = await import('../../src/vendor/three/three.module.min.js');
      const { bow } = await import('../../src/render3d/gear.js');
      const g = bow();
      g.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(g);
      // the grip (the thickest point of the bow, on the y = 0 line) is at z = 0; the limbs and string are behind it
      assert(box.max.z < 0.04, `nothing of the bow sits far in front of the hand (max z ${box.max.z.toFixed(3)})`);
      assert(box.min.z < -0.15, 'the string and tips sit behind the grip');
    },
  },
];
