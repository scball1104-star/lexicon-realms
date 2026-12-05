// Items (docs/CONTRACTS.md 7.4, docs/design/PROGRESSION.md 4 and 6). Plain data, built once at module load from the
// PROGRESSION formulas so every number traces to the design: weapon dps, armor kit shares, item value, rarity and
// affixes (Lexicon Quest's rarity ids and colours). Imports only the glyph records (./storage.js).
//
// Two item kinds need the looter's class to finish them (resolved by src/sim/loot.js resolveItem):
//   armorType: 'class'            "any armor type, rolls to class" (plate / mail / leather / cloth by the class)
//   armorType: ['mail', 'leather'] or weaponType: ['rod', 'quill']   the first one the class can use
//   stats.main                    the class's main stat (str Warden, int Mender and Scribe, agi Wayfinder and Inkblade)
// A bag entry for gear may carry an instance: { item, qty: 1, inst: { ilvl, rarity, affixes: [{ id, value }],
// armorType, weaponType } }; base gear (gear_*) always drops or sells with one.

import { glyphItems } from './storage.js';
import { LEGENDARY_POWERS, MINOR_RULE, LEGEND_DROPS, SKILL_POWERS, SKILL_LEGENDARIES } from './legendary_powers.js';
import { BAND_DROPS, DEEP_GEAR, DEEP_REWARDS, NAMED_BANDS } from './gear_tier3.js';
import { DLOOT_RULES, RETOLD } from './dloot.js';   // wave 10 dloot: delve loot rules and the Retold legendaries

export const RARITY = {
  common: { id: 'common', name: 'Common', color: '#e8e8e8', affixes: [0, 0], prefixMax: 0, suffixMax: 0, sellMult: 1.0 },
  magic: { id: 'magic', name: 'Magic', color: '#6f8cff', affixes: [1, 2], prefixMax: 1, suffixMax: 1, sellMult: 1.6 },
  // minor: the rare minor powers (BUILDS_2 6.1; src/data/legendary_powers.js MINOR_RULE, src/sim/loot.js rollGear)
  rare: { id: 'rare', name: 'Rare', color: '#ffd34d', affixes: [3, 4], prefixMax: 2, suffixMax: 2, sellMult: 2.5, minor: MINOR_RULE },
  // epic (GAP B4, 2026-11-22): purple, between rare (gold) and legendary; the dungeons' last bosses and the world rares' 1 in 20
  epic: { id: 'epic', name: 'Epic', color: '#a335ee', affixes: [4, 5], prefixMax: 3, suffixMax: 2, sellMult: 3.2, minor: MINOR_RULE },
  // random: the chance from world rares, bosses and normal kills' gear drops (src/data/legendary_powers.js LEGEND_DROPS, src/sim/legend_drops.js)
  legendary: { id: 'legendary', name: 'Legendary', color: '#ff8a2a', affixes: [0, 0], prefixMax: 0, suffixMax: 0, sellMult: 4.0, placedOnly: true, random: LEGEND_DROPS },
  set: { id: 'set', name: 'Set', color: '#3cdc6a', affixes: [0, 0], prefixMax: 0, suffixMax: 0, sellMult: 4.0, placedOnly: true },
};

// PROGRESSION 4.6: drop chances and rarity weights by source.
export const DROP_RULES = {
  normal: { gearChance: 0.06, weights: { common: 70, magic: 25, rare: 5 } },
  caster: { gearChance: 0.06, weights: { common: 70, magic: 25, rare: 5 } },
  armored: { gearChance: 0.06, weights: { common: 70, magic: 25, rare: 5 } },
  weak: { gearChance: 0.02, weights: { common: 70, magic: 25, rare: 5 } },
  elite: { gearChance: 1.0, weights: { magic: 70, rare: 28, epic: 2 } },
  chest_wood: { gearChance: 0.3, weights: { common: 70, magic: 30 } },
  chest_iron: { gearChance: 0.6, weights: { magic: 70, rare: 30 } },
  chest_gold: { gearChance: 1.0, weights: { rare: 100 } },
  junkChance: 0.35,
  // gold1 (BACKLOG 11, 2026-12-04): a foe of level 10 and up drops half the coin (src/sim/loot.js rollKill). The bots ended
  // level 20 with about 11,000 gold and earned 19,000 to 24,000 in 40 to 43 with almost no sinks. Chests, dailies and quests keep theirs.
  killGold: { fromLevel: 10, mul: 0.5 },
  // gold2 (BACKLOG 21, 2026-12-04): a vendor pays this share of an item's value (src/sim/world.js sellValue; the HUD shows
  // the same price). After gold1, vendor sells were the biggest gold source (about 4,400 of 9,400 earned by level 20); at
  // 0.25 the bots end level 20 with about 4,600 (0.5 left about 5,800, over the 5,000 target).
  sellMul: 0.25,
  classBias: 0.6,
  slotWeights: { weapon: 26, chest: 12, legs: 12, head: 12, feet: 10, hands: 10, off: 8, trinket: 10 },
  // cap 30 (src/data/gear_tier3.js): named pieces any foe of a level band may drop, [{ from, to, chance, items }]
  named: NAMED_BANDS,
  dloot: DLOOT_RULES,   // wave 10 dloot: rolled lines on named pieces, quality, Illuminated, smart loot, the Tally (src/sim/dloot.js)
  // affix tier by ilvl (src/sim/loot.js rollAffixes): the top ilvl of tiers 1 to 12 (AFFIX_TIER_TOP below)
  affixTierTop: [3, 6, 9, 12, 20, 23, 26, 30, 35, 40, 45, 50],
  // BUILDS_2 6.8 drop pacing by the dropper's level (src/sim/loot.js rollKill): [upToLevel, { gearChance, weights }] for
  // normal (and caster / armored) kills and for elites (and the named rares and cave bosses). The first band is today's.
  // Epic: a small chance from elites from level 1, from normal kills from level 20. BUILDS_2 6.8's legendary column is not a
  // rarity weight here: src/sim/legend_drops.js turns a normal kill's gear drop into a legendary at the band rate in
  // src/data/legendary_powers.js LEGEND_DROPS.normal (legrate 2026-12-03; elites and the bad-luck step held).
  bands: {
    normal: [[9, { gearChance: 0.06, weights: { common: 70, magic: 25, rare: 5 } }], [19, { gearChance: 0.07, weights: { common: 55, magic: 35, rare: 10 } }],
      [34, { gearChance: 0.08, weights: { common: 40, magic: 42, rare: 17, epic: 1 } }], [50, { gearChance: 0.08, weights: { common: 30, magic: 45, rare: 23, epic: 2 } }]],
    elite: [[9, { gearChance: 1.0, weights: { magic: 70, rare: 28, epic: 2 } }], [19, { gearChance: 1.0, weights: { magic: 62, rare: 34, epic: 4 } }],
      [34, { gearChance: 1.0, weights: { magic: 50, rare: 42, epic: 8 } }], [50, { gearChance: 1.0, weights: { magic: 40, rare: 48, epic: 12 } }]],
  },
};

