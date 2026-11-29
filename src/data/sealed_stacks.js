// The Sealed Stacks (cap 40, stage 2, 2026-11-28; D:/LQOnline/stage2/BRIEF_cap40_terrace_stacks.md section 4.1; Scott
// approved the brief the same day with every default: the three fights as drafted, the existing legendary pool at ilvl
// 40, sets left to the sets lane). Plain data plus applySealedStacks(content), run in src/data/maps/index.js buildContent
// right after applyTerrace. The place is src/data/dungeons.js sealed_stacks and tools/maps/zone_sealed_stacks.mjs; its
// trash is the Unread (here) with the Terrace's Crossed-off and Tenders (src/data/terrace_foes.js).
//
//   ss_shelver       boss 1 (38), the Sorting Room. Reshelve: a line toward a hero (a ground warning); a hero caught in it
//                    is pinned to the shelf, 3 s (1.5 s alone), and a friend at their side pulls them free. Toppling
//                    stacks: a circle where a shelf comes down, every 15 s (its red slot). Frenzy at 300 s.
//   ss_blotter       boss 2 (39), the Bindery. Soak: ink pools under the heroes' feet; standing in one slows you and drains
//                    your resource; the Blotter drinks a pool it stands in and mends, so tank it off the pools. At half
//                    it tears in two: each half a third of its health, the same rules. Frenzy at 300 s.
//   ss_underreader   the last boss (40), the Seal Room. Reading: a 3 s channel on one hero; if it finishes and the
//                    Underreader can still see them, a 4 s silence and a modest hit. Interrupt it, or step behind a stack.
//                    At half it reads faster and calls two of the Crossed-off from the shelves. Alone it is a time tax,
//                    never a one-shot. Frenzy at 300 s. The sealed grate behind it stays shut whatever happens.
//   drops            magic pieces ilvl 38 from the way in (8% from any foe in a Stacks copy); a rare ilvl 39 from the
//                    Shelver and the Blotter; a rare ilvl 40 and the legendary roll from the Underreader; the chest, the
//                    daily chest (55 minutes of XP, ilvl 40). Crafting Patterns: one per craft across the three bosses,
//                    with the Stacks' materials (src/data/professions3.js BOSS_DROPS3, the Grandmaster rank)
//   quests           #10 Under the Hour Garden (38), #11 Read Nothing Twice (40), #12 Back to Mael (40), XP by the zone's
//                    formula (terrace_quests.js ktQuestXp): 3,220, 12,230 and 4,220, the 19,670 the zone file left for them
//
// Every name, card, yell and line here is a DRAFT for Scott: plain, short, original, no em or en dashes.
import { MOBS, MOB_SPRITES, MOB_ABILITIES as WORLD_MOB_ABILITIES, mobStats } from './mobs.js';
import './terrace_foes.js';     // the Crossed-off and the Tenders are on MOBS first
import { questItem, rewardGear, whereIn } from './band20.js';
import { makeGear } from './rares.js';
import { ktQ, MAEL_AT } from './terrace_quests.js';

