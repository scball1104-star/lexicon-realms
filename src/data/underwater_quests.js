// Under the Water, slice 1 (D:/LQOnline/underwater/BRIEF.md): Mossa the fisher, the first two quests of the Drowned
// Crown, their items, the two water foes and the dive spots. Plain data, merged by src/data/underwater_content.js only
// with ?underwater=1. Nothing here touches a shared table at import (the flag-off content stays byte for byte today's).
//
// Quest 1, Wet Feet Again (22, the Larchwater Meads): Mossa hands you the Reed Breather (swim and dive, 30 s of breath)
// when you take it, and you dive into the Larchwater Pool for her three net weights.
// Quest 2, What the River Kept (24): dive under the Stone Bridge in Willowmere Valley, find the first crown piece; the
// strongbox there holds a good piece at your level and the first page of Lowmere (once per hero).
// Slice 2 (BACKLOG 228): quest 3, The Gill Charm (26, the Chain Kennels water in Drovers' Reach; the Gulper Eels swallowed
// it), six more dive spots over old maps (each a small cave with a strongbox and a page), kelp and the Kelp Draught, and
// Mossa's shop (the Reef Seahorse, 500 gold at level 25).
// Text is original. No em dashes. SCOTT: every name and line here is a DRAFT.
import { questItem, bandQuest } from './band20.js';
import { MOB_CURVE, MOB_KINDS } from './mobs.js';

const px = (zone, tx, ty, r) => ({ zone, x: Math.round(tx * 16 + 8), y: Math.round(ty * 16 + 8), r: Math.round(r * 16) });

// ---------------------------------------------------------------- the dive spots (surface: a soft ring of bubbles)
// x, y: the deep-water tile a swimmer stands by; to/tx/ty: the underwater zone and its landing tile. Only a hero who can
// swim sees one or can use it (src/sim/swim.js, src/render3d/actors.js).
export const DIVE_SPOTS = Object.freeze([
  Object.freeze({ id: 'uw_dive_larchwater', name: 'Bubbles in the Deep Pool', zone: 'larchhill', x: 707, y: 266, to: 'larchwater_pool', tx: 5, ty: 4, minLevel: 22 }),
  Object.freeze({ id: 'uw_dive_bridge', name: 'Bubbles under the Stone Bridge', zone: 'world', x: 248, y: 149, to: 'under_bridge', tx: 4, ty: 3, minLevel: 22 }),
  // slice 2: quest 3, then the six caves under old maps (the brief's retrofit table; each bank is beside its bubbles)
  Object.freeze({ id: 'uw_dive_kennels', name: 'Bubbles in the Kennel Water', zone: 'drovers_reach', x: 628, y: 405, to: 'kennel_sump', tx: 4, ty: 3, minLevel: 24 }),
  Object.freeze({ id: 'uw_dive_ferry', name: 'Bubbles off the North Road', zone: 'world', x: 176, y: 127, to: 'sunk_ferry', tx: 4, ty: 3, minLevel: 22 }),
  Object.freeze({ id: 'uw_dive_tarn', name: 'Bubbles under the Islet', zone: 'world', x: 53, y: 41, to: 'tarn_bell', tx: 4, ty: 3, minLevel: 22 }),
  Object.freeze({ id: 'uw_dive_ford', name: "Bubbles in the Ford's Middle", zone: 'world', x: 120, y: 164, to: 'ford_hole', tx: 4, ty: 3, minLevel: 22 }),
  Object.freeze({ id: 'uw_dive_widow', name: 'Bubbles by the Sunken Keep', zone: 'valewyn', x: 331, y: 252, to: 'widow_cellar', tx: 4, ty: 3, minLevel: 22 }),
  Object.freeze({ id: 'uw_dive_eels', name: 'Bubbles in the Eel Channels', zone: 'valewyn', x: 466, y: 292, to: 'eel_nest', tx: 4, ty: 3, minLevel: 22 }),
]);