export const WEAPON_TYPES = {
  sword: { slot: 'main', speed: 2.4, mult: 1.0, classes: ['warden'], name: 'Sword' },
  shield: { slot: 'off', classes: ['warden'], name: 'Shield' },
  bow: { slot: 'two', speed: 2.6, mult: 1.0, classes: ['wayfinder'], name: 'Bow' },
  dagger: { slot: 'main', offOk: true, speed: 1.6, mult: 0.85, classes: ['inkblade'], name: 'Dagger' },
  rod: { slot: 'main', speed: 3.0, mult: 0.75, classes: ['mender'], name: 'Rod' },
  quill: { slot: 'main', speed: 3.0, mult: 0.75, classes: ['scribe'], name: 'Quill' },
  bell: { slot: 'off', classes: ['mender'], name: 'Hand Bell' },
  book: { slot: 'off', classes: ['scribe'], name: 'Bound Book' },
};
export const ARMOR_TYPES = {
  plate: { kit: [32, 18], classes: ['warden'] },
  mail: { kit: [30, 16], classes: ['wayfinder'] },
  leather: { kit: [20, 11], classes: ['inkblade'] },
  cloth: { kit: [10, 5], classes: ['mender', 'scribe'] },
};
export const CLASS_GEAR = {
  warden: { armor: 'plate', weapons: ['sword', 'shield'], main: 'str' },
  mender: { armor: 'cloth', weapons: ['rod', 'bell'], main: 'int' },
  scribe: { armor: 'cloth', weapons: ['quill', 'book'], main: 'int' },
  wayfinder: { armor: 'mail', weapons: ['bow'], main: 'agi' },
  inkblade: { armor: 'leather', weapons: ['dagger'], main: 'agi' },
};
export const SLOT_SHARE = { chest: 0.30, legs: 0.22, head: 0.18, feet: 0.16, hands: 0.14 };
const SLOT_VALUE = { two: 1.8, main: 1.5, chest: 1.2, off: 1.0, head: 1.0, legs: 1.0, feet: 0.8, hands: 0.8, trinket: 0.8 };

// PROGRESSION 4.7 affixes. values[tier - 1] = [min, max]; tier by ilvl: 1-3 T1, 4-6 T2, 7-9 T3, 10-12 T4, 13-20 T5, and
// for the cap 30 gear tier 21-23 T6, 24-26 T7, 27-30 T8 (16 to 20 stay T5 so no live item changes), and for cap 35
// (stage 1, the Millrace) 31-35 T9, one slow step past T8, and for cap 40 (stage 2, the Terrace and the Stacks) 36-40
// T10, one slow step past T9, and for cap 45 (stage 3, Lampfall and the Lampblack Mine) 41-45 T11, one slow step past T10,
// and for cap 50 (stage 4, the Far Margin) 46-50 T12, one slow step past T11.
const ARMOR_SLOTS = ['head', 'chest', 'legs', 'feet', 'hands'];
export const AFFIXES = {
  // combat: what the affix does in a fight (polish 2026-11-22, src/sim/affixes.js). dps: added to that weapon's damage per
  // second (its swing grows by value x speed); leech: `per` of the damage you deal a point comes back as health; onHit: a
  // direct hit has `chance` to deal value x `per` more damage of `school` (no crit, no further procs)
  gleaming: { kind: 'prefix', name: 'Gleaming', stat: 'dps', combat: { kind: 'dps' }, slots: ['main', 'two'], values: [[0.4, 0.4], [0.8, 0.8], [1.2, 1.2], [1.6, 1.6], [2.0, 2.0], [2.4, 2.4], [2.8, 2.8], [3.2, 3.2], [3.6, 3.6], [4.0, 4.0], [4.4, 4.4], [4.8, 4.8]] },
  keen: { kind: 'prefix', name: 'Keen', stat: 'crit', slots: ['main', 'two', 'hands'], values: [[1, 1], [1, 1], [2, 2], [2, 2], [3, 3], [3, 3], [4, 4], [4, 4], [5, 5], [5, 5], [6, 6], [6, 6]] },
  mighty: { kind: 'prefix', name: 'Mighty', stat: 'str', slots: ['main', 'two', 'off', ...ARMOR_SLOTS], values: [[1, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12]] },
  nimble: { kind: 'prefix', name: 'Nimble', stat: 'agi', slots: ['main', 'two', 'off', ...ARMOR_SLOTS], values: [[1, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12]] },
  runed: { kind: 'prefix', name: 'Runed', stat: 'int', slots: ['head', 'chest', 'legs', 'main', 'off', 'trinket'], values: [[1, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12]] },
  vital: { kind: 'prefix', name: 'Vital', stat: 'sta', slots: [...ARMOR_SLOTS, 'trinket'], values: [[1, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12]] },
  sturdy: { kind: 'prefix', name: 'Sturdy', stat: 'armorPct', slots: ARMOR_SLOTS, values: [[10, 10], [15, 15], [20, 20], [25, 25], [30, 30], [35, 35], [40, 40], [45, 45], [50, 50], [55, 55], [60, 60], [65, 65]] },
  fleet: { kind: 'prefix', name: 'Fleet', stat: 'speed', slots: ['feet'], values: [[2, 2], [2, 2], [3, 3], [3, 3], [4, 4], [4, 4], [5, 5], [5, 5], [6, 6], [6, 6], [7, 7], [7, 7]] },
  of_the_bear: { kind: 'suffix', name: 'of the Bear', stat: 'sta', slots: [...ARMOR_SLOTS, 'off'], values: [[1, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12]] },
  of_the_lantern: { kind: 'suffix', name: 'of the Lantern', stat: 'spi', slots: ['head', 'chest', 'trinket', 'off'], values: [[1, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12]] },
  of_echoes: { kind: 'suffix', name: 'of Echoes', stat: 'mana', slots: ['head', 'off', 'trinket'], values: [[10, 10], [15, 15], [20, 20], [30, 30], [40, 40], [50, 50], [60, 60], [70, 70], [80, 80], [90, 90], [100, 100], [110, 110]] },
  of_mending: { kind: 'suffix', name: 'of Mending', stat: 'sp', slots: ['main', 'off', 'trinket'], values: [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8], [9, 9], [10, 10], [11, 11], [12, 12]] },
  of_leeching: { kind: 'suffix', name: 'of Leeching', stat: 'leech', combat: { kind: 'leech', per: 0.01 }, slots: ['main', 'two'], values: [[2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8], [9, 9], [10, 10], [11, 11], [12, 12], [13, 13]] },
  of_embers: { kind: 'suffix', name: 'of Embers', stat: 'fireOnHit', combat: { kind: 'onHit', chance: 0.25, per: 4, school: 'fire', ability: 'affix_embers' }, slots: ['main', 'two'], values: [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8], [9, 9], [10, 10], [11, 11], [12, 12]] },
  // resistances (src/data/resist.js): percentage points of that school's damage shrugged off on average
  of_inkward: { kind: 'suffix', name: 'of Inkward', stat: 'resInk', slots: [...ARMOR_SLOTS, 'off', 'trinket'], values: [[2, 3], [3, 4], [4, 6], [5, 7], [6, 8], [7, 9], [8, 10], [9, 11], [10, 12], [11, 13], [12, 14], [13, 15]] },
  of_shadeward: { kind: 'suffix', name: 'of Shadeward', stat: 'resShadow', slots: [...ARMOR_SLOTS, 'off', 'trinket'], values: [[2, 3], [3, 4], [4, 6], [5, 7], [6, 8], [7, 9], [8, 10], [9, 11], [10, 12], [11, 13], [12, 14], [13, 15]] },
  of_lampward: { kind: 'suffix', name: 'of Lampward', stat: 'resLight', slots: [...ARMOR_SLOTS, 'off', 'trinket'], values: [[2, 3], [3, 4], [4, 6], [5, 7], [6, 8], [7, 9], [8, 10], [9, 11], [10, 12], [11, 13], [12, 14], [13, 15]] },
  of_warding: { kind: 'suffix', name: 'of Warding', stat: 'resAll', slots: ['chest', 'off', 'trinket'], values: [[1, 1], [1, 2], [2, 2], [2, 3], [3, 4], [3, 4], [4, 5], [4, 5], [5, 5], [5, 6], [6, 6], [6, 7]] },
};
export const AFFIX_TIER_TOP = Object.freeze([3, 6, 9, 12, 20, 23, 26, 30, 35, 40, 45, 50]);
export const affixTier = (ilvl) => { const i = AFFIX_TIER_TOP.findIndex((top) => ilvl <= top); return i < 0 ? AFFIX_TIER_TOP.length : i + 1; };

