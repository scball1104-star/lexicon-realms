// The List-Writer's Scriptorium (cap 50, stage 4, 2026-12-01; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 2;
// Scott's 24 h default applied 2026-12-01 21:33 ET: decisions 1, 5, 9, 13, 15 and 18 as recommended). The capstone
// dungeon on the Last Headland: a tall cold hall of writing where every list you were ever on was copied. Plain data
// plus applyScriptorium(content), run in src/data/maps/index.js buildContent. The place is src/data/dungeons.js
// scriptorium and tools/maps/zone_scriptorium.mjs; the three fights' own rules are src/sim/scripts_s4.js (content.s4Bosses).
//
//   sc_copyist          the scriptorium's clerks (47 to 49): casters, throw ink (a short slow)
//   sc_loose_leaf       pages that got up off the floor: fast, light, flying
//   sc_ledger_warden    a case of ledgers that walks: slow, heavy
//   sc_rubricator       boss 1 (48), the Copy Hall's east end. Ruled lines: a red line warning beside a hero, then a wall
//                       of red ink for 12 s (8 s alone); three walls round one hero box them in (rooted 2 s). At half he
//                       rules the floor into a grid: for 3 s only the marked squares are safe. Frenzy at 300 s.
//   sc_fair_copy        boss 2 (49), the Copy Hall's west end. Every 25 s it makes an ink copy of one hero (40% of that
//                       hero's health; 25% and slow alone) that walks to the copy desk; if it gets there the boss mends
//                       10%. Kill it or hold it. Frenzy at 300 s.
//   sc_ink_copy         the Fair Copy's ink copy (its add)
//   sc_hand_at_the_desk the last boss (50), the Writing Room. The desk does not move. Listing: every 20 s a line of ink
//                       runs from the desk to one hero over 5 s and pulls them to the desk, held 3 s (no damage); a friend
//                       on the line blots it, a lone hero steps on an ink-well pad. Margin: from 60%, every 30 s the outer
//                       ring of the floor goes blank (-3% damage and healing done a second there, up to 5); the safe floor
//                       never shrinks under a 6-tile ring round the dais. The Page: at 20% Listing every 12 s. Frenzy 300 s.
//                       Death: a page on the desk with the names of the heroes in the room, and a line under them still wet.
//   drops               rares ilvl 49 from bosses 1 and 2, the Hand's rare at ilvl 50 and the five scriptorium legendaries
//                       (dungeons.js; lane s4legend's items, kept only when the content has them), the daily chest (55
//                       minutes of XP, ilvl 50), named magic ilvl 48 from the way in (8%), one crafting Pattern per
//                       crafting profession from the three bosses (Keeper rank, 300; the Cold Blue Ink they need drops too)
//   quests              #12 A Page With Your Name (50), the chain's end: the three bosses and the page, back to Odile Fenn
//                       (lane s4zone's cartographer, found by name; #11 The Scriptorium Door is s4zone's). Turning it in
//                       teaches the Vellum Grey (lane s4mount's reward hook, src/sim/scripts_s4.js chainReward)
//
// Every name, card, yell and line here is a DRAFT for Scott: plain, short, original, no em or en dashes.
import { MOBS, MOB_SPRITES, MOB_ABILITIES as WORLD_MOB_ABILITIES, mobStats } from './mobs.js';
import { questItem, rewardGear, whereIn, questGold } from './band20.js';
import { makeGear } from './rares.js';
import { ktQuestXp } from './terrace_quests.js';

