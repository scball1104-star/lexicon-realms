// Lampfall's quests, Ysolde Marr's board, the Snuffer and the named drops (cap 45, stage 3, 2026-11-29;
// D:/LQOnline/stage3/BRIEF_cap45_lampfall.md sections 1.5 and 1.6; Scott's 24 h default applied all eleven recommended
// defaults). Plain data, merged onto the content by applyLampfall(content) in src/data/maps/index.js buildContent. The zone
// and its people are src/data/lampfall.js and tools/maps/zone_lampfall.mjs; the foes src/data/lampfall_foes.js; quests #9
// and #10 (the Lampblack Mine) are src/data/lampblack_mine.js.
//
// Ten zone quests from the brief's table (#1 to #8, #11, #12). XP: the live formula (PROGRESSION 2.2, the one the boards
// pay by: round10(0.94 x (160 + 90 L + 7 L^2)), the Terrace's ktQuestXp) at each quest's level, times a size. The sizes
// set the stage's quest share on the brief's budget, about 120,110 of the 171,580 XP from 40 to 45 (70%): these ten pay
// 82,260, the mine chain 19,740 (LF_MINE_XP_BUDGET), one day of the board 20,960 (122,960 in all, 71.7%). Walking it in order with kills at
// 3/7 of quest XP reaches 45 on the last hand-in (qa/world/lampfall_quests.test.mjs). Gold: the band's line (3 x L x size).
//
// Keep It Lit (#2) counts relights: a lamp of the Lamp Road relit by a hero on the quest gives them a Lamplighter's Tally
// (content.lampQuests, src/sim/lamps.js). Carry a Light (#8) walks Ysolde up the road; she relights the lamps she passes
// (her escort npc `relights`), and the Unlisted come for the lamps. Every name and line here is a DRAFT for Scott: plain,
// short, original, no em or en dashes.
import { questItem, rewardGear, whereIn, questGold } from './band20.js';
import { makeGear } from './rares.js';
import { ktQuestXp } from './terrace_quests.js';
import { LF_MOBS, LF_MOB_ABILITIES, LF_JUNK } from './lampfall_foes.js';
import { LF_NPCS, LAMP_RULES } from './lampfall.js';

/** The live formula (the Terrace's), at the quest's level and size. */
export const lfQuestXp = (L, size = 1) => ktQuestXp(L, size);
/** What this file leaves for the mine chain (#9 at 43 x 0.3, #10 at 44 x 0.9). */
export const LF_MINE_XP_BUDGET = 19740;
/** The Lamp Road's lamps (tools/maps/zone_lampfall.mjs ROAD_LAMPS): Keep It Lit counts relights of these. */
export const LF_ROAD_LAMPS = ['lf_lamp_road_1', 'lf_lamp_road_2', 'lf_lamp_road_3', 'lf_lamp_road_4', 'lf_lamp_road_5', 'lf_lamp_road_6', 'lf_lamp_road_7', 'lf_lamp_road_8'];

const at = whereIn('lampfall');
const AT = {
  yard: at(72, 80, 10), road: at(68, 46, 22), roadLow: at(66, 58, 12), roadHigh: at(78, 24, 12),
  heathW: at(28, 78, 16), heathE: at(116, 78, 16), cut: at(26, 44, 20), cutCamp: at(30, 50, 14), tally: at(38, 38, 4),
  hamlet: at(118, 48, 14), ridge: at(72, 12, 40), snuffer: at(59, 15, 6), ridgeTop: at(72, 3, 6),
  smoke: at(12, 74, 4), annet: at(136, 48, 4), mineDoor: at(22, 41, 3),
};
// Odo, by his hut under the Watchtower on the High Moor (world tiles 106, 21), and the road gate (world 149, 1)
export const ODO_AT = { zone: 'world', x: 106 * 16 + 8, y: 21 * 16 + 8, r: 24 };
export const GATE_AT = { zone: 'world', x: 149 * 16 + 16, y: 2 * 16 + 8, r: 40 };

