// Professions, the Keeper rank (lane s3sys, stage 3 cap 45; D:/LQOnline/stage3/BRIEF_cap45_lampfall.md section 4, Scott's
// 24 h default applied 2026-11-29; docs/handoff/PLAN_cap50.md 7): skill 225 to 300 in one rank, Keeper, that trains at
// hero level 45 for 2,000 gold. Plain data only, in the professions3.js shapes; src/data/professions.js merges it with the
// same item, gear and recipe builders. The rules are unchanged (src/sim/professions.js).
//
//   nodes    Lampfall (levels 41 to 45): Lampstone Seams (Mining) and Wickreed Beds (Herbalism), skill 225, the brief's
//            ids lampstone_seam and wickreed_bed (the plan's "tier 7" for the 35 to 45 band; Keepers' Terrace was its thin
//            first half, so the materials here carry tier 8, one past the Terrace's). DATA ONLY: lane s3zone places them
//            in Lampfall. Until a pool exists they stay out of professions.js NODE_KINDS (NODE_KINDS4 below),
//            and so do the Smithing, Alchemy and Inscription rows that need their ore and herb (RECIPES4_NODES).
//   hides    Dusk Hound Hide from beasts of level 41 and up (Skinning 185, (41 - 4) x 5); Lampwick Cloth from Lampfall's
//            spirits, oozes and walkers (41 and up); Dusk Hound Haunch from its beasts.
//   gear     crafted blues ilvl 41 to 43: two stats, 13 points at 41 and 42, 14 at 43, so the top crafted piece is one
//            ilvl under the Lampblack Mine's rare (ilvl 44, brief section 2) and lighter.
//   Patterns the Wick-Eater (the Lampblack Mine's one boss) drops one per crafting profession (Smithing, Leatherwork,
//            Tailoring, Alchemy, Inscription), 0.2 a kill as the Weir Works' cave boss, with the mine's two materials
//            (Vat Iron, Lampblack). The gear yellows are ilvl 43, one under the mine's rares (44), and lighter (20 points
//            against 23 to 24). Lane s3follow, q_s3zone_wick_patterns (24 h default yes, 2026-11-30).
// Every name and line here is a DRAFT for Scott. No em dashes. Every number is a DRAFT for the bots to tune.

/** The new rank (professions.js RANKS gains it). */
export const RANKS4 = [{ id: 'keeper', name: 'Keeper', cap: 300, level: 45, gold: 2000 }];

// ---------------------------------------------------------------- materials: [id, name, tier, vendor value, art, text]
export const MATS4 = [
  ['lampstone_ore', 'Lampstone Ore', 8, 18, ['ore', '#8a7a58', '#ffe8a8'], 'Ore with a warm glint, as if a lamp sat in the rock. Found in Lampfall.'],
  ['lampstone_bar', 'Lampstone Bar', 8, 48, ['bar', '#9a8660', '#fff0c0'], 'Smelted from 2 Lampstone Ore.'],
  ['cairn_stone', 'Cairn Stone', 8, 9, ['stone', '#6a6a70', '#d8d8e0'], 'A flat stone of the kind the lamp cairns are built from.'],
  ['cairn_spar', 'Cairn Spar', 8, 80, ['gem', '#e0a040', '#fff8d0'], 'A rare clear stone from the lampstone seams. It holds light a long time.'],
  ['wickreed', 'Wickreed', 8, 18, ['herb', '#a08a50', '#fff0b0'], 'A highland reed with a pithy heart. The lamp folk dry it for wicks.'],
  ['dusk_hound_hide', 'Dusk Hound Hide', 8, 18, ['hide', '#4a4650', '#b8b0c8'], 'A short dark hide that drinks the light. From the Lampfall beasts.'],
  ['dusk_hound_leather', 'Dusk Hound Leather', 8, 48, ['bolt', '#4a4450', '#c0b8d0'], 'Cured from 2 Dusk Hound Hides.'],
  ['lampwick_cloth', 'Lampwick Cloth', 8, 18, ['cloth', '#c8b890', '#fff8e0'], 'Coarse wick cloth, sooty at one edge.'],
  ['lampwick_bolt', 'Bolt of Lampwick', 8, 48, ['bolt', '#d0c098', '#fffae8'], 'Woven from 2 Lampwick Cloth.'],
  ['wickreed_ink', 'Wickreed Ink', 8, 48, ['jar', '#5a4a20', '#f0d890'], 'A brown-gold ink from wickreed. It catches the light as it dries.'],
  ['dusk_hound_haunch', 'Dusk Hound Haunch', 8, 18, ['meat', '#6a3a3a', '#d8a0a0'], 'Dark, lean meat. Cook it well.'],
  // the Wick-Eater's materials (its Patterns need them; BOSS_DROPS4)
  ['vat_iron', 'Vat Iron', 8, 60, ['bar', '#3a3430', '#e0b070'], 'Iron from the soot vats under the Wick-Eater. Still warm.'],
  ['lampblack_soot', 'Lampblack', 8, 60, ['jar', '#141210', '#d8b060'], 'Soot from a lamp the Wick-Eater drank. The best ink there is starts here.'],
];

