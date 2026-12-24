// The Long Descent (BACKLOG 219; Scott approved D:/LQOnline/descent/BRIEF.md on 2026-12-22 with his own changes). Pure: no
// clock, no Math.random, no DOM. The sim side is src/sim/descent.js; the run hero and its safe save src/descent/ (the
// flow, the run record); the cards src/ui/descent_ui.js.
//
// SLICE 1 of the first piece (row 219): one stored run seed, the temporary run hero, floors 1 to 5 in the Root Floors
// look, the floor 5 boss and its landing, three chests (gear only), walk out or fall = the end card. SLICE 2: floors 6 to
// 10 (the Bone Floors), the floor 10 boss and landing, keepsakes in the chests, Deepfound pieces for the real hero (boss
// drops on 5 and 10, written once through src/descent/drop_writer.js), carrying 2 in, the floor 10 depth mark and title.
// Behind a flag (?descent=1): nothing changes for players until the first piece is finished.
//
//   runRng(seed, label)           -> the run's only source of randomness: createRng(hashSeed(`descent<V>:<seed>:<label>`))
//                                    (src/sim/rng.js). Every choice in a run draws from a stream of the ONE run seed:
//                                    'floor<f>' the floor's layout and foes, 'f<f>:c<k>' chest k's find, 'f<f>:keep'
//                                    which chest holds the keepsake, 'keeps' the keepsakes' order, 'deep<f>' and
//                                    'deep<f>:roll' boss floor f's Deepfound piece and its chance after the first clear.
//                                    Never the world's
//                                    stream, Math.random or the clock (Descent of the week, row 221, depends on it).
//   floorId(seed, f)              -> 'dsc_k3x9a_3'     a floor's place id; a hero's copy is 'dsc_k3x9a_3#12'
//   landingId(seed, f)            -> 'dsc_k3x9a_5l'    the safe landing after floor f's boss
//   parseDescentId(id)            -> { seed, floor, landing } | null
//   buildDescentFloor(seed, f)    -> a zone (the rift floor builder, src/data/rift.js carveFloor, made shorter)
//   buildLanding(seed, f)         -> the landing's zone: one small room, a lantern, no foes
//   descentPlace(zone)            -> its src/data/dungeons.js shaped record (copy tuning; no bosses list, so no dungeon loot;
//                                    no `levels`, so dflow's level sync never touches the run hero)
//   descentZoneMaker()            -> (id) => zone | null    copies.js addZoneMaker
//
// SCOTT: EVERY NAME AND LINE BELOW IS A DRAFT (descent lane, 2026-12-23).
import { createRng, hashSeed } from '../sim/rng.js';
import { carveFloor, RIFT_LOOKS } from './rift.js';

export const DESCENT_DRAFT = true;
export const DESCENT_VERSION = 1;   // in every stream's label: a change to what a seed builds bumps it (qa/tests/descent.test.mjs pins)

