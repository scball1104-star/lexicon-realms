// Lane rift50 (backlog 35, q_s4sys_rift50 default, 2026-12-07): rifts run 46 to 50. The 46 to 50 band takes its loot
// from src/data/rift.js RIFT_POOLS: the List-Writer's Scriptorium (its bosses' ilvl 49 rares, the Hand's ilvl 50 rare
// and, from 47, its five legendaries) plus the Far Margin's four named pieces (ilvl 48, FM_NAMED_BAND), all existing
// items; then RIFT_RULES.maxLevel goes 45 to 50 (the level cap). Rifts at 45 and under keep their pools.
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/index.js';
import { createDloot } from '../../src/sim/dloot.js';
import { buildContent } from '../../src/data/maps/index.js';
import { PROGRESSION } from '../../src/data/progression.js';
import { FM_NAMED_BAND } from '../../src/data/far_margin.js';
import { buildRift, parseRiftId, riftPlace, riftPool, bandPlace, weekWord, riftId, RIFT_RULES, RIFT_POOLS } from '../../src/data/rift.js';

const C = buildContent();
const SC = C.dungeons.scriptorium, STACKS = C.dungeons.sealed_stacks, MINE = C.dungeons.lampblack_mine;
const scDrops = [...new Set(Object.values(SC.drops).flat())];
const pool50 = new Set([...scDrops, ...FM_NAMED_BAND.items, ...SC.rare]);
function cleanup() {   // rifts made here leave the shared tables as they were for the next test file
  for (const id of Object.keys(C.zones)) if (parseRiftId(id)) delete C.zones[id];
  for (const id of Object.keys(C.dungeons)) if (C.dungeons[id] && C.dungeons[id].rift) delete C.dungeons[id];
  for (const id of Object.keys(C.wordDoors)) if (C.wordDoors[id] && C.wordDoors[id].rift) delete C.wordDoors[id];
}

