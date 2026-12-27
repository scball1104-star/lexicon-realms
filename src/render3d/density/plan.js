// Density plans (density lane, BACKLOG 247, 2026-12-26): denser HD worlds. Pure (no three.js), so Node tests drive it.
// Used only behind the HD flag (gfx_flag.js, ?gfx=hd) on the desktop high tier (densityOn below); with the flag off,
// on a phone or at Low quality nothing here is called and every frame draws exactly as before. Render only: nothing
// here touches the sim, the tile map, the walkable cells or the collisions.
//
//   densityLevel()                     'high' | 'med' | 'low' | 'off' (setting.js: ?density=, else localStorage
//                                      lr_gfx_density, else 'high'; the Settings row "HD density", src/ui/menus.js)
//   densityOn(quality, level)          the knobs of the level (LEVELS) when the tier allows it, else null
//   denseKeep(zone, terr, masks, tilesDb)   per tile (cached per zone): walk (the sim's '.'), keep (no dressing at all:
//                                      within reach of a door, join, NPC, node, sign, hook, lantern, camp, quest spot,
//                                      the arrival), road (dirt or stone class), bld (a building footprint), door (a
//                                      building's door tile and the tiles before it)
//   denseGrassChunk(K, masks, hf, i, j, CH, lv)   short fill grass under the HD grass: [x, y, z, ry, s, shade] * n
//   denseClutterChunk(K, masks, hf, Z, zone, terr, i, j, CH, lv)   flowers, ferns, heather, branches, mossy stones and
//                                      reeds by biome: { kind: Float32Array [x, y, z, ry, s, r, g, b] * n }
//   denseProps(zone, terr, masks, tilesDb, lv, inPart)   bushes, rocks, fences, ferns, barrels, crates, sacks, buckets
//                                      and lamps: [{ kind, x, z, ry, h, ... }]. Solid-looking props stand on tiles the sim
//                                      already blocks ('#'), or hug a building wall on a walkable tile (never a road, a
//                                      square, a door's approach or a click target), so nothing new reads as a wall
//   dungeonClutter(zone, lv)           rubble and bones along a dungeon's walls (floor tiles touching rock)
//   CAPS                               the instance ceilings (tests hold them)
import { hash2 } from '../ground_plan.js';
import { regionInfo } from '../../data/maps/compose.js';
import { buildContent } from '../../data/maps/index.js';
import { densityLevel, DENSITY_NAMES } from './setting.js';

export { densityLevel };

export const LEVELS = Object.freeze({
  // grass: fill clumps per grass tile (mean); grassR: their reach round the hero (m); clutter, props: shares of the plan
  high: Object.freeze({ name: 'high', grass: 4.5, grassR: 26, clutter: 1, props: 1 }),
  med: Object.freeze({ name: 'med', grass: 2.8, grassR: 22, clutter: 0.65, props: 0.7 }),
  low: Object.freeze({ name: 'low', grass: 1.4, grassR: 18, clutter: 0.35, props: 0.4 }),
});
export const LEVEL_NAMES = DENSITY_NAMES;
export const CAPS = Object.freeze({
  grass: 60000,      // fill grass clumps drawn at once
  clutter: 9000,     // per clutter kind drawn at once
  props: 6000,       // props per zone part
  propsCell: 70,     // props per 48 m cell
  dungeon: 1800,     // per dungeon clutter kind
});
export const CLUTTER_KINDS = ['bloom', 'fern', 'heather', 'branch', 'rockm', 'reed'];
export const DUNGEON_KINDS = ['rubble', 'bone'];
export const CLUTTER_R = 28;    // m: the clutter's chunk reach round the hero
export const LOW_H = 0.6;       // m: the tallest prop on a tile with walkable ground just north of it (camera side)

/** The level's knobs on the desktop high tier (HD on, not Low quality, ground kit and grass on), else null. */
export function densityOn(quality, level = densityLevel()) {
  if (!quality || !quality.hd || quality.low || quality.ground === false || !quality.grass) return null;
  return LEVELS[level] || null;
}

const zsalt = (zone) => [...String((zone && zone.id) || 'z')].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) | 0, 7) & 0xffff;
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const WETT = /^(water|shallow|x1_tarn|ink)$/;
const ROADT = /^(dirt|plaza|lr_dfloor)$|stairs/;
const HARDT = /cliff|ledge|crag|stairs|drystone|bridge/;

