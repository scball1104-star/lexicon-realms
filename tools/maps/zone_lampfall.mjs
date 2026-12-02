// Lampfall (cap 45, stage 3, 2026-11-29; D:/LQOnline/stage3/BRIEF_cap45_lampfall.md sections 1 and 2, approved by Scott's
// 24 h default with all eleven recommended defaults): a high, cold moor past the Watchtower, levels 41 to 45. Its own
// outdoor zone, 144 x 96 tiles (the plan's 3.5 scale), a field you can ride, style `croft`, a late-dusk light floor.
//
//   south    Last Lamp: the hub. Dark granite crofts round a flagged yard, the beacon in the middle (seen from anywhere in
//            the zone), the Banked Fire (the inn), provisions, Ysolde Marr and her board, Fenn the kitemaster, the
//            hitching post (Brannoch's spot, the Elk lane's seller), the lantern. The road gate from the Watchtower's outer
//            yard (the High Moor, level 40) comes in at the south edge. East and west of it: the Hound Heath.
//   middle   The Lamp Road: the stone road up the ridge, lamp cairns beside it, tors, dusk hounds in the dark between.
//            The climb is carried by stone risers across the road and cut banks on its uphill side (the sim is flat).
//   west     Scraper's Cut: the Lampblack Mine's adit in a rock face, sacks of soot, the scrapers' camp.
//   east     The Unlisted Houses: a hamlet already gone dark, empty crofts round a cold hearth, the Unlisted.
//   north    The Ridge: the top of the road, the Snuffer (the level 44 elite) between two lamps, the view over to the
//            next ridge and its one cold blue light. The breadcrumb out.
//
// The lamp rule (src/sim/lamps.js; decision 2): zone.lamps are the cairns. A lit lamp keeps plain foes out of its ring
// (they do not notice a hero inside it and stop at the rim), foes see 1.5 times as far in the dark, a relight holds 5
// minutes then gutters over 30 s, the state is shared by everyone in the zone, the hub's lamps never gutter, and the
// Unlisted put out the lamps they pass. No camp stands inside a ring (build_world.mjs checks); the lanterns may.
// Code-built props (cairns, beacon, tors, risers, banks, the adit, the far ridge, the hitching post, the board, the
// cold hearth) are decor ids lf_*, drawn by src/render3d/lampfall3d.js (lazy, the way terrace3d.js loads). Deterministic.
// Every name is a draft.
import { bigZone } from './bigzone_kit.mjs';
import { hash01, vnoise } from './kit.mjs';

