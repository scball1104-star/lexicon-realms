// mudge03 (backlog 100): Mother Mudge's BOSS_TUNE dmgMult went 0.4 -> 0.3 (done/rootcellarpb.md attempt 2). At 0.4 the
// Grapple Skirmisher Wayfinder cleared Rootcellar @4 on 0 of 15 seeds (1422 deaths). At 0.3 she clears every seed, and the
// floors still hold: a party of four at Rootcellar @4 stays inside the cave boss band (CAVE_BOSS_SEC, 20 s floor), and the
// solo boss time stays over 20 s (it did not drop: Mudge's health is unchanged, only her hits are softer).
import { BOSS_TUNE } from '../../src/data/mobs.js';
import { clearRun } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';
import { partyRun, partyOk, CAVE_BOSS_SEC } from './party_bot.mjs';

export const tests = [
  {
    name: 'mudge03: Mother Mudge BOSS_TUNE is hpMult 0.7, dmgMult 0.3',
    fn() {
      const t = BOSS_TUNE.mother_mudge;
      if (!t || t.hpMult !== 0.7 || t.dmgMult !== 0.3) throw new Error(`mother_mudge tune ${JSON.stringify(t)}`);
    },
  },
  {
    name: 'mudge03: the Grapple Skirmisher clears Rootcellar 4 (seeds 3, 4; before: 0/15, 94 deaths a seed) and Mudge lasts over 20 s',
    fn() {
      const sk = NAMED_ALL.wayfinder.find((b) => b.id === 'grapple_skirmisher');
      for (const seed of [3, 4]) {
        const r = clearRun('rootcellar', 'wayfinder', 4, { build: sk, seed });
        const t = r.bosses.mother_mudge;
        if (!r.cleared || r.deaths > 4 || !(t >= CAVE_BOSS_SEC[0])) throw new Error(`seed ${seed}: cleared ${r.cleared}, deaths ${r.deaths}, Mudge ${t} s`);
      }
    },
  },
  {
    name: 'mudge03: a party of four at Rootcellar 4 keeps Mudge inside the cave boss band (20 s floor), seed 1',
    fn() {
      for (const party of [['warden', 'mender', 'wayfinder', 'inkblade'], ['warden', 'mender', 'scribe', 'wayfinder']]) {
        const r = partyRun('rootcellar', { party, level: 4, seed: 1 });
        if (!partyOk(r)) throw new Error(`${party}: ${JSON.stringify({ cleared: r.cleared, deaths: r.deaths, wipes: r.wipes, bosses: r.bosses })}`);
      }
    },
  },
];