// ---------------------------------------------------------------- moves
const A = WORLD_MOB_ABILITIES;
export const SS_MOB_ABILITIES = {
  // the Unread's cut: the page-wraith's paper cut, in from the dark
  mob_unread_cut: { ...A.mob_paper_cut, id: 'mob_unread_cut', name: 'Unread Cut' },
  // the Shelver's slam where its target stood
  mob_shelf_slam: { id: 'mob_shelf_slam', name: 'Shelf Slam', school: 'physical', castTime: 1.8, telegraph: 'circle', cooldown: 10, gcd: true, target: 'ground',
    range: { min: 0, max: 56 }, area: { shape: 'circle', radius: 32, at: 'ground' }, effects: [{ type: 'damage', to: 'enemies', mobHit: 2.2, canCrit: false }] },
  // the Blotter's lash: ink on the target (a slow), the live ink tide's shape
  mob_ink_lash: { ...A.mob_ink_tide, id: 'mob_ink_lash', name: 'Ink Lash', cooldown: 8 },
  // the Underreader's own bolt between readings
  mob_cross_out: { ...A.mob_chilling_touch, id: 'mob_cross_out', name: 'Cross Out' },
  // the red slot and the read (src/sim/boss_mech.js casts these; src/data/boss_fights.js shapes)
  bf_toppling_stacks: { id: 'bf_toppling_stacks', name: 'Toppling Stacks', school: 'physical', castTime: 2.0, telegraph: 'circle', red: true, mobHit: 2.0,
    area: { shape: 'circle', radius: 40, at: 'ground' } },
  bf_reading: { id: 'bf_reading', name: 'Reading', school: 'shadow', castTime: 3.0, interruptible: true, cooldown: 0, gcd: true, target: 'enemy',
    range: { min: 0, max: 400 }, effects: [], bossCall: true },
};
Object.assign(WORLD_MOB_ABILITIES, { mob_unread_cut: SS_MOB_ABILITIES.mob_unread_cut, mob_shelf_slam: SS_MOB_ABILITIES.mob_shelf_slam,
  mob_ink_lash: SS_MOB_ABILITIES.mob_ink_lash, mob_cross_out: SS_MOB_ABILITIES.mob_cross_out });