// ---------------------------------------------------------------- moves
const A = WORLD_MOB_ABILITIES;
export const SC_MOB_ABILITIES = {
  // a Copyist's thrown ink: the ink spit's shape (a short slow), a little quicker
  mob_copyists_ink: { ...A.mob_ink_spit, id: 'mob_copyists_ink', name: 'Thrown Ink', castTime: 1.8 },
  mob_leaf_edge: { ...A.mob_paper_cut, id: 'mob_leaf_edge', name: 'Leaf Edge' },
  // a Ledger Warden's slam where its target stood
  mob_ledger_slam: { id: 'mob_ledger_slam', name: 'Ledger Slam', school: 'physical', castTime: 1.8, telegraph: 'circle', cooldown: 11, gcd: true, target: 'ground',
    range: { min: 0, max: 56 }, area: { shape: 'circle', radius: 30, at: 'ground' }, effects: [{ type: 'damage', to: 'enemies', mobHit: 2.0, canCrit: false }] },
  // the Rubricator's own stroke between rulings
  mob_red_stroke: { ...A.mob_paper_cut, id: 'mob_red_stroke', name: 'Red Stroke', cooldown: 8 },
  // the Fair Copy's bolt
  mob_copied_word: { ...A.mob_chilling_touch, id: 'mob_copied_word', name: 'Copied Word', school: 'shadow', cooldown: 6 },
  // the Hand's blot: it writes at anyone in the room (it never leaves the desk, so its reach is the whole Writing Room)
  mob_hand_blot: { ...A.mob_chilling_touch, id: 'mob_hand_blot', name: 'Blot', school: 'shadow', castTime: 2.2, cooldown: 0, range: { min: 0, max: 420 } },
  // the red slots (src/sim/boss_mech.js casts them on their own timers)
  bf_spilled_draft: { id: 'bf_spilled_draft', name: 'Spilled Draft', school: 'shadow', castTime: 2.0, telegraph: 'circle', red: true, mobHit: 1.8,
    area: { shape: 'circle', radius: 36, at: 'ground' } },
  bf_falling_ink: { id: 'bf_falling_ink', name: 'Falling Ink', school: 'shadow', castTime: 2.0, telegraph: 'circle', red: true, mobHit: 1.8,
    area: { shape: 'circle', radius: 36, at: 'ground' } },
};
Object.assign(WORLD_MOB_ABILITIES, { mob_copyists_ink: SC_MOB_ABILITIES.mob_copyists_ink, mob_leaf_edge: SC_MOB_ABILITIES.mob_leaf_edge,
  mob_ledger_slam: SC_MOB_ABILITIES.mob_ledger_slam, mob_red_stroke: SC_MOB_ABILITIES.mob_red_stroke, mob_copied_word: SC_MOB_ABILITIES.mob_copied_word,
  mob_hand_blot: SC_MOB_ABILITIES.mob_hand_blot });

// ---------------------------------------------------------------- the fights' numbers (src/sim/scripts_s4.js reads them)
// Seconds, tiles, swings of the boss's own blow. `solo` rows are what a lone hero gets: a time tax, never a one-shot.
export const SC = Object.freeze({
  rubricator: Object.freeze({ kind: 'rubricator', first: 6, every: 9, warn: 1.6, walls: 2, wall: 12, soloWall: 8, len: 7, width: 1, offset: 2.5, swings: 1.0, soloSwings: 0.6,
    box: { walls: 3, radius: 3.5, root: 2, again: 6 },
    grid: { at: 0.5, warn: 2.5, last: 3, reach: 9, square: 1.4, swings: 0.6, soloSwings: 0.35 },
    title: 'RULED LINES', line: 'Step off the red line. Three walls round you box you in', gridTitle: 'THE GRID', gridLine: 'Only the blue squares are safe' }),
  fair_copy: Object.freeze({ kind: 'fair_copy', add: 'sc_ink_copy', first: 10, every: 25, hp: 0.4, soloHp: 0.25, speed: 0.55, soloSpeed: 0.3, mend: 0.1,
    strikeEvery: 4, strikeSwings: 0.5, soloStrikeSwings: 0.35, desk: Object.freeze([11, 46]), reachDesk: 1.4,
    title: 'INK COPY', line: 'Kill the copy or hold it before it reaches the copy desk' }),
  hand: Object.freeze({ kind: 'hand', first: 8, every: 20, faster: Object.freeze({ below: 0.2, every: 12 }), travel: 5, hold: 3, blot: 1.25, wellR: 1.1,
    wells: Object.freeze([[38, 12], [46, 12]]), pullTo: Object.freeze([42, 12]),
    margin: Object.freeze({ from: 0.6, every: 30, rings: Object.freeze([14, 10, 6]), min: 6, center: Object.freeze([42.5, 9.5]), fade: 0.03, max: 5, decay: 2 }),
    title: 'LISTING', line: 'Stand on the ink line to blot it. Alone: step on an ink-well', marginTitle: 'THE MARGIN', marginLine: 'The outer floor is blank. Stay near the desk' }),
  frenzyAfter: 300,
});
const frenzy = (yell) => ({ after: SC.frenzyAfter, yell, mods: [{ stat: 'damageDone', mul: 1.4 }, { stat: 'attackSpeed', mul: 1.25 }] });