// ---------- what must stay clear ----------
// reach (tiles) kept clear round each kind of spot: the click targets and the places a player must read
const KEEP_R = { npcs: 2, nodes: 2, signs: 1.5, hooks: 2, lanterns: 2, camps: 3, marks: 2, lamps: 2, spots: 2, millProps: 2, chimes: 2, mounts: 2 };
const keepCache = new WeakMap();
// the quest spots (explore objectives' `where`, world px) by zone id, in that zone's own tiles (a region's spots move
// onto the world map). Read once from the content tables, render side only.
const QUEST_KEEP_R = 2;
let questSpotsMemo = null;
export function questSpots() {
  if (questSpotsMemo) return questSpotsMemo;
  const by = new Map();
  try {
    const C = buildContent(), seen = new Set();
    const put = (w) => {
      let zone = w.zone, tx = w.x / 16, ty = w.y / 16;
      if (C.regionAt && C.regionAt[zone] && !(C.zones && C.zones[zone])) { const [ox, oy] = C.regionAt[zone]; zone = C.worldId; tx += ox; ty += oy; }
      if (!by.has(zone)) by.set(zone, []);
      by.get(zone).push([tx, ty]);
    };
    const walk = (v, d) => {
      if (!v || typeof v !== 'object' || d > 6 || seen.has(v)) return;
      seen.add(v);
      if (Array.isArray(v.where)) for (const w of v.where) if (w && typeof w.zone === 'string' && Number.isFinite(w.x) && Number.isFinite(w.y)) put(w);
      for (const k of Object.keys(v)) walk(v[k], d + 1);
    };
    for (const k of ['quests', 'sideQuests', 'bounties', 'lampQuests', 'inkQuests']) walk(C[k], 0);
  } catch (e) { /* no content: no quest spots */ }
  questSpotsMemo = by;
  return by;
}
/** Per tile masks for the scatter (cached per zone): { W, H, walk, keep, road, bld, door } (Uint8Array each). */
export function denseKeep(zone, terr, masks, tilesDb = null) {
  if (keepCache.has(zone)) return keepCache.get(zone);
  const W = zone.w, H = zone.h, N = W * H;
  const walk = new Uint8Array(N), keep = new Uint8Array(N), road = new Uint8Array(N), bld = new Uint8Array(N), door = new Uint8Array(N);
  for (let y = 0; y < H; y++) { const row = zone.collision[y] || ''; for (let x = 0; x < W; x++) if (row[x] === '.') walk[y * W + x] = 1; }
  // a road: the dirt and stone paths (peat and bracken are dirt-class ground, not paths)
  for (let i = 0; i < N; i++) { const t = terr[(i / W) | 0][i % W]; if (masks.plaza[i] || ROADT.test(t) || (masks.cls[i] === 2 && !HARDT.test(t))) road[i] = 1; }
  const disc = (a, cx, cy, r) => {
    const R = Math.ceil(r);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const x = Math.floor(cx) + dx, y = Math.floor(cy) + dy;
      if (x < 0 || y < 0 || x >= W || y >= H || dx * dx + dy * dy > r * r + 0.01) continue;
      a[y * W + x] = 1;
    }
  };
  const rect = (a, x0, y0, w, h, pad) => { for (let y = y0 - pad; y < y0 + h + pad; y++) for (let x = x0 - pad; x < x0 + w + pad; x++) if (x >= 0 && y >= 0 && x < W && y < H) a[y * W + x] = 1; };
  for (const [k, r] of Object.entries(KEEP_R)) {
    for (const o of (Array.isArray(zone[k]) ? zone[k] : [])) {
      if (o && Number.isFinite(o.x) && Number.isFinite(o.y)) disc(keep, o.x, o.y, r);
      if (o && Array.isArray(o.post)) disc(keep, o.post[0], o.post[1], r);
      if (o && Array.isArray(o.cells)) for (const [cx, cy] of o.cells) disc(keep, cx, cy, r);
    }
  }
  for (const j of [...(zone.joins || []), ...(zone.doors || [])]) rect(keep, j.x, j.y, j.w || 1, j.h || 1, 2);
  for (const p of zone.realmProps || []) rect(keep, p.x, p.y, p.w || 1, p.h || 1, 1);
  for (const g of zone.rootGates || []) for (const [cx, cy] of g.cells || []) disc(keep, cx, cy, 2);
  for (const s of zone.secrets || []) { for (const [cx, cy] of s.passage || []) disc(keep, cx, cy, 1); if (Array.isArray(s.hint)) disc(keep, s.hint[0], s.hint[1], 1.5); }
  if (Array.isArray(zone.arrival)) disc(keep, zone.arrival[0], zone.arrival[1], 3);
  for (const [qx, qy] of questSpots().get(zone.id) || []) disc(keep, qx, qy, QUEST_KEEP_R);
  const objs = (tilesDb && tilesDb.objects) || {};
  for (const d of zone.decor || []) {
    const meta = objs[d.t];
    if (!meta || meta.kind !== 'building' || !Array.isArray(meta.footprint)) continue;
    let maxY = -Infinity;
    for (const [dx, dy] of meta.footprint) { const x = d.x + dx, y = d.y + dy; if (x >= 0 && y >= 0 && x < W && y < H) bld[y * W + x] = 1; maxY = Math.max(maxY, y); }
    // the door: doorAt [dx] along the front (the footprint's south row), or its middle; its approach stays clear
    const xs = meta.footprint.map((p) => d.x + p[0]);
    const dxD = Array.isArray(meta.doorAt) ? meta.doorAt[0] : Math.floor((Math.max(...xs) - Math.min(...xs) + 1) / 2);
    const dX = Math.min(...xs) + dxD;
    for (let y = maxY - 1; y <= maxY + 3; y++) for (let x = dX - 2; x <= dX + 2; x++) if (x >= 0 && y >= 0 && x < W && y < H) door[y * W + x] = 1;
  }
  const K = { W, H, walk, keep, road, bld, door, salt: zsalt(zone) };
  keepCache.set(zone, K);
  return K;
}

