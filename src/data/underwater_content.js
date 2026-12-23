// Under the Water, slice 1 (D:/LQOnline/underwater/BRIEF.md): the one door into the content. src/main.js imports this
// module only with ?underwater=1 (a dynamic import, so the first load never fetches it) and calls applyUnderwater on the
// content buildContent() made.
//
// applyUnderwater(content) returns a NEW content object: every table it touches (zones, zoneNames, npcs, mobs, items,
// quests, spawns, the foes' abilities and sprites) is a fresh copy with the underwater entries beside the old ones. It
// never writes into a table it was given or a shared module table (MOBS, ZONES, ZONE_NAMES and the like), so a world
// built from buildContent() without it is byte for byte today's (qa/world/underwater_flag_off.test.mjs checks that, with
// this module loaded in the same process).
import { extendZones } from './maps/copies.js';
import LARCHWATER_POOL from './maps/larchwater_pool.js';
import UNDER_BRIDGE from './maps/under_bridge.js';
import { SWIM, BANDS, KIT, PAGES, PAGE_AT, WORDS } from './underwater.js';
import { DIVE_SPOTS, UW_NPCS, UW_NPC_SPAWNS, UW_ITEMS, UW_MOBS, UW_MOB_SPRITES, UW_MOB_ABILITIES, UW_QUESTS, UW_QUEST_ORDER, UW_QUEST_KIT } from './underwater_quests.js';
import { createSwim } from '../sim/swim.js';

export const UW_ZONES = Object.freeze({ larchwater_pool: LARCHWATER_POOL, under_bridge: UNDER_BRIDGE });

/** The rules src/sim/swim.js reads (content.swim.rules): plain data, ticks and half-ticks. */
export function swimRules() {
  const kit = {};
  for (const [id, k] of Object.entries(KIT)) kit[id] = { swim: !!k.swim, breath: k.breath || 0, band: k.band || 0 };
  const bands = {};
  for (const [n, b] of Object.entries(BANDS)) bands[n] = { rate: b.rate, name: b.name, needs: b.needs };
  return {
    speed: SWIM.speed, riseTicks: SWIM.riseTicks, shaftReach: SWIM.shaftReach, diveReach: SWIM.diveReach,
    breath: { base: KIT.reed_breather.breath, perTick: SWIM.breath.perTick, refill: SWIM.breath.refill, drownEvery: SWIM.breath.drownEvery, drownPct: SWIM.breath.drownPct, lowAt: SWIM.breath.lowAt },
    bands, kit, questKit: { ...UW_QUEST_KIT }, pageAt: { ...PAGE_AT }, pages: JSON.parse(JSON.stringify(PAGES)),
    diveSpots: DIVE_SPOTS.map((s) => ({ ...s })),
  };
}

/** The zone spawns of the underwater zones, in the content.spawns shape (allSpawns in src/data/maps/index.js). */
function zoneSpawns() {
  const out = [];
  for (const z of Object.values(UW_ZONES)) for (const s of z.spawns) out.push({ zone: z.id, sprite: (UW_MOB_SPRITES[s.mob] || {}).sprite || 'ink_slime', ...s });
  return out;
}

export function applyUnderwater(content) {
  const out = { ...content };
  out.zones = extendZones(content.zones, UW_ZONES);
  out.zoneNames = extendZones(content.zoneNames, Object.fromEntries(Object.values(UW_ZONES).map((z) => [z.id, z.name])));
  out.npcs = { ...content.npcs, ...UW_NPCS };
  out.mobs = { ...content.mobs, ...UW_MOBS };
  out.mobSprites = { ...content.mobSprites, ...UW_MOB_SPRITES };
  out.mobAbilities = { ...content.mobAbilities, ...UW_MOB_ABILITIES };
  out.items = { ...content.items, ...UW_ITEMS };
  out.quests = { ...content.quests, ...UW_QUESTS };
  out.sideQuests = [...(content.sideQuests || []), ...UW_QUEST_ORDER];
  out.spawns = [...content.spawns, ...UW_NPC_SPAWNS, ...zoneSpawns()];
  out.swim = { create: createSwim, rules: swimRules(), words: WORDS };
  return out;
}