// ---------------------------------------------------------------- formulas (PROGRESSION 4.2 to 4.8)
export const reqLevel = (ilvl) => Math.max(1, ilvl - 2);
export function weaponDamage(type, ilvl) {
  const w = WEAPON_TYPES[type];
  if (!w || !w.speed) return null;
  const dps = (2.2 + 0.85 * ilvl) * w.mult;
  const mean = dps * w.speed;
  return { damage: [Math.max(1, Math.round(mean * 0.8)), Math.max(2, Math.round(mean * 1.2))], speed: w.speed, dps: Math.round(dps * 10) / 10 };
}
export function armorValue(armorType, slot, ilvl) {
  if (slot === 'off') return 8 + 4 * ilvl;                                   // a shield
  const a = ARMOR_TYPES[armorType];
  if (!a || !SLOT_SHARE[slot]) return 0;
  return Math.round((a.kit[0] + a.kit[1] * ilvl) * SLOT_SHARE[slot]);
}
export function itemValue(ilvl, slot, rarity = 'common') {
  return Math.max(1, Math.round((2 + 1.5 * ilvl) * (SLOT_VALUE[slot] || 1) * (RARITY[rarity] ? RARITY[rarity].sellMult : 1)));
}

// ---------------------------------------------------------------- builders
export const ITEMS = {};
const add = (it) => { ITEMS[it.id] = Object.freeze({ icon: it.id, stack: 1, classes: null, use: null, bagSlots: 0, stats: {}, ...it }); };

/** One gear item: slot, type (weapon type, armor type, 'class', or a list), ilvl, rarity, fixed stats. */
function gear(id, name, slot, type, ilvl, rarity, stats = {}, extra = {}) {
  const isWeapon = slot === 'main' || slot === 'two' || slot === 'off';
  const it = { id, name, rarity, kind: isWeapon ? 'weapon' : 'armor', slot, level: ilvl, reqLevel: reqLevel(ilvl), stats, value: itemValue(ilvl, slot, rarity), ...extra };
  if (slot === 'trinket') { it.kind = 'armor'; it.weaponType = null; it.armorType = null; it.armor = 0; }
  else if (isWeapon) {
    it.weaponType = type;
    const t = Array.isArray(type) ? type[0] : type;
    const wd = weaponDamage(t, ilvl);
    if (wd) Object.assign(it, { damage: wd.damage, speed: wd.speed });
    it.armor = t === 'shield' ? armorValue(null, 'off', ilvl) : 0;
    it.classes = [...new Set((Array.isArray(type) ? type : [type]).flatMap((x) => WEAPON_TYPES[x].classes))];
  } else {
    it.armorType = type;
    it.armor = type === 'class' || Array.isArray(type) ? null : armorValue(type, slot, ilvl);   // null: resolved per class
    if (type !== 'class' && !extra.classes) it.classes = [...new Set((Array.isArray(type) ? type : [type]).flatMap((x) => ARMOR_TYPES[x].classes))];
  }
  add(it);
}

// Base gear for random drops and vendors (ilvl comes with the instance; the template is ilvl 1).
const BASE_ARMOR_NAMES = {
  plate: { head: 'Helm', chest: 'Breastplate', legs: 'Greaves', feet: 'Sabatons', hands: 'Gauntlets' },
  mail: { head: 'Coif', chest: 'Hauberk', legs: 'Chausses', feet: 'Mail Boots', hands: 'Mail Mitts' },
  leather: { head: 'Leather Cap', chest: 'Jerkin', legs: 'Breeches', feet: 'Soft Boots', hands: 'Leather Gloves' },
  cloth: { head: 'Hood', chest: 'Robe', legs: 'Trousers', feet: 'Slippers', hands: 'Cloth Gloves' },
};
for (const [a, names] of Object.entries(BASE_ARMOR_NAMES)) for (const [slot, name] of Object.entries(names)) gear(`gear_${a}_${slot}`, name, slot, a, 1, 'common', {}, { base: true });
for (const [t, w] of Object.entries(WEAPON_TYPES)) gear(`gear_${t}`, w.name, w.slot, t, 1, 'common', {}, { base: true });
gear('gear_trinket', 'Charm', 'trinket', null, 1, 'common', {}, { base: true });
export const BASE_GEAR = Object.keys(ITEMS).filter((k) => ITEMS[k].base);

