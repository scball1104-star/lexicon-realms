// Professions, the Grandmaster rank (lane prof3, 2026-11-29; docs/handoff/PLAN_cap50.md 5.5 and 9.4, the stage 2 brief
// D:/LQOnline/stage2/BRIEF_cap40_terrace_stacks.md section 8): skill 150 to 225 in one rank, Grandmaster, that trains at
// hero level 35 for 800 gold (the plan's numbers). Plain data only, in the professions2.js shapes; src/data/professions.js
// merges it with the same item, gear and recipe builders. The rules are unchanged (src/sim/professions.js).
//
//   tier 6   the Millrace (levels 30 to 35): Riverlode Seams and Millwort, skill 150; Racewater Hide from its beasts
//            (Skinning 130, level 30), Millcloth from its drovers and spirits (level 31 and up)
//   tier 7   Keepers' Terrace (levels 35 to 40): Keepstone Seams and Hourwort Beds (the brief's ids keepstone_seam and
//            hourwort_bed), skill 185, the "thin tier 7"; Knotwolf Hide (Skinning 165, level 37), Keeper's Linen (36 and up)
//   gear     crafted blues ilvl 31 to 34 (tier 6) and 36 to 38 (tier 7): two stats, at least one point under the lightest
//            named magic piece of the band (Weir Works 34: 12 points; Terrace 38: 13). Boss Pattern yellows one ilvl under the place's
//            rares and lighter: the Weir Works 34 (17 points against the Keeper's 35 rares at 18), the Sealed Stacks 38
//            (19 against the 39 rares at 22).
//   Patterns one per crafting profession (Smithing, Leatherwork, Tailoring, Alchemy, Inscription) at each place: the
//            Wheel-Keeper drops the Weir Works' five, the three Stacks bosses share theirs. World Patterns from foes of
//            levels 31 to 40.
//   Fishing  the Millrace (150) and the water under it in the Weir Works (196, so a patient angler can reach 225). The
//            Terrace has no open water.
// Every name and line here is a DRAFT for Scott. No em dashes. Every number is a DRAFT for the bots to tune.

/** The new rank (professions.js RANKS gains it). */
export const RANKS3 = [{ id: 'grandmaster', name: 'Grandmaster', cap: 225, level: 35, gold: 800 }];

// ---------------------------------------------------------------- materials: [id, name, tier, vendor value, art, text]
export const MATS3 = [
  // tier 6, the Millrace
  ['riverlode_ore', 'Riverlode Ore', 6, 16, ['ore', '#3e6f7a', '#a8e4ec'], 'Blue-grey ore the race washed clean. Found in the Millrace.'],
  ['riverlode_bar', 'Riverlode Bar', 6, 32, ['bar', '#4a7a86', '#b8eef4'], 'Smelted from 2 Riverlode Ore.'],
  ['race_stone', 'Race Stone', 6, 6, ['stone', '#5a6a70', '#b0c8cc'], 'A smooth stone from the millrace bed. It takes a fine edge.'],
  ['weir_agate', 'Weir Agate', 6, 50, ['gem', '#3a9ab0', '#d8fbff'], 'A rare banded stone from the riverlode seams.'],
  ['millwort', 'Millwort', 6, 16, ['herb', '#3a8a6a', '#b0f0c8'], 'A water herb that grows along the race. It smells of wet flour.'],
  ['race_hide', 'Racewater Hide', 6, 16, ['hide', '#5a5a48', '#c0c0a0'], 'A heavy hide that never quite dries. From the Millrace beasts.'],
  ['race_leather', 'Racewater Leather', 6, 32, ['bolt', '#5a5640', '#c8c098'], 'Cured from 2 Racewater Hides.'],
  ['millcloth', 'Millcloth', 6, 16, ['cloth', '#a89870', '#f4ead0'], 'Flour-sack cloth, washed thin by the flood.'],
  ['millcloth_bolt', 'Bolt of Millcloth', 6, 32, ['bolt', '#b0a078', '#fff4d8'], 'Woven from 2 Millcloth.'],
  ['millwort_ink', 'Millwort Ink', 6, 32, ['jar', '#2a6a50', '#a0f0c0'], 'Green-black ink from millwort. It dries slowly.'],
  ['race_eel', 'Race Eel', 6, 4, ['fish', '#4a5a48', '#b0c8a0'], 'A long eel from the millrace. It does not like being caught.'],
  ['weir_trout', 'Weir Trout', 6, 4, ['fish', '#6a8a98', '#e0f4ff'], 'A big trout that sits under the weir.'],
  ['river_haunch', 'River Haunch', 6, 15, ['meat', '#8a4a3a', '#e8b0a0'], 'Dark meat from a Millrace beast.'],
  // tier 7, Keepers' Terrace
  ['keepstone_ore', 'Keepstone Ore', 7, 17, ['ore', '#6a6050', '#f0e0b0'], 'Pale ore from under the Terrace beds. Old tool marks on it.'],
  ['keepsteel_bar', 'Keepsteel Bar', 7, 44, ['bar', '#7a7060', '#fff0c8'], 'Smelted from 2 Keepstone Ore.'],
  ['cloister_stone', 'Cloister Stone', 7, 8, ['stone', '#8a8478', '#e8e0d0'], 'A worked stone from the old cloister walls.'],
  ['chime_opal', 'Chime Opal', 7, 70, ['gem', '#a080d0', '#ffffff'], 'A rare stone from the keepstone seams. It rings when struck.'],
  ['hourwort', 'Hourwort', 7, 17, ['herb', '#8a6ab0', '#f0d8ff'], 'A garden herb that opens and closes on the hour.'],
  ['knotwolf_hide', 'Knotwolf Hide', 7, 17, ['hide', '#6a5038', '#d8b088'], 'A tough hide, knotted like old roots.'],
  ['knotwolf_leather', 'Knotwolf Leather', 7, 44, ['bolt', '#6a4a30', '#e0b080'], 'Cured from 2 Knotwolf Hides.'],
  ['keepers_linen', 'Keeper\'s Linen', 7, 17, ['cloth', '#c8c0a8', '#ffffff'], 'Fine grey linen from the Keepers\' robes.'],
  ['keepers_linen_bolt', 'Bolt of Keeper\'s Linen', 7, 44, ['bolt', '#d8d0b8', '#ffffff'], 'Woven from 2 Keeper\'s Linen.'],
  ['hourwort_ink', 'Hourwort Ink', 7, 44, ['jar', '#5a3a80', '#e0c0ff'], 'Violet ink from hourwort. It shows best by lamplight.'],
  ['undershot_char', 'Undershot Char', 7, 5, ['fish', '#8a8a9a', '#f0f0ff'], 'A pale char from the dark water under the mill.'],
  ['knotwolf_haunch', 'Knotwolf Haunch', 7, 17, ['meat', '#7a4030', '#e0a088'], 'Stringy and strong. Better slow cooked.'],
  // the Weir Works' materials (the Wheel-Keeper drops them; its Patterns need them)
  ['spoke_iron', 'Spoke Iron', 6, 30, ['bar', '#3a4a50', '#9ad0d8'], 'Iron from the Wheel-Keeper\'s spokes. Still wet.'],
  ['undershot_water', 'Undershot Water', 6, 30, ['jar', '#2a6a90', '#c0f0ff'], 'A stoppered jar of the race. It will not settle.'],
  ['sluice_canvas', 'Sluice Canvas', 6, 30, ['cloth', '#7a7058', '#e0d8b8'], 'Heavy canvas from the sluice gates.'],
  ['washed_ledger', 'Washed Ledger Page', 6, 30, ['scroll', '#c8c0a0', '#ffffff'], 'A ledger page the race washed nearly blank.'],
  // the Sealed Stacks' materials (its three bosses drop them)
  ['shelf_iron', 'Shelf Iron', 7, 45, ['bar', '#4a4048', '#d0b8e0'], 'Iron from the Shelver\'s brackets.'],
  ['unread_ink', 'Unread Ink', 7, 45, ['jar', '#1a1a30', '#a0a0ff'], 'Ink that never dried into a word.'],
  ['bindery_cloth', 'Bindery Cloth', 7, 45, ['cloth', '#6a5a70', '#e0d0f0'], 'Cloth from the Bindery presses, stiff with glue.'],
  ['sealed_vellum', 'Sealed Vellum', 7, 45, ['scroll', '#d8c8a0', '#fff8e0'], 'A page sealed shut. The seal is still warm.'],
];