/** Consumables: potions, elixirs, flasks, a whetstone, an armor patch and scrolls. Built with professions.js's helpers. */
export function cons4({ aura, DMG, HP, MAIN }) {
  const out = [];
  const pot = (id, name, value, art, use, text, lvl) => out.push([id, name, value, art, { ...use, cooldown: 60, group: 'potion' }, text, lvl]);
  pot('wickreed_draught', 'Wickreed Draught', 36, ['potion', '#c09030', '#fff0b0'], { kind: 'heal_pct', amount: 0.75 }, 'Restores 75% of your health.', 41);
  pot('wickreed_ether', 'Wickreed Ether', 36, ['potion', '#3a5ac0', '#c8d8ff'], { kind: 'mana_pct', amount: 0.75 }, 'Restores 75% of your mana.', 41);
  pot('draught_of_the_lit_road', 'Draught of the Lit Road', 40, ['potion', '#d0a040', '#ffffff'], { kind: 'prof_restore', heal: 0.45, mana: 0.45 }, 'Restores 45% of your health and 45% of your mana.', 42);
  const elixir = (id, name, value, art, slot, label, dur, mods, text, lvl) => out.push([id, name, value, art,
    { kind: 'prof_aura', slot, aura: aura(`prof_${slot}`, label, id, dur, mods, { recalc: true }), cooldown: 1, group: 'elixir' }, text, lvl]);
  elixir('elixir_of_the_wick', 'Elixir of the Wick', 26, ['elixir', '#c08a30', '#fff0c0'], 'battle', 'The Wick', 1800, MAIN(14), 'Battle elixir: main stat +14 for 30 min.', 41);
  elixir('elixir_of_the_cairn', 'Elixir of the Cairn', 26, ['elixir', '#707080', '#e8e8f0'], 'guardian', 'The Cairn', 1800, HP(0.09, 0.11), 'Guardian elixir: health +9% and armor +11% for 30 min.', 42);
  const flask = (id, name, value, art, label, mods, text, lvl) => out.push([id, name, value, art,
    { kind: 'prof_aura', slot: 'flask', aura: aura('prof_flask', label, id, 3600, mods, { recalc: true }), cooldown: 1, group: 'elixir' },
    `Flask: ${text} for 1 hour. Stays through death. Replaces your elixirs.`, lvl]);
  flask('flask_of_the_lamp_road', 'Flask of the Lamp Road', 42, ['flask', '#e0b040', '#ffffff'], 'The Lamp Road', [...MAIN(15), ...HP(0.05)], 'main stat +15, health +5%', 43);
  flask('flask_of_stolen_light', 'Flask of Stolen Light', 46, ['flask', '#f0c050', '#ffffff'], 'Stolen Light', [...MAIN(16), ...HP(0.05)], 'main stat +16, health +5%', 44);   // the Wick-Eater's Pattern
  flask('flask_of_the_highland', 'Flask of the Highland', 40, ['flask', '#6a7a90', '#e0f0ff'], 'The Highland', HP(0.11, 0.13), 'health +11% and armor +13%', 43);
  out.push(['cairn_whetstone', 'Cairn Whetstone', 17, ['whet', '#6a6a70', '#fff8e0'], { kind: 'prof_aura', slot: 'whet', aura: aura('prof_whet', 'Sharpened', 'cairn_whetstone', 1800, [{ stat: 'weaponMul', mul: 1.09 }]), cooldown: 1, group: 'whet' },
    'Sharpen your weapon: weapon damage +9% for 30 min.', 41]);
  out.push(['dusk_hound_armor_patch', 'Dusk Hound Armor Patch', 24, ['patch', '#4a4450', '#f0e0c0'], { kind: 'prof_aura', slot: 'patch', aura: aura('prof_patch', 'Dusk Hound Armor Patch', 'dusk_hound_armor_patch', 1800, [{ stat: 'armor', mul: 1.18 }], { recalc: true }), cooldown: 1, group: 'patch' },
    'Stitch it to your armor: armor +18% for 30 min.', 41]);
  for (const [id, name, value, kind, k, lvl] of [['scroll_of_vigor_viii', 'Scroll of Vigor VIII', 32, 'hp', 0.17, 41], ['scroll_of_might_viii', 'Scroll of Might VIII', 32, 'dmg', 0.09, 42]]) {
    out.push([id, name, value, ['scroll', kind === 'hp' ? '#a8d0a0' : '#e0a080', '#fff8e0'],
      { kind: 'prof_aura', slot: 'scroll', aura: aura('prof_scroll', name, id, 1800, kind === 'hp' ? HP(k) : DMG(k), kind === 'hp' ? { recalc: true } : {}), cooldown: 1, group: 'scroll' },
      `Read it: ${kind === 'hp' ? 'health' : 'damage and healing'} +${Math.round(k * 100)}% for 30 min. One scroll at a time.`, lvl]);
  }
  return out;
}
/** Cooking food (the step 1 FOOD row): [id, name, value, [colour, light], rest, hp, dmg, reqLevel]. Well Fed stays 4
 *  points (professions.js fedTier, the 30 to 45 step). */
