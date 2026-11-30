// The Lampblack Mine (cave, levels 42 to 44; cap 45 stage 3, 2026-11-29; D:/LQOnline/stage3/BRIEF_cap45_lampfall.md
// section 2, Scott's 24 h default). Under Scraper's Cut in Lampfall: where the guttered lamps go, their light scraped off
// as lampblack, the soot good ink is made from. One boss, in the Weir Works pattern. Its door is the adit at Scraper's
// Cut (src/data/dungeons.js lampblack_mine.door.zone 'lampfall'), so its exit goes back there.
//
//   The Adit Foot      x 18..33, y 46..56   the arrival, the cave lantern, racks of dead lamps, sacks of soot (no foes: a
//                                           hero who backs off from a fight here would walk out of the adit)
//   (hall)             x 23..28, y 41..46   north into the gallery
//   The Scrapings      x  6..45, y 25..41   a long gallery, black oil pools, soot underfoot, racks; soot-blots and scrapers
//   (hall)             x 23..28, y 20..25   north into the chamber
//   The Vat Chamber    x 11..40, y  4..20   the soot vat on its fire against the north wall, the Wick-Eater before it, a
//                                           cage of stolen lamps in each corner (the fight's four lights: break them to
//                                           free them; src/sim/lamps.js), two more cages hung on the back wall (dressing,
//                                           so the racks there read), racks of dead lamps
//
// The camera looks north, so the vat and the back wall face it. The oil pools are a black ground that blocks (not the
// violet ink the mock had, nor water), the floor is soot and dirt, the cave's own warm-on-black light
// (zone.under3d). Code-built props are decor ids lf_* (src/render3d/lampfall3d.js). Generated into
// src/data/maps/lampblack_mine.js by tools/maps/build_world.mjs. All names are drafts.
import { carveDungeon, pack, boss } from './dungeon_kit.mjs';
import { DUNGEONS } from '../../src/data/dungeons.js';
import { dungeonPlan } from '../../src/render/dungeon_plan.js';

export const W = 52, H = 60;
export const ROOMS = [
  { id: 'lb_adit_foot', name: 'The Adit Foot', x: 18, y: 46, w: 16, h: 11 },
  { id: 'lb_scrapings', name: 'The Scrapings', x: 6, y: 25, w: 40, h: 17 },
  { id: 'lb_vat_chamber', name: 'The Vat Chamber', x: 11, y: 4, w: 30, h: 17 },
];
export const ARRIVAL = [26, 53];
export const BOSS_AT = [26, 12];
/** The four cages of stolen lamps in the Vat Chamber's corners (the fight's lights; lb_lamp_cage foes). */
export const CAGES = [[14, 7], [37, 7], [14, 17], [37, 17]];
export const POOLS = [[12, 34, 8, 3], [30, 28, 9, 2], [16, 6, 3, 2], [33, 6, 3, 2]];