/** Consumables: potions, elixirs, flasks, whetstones, armor patches and scrolls. Built with professions.js's helpers. */
export function cons3({ aura, DMG, HP, MAIN }) {
  const out = [];
  const pot = (id, name, value, art, use, text, lvl) => out.push([id, name, value, art, { ...use, cooldown: 60, group: 'potion' }, text, lvl]);
  pot('millwort_draught', 'Millwort Draught', 26, ['potion', '#2a9a6a', '#b0ffd8'], { kind: 'heal_pct', amount: 0.65 }, 'Restores 65% of your health.', 31);
  pot('millwort_ether', 'Millwort Ether', 26, ['potion', '#2a6a9a', '#b0e0ff'], { kind: 'mana_pct', amount: 0.65 }, 'Restores 65% of your mana.', 31);
  pot('draught_of_the_turning_wheel', 'Draught of the Turning Wheel', 30, ['potion', '#3a8a9a', '#c0ffff'], { kind: 'prof_restore', heal: 0.4, mana: 0.4 }, 'Restores 40% of your health and 40% of your mana.', 34);
  pot('hourwort_draught', 'Hourwort Draught', 32, ['potion', '#8a4ab0', '#f0c0ff'], { kind: 'heal_pct', amount: 0.7 }, 'Restores 70% of your health.', 36);
  pot('hourwort_ether', 'Hourwort Ether', 32, ['potion', '#4a3ab0', '#c8c0ff'], { kind: 'mana_pct', amount: 0.7 }, 'Restores 70% of your mana.', 36);
  const elixir = (id, name, value, art, slot, label, dur, mods, text, lvl) => out.push([id, name, value, art,
    { kind: 'prof_aura', slot, aura: aura(`prof_${slot}`, label, id, dur, mods, { recalc: true }), cooldown: 1, group: 'elixir' }, text, lvl]);
  elixir('elixir_of_the_race', 'Elixir of the Race', 18, ['elixir', '#2a8a7a', '#b0fff0'], 'battle', 'The Race', 1800, MAIN(10), 'Battle elixir: main stat +10 for 30 min.', 31);
  elixir('elixir_of_the_weir', 'Elixir of the Weir', 18, ['elixir', '#5a7a80', '#d0f0f8'], 'guardian', 'The Weir', 1800, HP(0.07, 0.09), 'Guardian elixir: health +7% and armor +9% for 30 min.', 32);
  elixir('elixir_of_the_hour', 'Elixir of the Hour', 22, ['elixir', '#7a4ab0', '#e8c8ff'], 'battle', 'The Hour', 1800, MAIN(12), 'Battle elixir: main stat +12 for 30 min.', 36);
  elixir('elixir_of_the_cloister', 'Elixir of the Cloister', 22, ['elixir', '#8a8070', '#f0e8d8'], 'guardian', 'The Cloister', 1800, HP(0.08, 0.1), 'Guardian elixir: health +8% and armor +10% for 30 min.', 37);
  const flask = (id, name, value, art, label, mods, text, lvl) => out.push([id, name, value, art,
    { kind: 'prof_aura', slot: 'flask', aura: aura('prof_flask', label, id, 3600, mods, { recalc: true }), cooldown: 1, group: 'elixir' },
    `Flask: ${text} for 1 hour. Stays through death. Replaces your elixirs.`, lvl]);
  flask('flask_of_the_millrace', 'Flask of the Millrace', 30, ['flask', '#2a8aa0', '#c0f8ff'], 'The Millrace', [...MAIN(12), ...HP(0.05)], 'main stat +12, health +5%', 33);
  flask('flask_of_the_long_hour', 'Flask of the Long Hour', 34, ['flask', '#8a5ac0', '#f0d8ff'], 'The Long Hour', [...MAIN(13), ...HP(0.05)], 'main stat +13, health +5%', 36);
  flask('flask_of_the_keepers', 'Flask of the Keepers', 38, ['flask', '#c0a8e0', '#ffffff'], 'The Keepers', [...MAIN(14), ...HP(0.05)], 'main stat +14, health +5%', 38);
  flask('flask_of_the_hour_garden', 'Flask of the Hour Garden', 36, ['flask', '#6aa050', '#e0ffc0'], 'The Hour Garden', HP(0.1, 0.12), 'health +10% and armor +12%', 38);
  for (const [id, name, value, k, lvl, col, light] of [['race_whetstone', 'Race Whetstone', 11, 1.07, 31, '#5a6a70', '#d0f0f4'], ['cloister_whetstone', 'Cloister Whetstone', 14, 1.08, 36, '#8a8478', '#fff8e8']]) {
    out.push([id, name, value, ['whet', col, light], { kind: 'prof_aura', slot: 'whet', aura: aura('prof_whet', 'Sharpened', id, 1800, [{ stat: 'weaponMul', mul: k }]), cooldown: 1, group: 'whet' },
      `Sharpen your weapon: weapon damage +${Math.round((k - 1) * 100)}% for 30 min.`, lvl]);
  }
  for (const [id, name, value, k, lvl, col] of [['race_armor_patch', 'Racewater Armor Patch', 16, 0.14, 31, '#5a5640'], ['knotwolf_armor_patch', 'Knotwolf Armor Patch', 20, 0.16, 36, '#6a4a30']]) {
    out.push([id, name, value, ['patch', col, '#f0e0c0'], { kind: 'prof_aura', slot: 'patch', aura: aura('prof_patch', name, id, 1800, [{ stat: 'armor', mul: 1 + k }], { recalc: true }), cooldown: 1, group: 'patch' },
      `Stitch it to your armor: armor +${Math.round(k * 100)}% for 30 min.`, lvl]);
  }
  for (const [id, name, value, kind, k, lvl] of [['scroll_of_vigor_vi', 'Scroll of Vigor VI', 20, 'hp', 0.13, 31], ['scroll_of_might_vi', 'Scroll of Might VI', 20, 'dmg', 0.07, 32],
    ['scroll_of_vigor_vii', 'Scroll of Vigor VII', 26, 'hp', 0.15, 36], ['scroll_of_might_vii', 'Scroll of Might VII', 26, 'dmg', 0.08, 37]]) {
    out.push([id, name, value, ['scroll', kind === 'hp' ? '#a8d0a0' : '#e0a080', '#fff8e0'],
      { kind: 'prof_aura', slot: 'scroll', aura: aura('prof_scroll', name, id, 1800, kind === 'hp' ? HP(k) : DMG(k), kind === 'hp' ? { recalc: true } : {}), cooldown: 1, group: 'scroll' },
      `Read it: ${kind === 'hp' ? 'health' : 'damage and healing'} +${Math.round(k * 100)}% for 30 min. One scroll at a time.`, lvl]);
  }
  return out;
}
/** Cooking food (the step 1 FOOD row): [id, name, value, [colour, light], rest, hp, dmg, reqLevel]. Well Fed from level 32
 *  gives 4 points (professions.js fedTier), the 30 to 40 band's step. */
