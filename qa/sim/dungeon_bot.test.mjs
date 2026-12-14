// The dungeon clear gate in the suite (qa/sim/dungeon_bot.mjs): every named build of every class (gatebuilds, BACKLOG 98;
// before, only each class's first build) clears the Wethers' Barrow at 11, the Watchtower at 19, every cave at its middle
// level and the Deep Halls at 28 solo, with deaths at or under that build's own limit at that cell (GATE_LIMITS, set from
// 60 measured seeds, never above 2), seed 1 here (the script runs every build at 8 cells and any number of seeds).
// One test per class and cell (3 builds), one per build in the Deep Halls, so each stays well inside the runner's 20 s ceiling.
import { clearRun, gateLimit, gateFailure, gateFailedBuilds, RESET_LIMIT } from './dungeon_bot.mjs';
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
      const why = gateFailure(r);   // gateresets: deaths over the build's limit, or more than RESET_LIMIT boss resets while alive
      if (why) throw new Error(`${cls} ${r.build}: ${why}; cleared ${r.cleared}, deaths ${r.deaths}, resets ${r.resets}, ${r.minutes} min`);
      // caveboss: the last boss is timed (the caves' bosses are named in the place data, not flagged `boss` on the mob)
      const last = DUNGEONS[place].last;
      if (r.bosses[last] == null) throw new Error(`${cls} ${r.build}: no boss time for ${last} at ${place} (bot does not see it as a boss)`);
    }
  },
});
export const tests = [
  ...CELLS.flatMap(([place, level]) => CLASSES.flatMap((cls) => (PER_BUILD[place] ? NAMED_ALL[cls].map((b) => cell(place, level, cls, b)) : [cell(place, level, cls)]))),
  {
    // gateresets (BACKLOG 122): before it, a run with any number of live resets passed (the Battle Mender's seed 27 in the
    // Deep Halls @28: 34 resets, 0 deaths, a 50.6 min clear, gate=pass). Rows shaped as clearRun returns them.
    name: 'dungeon bot: the gate fails a run with more than 2 boss resets while alive and names it with its reset count',
    fn() {
      if (RESET_LIMIT !== 2) throw new Error(`RESET_LIMIT ${RESET_LIMIT}, expected 2`);
      const row = (o) => ({ place: 'watchtower', level: 19, cls: 'mender', build: 'tidehammer', cleared: true, deaths: 0, resets: 0, deathResets: 0, ...o });
      if (gateFailure(row({ resets: 2 }))) throw new Error('2 live resets must pass');
      if (gateFailure(row({ resets: 0, deathResets: 6, deaths: 1 }))) throw new Error('resets while dead (deathResets) must not count');
      const why = gateFailure(row({ resets: 3 }));
      if (!/resets 3/.test(why)) throw new Error(`3 live resets must fail and say so, got '${why}'`);
      if (!/deaths 3/.test(gateFailure(row({ deaths: 3 })))) throw new Error('the death limit must still fail a run');
      const named = gateFailedBuilds([row({ resets: 3, seed: 30 }), row({ resets: 1, seed: 31 }), row({ cls: 'scribe', build: 'wordstorm', resets: 2, deaths: 3, seed: 47 })]);
      const want = ['mender/tidehammer@watchtower19 (resets 3 seed 30)', 'scribe/wordstorm@watchtower19'];
      if (JSON.stringify(named) !== JSON.stringify(want)) throw new Error(`GATE_FAILED_BUILDS ${JSON.stringify(named)}, expected ${JSON.stringify(want)}`);
    },
  },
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
