// The start squares' dressing in 2D (sq2d, 2026-12-17, BACKLOG 196; the one 2D exception that night). The five start
// realms' squares are dressed by src/render3d/ground_plan.js planSquare, and the map build bakes every piece's tiles
// solid (zone.squareSolid, tools/maps/square_solid.mjs). 3D draws them; before this, 2D drew none, so a 2D hero met
// about 1,080 blocked tiles with nothing on them. This turns the same plan into y-sorted props for tilemap.js, with
// sprites the 2D atlases already hold (props.png, town.png, x1.png): nothing new is loaded.
//
//   squareProps(zone, tilesDb, img)   [{ t, img, sx, sy, w, h, dx, dy, anim, blend, light, sortY, tiles }] or [] (not a
//                                     start square). Same shape as tilemap.js's props; `tiles` = the solid tiles it stands on.
//   SQUARE_SPRITES                    the sprite table (sheet, rect, foot row), for the test
//
// Every piece is drawn standing on the bottom row of its footprint (its foot row on the tile's last pixel row), centred
// across it, and sorted by that row like every other 2D prop: a hero north of it is drawn behind it, south in front.
// A baked tile no piece stands on (a walled-in gap between two pieces) gets a crate, so no solid square tile is bare.
import { planSquare, terrainGrid, hash2, START_TOWNS } from '../render3d/ground_plan.js';

const T = 16;
// name: [sheet, x, y, w, h, foot] (foot: the rect row on the tile's last pixel row, as tilemap.js places them: props.json's
// anchor row for props.png, the rect's bottom row for town.png and x1.png objects)
export const SQUARE_SPRITES = {
  barrel: ['props', 114, 133, 16, 16, 14],
  crate: ['props', 258, 133, 16, 16, 14],
  pot: ['props', 276, 133, 16, 16, 12],
  bush: ['props', 132, 133, 16, 16, 13],
  bench: ['props', 0, 133, 42, 30, 29],
  benchEnd: ['props', 0, 133, 16, 30, 29],          // the bench's left end alone (a bench seen end on, 1 x 2)
  lamp: ['props', 80, 84, 26, 46, 45],              // lamp_post, lit frame
  stallFruit: ['town', 64, 576, 48, 48, 47],
  stallCloth: ['town', 112, 576, 48, 48, 47],
  sign: ['town', 32, 576, 16, 32, 31],              // a post (banners)
  cart: ['x1', 114, 627, 43, 29, 28],               // the sack cart
  sacks: ['x1', 96, 624, 16, 32, 31],               // x1_sack_stack
  hay: ['x1', 336, 528, 16, 16, 15],                // x1_haybale
  gorse: ['x1', 288, 832, 16, 16, 15],              // x1_gorse_a, in flower
  gorse2: ['x1', 304, 832, 32, 16, 15],             // x1_gorse_b, in flower (2 tiles)
  log: ['x1', 368, 528, 16, 32, 31],                // a cut log end (x1_fallen_oak's first tile)
  logs: ['x1', 368, 528, 32, 32, 31],               // a cut log lying (x1_fallen_oak's first two tiles)
  bin: ['x1', 448, 528, 16, 32, 31],                // a coal bin (a brazier: it lights the square at night)
};

