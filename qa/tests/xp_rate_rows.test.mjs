// PROGRESSION.xpRate row semantics (lane xppace, BACKLOG 61): a row is [upToLevel, mult], first match wins, and a level
// above every row earns full XP. So a row [45, 0.3] appended after [44, 0.7] trims level 45 only; trimming the 45 to 49
// band needs [49, m]. Pinned here because the backlog wrote its candidates as if a row meant "from level".
import { eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { xpRate } from '../../src/sim/progression.js';

const P = (rows) => ({ xpRate: rows });

export const tests = [
  {
    name: 'xp rate rows: [upToLevel, mult], first match wins, above every row is full XP',
    fn() {
      const rows = [[3, 1], [19, 0.75], [39, 1], [44, 0.7]];
      eq(xpRate(P(rows), 19), 0.75, '19 is in the [19, 0.75] row');
      eq(xpRate(P(rows), 20), 1, '20 falls to the next row, [39, 1]');
      eq(xpRate(P(rows), 44), 0.7, '44 is the last level of [44, 0.7]');
      eq(xpRate(P(rows), 45), 1, '45 is above every row: full');
      eq(xpRate(P([...rows, [45, 0.3]]), 45), 0.3, 'an appended [45, 0.3] trims 45');
      eq(xpRate(P([...rows, [45, 0.3]]), 46), 1, 'and only 45: 46 stays full');
      eq(xpRate(P([...rows, [49, 0.3]]), 49), 0.3, '[49, m] is the row that covers 45 to 49');
      eq(xpRate(P([[44, 0.7], [19, 0.75]]), 10), 0.7, 'first match wins, not the tightest row');
      eq(xpRate(P([]), 30), 1, 'no rows: full XP');
      eq(xpRate(null, 30), 1, 'no progression: full XP');
    },
  },
  {
    name: 'xp rate rows: the live rows are sorted by level and the cap level earns full XP (Renown is untouched)',
    fn() {
      const C = buildContent();
      const rows = C.progression.xpRate;
      for (let i = 1; i < rows.length; i++) eq(rows[i][0] > rows[i - 1][0], true, `row ${i} (${rows[i][0]}) is above row ${i - 1} (${rows[i - 1][0]})`);
      eq(xpRate(C.progression, C.progression.maxLevel), 1, 'full XP at the cap');
      // BACKLOG 118 (lane xprate3539): [34, 1] then [39, 0.85], so 30 to 34 stays full and 35 to 39 earns 0.85
      eq(xpRate(C.progression, 34), 1, '34 full');
      eq(xpRate(C.progression, 35), 0.85, '35 at 0.85');
      eq(xpRate(C.progression, 39), 0.85, '39 at 0.85');
      eq(xpRate(C.progression, 40), 0.7, '40 at 0.7');
      // BACKLOG 119 (lane xprate4549): [49, 0.65], so 45 to 49 earns 0.65 and 50 (the cap) stays full
      eq(xpRate(C.progression, 44), 0.7, '44 at 0.7');
      eq(xpRate(C.progression, 45), 0.65, '45 at 0.65');
      eq(xpRate(C.progression, 49), 0.65, '49 at 0.65');
      eq(xpRate(C.progression, 50), 1, '50 full');
    },
  },
];