export const DESCENT_RULES = Object.freeze({
  floors: 10,                // the first piece: floors 1 to 10 (slice 2 added 6 to 10, the Bone Floors); deeper is the next piece
  bossEvery: 5,              // every fifth floor ends in a boss, then a safe landing
  rooms: Object.freeze([3, 4]),          // rooms per floor (the rift builder makes 6 or 7)
  // foe level by floor (index = floor), and the level a run hero is raised to on reaching the floor (the stair's lift): the
  // brief's "about level 7 by floor 4" and "level 21 by floor 15" (13 at floor 10 is on that line). Kills add their own XP.
  foeLevel: Object.freeze([0, 1, 3, 5, 7, 8, 9, 10, 11, 12, 13]),
  heroLevel: Object.freeze([0, 1, 3, 5, 7, 8, 9, 10, 11, 12, 13]),
  bossLevel: Object.freeze({ 5: 9, 10: 14 }),
  pack: Object.freeze({ 1: [1, 2], 2: [1, 2], 3: [2, 3], 4: [2, 3], 5: [2, 3], 6: [2, 2], 7: [2, 3], 8: [2, 3], 9: [2, 3], 10: [2, 3] }),   // foes per pack by floor
  packsPer: 2,               // packs in each room on the way (the last room keeps one, or the boss)
  trash: Object.freeze({ hp: 0.75, dmg: 0.55 }),   // the dungeons' copy tuning (Rootcellar Den, Smugglers' Cut)
  finds: 3,                  // three chests, take one
  findIlvl: 1,               // a find's item level: the floor's foe level + this
  findRarity: Object.freeze(['magic', 'magic', 'rare']),   // one is drawn per chest from the chest's own stream
  // slice 2: one of the three chests on each floor holds a keepsake (which one: the floor's 'f<f>:keep' stream); the
  // keepsakes on offer come in the run's own shuffled order ('keeps' stream), so a run never offers one twice
  keepChests: 1,
  // Deepfound (the brief's "APPROVED with changes", Scott 2026-12-22): permanent pieces for the REAL hero
  deep: Object.freeze({
    floors: Object.freeze([5, 10]),     // the boss floors that drop one (every fifth-floor boss)
    plus: (f) => (f <= 5 ? 3 : f <= 10 ? 4 : 5),   // item level = the real hero's level + this ("a few levels higher")
    again: 0.25,                        // after the first clear of a boss floor (a sure thing), the chance of another
    rarity: 'rare',                     // rolled as a rare (its affixes and minor power); shown in its own colour
    sellMul: 0.1,                       // bound to the hero and sold for little: never farmed for gold
    carry: 2,                           // a hero may carry this many into a run
    maxIlvl: 50,                        // item level and item powers stop at 50
    keepIds: 60,                        // the newest drop ids a hero keeps (a finished run's ids are never needed again)
  }),
  // depth marks (the brief, item 8): the best floor sets a lantern mark by the name, with a title at each
  marks: Object.freeze({ 10: 'deep_tenth' }),
  doorTiles: 2,              // the door card shows within this many tiles of the door spot
  doorKeep: 3,               // descentfix1: with the door open, plain foes keep this many tiles off the door spot and leave a hero
                             // standing within doorTiles of it be (src/sim/descent.js doorShut / sense, the lit-lamp way)
  stairTiles: 1,             // standing this close to the stair's tile takes it
  chestTiles: 2,             // the nearest chest's card shows within this many tiles
});

// The Root Floors (floors 1 to 5): torchlit earth caves, Rootcellar Den and Smugglers' Cut foes and bosses (the rifts'
// `cellar` look as it is: src/data/rift.js RIFT_LOOKS). The Bone Floors (6 to 10, slice 2): old stone halls, the rifts'
// `barrow` look with the Wethers' Barrow's own foes and its three bosses (the Barrow Deep Halls' are for later floors).
export const DESCENT_LOOKS = Object.freeze({
  root: Object.freeze({ look: 'cellar', from: 1, to: 5, entry: 'The Stair Foot', last: 'The Root Hall' }),
  bone: Object.freeze({ look: 'barrow', from: 6, to: 10, entry: 'The Bone Stair', last: 'The Counting Hall',
    trash: Object.freeze(['barrow_wether', 'barrow_shade']), guardians: Object.freeze(['barrow_bellwether', 'barrow_tallywife', 'barrow_reeve']) }),
});
export const lookFor = (floor) => Object.values(DESCENT_LOOKS).find((l) => floor >= l.from && floor <= l.to) || DESCENT_LOOKS.root;

