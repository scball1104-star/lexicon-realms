// The Lampblack Mine (cap 45, stage 3, 2026-11-29; D:/LQOnline/stage3/BRIEF_cap45_lampfall.md section 2; Scott's 24 h
// default applied decision 11: the Wick-Eater fight as drafted). A mine that eats light, under Scraper's Cut in Lampfall:
// where the guttered lamps go, their soot scraped off for ink. Plain data plus applyLampblackMine(content), run in
// src/data/maps/index.js buildContent right after applyLampfall. The place is src/data/dungeons.js lampblack_mine and
// tools/maps/zone_lampblack_mine.mjs; the lamp fight itself is src/sim/lamps.js (content.lampBosses).
//
//   lb_soot_blot     lampblack given a shape: slow, heavy, and it splits once when it dies (two soot-drops)
//   lb_soot_drop     a split piece: small and quick, it does not split again
//   lb_lamp_cage     an iron cage of stolen lamps, still burning: it does not fight. Four light the Vat Chamber's corners
//   lb_wick_eater    the boss (44), the Vat Chamber. Every 20 s it drinks one lit cage: that corner goes dark and it mends
//                    4%. Break a cage (hit it) to free its lamps: that corner is lit for good and it cannot drink there.
//                    Snuff: a slow-growing ring of dark under one hero; step into lamplight (a lit corner) to clear it,
//                    or it bursts. A soot spill on the ground in its red slot. Alone it is a time tax, never a one-shot.
//                    Frenzy at 300 s, as the other bosses
//   drops            magic pieces ilvl 43 from the way in (8% from any foe in a mine copy); a rare ilvl 44 from the boss
//                    (src/sim/dloot.js picks one the killer can use); the chest; the daily chest (55 minutes of XP, ilvl
//                    45). No legendary in this stage (a cave, not a dungeon). Crafting Patterns wait for the Keeper rank
//                    (lane s3sys, professions); none are added here
//   quests           #9 Down the Adit (43) and #10 The Wick-Eater (44), XP by the zone's formula (lampfall_quests.js
//                    lfQuestXp): 4,790 and 14,950, the 19,740 the zone file left for them
//
// Every name, card, yell and line here is a DRAFT for Scott: plain, short, original, no em or en dashes.
import { MOBS, MOB_SPRITES, MOB_ABILITIES as WORLD_MOB_ABILITIES, mobStats } from './mobs.js';
import './lampfall_foes.js';     // the scrapers are on MOBS first
import { rewardGear, whereIn } from './band20.js';
import { makeGear } from './rares.js';
import { lfQ } from './lampfall_quests.js';

// ---------------------------------------------------------------- moves
const A = WORLD_MOB_ABILITIES;
export const LB_MOB_ABILITIES = {
  // a soot-blot's slap: the oil blot's spit, black (a short slow)
  mob_soot_slap: { ...A.mob_ink_spit, id: 'mob_soot_slap', name: 'Soot Slap', school: 'shadow', castTime: 1.6 },
  mob_soot_nip: { ...A.mob_wolf_lunge, id: 'mob_soot_nip', name: 'Soot Nip' },
  // the Wick-Eater's own blow between drinks: a smear of lampblack (a short slow)
  mob_wick_smear: { ...A.mob_ink_spit, id: 'mob_wick_smear', name: 'Lampblack Smear', school: 'shadow', cooldown: 7 },
  // the red slot (src/sim/boss_mech.js casts it on its own timer): a spill of hot soot where its target stood
  bf_soot_spill: { id: 'bf_soot_spill', name: 'Soot Spill', school: 'shadow', castTime: 2.0, telegraph: 'circle', red: true, mobHit: 1.8,
    area: { shape: 'circle', radius: 36, at: 'ground' } },
};
Object.assign(WORLD_MOB_ABILITIES, { mob_soot_slap: LB_MOB_ABILITIES.mob_soot_slap, mob_soot_nip: LB_MOB_ABILITIES.mob_soot_nip, mob_wick_smear: LB_MOB_ABILITIES.mob_wick_smear });

