// The Endmarket, wing 3: the Tollhall (stage 4, lane s4raid; brief D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 3;
// a raid for 2 to 4 at level 50). In through the door on the Fair Gate street in Drovers' Reach (or the Tollhall Doors at
// the top of the Fair Streets, which open onto it). Generated into src/data/maps/tollhall.js. Every name is a DRAFT.
//
//   The Toll Gate       x 22..37, y 58..68   the arrival, counting tables, the inside lantern
//   The Clerk's Hall    x 10..49, y 34..51   the Toll-Clerk, his great bar on its pivot, four gold paid squares (3x3)
//   The Calling Floor   x  6..53, y  4..28   Late Bidders on the benches, the auction block and the Lot-Caller, the
//                                            Book of Lots on its lectern, four paid squares (2x2), two side pens
//
// The paid squares, pens, lectern and bench spots match TOLL_RULES in src/data/raid_endmarket_tollhall.js (src/sim/raid.js
// reads them from there). Halls 8 wide, rock elsewhere; dressed with the dungeon kit's dg_* pieces and the fair's
// dg_fair_* pieces (src/render3d/fair3d.js; the Tollhall's own are dg_fair_th_*).
import { carveDungeon, pack, boss } from './dungeon_kit.mjs';
import { DUNGEONS } from '../../src/data/dungeons.js';
import { TOLL_RULES } from '../../src/data/raid_endmarket_tollhall.js';

export const W = 60, H = 72;
export const ROOMS = [
  { id: 'th_toll_gate', name: 'The Toll Gate', x: 22, y: 58, w: 16, h: 11 },
  { id: 'th_clerks_hall', name: "The Clerk's Hall", x: 10, y: 34, w: 40, h: 18 },
  { id: 'th_calling_floor', name: 'The Calling Floor', x: 6, y: 4, w: 48, h: 25 },
];
export const ARRIVAL = [30, 65];

