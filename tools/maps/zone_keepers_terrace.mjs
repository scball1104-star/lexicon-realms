// Keepers' Terrace (cap 40, stage 2, 2026-11-28; D:/LQOnline/stage2/BRIEF_cap40_terrace_stacks.md sections 1 to 4,
// approved by Scott 2026-11-28 with every recommended default): the Keepers' high garden above the High Moor, levels 35
// to 40. Its own outdoor zone, 144 x 96 tiles (the plan's 3.5 scale), a field you can ride, style `cloister`.
//
//   south         The Lower Cloister: the hub. A cobbled courtyard inside a roofless arcade (some columns fallen), the
//                 Keepers' rooms round it (the Warming Room inn, provisions), Hollis Venn and his board, Lark the
//                 kitemaster, the lantern, a chime post at the centre. The Millrace Stile arrives just south of it.
//                 East and west of the cloister: the Lower Beds (the first camps, 35 and 36).
//   middle        The Hour Garden: the middle terrace. Seven chime posts in a ring round a broken dial, overgrown beds,
//                 watch-lamps and the Tenders that mend at them. The Sealed Stacks' door is in the retaining wall below.
//   north         The High Beds: the top terrace, long beds gone wild, knotwolves and the Crossed-off.
//   north-east    The Crossing Yard: slates on stone tables, the Pruner (the level 39 elite) between its two lamps.
//   west          The Balustrade: the garden's edge over the drop to the wood, the Watchtower's lamp far off across the
//                 moor. The Keepers' Stile (from the High Moor) comes up here.
//
// The ground stays level in the sim (the engine is flat); the terrace walls (about 1.6 m) and the garden steps carry the
// read of a slope. The root clock (zone.rootGates, src/sim/realm_mech.js): four marked root knots across SIDE paths only
// close for 3 minutes and open for 2; the build checks that with every knot shut, the hub, every lantern, npc, camp,
// node, quest area, the Stacks door and both stiles are still reachable on foot. Code-built props (columns, arches,
// terrace walls, steps, the balustrade, chime posts, watch-lamps, kerbs, root knots, slate tables, the far Watchtower,
// the board, the Stacks door) are decor ids kt_*, drawn by src/render3d/terrace3d.js. Deterministic. All names are drafts.
import { bigZone } from './bigzone_kit.mjs';
import { hash01, vnoise } from './kit.mjs';