// Keepsakes (the brief: "small rules that last the whole run"): run-only finds in the same walk-up chests. Each is a power
// record of the game's own shape (src/data/legendary_powers.js: `mods` and `procs`), worn by the run hero as e.keepPw
// (src/sim/stats.js powersOf). They vanish with the run. SCOTT: every name and line is a DRAFT.
const K = (id, name, text, rec) => Object.freeze({ id, name, text, kind: 'keepsake', ...rec });
export const KEEPSAKES = Object.freeze({
  ks_tolling_bell: K('ks_tolling_bell', 'Tolling Bell', 'One skill in ten rings a bell that slows foes near you for 3 s.',
    { procs: [{ on: 'cast', chance: 0.1, icd: 3, effects: [{ type: 'aura', to: 'enemies_near_self', radius: 48, aura: { id: 'ks_tolled', name: 'Tolled', icon: 'icon_slow', kind: 'debuff', duration: 3, flags: ['slow'], mods: [{ stat: 'slow', add: 0.3 }] } }] }] }),
  ks_mudstone_heart: K('ks_mudstone_heart', 'Mudstone Heart', '10% more health.', { mods: [{ stat: 'maxHp', mul: 1.1 }] }),
  ks_root_knot: K('ks_root_knot', 'Root Knot', 'Each foe you defeat gives back 5% of your health.',
    { procs: [{ on: 'kill', effects: [{ type: 'heal', to: 'self', pctMaxHp: 0.05, canCrit: false, noThreat: true, ability: 'ks_root_knot' }] }] }),
  ks_lamp_oil: K('ks_lamp_oil', 'Lamp Oil Flask', 'Your critical hits burn the foe for 4 fire damage plus 0.8 a level. At most once every 3 s.',
    { procs: [{ on: 'crit', icd: 3, effects: [{ type: 'damage', to: 'target', amount: { base: 4, perLevel: 0.8 }, school: 'fire', canCrit: false, ability: 'ks_lamp_oil' }] }] }),
  ks_cellar_key: K('ks_cellar_key', 'Cellar Key', '+4% critical strike.', { mods: [{ stat: 'crit', add: 0.04 }] }),
  ks_worn_boots: K('ks_worn_boots', 'Worn Boots', 'You move 10% faster.', { mods: [{ stat: 'speed', add: 0.1 }] }),
  ks_tally_stick: K('ks_tally_stick', 'Tally Stick', 'You deal 8% more damage.', { mods: [{ stat: 'damageDone', mul: 1.08 }] }),
  ks_shroud_scrap: K('ks_shroud_scrap', 'Shroud Scrap', 'You take 8% less damage.', { mods: [{ stat: 'damageTaken', mul: 0.92 }] }),
  ks_ink_pot: K('ks_ink_pot', 'Cracked Ink Pot', 'Each skill has a 10% chance to give back 6% of your Mana, Focus or Resolve. At most once every 8 s.',
    { procs: [{ on: 'cast', chance: 0.1, icd: 8, effects: [{ type: 'resource', to: 'self', kind: 'any', pctOfMax: 0.06 }] }] }),
  ks_barrow_coin: K('ks_barrow_coin', 'Barrow Coin', 'When you are struck, a ward takes damage equal to 8% of your health for 6 s. At most once every 20 s.',
    { procs: [{ on: 'damageTaken', icd: 20, effects: [{ type: 'aura', to: 'self', aura: { id: 'ks_barrow_coin', name: 'Barrow Coin', icon: 'mender_warding_word', kind: 'buff', duration: 6, absorb: { pctMaxHp: 0.08 } } }] }] }),
  ks_wether_horn: K('ks_wether_horn', "Wether's Horn", 'Each foe you defeat gives you 15% more damage for 6 s.',
    { procs: [{ on: 'kill', effects: [{ type: 'aura', to: 'self', aura: { id: 'ks_wether_horn', name: "Wether's Horn", icon: 'icon_haste', kind: 'buff', duration: 6, mods: [{ stat: 'damageDone', mul: 1.15 }] } }] }] }),
  ks_candle_stub: K('ks_candle_stub', 'Candle Stub', 'Your heals are 15% stronger.', { mods: [{ stat: 'healingDone', mul: 1.15 }] }),
  ks_sow_bristle: K('ks_sow_bristle', "Sow's Bristle", 'When you are struck, a 20% chance to prick the foe for 3 damage plus 0.6 a level.',
    { procs: [{ on: 'damageTaken', chance: 0.2, effects: [{ type: 'damage', to: 'attacker', amount: { base: 3, perLevel: 0.6 }, school: 'physical', canCrit: false, ability: 'ks_sow_bristle' }] }] }),
  ks_lantern_wick: K('ks_lantern_wick', 'Lantern Wick', '+4% chance to dodge.', { mods: [{ stat: 'dodge', add: 0.04 }] }),
  ks_clock_tick: K('ks_clock_tick', 'Clock Tick', 'You swing 8% faster and cast 7% quicker.', { mods: [{ stat: 'autoSpeed', mul: 1.08 }, { stat: 'castTime', mul: 0.93 }] }),
});
export const KEEPSAKE_IDS = Object.freeze(Object.keys(KEEPSAKES));