// ---------------------------------------------------------------- the trash, the cages and the boss
export const WICK = Object.freeze({ level: 44, drinkEvery: 20, mend: 0.04, light: 4.5, snuffFirst: 8, snuffEvery: 14, snuffBurst: 8, frenzyAfter: 300, soloHit: 0.9 });
export const LB_MOBS = {
  lb_soot_blot: { name: 'Soot-Blot', level: [42, 43], family: 'ooze', kind: 'normal', traits: ['heavy'], behavior: 'aggressive', aggroRadius: 80, speed: 44, wander: 1, flee: null,
    split: { mob: 'lb_soot_drop', count: 2 },
    abilities: [{ id: 'mob_soot_slap' }], loot: { junk: 'soot_caked_rag', table: [] } },
  lb_soot_drop: { name: 'Soot-Drop', level: [41, 42], family: 'ooze', kind: 'weak', behavior: 'aggressive', aggroRadius: 72, speed: 66, wander: 1, flee: null,
    abilities: [{ id: 'mob_soot_nip', chance: 1, cooldown: 7 }], loot: { junk: 'soot_caked_rag', table: [] } },
  lb_lamp_cage: { name: 'Cage of Stolen Lamps', level: [44, 44], family: 'cage', kind: 'normal', behavior: 'passive', aggroRadius: 0, speed: 0, wander: 0, flee: null, stationary: true,
    respawnInFight: false, abilities: [], loot: { junk: 'cold_wick_end', table: [] } },
  lb_wick_eater: { name: 'The Wick-Eater', level: [44, 44], family: 'ooze', kind: ['elite'], elite: true, boss: true, behavior: 'elite', aggroRadius: 96, speed: 46, wander: 0,
    leash: 480, flee: null, attackSpeed: 2.6,
    card: 'THE WICK-EATER. It does not like the dark. It likes what the dark is made of.',
    deathLine: 'The Wick-Eater sags into the vat it came from, and for the first time in years the soot settles.',
    abilities: [{ id: 'mob_wick_smear' }],
    fight: { phases: [{ at: 0.5, yell: 'MORE. BRING ME MORE LIGHT. I AM STILL SO DARK.' }],
      frenzy: { after: WICK.frenzyAfter, yell: 'The Wick-Eater boils over, black and hungry.', mods: [{ stat: 'damageDone', mul: 1.4 }, { stat: 'attackSpeed', mul: 1.25 }] } },
    loot: { junk: 'cold_wick_end', table: [], gear: 'elite' } },
};
// the cave boss on the Weir Works' knobs (src/data/weir_works.js WW_TUNE), a little more health: it mends by drinking, and
// a party that breaks the cages first denies it (qa/sim/lampblack_times.mjs: a cap party over the 60 s floor)
const LB_TUNE = {
  lb_wick_eater: { hpMult: 1.05, dmgMult: 0.34 },
  lb_lamp_cage: { hpMult: 0.45 },
  lb_soot_drop: { hpMult: 0.3, dmgMult: 0.4 },    // a split piece: under a third of a blot's health, so a split adds a little, not a second pull (int15: was 0.35 / 0.6; the cap 45 talents tipped a solo Scribe at 44 past 2 deaths)
};
export const LB_MOB_SPRITES = {
  lb_soot_blot: { sprite: 'ink_blot', lq: 'ink_blot' },
  lb_soot_drop: { sprite: 'ink_blot', lq: 'ink_blot' },
  lb_lamp_cage: { sprite: 'watch_lamp', lq: 'glint_wisp' },
  lb_wick_eater: { sprite: 'ink_blot', lq: 'ink_blot' },
};
for (const [id, m] of Object.entries(LB_MOBS)) {
  MOB_SPRITES[id] = LB_MOB_SPRITES[id];
  MOBS[id] = m;
  m.id = id; m.sprite = LB_MOB_SPRITES[id].sprite; m.spriteLq = LB_MOB_SPRITES[id].lq; m.faction = 'hostile'; m.school = 'physical';
  m.elite = !!m.elite; m.leash = m.leash || 640;
  if (LB_TUNE[id]) Object.assign(m, LB_TUNE[id]);
  m.xp = null;
  const st = mobStats(id, m.level[0]);
  Object.assign(m, { hp: st.hp, damage: st.damage, attackSpeed: st.attackSpeed, armor: st.armor });
  m.loot.gold = st.gold;
  m.respawn = m.boss ? 360 : 90;
}

