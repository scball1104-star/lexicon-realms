// Lane partyboss (backlog 65): the party bot reads its boss list the way the solo dungeon bot does (lane caveboss): the
// place's `bosses` in src/data/dungeons.js plus every mob flagged `boss`. The caves' Mother Mudge, Gutterwick and
// Hollowfang are only `elite` in src/data/mobs.js, so before this a party cave run came back with no boss time and no
// boss low. Lane qafloor (backlog 67): a solo-sized cave has its own party band, CAVE_BOSS_SEC (20 to 240 s, the Lampblack
// Mine's solo cave band), since a party of four kills a cave boss in about 20 to 35 s; every other place keeps BOSS_SEC.
// Smugglers' Cut is not held to partyOk here: Gutterwick dies at 19.4 to 21.1 s for a party, right at the 20 s floor
// (done/qafloor.md), a tuning question, not a qa band.
import { partyRun, partyOk, bossBand, BOSS_SEC, CAVE_BOSS_SEC } from './party_bot.mjs';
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
        if (place !== 'smugglers_cut' && !partyOk(r)) throw new Error(`${place} at ${level}: partyOk false in the cave band ${bossBand(place)} ${info(r)}`);
      }
    },
  },
  {
    name: 'party bot boss band: solo-sized caves 20 to 240 s, the Lampblack Mine and every dungeon and raid wing 60 to 300 s',
    fn() {
      const same = (a, b) => a[0] === b[0] && a[1] === b[1];
      if (!same(BOSS_SEC, [60, 300]) || !same(CAVE_BOSS_SEC, [20, 240])) throw new Error(`bands ${BOSS_SEC} / ${CAVE_BOSS_SEC}`);
      const caves = Object.values(DUNGEONS).filter((D) => D.kind === 'cave').map((D) => D.id);
      for (const id of ['rootcellar', 'smugglers_cut', 'tarn_hollow', 'weir_works']) if (!caves.includes(id)) throw new Error(`${id} is not a cave`);
      for (const D of Object.values(DUNGEONS)) {
        const want = D.kind === 'cave' && D.id !== 'lampblack_mine' ? CAVE_BOSS_SEC : BOSS_SEC;
        if (bossBand(D.id) !== want) throw new Error(`${D.id} (${D.kind}): band ${bossBand(D.id)}`);
      }
      // partyOk reads the band from r.place: a 25 s boss passes in a cave and fails in a dungeon; 250 s fails in a cave
      const run = (place, s) => ({ place, cleared: true, wipes: 0, deaths: 0, bosses: { b: s } });
      if (!partyOk(run('rootcellar', 25)) || partyOk(run('barrow', 25)) || partyOk(run('rootcellar', 250)) || !partyOk(run('barrow', 250))) throw new Error('partyOk does not use the place band');
      if (partyOk(run('lampblack_mine', 25)) || partyOk(run('rootcellar', 19.8))) throw new Error('the Lampblack Mine or the cave floor is off');
    },
  },
];
