// The Sealed Stacks (dungeon, levels 37 to 40; cap 40 stage 2, 2026-11-28; D:/LQOnline/stage2/BRIEF_cap40_terrace_stacks.md
// section 4.1, Scott approved the brief and its defaults the same day). A side undercroft of the Archive under Keepers'
// Terrace: the crossed-off names shelved and left unread, and the water got in. Three bosses, Barrow Deep Halls-sized.
// The way on toward the main hall is a sealed grate in the Seal Room that never opens. Its door is in the Terrace's
// middle retaining wall (src/data/dungeons.js sealed_stacks.door.zone 'keepers_terrace'), so its exit goes back there.
//
//   The Drip Stair      x 28..49, y 68..79   the arrival, the inside lantern, shelves along the back wall, a lectern
//                                            with a book nobody finished, wet paper; a pair of the Unread
//   (hall)              x 35..40, y 58..68   north into the aisles
//   The Unread Aisles   x 18..63, y 34..58   long rows of shelves (solid: they block the way and the sight), black
//                                            standing water between them, wet pages; the Unread along the cross aisle
//   The Sorting Room    x 68..81, y 39..53   east: the Shelver (boss 1), shelves round the walls to be pinned against
//   The Bindery         x  2..15, y 39..53   west: the Blotter (boss 2), ink on the floor; either order
//   (hall)              x 36..41, y 25..34   north into the Seal Room
//   The Seal Room       x 25..54, y  5..25   the Underreader (boss 3) before the sealed grate (north wall, x 37..42);
//                                            stacks of shelves to break its line of sight behind; the chest
//
// Shelves are the live `library` bookcase (zone.style 'library': the map's x1_blank_slab is a bookcase in 3D, and
// src/render/dungeon_plan.js does not build walls on them); their cells are solid in the collision. The code-built
// props (lectern, wet paper, book heaps, the sealed grate) are decor ids ss_*, drawn by src/render3d/terrace3d.js.
// Generated into src/data/maps/sealed_stacks.js by tools/maps/build_world.mjs. All names are drafts.
import { carveDungeon, pack, boss } from './dungeon_kit.mjs';
import { DUNGEONS } from '../../src/data/dungeons.js';

export const W = 84, H = 84;
export const ROOMS = [
  { id: 'ss_drip_stair', name: 'The Drip Stair', x: 28, y: 68, w: 22, h: 12 },
  { id: 'ss_unread_aisles', name: 'The Unread Aisles', x: 18, y: 34, w: 46, h: 25 },
  { id: 'ss_sorting_room', name: 'The Sorting Room', x: 68, y: 39, w: 14, h: 15 },
  { id: 'ss_bindery', name: 'The Bindery', x: 2, y: 39, w: 14, h: 15 },
  { id: 'ss_seal_room', name: 'The Seal Room', x: 25, y: 5, w: 30, h: 21 },
];
export const ARRIVAL = [38, 77];
export const SHELVER_AT = [76, 46], BLOTTER_AT = [8, 46], UNDERREADER_AT = [39, 11];
/** Where the Underreader's two Crossed-off step out of the shelves at half health. */
export const READER_ADDS = [39, 15];
/** The sealed grate's cells on the Seal Room's north wall (it never opens). */
export const GRATE = { x: 37, y: 4, w: 6 };
// the shelf rows of the Unread Aisles (solid): y, and the x ranges with shelves (the cross aisle x 36..41 stays open)
export const AISLE_ROWS = [37, 43, 49, 55];
// the Seal Room's free-standing stacks (solid, 2 x 3), each a place to break the Underreader's line of sight
export const SEAL_STACKS = [[29, 12], [48, 12], [29, 18], [48, 18], [34, 21], [43, 21]];

