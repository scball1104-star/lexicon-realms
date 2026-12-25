// Under the Water, slice 1 (D:/LQOnline/underwater/BRIEF.md): the one door into the content. src/main.js imports this
// module only with ?underwater=1 (a dynamic import, so the first load never fetches it) and calls applyUnderwater on the
// content buildContent() made.
//
// applyUnderwater(content) returns a NEW content object: every table it touches (zones, zoneNames, npcs, mobs, items,
// quests, spawns, the foes' abilities and sprites) is a fresh copy with the underwater entries beside the old ones. It
// never writes into a table it was given or a shared module table (MOBS, ZONES, ZONE_NAMES and the like), so a world
// built from buildContent() without it is byte for byte today's (qa/world/underwater_flag_off.test.mjs checks that, with
// this module loaded in the same process).
// Slice 2 (BACKLOG 228): six caves and the Kennel Sump, the Reef Seahorse (content.mounts, content.abilities and the shop
// item, all fresh copies; src/data/mounts.js is never touched), the Kelp Draught recipe (a fresh content.professions).
import { extendZones } from './maps/copies.js';
import LARCHWATER_POOL from './maps/larchwater_pool.js';
import UNDER_BRIDGE from './maps/under_bridge.js';
import KENNEL_SUMP from './maps/kennel_sump.js';
import SUNK_FERRY from './maps/sunk_ferry.js';
import TARN_BELL from './maps/tarn_bell.js';
import FORD_HOLE from './maps/ford_hole.js';
import WIDOW_CELLAR from './maps/widow_cellar.js';
import EEL_NEST from './maps/eel_nest.js';
import { SWIM, BANDS, KIT, PAGES, PAGE_AT, WORDS, WATER_RULES, SEAHORSE, KELP_RECIPE } from './underwater.js';
import { DIVE_SPOTS, UW_NPCS, UW_NPC_SPAWNS, UW_ITEMS, UW_MOBS, UW_MOB_SPRITES, UW_MOB_ABILITIES, UW_QUESTS, UW_QUEST_ORDER, UW_QUEST_KIT, UW_QUEST_KIT_DONE } from './underwater_quests.js';
import { createSwim } from '../sim/swim.js';

export const UW_ZONES = Object.freeze({ larchwater_pool: LARCHWATER_POOL, under_bridge: UNDER_BRIDGE, kennel_sump: KENNEL_SUMP, sunk_ferry: SUNK_FERRY,
  tarn_bell: TARN_BELL, ford_hole: FORD_HOLE, widow_cellar: WIDOW_CELLAR, eel_nest: EEL_NEST });

/** The Reef Seahorse's summon (the src/data/mounts.js MOUNT_ABILITIES shape): a riding aura, but `requires.water` in place
 *  of `rideable` (src/sim/combat.js checks it through the swim rules: deep water only, on top or under). */
export const SEAHORSE_ABILITY = Object.freeze({
  id: SEAHORSE.ability, name: `Summon ${SEAHORSE.name}`, icon: SEAHORSE.icon, cls: null, learnLevel: SEAHORSE.level, school: 'physical',
  cost: null, castTime: 1.5, cooldown: 0, gcd: true, range: null, target: 'self', threatMult: 0, toggle: true,
  requires: Object.freeze({ outOfCombat: true, water: true }), mount: SEAHORSE.id,
  effects: Object.freeze([Object.freeze({ type: 'aura', to: 'self', aura: Object.freeze({ id: SEAHORSE.ability, name: SEAHORSE.name, icon: SEAHORSE.icon, kind: 'buff', duration: null,
    flags: Object.freeze(['mounted']), breakOn: Object.freeze(['damage']), mods: Object.freeze([Object.freeze({ stat: 'speed', add: SEAHORSE.speed })]), mount: SEAHORSE.id }) })]),
  text: `Summon your ${SEAHORSE.name} and ride through deep water, on top or under it: 60% faster than swimming. Not on land, and not in a fight.`,
});
export const SEAHORSE_ITEM = Object.freeze({ id: SEAHORSE.item, name: SEAHORSE.name, rarity: SEAHORSE.rarity, kind: 'mount', slot: null, stack: 1, price: SEAHORSE.price, value: 0,
  level: SEAHORSE.level, reqLevel: SEAHORSE.level, icon: SEAHORSE.icon, bound: true, mount: SEAHORSE.id, text: SEAHORSE.text });

/** content.mounts with the seahorse beside the land mounts (a new object; the stable's shop list is unchanged). */
function mountsWith(m) {
  if (!m) return m;
  const kind = { id: SEAHORSE.id, name: SEAHORSE.name, level: SEAHORSE.level, price: SEAHORSE.price, speed: SEAHORSE.speed, rarity: SEAHORSE.rarity, medium: SEAHORSE.medium,
    item: SEAHORSE.item, ability: SEAHORSE.ability, icon: SEAHORSE.icon, look: SEAHORSE.look, text: SEAHORSE.text };
  return { ...m, kinds: { ...m.kinds, [SEAHORSE.id]: kind }, order: [...m.order, SEAHORSE.id],
    byItem: { ...m.byItem, [SEAHORSE.item]: SEAHORSE.id }, byAbility: { ...m.byAbility, [SEAHORSE.ability]: SEAHORSE.id } };
}
/** The recipes the flag adds, for the professions window (src/ui/prof_ui.js addProfRecipes; main.js). */
export const UW_RECIPES = Object.freeze([Object.freeze({ id: KELP_RECIPE.id, name: KELP_RECIPE.name, skill: KELP_RECIPE.skill, makes: KELP_RECIPE.makes, reagents: KELP_RECIPE.reagents, source: KELP_RECIPE.source, prof: 'cooking', sourceText: WORDS.recipeSource })]);
/** content.professions with the Kelp Draught (a Cooking recipe; src/sim/swim.js teaches it to a swimmer who cooks). */
function professionsWith(p) {
  if (!p) return p;
  return { ...p, recipes: { ...p.recipes, [KELP_RECIPE.id]: { id: KELP_RECIPE.id, name: KELP_RECIPE.name, skill: KELP_RECIPE.skill, makes: { ...KELP_RECIPE.makes },
    reagents: KELP_RECIPE.reagents.map((r) => [...r]), source: KELP_RECIPE.source, prof: 'cooking' } } };
}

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
    // slice 2
    questKitDone: { ...UW_QUEST_KIT_DONE }, draught: { ...SWIM.draught }, kelp: { ...SWIM.kelp }, water: { ...WATER_RULES },
    recipe: KELP_RECIPE.id, waterMounts: [SEAHORSE.id],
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
  out.items = { ...content.items, ...UW_ITEMS, [SEAHORSE.item]: SEAHORSE_ITEM };
  out.abilities = { ...content.abilities, [SEAHORSE.ability]: SEAHORSE_ABILITY };
  out.mounts = mountsWith(content.mounts);
  out.professions = professionsWith(content.professions);
  out.quests = { ...content.quests, ...UW_QUESTS };
  out.sideQuests = [...(content.sideQuests || []), ...UW_QUEST_ORDER];
  out.spawns = [...content.spawns, ...UW_NPC_SPAWNS, ...zoneSpawns()];
  out.swim = { create: createSwim, rules: swimRules(), words: WORDS };
  return out;
}