// ---------------------------------------------------------------- Mossa
// slice 2: Mossa keeps a shop too (the Reef Seahorse; src/data/underwater_content.js puts the seahorse's item in content)
export const UW_NPCS = Object.freeze({
  uw_mossa: Object.freeze({ id: 'uw_mossa', name: 'Mossa', sprite: 'npc_ferry', title: 'Fisher', faction: 'friendly', roles: ['quest', 'vendor'],
    vendor: Object.freeze({ items: Object.freeze([Object.freeze({ item: 'mount_reef_seahorse' })]) }), trainer: null, innkeeper: false,
    talk: ['The Larchwater is deeper than it looks. Most things are.', 'My sister fishes the sea. She says the sea fishes back.',
      'A seahorse will carry you through deep water faster than you can swim. Not on land, mind. They sulk on land.'] }),
});
export const UW_NPC_SPAWNS = Object.freeze([{ zone: 'larchhill', npc: 'uw_mossa', x: 713, y: 268, dir: 'left' }]);

// ---------------------------------------------------------------- items
export const UW_ITEMS = Object.freeze({
  uw_net_weight: questItem('uw_net_weight', "Mossa's Net Weight", 'A lead weight, scratched with an M. Heavier than it looks.', 'icon_scroll'),
  uw_crown_piece_1: questItem('uw_crown_piece_1', 'Crown Piece of Lowmere', 'A shard of old gold with a wave cut into it. It is cold, and it is not the river making it cold.', 'icon_scroll'),
  uw_eel_skin: Object.freeze({ id: 'uw_eel_skin', name: 'Reed Eel Skin', rarity: 'common', kind: 'junk', slot: null, stack: 20, value: 26, level: 1, reqLevel: 1, icon: 'slime_ink' }),
  uw_jelly_glass: Object.freeze({ id: 'uw_jelly_glass', name: 'Jelly Glass', rarity: 'common', kind: 'junk', slot: null, stack: 20, value: 24, level: 1, reqLevel: 1, icon: 'slime_ink' }),
  // slice 2: quest 3's charm (the quest item; turning it in puts the Gill Charm in your Dive Kit), kelp and the draught
  uw_gill_charm_q: questItem('uw_gill_charm_q', 'Swallowed Gill Charm', 'A green glass charm shaped like a fish gill, slimy from the inside of an eel. Mossa will want to clean it.', 'icon_charm'),
  uw_kelp: Object.freeze({ id: 'uw_kelp', name: 'Sea Kelp', rarity: 'common', kind: 'material', slot: null, stack: 20, value: 2, level: 1, reqLevel: 1, classes: null, use: null,
    bagSlots: 0, stats: {}, icon: 'pi_wickreed', text: 'A rope of kelp, cut under the water. It smells of the deep and nothing else.' }),
  uw_kelp_draught: Object.freeze({ id: 'uw_kelp_draught', name: 'Kelp Draught', rarity: 'common', kind: 'consumable', slot: null, stack: 20, value: 6, level: 22, reqLevel: 22, classes: null,
    use: Object.freeze({ kind: 'swim_draught', cooldown: 0, group: 'uw_draught' }), bagSlots: 0, stats: {}, icon: 'pi_millwort_draught',
    text: 'A green, salty draught. Your next dive lasts 45 seconds longer (one a dive). Once you breathe water for good, it makes you swim faster for two minutes instead.' }),
});

