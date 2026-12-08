// Lane partyboss (backlog 65): the party bot reads its boss list the way the solo dungeon bot does (lane caveboss): the
// place's `bosses` in src/data/dungeons.js plus every mob flagged `boss`. The caves' Mother Mudge, Gutterwick and
// Hollowfang are only `elite` in src/data/mobs.js, so before this a party cave run came back with no boss time and no
// boss low. The 60 to 300 s party boss band (BOSS_SEC) is not asserted here: a party of four kills a cave boss in about
// 20 to 35 s (done/partyboss.md bug 1).
import { partyRun } from './party_bot.mjs';
import { DUNGEONS } from '../../src/data/dungeons.js';

const info = (r) => JSON.stringify({ cleared: r.cleared, deaths: r.deaths, wipes: r.wipes, bosses: r.bosses, low: r.low });

export const tests = [
  {
    name: 'party bot cave bosses: a party of four clears each cave at its middle level and the last boss gets a time',
    fn() {
      for (const [place, level] of [['rootcellar', 5], ['smugglers_cut', 8], ['tarn_hollow', 15]]) {
        const r = partyRun(place, { level, seed: 1 });
        const last = DUNGEONS[place].last;
        if (!r.cleared || r.wipes) throw new Error(`${place} at ${level}: not a clean clear ${info(r)}`);
        if (!(r.bosses[last] > 0)) throw new Error(`${place} at ${level}: no boss time for ${last} (party bot does not see it as a boss) ${info(r)}`);
        if (!(r.low < 100)) throw new Error(`${place} at ${level}: boss low not tracked for ${last} ${info(r)}`);
      }
    },
  },
];