export function build() {
  const D = DUNGEONS.lampblack_mine;
  const halls = [{ pts: [[26, 46], [26, 41]], width: 6 }, { pts: [[26, 25], [26, 20]], width: 6 }];
  const spawns = [
    ...pack('lb_scrape_s', [['lb_soot_blot', 42], ['lf_scraper', 42]], 35, 38),
    ...pack('lb_scrape_sw', [['lb_soot_blot', 42], ['lf_soot_thrower', 42]], 10, 39),
    ...pack('lb_scrape_w', [['lf_scraper', 43], ['lf_scraper', 43]], 10, 28),
    ...pack('lb_scrape_n', [['lb_soot_blot', 43], ['lf_soot_thrower', 43]], 22, 27),
    ...pack('lb_scrape_ne', [['lb_soot_blot', 43], ['lf_scraper', 43]], 41, 30),
    boss('lb_wick_eater', 44, BOSS_AT[0], BOSS_AT[1]),
    ...CAGES.map(([x, y]) => ({ mob: 'lb_lamp_cage', level: 44, x, y, wander: 0, group: 'boss_lb_wick_eater_cages' })),
  ];
  const z = carveDungeon({
    id: 'lampblack_mine', name: D.name, kind: 'cave', w: W, h: H, levels: D.levels, music: 'the_downs', floor: 'dirt', water: 'x1_tarn',
    rooms: ROOMS, halls, pools: POOLS,
    entry: { x: 24, y: 57, w: 4 }, exitOut: D.door.out, arrival: ARRIVAL,
    lantern: { id: 'lb_adit_foot', name: 'The Adit Foot', x: 21, y: 50 },
    spawns,
    chests: [{ id: 'lampblack_cache', x: 39, y: 13, name: "The Foreman's Soot Box" }],
    signs: [{ id: 'lb_sack_board', x: 31, y: 54, text: 'A board nailed to a rack: ONE SACK, ONE COIN. NO GLASS IN THE SACKS. NO QUESTIONS.' }],
    script: { wick: { adds_from: [26, 9] } },
  });
  z.joins = z.joins.map((j) => ({ ...j, to: D.door.zone, dir: 'down' }));
  const plan = dungeonPlan(z);
  for (const p of plan.props) z.decor.push({ t: p.t, x: p.x, y: p.y, face: p.face || 's', r: p.r });
  const put = (t, x, y, o = {}) => {
    if (z.collision[y][x] !== '.') throw new Error(`lampblack_mine: ${t} at ${x},${y} is not on the floor`);
    z.decor.push({ t, x, y, ...o });
  };
  // the Adit Foot: racks of dead lamps, sacks of soot
  put('lf_rack', 21, 47); put('lf_rack', 31, 47); put('x1_sack_stack', 32, 53); put('x1_sack_stack', 19, 54); put('x1_sack_stack', 20, 55);
  put('lf_cage_lit', 33, 50, { n: 3 });
  // the Scrapings: racks along the north wall, soot drifts, the oil pools (carved above), two lit cages so the gallery reads
  for (const x of [10, 18, 34, 41]) put('lf_rack', x, 26);
  for (const [x, y] of [[22, 33], [36, 32], [9, 37], [30, 38]]) put('lf_soot', x, y, { n: 4 });
  put('lf_cage_lit', 44, 31, { n: 4 }); put('lf_cage_lit', 7, 33, { n: 3 });
  for (const [x, y] of [[26, 26], [26, 40]]) if (z.collision[y][x] === '.') put('dg_chain', x, y, { r: 0.5 });
  // the Vat Chamber: the vat behind the boss, the four cages (the fight's: drawn here, the foes inside are the lamps),
  // two cages hung on the back wall to light the racks there, soot, sacks
  put('lf_vat', 26, 6);
  for (const [x, y] of CAGES) put('lf_cage', x, y, { n: 5, fight: 1 });
  put('lf_rack', 19, 5); put('lf_rack', 33, 5); put('lf_cage_lit', 22, 5, { n: 4, wall: 1 }); put('lf_cage_lit', 30, 5, { n: 4, wall: 1 });
  for (const [x, y] of [[20, 15], [33, 13], [24, 18]]) put('lf_soot', x, y, { n: 4 });
  put('x1_sack_stack', 21, 9); put('x1_sack_stack', 31, 9);
  // the pools are standing oil: a black ground that still blocks (no water shader: a reflective surface read pale and
  // milky under the cave's fill, the way the mock's violet ink read wrong)
  z.legend = { ...z.legend, '~': 'x1_peat' };
  z.palette = { x1_peat: '#090807', dirt: '#352f2a' };
  // a warm light on black: a little more fill than a plain cave so the racks on the back wall read
  z.under3d = { hemi: '#8a8070', ground: '#1e1812', hemiK: 1.05, env: 0.14, fog: '#070605', near: 7, far: 32, grade: [1.08, 0.98, 0.86], desat: 0.1, vig: 1.2 };
  z.flavour = D.flavour;
  return z;
}