// ---------- biomes ----------
// The biome of a tile, from the terrain, the zone's style and the HD facts (litter under trees, wet banks)
export function biomeAt(zone, terr, x, y, Z = null) {
  const t = terr[y][x], i = y * zone.w + x;
  if (WETT.test(t)) return 'water';
  if (Z && Z.wet[i] > 0.5) return 'bank';
  const reg = zone.regions ? regionInfo(zone, x, y) : null;
  if (zone.kind === 'town' || (reg && reg.kind === 'town')) return 'town';
  if (t === 'sand') return 'sand';
  if (t === 'moss') return 'moss';
  if (t === 'x1_heath') return 'heath';
  if (t === 'x1_moor_turf') return 'moor';
  if (t === 'x1_bracken') return 'bracken';
  if (t === 'x1_peat') return zone.style === 'forge' || zone.style === 'hollow' ? 'ash' : 'moor';
  if (Z && Z.litter[i] > 0.3) return 'forest';
  return 'meadow';
}
// flower colours (sRGB) by biome: a patch keeps one colour
const BLOOM = {
  meadow: [[0.96, 0.94, 0.86], [0.98, 0.84, 0.26], [0.52, 0.62, 0.95], [0.95, 0.56, 0.7], [0.92, 0.42, 0.22]],
  forest: [[0.95, 0.95, 0.9], [0.55, 0.6, 0.95], [0.9, 0.86, 0.5]],
  heath: [[0.72, 0.42, 0.7], [0.82, 0.6, 0.82], [0.95, 0.92, 0.9]],
  moor: [[0.95, 0.94, 0.9], [0.86, 0.8, 0.4], [0.7, 0.5, 0.72]],
  bracken: [[0.92, 0.76, 0.3], [0.95, 0.94, 0.88]],
  sand: [[0.98, 0.86, 0.36], [0.96, 0.92, 0.82]],
  moss: [[0.5, 0.75, 0.95], [0.8, 0.9, 0.98], [0.6, 0.95, 0.85]],
  ash: [[0.98, 0.55, 0.2], [0.9, 0.85, 0.7]],
  town: [[0.98, 0.84, 0.26], [0.96, 0.94, 0.86], [0.92, 0.5, 0.6]],
  bank: [[0.96, 0.9, 0.4], [0.9, 0.92, 0.95]],
};
// per tile chances by biome (before the level's share): bloom, fern, heather, branch, rockm, reed
const RATE = {
  meadow: [0.3, 0.02, 0, 0.01, 0.025, 0],
  forest: [0.1, 0.32, 0, 0.12, 0.05, 0],
  heath: [0.18, 0.01, 0.55, 0.01, 0.05, 0],
  moor: [0.08, 0.01, 0.2, 0.01, 0.09, 0],
  bracken: [0.06, 0.3, 0.12, 0.03, 0.04, 0],
  sand: [0.04, 0, 0, 0.03, 0.04, 0],
  moss: [0.16, 0.24, 0, 0.04, 0.05, 0],
  ash: [0.02, 0.02, 0, 0.04, 0.12, 0],
  town: [0.05, 0.01, 0, 0, 0.01, 0],
  bank: [0.08, 0.04, 0, 0.02, 0.06, 0.65],
};