export const FOOD3 = [
  ['grilled_race_eel', 'Grilled Race Eel', 15, ['#4a5a48', '#f0d080'], 0.25, 0.07, 0, 31],
  ['river_haunch_roast', 'River Haunch Roast', 16, ['#8a4a3a', '#f0b080'], 0.25, 0.07, 0.04, 31],
  ['weir_trout_bake', 'Weir Trout Bake', 17, ['#6a8a98', '#fff0d0'], 0.26, 0.07, 0.05, 32],
  ['millers_supper', 'Miller\'s Supper', 18, ['#c0a070', '#fff0d0'], 0.26, 0.08, 0.05, 33],
  ['knotwolf_stew', 'Knotwolf Stew', 20, ['#7a4030', '#e0c090'], 0.27, 0.08, 0.05, 35],
  ['undershot_char_fillet', 'Undershot Char Fillet', 21, ['#8a8a9a', '#ffe0c0'], 0.27, 0.08, 0.05, 36],
  ['gardeners_pear_tart', 'Gardener\'s Pear Tart', 22, ['#c0a040', '#fff0a0'], 0.28, 0, 0.06, 37],
  ['keepers_feast', 'Keepers\' Feast', 26, ['#d0a030', '#fff0c0'], 0.28, 0.09, 0.06, 38],
];
/** First Aid bandages (the step 1 row): [id, name, value, heal share over 6 s, reqLevel, colour] */
export const BANDAGES3 = [
  ['millcloth_bandage', 'Millcloth Bandage', 16, 0.56, 31, '#e0d4b0'], ['heavy_millcloth_bandage', 'Heavy Millcloth Bandage', 18, 0.6, 33, '#e8dcb8'],
  ['keepers_linen_bandage', 'Keeper\'s Linen Bandage', 20, 0.64, 36, '#f0ece0'], ['heavy_keepers_linen_bandage', 'Heavy Keeper\'s Linen Bandage', 24, 0.68, 38, '#ffffff'],
];
/** Bags and quivers: [id, name, slots, value, art, text] */
export const BAGS3 = [
  ['knotwolf_quiver', 'Knotwolf Quiver', 14, 90, ['quiver', '#6a4a30', '#e0b080'], 'A big root-knotted quiver. Worn as a bag; it holds anything.'],
  ['keepers_linen_pack', 'Keeper\'s Linen Pack', 16, 160, ['bag', '#d8d0b8', '#ffffff'], 'A deep grey pack with a Keeper\'s many pockets.'],
];

