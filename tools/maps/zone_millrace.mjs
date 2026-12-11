// The Millrace (cap 35, stage 1, 2026-11-27; docs/handoff/briefs/BRIEF_cap35_millrace.md sections 1 to 3): the land
// and the hub, levels 30 to 35. A mill hamlet in flood below a broken weir. Its own outdoor zone, 128 x 88 tiles
// (Downs-sized), joined to the world at Ferrick's chain on the Downs' south-east road (a level 30 gate, zone_downs.mjs).
//
//   south         The Chain Road: the arrival from the Downs, Ferrick's chain lying slack across the road, the board,
//                 a short flooded verge, the first lantern in sight.
//   centre east   Ferrick's Mill: the hub. A wooden plaza, the mill (a two-floor loomhouse) on the race, the code-built
//                 water wheel in the race beside it, an inn, provisions, a kitemaster, a bounty board, the lantern. A
//                 door spot in the mill's undercroft is kept for the Weir Works (the cave lane builds the cave).
//   centre west   The Flood Lanes: shallows you wade (a slow), deep pools you cannot cross except on the plank catwalks,
//                 cottages standing in the wet, washed ledgers on the verges.
//   north         The Upper Weir: the broken dam, deep water behind it, the gap the race runs out of.
//
// The wade rule (zone.wade, src/sim/realm_mech.js): shallow water is walkable and slows a hero by 15%; deep water blocks,
// except on the catwalks (plank overlays, walkable) and the two lower fords (walkable shallows across the race).
// Foes (cap 35 foes and quests lane, 2026-11-27): CAMP_FOES puts a pack of 2 or 3 on each camp spot at the spot's level
// (the templates are src/data/millrace_foes.js), the Weir-Count alone on the elite spot, and the mill board's two named
// foes on spots of their own; the washed ledgers are the Wet Pages quest's gather nodes; three small unbannered areas
// along the race are Ferrick's chalk marks (an explore quest). Quests and the board: src/data/millrace_quests.js.
// Built with the big-zone kit (bigzone_kit.mjs). Code-built props (the wheel, the board, the ledgers, the slack chain,
// the undercroft door) are zone.millProps, drawn by src/render3d/mill3d.js. Deterministic. All names are drafts.
import { bigZone } from './bigzone_kit.mjs';
import { hash01, vnoise } from './kit.mjs';

