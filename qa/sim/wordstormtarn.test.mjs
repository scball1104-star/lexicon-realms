// Lane wordstormtarn (backlog 108): Hollowfang's health in Tarn Hollow, BOSS_TUNE hpMult 0.7 -> 0.6. The solo Scribe
// Wordstorm at 15 died about once a run at the end of the Hollowfang fight (the boss at 1 to 15% with its two Hollow
// Wolves on her), and seeds 39, 42, 49 and 54 never cleared: a wolf's Lunge shoved her down the south passage and out of
// the cave mid-fight (a separate bug, its own backlog row). Over seeds 1 to 60 the number takes Wordstorm 74 -> 63 deaths
// and 4 -> 0 runs not cleared, the Ellipsis Duelist 61 -> 53 (done/wordstormtarn.md).
import { clearRun } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';
import { BOSS_TUNE } from '../../src/data/mobs.js';

const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: ${a} !== ${b}`); };

export const tests = [
  {
    name: 'wordstormtarn: Hollowfang plays at 0.6 health (BOSS_TUNE), its damage unchanged',
    fn() {
      eq(BOSS_TUNE.hollowfang.hpMult, 0.6, 'hollowfang hpMult');
      eq(BOSS_TUNE.hollowfang.dmgMult, 0.36, 'hollowfang dmgMult');
    },
  },
  {
    name: 'wordstormtarn: the Scribe Wordstorm clears Tarn Hollow at 15 on seed 39 (shoved out of the cave, never cleared before)',
    fn() {
      const b = NAMED_ALL.scribe.find((x) => x.id === 'wordstorm');
      const r = clearRun('tarn_hollow', 'scribe', 15, { build: b, seed: 39, maxMin: 10 });
      if (!r.cleared || r.deaths > 2) throw new Error(`wordstorm tarn_hollow@15 seed 39: cleared ${r.cleared}, deaths ${r.deaths}, ${r.minutes} min`);
    },
  },
];