// ---------------------------------------------------------------- the trash and the bosses
export const SS = Object.freeze({ pinEvery: 14, pinHold: 3, pinSoloHold: 1.5, stacksEvery: 15, poolEvery: 9, half: 0.5, readEvery: 12, readFaster: 8, silence: 4, frenzyAfter: 300 });
const frenzy = (yell) => ({ after: SS.frenzyAfter, yell, mods: [{ stat: 'damageDone', mul: 1.4 }, { stat: 'attackSpeed', mul: 1.25 }] });
export const SS_MOBS = {
  ss_unread: { name: 'Unread', level: [37, 39], family: 'spirit', kind: 'normal', traits: ['fast'], behavior: 'aggressive', aggroRadius: 88, speed: 66, wander: 1, flee: null, flying: true,
    abilities: [{ id: 'mob_unread_cut' }], loot: { junk: 'faded_ink_wisp', table: [] } },
  ss_shelver: { name: 'The Shelver', level: [38, 38], family: 'construct', kind: ['elite'], elite: true, boss: true, behavior: 'elite', aggroRadius: 96, speed: 52, wander: 0,
    leash: 480, flee: null, attackSpeed: 2.6,
    card: 'THE SHELVER. It puts everything back where it belongs. It has decided where you belong.',
    deathLine: 'The Shelver stops with one book still in its hand, and puts it down nowhere.',
    abilities: [{ id: 'mob_shelf_slam' }],
    fight: { phases: [], frenzy: frenzy('The Shelver stops sorting and starts throwing.') },
    loot: { junk: 'pruners_rivet', table: [], gear: 'elite' } },
  ss_blotter: { name: 'The Blotter', level: [39, 39], family: 'spirit', kind: ['elite'], elite: true, boss: true, behavior: 'elite', aggroRadius: 96, speed: 50, wander: 0,
    leash: 480, flee: null, attackSpeed: 2.6,
    card: 'THE BLOTTER. Everything the water read, it kept.',
    deathLine: 'The Blotter goes flat and dry, a sheet of grey paper with every word run together.',
    abilities: [{ id: 'mob_ink_lash' }],
    fight: { phases: [], frenzy: frenzy('The Blotter swells with everything it has soaked up.') },
    loot: { junk: 'faded_ink_wisp', table: [], gear: 'elite' } },
  ss_blotter_half: { name: 'The Other Half', level: [39, 39], family: 'spirit', kind: ['elite'], elite: true, behavior: 'elite', aggroRadius: 96, speed: 50, wander: 0,
    leash: 480, flee: null, attackSpeed: 2.6,
    abilities: [{ id: 'mob_ink_lash' }], loot: { junk: 'faded_ink_wisp', table: [] } },
  ss_underreader: { name: 'The Underreader', level: [40, 40], family: 'spirit', kind: ['elite', 'caster'], elite: true, boss: true, behavior: 'elite', aggroRadius: 96, speed: 50, wander: 0,
    leash: 480, flee: null, attackSpeed: 2.4,
    card: 'THE UNDERREADER. It reads every name it is given. Nobody has given it yours. It is reading anyway.',
    deathLine: 'The Underreader closes its book on its own finger, and is still. The grate behind it does not move.',
    abilities: [{ id: 'mob_cross_out' }],
    fight: { phases: [{ at: SS.half, yell: 'TWO MORE NAMES. COME DOWN AND BE READ.', summon: { mob: 'kt_crossed_off', level: 39, count: 2, from: 'adds_from' } }],
      frenzy: frenzy('The Underreader turns the pages faster than they can be read.') },
    loot: { junk: 'faded_ink_wisp', table: [{ item: 'ss_underreaders_slate', chance: 1.0, quest: 'kt_read_nothing_twice' }], gear: 'elite' } },
};
// the bosses on the Barrow Deep Halls' knobs (src/data/deep_halls.js DH_TUNE): a lone hero at level clears them
// s2polish 2026-11-29, re-tuned with the cap 40 systems merged (qa/sim/stacks_times.mjs): a party of four had the
// Shelver and the Underreader at 65 to 68 s, a few seconds over the party bot's 60 s floor, and the Blotter at 120 to
// 152 s, twice the others. The Shelver and the Underreader get about a tenth more health, the Blotter (both halves) a
// little less, so the three sit closer together with room above the floor.
const SS_TUNE = {
  ss_shelver: { hpMult: 1.1, dmgMult: 0.3 },
  ss_blotter: { hpMult: 0.72, dmgMult: 0.28 },
  ss_blotter_half: { hpMult: 0.72, dmgMult: 0.14 },   // the other half hits for half the Blotter (bf_torn on the first half the same): two halves, one Blotter's damage
  ss_underreader: { hpMult: 1.16, dmgMult: 0.28 },
};
export const SS_MOB_SPRITES = {
  ss_unread: { sprite: 'page_wraith', lq: 'page_wraith' },
  ss_shelver: { sprite: 'sentinel_long_watch', lq: 'echo_warden' },
  ss_blotter: { sprite: 'ink_wraith', lq: 'borrowed_shadow' },
  ss_blotter_half: { sprite: 'ink_wraith', lq: 'borrowed_shadow' },
  ss_underreader: { sprite: 'barrow_shade', lq: 'echo_warden' },
};
for (const [id, m] of Object.entries(SS_MOBS)) {
  MOB_SPRITES[id] = SS_MOB_SPRITES[id];
  MOBS[id] = m;
  m.id = id; m.sprite = SS_MOB_SPRITES[id].sprite; m.spriteLq = SS_MOB_SPRITES[id].lq; m.faction = 'hostile'; m.school = 'physical';
  m.elite = !!m.elite; m.leash = m.leash || 640;
  if (SS_TUNE[id]) Object.assign(m, SS_TUNE[id]);
  m.xp = null;
  const st = mobStats(id, m.level[0]);
  Object.assign(m, { hp: st.hp, damage: st.damage, attackSpeed: st.attackSpeed, armor: st.armor });
  m.loot.gold = st.gold;
  m.respawn = m.boss ? 360 : 90;
}

/** The three fights on the live boss frame (src/data/boss_fights.js shape, merged by applyBossFights). The kinds `pin`,
 *  `pools` (with `split`) and `read` are src/sim/boss_mech.js's (cap 40). */