export function build() {
  const D = DUNGEONS.tollhall;
  const R = TOLL_RULES;
  const halls = [
    { pts: [[30, 58], [30, 51]], width: 8 },              // the Toll Gate -> the Clerk's Hall
    { pts: [[30, 34], [30, 28]], width: 8 },              // the Clerk's Hall -> the Calling Floor
  ];
  const spawns = [
    boss('th_toll_clerk', 50, R.bar.pivot[0], R.bar.pivot[1]),
    ...pack('th_floor_a', [['th_late_bidder', 50], ['th_late_bidder', 50], ['th_late_bidder', 50]], 30, 24),
    ...pack('th_floor_b', [['th_late_bidder', 50], ['th_late_bidder', 50]], 17, 21),
    ...pack('th_floor_c', [['th_late_bidder', 50], ['th_late_bidder', 50]], 43, 21),
    boss('th_lot_caller', 50, 30, 12),
  ];
  const z = carveDungeon({
    id: 'tollhall', name: D.name, kind: 'dungeon', w: W, h: H, levels: D.levels, music: 'the_downs',
    rooms: ROOMS, halls, entry: { x: 28, y: 69, w: 4 }, exitOut: D.door.out, arrival: ARRIVAL,
    lantern: { id: 'th_toll_gate', name: 'The Toll Gate', x: 25, y: 62 },
    spawns, floor: 'plaza', chests: [{ id: 'th_bidders_cashbox', x: 50, y: 26, name: "The Bidders' Cashbox" }],
    signs: [
      { id: 'th_gate_board', x: 35, y: 63, text: 'THE TOLLHALL. Every name pays at the bar.' },
      { id: 'th_floor_board', x: 26, y: 27, text: 'THE CALLING FLOOR. Lots called within. Stand on the gold when the gavel falls.' },
    ],
  });
  z.joins = z.joins.map((j) => ({ ...j, to: D.door.zone }));
  z.dungeon.label = D.raid.label;
  z.dungeon.raid = { ...D.raid };
  z.lighting = { ...z.lighting, dark: 0.32 };
  // tollhalllight (backlog 44): the room has to read without the bunting. Its own underground light (renderer3d.js reads
  // zone.under3d for a place): a dim cool fill and a fog that keeps the far walls instead of eating them; walls as tall
  // as the 8 m pillars (dungeon3d.js buildPlaceWalls); warm washes on the walls round every torch, and wall lanterns high
  // up between the torches (dungeon3d.js dressPlace). Still dim: the fires and the gold make the light.
  z.under3d = {
    hemi: '#7484a6', ground: '#2a2220', hemiK: 1.4, env: 0.1, fog: '#0a0b10', near: 9, far: 40, grade: [1.03, 1.0, 1.0], desat: 0.08, vig: 1.18,
    wallH: 7.6, wash: '#ff9a50', lanternY: 4.6, cap: '#3a3632', upper: '#565a66', skirt: '#6a7ca8', skirtK: 0.22, skirtH: 1.6,
    lanterns: [
      // the Calling Floor: the back wall between the torches and banners, both side walls
      [13, 3, 's'], [19, 3, 's'], [41, 3, 's'], [47, 3, 's'],
      ...[10, 16, 22, 27].flatMap((y) => [[5, y, 'e'], [54, y, 'w']]),
      // the Clerk's Hall: the back wall either side of the way north, both side walls
      [15, 33, 's'], [21, 33, 's'], [39, 33, 's'], [45, 33, 's'],
      ...[39, 45].flatMap((y) => [[9, y, 'e'], [50, y, 'w']]),
      // the Toll Gate: its side walls
      ...[61, 66].flatMap((y) => [[21, y, 'e'], [38, y, 'w']]),
    ],
  };
  const dec = [];
  const put = (t, x, y, o = {}) => dec.push({ t, x, y, ...o });
  // the Toll Gate: the fair's arch, counting tables, braziers
  for (const x of [23, 25, 34, 36]) put('dg_torch', x, 57, { face: 's' });
  put('dg_fair_arch', 30, 58);
  put('dg_fair_th_counting', 25, 66); put('dg_fair_th_counting', 35, 66);
  for (const [x, y] of [[23, 59], [36, 59], [23, 67], [36, 67]]) put('dg_brazier', x, y);
  put('dg_fair_lots', 33, 61, { r: 0.4 });
  // the Clerk's Hall: the bar on its pivot, the four paid squares it cannot sweep, counting tables along the south wall
  for (const x of [12, 18, 24, 36, 42, 48]) put('dg_torch', x, 33, { face: 's' });
  put('dg_fair_th_bar', R.bar.pivot[0], R.bar.pivot[1], { len: 16 });
  for (const [x, y, w, h] of R.bar.squares) put('dg_fair_th_paid', x, y, { w, h });
  for (const [x, y] of [[11, 35], [48, 35], [11, 50], [48, 50]]) put('dg_fair_th_pillar', x, y);
  for (const x of [16, 24, 36, 44]) put('dg_fair_th_counting', x, 50);
  for (const [x, y] of [[13, 42], [46, 42], [27, 36], [33, 36], [27, 48], [33, 48]]) put('dg_brazier', x, y);
  for (const y of [37, 42, 47]) { put('dg_torch', 9, y, { face: 'e' }); put('dg_torch', 50, y, { face: 'w' }); }
  put('dg_banner', 21, 33, { face: 's' }); put('dg_banner', 39, 33, { face: 's' });
  put('dg_coins', 15, 44); put('dg_coins', 44, 40); put('dg_urn', 47, 46);
  // the Calling Floor: the block and the Lot-Caller, benches for the bidders, the pens for the Sold, pillars, lots
  // overhead, the gavel's paid squares, the Book of Lots on its lectern
  for (const x of [10, 16, 26, 30, 34, 44, 50]) put('dg_torch', x, 3, { face: 's' });
  put('dg_fair_block', 30, 9);
  put('dg_fair_benches', 20, 17); put('dg_fair_benches', 40, 17);
  for (const [x, y] of R.lot.pens) put('dg_fair_th_pen', x, y);
  for (const [x, y] of [[8, 6], [8, 15], [8, 24], [51, 6], [51, 15], [51, 24]]) put('dg_fair_th_pillar', x, y);
  for (const y of [15, 22]) put('dg_fair_th_lots', 30, y, { len: 40, h: 7.5 });
  for (const [x, y, w, h] of R.gavel.squares) put('dg_fair_th_paid', x, y, { w, h });
  put('dg_fair_th_lectern', R.book.lectern[0], R.book.lectern[1]);
  put('dg_banner', 22, 3, { face: 's' }); put('dg_banner', 38, 3, { face: 's' });
  for (const [x, y] of [[14, 5], [46, 5], [14, 27], [46, 27], [23, 10], [37, 10], [22, 19], [38, 19], [12, 13], [48, 13]]) put('dg_brazier', x, y);
  for (const y of [8, 13, 19, 24]) { put('dg_torch', 5, y, { face: 'e' }); put('dg_torch', 54, y, { face: 'w' }); }
  put('dg_fair_bunting', 8, 4, { len: 44 });
  put('dg_coins', 26, 12); put('dg_coins', 35, 13);
  z.decor.push(...dec);
  z.flavour = D.flavour;
  return z;
}
