// Ground kit plan (wave 5 Track B, approved by Scott 2026-11-24): the pure half of the ground kit. No three.js and no
// DOM, so qa/tests/ground_kit.test.mjs runs it in node. ground_kit.js turns these plans into meshes.
//
//   kitOn(quality)                         is the ground kit on? (desktop quality; Low quality keeps today's ground)
//   terrainGrid(zone, tilesDb)             the terrain id per tile, as zone3d.js reads it (tests; zone3d passes its own)
//   groundMasks(zone, terr)                per tile: cls (0 grass, 1 dirt, 2 stone, 3 sand), plaza, grass, flat weight
//   heightField(zone, masks)               gentle visual-only hills: { nx, ny, sx, sz, h, at(x, z) } or null (all flat)
//   grassChunk(masks, hf, i, j, CH)        grass clump and flower spots in one CH x CH m chunk (deterministic)
//   planSquare(zone, terr, tilesDb)        the dressing for a start-realm town square: { items, flats, keep, walks, pois, hub }
//   squareOpen(zone)                       the zone as planSquare sees it: its baked square props (zone.squareSolid) open
//   planGround(zone, plan)                 the square's second ground: worn paths, flagstones, moss seams (per tile 0..255)
//   SQUARE_LOOK[zone.id]                   each start realm's own colours and clusters (Rootbound woodland, Emberpeak
//                                          volcanic, Valewyn bright, Saffron warm, Hollow night)
//   setGroundY(fn) / groundY(x, z)         the shown zone's visible ground height, for bodies and ground marks
//
// Everything here is visual only. The sim and its 20 Hz world stay flat: the masks come from the tile map the sim already
// uses, the hills fade to 0 on and near every road, square, door, water and prop, and the square dressing is placed only
// where the plan proves it blocks no path, door, NPC or quest object (planSquare). squaresolid (BACKLOG 196): the map
// build bakes the plan's prop tiles solid (tools/maps/square_solid.mjs) and lists them in zone.squareSolid; planSquare
// plans on the map with those tiles open (squareOpen), so the plan, and so the props drawn, are the same as before.
import { underAt, regionInfo } from '../data/maps/compose.js';

/** The kit is on at desktop quality unless ?ground=off (quality.ground false). Low quality keeps today's ground. */
export const kitOn = (quality) => !!quality && !quality.low && quality.ground !== false;

// ground class per terrain id; the same table as zone3d.js CLASS (a test keeps the two equal)
export const KIT_CLASS = {
  dirt: 1, x1_peat: 1, x1_bracken: 1, cliff_stairs_top: 1, cliff_stairs_mid: 1, cliff_stairs_bot: 1,
  plaza: 2, x1_drystone: 2, cliff_face: 2, x1_crag_face: 2, x1_crag_top: 2, lr_rock: 2, lr_dfloor: 2, lr_cave: 1,
  sand: 3, water: 3, shallow: 3, x1_tarn: 3, ink: 3,
};
const WET = new Set(['water', 'shallow', 'x1_tarn', 'ink']);
const HARD_ID = /cliff|ledge|crag|stairs|drystone|bridge/;

// The five start realms and their town area (regions[].id): the squares the dressing generator fills.
export const START_TOWNS = { rootbound: 'rb_library', emberpeak: 'ep_square', valewyn: 'vw_town', saffron: 'sh_town', hollow: 'nh_hub' };

export const hash2 = (x, y, s = 0) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1103515245)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Terrain id per tile, as zone3d.js buildZone reads it (legend, terrain overlays, the area's base terrain). */
export function terrainGrid(zone, tilesDb = null) {
  const W = zone.w, H = zone.h, terr = [];
  const isT = (id) => !!((tilesDb && tilesDb.terrains && tilesDb.terrains[id]) || KIT_CLASS[id] != null || /^(grass|tallgrass|moss|x1_)/.test(id));
  for (let y = 0; y < H; y++) {
    const row = [];
    for (let x = 0; x < W; x++) { const id = zone.legend[zone.ground[y][x]]; row.push(id && isT(id) ? id : underAt(zone, x, y)); }
    terr.push(row);
  }
  for (const o of zone.overlays || []) if (o.y >= 0 && o.y < H && o.x >= 0 && o.x < W && isT(o.t)) terr[o.y][o.x] = o.t;
  return terr;
}

/** Tiles under a decor piece's footprint (tiles.json objects), else its own tile. */
export function footprintTiles(d, tilesDb) {
  const meta = tilesDb && tilesDb.objects ? tilesDb.objects[d.t] : null;
  if (meta && Array.isArray(meta.footprint) && Array.isArray(meta.footprint[0])) return meta.footprint.map(([dx, dy]) => [d.x + dx, d.y + dy]);
  return [[d.x, d.y]];
}

/** Chebyshev distance (tiles) from every tile to the nearest tile where src is set; capped at cap. */
function distField(W, H, src, cap = 12) {
  const d = new Uint8Array(W * H).fill(cap);
  for (let i = 0; i < W * H; i++) if (src[i]) d[i] = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (y > 0) { v = Math.min(v, d[i - W] + 1); if (x > 0) v = Math.min(v, d[i - W - 1] + 1); if (x < W - 1) v = Math.min(v, d[i - W + 1] + 1); }
    d[i] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x; let v = d[i];
    if (x < W - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < H - 1) { v = Math.min(v, d[i + W] + 1); if (x < W - 1) v = Math.min(v, d[i + W + 1] + 1); if (x > 0) v = Math.min(v, d[i + W - 1] + 1); }
    d[i] = v;
  }
  return d;
}