// ---------- fill grass ----------
/** Short fill grass under the HD grass in one chunk (deterministic). [x, y, z, ry, s, shade] * n. */
export function denseGrassChunk(K, masks, hf, ci, cj, CH, lv) {
  const { W, H, grass, cls } = masks, out = [], s0 = K.salt;
  const isRoad = (x, y) => x >= 0 && y >= 0 && x < W && y < H && cls[y * W + x] === 1;
  for (let y = cj * CH; y < Math.min(H, cj * CH + CH); y++) for (let x = ci * CH; x < Math.min(W, ci * CH + CH); x++) {
    const i = y * W + x;
    if (!grass[i]) continue;
    const patch = vnoise(x / 7, y / 7, 5101 + s0);
    const edge = isRoad(x - 1, y) || isRoad(x + 1, y) || isRoad(x, y - 1) || isRoad(x, y + 1);
    const kk = (K.keep[i] ? 0.35 : 1) * (edge ? 0.5 : 1);
    const n = Math.floor(lv.grass * (0.45 + patch * 1.1) * kk + hash2(x, y, 5102 + s0));
    for (let k = 0; k < n; k++) {
      const px = x + hash2(x, y, 5110 + k), pz = y + hash2(x, y, 5140 + k);
      out.push(px, hf ? hf.at(px, pz) : 0, pz, hash2(x, y, 5170 + k) * 6.283, 0.55 + hash2(x, y, 5200 + k) * 0.4 + patch * 0.15, 0.78 + hash2(x, y, 5230 + k) * 0.32);
    }
  }
  return new Float32Array(out);
}

// ---------- clutter ----------
/** One chunk's clutter by biome (deterministic): { kind: Float32Array [x, y, z, ry, s, r, g, b] * n }. Never on a road,
 *  a square, water, a busy tile (decor, fences) or a kept spot; reeds only on a bank's dry tiles. */
export function denseClutterChunk(K, masks, hf, Z, zone, terr, ci, cj, CH, lv) {
  const { W, H } = masks, s0 = K.salt;
  const out = {}; for (const k of CLUTTER_KINDS) out[k] = [];
  const yAt = (x, z) => (hf ? hf.at(x, z) : 0);
  for (let ty = cj * CH; ty < Math.min(H, cj * CH + CH); ty++) for (let tx = ci * CH; tx < Math.min(W, ci * CH + CH); tx++) {
    const i = ty * W + tx;
    if (masks.busy[i] || masks.plaza[i] || K.road[i] || K.keep[i] || K.bld[i] || K.door[i] || (Z && Z.water[i])) continue;
    const t = terr[ty][tx];
    if (WETT.test(t) || HARDT.test(t)) continue;
    const bio = biomeAt(zone, terr, tx, ty, Z), rate = RATE[bio];
    if (!rate) continue;
    const r = (s) => hash2(tx, ty, 6000 + s0 + s);
    const patch = vnoise(tx / 5, ty / 5, 6001 + s0);
    const scr = Z ? Z.scree[i] : 0, lit = Z ? Z.litter[i] : 0;
    const put = (kind, n, sMin, sMax, col, seed) => {
      for (let k = 0; k < n; k++) {
        const px = tx + 0.1 + r(seed + k * 7) * 0.8, pz = ty + 0.1 + r(seed + k * 7 + 1) * 0.8, sh = 0.85 + r(seed + k * 7 + 3) * 0.3;
        out[kind].push(px, yAt(px, pz), pz, r(seed + k * 7 + 2) * 6.283, sMin + r(seed + k * 7 + 4) * (sMax - sMin), col[0] * sh, col[1] * sh, col[2] * sh);
      }
    };
    // flowers in patches: a patch keeps one colour
    const pal = BLOOM[bio] || BLOOM.meadow;
    if (patch > 0.5) { const n = Math.floor(rate[0] * lv.clutter * (patch - 0.3) * 4 + r(1)); if (n) put('bloom', Math.min(3, n), 0.7, 1.25, pal[Math.floor(vnoise(tx / 11, ty / 11, 6002 + s0) * pal.length * 0.999)], 10); }
    const fernK = rate[1] + lit * 0.12;
    if (r(2) < fernK * lv.clutter) put('fern', 1, 0.6, 1.15, bio === 'bracken' ? [0.56, 0.4, 0.22] : bio === 'moss' ? [0.36, 0.56, 0.46] : [0.36, 0.5, 0.24], 40);
    if (rate[2] && r(3) < rate[2] * lv.clutter * (0.5 + patch)) put('heather', 1 + (r(4) < 0.4 ? 1 : 0), 0.7, 1.3, bio === 'moor' ? [0.6, 0.5, 0.5] : [0.75, 0.55, 0.72], 60);
    if (r(5) < (rate[3] + lit * 0.05) * lv.clutter) put('branch', 1, 0.6, 1.2, bio === 'sand' ? [0.78, 0.72, 0.62] : [0.42, 0.33, 0.24], 80);
    if (r(6) < (rate[4] + scr * 0.3) * lv.clutter) put('rockm', 1, 0.6, 1.4, bio === 'sand' ? [0.78, 0.67, 0.52] : bio === 'ash' ? [0.38, 0.34, 0.32] : [0.52, 0.5, 0.47], 100);
    if (rate[5] && r(7) < rate[5] * lv.clutter) put('reed', 1 + (r(8) < 0.5 ? 1 : 0), 0.7, 1.25, [0.66, 0.72, 0.44], 120);
  }
  const res = {}; for (const k of CLUTTER_KINDS) res[k] = new Float32Array(out[k]);
  return res;
}