// ---------------------------------------------------------------- people (the escort; the hub's are src/data/lampfall.js)
export const LF_QUEST_NPCS = {
  lf_ysolde_escort: { id: 'lf_ysolde_escort', name: 'Ysolde Marr', sprite: 'npc_old_woman', title: 'The Last Lamplighter', faction: 'friendly', roles: ['escort'], vendor: null, trainer: null, innkeeper: false,
    escort: { follow: 2, hpPct: 0.5 }, relights: true,
    talk: ['Slowly. I light as I go. Stand in the light while I do it.', 'There. Hear that? Something in the heather. Keep it off the lamp.', 'Every lamp I light tonight is one more somebody will have to put out.'] },
};

// ---------------------------------------------------------------- items
const qi = questItem;
export const LF_ITEMS = {
  ...LF_JUNK,
  lf_lamp_tally: qi('lf_lamp_tally', "Lamplighter's Tally", 'A notch cut in a stick for every lamp you lit tonight. Ysolde keeps hers by the door.'),
  lf_scraped_lamp: qi('lf_scraped_lamp', 'Scraped Lamp', 'A lamp from the road, its glass scraped clean on the inside. Somebody wanted the soot, not the light.'),
  lf_scrapers_tally: qi('lf_scrapers_tally', "The Scrapers' Tally", 'A ledger of lamps taken, road by road, and sacks of soot sent down the adit. Paid by the sack.', 'icon_key'),
  lf_hound_hide: qi('lf_hound_hide', 'Dusk Hound Hide', 'A grey hide that is darker than it should be, as if it had soaked up the dusk.'),
  lf_soot_sack: qi('lf_soot_sack', 'Sack of Lampblack', 'A small sack of soot, fine as flour and blacker than ink. It gets on everything.'),
};
const g = (id, name, slot, type, ilvl, stats = null, rarity = 'magic') => rewardGear(LF_ITEMS, id, name, slot, type, ilvl, stats, rarity);
g('yard_wall_boots', 'Yard Wall Boots', 'feet', 'class', 41); g('first_lamp_charm', 'First Lamp Charm', 'trinket', null, 41);
g('lamplighters_gloves', "Lamplighter's Gloves", 'hands', 'class', 41); g('wick_trimmer_hood', 'Wick-Trimmer Hood', 'head', 'class', 41);
g('hound_hide_mantle', 'Hound-Hide Mantle', 'chest', 'class', 41); g('dusk_fang_charm', 'Dusk Fang Charm', 'trinket', null, 41);
g('scraped_glass_leggings', 'Scraped Glass Leggings', 'legs', 'class', 42); g('soot_cloth_hood', 'Soot-Cloth Hood', 'head', 'class', 42);
g('cold_hearth_charm', 'Cold Hearth Charm', 'trinket', null, 42); g('unlisted_mantle', 'Unlisted Mantle', 'chest', 'class', 42);
g('lamp_iron_maul', 'Lamp-Iron Maul', 'main', 'sword', 42); g('wick_knives', 'Wick Knives', 'main', 'dagger', 42);
g('lamp_post_bow', 'Lamp-Post Bow', 'two', 'bow', 42); g('lighting_rod', 'Lighting Rod', 'main', ['rod', 'quill'], 42);
g('tally_breaker_gloves', 'Tally-Breaker Gloves', 'hands', 'class', 43); g('scrapers_apron', "Scraper's Apron", 'chest', 'class', 43);
g('carried_light_boots', 'Carried Light Boots', 'feet', 'class', 43); g('road_lamp_charm', 'Road Lamp Charm', 'trinket', null, 43);
g('snuffer_pole_maul', 'Snuffer-Pole Maul', 'main', 'sword', 44, null, 'rare'); g('brass_cap_shield', 'Brass Cap Shield', 'off', 'shield', 44, null, 'rare');
g('ridge_light_charm', 'Ridge Light Charm', 'trinket', null, 44, null, 'rare'); g('foremans_coat', "Foreman's Coat", 'chest', 'class', 44, null, 'rare');
g('next_ridge_boots', 'Next Ridge Boots', 'feet', 'class', 45); g('cold_light_charm', 'Cold Light Charm', 'trinket', null, 45);