export const FOOD4 = [
  ['dusk_hound_skewers', 'Dusk Hound Skewers', 24, ['#6a3a3a', '#f0c090'], 0.29, 0.09, 0, 41],
  ['dusk_hound_roast', 'Dusk Hound Roast', 25, ['#7a4030', '#f0c0a0'], 0.29, 0.09, 0.05, 41],
  ['wickreed_broth', 'Wickreed Broth', 25, ['#a08a50', '#fff0c0'], 0.29, 0.09, 0.06, 41],
  ['highland_hotpot', 'Highland Hotpot', 26, ['#8a5a40', '#ffd8b0'], 0.3, 0.09, 0.06, 42],
  ['lamp_road_pie', 'Lamp Road Pie', 28, ['#c09050', '#fff0c0'], 0.3, 0.1, 0.06, 43],
  ['lamplighters_supper', 'Lamplighters\' Supper', 30, ['#d0a040', '#fff0c0'], 0.31, 0.1, 0.07, 43],
  ['cairn_feast', 'Cairn Feast', 32, ['#b08040', '#fff4d0'], 0.32, 0.1, 0.07, 44],
];
/** First Aid bandages (the step 1 row): [id, name, value, heal share over 6 s, reqLevel, colour] */
export const BANDAGES4 = [
  ['lampwick_bandage', 'Lampwick Bandage', 26, 0.72, 41, '#f0e8d0'], ['heavy_lampwick_bandage', 'Heavy Lampwick Bandage', 28, 0.76, 42, '#f8f0dc'],
  ['lampwick_dressing', 'Lampwick Dressing', 30, 0.8, 43, '#f0e0a0'], ['heavy_lampwick_dressing', 'Heavy Lampwick Dressing', 34, 0.84, 44, '#fff0c0'],
];
/** Bags: [id, name, slots, value, art, text] */
export const BAGS4 = [
  ['lampwick_pack', 'Lampwick Pack', 18, 220, ['bag', '#d0c098', '#ffffff'], 'A deep wick-cloth pack with a lamp hook on the strap.'],
];

