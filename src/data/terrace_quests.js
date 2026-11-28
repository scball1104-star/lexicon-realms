// Keepers' Terrace's quests, Hollis Venn's board and its named drops (cap 40, stage 2, 2026-11-28;
// D:/LQOnline/stage2/BRIEF_cap40_terrace_stacks.md sections 4, 5 and 8; Scott approved the brief the same day with all
// its defaults, and dropped the canon limits: "make an excellent game"). Plain data, merged onto the content by
// applyTerrace(content) in src/data/maps/index.js buildContent. The zone and its people are src/data/terrace.js and
// tools/maps/zone_keepers_terrace.mjs; the foes src/data/terrace_foes.js; quests #10 to #12 (the Sealed Stacks chain)
// are src/data/sealed_stacks.js.
//
// Nine zone quests from the brief's table (#1 to #9). XP: the brief's formula (PROGRESSION 2.2, the one the bounty boards
// pay by: round10(0.94 x (160 + 90 L + 7 L^2)), 12,290 at 37) at each quest's level, times a size. The sizes are set so
// the stage's quest share lands on the brief's budget, about 97,930 of the 139,900 XP from 35 to 40 (70%): these nine pay
// 61,920, the Stacks chain 19,670 (KT_STACKS_XP_BUDGET), one day of the board about 16,600. Walking it in order with kills
// at 3/7 of quest XP reaches 40 on the last hand-in (qa/world/terrace_quests.test.mjs). Gold: the band's line (3 x L x size).
//
// Hour by Hour's seven chimes must be rung in order: each explore objective has `after` (the one before it), read by
// src/sim/quests.js. Every name and line here is a DRAFT for Scott: plain, short, original, no em or en dashes.
import { questItem, rewardGear, whereIn, questGold } from './band20.js';
import { makeGear } from './rares.js';
import { KT_MOBS, KT_MOB_ABILITIES, KT_JUNK } from './terrace_foes.js';
import { KT_NPCS } from './terrace.js';

const r10 = (x) => Math.round(x / 10) * 10;
/** PROGRESSION 2.2 at size 1 (src/data/bounties.js bountyXp), times the quest's size (the Millrace's mrQuestXp). */
export const ktQuestXp = (L, size = 1) => r10(0.94 * (160 + 90 * L + 7 * L * L) * size);
/** What this file leaves for the Stacks chain (#10 at 38 x 0.25, #11 at 40 x 0.87, #12 at 40 x 0.3). */
export const KT_STACKS_XP_BUDGET = 19670;

const at = whereIn('keepers_terrace');
const AT = {
  cloister: at(75, 78, 9), lowerW: at(28, 78, 14), lowerE: at(118, 78, 14),
  garden: at(75, 48, 30), gardenW: at(46, 48, 12), gardenE: at(108, 48, 14),
  highBeds: at(52, 18, 26), yard: at(118, 18, 14), pruner: at(121, 15, 6), ring: at(75, 48, 10),
  burr: at(36, 6, 4), weeder: at(132, 58, 4), tags: at(75, 70, 60),
};
export const MAEL_AT = { zone: 'world', x: 168 * 16 + 8, y: 144 * 16 + 8, r: 24 };

// ---------------------------------------------------------------- people (the escort; the hub's are src/data/terrace.js)
export const KT_QUEST_NPCS = {
  kt_hollis_escort: { id: 'kt_hollis_escort', name: 'Hollis Venn', sprite: 'npc_farmer', title: 'The Last Gardener', faction: 'friendly', roles: ['escort'], vendor: null, trainer: null, innkeeper: false,
    escort: { follow: 2, hpPct: 0.5 },
    talk: ['Slowly. My knees are older than the beds.', 'There. Hear the chime? Count ten and the knot will move. Do not stand in it.', 'The top bed. I planted the first row myself. I was nine.'] },
};