// ---------------------------------------------------------------- named magic pieces (1%, ilvl 43; the Terrace's pattern)
export const LF_NAMED_ROWS = [
  ['lamp_road_helm', 'Lamp Road Helm', 'head', 'class', 43, { main: 8, sta: 8 }],
  ['dusk_hound_gauntlets', 'Dusk Hound Gauntlets', 'hands', 'class', 43, { main: 8, sta: 7 }],
  ['guttered_glass_charm', 'Guttered Glass Charm', 'trinket', null, 43, { main: 7, sta: 8 }],
  ['heather_dark_leggings', 'Heather-Dark Leggings', 'legs', 'class', 43, { main: 8, sta: 9 }],
];
export const LF_NAMED_BAND = Object.freeze({ from: 41, to: 45, chance: 0.01, zone: 'lampfall', items: LF_NAMED_ROWS.map((r) => r[0]) });
for (const [id, name, slot, type, ilvl, stats] of LF_NAMED_ROWS) LF_ITEMS[id] = makeGear(id, name, slot, type, ilvl, 'magic', stats, { band: [LF_NAMED_BAND.from, LF_NAMED_BAND.to] });

// ---------------------------------------------------------------- quests (#1 to #8, #11, #12)
/** A quest in the QUESTS shape: XP by lfQuestXp at its level and size, gold by the band's line. */
export function lfQ(o) {
  const { size, ...rest } = o;
  return { minLevel: Math.max(1, o.level - 1), zone: 'lampfall', rewardRarity: 'magic', giveOnAccept: [], ...rest,
    rewards: { items: [], choice: [], ...o.rewards, xp: lfQuestXp(o.level, size), gold: questGold(o.level, size) } };
}
const step = (n) => ({ id: 'lampfall', step: n });
const hamletObj = (id, label) => ({ kind: 'explore', zone: 'lampfall', area: id, where: [AT.hamlet], label });
export const LF_QUESTS = {
  lf_over_the_wall: lfQ({ id: 'lf_over_the_wall', num: 601, name: 'Over the Yard Wall', level: 40, size: 0.3, giver: 'odo', turnIn: 'lf_ysolde',
    requires: { quests: [], cls: null, level: 40 }, chain: step(1),
    objectives: [{ kind: 'explore', zone: 'lampfall', area: 'lf_last_lamp', where: [GATE_AT, AT.yard], label: 'Through the outer yard gate to Last Lamp' }],
    rewards: { choice: ['yard_wall_boots', 'first_lamp_charm'] },
    text: {
      offer: "You see that gate in the outer yard wall, north of the tower? Nobody has gone through it in my time. Last night a light came over the ridge from the other side. One lamp, then another, then they went out. Somebody up there is still lighting lamps. Go and find out who. Take a lamp of your own.",
      progress: 'North of the Watchtower, through the gate in the outer yard wall. Follow the road to the light.',
      complete: "You walked up in the dark? On purpose? Sit by the beacon. I am Ysolde. I light the lamps. Somebody has to, and lately it is only me.",
    } }),
  lf_keep_it_lit: lfQ({ id: 'lf_keep_it_lit', num: 602, name: 'Keep It Lit', level: 41, size: 0.55, giver: 'lf_ysolde', turnIn: 'lf_ysolde',
    requires: { quests: ['lf_over_the_wall'], cls: null, level: 40 }, chain: step(2),
    objectives: [{ kind: 'collect', item: 'lf_lamp_tally', count: 5, where: [AT.road], label: 'Relight dark lamps on the Lamp Road' }],
    rewards: { choice: ['lamplighters_gloves', 'wick_trimmer_hood'] },
    text: {
      offer: "Here is the whole of it. A lit lamp holds a ring of light. Inside the ring the things out there leave you be, mostly. Outside it they see you from twice as far as you see them. The lamps go out. I light them. Light five on the road for me. Stand at the cairn, put your hand to the glass, and wait for it to catch.",
      progress: 'Five of the road lamps. The dark ones have a glint on the glass. Use one and wait two breaths.',
      complete: "Five. I could see them from the yard, one after another, like somebody walking up the road with a candle. That was you. Thank you.",
    } }),
  lf_hounds_in_the_dark: lfQ({ id: 'lf_hounds_in_the_dark', num: 603, name: 'Hounds in the Dark', level: 41, size: 0.6, giver: 'lf_innkeeper', turnIn: 'lf_innkeeper',
    requires: { quests: ['lf_over_the_wall'], cls: null, level: 40 }, chain: step(3),
    objectives: [{ kind: 'kill', mob: 'lf_dusk_hound', zone: 'lampfall', count: 10, where: [AT.heathW, AT.heathE, AT.roadLow], label: 'Dusk hounds put down' }],
    rewards: { choice: ['hound_hide_mantle', 'dusk_fang_charm'] },
    text: {
      offer: "Dusk hounds. They lie up in the heather where the lamps do not reach and they hear you long before you see them. They took the last goat on Tuesday and a drover on Thursday. Ten of them, and I will feed you free until the spring. Pull them into the light if you can. They do not like it.",
      progress: 'The heath either side of Last Lamp, and the dark between the road lamps. Ten hounds.',
      complete: "Ten. Quiet tonight. You can hear the fire. Sit down, it is on the house, as promised.",
    } }),
  lf_black_on_the_glass: lfQ({ id: 'lf_black_on_the_glass', num: 604, name: 'Black on the Glass', level: 42, size: 0.55, giver: 'lf_ysolde', turnIn: 'lf_ysolde',
    requires: { quests: ['lf_keep_it_lit'], cls: null, level: 41 }, chain: step(4),
    objectives: [{ kind: 'collect', item: 'lf_scraped_lamp', count: 3, where: [AT.cutCamp], label: 'Scraped lamps from Scraper\'s Cut' }],
    rewards: { choice: ['scraped_glass_leggings', 'soot_cloth_hood'] },
    text: {
      offer: "The lamps do not just go out. Some of them go. The whole lantern, gone off the post. I found one last week, west at the Cut, lying in the heather with its glass scraped clean on the inside. Nobody scrapes a lamp clean and then throws it away. Bring me three of them. I want to see.",
      progress: "West along the spur road to Scraper's Cut. The scraped lamps lie about their camp.",
      complete: "Look at the glass. Clean as a window on the inside. Every bit of soot scraped off it. They are not stealing the lamps for the light. They want the black.",
    } }),
  lf_the_unlisted_houses: lfQ({ id: 'lf_the_unlisted_houses', num: 605, name: 'The Unlisted Houses', level: 42, size: 0.5, giver: 'lf_ysolde', turnIn: 'lf_ysolde',
    requires: { quests: ['lf_keep_it_lit'], cls: null, level: 41 }, chain: step(5),
    objectives: [
      hamletObj('lf_cold_hearth', 'Stand at the cold hearth'),
      hamletObj('lf_empty_crofts', 'Walk the empty crofts'),
      hamletObj('lf_list_stone', 'Read the list stone'),
    ],
    rewards: { choice: ['cold_hearth_charm', 'unlisted_mantle'] },
    text: {
      offer: "East along the spur there was a hamlet. Six crofts and a hearth they shared. I cannot tell you its name. Nobody can. It is gone off every list there is, the grey men saw to that, and when a place goes off the list it goes dark. Walk it for me. The hearth, the crofts, the stone where the names were. I cannot make myself go.",
      progress: 'East, past the last lit lamp. The hearth, the crofts, the stone. Mind the shapes that drift between the lamps.',
      complete: "Scraped flat. Every name. I knew some of those people. I can see their faces and I cannot find their names anywhere in my head. That is what it does. Thank you for walking it.",
    } }),
  lf_nobody_answers: lfQ({ id: 'lf_nobody_answers', num: 606, name: 'Nobody Answers', level: 42, size: 0.6, giver: 'lf_innkeeper', turnIn: 'lf_innkeeper',
    requires: { quests: ['lf_the_unlisted_houses'], cls: null, level: 41 }, chain: step(6),
    objectives: [{ kind: 'kill', mob: 'lf_unlisted', zone: 'lampfall', count: 8, where: [AT.hamlet, AT.road], label: 'The Unlisted put to rest' }],
    rewards: { choice: ['lamp_iron_maul', 'wick_knives', 'lamp_post_bow', 'lighting_rod'] },
    text: {
      offer: "You saw them. The shapes. They were people from the hamlet, the ones nobody can name now. They drift from lamp to lamp and every lamp they touch goes out. They are not cruel. They just cannot stand to be seen. Put eight of them to rest before they snuff the whole road again.",
      progress: 'The Unlisted drift between the lamps, east at the hamlet and up the road. They run when they are hurt; let them, then finish it.',
      complete: "Eight. Ysolde says the road stayed lit an hour longer tonight. An hour is a lot, up here.",
    } }),
  lf_scrapers: lfQ({ id: 'lf_scrapers', num: 607, name: 'Scrapers', level: 43, size: 0.65, giver: 'lf_ysolde', turnIn: 'lf_ysolde',
    requires: { quests: ['lf_black_on_the_glass'], cls: null, level: 42 }, chain: step(7),
    objectives: [
      { kind: 'kill', mob: 'lf_scraper', zone: 'lampfall', count: 6, where: [AT.cut], label: 'Scrapers driven off' },
      { kind: 'collect', item: 'lf_scrapers_tally', count: 1, where: [AT.tally], label: "The scrapers' tally from their table" },
    ],
    rewards: { choice: ['tally_breaker_gloves', 'scrapers_apron'] },
    text: {
      offer: "The men at the Cut are scrapers, hired by the grey couriers out of Larchhill. They take the lamps, scrape the soot off the glass, and send it down the old mine in sacks. Drive them off. Six of them. And they keep a tally on a table by the adit. Bring me that. I want to know how many lamps.",
      progress: "Scraper's Cut, west. Six scrapers, and the tally from the table by their tents. Mind the ones who throw soot.",
      complete: "Three hundred and eleven lamps. Road by road. Sacks of soot by the dozen, all of it sent down the adit. Paid by the sack. Somebody down there needs a great deal of black.",
    } }),
  lf_carry_a_light: lfQ({ id: 'lf_carry_a_light', num: 608, name: 'Carry a Light', level: 43, size: 0.6, giver: 'lf_ysolde', turnIn: 'lf_ysolde',
    requires: { quests: ['lf_nobody_answers'], cls: null, level: 42 }, chain: step(8),
    objectives: [{
      kind: 'escort', npc: 'lf_ysolde_escort',
      from: { zone: 'lampfall', x: 74, y: 69 },
      to: { zone: 'lampfall', x: 68, y: 39, r: 5 },
      fail: 'death',
      ambush: [
        { at: { x: 64, y: 56, r: 3 }, mobs: [{ mob: 'lf_unlisted', level: 43 }, { mob: 'lf_dusk_hound', level: 43 }] },
        { at: { x: 62, y: 47, r: 3 }, mobs: [{ mob: 'lf_unlisted', level: 43 }, { mob: 'lf_unlisted', level: 43 }] },
      ],
      where: [at(74, 69, 3), at(68, 39, 5)], label: 'Walk Ysolde up the road while she relights it',
    }],
    rewards: { choice: ['carried_light_boots', 'road_lamp_charm'] },
    text: {
      offer: "I am going up the road tonight to light it all the way to the fourth cairn. I have not done that in a year. Walk with me. I will light, you will keep them off the lamps. Meet me at the north gate of the yard. If they come, stand in the light I make.",
      progress: 'Ysolde is at the north gate of the yard. Walk, and she follows and lights as she goes.',
      complete: "Four cairns. Every one of them burning, and I lit them, and nobody put them out while I watched. I feel thirty again. Do not tell Tam.",
    } }),
  lf_the_snuffer: lfQ({ id: 'lf_the_snuffer', num: 611, name: 'The Snuffer', level: 44, size: 0.7, giver: 'lf_ysolde', turnIn: 'lf_ysolde',
    requires: { quests: ['lf_carry_a_light', 'lf_scrapers'], cls: null, level: 43 }, chain: step(11),
    objectives: [{ kind: 'kill', mob: 'lf_the_snuffer', count: 1, where: [AT.snuffer], label: 'The Snuffer' }],
    rewards: { choice: ['snuffer_pole_maul', 'brass_cap_shield', 'ridge_light_charm', 'foremans_coat'] },
    text: {
      offer: "The scrapers' foreman keeps to the Ridge, up at the top of the road. They call him the Snuffer. He walks with a brass cap on a long pole and every lamp near him goes out. When you fight him, the light goes first. Light it again, or fight him in the dark. And keep out from in front of that pole.",
      progress: 'The Ridge, north at the top of the road, between two lamps. He swings the pole wide in front of him. He puts the lamps out; you can put them back.',
      complete: "He is down? The pole too? Then up on the Ridge, for the first time since I was a girl, there is nobody whose job it is to put the lights out.",
    } }),
  lf_the_next_ridge: lfQ({ id: 'lf_the_next_ridge', num: 612, name: 'The Next Ridge', level: 45, size: 0.25, giver: 'lf_ysolde', turnIn: 'lf_ysolde',
    requires: { quests: ['lf_the_snuffer', 'lf_the_wick_eater'], cls: null, level: 44 }, chain: step(12),
    objectives: [{ kind: 'explore', zone: 'lampfall', area: 'lf_ridge_top', where: [AT.ridgeTop], label: 'Look over the Ridge from the top of the road' }],
    rewards: { choice: ['next_ridge_boots', 'cold_light_charm'] },
    text: {
      offer: "One more thing, and then you should rest. Go up to the very top of the road, past where the Snuffer stood. Look north, over the next ridge. Tell me what you see. I have seen it every night for a month and I want to know it is not my eyes.",
      progress: 'The top of the Lamp Road, on the Ridge. Look north.',
      complete: "A cold blue light. Not a lamp. Lamps are warm. Somebody over there is writing by it, I think, all night, every night, and the soot from my road is the ink. That is where the road goes next. Not tonight. But that is where it goes.",
    } }),
};
export const LF_QUEST_ORDER = Object.keys(LF_QUESTS);