/**
 * Per-tile masks from the tile map (W x H, row-major):
 *   cls    0 grass, 1 dirt or road, 2 stone (plaza, rock), 3 sand or water      plaza  1 on plaza tiles (cobbles)
 *   grass  1 where grass clumps may grow (grass class, dry land, not under a building, prop, fence or the deep canopy)
 *   flat   0..1, how much hill a tile may take (0 on and near roads, squares, water, cliffs, props, towns, NPCs, doors)
 */
// zone styles whose plaza is wooden planks (zone3d.js styleKit plaza 'wood', drawn as plank tiles): the cobble shader
// keeps off them. Only the Millrace for now; Larchhill's style also asks for wood but ships with the cobbles it has today.
const PLANK_PLAZA = new Set(['mill']);
export function groundMasks(zone, terr, { tilesDb = null } = {}) {
  const W = zone.w, H = zone.h, N = W * H;
  const cls = new Uint8Array(N), plaza = new Uint8Array(N), grass = new Uint8Array(N), hard = new Uint8Array(N), busy = new Uint8Array(N);
  const mark = (a, x, y) => { if (x >= 0 && y >= 0 && x < W && y < H) a[y * W + x] = 1; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, t = terr[y][x], c = KIT_CLASS[t] || 0;
    cls[i] = c;
    if (t === 'plaza' && !PLANK_PLAZA.has(zone.style)) plaza[i] = 1;   // cap 35: a plank plaza (the Millrace) is drawn as planks, not cobbles
    const lg = zone.legend[zone.ground[y][x]];
    const solidLine = lg && /fence|wall|drystone/.test(lg);
    if (c || WET.has(t) || HARD_ID.test(t) || (lg && HARD_ID.test(lg)) || solidLine) hard[i] = 1;
    if (solidLine) busy[i] = 1;
    const reg = zone.regions ? regionInfo(zone, x, y) : null;
    if (zone.kind === 'town' || (reg && reg.kind === 'town')) hard[i] = 1;          // towns stay flat
  }
  for (const d of zone.decor || []) {
    if (d.deep) { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) mark(busy, d.x + dx, d.y + dy); continue; }
    for (const [x, y] of footprintTiles(d, tilesDb)) { mark(hard, x, y); mark(busy, x, y); }
  }
  for (const o of zone.overlays || []) if (/^(bridge|ink_bridge)/.test(o.t)) { mark(hard, o.x, o.y); mark(busy, o.x, o.y); }
  for (const k of ['npcs', 'lanterns', 'nodes', 'signs', 'hooks']) for (const o of zone[k] || []) { mark(hard, o.x, o.y); if (o.post) mark(hard, o.post[0], o.post[1]); }
  for (const j of [...(zone.joins || []), ...(zone.doors || [])]) for (let y = j.y; y < j.y + (j.h || 1); y++) for (let x = j.x; x < j.x + (j.w || 1); x++) mark(hard, x, y);
  for (const p of zone.realmProps || []) mark(hard, p.x, p.y);
  if (zone.arrival) mark(hard, zone.arrival[0], zone.arrival[1]);
  const dist = distField(W, H, hard, 12);
  const flat = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    flat[i] = smooth(2, 7, dist[i]);
    const t = terr[(i / W) | 0][i % W];
    grass[i] = !cls[i] && !WET.has(t) && !HARD_ID.test(t) && !busy[i] ? 1 : 0;
  }
  return { W, H, cls, plaza, grass, flat, busy };
}

/** Gentle visual-only hills over the open grass (amp m at most), sampled on a vertex grid of about step m. */
export function heightField(zone, masks, { amp = 0.55, step = 2 } = {}) {
  const { W, H, flat } = masks;
  const nx = Math.max(1, Math.round(W / step)), ny = Math.max(1, Math.round(H / step));
  const sx = W / nx, sz = H / ny;
  const h = new Float32Array((nx + 1) * (ny + 1));
  const seed = [...String(zone.id || 'z')].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) | 0;
  let any = false;
  const flatAt = (x, z) => {   // bilinear over tile centres, so the fade is smooth at vertex spacing
    const fx = Math.max(0, Math.min(W - 1, x - 0.5)), fz = Math.max(0, Math.min(H - 1, z - 0.5));
    const x0 = Math.floor(fx), z0 = Math.floor(fz), x1 = Math.min(W - 1, x0 + 1), z1 = Math.min(H - 1, z0 + 1), u = fx - x0, v = fz - z0;
    return (flat[z0 * W + x0] * (1 - u) + flat[z0 * W + x1] * u) * (1 - v) + (flat[z1 * W + x0] * (1 - u) + flat[z1 * W + x1] * u) * v;
  };
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const x = i * sx, z = j * sz;
    const w = (i === 0 || j === 0 || i === nx || j === ny) ? 0 : flatAt(x, z);
    if (w <= 0) continue;
    const n = vnoise(x / 17, z / 17, seed) * 0.7 + vnoise(x / 6.5, z / 6.5, seed + 1) * 0.3;
    const v = amp * w * Math.max(0, n - 0.32) / 0.68;          // mounds only: never a hollow below the water line
    h[j * (nx + 1) + i] = v;
    if (v > 0.005) any = true;
  }
  if (!any) return null;
  const at = (x, z) => {
    const fx = Math.max(0, Math.min(nx, x / sx)), fz = Math.max(0, Math.min(ny, z / sz));
    const i0 = Math.min(nx - 1, Math.floor(fx)), j0 = Math.min(ny - 1, Math.floor(fz)), u = fx - i0, v = fz - j0;
    const r = nx + 1, a = h[j0 * r + i0], b = h[j0 * r + i0 + 1], c = h[(j0 + 1) * r + i0], d = h[(j0 + 1) * r + i0 + 1];
    // the plane's two triangles per cell (three.js PlaneGeometry splits a cell a-c-b / c-d-b): match them exactly
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
  return { nx, ny, sx, sz, h, at, amp };
}

