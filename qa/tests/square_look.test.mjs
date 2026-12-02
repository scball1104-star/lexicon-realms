// Start-square look pass (look2, 2026-12-01; src/render3d/ground_plan.js planSquare + planGround, ground_kit.js): the
// five start squares get a second ground (worn paths, flagstones, moss or ash seams) and dressing in every quarter of
// the first screen, each realm with its own colours and scenes, while the walkable layout stays exactly as it was:
// the sim's collision (what the minimap draws) is untouched, flat pieces never cover a point of interest, and the
// dressing draws with a handful of shared materials.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { ZONES } from '../../src/data/maps/index.js';
import { FLAT_FOOT, PROP_FOOT, SQUARE_LOOK, START_TOWNS, footprintTiles, planGround, planSquare, squarePois, terrainGrid } from '../../src/render3d/ground_plan.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TILES = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'tiles', 'tiles.json'), 'utf8'));
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const cache = new Map();
function prep(id) {
  if (!cache.has(id)) {
    const z = ZONES[id], terr = terrainGrid(z, TILES);
    const before = z.collision.join('\n');
    const P = planSquare(z, terr, TILES);
    const G = planGround(z, P);
    cache.set(id, { z, terr, P, G, before });
  }
  return cache.get(id);
}
// the first screen at 1600 x 900: about 13 tiles either side of the arrival, 10 above and 9 below
const inView = (z, x, y) => Math.abs(x - z.arrival[0]) <= 13 && y - z.arrival[1] >= -10 && y - z.arrival[1] <= 9;