// ---------------------------------------------------------------- Ysolde's board (BUILDS_2 5.6, src/data/bounties.js)
// Three a day (kill a named foe, clear a camp, gather), two of each to rotate, on the same day index as the other boards.
// Ysolde keeps it: she stands beside it in the yard. Each pays a bounty at size 0.45 of the 2.2 formula (the Terrace's
// board size); gold: the boards' line (4 L + 5).
export const LF_BOUNTY_SIZE = 0.45;
export const lfBountyXp = (L) => lfQuestXp(L, LF_BOUNTY_SIZE);
export const lfBountyGold = (L) => 4 * L + 5;
export const LF_BOARD = { id: 'lampfall', name: "Ysolde's Board", npc: 'lf_ysolde', zone: 'lampfall', requires: 'lf_over_the_wall',
  pools: [['bounty_lf_old_smoke', 'bounty_lf_wick_annet'], ['bounty_lf_hounds', 'bounty_lf_scrapers'], ['bounty_lf_hides', 'bounty_lf_soot']] };
const KINDS = ['named', 'camp', 'gather'];
const b = (id, kind, level, name, objectives, text) => ({ id, kind, level, name, objectives, text });
const BOARD_LIST = [
  b('bounty_lf_old_smoke', 'named', 42, 'Old Smoke',
    [{ kind: 'kill', mob: 'lf_old_smoke', count: 1, where: [AT.smoke], label: 'Old Smoke slain' }],
    { offer: "The board says: OLD SMOKE. The oldest dusk hound on the heath, grey as a cold hearth. Far west of Last Lamp. It never comes into the light, so go to it.",
      progress: 'Old Smoke, the far west of the Hound Heath.', complete: 'Old Smoke. The heath will be a little quieter. The bounty, as posted.' }),
  b('bounty_lf_wick_annet', 'named', 43, 'Wick Annet',
    [{ kind: 'kill', mob: 'lf_wick_annet', count: 1, where: [AT.annet], label: 'Wick Annet laid to rest' }],
    { offer: "The board says: WICK ANNET. One of the Unlisted, and the only one with a name left, because she keeps saying it. Past the Unlisted Houses, east. She puts out every lamp she can reach.",
      progress: 'Wick Annet, past the hamlet to the east.', complete: 'Wick Annet. Somebody will remember the name now. As posted.' }),
  b('bounty_lf_hounds', 'camp', 42, 'The Heath at Night',
    [{ kind: 'kill', mob: 'lf_dusk_hound', zone: 'lampfall', count: 8, where: [AT.heathW, AT.heathE], label: 'Dusk hounds slain on the heath' }],
    { offer: 'The board says: THE HEATH AT NIGHT. Eight dusk hounds from the Hound Heath. The drovers want to bring the flock down.',
      progress: 'Eight dusk hounds, the heath either side of Last Lamp.', complete: 'Eight. The flock can come down. As posted.' }),
  b('bounty_lf_scrapers', 'camp', 43, 'Run Them Off',
    [{ kind: 'kill', mob: 'lf_scraper', zone: 'lampfall', count: 6, where: [AT.cut], label: "Scrapers run off from the Cut" }],
    { offer: "The board says: RUN THEM OFF. Six scrapers from the Cut. They come back. Run them off again.",
      progress: "Six scrapers, Scraper's Cut.", complete: 'Six. They will be back. So will the bounty. As posted.' }),
  b('bounty_lf_hides', 'gather', 42, 'Hides for the Crofts',
    [{ kind: 'collect', item: 'lf_hound_hide', count: 6, where: [AT.heathW, AT.heathE], label: 'Dusk hound hides' }],
    { offer: "The board says: HIDES FOR THE CROFTS. Six dusk hound hides. They hang them over the doors against the draught, and against the dark.",
      progress: 'Six hides, from the dusk hounds on the heath.', complete: 'Six. Six doors a little warmer. As posted.' }),
  b('bounty_lf_soot', 'gather', 42, 'Take Back the Black',
    [{ kind: 'collect', item: 'lf_soot_sack', count: 5, where: [AT.cut], label: 'Sacks of lampblack' }],
    { offer: "The board says: TAKE BACK THE BLACK. Five sacks of lampblack off the scrapers. Morra will burn it. Better up the chimney than down the mine.",
      progress: "Five sacks, from the scrapers at the Cut.", complete: 'Five. Up the chimney with it. As posted.' }),
];
export const LF_BOUNTIES = {};
for (const x of BOARD_LIST) {
  LF_BOUNTIES[x.id] = {
    id: x.id, num: null, name: `Bounty: ${x.name}`, level: x.level, minLevel: x.level - 2, zone: LF_BOARD.zone,
    giver: LF_BOARD.npc, turnIn: LF_BOARD.npc,
    requires: { quests: [LF_BOARD.requires], cls: null, level: x.level - 2 },
    chain: null, bounty: { board: LF_BOARD.id, kind: x.kind },
    objectives: x.objectives,
    rewards: { xp: lfBountyXp(x.level), gold: lfBountyGold(x.level), items: [], choice: [] },
    rewardRarity: 'magic', text: x.text, giveOnAccept: [],
  };
}
LF_BOARD.pools.forEach((pool, k) => { for (const id of pool) if (!LF_BOUNTIES[id] || LF_BOUNTIES[id].bounty.kind !== KINDS[k]) throw new Error(`lampfall board: pool ${k} names ${id}`); });

