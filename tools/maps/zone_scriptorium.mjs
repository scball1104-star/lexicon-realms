// The List-Writer's Scriptorium (dungeon, levels 47 to 50; cap 50 stage 4, 2026-12-01; D:/LQOnline/stage4/
// BRIEF_cap50_far_margin.md section 2, Scott's 24 h default applied 2026-12-01 21:33 ET with every recommended default).
// The capstone dungeon on the Last Headland of the Far Margin: a tall cold hall of writing where every list you were
// ever on was copied. Three bosses, Barrow Deep Halls / Sealed Stacks sized. Its door is in the scriptorium's south
// gable (src/data/dungeons.js scriptorium.door.zone 'far_margin', lane s4zone's SCRIPT_DOOR), so its exit goes back there.
//
//   The Porter's Lodge  x 32..51, y 70..80   the arrival, the inside lantern, ledger cases, the porter's lantern and
//                                            stool, a board of names; no foes (the way out is behind it)
//   (hall)              x 39..44, y 62..70   north into the Copy Hall
//   The Copy Hall       x  8..75, y 32..61   a long nave: rows of slanted copy desks, each with an ink pot and one
//                                            candle, ledger cases to the roof along both side walls, pages hung to dry
//                                            overhead and loose on the floor. The Copyists and the Loose Leaves.
//                                            East end, open floor: the Rubricator (boss 1, ruled lines and a grid).
//                                            West end, open floor: the Fair Copy (boss 2) and its copy desk.
//   (hall)              x 39..44, y 24..32   north into the Writing Room; two Ledger Wardens
//   The Writing Room    x 22..61, y  4..24   the dais of three steps and the great desk; the Hand at the Desk (boss
//                                            3); the list it writes pours off the desk and across the floor; two
//                                            ink-well pads (a lone hero blots their own line); the chest
//
// The ledger cases are the live `library` bookcase (zone.style 'library': the map's x1_blank_slab is a bookcase in 3D,
// src/render/dungeon_plan.js builds no wall on it); their cells are solid in the collision. Copy desks, the dais, the
// great desk and the hung pages are low or overhead props on walkable floor (the sim walks round nothing there), drawn
// by src/render3d/scriptorium3d.js (decor ids sc_*). Authored dg_* pieces (torches, candles) keep the stock dungeon
// dressing's coffins and bones out of a scriptorium. Generated into src/data/maps/scriptorium.js (tools/maps/
// build_world.mjs, or this file's own `--write`). All names are drafts.
import { carveDungeon, pack, boss } from './dungeon_kit.mjs';
import { DUNGEONS } from '../../src/data/dungeons.js';

export const W = 84, H = 84;
export const ROOMS = [
  { id: 'sc_porters_lodge', name: "The Porter's Lodge", x: 32, y: 70, w: 20, h: 11 },
  { id: 'sc_copy_hall', name: 'The Copy Hall', x: 8, y: 32, w: 68, h: 30 },
  { id: 'sc_writing_room', name: 'The Writing Room', x: 22, y: 4, w: 40, h: 21 },
];
export const ARRIVAL = [42, 78];
export const RUBRICATOR_AT = [66, 46], FAIR_COPY_AT = [19, 46], HAND_AT = [42, 10];
/** The Fair Copy's copy desk: where its ink copies walk to (src/data/scriptorium.js SC.copy.desk). */
export const COPY_DESK = [11, 46];
/** The great desk on the dais (the Hand writes there; it does not move). The dais' middle, for the Margin's rings. */
export const DAIS = { x: 42, y: 8, cx: 42.5, cy: 9.5 };
/** The two ink-well pads in the Writing Room: a hero alone steps on one to blot their own line (Listing). */
export const INK_WELLS = [[38, 12], [46, 12]];
/** The Copy Hall's lancet windows on its north wall (x; the wall cells at y 31), clear of the ledger cases. */
export const WINDOWS = [12, 20, 28, 36, 48, 56, 64, 72];
/** The copy desk rows of the Copy Hall's middle (x 28..55): [x, y] of each two-cell desk's left cell. */
export const DESKS = (() => {
  const out = [];
  for (const y of [36, 41, 51, 56]) for (const x of [28, 32, 36, 46, 50, 54]) out.push([x, y]);
  return out;
})();