export const W = 144, H = 96;
// the Keepers' Stile from the High Moor: its cells on this side (a gap in the balustrade), where a hero lands coming in,
// and where they land on the moor going back (the moor's stile: world tiles 155, 15)
export const STILE_MOOR = { x: 12, y: 44, w: 1, h: 3, arrive: [15, 45], back: [154, 15] };
// the Millrace Stile: the south edge below the cloister; the millrace side lands on the stile spur (zone_millrace.mjs)
export const STILE_MILL = { x: 73, y: 95, w: 3, h: 1, arrive: [74, 92], back: [122, 44] };
/** The level both stiles ask for (decision 1). */
export const TERRACE_MIN_LEVEL = 35;
// the Sealed Stacks' door: a dark way into the retaining wall under the Hour Garden; the walkable cell in front of it
export const STACKS_DOOR = { x: 75, y: 62, w: 1, h: 1, out: [75, 64], dir: 'up' };
// the retaining walls (rows) and the cloister's box
export const WALL_A = 62, WALL_B = 35, YARD_WALL = 101;
export const CLOISTER = { x0: 64, y0: 68, x1: 86, y1: 86 };
// the hub's named spots (tiles)
export const HUB = {
  lantern: [72, 80], board: [68, 71], hollis: [70, 72], kitemaster: [83, 82], land: [83, 83], chime: [75, 76],
  inn: [52, 76], innkeeper: [56, 78], shop: [90, 76], vendor: [93, 78], ward: [78, 72],
};
// the Hour Garden's dial and its ring of seven chime posts (quest #3 rings them in this order)
export const DIAL = [75, 48];
export const RING = [[75, 40], [81, 43], [83, 49], [79, 55], [71, 55], [67, 49], [69, 43]];
// the root clock: four knots across side paths (each a few cells). closed + open = one turn (seconds); offset staggers
// them. `chime` is the chime post nearest the knot (it rings 10 s before the knot moves); `side` is where a hero caught
// in a closing cell is nudged ([dx, dy], the open side the path leads back to).
export const ROOT_GATES = [
  { id: 'kt_knot_lower', name: 'the east steps knot', cells: [[104, 62], [105, 62]], closed: 180, open: 120, offset: 0, side: [0, 1], chime: [107, 65] },
  { id: 'kt_knot_garden', name: 'the west steps knot', cells: [[56, 35], [57, 35]], closed: 180, open: 120, offset: 75, side: [0, 1], chime: [59, 38] },
  { id: 'kt_knot_yard', name: 'the yard wall knot', cells: [[101, 9], [101, 10]], closed: 180, open: 120, offset: 150, side: [-1, 0], chime: [98, 12] },
  { id: 'kt_knot_hedge', name: 'the hedge knot', cells: [[28, 41], [28, 42]], closed: 180, open: 120, offset: 225, side: [1, 0], chime: [31, 44] },
];
// camp spots: 8 to 12 tiles apart, a level each; CAMP_FOES fills them (src/data/terrace_foes.js has the templates)
export const CAMPS = [
  { id: 'kt_camp_lw_a', x: 22, y: 70, level: 35, area: 'kt_lower_beds_w' },
  { id: 'kt_camp_lw_b', x: 30, y: 77, level: 35, area: 'kt_lower_beds_w' },
  { id: 'kt_camp_lw_c', x: 24, y: 86, level: 36, area: 'kt_lower_beds_w' },
  { id: 'kt_camp_le_a', x: 112, y: 70, level: 35, area: 'kt_lower_beds_e' },
  { id: 'kt_camp_le_b', x: 122, y: 76, level: 36, area: 'kt_lower_beds_e' },
  { id: 'kt_camp_le_c', x: 115, y: 85, level: 36, area: 'kt_lower_beds_e' },
  { id: 'kt_camp_hg_w', x: 40, y: 44, level: 36, area: 'kt_hour_garden' },
  { id: 'kt_camp_hg_sw', x: 44, y: 54, level: 36, area: 'kt_hour_garden' },
  { id: 'kt_camp_hg_c', x: 51, y: 44, level: 36, area: 'kt_hour_garden' },
  { id: 'kt_camp_hg_ne', x: 95, y: 42, level: 37, area: 'kt_hour_garden' },
  { id: 'kt_camp_hg_se', x: 101, y: 59, level: 37, area: 'kt_hour_garden' },
  { id: 'kt_camp_hg_mid', x: 103, y: 50, level: 37, area: 'kt_hour_garden' },
  { id: 'kt_camp_hg_e', x: 113, y: 46, level: 37, area: 'kt_hour_garden' },
  { id: 'kt_camp_hb_w', x: 24, y: 24, level: 37, area: 'kt_high_beds' },
  { id: 'kt_camp_hb_nw', x: 26, y: 14, level: 38, area: 'kt_high_beds' },
  { id: 'kt_camp_hb_c', x: 44, y: 22, level: 37, area: 'kt_high_beds' },
  { id: 'kt_camp_hb_n', x: 46, y: 11, level: 38, area: 'kt_high_beds' },
  { id: 'kt_camp_hb_ce', x: 66, y: 24, level: 38, area: 'kt_high_beds' },
  { id: 'kt_camp_hb_ne', x: 70, y: 13, level: 38, area: 'kt_high_beds' },
  { id: 'kt_camp_hb_e', x: 80, y: 18, level: 38, area: 'kt_high_beds' },
  { id: 'kt_camp_cy_w', x: 108, y: 28, level: 38, area: 'kt_crossing_yard' },
  { id: 'kt_camp_cy_s', x: 124, y: 26, level: 39, area: 'kt_crossing_yard' },
  { id: 'kt_camp_cy_mid', x: 110, y: 17, level: 38, area: 'kt_crossing_yard' },
  { id: 'kt_camp_cy_nw', x: 108, y: 8, level: 39, area: 'kt_crossing_yard' },
  { id: 'kt_camp_cy_elite', x: 121, y: 15, level: 39, area: 'kt_crossing_yard', elite: true },
];
// the foes on each camp spot: a pack of 2 or 3 at the camp's level (a lamp counts in its Tenders' pack), the Pruner alone
// with its two lamps placed beside it (PRUNER_LAMPS)
export const CAMP_FOES = {
  kt_camp_lw_a: ['kt_tender', 'kt_tender'],
  kt_camp_lw_b: ['kt_crossed_off', 'kt_crossed_off'],
  kt_camp_lw_c: ['kt_tender', 'kt_crossed_off'],
  kt_camp_le_a: ['kt_crossed_off', 'kt_crossed_off'],
  kt_camp_le_b: ['kt_tender', 'kt_tender'],
  kt_camp_le_c: ['kt_crossed_off', 'kt_tender'],
  kt_camp_hg_w: ['kt_tender', 'kt_tender', 'kt_watch_lamp'],
  kt_camp_hg_sw: ['kt_tender', 'kt_crossed_off'],
  kt_camp_hg_c: ['kt_tender', 'kt_tender', 'kt_watch_lamp'],
  kt_camp_hg_ne: ['kt_tender', 'kt_tender', 'kt_watch_lamp'],
  kt_camp_hg_se: ['kt_crossed_off', 'kt_tender'],
  kt_camp_hg_mid: ['kt_tender', 'kt_crossed_off'],
  kt_camp_hg_e: ['kt_tender', 'kt_tender', 'kt_watch_lamp'],
  kt_camp_hb_w: ['kt_knotwolf', 'kt_knotwolf'],
  kt_camp_hb_nw: ['kt_knotwolf', 'kt_knotwolf', 'kt_knotwolf'],
  kt_camp_hb_c: ['kt_knotwolf', 'kt_knotwolf'],
  kt_camp_hb_n: ['kt_crossed_off', 'kt_crossed_off'],
  kt_camp_hb_ce: ['kt_knotwolf', 'kt_knotwolf', 'kt_knotwolf'],
  kt_camp_hb_ne: ['kt_crossed_off', 'kt_knotwolf'],
  kt_camp_hb_e: ['kt_knotwolf', 'kt_knotwolf'],
  kt_camp_cy_w: ['kt_crossed_off', 'kt_crossed_off', 'kt_tender'],
  kt_camp_cy_s: ['kt_tender', 'kt_crossed_off'],
  kt_camp_cy_mid: ['kt_crossed_off', 'kt_tender'],
  kt_camp_cy_nw: ['kt_crossed_off', 'kt_crossed_off'],
  kt_camp_cy_elite: ['kt_pruner'],
};
export const PRUNER_LAMPS = [[115, 12], [127, 12]];
const PACK_AT = [[0, 0], [2, 1], [-1, 2]];
// the board's named foes (src/data/terrace_quests.js KT_BOARD): one fixed spot each, 6+ tiles from every camp
export const NAMED_FOES = [
  { mob: 'kt_old_burr', level: 37, x: 36, y: 5 },        // the High Beds' north-west corner
  { mob: 'kt_the_weeder', level: 38, x: 132, y: 58 },     // the Hour Garden's east end
];
// the Hour by Hour quest's small areas, one at each ring post (no banner; explored in order)
export const RING_MARKS = RING.map(([x, y], i) => ({ id: `kt_ring_${i + 1}`, name: `The ${['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh'][i]} Chime`, x: x - 2, y: y - 2, w: 5, h: 5 }));
// gather spots: lead name-tags in the beds (quest #2) and the Keepers' slates on the Crossing Yard's tables (quest #6)
export const TAG_BEDS = [[20, 66], [38, 70], [30, 90], [116, 66], [130, 72], [124, 92], [46, 40], [104, 46], [128, 54], [36, 58]];
export const SLATE_TABLES = [[106, 18], [112, 22], [118, 26], [128, 20], [132, 10], [114, 6], [126, 6]];

