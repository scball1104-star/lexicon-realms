// The Far Margin (cap 50, stage 4, 2026-12-01; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 1, approved by Scott's
// 24 h default with all eighteen recommended defaults): a flat, bright, windy salt coast at the edge of the drawn world,
// levels 46 to 50. Its own outdoor zone, 144 x 96 tiles (the plan's 3.5 scale), a field you can ride, style `salt`. It
// follows the world clock (decision 16: no light floor).
//
//   south    Unmarked: the hub. A pale flagged yard, whitewashed houses with blue-grey slate, the cartographers' map
//            table under a sailcloth awning, the Blank House (the inn), Ada Salt's stall, Teo the kitemaster, Odile
//            Fenn and her board, the lantern. No sign on the road in: the post stands bare. The road from Lampfall's
//            Ridge (a level 45 join) comes in at the south edge.
//   middle   The Salt Pans (46 to 47): white crust, sea lavender, tidal creeks; inked first in the quest flow.
//   west     The Pencil Reach (47 to 48): drafted ground, outlined hills and pines, survey stakes and string, Erasers.
//   far west The Drafted Hamlet (48, the north-west corner): a village only sketched, its people half-drawn.
//   east     The Shingle (47 to 48): the grey sea along the east edge, salt gulls, a wreck of survey boats.
//   north    The Last Headland (49 to 50): the scriptorium on its rock shelf, its door in the south gable (lane s4dun puts
//            the dungeon behind it), the Blank Surveyor (the level 49 elite). Past it the map simply stops.
//
// The ink rule (src/sim/margin_ink.js; decision 3): zone.marks are the survey marks, one per sub-area (ten). An area whose
// mark a hero has not inked is drafted ground for that hero: it looks drafted (src/render3d/margin3d.js), shows blank on
// the minimap (src/ui/margin_marks.js), and its plain foes rise once at 30% (elites at 15%). Inking a mark (3 s, broken
// by damage) inks its area for that hero for good. Three marks have a kite post beside them.
//
// Code-built props are decor ids fm_*, drawn by src/render3d/margin3d.js (lazy, the way lampfall3d.js loads): the static
// ones (fm_scriptorium, fm_edge, fm_map_table, fm_saltpan, fm_stakes, fm_wreck, fm_awning_post...) merge into the zone;
// the live ones (fm_mark, fm_sketch_hill, fm_sketch_tree, fm_sketch_house) swap drafted for finished per hero.
// Deterministic. Every name is a draft. No em dashes.
import { bigZone } from './bigzone_kit.mjs';
import { hash01, vnoise } from './kit.mjs';

export const W = 144, H = 96;
/** The zone's level gate (decision 4): the road over Lampfall's Ridge and the kites check it. */
export const FAR_MARGIN_MIN_LEVEL = 45;
// the road from Lampfall's Ridge: its cells on this side (the south edge), where a hero lands coming in, and where they
// land in Lampfall going back (Lampfall's north rim, tools/maps/zone_lampfall.mjs MARGIN_ROAD)
export const GATE = { x: 71, y: 95, w: 2, h: 1, arrive: [71, 92], back: [71, 3] };
// Unmarked: the flagged yard (an ellipse) and the hub's named spots (tiles)
export const YARD = { cx: 72, cy: 80, rx: 12, ry: 8 };
export const HUB = {
  lantern: [66, 86], board: [79, 75], odile: [81, 76], table: [64, 73], kitemaster: [60, 78], land: [60, 79],
  inn: [48, 81], innkeeper: [52, 84], shop: [86, 81], vendor: [89, 83], post: [74, 88],
};
// the scriptorium on the Last Headland: its walls block, the door in the south gable (lane s4dun's dungeon door goes in
// that cell; `out` is the step in front of it, where The Scriptorium Door ends)
export const SCRIPTORIUM = { x: 72, y: 7 };
export const SCRIPT_DOOR = { x: 72, y: 17, w: 1, h: 1, out: [72, 19], dir: 'up', minLevel: 47 };