export const SS_FIGHTS = {
  ss_shelver: { first: 'Shelving', soloGuard: false,
    gates: [{ at: SS.half, name: 'Overdue', yell: 'OVERDUE. EVERYTHING OVERDUE.' }],
    mechs: [{ kind: 'pin', every: SS.pinEvery, swings: 0.8, hold: SS.pinHold, soloHold: SS.pinSoloHold, cast: 1.6, length: 112, width: 20,
      title: 'RESHELVED', line: 'Step off the line. Pinned friend? Stand at their side to pull them free' }],
    red: { id: 'bf_toppling_stacks', every: SS.stacksEvery, soloHit: 1.0 },
    unspoken: { word: 'SHELF', look: 'A shelf of stone with one gap in it, the size of a person.', hint: 'Where it puts everything. Five letters.', card: 'The Shelver has found the gap that fits you.' } },
  ss_blotter: { first: 'Soaking', soloGuard: false,
    gates: [{ at: SS.half, name: 'Torn in Two' }],
    mechs: [{ kind: 'pools', every: SS.poolEvery, radius: 28, last: 40, max: 6, soloMax: 3, drink: 0.025, drinkEvery: 6, slow: 0.6, drain: 0.03,
      title: 'INK POOLS', line: 'Out of the ink. Drag it off the pools, or it drinks and mends' }],
    split: { at: SS.half, mob: 'ss_blotter_half', share: 1 / 3, dmg: 0.5, yell: 'The Blotter tears down the middle, and both halves keep soaking.' },
    unspoken: { word: 'BLOT', look: 'A slab of stone stained black right through.', hint: 'What it leaves on every page. Four letters.', card: 'The Blotter has soaked up a darker ink.' } },
  ss_underreader: { first: 'Reading', soloGuard: false,
    gates: [{ at: SS.half, name: 'Reading Faster' }],
    mechs: [{ kind: 'read', ability: 'bf_reading', every: SS.readEvery, faster: { below: SS.half, every: SS.readFaster }, swings: 1.2, soloSwings: 0.8, silence: SS.silence,
      title: 'READING', line: 'Interrupt it, or step behind a stack' }],
    unspoken: { word: 'NAME', look: 'A lectern of stone. The page on it is blank but for a line through nothing.', hint: 'What it reads, and what it crosses off. Four letters.', card: 'The Underreader has been given your name after all.' } },
};