export function build(db) {
  const LEG = { '.': 'grass', ',': 'tallgrass', ':': 'dirt', o: 'plaza', d: 'x1_drystone', b: 'x1_bracken', p: 'x1_peat' };
  const k = bigZone(W, H, { legend: LEG, floor: '.', seed: 20261128, db });
  const { ground, coll, kind } = k;
  const inb = k.inb;
  const drop = (pred) => { for (let i = k.decor.length - 1; i >= 0; i--) if (pred(k.decor[i])) k.decor.splice(i, 1); };   // in place: k.zone() keeps the kit's own array
  const solid = (x, y) => { if (inb(x, y)) { coll[y][x] = '#'; } };
  const prop = (t, x, y, extra = {}, block = true) => { k.decor.push({ t, x, y, ...extra }); if (block) solid(x, y); };
  const put = (t, x, y, extra = {}, force = false) => { if (!k.put(t, x, y, extra, force)) throw new Error(`keepers_terrace: ${t} at ${x},${y} does not fit`); };

  // ---- the floor: the garden x 13..136, y 3..95 (a ragged tree margin north and east; the drop and the balustrade west)
  for (let y = 0; y < H; y++) for (let x = 13; x < W; x++) {
    const m = 3 + 3 * vnoise(x, y, 7, 11);
    if (x <= W - 1 - m - 4 && y >= Math.min(m, 3)) k.open(x, y);
  }
  // the south foot runs to the map's edge only at the Millrace Stile
  for (let x = 13; x < W; x++) for (let y = 94; y < H; y++) if (x < 70 || x > 78) { coll[y][x] = '#'; kind[y][x] = 9; }
  // ground drifts: tall grass gone gold, bare dirt where beds were, bracken at the margins
  k.paint((x, y, ch, fl) => {
    if (!fl) return null;
    if (vnoise(x, y, 7, 4) > 0.62) return ',';
    if (vnoise(x, y, 11, 9) > 0.82) return ':';
    if (vnoise(x, y, 9, 13) > 0.8 && (y < 30 || x > 110)) return 'b';
    return null;
  });

  // ---- the west: the balustrade over the drop; beyond it the wood far below (deep canopy), the far Watchtower
  for (let y = 0; y < H; y++) for (let x = 0; x <= 12; x++) { coll[y][x] = '#'; kind[y][x] = 9; ground[y][x] = '.'; }
  for (let y = 3; y < 94; y++) {
    if (y >= STILE_MOOR.y && y < STILE_MOOR.y + STILE_MOOR.h) continue;
    k.decor.push({ t: 'kt_balustrade', x: 12, y, dir: 'z' }); ground[y][12] = 'd';
  }
  // the Keepers' Stile: a gap in the balustrade, the stair down the drop, its roots drawn back to the posts
  for (let y = STILE_MOOR.y; y < STILE_MOOR.y + STILE_MOOR.h; y++) { k.open(12, y, 'd'); for (let x = 13; x <= 16; x++) k.open(x, y, 'd'); }
  prop('kt_stile_post', 12, STILE_MOOR.y - 1, { roots: 1 }); prop('kt_stile_post', 12, STILE_MOOR.y + STILE_MOOR.h, { roots: 1 });

  // ---- stone paths: the cloister walk, up through the steps, the ring, the High Beds walk, the yard
  const path = (pts) => k.road(pts, { ch: 'd', verge: 0 });
  path([[74, 94], [74, 87]]);
  path([[75, 67], [75, 64]]);
  path([[63, 77], [50, 80], [34, 80], [31, 70], [31, 63]]);
  path([[87, 77], [100, 80], [118, 80], [118, 63]]);
  path([[60, 63], [60, 58], [66, 52]]);
  path([[90, 63], [90, 58], [84, 52]]);
  path([[31, 61], [36, 52], [41, 36]]);
  path([[118, 61], [116, 50], [111, 36]]);
  path([[75, 36], [75, 39]]);
  path([[41, 34], [40, 26], [52, 18], [75, 16], [90, 22], [100, 22]]);
  path([[75, 34], [75, 16]]);
  path([[111, 34], [111, 28], [102, 23]]);
  path([[16, 45], [24, 48], [29, 48], [40, 46]]);
  path([[18, 62], [18, 20], [26, 14]]);

  // ---- the retaining walls: wall A under the Hour Garden (the Stacks door in it), wall B under the High Beds, the yard
  // wall between the High Beds and the Crossing Yard; garden steps through the gaps; the root knots' gaps stay open here
  // (the root clock shuts them in the sim)
  const knotCells = new Set(ROOT_GATES.flatMap((g) => g.cells.map(([x, y]) => `${x},${y}`)));
  const rowWall = (y, gaps) => {
    for (let x = 13; x < W; x++) {
      if (!k.isFloor(x, y)) continue;
      if (knotCells.has(`${x},${y}`)) { k.open(x, y, 'd'); continue; }
      if (gaps.some(([a, b]) => x >= a && x <= b)) { k.decor.push({ t: 'kt_steps', x, y }); k.open(x, y, 'd'); continue; }
      prop('kt_wall', x, y, { h: 1.6 }); ground[y][x] = ':';
    }
  };
  rowWall(WALL_A, [[17, 19], [30, 32], [60, 61], [89, 90], [117, 119]]);
  rowWall(WALL_B, [[17, 19], [40, 42], [74, 76], [110, 112]]);
  for (let y = 3; y < WALL_B; y++) {
    if (!k.isFloor(YARD_WALL, y)) continue;
    if (knotCells.has(`${YARD_WALL},${y}`)) { k.open(YARD_WALL, y, 'd'); continue; }
    if (y >= 21 && y <= 24) { k.decor.push({ t: 'kt_steps', x: YARD_WALL, y, dir: 'z' }); k.open(YARD_WALL, y, 'd'); continue; }
    prop('kt_wall', YARD_WALL, y, { h: 1.2, dir: 'z' }); ground[y][YARD_WALL] = ':';
  }
  // the hedge between the Balustrade walk and the Hour Garden (a knot across one of its gaps)
  for (let y = WALL_B + 1; y < WALL_A; y++) {
    if (knotCells.has(`28,${y}`)) { k.open(28, y, 'd'); continue; }
    if ((y >= 47 && y <= 49) || (y >= 56 && y <= 57)) continue;
    k.decor.push({ t: 'kt_hedge', x: 28, y }); solid(28, y);
  }
  // the Stacks door: a dark way into wall A (the door frame is drawn by terrace3d.js; the arch by dungeon3d is off)
  k.open(STACKS_DOOR.x, STACKS_DOOR.y, 'd');
  drop((o) => o.t === 'kt_wall' && o.x === STACKS_DOOR.x && o.y === STACKS_DOOR.y);
  k.decor.push({ t: 'kt_stacks_door', x: STACKS_DOOR.x, y: STACKS_DOOR.y });
  // the root knots: drawn by terrace3d.js, open or shut on the zone's clock
  for (const g of ROOT_GATES) {
    const xs = g.cells.map((c) => c[0]), ys = g.cells.map((c) => c[1]);
    k.decor.push({ t: 'kt_knot', x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) + 1, h: Math.max(...ys) - Math.min(...ys) + 1, gate: g.id });
    prop('kt_chime', g.chime[0], g.chime[1], { knot: g.id });
  }

  // ---- the Lower Cloister: the courtyard, the arcade round it (some columns fallen), the Keepers' rooms beside it
  const C = CLOISTER;
  for (let y = C.y0 + 1; y < C.y1; y++) for (let x = C.x0 + 1; x < C.x1; x++) k.open(x, y, 'o');
  for (let y = C.y0 - 3; y <= C.y1 + 3; y++) for (let x = C.x0 - 3; x <= C.x1 + 3; x++) if (k.isWalk(x, y) && ground[y][x] !== 'o' && ground[y][x] !== 'd') ground[y][x] = '.';
  const broke = new Set(['66,68', '82,86', '64,78', '86,72', '80,68']);
  const gone = new Set(['70,68', '78,86', '64,82', '86,80']);
  const way = new Set(['74,68', '76,68', '74,86', '76,86', '64,76', '86,76', '75,68', '75,86']);   // the walks in: north to the door, south from the stile, west and east
  for (let x = C.x0; x <= C.x1; x += 2) for (const y of [C.y0, C.y1]) if (!way.has(`${x},${y}`)) prop('kt_column', x, y, { broken: broke.has(`${x},${y}`) });
  for (let y = C.y0 + 2; y < C.y1; y += 2) for (const x of [C.x0, C.x1]) if (!way.has(`${x},${y}`)) prop('kt_column', x, y, { broken: broke.has(`${x},${y}`) });
  const standing = (x, y) => !broke.has(`${x},${y}`) && !way.has(`${x},${y}`);
  for (let x = C.x0; x < C.x1; x += 2) for (const y of [C.y0, C.y1]) if (standing(x, y) && standing(x + 2, y) && !gone.has(`${x},${y}`)) k.decor.push({ t: 'kt_arch', x, y, len: 2 });
  for (let y = C.y0; y < C.y1; y += 2) for (const x of [C.x0, C.x1]) if (standing(x, y) && standing(x, y + 2) && !gone.has(`${x},${y}`)) k.decor.push({ t: 'kt_arch', x, y, len: 2, dir: 'z' });
  // fallen arch stones in the courtyard
  for (const [x, y] of [[67, 70], [84, 84], [66, 81]]) put('x1_boulder_a', x, y);
  // the Keepers' rooms (brick washed grey-green, mossy roofs: style 'cloister'): the Warming Room west, provisions east,
  // the Keepers' house and a store behind
  put('inn', HUB.inn[0], HUB.inn[1]);                 // x 52..59, door (56, 76)
  put('item_shop', HUB.shop[0], HUB.shop[1]);         // x 90..94, door (93, 76)
  put('library', 44, 92);                             // the Keepers' house: x 44..53, door (49, 92)
  put('house_medium', 98, 92);                        // a store: x 98..102, door (99, 92)
  // the courtyard: a chime post at the centre, beds in the corners, benches, the board, lamps
  prop('kt_chime', HUB.chime[0], HUB.chime[1]);
  for (const [x, y] of [[68, 75], [82, 75], [68, 83], [82, 77]]) {
    for (let i = -1; i <= 1; i++) { k.decor.push({ t: 'kt_kerb', x: x + i, y: y - 1 }); k.decor.push({ t: 'kt_kerb', x: x + i, y: y + 1 }); }
    put('bush', x, y, {}, true); k.overlay('flowers_white', x - 1, y); k.overlay('flowers_yellow', x + 1, y);
  }
  put('bench', 70, 84); put('bench', 78, 84);
  prop('kt_board', HUB.board[0], HUB.board[1]);
  for (const [x, y] of [[63, 87], [87, 87], [87, 67], [63, 67], [60, 78], [89, 79]]) put('lamp_post', x, y, { state: 1 }, true);
  put('signboard', 77, 89);

  // ---- the Hour Garden: the dial and its ring of seven chime posts, beds, watch-lamps (decor; the lamp foes stand at camps)
  prop('kt_dial', DIAL[0], DIAL[1]);
  RING.forEach(([x, y], i) => prop('kt_chime', x, y, { ring: i + 1 }));
  const bed = (x0, y0, x1, y1) => {
    for (let x = x0; x <= x1; x++) { k.decor.push({ t: 'kt_kerb', x, y: y0 }); k.decor.push({ t: 'kt_kerb', x, y: y1 }); }
    for (let y = y0 + 1; y < y1; y++) { k.decor.push({ t: 'kt_kerb', x: x0, y, dir: 'z' }); k.decor.push({ t: 'kt_kerb', x: x1, y, dir: 'z' }); }
    for (let y = y0 + 1; y < y1; y++) for (let x = x0 + 1; x < x1; x++) {
      if (!k.isWalk(x, y)) continue;
      ground[y][x] = hash01(x, y, 3) < 0.5 ? ',' : 'p';
      const r = hash01(x, y, 4);
      if (r < 0.2 && k.free(x, y, 0)) k.put(r < 0.07 ? 'bush' : 'hedge_flowers', x, y, {}, false);
      else if (r < 0.58) k.overlay(r < 0.42 ? 'flowers_white' : 'flowers_yellow', x, y);
      else k.overlay('tuft_0', x, y);
    }
  };
  const beds = [
    // the Lower Beds
    [16, 64, 24, 68], [36, 66, 44, 72], [26, 84, 34, 92], [106, 64, 118, 68], [126, 68, 134, 74], [118, 88, 130, 92],
    // the Hour Garden
    [42, 38, 50, 42], [100, 44, 108, 48], [124, 50, 132, 56], [32, 56, 40, 60], [86, 56, 96, 60], [52, 56, 60, 60],
    // the High Beds
    [16, 4, 22, 8], [30, 16, 38, 20], [54, 6, 62, 12], [56, 26, 64, 30], [78, 6, 90, 10], [80, 26, 94, 30], [20, 28, 30, 32],
  ];
  for (const b of beds) bed(...b);
  for (const [x, y] of [[48, 47], [102, 40], [64, 57], [86, 46], [120, 38], [32, 38]]) prop('kt_watchlamp', x, y);
  // the High Beds: chime posts along the walk, watch-lamps
  for (const [x, y] of [[34, 24], [52, 14], [70, 14], [84, 16], [60, 20]]) prop('kt_chime', x, y);
  for (const [x, y] of [[46, 12], [80, 24]]) prop('kt_watchlamp', x, y);
  // the old path north out of the High Beds: shut by roots for good (it is not a knot; nothing is past it)
  for (let x = 60; x <= 66; x++) for (let y = 0; y < 3; y++) { coll[y][x] = '#'; kind[y][x] = 9; }
  k.decor.push({ t: 'kt_roots', x: 63, y: 2, w: 8 });
  for (const [x, y] of [[59, 3], [67, 3]]) put('root_column', x, y, {}, true);

  // ---- the Crossing Yard: slates on stone tables (the quest's gather spots stand in front of them), the Pruner's lamps
  for (const [x, y] of SLATE_TABLES) prop('kt_slate_table', x, y - 1);
  for (const [x, y] of [[104, 32], [134, 32], [104, 4], [134, 4]]) put('lamp_post', x, y, { state: 1 }, true);

  // ---- lanterns (the post stands just north of the spot)
  const lanterns = [
    { id: 'kt_cloister', name: 'The Lower Cloister', x: HUB.lantern[0], y: HUB.lantern[1], post: [HUB.lantern[0], HUB.lantern[1] - 1] },
    { id: 'kt_balustrade', name: 'The Balustrade', x: 18, y: 40, post: [18, 39] },
    { id: 'kt_hour_garden', name: 'The Hour Garden', x: 88, y: 50, post: [88, 49] },
    { id: 'kt_high_beds', name: 'The High Beds', x: 46, y: 28, post: [46, 27] },
    { id: 'kt_crossing_yard', name: 'The Crossing Yard', x: 116, y: 30, post: [116, 29] },
  ];
  for (const l of lanterns) { put('lamp_post', l.post[0], l.post[1], { state: 1 }, true); coll[l.post[1]][l.post[0]] = '#'; }

  // ---- gather spots: the nearest free walkable cell to each, kept clear
  const spotNear = (lx, ly, what) => {
    for (let r = 0; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) === r && k.free(lx + dx, ly + dy, 0)) { k.reserve(lx + dx, ly + dy, lx + dx, ly + dy); return [lx + dx, ly + dy]; }
    }
    throw new Error(`keepers_terrace: no free cell for ${what} near ${lx},${ly}`);
  };
  const tags = TAG_BEDS.map(([x, y]) => spotNear(x, y, 'a name-tag'));
  const slates = SLATE_TABLES.map(([x, y]) => spotNear(x, y, 'a slate'));
  // keep the camp spots and the people's spots clear of trees
  for (const c of CAMPS) k.reserve(c.x - 2, c.y - 2, c.x + 3, c.y + 3);
  for (const s of Object.values(HUB)) k.reserve(s[0] - 1, s[1] - 1, s[0] + 1, s[1] + 1);
  for (const g of ROOT_GATES) for (const [x, y] of g.cells) k.reserve(x - 2, y - 2, x + 2, y + 2);
  k.reserve(STACKS_DOOR.x - 2, STACKS_DOOR.y, STACKS_DOOR.x + 2, STACKS_DOOR.y + 3);

  // ---- trees: old orchard pears gone wild on the terraces (willows and pines), never on the paths, the hub or the beds
  const avoid = (x, y) => (x >= C.x0 - 14 && x <= C.x1 + 10 && y >= WALL_A - 1) || Math.hypot(x - DIAL[0], y - DIAL[1]) < 12 || x <= 15;
  for (let y = 4; y < H - 3; y += 5) for (let x = 14; x < W - 3; x += 5) {
    const X = x + Math.floor(hash01(x, y, 91) * 4), Y = y + Math.floor(hash01(x, y, 92) * 4);
    if (avoid(X, Y) || !k.free(X, Y, 1) || hash01(X, Y, 93) > 0.3 || ground[Y][X] === 'p') continue;
    k.put(hash01(X, Y, 94) < 0.55 ? 'tree_willow' : 'tree_pine', X, Y);
  }
  for (let y = 0; y < H; y++) for (let x = 13; x < W; x++) {
    if (!k.free(x, y, 1) || avoid(x, y)) continue;
    const r = hash01(x, y, 64);
    if (r < 0.014) k.overlay(['tuft_0', 'tuft_1', 'pebbles_0'][Math.floor(hash01(x, y, 65) * 3)], x, y);
    else if (r < 0.022) k.overlay(['flowers_white', 'flowers_yellow'][Math.floor(hash01(x, y, 66) * 2)], x, y);
  }
  k.dress({ line: 'tree_willow', lineAlt: 'tree_pine', deep: 'tree_pine', step: 2, deepStep: 3, skip: 0.2, lineR: 2 });
  // the drop stays open: no trees west of the balustrade but the wood far below (a carpet of crowns), and the tower
  drop((o) => o.x <= 12 && /^tree_|^bush/.test(o.t));
  for (let y = 1; y < H - 1; y += 2) for (let x = 2; x <= 10; x += 2) if (hash01(x, y, 61) < 0.8) k.decor.push({ t: 'tree_pine', x: x + (y % 4 ? 1 : 0), y, deep: 1 });
  k.decor.push({ t: 'kt_far_tower', x: 2, y: 40 });

  // ---- foes: a pack on each camp spot at its level, the Pruner alone with its two lamps; the board's named foes
  const spawns = [];
  for (const c of CAMPS) {
    const foes = CAMP_FOES[c.id];
    if (!foes) throw new Error(`keepers_terrace: no foes for camp ${c.id}`);
    const pack = foes.length > 1 ? foes.length : 0;
    foes.forEach((mob, i) => spawns.push({ mob, level: c.level, x: c.x + PACK_AT[i][0], y: c.y + PACK_AT[i][1], wander: c.elite || mob === 'kt_watch_lamp' ? 0 : 1,
      respawn: c.elite ? 300 : 120, group: c.id, camp: c.id, ...(pack ? { pack } : {}) }));
  }
  for (const [x, y] of PRUNER_LAMPS) spawns.push({ mob: 'kt_watch_lamp', level: 39, x, y, wander: 0, respawn: 300, group: 'kt_camp_cy_elite', camp: 'kt_camp_cy_elite' });
  for (const n of NAMED_FOES) spawns.push({ mob: n.mob, level: n.level, x: n.x, y: n.y, wander: 2, respawn: 180, group: `bounty_${n.mob}` });
  const nodes = [
    ...tags.map(([x, y], i) => ({ id: `kt_tag_${i + 1}`, item: 'kt_name_tag', x, y, respawn: 30, name: 'Lead Name-Tag', sprite: 'kt_name_tag' })),
    ...slates.map(([x, y], i) => ({ id: `kt_slate_${i + 1}`, item: 'kt_keepers_slate', x, y, respawn: 30, name: "A Keeper's Slate", sprite: 'kt_slate' })),
  ];
  const npcs = [
    { npc: 'kt_hollis', x: HUB.hollis[0], y: HUB.hollis[1], dir: 'down' },
    { npc: 'kt_vendor', x: HUB.vendor[0], y: HUB.vendor[1], dir: 'down' },
    { npc: 'kt_ward', x: HUB.ward[0], y: HUB.ward[1], dir: 'down' },
  ];
  const signs = [
    { id: 'kt_stile_sign', x: 77, y: 89, text: "THE LOWER CLOISTER. NORTH: THE HOUR GARDEN AND THE HIGH BEDS. WEST: THE BALUSTRADE. THE KNOTS MOVE WITH THE CHIMES. WAIT FOR THEM, OR WALK ROUND." },
    { id: 'kt_board_sign', x: HUB.board[0], y: HUB.board[1], text: "HOLLIS VENN'S BOARD. WORK FOR ANYONE WHO CAN HOLD SHEARS." },
  ];
  const area = (id, name, x, y, w, h, levels, extra = {}) => ({ id, name, x, y, w, h, levels, ...extra });
  const areas = [
    area('kt_cloister', 'The Lower Cloister', 46, 63, 54, 33, [35, 40], { safe: true }),
    area('kt_lower_beds_w', 'The Lower Beds', 13, 63, 33, 33, [35, 36]),
    area('kt_lower_beds_e', 'The Lower Beds', 100, 63, 40, 33, [35, 36]),
    area('kt_balustrade', 'The Balustrade', 12, 36, 16, 26, [35, 36]),
    area('kt_hour_garden', 'The Hour Garden', 28, 36, 112, 26, [36, 37]),
    area('kt_high_beds', 'The High Beds', 12, 0, 89, 35, [37, 38]),
    area('kt_crossing_yard', 'The Crossing Yard', 102, 0, 38, 35, [38, 39]),
  ];
  return k.zone({
    id: 'keepers_terrace', name: "Keepers' Terrace", music: 'high_moor', under: 'grass', style: 'cloister', mounts: true,
    palette: { grass: '#566c3c', tallgrass: '#6a6c38', dirt: '#6c604a', plaza: '#8a8a7a', x1_drystone: '#8c8c7e', x1_bracken: '#5a5236', x1_peat: '#3e3a2a' },
    lighting: { tint: 'none', dark: 0 }, grade: { tint: 'rgba(120,140,110,0.06)', desat: 0.06 },
    levels: [35, 40], arrival: [...STILE_MILL.arrive],
    regions: [{ id: 'kt_cloister', name: 'The Lower Cloister', kind: 'town', x: 46, y: 63, w: 54, h: 33, levels: [35, 40], music: 'high_moor', lighting: { tint: 'none', dark: 0 }, under: 'grass' }],
    areas: [...areas, ...RING_MARKS.map((m) => ({ ...m, levels: [36, 36], banner: false }))],
    lanterns, npcs, spawns, nodes, signs, hooks: [], secrets: [],
    camps: CAMPS.map((c) => ({ ...c })),
    rootGates: ROOT_GATES.map((g) => ({ ...g, cells: g.cells.map((c) => [...c]), side: [...g.side], chime: [...g.chime] })),
    spots: { stacksDoor: { ...STACKS_DOOR, out: [...STACKS_DOOR.out] }, bountyBoard: [...HUB.board], cloister: { ...CLOISTER }, dial: [...DIAL], ring: RING.map((r) => [...r]) },
    flavour: 'The Keepers kept a garden. The roots kept the list.',
    joins: [
      { x: STILE_MOOR.x, y: STILE_MOOR.y, w: STILE_MOOR.w, h: STILE_MOOR.h, to: 'world', tx: STILE_MOOR.back[0], ty: STILE_MOOR.back[1], dir: 'left' },
      { x: STILE_MILL.x, y: STILE_MILL.y, w: STILE_MILL.w, h: STILE_MILL.h, to: 'millrace', tx: STILE_MILL.back[0], ty: STILE_MILL.back[1], dir: 'left', minLevel: 30 },   // the Millrace's own gate (src/sim/gates.js)
    ],
  });
}