// ---------------------------------------------------------------- recipes (the professions2.js row shape)
const LA = 'leather', MA = 'mail', CL = 'cloth';
const g = (id, name, slot, type, ilvl, rarity, stats) => ({ gear: [id, name, slot, type, ilvl, rarity, stats] });
/** The crafts whose Keeper rows need only hides, cloth, meat and vendor goods (merged now). */
export const RECIPES4 = {
  leatherwork: [
    ['cure_dusk_hound_leather', 'Cure Dusk Hound Leather', 225, 'dusk_hound_leather', [['dusk_hound_hide', 2], ['tanners_salt', 1]]],
    ['dusk_hound_armor_patch', 'Dusk Hound Armor Patch', 225, 'dusk_hound_armor_patch', [['dusk_hound_leather', 1]]],
    ['dusk_hound_gloves', 'Dusk Hound Gloves', 232, g('dusk_hound_gloves', 'Dusk Hound Gloves', 'hands', LA, 41, 'magic', { agi: 7, sta: 6 }), [['dusk_hound_leather', 8], ['fine_thread', 1]]],
    ['dusk_hound_scale_boots', 'Dusk Hound Scale Boots', 240, g('dusk_hound_scale_boots', 'Dusk Hound Scale Boots', 'feet', MA, 41, 'magic', { agi: 7, sta: 6 }), [['dusk_hound_leather', 9], ['fine_thread', 1]]],
    ['dusk_hound_cap', 'Dusk Hound Cap', 250, g('dusk_hound_cap', 'Dusk Hound Cap', 'head', LA, 42, 'magic', { agi: 7, sta: 6 }), [['dusk_hound_leather', 10], ['fine_thread', 1]]],
    ['dusk_hound_scale_gauntlets', 'Dusk Hound Scale Gauntlets', 260, g('dusk_hound_scale_gauntlets', 'Dusk Hound Scale Gauntlets', 'hands', MA, 42, 'magic', { agi: 7, sta: 6 }), [['dusk_hound_leather', 10], ['fine_thread', 2]]],
    ['dusk_hound_jerkin', 'Dusk Hound Jerkin', 270, g('dusk_hound_jerkin', 'Dusk Hound Jerkin', 'chest', LA, 42, 'magic', { agi: 7, sta: 6 }), [['dusk_hound_leather', 13], ['fine_thread', 2]]],
    ['dusk_hound_scale_hauberk', 'Dusk Hound Scale Hauberk', 282, g('dusk_hound_scale_hauberk', 'Dusk Hound Scale Hauberk', 'chest', MA, 43, 'magic', { agi: 7, sta: 7 }), [['dusk_hound_leather', 14], ['fine_thread', 2]]],
    ['dusk_hound_leggings', 'Dusk Hound Leggings', 292, g('dusk_hound_leggings', 'Dusk Hound Leggings', 'legs', LA, 43, 'magic', { agi: 7, sta: 7 }), [['dusk_hound_leather', 14], ['fine_thread', 2]]],
  ],
  tailoring: [
    ['lampwick_bolt', 'Bolt of Lampwick', 225, 'lampwick_bolt', [['lampwick_cloth', 2]]],
    ['lampwick_gloves', 'Lampwick Gloves', 232, g('lampwick_gloves', 'Lampwick Gloves', 'hands', CL, 41, 'magic', { int: 7, spi: 6 }), [['lampwick_bolt', 6], ['fine_thread', 1]]],
    ['lampwick_slippers', 'Lampwick Slippers', 240, g('lampwick_slippers', 'Lampwick Slippers', 'feet', CL, 41, 'magic', { int: 7, sta: 6 }), [['lampwick_bolt', 7], ['fine_thread', 1]]],
    ['lampwick_hood', 'Lampwick Hood', 250, g('lampwick_hood', 'Lampwick Hood', 'head', CL, 42, 'magic', { int: 7, spi: 6 }), [['lampwick_bolt', 8], ['fine_thread', 1]]],
    ['lampwick_pack', 'Lampwick Pack', 260, { bag: 'lampwick_pack' }, [['lampwick_bolt', 9], ['fine_thread', 3]]],
    ['lampwick_robe', 'Lampwick Robe', 270, g('lampwick_robe', 'Lampwick Robe', 'chest', CL, 42, 'magic', { int: 7, sta: 6 }), [['lampwick_bolt', 11], ['fine_thread', 2]]],
    ['lampwick_leggings', 'Lampwick Leggings', 282, g('lampwick_leggings', 'Lampwick Leggings', 'legs', CL, 43, 'magic', { int: 7, sta: 7 }), [['lampwick_bolt', 11], ['fine_thread', 2]]],
    ['book_of_the_lamp_road', 'Book of the Lamp Road', 292, g('book_of_the_lamp_road', 'Book of the Lamp Road', 'off', 'book', 43, 'magic', { int: 7, spi: 7 }), [['lampwick_bolt', 6], ['vellum_scrap', 14]]],
  ],
  cooking: [
    ['dusk_hound_skewers', 'Dusk Hound Skewers', 225, 'dusk_hound_skewers', [['dusk_hound_haunch', 1], ['cooking_salt', 1]]],
    ['dusk_hound_roast', 'Dusk Hound Roast', 240, 'dusk_hound_roast', [['dusk_hound_haunch', 1], ['pot_of_honey', 1]]],
    ['highland_hotpot', 'Highland Hotpot', 255, 'highland_hotpot', [['dusk_hound_haunch', 1], ['sack_of_flour', 1], ['cooking_salt', 1]]],
    ['lamp_road_pie', 'Lamp Road Pie', 270, 'lamp_road_pie', [['dusk_hound_haunch', 1], ['sack_of_flour', 1], ['pot_of_honey', 1]]],
    ['lamplighters_supper', 'Lamplighters\' Supper', 285, 'lamplighters_supper', [['dusk_hound_haunch', 2], ['pot_of_honey', 1], ['cooking_salt', 1]]],
  ],
  first_aid: [
    ['lampwick_bandage', 'Lampwick Bandage', 225, 'lampwick_bandage', [['lampwick_cloth', 1]]],
    ['heavy_lampwick_bandage', 'Heavy Lampwick Bandage', 243, 'heavy_lampwick_bandage', [['lampwick_cloth', 2]]],
    ['lampwick_dressing', 'Lampwick Dressing', 261, 'lampwick_dressing', [['lampwick_cloth', 3]]],
    ['heavy_lampwick_dressing', 'Heavy Lampwick Dressing', 281, 'heavy_lampwick_dressing', [['lampwick_cloth', 4]]],
  ],
};
/** The Keeper rows that need Lampstone or Wickreed: merged with the two node kinds once lane s3zone places them. */
export const RECIPES4_NODES = {
  smithing: [
    ['smelt_lampstone', 'Smelt Lampstone', 225, 'lampstone_bar', [['lampstone_ore', 2]]],
    ['cairn_whetstone', 'Cairn Whetstone', 225, 'cairn_whetstone', [['cairn_stone', 2]]],
    ['lampstone_sabatons', 'Lampstone Sabatons', 232, g('lampstone_sabatons', 'Lampstone Sabatons', 'feet', 'plate', 41, 'magic', { str: 7, sta: 6 }), [['lampstone_bar', 8], ['smith_flux', 1]]],
    ['lampstone_mail_coif', 'Lampstone Mail Coif', 240, g('lampstone_mail_coif', 'Lampstone Mail Coif', 'head', MA, 41, 'magic', { agi: 7, sta: 6 }), [['lampstone_bar', 9], ['smith_flux', 1]]],
    ['lampstone_gauntlets', 'Lampstone Gauntlets', 248, g('lampstone_gauntlets', 'Lampstone Gauntlets', 'hands', 'plate', 42, 'magic', { str: 7, sta: 6 }), [['lampstone_bar', 9], ['smith_flux', 1]]],
    ['lampstone_mail_leggings', 'Lampstone Mail Leggings', 256, g('lampstone_mail_leggings', 'Lampstone Mail Leggings', 'legs', MA, 42, 'magic', { agi: 7, sta: 6 }), [['lampstone_bar', 11], ['smith_flux', 2]]],
    ['lampstone_breastplate', 'Lampstone Breastplate', 264, g('lampstone_breastplate', 'Lampstone Breastplate', 'chest', 'plate', 42, 'magic', { str: 7, sta: 6 }), [['lampstone_bar', 12], ['smith_flux', 2]]],
    ['lampstone_kite_shield', 'Lampstone Kite Shield', 272, g('lampstone_kite_shield', 'Lampstone Kite Shield', 'off', 'shield', 43, 'magic', { sta: 7, str: 7 }), [['lampstone_bar', 12], ['cairn_spar', 1]]],
    ['lampstone_longsword', 'Lampstone Longsword', 280, g('lampstone_longsword', 'Lampstone Longsword', 'main', 'sword', 43, 'magic', { str: 7, sta: 7 }), [['lampstone_bar', 14], ['smith_flux', 2], ['cairn_spar', 1]]],
    ['lampstone_hauberk', 'Lampstone Hauberk', 290, g('lampstone_hauberk', 'Lampstone Hauberk', 'chest', MA, 43, 'magic', { agi: 7, sta: 7 }), [['lampstone_bar', 14], ['smith_flux', 2], ['cairn_spar', 1]]],
  ],
  alchemy: [
    ['wickreed_draught', 'Wickreed Draught', 225, 'wickreed_draught', [['wickreed', 2], ['lantern_glass_vial', 1]]],
    ['wickreed_ether', 'Wickreed Ether', 235, 'wickreed_ether', [['wickreed', 2], ['lantern_glass_vial', 1]]],
    ['elixir_of_the_wick', 'Elixir of the Wick', 245, 'elixir_of_the_wick', [['wickreed', 3], ['lantern_glass_vial', 1]]],
    ['elixir_of_the_cairn', 'Elixir of the Cairn', 255, 'elixir_of_the_cairn', [['wickreed', 2], ['cairn_stone', 1], ['lantern_glass_vial', 1]]],
    ['draught_of_the_lit_road', 'Draught of the Lit Road', 265, 'draught_of_the_lit_road', [['wickreed', 4], ['lantern_glass_vial', 1]]],
    ['flask_of_the_lamp_road', 'Flask of the Lamp Road', 280, 'flask_of_the_lamp_road', [['wickreed', 4], ['cairn_spar', 1], ['lantern_glass_vial', 1]]],
    ['flask_of_the_highland', 'Flask of the Highland', 292, 'flask_of_the_highland', [['wickreed', 4], ['cairn_stone', 2], ['cairn_spar', 1], ['lantern_glass_vial', 1]]],
  ],
  inscription: [
    ['wickreed_ink', 'Wickreed Ink', 225, 'wickreed_ink', [['wickreed', 2]]],
    ['scroll_of_vigor_viii', 'Scroll of Vigor VIII', 232, 'scroll_of_vigor_viii', [['wickreed_ink', 1], ['vellum_sheet', 1]]],
    ['scroll_of_might_viii', 'Scroll of Might VIII', 240, 'scroll_of_might_viii', [['wickreed_ink', 1], ['vellum_sheet', 1]]],
    ['wickreed_quill', 'Wickreed Quill', 255, g('wickreed_quill', 'Wickreed Quill', 'main', 'quill', 42, 'magic', { int: 7, spi: 6 }), [['wickreed_ink', 3], ['vellum_sheet', 2], ['crow_feather', 2]]],
    ['lamplighters_cipher', 'Lamplighters\' Cipher', 270, g('lamplighters_cipher', 'Lamplighters\' Cipher', 'off', 'book', 42, 'magic', { int: 7, sta: 6 }), [['wickreed_ink', 3], ['vellum_sheet', 4]]],
    ['lamp_road_quill', 'Lamp Road Quill', 284, g('lamp_road_quill', 'Lamp Road Quill', 'main', 'quill', 43, 'magic', { int: 7, sta: 7 }), [['wickreed_ink', 4], ['vellum_sheet', 3], ['cairn_spar', 1]]],
    ['cipher_of_the_cairns', 'Cipher of the Cairns', 294, g('cipher_of_the_cairns', 'Cipher of the Cairns', 'off', 'book', 43, 'magic', { int: 7, spi: 7 }), [['wickreed_ink', 4], ['vellum_sheet', 5]]],
  ],
  cooking: [
    ['wickreed_broth', 'Wickreed Broth', 248, 'wickreed_broth', [['wickreed', 1], ['cooking_salt', 1]]],
    ['cairn_feast', 'Cairn Feast', 292, 'cairn_feast', [['dusk_hound_haunch', 1], ['wickreed', 1], ['pot_of_honey', 1], ['sack_of_flour', 1]]],
  ],
};