// ---------------------------------------------------------------- foes (the creature kit draws them: render3d/creature_recipes.js)
/** mobs.js mobStats for a template not in the shared MOBS table (the same curve, read only). */
function statsOf(t, L) {
  const kinds = Array.isArray(t.kind) ? t.kind : [t.kind];
  let hpM = 1, dmgM = 1;
  for (const k of kinds) { const m = MOB_KINDS[k]; hpM *= m.hp; dmgM *= m.damage; }
  const low = MOB_CURVE.lowLevelHp.find(([upTo]) => L <= upTo);
  const curve = (x) => MOB_CURVE.hp[0] + MOB_CURVE.hp[1] * x + MOB_CURVE.hp[2] * x * x;
  const [linL, slope] = MOB_CURVE.linearFrom;
  const hp = Math.round((L > linL ? curve(linL) + slope * (L - linL) : curve(L)) * hpM * (low ? low[1] : 1));
  const mean = (MOB_CURVE.hit[0] + MOB_CURVE.hit[1] * L) * dmgM;
  return { hp, damage: [Math.max(1, Math.round(mean * (1 - MOB_CURVE.spread))), Math.max(1, Math.round(mean * (1 + MOB_CURVE.spread)))],
    attackSpeed: t.attackSpeed || MOB_CURVE.attackSpeed, armor: 0, gold: [Math.floor(L / 3), L] };
}
function foe(id, o, sprite) {
  const m = { id, faction: 'hostile', school: 'physical', elite: false, leash: 640, flee: null, social: false, ...o, sprite, spriteLq: sprite, xp: null };
  const st = statsOf(m, m.level[0]);
  Object.assign(m, { hp: st.hp, damage: st.damage, attackSpeed: st.attackSpeed, armor: st.armor, respawn: 90 });
  m.loot = { ...m.loot, gold: st.gold };
  return Object.freeze(m);
}
export const UW_MOBS = Object.freeze({
  // a heavy foe: slow to turn, hits hard (every foe trait still applies under the water)
  uw_reed_eel: foe('uw_reed_eel', { name: 'Reed Eel', level: [22, 24], family: 'beast', kind: 'normal', traits: ['heavy'], behavior: 'aggressive', aggroRadius: 72, speed: 54, wander: 2,
    abilities: [], loot: { junk: 'uw_eel_skin', table: [] }, water: true }, 'ink_wraith'),
  // drifts slowly, stings over time
  uw_glass_jelly: foe('uw_glass_jelly', { name: 'Glass Jelly', level: [22, 24], family: 'ooze', kind: 'normal', behavior: 'aggressive', aggroRadius: 48, speed: 30, wander: 2,
    abilities: [{ id: 'mob_jelly_sting' }], loot: { junk: 'uw_jelly_glass', table: [] }, water: true }, 'ink_slime'),
  // slice 2: the eels in the Kennel Sump that swallowed the Gill Charm (quest 3): big, heavy, hungry
  uw_gulper_eel: foe('uw_gulper_eel', { name: 'Gulper Eel', level: [25, 27], family: 'beast', kind: 'normal', traits: ['heavy'], behavior: 'aggressive', aggroRadius: 72, speed: 54, wander: 2,
    abilities: [], loot: { junk: 'uw_eel_skin', table: [{ item: 'uw_gill_charm_q', chance: 0.35, quest: 'uw_gill_charm' }] }, water: true }, 'ink_wraith'),
});
export const UW_MOB_SPRITES = Object.freeze({ uw_reed_eel: { sprite: 'ink_wraith', lq: 'ink_wraith' }, uw_glass_jelly: { sprite: 'ink_slime', lq: 'ink_slime' },
  uw_gulper_eel: { sprite: 'ink_wraith', lq: 'ink_wraith' } });
export const UW_MOB_ABILITIES = Object.freeze({
  mob_jelly_sting: { id: 'mob_jelly_sting', name: 'Glass Sting', school: 'nature', castTime: 0, cooldown: 10, gcd: false, target: 'enemy', range: { min: 0, max: 40 },
    effects: [{ type: 'aura', aura: { id: 'jelly_sting', name: 'Stung', kind: 'debuff', duration: 8, period: 2, unique: 'per_caster', tick: [{ type: 'damage', mobHit: 0.3, canCrit: false, school: 'nature' }] } }] },
});