export const W = 128, H = 88;
// the pass south to the world: its cells here, where a hero lands coming in, and where they land on the world going
// back (downs tiles 100, 90 = world 100, 190: just north of Ferrick's chain)
export const GATE = { x: 91, y: 87, w: 3, h: 1, arrive: [92, 84] };
export const WORLD_GATE = { arrive: [100, 190] };
// the Weir Works door spot (the cave lane adds the cave and its door entry in src/data/dungeons.js, door.zone
// 'millrace'): the cells in the mill's undercroft on the race side, and the walkable cell outside it
// cap 40 stage 2: the Millrace Stile to Keepers' Terrace (the east edge), its level and the quest it waits for
export const STILE = { x: 127, y: 43, w: 1, h: 3, arrive: [122, 44], minLevel: 35, needs: 'mr_pages_to_the_east' };
export const WEIR_WORKS_DOOR = { x: 77, y: 35, w: 1, h: 2, out: [77, 38], dir: 'left' };
// the hub's named spots (tiles)
export const YARD_WHEEL = { x: 104, y: 50, w: 4, h: 2 };   // look5: the yard's pit wheel
export const YARD_FLUME = { pts: [[120.5, 51], [106.75, 51]], legs: [[108.6, 51], [111.3, 51], [114, 51], [116.7, 51]] };   // look5: the flume that feeds it
// millyard (backlog 40, 2026-12-07): the mill yard's everyday clutter, drawn by src/render3d/mill3d.js (mr_yard, the
// start-realm square kit): [kind, x, y, ry] with x, y a piece's centre in tiles and ry in degrees, then the cells it
// stands on (made solid). Kept off the doors' approaches, the people's spots, the lantern, the roads out and the
// kitemaster's landing. And the yard's own sun (region lighting.sun, renderer3d.js): held low and warm in the west by
// day, so the props throw long evening shadows across the planks.
export const YARD_SUN = { az: -0.95, elev: 0.1, color: '#ffa860', k: 1.9, hemi: 0.7, env: 0.7 };
// packed-earth work floors in the plaza, where the deck stops square (x0, y0, x1, y1 in tiles): the carts' unloading
// floor by the yard wheel and the mill's own floor by its cart
export const YARD_EARTH = [[97, 53, 108, 55], [80, 50, 86, 53]];
export const YARD_DRESS = [
  // the inn's front: a barrel behind Dace's trough (the rail and the Courser west of the door are mounts.js MILL_HOOK),
  // a flower box and jars east of the door
  ['barrel', 88.5, 40.5, 0, [[88, 40]]],
  ['flowerbox', 95.0, 40.4, 0, [[94, 40], [95, 40]]], ['jars', 95.5, 41.4, 0, [[95, 41]]],
  // between the inn and the shop: a stall under an awning, a sack, the shop's flower box west of its door
  ['stall', 98.9, 43.4, 0, [[97, 43], [98, 43], [99, 43]]], ['sack', 98.4, 40.6, 20, [[98, 40]]],
  ['flowerbox', 100.0, 40.4, 0, [[99, 40], [100, 40]]],
  // by the tall house: a barrel, a crate and sacks (the crate by the lamp is the map's own)
  ['barrel', 104.5, 42.6, 0, [[104, 42]]], ['crate', 105.4, 43.5, 15, [[105, 43]]], ['sack', 105.5, 44.5, 60, [[105, 44]]],
  // east of the plaza on the grass: a woodpile and a bale
  ['woodpile', 110.5, 41.5, 0, [[109, 41], [110, 41], [111, 41]]], ['hay', 111.6, 43.4, 30, [[111, 43]]],
  // the grain for the yard wheel: sacks by its pit, a crate and a barrel, a hay cart on the south side
  ['sack', 103.4, 50.6, 0, [[103, 50]]], ['sack', 103.5, 51.6, 40, [[103, 51]]],
  ['crate', 104.6, 52.6, 10, [[104, 52]]], ['barrel', 105.6, 52.7, 0, [[105, 52]]],
  ['cart', 103.5, 54.4, 0, [[102, 54], [103, 54], [104, 54], [105, 54]]],
  // the mill's front: a woodpile against the race-side wall, a hay cart and sacks in the west of the yard
  ['woodpile', 79.2, 41.4, 0, [[78, 41], [79, 41]]],
  ['cart', 84.1, 49.5, 180, [[82, 49], [83, 49], [84, 49]]], ['sack', 84.4, 47.6, 0, [[84, 47]]], ['sack', 86.5, 49.5, 70, [[86, 49]]],
  // by the lantern: a bench and a planter north of the lamp, a crate and sacks south east of it
  ['bench', 95.9, 44.55, 0, [[95, 44], [96, 44]]], ['jars', 97.5, 44.5, 0, [[97, 44]]],   // millyard4: jars, not the kit's plain planter box
  ['crate', 96.5, 49.5, 25, [[96, 49]]], ['sack', 97.5, 49.4, 50, [[97, 49]]],
  // the south edge: planters, a flower box, jars by the trough
  ['planter', 79.5, 54.5, 0, [[79, 54]]], ['flowerbox', 85.0, 55.3, 0, [[84, 55], [85, 55]]], ['planter', 89.5, 54.6, 0, [[89, 54]]],
  ['jars', 97.5, 52.5, 0, [[97, 52]]],
  // millyard4: a barrel on the east boards by the straw (it also moves the townsfolk's standing chat off the lantern's walk)
  ['barrel', 102.5, 49.5, 0, [[102, 49]]],
  // millyard fix1: the map's own hay rick (x1_haystack_a at 99,51, a smooth dome in 3D) and bale (x1_haybale at 102,52)
  // get a thatched straw cover drawn round them; they stand on the decor's own solid cells, so no cells of their own
  ['haystack', 100.0, 51.5, 0, []], ['roundbale', 102.5, 52.5, 0, []],
];
// millyard fix1: flagstones across the yard's centre (x0, y0, x1, y1 in tiles, plaza cells only): the lantern's square
// and the walks to the mill, inn and shop doors. The deck (mill3d.js) leaves these cells to the stones, so the centre
// band is no longer one plank material end to end; walkable, render only.
// millyard4: straw trodden into the boards (x, y, r in tiles: ragged patches, render only) round the rick and the bale,
// where the carts unload, along the east boards to the wheel and by the mill's cart
export const YARD_STRAW = [
  [101.3, 50.6, 0.9], [98.4, 52.9, 0.9], [100.9, 53.3, 0.7], [103.3, 53.3, 0.8], [102.2, 49.5, 0.7],
  [102.9, 46.9, 1.0], [102.7, 44.9, 0.7], [105.9, 45.3, 0.8], [104.8, 48.6, 0.9], [107.2, 50.2, 0.7], [106.6, 53.6, 0.8],
  [85.6, 50.7, 0.8], [87.4, 51.8, 0.6],
];
export const YARD_FLAGS = [[86, 44, 101, 49], [91, 40, 93, 43], [101, 40, 103, 43], [80, 40, 82, 43], [82, 44, 85, 45]];
export const HUB = {
  plaza: { x0: 78, y0: 40, x1: 108, y1: 55 }, lantern: [92, 48], board: [86, 42], kitemaster: [106, 47], land: [106, 48],
  inn: [91, 42], innkeeper: [92, 41], vendor: [102, 41], clerk: [83, 41], hand: [79, 45], child: [98, 50],
};
// camp spots: 8 to 12 tiles apart, a level each (CAMP_FOES below fills them). Lane lfcamps 2026-12-04 (BACKLOG 12): every
// camp foe stands more than LANTERN_CLEAR tiles from every lantern, so a hero who wakes at one is not inside a pack's aggro
// (flood_n, flood_c, flood_e by mr_flood; weir_e by mr_weir; verge, verge_s by mr_chain_road were moved out).
export const LANTERN_CLEAR = 12;
export const CAMPS = [
  { id: 'mr_camp_flood_nw', x: 14, y: 34, level: 31, area: 'mr_flood' },
  { id: 'mr_camp_flood_n', x: 25, y: 30, level: 31, area: 'mr_flood' },
  { id: 'mr_camp_flood_ne', x: 35, y: 34, level: 32, area: 'mr_flood' },
  { id: 'mr_camp_flood_w', x: 14, y: 49, level: 32, area: 'mr_flood' },
  { id: 'mr_camp_flood_c', x: 19, y: 56, level: 32, area: 'mr_flood' },
  { id: 'mr_camp_flood_e', x: 46, y: 46, level: 32, area: 'mr_flood' },
  { id: 'mr_camp_flood_s', x: 38, y: 62, level: 33, area: 'mr_flood' },
  { id: 'mr_camp_flood_se', x: 48, y: 57, level: 33, area: 'mr_flood' },
  { id: 'mr_camp_ford_n', x: 58, y: 66, level: 32, area: 'mr_fords' },
  { id: 'mr_camp_ford_s', x: 55, y: 77, level: 33, area: 'mr_fords' },
  { id: 'mr_camp_weir_w', x: 42, y: 18, level: 33, area: 'mr_weir' },
  { id: 'mr_camp_weir_c', x: 52, y: 22, level: 34, area: 'mr_weir' },
  { id: 'mr_camp_weir_elite', x: 67, y: 16, level: 34, area: 'mr_weir', elite: true },
  { id: 'mr_camp_weir_e', x: 62, y: 25, level: 34, area: 'mr_weir' },
  { id: 'mr_camp_verge', x: 108, y: 70, level: 30, area: 'mr_chain_road' },
  { id: 'mr_camp_verge_s', x: 108, y: 81, level: 30, area: 'mr_chain_road' },
];
// the foes on each camp spot (cap 35 foes and quests lane): [template, ...] at the camp's level, a pack of 2 or 3 (the
// elite alone). Weir-rats on the verges and the north lanes, silt-hounds and name-washers in the deeper flood, drowned
// drovers on the fords and up at the weir with name-washers among them, the Weir-Count at the broken dam.
export const CAMP_FOES = {
  mr_camp_verge: ['weir_rat', 'weir_rat'],
  mr_camp_verge_s: ['weir_rat', 'weir_rat', 'weir_rat'],
  mr_camp_flood_nw: ['weir_rat', 'weir_rat', 'weir_rat'],
  mr_camp_flood_n: ['weir_rat', 'weir_rat'],
  mr_camp_flood_ne: ['name_washer', 'weir_rat'],
  mr_camp_flood_w: ['silt_hound', 'silt_hound'],
  mr_camp_flood_c: ['name_washer', 'silt_hound'],
  mr_camp_flood_e: ['weir_rat', 'weir_rat', 'weir_rat'],
  mr_camp_flood_s: ['silt_hound', 'name_washer'],
  mr_camp_flood_se: ['silt_hound', 'silt_hound'],
  mr_camp_ford_n: ['drowned_drover', 'drowned_drover', 'drowned_drover'],
  mr_camp_ford_s: ['drowned_drover', 'drowned_drover', 'drowned_drover'],
  mr_camp_weir_w: ['drowned_drover', 'name_washer', 'drowned_drover'],
  mr_camp_weir_c: ['drowned_drover', 'name_washer', 'drowned_drover'],
  mr_camp_weir_e: ['name_washer', 'drowned_drover'],
  mr_camp_weir_elite: ['weir_count'],
};
// where a pack's members stand round its spot (tiles; the build snaps each onto the nearest walkable cell)
const PACK_AT = [[0, 0], [2, 1], [-1, 2]];
// the mill board's named foes (src/data/millrace_quests.js MR_BOARD): one fixed spot each, 6+ tiles from every camp
export const NAMED_FOES = [
  { mob: 'mr_old_gnaw', level: 32, x: 8, y: 58 },        // the south-west lanes, past the cottages in the wet
  { mob: 'mr_long_drover', level: 33, x: 66, y: 80 },    // the race bank below the south ford
];
// Ferrick's chalk marks along the race, mill to dam (explore steps; small areas with no banner)
export const MARKS = [
  { id: 'mr_mark_road', name: "Ferrick's Mark by the Weir Road", x: 84, y: 28, w: 5, h: 4 },
  { id: 'mr_mark_bend', name: "Ferrick's Mark at the Bend", x: 71, y: 24, w: 4, h: 4 },
  { id: 'mr_mark_dam', name: "Ferrick's Mark below the Dam", x: 57, y: 16, w: 7, h: 3 },
];

