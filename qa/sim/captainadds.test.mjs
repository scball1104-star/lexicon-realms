// captainadds (backlog 87): the Watchtower's Captain of the Stair calls ONE tower sentinel at 50%, not two. Two adds at
// 19 were one too many for a solo stand-and-cast Scribe: over 60 seeds the Wordstorm died 127 times at the Watchtower
// at 19, 16 seeds over the suite's 2 (D:\LQOnline\roadmap\done\wordstormdgn.md, measured again in done\captainadds.md).
import { MOBS } from '../../src/data/mobs.js';
import { clearRun } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';

const WORDSTORM = NAMED_ALL.scribe.find((b) => b.id === 'wordstorm');

export const tests = [
  {
    name: 'captainadds: the Captain of the Stair calls one tower sentinel at 50%',
    fn() {
      const ph = MOBS.watch_stair_captain.fight.phases.filter((p) => p.summon);
      if (ph.length !== 1) throw new Error(`${ph.length} summon phases`);
      const s = ph[0].summon;
      if (ph[0].at !== 0.5 || s.mob !== 'tower_sentinel' || s.count !== 1) throw new Error(`summon ${JSON.stringify(ph[0])}`);
    },
  },
  {
    name: 'captainadds: the Wordstorm clears the Watchtower at 19 on seeds 26, 42, 57 (19 deaths with two adds, 1 with one), 3 deaths at most in all',
    fn() {
      let total = 0;
      for (const seed of [26, 42, 57]) {
        const r = clearRun('watchtower', 'scribe', 19, { build: WORDSTORM, seed });
        if (!r.cleared) throw new Error(`seed ${seed}: not cleared`);
        if (r.deaths > 2) throw new Error(`seed ${seed}: ${r.deaths} deaths (the suite allows 2)`);
        total += r.deaths;
      }
      if (total > 3) throw new Error(`${total} deaths on seeds ${[26, 42, 57].join(', ')} (with two adds: 19)`);
    },
  },
];