export function build() {
  const D = DUNGEONS.scriptorium;
  const halls = [
    { pts: [[42, 70], [42, 61]], width: 6 },
    { pts: [[42, 32], [42, 24]], width: 6 },
  ];
  const spawns = [
    ...pack('sc_hall_s', [['sc_loose_leaf', 47], ['sc_loose_leaf', 47]], 42, 64),
    ...pack('sc_nave_sw', [['sc_copyist', 47], ['sc_loose_leaf', 47]], 32, 54),
    ...pack('sc_nave_se', [['sc_copyist', 47], ['sc_copyist', 47]], 52, 54),
    ...pack('sc_nave_mid', [['sc_ledger_warden', 48], ['sc_copyist', 48]], 42, 45),
    ...pack('sc_nave_nw', [['sc_copyist', 48], ['sc_loose_leaf', 48]], 32, 38),
    ...pack('sc_nave_ne', [['sc_loose_leaf', 48], ['sc_loose_leaf', 48], ['sc_copyist', 48]], 52, 38),
    ...pack('sc_east_bay', [['sc_ledger_warden', 48], ['sc_loose_leaf', 48]], 58, 56),
    ...pack('sc_west_bay', [['sc_copyist', 48], ['sc_ledger_warden', 48]], 25, 56),
    ...pack('sc_writing_hall', [['sc_ledger_warden', 49], ['sc_ledger_warden', 49]], 42, 28),
    boss('sc_rubricator', 48, RUBRICATOR_AT[0], RUBRICATOR_AT[1]),
    boss('sc_fair_copy', 49, FAIR_COPY_AT[0], FAIR_COPY_AT[1]),
    boss('sc_hand_at_the_desk', 50, HAND_AT[0], HAND_AT[1]),
  ];
  const z = carveDungeon({
    id: 'scriptorium', name: D.name, kind: 'dungeon', w: W, h: H, levels: D.levels, music: 'high_moor', floor: 'dirt',
    rooms: ROOMS, halls, dark: 0.12, entry: { x: 41, y: 81, w: 3 }, exitOut: D.door.out, arrival: ARRIVAL,
    lantern: { id: 'sc_porters_lodge', name: "The Porter's Lodge", x: 36, y: 74 },
    spawns,
    chests: [{ id: 'scriptorium_cache', x: 52, y: 7, name: "The List-Writer's Drawer" }],
    signs: [{ id: 'sc_porters_board', x: 47, y: 74, text: 'A board of hooks, one name over each. Every hook is empty. The last name is still wet.' }],
    script: { fair: { adds_from: [FAIR_COPY_AT[0] - 2, FAIR_COPY_AT[1]] } },
  });
  z.style = 'library';
  z.joins = z.joins.map((j) => ({ ...j, to: D.door.zone, dir: 'down' }));
  z.flavour = D.flavour;
  const grid = z.collision.map((r) => r.split(''));
  const shelf = (x, y) => { if (grid[y] && grid[y][x] === '.') { grid[y][x] = '#'; z.decor.push({ t: 'x1_blank_slab', x, y }); } };
  const put = (t, x, y, o = {}) => {
    if (grid[y][x] !== '.') throw new Error(`scriptorium: ${t} at ${x},${y} is not on the floor`);
    z.decor.push({ t, x, y, ...o });
  };
  const torch = (x, y, face = 's') => z.decor.push({ t: 'dg_torch', x, y, face, r: ((x * 7 + y * 13) % 10) / 10 });
  // ---- the Porter's Lodge: ledger cases on the back wall either side of the hall, the porter's lantern and stool
  for (let x = 32; x <= 51; x++) if (x < 39 || x > 44) shelf(x, 70);
  put('sc_porter_lamp', 45, 77); put('sc_stool', 46, 77);
  for (const [x, y, n] of [[38, 77, 5], [48, 79, 4], [34, 79, 4]]) put('sc_pages', x, y, { n });
  torch(31, 75, 'e'); torch(52, 75, 'w');
  // ---- the Copy Hall: ledger cases down both long walls (gaps at the halls), the copy desks in rows, pages hung to dry
  // over the nave, loose pages; the two bays at the ends are open floor for the fights
  for (let y = 32; y <= 61; y++) if (![38, 46, 54].includes(y)) { shelf(8, y); shelf(75, y); }   // a gap in the cases for each side torch
  // the north wall's lancet windows (wall cells y 31, x in WINDOWS) stand clear of the cases; the south wall is all cases
  for (let x = 9; x <= 74; x++) { if (x < 39 || x > 44) { if (!WINDOWS.some((w) => Math.abs(w - x) <= 1)) shelf(x, 32); shelf(x, 61); } }
  for (const [x, y] of DESKS) put('sc_desk', x, y, { w: 2 });
  for (const [x, y] of [[30, 34], [42, 34], [54, 34], [30, 48], [54, 48], [30, 59], [42, 59], [54, 59]]) put('sc_lines', x, y, { n: 6, w: 9 });
  for (const [x, y, n] of [[37, 45, 6], [46, 47, 5], [41, 52, 7], [34, 43, 4], [50, 43, 5], [27, 49, 4], [57, 41, 4]]) put('sc_pages', x, y, { n });
  // the Rubricator's bay (east): a red-ruled floor, a rubric stand, pots of red
  put('sc_rubric_stand', 70, 46); put('sc_red_pots', 72, 42); put('sc_red_pots', 72, 50);
  for (const [x, y] of [[61, 38], [61, 54], [71, 38], [71, 54]]) put('sc_ruled_floor', x, y, { n: 4 });
  // the Fair Copy's bay (west): its copy desk at the west wall (the ink copies walk to it), a fair copy drying on a line
  put('sc_copy_desk', COPY_DESK[0], COPY_DESK[1]);
  put('sc_lines', 17, 40, { n: 5, w: 6 }); put('sc_lines', 17, 52, { n: 5, w: 6 });
  for (const y of [38, 46, 54]) { torch(7, y, 'e'); torch(76, y, 'w'); }
  for (const [x, y] of [[10, 34], [10, 59], [73, 34], [73, 59], [27, 46], [58, 46]]) z.decor.push({ t: 'dg_candles', x, y, r: 0.3 });
  for (const [x, y] of [[13, 41], [13, 51], [23, 44], [62, 44], [70, 52]]) put('sc_pages', x, y, { n: 4 });
  // the lancet windows: tall pale panes on the north wall of the nave and the Writing Room (drawn on the wall face)
  for (const x of WINDOWS) z.decor.push({ t: 'sc_lancet', x, y: 31, face: 's' });
  // ---- the Writing Room: the dais (three steps) and the great desk; the Hand's quill; the list pouring off the desk and
  // across the floor; ledger cases on the side walls; the ink-well pads; candles on tall stands; windows
  put('sc_dais', DAIS.x, DAIS.y + 1, { w: 9, h: 6 });
  put('sc_great_desk', DAIS.x, DAIS.y, { w: 7 });
  put('sc_hand', DAIS.x, DAIS.y);
  put('sc_list', DAIS.x, DAIS.y + 3, { len: 12 });
  for (const [x, y] of INK_WELLS) put('sc_ink_well', x, y);
  for (let y = 4; y <= 24; y++) { shelf(22, y); shelf(61, y); }
  for (const [x, y] of [[30, 6], [54, 6], [30, 16], [54, 16], [36, 21], [48, 21]]) put('sc_candle_stand', x, y);
  for (const [x, y, n] of [[32, 19, 5], [52, 18, 6], [27, 10, 4], [57, 11, 4], [39, 22, 4]]) put('sc_pages', x, y, { n });
  for (const x of [28, 34, 50, 56]) z.decor.push({ t: 'sc_lancet', x, y: 3, face: 's' });
  for (const x of [25, 59]) torch(x, 3);
  z.collision = grid.map((r) => r.join(''));
  // render only: a tall cold hall (pale window light on dark wood and stone) that still reads past the candles; the mock
  // still was dark overall and its ledger cases barely read, so a little more fill than the Stacks, colder
  z.under3d = { hemi: '#a6b0c4', ground: '#2a2420', hemiK: 1.35, env: 0.12, fog: '#0a0c12', near: 8, far: 40, grade: [1.0, 1.02, 1.08], desat: 0.08, vig: 1.1 };
  return z;
}

// `node tools/maps/zone_scriptorium.mjs --write`: write only this place's generated module (src/data/maps/scriptorium.js),
// with the same header and shape tools/maps/build_world.mjs writes (it regenerates every zone; this touches one file).
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('tools/maps/zone_scriptorium.mjs') && process.argv.includes('--write')) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const z = build();
  z.source = 'tools/maps/zone_scriptorium.mjs';
  const header = `// GENERATED by tools/maps/build_world.mjs from tools/maps/zone_${z.id}.mjs (tools/maps/dungeon_kit.mjs). Do not hand-edit: change the generator and re-run.\n// Zone shape: docs/CONTRACTS.md section 6 (kind '${z.kind}': "Dungeons and caves").`;
  fs.writeFileSync(path.join(ROOT, 'src', 'data', 'maps', `${z.id}.js`), `${header}\nexport default ${JSON.stringify(z)};\n`);
  console.log(`scriptorium: ${z.w}x${z.h} spawns ${z.spawns.length} decor ${z.decor.length}`);
}