export const W = 144, H = 96;
/** The zone's level gate (decision 4): the road gate in the Watchtower's outer yard and the kites check it. */
export const LAMPFALL_MIN_LEVEL = 40;
// the road gate from the High Moor: its cells on this side (the south edge), where a hero lands coming in, and where
// they land on the moor going back (the moor's gate: world tiles 149..150, 0; zone_moor.mjs LAMPFALL_GATE)
export const GATE = { x: 71, y: 95, w: 2, h: 1, arrive: [71, 92], back: [149, 4] };
// cap 50 stage 4 (lane s4zone, D:/LQOnline/stage4/BRIEF_cap50_far_margin.md decision 4): the road over the Ridge's north rim
// down to the Far Margin, a level 45 join (tools/maps/zone_far_margin.mjs GATE); a hero coming back lands at `back`
export const MARGIN_ROAD = { x: 71, y: 0, w: 2, h: 1, arrive: [71, 92], back: [71, 3], minLevel: 45 };
// the Lampblack Mine's adit in the rock face at Scraper's Cut; the walkable cell in front of it
export const MINE_DOOR = { x: 22, y: 40, w: 1, h: 1, out: [22, 42], dir: 'up' };
// Last Lamp: the flagged yard (an ellipse) round the beacon, and the hub's named spots (tiles)
export const YARD = { cx: 72, cy: 80, rx: 12, ry: 8 };
export const HUB = {
  beacon: [72, 79], lantern: [66, 85], board: [79, 75], ysolde: [81, 76], kitemaster: [62, 76], land: [62, 77],
  inn: [50, 82], innkeeper: [54, 84], shop: [88, 80], vendor: [91, 82],
  // the hitching post at the yard's east gate (lane s3elk's Brannoch, the Elk seller, stands below it: mounts.js)
  hitch: [84, 84], brannoch: [85, 86], elk: [88, 86],
};
// the lamp cairns: id, tile, ring radius (tiles), hub (never gutters), start (lit or dark when the world starts)
const L = (id, x, y, start = 'dark', extra = {}) => ({ id, x, y, r: 5, start, ...extra });
export const LAMPS = [
  // Last Lamp: the beacon and the two gate lamps (hub: they never gutter)
  L('lf_lamp_beacon', 72, 79, 'lit', { hub: true, r: 8 }), L('lf_lamp_south_gate', 69, 91, 'lit', { hub: true }), L('lf_lamp_north_gate', 74, 71, 'lit', { hub: true }),
  // the Lamp Road, south to north (the first three are lit when the world starts; quest #2 relights the rest)
  L('lf_lamp_road_1', 68, 64, 'lit'), L('lf_lamp_road_2', 61, 55, 'lit'), L('lf_lamp_road_3', 59, 46, 'lit'), L('lf_lamp_road_4', 72, 38),
  L('lf_lamp_road_5', 78, 30), L('lf_lamp_road_6', 82, 22), L('lf_lamp_road_7', 74, 15), L('lf_lamp_road_8', 69, 7),
  // the spur west to Scraper's Cut
  L('lf_lamp_cut_1', 50, 43, 'lit'), L('lf_lamp_cut_2', 39, 47), L('lf_lamp_cut_3', 30, 42),
  // the spur east to the Unlisted Houses, and the hamlet's own (dark: it went dark first)
  L('lf_lamp_east_1', 86, 39, 'lit'), L('lf_lamp_east_2', 100, 49), L('lf_lamp_hamlet_1', 110, 53), L('lf_lamp_hamlet_2', 124, 50), L('lf_lamp_hamlet_3', 118, 38),
  // the Hound Heath either side of Last Lamp
  L('lf_lamp_heath_w', 34, 76, 'lit'), L('lf_lamp_heath_e', 110, 77, 'lit'),
  // the Ridge: the Snuffer's two, and one each end
  L('lf_lamp_snuffer_w', 54, 13), L('lf_lamp_snuffer_e', 64, 18), L('lf_lamp_ridge_w', 38, 9), L('lf_lamp_ridge_e', 106, 10),
];
/** The Lamp Road's lamps (quest #2 counts relights of these, the escort #8 walks past them). */
export const ROAD_LAMPS = LAMPS.filter((l) => /^lf_lamp_road_/.test(l.id)).map((l) => l.id);
// the road's line (tile corners), south to north, and the two spurs
export const ROAD = [[72, 89], [72, 72], [70, 64], [64, 56], [62, 47], [67, 39], [75, 32], [80, 25], [78, 17], [73, 10], [72, 3]];
export const SPUR_W = [[62, 47], [54, 45], [44, 45], [34, 45], [26, 44], [22, 42]];
export const SPUR_E = [[67, 39], [78, 41], [90, 43], [102, 47], [114, 47]];
// the stone risers across the road (the climb's read) and the cut banks on its uphill side: [x, y, dir, len]
export const RISERS = [[71, 68], [67, 60], [63, 51], [64, 43], [71, 35], [78, 28], [80, 21], [76, 13], [72, 6]];
// camp spots: 8 to 12 tiles apart, a level each, every one in the dark (6+ tiles from every lamp's ring rim is not
// needed: 2 past the rim, so a pull starts outside the light). CAMP_FOES fills them.
export const CAMPS = [
  // the Hound Heath (41)
  { id: 'lf_camp_hw_a', x: 24, y: 70, level: 41, area: 'lf_hound_heath_w' },
  { id: 'lf_camp_hw_b', x: 42, y: 84, level: 41, area: 'lf_hound_heath_w' },
  { id: 'lf_camp_hw_c', x: 20, y: 86, level: 41, area: 'lf_hound_heath_w' },
  { id: 'lf_camp_he_a', x: 102, y: 86, level: 41, area: 'lf_hound_heath_e' },
  { id: 'lf_camp_he_b', x: 122, y: 70, level: 41, area: 'lf_hound_heath_e' },
  { id: 'lf_camp_he_c', x: 126, y: 86, level: 41, area: 'lf_hound_heath_e' },
  // the Lamp Road (41 to 43): hounds in the dark between the lamps
  { id: 'lf_camp_rd_a', x: 78, y: 60, level: 41, area: 'lf_lamp_road' },
  { id: 'lf_camp_rd_b', x: 52, y: 60, level: 42, area: 'lf_lamp_road' },
  { id: 'lf_camp_rd_c', x: 76, y: 46, level: 42, area: 'lf_lamp_road' },
  { id: 'lf_camp_rd_d', x: 50, y: 34, level: 42, area: 'lf_lamp_road' },
  { id: 'lf_camp_rd_e', x: 91, y: 30, level: 43, area: 'lf_lamp_road' },
  { id: 'lf_camp_rd_f', x: 64, y: 26, level: 43, area: 'lf_lamp_road' },
  // Scraper's Cut (42 to 43): the couriers' hired scrapers
  { id: 'lf_camp_sc_a', x: 34, y: 56, level: 42, area: 'lf_scrapers_cut' },
  { id: 'lf_camp_sc_b', x: 14, y: 54, level: 42, area: 'lf_scrapers_cut' },
  { id: 'lf_camp_sc_c', x: 12, y: 30, level: 43, area: 'lf_scrapers_cut' },
  { id: 'lf_camp_sc_d', x: 34, y: 32, level: 43, area: 'lf_scrapers_cut' },
  { id: 'lf_camp_sc_e', x: 46, y: 54, level: 43, area: 'lf_scrapers_cut' },
  // the Unlisted Houses (42 to 43)
  { id: 'lf_camp_uh_a', x: 104, y: 58, level: 42, area: 'lf_unlisted_houses' },
  { id: 'lf_camp_uh_b', x: 130, y: 58, level: 42, area: 'lf_unlisted_houses' },
  { id: 'lf_camp_uh_c', x: 130, y: 40, level: 43, area: 'lf_unlisted_houses' },
  { id: 'lf_camp_uh_d', x: 108, y: 32, level: 43, area: 'lf_unlisted_houses' },
  // the Ridge (44)
  { id: 'lf_camp_rg_a', x: 30, y: 18, level: 44, area: 'lf_the_ridge' },
  { id: 'lf_camp_rg_b', x: 44, y: 22, level: 44, area: 'lf_the_ridge' },
  { id: 'lf_camp_rg_c', x: 92, y: 14, level: 44, area: 'lf_the_ridge' },
  { id: 'lf_camp_rg_d', x: 118, y: 18, level: 44, area: 'lf_the_ridge' },
  { id: 'lf_camp_rg_e', x: 86, y: 5, level: 44, area: 'lf_the_ridge' },
  { id: 'lf_camp_rg_elite', x: 59, y: 15, level: 44, area: 'lf_the_ridge', elite: true },
];
// the foes on each camp spot (src/data/lampfall_foes.js has the templates): a pack of 2 or 3, the Snuffer alone
export const CAMP_FOES = {
  lf_camp_hw_a: ['lf_dusk_hound', 'lf_dusk_hound'], lf_camp_hw_b: ['lf_dusk_hound', 'lf_dusk_hound'], lf_camp_hw_c: ['lf_dusk_hound', 'lf_dusk_hound', 'lf_dusk_hound'],
  lf_camp_he_a: ['lf_dusk_hound', 'lf_dusk_hound'], lf_camp_he_b: ['lf_dusk_hound', 'lf_dusk_hound', 'lf_dusk_hound'], lf_camp_he_c: ['lf_dusk_hound', 'lf_dusk_hound'],
  lf_camp_rd_a: ['lf_dusk_hound', 'lf_dusk_hound'], lf_camp_rd_b: ['lf_dusk_hound', 'lf_dusk_hound', 'lf_dusk_hound'], lf_camp_rd_c: ['lf_dusk_hound', 'lf_dusk_hound'],
  lf_camp_rd_d: ['lf_dusk_hound', 'lf_unlisted'], lf_camp_rd_e: ['lf_dusk_hound', 'lf_dusk_hound', 'lf_dusk_hound'], lf_camp_rd_f: ['lf_dusk_hound', 'lf_unlisted'],
  lf_camp_sc_a: ['lf_scraper', 'lf_scraper'], lf_camp_sc_b: ['lf_scraper', 'lf_soot_thrower'], lf_camp_sc_c: ['lf_scraper', 'lf_scraper', 'lf_soot_thrower'],
  lf_camp_sc_d: ['lf_scraper', 'lf_soot_thrower'], lf_camp_sc_e: ['lf_scraper', 'lf_scraper'],
  lf_camp_uh_a: ['lf_unlisted', 'lf_unlisted'], lf_camp_uh_b: ['lf_unlisted', 'lf_dusk_hound'], lf_camp_uh_c: ['lf_unlisted', 'lf_unlisted'], lf_camp_uh_d: ['lf_unlisted', 'lf_unlisted'],
  lf_camp_rg_a: ['lf_dusk_hound', 'lf_dusk_hound', 'lf_dusk_hound'], lf_camp_rg_b: ['lf_unlisted', 'lf_scraper'], lf_camp_rg_c: ['lf_scraper', 'lf_soot_thrower'],
  lf_camp_rg_d: ['lf_dusk_hound', 'lf_dusk_hound'], lf_camp_rg_e: ['lf_unlisted', 'lf_unlisted'],
  lf_camp_rg_elite: ['lf_the_snuffer'],
};
const PACK_AT = [[0, 0], [2, 1], [-1, 2]];
// the Unlisted who drift between the lamps (patrols on the zone's own tiles): each walks past lamps and snuffs them
export const DRIFTERS = [
  { id: 'lf_drift_road', level: 42, mode: 'pingpong', route: [[70, 39], [76, 32], [79, 26], [81, 23]] },
  { id: 'lf_drift_east', level: 42, mode: 'pingpong', route: [[87, 40], [95, 45], [101, 48]] },
  { id: 'lf_drift_hamlet', level: 43, mode: 'loop', route: [[109, 52], [123, 51], [119, 39], [111, 45]] },
  { id: 'lf_drift_cut', level: 43, mode: 'pingpong', route: [[40, 46], [31, 43]] },
];
// the board's named foes (src/data/lampfall_quests.js LF_BOARD): one fixed spot each, 6+ tiles from every camp
export const NAMED_FOES = [
  { mob: 'lf_old_smoke', level: 42, x: 12, y: 74 },        // the Hound Heath's far west
  { mob: 'lf_wick_annet', level: 43, x: 136, y: 48 },     // past the Unlisted Houses
];
// quest gather spots: guttered lamps scraped clean at Scraper's Cut (#4), the scrapers' tally on their table (#7)
export const SCRAPED_LAMPS = [[18, 50], [30, 52], [40, 58], [10, 40], [26, 30], [42, 30]];
export const TALLY_TABLE = [38, 38];
// the Unlisted Houses' three places to walk (#5), and the ridge top over the next ridge (#12)
export const HAMLET_MARKS = [
  { id: 'lf_cold_hearth', name: 'The Cold Hearth', x: 113, y: 43, w: 7, h: 6 },
  { id: 'lf_empty_crofts', name: 'The Empty Crofts', x: 124, y: 41, w: 8, h: 7 },
  { id: 'lf_list_stone', name: 'The List Stone', x: 112, y: 56, w: 6, h: 5 },
];
export const RIDGE_TOP = { id: 'lf_ridge_top', name: 'The Ridge Top', x: 66, y: 1, w: 12, h: 6 };
// the escort (#8): Ysolde from the north gate up the road to the fourth lamp
export const ESCORT = { from: [74, 69], to: [68, 39] };

