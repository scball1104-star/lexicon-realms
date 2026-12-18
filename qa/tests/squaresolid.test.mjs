// Start-square props solid (squaresolid, 2026-12-17, BACKLOG 196). The five start realms' squares are dressed with
// stalls, carts, barrels, crates, sacks, lamps and more by src/render3d/ground_plan.js planSquare. They were drawn on
// desktop only and a hero walked through every one. The map build (tools/maps/square_solid.mjs) now bakes the plan's
// tiles solid and lists them in zone.squareSolid; planSquare plans on the map with those tiles open, so the plan is the
// one it was. The dressing is drawn at every quality (zone3d.js), so no tile is an invisible wall on a phone.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { assert, eq, newWorld } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { START_TOWNS, bfs, planSquare, reachOf, squareOpen, terrainGrid } from '../../src/render3d/ground_plan.js';
import { standTile, spotFree } from '../../src/sim/collision.js';
import { TILE } from '../../src/sim/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TILES = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'tiles', 'tiles.json'), 'utf8'));
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const C = buildContent();
const ids = Object.keys(START_TOWNS);
const plans = new Map();
const plan = (id, raw = false) => {
  const k = id + (raw ? ':raw' : '');
  if (!plans.has(k)) { const z = raw ? { ...C.zones[id], squareSkip: [] } : C.zones[id]; plans.set(k, planSquare(z, terrainGrid(z, TILES), TILES)); }
  return plans.get(k);
};
const digest = (p) => crypto.createHash('sha1').update(JSON.stringify([p.items, p.flats, [...p.keep].sort((a, b) => a - b), [...p.walks].sort((a, b) => a - b), p.exits, p.hub])).digest('hex').slice(0, 16);
// planSquare's plan on the maps before the props were baked (2026-12-17, townsolid 0d2941b; notes/squaresolid/plan_before.txt).
// If planSquare is changed on purpose, rebuild the maps (node tools/maps/build_world.mjs) and update these.
const BEFORE = { rootbound: [134, 'b61fd9fcd44c1687'], emberpeak: [126, '5a48b1deb70d4f44'], valewyn: [131, 'e1a445190896dd40'], saffron: [128, 'cdb9fd5c904bba8c'], hollow: [123, '0a7b3169963a9de5'] };
// 4-way reach from the arrival, as the sim walks (one-way steps included)
function reach4(rows, W, H, [ax, ay]) {
  const seen = new Uint8Array(W * H); if (rows[ay][ax] !== '.') return seen;
  const q = [[ax, ay]]; seen[ay * W + ax] = 1;
  while (q.length) { const [x, y] = q.pop(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H || seen[Y * W + X]) continue; const c = rows[Y][X]; if (c !== '.' && !((c === 'v' && dy === 1) || (c === '>' && dx === 1) || (c === '<' && dx === -1) || (c === '^' && dy === -1))) continue; seen[Y * W + X] = 1; q.push([X, Y]); } }
  return seen;
}

