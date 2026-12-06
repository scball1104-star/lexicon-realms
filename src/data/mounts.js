// Mounts (2026-11-22, Scott: "Mounts later as something to buy with gold"; D:/LQOnline/mounts/BRIEF.md, approved with
// its recommended answers). Plain data; the rules are src/sim/mounts.js, the looks src/render3d/mount3d.js (3D) and
// src/render/mount2d.js (2D).
//
// Wynn, the Stable Master, keeps a yard on the riverside lane north east of Willowmere's square. Her goods open in the
// normal shop window. Buying a mount teaches its summon for good (it never goes in your bags): a 1.5 second cast, out
// of a fight, outdoors only. The Z key (or the phone's horseshoe button) summons your mount and gets you off again.
// You get off when you attack, cast, or are hit, and at the door of a dungeon, cave or building (any zone that is not
// open land: zone.kind 'field', or a zone flag `mounts: true | false`). A flight takes you off too.
//
// Prices and speeds are the brief's (section 3, Scott said go): the Bay Horse at level 10 for 100 gold (+60%); the Moor
// Stag and the Grey Charger at level 20 for 1,000 gold each (+100%, the same speed: the look is the choice); the
// Millrace Courser at level 35 for 2,500 gold (+120%), sold by Wynn and by Dace Millward at Ferrick's Mill. Since the
// Courser, you ride every mount you own at the pace of your fastest one (MOUNT_PACE). The Lampfall Elk at level 45 for
// 16,000 gold (+140%), the last speed step, sold by Wynn and by Brannoch at Last Lamp in Lampfall. goldsink40
// (2026-12-05) raised the Elk from the brief's 8,000 to 16,000: the late game's one gold sink the bots really buy; bots
// reach 45 holding 19,900 to 21,700 (from 2,000 at 40), so 16,000 still buys it on arrival (done/goldsink40.md).
// The Vellum Grey (cap 50, stage 4) is never sold: a reward (REWARD_MOUNTS, grantRewardMount in src/sim/mounts.js), at the
// Elk's +140%, per hero. MOUNT_ORDER is the stable's stock (Wynn sells every one of it); MOUNT_KINDS is every mount.
// Text is original; no em dashes.

export const MOUNT_FLAG = 'mounted';          // the aura flag every mount's riding aura carries
export const SUMMON_SECS = 1.5;