/**
 * Grass clumps and flower spots in chunk (i, j) of CH m. Returns { grass: Float32Array [x, y, z, rot, scale, shade] * n,
 * flowers: Float32Array [x, y, z, colour index, scale] * m }. Deterministic per tile (the same every build).
 */
export function grassChunk(masks, hf, ci, cj, CH = 24, { density = 1.9 } = {}) {
  const { W, H, grass, cls } = masks;
  const g = [], f = [];
  const x0 = ci * CH, z0 = cj * CH;
  const isRoad = (x, y) => x >= 0 && y >= 0 && x < W && y < H && cls[y * W + x] === 1;
  for (let y = z0; y < Math.min(H, z0 + CH); y++) for (let x = x0; x < Math.min(W, x0 + CH); x++) {
    const i = y * W + x;
    if (!grass[i]) {
      // a few blades on the ragged edge of a road (never in a square)
      if (cls[i] === 1 && hash2(x, y, 90) < 0.12 && (grass[i - 1] || grass[i + 1] || grass[i - W] || grass[i + W])) {
        const px = x + hash2(x, y, 91), pz = y + hash2(x, y, 92);
        g.push(px, hf ? hf.at(px, pz) : 0, pz, hash2(x, y, 93) * 6.28, 0.5 + hash2(x, y, 94) * 0.3, 0.9);
      }
      continue;
    }
    const patch = vnoise(x / 9, y / 9, 77);                       // deep patches and thin patches
    const edge = isRoad(x - 1, y) || isRoad(x + 1, y) || isRoad(x, y - 1) || isRoad(x, y + 1);
    const n = Math.floor(density * (0.35 + patch * 1.3) * (edge ? 0.6 : 1) + hash2(x, y, 95));
    for (let k = 0; k < n; k++) {
      const px = x + hash2(x, y, 100 + k), pz = y + hash2(x, y, 120 + k);
      g.push(px, hf ? hf.at(px, pz) : 0, pz, hash2(x, y, 140 + k) * 6.28, 0.55 + hash2(x, y, 160 + k) * 0.4 + patch * 0.25, 0.82 + hash2(x, y, 180 + k) * 0.3);
    }
    // flowers grow in patches: a patch seeds on a few tiles, then fills its neighbours
    const fp = vnoise(x / 5, y / 5, 31);
    if (fp > 0.66 && !edge && hash2(x, y, 200) < 0.6) {
      const col = Math.floor(vnoise(x / 13, y / 13, 32) * 5) % 5;
      const m = 1 + Math.floor(hash2(x, y, 201) * 3);
      for (let k = 0; k < m; k++) {
        const px = x + hash2(x, y, 210 + k), pz = y + hash2(x, y, 220 + k);
        f.push(px, hf ? hf.at(px, pz) : 0, pz, col, 0.8 + hash2(x, y, 230 + k) * 0.5);
      }
    }
  }
  return { grass: new Float32Array(g), flowers: new Float32Array(f) };
}

// ---------- the town-square dressing ----------
// Footprints in tiles (w along x, d along y, before the 90 degree turns the planner picks).
export const PROP_FOOT = {
  stall: [3, 2], cart: [2, 2], barrel: [1, 1], crate: [1, 1], sack: [1, 1], lamp: [1, 1], flowerbox: [2, 1], banner: [1, 1], well: [3, 3], bench: [2, 1], hay: [1, 1],
  // look2 (2026-12-01): the second pass on the five start squares
  planter: [1, 1], brazier: [1, 1], jars: [1, 1], orecart: [2, 2], lampstall: [3, 2], woodpile: [2, 1],
};
// Flat pieces (drains, rugs) lie on the ground: walkable, so they may sit on a kept path, never on a point of interest.
export const FLAT_FOOT = { drain: [1, 1], rug: [2, 1] };
// A cluster is a little scene: its first piece sets the spot, the rest sit round it (dx, dy in tiles).
const CLUSTERS = [
  { name: 'market', near: 'open', parts: [['stall', 0, 0], ['crate', 3, 0], ['barrel', 3, 1], ['sack', -1, 1]] },
  { name: 'market2', near: 'open', parts: [['stall', 0, 0], ['barrel', -1, 0], ['crate', -1, 1]] },
  { name: 'cart', near: 'any', parts: [['cart', 0, 0], ['sack', 2, 0], ['sack', 2, 1], ['barrel', -1, 0]] },
  { name: 'stack', near: 'wall', parts: [['barrel', 0, 0], ['barrel', 1, 0], ['crate', 0, 1], ['crate', 2, 0]] },
  { name: 'flowers', near: 'wall', parts: [['flowerbox', 0, 0], ['flowerbox', 3, 0]] },
  { name: 'lamp', near: 'open', parts: [['lamp', 0, 0]] },
  { name: 'banner', near: 'wall', parts: [['banner', 0, 0], ['banner', 3, 0]] },
  { name: 'bench', near: 'wall', parts: [['bench', 0, 0], ['flowerbox', 2, 0]] },
];
// each realm's own scenes, added to the shared ones above (SQUARE_LOOK.extra)
const EXTRA = {
  benches: { near: 'any', parts: [['bench', 0, 0], ['bench', 0, 2], ['planter', 2, 1]] },
  planters: { near: 'any', parts: [['planter', 0, 0], ['planter', 2, 0]] },
  haycart: { near: 'any', parts: [['cart', 0, 0], ['hay', 2, 0], ['hay', 2, 1], ['hay', -1, 1]] },
  woodpile: { near: 'wall', parts: [['woodpile', 0, 0], ['crate', 2, 0], ['barrel', -1, 0]] },
  brazier: { near: 'open', parts: [['brazier', 0, 0]], small: true },
  braziers: { near: 'open', parts: [['brazier', 0, 0], ['brazier', 3, 0]] },
  ore: { near: 'any', parts: [['orecart', 0, 0], ['barrel', 2, 0], ['sack', 2, 1]] },
  forge: { near: 'wall', parts: [['woodpile', 0, 0], ['brazier', 2, 0], ['crate', 3, 0]] },
  jars: { near: 'any', parts: [['jars', 0, 0], ['jars', 1, 0], ['sack', 0, 1]] },
  spice: { near: 'open', parts: [['stall', 0, 0], ['sack', 0, 2], ['sack', 1, 2], ['jars', 2, 2]] },
  lampstall: { near: 'open', parts: [['lampstall', 0, 0], ['crate', 3, 0], ['barrel', -1, 1]] },
  lampstall2: { near: 'any', parts: [['lampstall', 0, 0], ['sack', -1, 0]] },
  single: { near: 'any', parts: [['barrel', 0, 0], ['crate', 1, 0]], small: true },
  planter1: { near: 'any', parts: [['planter', 0, 0]], small: true },
};
/** Each start realm's own look: worn path and flagstone tints (multipliers on the square's own plaza colour, so they
 *  follow its light and palette), the seam colour (sRGB hex) and strength, planter stone and flowers, the cloth on its
 *  stalls and banners, its own scenes (EXTRA), the scenes it places first (nearest the arrival), lamps it may stand,
 *  and its flat pieces (drains or rugs). */