// ---------------------------------------------------------------- the quests (the Drowned Crown, 1 and 2)
const POOL_DIVE = px('larchhill', 707, 266, 3), MEADS = px('larchhill', 713, 268, 3);
const BRIDGE_DIVE = px('world', 248, 149, 3);
const KENNEL_DIVE = px('drovers_reach', 628, 405, 3);
const Q = (zone, o) => bandQuest(zone, o);
export const UW_QUESTS = Object.freeze({
  uw_wet_feet: Q('larchhill', { id: 'uw_wet_feet', num: 901, name: 'Wet Feet Again', level: 22, minLevel: 22, giver: 'uw_mossa', turnIn: 'uw_mossa',
    requires: { quests: [], cls: null, level: 22 }, chain: { id: 'drowned_crown', step: 1 },
    objectives: [{ kind: 'collect', item: 'uw_net_weight', count: 3, where: [POOL_DIVE, px('larchwater_pool', 24, 16, 22)], label: "Mossa's net weights (dive in the Larchwater Pool)" }],
    text: {
      offer: "Lost my net weights. All three, the good lead ones, straight off the boat and down into the deep pool. I am too old to dive and the river is too cold to argue with. Here, a reed breather. Bite on it, breathe slow, and you can stay under for half a minute. Swim out to where the bubbles rise and dive. Bring my weights back up.",
      progress: 'Bubbles in the middle of the river, that is the deep pool. Mind the eels. They like anything that shines.',
      complete: 'All three! And you came back up, which is the part I worry about. Keep the breather. You have the lungs for it, and the river has more down there than my weights.',
      reward: 'The Reed Breather: swim deep water and dive for half a minute.',
    } }),
  uw_river_kept: Q('larchhill', { id: 'uw_river_kept', num: 902, name: 'What the River Kept', level: 24, minLevel: 22, giver: 'uw_mossa', turnIn: 'uw_mossa',
    requires: { quests: ['uw_wet_feet'], cls: null, level: 22 }, chain: { id: 'drowned_crown', step: 2 },
    objectives: [{ kind: 'collect', item: 'uw_crown_piece_1', count: 1, where: [BRIDGE_DIVE, px('under_bridge', 19, 10, 8)], label: 'The glint under the Stone Bridge (Willowmere Valley)' }],
    text: {
      offer: "My grandmother said the rivers carry things away from Lowmere. A whole kingdom gone under the sea, and its crown broken in three. I thought it was a story to keep children off the ice. Then this came up in my net: a scrap of gold with a wave cut in it. It came down the river from Willowmere, where you started out. Go to the Stone Bridge in the valley and dive under it. If the river kept anything else, it kept it there.",
      progress: 'The Stone Bridge, on the valley road. Dive on the south side, where the water runs deep.',
      complete: 'So it is real. A piece of a crown, and a page from Lowmere besides. Whatever went under the sea is still down there, waiting. I think you will be going deeper than the Larchwater before long.',
    } }),
  // slice 2: quest 3 (the brief: 26, Drovers' Reach, the Chain Kennels water; take it back from the eels that swallowed it)
  uw_gill_charm: Q('drovers_reach', { id: 'uw_gill_charm', num: 903, name: 'The Gill Charm', level: 26, minLevel: 24, giver: 'uw_mossa', turnIn: 'uw_mossa',
    requires: { quests: ['uw_river_kept'], cls: null, level: 24 }, chain: { id: 'drowned_crown', step: 3 },
    objectives: [{ kind: 'collect', item: 'uw_gill_charm_q', count: 1, where: [KENNEL_DIVE, px('kennel_sump', 20, 12, 12)], label: "The Gill Charm (the Gulper Eels in the Kennel Sump, Drovers' Reach)" }],
    text: {
      offer: "Half a minute under is fine for a river. It is not enough for where that crown is going to take you. My grandmother had a gill charm, green glass, made in Lowmere. Breathe through it and a minute goes by like nothing. She lost it in the kennel water at Drovers' Reach, and the eels there swallow anything that shines. Dive in by the Chain Kennels. Find the eel that ate it, and take it back.",
      progress: 'The Chain Kennels, at Drovers\' Reach. Dive where the bubbles come up in the kennel water. The big eels, the gulpers. One of them has it.',
      complete: 'Oh, it is slimy. Give it here. There. Clean as the day it was made. Put it on, and breathe slow: a whole minute under, now. Bring me kelp from down there sometime. I will show you how to make a draught of it that buys you more.',
      reward: 'The Gill Charm: your breath lasts a full minute.',
    } }),
});
export const UW_QUEST_ORDER = Object.freeze(['uw_wet_feet', 'uw_river_kept', 'uw_gill_charm']);
/** Taking a quest hands over a Dive Kit find (src/sim/swim.js observe). */
export const UW_QUEST_KIT = Object.freeze({ uw_wet_feet: 'reed_breather' });
/** Handing a quest in puts a Dive Kit find in the kit (slice 2: the Gill Charm). */
export const UW_QUEST_KIT_DONE = Object.freeze({ uw_gill_charm: 'gill_charm' });
export { MEADS };