// ---------------------------------------------------------------- items
const qi = questItem;
export const KT_ITEMS = {
  ...KT_JUNK,
  kt_name_tag: qi('kt_name_tag', 'Lead Name-Tag', 'A soft lead tag on a wire, pressed with one name. Every bed was planted for somebody.'),
  kt_keepers_slate: qi('kt_keepers_slate', "A Keeper's Slate", 'A grey slate of names in a careful hand. Most have a line through them.'),
  kt_master_slate: qi('kt_master_slate', "The Pruner's Master Slate", 'The slate the Pruner cut by. The list goes on past the edge, and the edge has been cut back.', 'icon_key'),
  kt_tender_cog: qi('kt_tender_cog', 'Tender Cog', 'A stone cog from a Tender\'s wrist, worn smooth by a hundred years of weeding.'),
  kt_knot_burr: qi('kt_knot_burr', 'Knot Burr', 'A hard burr of root from a knotwolf\'s back. It is still trying to grow.'),
};
const g = (id, name, slot, type, ilvl, stats = null, rarity = 'magic') => rewardGear(KT_ITEMS, id, name, slot, type, ilvl, stats, rarity);
g('stile_walkers_boots', "Stile-Walker's Boots", 'feet', 'class', 36); g('name_tag_charm', 'Name-Tag Charm', 'trinket', null, 36);
g('bed_kerb_gloves', 'Bed-Kerb Gloves', 'hands', 'class', 36); g('ring_counters_hood', "Ring-Counter's Hood", 'head', 'class', 36);
g('chime_hoop_charm', 'Chime-Hoop Charm', 'trinket', null, 36); g('lamp_breakers_maul', "Lamp-Breaker's Maul", 'main', 'sword', 36);
g('blue_glass_knives', 'Blue-Glass Knives', 'main', 'dagger', 36); g('watch_post_bow', 'Watch-Post Bow', 'two', 'bow', 36);
g('kindling_rod', 'Kindling Rod', 'main', ['rod', 'quill'], 36); g('knotwood_leggings', 'Knotwood Leggings', 'legs', 'class', 37);
g('burr_hide_mantle', 'Burr-Hide Mantle', 'chest', 'class', 37); g('slate_reader_book', 'Slate-Reader Book', 'off', 'book', 37);
g('crossing_yard_gloves', 'Crossing Yard Gloves', 'hands', 'class', 37); g('hollis_garden_hood', "Hollis's Garden Hood", 'head', 'class', 38);
g('top_bed_boots', 'Top-Bed Boots', 'feet', 'class', 38);
g('pruners_shear_blade', "Pruner's Shear Blade", 'main', 'sword', 39, null, 'rare'); g('cut_back_shield', 'Cut-Back Shield', 'off', 'shield', 39, null, 'rare');
g('long_list_charm', 'Long List Charm', 'trinket', null, 39, null, 'rare'); g('yard_slate_mantle', 'Yard-Slate Mantle', 'chest', 'class', 39, null, 'rare');
g('whose_list_coat', 'Whose List Coat', 'chest', 'class', 39); g('crossed_line_charm', 'Crossed Line Charm', 'trinket', null, 39);

// ---------------------------------------------------------------- named magic pieces (brief 8: 1%, ilvl 38)
// The live named-drop pattern (src/data/millrace_quests.js MR_NAMED_BAND): any foe of levels 36 to 40 in the Terrace has
// a 1% chance to drop one of these four. Fixed stats at ilvl 38; random gear keeps rolling at the dropper's level with
// whatever affix tiers exist (tier 10 for ilvl 36 to 40 is the systems lane's, src/data/items.js; not touched here).
export const KT_NAMED_ROWS = [
  ['hour_garden_helm', 'Hour Garden Helm', 'head', 'class', 38, { main: 7, sta: 7 }],
  ['tenders_wrist_gauntlets', "Tender's Wrist Gauntlets", 'hands', 'class', 38, { main: 7, sta: 6 }],
  ['root_clock_charm', 'Root Clock Charm', 'trinket', null, 38, { main: 6, sta: 7 }],
  ['high_bed_leggings', 'High Bed Leggings', 'legs', 'class', 38, { main: 7, sta: 8 }],
];
export const KT_NAMED_BAND = Object.freeze({ from: 36, to: 40, chance: 0.01, zone: 'keepers_terrace', items: KT_NAMED_ROWS.map((r) => r[0]) });
for (const [id, name, slot, type, ilvl, stats] of KT_NAMED_ROWS) KT_ITEMS[id] = makeGear(id, name, slot, type, ilvl, 'magic', stats, { band: [KT_NAMED_BAND.from, KT_NAMED_BAND.to] });