export const DESCENT_TEXT = Object.freeze({
  name: 'The Long Descent',
  floorName: (f) => `The Long Descent, floor ${f}`,
  label: (f) => `Floor ${f}`,
  entry: (f) => (f === 1 ? 'The First Step' : lookFor(f).entry),
  last: (f, boss) => (boss ? lookFor(f).last : 'The Chest Room'),
  landing: 'The Landing',
  landingAt: (f) => `The Landing, floor ${f}`,
  flavour: 'One long cave with new floors every time you go in.',
  stair: 'The Stair Down',
  chest: 'A Find',
  deep: 'Deepfound',
});

export const seedText = (seed) => (seed >>> 0).toString(36);
export const floorId = (seed, f) => `dsc_${seedText(seed)}_${f | 0}`;
export const landingId = (seed, f) => `dsc_${seedText(seed)}_${f | 0}l`;
export function parseDescentId(id) {
  const m = /^dsc_([0-9a-z]{1,7})_(\d{1,2})(l?)$/.exec(String(id || '').split('#')[0]);
  if (!m) return null;
  const seed = parseInt(m[1], 36), floor = +m[2];
  if (!Number.isFinite(seed) || seed > 0xffffffff || floor < 1 || floor > DESCENT_RULES.floors) return null;
  if (m[3] && floor % DESCENT_RULES.bossEvery !== 0) return null;
  return { seed: seed >>> 0, floor, landing: !!m[3] };
}
export const isDescentId = (id) => !!parseDescentId(id);
export const isBossFloor = (f) => f % DESCENT_RULES.bossEvery === 0;
/** The landings a run can be saved at and resumed from: the start of floor 1, then after every boss floor. */
export const LANDING_FLOORS = Object.freeze([1, ...Array.from({ length: Math.floor(DESCENT_RULES.floors / DESCENT_RULES.bossEvery) }, (_, i) => (i + 1) * DESCENT_RULES.bossEvery)]);

/** A Deepfound piece's item level and wear level for a real hero of level `real` found on floor f (the brief: real level
 *  + 3 at floors 1 to 5, + 4 at 6 to 10, + 5 deeper; worn at once, so its wear level is the real level; both stop at 50). */
export function deepLevels(real, f) {
  const D = DESCENT_RULES.deep;
  const L = Math.max(1, Math.min(D.maxIlvl, real | 0));
  return { ilvl: Math.min(D.maxIlvl, L + D.plus(f)), req: L };
}
/** The run's keepsake offers in order: the 15 shuffled by the run's own 'keeps' stream. Floor f offers the f-th. */
export function keepOrder(seed) { return runRng(seed, 'keeps').shuffle([...KEEPSAKE_IDS]); }

/** The run's random streams: one seed, one label per choice. */
export function runRng(seed, label) { return createRng(hashSeed(`descent${DESCENT_VERSION}:${seed >>> 0}:${label}`)); }

export function buildDescentFloor(seed, f) {
  const R = DESCENT_RULES;
  const boss = isBossFloor(f);
  const L = R.foeLevel[f] || 1;
  const DL = lookFor(f);
  const look = RIFT_LOOKS[DL.look];
  const zone = carveFloor(runRng(seed, `floor${f}`), { shape: {
    id: floorId(seed, f), name: DESCENT_TEXT.floorName(f), label: DESCENT_TEXT.label(f), levels: [L, L + 1], look: DL.look,
    rooms: R.rooms, sides: 0, pack: R.pack[f] || [2, 3], packsPer: R.packsPer, held: false, seal: false, stones: false,
    ...(DL.trash ? { trash: DL.trash } : {}),
    guardians: boss ? (DL.guardians || look.guardians) : null, bossLevel: R.bossLevel[f] || L + 1,
    levelOf: (rng) => L + (rng.chance(0.3) ? 1 : 0), text: { entry: DESCENT_TEXT.entry(f), last: DESCENT_TEXT.last(f, boss) },
    flavour: DESCENT_TEXT.flavour, joins: [],
  } });
  const last = zone.floorPlan.last;
  // the stair down at the far (top) side of the last room; the three chests across its middle, apart from each other
  const stair = [last.x + (last.w >> 1) - 1, last.y + 1];
  const my = last.y + (last.h >> 1) + (boss ? 3 : 0);
  const cx = last.x + (last.w >> 1);
  const chests = [[cx - 4, my], [cx, my], [cx + 4, my]];
  zone.descent = { seed: seed >>> 0, floor: f, boss, stair, chests, version: DESCENT_VERSION };
  return zone;
}

