// The Endmarket, wing 3: the Tollhall (stage 4 lane s4raid; brief D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 3,
// Scott's 24 h default applied 2026-12-01). Level 50, a raid for 2 to 4. The Toll-Clerk sweeps his hall with the great
// bar; on the Calling Floor the Lot-Caller calls the last lots. His death closes the sold-names raid. Every name and line
// here is a DRAFT for Scott. Plain data, merged by applyRaid in src/data/raid_endmarket.js; the place is in
// src/data/raid_places.js; the rules live in src/sim/raid.js. Text is original. No em dashes.
//
//   TOLL_RULES        the bar, Lot!, the gavel, the Book, Toll Tickets, the Toll Purse, Redeemed (merged into content.raid)
//   TOLL_ABILITIES    the Bar's sweep, the gavel's count, a Late Bidder's falling lot
//   TOLL_MOBS         Late Bidders (the Calling Floor's packs), the called bidders of Lot!, the Toll-Clerk, the Lot-Caller
//   TOLL_SETS         the Tollhall set: one five-piece set per class, ilvl 50, from Toll Tickets
//   TOLL_ITEMS        the set pieces, the five Toll Tickets and the Redeemed token
//
// Tiles below match tools/maps/zone_tollhall.mjs (the paid squares, the pens, the lectern, the bench spots).
import { MOBS, MOB_SPRITES, mobStats } from './mobs.js';
import { makeGear } from './rares.js';

const T = (o) => o;
const F = Object.freeze;

export const TOLL_RULES = F({
  places: F(['tollhall']),
  // the Toll Purse: the first kill of the Lot-Caller each week, per hero, in a party of 2 or more (the Street Purse
  // pattern); it also holds one Redeemed token
  purses: F({ tollhall: F({ gold: [300, 400], glyphs: 5, tickets: 1, redeemed: 1 }) }),
  // a Toll Ticket slot ('toll_' + an armor slot)
  ticketSlots: F({
    th_toll_clerk: F(['toll_head', 'toll_hands', 'toll_feet']),
    th_lot_caller: F(['toll_chest', 'toll_legs', 'toll_head']),
  }),
  tollIlvl: 50,
  // the Bar (the Toll-Clerk): his sweep is a 3 s cast over the whole hall. Anyone not on a gold paid square is hit and
  // knocked down; a square lifts the bar for two heroes (a third on it is not paid). From 50% the bar reverses at random:
  // the next sweep comes 10 to 24 s later instead of every 20. Alone: it turns every 30 s and any square is yours.
  bar: F({ every: 20, reverseAt: 0.5, reverse: F([10, 24]), soloEvery: 30, swings: 3.0, knockSec: 1.5, knockTiles: 1.5, perSquare: 2,
    pivot: F([30, 42]),
    squares: F([F([22, 37, 3, 3]), F([35, 37, 3, 3]), F([22, 45, 3, 3]), F([35, 45, 3, 3])]) }),
  // Lot! (the Lot-Caller): a tag on a hero (not his target, if there is anyone else) and three called bidders walk at
  // them from the benches. One that reaches them sells them: shut in a side pen for 8 s (out of the fight, safe) unless
  // a friend breaks the pen's hurdle. Alone: the bidders walk slower and the pen opens itself after 5 s.
  lot: F({ every: 24, first: 9, bidders: 3, reachPx: 26, maxSec: 20, speed: 26, soloSpeed: 18, soldSec: 8, soloSoldSec: 5, hurdleHp: 0.42,
    from: F([F([16, 24]), F([30, 27]), F([44, 24])]),
    pens: F([F([10, 10]), F([50, 10])]) }),
  // Going once, going twice (the gavel): a 3 s count every 30 s; on "gone" everyone not on a paid square takes a heavy hit
  gavel: F({ swings: 5.0, perSquare: 2,
    squares: F([F([18, 12, 2, 2]), F([25, 16, 2, 2]), F([34, 16, 2, 2]), F([41, 12, 2, 2])]) }),
  // The Book of Lots (from 35%): every hero is Listed (+25% damage taken) until they stand at the lectern for a moment
  // and strike out their own name (the brief's 30 s is the call to go; Listed stays until struck)
  book: F({ at: 0.35, windowSec: 30, standSec: 1, reachPx: 28, taken: 1.25, lectern: F([38, 9]) }),
});