// ---------------------------------------------------------------- the trash and the bosses
export const SC_MOBS = {
  sc_copyist: { name: 'Copyist', level: [47, 49], family: 'spirit', kind: 'caster', behavior: 'aggressive', aggroRadius: 96, speed: 60, wander: 1, flee: null,
    abilities: [{ id: 'mob_copyists_ink' }], loot: { junk: 'snapped_nib', table: [] } },
  sc_loose_leaf: { name: 'Loose Leaf', level: [47, 49], family: 'spirit', kind: 'normal', traits: ['fast'], behavior: 'aggressive', aggroRadius: 88, speed: 70, wander: 1, flee: null, flying: true,
    abilities: [{ id: 'mob_leaf_edge' }], loot: { junk: 'blotted_quire', table: [] } },
  sc_ledger_warden: { name: 'Ledger Warden', level: [48, 49], family: 'construct', kind: 'normal', traits: ['heavy'], behavior: 'aggressive', aggroRadius: 80, speed: 46, wander: 0, flee: null,
    abilities: [{ id: 'mob_ledger_slam' }], loot: { junk: 'blotted_quire', table: [] } },
  sc_rubricator: { name: 'The Rubricator', level: [48, 48], family: 'spirit', kind: ['elite'], elite: true, boss: true, behavior: 'elite', aggroRadius: 96, speed: 52, wander: 0,
    leash: 480, flee: null, attackSpeed: 2.6,
    card: 'THE RUBRICATOR. He rules the page before anyone may write on it.',
    deathLine: 'The Rubricator lays down his rule. The red lines on the floor dry brown and crack.',
    abilities: [{ id: 'mob_red_stroke' }],
    fight: { phases: [], frenzy: frenzy('The Rubricator rules faster than the ink can dry.') },
    loot: { junk: 'snapped_nib', table: [], gear: 'elite' } },
  sc_fair_copy: { name: 'The Fair Copy', level: [49, 49], family: 'spirit', kind: ['elite', 'caster'], elite: true, boss: true, behavior: 'elite', aggroRadius: 96, speed: 50, wander: 0,
    leash: 480, flee: null, attackSpeed: 2.4,
    card: 'THE FAIR COPY. Whatever comes through the door, it copies.',
    deathLine: 'The Fair Copy runs, the way wet ink runs, and leaves a clean page behind it.',
    abilities: [{ id: 'mob_copied_word' }],
    fight: { phases: [], frenzy: frenzy('The Fair Copy copies itself over and over, darker every time.') },
    loot: { junk: 'snapped_nib', table: [], gear: 'elite' } },
  sc_ink_copy: { name: 'Ink Copy', level: [49, 49], family: 'spirit', kind: 'normal', behavior: 'aggressive', aggroRadius: 0, speed: 0, wander: 0, flee: null, stationary: true,
    respawnInFight: false, abilities: [], loot: { junk: 'blotted_quire', table: [] } },
  sc_hand_at_the_desk: { name: 'The Hand at the Desk', level: [50, 50], family: 'spirit', kind: ['elite', 'caster'], elite: true, boss: true, behavior: 'elite', aggroRadius: 112, speed: 0, wander: 0,
    leash: 640, flee: null, attackSpeed: 2.6, stationary: true,
    card: 'THE HAND AT THE DESK. It does not stop writing. It never has.',
    deathLine: 'The Hand lifts, and lays the quill down.',
    abilities: [{ id: 'mob_hand_blot' }],
    fight: { phases: [], frenzy: frenzy('The quill scratches so fast the nib burns white.') },
    loot: { junk: 'snapped_nib', table: [{ item: 'sc_page_with_your_name', chance: 1.0, quest: 'sc_a_page_with_your_name' }], gear: 'elite' } },
};
// the bosses on the Sealed Stacks' knobs (src/data/sealed_stacks.js SS_TUNE), set against the party bot at the cap
// (qa/sim/scriptorium_times.mjs: four heroes at 50, each boss over the 60 s floor; each class alone clears it)
const SC_TUNE = {
  sc_rubricator: { hpMult: 1.45, dmgMult: 0.3 },
  sc_fair_copy: { hpMult: 1.3, dmgMult: 0.28 },
  sc_ink_copy: { hpMult: 0.5, dmgMult: 0.3 },
  sc_hand_at_the_desk: { hpMult: 1.45, dmgMult: 0.3 },
};
export const SC_MOB_SPRITES = {
  sc_copyist: { sprite: 'page_binder', lq: 'page_binder' },
  sc_loose_leaf: { sprite: 'page_wraith', lq: 'page_wraith' },
  sc_ledger_warden: { sprite: 'tower_sentinel', lq: 'glass_sentinel' },
  sc_rubricator: { sprite: 'page_binder', lq: 'echo_warden' },
  sc_fair_copy: { sprite: 'ink_wraith', lq: 'borrowed_shadow' },
  sc_ink_copy: { sprite: 'ink_wraith', lq: 'borrowed_shadow' },
  sc_hand_at_the_desk: { sprite: 'ink_blot', lq: 'ink_blot' },
};
for (const [id, m] of Object.entries(SC_MOBS)) {
  MOB_SPRITES[id] = SC_MOB_SPRITES[id];
  MOBS[id] = m;
  m.id = id; m.sprite = SC_MOB_SPRITES[id].sprite; m.spriteLq = SC_MOB_SPRITES[id].lq; m.faction = 'hostile'; m.school = 'physical';
  m.elite = !!m.elite; m.leash = m.leash || 640;
  if (SC_TUNE[id]) Object.assign(m, SC_TUNE[id]);
  m.xp = null;
  const st = mobStats(id, m.level[0]);
  Object.assign(m, { hp: st.hp, damage: st.damage, attackSpeed: st.attackSpeed, armor: st.armor });
  m.loot.gold = st.gold;
  m.respawn = m.boss ? 360 : 90;
}

