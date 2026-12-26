// Lane leashreset (backlog 54): in the Endmarket, Old Shep (Drove Gate) and the Catchpole (Fair Streets) reset mid-fight
// with the party alive. Both arenas sit inside the 480 px leash (the Drove Fold's far corner is about 400 px from Old
// Shep's spot, Bailiff's Lane about 230 px from the Catchpole's), so the game data is not at fault; two bot faults were:
// 1. Drove Gate seed 12: each Drive (a 112 px line charge at the tank) carried the fight toward the side the tank came
//    in from, out of the Fold and down the corridor, until Old Shep passed 480 px from home and leashed (3 times, 452 s).
//    Pound the Lane does the same on Fair Streets (it also picks the Mender, who stands back toward the door). Now a
//    hero on the far side of a boss that is past half its leash from home steps round to the boss's home side.
// 2. Fair Streets seed 15: a Sold! tag cleared without paying leaves h.soldColor behind, and the bot walked the Mender to a
//    stall during the Catchpole fight, out of heal range; the tank died, then the others, and with the Mender off the
//    Catchpole's threat list it reset twice (476 s, 6 deaths). The bot now walks to a stall only while the tag is on.
// hurdlereach (backlog 142, 2026-12-14): with the Pen Hurdle no longer evading at range, seed 12 no longer leashes with the
// hold step off; the Old Shep check is re-pinned to seed 6 (hold off: 1 reset; hold on: none). Checked: with the hold step
// removed (party_bot.mjs line 254 `false &&`), this test fails on seed 6 as it did on seed 12.
// stayall (2026-12-17 night): with Kindred Light and the Ink Hounds staying, seed 6 no longer leashes with the hold step off;
// re-pinned to seed 11 (hold off: 1 reset, 221.6 s from the first pull, 106.5 s from the last; hold on: none, 100 s, nobody dead).
// knock3 (BACKLOG 234, 2026-12-25): a foe's Ram Charge no longer throws a hero, so Old Shep's charges no longer carry the
// fight out of the Fold on most seeds: with the hold step off, no seed from 1 to 137 leashes. Re-pinned to seed 138, the
// first that does (hold off: 1 reset, 224.7 s from the first pull, 99.8 s from the last; hold on: none, 103.6 s, nobody dead).
import { partyRun } from './party_bot.mjs';
// summons merge 2 (2026-12-25): summons standing apart and knock3's no-knockback rule stopped the default party's fight carrying out of the Drove Fold (no seed 1 to 400 leashes with the hold step off), so the Drove Gate runs play a party that calls no summons, seed 67.
const NO_SUMMONS = { party: ['warden', 'mender', 'scribe'], builds: { mender: 'battle_mender' } };

const assert = (c, m) => { if (!c) throw new Error(m); };
const info = (r) => JSON.stringify({ cleared: r.cleared, deaths: r.deaths, wipes: r.wipes, bosses: r.bosses, resets: r.resets });

export const tests = [
  {
    name: 'party bot leash: Old Shep stays in the Drove Fold on seed 67 (no mid-fight reset); with the hold step off he still leashes',
    fn() {
      const r = partyRun('endmarket_gate', { ...NO_SUMMONS, seed: 67 });
      assert(r.cleared && r.wipes === 0 && r.deaths === 0, `clears clean: ${info(r)}`);
      assert(!r.resets.em_old_shep, `Old Shep does not reset: ${info(r)}`);
      assert(r.bosses.em_old_shep <= 300 && r.bosses.em_old_shep === r.lastPull.em_old_shep, `one pull, inside 300 s: ${info(r)}`);
      const off = partyRun('endmarket_gate', { ...NO_SUMMONS, seed: 67, holdBoss: false });
      assert((off.resets.em_old_shep || 0) >= 1, `without the hold step the same seed still leashes (so the step is the fix): ${info(off)}`);
    },
  },
  {
    name: 'party bot leash: the Catchpole on Fair Streets seed 15 is killed in one pull with nobody dead (no stale Sold! walk)',
    fn() {
      const r = partyRun('endmarket_streets', { seed: 15 });
      assert(r.cleared && r.wipes === 0 && r.deaths === 0, `clears clean: ${info(r)}`);
      assert(!r.resets.em_catchpole, `the Catchpole does not reset: ${info(r)}`);
      assert(r.bosses.em_catchpole <= 300, `inside 300 s: ${info(r)}`);
    },
  },
];