// Starting gear (CLASSES 7 startGear).
gear('gate_sword', 'Gate Sword', 'main', 'sword', 1, 'common');
gear('plank_shield', 'Plank Shield', 'off', 'shield', 1, 'common');
gear('padded_jerkin', 'Padded Jerkin', 'chest', 'plate', 1, 'common');
gear('willow_rod', 'Willow Rod', 'main', 'rod', 1, 'common');
gear('tin_hand_bell', 'Tin Hand Bell', 'off', 'bell', 1, 'common');
gear('plain_robe', 'Plain Robe', 'chest', 'cloth', 1, 'common');
gear('goose_quill', 'Goose Quill', 'main', 'quill', 1, 'common');
gear('blank_daybook', 'Blank Daybook', 'off', 'book', 1, 'common');
gear('ash_shortbow', 'Ash Shortbow', 'two', 'bow', 1, 'common');
gear('ring_jerkin', 'Ring Jerkin', 'chest', 'mail', 1, 'common');
gear('paring_dagger', 'Paring Dagger', 'main', 'dagger', 1, 'common');
gear('scuffed_leathers', 'Scuffed Leathers', 'chest', 'leather', 1, 'common');

// Quest rewards (ZONES_QUESTS 5.1 said ilvl = quest level + 1; magic, rare for q23 and q24). Fix pass 1 (critique 13):
// ilvl = quest level, so every reward can be worn the moment the quest is handed in (reqLevel = ilvl - 2 <= the quest's
// minimum level); qa/world/quests.test.mjs checks it.
const Q = (lvl) => lvl;
const R = [
  // [id, name, slot, type, questLevel, stats, rarity]
  ['flour_dusted_gloves', 'Flour-Dusted Gloves', 'hands', 'class', 1, { sta: 1 }],
  ['bakers_charm', "Baker's Charm", 'trinket', null, 1, { sta: 1 }],
  ['cobbs_old_boots', "Cobb's Old Boots", 'feet', 'class', 2, { sta: 1 }],
  ['penny_s_lucky_button', "Penny's Lucky Button", 'trinket', null, 2, { spi: 1 }],
  ['gate_guard_shield', 'Gate Guard Shield', 'off', 'shield', 3, { sta: 2 }],
  ['guardhouse_bow', 'Guardhouse Bow', 'two', 'bow', 3, { agi: 1 }],
  ['watch_rod', 'Watch Rod', 'main', 'rod', 3, { int: 1 }],
  ['mira_s_spare_quill', "Mira's Spare Quill", 'main', 'quill', 3, { int: 1, spi: 1 }],
  ['copying_gloves', 'Copying Gloves', 'hands', 'class', 3, { main: 1 }],
  ['scribes_satchel_strap', "Scribe's Satchel Strap", 'chest', 'class', 4, { sta: 2 }],
  ['ink_stained_charm', 'Ink-Stained Charm', 'trinket', null, 4, { sp: 1 }],
  ['ferrymenders_coat', "Ferrymender's Coat", 'chest', 'class', 5, { sta: 2, main: 1 }],
  ['rope_singer_charm', 'Rope-Singer Charm', 'trinket', null, 5, { spi: 2 }],
  ['garricks_gate_sword', "Garrick's Gate Sword", 'main', 'sword', 5, { str: 1 }],
  ['garricks_twin_knives', "Garrick's Twin Knives", 'main', 'dagger', 5, { agi: 1 }],
  ['garricks_ash_bow', "Garrick's Ash Bow", 'two', 'bow', 5, { agi: 1 }],
  ['garricks_iron_rod', "Garrick's Iron Rod", 'main', ['rod', 'quill'], 5, { int: 1 }],
  ['hemmed_mantle_cloak', 'Hemmed Mantle', 'legs', 'class', 6, { sta: 2, main: 1 }],
  ['drovers_leggings', "Drover's Leggings", 'legs', ['mail', 'leather'], 7, { sta: 2, main: 1 }],
  ['fold_gate_greaves', 'Fold-Gate Greaves', 'legs', 'plate', 7, { sta: 2, str: 1 }],
  ['shepherds_wrap', "Shepherd's Wrap", 'legs', 'cloth', 7, { sta: 2, int: 1 }],
  ['old_fold_helm', 'Old Fold Helm', 'head', 'class', 7, { main: 2 }],
  ['hawthorn_charm', 'Hawthorn Charm', 'trinket', null, 7, { sta: 2 }],
  ['scarecrow_gloves', 'Scarecrow Gloves', 'hands', 'class', 8, { main: 2, sta: 1 }],
  ['crow_feather_charm', 'Crow Feather Charm', 'trinket', null, 8, { crit: 1 }],
  ['ring_stone_boots', 'Ring-Stone Boots', 'feet', 'class', 8, { sta: 2, speed: 2 }],
  ['shade_ward_bell', 'Shade-Ward Bell', 'off', 'bell', 8, { int: 2, mana: 10 }],
  ['chilled_buckler', 'Chilled Buckler', 'off', 'shield', 8, { sta: 2 }],
  ['rubbing_cloth_robe', 'Rubbing-Cloth Robe', 'chest', 'cloth', 9, { int: 2, sta: 1 }],
  ['stonewright_hauberk', 'Stonewright Hauberk', 'chest', 'mail', 9, { agi: 2, sta: 1 }],
  ['fold_leather_vest', 'Fold Leather Vest', 'chest', 'leather', 9, { agi: 2, sta: 1 }],
  ['kept_plate', 'Kept Plate', 'chest', 'plate', 9, { str: 2, sta: 1 }],
  ['chime_walkers_boots', "Chime-Walker's Boots", 'feet', 'class', 10, { sta: 3, speed: 3 }],
  ['heather_charm', 'Heather Charm', 'trinket', null, 10, { spi: 2, mana: 20 }],
  ['mistcutter', 'Mistcutter', 'main', 'sword', 11, { str: 2, sta: 1 }],
  ['mist_fang', 'Mist Fang', 'main', 'dagger', 11, { agi: 2, sta: 1 }],
  ['moor_longbow', 'Moor Longbow', 'two', 'bow', 11, { agi: 2, sta: 1 }],
  ['chime_rod', 'Chime Rod', 'main', 'rod', 11, { int: 2, spi: 1 }],
  ['tarn_quill', 'Tarn Quill', 'main', 'quill', 11, { int: 2, sta: 1 }],
  ['peat_cutters_gauntlets', "Peat-Cutter's Gauntlets", 'hands', 'class', 11, { main: 3 }],
  ['turf_stack_shield', 'Turf-Stack Shield', 'off', 'shield', 11, { sta: 3 }],
  ['heath_book', 'Heath Book', 'off', 'book', 11, { int: 3 }],
  ['reed_wraps', 'Reed Wraps', 'legs', 'class', 12, { sta: 3, main: 2 }],
  ['wet_page_charm', 'Wet Page Charm', 'trinket', null, 12, { sp: 3 }],
  ['watch_iron_helm', 'Watch-Iron Helm', 'head', ['plate', 'mail'], 13, { sta: 2, main: 2 }],
  ['tower_hood', 'Tower Hood', 'head', ['leather', 'cloth'], 13, { sta: 2, main: 2 }],
  ['kept_charm', 'Kept Charm', 'trinket', null, 13, { sta: 3, spi: 2 }],
  ['long_watch_blade', 'Long Watch Blade', 'main', 'sword', 14, { str: 3, sta: 3 }, 'rare'],
  ['lampglass_knives', 'Lampglass Knives', 'main', 'dagger', 14, { agi: 3, sta: 3 }, 'rare'],
  ['watchtower_bow', 'Watchtower Bow', 'two', 'bow', 14, { agi: 3, sta: 3 }, 'rare'],
  ['lantern_rod', 'Lantern Rod', 'main', 'rod', 14, { int: 3, spi: 3 }, 'rare'],
  ['last_order_quill', 'Last Order Quill', 'main', 'quill', 14, { int: 3, sta: 3 }, 'rare'],
  ['register_ribbon', 'Register Ribbon', 'trinket', null, 14, { sta: 4, main: 3 }, 'rare'],
];
for (const [id, name, slot, type, ql, stats, rarity] of R) gear(id, name, slot, type, Q(ql), rarity || 'magic', stats, { reward: true });