/** The three fights on the live boss frame (src/data/boss_fights.js shape, merged by applyBossFights): gates and the red
 *  slot. Their own mechanics (ruled walls, the grid, ink copies, Listing, the Margin) are src/sim/scripts_s4.js's. */
export const SC_FIGHTS = {
  sc_rubricator: { first: 'Ruling', soloGuard: false, gates: [{ at: 0.5, name: 'The Grid', yell: 'THE WHOLE PAGE. RULED. NOTHING WRITTEN OUTSIDE THE LINES.' }], mechs: [] },
  sc_fair_copy: { first: 'Copying', soloGuard: false, gates: [{ at: 0.5, name: 'A Cleaner Copy', yell: 'A CLEANER COPY. A BETTER ONE. HOLD STILL.' }], mechs: [],
    red: { id: 'bf_spilled_draft', every: 14, soloHit: 1.0 } },
  sc_hand_at_the_desk: { first: 'Listing', soloGuard: false, gates: [{ at: SC.hand.margin.from, name: 'The Margin', yell: 'The Hand writes faster. Round the edge of the room, the floor goes blank.' },
    { at: SC.hand.faster.below, name: 'The Page', yell: 'THE PAGE IS NEARLY FULL. ONE MORE NAME. ONE MORE.' }], mechs: [],
    red: { id: 'bf_falling_ink', every: 13, soloHit: 1.0 } },
};
/** content.s4Bosses (src/sim/scripts_s4.js): template -> its rules. */
export const SC_BOSSES = { sc_rubricator: SC.rubricator, sc_fair_copy: SC.fair_copy, sc_hand_at_the_desk: SC.hand };

