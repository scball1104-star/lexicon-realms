// Start-square props solid (squaresolid, BACKLOG 196, 2026-12-17). Dev only, never imported at runtime.
//
// The five start realms' town squares (Valewyn, Emberpeak, Rootbound, Saffron, the Hollow) are dressed with stalls, carts,
// barrels, crates, sacks, lamps and the rest by src/render3d/ground_plan.js planSquare. The plan is deterministic from
// the zone data, so the map build can know it: this bakes every tile a planned prop stands on solid ('#') in the zone
// module's collision, and lists those tiles in zone.squareSolid. planSquare plans on the map with those tiles open
// (ground_plan.js squareOpen), so the plan, and what is drawn, stay exactly as before.
//
//   node tools/maps/square_solid.mjs           rewrites src/data/maps/<town>.js for the five start towns (build_world.mjs
//                                               runs it last, in its own node, after the zone modules are written)
//   --check                                    changes nothing: exit 1 if a module is out of step with its plan
//
// Pieces the plan stood on or beside something the game adds at load (a kite master, his landing: the plan sees only
// the zone), or on an inn's wake spot, are listed in zone.squareSkip: the piece moves, whole, to the nearest free floor
// within 6 tiles ([kind, x, y, to x, to y]: its first tile), or when there is none it is left out ([kind, x, y]).
// Every other piece is baked, thin ones (lamp, banner) on their one base tile; flat pieces (drains, rugs) stay walkable.
// planSquare already keeps every prop off a door, NPC, quest object, node, lantern, join and the walk to each of them and
// to every way out (qa/tests/ground_kit.test.mjs). Here, after baking, every tile the arrival reached before (4-way, as
// the sim walks) is still reached, apart from the props' own tiles; a failure stops with SQUARE_SOLID_FAIL.
// Reads the zone as the game builds it (src/data/maps/index.js buildContent), so the plan is the one the renderer makes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHECK = process.argv.includes('--check');
const u = (f) => pathToFileURL(path.join(ROOT, f)).href;
const { buildContent } = await import(u('src/data/maps/index.js'));
const { planSquare, terrainGrid, squareOpen, START_TOWNS } = await import(u('src/render3d/ground_plan.js'));
const TILES = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'tiles', 'tiles.json'), 'utf8'));
const C = buildContent();
const problems = [];
let total = 0, changed = 0;
const writes = [];

/** 4-way reach from (ax, ay) over walkable tiles ('.' and the one-way steps the sim walks), as prop_solid.mjs. */
export function reach4(rows, W, H, ax, ay) {
  const seen = new Uint8Array(W * H);
  if (!rows[ay] || rows[ay][ax] !== '.') return seen;
  const q = [[ax, ay]]; seen[ay * W + ax] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= W || Y >= H || seen[Y * W + X]) continue;
      const c = rows[Y][X];
      if (c !== '.' && !((c === 'v' && dy === 1) || (c === '>' && dx === 1) || (c === '<' && dx === -1) || (c === '^' && dy === -1))) continue;
      seen[Y * W + X] = 1; q.push([X, Y]);
    }
  }
  return seen;
}

