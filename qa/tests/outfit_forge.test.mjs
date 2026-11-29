// Our own outfits (src/render3d/outfit, Scott 2026-11-28: "create our own"): every equippable armor item shows as an
// outfit piece for every class that can wear it, an unknown item falls back, the spec signature follows what is worn,
// the garments build on both bodies with sound skinning and few draw calls, the effects keep to the budget, and a
// quick pose check keeps the garments out of the body (tools/outfitforge/clipcheck.mjs has the full report).
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { outfitFor, pieceFor, tierOf, TIERS, ARMOR_SLOTS, CLASS_ARMOR, FAMILIES, SKILL_LOOKS } from '../../src/render3d/outfit/catalog.js';
import { SHAPES } from '../../src/render3d/outfit/shapes.js';
import { KIND, METAL_CH } from '../../src/render3d/outfit/material.js';
import { TELL_BUDGET } from '../../src/render3d/legend_kit.js';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();
const { heroSpec } = await import('../../src/render3d/gear.js');
const { equipFor, TOOL_TIERS, CLASSES } = await import('../../tools/outfitforge/looks.js');

const ITEMS = buildContent().items;
const ARMOR = Object.values(ITEMS).filter((d) => ARMOR_SLOTS.includes(d.slot));
const canWear = (d, cls) => {
  if (d.classes && d.classes.length && !d.classes.includes(cls)) return false;
  const a = d.armorType;
  return !a || a === 'class' || (Array.isArray(a) ? a.includes(CLASS_ARMOR[cls]) : true);
};
let BODIES = null;
async function bodies() {
  if (BODIES) return BODIES;
  const { loadGltf } = await import('../../tools/outfitforge/node_gltf.mjs');
  const { analyseBody } = await import('../../src/render3d/outfit/body.js');
  BODIES = {};
  for (const base of ['male', 'female']) {
    const g = await loadGltf(`assets3d/ubc/Superhero_${base === 'female' ? 'Female' : 'Male'}_FullBody.gltf`);
    let sm = null; g.scene.traverse((m) => { if (m.isSkinnedMesh && m.geometry.attributes.position.count > 5000) sm = m; });
    BODIES[base] = analyseBody(sm, base);
  }
  return BODIES;
}