/** The six mounts (five sold, one earned). `look` is what the renderers read (model, coat, blanket, trim, barding). */
export const MOUNTS = Object.freeze({
  bay_horse: Object.freeze({ id: 'bay_horse', name: 'Bay Horse', level: 10, price: 100, speed: 0.6, rarity: 'magic',
    item: 'mount_bay_horse', ability: 'mount_bay_horse', icon: 'mount_bay_horse',
    look: Object.freeze({ model: 'horse', coat: '#7a4a2a', blanket: '#2f5a8a', trim: '#e0c060' }),
    text: 'A steady brown horse with a blue blanket. Riding: 60% faster.' }),
  moor_stag: Object.freeze({ id: 'moor_stag', name: 'Moor Stag', level: 20, price: 1000, speed: 1.0, rarity: 'rare',
    item: 'mount_moor_stag', ability: 'mount_moor_stag', icon: 'mount_moor_stag',
    look: Object.freeze({ model: 'stag', coat: '#8a6a48', blanket: '#4a3a6a', trim: '#c8b070' }),
    text: 'A great antlered stag of the High Moor, under a purple blanket. Riding: 100% faster.' }),
  grey_charger: Object.freeze({ id: 'grey_charger', name: 'Grey Charger', level: 20, price: 1000, speed: 1.0, rarity: 'rare',
    item: 'mount_grey_charger', ability: 'mount_grey_charger', icon: 'mount_grey_charger',
    look: Object.freeze({ model: 'horse', coat: '#a9a7a2', blanket: '#7a1f24', trim: '#e8c860', barding: true }),
    text: 'A grey war horse in steel barding and a red blanket. Riding: 100% faster.' }),
  // cap 35 (2026-11-29, D:/LQOnline/courser/BRIEF_millrace_courser.md, approved 11/28 with its defaults): a mouse-dun mill
  // cob off Ferrick's race, wet to the flanks (the 3D coat is mount3d.js COURSER, one step lighter than the mock's for
  // the phone), a long dull green blanket, grain sacks, a millstone brow charm and pale feathering
  millrace_courser: Object.freeze({ id: 'millrace_courser', name: 'Millrace Courser', level: 35, price: 2500, speed: 1.2, rarity: 'epic',
    item: 'mount_millrace_courser', ability: 'mount_millrace_courser', icon: 'mount_millrace_courser',
    look: Object.freeze({ model: 'horse', coat: '#6a6252', blanket: '#4a5e40', trim: '#24180c', courser: true }),
    text: "A mouse-dun mill cob off Ferrick's race, wet to the flanks, under a dull green blanket. Riding: 120% faster." }),
  // cap 45 (stage 3, 2026-11-29, D:/LQOnline/stage3/BRIEF_cap45_lampfall.md section 3, Scott's 24 h default with its
  // recommended answers): the last speed step. A big highland elk off the Lampfall heights (the Stag model at 2.7 m, the 3D
  // look is mount3d.js ELK): a tan body, dark brown neck and head, a shaggy ruff, a deep slate blue blanket with brass trim,
  // a brass lamp stitched each side and a pale wool fringe, and two small lanterns hung from the antlers. The lanterns are
  // a LOOK ONLY (brief decision 6): nothing here or in the sim makes the Elk a lit lamp ring.
  lampfall_elk: Object.freeze({ id: 'lampfall_elk', name: 'Lampfall Elk', level: 45, price: 16000, speed: 1.4, rarity: 'epic',
    item: 'mount_lampfall_elk', ability: 'mount_lampfall_elk', icon: 'mount_lampfall_elk',
    look: Object.freeze({ model: 'stag', coat: '#9a7246', blanket: '#34465e', trim: '#b8924e', elk: true }),
    text: 'A great highland elk off the Lampfall heights, two small lanterns hung from its antlers. Riding: 140% faster.' }),
  // cap 50 (stage 4, 2026-12-01, D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 4, decision 9, Scott's 24 h default):
  // the cap 50 look, not a faster ride. A pale list-horse (the horse model recoloured, the 3D look is mount3d.js VELLUM)
  // under a long ink-blue caparison ruled like a page, with a gold margin and a red capital, a pale quill plume on the
  // brow, an ink-blue mane and tail and a brass inkwell charm on the breast strap. +140%, the Elk's speed. NEVER SOLD
  // (price 0, in no vendor's stock, not in MOUNT_ORDER): earned from the scriptorium chain or Renown Standing 3, per hero.
  vellum_grey: Object.freeze({ id: 'vellum_grey', name: 'Vellum Grey', level: 50, price: 0, speed: 1.4, rarity: 'epic',
    item: 'mount_vellum_grey', ability: 'mount_vellum_grey', icon: 'mount_vellum_grey',
    look: Object.freeze({ model: 'horse', coat: '#b0a898', blanket: '#1c2648', trim: '#c8a050', vellum: true }),
    text: 'A pale list-horse under an ink-blue caparison ruled like a page. Earned, never sold. Riding: 140% faster.' }),
});
/** The stable's stock, in shop order: every mount a vendor sells (Wynn sells them all). */
export const MOUNT_ORDER = Object.freeze(['bay_horse', 'moor_stag', 'grey_charger', 'millrace_courser', 'lampfall_elk']);
/** Mounts no vendor sells: earned only (src/sim/mounts.js grant / grantRewardMount). `sources` are the reward hooks that
 *  may give it (brief decision 9: whichever comes first, the scriptorium chain "A Page With Your Name" or Standing 3 on
 *  the cap 50 Renown track); a grant from any other source is refused. */
export const REWARD_MOUNTS = Object.freeze({
  vellum_grey: Object.freeze({ sources: Object.freeze(['scriptorium_chain', 'renown_standing']) }),
});
/** Every mount: the stable's stock, then the earned ones (summons, items, the owned list and the pace rule read this). */
export const MOUNT_KINDS = Object.freeze([...MOUNT_ORDER, ...Object.keys(REWARD_MOUNTS)]);

/** The pace rule (brief decision 1, Scott 2026-11-28): 'best' = you ride any mount you own at the pace of the fastest
 *  one you own (the Moor Stag keeps up once you have the Courser); 'own' = each mount at its own speed (the rule before). */
export const MOUNT_PACE = 'best';

