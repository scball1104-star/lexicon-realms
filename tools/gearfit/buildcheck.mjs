// Build check (gearfit, 2026-12-17): the outfit garments on each build (appearance.js BUILDS), node only, by the outfit
// clipping check's own method (tools/outfitforge/clipcheck.mjs: a garment vertex more than 8 mm inside the posed body
// that sat outside it at rest). Backlog 182: on Strong and Stout the tunic skirt tears open over the thighs.
//
//   node tools/gearfit/buildcheck.mjs [--tiers band3,raid] [--clips Idle_Loop,Walk_Loop,Jog_Fwd_Loop] [--out file.json]
// Prints one row per body x class x tier x build (skirt and tasset vertices sunk, all garment vertices sunk, worst mm)
// and BUILDCHECK_DONE: rows=<n> worst_skirt_pct=<x>.
import fs from 'node:fs';
import { checkOutfit } from '../outfitforge/clipcheck.mjs';
import { outfitFor } from '../../src/render3d/outfit/catalog.js';
import { equipFor, CLASSES } from '../outfitforge/looks.js';
import { buildContent } from '../../src/data/maps/index.js';
import { BUILDS } from '../../src/data/appearance.js';

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const tiers = opt('--tiers', 'band3').split(',');
const clips = opt('--clips', 'Idle_Loop,Walk_Loop,Jog_Fwd_Loop').split(',');
const bases = opt('--bases', 'male,female').split(',');
const classes = opt('--cls', CLASSES.join(',')).split(',');
const builds = opt('--builds', '1,2,3').split(',').map(Number);
const items = buildContent().items;
const rows = [];
let worstSkirt = 0;
for (const base of bases) for (const cls of classes) for (const tier of tiers) {
  const o = outfitFor({ cls, base, equip: equipFor(cls, tier, items), items, lk: {} });
  for (const b of builds) {
    const r = await checkOutfit(base, o, { clips, samples: 4, build: BUILDS[b] });
    let sv = 0, ss = 0;
    for (const p of r.pieces) if (p.shape === 'skirt' || p.open === 'tassets') { sv += p.verts; ss += p.sunk; }
    const skirtPct = sv ? +(100 * ss / sv).toFixed(2) : 0;
    worstSkirt = Math.max(worstSkirt, skirtPct);
    const worstPiece = r.pieces.slice().sort((x, y) => y.sunk - x.sunk)[0];
    rows.push({ base, cls, tier, build: BUILDS[b].name, skirtPct, skirtSunk: ss, skirtVerts: sv, pct: r.pct, worstMm: r.worstMm, worstPiece: worstPiece ? `${worstPiece.slot}/${worstPiece.shape} ${worstPiece.sunk} ${worstPiece.clip}` : '' });
    console.log(`${base.padEnd(6)} ${cls.padEnd(9)} ${tier.padEnd(6)} ${BUILDS[b].name.padEnd(6)} skirt ${String(ss).padStart(4)}/${String(sv).padStart(5)} (${skirtPct}%)  all ${r.pct}%  worst ${r.worstMm} mm  ${rows.at(-1).worstPiece}`);
  }
}
if (argv.includes('--out')) fs.writeFileSync(opt('--out'), JSON.stringify(rows, null, 1));
console.log(`BUILDCHECK_DONE: rows=${rows.length} worst_skirt_pct=${worstSkirt}`);