export const TOLL_ABILITIES = {
  // telegraphs only: src/sim/raid.js resolves the sweep and the gavel when the cast ends (share: the bot walks to a square)
  th_bar_sweep: { id: 'th_bar_sweep', name: 'The Bar', school: 'physical', castTime: 3.0, telegraph: 'circle', cooldown: 20, gcd: true, target: 'enemy', uninterruptible: true,
    range: { min: 0, max: 640 }, area: { shape: 'circle', radius: 352, at: 'self', share: true }, effects: [] },
  th_gavel: { id: 'th_gavel', name: 'Going Once, Going Twice', school: 'physical', castTime: 3.0, telegraph: 'circle', cooldown: 30, gcd: true, target: 'enemy', uninterruptible: true,
    range: { min: 0, max: 640 }, area: { shape: 'circle', radius: 460, at: 'self', share: true }, effects: [] },
  th_falling_lot: { id: 'th_falling_lot', name: 'Falling Lot', school: 'physical', castTime: 1.8, telegraph: 'circle', cooldown: 9, gcd: true, target: 'enemy',
    range: { min: 0, max: 112 }, area: { shape: 'circle', radius: 28, at: 'ground' }, effects: [{ type: 'damage', to: 'enemies', mobHit: 1.6, canCrit: false }] },
  th_ledger_slam: { id: 'th_ledger_slam', name: 'Ledger Slam', school: 'physical', castTime: 1.3, telegraph: 'cone', cooldown: 10, gcd: true, target: 'enemy',
    range: { min: 0, max: 40 }, area: { shape: 'cone', radius: 56, angle: 100, at: 'self' }, effects: [{ type: 'damage', to: 'enemies', mobHit: 1.8, canCrit: false }] },
};

export const TOLL_MOBS = {
  th_late_bidder: T({ name: 'Late Bidder', level: [50, 50], family: 'spirit', kind: 'normal', behavior: 'aggressive', aggroRadius: 80, speed: 56, wander: 0, flee: null,
    abilities: [{ id: 'th_falling_lot' }], loot: { junk: 'grave_dust', table: [] } }),
  // Lot!'s called bidders: low health, no blow of their own (src/sim/raid.js walks them at the called hero)
  th_called_bidder: T({ name: 'Called Bidder', level: [50, 50], family: 'spirit', kind: 'weak', behavior: 'aggressive', aggroRadius: 0, speed: 26, wander: 0, flee: null,
    abilities: [], loot: { junk: null, table: [] } }),
  th_toll_clerk: T({ name: 'The Toll-Clerk', level: [50, 50], family: 'construct', kind: ['elite', 'armored'], elite: true, boss: true, behavior: 'elite', aggroRadius: 96, speed: 44, wander: 0, leash: 480, flee: null, attackSpeed: 2.6,
    card: 'THE TOLL-CLERK. Nobody passes the bar unpaid.', deathLine: 'The bar comes to rest across the hall, and the Clerk closes his ledger.',
    abilities: [{ id: 'th_bar_sweep', cooldown: 20 }, { id: 'em_pay_toll', cooldown: 15 }, { id: 'th_ledger_slam' }],
    fight: { phases: [{ at: 0.5, yell: 'The bar swings back! Mind the count!' }],
      frenzy: { after: 300, yell: 'The bar will not stop.', mods: [{ stat: 'damageDone', mul: 1.5 }, { stat: 'attackSpeed', mul: 1.25 }] } },
    loot: { junk: 'grave_dust', table: [], gear: 'elite' } }),
  th_lot_caller: T({ name: 'The Lot-Caller', level: [50, 50], family: 'spirit', kind: ['elite'], elite: true, boss: true, behavior: 'elite', aggroRadius: 96, speed: 52, wander: 0, leash: 480, flee: null, attackSpeed: 2.2,
    card: 'THE LOT-CALLER. He sold every name on every list. He is still calling.',
    deathLine: 'He closes the Book. "Unsold." Somewhere far to the east, the fair lamps go out one by one.',
    abilities: [{ id: 'th_gavel', cooldown: 30 }, { id: 'em_bidding_bell', cooldown: 16 }],
    fight: { phases: [{ at: 0.35, yell: 'Open the Book! Every name in it is a lot!' }],
      frenzy: { after: 300, yell: 'SOLD. ALL OF IT. SOLD.', mods: [{ stat: 'damageDone', mul: 1.5 }, { stat: 'attackSpeed', mul: 1.3 }] } },
    loot: { junk: 'grave_dust', table: [], gear: 'elite' } }),
};
// looks: the live fair's foes (the brief's mock stand-ins; own creature recipes are a follow-up, creature_recipes.js is
// outside this lane)
const TOLL_SPRITES = {
  th_late_bidder: { sprite: 'barrow_shade', lq: 'borrowed_shadow' },
  th_called_bidder: { sprite: 'barrow_shade', lq: 'borrowed_shadow' },
  th_toll_clerk: { sprite: 'tower_sentinel', lq: 'glass_sentinel' },
  th_lot_caller: { sprite: 'barrow_tallywife', lq: 'borrowed_shadow' },
};
// boss tuning (the party bot's knobs, qa/sim/party_bot.mjs --place tollhall --level 50)
export const TOLL_TUNE = {
  th_toll_clerk: { hpMult: 3.0, dmgMult: 0.36 },
  th_lot_caller: { hpMult: 3.2, dmgMult: 0.34 },
  th_called_bidder: { hpMult: 0.25, dmgMult: 0 },
};
for (const [id, m] of Object.entries(TOLL_MOBS)) {
  MOB_SPRITES[id] = TOLL_SPRITES[id];
  MOBS[id] = m;
  m.id = id; m.sprite = TOLL_SPRITES[id].sprite; m.spriteLq = TOLL_SPRITES[id].lq; m.faction = 'hostile'; m.school = 'physical';
  m.elite = !!m.elite; m.leash = m.leash || 640;
  if (TOLL_TUNE[id]) { Object.assign(m, TOLL_TUNE[id]); m.leash = Math.max(m.leash, 480); }
  m.xp = null;
  const st = mobStats(id, m.level[0]);
  const harmless = id === 'th_called_bidder';
  Object.assign(m, { hp: st.hp, damage: harmless ? [0, 0] : st.damage, attackSpeed: m.attackSpeed || st.attackSpeed, armor: st.armor });
  m.loot.gold = harmless ? [0, 0] : st.gold;
  m.respawn = m.elite ? 360 : 90;
}