// The elite's own drop table (gear, magic 70 / rare 30 from the base set): see MOBS.sentinel_long_watch.loot.
// ---------------------------------------------------------------- dungeons and caves (src/data/dungeons.js, 2026-11-22)
// Named drops: `dungeon` names where it drops. Bosses give the killer one piece their class can use (src/sim/dungeons.js):
// a lesser boss a magic (blue) piece, a last boss an epic (purple, RARITY; was a gold rare before 2026-11-22), and
// 1 in 10 a legendary (bad-luck boost +0.5% a miss, BUILDS_2 6.8). ilvl = the dungeon's top level. A legendary carries a
// power (src/data/legendary_powers.js): `power` on the item, its tooltip line in `text`.
const D = [
  // [id, name, slot, type, ilvl, stats, rarity, dungeon]
  // the Wethers' Barrow (10 to 12)
  ['bellwether_clapper', "Bellwether's Clapper", 'main', ['rod', 'quill'], 11, { int: 3, spi: 1 }, 'magic', 'barrow'],
  ['wether_horn_buckler', 'Wether-Horn Buckler', 'off', 'shield', 11, { sta: 3, str: 1 }, 'magic', 'barrow'],
  ['notched_tally_knife', 'Notched Tally Knife', 'main', 'dagger', 11, { agi: 2, crit: 1 }, 'magic', 'barrow'],
  ['barrowfold_bow', 'Barrowfold Bow', 'two', 'bow', 11, { agi: 3, sta: 1 }, 'magic', 'barrow'],
  ['tally_wifes_hood', "Tally-Wife's Hood", 'head', 'class', 11, { main: 2, sta: 2 }, 'magic', 'barrow'],
  ['reeves_counting_coat', "Reeve's Counting Coat", 'chest', 'class', 12, { main: 3, sta: 4 }, 'epic', 'barrow'],
  ['uncounted_ledger', 'Ledger of the Uncounted', 'trinket', null, 12, { main: 3, sta: 3, crit: 1 }, 'epic', 'barrow'],
  ['reeves_tally_ring', "Reeve's Tally Ring", 'trinket', null, 12, { main: 5, sta: 5, crit: 2 }, 'legendary', 'barrow', 'reeves_count'],
  ['bellwethers_last_toll', "Bellwether's Last Toll", 'head', 'class', 12, { main: 5, sta: 5 }, 'legendary', 'barrow', 'last_toll'],
  // the Watchtower (18 to 20)
  ['wickglass_rod', 'Wickglass Rod', 'main', ['rod', 'quill'], 19, { int: 5, spi: 2 }, 'magic', 'watchtower'],
  ['stair_captains_shield', "Stair Captain's Shield", 'off', 'shield', 19, { sta: 5, str: 2 }, 'magic', 'watchtower'],
  ['lampblack_knives', 'Lampblack Knives', 'main', 'dagger', 19, { agi: 4, crit: 1 }, 'magic', 'watchtower'],
  ['sightline_bow', 'Sightline Bow', 'two', 'bow', 19, { agi: 5, sta: 2 }, 'magic', 'watchtower'],
  ['watchmans_mantle', "Watchman's Mantle", 'legs', 'class', 19, { main: 3, sta: 4 }, 'magic', 'watchtower'],
  ['long_watch_greathelm', 'Greathelm of the Long Watch', 'head', 'class', 20, { main: 4, sta: 5 }, 'epic', 'watchtower'],
  ['last_lamp_charm', 'Charm of the Last Lamp', 'trinket', null, 20, { main: 4, sta: 4, crit: 1 }, 'epic', 'watchtower'],
  ['unsleeping_eye', 'The Unsleeping Eye', 'trinket', null, 20, { main: 7, sta: 7, crit: 2 }, 'legendary', 'watchtower', 'never_blinks'],
  ['last_wick_mantle', 'Mantle of the Last Wick', 'legs', 'class', 20, { main: 7, sta: 7 }, 'legendary', 'watchtower', 'last_wick'],
  // the caves: the named foe drops one of its cave's two (the one your class can use, or either)
  ['mudges_tusk_charm', "Mudge's Tusk Charm", 'trinket', null, 6, { sta: 2, main: 1 }, 'magic', 'rootcellar'],
  ['rootcellar_boots', 'Rootcellar Boots', 'feet', 'class', 6, { sta: 2, main: 1 }, 'magic', 'rootcellar'],
  ['smugglers_lantern_hook', "Smuggler's Lantern Hook", 'trinket', null, 9, { main: 2, sta: 2 }, 'magic', 'smugglers_cut'],
  ['cutpurse_gloves', 'Cutpurse Gloves', 'hands', 'class', 9, { main: 2, sta: 1 }, 'magic', 'smugglers_cut'],
  ['tarnwater_band', 'Tarnwater Band', 'trinket', null, 16, { main: 3, sta: 3 }, 'magic', 'tarn_hollow'],
  ['mistwalker_boots', 'Mistwalker Boots', 'feet', 'class', 16, { main: 3, sta: 3, speed: 3 }, 'magic', 'tarn_hollow'],
  ['hollowfangs_mistwalkers', "Hollowfang's Mistwalkers", 'feet', 'class', 16, { main: 6, sta: 6, speed: 4 }, 'legendary', 'tarn_hollow', 'mistwalk'],
];
const withPower = (pid) => (pid && LEGENDARY_POWERS[pid] ? { power: LEGENDARY_POWERS[pid], text: LEGENDARY_POWERS[pid].text } : {});
for (const [id, name, slot, type, ilvl, stats, rarity, dungeon, power] of [...D, ...DEEP_GEAR]) gear(id, name, slot, type, ilvl, rarity, stats, { dungeon, ...withPower(power) });
// skill legendaries (BUILDS_2 6.3, 2026-11-26): one per class, each changes a signature skill (SKILL_POWERS modAbility,
// src/sim/data.js). Class-only; they share their dungeon's legendary roll and join the random pool (src/sim/legend_drops.js).
for (const [id, name, slot, type, ilvl, stats, dungeon, pid] of SKILL_LEGENDARIES) {
  const pw = SKILL_POWERS[pid];
  gear(id, name, slot, type, ilvl, 'legendary', stats, { dungeon, classes: [pw.cls], power: pw, text: pw.text, skillPower: true });
}
// the cap 30 gear tier's named world drops by level band (src/data/gear_tier3.js, DROP_RULES.named)
for (const b of BAND_DROPS) for (const [id, name, slot, type, ilvl, stats] of b.rows) gear(id, name, slot, type, ilvl, b.rarity, stats, { band: [b.from, b.to] });
// wave 10 dloot: the Retold legendaries (src/data/dloot.js), one per class, from the Deep Halls' last boss (dungeons.js `retold`)
for (const r of Object.values(RETOLD)) gear(r.id, r.name, r.slot, r.type, r.ilvl, 'legendary', r.stats, { dungeon: 'barrow_deep', retold: true, classes: [r.cls], power: r.power, text: r.power.text });

