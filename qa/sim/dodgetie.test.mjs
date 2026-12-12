// dodgetie (backlog 103): the dungeon bot's dodge scores 8 ways out by distance from the warning's centre. With the centre
// at the hero's feet the four diagonals tie and (1,1), first in the list, won every time, so each such warning walked her
// 2 tiles south-east. In the Barrow, ties now break toward where she stood when the fight began. The Scribe Wordstorm
// died twice on each of Barrow @11 seeds 1, 2 and 3 before (6 deaths; 76 over seeds 1 to 60); after: 0 (9 over 60)
import { clearRun } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';

const WORDSTORM = NAMED_ALL.scribe.find((b) => b.id === 'wordstorm');

export const tests = [
  {
    name: 'dodgetie: the Scribe Wordstorm clears the Barrow at 11 on seeds 1, 2, 3 with 1 death at most in all (before: 6)',
    fn() {
      let total = 0;
      for (const seed of [1, 2, 3]) {
        const r = clearRun('barrow', 'scribe', 11, { build: WORDSTORM, seed });
        if (!r.cleared) throw new Error(`seed ${seed}: not cleared`);
        total += r.deaths;
      }
      if (total > 1) throw new Error(`${total} deaths on seeds 1, 2, 3 (before the fix: 6)`);
    },
  },
];