export const tests = [
  {
    name: 'square look: every start square has worn paths, flagstones and seams on the first screen, and nothing outside its square',
    fn() {
      for (const id of Object.keys(START_TOWNS)) {
        const { z, P, G } = prep(id);
        const reg = P.region;
        let path = 0, flag = 0, seam = 0, outside = 0;
        for (let y = 0; y < z.h; y++) for (let x = 0; x < z.w; x++) {
          const i = y * z.w + x, any = G.path[i] || G.flag[i] || G.seam[i];
          if (!(x >= reg.x && y >= reg.y && x < reg.x + reg.w && y < reg.y + reg.h)) { if (any) outside++; continue; }
          if (!inView(z, x, y)) continue;
          if (G.path[i] > 128) path++;
          if (G.flag[i] > 128) flag++;
          if (G.seam[i] > 128) seam++;
        }
        eq(outside, 0, `${id}: the second ground stays inside the square`);
        assert(path >= 25, `${id}: worn paths on the first screen (${path} tiles)`);
        assert(flag >= 20, `${id}: a flagstone apron on the first screen (${flag} tiles)`);
        assert(seam >= 10, `${id}: seams on the first screen (${seam} tiles)`);
        // flagstones round the lantern: the hub tile is paved
        assert(G.flag[P.hub[1] * z.w + P.hub[0]] > 200, `${id}: the lantern stands on flagstones`);
      }
      // any other zone: planGround of no plan is all zero, so it draws exactly as before
      const w = ZONES.willowmere || ZONES.world;
      const g0 = planGround(w, planSquare(w, terrainGrid(w, TILES), TILES));
      assert(!g0.path.some((v) => v) && !g0.flag.some((v) => v) && !g0.seam.some((v) => v), 'other zones: no second ground');
    },
  },
  {
    name: 'square look: props stand in all four quarters of the first screen, the realm\'s own scenes nearest the arrival',
    fn() {
      const want = { rootbound: ['bench', 'cart', 'hay'], emberpeak: ['brazier', 'orecart'], valewyn: ['bench', 'planter'], saffron: ['jars', 'stall'], hollow: ['lamp', 'lampstall'] };
      for (const id of Object.keys(START_TOWNS)) {
        const { z, P } = prep(id);
        const q = [0, 0, 0, 0];
        let n = 0;
        for (const it of P.items) {
          const x = Math.floor(it.x), y = Math.floor(it.z);
          if (!inView(z, x, y)) continue;
          n++;
          q[(x < z.arrival[0] ? 0 : 1) + (y < z.arrival[1] ? 0 : 2)]++;
        }
        assert(n >= 18, `${id}: at least 18 props on the first screen (${n})`);
        for (let k = 0; k < 4; k++) assert(q[k] >= 3, `${id}: quarter ${['top left', 'top right', 'bottom left', 'bottom right'][k]} has props (${q.join(' ')})`);
        for (const kind of want[id]) {
          const near = P.items.filter((it) => it.kind === kind && Math.hypot(it.x - z.arrival[0], it.z - z.arrival[1]) <= 12);
          assert(near.length, `${id}: a ${kind} within 12 tiles of the arrival`);
        }
      }
      // Hollow at night: two lit lamps within 7 tiles of the arrival (the centre of the first screen)
      const { z, P } = prep('hollow');
      const lit = P.items.filter((it) => (it.kind === 'lamp' || it.kind === 'lampstall') && Math.hypot(it.x - z.arrival[0], it.z - z.arrival[1]) <= 7);
      assert(lit.length >= 2, `hollow: lit lamps in the centre (${lit.length})`);
    },
  },
  {
    name: 'square look: no 400 px patch of the first screen (7 x 8 tiles) is plain cobble any more',
    fn() {
      for (const id of Object.keys(START_TOWNS)) {
        const { z, terr, P, G } = prep(id);
        const busy = new Set();
        for (const it of [...P.items, ...P.flats]) for (const [x, y] of it.tiles) busy.add(y * z.w + x);
        for (const d of z.decor || []) for (const [x, y] of footprintTiles(d, TILES)) busy.add(y * z.w + x);
        // plain: open cobble with no prop, flat piece, decor, worn path, flagstone or seam on it
        const plain = (x, y) => { const i = y * z.w + x; return terr[y][x] === 'plaza' && z.collision[y][x] === '.' && !busy.has(i) && G.path[i] <= 90 && G.flag[i] <= 90 && G.seam[i] <= 90; };
        const [ax, ay] = z.arrival;
        let worst = 0;
        for (let wy = ay - 10; wy + 8 <= ay + 10; wy++) for (let wx = ax - 13; wx + 7 <= ax + 14; wx++) {
          let p = 0;
          for (let y = wy; y < wy + 8; y++) for (let x = wx; x < wx + 7; x++) if (plain(x, y)) p++;
          worst = Math.max(worst, p / 56);
        }
        assert(worst <= 0.75, `${id}: the plainest 7 x 8 window of the first screen is ${Math.round(worst * 100)}% bare cobble`);
      }
    },
  },
  {
    name: 'square look: flat pieces (drains, rugs) lie on open plaza, never on a point of interest, a decor piece or a prop; the collision is untouched',
    fn() {
      for (const id of Object.keys(START_TOWNS)) {
        const { z, terr, P, before } = prep(id);
        const W = z.w;
        eq(z.collision.join('\n'), before, `${id}: planning the square leaves the collision (and the minimap) as it was`);
        const kind = SQUARE_LOOK[id].flat;
        assert(P.flats.length >= 4, `${id}: ${kind}s laid (${P.flats.length})`);
        const poi = new Set(); for (const p of squarePois(z, P.box, TILES)) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) poi.add((p.y + dy) * W + p.x + dx);
        const decor = new Set(); for (const d of z.decor || []) for (const [x, y] of footprintTiles(d, TILES)) decor.add(y * W + x);
        const props = new Set(); for (const it of P.items) for (const [x, y] of it.tiles) props.add(y * W + x);
        const taken = new Set();
        for (const f of P.flats) {
          eq(f.kind, kind, `${id}: its own flat piece`);
          eq(f.tiles.length, FLAT_FOOT[f.kind][0] * FLAT_FOOT[f.kind][1], `${id}: ${f.kind} footprint`);
          for (const [x, y] of f.tiles) {
            const k = y * W + x;
            eq(z.collision[y][x], '.', `${id}: ${f.kind} at ${x},${y} on open floor`);
            eq(terr[y][x], 'plaza', `${id}: ${f.kind} at ${x},${y} on the plaza`);
            assert(!poi.has(k), `${id}: ${f.kind} at ${x},${y} clear of every point of interest`);
            assert(!decor.has(k), `${id}: ${f.kind} at ${x},${y} not on a decor piece`);
            assert(!props.has(k), `${id}: ${f.kind} at ${x},${y} not under a prop`);
            assert(!taken.has(k), `${id}: flat pieces do not overlap`); taken.add(k);
          }
        }
        for (const it of P.items) assert(PROP_FOOT[it.kind], `${id}: ${it.kind} has a footprint`);
      }
    },
  },
  {
    name: 'square look: each realm keeps its own colours, and the dressing draws with a handful of shared materials',
    async fn() {
      const ids = Object.keys(START_TOWNS);
      const sig = new Set(ids.map((id) => JSON.stringify([SQUARE_LOOK[id].path, SQUARE_LOOK[id].flag, SQUARE_LOOK[id].seam])));
      eq(sig.size, ids.length, 'five different ground looks');
      for (const id of ids) for (const k of ['path', 'flag']) for (const v of SQUARE_LOOK[id][k]) assert(v > 0.3 && v < 1.4, `${id}: ${k} tint ${v} is a gentle multiplier`);
      const kit = src('src/render3d/ground_kit.js');
      for (const u of ['uSqPath', 'uSqFlag', 'uSqSeam']) assert(kit.includes(u), `ground_kit.js draws with ${u}`);
      const { createGroundKit, PROP_MATERIALS } = await import('../../src/render3d/ground_kit.js');
      assert(PROP_MATERIALS.length <= 4, 'square props: at most four materials');
      for (const id of ids) {
        const z = ZONES[id], terr = terrainGrid(z, TILES);
        const k = createGroundKit(z, { terr, quality: { low: false, grass: false, ground: true }, tilesDb: TILES });
        const mats = new Set();
        let lights = 0;
        const B = {
          mergeGroup(g) { g.updateMatrixWorld(true); g.traverse((m) => { if (m.isMesh) this.mergeGeo(m.geometry, m.material, m.matrixWorld); }); },
          mergeGeo(geo, mat) { mats.add(mat); if (mat.vertexColors) assert(geo.attributes.color, `${id}: a vertex-coloured piece carries its colour`); },
        };
        const n = k.dress(B, () => lights++);
        assert(n >= 100, `${id}: dressed (${n} pieces)`);
        for (const m of mats) assert(PROP_MATERIALS.includes(m), `${id}: ${m.name} is one of the shared prop materials`);
        assert(lights >= 2 && lights <= 12, `${id}: a handful of prop lights (${lights})`);
        k.dispose();
      }
    },
  },
];