export const SQUARE_LOOK = {
  rootbound: { path: [1.0, 0.76, 0.5], flag: [1.0, 0.94, 0.8], seam: '#4a6a2a', seamK: 1, planter: '#6e6a5a', blooms: ['#c8d8f0', '#f0e0a0', '#e8a0c0'], cloth: ['#4e6a3a', '#7a4a2a', '#b89a5a', '#3a5a6a', '#8a6a3a'], extra: ['benches', 'planters', 'haycart', 'woodpile', 'planter1', 'single'], first: ['benches', 'haycart'], lamps: 4, flat: 'drain' },
  emberpeak: { path: [0.92, 0.76, 0.64], flag: [0.98, 0.92, 0.9], seam: '#2c2622', seamK: 0.85, planter: '#4a4440', blooms: ['#e86a2a', '#f0b040'], cloth: ['#a83020', '#3a3030', '#c86a20', '#6a2a20', '#d8a040'], extra: ['brazier', 'braziers', 'ore', 'forge', 'single', 'woodpile'], first: ['braziers', 'ore'], lamps: 3, flat: 'drain' },
  valewyn: { path: [0.9, 0.72, 0.5], flag: [0.9, 0.89, 0.85], seam: '#6a9a3a', seamK: 0.9, planter: '#d8d0c0', cloth: ['#2e6ab8', '#f0ece0', '#d8b040', '#3e8a4a', '#e07a90'], extra: ['benches', 'planters', 'planter1', 'single', 'haycart'], first: ['benches', 'planters'], lamps: 3, flat: 'drain' },
  saffron: { path: [1.0, 0.8, 0.55], flag: [1.1, 0.98, 0.78], seam: '#d8c08c', seamK: 0.7, planter: '#b8683a', blooms: ['#f0d040', '#e84a6a', '#ffffff'], cloth: ['#e0a020', '#c84a20', '#2a8a8a', '#8a3a8a', '#e8d8b0'], extra: ['jars', 'spice', 'single', 'planter1'], first: ['spice', 'jars'], lamps: 3, flat: 'rug' },
  hollow: { path: [1.05, 0.9, 0.74], flag: [1.02, 1.04, 1.12], seam: '#26342c', seamK: 0.85, planter: '#4a4a50', blooms: ['#a060e0', '#6080e0'], cloth: ['#4a2a5a', '#2a4a5a', '#5a2a2a', '#3a3a4a', '#6a4a2a'], extra: ['lampstall', 'lampstall2', 'single', 'woodpile'], first: ['lamp', 'lamp', 'lampstall2'], lamps: 6, flat: 'drain' },
};

/** The points of interest in a box (tiles): NPCs, lanterns and posts, nodes, signs, hooks, spawns, joins, doors, the
 *  arrival, building doors (the gap in the footprint and the tile in front), realm props and every decor piece. */
export function squarePois(zone, box, tilesDb) {
  const pois = [];
  const inBox = (x, y) => x >= box.x - 2 && y >= box.y - 2 && x < box.x + box.w + 2 && y < box.y + box.h + 2;
  const add = (x, y, kind, r = 2) => { if (inBox(x, y)) pois.push({ x, y, kind, r }); };
  for (const n of zone.npcs || []) add(n.x, n.y, 'npc', 2);
  for (const l of zone.lanterns || []) { add(l.x, l.y, 'lantern', 2); if (l.post) add(l.post[0], l.post[1], 'lantern', 2); }
  for (const k of ['nodes', 'signs', 'hooks']) for (const o of zone[k] || []) add(o.x, o.y, k, 2);
  for (const s of zone.spawns || []) add(s.x, s.y, 'spawn', (s.wander || 0) + 2);
  for (const j of [...(zone.joins || []), ...(zone.doors || [])]) for (let y = j.y; y < j.y + (j.h || 1); y++) for (let x = j.x; x < j.x + (j.w || 1); x++) add(x, y, 'join', 2);
  if (zone.arrival) add(zone.arrival[0], zone.arrival[1], 'arrival', 3);
  for (const p of zone.realmProps || []) add(p.x, p.y, 'realm', 2);
  for (const d of zone.decor || []) {
    const meta = tilesDb && tilesDb.objects ? tilesDb.objects[d.t] : null;
    if (meta && meta.doorAt) { add(d.x + meta.doorAt[0], d.y + meta.doorAt[1], 'door', 1); add(d.x + meta.doorAt[0], d.y + meta.doorAt[1] + 1, 'door', 1); }
  }
  return pois;
}