// ---------------------------------------------------------------- quests (#1 to #9)
/** A quest in the QUESTS shape: XP by ktQuestXp at its level and size, gold by the band's line. */
export function ktQ(o) {
  const { size, ...rest } = o;
  return { minLevel: Math.max(1, o.level - 1), zone: 'keepers_terrace', rewardRarity: 'magic', giveOnAccept: [], ...rest,
    rewards: { items: [], choice: [], ...o.rewards, xp: ktQuestXp(o.level, size), gold: questGold(o.level, size) } };
}
const step = (n) => ({ id: 'keepers_terrace', step: n });
// the Hour Garden's ring, in the order quest #3 rings it (tools/maps/zone_keepers_terrace.mjs RING: seven posts, top first, sunwise)
const RING = [0, 1, 2, 3, 4, 5, 6];
const ringObj = (i) => ({ kind: 'explore', zone: 'keepers_terrace', area: `kt_ring_${i + 1}`, ...(i ? { after: i - 1 } : {}),
  where: [AT.ring], label: `Ring the ${['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'][i]} chime` });
export const KT_QUESTS = {
  kt_roots_part: ktQ({ id: 'kt_roots_part', num: 501, name: 'The Roots Part', level: 35, size: 0.3, giver: 'mael', turnIn: 'kt_hollis',
    requires: { quests: [], cls: null, level: 35 }, chain: step(1),
    objectives: [{ kind: 'explore', zone: 'keepers_terrace', area: 'kt_cloister', where: [AT.cloister], label: "Cross a stile and find Hollis Venn at the Lower Cloister" }],
    text: {
      offer: "The roots on the Keepers' stiles have drawn back. Both of them, the one on the moor and the one past Ferrick's Mill, on the same night. Nobody cut them. They just let go. Somebody still lives up there, a gardener called Hollis Venn. Go and find him. Take either stile; they come to the same garden.",
      progress: "The Keepers' Stile, east across the High Moor, or the stile past the Millrace. Then the cloister at the foot of the garden.",
      complete: "A visitor. With boots on, even. Nobody has come up those stiles since I was a boy. Sit down. Mind the bench, it bites.",
    } }),
  kt_beds_remember: ktQ({ id: 'kt_beds_remember', num: 502, name: 'What the Beds Remember', level: 36, size: 0.55, giver: 'kt_hollis', turnIn: 'kt_hollis',
    requires: { quests: ['kt_roots_part'], cls: null, level: 35 }, chain: step(2),
    objectives: [{ kind: 'collect', item: 'kt_name_tag', count: 8, where: [AT.tags], label: 'Lead name-tags from the overgrown beds' }],
    rewards: { choice: ['stile_walkers_boots', 'name_tag_charm'] },
    text: {
      offer: "Every bed in this garden was planted for a name. There is a lead tag in each one, pressed with it. The weeds have swallowed most of them. Pull me eight. The beds by the cloister first, then the Hour Garden. I want to know who I have been watering.",
      progress: 'Eight name-tags. Look in the kerbed beds, low in the grass.',
      complete: "Eight. Look. This one I knew. This one my mother knew. And these I never heard of, but somebody planted them. Somebody grieved enough to plant a bed.",
    } }),
  kt_hour_by_hour: ktQ({ id: 'kt_hour_by_hour', num: 503, name: 'Hour by Hour', level: 36, size: 0.55, giver: 'kt_ward', turnIn: 'kt_ward',
    requires: { quests: ['kt_roots_part'], cls: null, level: 35 }, chain: step(3),
    objectives: RING.map((_, i) => ringObj(i)),
    rewards: { choice: ['ring_counters_hood', 'chime_hoop_charm'] },
    text: {
      offer: "The seven chimes in the Hour Garden go round like a clock. You have to ring them in order, starting at the top one, going the way the sun goes. If you get it wrong it does not count. Then listen. When a chime by a knot rings on its own, the knot moves in ten. That is how you know when to go.",
      progress: "Up the steps to the Hour Garden. The top chime first, then round with the sun. All seven.",
      complete: "You did it in order! Uncle Hollis never does it in order. Now you know the chimes. When one rings by itself, count ten, and the roots move. Do not be in them.",
    } }),
  kt_lamps_that_mend: ktQ({ id: 'kt_lamps_that_mend', num: 504, name: 'Lamps That Mend', level: 36, size: 0.6, giver: 'kt_hollis', turnIn: 'kt_hollis',
    requires: { quests: ['kt_roots_part'], cls: null, level: 35 }, chain: step(4),
    objectives: [
      { kind: 'kill', mob: 'kt_watch_lamp', zone: 'keepers_terrace', count: 3, where: [AT.gardenW, AT.gardenE], label: 'Watch-lamps broken in the Hour Garden' },
      { kind: 'kill', mob: 'kt_tender', zone: 'keepers_terrace', count: 6, where: [AT.gardenW, AT.gardenE, AT.lowerW, AT.lowerE], label: 'Tenders put down' },
    ],
    rewards: { choice: ['lamp_breakers_maul', 'blue_glass_knives', 'watch_post_bow', 'kindling_rod'] },
    text: {
      offer: "The Tenders were made to weed. Now they weed anything that walks. You can break one, but it goes back to its lamp and the lamp mends it. So: break the lamps first. Three of them. Then the Tenders, six, while they have nothing to run home to.",
      progress: 'The blue lamps in the Hour Garden. Lamp first, then the Tender. Stop a lamp mid-glow if you can.',
      complete: "Six. The beds will be quiet tonight. I will miss the noise, a little. They hummed while they worked.",
    } }),
  kt_knots_in_the_path: ktQ({ id: 'kt_knots_in_the_path', num: 505, name: 'Knots in the Path', level: 37, size: 0.6, giver: 'kt_hollis', turnIn: 'kt_hollis',
    requires: { quests: ['kt_lamps_that_mend'], cls: null, level: 36 }, chain: step(5),
    objectives: [{ kind: 'kill', mob: 'kt_knotwolf', zone: 'keepers_terrace', count: 10, where: [AT.highBeds], label: 'Knotwolves on the High Beds' }],
    rewards: { choice: ['knotwood_leggings', 'burr_hide_mantle'] },
    text: {
      offer: "Up on the High Beds the wolves have got into the roots, or the roots into the wolves. Knotwolves. They run in twos and threes and they do not run away. Ten of them, and the top terrace is mine again.",
      progress: 'The High Beds, up the steps past the Hour Garden. They come in packs. Pull one pack at a time.',
      complete: "Ten. I walked the top path this morning and nothing followed me home. Thank you.",
    } }),
  kt_crossed_off: ktQ({ id: 'kt_crossed_off', num: 506, name: 'Crossed Off', level: 37, size: 0.55, giver: 'kt_hollis', turnIn: 'kt_hollis',
    requires: { quests: ['kt_beds_remember'], cls: null, level: 36 }, chain: step(6),
    objectives: [{ kind: 'collect', item: 'kt_keepers_slate', count: 6, where: [AT.yard], label: "The Keepers' slates from the Crossing Yard" }],
    rewards: { choice: ['slate_reader_book', 'crossing_yard_gloves'] },
    text: {
      offer: "North-east is the Crossing Yard. That is where the Keepers sat with their slates. Bring me six. I have never read them. I was not allowed. I am old enough now to be allowed anything.",
      progress: 'Six slates, from the stone tables in the Crossing Yard. The Crossed-off drift there. They make you forget your words. Stop them mid-cast.',
      complete: "These names. Some are from the moor. Some are drove names, from the Millrace ledgers, the ones Clement found washed out. The same hand crossed them off. Here, and down there. The same careful hand.",
    } }),
  kt_path_for_hollis: ktQ({ id: 'kt_path_for_hollis', num: 507, name: 'A Path for Hollis', level: 38, size: 0.65, giver: 'kt_hollis', turnIn: 'kt_hollis',
    requires: { quests: ['kt_knots_in_the_path'], cls: null, level: 37 }, chain: step(7),
    objectives: [{
      kind: 'escort', npc: 'kt_hollis_escort',
      from: { zone: 'keepers_terrace', x: 75, y: 37 },
      to: { zone: 'keepers_terrace', x: 60, y: 14, r: 5 },
      fail: 'death',
      ambush: [
        { at: { x: 75, y: 24, r: 3 }, mobs: [{ mob: 'kt_knotwolf', level: 38 }, { mob: 'kt_knotwolf', level: 38 }] },
        { at: { x: 68, y: 16, r: 3 }, mobs: [{ mob: 'kt_crossed_off', level: 38 }] },
      ],
      where: [at(75, 37, 3), at(60, 14, 5)], label: 'Walk Hollis up to the top bed',
    }],
    rewards: { choice: ['hollis_garden_hood', 'top_bed_boots'] },
    text: {
      offer: "There is a bed at the top of the garden. The first one. I planted it when I was nine and I have not been up to it in twenty years. My knees. And the knots. Walk me up. Meet me at the top of the centre steps. If the chime goes, we wait for the knot. We do not run.",
      progress: 'Hollis is at the top of the centre steps, by the Hour Garden. Walk, and he follows.',
      complete: "It is still there. The tag still has my sister's name on it, and no line through it. Nobody crossed her off. Nobody got round to it. Thank you for that. Thank you for the walk.",
    } }),
  kt_the_pruner: ktQ({ id: 'kt_the_pruner', num: 508, name: 'The Pruner', level: 39, size: 0.8, giver: 'kt_hollis', turnIn: 'kt_hollis',
    requires: { quests: ['kt_crossed_off', 'kt_path_for_hollis'], cls: null, level: 38 }, chain: step(8),
    objectives: [{ kind: 'kill', mob: 'kt_pruner', count: 1, where: [AT.pruner], label: 'The Pruner' }],
    rewards: { choice: ['pruners_shear_blade', 'cut_back_shield', 'long_list_charm', 'yard_slate_mantle'] },
    text: {
      offer: "In the Crossing Yard stands the great Tender. The Keepers called it the Pruner. When a name was crossed off, it went out and cut that bed back to the ground. It still does. It cut my sister's bed last spring. It swings its shears in front of it, wide; get out from in front. And it has two lamps. Break them, or it will mend faster than you can cut it.",
      progress: 'The Crossing Yard, north-east. Two lamps, then the Pruner. Out of the front of the shears.',
      complete: "It is down. In the whole garden, nothing is cutting tonight. Listen to that. You cannot hear anything. That is the point.",
    } }),
  kt_whose_list: ktQ({ id: 'kt_whose_list', num: 509, name: 'Whose List', level: 39, size: 0.4, giver: 'kt_hollis', turnIn: 'kt_hollis',
    requires: { quests: ['kt_the_pruner'], cls: null, level: 38 }, chain: step(9),
    objectives: [{ kind: 'collect', item: 'kt_master_slate', count: 1, where: [AT.pruner], label: "The Pruner's master slate" }],
    rewards: { choice: ['whose_list_coat', 'crossed_line_charm'] },
    text: {
      offer: "The Pruner cut by a slate. A master slate, the whole list. Bring it to me. If it is still on the ground in the yard, it is ours now.",
      progress: "The master slate, where the Pruner fell. If it is gone, the yard will give you another chance at it.",
      complete: "Here is how it worked. When a name went, a root grew. One root, one name. The stiles choked because the list got long. Too many names gone too fast. Somebody was crossing them off faster than the garden could grow. And the crossed-off names did not go away. They went down. Under the Hour Garden. Into the stacks.",
    } }),
};
export const KT_QUEST_ORDER = Object.keys(KT_QUESTS);

