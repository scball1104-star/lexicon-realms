// dodgetie (backlog 103): the dungeon bot's dodge scores 8 ways out by distance from the warning's centre. With the centre
// at the hero's feet the four diagonals tie and (1,1), first in the list, won every time, so each such warning walked her
// 2 tiles south-east. In the Barrow, ties now break toward where she stood when the fight began. The Scribe Wordstorm
// died twice on each of Barrow @11 seeds 1, 2 and 3 before (6 deaths; 76 over seeds 1 to 60); after: 0 (9 over 60)
// deephallsdodgetie (backlog 121): the same tie-break in the Deep Halls. The drift walked the Battle Mender's 77 s Barrow-King
// fight out of his hall to his 480 px leash, so he reset (17 times on @28 seed 1, a 29 min clear; 205 over seeds 1 to 60); after: 0
// dodgetieguard (backlog 141): since mendermeleeswing (backlog 133) her swing alone ends those resets, so the Deep Halls case now
// pins the Scribe Wordstorm. With the barrow_deep tie-break taken out, @28 seeds 8, 21, 27 cost 5 deaths and 2 boss resets
// (seeds 1 to 30: 16 deaths, 8 resets); with it: 0 and 0 (5 and 0)
// wtsentineltie (backlog 137): at the Watchtower the tie-break runs only while an engaged boss is past half its leash, and not
// for the Wayfinder. The Tidehammer Mender's dodges walked the Sentinel down the stair corridor to his 480 px leash, so he
// reset (3 times on @19 seed 30, a 10.3 min clear; 12 over seeds 1 to 60); after: 0
// wtwayfindertie (backlog 143): the Wayfinder gets the same Watchtower tie-break, but her ties break toward where she stood
// pushed out to half the boss's leash from his home (the stair corridor, not the Lamp Room). Her dodges drifted the Sentinel
// to his leash too (Falconer @19: 7 resets over seeds 1 to 60, one on seed 8; Stormcaller @20: 5, one on seed 1); after: 0
import { clearRun } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';

const WORDSTORM = NAMED_ALL.scribe.find((b) => b.id === 'wordstorm');
const TIDEHAMMER = NAMED_ALL.mender.find((b) => b.id === 'tidehammer');
const FALCONER = NAMED_ALL.wayfinder.find((b) => b.id === 'falconer');
const STORMCALLER = NAMED_ALL.wayfinder.find((b) => b.id === 'stormcaller');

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
    name: 'deephallsdodgetie: the Scribe Wordstorm clears the Deep Halls at 28 on seeds 8, 21, 27 with 1 death at most in all and no boss reset (before: 5 deaths, 2 resets)',
    fn() {
      let deaths = 0, resets = 0;
      for (const seed of [8, 21, 27]) {
        const r = clearRun('barrow_deep', 'scribe', 28, { build: WORDSTORM, seed });
        if (!r.cleared) throw new Error(`seed ${seed}: not cleared`);
        deaths += r.deaths; resets += r.resets;
      }
      if (deaths > 1 || resets > 0) throw new Error(`${deaths} deaths, ${resets} boss resets while alive on seeds 8, 21, 27 (before the fix: 5 and 2)`);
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
  {
    name: 'wtwayfindertie: the Wayfinder clears the Watchtower with no boss reset, Falconer @19 seed 8 and Stormcaller @20 seed 1 (before: 1 Sentinel reset each)',
    fn() {
      for (const [build, level, seed] of [[FALCONER, 19, 8], [STORMCALLER, 20, 1]]) {
        const r = clearRun('watchtower', 'wayfinder', level, { build, seed });
        if (!r.cleared) throw new Error(`${build.id} @${level} seed ${seed}: not cleared`);
        if (r.resets > 0) throw new Error(`${build.id} @${level} seed ${seed}: ${r.resets} boss resets while alive, ${r.minutes} min (before the fix: 1)`);
        if (r.deaths > 0) throw new Error(`${build.id} @${level} seed ${seed}: ${r.deaths} deaths (0 before and after the fix)`);
      }
    },
  },
];
