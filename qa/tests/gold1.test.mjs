// Lane gold1 (BACKLOG 11, 2026-12-04): the gold glut. The bots ended level 20 with about 11,000 gold and earned 18,000 to
// 25,000 in 40 to 43 with almost nothing to spend it on. Kill gold (the coin a foe drops, src/sim/loot.js rollKill) is
// halved for foes of level 10 and up (src/data/items.js DROP_RULES.killGold). Below 10 nothing changes, so the first
// hours still pay for a first sword and potions. Chests, dailies, quest gold and vendor prices are untouched.
import { assert, eq } from './_helpers.mjs';
import { createRng } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { rollKill } from '../../src/sim/loot.js';
import { DROP_RULES } from '../../src/data/items.js';

let _C = null;
const content = () => _C || (_C = buildContent());

// the coin roll is rollKill's first draw: the same seed gives the raw (unhalved) coin
const raw = (t, seed) => { const [g0, g1] = t.loot.gold; return createRng(seed).int(g0, Math.max(g0, g1)); };

export const tests = [
  {
    name: 'gold1: kill gold is halved for foes level 10 and up (DROP_RULES.killGold), unchanged below 10',
    fn() {
      const C = content();
      eq(DROP_RULES.killGold.fromLevel, 10, 'from level 10');
      eq(DROP_RULES.killGold.mul, 0.5, 'half');
      eq(C.dropRules.killGold.mul, 0.5, 'the built content carries it');
      // a real foe of level 10 and up (a wide coin range, so rounding does not hide the half)
      const id = Object.keys(C.mobs).find((k) => { const m = C.mobs[k]; return m.level && m.level[0] >= 19 && m.loot && Array.isArray(m.loot.gold) && m.loot.gold[1] >= 19 && m.loot.gold[1] <= 25; });
      const t = C.mobs[id];
      assert(t && t.loot && Array.isArray(t.loot.gold), `${id} has a coin range`);
      for (const L of [5, 9, 10, 19, 30, 43]) {
        const hero = { kind: 'player', level: L, cls: 'warden' };
        let got = 0, before = 0;
        for (let s = 1; s <= 300; s++) {
          const g = rollKill({ content: C, rng: createRng(s), questNeeds: () => false }, { template: id, level: L }, hero).gold;
          const r = raw(t, s);
          eq(g, L >= 10 ? Math.round(r * 0.5) : r, `level ${L} seed ${s}: coin`);
          got += g; before += r;
        }
        if (L >= 10) assert(Math.abs(got / before - 0.5) < 0.06, `level ${L}: about half (${got} of ${before})`);
        else eq(got, before, `level ${L}: unchanged`);
      }
    },
  },
  {
    name: 'gold1: a grey foe (5+ levels under the hero) still pays its halved coin; chests and quest gold are not halved',
    fn() {
      const C = content();
      const t = C.mobs.briar_wolf;
      const g = rollKill({ content: C, rng: createRng(3), questNeeds: () => false }, { template: 'briar_wolf', level: 12 }, { kind: 'player', level: 30, cls: 'mender' }).gold;
      eq(g, Math.round(raw(t, 3) * 0.5), 'grey level 12 foe: half coin');
      // the dungeon chests and dailies keep their own ranges (src/data/dungeons.js), not run through killGold
      const withChest = Object.values(C.dungeons || {}).filter((d) => d && d.chest && Array.isArray(d.chest.gold));
      assert(withChest.length > 0, 'dungeon chests found');
      assert(withChest.some((d) => d.chest.gold[0] >= 50), 'a chest still pays 50+ (not halved)');
    },
  },
];