// ---------- props ----------
const TOWN_KINDS = ['barrel', 'crate', 'barrel', 'sack', 'crate', 'bucket', 'apples', 'fcrate'];
// each town prop at its own real height (m): a bucket is a bucket, not a barrel-sized tub
export const TOWN_H = Object.freeze({ barrel: 0.95, apples: 0.95, crate: 0.75, fcrate: 0.5, sack: 0.6, bucket: 0.32 });
// a wall-hugging prop on walkable ground only where the open ground across it is at least this many tiles (so a
// passage keeps 3 clear tiles; a 2-tile gap between houses gets nothing)
export const WALL_SPAN = 4;
/** The props for a zone (or one build part: inPart(x, y)): [{ kind, x, z, ry, h, tint? }]. rows [y0, y1) and a state
 *  object st shared between calls let a build take the zone a band of rows at a time (it yields between bands); the
 *  caps count across the bands. Returns the props of this call. */
export function denseProps(zone, terr, masks, tilesDb, lv, inPart = null, rows = null, st = null) {
  const K = denseKeep(zone, terr, masks, tilesDb), { W, H, walk, keep, road, bld, door } = K, s0 = K.salt;
  st = st || {};
  if (!st.taken) { st.out = []; st.taken = new Uint8Array(W * H); st.perCell = new Map(); }
  const { out, taken, perCell } = st, from = out.length;
  const ya = rows ? Math.max(1, rows[0]) : 1, yb = rows ? Math.min(H - 1, rows[1]) : H - 1;
  const at = (a, x, y) => x >= 0 && y >= 0 && x < W && y < H && a[y * W + x] === 1;
  const open = (x, y) => {
    if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return false;
    const i = y * W + x, t = terr[y][x];
    return !masks.busy[i] && !keep[i] && !bld[i] && !door[i] && !taken[i] && !WETT.test(t) && !HARDT.test(t) && !masks.plaza[i];
  };
  const add = (p) => {
    const ck = `${Math.floor(p.x / 48)},${Math.floor(p.z / 48)}`, n = perCell.get(ck) || 0;
    if (n >= CAPS.propsCell || out.length >= CAPS.props) return false;
    perCell.set(ck, n + 1); out.push(p); taken[Math.floor(p.z) * W + Math.floor(p.x)] = 1; return true;
  };
  // a prop on a tile with walkable ground just north of it stands between the camera and that ground: keep it low
  // (fences and lamp posts are open: rails and a post, they hide little)
  const capH = (x, y, h) => (at(walk, x, y - 1) || at(walk, x, y - 2) ? Math.min(h, LOW_H) : h);
  // the walkable run through (x, y) along (dx, dy), capped at WALL_SPAN
  const span = (x, y, dx, dy) => {
    let n = 1;
    for (let k = 1; n < WALL_SPAN && at(walk, x - dx * k, y - dy * k); k++) n++;
    for (let k = 1; n < WALL_SPAN && at(walk, x + dx * k, y + dy * k); k++) n++;
    return n;
  };
  for (let y = ya; y < yb; y++) {
    if (inPart && inPart.row && !inPart.row(y)) continue;
    for (let x = 1; x < W - 1; x++) {
      if (inPart && !inPart(x, y)) continue;
      if (!open(x, y)) continue;
      const i = y * W + x, r = (s) => hash2(x, y, 7000 + s0 + s);
      const nW = at(walk, x - 1, y), nE = at(walk, x + 1, y), nN = at(walk, x, y - 1), nS = at(walk, x, y + 1);
      const adjWalk = nW || nE || nN || nS;
      const bio = biomeAt(zone, terr, x, y, null);
      if (!walk[i]) {
        // a tile the sim already blocks: within 2 tiles of walkable ground (seen from the paths), else skip
        if (!adjWalk && !(at(walk, x - 2, y) || at(walk, x + 2, y) || at(walk, x, y - 2) || at(walk, x, y + 2))) continue;
        if (road[i]) continue;
        const nearRoad = at(road, x - 1, y) || at(road, x + 1, y) || at(road, x, y - 1) || at(road, x, y + 1);
        if (bio === 'town') {
          if (nearRoad && r(1) < 0.12 * lv.props && (x + y) % 5 === 0) { add({ kind: 'lamp', x: x + 0.5, z: y + 0.5, ry: 0, h: 2.9 }); continue; }
          if (r(2) < 0.5 * lv.props) { const kind = TOWN_KINDS[Math.floor(r(3) * TOWN_KINDS.length)]; add({ kind, x: x + 0.3 + r(4) * 0.4, z: y + 0.3 + r(5) * 0.4, ry: r(6) * 6.283, h: capH(x, y, TOWN_H[kind] * (0.9 + r(14) * 0.2)) }); }
          continue;
        }
        // fence runs where blocked meadow meets walkable ground along one axis (a field's edge)
        const fenceBand = vnoise(x / 9, y / 9, 7001 + s0) > 0.58;
        if ((bio === 'meadow' || bio === 'moor') && fenceBand && adjWalk && ((nN || nS) !== (nW || nE)) && r(7) < 0.9 * lv.props) {
          add({ kind: 'fence', x: x + 0.5, z: y + 0.5, ry: nN || nS ? 0 : Math.PI / 2, h: 0.9 });
          continue;
        }
        const k = r(8);
        if (k > 0.55 * lv.props + 0.05) continue;
        const pick = r(9);
        let p;
        if (bio === 'forest' || bio === 'moss' || bio === 'bracken') p = pick < 0.45 ? 'bush' : pick < 0.75 ? 'fernL' : 'rock';
        else if (bio === 'moor' || bio === 'heath' || bio === 'ash' || bio === 'sand') p = pick < 0.65 ? 'rock' : 'bush';
        else p = pick < 0.5 ? 'bush' : pick < 0.68 ? 'bushf' : pick < 0.88 ? 'rock' : 'fernL';
        const hh = p === 'rock' ? 0.35 + r(10) * 0.5 : p === 'fernL' ? 0.5 + r(10) * 0.3 : 0.6 + r(10) * 0.45;
        const tint = p === 'rock' ? (bio === 'sand' ? '#d8b088' : bio === 'ash' ? '#5a5450' : '#8a847a') : p === 'bush' && (bio === 'moor' || bio === 'heath') ? '#c8b060' : null;
        add({ kind: p, x: x + 0.3 + r(11) * 0.4, z: y + 0.3 + r(12) * 0.4, ry: r(13) * 6.283, h: capH(x, y, hh), tint });
        continue;
      }
      // a walkable tile: only a few low things against a building's wall, never on a road, a square or a door's approach
      if (road[i]) continue;
      const wallW = at(bld, x - 1, y), wallE = at(bld, x + 1, y), wallN = at(bld, x, y - 1);
      if (!(wallW || wallE || wallN)) continue;
      if (span(x, y, wallN ? 0 : 1, wallN ? 1 : 0) < WALL_SPAN) continue;
      if (r(20) > 0.6 * lv.props) continue;
      // hug the wall: a third of a tile from it
      const ox = wallW ? 0.22 : wallE ? 0.78 : 0.3 + r(21) * 0.4, oz = wallN ? 0.22 : 0.3 + r(22) * 0.4;
      const kind = TOWN_KINDS[Math.floor(r(23) * TOWN_KINDS.length)];
      add({ kind, x: x + ox, z: y + oz, ry: r(24) * 6.283, h: capH(x, y, Math.min(0.85, TOWN_H[kind] * (0.9 + r(25) * 0.2))), wall: true });
    }
  }
  return out.slice(from);
}