// ---------------------------------------------------------------- items
const junk = (id, name, value) => Object.freeze({ id, name, rarity: 'common', kind: 'junk', slot: null, stack: 20, value, level: 1, reqLevel: 1, icon: 'slime_ink' });
export const SC_ITEMS = {
  snapped_nib: junk('snapped_nib', 'Snapped Nib', 52), blotted_quire: junk('blotted_quire', 'Blotted Quire', 50),
  sc_page_with_your_name: questItem('sc_page_with_your_name', 'A Page With Your Name', 'Your name, in a careful hand. Under it, the names of the friends who came in with you. Under those, a line, still wet.', 'icon_key'),
};
const g = (id, name, slot, type, ilvl, stats = null, rarity = 'magic') => rewardGear(SC_ITEMS, id, name, slot, type, ilvl, stats, rarity);
// the Rubricator's and the Fair Copy's rares (src/data/dungeons.js scriptorium.drops), ilvl 49
g('rubricators_red_maul', "Rubricator's Red Maul", 'main', 'sword', 49, null, 'rare'); g('ruling_knives', 'Ruling Knives', 'main', 'dagger', 49, null, 'rare');
g('margin_line_longbow', 'Margin-Line Longbow', 'two', 'bow', 49, null, 'rare'); g('red_letter_rod', 'Red Letter Rod', 'main', ['rod', 'quill'], 49, null, 'rare');
g('rubricators_mantle', "Rubricator's Mantle", 'chest', 'class', 49, null, 'rare'); g('ruled_page_charm', 'Ruled Page Charm', 'trinket', null, 49, null, 'rare');
g('fair_copy_maul', 'Fair Copy Maul', 'main', 'sword', 49, null, 'rare'); g('copied_knives', 'Copied Knives', 'main', 'dagger', 49, null, 'rare');
g('second_draft_longbow', 'Second Draft Longbow', 'two', 'bow', 49, null, 'rare'); g('copy_desk_rod', 'Copy Desk Rod', 'main', ['rod', 'quill'], 49, null, 'rare');
g('fair_copy_mantle', 'Fair Copy Mantle', 'chest', 'class', 49, null, 'rare'); g('ink_double_charm', 'Ink Double Charm', 'trinket', null, 49, null, 'rare');
// the Hand's rare (scriptorium.rare), ilvl 50
g('hand_at_the_desk_cowl', 'Cowl of the Hand at the Desk', 'head', 'class', 50, null, 'rare'); g('still_wet_charm', 'Still Wet Charm', 'trinket', null, 50, null, 'rare');
g('listed_leggings', 'Listed Leggings', 'legs', 'class', 50, null, 'rare'); g('cold_nib_rod', 'Cold Nib Rod', 'main', ['rod', 'quill'], 50, null, 'rare');
// the chain's rewards (#12), ilvl 50
g('page_with_your_name_mantle', 'Mantle of the Written Name', 'chest', 'class', 50); g('wet_line_gloves', 'Wet Line Gloves', 'hands', 'class', 50);
g('blank_margin_charm', 'Blank Margin Charm', 'trinket', null, 50);
// named magic pieces from the way in: any foe in a scriptorium copy, 8%, fixed stats at ilvl 48 (src/sim/loot.js `zone`)
export const SC_NAMED_ROWS = [
  ['copy_hall_boots', 'Copy Hall Boots', 'feet', 'class', 48, { main: 9, sta: 9 }],
  ['ink_stained_gloves', 'Ink-Stained Gloves', 'hands', 'class', 48, { main: 9, sta: 8 }],
  ['porters_hood', "Porter's Hood", 'head', 'class', 48, { main: 9, sta: 9 }],
  ['loose_leaf_charm', 'Loose Leaf Charm', 'trinket', null, 48, { main: 8, sta: 9 }],
];
export const SC_NAMED_BAND = Object.freeze({ from: 46, to: 50, chance: 0.08, zone: 'scriptorium', items: SC_NAMED_ROWS.map((r) => r[0]) });
for (const [id, name, slot, type, ilvl, stats] of SC_NAMED_ROWS) SC_ITEMS[id] = makeGear(id, name, slot, type, ilvl, 'magic', stats, { band: [SC_NAMED_BAND.from, SC_NAMED_BAND.to] });