/** 8-neighbour BFS (no cutting a solid corner) over walkable tiles ('.' in the collision map, minus extra blocked) from (sx, sy) within a box. */
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
export function bfs(zone, box, sx, sy, blocked = null) {
  const { x: bx, y: by, w, h } = box;
  const dist = new Int32Array(w * h).fill(-1), prev = new Int32Array(w * h).fill(-1);
  const ok = (x, y) => x >= bx && y >= by && x < bx + w && y < by + h && zone.collision[y] && zone.collision[y][x] !== '#' && zone.collision[y][x] !== '~' && !(blocked && blocked.has(y * zone.w + x));
  if (!ok(sx, sy)) return { dist, prev, box };
  const q = [(sy - by) * w + (sx - bx)]; dist[q[0]] = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi], x = bx + (i % w), y = by + ((i / w) | 0);
    for (const [dx, dy] of N8) {
      const nx = x + dx, ny = y + dy;
      if (!ok(nx, ny) || (dx && dy && (!ok(x + dx, y) || !ok(x, y + dy)))) continue;
      const ni = (ny - by) * w + (nx - bx);
      if (dist[ni] >= 0) continue;
      dist[ni] = dist[i] + 1; prev[ni] = i; q.push(ni);
    }
  }
  return { dist, prev, box };
}
/** The nearest walkable tile to (x, y) that the search reached (a POI on a solid tile: the spot you talk to it from). */
export function reachOf(B, x, y, R = 3) {
  const { box: { x: bx, y: by, w, h }, dist } = B;
  let best = null, bd = 1e9;
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const tx = x + dx, ty = y + dy;
    if (tx < bx || ty < by || tx >= bx + w || ty >= by + h) continue;
    const i = (ty - by) * w + (tx - bx);
    if (dist[i] < 0) continue;
    const s = Math.abs(dx) + Math.abs(dy);
    if (s < bd) { bd = s; best = [tx, ty]; }
  }
  return best;
}

/** The zone as planSquare plans on it: the map with the tiles the map build baked solid for the square's own props
 *  (zone.squareSolid, [[x, y], ...], tools/maps/square_solid.mjs) open again. The zone itself when it has none. */
const openCache = new WeakMap();
export function squareOpen(zone) {
  if (!zone || !Array.isArray(zone.squareSolid) || !zone.squareSolid.length) return zone;
  if (openCache.has(zone)) return openCache.get(zone);
  const rows = new Map();
  for (const [x, y] of zone.squareSolid) { if (!rows.has(y)) rows.set(y, zone.collision[y].split('')); rows.get(y)[x] = '.'; }
  const collision = zone.collision.slice();
  for (const [y, r] of rows) collision[y] = r.join('');
  const z = { ...zone, collision };
  openCache.set(zone, z);
  return z;
}

/**
 * Plan the dressing of a start realm's town square (START_TOWNS). Returns null for any other zone.
 * { items: [{ kind, x, z, ry, tiles: [[x, y]] }], keep: Set(tile index), pois, hub: [x, y], box }
 * Rules (qa/tests/ground_kit.test.mjs checks each): an item stands only on open floor of the square (walkable, plaza,
 * dirt or sand), never on a keep-clear tile: within r of a point of interest (NPC, lantern, node, door, join, the
 * arrival, a realm prop), within 1 of the shortest walk from the town's lantern to each point and to the middle of each
 * way out of the square, or within 1 of any decor piece. So with every item treated as solid, every point and exit is still reached
 * by a path exactly as short as before.
 */