// The landing: one small torchlit room off the boss floor; a lantern, no foes. Its stair down leads on (floor 5's to floor
// 6), and is shut at the deepest landing of this piece (floor 10's: deeper floors are the next piece).
const LW = 18, LH = 14;
export function buildLanding(seed, f) {
  const id = landingId(seed, f);
  const look = RIFT_LOOKS[lookFor(f).look];
  const g = Array.from({ length: LH }, (_, y) => Array.from({ length: LW }, (_, x) => (x >= 3 && x < LW - 3 && y >= 3 && y < LH - 3 ? '.' : '#')));
  const post = [5, 3];
  g[post[1]][post[0]] = '#';
  const L = DESCENT_RULES.foeLevel[f] || 1;
  const levels = [L, L + 1];
  const name = DESCENT_TEXT.landingAt(f);
  return {
    id, name, kind: look.kind, w: LW, h: LH, music: look.music, lighting: { tint: 'none', dark: 0.3 }, under: look.floor,
    legend: { '.': look.floor, '#': 'x1_crag_top', '~': 'x1_tarn' }, ground: g.map((r) => r.map((c) => (c === '#' ? '#' : '.')).join('')),
    overlays: [], decor: [{ t: 'lamp_post', x: post[0], y: post[1], state: 1 }, { t: 'lamp_post', x: LW - 6, y: 3, state: 1 }], overhead: [],
    collision: g.map((r) => r.join('')), joins: [], arrival: [LW >> 1, LH - 5], levels, flavour: DESCENT_TEXT.flavour,
    areas: [{ id: `${id}_room`, name, x: 3, y: 3, w: LW - 6, h: LH - 6, levels }],
    lanterns: [{ id: `${id}_lantern`, name, x: post[0], y: post[1] + 1, post }],
    spawns: [], npcs: [], nodes: [], signs: [], hooks: [], secrets: [],
    dungeon: { id, kind: look.kind, name, levels, label: DESCENT_TEXT.label(f), chests: [] },
    descent: { seed: seed >>> 0, floor: f, landing: true, shut: f >= DESCENT_RULES.floors, stair: [(LW >> 1) - 1, 4], chests: [], version: DESCENT_VERSION },
  };
}

/** A floor or landing as a src/data/dungeons.js place. No `bosses` (dungeon loot never rolls: a run's drops come from the
 *  run seed) and no `levels` (src/sim/delve.js level sync skips it: the run hero is level 1 at the door, on purpose). */
export function descentPlace(zone) {
  return {
    id: zone.id, descent: true, name: zone.name, kind: zone.kind, flavour: zone.flavour,
    trash: { ...DESCENT_RULES.trash }, bosses: [], last: null, drops: {}, loot: null,
  };
}

export function descentZoneMaker() {
  return (id) => {
    const p = parseDescentId(id);
    if (!p) return null;
    if (p.landing) return buildLanding(p.seed, p.floor);
    return buildDescentFloor(p.seed, p.floor);
  };
}

/** The door: an open spot on the world beside the Wethers' Barrow's doorway (the stills borrowed that doorway): the first
 *  tile, a few steps east or west of the doorway, whose 3 by 3 block is open ground and whose button can never show at the
 *  same time as a dungeon's own door card (src/sim/delve.js shows that within 3 tiles of a doorway's step). */
export function descentDoor(world, worldId) {
  const d = ((world && world.doors) || []).find((x) => x.id === 'barrow');
  if (!d || !world.collision) return null;
  const open = (x, y) => world.collision[y] && world.collision[y][x] === '.';
  const block = (x, y) => [-1, 0, 1].every((dy) => [-1, 0, 1].every((dx) => open(x + dx, y + dy)));
  const apart = (x, y) => world.doors.every((o) => Math.max(Math.abs(x - o.out[0]), Math.abs(y - o.out[1])) > 3 + DESCENT_RULES.doorTiles);
  for (const dy of [1, 2, 0, 3, -1, 4]) {
    for (const dx of [6, -6, 7, -7, 8, -8]) {
      const x = d.out[0] + dx, y = d.out[1] + dy;
      if (block(x, y) && apart(x, y)) return { zone: worldId, x, y, face: 'up', barrow: [...d.out] };
    }
  }
  return null;
}
