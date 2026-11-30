// Lane minepool (2026-11-30): the Lampblack Mine gets its own epic (rare) pool, the Wick-Eater's rare at ilvl 45
// (src/data/dungeons.js lampblack_mine.rare, the items in src/data/lampblack_mine.js), so rifts 41 to 45 pay mine loot
// instead of the Sealed Stacks' (src/data/rift.js bandPlace: the nearest place with an epic pool). Rifts at 40 and under
// are unchanged. All new names are DRAFTS.
import { assert, eq } from './_helpers.mjs';
import { createDloot } from '../../src/sim/dloot.js';
import { buildContent } from '../../src/data/maps/index.js';
import { buildRift, parseRiftId, riftPlace, bandPlace } from '../../src/data/rift.js';

const C = buildContent();
const DASH = new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`);
const sum = (s) => Object.entries(s || {}).filter(([k]) => k !== 'crit' && k !== 'speed').reduce((a, [, b]) => a + b, 0);
const MINE = C.dungeons.lampblack_mine, STACKS = C.dungeons.sealed_stacks;
const minePool = new Set([...Object.values(MINE.drops).flat(), ...MINE.rare]);
const stacksPool = new Set([...Object.values(STACKS.drops).flat(), ...STACKS.rare]);

export const tests = [
  {
    name: 'minepool: the Lampblack Mine has an epic pool of four rares at ilvl 45, a little over its ilvl 44 rares, in the Stacks shape',
    fn() {
      eq(MINE.rare.length, 4, 'four pieces, as the Underreader');
      const old = MINE.drops.lb_wick_eater.map((i) => C.items[i]);
      const oldTop = Math.max(...old.filter((i) => i.slot !== 'trinket').map((i) => sum(i.stats)));
      for (const id of MINE.rare) {
        const it = C.items[id];
        assert(it && it.rarity === 'rare' && it.level === 45, `${id}: rare, ilvl 45`);
        assert(!DASH.test(it.name), `${id}: no dash`);
        assert(!stacksPool.has(id) && !MINE.drops.lb_wick_eater.includes(id), `${id}: its own item`);
        if (it.slot !== 'trinket') assert(sum(it.stats) > oldTop && sum(it.stats) <= oldTop + 3, `${id}: ${sum(it.stats)} vs the ilvl 44 rares' ${oldTop}`);
      }
      eq(MINE.rare.map((i) => C.items[i].slot).sort().join(','), 'head,legs,main,trinket', 'the Underreader\'s slots');
      assert(!MINE.legendary && !MINE.retold, 'still no legendary roll in the mine');
    },
  },
  {
    name: 'minepool: rifts 41 to 45 pay from the mine (a level 45 rift draws mine pool items); rifts 34 to 40 still pay from the Stacks',
    fn() {
      try {
        for (let L = 41; L <= 45; L++) eq(bandPlace(L).id, 'lampblack_mine', `rift ${L}`);
        for (let L = 34; L <= 40; L++) eq(bandPlace(L).id, 'sealed_stacks', `rift ${L}`);
        const p45 = riftPlace(buildRift('EMBER', { level: 45 })), p40 = riftPlace(buildRift('EMBER', { level: 40 }));
        eq(p45.loot, 'lampblack_mine'); eq(p40.loot, 'sealed_stacks');
        eq(p45.rare.join(','), MINE.rare.join(','), 'the rift\'s rare is the mine\'s');
        // the mine has no legendary roll, so 41 to 45 keep the Stacks' legendary chance (no drop rate changes)
        eq(JSON.stringify([p45.legendary, p45.legend]), JSON.stringify([STACKS.legendary, STACKS.legend]), 'the legendary roll stays the Stacks\'');
        assert(p45.drops[p45.last].every((i) => minePool.has(i)), 'every guardian drop is a mine item');
        assert(p40.drops[p40.last].every((i) => stacksPool.has(i)) && p40.rare.every((i) => stacksPool.has(i)), 'level 40: the Stacks pools');
        // roll real guardian kills through dloot: at 45 every named piece is a mine item, at 40 every one a Stacks item
        for (const [p, pool, L] of [[p45, minePool, 45], [p40, stacksPool, 40]]) {
          C.dungeons[p.id] = p;
          const DL = createDloot(C);
          const got = new Set();
          for (let s = 1; s <= 60; s++) {
            const r = DL.bossDrop({ seed: s * 7919 + L, place: p.id, tpl: p.last, hero: { cls: 'warden', equip: {}, bag: [] } });
            for (const x of r.items) if (pool.has(x.item) || stacksPool.has(x.item) || minePool.has(x.item)) got.add(x.item);
          }
          assert(got.size >= 3, `rift ${L}: ${got.size} named items rolled`);
          assert([...got].every((i) => pool.has(i)), `rift ${L}: only its band's items: ${[...got]}`);
          if (L === 45) assert(MINE.rare.some((i) => got.has(i)), 'rift 45 rolls the new ilvl 45 rares');
        }
      } finally {
        for (const id of Object.keys(C.zones)) if (parseRiftId(id)) delete C.zones[id];
        for (const id of Object.keys(C.dungeons)) if (C.dungeons[id] && C.dungeons[id].rift) delete C.dungeons[id];
      }
    },
  },
];