export function planSquare(zone, terr, tilesDb = null, { max = 140, fillR = 16 } = {}) {
  zone = squareOpen(zone);   // squaresolid: plan on the map as it was before its props were baked solid
  const rid = START_TOWNS[zone.id];
  const reg = rid && (zone.regions || []).find((r) => r.id === rid);
  if (!reg) return null;
  const look = SQUARE_LOOK[zone.id] || {};
  const W = zone.w;
  const box = { x: Math.max(0, reg.x - 6), y: Math.max(0, reg.y - 6), w: 0, h: 0 };
  box.w = Math.min(W, reg.x + reg.w + 6) - box.x; box.h = Math.min(zone.h, reg.y + reg.h + 6) - box.y;
  const inReg = (x, y) => x >= reg.x && y >= reg.y && x < reg.x + reg.w && y < reg.y + reg.h;
  const walk = (x, y) => x >= 0 && y >= 0 && x < W && y < zone.h && zone.collision[y][x] === '.';
  const lantern = (zone.lanterns || []).find((l) => inReg(l.x, l.y));
  const hub = lantern ? [lantern.x, lantern.y] : zone.arrival.slice();
  const pois = squarePois(zone, box, tilesDb);
  const keep = new Set(), walks = new Set(), decorNear = new Set();
  const K = (x, y) => y * W + x;
  const grow = (x, y, r, into = keep) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) into.add(K(x + dx, y + dy)); };
  for (const p of pois) grow(p.x, p.y, p.r);
  for (const d of zone.decor || []) for (const [x, y] of footprintTiles(d, tilesDb)) { grow(x, y, 1); grow(x, y, 1, decorNear); }
  // ways out: the middle of each run of walkable tiles along each side of the square
  const exits = [];
  const sides = [[...Array(reg.w).keys()].map((i) => [reg.x + i, reg.y]), [...Array(reg.w).keys()].map((i) => [reg.x + i, reg.y + reg.h - 1]),
    [...Array(reg.h).keys()].map((i) => [reg.x, reg.y + i]), [...Array(reg.h).keys()].map((i) => [reg.x + reg.w - 1, reg.y + i])];
  for (const side of sides) {
    let run = [];
    for (const t of [...side, null]) {
      if (t && walk(t[0], t[1])) { run.push(t); continue; }
      if (run.length) exits.push(run[run.length >> 1]);
      run = [];
    }
  }
  const B = bfs(zone, box, hub[0], hub[1]);
  // walks: the tiles a walk to a door or a way out crosses (the worn paths planGround draws; walks to NPCs and quest
  // objects are kept clear too, but not worn)
  const trace = (tx, ty, worn) => {
    const t = reachOf(B, tx, ty); if (!t) return;
    let i = (t[1] - box.y) * box.w + (t[0] - box.x);
    while (i >= 0) { const x = box.x + (i % box.w), y = box.y + ((i / box.w) | 0); grow(x, y, 1); if (worn) walks.add(K(x, y)); i = B.prev[i]; }
  };
  for (const p of pois) trace(p.x, p.y, p.kind === 'door' || p.kind === 'join');
  for (const [x, y] of exits) trace(x, y, true);
  // open floor of the square
  const floorOk = (x, y) => inReg(x, y) && walk(x, y) && !keep.has(K(x, y)) && /^(plaza|dirt|sand|x1_peat|moss)$/.test(terr[y][x]);
  // how near a wall (a solid tile or the square's edge): wall clusters hug walls, open ones stand in open floor
  const wallD = (x, y) => { for (let r = 1; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; if (!walk(x + dx, y + dy)) return r; } return 5; };
  const items = [], used = new Set();
  const spots = [];
  // nearest the town's lantern first (what a player sees on arrival), shuffled a little
  for (let y = reg.y; y < reg.y + reg.h; y++) for (let x = reg.x; x < reg.x + reg.w; x++) if (floorOk(x, y)) spots.push([x, y, Math.hypot(x - hub[0], (y - hub[1]) * 1.4) + hash2(x, y, zone.w) * 10]);
  spots.sort((a, b) => a[2] - b[2]);
  const placed = [];
  const clusters = [...CLUSTERS, ...(look.extra || []).map((n) => ({ name: n, ...EXTRA[n] }))];
  // the most of a kind one square stands: lights stay a handful, fillers do not crowd out the scenes
  const caps = { lamp: look.lamps || 3, brazier: 6, lampstall: 4, planter: 10, jars: 8, hay: 6, orecart: 3, woodpile: 4, bench: 8 };
  const count = {};
  // a scene at (sx, sy): the first of `order` whose every piece stands on free open floor, or null
  const fitAt = (sx, sy, order) => {
    // a cluster may be transposed (tr) and mirrored on either axis (mx, my): footprints stay whole-tile rectangles
    const tr = hash2(sx, sy, 8) < 0.5, mx = hash2(sx, sy, 11) < 0.5 ? 1 : -1, my = hash2(sx, sy, 12) < 0.5 ? 1 : -1;
    for (const c of order) {
      const p = [];
      let fits = true;
      for (const [kind, dx, dy] of c.parts) {
        const ox = (tr ? dy : dx) * mx, oy = (tr ? dx : dy) * my;
        const [fw, fd] = PROP_FOOT[kind];
        const [w, d] = tr ? [fd, fw] : [fw, fd];
        const x0 = sx + ox - (mx < 0 ? w - 1 : 0), y0 = sy + oy - (my < 0 ? d - 1 : 0);
        const tiles = [];
        for (let y = y0; y < y0 + d; y++) for (let x = x0; x < x0 + w; x++) tiles.push([x, y]);
        if (!tiles.every(([x, y]) => floorOk(x, y) && !used.has(K(x, y)) && !p.some((q) => q.tiles.some(([a, b]) => a === x && b === y)))) { fits = false; break; }
        const ry = (tr ? Math.PI / 2 : 0) + (my < 0 ? Math.PI : 0);
        p.push({ kind, x: x0 + w / 2, z: y0 + d / 2, ry: ROUND.has(kind) ? hash2(x0, y0, 9) * 6.28 : ry + (hash2(x0, y0, 10) - 0.5) * 0.2, tiles });
      }
      if (fits && p.length) { p.scene = c.name; return p; }
    }
    return null;
  };
  const commit = (plan, sx, sy) => {
    for (const it of plan) { for (const [x, y] of it.tiles) used.add(K(x, y)); items.push(it); count[it.kind] = (count[it.kind] || 0) + 1; }
    count['@' + plan.scene] = (count['@' + plan.scene] || 0) + 1;
    placed.push([sx, sy]);
  };
  const nearest = (sx, sy) => placed.reduce((m, [a, b]) => Math.min(m, Math.abs(a - sx) + Math.abs(b - sy)), 99);
  // the realm's first scenes (SQUARE_LOOK.first): on the free floor nearest the arrival, what a new player sees first
  // (Hollow's lit lamps, Rootbound's benches and hay cart, Emberpeak's braziers)
  const arr = zone.arrival || hub;
  const byArrival = spots.map(([x, y]) => [x, y, Math.hypot(x - arr[0], (y - arr[1]) * 1.4)]).sort((a, b) => a[2] - b[2]);
  for (const want of look.first || []) {
    const c = clusters.find((q) => q.name === want);
    if (!c) continue;
    for (const [sx, sy] of byArrival) {
      if (nearest(sx, sy) < 3) continue;
      const plan = fitAt(sx, sy, [c]);
      if (plan) { commit(plan, sx, sy); break; }
    }
  }
  // every quarter of the arrival view (about 26 x 19 tiles round the arrival, the 1600 x 900 first screen) gets a few
  // props, where its open floor allows: small scenes, nearest the middle of that quarter first
  const fillers = clusters.filter((c) => c.small);
  for (const [qx, qy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const inQ = (x, y) => (x - arr[0]) * qx >= 1 && (x - arr[0]) * qx <= 13 && (y - arr[1]) * qy >= 1 && (y - arr[1]) * qy <= (qy < 0 ? 10 : 9);
    let have = items.filter((it) => inQ(Math.floor(it.x), Math.floor(it.z))).length;
    const cx = arr[0] + qx * 7, cy = arr[1] + qy * 5;
    for (const [sx, sy] of spots.filter(([x, y]) => inQ(x, y)).sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy))) {
      if (have >= 3) break;
      if (nearest(sx, sy) < 3) continue;
      const order = fillers.map((c, i) => [c, hash2(sx, sy, 17 + i)]).sort((a, b) => a[1] - b[1]).map((e) => e[0]);
      const plan = fitAt(sx, sy, order);
      if (plan) { commit(plan, sx, sy); have += plan.length; }
    }
  }
  // then two passes: the scenes, spread round the square; then one-piece fillers (a brazier, a planter, a barrel and
  // crate) in the gaps left between them
  // (the fillers only round the arrival, so the far square keeps its open floor for townsfolk and walking)
  for (const fill of [false, true]) for (const [sx, sy] of spots) {
    if (items.length >= (fill ? max : max - 30)) break;      // the scenes leave room for the fillers
    if (fill && Math.hypot(sx - arr[0], sy - arr[1]) > fillR) continue;
    const near = nearest(sx, sy);
    if (near < (fill ? 4 : 6)) continue;
    const wd = wallD(sx, sy);
    const capped = (c) => c.parts.some(([kind]) => (count[kind] || 0) >= (caps[kind] == null ? 99 : caps[kind])) || (c.small && (count['@' + c.name] || 0) >= 12);
    const pool = clusters.filter((c) => (c.near === 'wall' ? wd <= 2 : c.near === 'open' ? wd >= 2 : true) && !!c.small === fill && !capped(c));
    if (!pool.length) continue;
    // try the scenes in an order picked per spot until one fits
    const order = pool.map((c, i) => [c, hash2(sx, sy, 7 + i)]).sort((a, b) => a[1] - b[1]).map((e) => e[0]);
    const plan = fitAt(sx, sy, order);
    if (plan) commit(plan, sx, sy);
  }
  // flat pieces: drains beside the worn paths, or rugs laid out by the stalls (Saffron). Never on or next to a point
  // of interest, a decor piece or a prop; drains at least 7 tiles apart.
  const flats = [];
  const poiNear = new Set(); for (const p of pois) grow(p.x, p.y, 1, poiNear);
  const flatOk = (x, y) => inReg(x, y) && walk(x, y) && !poiNear.has(K(x, y)) && !decorNear.has(K(x, y)) && !used.has(K(x, y)) && terr[y][x] === 'plaza';
  const spaced = (x, y, r) => flats.every((f) => Math.max(Math.abs(f.tiles[0][0] - x), Math.abs(f.tiles[0][1] - y)) >= r);
  if (look.flat === 'drain') {
    for (const k of [...walks].sort((a, b) => a - b)) {
      const x = k % W, y = (k / W) | 0;
      if (Math.abs(x - hub[0]) + Math.abs(y - hub[1]) < 3 || hash2(x, y, 41) > 0.3 || !spaced(x, y, 7)) continue;
      // beside the path, not in its middle: the drain sits on the edge of the worn lane
      const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [x + dx, y + dy]).find(([a, b]) => !walks.has(K(a, b)) && flatOk(a, b));
      if (!side) continue;
      flats.push({ kind: 'drain', x: side[0] + 0.5, z: side[1] + 0.5, ry: side[0] !== x ? Math.PI / 2 : 0, tiles: [side] });
      used.add(K(side[0], side[1]));
    }
  } else if (look.flat === 'rug') {
    for (const it of items) {
      if (it.kind !== 'stall' && it.kind !== 'jars') continue;
      const xs = it.tiles.map((t) => t[0]), ys = it.tiles.map((t) => t[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      for (const [rx, ry, turn] of [[x0, y1 + 1, 0], [x0, y0 - 1, 0], [x1 + 1, y0, 1], [x0 - 1, y0, 1]]) {
        const tiles = turn ? [[rx, ry], [rx, ry + 1]] : [[rx, ry], [rx + 1, ry]];
        if (!tiles.every(([a, b]) => flatOk(a, b)) || !spaced(rx, ry, 3)) continue;
        flats.push({ kind: 'rug', x: turn ? rx + 0.5 : rx + 1, z: turn ? ry + 1 : ry + 0.5, ry: turn ? Math.PI / 2 : 0, tiles });
        for (const [a, b] of tiles) used.add(K(a, b));
        break;
      }
    }
  }
  // squaresolid: a piece the map build found on or beside something the game adds to the square at load (a kite
  // master and his landing; zone.squareSkip, tools/maps/square_solid.mjs) is not stood there: it moves, whole, to the
  // free floor the build picked ([kind, x, y, to x, to y]: its first tile), or it is left out ([kind, x, y])
  const skip = new Map((zone.squareSkip || []).map((s) => [`${s[0]} ${s[1]},${s[2]}`, s.length > 3 ? [s[3], s[4]] : null]));
  const kept = [];
  for (const it of items) {
    const k = `${it.kind} ${it.tiles[0][0]},${it.tiles[0][1]}`;
    if (!skip.has(k)) { kept.push(it); continue; }
    const to = skip.get(k);
    if (to) { const dx = to[0] - it.tiles[0][0], dy = to[1] - it.tiles[0][1]; kept.push({ ...it, x: it.x + dx, z: it.z + dy, tiles: it.tiles.map(([x, y]) => [x + dx, y + dy]) }); }
  }
  return { items: kept, flats, keep, walks, pois, hub, box, exits, region: reg, look };
}
const ROUND = new Set(['barrel', 'sack', 'jars', 'planter', 'brazier']);

/**
 * The square's second ground (look2, 2026-12-01): per tile 0..255, inside the square only (0 elsewhere, so every other
 * zone draws exactly as before):
 *   path  worn earth along the walks from the town's lantern to every door, NPC and way out (the kept lanes)
 *   flag  flagstones round the lantern and the well, and a doorstep at each door
 *   seam  moss, grass, ash or drifted sand in the gaps: thick by the walls, in loose patches on open floor, thin on paths
 * ground_kit.js packs these into its mask texture (G, B, A) and the cobble shader draws them.
 */
export function planGround(zone, plan) {
  zone = squareOpen(zone);   // squaresolid: the seams hug the walls as before, not the baked props
  const W = zone.w, H = zone.h, N = W * H;
  const path = new Uint8Array(N), flag = new Uint8Array(N), seam = new Uint8Array(N);
  if (!plan) return { path, flag, seam };
  const reg = plan.region, look = plan.look || {};
  const inReg = (x, y) => x >= reg.x && y >= reg.y && x < reg.x + reg.w && y < reg.y + reg.h;
  const walk = (x, y) => x >= 0 && y >= 0 && x < W && y < H && zone.collision[y][x] === '.';
  const put = (a, x, y, v) => { if (inReg(x, y)) { const i = y * W + x; if (v > a[i]) a[i] = Math.min(255, Math.round(v)); } };
  // worn paths: the walk itself, fading over two tiles
  for (const k of plan.walks) {
    const x = k % W, y = (k / W) | 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const r = Math.max(Math.abs(dx), Math.abs(dy));
      put(path, x + dx, y + dy, r === 0 ? 255 : r === 1 ? 95 : 20);
    }
  }
  // flagstones: a round apron on the lantern and the well, doorsteps
  const centres = [plan.hub];
  for (const d of zone.decor || []) if (d.t === 'well' && inReg(d.x, d.y)) centres.push([d.x + 1, d.y + 1]);
  for (const [cx, cy] of centres) {
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
      const r = Math.hypot(dx, dy * 1.1), edge = 2.3 + 1.4 * vnoise((cx + dx) / 2.5, (cy + dy) / 2.5, 57);   // a ragged rim
      put(flag, cx + dx, cy + dy, 255 * (1 - Math.max(0, Math.min(1, (r - edge) / 1.3))));
    }
  }
  for (const p of plan.pois) if (p.kind === 'door') for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) put(flag, p.x + dx, p.y + dy, dx || dy ? 140 : 255);
  // seams: by the walls (any solid tile within 2), and loose patches on open floor
  const k = look.seamK == null ? 1 : look.seamK;
  for (let y = reg.y; y < reg.y + reg.h; y++) for (let x = reg.x; x < reg.x + reg.w; x++) {
    if (!walk(x, y)) continue;
    let wd = 3;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (!walk(x + dx, y + dy)) wd = Math.min(wd, Math.max(Math.abs(dx), Math.abs(dy)));
    const n = vnoise(x / 4.5, y / 4.5, 53), n2 = vnoise(x / 2.2, y / 2.2, 54);
    let v = wd === 1 ? 0.55 + 0.45 * n2 : wd === 2 ? 0.25 + 0.35 * n2 : 0;
    v = Math.max(v, Math.max(0, n - 0.58) / 0.42 * 1.4 * (0.6 + 0.4 * n2));
    v *= 1 - (path[y * W + x] / 255) * 0.95;
    v *= 1 - (flag[y * W + x] / 255) * 0.6;
    put(seam, x, y, 255 * Math.min(1, v * k));
  }
  return { path, flag, seam };
}

