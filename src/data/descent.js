// The Long Descent (BACKLOG 219; Scott approved D:/LQOnline/descent/BRIEF.md on 2026-12-22 with his own changes). Pure: no
// clock, no Math.random, no DOM. The sim side is src/sim/descent.js; the run hero and its safe save src/descent/ (the
// flow, the run record); the cards src/ui/descent_ui.js.
//
// SLICE 1 of the first piece (row 219): one stored run seed, the temporary run hero, floors 1 to 5 in the Root Floors
// look, the floor 5 boss and its landing, three chests (gear only), walk out or fall = the end card. Behind a flag
// (?descent=1): nothing changes for players until the first piece is finished.
//
//   runRng(seed, label)           -> the run's only source of randomness: createRng(hashSeed(`descent<V>:<seed>:<label>`))
//                                    (src/sim/rng.js). Every choice in a run draws from a stream of the ONE run seed:
//                                    'floor<f>' the floor's layout and foes, 'f<f>:c<k>' chest k's find. Never the world's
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
  floors: 5,                 // slice 1: floors 1 to 5 (6 to 10 and the Bone Floors are the next slice of the first piece)
  bossEvery: 5,              // every fifth floor ends in a boss, then a safe landing
  rooms: Object.freeze([3, 4]),          // rooms per floor (the rift builder makes 6 or 7)
  // foe level by floor (index = floor), and the level a run hero is raised to on reaching the floor (the stair's lift): the
  // brief's "about level 7 by floor 4". Kills add their own XP on top.
  foeLevel: Object.freeze([0, 1, 3, 5, 7, 8]),
  heroLevel: Object.freeze([0, 1, 3, 5, 7, 8]),
  bossLevel: Object.freeze({ 5: 9 }),
  pack: Object.freeze({ 1: [1, 2], 2: [1, 2], 3: [2, 3], 4: [2, 3], 5: [2, 3] }),   // foes per pack by floor
  packsPer: 2,               // packs in each room on the way (the last room keeps one, or the boss)
  trash: Object.freeze({ hp: 0.75, dmg: 0.55 }),   // the dungeons' copy tuning (Rootcellar Den, Smugglers' Cut)
  finds: 3,                  // three chests, take one
  findIlvl: 1,               // a find's item level: the floor's foe level + this
  findRarity: Object.freeze(['magic', 'magic', 'rare']),   // one is drawn per chest from the chest's own stream
  doorTiles: 2,              // the door card shows within this many tiles of the door spot
  stairTiles: 1,             // standing this close to the stair's tile takes it
  chestTiles: 2,             // the nearest chest's card shows within this many tiles
});

// The Root Floors (floors 1 to 5): torchlit earth caves, Rootcellar Den and Smugglers' Cut foes and bosses (the rifts'
// `cellar` look as it is: src/data/rift.js RIFT_LOOKS).
export const DESCENT_LOOKS = Object.freeze({ root: Object.freeze({ look: 'cellar', from: 1, to: 5 }) });
export const lookFor = (floor) => Object.values(DESCENT_LOOKS).find((l) => floor >= l.from && floor <= l.to) || DESCENT_LOOKS.root;

export const DESCENT_TEXT = Object.freeze({
  name: 'The Long Descent',
  floorName: (f) => `The Long Descent, floor ${f}`,
  label: (f) => `Floor ${f}`,
  entry: (f) => (f === 1 ? 'The First Step' : 'The Stair Foot'),
  last: (f, boss) => (boss ? 'The Root Hall' : 'The Chest Room'),
  landing: 'The Landing',
  flavour: 'One long cave with new floors every time you go in.',
  stair: 'The Stair Down',
  chest: 'A Find',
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

/** The run's random streams: one seed, one label per choice. */
export function runRng(seed, label) { return createRng(hashSeed(`descent${DESCENT_VERSION}:${seed >>> 0}:${label}`)); }

export function buildDescentFloor(seed, f) {
  const R = DESCENT_RULES;
  const boss = isBossFloor(f);
  const L = R.foeLevel[f] || 1;
  const look = RIFT_LOOKS[lookFor(f).look];
  const zone = carveFloor(runRng(seed, `floor${f}`), { shape: {
    id: floorId(seed, f), name: DESCENT_TEXT.floorName(f), label: DESCENT_TEXT.label(f), levels: [L, L + 1], look: lookFor(f).look,
    rooms: R.rooms, sides: 0, pack: R.pack[f] || [2, 3], packsPer: R.packsPer, held: false, seal: false, stones: false,
    guardians: boss ? look.guardians : null, bossLevel: R.bossLevel[f] || L + 1,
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

// The landing: one small torchlit room off the boss floor; a lantern, no foes. Its stair down is shut in slice 1.
const LW = 18, LH = 14;
export function buildLanding(seed, f) {
  const id = landingId(seed, f);
  const look = RIFT_LOOKS[lookFor(f).look];
  const g = Array.from({ length: LH }, (_, y) => Array.from({ length: LW }, (_, x) => (x >= 3 && x < LW - 3 && y >= 3 && y < LH - 3 ? '.' : '#')));
  const post = [5, 3];
  g[post[1]][post[0]] = '#';
  const L = DESCENT_RULES.foeLevel[f] || 1;
  const levels = [L, L + 1];
  const name = DESCENT_TEXT.landing;
  return {
    id, name, kind: look.kind, w: LW, h: LH, music: look.music, lighting: { tint: 'none', dark: 0.3 }, under: look.floor,
    legend: { '.': look.floor, '#': 'x1_crag_top', '~': 'x1_tarn' }, ground: g.map((r) => r.map((c) => (c === '#' ? '#' : '.')).join('')),
    overlays: [], decor: [{ t: 'lamp_post', x: post[0], y: post[1], state: 1 }, { t: 'lamp_post', x: LW - 6, y: 3, state: 1 }], overhead: [],
    collision: g.map((r) => r.join('')), joins: [], arrival: [LW >> 1, LH - 5], levels, flavour: DESCENT_TEXT.flavour,
    areas: [{ id: `${id}_room`, name, x: 3, y: 3, w: LW - 6, h: LH - 6, levels }],
    lanterns: [{ id: `${id}_lantern`, name, x: post[0], y: post[1] + 1, post }],
    spawns: [], npcs: [], nodes: [], signs: [], hooks: [], secrets: [],
    dungeon: { id, kind: look.kind, name, levels, label: DESCENT_TEXT.label(f), chests: [] },
    descent: { seed: seed >>> 0, floor: f, landing: true, stair: [(LW >> 1) - 1, 4], chests: [], version: DESCENT_VERSION },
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