/** The Wick-Eater on the live boss frame (src/data/boss_fights.js shape, merged by applyBossFights): one gate at half, the
 *  soot spill in the red slot. The cages and the snuff rings are src/sim/lamps.js's (content.lampBosses). */
export const LB_FIGHTS = {
  lb_wick_eater: { first: 'The Drinking', soloGuard: false,
    gates: [{ at: 0.5, name: 'Guttering' }],
    mechs: [],
    red: { id: 'bf_soot_spill', every: 12, soloHit: WICK.soloHit } },
};
/** The lamp fight (src/sim/lamps.js tickBoss). Seconds, tiles, swings of the boss's own blow. */
export const LB_LAMP_BOSSES = {
  lb_wick_eater: {
    cage: 'lb_lamp_cage', drinkEvery: WICK.drinkEvery, mend: WICK.mend, light: WICK.light,
    drinkYell: 'The Wick-Eater drinks a cage of lamps dry. That corner of the chamber goes dark.',
    snuff: { first: WICK.snuffFirst, every: WICK.snuffEvery, burst: WICK.snuffBurst, swings: 1.4, soloSwings: 0.7, tick: 0.12 },
  },
};

// ---------------------------------------------------------------- items
export const LB_ITEMS = {};
const g = (id, name, slot, type, ilvl, stats = null, rarity = 'magic') => rewardGear(LB_ITEMS, id, name, slot, type, ilvl, stats, rarity);
// the Wick-Eater's rares (src/data/dungeons.js lampblack_mine.drops), ilvl 44
g('vat_iron_maul', 'Vat-Iron Maul', 'main', 'sword', 44, null, 'rare'); g('wick_cutter_knives', 'Wick-Cutter Knives', 'main', 'dagger', 44, null, 'rare');
g('lampblack_longbow', 'Lampblack Longbow', 'two', 'bow', 44, null, 'rare'); g('soot_scraper_rod', 'Soot-Scraper Rod', 'main', ['rod', 'quill'], 44, null, 'rare');
g('stolen_light_mantle', 'Stolen Light Mantle', 'chest', 'class', 44, null, 'rare'); g('freed_lamp_charm', 'Freed Lamp Charm', 'trinket', null, 44, null, 'rare');
// minepool lane (2026-11-30, DRAFT names): the Wick-Eater's rare (lampblack_mine.rare), ilvl 45, the Stacks' Underreader shape;
// it gives the mine an epic pool, so rifts 41 to 45 pay from it (src/data/rift.js bandPlace)
g('wick_eaters_cowl', "Wick-Eater's Cowl", 'head', 'class', 45, null, 'rare'); g('guttered_flame_charm', 'Guttered Flame Charm', 'trinket', null, 45, null, 'rare');
g('soot_seam_leggings', 'Soot-Seam Leggings', 'legs', 'class', 45, null, 'rare'); g('snuffed_wick_rod', 'Snuffed-Wick Rod', 'main', ['rod', 'quill'], 45, null, 'rare');
// quest rewards
g('adit_lamp_charm', 'Adit Lamp Charm', 'trinket', null, 43);
g('vat_chamber_mantle', 'Vat Chamber Mantle', 'chest', 'class', 44); g('cage_breaker_gloves', 'Cage-Breaker Gloves', 'hands', 'class', 44);
g('settled_soot_charm', 'Settled Soot Charm', 'trinket', null, 44);
// named magic pieces from the way in: any foe in a mine copy, 8%, fixed stats at ilvl 43 (src/sim/loot.js `zone`)
export const LB_NAMED_ROWS = [
  ['scrapings_boots', 'Scrapings Boots', 'feet', 'class', 43, { main: 8, sta: 8 }],
  ['soot_black_gloves', 'Soot-Black Gloves', 'hands', 'class', 43, { main: 8, sta: 7 }],
  ['adit_foot_hood', 'Adit Foot Hood', 'head', 'class', 43, { main: 8, sta: 8 }],
  ['dead_lamp_charm', 'Dead Lamp Charm', 'trinket', null, 43, { main: 7, sta: 8 }],
];
export const LB_NAMED_BAND = Object.freeze({ from: 41, to: 44, chance: 0.08, zone: 'lampblack_mine', items: LB_NAMED_ROWS.map((r) => r[0]) });
for (const [id, name, slot, type, ilvl, stats] of LB_NAMED_ROWS) LB_ITEMS[id] = makeGear(id, name, slot, type, ilvl, 'magic', stats, { band: [LB_NAMED_BAND.from, LB_NAMED_BAND.to] });