// ---------- dungeons ----------
/** Rubble and bones on floor tiles that touch rock (deterministic): { rubble, bone: Float32Array [x, y, z, ry, s, r, g, b] * n }. */
export function dungeonClutter(zone, lv) {
  const W = zone.w, H = zone.h, s0 = zsalt(zone), col = zone.collision;
  const out = { rubble: [], bone: [] };
  const keep = new Uint8Array(W * H);
  const mark = (cx, cy, r) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = cx + dx, y = cy + dy; if (x >= 0 && y >= 0 && x < W && y < H) keep[y * W + x] = 1; } };
  for (const j of [...(zone.joins || []), ...(zone.doors || [])]) for (let y = j.y; y < j.y + (j.h || 1); y++) for (let x = j.x; x < j.x + (j.w || 1); x++) mark(x, y, 2);
  for (const k of ['npcs', 'nodes', 'signs', 'hooks', 'lanterns']) for (const o of zone[k] || []) if (Number.isFinite(o.x)) mark(Math.floor(o.x), Math.floor(o.y), 2);
  if (Array.isArray(zone.arrival)) mark(zone.arrival[0], zone.arrival[1], 3);
  // a dungeon's chests and word doors (their cells, the carved face, the stones): click targets, kept bare
  const D = zone.dungeon || {};
  for (const c of D.chests || []) if (Number.isFinite(c.x)) mark(c.x, c.y, 1);
  for (const wd of D.wordDoors || []) {
    for (const [cx, cy] of wd.cells || []) mark(cx, cy, 1);
    if (wd.face) for (let fx = wd.face.x; fx < wd.face.x + (wd.face.w || 1); fx++) mark(fx, wd.face.y, 1);
    for (const [sx, sy] of wd.stones || []) mark(sx, sy, 1);
    if (wd.chest && Number.isFinite(wd.chest.x)) mark(wd.chest.x, wd.chest.y, 1);
  }
  const rock = (x, y) => x < 0 || y < 0 || x >= W || y >= H || (col[y] || '')[x] === '#';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if ((col[y] || '')[x] !== '.' || keep[y * W + x]) continue;
    const wl = rock(x - 1, y), wr = rock(x + 1, y), wu = rock(x, y - 1), wd = rock(x, y + 1);
    if (!(wl || wr || wu || wd)) continue;
    const r = (s) => hash2(x, y, 8000 + s0 + s);
    if (out.rubble.length / 8 < CAPS.dungeon && r(1) < 0.55 * lv.clutter) {
      const n = 1 + Math.floor(r(2) * 2.2);
      for (let k = 0; k < n; k++) {
        // against the wall: pulled toward the rock side
        const px = x + (wl ? 0.12 + r(10 + k) * 0.3 : wr ? 0.58 + r(10 + k) * 0.3 : 0.15 + r(10 + k) * 0.7);
        const pz = y + (wu ? 0.12 + r(20 + k) * 0.3 : wd ? 0.58 + r(20 + k) * 0.3 : 0.15 + r(20 + k) * 0.7);
        const sh = 0.8 + r(30 + k) * 0.35;
        out.rubble.push(px, 0, pz, r(40 + k) * 6.283, 0.6 + r(50 + k) * 0.8, 0.5 * sh, 0.47 * sh, 0.43 * sh);
      }
    }
    if (out.bone.length / 8 < CAPS.dungeon && r(3) < 0.05 * lv.clutter) out.bone.push(x + 0.2 + r(4) * 0.6, 0, y + 0.2 + r(5) * 0.6, r(6) * 6.283, 0.8 + r(7) * 0.4, 0.86, 0.82, 0.72);
  }
  return { rubble: new Float32Array(out.rubble), bone: new Float32Array(out.bone) };
}

export const _test = { vnoise, smooth, zsalt, KEEP_R, QUEST_KEEP_R };
