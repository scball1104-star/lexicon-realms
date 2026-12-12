// The dungeon clear gate in the suite (qa/sim/dungeon_bot.mjs): every named build of every class (gatebuilds, BACKLOG 98;
// before, only each class's first build) clears the Wethers' Barrow at 11, the Watchtower at 19, every cave at its middle
// level and the Deep Halls at 28 solo, with deaths at or under that build's own limit at that cell (GATE_LIMITS, set from
// 60 measured seeds, never above 2), seed 1 here (the script runs every build at 8 cells and any number of seeds).
// One test per class and cell (3 builds), one per build in the Deep Halls, so each stays well inside the runner's 20 s ceiling.
import { clearRun, gateLimit } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';
import { DUNGEONS } from '../../src/data/dungeons.js';

const CLASSES = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade'];
const CELLS = [['barrow', 11], ['watchtower', 19], ['rootcellar', 5], ['smugglers_cut', 8], ['tarn_hollow', 15], ['barrow_deep', 28]];   // cap 30: the Deep Halls (the script also runs it at 30)
// The Deep Halls run one test per build: the Battle Mender's seed 1 there is a 29 min clear (17 boss resets, done/gatebuilds.md
// bug 5) and three such runs reached 15 s of the 20 s ceiling on a busy PC.
const PER_BUILD = { barrow_deep: true };
const cell = (place, level, cls, only = null) => ({
  name: only ? `dungeon bot: the ${cls} ${only.id} build clears ${place} at ${level} solo within its own death limit, last boss timed`
    : `dungeon bot: every ${cls} build clears ${place} at ${level} solo within its own death limit, last boss timed`,
  fn() {
    for (const b of only ? [only] : NAMED_ALL[cls]) {
      const r = clearRun(place, cls, level, { build: b, seed: 1 });
      const lim = gateLimit(place, level, cls, r.build);
      if (!r.cleared || r.deaths > lim) throw new Error(`${cls} ${r.build}: cleared ${r.cleared}, deaths ${r.deaths} (limit ${lim}), ${r.minutes} min`);
      // caveboss: the last boss is timed (the caves' bosses are named in the place data, not flagged `boss` on the mob)
      const last = DUNGEONS[place].last;
      if (r.bosses[last] == null) throw new Error(`${cls} ${r.build}: no boss time for ${last} at ${place} (bot does not see it as a boss)`);
    }
  },
});
export const tests = [
  ...CELLS.flatMap(([place, level]) => CLASSES.flatMap((cls) => (PER_BUILD[place] ? NAMED_ALL[cls].map((b) => cell(place, level, cls, b)) : [cell(place, level, cls)]))),
  {
    name: 'dungeon bot: every named build has its own limit at every gate cell, none above the suite\'s 2',
    fn() {
      for (const [place, level] of [...CELLS, ['watchtower', 20], ['barrow_deep', 30]]) for (const cls of CLASSES) for (const b of NAMED_ALL[cls]) {
        const lim = gateLimit(place, level, cls, b.id, { strict: true });
        if (!(lim >= 0 && lim <= 2)) throw new Error(`${cls} ${b.id} @ ${place} ${level}: limit ${lim}`);
      }
    },
  },
];
