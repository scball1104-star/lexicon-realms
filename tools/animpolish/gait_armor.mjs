// animpolish: armour clipping in the new run cycles against the library clips they replace (outfitforge clipcheck,
// one clip at a time, so each row says how much garment sinks into the body in that gait alone).
// node tools/animpolish/gait_armor.mjs (not named *clipcheck.mjs: that name runs clipcheck main on import) [--samples 8]  ->  prints one row per clip and RUNCLIP_DONE: <worst new>/<worst old>
import { checkOutfit } from '../outfitforge/clipcheck.mjs';
import { outfitFor } from '../../src/render3d/outfit/catalog.js';
import { equipFor, CLASSES } from '../outfitforge/looks.js';
import { buildContent } from '../../src/data/maps/index.js';
const argv = process.argv.slice(2);
const samples = argv.includes('--samples') ? +argv[argv.indexOf('--samples') + 1] : 8;
const PAIRS = [['Jog_Fwd_Loop', 'LR_Run_Loop'], ['Jog_Fwd_Loop', 'LR_Jog_Loop'], ['Crouch_Fwd_Loop', 'LR_Sneak_Loop']];
const CL = [...new Set(PAIRS.flat())];
const items = buildContent().items;
const acc = Object.fromEntries(CL.map((c) => [c, { verts: 0, sunk: 0, worst: 0, where: '' }]));
for (const base of ['male', 'female']) for (const cls of CLASSES) for (const tier of ['starter', 'band3', 'set', 'raid']) {
  const o = outfitFor({ cls, base, equip: equipFor(cls, tier, items), items, lk: {} });
  for (const c of CL) {
    const r = await checkOutfit(base, o, { clips: [c], samples });
    const a = acc[c]; a.verts += r.verts; a.sunk += r.sunk;
    if (r.worstMm > a.worst) { a.worst = r.worstMm; a.where = `${base} ${cls} ${tier}`; }
  }
}
for (const c of CL) { const a = acc[c]; console.log(`${c.padEnd(16)} sunk ${(100 * a.sunk / a.verts).toFixed(2)}% worst ${a.worst} mm (${a.where})`); }
const wn = Math.max(...['LR_Run_Loop', 'LR_Jog_Loop', 'LR_Sneak_Loop'].map((c) => acc[c].worst)), wo = Math.max(acc.Jog_Fwd_Loop.worst, acc.Crouch_Fwd_Loop.worst);
console.log(`RUNCLIP_DONE: ${wn}/${wo}`);
