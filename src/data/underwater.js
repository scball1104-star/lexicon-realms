// Under the Water (D:/LQOnline/underwater/BRIEF.md): the numbers, the Dive Kit finds, the depth bands and the words.
// Plain data. Loaded only with ?underwater=1 (src/data/underwater_content.js), never on the first load.
//
// Everything counts in sim ticks (20 a second), never a clock. Breath is kept in half-ticks so the bands' 1.5 times
// stays whole: band 1 uses 2 a tick, band 2 3, band 3 4, the Trench none (only with the Gift of the Tide).
// Text is original. No em dashes in anything a player reads. SCOTT: every name and line here is a DRAFT.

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
});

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
  gill_charm: Object.freeze({ id: 'gill_charm', name: 'Gill Charm', level: 26, breath: 2400, text: 'Breath for a full minute.' }),
  pressure_pearl: Object.freeze({ id: 'pressure_pearl', name: 'Pressure Pearl', level: 32, band: 2, text: 'The Blue opens to you.' }),
  deepcoat: Object.freeze({ id: 'deepcoat', name: 'Deepcoat', level: 40, band: 3, text: 'The Dark opens to you.' }),
});
export const KIT_ORDER = Object.freeze(['reed_breather', 'gill_charm', 'pressure_pearl', 'deepcoat']);

/** The story pages of Lowmere (12 in all, one per old-map spot; slice 1 has the first). */
export const PAGES = Object.freeze({
  page_1: Object.freeze({ id: 'page_1', title: 'Lowmere, page one',
    text: 'The sea came up the steps of Lowmere slowly, one stair a year, and the people learned to live with wet feet. When it reached the palace door, the queen broke her crown in three and gave a piece to each river, so the crown could find its way home.' }),
});
/** Which find gives which page (a secret cache's id: src/sim/quests.js emits secret_found with it). */
export const PAGE_AT = Object.freeze({ uw_grotto_cache: 'page_1' });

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
});

/** A save's `swim` field, cleaned (unknown kit ids and junk drop; missing = none). SAVE_VERSION is unchanged. */
export function cleanSwimSave(s) {
  if (!s || typeof s !== 'object') return null;
  const kit = Array.isArray(s.kit) ? [...new Set(s.kit.filter((k) => typeof k === 'string' && KIT[k]))] : [];
  const found = Array.isArray(s.found) ? [...new Set(s.found.filter((k) => typeof k === 'string' && /^[a-z0-9_:]{1,48}$/.test(k)))].slice(0, 200) : [];
  return { kit, found, gift: s.gift === true };
}