// ---------------------------------------------------------------- Hollis's board (BUILDS_2 5.6, src/data/bounties.js)
// Three a day (kill a named foe, clear a camp, gather), two of each to rotate, on the same day index as the other boards
// (src/sim/quests.js bountiesToday). Hollis keeps it: he stands beside it in the cloister. Each pays a bounty at size
// 0.45 of the 2.2 formula, the mill board's size; gold: the boards' line (4 L + 5).
export const KT_BOUNTY_SIZE = 0.45;
export const ktBountyXp = (L) => ktQuestXp(L, KT_BOUNTY_SIZE);
export const ktBountyGold = (L) => 4 * L + 5;
export const KT_BOARD = { id: 'terrace', name: "Hollis's Board", npc: 'kt_hollis', zone: 'keepers_terrace', requires: 'kt_roots_part',
  pools: [['bounty_kt_old_burr', 'bounty_kt_weeder'], ['bounty_kt_wolves', 'bounty_kt_crossed'], ['bounty_kt_burrs', 'bounty_kt_cogs']] };
const KINDS = ['named', 'camp', 'gather'];
const b = (id, kind, level, name, objectives, text) => ({ id, kind, level, name, objectives, text });
const BOARD_LIST = [
  b('bounty_kt_old_burr', 'named', 37, 'Old Burr',
    [{ kind: 'kill', mob: 'kt_old_burr', count: 1, where: [AT.burr], label: 'Old Burr slain' }],
    { offer: "The board says: OLD BURR. The oldest knotwolf on the High Beds, so grown over with root it looks like a hedge that walks. North-west corner of the top terrace. It does not run.",
      progress: 'Old Burr, the far north-west of the High Beds.', complete: 'Old Burr. The hedge that walked is a hedge that lies down. The bounty, as posted.' }),
  b('bounty_kt_weeder', 'named', 38, 'The Weeder',
    [{ kind: 'kill', mob: 'kt_the_weeder', count: 1, where: [AT.weeder], label: 'The Weeder slain' }],
    { offer: "The board says: THE WEEDER. A Tender that pulled up a whole bed of lavender because it was in the wrong row. East end of the Hour Garden.",
      progress: 'The Weeder, the east end of the Hour Garden.', complete: 'The Weeder. The lavender can come back. As posted.' }),
  b('bounty_kt_wolves', 'camp', 37, 'Wolves in the Beds',
    [{ kind: 'kill', mob: 'kt_knotwolf', zone: 'keepers_terrace', count: 8, where: [AT.highBeds], label: 'Knotwolves slain on the High Beds' }],
    { offer: 'The board says: WOLVES IN THE BEDS. Eight knotwolves from the High Beds. They dig up the bulbs.',
      progress: 'Eight knotwolves, the High Beds.', complete: 'Eight. The bulbs will come up in the spring. As posted.' }),
  b('bounty_kt_crossed', 'camp', 38, 'Hush the Crossed-off',
    [{ kind: 'kill', mob: 'kt_crossed_off', zone: 'keepers_terrace', count: 6, where: [AT.highBeds, AT.yard, AT.lowerW], label: 'Crossed-off laid to rest' }],
    { offer: "The board says: HUSH THE CROSSED-OFF. Six of them. They drift about saying their own names. It is very sad and very loud.",
      progress: 'Six Crossed-off, anywhere in the garden. Stop them mid-word.', complete: 'Six. A little quieter. As posted.' }),
  b('bounty_kt_burrs', 'gather', 37, 'Burrs for the Stove',
    [{ kind: 'collect', item: 'kt_knot_burr', count: 6, where: [AT.highBeds], label: 'Knot burrs' }],
    { offer: "The board says: BURRS FOR THE STOVE. Six knot burrs off the knotwolves' backs. Dorrit says they burn for an hour each.",
      progress: 'Six burrs, from the knotwolves on the High Beds.', complete: 'Six. The Warming Room will be warm. As posted.' }),
  b('bounty_kt_cogs', 'gather', 36, 'Cogs for Pim',
    [{ kind: 'collect', item: 'kt_tender_cog', count: 6, where: [AT.lowerW, AT.lowerE, AT.garden], label: 'Tender cogs' }],
    { offer: 'The board says: COGS FOR PIM. Six stone cogs from the Tenders. Pim is building one. Hollis says it will not work. Pim says it will.',
      progress: 'Six cogs, from the Tenders in the beds.', complete: 'Six. It will not work. It might. As posted.' }),
];
export const KT_BOUNTIES = {};
for (const x of BOARD_LIST) {
  KT_BOUNTIES[x.id] = {
    id: x.id, num: null, name: `Bounty: ${x.name}`, level: x.level, minLevel: x.level - 2, zone: KT_BOARD.zone,
    giver: KT_BOARD.npc, turnIn: KT_BOARD.npc,
    requires: { quests: [KT_BOARD.requires], cls: null, level: x.level - 2 },
    chain: null, bounty: { board: KT_BOARD.id, kind: x.kind },
    objectives: x.objectives,
    rewards: { xp: ktBountyXp(x.level), gold: ktBountyGold(x.level), items: [], choice: [] },
    rewardRarity: 'magic', text: x.text, giveOnAccept: [],
  };
}
KT_BOARD.pools.forEach((pool, k) => { for (const id of pool) if (!KT_BOUNTIES[id] || KT_BOUNTIES[id].bounty.kind !== KINDS[k]) throw new Error(`terrace board: pool ${k} names ${id}`); });

/** content -> content with the Terrace's people, foes, quests, board and named drops merged in (nothing already there changes). */
export function applyTerrace(C) {
  return {
    ...C,
    mobs: { ...C.mobs, ...KT_MOBS },
    mobAbilities: { ...C.mobAbilities, ...KT_MOB_ABILITIES },
    npcs: { ...C.npcs, ...KT_NPCS, ...KT_QUEST_NPCS },
    items: { ...C.items, ...KT_ITEMS },
    quests: { ...C.quests, ...KT_QUESTS, ...KT_BOUNTIES },
    sideQuests: [...(C.sideQuests || []), ...KT_QUEST_ORDER],
    bounties: { ...(C.bounties || {}), boards: [...((C.bounties && C.bounties.boards) || []), KT_BOARD] },
    dropRules: { ...C.dropRules, named: [...((C.dropRules && C.dropRules.named) || []), KT_NAMED_BAND] },
  };
}
