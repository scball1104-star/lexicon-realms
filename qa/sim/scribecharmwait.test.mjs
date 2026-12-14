// scribecharmwait (backlog 147, rows 88 and 146): a foe the Scribe Rewrote is not hostile, so the dungeon bot's fight list
// dropped it, and once its packmates died she rested and walked on to the next pack. The charmed foe followed her, pulled
// that pack (src/sim/ai.js charmed: it goes for the nearest foe of its old side), and turned on her at 80% when the 12 s
// charm ended. Now a Scribe rests, then waits for her charm to end before the next pull (qa/sim/dungeon_bot.mjs).
// The Scribe Wordstorm at the Watchtower @20, seed 7: 3 deaths before (her limit there is 2), 0 after.
import { clearRun, gateLimit } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';

const WORDSTORM = NAMED_ALL.scribe.find((b) => b.id === 'wordstorm');

export const tests = [
  {
    name: 'scribecharmwait: the Scribe Wordstorm clears the Watchtower at 20 on seed 7 within her limit (before: 3 deaths, limit 2)',
    fn() {
      const r = clearRun('watchtower', 'scribe', 20, { build: WORDSTORM, seed: 7 });
      if (!r.cleared) throw new Error('not cleared');
      const lim = gateLimit('watchtower', 20, 'scribe', WORDSTORM);
      if (r.deaths > Math.min(1, lim)) throw new Error(`${r.deaths} deaths (before the fix: 3; limit ${lim})`);
    },
  },
];