export function build(db) {
  const LEG = { '.': 'x1_heath', ',': 'x1_moor_turf', ':': 'dirt', o: 'plaza', d: 'x1_drystone', b: 'x1_bracken', p: 'x1_peat' };
  const k = bigZone(W, H, { legend: LEG, floor: '.', seed: 20261129, db });
  const { ground, coll, kind } = k;
  const drop = (pred) => { for (let i = k.decor.length - 1; i >= 0; i--) if (pred(k.decor[i])) k.decor.splice(i, 1); };
  const solid = (x, y) => { if (k.inb(x, y)) coll[y][x] = '#'; };
  const prop = (t, x, y, extra = {}, block = true) => { k.decor.push({ t, x, y, ...extra }); if (block) solid(x, y); };
  const put = (t, x, y, extra = {}, force = false) => { if (!k.put(t, x, y, extra, force)) throw new Error(`lampfall: ${t} at ${x},${y} does not fit`); };

  // ---- the floor: the highland, a ragged margin of rock and the last pines; the south foot opens only at the gate
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const m = 3 + 3 * vnoise(x, y, 8, 21);
    if (x >= m && x <= W - 1 - m && y >= Math.min(m, 1) && y <= H - 1 - m) k.open(x, y);
  }
  for (let y = 90; y < H; y++) for (let x = GATE.x - 1; x <= GATE.x + GATE.w; x++) k.open(x, y, 'd');
  // heather gone brown, peat, bracken drifts; the Ridge is barer (more turf and rock)
  k.paint((x, y, ch, fl) => {
    if (!fl) return null;
    if (vnoise(x, y, 7, 5) > (y < 24 ? 0.5 : 0.62)) return ',';
    if (vnoise(x, y, 9, 12) > 0.72) return 'p';
    if (vnoise(x, y, 11, 17) > 0.8 && y > 24) return 'b';
    return null;
  });

  // ---- the Lamp Road, north from the hub over the ridge, and its two spurs; the hub's lanes
  const path = (pts) => k.road(pts, { ch: 'd', verge: 0 });
  path(ROAD); path(SPUR_W); path(SPUR_E);
  path([[GATE.x + 1, 95], [GATE.x + 1, 89]]);
  // cap 50: the road on over the Ridge's north rim to the Far Margin (the top rows open only here)
  for (let y = 0; y <= 3; y++) for (let x = MARGIN_ROAD.x; x < MARGIN_ROAD.x + MARGIN_ROAD.w; x++) k.open(x, y, 'd');
  path([[61, 82], [52, 84]]); path([[83, 82], [90, 82]]);
  // the climb: a stone riser across the road every 8 or 9 tiles, a cut bank on the uphill (north) side either end
  for (const [x, y] of RISERS) {
    k.decor.push({ t: 'lf_riser', x, y });
    for (const dx of [-3, 3]) if (k.isWalk(x + dx, y - 1) && ground[y - 1][x + dx] !== 'd') prop('lf_bank', x + dx, y - 1, { s: 1 + hash01(x, y, 7) * 0.5 });
  }

  // ---- Last Lamp: the flagged yard round the beacon, crofts round it, the people's spots
  for (let y = YARD.cy - YARD.ry - 1; y <= YARD.cy + YARD.ry + 1; y++) for (let x = YARD.cx - YARD.rx - 1; x <= YARD.cx + YARD.rx + 1; x++) {
    if (Math.hypot((x - YARD.cx) / YARD.rx, (y - YARD.cy) / YARD.ry) < 1) k.open(x, y, 'o');
  }
  prop('lf_beacon', HUB.beacon[0], HUB.beacon[1]);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) solid(HUB.beacon[0] + dx, HUB.beacon[1] + dy);
  put('inn', HUB.inn[0], HUB.inn[1]);                 // the Banked Fire: x 50..57, door (54, 82)
  put('item_shop', HUB.shop[0], HUB.shop[1]);         // provisions: x 88..92, door (91, 80)
  put('x1_turf_hut', 56, 72); put('x1_cottage_b', 86, 72); put('house_small', 44, 80); put('x1_turf_hut', 96, 84); put('x1_turf_hut', 60, 89);
  put('x1_sack_stack', 64, 73); put('barrel', 80, 86); put('well', 77, 84); put('x1_hearth', 66, 76);
  prop('lf_board', HUB.board[0], HUB.board[1]);
  // the hitching post (three cells, a rail): lane s3elk's Brannoch stands below it with the Elk
  for (let dx = 0; dx < 3; dx++) solid(HUB.hitch[0] + dx, HUB.hitch[1]);
  k.decor.push({ t: 'lf_hitch', x: HUB.hitch[0], y: HUB.hitch[1], len: 3 });
  put('signboard', 74, 89);

  // ---- Scraper's Cut: the mine's adit in a rock face (the face north of it), sacks of soot, the scrapers' tents
  for (let x = MINE_DOOR.x - 6; x <= MINE_DOOR.x + 6; x++) for (let y = MINE_DOOR.y - 5; y <= MINE_DOOR.y; y++) { coll[y][x] = '#'; kind[y][x] = 9; }
  k.open(MINE_DOOR.x, MINE_DOOR.y, 'd');
  k.decor.push({ t: 'lf_mine_door', x: MINE_DOOR.x, y: MINE_DOOR.y });
  for (const [x, y, s] of [[16, 37, 1.5], [28, 37, 1.4], [19, 35, 1.2], [25, 35, 1.3], [13, 39, 1.1], [31, 39, 1.0]]) k.decor.push({ t: 'lf_tor', x, y, s });
  for (const [x, y] of [[26, 41], [18, 42], [36, 50], [14, 48], [44, 56]]) put('x1_sack_stack', x, y);
  for (const [x, y] of [[32, 36], [20, 56]]) k.decor.push({ t: 'lf_tent', x, y });
  prop('lf_table', TALLY_TABLE[0], TALLY_TABLE[1] - 1);
  for (const [x, y] of [[24, 48], [40, 52]]) prop('lf_soot_heap', x, y);

  // ---- the Unlisted Houses: empty crofts round a cold hearth, the list stone with its names gone
  for (const [t, x, y] of [['x1_turf_hut', 108, 42], ['x1_turf_hut', 126, 44], ['x1_cottage_b', 122, 56], ['x1_turf_hut', 132, 50]]) put(t, x, y);
  prop('lf_cold_hearth', 116, 46);
  prop('lf_list_stone', 115, 58);

  // ---- tors and stones on the heath and the Ridge
  for (const [x, y, s] of [[34, 24, 1.4], [92, 26, 1.6], [104, 20, 1.2], [26, 62, 1.1], [124, 64, 1.5], [46, 14, 1.3], [96, 4, 1.0], [16, 80, 1.2], [128, 80, 1.0],
    [56, 30, 1.2], [88, 52, 1.3], [48, 66, 1.0], [100, 64, 1.1], [130, 26, 1.4], [16, 22, 1.3], [80, 8, 1.1]]) prop('lf_tor', x, y, { s });
  for (const [x, y] of [[40, 26], [58, 38], [86, 48], [61, 22], [52, 70], [92, 62], [40, 40], [120, 30]]) put('x1_boulder_a', x, y);
  for (const [x, y] of [[44, 36], [94, 36]]) put('x1_cairn_moor', x, y);
  for (const [x, y] of [[57, 41], [83, 35]]) put('x1_menhir_a', x, y);
  k.decor.push({ t: 'lf_far_ridge', x: 72, y: 0 });

  // ---- the lamp cairns (each blocks its own cell; the ring is the rule's, drawn by lampfall3d.js)
  for (const l of LAMPS) {
    if (l.id === 'lf_lamp_beacon') continue;            // the beacon is its own prop
    prop('lf_lamp', l.x, l.y, { lamp: l.id, hub: l.hub ? 1 : 0 });
    if (ground[l.y][l.x] === 'd') ground[l.y][l.x] = '.';
  }

  // ---- lanterns (the post stands just north of the spot)
  const lanterns = [
    { id: 'lf_last_lamp', name: 'Last Lamp', x: HUB.lantern[0], y: HUB.lantern[1], post: [HUB.lantern[0], HUB.lantern[1] - 1] },
    { id: 'lf_lamp_road', name: 'The Lamp Road', x: 64, y: 49, post: [64, 48] },
    { id: 'lf_scrapers_cut', name: "Scraper's Cut", x: 28, y: 48, post: [28, 47] },
    { id: 'lf_unlisted_houses', name: 'The Unlisted Houses', x: 104, y: 46, post: [104, 45] },
    { id: 'lf_the_ridge', name: 'The Ridge', x: 76, y: 20, post: [76, 19] },
  ];
  for (const l of lanterns) { put('lamp_post', l.post[0], l.post[1], { state: 1 }, true); coll[l.post[1]][l.post[0]] = '#'; }

  // ---- gather spots: the nearest free walkable cell to each, kept clear
  const spotNear = (lx, ly, what) => {
    for (let r = 0; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) === r && k.free(lx + dx, ly + dy, 0)) { k.reserve(lx + dx, ly + dy, lx + dx, ly + dy); return [lx + dx, ly + dy]; }
    }
    throw new Error(`lampfall: no free cell for ${what} near ${lx},${ly}`);
  };
  const scraped = SCRAPED_LAMPS.map(([x, y]) => spotNear(x, y, 'a scraped lamp'));
  const tally = spotNear(TALLY_TABLE[0], TALLY_TABLE[1], 'the tally');
  for (const c of CAMPS) k.reserve(c.x - 2, c.y - 2, c.x + 3, c.y + 3);
  for (const s of Object.values(HUB)) k.reserve(s[0] - 1, s[1] - 1, s[0] + 1, s[1] + 1);
  for (const l of LAMPS) k.reserve(l.x - 1, l.y - 1, l.x + 1, l.y + 1);
  k.reserve(MINE_DOOR.x - 2, MINE_DOOR.y, MINE_DOOR.x + 2, MINE_DOOR.y + 3);
  k.reserve(GATE.x - 2, 88, GATE.x + 3, H - 1);

  // ---- the last pines and gorse, sparse; never on the road, in the yard or round the beacon
  const avoid = (x, y) => Math.hypot((x - YARD.cx) / (YARD.rx + 5), (y - YARD.cy) / (YARD.ry + 5)) < 1;
  for (let y = 3; y < H - 3; y += 4) for (let x = 3; x < W - 3; x += 4) {
    const X = x + Math.floor(hash01(x, y, 91) * 3), Y = y + Math.floor(hash01(x, y, 92) * 3);
    if (avoid(X, Y) || !k.free(X, Y, 2) || hash01(X, Y, 93) > (Y < 24 ? 0.06 : 0.14)) continue;
    k.put(hash01(X, Y, 94) < 0.6 ? 'tree_pine' : 'x1_gorse_b', X, Y);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!k.free(x, y, 1)) continue;
    const r = hash01(x, y, 64);
    if (r < 0.02) k.overlay(['tuft_0', 'tuft_1', 'pebbles_0'][Math.floor(hash01(x, y, 65) * 3)], x, y);
  }
  k.dress({ line: 'tree_pine', deep: 'tree_pine', step: 2, deepStep: 3, skip: 0.4, lineR: 2 });
  // the Ridge's north rim stays open to the view (no trees past the road's top), the gate throat clear
  drop((o) => /^tree_|^x1_gorse/.test(o.t) && ((o.y <= 3 && o.x >= 50 && o.x <= 94) || (o.y >= 88 && Math.abs(o.x - GATE.x) <= 4)));

  // ---- foes: a pack on each camp spot at its level, the Snuffer alone between its two lamps; the drifters; the board's
  const spawns = [];
  for (const c of CAMPS) {
    const foes = CAMP_FOES[c.id];
    if (!foes) throw new Error(`lampfall: no foes for camp ${c.id}`);
    const pack = foes.length > 1 ? foes.length : 0;
    foes.forEach((mob, i) => spawns.push({ mob, level: c.level, x: c.x + PACK_AT[i][0], y: c.y + PACK_AT[i][1], wander: c.elite ? 0 : 1,
      respawn: c.elite ? 300 : 120, group: c.id, camp: c.id, ...(pack ? { pack } : {}) }));
  }
  for (const d of DRIFTERS) spawns.push({ mob: 'lf_unlisted', level: d.level, x: d.route[0][0], y: d.route[0][1], wander: 0, respawn: 120, group: d.id,
    patrol: { id: d.id, mode: d.mode, route: d.route.map((p) => [...p]), slot: 0 } });
  for (const n of NAMED_FOES) spawns.push({ mob: n.mob, level: n.level, x: n.x, y: n.y, wander: 2, respawn: 180, group: `bounty_${n.mob}` });
  const nodes = [
    ...scraped.map(([x, y], i) => ({ id: `lf_scraped_${i + 1}`, item: 'lf_scraped_lamp', x, y, respawn: 30, name: 'Scraped Lamp', sprite: 'lf_scraped_lamp' })),
    { id: 'lf_tally_1', item: 'lf_scrapers_tally', x: tally[0], y: tally[1], respawn: 20, name: "The Scrapers' Tally", sprite: 'lf_tally' },
  ];
  const npcs = [
    { npc: 'lf_ysolde', x: HUB.ysolde[0], y: HUB.ysolde[1], dir: 'down' },
    { npc: 'lf_vendor', x: HUB.vendor[0], y: HUB.vendor[1], dir: 'down' },
  ];
  const signs = [
    { id: 'lf_gate_sign', x: 74, y: 89, text: 'LAST LAMP. KEEP TO THE LIGHT. IF A LAMP IS OUT, LIGHT IT. IF YOU CANNOT LIGHT IT, RUN TO THE NEXT.' },
    { id: 'lf_board_sign', x: HUB.board[0], y: HUB.board[1], text: "YSOLDE MARR'S BOARD. WORK FOR ANYONE WHO CARRIES A LIGHT." },
    { id: 'lf_list_sign', x: 115, y: 58, text: 'A stone with names cut in it, every one scraped flat. Somebody sold this hamlet off the list.' },
  ];
  const area = (id, name, x, y, w, h, levels, extra = {}) => ({ id, name, x, y, w, h, levels, ...extra });
  const areas = [
    area('lf_last_lamp', 'Last Lamp', 50, 66, 46, 30, [40, 45], { safe: true }),
    area('lf_hound_heath_w', 'The Hound Heath', 0, 64, 50, 32, [41, 41]),
    area('lf_hound_heath_e', 'The Hound Heath', 96, 64, 48, 32, [41, 41]),
    area('lf_lamp_road', 'The Lamp Road', 48, 24, 46, 42, [41, 43]),
    area('lf_scrapers_cut', "Scraper's Cut", 0, 24, 48, 40, [42, 43]),
    area('lf_unlisted_houses', 'The Unlisted Houses', 94, 24, 50, 40, [42, 43]),
    area('lf_the_ridge', 'The Ridge', 0, 0, 144, 24, [44, 45]),
  ];
  return k.zone({
    id: 'lampfall', name: 'Lampfall', music: 'high_moor', under: 'x1_heath', style: 'croft', mounts: true,
    palette: { x1_heath: '#4a4638', x1_moor_turf: '#4c5238', dirt: '#544a3a', plaza: '#62646a', x1_drystone: '#74746e', x1_bracken: '#54442c', x1_peat: '#302c26' },
    lighting: { tint: 'none', dark: 0.12 }, grade: { tint: 'rgba(70,80,120,0.10)', desat: 0.12 },
    // decision 5: never brighter than dusk, whatever the world clock says (src/data/lampfall.js duskTod)
    duskFloor: { from: 0.77, to: 0.83 },
    levels: [40, 45], arrival: [...GATE.arrive],
    regions: [{ id: 'lf_last_lamp', name: 'Last Lamp', kind: 'town', x: 50, y: 66, w: 46, h: 30, levels: [40, 45], music: 'high_moor', lighting: { tint: 'none', dark: 0.12 }, under: 'x1_heath' }],
    areas: [...areas, ...HAMLET_MARKS.map((m) => ({ ...m, levels: [42, 42], banner: false })), { ...RIDGE_TOP, levels: [45, 45], banner: false }],
    lanterns, npcs, spawns, nodes, signs, hooks: [], secrets: [],
    camps: CAMPS.map((c) => ({ ...c })),
    lamps: LAMPS.map((l) => ({ ...l })),
    spots: { mineDoor: { ...MINE_DOOR, out: [...MINE_DOOR.out] }, bountyBoard: [...HUB.board], yard: { ...YARD }, beacon: [...HUB.beacon], hitch: [...HUB.hitch], brannoch: [...HUB.brannoch] },
    flavour: 'The lamps go out one by one. Somebody is collecting the dark.',
    joins: [
      { x: GATE.x, y: GATE.y, w: GATE.w, h: GATE.h, to: 'world', tx: GATE.back[0], ty: GATE.back[1], dir: 'down' },
      // cap 50 stage 4: the road over the Ridge to the Far Margin, open to a hero of level 45
      { x: MARGIN_ROAD.x, y: MARGIN_ROAD.y, w: MARGIN_ROAD.w, h: MARGIN_ROAD.h, to: 'far_margin', tx: MARGIN_ROAD.arrive[0], ty: MARGIN_ROAD.arrive[1], dir: 'up', minLevel: MARGIN_ROAD.minLevel },
    ],
  });
}
