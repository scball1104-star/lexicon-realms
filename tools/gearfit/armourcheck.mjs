// Armour check (helmfit, 2026-12-20): the shoulder and head pieces of the outfit (pauldrons, hoods, coifs, caps,
// masks, mantles) on every build, by the outfit clipping check's own method (tools/outfitforge/clipcheck.mjs: a garment
// vertex more than 8 mm inside the posed body that sat outside it at rest, i.e. the shoulder or head poking out through
// it). Node only.
//
//   node tools/gearfit/armourcheck.mjs [--tiers band3,band4,dungeon,set,raid] [--clips ...] [--helmed] [--out file.json]
// --helmed: the head piece as it is worn under a helm (a hood worn close, as a coif; catalog.js outfitFor helmed).
// Prints one row per body x class x tier x build x piece and ARMOURCHECK_DONE: rows=<n> worst_pct=<x> worst_mm=<x>.
import fs from 'node:fs';
import { checkOutfit } from '../outfitforge/clipcheck.mjs';
import { outfitFor } from '../../src/render3d/outfit/catalog.js';
import { equipFor, CLASSES } from '../outfitforge/looks.js';
import { buildContent } from '../../src/data/maps/index.js';
import { BUILDS } from '../../src/data/appearance.js';

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const tiers = opt('--tiers', 'band3,band4,raid').split(',');
const clips = opt('--clips', 'Idle_Loop,Jog_Fwd_Loop,Sword_Attack,LR_Shield_Overhead,LR_Staff_Big,Spell_Simple_Shoot,Pistol_Aim_Neutral').split(',');
const bases = opt('--bases', 'male,female').split(',');
const classes = opt('--cls', CLASSES.join(',')).split(',');
const builds = opt('--builds', '0,1,2,3').split(',').map(Number);
const helmed = argv.includes('--helmed');
const SHAPES = new Set(['pauldron', 'hood', 'cap', 'mask', 'mantle']);
const items = buildContent().items;
const rows = [];
let worstPct = 0, worstMm = 0;
for (const base of bases) for (const cls of classes) for (const tier of tiers) {
  const o = outfitFor({ cls, base, equip: equipFor(cls, tier, items), items, lk: {}, helmed });
  if (!o.pieces.some((d) => SHAPES.has(d.shape))) continue;
  for (const b of builds) {
    const r = await checkOutfit(base, o, { clips, samples: 4, build: BUILDS[b] });
    for (const p of r.pieces) {
      if (!SHAPES.has(p.shape)) continue;
      worstPct = Math.max(worstPct, p.pct); worstMm = Math.max(worstMm, p.worstMm);
      rows.push({ base, cls, tier, build: BUILDS[b].name, shape: p.shape, mat: p.mat, verts: p.verts, sunk: p.sunk, pct: p.pct, worstMm: p.worstMm, clip: p.clip });
      console.log(`${base.padEnd(6)} ${cls.padEnd(9)} ${tier.padEnd(7)} ${BUILDS[b].name.padEnd(6)} ${p.shape.padEnd(8)} ${String(p.sunk).padStart(4)}/${String(p.verts).padStart(5)} (${p.pct}%)  worst ${p.worstMm} mm  ${p.clip || ''}`);
    }
  }
}
if (argv.includes('--out')) fs.writeFileSync(opt('--out'), JSON.stringify(rows, null, 1));
console.log(`ARMOURCHECK_DONE: rows=${rows.length} worst_pct=${worstPct} worst_mm=${worstMm}`);