// ---------------------------------------------------------------- items
export const SS_ITEMS = {
  ss_underreaders_slate: questItem('ss_underreaders_slate', "The Underreader's Slate", 'A reading slate, warm from a hand that is not there. The last name on it is half crossed off. Whose, you cannot read.', 'icon_key'),
};
const g = (id, name, slot, type, ilvl, stats = null, rarity = 'magic') => rewardGear(SS_ITEMS, id, name, slot, type, ilvl, stats, rarity);
// the Shelver's and the Blotter's rares (src/data/dungeons.js sealed_stacks.drops), ilvl 39
g('shelvers_iron_maul', "Shelver's Iron Maul", 'main', 'sword', 39, null, 'rare'); g('returned_knives', 'Returned Knives', 'main', 'dagger', 39, null, 'rare');
g('overdue_longbow', 'Overdue Longbow', 'two', 'bow', 39, null, 'rare'); g('call_number_rod', 'Call-Number Rod', 'main', ['rod', 'quill'], 39, null, 'rare');
g('shelvers_mantle', "Shelver's Mantle", 'chest', 'class', 39, null, 'rare'); g('shelf_mark_charm', 'Shelf-Mark Charm', 'trinket', null, 39, null, 'rare');
g('blotted_maul', 'Blotted Maul', 'main', 'sword', 39, null, 'rare'); g('inkwet_knives', 'Inkwet Knives', 'main', 'dagger', 39, null, 'rare');
g('soaked_longbow', 'Soaked Longbow', 'two', 'bow', 39, null, 'rare'); g('blotting_rod', 'Blotting Rod', 'main', ['rod', 'quill'], 39, null, 'rare');
g('blotters_mantle', "Blotter's Mantle", 'chest', 'class', 39, null, 'rare'); g('ink_drop_charm', 'Ink-Drop Charm', 'trinket', null, 39, null, 'rare');
// the Underreader's rare (sealed_stacks.rare), ilvl 40
g('underreaders_crown', "Underreader's Crown", 'head', 'class', 40, null, 'rare'); g('unread_page_charm', 'Unread Page Charm', 'trinket', null, 40, null, 'rare');
g('last_line_leggings', 'Last Line Leggings', 'legs', 'class', 40, null, 'rare'); g('margin_reader_rod', 'Margin-Reader Rod', 'main', ['rod', 'quill'], 40, null, 'rare');
// quest rewards
g('drip_stair_lamp_charm', 'Drip Stair Lamp Charm', 'trinket', null, 38);
g('seal_room_mantle', 'Seal Room Mantle', 'chest', 'class', 40); g('read_once_gloves', 'Read-Once Gloves', 'hands', 'class', 40); g('closed_book_charm', 'Closed Book Charm', 'trinket', null, 40);
g('stile_to_willowmere_boots', 'Stile to Willowmere Boots', 'feet', 'class', 40);
// named magic pieces from the way in: any foe in a Stacks copy, 8%, fixed stats at ilvl 38 (src/sim/loot.js `zone`)
export const SS_NAMED_ROWS = [
  ['wet_aisle_boots', 'Wet Aisle Boots', 'feet', 'class', 38, { main: 7, sta: 7 }],
  ['page_turner_gloves', 'Page-Turner Gloves', 'hands', 'class', 38, { main: 7, sta: 7 }],
  ['unread_hood', 'Unread Hood', 'head', 'class', 38, { main: 8, sta: 7 }],
  ['drip_stair_charm', 'Drip Stair Charm', 'trinket', null, 38, { main: 7, sta: 7 }],
];
export const SS_NAMED_BAND = Object.freeze({ from: 37, to: 40, chance: 0.08, zone: 'sealed_stacks', items: SS_NAMED_ROWS.map((r) => r[0]) });
for (const [id, name, slot, type, ilvl, stats] of SS_NAMED_ROWS) SS_ITEMS[id] = makeGear(id, name, slot, type, ilvl, 'magic', stats, { band: [SS_NAMED_BAND.from, SS_NAMED_BAND.to] });