// ---------------------------------------------------------------- the Tollhall set (ilvl 50) and the Toll Tickets
// 2 and 4 pieces: plain stats; 5 pieces: the signature line the Endmarket set taught, a step further.
const S = (id, name, cls, armor, pieces, bonus, extra = {}) => ({ id, name, cls, armor, tier: 'tollhall', pieces, bonus, ...extra });
export const TOLL_SETS = {
  set_tollward: S('set_tollward', "Tollward's Plate", 'warden', 'plate',
    { head: ['tollward_helm', "Tollward's Helm"], chest: ['tollward_breastplate', "Tollward's Breastplate"], legs: ['tollward_greaves', "Tollward's Greaves"],
      hands: ['tollward_gauntlets', "Tollward's Gauntlets"], feet: ['tollward_sabatons', "Tollward's Sabatons"] },
    { 2: { text: 'Damage taken -3%.', mods: [{ stat: 'damageTaken', mul: 0.97 }] },
      4: { text: 'Stamina +4%.', mods: [{ stat: 'sta', mul: 1.04 }] },
      5: { text: 'Gatewheel bounces one more time.', modAbility: [{ id: 'warden_gatewheel', path: 'bounce.count', add: 1 }] } },
    { track: 'bulwark', for: 'Shieldwheel, Gatewheel' }),
  set_last_bell: S('set_last_bell', 'Last Bell Vestments', 'mender', 'cloth',
    { head: ['last_bell_hood', 'Last Bell Hood'], chest: ['last_bell_robe', 'Last Bell Robe'], legs: ['last_bell_trousers', 'Last Bell Trousers'],
      hands: ['last_bell_gloves', 'Last Bell Gloves'], feet: ['last_bell_slippers', 'Last Bell Slippers'] },
    { 2: { text: 'Healing +4%.', mods: [{ stat: 'healingDone', mul: 1.04 }] },
      4: { text: 'Spirit +4%.', mods: [{ stat: 'spi', mul: 1.04 }] },
      5: { text: 'Tolling Hammers spin 4.', modAbility: [{ id: 'mender_tolling_hammers', path: 'effects.#hammers.object.hammers', set: 4 }] } },
    { track: 'bell', for: 'Tidehammer, Tolling Hammers' }),
  set_struck_ledger: S('set_struck_ledger', 'Struck Ledger Folio', 'scribe', 'cloth',
    { head: ['struck_ledger_hood', 'Struck Ledger Hood'], chest: ['struck_ledger_robe', 'Struck Ledger Robe'], legs: ['struck_ledger_wraps', 'Struck Ledger Wraps'],
      hands: ['struck_ledger_gloves', 'Struck Ledger Gloves'], feet: ['struck_ledger_slippers', 'Struck Ledger Slippers'] },
    { 2: { text: 'Damage +3%.', mods: [{ stat: 'damageDone', mul: 1.03 }] },
      4: { text: 'Damage +2%.', mods: [{ stat: 'damageDone', mul: 1.02 }] },
      5: { text: 'You may write a third Ink Hound.', modAbility: [{ id: 'scribe_living_words', path: 'effects.#hound.object.max', set: 3 }] } },
    { track: 'quill', for: 'Author of Beasts, Living Words' }),
  set_far_drove: S('set_far_drove', 'Far Drove Harness', 'wayfinder', 'mail',
    { head: ['far_drove_coif', 'Far Drove Coif'], chest: ['far_drove_hauberk', 'Far Drove Hauberk'], legs: ['far_drove_chausses', 'Far Drove Chausses'],
      hands: ['far_drove_mitts', 'Far Drove Mitts'], feet: ['far_drove_boots', 'Far Drove Boots'] },
    { 2: { text: 'Damage +3%.', mods: [{ stat: 'damageDone', mul: 1.03 }] },
      4: { text: 'Agility +4%.', mods: [{ stat: 'agi', mul: 1.04 }] },
      5: { text: 'The Sand Kestrel breaks a cast twice as often.', modAbility: [{ id: 'wayfinder_sand_kestrel', path: 'effects.#bird.object.pet.interrupt.every', mul: 0.5 }] } },
    { track: 'snare', for: 'Falconer, Sand Kestrel' }),
  set_unsold: S('set_unsold', 'Unsold Leathers', 'inkblade', 'leather',
    { head: ['unsold_cap', 'Unsold Cap'], chest: ['unsold_jerkin', 'Unsold Jerkin'], legs: ['unsold_breeches', 'Unsold Breeches'],
      hands: ['unsold_gloves', 'Unsold Gloves'], feet: ['unsold_boots', 'Unsold Boots'] },
    { 2: { text: 'Critical strike +2%.', mods: [{ stat: 'crit', add: 0.02 }] },
      4: { text: 'Agility +4%.', mods: [{ stat: 'agi', mul: 1.04 }] },
      5: { text: 'Inkwalk lasts 1 s longer.', modAbility: [{ id: 'inkblade_inkwalk', path: 'effects.#walk.aura.duration', add: 1 }] } },
    { track: 'shade', for: 'Night Letter, Inkwalk' }),
};
const SLOT_STATS = { chest: { main: 13, sta: 14 }, legs: { main: 11, sta: 13 }, head: { main: 11, sta: 11 }, hands: { main: 10, sta: 10 }, feet: { main: 10, sta: 10, speed: 2 } };
export const TOLL_SLOTS = F(['head', 'chest', 'legs', 'hands', 'feet']);
export const TOLL_ITEMS = {};
for (const s of Object.values(TOLL_SETS)) {
  for (const [slot, [id, name]] of Object.entries(s.pieces)) {
    TOLL_ITEMS[id] = makeGear(id, name, slot, s.armor, TOLL_RULES.tollIlvl, 'set', SLOT_STATS[slot], { dungeon: 'tollhall', set: s.id, classes: [s.cls], forTrack: s.track, reqLevel: 50 });
  }
}
const SLOT_WORD = { head: 'Head', chest: 'Chest', legs: 'Legs', hands: 'Hands', feet: 'Feet' };
for (const slot of TOLL_SLOTS) {
  const id = `toll_ticket_${slot}`;
  TOLL_ITEMS[id] = F({ id, name: `Toll Ticket: ${SLOT_WORD[slot]}`, rarity: 'epic', kind: 'consumable', slot: null, stack: 5, value: 0, level: 50, reqLevel: 50,
    icon: 'icon_scroll', classes: null, bagSlots: 0, stats: {},
    text: `A ticket stamped PAID at the Tollhall bar. Use it to claim the ${SLOT_WORD[slot].toLowerCase()} piece of your class's Tollhall set (ilvl 50).`,
    use: F({ kind: 'lot_ticket', ticket: 'toll', slot }) });
}
// Redeemed: one held Lot or Street piece becomes ilvl 50, its look kept (worn pieces first, then the bags)
TOLL_ITEMS.th_redeemed = F({ id: 'th_redeemed', name: 'Redeemed', rarity: 'epic', kind: 'consumable', slot: null, stack: 10, value: 0, level: 50, reqLevel: 50,
  icon: 'icon_scroll', classes: null, bagSlots: 0, stats: {},
  text: 'A bill of sale with REDEEMED written across it. Use it to raise one Endmarket piece you hold (a Lot or Street piece, worn first) to item level 50. It keeps its look.',
  use: F({ kind: 'lot_ticket', ticket: 'redeem' }) });

// The Fair Gate street door's own dressing on Drovers' Reach (fairGateDecor in raid_endmarket.js calls this): the
// Tollhall door at 292-294,74 (out 293,76), its board and two lamps. Tiles match TOLL_DOOR in raid_places.js.
export const TOLL_GATE_CLEAR = F([290, 72, 296, 78]);
export const TOLL_GATE_DECOR = F([['lamp_post', 291, 76], ['lamp_post', 295, 76], ['signboard', 296, 77]]);