export function squareProps(zone, tilesDb, img) {
  if (!zone || !START_TOWNS[zone.id]) return [];
  const plan = planSquare(zone, terrainGrid(zone, tilesDb), tilesDb);
  const out = [];
  if (!plan) return out;
  // one sprite, standing on the bottom edge of tiles x0..x1 (inclusive) at row y1, centred across them
  const put = (name, kind, x0, x1, y1, tiles, extra = {}) => {
    const [sheet, sx, sy, w, h, foot] = SQUARE_SPRITES[name];
    const bottom = (y1 + 1) * T - 1;
    out.push({ t: 'square_' + kind, img: img(sheet), sx, sy, w, h, dx: Math.round(((x0 + x1 + 1) * T - w) / 2), dy: bottom - foot, anim: null,
      blend: null, light: null, sortY: bottom, tiles, ...extra });
  };
  const covered = new Set();
  for (const it of plan.items) {
    const xs = it.tiles.map((t) => t[0]), ys = it.tiles.map((t) => t[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const w = x1 - x0 + 1, d = y1 - y0 + 1, k = it.kind;
    for (const [x, y] of it.tiles) covered.add(y * zone.w + x);
    const tall = d > w;                                   // turned a quarter: seen end on
    const v = hash2(x0, y0, 23) < 0.5;
    if (k === 'stall' || k === 'lampstall') {
      const name = k === 'lampstall' || !v ? 'stallCloth' : 'stallFruit';
      const light = k === 'lampstall' ? { x: (x0 + x1 + 1) * 8, y: y1 * T - 4, r: 56 } : null;
      if (!tall) put(name, k, x0, x1, y1, it.tiles, { light });
      else {
        // two tiles wide: the stall's two end posts and their awning, side by side (48 px tall: its three rows)
        const [sheet, sx, sy, , h, foot] = SQUARE_SPRITES[name];
        const bottom = (y1 + 1) * T - 1;
        out.push({ t: 'square_' + k, img: img(sheet), sx, sy, w: 16, h, dx: x0 * T, dy: bottom - foot, anim: null, blend: null, light, sortY: bottom, tiles: it.tiles });
        out.push({ t: 'square_' + k, img: img(sheet), sx: sx + 32, sy, w: 16, h, dx: x0 * T + 16, dy: bottom - foot, anim: null, blend: null, light: null, sortY: bottom, tiles: [] });
      }
    } else if (k === 'cart' || k === 'orecart') {
      put('cart', k, x0, x1, y1, it.tiles);
      if (k === 'orecart') put('bin', k, x0, x0, y0, [], { sortY: (y0 + 1) * T - 2 });   // ore piled behind the cart
    } else if (k === 'brazier') {
      put('bin', k, x0, x1, y1, it.tiles, { light: { x: x0 * T + 8, y: y1 * T + 2, r: 48 } });
    } else if (k === 'lamp') {
      const [, , , , , foot] = SQUARE_SPRITES.lamp;
      out.push({ t: 'square_lamp', img: img('props'), sx: 80, sy: 84, w: 26, h: 46, dx: x0 * T, dy: (y1 + 1) * T - 1 - foot, anim: null, blend: null,
        light: { x: x0 * T + 8, y: y1 * T - 18, r: 56 }, sortY: (y1 + 1) * T - 1, tiles: it.tiles });   // as tilemap.js draws a lamp_post
    } else if (k === 'bench' || k === 'flowerbox' || k === 'woodpile') {
      if (!tall && w === 2 && k === 'bench') put('bench', k, x0, x1, y1, it.tiles);
      else if (!tall && w === 2 && k === 'flowerbox') put('gorse2', k, x0, x1, y1, it.tiles);
      else if (!tall && w === 2 && k === 'woodpile') put('logs', k, x0, x1, y1, it.tiles);
      else {
        // one sprite a tile: a log stack, a row of flowering shrubs, a bench seen end on
        const one = k === 'woodpile' ? 'log' : k === 'flowerbox' ? 'gorse' : 'benchEnd';
        for (const [x, y] of it.tiles) put(one, k, x, x, y, [[x, y]]);
      }
    } else {
      const one = { barrel: 'barrel', crate: 'crate', sack: 'sacks', hay: 'hay', planter: 'bush', jars: 'pot', banner: 'sign' }[k] || 'crate';
      for (const [x, y] of it.tiles) put(one, k, x, x, y, [[x, y]]);
    }
  }
  for (const [x, y] of zone.squareSolid || []) if (!covered.has(y * zone.w + x)) put('crate', 'gap', x, x, y, [[x, y]]);
  return out;
}
