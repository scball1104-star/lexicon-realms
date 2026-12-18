// The start squares' dressing drawn in 2D (sq2d, 2026-12-17, BACKLOG 196). squaresolid baked every piece of the five
// start squares solid (zone.squareSolid); 3D draws them, and src/render/square2d.js now draws them in 2D from the same
// planSquare plan, with sprites the 2D atlases already hold. These tests prove no solid square tile is bare in 2D: the
// atlas pixels drawn over each one are read back from the PNGs (a small decoder below, no dependencies).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { START_TOWNS, planSquare, terrainGrid } from '../../src/render3d/ground_plan.js';
import { squareProps, SQUARE_SPRITES } from '../../src/render/square2d.js';
import { bakeZone } from '../../src/render/tilemap.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TILES = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'tiles', 'tiles.json'), 'utf8'));
const PROPS = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'tiles', 'props.json'), 'utf8')).objects;
const C = buildContent();
const ids = Object.keys(START_TOWNS);

// 8-bit RGBA, non-interlaced PNG -> { w, h, a(x, y) alpha }
function readPng(file) {
  const b = fs.readFileSync(file);
  let i = 8, w = 0, h = 0;
  const idat = [];
  while (i < b.length) {
    const len = b.readUInt32BE(i), type = b.toString('ascii', i + 4, i + 8), d = b.subarray(i + 8, i + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); assert(d[8] === 8 && d[9] === 6 && d[12] === 0, `${file}: 8-bit RGBA, not interlaced`); }
    if (type === 'IDAT') idat.push(d);
    i += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), st = w * 4, px = Buffer.alloc(st * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)], src = raw.subarray(y * (st + 1) + 1, (y + 1) * (st + 1)), o = y * st;
    for (let x = 0; x < st; x++) {
      const A = x >= 4 ? px[o + x - 4] : 0, B = y ? px[o - st + x] : 0, Cc = x >= 4 && y ? px[o - st + x - 4] : 0;
      let v = src[x];
      if (f === 1) v += A; else if (f === 2) v += B; else if (f === 3) v += (A + B) >> 1;
      else if (f === 4) { const p = A + B - Cc, pa = Math.abs(p - A), pb = Math.abs(p - B), pc = Math.abs(p - Cc); v += pa <= pb && pa <= pc ? A : pb <= pc ? B : Cc; }
      px[o + x] = v & 255;
    }
  }
  return { w, h, a: (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : px[y * st + x * 4 + 3]) };
}
const SHEETS = Object.fromEntries(['props', 'town', 'x1'].map((n) => [n, readPng(path.join(ROOT, 'assets', 'tiles', n + '.png'))]));
const img = (n) => SHEETS[n] ? { sheet: n } : { sheet: n, missing: true };
const MIN_PX = 24;   // opaque atlas pixels a solid tile must show (of its 256; a stall's goods-and-posts row shows 28, the least)

export const tests = [
  {
    name: 'sq2d: every sprite is a real, non-empty rect of an atlas 2D already loads',
    fn() {
      for (const [n, [sheet, x, y, w, h, foot]] of Object.entries(SQUARE_SPRITES)) {
        const S = SHEETS[sheet];
        assert(S, `${n}: sheet ${sheet} is one of props, town, x1`);
        assert(x >= 0 && y >= 0 && x + w <= S.w && y + h <= S.h, `${n}: rect inside ${sheet}.png`);
        let lowest = -1;
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (S.a(x + i, y + j) > 0) lowest = j;
        assert(lowest >= foot - 4 && lowest <= foot, `${n}: it stands on its tile (lowest drawn row ${lowest}, foot ${foot})`);
      }
    },
  },
  {
    name: 'sq2d: in the five start squares every solid square tile (every piece and walled-in gap) shows a sprite in 2D',
    fn() {
      let tiles = 0, worst = 1e9;
      for (const id of ids) {
        const z = C.zones[id], W = z.w;
        const props = squareProps(z, TILES, img);
        assert(props.length > 100, `${id}: the square is dressed in 2D (${props.length})`);
        const solid = new Set(z.squareSolid.map(([x, y]) => y * W + x));
        // what each prop says it stands on is exactly the baked tiles: nothing drawn as solid on a walkable tile
        const stand = new Set();
        for (const p of props) for (const [x, y] of p.tiles) { eq(z.collision[y][x], '#', `${id}: ${p.t} at ${x},${y} stands on a solid tile`); stand.add(y * W + x); }
        eq(stand.size, solid.size, `${id}: the props stand on every baked tile`);
        for (const k of solid) assert(stand.has(k), `${id}: ${k % W},${(k / W) | 0} has a prop`);
        // and the drawn pixels: each solid tile shows at least MIN_PX opaque atlas pixels
        for (const k of solid) {
          const tx = (k % W) * 16, ty = ((k / W) | 0) * 16;
          let n = 0;
          for (let py = ty; py < ty + 16; py++) for (let px = tx; px < tx + 16; px++) {
            if (props.some((p) => p.blend !== 'lighter' && px >= p.dx && py >= p.dy && px < p.dx + p.w && py < p.dy + p.h && SHEETS[p.img.sheet].a(p.sx + px - p.dx, p.sy + py - p.dy) >= 128)) n++;
          }
          assert(n >= MIN_PX, `${id}: tile ${k % W},${(k / W) | 0} shows ${n} opaque px (want ${MIN_PX})`);
          worst = Math.min(worst, n); tiles++;
        }
      }
      assert(tiles >= 1000, `about 1,077 solid square tiles checked (${tiles})`);
      console.log(`    sq2d: ${tiles} solid square tiles, fewest opaque px on one: ${worst} of 256`);
    },
  },
  {
    name: 'sq2d: the 2D props come from the same plan 3D draws (every piece, sorted on its foot row), and only in start squares',
    fn() {
      for (const id of ids) {
        const z = C.zones[id];
        const plan = planSquare(z, terrainGrid(z, TILES), TILES);
        const props = squareProps(z, TILES, img);
        const firstOf = new Set(props.filter((p) => p.tiles.length).map((p) => `${p.tiles[0][0]},${p.tiles[0][1]}`));
        for (const it of plan.items) assert(firstOf.has(`${it.tiles[0][0]},${it.tiles[0][1]}`), `${id}: ${it.kind} at ${it.tiles[0]} is drawn`);
        for (const p of props) {
          if (!p.tiles.length) continue;
          const yb = Math.max(...p.tiles.map((t) => t[1]));
          eq(p.sortY, (yb + 1) * 16 - 1, `${id}: ${p.t} sorts on its footprint's bottom row, as tilemap.js props do`);
        }
        assert(!props.some((p) => p.img.missing), `${id}: every sprite sheet is loaded`);
        assert(props.some((p) => p.light), `${id}: lamps (and braziers, lamp stalls) light the square at night`);
        // bakeZone hands them to the renderer's y-sorted pass with the zone's other props
        const baked = bakeZone(z, { tiles: TILES, propsDb: PROPS, img });
        const sq = baked.props.filter((p) => /^square_/.test(p.t));
        eq(sq.length, props.length, `${id}: bakeZone draws every square prop`);
        for (let i = 1; i < baked.props.length; i++) assert(baked.props[i - 1].sortY <= baked.props[i].sortY, `${id}: props stay y-sorted`);
      }
      for (const id of Object.keys(C.zones)) if (!START_TOWNS[id]) eq(squareProps(C.zones[id], TILES, img).length, 0, `${id}: no square props outside the start squares`);
    },
  },
];