export const tests = [
  {
    name: 'squaresolid: the plan is the one it was before the bake, and baking it again changes nothing',
    fn() {
      for (const id of ids) {
        const p = plan(id, true);
        eq(p.items.length, BEFORE[id][0], `${id}: as many pieces planned as before`);
        eq(digest(p), BEFORE[id][1], `${id}: the same plan as before the bake (pieces, flats, kept paths, worn walks)`);
        // the baked map, opened again, is the map the plan was made on
        const z = C.zones[id], zo = squareOpen(z);
        for (const [x, y] of z.squareSolid) { eq(z.collision[y][x], '#', `${id}: ${x},${y} baked solid`); eq(zo.collision[y][x], '.', `${id}: ${x},${y} open when planning`); }
        eq(digest(planSquare({ ...zo, squareSolid: [], squareSkip: [] }, terrainGrid(zo, TILES), TILES)), BEFORE[id][1], `${id}: planning on the unbaked map gives the same plan`);
      }
    },
  },
  {
    name: 'squaresolid: every barrel, crate, sack, stall, cart, lamp and the rest drawn in a start square is solid, and the map is in step with the plan',
    fn() {
      let pieces = 0;
      for (const id of ids) {
        const z = C.zones[id], p = plan(id), W = z.w;
        const baked = new Set(z.squareSolid.map(([x, y]) => y * W + x));
        const own = new Set();
        for (const it of p.items) for (const [x, y] of it.tiles) { assert(baked.has(y * W + x), `${id}: ${it.kind} at ${x},${y} is baked`); eq(z.collision[y][x], '#', `${id}: ${it.kind} at ${x},${y} is solid`); own.add(y * W + x); pieces++; }
        for (const f of p.flats) for (const [x, y] of f.tiles) eq(z.collision[y][x], '.', `${id}: the ${f.kind} at ${x},${y} lies flat and is walked over`);
        // anything else baked is a gap the props wall in on every side (no one can reach it), a handful at most
        const rest = z.squareSolid.filter(([x, y]) => !own.has(y * W + x));
        assert(rest.length <= 3, `${id}: ${rest.length} walled-in gaps`);
        const R = reach4(squareOpen(z).collision, W, z.h, z.arrival), R2 = reach4(z.collision, W, z.h, z.arrival);
        for (const [x, y] of rest) { assert(R[y * W + x], `${id}: gap ${x},${y} was floor`); const ring = [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => z.collision[y + dy][x + dx] !== '.' || !R2[(y + dy) * W + x + dx]); assert(ring, `${id}: gap ${x},${y} is walled in`); }
        for (const k of ['stall', 'barrel', 'crate']) assert(p.items.some((i) => i.kind === k), `${id} has a ${k}`);
      }
      assert(src('src/render3d/ground_plan.js').includes('zone = squareOpen(zone)'), 'planSquare plans on the unbaked map');
      assert(pieces > 900, `about a thousand tiles solid in the five squares (${pieces})`);
    },
  },
  {
    name: 'squaresolid: nothing becomes unreachable, no walk to a point or way out gets longer, and no piece stands on or beside a kite master or landing, or on an inn\'s wake spot',
    fn() {
      for (const id of ids) {
        const z = C.zones[id], zo = squareOpen(z), p = plan(id), W = z.w;
        const own = new Set(z.squareSolid.map(([x, y]) => y * W + x));
        const before = reach4(zo.collision, W, z.h, z.arrival), after = reach4(z.collision, W, z.h, z.arrival);
        let lost = 0; for (let i = 0; i < W * z.h; i++) if (before[i] && !after[i] && !own.has(i)) lost++;
        eq(lost, 0, `${id}: every tile the arrival reached is still reached`);
        // the walks planSquare keeps (8-way, no corner cutting), on the baked map
        const B0 = bfs(zo, p.box, p.hub[0], p.hub[1]), B1 = bfs(z, p.box, p.hub[0], p.hub[1]);
        const idx = ([x, y]) => (y - p.box.y) * p.box.w + (x - p.box.x);
        let n = 0;
        for (const t of [...p.pois.map((q) => reachOf(B0, q.x, q.y)), ...p.exits]) { if (!t || B0.dist[idx(t)] < 0) continue; eq(B1.dist[idx(t)], B0.dist[idx(t)], `${id}: the walk to ${t} is as short`); n++; }
        assert(n >= 8, `${id}: walks checked (${n})`);
        // what the game adds at load (planSquare cannot see it): people, kite landings, inns
        const extra = [];
        for (const s of C.spawns || []) if (s.zone === id) extra.push([s.x, s.y, 1]);
        for (const f of Object.values(C.travel.flight.points)) if (f.zone === id) { extra.push([f.x, f.y, 1]); if (f.land) extra.push([...f.land, 1]); }
        for (const r of Object.values(C.travel.rides)) if (r.zone === id && r.land) extra.push([...r.land, 1]);
        for (const h of Object.values(C.travel.inns || {})) if (h && h.zone === id && h.x != null) extra.push([h.x, h.y, 0]);   // an inn's wake spot: never covered
        assert(extra.length >= 2, `${id}: load-time points found (${extra.length})`);
        for (const [x, y, r] of extra) {
          for (const it of p.items) assert(it.tiles.every(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - y)) > (it.kind === 'lamp' || it.kind === 'banner' ? 0 : r)), `${id}: ${it.kind} keeps clear of ${x},${y}`);   // a lamp post or banner pole blocks only its base
          if (before[y * W + x]) assert(after[y * W + x], `${id}: ${x},${y} still reached`);
        }
      }
    },
  },
  {
    name: 'squaresolid: with no ground kit (Low quality, phones) the same props are drawn, lighter, so no solid tile is an invisible wall',
    async fn() {
      const { dressSquareLite, squareProp, PROP_MATERIALS } = await import('../../src/render3d/ground_kit.js');
      const tris = (g) => { let n = 0; g.updateMatrixWorld(true); g.traverse((m) => { if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; }); return n; };
      for (const id of ids) {
        const z = C.zones[id], p = plan(id), terr = terrainGrid(z, TILES);
        let groups = 0, lite = 0, full = 0; const mats = new Set();
        const B = { mergeGroup(g) { groups++; lite += tris(g); g.traverse((m) => { if (m.isMesh) mats.add(m.material); }); } };
        eq(dressSquareLite(z, terr, TILES, B), p.items.length, `${id}: every planned piece is drawn`);
        eq(groups, p.items.length, `${id}: one merged group per piece`);
        for (const it of p.items) full += tris(squareProp(it.kind, it.x, it.z, it.ry, 0, p.look));
        for (const m of mats) assert(PROP_MATERIALS.includes(m), `${id}: only the shared prop materials (no new textures)`);
        assert(lite < full * 0.85, `${id}: lighter than the desktop pieces (${lite} vs ${full} triangles)`);
      }
      eq(dressSquareLite(C.zones.world, terrainGrid(C.zones.world, TILES), TILES, { mergeGroup() { throw new Error('dressed'); } }), 0, 'only the five start squares');
      const z3 = src('src/render3d/zone3d.js');
      assert(/if \(kit\) kit\.dress\(B, lamp\); else dressSquareLite\(zone, terr, tilesDb, B\)/.test(z3), 'zone3d.js draws the lite dressing when there is no kit');
    },
  },
  {
    name: 'squaresolid: an old save standing where a square barrel now is wakes on the nearest free tile',
    fn() {
      const z = C.zones.valewyn, p = plan('valewyn');
      const it = p.items.find((i) => i.kind === 'barrel');
      const [sx, sy] = it.tiles[0];
      eq(squareOpen(z).collision[sy][sx], '.', 'walkable before the bake');
      eq(z.collision[sy][sx], '#', 'solid now');
      const [tx, ty] = standTile(z, sx, sy);
      assert(spotFree(z, tx, ty), 'lands on a free tile');
      assert(Math.max(Math.abs(tx - sx), Math.abs(ty - sy)) <= 2, `beside where they stood (${tx},${ty})`);
      const { world } = newWorld(7);
      const id = world.addPlayer({ name: 'Old Save', cls: 'warden', zone: 'valewyn', x: sx, y: sy });
      const e = world.state.ents.find((q) => q.id === id);
      eq(Math.floor(e.x / TILE), tx, 'the world wakes the hero on that tile (x)');
      eq(Math.floor((e.y - 1) / TILE), ty, 'the world wakes the hero on that tile (y)');
    },
  },
];