/** Relights that count toward a quest (src/sim/lamps.js): Keep It Lit's tally, one per road lamp relit. */
export const LF_LAMP_QUESTS = [{ quest: 'lf_keep_it_lit', item: 'lf_lamp_tally', lamps: LF_ROAD_LAMPS }];

/** content -> content with Lampfall's people, foes, quests, board, named drops and the lamp rule merged in. */
export function applyLampfall(C) {
  return {
    ...C,
    mobs: { ...C.mobs, ...LF_MOBS },
    mobAbilities: { ...C.mobAbilities, ...LF_MOB_ABILITIES },
    npcs: { ...C.npcs, ...LF_NPCS, ...LF_QUEST_NPCS },
    items: { ...C.items, ...LF_ITEMS },
    quests: { ...C.quests, ...LF_QUESTS, ...LF_BOUNTIES },
    sideQuests: [...(C.sideQuests || []), ...LF_QUEST_ORDER],
    bounties: { ...(C.bounties || {}), boards: [...((C.bounties && C.bounties.boards) || []), LF_BOARD] },
    dropRules: { ...C.dropRules, named: [...((C.dropRules && C.dropRules.named) || []), LF_NAMED_BAND] },
    lampRules: { ...LAMP_RULES },
    lampQuests: [...(C.lampQuests || []), ...LF_LAMP_QUESTS],
  };
}