/** The Wick-Eater's Patterns (source boss:lampblack_mine), one per crafting profession; BOSS_DROPS4 drops them. */
const LB = 'boss:lampblack_mine', PM = ['plate', 'mail'], LM = ['leather', 'mail'];
export const RECIPES4_BOSS = {
  smithing: [
    ['vat_iron_legplates', 'Vat-Iron Legplates', 285, g('vat_iron_legplates', 'Vat-Iron Legplates', 'legs', PM, 43, 'rare', { main: 10, sta: 10, crit: 1 }), [['lampstone_bar', 14], ['vat_iron', 2], ['cairn_spar', 1]], LB],
  ],
  leatherwork: [
    ['vat_riveted_brigandine', 'Vat-Riveted Brigandine', 285, g('vat_riveted_brigandine', 'Vat-Riveted Brigandine', 'chest', LM, 43, 'rare', { main: 10, sta: 10, crit: 1 }), [['dusk_hound_leather', 14], ['vat_iron', 2], ['perfect_pelt', 1]], LB],
  ],
  tailoring: [
    ['lampblack_vestments', 'Lampblack Vestments', 285, g('lampblack_vestments', 'Lampblack Vestments', 'chest', CL, 43, 'rare', { int: 10, sta: 10, crit: 1 }), [['lampwick_bolt', 12], ['lampblack_soot', 2]], LB],
  ],
  alchemy: [
    ['flask_of_stolen_light', 'Flask of Stolen Light', 285, 'flask_of_stolen_light', [['wickreed', 4], ['lampblack_soot', 1], ['cairn_spar', 1], ['lantern_glass_vial', 1]], LB],
  ],
  inscription: [
    ['lampblack_quill', 'Lampblack Quill', 285, g('lampblack_quill', 'Lampblack Quill', 'main', 'quill', 43, 'rare', { int: 10, sta: 10, crit: 1 }), [['wickreed_ink', 4], ['lampblack_soot', 2], ['cairn_spar', 1]], LB],
  ],
};
/** Boss Patterns: the Lampblack Mine's one boss drops all five crafts' (a cave: 0.2 a kill, as the Weir Works) and the
 *  mine's materials (the professions3.js BOSS_DROPS3 shape). */