// ---------------------------------------------------------------- quests (#9 and #10)
const DOOR_AT = whereIn('lampfall')(22, 41, 3);      // the adit at Scraper's Cut
const step = (n) => ({ id: 'lampfall', step: n });
export const LB_QUESTS = {
  lf_down_the_adit: lfQ({ id: 'lf_down_the_adit', num: 609, name: 'Down the Adit', level: 43, size: 0.3, giver: 'lf_ysolde', turnIn: 'lf_ysolde', place: 'lampblack_mine',
    requires: { quests: ['lf_scrapers'], cls: null, level: 42 }, chain: step(9),
    objectives: [{ kind: 'explore', zone: 'lampblack_mine', area: 'lb_scrapings', where: [DOOR_AT], label: 'Go down the adit to the Scrapings' }],
    rewards: { choice: ['adit_lamp_charm'] },
    text: {
      offer: "The tally says the soot goes down the adit at the Cut. The old lampblack mine. My grandfather worked it, when lampblack was an honest trade and nobody stole lamps to get it. Go down. Look. Come back and tell me what is eating my road.",
      progress: "The adit in the rock face at Scraper's Cut. Go down as far as the long gallery. Look, and come back.",
      complete: "Racks of them? Racks of my lamps, hung up dead in the dark? And something at the bottom that drinks the light. Sit down before you tell me the rest. I need to sit too.",
    } }),
  lf_the_wick_eater: lfQ({ id: 'lf_the_wick_eater', num: 610, name: 'The Wick-Eater', level: 44, size: 0.9, giver: 'lf_ysolde', turnIn: 'lf_ysolde', place: 'lampblack_mine',
    requires: { quests: ['lf_down_the_adit'], cls: null, level: 43 }, chain: step(10),
    objectives: [
      { kind: 'kill', mob: 'lb_soot_blot', zone: 'lampblack_mine', count: 4, where: [DOOR_AT], label: 'Soot-blots cleared from the Scrapings' },
      { kind: 'kill', mob: 'lb_wick_eater', count: 1, where: [DOOR_AT], label: 'The Wick-Eater (the Vat Chamber)' },
    ],
    rewards: { choice: ['vat_chamber_mantle', 'cage_breaker_gloves', 'settled_soot_charm'] },
    text: {
      offer: "There is a vat at the bottom of that mine, and something in it that eats light. It keeps my lamps in cages round the walls and drinks them one by one. Break the cages. Let the lamps out. Every lamp you free is a corner it cannot drink from. And when the dark comes up round your feet, get into the light. Then put it down.",
      progress: "Down the adit, through the Scrapings, into the Vat Chamber. Break the cages. Stand in the light when the dark comes for you.",
      complete: "The soot has settled, you say. The cages are open. I will go down tomorrow with a cart and bring my lamps home. Every one. They have a road to light.",
    } }),
};
export const LB_QUEST_ORDER = Object.keys(LB_QUESTS);

/** content -> content with the mine's foes, moves, fight, items, quests and drop band merged in. */
export function applyLampblackMine(C) {
  return {
    ...C,
    mobs: { ...C.mobs, ...LB_MOBS },
    mobAbilities: { ...C.mobAbilities, ...LB_MOB_ABILITIES },
    items: { ...C.items, ...LB_ITEMS },
    quests: { ...C.quests, ...LB_QUESTS },
    sideQuests: [...(C.sideQuests || []), ...LB_QUEST_ORDER],
    dropRules: { ...C.dropRules, named: [...((C.dropRules && C.dropRules.named) || []), LB_NAMED_BAND] },
    bossFights: { ...(C.bossFights || {}), ...LB_FIGHTS },
    lampBosses: { ...(C.lampBosses || {}), ...LB_LAMP_BOSSES },
    lampPlaces: [...(C.lampPlaces || []), 'lampblack_mine'],
  };
}