// The Watchtower sets (BUILDS_2 6.7 and phase 9: sets from dungeon bosses): one per class, three pieces, one from each
// boss (the Wickwright the head, the Captain of the Stair the legs, the Sentinel the chest). Rarity 'set'. The bonus at 2
// and 3 pieces leans on one Builds 2 track (`track`; the tooltip names it). src/sim/data.js adds the bonus mods to the
// hero's talent mods while the pieces are worn (CONTRACTS, Dungeons and caves).
// Sets lane (cap 40 stage 2, PLAN_cap50 6.5 and BUILDS_2 6.5): each set gains hands and feet (ilvl 38) and a 5-piece
// bonus that changes how the track's own skill plays. The hands and feet drop in the Sealed Stacks (the Shelver the
// hands, the Blotter the feet) and now and then from the Pruner on Keepers' Terrace; the Underreader drops the head,
// legs or chest again at ilvl 40 (src/data/dungeons.js sealed_stacks `setSlot`), so a hero at 40 can wear all five at
// level. A set piece rolled above its own item level carries stats for that level (src/sim/loot.js resolveItem).
export const SETS = {
  set_watch_captain: { id: 'set_watch_captain', name: "Watch-Captain's Plate", cls: 'warden', track: 'oathblade', armor: 'plate', tier: 'watchtower',
    pieces: { head: ['watchcaptain_helm', "Watch-Captain's Helm"], legs: ['watchcaptain_greaves', "Watch-Captain's Greaves"], chest: ['watchcaptain_breastplate', "Watch-Captain's Breastplate"],
      hands: ['watchcaptain_gauntlets', "Watch-Captain's Gauntlets"], feet: ['watchcaptain_sabatons', "Watch-Captain's Sabatons"] },
    bonus: { 2: { text: 'Damage +5%.', mods: [{ stat: 'damageDone', mul: 1.05 }] },
      3: { text: 'Strike and Shield Bash deal 15% more damage.', mods: [{ stat: 'damageDone', mul: 1.15, ability: ['warden_strike', 'warden_shield_bash'] }] },
      5: { text: 'A critical Strike gives back 10 Resolve.',
        procs: [{ on: 'crit', ability: 'warden_strike', direct: true, effects: [{ type: 'resource', to: 'self', kind: 'resolve', amount: 10 }] }] } } },
  set_lamp_keeper: { id: 'set_lamp_keeper', name: "Lamp-Keeper's Vestments", cls: 'mender', track: 'tide', armor: 'cloth', tier: 'watchtower',
    pieces: { head: ['lampkeeper_hood', "Lamp-Keeper's Hood"], legs: ['lampkeeper_trousers', "Lamp-Keeper's Trousers"], chest: ['lampkeeper_robe', "Lamp-Keeper's Robe"],
      hands: ['lampkeeper_gloves', "Lamp-Keeper's Gloves"], feet: ['lampkeeper_slippers', "Lamp-Keeper's Slippers"] },
    bonus: { 2: { text: 'Healing +6%.', mods: [{ stat: 'healingDone', mul: 1.06 }] },
      3: { text: 'Mend heals 15% more and Kindle deals 10% more damage.', mods: [{ stat: 'healingDone', mul: 1.15, ability: 'mender_mend' }, { stat: 'damageDone', mul: 1.1, ability: 'mender_kindle' }] },
      5: { text: 'Each Kindle that hits heals your most hurt friend, or you, for 25% of the damage.',
        procs: [{ on: 'hit', ability: 'mender_kindle', direct: true, effects: [{ type: 'heal', to: 'lowest_ally', pctOfDamage: 0.25, canCrit: false, noThreat: true, ability: 'set_lamp_keeper_glow' }] }] } } },
  set_night_clerk: { id: 'set_night_clerk', name: "Night Clerk's Garb", cls: 'scribe', track: 'quill', armor: 'cloth', tier: 'watchtower',
    pieces: { head: ['nightclerk_hood', "Night Clerk's Hood"], legs: ['nightclerk_wraps', "Night Clerk's Wraps"], chest: ['nightclerk_robe', "Night Clerk's Robe"],
      hands: ['nightclerk_gloves', "Night Clerk's Gloves"], feet: ['nightclerk_slippers', "Night Clerk's Slippers"] },
    bonus: { 2: { text: 'Damage +5%.', mods: [{ stat: 'damageDone', mul: 1.05 }] },
      3: { text: 'Inkbolt deals 15% more damage.', mods: [{ stat: 'damageDone', mul: 1.15, ability: 'scribe_inkbolt' }] },
      5: { text: 'A critical Inkbolt gives back half its mana cost.',
        procs: [{ on: 'crit', ability: 'scribe_inkbolt', direct: true, effects: [{ type: 'resource', to: 'self', kind: 'mana', pctOfCost: 0.5 }] }] } } },
  set_ridgewatch: { id: 'set_ridgewatch', name: 'Ridgewatch Mail', cls: 'wayfinder', track: 'longshot', armor: 'mail', tier: 'watchtower',
    pieces: { head: ['ridgewatch_coif', 'Ridgewatch Coif'], legs: ['ridgewatch_chausses', 'Ridgewatch Chausses'], chest: ['ridgewatch_hauberk', 'Ridgewatch Hauberk'],
      hands: ['ridgewatch_gauntlets', 'Ridgewatch Gauntlets'], feet: ['ridgewatch_boots', 'Ridgewatch Boots'] },
    bonus: { 2: { text: 'Damage +5%.', mods: [{ stat: 'damageDone', mul: 1.05 }] },
      3: { text: 'Aimed Shot and Quick Shot deal 15% more damage.', mods: [{ stat: 'damageDone', mul: 1.15, ability: ['wayfinder_aimed_shot', 'wayfinder_quick_shot'] }] },
      5: { text: "A critical Quick Shot takes 2 s off Aimed Shot's cooldown.",
        procs: [{ on: 'crit', ability: 'wayfinder_quick_shot', direct: true, effects: [{ type: 'cooldown', to: 'self', ability: 'wayfinder_aimed_shot', reduce: 2 }] }] } } },
  set_lampblack: { id: 'set_lampblack', name: 'Lampblack Leathers', cls: 'inkblade', track: 'edge', armor: 'leather', tier: 'watchtower',
    pieces: { head: ['lampblack_cap', 'Lampblack Cap'], legs: ['lampblack_breeches', 'Lampblack Breeches'], chest: ['lampblack_jerkin', 'Lampblack Jerkin'],
      hands: ['lampblack_gloves', 'Lampblack Gloves'], feet: ['lampblack_boots', 'Lampblack Boots'] },
    bonus: { 2: { text: 'Damage +5%.', mods: [{ stat: 'damageDone', mul: 1.05 }] },
      3: { text: 'Nick and Spill deal 15% more damage.', mods: [{ stat: 'damageDone', mul: 1.15, ability: ['inkblade_nick', 'inkblade_spill'] }] },
      5: { text: 'A critical Nick adds a second Ink Mark.',
        procs: [{ on: 'crit', ability: 'inkblade_nick', direct: true, effects: [{ type: 'combo', to: 'target', add: 1 }] }] } } },
};
// the stage 2 hands and feet: ilvl 38, from the Sealed Stacks (the feet a little quicker, like the boots of this band)
export const SET_LATE_SLOTS = Object.freeze({ hands: { ilvl: 38, stats: { main: 7, sta: 7 } }, feet: { ilvl: 38, stats: { main: 6, sta: 7, speed: 2 } } });
for (const s of Object.values(SETS)) {
  for (const [slot, [id, name]] of Object.entries(s.pieces)) {
    const late = SET_LATE_SLOTS[slot];
    if (late) { gear(id, name, slot, s.armor, late.ilvl, 'set', { ...late.stats }, { dungeon: 'sealed_stacks', set: s.id, classes: [s.cls], forTrack: s.track }); continue; }
    const chest = slot === 'chest';
    gear(id, name, slot, s.armor, chest ? 20 : 19, 'set', { main: chest ? 4 : 3, sta: chest ? 5 : 4 }, { dungeon: 'watchtower', set: s.id, classes: [s.cls], forTrack: s.track });
  }
}