export function build() {
  const D = DUNGEONS.sealed_stacks;
  const halls = [
    { pts: [[38, 68], [38, 58]], width: 6 },
    { pts: [[63, 46], [68, 46]], width: 4 },
    { pts: [[15, 46], [18, 46]], width: 4 },
    { pts: [[39, 34], [39, 25]], width: 6 },
  ];
  const spawns = [
    ...pack('ss_stair', [['ss_unread', 37], ['ss_unread', 37]], 45, 71),
    ...pack('ss_aisle_nw', [['ss_unread', 38], ['kt_crossed_off', 38]], 26, 38),
    ...pack('ss_aisle_ne', [['ss_unread', 38], ['ss_unread', 38]], 54, 40),
    ...pack('ss_aisle_cross', [['ss_unread', 38], ['ss_unread', 38], ['ss_unread', 38]], 38, 46),
    ...pack('ss_aisle_sw', [['kt_tender', 38], ['kt_crossed_off', 38]], 26, 50),
    ...pack('ss_aisle_se', [['kt_tender', 38], ['ss_unread', 38]], 54, 52),
    ...pack('ss_seal_hall', [['kt_crossed_off', 39], ['kt_crossed_off', 39]], 38, 28),
    boss('ss_shelver', 38, SHELVER_AT[0], SHELVER_AT[1]),
    boss('ss_blotter', 39, BLOTTER_AT[0], BLOTTER_AT[1]),
    boss('ss_underreader', 40, UNDERREADER_AT[0], UNDERREADER_AT[1]),
  ];
  // standing water between the shelf rows (look and walk round: a row of water down each aisle's middle, gaps to cross)
  const pools = [[21, 40, 9, 1], [45, 40, 9, 1], [21, 46, 7, 1], [47, 46, 8, 1], [22, 52, 8, 1], [45, 52, 9, 1], [53, 58, 4, 1]];
  const z = carveDungeon({
    id: 'sealed_stacks', name: D.name, kind: 'dungeon', w: W, h: H, levels: D.levels, music: 'high_moor', floor: 'dirt',
    rooms: ROOMS, halls, pools, dark: 0.12, entry: { x: 37, y: 80, w: 3 }, exitOut: D.door.out, arrival: ARRIVAL,
    lantern: { id: 'ss_drip_stair', name: 'The Drip Stair', x: 31, y: 73 },
    spawns,
    chests: [{ id: 'sealed_stacks_cache', x: 46, y: 8, name: "The Underreader's Box" }],
    signs: [{ id: 'ss_reading_rule', x: 44, y: 74, text: 'READ WHAT IS GIVEN. CROSS OFF WHAT IS READ.' }],
    script: { reader: { adds_from: [...READER_ADDS] } },
  });
  z.style = 'library';
  // render only: a deeper, warmer read than the stock dungeon dark, so the shelves show past the lamps (renderer3d.js
  // reads `under3d` for a place in place of its kind's default; the stills proved it)
  z.under3d = { hemi: '#9a90a0', ground: '#3a2a1c', hemiK: 1.25, env: 0.08, fog: '#0c0a08', near: 6, far: 34, grade: [1.06, 1.0, 0.9], desat: 0.06, vig: 1.15 };
  // render only (s2polish 2026-11-29): the standing water read as a thin blue ribbon behind the shelf rows. The pools are
  // graded a little toward a cold teal (zone3d.js waterMaterial, the Millrace's silt grade), and terrace3d.js buildStacksWet
  // spreads a shallow film round them, lays look-only puddles in the aisles and shallow films across the cross aisle
  // (between its two lamps) and the Drip Stair, and drips rings on the water. Walkable floor stays walkable.
  z.water3d = { silt: '#4e7a80', k: 0.35 };
  z.wet3d = { sheen: '#3e6470', puddles: 0.07, drips: 16, films: [[31, 44, 16, 4], [33, 72, 7, 3], [43, 76, 5, 2]] };
  z.joins = z.joins.map((j) => ({ ...j, to: D.door.zone, dir: 'down' }));
  z.flavour = D.flavour;
  const grid = z.collision.map((r) => r.split(''));
  const shelf = (x, y) => { if (grid[y] && grid[y][x] === '.') { grid[y][x] = '#'; z.decor.push({ t: 'x1_blank_slab', x, y }); } };
  const put = (t, x, y, o = {}) => z.decor.push({ t, x, y, ...o });
  // ---- the Drip Stair: shelves along the back wall (y 68, leaving the hall), the lectern, paper underfoot
  for (let x = 28; x <= 49; x++) if (x < 35 || x > 41) shelf(x, 68);
  put('ss_lectern', 38, 72);
  for (const [x, y, n] of [[34, 75, 7], [42, 77, 5], [30, 77, 6], [46, 76, 6], [38, 70, 4]]) put('ss_pages', x, y, { n });
  for (const [x, y] of [[29, 69], [48, 69]]) put('ss_heap', x, y);
  for (const [x, y] of [[29, 78], [48, 78]]) put('lamp_post', x, y, { state: 1 });
  // ---- the Unread Aisles: rows of shelves (the cross aisle and alternate row ends open), water and paper between
  AISLE_ROWS.forEach((y, i) => {
    for (let x = 18; x <= 63; x++) {
      if (x >= 36 && x <= 41) continue;
      if (i % 2 === 0 ? x <= 20 : x >= 61) continue;
      shelf(x, y);
    }
  });
  for (const [x, y, n] of [[24, 41, 8], [30, 39, 6], [50, 41, 7], [57, 39, 8], [26, 45, 6], [39, 47, 9], [52, 45, 6], [30, 51, 7], [46, 51, 8], [56, 53, 6], [38, 41, 6], [40, 53, 7], [37, 45, 6], [39, 39, 7], [38, 50, 5]]) put('ss_pages', x, y, { n });
  for (const [x, y] of [[22, 38], [33, 44], [44, 38], [58, 44], [21, 50], [47, 56], [31, 56]]) put('ss_heap', x, y);
  for (const [x, y] of [[19, 35], [62, 35], [19, 57], [62, 57], [35, 39], [42, 39], [35, 45], [42, 45], [35, 51], [42, 51]]) put('lamp_post', x, y, { state: 1 });
  // ---- the Sorting Room and the Bindery: shelves round the walls (the Shelver pins you to them), heaps, lamps
  for (let y = 40; y <= 52; y++) { if (y < 44 || y > 48) shelf(81, y); if (y < 44 || y > 48) shelf(2, y); }
  for (let x = 69; x <= 80; x++) { shelf(x, 39); shelf(x, 53); }
  for (let x = 3; x <= 14; x++) { shelf(x, 39); shelf(x, 53); }
  for (const [x, y] of [[71, 41], [78, 51], [4, 41], [12, 51]]) put('ss_heap', x, y);
  for (const [x, y, n] of [[5, 44, 8], [11, 48, 9], [7, 50, 7], [10, 42, 6]]) put('ss_pages', x, y, { n, ink: 1 });
  for (const [x, y] of [[69, 40], [80, 52], [3, 52], [14, 40]]) put('lamp_post', x, y, { state: 1 });
  // ---- the Seal Room: the sealed grate on the north wall (the way on to the main hall, shut), shelves either side of
  // it, free-standing stacks to hide behind, paper, lamps
  put('ss_grate', GRATE.x + GRATE.w / 2 - 0.5, GRATE.y + 1, { w: GRATE.w - 1 });
  for (let x = 25; x <= 54; x++) if (x < GRATE.x - 1 || x > GRATE.x + GRATE.w) shelf(x, 5);
  for (const [sx, sy] of SEAL_STACKS) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 3; dx++) shelf(sx + dx, sy + dy);
  for (const [x, y, n] of [[33, 19, 7], [45, 17, 6], [39, 21, 8], [28, 9, 5], [51, 9, 6], [39, 16, 5]]) put('ss_pages', x, y, { n });
  for (const [x, y] of [[33, 9], [45, 9], [26, 23], [53, 23], [26, 15], [53, 15], [33, 15], [45, 15]]) put('lamp_post', x, y, { state: 1 });
  z.collision = grid.map((r) => r.join(''));
  return z;
}