/** The summons (the abilities.js shape). A riding aura: no end, a speed mod, flag 'mounted', broken by any damage. */
export const MOUNT_ABILITIES = Object.freeze(Object.fromEntries(MOUNT_KINDS.map((k) => {
  const m = MOUNTS[k];
  return [m.ability, Object.freeze({
    id: m.ability, name: `Summon ${m.name}`, icon: m.icon, cls: null, learnLevel: m.level, school: 'physical',
    cost: null, castTime: SUMMON_SECS, cooldown: 0, gcd: true, range: null, target: 'self', threatMult: 0, toggle: true,
    requires: { outOfCombat: true, rideable: true }, mount: k,
    effects: [{ type: 'aura', to: 'self', aura: { id: m.ability, name: m.name, icon: m.icon, kind: 'buff', duration: null, flags: [MOUNT_FLAG], breakOn: ['damage'], mods: [{ stat: 'speed', add: m.speed }], mount: k } }],
    text: `Summon your ${m.name} and ride. ${Math.round(m.speed * 100)}% faster, or as fast as the fastest mount you own. You get off when you attack, cast or are hit. Not in a fight, and not indoors.`,
  })];
})));

/** The stable's goods (the items.js shape). kind 'mount': buying one teaches its summon (src/sim/mounts.js), no bag item.
 *  A reward mount has an item too (its name, icon and text for the UI), flagged `reward`: no vendor stocks it, and
 *  src/sim/mounts.js buy refuses it. */
export const MOUNT_ITEMS = Object.freeze(Object.fromEntries(MOUNT_KINDS.map((k) => {
  const m = MOUNTS[k];
  return [m.item, Object.freeze({ id: m.item, name: m.name, rarity: m.rarity, kind: 'mount', slot: null, stack: 1, price: m.price, value: 0,
    level: m.level, reqLevel: m.level, icon: m.icon, bound: true, mount: k, text: m.text, ...(REWARD_MOUNTS[k] ? { reward: true } : {}) })];
})));

/** Wynn, the Stable Master, and Brannoch at Last Lamp (the npcs.js shape). */
export const MOUNT_NPCS = Object.freeze({
  wynn: { id: 'wynn', name: 'Wynn', sprite: 'npc_farmer', title: 'Stable Master', faction: 'friendly', roles: ['vendor'],
    vendor: { items: MOUNT_ORDER.map((k) => ({ item: MOUNTS[k].item })) }, trainer: null, innkeeper: false, lq: null,
    talk: ['Ten winters on the road and you still walk everywhere? Come and meet Clover.',
      'A horse from level 10, and the big ones once you have seen a bit more of the world. Press Z to ride, or tap the horseshoe.',
      'They will not go indoors, and nor should you on horseback. Hop off at the door.'] },
  // Brannoch, an elk herder at Last Lamp in Lampfall, sells only the Elk (brief sections 1 and 3; his lines are DRAFTS).
  // He sits in MOUNT_NPCS (already merged into content.npcs) so no map file changes for him; his spot is BRANNOCH_SPOT.
  lf_brannoch: { id: 'lf_brannoch', name: 'Brannoch', sprite: 'npc_elder', title: 'Elk Herder', faction: 'friendly', roles: ['vendor'],
    vendor: { items: [{ item: MOUNTS.lampfall_elk.item }] }, trainer: null, innkeeper: false, lq: null,
    talk: ['The elk came down off the heights the winter the lamps began to go out. They do not mind the dark. The lanterns are for you.',
      'She walks the Lamp Road like it is noon. It is still dark between the cairns, mind. A lantern on an elk is not a lit lamp.'] },
});
/** Dace Millward, a Mill-hand at Ferrick's Mill (the Millrace), keeps the mill's horse at the hitching rail by the
 *  Wet Wheel and sells only her (brief section 3; his one line is the brief's, a DRAFT). */
export const MILL_NPCS = Object.freeze({
  mr_dace: { id: 'mr_dace', name: 'Dace Millward', sprite: 'npc_brindle', title: 'Mill-hand', faction: 'friendly', roles: ['vendor'],
    vendor: { items: [{ item: MOUNTS.millrace_courser.item }] }, trainer: null, innkeeper: false, lq: null,
    talk: ['She pulled the sacks up from the race for six years. Ride her gently through the wet; she knows where the stones are.'] },
});
/** Brannoch's spot at Last Lamp: lane s3zone's spot (D:/LQOnline/roadmap/notes/s3_brannoch_spot.txt, 2026-11-29),
 *  beside Last Lamp's hitching post (84..86, 84; zone.spots.hitch), facing it, inside the safe hub and the beacon's
 *  ring. The sim skips a spawn whose zone is not loaded, so this waits for the Lampfall zone. */