// Quest rewards for the dungeon and cave quests (src/data/dungeon_quests.js): three that roll to class, ilvl = the band's top
// (never more than the quest's minimum level + 2, so it can be worn at once)
const DQ = [
  ['cobbs_good_gloves', "Cobb's Good Gloves", 'hands', 'class', 6, { sta: 2, main: 1 }],
  ['sow_hide_leggings', 'Sow-Hide Leggings', 'legs', 'class', 6, { sta: 2, main: 1 }],
  ['turnip_charm', 'Turnip Charm', 'trinket', null, 6, { sta: 2, spi: 1 }],
  ['pells_spare_lamp', "Pell's Spare Lamp", 'trinket', null, 9, { main: 2, spi: 2 }],
  ['oilcloth_hood', 'Oilcloth Hood', 'head', 'class', 9, { sta: 2, main: 2 }],
  ['wick_trimmers_gloves', "Wick-Trimmer's Gloves", 'hands', 'class', 9, { main: 2, sta: 1 }],
  ['brindles_second_best_coat', "Brindle's Second-Best Coat", 'chest', 'class', 12, { main: 3, sta: 3 }],
  ['ring_count_helm', 'Ring-Count Helm', 'head', 'class', 12, { main: 3, sta: 2 }],
  ['thirteen_stone_charm', 'Thirteen-Stone Charm', 'trinket', null, 12, { main: 2, sta: 3 }],
  ['sorrels_peat_boots', "Sorrel's Peat Boots", 'feet', 'class', 16, { sta: 3, main: 2, speed: 2 }],
  ['drowned_shrine_charm', 'Drowned Shrine Charm', 'trinket', null, 16, { main: 3, spi: 2 }],
  ['reedwoven_mantle', 'Reedwoven Mantle', 'chest', 'class', 16, { main: 3, sta: 4 }],
  ['odos_chime_cord', "Odo's Chime-Cord", 'trinket', null, 19, { main: 4, sta: 3 }],
  ['stair_climbers_boots', "Stair-Climber's Boots", 'feet', 'class', 19, { sta: 4, main: 3, speed: 3 }],
  ['tower_guard_gauntlets', 'Tower Guard Gauntlets', 'hands', 'class', 19, { main: 4, sta: 3 }],
];
for (const [id, name, slot, type, ilvl, stats] of [...DQ, ...DEEP_REWARDS]) gear(id, name, slot, type, ilvl, 'magic', stats, { reward: true });

// ---------------------------------------------------------------- consumables, bags (PROGRESSION 6.2: price is the vendor's sell price)
const cons = (id, name, price, use, extra = {}) => add({ id, name, rarity: 'common', kind: 'consumable', slot: null, stack: 20, price, value: Math.max(1, Math.round(price / 4)), level: 1, reqLevel: 1, use, ...extra });
cons('potion', 'Potion', 4, { kind: 'heal_pct', amount: 0.3, cooldown: 60, group: 'potion' }, { text: 'Drink to heal 30% of your health at once, even mid-fight. One potion or ether a minute' });
cons('hi_potion', 'Hi-Potion', 18, { kind: 'heal_pct', amount: 0.5, cooldown: 60, group: 'potion' }, { reqLevel: 8, text: 'Drink to heal 50% of your health at once, even mid-fight. One potion or ether a minute' });
cons('ether', 'Ether', 6, { kind: 'mana_pct', amount: 0.3, cooldown: 60, group: 'potion' }, { text: 'Drink to restore 30% of your mana at once. For Menders and Scribes, the classes that cast with mana. One potion or ether a minute' });
cons('hi_ether', 'Hi-Ether', 24, { kind: 'mana_pct', amount: 0.5, cooldown: 60, group: 'potion' }, { reqLevel: 8, text: 'Drink to restore 50% of your mana at once. For Menders and Scribes. One potion or ether a minute' });
cons('honey_roll', 'Honey Roll', 1, { kind: 'rest_food', amount: 0.1, cooldown: 0, group: 'food', needsSit: true }, { text: 'Sit and eat between fights: heals 10% of your health each second while you sit. Cheaper than a potion when you are not in a hurry' });
cons('antidote', 'Antidote', 3, { kind: 'dispel', dispel: ['poison'], cooldown: 0, group: 'antidote' }, { text: 'Cures poison at once. Keep a few for stinging and biting foes whose poison keeps hurting after the fight' });
const bag = (id, name, slots, price) => add({ id, name, rarity: 'common', kind: 'bag', slot: null, stack: 1, price, value: Math.round(price / 4), level: 1, reqLevel: 1, bagSlots: slots,
  text: `Adds ${slots} bag slots, so you carry more loot between trips to town. Equip it from your bags; you can wear up to 4 bags` });