// the sub-areas (each has one survey mark), [x, y, w, h], levels, a name; Unmarked is safe and has none
const A = (id, name, x, y, w, h, levels) => ({ id, name, x, y, w, h, levels });
export const AREAS = [
  A('fm_unmarked', 'Unmarked', 50, 66, 54, 30, [45, 50]),
  A('fm_pans_w', 'The Salt Pans', 50, 34, 27, 32, [46, 46]),
  A('fm_pans_e', 'The Salt Pans', 77, 34, 27, 32, [46, 47]),
  A('fm_reach_s', 'The Pencil Reach', 0, 60, 50, 36, [47, 47]),
  A('fm_reach_m', 'The Pencil Reach', 0, 44, 50, 16, [47, 48]),
  A('fm_reach_n', 'The Pencil Reach', 0, 28, 50, 16, [48, 48]),
  A('fm_hamlet', 'The Drafted Hamlet', 0, 0, 50, 28, [48, 48]),
  A('fm_shingle_s', 'The Shingle', 104, 56, 40, 40, [47, 47]),
  A('fm_shingle_n', 'The Shingle', 104, 0, 40, 56, [48, 48]),
  A('fm_headland_w', 'The Last Headland', 50, 0, 26, 34, [49, 49]),
  A('fm_headland_e', 'The Last Headland', 76, 0, 28, 34, [49, 50]),
];
// the survey marks (decision 3): one per sub-area; `kite` names the flight point whose post stands beside it
export const MARKS = [
  { id: 'fm_mark_pans_w', x: 60, y: 52, area: 'fm_pans_w', name: 'The Salt Pans Mark (west)' },
  { id: 'fm_mark_pans_e', x: 90, y: 46, area: 'fm_pans_e', name: 'The Salt Pans Mark (east)', kite: 'fm_kite_pans' },
  { id: 'fm_mark_reach_s', x: 26, y: 70, area: 'fm_reach_s', name: 'The Reach Mark (south)' },
  { id: 'fm_mark_reach_m', x: 22, y: 51, area: 'fm_reach_m', name: 'The Reach Mark (middle)' },
  { id: 'fm_mark_reach_n', x: 30, y: 36, area: 'fm_reach_n', name: 'The Reach Mark (north)' },
  { id: 'fm_mark_hamlet', x: 24, y: 14, area: 'fm_hamlet', name: 'The Hamlet Mark' },
  { id: 'fm_mark_shingle_s', x: 112, y: 74, area: 'fm_shingle_s', name: 'The Shingle Mark (south)' },
  { id: 'fm_mark_shingle_n', x: 114, y: 34, area: 'fm_shingle_n', name: 'The Shingle Mark (north)', kite: 'fm_kite_shingle' },
  { id: 'fm_mark_head_w', x: 56, y: 26, area: 'fm_headland_w', name: 'The Headland Mark (west)', kite: 'fm_kite_headland' },
  { id: 'fm_mark_head_e', x: 94, y: 22, area: 'fm_headland_e', name: 'The Headland Mark (east)' },
];
/** Where the three kite posts stand (beside their marks; the kitemaster npc is src/data/far_margin.js FM_TRAVEL_NPCS). */
export const KITE_POSTS = { fm_kite_pans: [92, 48], fm_kite_shingle: [116, 36], fm_kite_headland: [58, 28] };
// the road from the hub north to the scriptorium door, the spur west into the Reach, the spur east to the Shingle
export const ROAD = [[72, 95], [72, 88], [72, 72], [70, 62], [66, 52], [68, 42], [72, 32], [72, 24], [72, 19]];
export const SPUR_W = [[62, 78], [50, 76], [40, 72], [30, 66], [24, 58], [22, 48], [26, 40], [30, 32]];
export const SPUR_E = [[84, 78], [96, 72], [106, 66], [112, 58], [114, 48], [114, 38]];
// the sea's edge (the shore runs north to south east of x ~128); the creeks wind in from it across the pans
const shoreX = (y) => 128 + 4 * vnoise(0, y, 12, 9) + (y > 80 ? (y - 80) * 0.4 : 0);
export const CREEKS = [
  [[132, 50], [118, 52], [104, 50], [96, 54], [86, 52], [80, 56]],
  [[132, 30], [124, 28], [116, 24], [108, 22]],
];
// camp spots: 8 to 12 tiles apart, a level each, never in the hub. CAMP_FOES fills them.
export const CAMPS = [
  // the Salt Pans (46 to 47): gulls over the crust
  { id: 'fm_camp_pw_a', x: 56, y: 42, level: 46, area: 'fm_pans_w' },
  { id: 'fm_camp_pw_b', x: 54, y: 60, level: 46, area: 'fm_pans_w' },
  { id: 'fm_camp_pw_c', x: 66, y: 38, level: 46, area: 'fm_pans_w' },
  { id: 'fm_camp_pe_a', x: 84, y: 40, level: 46, area: 'fm_pans_e' },
  { id: 'fm_camp_pe_b', x: 98, y: 58, level: 47, area: 'fm_pans_e' },
  { id: 'fm_camp_pe_c', x: 82, y: 62, level: 47, area: 'fm_pans_e' },
  // the Pencil Reach (47 to 48): Erasers in the drafted ground
  { id: 'fm_camp_rs_a', x: 14, y: 70, level: 47, area: 'fm_reach_s' },
  { id: 'fm_camp_rs_b', x: 36, y: 82, level: 47, area: 'fm_reach_s' },
  { id: 'fm_camp_rs_c', x: 16, y: 86, level: 47, area: 'fm_reach_s' },
  { id: 'fm_camp_rm_a', x: 10, y: 52, level: 47, area: 'fm_reach_m' },
  { id: 'fm_camp_rm_b', x: 36, y: 50, level: 48, area: 'fm_reach_m' },
  { id: 'fm_camp_rn_a', x: 14, y: 36, level: 48, area: 'fm_reach_n' },
  { id: 'fm_camp_rn_b', x: 42, y: 38, level: 48, area: 'fm_reach_n' },
  // the Drafted Hamlet (48): the Half-Drawn, an Eraser or two
  { id: 'fm_camp_dh_a', x: 10, y: 8, level: 48, area: 'fm_hamlet' },
  { id: 'fm_camp_dh_b', x: 38, y: 8, level: 48, area: 'fm_hamlet' },
  { id: 'fm_camp_dh_c', x: 12, y: 22, level: 48, area: 'fm_hamlet' },
  { id: 'fm_camp_dh_d', x: 40, y: 20, level: 48, area: 'fm_hamlet' },
  // the Shingle (47 to 48): gulls on the shingle, copyists carrying pages along the north shore
  { id: 'fm_camp_ss_a', x: 110, y: 86, level: 47, area: 'fm_shingle_s' },
  { id: 'fm_camp_ss_b', x: 120, y: 64, level: 47, area: 'fm_shingle_s' },
  { id: 'fm_camp_sn_a', x: 120, y: 46, level: 48, area: 'fm_shingle_n' },
  { id: 'fm_camp_sn_b', x: 110, y: 24, level: 48, area: 'fm_shingle_n' },
  { id: 'fm_camp_sn_c', x: 122, y: 12, level: 48, area: 'fm_shingle_n' },
  // the Last Headland (49 to 50): copyists out on errands and Erasers; the Blank Surveyor alone on the east shelf
  { id: 'fm_camp_hw_a', x: 56, y: 12, level: 49, area: 'fm_headland_w' },
  { id: 'fm_camp_hw_b', x: 62, y: 30, level: 49, area: 'fm_headland_w' },
  { id: 'fm_camp_he_a', x: 88, y: 10, level: 50, area: 'fm_headland_e' },
  { id: 'fm_camp_he_b', x: 100, y: 28, level: 49, area: 'fm_headland_e' },
  { id: 'fm_camp_he_elite', x: 86, y: 26, level: 49, area: 'fm_headland_e', elite: true },
];
// the foes on each camp spot (src/data/far_margin_foes.js has the templates): a pack of 2 or 3, gulls in threes, the
// Blank Surveyor alone
export const CAMP_FOES = {
  fm_camp_pw_a: ['fm_salt_gull', 'fm_salt_gull', 'fm_salt_gull'], fm_camp_pw_b: ['fm_salt_gull', 'fm_salt_gull', 'fm_salt_gull'], fm_camp_pw_c: ['fm_salt_gull', 'fm_salt_gull', 'fm_salt_gull'],
  fm_camp_pe_a: ['fm_salt_gull', 'fm_salt_gull', 'fm_salt_gull'], fm_camp_pe_b: ['fm_salt_gull', 'fm_salt_gull', 'fm_salt_gull'], fm_camp_pe_c: ['fm_salt_gull', 'fm_salt_gull', 'fm_salt_gull'],
  fm_camp_rs_a: ['fm_eraser', 'fm_eraser'], fm_camp_rs_b: ['fm_eraser', 'fm_eraser'], fm_camp_rs_c: ['fm_eraser', 'fm_eraser', 'fm_eraser'],
  fm_camp_rm_a: ['fm_eraser', 'fm_eraser'], fm_camp_rm_b: ['fm_eraser', 'fm_eraser', 'fm_eraser'],
  fm_camp_rn_a: ['fm_eraser', 'fm_eraser'], fm_camp_rn_b: ['fm_eraser', 'fm_eraser'],
  fm_camp_dh_a: ['fm_half_drawn', 'fm_half_drawn'], fm_camp_dh_b: ['fm_half_drawn', 'fm_half_drawn', 'fm_eraser'],
  fm_camp_dh_c: ['fm_half_drawn', 'fm_half_drawn', 'fm_half_drawn'], fm_camp_dh_d: ['fm_half_drawn', 'fm_eraser'],
  fm_camp_ss_a: ['fm_salt_gull', 'fm_salt_gull', 'fm_salt_gull'], fm_camp_ss_b: ['fm_salt_gull', 'fm_salt_gull', 'fm_salt_gull'],
  fm_camp_sn_a: ['fm_copyist', 'fm_ink_copyist'], fm_camp_sn_b: ['fm_copyist', 'fm_copyist'], fm_camp_sn_c: ['fm_copyist', 'fm_ink_copyist', 'fm_salt_gull'],
  fm_camp_hw_a: ['fm_copyist', 'fm_ink_copyist'], fm_camp_hw_b: ['fm_eraser', 'fm_copyist'],
  fm_camp_he_a: ['fm_eraser', 'fm_ink_copyist', 'fm_copyist'], fm_camp_he_b: ['fm_copyist', 'fm_copyist'],
  fm_camp_he_elite: ['fm_blank_surveyor'],
};
const PACK_AT = [[0, 0], [2, 1], [-1, 2]];
// the board's named foes (src/data/far_margin.js FM_BOARD): one fixed spot each, 6+ tiles from every camp
export const NAMED_FOES = [
  { mob: 'fm_old_scold', level: 47, x: 124, y: 86 },       // the far south of the Shingle
  { mob: 'fm_the_smudge', level: 48, x: 4, y: 40 },        // the Reach's far west edge
];
// the Drafted Hamlet's two places to walk (#7), the hub's bare post and map table (#2), the scriptorium's steps (#11)
export const HAMLET_SPOTS = [
  { id: 'fm_sketched_well', name: 'The Sketched Well', x: 22, y: 6, w: 6, h: 5 },
  { id: 'fm_outline_houses', name: 'The Outline Houses', x: 32, y: 12, w: 8, h: 7 },
];
export const HUB_SPOTS = [
  { id: 'fm_bare_post', name: 'The Bare Post', x: 72, y: 87, w: 5, h: 4 },
  { id: 'fm_map_table', name: "The Cartographers' Table", x: 61, y: 73, w: 7, h: 4 },
  { id: 'fm_salt_works', name: "Ada's Salt Works", x: 84, y: 84, w: 8, h: 6 },
];
export const SCRIPT_STEPS = { id: 'fm_scriptorium_steps', name: 'The Scriptorium Steps', x: 68, y: 18, w: 9, h: 4 };
// the escort (#8): Odile carries the chain from the Reach's south edge up to the north mark
export const ESCORT = { from: [44, 70], to: [30, 39] };
// the hamlet's sketched houses (outline until inked, then whitewash and slate): [x, y] of the 3 x 3 footprint's centre
export const SKETCH_HOUSES = [[12, 14], [30, 8], [36, 16], [16, 24], [42, 24]];
// the Reach's outlined hills [x, y, s] and pines [x, y] (outline until inked)
export const SKETCH_HILLS = [[8, 62, 1.1], [40, 64, 1.0], [6, 80, 1.2], [44, 90, 0.9], [8, 46, 1.0], [44, 46, 1.1], [20, 30, 1.2], [44, 32, 0.9], [4, 18, 1.0], [46, 4, 0.9]];