// ---------- the shown zone's ground height (renderer3d.js sets it; actors.js and the ground marks read it) ----------
let curY = null;
/** Set the shown zone's visible ground height function (x, z in m) or null (flat: today's ground). */
export function setGroundY(fn) { curY = typeof fn === 'function' ? fn : null; }
/** The visible ground height at (x, z) m in the shown zone (0 when flat or the kit is off). */
/** Deck planks (zone overlays bridge_*) are drawn DECK_Y over the ground; a body on one stands on them (propfix: every
 *  bridge and pier used to swallow its walkers to the ankle). h: the ground under it, or null. The step up is eased over
 *  the first STEP_M of the deck, only where the deck meets walkable ground, never along its water sides. */
export const DECK_H = 0.13, STEP_M = 0.25;
export function deckGround(zone, h = null) {
  const deck = new Set();
  for (const o of zone.overlays || []) if (/^bridge_/.test(o.t) && !/piles|arch/.test(o.t)) deck.add(o.y * zone.w + o.x);
  if (!deck.size) return h;
  const on = (x, y) => deck.has(y * zone.w + x);
  const land = (x, y) => x >= 0 && y >= 0 && x < zone.w && y < zone.h && !on(x, y) && zone.collision[y][x] === '.';
  return (x, z) => {
    const g = h ? h(x, z) : 0, i = Math.floor(x), j = Math.floor(z);
    if (i < 0 || i >= zone.w || !on(i, j)) return g;
    const fx = x - i, fz = z - j;
    let d = STEP_M;
    if (land(i - 1, j)) d = Math.min(d, fx); if (land(i + 1, j)) d = Math.min(d, 1 - fx);
    if (land(i, j - 1)) d = Math.min(d, fz); if (land(i, j + 1)) d = Math.min(d, 1 - fz);
    return g + DECK_H * d / STEP_M;
  };
}
export function groundY(x, z) { return curY ? curY(x, z) : 0; }