// ---------------------------------------------------------------- crafting Patterns (decision 15: one per craft)
// Keeper rank Patterns (skill 296 to 300, the top of the live ranks: no new rank), ilvl 48 rares, from the three bosses
// (the professions BOSS_DROPS shape: 0.16 a kill, a Barrow Deep / Stacks sized dungeon). Their reagents are the Keeper
// rank's live materials plus Cold Blue Ink, which the bosses drop. applyScriptorium adds them to content.professions
// (recipes, bossDrops) and content.items; the professions data files are not touched.
const SRC = 'boss:scriptorium', PM = ['plate', 'mail'], LM = ['leather', 'mail'], CL = 'cloth';
export const SC_PATTERN_ROWS = [
  ['smithing', 'rubric_iron_greathelm', 'Rubric-Iron Greathelm', 298, ['rubric_iron_greathelm', 'Rubric-Iron Greathelm', 'head', PM, 48, { main: 11, sta: 11, crit: 1 }], [['lampstone_bar', 14], ['cold_blue_ink', 2], ['cairn_spar', 1]]],
  ['leatherwork', 'copy_hall_jerkin', 'Copy Hall Jerkin', 298, ['copy_hall_jerkin', 'Copy Hall Jerkin', 'chest', LM, 48, { main: 11, sta: 11, crit: 1 }], [['dusk_hound_leather', 14], ['cold_blue_ink', 2], ['perfect_pelt', 1]]],
  ['tailoring', 'writing_room_vestments', 'Writing Room Vestments', 298, ['writing_room_vestments', 'Writing Room Vestments', 'chest', CL, 48, { int: 11, sta: 11, crit: 1 }], [['lampwick_bolt', 12], ['cold_blue_ink', 2]]],
  ['alchemy', 'flask_of_cold_ink', 'Flask of Cold Ink', 296, null, [['wickreed', 4], ['cold_blue_ink', 1], ['cairn_spar', 1], ['lantern_glass_vial', 1]]],
  ['inscription', 'list_writers_quill', "List-Writer's Quill", 300, ['list_writers_quill', "List-Writer's Quill", 'main', 'quill', 48, { int: 11, sta: 11, crit: 1 }], [['wickreed_ink', 4], ['cold_blue_ink', 2], ['cairn_spar', 1]]],
];
/** The Patterns' crafted gear (ilvl 48 rares), built once here; addPatterns puts them in content.items. */
export const SC_CRAFTED = {};
for (const [, , , , gear] of SC_PATTERN_ROWS) if (gear) { const [gid, gname, slot, type, ilvl, stats] = gear; SC_CRAFTED[gid] = makeGear(gid, gname, slot, type, ilvl, 'rare', stats, { crafted: true }); }
/** The professions BOSS_DROPS row for the scriptorium (src/sim/professions.js bossDrops reads content.professions). */
export const SC_BOSS_DROPS = { patterns: SC_PATTERN_ROWS.map((r) => r[1]), patternChance: 0.16, mats: [['cold_blue_ink', 0.5, 1, 2]] };