for (const id of Object.keys(START_TOWNS)) {
  const file = path.join(ROOT, 'src', 'data', 'maps', `${id}.js`);
  const text = fs.readFileSync(file, 'utf8');
  const at = text.indexOf('export default ');
  const header = text.slice(0, at);
  const mod = JSON.parse(text.slice(at + 'export default '.length).replace(/;\s*$/, ''));
  const z = C.zones[id];
  // the map as it was before any bake: the module's own collision with its baked tiles open
  const open = squareOpen(mod).collision;
  if (squareOpen(z).collision.join('\n') !== open.join('\n')) { problems.push(`${id}: the game's collision is not the module's (index.js changed it)`); continue; }
  const plan = planSquare({ ...z, squareSkip: [] }, terrainGrid(z, TILES), TILES);
  if (!plan) { problems.push(`${id}: no square plan`); continue; }
  // what the game adds to the zone at load, which planSquare cannot see (it plans on the zone alone): the people it
  // spawns (kite masters, innkeepers, foes), kite and ride landings, inn hearths. A piece on or beside one is not stood.
  // [x, y, r]: a piece within r tiles of it is not stood (people and landings: 1, so nobody is boxed in; an inn's wake
  // spot: 0, never covered, its reach is checked below like every tile)
  const extra = [];
  for (const s of C.spawns || []) if (s.zone === id) extra.push([s.x, s.y, 1]);
  for (const f of Object.values((C.travel && C.travel.flight && C.travel.flight.points) || {})) if (f.zone === id) { extra.push([f.x, f.y, 1]); if (f.land) extra.push([...f.land, 1]); }
  for (const r of Object.values((C.travel && C.travel.rides) || {})) if (r.zone === id && r.land) extra.push([...r.land, 1]);
  for (const h of Object.values((C.travel && C.travel.inns) || {})) if (h && h.zone === id && h.x != null) extra.push([h.x, h.y, 0]);
  const skip = [], items = [];
  // a thin piece (a lamp post, a banner pole) blocks only its base: it may stand beside a person or a landing, never on one
  const THIN_KIND = new Set(['lamp', 'banner']);
  const clearOf = (kind) => (tl) => !extra.some(([x, y, r]) => tl.some(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - y)) <= (THIN_KIND.has(kind) ? 0 : r)));
  const W0 = mod.w, terr = terrainGrid(z, TILES), reg = plan.region;
  const used = new Set(); for (const it of plan.items) for (const [x, y] of it.tiles) used.add(y * W0 + x); for (const f of plan.flats) for (const [x, y] of f.tiles) used.add(y * W0 + x);
  // the piece moves, whole, to the nearest free open floor within 6 tiles, clear of the point, off every kept path and
  // not jammed against another piece, so the square keeps its look; left out when there is none
  const moveTo = (it) => {
    const own = new Set(it.tiles.map(([x, y]) => y * W0 + x));
    for (let d = 1; d <= 6; d++) for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
      const tl = it.tiles.map(([x, y]) => [x + dx, y + dy]), mine = new Set(tl.map(([x, y]) => y * W0 + x));
      const ok = tl.every(([x, y]) => { const k = y * W0 + x;
        return x >= reg.x && y >= reg.y && x < reg.x + reg.w && y < reg.y + reg.h && open[y][x] === '.' && !plan.keep.has(k) && (!used.has(k) || own.has(k))
          && /^(plaza|dirt|sand|x1_peat|moss)$/.test(terr[y][x])
          && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => { const n = (y + b) * W0 + x + a; return mine.has(n) || own.has(n) || !used.has(n); }); });
      if (ok && clearOf(it.kind)(tl)) return [dx, dy];
    }
    return null;
  };
  for (const it of plan.items) {
    if (clearOf(it.kind)(it.tiles)) { items.push(it); continue; }
    const mv = moveTo(it);
    if (!mv) { skip.push([it.kind, it.tiles[0][0], it.tiles[0][1]]); continue; }
    const [dx, dy] = mv;
    for (const [x, y] of it.tiles) used.delete(y * W0 + x);
    const tl = it.tiles.map(([x, y]) => [x + dx, y + dy]); for (const [x, y] of tl) used.add(y * W0 + x);
    skip.push([it.kind, it.tiles[0][0], it.tiles[0][1], tl[0][0], tl[0][1]]);
    items.push({ ...it, x: it.x + dx, z: it.z + dy, tiles: tl });
  }
  const tiles = [];
  for (const it of items) for (const [x, y] of it.tiles) {
    if (open[y][x] !== '.') problems.push(`${id}: ${it.kind} at ${x},${y} stands on '${open[y][x]}', not open floor`);
    tiles.push([x, y]);
  }
  tiles.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const rows = open.map((r) => r.split(''));
  for (const [x, y] of tiles) rows[y][x] = '#';
  const baked = rows.map((r) => r.join(''));   // (pockets below rewrite it in place)
  // reach: everything the arrival reached before is reached after, apart from the props' own tiles
  const W = mod.w, H = mod.h, [ax, ay] = mod.arrival;
  const before = reach4(open, W, H, ax, ay), after = reach4(baked, W, H, ax, ay);
  const own = new Set(tiles.map(([x, y]) => y * W + x));
  // a floor tile the props wall in on every side (a gap between a stall and a crate, 1 or 2 tiles, nothing on it:
  // planSquare keeps every point of interest clear) is baked too, so no hero can stand where nobody can walk to
  let lost = 0, pockets = [];
  for (let i = 0; i < W * H; i++) if (before[i] && !after[i] && !own.has(i)) pockets.push([i % W, (i / W) | 0]);
  if (pockets.length) {
    const pk = new Set(pockets.map(([x, y]) => y * W + x));
    for (const p of plan.pois) if (pk.has(p.y * W + p.x)) problems.push(`${id}: the props wall in ${p.kind} at ${p.x},${p.y}`);
    for (const [x, y] of extra) if (pk.has(y * W + x)) problems.push(`${id}: the props wall in a load-time point at ${x},${y}`);
    if (pockets.length > 12) problems.push(`${id}: the props cut off ${pockets.length} tiles the arrival reached`);
    for (const [x, y] of pockets) rows[y][x] = '#';
    tiles.push(...pockets); tiles.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    baked.splice(0, baked.length, ...rows.map((r) => r.join('')));
    const again = reach4(baked, W, H, ax, ay);
    const own2 = new Set(tiles.map(([x, y]) => y * W + x));
    for (let i = 0; i < W * H; i++) if (before[i] && !again[i] && !own2.has(i)) lost++;
    if (lost) problems.push(`${id}: the props cut off ${lost} tiles the arrival reached`);
  }
  total += tiles.length;
  const next = { ...mod, collision: baked, squareSolid: tiles, squareSkip: skip };
  const out = `${header}export default ${JSON.stringify(next)};\n`;
  if (out !== text) {
    changed++;
    if (CHECK) problems.push(`${id}: module out of step with its square plan (run node tools/maps/square_solid.mjs)`);
    else writes.push([file, out]);
  }
  console.log(`  ${id}: ${items.length} props (${skip.length} moved or left out: ${skip.map((k) => k.length > 3 ? `${k[0]} ${k[1]},${k[2]} to ${k[3]},${k[4]}` : `${k[0]} ${k[1]},${k[2]} left out`).join('; ') || 'none'}), ${tiles.length} tiles solid (${pockets.length} walled-in gap${pockets.length === 1 ? '' : 's'}${pockets.length ? ' ' + pockets.map((p) => p.join(',')).join(' ') : ''}), reach lost ${lost}`);
}
if (!problems.length) for (const [file, out] of writes) fs.writeFileSync(file, out);
if (problems.length) { for (const p of problems) console.error('  ' + p); console.log(`SQUARE_SOLID_FAIL: ${problems.length}`); process.exit(1); }
console.log(`SQUARE_SOLID_OK: ${total} tiles in 5 squares, ${changed} module${changed === 1 ? '' : 's'} ${CHECK ? 'out of step' : 'rewritten'}`);