// ---------------------------------------------------------------- recipes (the professions2.js row shape)
const LA = 'leather', MA = 'mail', CL = 'cloth', LM = ['leather', 'mail'], PM = ['plate', 'mail'];
const g = (id, name, slot, type, ilvl, rarity, stats) => ({ gear: [id, name, slot, type, ilvl, rarity, stats] });
const WW = 'boss:weir_works', SS = 'boss:sealed_stacks';
export const RECIPES3 = {
  smithing: [
    ['smelt_riverlode', 'Smelt Riverlode', 150, 'riverlode_bar', [['riverlode_ore', 2]]],
    ['race_whetstone', 'Race Whetstone', 150, 'race_whetstone', [['race_stone', 2]]],
    ['riverlode_sabatons', 'Riverlode Sabatons', 155, g('riverlode_sabatons', 'Riverlode Sabatons', 'feet', 'plate', 31, 'magic', { str: 5, sta: 5 }), [['riverlode_bar', 7], ['smith_flux', 1]]],
    ['riverlode_ring_coif', 'Riverlode Ring Coif', 160, g('riverlode_ring_coif', 'Riverlode Ring Coif', 'head', MA, 32, 'magic', { agi: 5, sta: 5 }), [['riverlode_bar', 8], ['smith_flux', 1]]],
    ['riverlode_kite_shield', 'Riverlode Kite Shield', 165, g('riverlode_kite_shield', 'Riverlode Kite Shield', 'off', 'shield', 33, 'magic', { sta: 6, str: 5 }), [['riverlode_bar', 10], ['weir_agate', 1]]],
    ['spoke_iron_greaves', 'Spoke-Iron Greaves', 170, g('spoke_iron_greaves', 'Spoke-Iron Greaves', 'legs', PM, 34, 'rare', { main: 8, sta: 8, crit: 1 }), [['riverlode_bar', 10], ['spoke_iron', 2], ['weir_agate', 1]], WW],
    ['riverlode_longsword', 'Riverlode Longsword', 175, g('riverlode_longsword', 'Riverlode Longsword', 'main', 'sword', 34, 'magic', { str: 6, sta: 5 }), [['riverlode_bar', 12], ['smith_flux', 2]], 'world'],
    ['riverlode_hauberk', 'Riverlode Hauberk', 180, g('riverlode_hauberk', 'Riverlode Hauberk', 'chest', MA, 34, 'magic', { agi: 6, sta: 5 }), [['riverlode_bar', 11], ['smith_flux', 2]]],
    ['smelt_keepsteel', 'Smelt Keepsteel', 185, 'keepsteel_bar', [['keepstone_ore', 2]]],
    ['cloister_whetstone', 'Cloister Whetstone', 185, 'cloister_whetstone', [['cloister_stone', 2]]],
    ['keepsteel_gauntlets', 'Keepsteel Gauntlets', 190, g('keepsteel_gauntlets', 'Keepsteel Gauntlets', 'hands', 'plate', 36, 'magic', { str: 6, sta: 6 }), [['keepsteel_bar', 8], ['smith_flux', 1]]],
    ['keepsteel_mail_leggings', 'Keepsteel Mail Leggings', 196, g('keepsteel_mail_leggings', 'Keepsteel Mail Leggings', 'legs', MA, 36, 'magic', { agi: 6, sta: 6 }), [['keepsteel_bar', 10], ['smith_flux', 2]]],
    ['keepsteel_breastplate', 'Keepsteel Breastplate', 202, g('keepsteel_breastplate', 'Keepsteel Breastplate', 'chest', 'plate', 37, 'magic', { str: 6, sta: 6 }), [['keepsteel_bar', 12], ['smith_flux', 2]]],
    ['keepsteel_dirk', 'Keepsteel Dirk', 208, g('keepsteel_dirk', 'Keepsteel Dirk', 'main', 'dagger', 37, 'magic', { agi: 6, sta: 6 }), [['keepsteel_bar', 10], ['chime_opal', 1]], 'world'],
    ['shelf_iron_greathelm', 'Shelf-Iron Greathelm', 212, g('shelf_iron_greathelm', 'Shelf-Iron Greathelm', 'head', PM, 38, 'rare', { main: 9, sta: 9, crit: 1 }), [['keepsteel_bar', 10], ['shelf_iron', 2], ['chime_opal', 1]], SS],
    ['keepsteel_longsword', 'Keepsteel Longsword', 216, g('keepsteel_longsword', 'Keepsteel Longsword', 'main', 'sword', 38, 'magic', { str: 7, sta: 5 }), [['keepsteel_bar', 14], ['smith_flux', 2], ['chime_opal', 1]]],
    ['keepsteel_kite_shield', 'Keepsteel Kite Shield', 220, g('keepsteel_kite_shield', 'Keepsteel Kite Shield', 'off', 'shield', 38, 'magic', { sta: 7, str: 5 }), [['keepsteel_bar', 12], ['chime_opal', 1]]],
  ],
  alchemy: [
    ['millwort_draught', 'Millwort Draught', 150, 'millwort_draught', [['millwort', 2], ['lantern_glass_vial', 1]]],
    ['millwort_ether', 'Millwort Ether', 155, 'millwort_ether', [['millwort', 2], ['lantern_glass_vial', 1]]],
    ['elixir_of_the_race', 'Elixir of the Race', 160, 'elixir_of_the_race', [['millwort', 3], ['lantern_glass_vial', 1]]],
    ['elixir_of_the_weir', 'Elixir of the Weir', 165, 'elixir_of_the_weir', [['millwort', 2], ['race_stone', 1], ['lantern_glass_vial', 1]]],
    ['flask_of_the_millrace', 'Flask of the Millrace', 170, 'flask_of_the_millrace', [['millwort', 4], ['undershot_water', 1], ['weir_agate', 1], ['lantern_glass_vial', 1]], WW],
    ['draught_of_the_turning_wheel', 'Draught of the Turning Wheel', 176, 'draught_of_the_turning_wheel', [['millwort', 4], ['lantern_glass_vial', 1]], 'world'],
    ['hourwort_draught', 'Hourwort Draught', 185, 'hourwort_draught', [['hourwort', 1], ['millwort', 1], ['lantern_glass_vial', 1]]],
    ['hourwort_ether', 'Hourwort Ether', 190, 'hourwort_ether', [['hourwort', 2], ['lantern_glass_vial', 1]]],
    ['elixir_of_the_hour', 'Elixir of the Hour', 196, 'elixir_of_the_hour', [['hourwort', 3], ['lantern_glass_vial', 1]]],
    ['elixir_of_the_cloister', 'Elixir of the Cloister', 202, 'elixir_of_the_cloister', [['hourwort', 2], ['cloister_stone', 1], ['lantern_glass_vial', 1]]],
    ['flask_of_the_long_hour', 'Flask of the Long Hour', 206, 'flask_of_the_long_hour', [['hourwort', 4], ['starseed', 2], ['lantern_glass_vial', 1]]],
    ['flask_of_the_keepers', 'Flask of the Keepers', 212, 'flask_of_the_keepers', [['hourwort', 4], ['unread_ink', 1], ['chime_opal', 1], ['lantern_glass_vial', 1]], SS],
    ['flask_of_the_hour_garden', 'Flask of the Hour Garden', 218, 'flask_of_the_hour_garden', [['hourwort', 3], ['chime_opal', 1], ['lantern_glass_vial', 1]], 'world'],
  ],
  leatherwork: [
    ['cure_race_leather', 'Cure Racewater Leather', 150, 'race_leather', [['race_hide', 2], ['tanners_salt', 1]]],
    ['race_armor_patch', 'Racewater Armor Patch', 150, 'race_armor_patch', [['race_leather', 1]]],
    ['race_leather_gloves', 'Racewater Leather Gloves', 155, g('race_leather_gloves', 'Racewater Leather Gloves', 'hands', LA, 31, 'magic', { agi: 5, sta: 5 }), [['race_leather', 6], ['fine_thread', 1]]],
    ['race_scale_boots', 'Racewater Scale Boots', 160, g('race_scale_boots', 'Racewater Scale Boots', 'feet', MA, 32, 'magic', { agi: 5, sta: 5 }), [['race_leather', 7], ['fine_thread', 1]]],
    ['race_leather_cap', 'Racewater Leather Cap', 165, g('race_leather_cap', 'Racewater Leather Cap', 'head', LA, 33, 'magic', { agi: 6, sta: 5 }), [['race_leather', 8], ['fine_thread', 1]]],
    ['spoke_riveted_jerkin', 'Spoke-Riveted Jerkin', 170, g('spoke_riveted_jerkin', 'Spoke-Riveted Jerkin', 'chest', LM, 34, 'rare', { main: 8, sta: 8, crit: 1 }), [['race_leather', 10], ['spoke_iron', 2], ['perfect_pelt', 1]], WW],
    ['race_scale_hauberk', 'Racewater Scale Hauberk', 176, g('race_scale_hauberk', 'Racewater Scale Hauberk', 'chest', MA, 34, 'magic', { agi: 6, sta: 5 }), [['race_leather', 11], ['fine_thread', 2]], 'world'],
    ['race_leather_leggings', 'Racewater Leather Leggings', 180, g('race_leather_leggings', 'Racewater Leather Leggings', 'legs', LA, 34, 'magic', { agi: 6, sta: 5 }), [['race_leather', 11], ['fine_thread', 2]]],
    ['cure_knotwolf_leather', 'Cure Knotwolf Leather', 185, 'knotwolf_leather', [['knotwolf_hide', 2], ['tanners_salt', 1]]],
    ['knotwolf_armor_patch', 'Knotwolf Armor Patch', 185, 'knotwolf_armor_patch', [['knotwolf_leather', 1]]],
    ['knotwolf_leather_boots', 'Knotwolf Leather Boots', 190, g('knotwolf_leather_boots', 'Knotwolf Leather Boots', 'feet', LA, 36, 'magic', { agi: 6, sta: 6 }), [['knotwolf_leather', 8], ['fine_thread', 1]]],
    ['knotwolf_scale_gauntlets', 'Knotwolf Scale Gauntlets', 196, g('knotwolf_scale_gauntlets', 'Knotwolf Scale Gauntlets', 'hands', MA, 36, 'magic', { agi: 6, sta: 6 }), [['knotwolf_leather', 8], ['fine_thread', 1]]],
    ['knotwolf_quiver', 'Knotwolf Quiver', 200, { bag: 'knotwolf_quiver' }, [['knotwolf_leather', 8], ['fine_thread', 3]]],
    ['knotwolf_jerkin', 'Knotwolf Jerkin', 204, g('knotwolf_jerkin', 'Knotwolf Jerkin', 'chest', LA, 37, 'magic', { agi: 6, sta: 6 }), [['knotwolf_leather', 12], ['fine_thread', 2]]],
    ['shelf_iron_brigandine', 'Shelf-Iron Brigandine', 212, g('shelf_iron_brigandine', 'Shelf-Iron Brigandine', 'chest', LM, 38, 'rare', { main: 9, sta: 9, crit: 1 }), [['knotwolf_leather', 10], ['shelf_iron', 2], ['perfect_pelt', 1]], SS],
    ['knotwolf_scale_leggings', 'Knotwolf Scale Leggings', 214, g('knotwolf_scale_leggings', 'Knotwolf Scale Leggings', 'legs', MA, 38, 'magic', { agi: 7, sta: 5 }), [['knotwolf_leather', 12], ['fine_thread', 2]], 'world'],
    ['knotwolf_leather_leggings', 'Knotwolf Leather Leggings', 220, g('knotwolf_leather_leggings', 'Knotwolf Leather Leggings', 'legs', LA, 38, 'magic', { agi: 7, sta: 5 }), [['knotwolf_leather', 12], ['fine_thread', 2]]],
  ],
  tailoring: [
    ['millcloth_bolt', 'Bolt of Millcloth', 150, 'millcloth_bolt', [['millcloth', 2]]],
    ['millcloth_gloves', 'Millcloth Gloves', 155, g('millcloth_gloves', 'Millcloth Gloves', 'hands', CL, 31, 'magic', { int: 5, spi: 5 }), [['millcloth_bolt', 5], ['fine_thread', 1]]],
    ['millcloth_slippers', 'Millcloth Slippers', 160, g('millcloth_slippers', 'Millcloth Slippers', 'feet', CL, 32, 'magic', { int: 5, sta: 5 }), [['millcloth_bolt', 6], ['fine_thread', 1]]],
    ['millcloth_hood', 'Millcloth Hood', 165, g('millcloth_hood', 'Millcloth Hood', 'head', CL, 33, 'magic', { int: 6, spi: 5 }), [['millcloth_bolt', 7], ['fine_thread', 1]]],
    ['sluice_canvas_robe', 'Sluice Canvas Robe', 170, g('sluice_canvas_robe', 'Sluice Canvas Robe', 'chest', CL, 34, 'rare', { int: 8, sta: 8, crit: 1 }), [['millcloth_bolt', 9], ['sluice_canvas', 2]], WW],
    ['millcloth_robe', 'Millcloth Robe', 176, g('millcloth_robe', 'Millcloth Robe', 'chest', CL, 34, 'magic', { int: 6, sta: 5 }), [['millcloth_bolt', 10], ['fine_thread', 2]], 'world'],
    ['ledger_bound_book', 'Ledger-Bound Book', 180, g('ledger_bound_book', 'Ledger-Bound Book', 'off', 'book', 34, 'magic', { int: 6, spi: 5 }), [['millcloth_bolt', 5], ['vellum_scrap', 10]]],
    ['keepers_linen_bolt', 'Bolt of Keeper\'s Linen', 185, 'keepers_linen_bolt', [['keepers_linen', 2]]],
    ['keepers_linen_gloves', 'Keeper\'s Linen Gloves', 190, g('keepers_linen_gloves', 'Keeper\'s Linen Gloves', 'hands', CL, 36, 'magic', { int: 6, spi: 6 }), [['keepers_linen_bolt', 6], ['fine_thread', 1]]],
    ['keepers_linen_slippers', 'Keeper\'s Linen Slippers', 196, g('keepers_linen_slippers', 'Keeper\'s Linen Slippers', 'feet', CL, 36, 'magic', { int: 6, sta: 6 }), [['keepers_linen_bolt', 7], ['fine_thread', 1]]],
    ['keepers_linen_pack', 'Keeper\'s Linen Pack', 200, { bag: 'keepers_linen_pack' }, [['keepers_linen_bolt', 8], ['fine_thread', 3]]],
    ['keepers_linen_robe', 'Keeper\'s Linen Robe', 204, g('keepers_linen_robe', 'Keeper\'s Linen Robe', 'chest', CL, 37, 'magic', { int: 6, sta: 6 }), [['keepers_linen_bolt', 10], ['fine_thread', 2]]],
    ['bindery_vestments', 'Bindery Vestments', 212, g('bindery_vestments', 'Bindery Vestments', 'chest', CL, 38, 'rare', { int: 9, sta: 9, crit: 1 }), [['keepers_linen_bolt', 10], ['bindery_cloth', 2]], SS],
    ['keepers_linen_hood', 'Keeper\'s Linen Hood', 214, g('keepers_linen_hood', 'Keeper\'s Linen Hood', 'head', CL, 38, 'magic', { int: 7, spi: 5 }), [['keepers_linen_bolt', 9], ['fine_thread', 2]], 'world'],
    ['book_of_the_hour_garden', 'Book of the Hour Garden', 220, g('book_of_the_hour_garden', 'Book of the Hour Garden', 'off', 'book', 38, 'magic', { int: 7, spi: 5 }), [['keepers_linen_bolt', 6], ['vellum_scrap', 12]]],
  ],
  inscription: [
    ['millwort_ink', 'Millwort Ink', 150, 'millwort_ink', [['millwort', 2]]],
    ['scroll_of_vigor_vi', 'Scroll of Vigor VI', 155, 'scroll_of_vigor_vi', [['millwort_ink', 1], ['vellum_sheet', 1]]],
    ['scroll_of_might_vi', 'Scroll of Might VI', 160, 'scroll_of_might_vi', [['millwort_ink', 1], ['vellum_sheet', 1]]],
    ['millwort_quill', 'Millwort Quill', 166, g('millwort_quill', 'Millwort Quill', 'main', 'quill', 33, 'magic', { int: 6, spi: 5 }), [['millwort_ink', 3], ['vellum_sheet', 2], ['crow_feather', 2]]],
    ['ledger_keepers_quill', 'Ledger-Keeper\'s Quill', 170, g('ledger_keepers_quill', 'Ledger-Keeper\'s Quill', 'main', 'quill', 34, 'rare', { int: 8, sta: 8, crit: 1 }), [['millwort_ink', 4], ['washed_ledger', 2], ['weir_agate', 1]], WW],
    ['millrace_cipher', 'Millrace Cipher', 176, g('millrace_cipher', 'Millrace Cipher', 'off', 'book', 34, 'magic', { int: 6, sta: 5 }), [['millwort_ink', 3], ['vellum_sheet', 3]], 'world'],
    ['hourwort_ink', 'Hourwort Ink', 185, 'hourwort_ink', [['hourwort', 2]]],
    ['scroll_of_vigor_vii', 'Scroll of Vigor VII', 190, 'scroll_of_vigor_vii', [['hourwort_ink', 1], ['vellum_sheet', 1]]],
    ['scroll_of_might_vii', 'Scroll of Might VII', 196, 'scroll_of_might_vii', [['hourwort_ink', 1], ['vellum_sheet', 1]], 'world'],
    ['hourwort_quill', 'Hourwort Quill', 204, g('hourwort_quill', 'Hourwort Quill', 'main', 'quill', 37, 'magic', { int: 6, spi: 6 }), [['hourwort_ink', 3], ['vellum_sheet', 2], ['crow_feather', 2]]],
    ['sealed_page_quill', 'Sealed-Page Quill', 212, g('sealed_page_quill', 'Sealed-Page Quill', 'main', 'quill', 38, 'rare', { int: 9, sta: 9, crit: 1 }), [['hourwort_ink', 4], ['sealed_vellum', 2], ['chime_opal', 1]], SS],
    ['keepers_cipher', 'Keepers\' Cipher', 218, g('keepers_cipher', 'Keepers\' Cipher', 'off', 'book', 38, 'magic', { int: 7, sta: 5 }), [['hourwort_ink', 3], ['vellum_sheet', 4]]],
  ],
  cooking: [
    ['grilled_race_eel', 'Grilled Race Eel', 150, 'grilled_race_eel', [['race_eel', 1], ['cooking_salt', 1]]],
    ['river_haunch_roast', 'River Haunch Roast', 156, 'river_haunch_roast', [['river_haunch', 1], ['millwort', 1]]],
    ['weir_trout_bake', 'Weir Trout Bake', 164, 'weir_trout_bake', [['weir_trout', 1], ['sack_of_flour', 1]], 'world'],
    ['millers_supper', 'Miller\'s Supper', 172, 'millers_supper', [['river_haunch', 1], ['sack_of_flour', 1], ['pot_of_honey', 1]]],
    ['knotwolf_stew', 'Knotwolf Stew', 185, 'knotwolf_stew', [['knotwolf_haunch', 1], ['hourwort', 1], ['cooking_salt', 1]]],
    ['undershot_char_fillet', 'Undershot Char Fillet', 195, 'undershot_char_fillet', [['undershot_char', 1], ['cooking_salt', 1]]],
    ['gardeners_pear_tart', 'Gardener\'s Pear Tart', 205, 'gardeners_pear_tart', [['sack_of_flour', 1], ['pot_of_honey', 1], ['hourwort', 1]], 'world'],
    ['keepers_feast', 'Keepers\' Feast', 215, 'keepers_feast', [['knotwolf_haunch', 1], ['undershot_char', 1], ['pot_of_honey', 1], ['hourwort', 1]]],
  ],
  first_aid: [
    ['millcloth_bandage', 'Millcloth Bandage', 155, 'millcloth_bandage', [['millcloth', 1]]],
    ['heavy_millcloth_bandage', 'Heavy Millcloth Bandage', 175, 'heavy_millcloth_bandage', [['millcloth', 2]]],
    ['keepers_linen_bandage', 'Keeper\'s Linen Bandage', 195, 'keepers_linen_bandage', [['keepers_linen', 1]]],
    ['heavy_keepers_linen_bandage', 'Heavy Keeper\'s Linen Bandage', 215, 'heavy_keepers_linen_bandage', [['keepers_linen', 2]]],
  ],
};

