// dodgetie (backlog 103): the dungeon bot's dodge scores 8 ways out by distance from the warning's centre. With the centre
// at the hero's feet the four diagonals tie and (1,1), first in the list, won every time, so each such warning walked her
// 2 tiles south-east. In the Barrow, ties now break toward where she stood when the fight began. The Scribe Wordstorm
// died twice on each of Barrow @11 seeds 1, 2 and 3 before (6 deaths; 76 over seeds 1 to 60); after: 0 (9 over 60)
// deephallsdodgetie (backlog 121): the same tie-break in the Deep Halls. The drift walked the Battle Mender's 77 s Barrow-King
// fight out of his hall to his 480 px leash, so he reset (17 times on @28 seed 1, a 29 min clear; 205 over seeds 1 to 60); after: 0
// wtsentineltie (backlog 137): at the Watchtower the tie-break runs only while an engaged boss is past half its leash, and not
// for the Wayfinder. The Tidehammer Mender's dodges walked the Sentinel down the stair corridor to his 480 px leash, so he
// reset (3 times on @19 seed 30, a 10.3 min clear; 12 over seeds 1 to 60); after: 0
import { clearRun } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';

const WORDSTORM = NAMED_ALL.scribe.find((b) => b.id === 'wordstorm');
const BATTLE_MENDER = NAMED_ALL.mender.find((b) => b.id === 'battle_mender');
const TIDEHAMMER = NAMED_ALL.mender.find((b) => b.id === 'tidehammer');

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
  {
    name: 'deephallsdodgetie: the Battle Mender clears the Deep Halls at 28 on seed 1 with no boss reset (before: 17, a 29 min clear)',
    fn() {
      const r = clearRun('barrow_deep', 'mender', 28, { build: BATTLE_MENDER, seed: 1 });
      if (!r.cleared) throw new Error('not cleared');
      if (r.resets > 0) throw new Error(`${r.resets} boss resets while alive, ${r.minutes} min (before the fix: 17, 29.3 min)`);
    },
  },
  {
    name: 'wtsentineltie: the Tidehammer Mender clears the Watchtower at 19 on seed 30 with no boss reset (before: 3 Sentinel resets, a 10.3 min clear)',
    fn() {
      const r = clearRun('watchtower', 'mender', 19, { build: TIDEHAMMER, seed: 30 });
      if (!r.cleared) throw new Error('not cleared');
      if (r.resets > 0) throw new Error(`${r.resets} boss resets while alive, ${r.minutes} min (before the fix: 3, 10.3 min)`);
      if (r.deaths > 1) throw new Error(`${r.deaths} deaths (her Watchtower @19 limit is 1)`);
    },
  },
];
