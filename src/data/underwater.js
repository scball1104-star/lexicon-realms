// Under the Water (D:/LQOnline/underwater/BRIEF.md): the numbers, the Dive Kit finds, the depth bands and the words.
// Plain data. Loaded only with ?underwater=1 (src/data/underwater_content.js), never on the first load.
//
// Everything counts in sim ticks (20 a second), never a clock. Breath is kept in half-ticks so the bands' 1.5 times
// stays whole: band 1 uses 2 a tick, band 2 3, band 3 4, the Trench none (only with the Gift of the Tide).
// Text is original. No em dashes in anything a player reads. SCOTT: every name and line here is a DRAFT.
// Slice 2 (BACKLOG 228): the Gill Charm (quest 3), kelp and the Kelp Draught, the Reef Seahorse (a water mount), the
// Mender's and Warden's water rules, and six more caves under old maps (pages two to seven).

export const TPS = 20;

export const SWIM = Object.freeze({
  speed: 0.7,                    // swimming, on the surface and under it: 70% of walking speed
  breath: Object.freeze({
    perTick: 2,                  // half-ticks of breath one tick of band 1 uses (so 30 s = 1200)
    refill: 60,                  // half-ticks a tick back at the surface, a rise shaft or an air pocket (full in 1 s)
    drownEvery: TPS,             // empty: a hurt each second...
    drownPct: 0.08,              // ...of 8% of your health. No instant death
    lowAt: 0.25,                 // "your breath is running low" once, at a quarter left
  }),
  riseTicks: TPS,                // the Rise button in the Shallows: straight up, 1 second
  shaftReach: 1,                 // tiles round a rise shaft that count as air
  diveReach: 40,                 // px: how close to a dive spot a hero must swim (the talk reach)
  wakeGrace: 0,                  // (reserved) a fall under water wakes you on the bank by the dive spot
  // slice 2: the Kelp Draught (the brief: +45 s for one dive; with the Gift of the Tide, 20% swim speed for 2 minutes)
  draught: Object.freeze({ breath: 1800, swift: 0.2, swiftSecs: 120 }),
  // slice 2: kelp nodes under the water (anyone who can swim gathers them; shared, first come, back after a minute)
  kelp: Object.freeze({ item: 'uw_kelp', qty: 2, regrowTicks: 60 * TPS, reach: 40 }),
});

/** The class rules under the water (the brief: same skills, same numbers; one small rule each for two classes). Only in an
 *  underwater zone. chorusBreath: half-ticks of breath the Mender's Chorus gives every friend it heals (10 s of the
 *  Shallows); tauntPull: px the Warden's Taunt pulls the foe toward her (one tile, a current). */
export const WATER_RULES = Object.freeze({ chorusBreath: 400, chorusAbility: 'mender_chorus', tauntPull: 16, tauntAbility: 'warden_taunt' });

/** The Reef Seahorse (the brief's water mount table): bought from Mossa for 500 gold at level 25. A water mount rides only
 *  in deep water, on the surface and under it; +60% on top of swimming. Read by src/data/underwater_content.js (it builds the
 *  summon, the shop item and content.mounts beside the land mounts; src/data/mounts.js is never touched). */
export const SEAHORSE = Object.freeze({ id: 'reef_seahorse', name: 'Reef Seahorse', level: 25, price: 500, speed: 0.6, rarity: 'magic', medium: 'water',
  item: 'mount_reef_seahorse', ability: 'mount_reef_seahorse', icon: 'mount_millrace_courser',
  look: Object.freeze({ model: 'seahorse', coat: '#e0784a', belly: '#f4c08a', fin: '#ffd08a' }),
  text: 'A big coral seahorse under a saddle of woven reed. Rides only in deep water, on top and below: 60% faster than swimming.' });

/** The Kelp Draught: a Cooking recipe every hero who can swim and cook knows (src/sim/swim.js teaches it). */
export const KELP_RECIPE = Object.freeze({ id: 'uw_kelp_draught', name: 'Kelp Draught', skill: 1, makes: Object.freeze({ item: 'uw_kelp_draught', qty: 1 }),
  reagents: Object.freeze([Object.freeze(['uw_kelp', 3])]), source: 'swim' });

/** The depth bands (the brief's table). rate: half-ticks of breath a tick; needs: the Dive Kit find that opens it. */
export const BANDS = Object.freeze({
  1: Object.freeze({ id: 'shallows', name: 'The Shallows', rate: 2, needs: null }),
  2: Object.freeze({ id: 'blue', name: 'The Blue', rate: 3, needs: 'pressure_pearl' }),
  3: Object.freeze({ id: 'dark', name: 'The Dark', rate: 4, needs: 'deepcoat' }),
  4: Object.freeze({ id: 'trench', name: 'The Trench', rate: 0, needs: 'gift' }),
});

/** The Dive Kit (its own page, never gear slots). breath: the bar's size in half-ticks; slice 1 hands out the breather. */
export const KIT = Object.freeze({
  reed_breather: Object.freeze({ id: 'reed_breather', name: 'Reed Breather', level: 22, swim: true, breath: 1200,
    text: 'A hollow reed on a cord. Bite it and breathe slow: you can swim deep water and dive for half a minute.' }),
  gill_charm: Object.freeze({ id: 'gill_charm', name: 'Gill Charm', level: 26, breath: 2400,
    text: 'A green glass charm shaped like a fish gill. Breath for a full minute.' }),
  pressure_pearl: Object.freeze({ id: 'pressure_pearl', name: 'Pressure Pearl', level: 32, band: 2, text: 'The Blue opens to you.' }),
  deepcoat: Object.freeze({ id: 'deepcoat', name: 'Deepcoat', level: 40, band: 3, text: 'The Dark opens to you.' }),
});
export const KIT_ORDER = Object.freeze(['reed_breather', 'gill_charm', 'pressure_pearl', 'deepcoat']);