// the race: out of the weir gap, past the mill wheel, south out of the zone
const RACE = [[60.5, 6], [61, 14], [64, 21], [69, 28], [73, 34], [74, 40], [73.5, 48], [71, 56], [67, 64], [63, 72], [60, 80], [58, 89]];
const GAP = { x0: 58, x1: 63 };          // the break in the dam
const DAM_Y = 11;                         // the dam's two rows: 11 and 12

export function build(db) {
  const LEG = { '.': 'grass', ',': 'tallgrass', '=': 'dirt', p: 'plaza', '~': 'water', '-': 'shallow', d: 'x1_peat', r: 'x1_bracken', s: 'sand', w: 'x1_drystone' };
  const k = bigZone(W, H, { legend: LEG, floor: '.', seed: 20261127, db });
  const { ground, coll, kind } = k;
  const deep = (x, y) => { if (!k.inb(x, y) || kind[y][x] === 9) return; ground[y][x] = '~'; coll[y][x] = '~'; kind[y][x] = 4; };
  const shallow = (x, y) => { if (!k.inb(x, y) || kind[y][x] === 9) return; ground[y][x] = '-'; coll[y][x] = '.'; kind[y][x] = 4; };
  const dry = (x, y, ch = '.') => { if (!k.inb(x, y)) return; ground[y][x] = ch; coll[y][x] = '.'; kind[y][x] = 1; };
  const blob = (cx, cy, rx, ry, salt) => (x, y) => Math.hypot((x - cx) / rx, (y - cy) / ry) + 0.18 * (vnoise(x, y, 5, salt) - 0.5) < 1;

  // ---- the floor: the whole interior, a ragged tree margin all round (the north is the weir pond, open to the edge)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const m = 3 + 3 * vnoise(x, y, 7, 11);
    if (x >= m && x <= W - 1 - m && y >= Math.min(m, 2) && y <= H - 1 - m * 0.8) k.open(x, y);
  }
  // ground drifts: tall grass and bracken on the dry land, peat near the wet
  k.paint((x, y, ch, fl) => {
    if (!fl) return null;
    if (vnoise(x, y, 11, 21) > 0.68) return ',';
    if (vnoise(x, y, 9, 23) > 0.74) return 'r';
    return null;
  });

  // ---- the Upper Weir: the pond behind the dam (deep, a shallow fringe you can wade), the dam, the gap
  for (let y = 0; y < DAM_Y + 1; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot((x - 62) / 38, (y + 2) / (DAM_Y + 3)) + 0.12 * (vnoise(x, y, 6, 31) - 0.5);
    if (d < 0.86) deep(x, y);
    else if (d < 1 && kind[y][x]) shallow(x, y);
  }
  k.river(RACE, { width: 7, deep: '~', shallow: '-', bank: 'd' });
  for (let x = 24; x <= 100; x++) for (let y = DAM_Y; y <= DAM_Y + 1; y++) {
    if (x >= GAP.x0 && x <= GAP.x1) { deep(x, y); continue; }
    k.wall(x, y, x, y, 'w');
  }
  // the broken stones below the dam on both sides of the gap (blocking rubble)
  const rubble = [[55, 13], [56, 14], [65, 13], [66, 14], [50, 13], [71, 13], [47, 14], [74, 14]];

  // ---- the Flood Lanes: a wide basin of shallows, deep pools in it, two dry hummocks
  const basin = blob(32, 47, 28, 19, 41);
  const pools = [blob(20, 44, 5.5, 3.6, 43), blob(42, 52, 6, 4, 44), blob(28, 58, 5, 3, 45), blob(48, 38, 4.5, 3.2, 46), blob(12, 55, 3.6, 3, 47), blob(36, 40, 3.2, 2.4, 48)];
  const hummocks = [blob(16, 37, 3.2, 2.4, 51), blob(50, 61, 3.4, 2.4, 52), blob(25, 51, 2.6, 2.0, 53)];
  for (let y = 24; y < 72; y++) for (let x = 2; x < 62; x++) {
    if (!kind[y][x] || kind[y][x] === 9 || kind[y][x] === 4 && ground[y][x] === '~' && !basin(x, y)) continue;
    if (!basin(x, y)) { if (kind[y][x] !== 4 && (basin(x - 2, y) || basin(x + 2, y) || basin(x, y - 2) || basin(x, y + 2))) dry(x, y, 'd'); continue; }   // the wet verge
    if (hummocks.some((f) => f(x, y))) dry(x, y, hash01(x, y, 3) < 0.5 ? '.' : ',');
    else if (pools.some((f) => f(x, y))) deep(x, y);
    else shallow(x, y);
  }
  // the short flooded verge by the Chain Road
  for (let y = 66; y < 82; y++) for (let x = 97; x < 110; x++) if (kind[y][x] && kind[y][x] !== 9 && blob(103, 74, 5, 6, 55)(x, y)) shallow(x, y);
  // every shallow cell is walkable (the wade rule); deep stays blocking
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ground[y][x] === '-' && kind[y][x] !== 9) coll[y][x] = '.';

  // ---- Ferrick's Mill: the town ground (open, dry, off the race), the plaza in wood planks
  for (let y = 28; y <= 62; y++) for (let x = 76; x <= 113; x++) if (kind[y][x] !== 4 && kind[y][x] !== 9) dry(x, y, ground[y][x] === 'p' ? 'p' : '.');
  const PZ = HUB.plaza;
  for (let y = PZ.y0; y <= PZ.y1; y++) for (let x = PZ.x0; x <= PZ.x1; x++) if (kind[y][x] !== 4) { dry(x, y, 'p'); kind[y][x] = 2; }
  // millyard: packed earth where the carts unload, by the yard wheel and by the mill, so the yard is not one deck of
  // planks end to end (the deck in mill3d.js is laid on plaza cells only; these show the dirt ground)
  for (const [x0, y0, x1, y1] of YARD_EARTH) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (ground[y][x] === 'p') ground[y][x] = '=';
  // the bank between the race and the mill's west wall: the undercroft door stands on it
  for (let y = 32; y <= 40; y++) { dry(77, y, 'd'); if (kind[y][76] !== 4) deep(76, y); }

  // ---- roads (dirt): the Chain Road north into the plaza, the weir road, the ford tracks
  const road = (pts, extra = {}) => k.road(pts, { ch: '=', verge: 1, ...extra });
  road([[92, 88], [92, 80], [91.5, 70], [92, 60], [92, 56]]);
  road([[86, 40], [86, 32], [84, 26], [78, 20], [70, 17]]);
  road([[91, 66], [82, 65], [72, 64]]);
  road([[91, 77], [80, 77], [68, 76]]);
  road([[40, 25], [46, 19], [54, 16]]);
  // cap 40 stage 2: the Millrace Stile, east of the plaza: the spur out to the roots (they part for a level 35 hero who has
  // carried the pages east; zone_keepers_terrace.mjs STILE_MILL)
  road([[108, 48], [116, 45], [123, 44]]);
  for (let y = STILE.y - 1; y <= STILE.y + STILE.h; y++) for (let x = 120; x < W; x++) dry(x, y, x >= 124 ? 'w' : '=');

  // ---- crossings: plank catwalks (walkable deck over water) and the two lower fords (shallows across the race)
  const deck = (x0, y0, x1, y1) => {
    const horiz = x1 - x0 >= y1 - y0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!k.inb(x, y) || kind[y][x] === 9) continue;
      if (kind[y][x] !== 4 && kind[y][x] !== 2) { kind[y][x] = 2; coll[y][x] = '.'; continue; }   // dry ground the walk crosses: leave the ground, keep props off it
      ground[y][x] = 'p'; coll[y][x] = '.'; kind[y][x] = 2;
      k.overlay(horiz ? (y === y0 ? 'bridge_wood_h_n_m' : 'bridge_wood_h_s_m') : (x === x0 ? 'bridge_wood_h_n_m' : 'bridge_wood_h_s_m'), x, y);
    }
  };
  deck(8, 44, 77, 45);        // the long walk: the west cottages, across the pools and the race, onto the plaza
  deck(30, 28, 31, 64);       // north to south through the lanes
  deck(31, 55, 54, 56);       // the south walk, east to the ford track
  deck(50, 30, 51, 43);       // up past the north-east pool
  deck(54, 17, 68, 18);       // over the race below the dam
  deck(14, 29, 30, 30);       // the north verge to the north-west cottages
  const ford = (x0, y0, x1, y1) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!k.inb(x, y) || kind[y][x] !== 4) continue;
      ground[y][x] = '-'; coll[y][x] = '.';
      if (hash01(x, y, 7) < 0.4) k.overlay(['pebbles_0', 'pebbles_1', 'pebbles_2'][Math.floor(hash01(x, y, 8) * 3)], x, y);
    }
  };
  ford(60, 63, 74, 65);       // the north ford
  ford(54, 75, 70, 77);       // the south ford
  // the paths on to the fords from the lanes
  road([[52, 57], [56, 62], [60, 64]], { verge: 0 });
  road([[48, 66], [52, 72], [55, 76]], { verge: 0 });

  // ---- the hub's buildings (doors face the plaza), people's spots stay clear
  const put = (t, x, y, extra = {}, force = false) => { if (!k.put(t, x, y, extra, force)) throw new Error(`millrace: ${t} at ${x},${y} does not fit`); };
  put('x1_loomhouse', 78, 39);     // Ferrick's Mill: x 78..84, door (81, 39)
  put('inn', 88, 39);              // the inn: x 88..95, door (92, 39)
  put('item_shop', 99, 39);        // provisions: x 99..103, door (102, 39)
  put('house_medium', 105, 39);
  put('x1_cottage_a', 80, 61); put('house_small', 98, 61); put('x1_cottage_b', 104, 61);
  // plaza dressing
  for (const [x, y] of [[80, 42], [89, 46], [96, 46], [86, 53], [100, 53], [108, 43], [96, 57], [88, 57]]) put('lamp_post', x, y, { state: 1 });
  put('well', 93, 45);   // millyard4: a roofed well in the flagstone square, the yard's centrepiece (as Willowmere's)
  put('x1_trough', 95, 52); put('x1_haystack_a', 99, 51); put('x1_haybale', 102, 52); put('x1_sack_stack', 85, 46); put('x1_sack_stack', 86, 47);
  put('barrel', 96, 42); put('barrel', 97, 42); put('crate', 104, 44); put('crates_barrels', 81, 52); put('bench', 88, 50);
  put('signpost_arrow', 97, 58);
  // the Millrace Stile: the roots drawn back to its two posts, a sign
  put('root_column', 124, STILE.y - 2, {}, true); put('root_column', 124, STILE.y + STILE.h, {}, true);
  put('signboard', 119, 47);
  // the bounty board (code-built, a solid cell) and the mill's race-side props
  k.wall(HUB.board[0], HUB.board[1], HUB.board[0], HUB.board[1]);
  // the Chain Road: the slack chain's posts either side of the road, the board, the lantern
  k.wall(89, 82, 89, 82); k.wall(96, 82, 96, 82);
  put('signboard', 97, 80);
  // the flood lanes: cottages standing in the wet, a trough and barrels on the hummocks
  for (const [t, x, y] of [['x1_cottage_a', 10, 42], ['x1_cottage_b', 20, 35], ['house_small', 22, 64], ['x1_cottage_a', 44, 33], ['house_small', 6, 36], ['x1_cottage_b', 16, 62]]) put(t, x, y, {}, true);
  put('x1_trough', 15, 37); put('barrel', 18, 37); put('barrel', 49, 60); put('crate', 51, 61);
  // the weir: rubble and cairns
  for (const [x, y] of rubble) put('x1_boulder_a', x, y, {}, true);
  for (const [x, y] of [[34, 20], [88, 18], [46, 24]]) put('x1_cairn_moor', x, y);

  // ---- lanterns (the post stands just north of the spot)
  const lanterns = [
    { id: 'mr_mill', name: "Ferrick's Mill", x: HUB.lantern[0], y: HUB.lantern[1], post: [HUB.lantern[0], HUB.lantern[1] - 1] },
    { id: 'mr_chain_road', name: 'The Chain Road', x: 95, y: 77, post: [95, 76] },
    { id: 'mr_flood', name: 'The Flood Lanes', x: 32, y: 46, post: [32, 43] },
    { id: 'mr_weir', name: 'The Upper Weir', x: 82, y: 20, post: [82, 19] },
  ];
  for (const l of lanterns) { put('lamp_post', l.post[0], l.post[1], { state: 1 }, true); coll[l.post[1]][l.post[0]] = '#'; }

  // ---- washed ledgers on the flood verges and the hummocks: the nearest free walkable cell to each spot, kept clear
  const ledgers = [];
  for (const [lx, ly] of [[17, 39], [27, 41], [40, 46], [48, 62], [24, 53], [12, 47], [33, 63], [53, 47], [45, 29]]) {
    let at = null;
    for (let r = 0; r <= 3 && !at; r++) for (let dy = -r; dy <= r && !at; dy++) for (let dx = -r; dx <= r && !at; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) === r && k.free(lx + dx, ly + dy, 0)) at = [lx + dx, ly + dy];
    }
    if (!at) throw new Error(`millrace: no free cell for a ledger near ${lx},${ly}`);
    k.reserve(at[0], at[1], at[0], at[1]); ledgers.push(at);
  }

  // ---- the walls: willows along the wet, pines on the dry; then the deep canopy
  const avoid = (x, y) => (x >= 74 && x <= 114 && y >= 28 && y <= 63) || (x >= 84 && x <= 100 && y >= 64);
  for (let y = 3; y < H - 3; y += 3) for (let x = 3; x < W - 3; x += 3) {
    const X = x + Math.floor(hash01(x, y, 61) * 3), Y = y + Math.floor(hash01(x, y, 62) * 3);
    if (avoid(X, Y) || !k.free(X, Y, 2) || kind[Y][X] === 4) continue;
    const wetNear = [[-2, 0], [2, 0], [0, -2], [0, 2]].some(([dx, dy]) => k.inb(X + dx, Y + dy) && kind[Y + dy][X + dx] === 4);
    const r = hash01(X, Y, 63);
    if (wetNear) { if (r < 0.22) k.put('tree_willow', X, Y); else if (r < 0.3) k.put('bush', X, Y); }
    else if (r < 0.1) k.put('tree_pine', X, Y); else if (r < 0.14) k.put('x1_boulder_a', X, Y); else if (r < 0.18) k.put('bush', X, Y);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!k.free(x, y, 1) || kind[y][x] === 4 || avoid(x, y)) continue;
    const r = hash01(x, y, 64);
    if (r < 0.012) k.overlay(['tuft_0', 'tuft_1', 'pebbles_0'][Math.floor(hash01(x, y, 65) * 3)], x, y);
    else if (r < 0.018) k.overlay(['flowers_white', 'flowers_blue'][Math.floor(hash01(x, y, 66) * 2)], x, y);
  }
  k.dress({ line: 'tree_willow', lineAlt: 'tree_pine', deep: 'tree_pine', step: 2, deepStep: 3, skip: 0.16, lineR: 2 });

  // ---- code-built props (src/render3d/mill3d.js): x, y in tiles; the wheel's axle runs east to west (r: degrees)
  // look5: the yard wheel's pit and the flume's trestle legs are solid
  for (let y = YARD_WHEEL.y; y < YARD_WHEEL.y + YARD_WHEEL.h; y++) for (let x = YARD_WHEEL.x; x < YARD_WHEEL.x + YARD_WHEEL.w; x++) coll[y][x] = '#';
  for (const [lx, lz] of [...YARD_FLUME.legs, YARD_FLUME.pts[0]]) for (const y of [Math.floor(lz - 0.46), Math.floor(lz + 0.46)]) coll[y][Math.floor(lx)] = '#';
  // millyard: the yard's clutter stands on solid cells (each one checked free: walkable and nothing else on it)
  const taken = new Set([...lanterns.map((l) => `${l.post[0]},${l.post[1]}`)]);
  for (const [t, , , , cells] of YARD_DRESS) for (const [cx, cy] of cells) {
    if (coll[cy][cx] !== '.' || taken.has(`${cx},${cy}`)) throw new Error(`millrace: yard ${t} cell ${cx},${cy} is not free`);
    coll[cy][cx] = '#'; taken.add(`${cx},${cy}`);
  }
  const millProps = [
    { t: 'mr_wheel', x: 73, y: 37, r: 0, scale: 1 },                  // the great wheel in the race, beside the mill
    { t: 'mr_pitwheel', ...YARD_WHEEL },                              // look5: the yard's wheel in its pit
    { t: 'mr_flume', x: 120, y: 51, pts: YARD_FLUME.pts, legs: YARD_FLUME.legs },   // look5: the flume on its trestles
    { t: 'mr_yard', x: 0, y: 0, items: YARD_DRESS.map(([t, x, y, ry]) => [t, x, y, ry]), flags: YARD_FLAGS.map((r) => [...r]), straw: YARD_STRAW.map((r) => [...r]) },   // millyard: the yard's clutter and flagstones
    { t: 'mr_undercroft', x: WEIR_WORKS_DOOR.x + 1, y: WEIR_WORKS_DOOR.y, h: WEIR_WORKS_DOOR.h },   // the undercroft door in the mill's west wall
    { t: 'mr_board', x: HUB.board[0], y: HUB.board[1] },              // the bounty board by the mill door
    { t: 'mr_chain_down', x: 89, y: 82, w: 7 },                        // Ferrick's chain, lying slack across the road
    // washed ledgers on the flood verges and the hummocks
    ...ledgers.map(([x, y]) => ({ t: 'mr_ledger', x, y })),
  ];

  const area = (id, name, x, y, w, h, levels, extra = {}) => ({ id, name, x, y, w, h, levels, ...extra });
  const areas = [
    area('mr_mill', "Ferrick's Mill", 74, 28, 40, 34, [30, 35], { safe: true }),
    area('mr_chain_road', 'The Chain Road', 76, 62, 40, 26, [30, 30]),
    area('mr_fords', 'The Lower Fords', 48, 63, 28, 25, [32, 33]),
    area('mr_flood', 'The Flood Lanes', 2, 24, 64, 39, [31, 33]),
    area('mr_weir', 'The Upper Weir', 22, 0, 84, 28, [33, 34]),
  ];
  const npcs = [
    { npc: 'mr_clerk', x: HUB.clerk[0], y: HUB.clerk[1], dir: 'down' },
    { npc: 'mr_hand', x: HUB.hand[0], y: HUB.hand[1], dir: 'left' },
    { npc: 'mr_child', x: HUB.child[0], y: HUB.child[1], dir: 'down' },
    { npc: 'mr_vendor', x: HUB.vendor[0], y: HUB.vendor[1], dir: 'down' },
  ];
  // ---- foes: a pack on each camp spot at its level, the elite alone; the board's named foes on their own spots
  const spawns = [];
  for (const c of CAMPS) {
    const foes = CAMP_FOES[c.id];
    if (!foes) throw new Error(`millrace: no foes for camp ${c.id}`);
    const pack = foes.length > 1 ? foes.length : 0;
    foes.forEach((mob, i) => spawns.push({ mob, level: c.level, x: c.x + PACK_AT[i][0], y: c.y + PACK_AT[i][1], wander: c.elite ? 0 : 1,
      respawn: c.elite ? 300 : 120, group: c.id, camp: c.id, ...(pack ? { pack } : {}) }));
  }
  for (const n of NAMED_FOES) spawns.push({ mob: n.mob, level: n.level, x: n.x, y: n.y, wander: 2, respawn: 180, group: `bounty_${n.mob}` });
  // the Wet Pages quest: the washed ledgers are its gather nodes (drawn by mill3d.js as mr_ledger props)
  const nodes = ledgers.map(([x, y], i) => ({ id: `mr_ledger_${i + 1}`, item: 'mr_washed_ledger', x, y, respawn: 30, name: 'Washed Ledger', sprite: 'mr_ledger' }));
  const signs = [
    { id: 'mr_chain_board', x: 97, y: 80, text: "THE CHAIN ROAD. FERRICK'S MILL: NORTH. MIND THE WATER: THE SHALLOWS WILL HOLD YOU, THE DEEP WILL NOT." },
    { id: 'mr_stile_sign', x: 119, y: 47, text: "EAST: THE MILLRACE STILE, AND KEEPERS' TERRACE PAST IT. THE ROOTS HAVE DRAWN BACK. THEY LET THROUGH WHOEVER CARRIED THE PAGES EAST." },
    { id: 'mr_mill_sign', x: 97, y: 58, text: "FERRICK'S MILL. WEST: THE FLOOD LANES, BY THE CATWALKS. NORTH: THE UPPER WEIR. SOUTH: THE CHAIN ROAD." },
  ];
  return k.zone({
    id: 'millrace', name: 'The Millrace', music: 'the_downs', under: 'grass', style: 'mill', mounts: true,
    palette: { grass: '#4a5e40', tallgrass: '#3e5440', dirt: '#6a5a44', plaza: '#7a6a50', sand: '#8a7a60', x1_peat: '#3a3a2a', x1_bracken: '#4a4a32' },
    lighting: { tint: 'none', dark: 0 }, grade: { tint: 'rgba(80,90,70,0.10)', desat: 0.12 },
    water3d: { silt: '#6a6a48', k: 0.7 },   // render only (src/render3d/zone3d.js waterMaterial): the race's water graded toward silt
    levels: [30, 35], arrival: [GATE.arrive[0], GATE.arrive[1]],
    wade: { terrains: ['shallow'], slow: 0.15 },
    regions: [{ id: 'mr_mill', name: "Ferrick's Mill", kind: 'town', x: 74, y: 28, w: 40, h: 34, levels: [30, 35], music: 'the_downs', lighting: { tint: 'none', dark: 0, sun: YARD_SUN }, under: 'grass' }],
    areas: [...areas, ...MARKS.map((m) => ({ ...m, banner: false }))], lanterns, npcs, spawns, nodes, signs, hooks: [], secrets: [],
    camps: CAMPS.map((c) => ({ ...c })),
    spots: { weirWorksDoor: { ...WEIR_WORKS_DOOR, out: [...WEIR_WORKS_DOOR.out] }, bountyBoard: [...HUB.board], plaza: { ...HUB.plaza }, fords: [[60, 63, 74, 65], [54, 75, 70, 77]] },
    millProps,
    joins: [{ x: GATE.x, y: GATE.y, w: GATE.w, h: GATE.h, to: 'world', tx: WORLD_GATE.arrive[0], ty: WORLD_GATE.arrive[1], dir: 'up' },
      { x: STILE.x, y: STILE.y, w: STILE.w, h: STILE.h, to: 'keepers_terrace', tx: 74, ty: 92, dir: 'up', minLevel: STILE.minLevel, needs: STILE.needs,
        notYet: 'The roots across the stile do not move. Clement says they part for whoever carries the wet pages east.' }],
  });
}