// ---------------------------------------------------------------- gathering nodes (the professions.js NODE_KINDS shape)
export const NODE_KINDS3 = {
  riverlode_seam: { id: 'riverlode_seam', name: 'Riverlode Seam', prof: 'mining', kind: 'ore', skill: 150, item: 'riverlode_ore', stone: 'race_stone', sand: null, rare: 'weir_agate', sprite: 'gather_riverlode', color: '#7ad0e0' },
  keepstone_seam: { id: 'keepstone_seam', name: 'Keepstone Seam', prof: 'mining', kind: 'ore', skill: 185, item: 'keepstone_ore', stone: 'cloister_stone', sand: null, rare: 'chime_opal', sprite: 'gather_keepstone', color: '#f0e0b0' },
  millwort: { id: 'millwort', name: 'Millwort', prof: 'herbalism', kind: 'herb', skill: 150, item: 'millwort', rare: 'starseed', sprite: 'gather_millwort', color: '#7fd0a8' },
  hourwort_bed: { id: 'hourwort_bed', name: 'Hourwort Bed', prof: 'herbalism', kind: 'herb', skill: 185, item: 'hourwort', rare: 'starseed', sprite: 'gather_hourwort', color: '#d0a8ff' },
};
/** Areas that are zones of their own (not world regions): the points in src/data/prof_nodes.js are that zone's tiles. */
export const NODE_AREAS3 = {
  millrace: { zone: 'millrace', name: 'the Millrace', ore: 'riverlode_seam', herb: 'millwort', level: 32 },
  keepers_terrace: { zone: 'keepers_terrace', name: 'Keepers\' Terrace', ore: 'keepstone_seam', herb: 'hourwort_bed', level: 37 },
};

