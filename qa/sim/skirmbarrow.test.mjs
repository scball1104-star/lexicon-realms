// skirmbarrow (backlog 86): the Wayfinder's "walk back into reach of a foe standing in a long cast" rule (wfcavebot, for
// Mother Mudge's Wallow) also fired on a Barrow Shade casting Chilling Touch at her. She walked at the shade every tick, the
// bot casts nothing while she moves, and the Grapple Skirmisher stood at 100 Focus trading auto shots with two shades until
// she died. Before: 21 deaths over 15 Barrow seeds at 11 (3 on seed 11, 12 of them to shades); after: 6, none to shades
// (done/skirmbarrow.md).
import { clearRun } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';

const SKIRM = NAMED_ALL.wayfinder.find((b) => b.id === 'grapple_skirmisher');
const STORM = NAMED_ALL.wayfinder.find((b) => b.id === 'stormcaller');

export const tests = [
  {
    name: 'skirmbarrow: the Grapple Skirmisher clears the Barrow at 11 on seeds 11 and 15 with no death to a Barrow Shade, 1 death at most',
    fn() {
      let total = 0;
      for (const seed of [11, 15]) {
        let shadeDeaths = 0, was = false;
        const probe = (w, p, fight) => { if (p.dead && !was && fight.some((m) => m.template === 'barrow_shade')) shadeDeaths++; was = p.dead; };
        const r = clearRun('barrow', 'wayfinder', 11, { build: SKIRM, seed, probe });
        if (!r.cleared) throw new Error(`seed ${seed}: not cleared`);
        if (shadeDeaths) throw new Error(`seed ${seed}: ${shadeDeaths} deaths to Barrow Shades`);
        total += r.deaths;
      }
      if (total > 1) throw new Error(`${total} deaths over seeds 11 and 15 (before: 5)`);
    },
  },
  {
    // wickwright (backlog 95): no step-back from a caster. Stepping back from the slowed Watch Wickwright walked the
    // Stormcaller into the room's corner, where Wick Flare caught her (before: 3 deaths on seed 4, 3 on seed 18).
    name: 'wickwright: the Stormcaller at the Watchtower at 19 dies to the Wickwright at most once over seeds 4 and 18, 2 deaths at most a seed',
    fn() {
      let wick = 0;
      for (const seed of [4, 18]) {
        let was = false;
        const probe = (w, p, fight) => { if (p.dead && !was && fight.some((m) => m.template === 'watch_wickwright')) wick++; was = p.dead; };
        const r = clearRun('watchtower', 'wayfinder', 19, { build: STORM, seed, probe });
        if (!r.cleared) throw new Error(`seed ${seed}: not cleared`);
        if (r.deaths > 2) throw new Error(`seed ${seed}: ${r.deaths} deaths`);
      }
      if (wick > 1) throw new Error(`${wick} deaths to the Wickwright over seeds 4 and 18 (before: 5)`);
    },
  },
  {
    // the Watchtower-only patrol wait: the Wayfinder waits for the gallery patrol before the wraith pair, as the Scribe does
    // (before: the Grapple Skirmisher pulled a Page Wraith with the patrol's Tower Sentinels on seeds 1, 3 and 18)
    name: 'skirmbarrow: the Grapple Skirmisher at the Watchtower at 19 never pulls a Page Wraith with the gallery patrol (seeds 1, 3, 18)',
    fn() {
      for (const seed of [1, 3, 18]) {
        let bad = 0, was = false;
        const probe = (w, p, fight) => { if (p.dead && !was && fight.some((m) => m.template === 'page_wraith') && fight.some((m) => m.template === 'tower_sentinel')) bad++; was = p.dead; };
        const r = clearRun('watchtower', 'wayfinder', 19, { build: SKIRM, seed, probe });
        if (!r.cleared) throw new Error(`seed ${seed}: not cleared`);
        if (bad) throw new Error(`seed ${seed}: ${bad} deaths to a Page Wraith with the patrol`);
      }
    },
  },
];
