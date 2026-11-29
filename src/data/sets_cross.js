// The two cross-class sets (sets lane, cap 40 stage 2; BUILDS_2 6.5: "plus two cross-class sets"). Any class wears
// them (armor 'class' resolves to the wearer's own); each pushes a way of playing, not a class build. Plain data plus
// applyCrossSets(content), run last in src/data/maps/index.js buildContent.
//
//   set_wanderers_road   solo play. Three pieces (hands, legs, feet), ilvl 22, rarity 'set': a named world drop from any
//                        foe of levels 20 to 30, 1 kill in 100 (src/sim/loot.js rollKill, DROP_RULES.named).
//                        2: move speed +6%. 3: each kill heals you for 2% of your health.
//   set_lanternbearer    group play. Two pieces (head, trinket), ilvl 28: the Barrow Deep Halls' two lesser bosses,
//                        1 kill in 4 each (src/data/dungeons.js barrow_deep `crossDrops`, src/sim/dloot.js bossDrop).
//                        2: while you fight, you and friends within 10 tiles take 5% more healing (6 s, renewed every 3 s).
//
// The BUILDS_2 6.5 table names both sets and their bonuses, not where they drop or their item level: those are this
// lane's defaults for Scott. No worn look of their own (the shared set palette is the renderer's). No em dashes.
import { makeGear } from './rares.js';

export const CROSS_SETS = {
  set_wanderers_road: { id: 'set_wanderers_road', name: "Wanderer's Road", cls: null, tier: 'cross', for: 'solo play', armor: 'class',
    pieces: { hands: ['wanderers_road_gloves', "Wanderer's Road Gloves"], legs: ['wanderers_road_leggings', "Wanderer's Road Leggings"],
      feet: ['wanderers_road_boots', "Wanderer's Road Boots"] },
    bonus: { 2: { text: 'Move speed +6%.', mods: [{ stat: 'speed', mul: 1.06 }] },
      3: { text: 'Each kill heals you for 2% of your health.',
        procs: [{ on: 'kill', effects: [{ type: 'heal', to: 'self', pctMaxHp: 0.02, canCrit: false, noThreat: true, ability: 'set_wanderers_road_rest' }] }] } } },
  set_lanternbearer: { id: 'set_lanternbearer', name: "Lanternbearer's", cls: null, tier: 'cross', for: 'group play', armor: 'class',
    pieces: { head: ['lanternbearer_hood', "Lanternbearer's Hood"], trinket: ['lanternbearer_lamp', "Lanternbearer's Lamp"] },
    bonus: { 2: { text: 'While you fight, you and friends within 10 tiles take 5% more healing.', procs: lanternProcs() } } },
};
function lanternProcs() {
  const light = { id: 'set_lantern_light', name: 'Lantern Light', icon: 'icon_regen', kind: 'buff', duration: 6, mods: [{ stat: 'healingTaken', mul: 1.05 }] };
  const effects = [{ type: 'aura', to: 'self', aura: light }, { type: 'aura', to: 'allies_near', radius: 160, aura: light }];
  // a cast (a heal counts) or a blow that lands renews it; one shared 3 s cooldown for both
  return [{ on: 'cast', icd: 3, icdKey: 'lantern', effects }, { on: 'hit', icd: 3, icdKey: 'lantern', effects }];
}

const ROWS = {
  wanderers_road_gloves: ['hands', 22, { main: 5, sta: 5 }], wanderers_road_leggings: ['legs', 22, { main: 5, sta: 5 }],
  wanderers_road_boots: ['feet', 22, { main: 4, sta: 5, speed: 3 }],
  lanternbearer_hood: ['head', 28, { main: 6, sta: 6 }], lanternbearer_lamp: ['trinket', 28, { main: 6, sta: 5 }],
};
export const CROSS_ITEMS = {};
for (const s of Object.values(CROSS_SETS)) {
  for (const [id, name] of Object.values(s.pieces)) {
    const [slot, ilvl, stats] = ROWS[id];
    CROSS_ITEMS[id] = makeGear(id, name, slot, slot === 'trinket' ? null : 'class', ilvl, 'set', stats,
      { set: s.id, crossSet: true, ...(s.id === 'set_lanternbearer' ? { dungeon: 'barrow_deep' } : { band: [20, 30] }) });
  }
}
/** DROP_RULES.named: Wanderer's Road from any foe of 20 to 30. */
export const WANDERER_BAND = Object.freeze({ from: 20, to: 30, chance: 0.01, items: Object.values(CROSS_SETS.set_wanderers_road.pieces).map((p) => p[0]) });
/** Lanternbearer's from the Deep Halls' lesser bosses. */
export const LANTERN_DROPS = Object.freeze({ items: Object.values(CROSS_SETS.set_lanternbearer.pieces).map((p) => p[0]), chance: 0.25 });

/** content -> content with the cross-class sets, their pieces and their two drop sources. */
export function applyCrossSets(C) {
  const deep = C.dungeons && C.dungeons.barrow_deep;
  return {
    ...C,
    items: { ...C.items, ...CROSS_ITEMS },
    sets: { ...C.sets, ...CROSS_SETS },
    dropRules: { ...C.dropRules, named: [...((C.dropRules && C.dropRules.named) || []), WANDERER_BAND] },
    dungeons: deep ? { ...C.dungeons, barrow_deep: { ...deep, crossDrops: { deep_drove_herd: LANTERN_DROPS, deep_cairn_counter: LANTERN_DROPS } } } : C.dungeons,
  };
}