/** The story pages of Lowmere (12 in all, one per old-map spot; slice 1 has the first, slice 2 two to seven). */
const PAGES_MORE = {};
const PAGES_ONE = Object.freeze({
  page_1: Object.freeze({ id: 'page_1', title: 'Lowmere, page one',
    text: 'The sea came up the steps of Lowmere slowly, one stair a year, and the people learned to live with wet feet. When it reached the palace door, the queen broke her crown in three and gave a piece to each river, so the crown could find its way home.' }),
});
// slice 2: pages two to seven, one in each of the six caves under old maps
const page = (id, title, text) => Object.freeze({ id, title, text });
Object.assign(PAGES_MORE, {
  page_2: page('page_2', 'Lowmere, page two', 'The ferrymen of Lowmere did not row. They sang, and the river carried them. When the sea came up, the songs stopped working, and the ferrymen learned to row like everyone else.'),
  page_3: page('page_3', 'Lowmere, page three', 'Every autumn the drovers of Lowmere brought the flocks down to the shore to be counted. The year the sea did not go back out, they counted the sheep on the palace roof.'),
  page_4: page('page_4', 'Lowmere, page four', 'Every town in Lowmere had a bell, and every bell rang the tide. When the bells could no longer ring it down, the people carried the smallest bell up the rivers, so someone would remember the sound.'),
  page_5: page('page_5', 'Lowmere, page five', 'The queen kept hounds that could swim before they could walk. When the water took the kennels, the hounds stayed. The keepers say they still bark at the high tide.'),
  page_6: page('page_6', 'Lowmere, page six', 'Not everyone in Lowmere wanted the crown to come home. Some said the sea took the kingdom because it wanted it, and a thing the sea wants is not easily given back.'),
  page_7: page('page_7', 'Lowmere, page seven', 'The last boat out of Lowmere carried the three pieces of the crown, a cook, and a barrel of eels for the journey. The eels got out somewhere along the way. The cook said that was the eels\' own business.'),
});
/** Every page: one, then two to seven. */
export const PAGES = Object.freeze({ ...PAGES_ONE, ...PAGES_MORE });
/** Which find gives which page (a secret cache's id: src/sim/quests.js emits secret_found with it). */
export const PAGE_AT = Object.freeze({ uw_grotto_cache: 'page_1', uw_ferry_cache: 'page_2', uw_ford_cache: 'page_3', uw_tarn_cache: 'page_4',
  uw_kennel_cache: 'page_5', uw_widow_cache: 'page_6', uw_nest_cache: 'page_7' });

export const WORDS = Object.freeze({
  learn: 'Mossa ties a reed breather round your neck. You can swim deep water now, and dive where the bubbles rise.',
  cannot: 'You cannot swim yet. Mossa the fisher, at the Larchwater Meads, teaches it.',
  level: (n) => `You need to be level ${n} to dive here.`,
  far: 'Swim closer to the bubbles to dive.',
  band: 'The water presses in. You cannot go deeper yet.',
  riseDeep: 'Too deep to rise from here. Swim to a column of light or an air pocket.',
  riseNot: 'You are not under water.',
  low: 'Your breath is running low.',
  empty: 'You are out of breath!',
  drown: (n) => `The water crushes the air out of you for ${n}.`,
  page: (t) => `You found a page: ${t}.`,
  dive: 'Dive', rise: 'Rise', breath: 'Breath',
  kitTitle: 'Dive Kit',
  // slice 2
  kitLearn: Object.freeze({
    reed_breather: 'Mossa ties a reed breather round your neck. You can swim deep water now, and dive where the bubbles rise.',
    gill_charm: 'Mossa threads the Gill Charm on a cord for you. Your breath lasts a full minute now.',
  }),
  recipe: 'Mossa shows you how to boil kelp into a Kelp Draught. You can make it with Cooking.',
  draught: 'You drink the Kelp Draught. This dive lasts 45 seconds longer.',
  draughtNext: 'You drink the Kelp Draught. Your next dive lasts 45 seconds longer.',
  draughtHad: 'You have already had a Kelp Draught for this dive.',
  draughtSwift: 'You drink the Kelp Draught. You swim faster for two minutes.',
  draughtCannot: 'You need to know how to swim to drink a Kelp Draught.',
  kelpGone: 'Someone has picked this kelp. It grows back soon.',
  kelpFar: 'Swim closer to the kelp.',
  chorusAir: (n) => `${n}'s Chorus gives you air.`,
  chorusAirSelf: 'Your Chorus gives you air.',
  slideOffLand: 'Your seahorse will not leave the water. You slide off at the shore.',
  slideOffWater: 'Your mount will not swim. You slide off at the water.',
  noWaterMount: 'You cannot ride a land mount in deep water.',
  bagFull: 'Your bags are full.',
  recipeSource: 'Mossa shows every swimmer who cooks how to make it.',   // the Cooking window's source line (src/ui/prof_ui.js)
});

/** A save's `swim` field, cleaned (unknown kit ids and junk drop; missing = none). SAVE_VERSION is unchanged. */
export function cleanSwimSave(s) {
  if (!s || typeof s !== 'object') return null;
  const kit = Array.isArray(s.kit) ? [...new Set(s.kit.filter((k) => typeof k === 'string' && KIT[k]))] : [];
  const found = Array.isArray(s.found) ? [...new Set(s.found.filter((k) => typeof k === 'string' && /^[a-z0-9_:]{1,48}$/.test(k)))].slice(0, 200) : [];
  return { kit, found, gift: s.gift === true };
}