export const tests = [
  {
    name: 'outfit: every equippable armor item maps to outfit pieces for every class that can wear it',
    fn() {
      let n = 0;
      const shapes = new Set(SHAPES), kinds = new Set(Object.keys(KIND));
      for (const d of ARMOR) for (const cls of CLASSES) {
        if (!canWear(d, cls)) continue;
        const o = outfitFor({ cls, equip: { [d.slot]: { item: d.id, inst: { rarity: d.rarity } } }, items: ITEMS });
        const mine = o.pieces.filter((p) => p.slot === d.slot);
        const legendOwn = SKILL_LOOKS[d.id] === 'inkblade' && d.slot === 'head';   // the Cowl is legend_kit's own hood
        assert(legendOwn || mine.length > 0, `${d.id} (${d.slot}) on a ${cls}: no outfit piece`);
        for (const p of mine) { assert(shapes.has(p.shape), `${d.id}: shape ${p.shape}`); assert(kinds.has(p.mat || 'cloth'), `${d.id}: material ${p.mat}`); }
        assert(TIERS.includes(tierOf(d)), `${d.id}: tier ${tierOf(d)}`);
        assert(o.dyes[d.slot] && /^#[0-9a-f]{6}$/i.test(o.dyes[d.slot].primary), `${d.id}: a primary dye`);
        n++;
      }
      assert(n > 900, `checked ${n} item x class pairs`);
      // the sets and raid sets have their own looks; the skill legendaries match
      eq(tierOf(ITEMS.watchcaptain_breastplate), 'set'); eq(tierOf(ITEMS.gatebreaker_breastplate), 'raid');
      eq(tierOf(ITEMS.second_fall_sabatons), 'skill'); eq(tierOf(ITEMS.gear_plate_chest), 'starter');
    },
  },
  {
    name: 'outfit: an unknown item and a bare slot fall back gracefully; every class and tier has pieces',
    fn() {
      const o = outfitFor({ cls: 'scribe', equip: { chest: { item: 'no_such_coat', inst: { rarity: 'rare' } }, legs: 'ghost_legs' }, items: ITEMS });
      assert(o.pieces.some((p) => p.slot === 'chest'), 'unknown chest still dresses the chest');
      assert(o.pieces.some((p) => p.slot === 'legs'), 'unknown legs still dress the legs');
      const bare = outfitFor({ cls: 'warden', equip: {}, items: ITEMS });
      for (const s of ['chest', 'legs', 'feet']) assert(bare.pieces.some((p) => p.slot === s), `a bare hero still wears ${s} clothes`);
      eq(bare.pieces.some((p) => p.slot === 'head'), false, 'no head piece without a head item');
      for (const cls of FAMILIES) for (const t of TIERS) for (const s of ARMOR_SLOTS) assert(Array.isArray(pieceFor(cls, s, t, 1)), `${cls} ${t} ${s}`);
      assert(pieceFor('warden', 'chest', 'not_a_tier', 0).length > 0, 'an unknown tier falls back');
      // junk entries never throw
      for (const junk of [null, 5, 'x', [], { item: null }, { item: 'gear_plate_chest', inst: null }]) outfitFor({ cls: 'mender', equip: { chest: junk, head: junk }, items: ITEMS });
    },
  },
  {
    name: 'outfit: the spec signature follows the worn items (a new chest of the same armor and rank rebuilds the body)',
    fn() {
      const a = heroSpec('warden', 0, { chest: { item: 'scribes_satchel_strap', inst: { rarity: 'magic', armorType: 'plate' } } }, ITEMS);
      const b = heroSpec('warden', 0, { chest: { item: 'chainmasters_coat', inst: { rarity: 'magic', armorType: 'plate' } } }, ITEMS);
      assert(a.outfit && b.outfit, 'heroes wear our own outfits');
      assert(a.sig !== b.sig, 'a levelling band step changes the signature');
      eq(heroSpec('warden', 0, {}, ITEMS).sig, heroSpec('warden', 0, {}, ITEMS).sig, 'deterministic');
      const dyed = heroSpec('mender', 0, {}, ITEMS, { v: 1, body: 1, skin: 1, eyes: 0, hair: 1, hairColor: 1, beard: 0, build: 1, height: 2, mark: 0, markColor: 0, dye: 7, trim: 2 });
      eq(dyed.outfit.dyes.chest.primary, '#2a5a8a', 'the hero\'s own dye is the primary (River)');
      eq(dyed.outfit.dyes.chest.secondary, '#8e2420', 'and the trim dye the secondary (Hearth red)');
    },
  },
  {
    name: 'outfit: garments build on both bodies (sound skinning, channels in range, few draw calls, a vertex budget)',
    async fn() {
      const { outfitGeometry } = await import('../../src/render3d/outfit/index.js');
      const B = await bodies();
      for (const base of ['male', 'female']) for (const cls of CLASSES) for (const tier of ['starter', 'raid']) {
        const o = outfitFor({ cls, base, equip: equipFor(cls, tier, ITEMS), items: ITEMS });
        const { kinds } = outfitGeometry(B[base], o.pieces, base);
        assert(kinds.size >= 1 && kinds.size <= 5, `${base} ${cls} ${tier}: ${kinds.size} garment draw calls`);
        let verts = 0;
        for (const [k, d] of kinds) {
          const n = d.P.length / 3; verts += n;
          for (let i = 0; i < n; i++) {
            const s = d.W[i * 4] + d.W[i * 4 + 1] + d.W[i * 4 + 2] + d.W[i * 4 + 3];
            if (Math.abs(s - 1) > 1e-3 || !Number.isFinite(d.P[i * 3])) throw new Error(`${base} ${cls} ${tier} ${k}: vertex ${i} weights ${s}`);
            for (let q = 0; q < 4; q++) if (d.J[i * 4 + q] >= B[base].names.length) throw new Error(`bone index ${d.J[i * 4 + q]}`);
            if (d.D[i * 2] < 0 || d.D[i * 2] > METAL_CH) throw new Error(`channel ${d.D[i * 2]}`);
          }
          for (const ix of d.I) if (ix >= n) throw new Error(`${k}: index ${ix} past ${n}`);
        }
        assert(verts < 36000, `${base} ${cls} ${tier}: ${verts} garment vertices (budget 36k)`);
      }
    },
  },
  {
    name: 'outfit: effects keep to the budget (a legendary armor piece: at most 1 recipe and 40 particles; Low: none)',
    fn() {
      const leg = Object.values(ITEMS).find((d) => ARMOR_SLOTS.includes(d.slot) && d.rarity === 'legendary' && !SKILL_LOOKS[d.id]);
      assert(leg, 'a legendary armor piece exists');
      const o = outfitFor({ cls: 'warden', equip: { [leg.slot]: { item: leg.id, inst: { rarity: 'legendary' } } }, items: ITEMS });
      assert(o.fx && o.fx.motes > 0 && o.fx.motes <= TELL_BUDGET.particles, `motes ${o.fx && o.fx.motes}`);
      assert(o.dyes[leg.slot].glow, 'its trim glows');
      eq(outfitFor({ cls: 'warden', equip: { [leg.slot]: { item: leg.id } }, items: ITEMS, low: true }).fx, null, 'Low quality: no particles');
      const epic = outfitFor({ cls: 'warden', equip: { chest: { item: 'reeves_counting_coat', inst: { rarity: 'epic' } } }, items: ITEMS });
      eq(epic.fx, null, 'an epic glows its trim, no particles');
      assert(epic.dyes.chest.glow, 'epic trim glow');
      // a skill legendary's own tells (legend_kit) are not doubled by the outfit
      eq(outfitFor({ cls: 'warden', equip: { feet: { item: 'second_fall_sabatons' } }, items: ITEMS }).fx, null, 'skill legendary: no extra outfit particles');
    },
  },
  {
    name: 'outfit: quick pose check, garments stay out of the body (walk and jog; tools/outfitforge/clipcheck.mjs)',
    async fn() {
      const { checkOutfit } = await import('../../tools/outfitforge/clipcheck.mjs');
      for (const cls of ['warden', 'scribe']) {
        const o = outfitFor({ cls, equip: equipFor(cls, 'band3', ITEMS), items: ITEMS });
        const r = await checkOutfit('male', o, { clips: ['Walk_Loop', 'Jog_Fwd_Loop'], samples: 2 });
        assert(r.pct < 4, `${cls} band3: ${r.pct}% of garment vertices sink in a walk or jog (worst ${r.worstMm} mm)`);
      }
    },
  },
];