export const BOSS_DROPS4 = {
  lampblack_mine: { patterns: ['vat_iron_legplates', 'vat_riveted_brigandine', 'lampblack_vestments', 'flask_of_stolen_light', 'lampblack_quill'], patternChance: 0.2,
    mats: [['vat_iron', 0.5, 1, 2], ['lampblack_soot', 0.5, 1, 2]] },
};

// ---------------------------------------------------------------- gathering nodes (the professions.js NODE_KINDS shape)
// Not yet in professions.js NODE_KINDS: a node kind with no pool fails qa/sim/prof_nodes.test.mjs ("grows nowhere").
// Lane s3zone adds the Lampfall NODE_AREAS entry and points, and merges these with RECIPES4_NODES in the same change.
export const NODE_KINDS4 = {
  lampstone_seam: { id: 'lampstone_seam', name: 'Lampstone Seam', prof: 'mining', kind: 'ore', skill: 225, item: 'lampstone_ore', stone: 'cairn_stone', sand: null, rare: 'cairn_spar', sprite: 'gather_lampstone', color: '#ffe0a0' },
  wickreed_bed: { id: 'wickreed_bed', name: 'Wickreed Bed', prof: 'herbalism', kind: 'herb', skill: 225, item: 'wickreed', rare: 'starseed', sprite: 'gather_wickreed', color: '#f0d890' },
};

// ---------------------------------------------------------------- drops (appended to the professions2.js tables)
/** Skinning tier by the skill a corpse needs ((level - 4) x 5): level 41 and up. */
export const SKIN_TIERS4 = [[185, 'dusk_hound_hide']];
/** Cloth by foe level, and meat from beasts that have none of their own. */
export const CLOTH_TIERS4 = [[41, 'lampwick_cloth']];
export const MEAT_TIERS4 = [[41, 'dusk_hound_haunch']];
/** The crafted gear ids of this rank (new on 2026-11-29: no save older than that holds one). */
export const GEAR4_IDS = Object.freeze(Object.fromEntries([...Object.values(RECIPES4), ...Object.values(RECIPES4_NODES), ...Object.values(RECIPES4_BOSS)].flat()
  .filter((r) => r[3] && r[3].gear).map((r) => [r[3].gear[0], true])));