export const tests = [
  {
    name: 'rift50: the rift cap is 50 (the level cap); a level 50 rift spans 50 only, ids past 50 are refused, the floor is the word\'s',
    fn() {
      eq(RIFT_RULES.maxLevel, 50); eq(RIFT_RULES.maxLevel, PROGRESSION.maxLevel, 'rifts follow the level cap');
      for (let L = 46; L <= 50; L++) eq(parseRiftId(`rift_ember_${L}`).level, L, `id at ${L}`);
      eq(parseRiftId('rift_ember_51'), null);
      const z49 = buildRift('EMBER', { level: 49 }), z50 = buildRift('EMBER', { level: 50 });
      eq(z49.levels.join(','), '49,50'); eq(z50.levels.join(','), '50,50', 'at the cap: no foe past it');
      assert(z50.spawns.every((s) => s.level === 50), 'every foe at 50');
      eq(z50.dungeon.label, 'Rift, level 50');
      eq(buildRift('EMBER', { level: 60 }).rift.level, 50, 'clamped at the cap');
      eq(JSON.stringify(buildRift('EMBER', { level: 45 }).rift.rooms), JSON.stringify(z50.rift.rooms), 'same floor at 45 and 50');
    },
  },
  {
    name: 'rift50: rifts 46 to 50 pay Scriptorium and Far Margin loot (existing items only); 45 and under are as before',
    fn() {
      eq(RIFT_POOLS.length, 1); eq(riftPool(45), null); eq(riftPool(51), null);
      for (let L = 46; L <= 50; L++) {
        eq(riftPool(L).place, 'scriptorium', `pool at ${L}`);
        const p = riftPlace(buildRift('EMBER', { level: L }), C.dungeons);
        eq(p.loot, 'scriptorium', `rift ${L} loot`);
        eq(p.drops[p.last].slice().sort().join(','), [...scDrops, ...FM_NAMED_BAND.items].sort().join(','), `rift ${L}: the Scriptorium's boss rares and the Far Margin's named pieces`);
        eq(p.rare.join(','), SC.rare.join(','), `rift ${L}: the Hand's rare`);
        for (const id of [...p.drops[p.last], ...p.rare]) {
          const it = C.items[id];
          assert(it && (it.kind === 'weapon' || it.kind === 'armor'), `${id} is existing gear`);
          assert(it.level >= 48 && it.level <= 50, `${id} ilvl ${it.level} in the 46 to 50 band`);
        }
        eq(p.chest.ilvl, L); eq(p.chest.gold.join(','), `${Math.round(0.08 * L * L + 8)},${Math.round(0.12 * L * L + 12)}`, 'chest gold on the same curve');
        eq(JSON.stringify(p.trash), JSON.stringify(RIFT_RULES.trash), 'the same copy tuning');
        // the Scriptorium's legendaries from its own first level (47); a rift 46 keeps the Stacks' roll
        if (L >= SC.levels[0]) eq(JSON.stringify([p.legendary, p.legend]), JSON.stringify([SC.legendary, SC.legend]), `rift ${L}: the Scriptorium's five`);
        else eq(JSON.stringify([p.legendary, p.legend]), JSON.stringify([STACKS.legendary, STACKS.legend]), `rift ${L}: the Stacks' roll`);
      }
      // the bands below are untouched
      const p45 = riftPlace(buildRift('EMBER', { level: 45 }), C.dungeons), p40 = riftPlace(buildRift('EMBER', { level: 40 }), C.dungeons);
      eq(p45.loot, 'lampblack_mine'); eq(p45.rare.join(','), MINE.rare.join(','));
      eq(JSON.stringify([p45.legendary, p45.legend]), JSON.stringify([STACKS.legendary, STACKS.legend]));
      eq(p40.loot, 'sealed_stacks');
      eq(bandPlace(45).id, 'lampblack_mine');
    },
  },
  {
    name: 'rift50: real guardian kills at 50 through dloot roll only the 46 to 50 pool, both Scriptorium and Far Margin pieces',
    fn() {
      try {
        const p = riftPlace(buildRift('EMBER', { level: 50 }), C.dungeons);
        C.dungeons[p.id] = p;
        const DL = createDloot(C);
        const got = new Set(), legends = new Set();
        for (let s = 1; s <= 120; s++) for (const cls of ['warden', 'scribe']) {
          const r = DL.bossDrop({ seed: s * 7919 + 50, place: p.id, tpl: p.last, hero: { cls, equip: {}, bag: [] }, tally: 3 });
          for (const x of r.items) { if (r.legend && r.legend.item === x.item) legends.add(x.item); else got.add(x.item); }
        }
        assert([...got].every((i) => pool50.has(i)), `only the band's items: ${[...got].filter((i) => !pool50.has(i))}`);
        assert(FM_NAMED_BAND.items.some((i) => got.has(i)), 'a Far Margin named piece rolls');
        assert(scDrops.some((i) => got.has(i)) && SC.rare.some((i) => got.has(i)), 'Scriptorium rares roll');
        assert(legends.size >= 1 && [...legends].every((i) => [...SC.legendary, ...(SC.retold || [])].includes(i)), `legendaries are the Scriptorium's: ${[...legends]}`);
      } finally { cleanup(); }
    },
  },
  {
    name: 'rift50: a level 50 hero at the Rift Stone opens a level 50 rift (the stone card says 50); its foes are level 50',
    fn() {
      try {
        const w = createWorld({ seed: 31, content: { ...C, spawns: [], nightSpawns: [] }, day: 20417 });
        const S = C.rift.stone;
        const id = w.addPlayer({ name: 'Ash', cls: 'warden', level: 50, gearMode: 'design', zone: 'world', x: S.x + 1, y: S.y + 2 });
        w.step();
        const a = w.get(id);
        eq(w.snapshot().hud[id].rift.stone.level, 50, 'the stone card');
        const wk = weekWord(20417);
        const ev = (w.enqueue(id, { t: 'rift_open', word: wk }), w.step());
        assert(ev.some((e) => e.type === 'rift' && e.kind === 'open' && e.level === 50), 'opened at 50');
        assert(String(a.zone).startsWith(`${riftId(wk, 50)}#`), `inside: ${a.zone}`);
        const foes = w.state.ents.filter((m) => m.kind === 'mob' && m.zone === a.zone);
        assert(foes.length > 5 && foes.every((m) => m.level === 50), `foes at 50: ${[...new Set(foes.map((m) => m.level))]}`);
        eq(C.dungeons[riftId(wk, 50)].loot, 'scriptorium', 'the live place pays from the Scriptorium');
      } finally { cleanup(); }
    },
  },
];