/** content -> the Patterns' recipes, items and boss row. Cloned from the live shapes so the professions files stay put. */
function addPatterns(C) {
  const P = C.professions;
  if (!P || !P.recipes || !P.bossDrops) return C;
  const items = { ...C.items }, recipes = { ...P.recipes };
  const soot = items.lampblack_soot;
  items.cold_blue_ink = { ...(soot || { rarity: 'magic', kind: 'material', slot: null, stack: 20, value: 30, level: 48, reqLevel: 1, icon: 'slime_ink' }),
    id: 'cold_blue_ink', name: 'Cold Blue Ink', text: 'Ink from the List-Writer\'s desk. It does not dry, and it is colder than the room.' };
  const flask = items.flask_of_stolen_light;
  const profName = (p) => ((P.list || {})[p] || {}).name || p;
  for (const [prof, id, name, skill, gear, reagents] of SC_PATTERN_ROWS) {
    let makes;
    if (gear) { items[gear[0]] = SC_CRAFTED[gear[0]]; makes = { item: gear[0], qty: 1 }; }
    else {   // the alchemist's flask: the Wick-Eater's flask, colder (an hour's buff, the same shape)
      items[id] = { ...(flask || { kind: 'consumable', slot: null, stack: 20, rarity: 'rare', level: 48, reqLevel: 45, use: null }), id, name, text: 'A flask of the List-Writer\'s ink, warmed just enough to drink. It tastes of nothing and steadies the hand.', value: 60 };
      makes = { item: id, qty: 1 };
    }
    recipes[id] = { id, name, skill, makes, reagents, source: SRC, prof };
    const pid = `pattern_${id}`;
    items[pid] = { id: pid, name: `Pattern: ${name}`, rarity: 'rare', kind: 'pattern', slot: null, stack: 1, value: Math.max(2, Math.round(skill / 4)), level: 1, reqLevel: 1,
      classes: null, bagSlots: 0, stats: {}, recipe: id, prof, use: { kind: 'learn_recipe', recipe: id, cooldown: 0, group: 'pattern' }, icon: 'pi_pattern_gold',
      text: `Teaches ${profName(prof)}: ${name}. Needs ${profName(prof)} ${skill}.` };
  }
  return { ...C, items, professions: { ...P, recipes, bossDrops: { ...P.bossDrops, scriptorium: SC_BOSS_DROPS } } };
}

// ---------------------------------------------------------------- the last boss's legendary roll (brief section 5)
/** Lane s4legend's five (SKILL_LEGENDARIES, dungeon 'scriptorium'), on the live rule (the Sealed Stacks' chance and step). */
export const SC_LEGEND = Object.freeze({ legendary: Object.freeze(['margin_door', 'last_desk_lamp', 'the_fair_copy', 'surveyors_brim', 'penknife']),
  legend: Object.freeze({ chance: 0.1, step: 0.025 }), legendIlvl: 50 });