// ---------------------------------------------------------------- drops (appended to the professions2.js tables)
/** Skinning tiers by the skill a corpse needs ((level - 4) x 5): level 30 and up, level 37 and up. */
export const SKIN_TIERS3 = [[130, 'race_hide'], [165, 'knotwolf_hide']];
/** Cloth by foe level, and meat from beasts that have none of their own. */
export const CLOTH_TIERS3 = [[31, 'millcloth'], [36, 'keepers_linen']];
export const MEAT_TIERS3 = [[31, 'river_haunch'], [36, 'knotwolf_haunch']];
/** World Pattern bands for Pattern skill 150 to 179, 180 to 209 and 210 and up (foe levels; the first band that holds a
 *  foe's level is the one it rolls). */
export const WORLD_PATTERN_BANDS3 = [[31, 35], [36, 37], [38, 40]];
/** Fishing waters (the professions2.js FISH.areas shape) and the bands for an unnamed area past level 30. */
export const FISH_AREAS3 = {
  millrace: { skill: 150, name: 'the Millrace', catch: [['race_eel', 55], ['weir_trout', 45]], rare: ['starfin', 0.03] },
  weir_works: { skill: 196, name: 'the Weir Works', catch: [['undershot_char', 60], ['race_eel', 40]], rare: ['starfin', 0.04] },
};
export const FISH_BANDS3 = [[30, 'ember'], [36, 'millrace'], [99, 'weir_works']];
/** Boss Patterns: the Weir Works' one boss drops all five crafts' (a cave: 0.2 a kill, as the live caves); the Sealed
 *  Stacks' three bosses share theirs (0.16 a kill, as the Barrow and the Watchtower). Each place's materials with them. */
export const BOSS_DROPS3 = {
  weir_works: { patterns: ['spoke_iron_greaves', 'spoke_riveted_jerkin', 'sluice_canvas_robe', 'flask_of_the_millrace', 'ledger_keepers_quill'], patternChance: 0.2,
    mats: [['spoke_iron', 0.5, 1, 2], ['undershot_water', 0.5, 1, 2], ['sluice_canvas', 0.4, 1, 2], ['washed_ledger', 0.4, 1, 2]] },
  sealed_stacks: { patterns: ['shelf_iron_greathelm', 'shelf_iron_brigandine', 'bindery_vestments', 'flask_of_the_keepers', 'sealed_page_quill'], patternChance: 0.16,
    mats: [['shelf_iron', 0.4, 1, 2], ['unread_ink', 0.4, 1, 2], ['bindery_cloth', 0.4, 1, 2], ['sealed_vellum', 0.4, 1, 2]] },
};
/** The crafted gear ids of this rank (new on 2026-11-29: no save older than that holds one; qa/tests/dloot.test.mjs). */
export const GEAR3_IDS = Object.freeze(Object.fromEntries(Object.values(RECIPES3).flat().filter((r) => r[3] && r[3].gear).map((r) => [r[3].gear[0], true])));