export const BRANNOCH_SPOT = Object.freeze({ zone: 'lampfall', x: 85, y: 86, dir: 'up' });
/** Where Wynn stands (world tiles): her yard on the riverside lane, north east of the square. Dace: beside the rail. */
export const MOUNT_NPC_SPAWNS = Object.freeze([
  { npc: 'wynn', zone: 'world', x: 182, y: 142, dir: 'left', region: 'willowmere' },
  { npc: 'mr_dace', zone: 'millrace', x: 87, y: 43, dir: 'right' },
]);
/** Brannoch's spawn, kept apart until Lampfall is loaded: every spawn in content.spawns must stand in a loaded zone
 *  (qa/tests/architecture.test.mjs). INTEGRATION (src/data/maps/index.js, lane s3zone's file): add
 *  `...LAMP_NPC_SPAWNS.filter((n) => ZONES[n.zone])` to buildContent's spawns, as TRAVEL_NPC_SPAWNS is. */
export const LAMP_NPC_SPAWNS = Object.freeze([
  { npc: 'lf_brannoch', zone: BRANNOCH_SPOT.zone, x: BRANNOCH_SPOT.x, y: BRANNOCH_SPOT.y, dir: BRANNOCH_SPOT.dir },
]);

/** The yard: a trough, hay and sacks (zone decor ids the renderers already draw), and her animals standing in it (the
 *  3D view stands a model at each; the 2D view draws the small mount sprite). World tiles; yaw in radians, 0 = facing +z. */
export const STABLE = Object.freeze({
  zone: 'world',
  decor: Object.freeze([['x1_trough', 186, 142], ['x1_haystack_a', 187, 145], ['x1_sack_stack', 181, 140]]),
  animals: Object.freeze([
    Object.freeze({ kind: 'bay_horse', x: 185.4, y: 142.0, yaw: -1.6, anim: 'Eating' }),
    Object.freeze({ kind: 'grey_charger', x: 185.8, y: 140.1, yaw: -2.0, anim: 'Idle' }),
    Object.freeze({ kind: 'moor_stag', x: 182.3, y: 139.9, yaw: 1.3, anim: 'Idle' }),
  ]),
});

/** The hitching rail at Ferrick's Mill (millrace tiles): on the plaza's north side in front of the Wet Wheel, west of
 *  its door (92, 39), a trough at its west end. One Courser stands tied there, head to the rail (the 3D view builds the
 *  rail and stands her; the 2D view draws the trough only). yaw PI = facing north, to the rail. */
export const MILL_HOOK = Object.freeze({
  zone: 'millrace',
  decor: Object.freeze([['x1_trough', 87, 41]]),
  rail: Object.freeze({ x0: 89.2, x1: 91.4, y: 41.75 }),
  animals: Object.freeze([
    Object.freeze({ kind: 'millrace_courser', x: 90.3, y: 43.5, yaw: Math.PI, anim: 'Idle' }),
  ]),
});

/** Brannoch's tied Elk at Last Lamp (lampfall tiles; lane s3follow, q_s3elk_tied_elk): lane s3zone's free cell (88, 86)
 *  east of his hitching post (84..86, 84; notes/s3_brannoch_spot.txt), head turned to the post's east end. A LOOK ONLY:
 *  the 3D view stands the model (mount3d.js createYard), the sim never sees it, so it cannot be ridden, looted or
 *  targeted. yaw: 0 = facing +z (south), PI = north; -2.6 = north, a little west, toward the post. */
export const LAMP_HOOK = Object.freeze({
  zone: 'lampfall',
  animals: Object.freeze([
    Object.freeze({ kind: 'lampfall_elk', x: 88.45, y: 86.2, yaw: -2.6, anim: 'Idle' }),
  ]),
});

/** content.mounts (src/data/maps/index.js buildContent; src/sim/mounts.js reads it). */
export function mountsContent() {
  const byItem = {}, byAbility = {};
  for (const k of MOUNT_KINDS) { byItem[MOUNTS[k].item] = k; byAbility[MOUNTS[k].ability] = k; }
  return { kinds: MOUNTS, order: MOUNT_KINDS, shop: MOUNT_ORDER, rewards: REWARD_MOUNTS, byItem, byAbility, flag: MOUNT_FLAG, pace: MOUNT_PACE, stable: STABLE, millHook: MILL_HOOK, lampHook: LAMP_HOOK };
}