// ---------------------------------------------------------------- quests (#10 to #12)
const DOOR_AT = whereIn('keepers_terrace')(75, 63, 3);      // the door in the terrace wall, under the Hour Garden
const step = (n) => ({ id: 'keepers_terrace', step: n });
export const SS_QUESTS = {
  kt_under_the_hour_garden: ktQ({ id: 'kt_under_the_hour_garden', num: 510, name: 'Under the Hour Garden', level: 38, size: 0.25, giver: 'kt_kitemaster', turnIn: 'kt_hollis', place: 'sealed_stacks',
    requires: { quests: ['kt_path_for_hollis'], cls: null, level: 37 }, chain: step(10),
    objectives: [{ kind: 'explore', zone: 'sealed_stacks', area: 'ss_drip_stair', where: [DOOR_AT], label: 'Open the door in the terrace wall and go down the Drip Stair' }],
    rewards: { choice: ['drip_stair_lamp_charm'] },
    text: {
      offer: "A letter came up with the morning kite. Elder Mael's hand. It says: you may go down into the side stack under the Hour Garden. The side stack only. Not the great door in the valley. Not the main hall. The side stack. He underlined it twice. The door is in the terrace wall, below the dial. Hollis will want to know what is down there.",
      progress: 'The dark door in the wall under the Hour Garden. Go down. Look. Come back up and tell Hollis.',
      complete: "Shelves. Of course there are shelves. And water, and nobody to read any of it. My grandmother said the Keepers went down there and came up quieter. Now I know why.",
    } }),
  kt_read_nothing_twice: ktQ({ id: 'kt_read_nothing_twice', num: 511, name: 'Read Nothing Twice', level: 40, size: 0.87, giver: 'kt_hollis', turnIn: 'kt_hollis', place: 'sealed_stacks',
    requires: { quests: ['kt_under_the_hour_garden', 'kt_whose_list'], cls: null, level: 39 }, chain: step(11),
    objectives: [
      { kind: 'kill', mob: 'ss_shelver', count: 1, where: [DOOR_AT], label: 'The Shelver stopped (the Sorting Room)' },
      { kind: 'kill', mob: 'ss_blotter', count: 1, where: [DOOR_AT], label: 'The Blotter dried out (the Bindery)' },
      { kind: 'kill', mob: 'ss_underreader', count: 1, where: [DOOR_AT], label: 'The Underreader silenced (the Seal Room)' },
      { kind: 'collect', item: 'ss_underreaders_slate', count: 1, where: [DOOR_AT], label: "The Underreader's slate" },
    ],
    rewards: { choice: ['seal_room_mantle', 'read_once_gloves', 'closed_book_charm'] },
    text: {
      offer: "Something is still down there, reading. Every name the Keepers crossed off went down those stairs and onto those shelves, and something is reading them out, one by one, so they stay crossed. The Shelver puts back anything that moves. The Blotter drinks the ink. And past them, in the last room, the reader. Its slate is what it reads from. Bring me the slate. Read nothing twice.",
      progress: "East, the Sorting Room. West, the Bindery. North, past the aisles, the Seal Room. When it reads at you, stop it or get a shelf between you.",
      complete: "It is quiet down there now? Truly quiet? Give me the slate. No. Wait. I do not want to read it. I have spent my whole life not reading it. Somebody should take it to the Elder.",
    } }),
  kt_back_to_mael: ktQ({ id: 'kt_back_to_mael', num: 512, name: 'Back to Mael', level: 40, size: 0.3, giver: 'kt_hollis', turnIn: 'mael',
    requires: { quests: ['kt_read_nothing_twice'], cls: null, level: 39 }, chain: step(12),
    objectives: [{ kind: 'deliver', item: 'ss_underreaders_slate', to: 'mael', where: [MAEL_AT], label: "Take the Underreader's slate to Elder Mael in Willowmere" }],
    giveOnAccept: [{ item: 'ss_underreaders_slate', qty: 1 }],
    rewards: { choice: ['stile_to_willowmere_boots'] },
    text: {
      offer: "Take it to Mael. He sent you down; he can have what you brought up. Tell him the garden is growing again. Tell him the knots are slower. Tell him nobody up here wants to read that slate, and we would like to keep it that way.",
      progress: 'Willowmere, Elder Mael at the well. The kite from the cloister will save your knees.',
      complete: "The last name is half crossed off. Half. Whoever held this was interrupted. Thank you. I will keep it. No, you may not read it, and neither may I, not yet. The great door stays shut. The grate stays shut. That was the bargain, and the Keepers kept their bargains. Mostly.",
    } }),
};
export const SS_QUEST_ORDER = Object.keys(SS_QUESTS);

/** content -> content with the Stacks' foes, moves, fights, items, quests and drop band merged in. */
export function applySealedStacks(C) {
  return {
    ...C,
    mobs: { ...C.mobs, ...SS_MOBS },
    mobAbilities: { ...C.mobAbilities, ...SS_MOB_ABILITIES },
    items: { ...C.items, ...SS_ITEMS },
    quests: { ...C.quests, ...SS_QUESTS },
    sideQuests: [...(C.sideQuests || []), ...SS_QUEST_ORDER],
    dropRules: { ...C.dropRules, named: [...((C.dropRules && C.dropRules.named) || []), SS_NAMED_BAND] },
    bossFights: { ...(C.bossFights || {}), ...SS_FIGHTS },
  };
}