// ---------------------------------------------------------------- the chain's end (#12)
// The Far Margin's people and #11 are lane s4zone's: Odile Fenn is found by her name in the content (`fm_odile` if absent),
// and #12 needs #11 ("The Scriptorium Door", found by name) when the content has it.
export const SC_GIVER_NAME = 'Odile Fenn', SC_GIVER_FALLBACK = 'fm_odile', SC_DOOR_QUEST_NAME = 'The Scriptorium Door';
export const SC_CHAIN_QUEST = 'sc_a_page_with_your_name';
const DOOR_AT = whereIn('far_margin')(72, 18, 3);      // the door in the scriptorium's south gable (s4zone SCRIPT_DOOR)
export const SC_CHAIN_LEVEL = 50, SC_CHAIN_SIZE = 0.9;
function chainQuest(giver, doorQuest) {
  return {
    id: SC_CHAIN_QUEST, num: 712, name: 'A Page With Your Name', level: SC_CHAIN_LEVEL, minLevel: 49, zone: 'far_margin', rewardRarity: 'magic', place: 'scriptorium',
    giver, turnIn: giver, giveOnAccept: [], requires: { quests: doorQuest ? [doorQuest] : [], cls: null, level: 49 }, chain: { id: 'far_margin', step: 12 },
    objectives: [
      { kind: 'kill', mob: 'sc_rubricator', count: 1, where: [DOOR_AT], label: 'The Rubricator (the Copy Hall, east)' },
      { kind: 'kill', mob: 'sc_fair_copy', count: 1, where: [DOOR_AT], label: 'The Fair Copy (the Copy Hall, west)' },
      { kind: 'kill', mob: 'sc_hand_at_the_desk', count: 1, where: [DOOR_AT], label: 'The Hand at the Desk (the Writing Room)' },
      { kind: 'collect', item: 'sc_page_with_your_name', count: 1, where: [DOOR_AT], label: 'The page on the desk' },
    ],
    rewards: { items: [], choice: ['page_with_your_name_mantle', 'wet_line_gloves', 'blank_margin_charm'], xp: ktQuestXp(SC_CHAIN_LEVEL, SC_CHAIN_SIZE), gold: questGold(SC_CHAIN_LEVEL, SC_CHAIN_SIZE) },
    text: {
      offer: "Every survey I ever drew stops at that headland, and every one of them was copied in there before the ink was dry. The door is open now. Past the lodge is a hall of desks, and past that a room where something is still writing. Go in. Stop the hand. Bring me whatever is on the desk.",
      progress: 'Through the Copy Hall, past the Rubricator and the Fair Copy, into the Writing Room. When the ink comes for you, stand on it together.',
      complete: "Let me see. That is your name. And these are your friends, all of them, in the same hand. The line under them is still wet. So it was not finished. Nothing out here ever is. Keep the page. Take the grey from the headland pasture. She was waiting for a name too.",
    },
  };
}

/** content -> content with the scriptorium's foes, moves, fights, items, Patterns, chain and drop band merged in. */
export function applyScriptorium(C) {
  const npcs = C.npcs || {};
  const giver = Object.keys(npcs).find((id) => (npcs[id].name || '') === SC_GIVER_NAME) || SC_GIVER_FALLBACK;
  const doorQuest = Object.keys(C.quests || {}).find((id) => (C.quests[id].name || '') === SC_DOOR_QUEST_NAME) || null;
  const items = { ...C.items, ...SC_ITEMS };
  // the five scriptorium legendaries are lane s4legend's: the roll goes on only with the ones the content has (all five
  // once it is merged; before that, none, and no roll)
  const D = (C.dungeons || {}).scriptorium;
  const have = ((D && D.legendary) || SC_LEGEND.legendary).filter((id) => items[id]);
  let dungeons = C.dungeons;
  if (D && have.length) dungeons = { ...C.dungeons, scriptorium: { ...D, legendary: have, legend: { ...SC_LEGEND.legend }, legendIlvl: SC_LEGEND.legendIlvl } };
  else if (D) { const { legendary, legend, legendIlvl, ...rest } = D; void legendary; void legend; void legendIlvl; dungeons = { ...C.dungeons, scriptorium: rest }; }
  return addPatterns({
    ...C,
    dungeons,
    mobs: { ...C.mobs, ...SC_MOBS },
    mobAbilities: { ...C.mobAbilities, ...SC_MOB_ABILITIES },
    items,
    quests: { ...C.quests, [SC_CHAIN_QUEST]: chainQuest(giver, doorQuest) },
    sideQuests: [...(C.sideQuests || []), SC_CHAIN_QUEST],
    dropRules: { ...C.dropRules, named: [...((C.dropRules && C.dropRules.named) || []), SC_NAMED_BAND] },
    bossFights: { ...(C.bossFights || {}), ...SC_FIGHTS },
    s4Bosses: { ...(C.s4Bosses || {}), ...SC_BOSSES },
    s4Chain: { quest: SC_CHAIN_QUEST, mount: 'vellum_grey', source: 'scriptorium_chain' },
  });
}
