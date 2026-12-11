// barrowadds (backlog 94): a Barrow boss calls two Uncounted at 50%. The Wayfinder kept shooting the boss she already had,
// it died with both adds at full health, and they killed her while she was low. Before: 7 Grapple Skirmisher deaths over
// Barrow seeds 1 to 30 at 11, every one of them to the adds after the boss died (seed 2: the Bellwether, seed 14: the
// Reeve). Now she turns to the adds when they come (done/barrowadds.md).
import { clearRun } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';

const SKIRM = NAMED_ALL.wayfinder.find((b) => b.id === 'grapple_skirmisher');

export const tests = [
  {
    name: 'barrowadds: the Grapple Skirmisher clears the Barrow at 11 on seeds 2 and 14 with no death to the Uncounted',
    fn() {
      for (const seed of [2, 14]) {
        let addDeaths = 0, was = false;
        const probe = (w, p, fight) => { if (p.dead && !was && fight.some((m) => m.template === 'the_uncounted')) addDeaths++; was = p.dead; };
        const r = clearRun('barrow', 'wayfinder', 11, { build: SKIRM, seed, probe });
        if (!r.cleared) throw new Error(`seed ${seed}: not cleared`);
        if (addDeaths) throw new Error(`seed ${seed}: ${addDeaths} deaths to the Uncounted (before: 1)`);
      }
    },
  },
];