export function build(db) {
  const LEG = { '.': 'sand', ',': 'tallgrass', g: 'grass', p: 'dirt', o: 'plaza', d: 'x1_drystone', '~': 'water', '-': 'shallow', m: 'moss' };
  const k = bigZone(W, H, { legend: LEG, floor: '.', seed: 20261201, db });
  const { ground, coll, kind } = k;
  // a prop's cell blocks but stays "floor" to the kit, so the wall dressing never plants a real pine on a sketched hill,
  // a sketched house or a mark (wall() below is for real rock: the scriptorium's shelf)
  const solid = (x, y) => { if (k.inb(x, y)) coll[y][x] = '#'; };
  const wall = (x, y) => { if (k.inb(x, y)) { coll[y][x] = '#'; kind[y][x] = 9; } };
  const prop = (t, x, y, extra = {}, block = true) => { k.decor.push({ t, x, y, ...extra }); if (block) solid(x, y); };
  const put = (t, x, y, extra = {}, force = false) => { if (!k.put(t, x, y, extra, force)) throw new Error(`far_margin: ${t} at ${x},${y} does not fit`); };
  const areaOf = (x, y) => AREAS.find((a) => x >= a.x && y >= a.y && x < a.x + a.w && y < a.y + a.h) || null;

  // ---- the floor: the coast, a ragged margin on the west and south (the south opens only at the road), open to the
  // north edge (the map stops there; the blank sheet beyond is a prop), the sea along the east
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const m = 2 + 2 * vnoise(x, y, 8, 21);
    if (x >= m && y >= 1 && y <= H - 1 - m && x < shoreX(y) + 3) k.open(x, y);
  }
  for (let y = 90; y < H; y++) for (let x = GATE.x - 1; x <= GATE.x + GATE.w; x++) k.open(x, y, 'd');
  // the ground: salt (sand) on the pans and the shingle, sea lavender drifts, turf on the headland, pale paper-dirt in
  // the Reach and the hamlet (the drafted ground reads pale before the overlay), moss in the creek margins
  k.paint((x, y, ch, fl) => {
    if (!fl) return null;
    const a = areaOf(x, y);
    const id = a ? a.id : '';
    if (/^fm_(reach|hamlet)/.test(id)) return vnoise(x, y, 9, 33) > 0.6 ? ',' : 'p';
    if (/^fm_headland/.test(id)) return vnoise(x, y, 7, 5) > 0.45 ? 'g' : (vnoise(x, y, 9, 12) > 0.7 ? ',' : null);
    if (vnoise(x, y, 6, 5) > 0.58) return ',';
    if (vnoise(x, y, 9, 12) > 0.78) return 'm';
    return null;
  });
  // the sea: deep past the shingle, a band of shallows at its edge (both block)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = shoreX(y);
    if (x > sx + 3) { ground[y][x] = '~'; coll[y][x] = '~'; kind[y][x] = 4; }
    else if (x > sx) { ground[y][x] = '-'; coll[y][x] = '~'; kind[y][x] = 4; }
  }
  // the tidal creeks across the pans (shallow, they block; the road and spurs ford them)
  for (const c of CREEKS) k.river(c, { width: 2, deep: '-', shallow: '-', bank: 'm' });

  // ---- the road with no name: from the south edge through Unmarked north to the scriptorium door; the two spurs
  const path = (pts) => k.road(pts, { ch: 'd', verge: 0 });
  path(ROAD); path(SPUR_W); path(SPUR_E);
  path([[60, 82], [52, 83]]); path([[84, 82], [88, 83]]);
  // fords where the road and the east spur cross the creeks (the river kit left them water)
  const fordAlong = (pts) => { for (let i = 0; i < pts.length - 1; i++) { const [ax, ay] = pts[i], [bx, by] = pts[i + 1]; const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 3); for (let s = 0; s <= n; s++) { const fx = ax + (bx - ax) * s / n, fy = ay + (by - ay) * s / n; for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) { const X = Math.floor(fx) + dx, Y = Math.floor(fy) + dy; if (k.inb(X, Y) && kind[Y][X] === 4 && X < shoreX(Y) - 1) { coll[Y][X] = '.'; kind[Y][X] = 2; ground[Y][X] = 'd'; } } } } };
  fordAlong(ROAD); fordAlong(SPUR_E);

  // ---- Unmarked: the flagged yard, whitewashed houses round it, the map table under its awning, the bare post
  for (let y = YARD.cy - YARD.ry - 1; y <= YARD.cy + YARD.ry + 1; y++) for (let x = YARD.cx - YARD.rx - 1; x <= YARD.cx + YARD.rx + 1; x++) {
    if (Math.hypot((x - YARD.cx) / YARD.rx, (y - YARD.cy) / YARD.ry) < 1) k.open(x, y, 'o');
  }
  put('inn', HUB.inn[0], HUB.inn[1]);                 // the Blank House
  put('item_shop', HUB.shop[0], HUB.shop[1]);         // Ada Salt's stall
  put('house_small', 56, 70); put('x1_cottage_b', 84, 70); put('house_small', 92, 74); put('x1_cottage_a', 60, 88); put('house_small', 94, 88);
  put('well', 77, 84); put('x1_sack_stack', 84, 87); put('x1_sack_stack', 66, 76);
  // the map table under its sailcloth awning (the table blocks its 3 x 2)
  prop('fm_map_table', HUB.table[0], HUB.table[1]);
  for (const [dx, dy] of [[-1, 0], [1, 0], [-1, -1], [0, -1], [1, -1]]) solid(HUB.table[0] + dx, HUB.table[1] + dy);
  prop('fm_board', HUB.board[0], HUB.board[1]);
  // the post with no sign (decision: no name on the road) and a salt boiling pan by Ada's
  prop('fm_bare_post', HUB.post[0], HUB.post[1]);
  for (const [x, y, w, h] of [[86, 86, 3, 2]]) k.decor.push({ t: 'fm_salt_boil', x, y, w, h });

  // ---- the Salt Pans: crust patches, the survey camp's stakes; the Reach: outlined hills, pines and stakes
  for (const [x, y, w, h] of [[52, 36, 8, 5], [64, 44, 7, 4], [56, 56, 6, 4], [80, 36, 9, 5], [94, 40, 6, 6], [86, 58, 8, 4], [98, 52, 5, 4], [70, 58, 5, 3]]) k.decor.push({ t: 'fm_saltpan', x, y, w, h });
  for (const [x, y, n, dx, dz] of [[46, 58, 6, 0, 2.0], [34, 44, 5, -2.2, 0], [20, 62, 5, 2.2, 0], [12, 40, 6, 0, 2.0], [74, 46, 4, 2.2, 0]]) k.decor.push({ t: 'fm_stakes', x, y, n, dx, dz });
  for (const [x, y, s] of SKETCH_HILLS) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) solid(x + dx, y + dy);
    k.decor.push({ t: 'fm_sketch_hill', x, y, s, area: areaOf(x, y).id });
  }
  // ---- the Drafted Hamlet: houses only sketched (3 x 3 each), a sketched well
  for (const [x, y] of SKETCH_HOUSES) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) solid(x + dx, y + dy);
    k.decor.push({ t: 'fm_sketch_house', x, y, area: 'fm_hamlet', ry: hash01(x, y, 3) < 0.5 ? 0 : 1 });
  }
  prop('fm_sketch_well', 25, 8, { area: 'fm_hamlet' });

  // ---- the Shingle: the wreck of the survey boats, a beached skiff; driftwood
  // solid: for rows y - 2 to y + 2, the first and last tile (from x) her ribs stand on, measured off the drawn hull
  // (propfix: it was always three tiles east to west, so a hero walked through both ends of her). A wreck that is moved,
  // turned or resized needs its row ranges again: qa/tests/propfix.test.mjs measures the model and says which tile is off
  for (const [x, y, ry, s, rows] of [
    [118, 58, 0.6, 1.2, [[1, 2], [-1, 2], [-2, 1], [-2, 1], [-2, -1]]],
    [122, 30, -0.4, 1.0, [null, [-2, 1], [-2, 2], [-1, 2], null]],
    [116, 84, 1.9, 0.9, [[-1, -1], [-1, 0], [-1, 1], [0, 1], [0, 1]]],
  ]) {
    prop('fm_wreck', x, y, { ry, s });
    rows.forEach((r, i) => { if (r) for (let dx = r[0]; dx <= r[1]; dx++) solid(x + dx, y + i - 2); });
  }

  // ---- the Last Headland: the scriptorium on its rock shelf (its walls block), the door in the south gable; past it
  // the map simply stops (the blank sheet runs off north of the zone, a prop)
  for (let y = 0; y <= 10; y++) for (let x = SCRIPTORIUM.x - 9; x <= SCRIPTORIUM.x + 9; x++) wall(x, y);
  for (let y = 11; y <= SCRIPT_DOOR.y; y++) for (let x = SCRIPTORIUM.x - 5; x <= SCRIPTORIUM.x + 5; x++) wall(x, y);
  k.open(SCRIPT_DOOR.x, SCRIPT_DOOR.y, 'd'); kind[SCRIPT_DOOR.y][SCRIPT_DOOR.x] = 2;
  k.decor.push({ t: 'fm_scriptorium', x: SCRIPTORIUM.x, y: SCRIPTORIUM.y });
  k.decor.push({ t: 'fm_edge', x: SCRIPTORIUM.x, y: 0 });
  // a far grey sea horizon east (the zone's own sea runs into it)
  k.decor.push({ t: 'fm_far_sea', x: W - 1, y: 48 });

  // ---- stones and wind-bent pines on the inked side, sea lavender; never on the road, in the yard or the hub's lanes
  for (const [x, y] of [[58, 22], [100, 16], [96, 34], [62, 64], [100, 62], [46, 30], [80, 30], [108, 44]]) put('x1_boulder_a', x, y);
  for (const [x, y] of [[66, 26], [98, 66]]) put('x1_menhir_a', x, y);

  // ---- the survey marks (each blocks its own cell; the use spot is the cell south of it) and their kite posts
  for (const m of MARKS) {
    prop('fm_mark', m.x, m.y, { mark: m.id, area: m.area });
    if (!k.isWalk(m.x, m.y + 1)) k.open(m.x, m.y + 1, 'p');
  }
  for (const [id, [x, y]] of Object.entries(KITE_POSTS)) prop('fm_kite_post', x, y - 1, { kite: id });

  // ---- lanterns (the post stands just north of the spot)
  const lanterns = [
    { id: 'fm_unmarked', name: 'Unmarked', x: HUB.lantern[0], y: HUB.lantern[1], post: [HUB.lantern[0], HUB.lantern[1] - 1] },
    { id: 'fm_salt_pans', name: 'The Salt Pans', x: 70, y: 48, post: [70, 47] },
    { id: 'fm_pencil_reach', name: 'The Pencil Reach', x: 28, y: 58, post: [28, 57] },
    { id: 'fm_shingle', name: 'The Shingle', x: 110, y: 52, post: [110, 51] },
    { id: 'fm_last_headland', name: 'The Last Headland', x: 78, y: 24, post: [78, 23] },
  ];
  for (const l of lanterns) { put('lamp_post', l.post[0], l.post[1], { state: 1 }, true); coll[l.post[1]][l.post[0]] = '#'; }

  // ---- reserve what must stay clear: camps, the hub's spots, marks and their use cells, the door's steps, the gate
  for (const c of CAMPS) k.reserve(c.x - 2, c.y - 2, c.x + 3, c.y + 3);
  for (const s of Object.values(HUB)) k.reserve(s[0] - 1, s[1] - 1, s[0] + 1, s[1] + 1);
  for (const m of MARKS) k.reserve(m.x - 2, m.y - 1, m.x + 2, m.y + 2);
  for (const [x, y] of Object.values(KITE_POSTS)) k.reserve(x - 1, y - 2, x + 1, y + 1);
  for (const n of NAMED_FOES) k.reserve(n.x - 2, n.y - 2, n.x + 2, n.y + 2);
  k.reserve(SCRIPT_STEPS.x, SCRIPT_STEPS.y, SCRIPT_STEPS.x + SCRIPT_STEPS.w - 1, SCRIPT_STEPS.y + SCRIPT_STEPS.h - 1);
  k.reserve(GATE.x - 2, 88, GATE.x + 3, H - 1);
  k.reserve(ESCORT.from[0] - 1, ESCORT.from[1] - 1, ESCORT.from[0] + 1, ESCORT.from[1] + 1);

  // ---- sketched pines in the Reach and the hamlet (live props: outline until inked); a few real pines on the inked
  // side and the headland (wind-bent, sparse); gorse
  const avoid = (x, y) => Math.hypot((x - YARD.cx) / (YARD.rx + 6), (y - YARD.cy) / (YARD.ry + 6)) < 1;
  for (let y = 3; y < H - 3; y += 4) for (let x = 3; x < W - 3; x += 4) {
    const X = x + Math.floor(hash01(x, y, 91) * 3), Y = y + Math.floor(hash01(x, y, 92) * 3);
    if (avoid(X, Y) || !k.free(X, Y, 2)) continue;
    const a = areaOf(X, Y);
    if (!a) continue;
    if (/^fm_(reach|hamlet)/.test(a.id)) { if (hash01(X, Y, 93) < 0.17) { k.reserve(X, Y, X, Y); prop('fm_sketch_tree', X, Y, { area: a.id }); } continue; }
    if (hash01(X, Y, 93) > (/^fm_headland/.test(a.id) ? 0.1 : 0.05)) continue;
    k.put(hash01(X, Y, 94) < 0.5 ? 'tree_pine' : 'x1_gorse_b', X, Y);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!k.free(x, y, 1)) continue;
    const a = areaOf(x, y);
    if (a && /^fm_(reach|hamlet)/.test(a.id)) continue;
    if (hash01(x, y, 64) < 0.02) k.overlay(['tuft_0', 'tuft_1', 'pebbles_0'][Math.floor(hash01(x, y, 65) * 3)], x, y);
  }
  // the walls: the west and south rims get a sparse line of real pines (deep canopy behind); never the sea, the north
  // edge (the map stops: no trees past the headland) or the gate throat
  k.dress({ line: 'tree_pine', deep: 'tree_pine', step: 2, deepStep: 3, skip: 0.45, lineR: 2 });
  for (let i = k.decor.length - 1; i >= 0; i--) {
    const o = k.decor[i];
    if (/^tree_|^x1_gorse/.test(o.t) && (o.y <= 2 || o.x >= shoreX(o.y) - 2 || (o.y >= 88 && Math.abs(o.x - GATE.x) <= 4) || (o.x >= 58 && o.x <= 86 && o.y <= 20))) { k.decor.splice(i, 1); continue; }
    // the drafted Reach and hamlet are only drawn: their rim's tree line is pencil too (a live fm_sketch_tree, inked to a
    // pine with the rest of its area), and the deep canopy behind it is left off (the map's blank edge shows there)
    const a = o.t === 'tree_pine' ? areaOf(o.x, o.y) : null;
    if (a && /^fm_(reach|hamlet)/.test(a.id)) { if (o.line) k.decor[i] = { t: 'fm_sketch_tree', x: o.x, y: o.y, area: a.id }; else k.decor.splice(i, 1); }
  }

  // ---- foes: a pack on each camp spot at its level, the Blank Surveyor alone; the board's named foes
  const spawns = [];
  for (const c of CAMPS) {
    const foes = CAMP_FOES[c.id];
    if (!foes) throw new Error(`far_margin: no foes for camp ${c.id}`);
    const pack = foes.length > 1 ? foes.length : 0;
    foes.forEach((mob, i) => spawns.push({ mob, level: c.level, x: c.x + PACK_AT[i][0], y: c.y + PACK_AT[i][1], wander: c.elite ? 0 : 1,
      respawn: c.elite ? 300 : 120, group: c.id, camp: c.id, ...(pack ? { pack } : {}) }));
  }
  for (const n of NAMED_FOES) spawns.push({ mob: n.mob, level: n.level, x: n.x, y: n.y, wander: 2, respawn: 180, group: `bounty_${n.mob}` });
  for (const s of spawns) if (!k.isWalk(s.x, s.y)) throw new Error(`far_margin: ${s.mob} at ${s.x},${s.y} is not walkable`);

  const npcs = [
    { npc: 'fm_odile', x: HUB.odile[0], y: HUB.odile[1], dir: 'down' },
    { npc: 'fm_vendor', x: HUB.vendor[0], y: HUB.vendor[1], dir: 'down' },
  ];
  const signs = [
    { id: 'fm_post_sign', x: HUB.post[0], y: HUB.post[1], text: 'A good post, planed and set deep, with two nail holes for a sign. There has never been a sign on it.' },
    { id: 'fm_board_sign', x: HUB.board[0], y: HUB.board[1], text: "ODILE FENN'S BOARD. SURVEY WORK. PAID ON THE NAIL. BRING YOUR OWN INK." },
    { id: 'fm_door_sign', x: SCRIPT_DOOR.x + 2, y: SCRIPT_DOOR.y + 1, text: 'The door is shut. Through the wood, very faintly, a pen is scratching.' },
  ];
  const area = (a, extra = {}) => ({ ...a, ...extra });
  return k.zone({
    id: 'far_margin', name: 'The Far Margin', music: 'high_moor', under: 'sand', style: 'salt', mounts: true,
    // the mock's palette (D:/LQOnline/stage4/stage4-mock.diff): the salt and the paper sit under the bloom threshold
    palette: { sand: '#a6a49a', tallgrass: '#686272', grass: '#5c6850', dirt: '#b8ae94', plaza: '#959389', x1_drystone: '#8a867c', moss: '#6a6e5c' },
    lighting: { tint: 'none', dark: 0 }, grade: { tint: 'rgba(200,210,235,0.08)', desat: 0.1 },
    levels: [45, 50], arrival: [...GATE.arrive],
    regions: [{ id: 'fm_unmarked', name: 'Unmarked', kind: 'town', x: 50, y: 66, w: 54, h: 30, levels: [45, 50], music: 'high_moor', lighting: { tint: 'none', dark: 0 }, under: 'sand' }],
    areas: [
      ...AREAS.map((a) => area(a, a.id === 'fm_unmarked' ? { safe: true } : {})),
      ...HAMLET_SPOTS.map((s) => ({ ...s, levels: [48, 48], banner: false })),
      ...HUB_SPOTS.map((s) => ({ ...s, levels: [46, 46], banner: false })),
      { ...SCRIPT_STEPS, levels: [49, 49], banner: false },
    ],
    lanterns, npcs, spawns, nodes: [], signs, hooks: [], secrets: [],
    camps: CAMPS.map((c) => ({ ...c })),
    marks: MARKS.map((m) => ({ ...m })),
    spots: { scriptoriumDoor: { ...SCRIPT_DOOR, out: [...SCRIPT_DOOR.out] }, bountyBoard: [...HUB.board], yard: { ...YARD }, table: [...HUB.table], post: [...HUB.post],
      escort: { from: [...ESCORT.from], to: [...ESCORT.to] }, kitePosts: Object.fromEntries(Object.entries(KITE_POSTS).map(([k2, v]) => [k2, [...v]])) },
    flavour: 'Past the last list the map is only pencil. Somebody is still drawing it.',
    joins: [
      { x: GATE.x, y: GATE.y, w: GATE.w, h: GATE.h, to: 'lampfall', tx: GATE.back[0], ty: GATE.back[1], dir: 'down' },
    ],
  });
}