bag('starter_satchel', 'Satchel', 12, 0);
bag('travel_satchel', 'Travel Satchel', 8, 40);
bag('drovers_pack', "Drover's Pack", 10, 120);
bag('loom_bag', 'Loom Bag', 12, 280);

// ---------------------------------------------------------------- quest items (kind 'quest', stack 20, no value)
const qi = (id, name, text) => add({ id, name, rarity: 'common', kind: 'quest', slot: null, stack: 20, value: 0, level: 1, reqLevel: 1, text });
qi('stray_hen', 'Stray Hen', 'One of Cobb\'s hens. She has opinions.');
qi('pells_crate', "Pell's Crate", 'LAMP OIL. LAMP OIL. Please do not open it.');
qi('quills_copy', "Quill's Copy", 'A soggy page in a careful hand. Every name on it twice.');
qi('thornback_hide', 'Thornback Hide', 'Tough, prickly, good for a grip.');
qi('fold_fleece', 'Fold Fleece', 'A tuft of clean wool, freely given. Mostly.');
qi('ink_soaked_hay', 'Ink-Soaked Hay', 'Hay gone black and wet with something like ink.');
qi('pocket_button', 'Pocket Button', 'A button with a family mark scratched on it.');
qi('stone_rubbing', 'Stone Rubbing', 'Charcoal on cloth: the faint shape of a name.');
qi('boar_tusk', 'Boar Tusk', 'Curved, yellow, and still a little angry.');
qi('chime_piece', 'Chime Piece', 'A length of tuned brass, warm from a lamp.');
// the bounty boards' gather bounties (src/data/bounties.js)
qi('thornback_fang', 'Thornback Fang', 'Long, hooked, and good for a rivet, Garrick says.');
qi('blot_ink_pot', 'Pot of Blot Ink', 'Black, thick, and it moves when you are not looking.');
qi('black_crow_quill', 'Black Crow Quill', 'A long quill from a gorse crow, glossy as wet ink.');
qi('barrow_candle', 'Barrow Candle Stub', 'A stub of candle that never quite goes out.');
qi('mist_wolf_tooth', 'Mist Wolf Tooth', 'Cold to the touch. It fogs a little in the hand.');
qi('boar_bristle', 'Boar Bristle', 'Stiff as wire. The best brush there is for peat.');
// dungeons and caves (src/data/dungeon_quests.js)
qi('cellar_door_key', 'Cellar Door Key', 'A big iron key on a loop of string. Old Mother Mudge wore it like a necklace.');
qi('stolen_oil_flask', 'Flask of Lantern Oil', "One of Pell's flasks. It smells of the cave, but the oil is good.");
qi('shrine_bell_shard', 'Shrine Bell Shard', 'A green piece of an old bronze bell. It still hums a little.');
qi('odos_chime_word', "Odo's Chime Word", 'A note in Odo\'s hand, folded twice, for Elder Mael.');

// ---------------------------------------------------------------- junk (sell to any vendor; value 1 + the dropper's level)
const junk = (id, name, value) => add({ id, name, rarity: 'common', kind: 'junk', slot: null, stack: 20, value, level: 1, reqLevel: 1 });
junk('slime_ink', 'Slime Ink', 2); junk('scarab_shell', 'Scarab Shell', 3); junk('wolf_pelt', 'Briar Pelt', 5);
junk('thorny_pelt', 'Thorny Pelt', 7); junk('blot_residue', 'Blot Residue', 7); junk('tangled_wool', 'Tangled Wool', 8);
junk('crow_feather', 'Crow Feather', 9); junk('grave_dust', 'Grave Dust', 10); junk('mist_pelt', 'Mist Pelt', 12);
junk('boar_hide', 'Boar Hide', 13); junk('torn_page', 'Torn Page', 14); junk('ink_wisp', 'Ink Wisp', 14);
junk('lamp_glass', 'Lamp Glass', 15); junk('moor_scarab_shell', 'Moor Scarab Shell', 12);

// ---------------------------------------------------------------- glyphs (kind 'glyph': the glyph pouch, src/data/storage.js)
for (const g of glyphItems()) add(g);

// ---------------------------------------------------------------- icons (assets/icons/items16.json frame ids, the art lane)
const ICONS = new Set(['potion', 'hi_potion', 'ether', 'hi_ether', 'antidote', 'honey_roll', 'travel_satchel', 'drovers_pack', 'loom_bag',
  'slime_ink', 'stray_hen', 'pells_crate', 'quills_copy', 'thornback_hide', 'fold_fleece', 'ink_soaked_hay', 'pocket_button', 'boar_tusk',
  'chime_piece', 'odos_chime_word']);
/** Icon for an item as worn by an armor type (armorType 'class' or a list is resolved by loot.js resolveItem). */
export function iconFor(it, armorType = null) {
  if (ICONS.has(it.id)) return it.id;
  if (it.kind === 'weapon') { const w = Array.isArray(it.weaponType) ? it.weaponType[0] : it.weaponType; return `weapon_${w}`; }
  if (it.kind === 'armor') {
    if (it.slot === 'trinket') return 'armor_trinket';
    const a = armorType || (typeof it.armorType === 'string' && it.armorType !== 'class' ? it.armorType : Array.isArray(it.armorType) ? it.armorType[0] : 'cloth');
    return `armor_${it.slot}_${a}`;
  }
  if (it.kind === 'bag') return 'travel_satchel';
  if (it.id === 'stone_rubbing') return 'quills_copy';
  if (it.kind === 'junk' || it.kind === 'quest') return 'slime_ink';
  if (it.kind === 'glyph') return 'icon_magic';      // the HUD draws a letter stone (PLACEHOLDER art)
  return 'gold';
}
for (const id of Object.keys(ITEMS)) ITEMS[id] = Object.freeze({ ...ITEMS[id], icon: iconFor(ITEMS[id]) });

export const ITEM_IDS = Object.keys(ITEMS);
