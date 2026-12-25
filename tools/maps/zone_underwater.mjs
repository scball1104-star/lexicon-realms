// Under the Water (D:/LQOnline/underwater/BRIEF.md): the small underwater zones, generated (dev tool, deterministic,
// never at runtime; it reads nothing outside this repo). Slice 1: the Larchwater Pool and the Under-Bridge Grotto.
// Slice 2: the Kennel Sump (quest 3, the Gill Charm) and six caves under old maps (the retrofit spots), and kelp nodes.
//
//   node tools/maps/zone_underwater.mjs          writes every zone's src/data/maps/<id>.js
//   node tools/maps/zone_underwater.mjs --check  builds both and checks them, writes nothing (exit 1 on a failure)
//
// An underwater zone is a plain 2D zone (CONTRACTS 6) the sim walks like any other: the sea floor is the map, rock and kelp
// walls are its collision. Depth is a place on the map, never a height (the brief's one rule): `underwater.bands` paints
// every tile with a band (1 The Shallows .. 4 The Trench; slice 1 is band 1 only). `underwater.pockets` are air pockets
// (a breath refill inside their radius), `underwater.shafts` the rise shafts (a column of light; each is also a join back
// to the surface), `underwater.surface` where the Rise button and a fall put a hero (a dry bank beside the dive spot),
// `underwater.kelp` the kelp cells the look draws as stalks (they block like rock), `underwater.kelpNodes` (slice 2) the
// kelp a swimmer can gather for the Kelp Draught (an open tile beside a kelp bed; src/sim/swim.js spawns them).
//
// The zone is kind 'field' with `mounts: false` (no copies, no dungeon rules: both friends dive into the same water), its
// own fog and light (`atmos`, read by src/render3d/renderer3d.js applySky) and `underwater` for the look module
// (src/render3d/underwater3d.js, loaded only when an underwater zone is first built).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function hash01(x, y, salt = 0) {
  let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(salt, 83492791)) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ground chars: '#' rock (x1_crag_face: the 3D rock wall), '.' sand, ',' silt, 'k' kelp (blocks; drawn as stalks)
const LEGEND = { '#': 'x1_crag_face', '.': 'sand', ',': 'x1_peat', k: 'x1_peat' };
const SOLID = new Set(['#', 'k']);
// band 1, the Shallows: bright teal water, sun ripples on the floor (the brief's band table)
export const SHALLOWS_ATMOS = { hemi: '#8fe0dc', ground: '#2e5a52', hemiK: 1.55, env: 0.16, fog: '#1a6e78', near: 3, far: 30, grade: [0.9, 1.03, 1.08], desat: 0.12, vig: 1.15 };

class Grid {
  constructor(w, h) { this.w = w; this.h = h; this.g = Array.from({ length: h }, () => Array(w).fill('#')); }
  at(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.g[y][x] : '#'; }
  set(x, y, c) { if (x >= 1 && y >= 1 && x < this.w - 1 && y < this.h - 1) this.g[y][x] = c; }
  /** an open basin: an ellipse with a ragged edge (never the outer ring: the zone edge is always rock) */
  basin(cx, cy, rx, ry, salt) {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      const wob = 0.82 + 0.3 * hash01(Math.floor(x / 2), Math.floor(y / 2), salt);
      if (dx * dx + dy * dy <= wob) this.set(x, y, '.');
    }
  }
  /** a channel along a polyline, `w` tiles wide */
  channel(pts, w) {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2 + 1;
      for (let k = 0; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
        for (let dy = -w / 2; dy < w / 2; dy++) for (let dx = -w / 2; dx < w / 2; dx++) this.set(Math.round(x + dx), Math.round(y + dy), '.');
      }
    }
  }
  silt(salt) { for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (this.g[y][x] === '.' && hash01(x, y, salt) < 0.22) this.g[y][x] = ','; }
  kelp(cx, cy, r, salt) {
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      if (this.at(x, y) === '#') continue;
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r + 0.5 && hash01(x, y, salt) < 0.8) this.set(x, y, 'k');
    }
  }
  clear(x, y, r = 1) { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (this.at(x + dx, y + dy) !== '#' || (dx === 0 && dy === 0)) this.set(x + dx, y + dy, '.'); }
  rows() { return this.g.map((r) => r.join('')); }
}

/** BFS over walkable cells from (x, y): a Uint8Array, 1 = reachable. */
export function reachFrom(collision, w, h, x0, y0) {
  const seen = new Uint8Array(w * h), q = [[x0, y0]];
  seen[y0 * w + x0] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[ny * w + nx] || collision[ny][nx] !== '.') continue;
      seen[ny * w + nx] = 1; q.push([nx, ny]);
    }
  }
  return seen;
}

function finish(G, spec) {
  // a pocket of open floor walled in by kelp or rock is filled: every open tile is reachable from the landing
  {
    const coll = G.g.map((r) => r.map((c) => (SOLID.has(c) ? '#' : '.')).join(''));
    const seen = reachFrom(coll, G.w, G.h, spec.arrival[0], spec.arrival[1]);
    for (let y = 0; y < G.h; y++) for (let x = 0; x < G.w; x++) if (!SOLID.has(G.g[y][x]) && !seen[y * G.w + x]) G.g[y][x] = '#';
  }
  const ground = G.rows();
  const collision = ground.map((r) => [...r].map((c) => (SOLID.has(c) ? '#' : '.')).join(''));
  const kelp = [];
  ground.forEach((r, y) => [...r].forEach((c, x) => { if (c === 'k') kelp.push([x, y]); }));
  const bands = ground.map((r) => '1'.repeat(r.length));
  const shaft = spec.shaft;
  return {
    id: spec.id, name: spec.name, kind: 'field', w: G.w, h: G.h, music: spec.music, flavour: spec.flavour,
    levels: spec.levels, mounts: false, under: 'sand', style: 'underwater',
    lighting: { tint: 'none', dark: 0.2 }, atmos: SHALLOWS_ATMOS,
    palette: { sand: '#a8a27a', x1_peat: '#4a5a3a', x1_crag_face: '#3e4a48' },
    arrival: spec.arrival,
    areas: [{ id: spec.id, name: spec.name, x: 0, y: 0, w: G.w, h: G.h, levels: spec.levels }],
    lanterns: [], npcs: [], signs: [], hooks: [],
    spawns: spec.spawns.map(([mob, level, x, y, group]) => ({ mob, level, x, y, wander: 2, respawn: 90, group })),
    nodes: spec.nodes.map((n) => ({ respawn: 30, channel: 0, perPlayer: true, sprite: 'node', ...n })),
    secrets: spec.secrets,
    joins: [{ x: shaft[0], y: shaft[1], w: shaft[2] || 1, h: 1, to: spec.surface.zone, tx: spec.surface.x, ty: spec.surface.y, dir: 'down', rise: true }],
    legend: LEGEND, ground, collision, overlays: [], decor: [], overhead: [],
    underwater: {
      bands, pockets: spec.pockets.map(([x, y, r]) => ({ x, y, r })), shafts: [{ x: shaft[0], y: shaft[1], w: shaft[2] || 1 }],
      kelp, surface: { ...spec.surface }, dive: spec.dive,
      ...(spec.kelpNodes ? { kelpNodes: spec.kelpNodes.map(([x, y]) => [x, y]) } : {}),
    },
  };
}

/** The Larchwater Pool (about 48 by 32): under the deep water by the Larchwater Meads, Larchhill (quest 1). */
export function buildPool() {
  const G = new Grid(48, 32);
  G.basin(25, 17, 20, 12.5, 11);
  G.channel([[5, 2], [6, 6], [11, 10]], 4);          // from the rise shaft down into the basin
  G.basin(38, 24, 8, 6, 12);                         // the east hollow, past the kelp
  G.silt(13);
  for (const [x, y, r] of [[18, 12, 2], [30, 9, 2], [33, 20, 2], [14, 23, 1], [24, 25, 1], [40, 14, 1]]) G.kelp(x, y, r, 14 + x);
  // keep the paths clear: the landing, the pockets, the nodes and the way between them
  for (const [x, y] of [[5, 4], [5, 3], [6, 5], [24, 16], [40, 26], [13, 21], [31, 12], [42, 22], [10, 10]]) G.clear(x, y, 1);
  G.set(5, 1, '.'); G.set(6, 1, '.'); G.set(5, 2, '.'); G.set(6, 2, '.');
  const kelpNodes = [[21, 12], [33, 17], [26, 25]];       // slice 2: kelp to gather, beside three of the beds
  for (const [x, y] of kelpNodes) G.clear(x, y, 0);
  return finish(G, {
    kelpNodes,
    id: 'larchwater_pool', name: 'The Larchwater Pool', music: 'valley', levels: [22, 23],
    flavour: 'Under the meads the river opens into a still green room. Something down here likes shiny things.',
    arrival: [5, 4], shaft: [5, 1, 2],
    surface: { zone: 'larchhill', x: 712, y: 266 }, dive: 'uw_dive_larchwater',
    pockets: [[24, 16, 2], [40, 26, 2]],
    spawns: [['uw_reed_eel', 22, 27, 21, 'lwp_eels'], ['uw_reed_eel', 23, 36, 11, 'lwp_eels_b'], ['uw_glass_jelly', 22, 16, 18, 'lwp_jelly'], ['uw_glass_jelly', 22, 38, 25, 'lwp_jelly_b']],
    nodes: [
      { id: 'uw_net_weight_a', name: 'A Lead Net Weight', item: 'uw_net_weight', x: 13, y: 21 },
      { id: 'uw_net_weight_b', name: 'A Lead Net Weight', item: 'uw_net_weight', x: 31, y: 12 },
      { id: 'uw_net_weight_c', name: 'A Lead Net Weight', item: 'uw_net_weight', x: 42, y: 22 },
    ],
    secrets: [],
  });
}

/** The Under-Bridge Grotto (about 24 by 16): under the Stone Bridge in Willowmere Valley (quest 2). */
export function buildGrotto() {
  const G = new Grid(24, 16);
  G.basin(13, 9, 9.5, 5.6, 21);
  G.channel([[4, 2], [5, 5], [8, 7]], 3);
  G.silt(23);
  for (const [x, y, r] of [[10, 11, 1], [16, 6, 1]]) G.kelp(x, y, r, 24 + x);
  for (const [x, y] of [[4, 3], [12, 8], [19, 10], [7, 6]]) G.clear(x, y, 1);
  G.set(4, 1, '.'); G.set(4, 2, '.'); G.set(5, 2, '.');
  const kelpNodes = [[11, 11]];                          // slice 2: kelp beside the south bed
  for (const [x, y] of kelpNodes) G.clear(x, y, 0);
  return finish(G, {
    kelpNodes,
    id: 'under_bridge', name: 'The Under-Bridge Grotto', music: 'valley', levels: [22, 24],
    flavour: 'The river has been keeping something under the Stone Bridge. It does not want to give it back.',
    arrival: [4, 3], shaft: [4, 1, 1],
    surface: { zone: 'world', x: 253, y: 147 }, dive: 'uw_dive_bridge',
    pockets: [[12, 8, 2]],
    spawns: [['uw_glass_jelly', 23, 9, 8, 'ubg_jelly'], ['uw_reed_eel', 24, 16, 11, 'ubg_eel']],
    nodes: [{ id: 'uw_crown_glint', name: 'A Glint in the Silt', item: 'uw_crown_piece_1', x: 20, y: 11 }],
    secrets: [{ id: 'uw_grotto_cache', kind: 'cache', passage: [],
      chest: { id: 'uw_grotto_chest', name: 'A Drowned Strongbox', x: 19, y: 10, gold: [24, 40], levels: [22, 26],
        text: 'A strongbox, crusted shut with river weed. Inside, under the silt: a fine piece of gear and a page sealed in wax.' } }],
  });
}

// ---------------------------------------------------------------- slice 2: quest 3 and the six caves under old maps
/** A small cave: basins and channels, silt, kelp beds, then the spec (the same finish as slice 1's two). */
function cave(w, h, salt, shape, spec) {
  const G = new Grid(w, h);
  for (const b of shape.basins) G.basin(...b, salt + b[0]);
  for (const c of shape.channels) G.channel(c[0], c[1]);
  G.silt(salt + 1);
  for (const [x, y, r] of shape.kelp) G.kelp(x, y, r, salt + 2 + x);
  for (const [x, y, r = 1] of shape.clear) G.clear(x, y, r);
  for (const [x, y] of shape.open || []) G.set(x, y, '.');
  for (const [x, y] of spec.kelpNodes || []) G.clear(x, y, 0);
  return finish(G, spec);
}
const chest = (id, cacheId, name, x, y, text) => ({ id: cacheId, kind: 'cache', passage: [], chest: { id, name, x, y, gold: [30, 60], levels: [22, 50], text } });

/** The Kennel Sump (36 by 19): under the Chain Kennels water, Drovers' Reach (quest 3, The Gill Charm). */
export function buildKennelSump() {
  return cave(36, 19, 31, {
    basins: [[13, 11, 9, 6.5], [27, 12, 7.5, 6]], channels: [[[[4, 2], [5, 6], [8, 9]], 3], [[[18, 12], [22, 12]], 4]],
    kelp: [[11, 15, 1], [17, 7, 1], [28, 7, 1], [30, 16, 1]], clear: [[4, 3], [13, 11], [27, 12], [31, 12]], open: [[4, 1], [5, 1], [4, 2], [5, 2]],
  }, {
    id: 'kennel_sump', name: 'The Kennel Sump', music: 'valley', levels: [25, 27],
    flavour: 'The kennel water drains into a sump of black silt. The eels down here have swallowed things that were not food.',
    arrival: [4, 3], shaft: [4, 1, 2],
    surface: { zone: 'drovers_reach', x: 623, y: 405 }, dive: 'uw_dive_kennels',
    pockets: [[13, 11, 2], [27, 12, 2]],
    spawns: [['uw_gulper_eel', 25, 10, 13, 'ks_gulp_a'], ['uw_gulper_eel', 26, 17, 10, 'ks_gulp_b'], ['uw_gulper_eel', 26, 24, 15, 'ks_gulp_c'], ['uw_gulper_eel', 27, 30, 9, 'ks_gulp_d'], ['uw_glass_jelly', 25, 8, 8, 'ks_jelly']],
    nodes: [], kelpNodes: [[12, 15], [29, 8]],
    secrets: [chest('uw_kennel_chest', 'uw_kennel_cache', 'A Dog-Collar Box', 32, 14, 'A tin box of old dog collars, and under them, folded small, a page in a careful hand.')],
  });
}

/** The Sunk Ferry (26 by 16): under the north river of Willowmere, by the North Road (a chest, page two). */
export function buildSunkFerry() {
  return cave(26, 16, 41, {
    basins: [[14, 9, 9.5, 5.2]], channels: [[[[4, 2], [6, 5], [9, 8]], 3]],
    kelp: [[9, 12, 1], [18, 5, 1]], clear: [[4, 3], [14, 9], [21, 9]], open: [[4, 1], [4, 2], [5, 2]],
  }, {
    id: 'sunk_ferry', name: 'The Sunk Ferry', music: 'valley', levels: [22, 24],
    flavour: 'The old town ferry went down in a spring flood. Its rope is still tied to nothing.',
    arrival: [4, 3], shaft: [4, 1, 1],
    surface: { zone: 'world', x: 176, y: 129 }, dive: 'uw_dive_ferry',
    pockets: [[14, 9, 2]],
    spawns: [['uw_reed_eel', 22, 18, 11, 'sf_eel']],
    nodes: [], kelpNodes: [[10, 10]],
    secrets: [chest('uw_ferry_chest', 'uw_ferry_cache', "The Ferryman's Strongbox", 21, 9, "The ferryman's strongbox, still locked to the deck. The fares are long gone, but a page is pressed flat under the lid.")],
  });
}

/** The Bell under the Tarn (28 by 20): under the islet on the High Moor (a chest, page four). */
export function buildTarnBell() {
  return cave(28, 20, 51, {
    basins: [[15, 11, 10, 6.5]], channels: [[[[4, 2], [6, 6], [9, 9]], 3]],
    kelp: [[10, 15, 1], [20, 6, 1], [21, 15, 1]], clear: [[4, 3], [15, 11], [22, 11]], open: [[4, 1], [4, 2], [5, 2]],
  }, {
    id: 'tarn_bell', name: 'The Bell under the Tarn', music: 'moor', levels: [22, 24],
    flavour: 'A great bronze bell lies on its side under the islet. When the water moves, it hums. You can feel it in your teeth.',
    arrival: [4, 3], shaft: [4, 1, 1],
    surface: { zone: 'world', x: 51, y: 45 }, dive: 'uw_dive_tarn',
    pockets: [[15, 11, 2]],
    spawns: [['uw_glass_jelly', 23, 11, 8, 'tb_jelly'], ['uw_glass_jelly', 23, 19, 14, 'tb_jelly_b']],
    nodes: [], kelpNodes: [[11, 13], [21, 8]],
    secrets: [chest('uw_tarn_chest', 'uw_tarn_cache', 'The Bell-Ringer\'s Chest', 22, 11, 'A chest wedged under the bell\'s lip. Inside, wrapped in oilcloth, a page that someone wanted kept dry.')],
  });
}

/** The Ford's Deep Middle (24 by 16): the drop in the middle of Drovers' Ford, Shepherd's Downs (a chest, page three). */
export function buildFordHole() {
  return cave(24, 16, 61, {
    basins: [[13, 9, 9, 5.3]], channels: [[[[4, 2], [5, 5], [8, 7]], 3]],
    kelp: [[9, 12, 1], [16, 5, 1]], clear: [[4, 3], [12, 9], [19, 10]], open: [[4, 1], [4, 2], [5, 2]],
  }, {
    id: 'ford_hole', name: "The Ford's Deep Middle", music: 'valley', levels: [22, 24],
    flavour: 'The drovers cross where the water is shallow. In the middle, where it is not, a strongbox has waited a long time.',
    arrival: [4, 3], shaft: [4, 1, 1],
    surface: { zone: 'world', x: 121, y: 166 }, dive: 'uw_dive_ford',
    pockets: [[12, 9, 2]],
    spawns: [['uw_reed_eel', 23, 15, 11, 'fh_eel']],
    nodes: [], kelpNodes: [[10, 10]],
    secrets: [chest('uw_ford_chest', 'uw_ford_cache', "A Drover's Strongbox", 19, 10, "A drover's strongbox, lost off a cart in a flood. Coins, a good piece of kit, and a page tied with a bootlace.")],
  });
}

/** The Brine Widow's Cellar (30 by 18): beside the sunken keep, the Keep Steps, Valewyn (a chest, page six). */
export function buildWidowCellar() {
  return cave(30, 18, 71, {
    basins: [[11, 9, 7, 5], [22, 10, 6, 5]], channels: [[[[4, 2], [5, 5], [7, 8]], 3], [[[14, 9], [18, 10]], 3]],
    kelp: [[9, 13, 1], [21, 6, 1], [24, 14, 1]], clear: [[4, 3], [11, 9], [22, 10], [25, 9]], open: [[4, 1], [4, 2], [5, 2]],
  }, {
    id: 'widow_cellar', name: "The Brine Widow's Cellar", music: 'valley', levels: [23, 25],
    flavour: 'Under the keep, the cellar the Brine Widow kept for herself. The barrels are full of sea water now.',
    arrival: [4, 3], shaft: [4, 1, 1],
    surface: { zone: 'valewyn', x: 328, y: 252 }, dive: 'uw_dive_widow',
    pockets: [[11, 9, 2], [22, 10, 2]],
    spawns: [['uw_reed_eel', 24, 13, 12, 'wc_eel'], ['uw_glass_jelly', 24, 20, 12, 'wc_jelly']],
    nodes: [], kelpNodes: [[10, 12], [22, 7]],
    secrets: [chest('uw_widow_chest', 'uw_widow_cache', "The Widow's Sea Chest", 25, 9, "The Brine Widow's own sea chest, salt to the hinges. A fine piece of kit, and a page she never sent.")],
  });
}

/** The Eel Nest (32 by 20): under the Eel Channels, Valewyn (a chest, page seven). */
export function buildEelNest() {
  return cave(32, 20, 81, {
    basins: [[12, 10, 8, 6], [24, 11, 6.5, 5.5]], channels: [[[[4, 2], [5, 5], [8, 8]], 3], [[[17, 10], [21, 11]], 4]],
    kelp: [[9, 14, 1], [14, 5, 1], [24, 6, 1], [26, 15, 1]], clear: [[4, 3], [12, 10], [24, 11], [27, 11]], open: [[4, 1], [4, 2], [5, 2]],
  }, {
    id: 'eel_nest', name: 'The Eel Nest', music: 'valley', levels: [23, 25],
    flavour: 'Every eel in the channels comes home here. They have lined the nest with things that shine.',
    arrival: [4, 3], shaft: [4, 1, 1],
    surface: { zone: 'valewyn', x: 466, y: 295 }, dive: 'uw_dive_eels',
    pockets: [[12, 10, 2], [24, 11, 2]],
    spawns: [['uw_reed_eel', 23, 10, 13, 'en_eel_a'], ['uw_reed_eel', 24, 16, 8, 'en_eel_b'], ['uw_reed_eel', 25, 23, 14, 'en_eel_c']],
    nodes: [], kelpNodes: [[10, 13], [25, 7]],
    secrets: [chest('uw_nest_chest', 'uw_nest_cache', 'A Nest of Shiny Things', 27, 11, 'Rings, buckles, a spoon, a good piece of kit, and a page rolled up tight. The eels have taste.')],
  });
}

/** Every underwater zone the generator makes, in file order. */
export function buildAll() {
  return [buildPool(), buildGrotto(), buildKennelSump(), buildSunkFerry(), buildTarnBell(), buildFordHole(), buildWidowCellar(), buildEelNest()];
}

/** Problems with a built zone (empty when it is good). */
export function checkZone(z) {
  const bad = [];
  const walk = (x, y) => x >= 0 && y >= 0 && x < z.w && y < z.h && z.collision[y][x] === '.';
  if (!walk(...z.arrival)) bad.push(`${z.id}: arrival not walkable`);
  const seen = reachFrom(z.collision, z.w, z.h, z.arrival[0], z.arrival[1]);
  const ok = (x, y) => walk(x, y) && seen[y * z.w + x] === 1;
  for (const j of z.joins) if (!ok(j.x, j.y)) bad.push(`${z.id}: shaft ${j.x},${j.y} not reachable`);
  for (const n of z.nodes) if (!ok(n.x, n.y)) bad.push(`${z.id}: node ${n.id} not reachable`);
  for (const s of z.secrets) if (!ok(s.chest.x, s.chest.y)) bad.push(`${z.id}: chest ${s.chest.id} not reachable`);
  for (const s of z.spawns) if (!ok(s.x, s.y)) bad.push(`${z.id}: spawn ${s.mob} ${s.x},${s.y} not reachable`);
  for (const p of z.underwater.pockets) if (!ok(p.x, p.y)) bad.push(`${z.id}: pocket ${p.x},${p.y} not reachable`);
  for (const [x, y] of z.underwater.kelpNodes || []) if (!ok(x, y)) bad.push(`${z.id}: kelp node ${x},${y} not reachable`);
  const taken = new Set();       // two things on one tile (a node, a chest, a kelp node, the landing) is a layout slip
  for (const [x, y, what] of [[...z.arrival, 'arrival'], ...z.nodes.map((n) => [n.x, n.y, n.id]), ...z.secrets.map((s) => [s.chest.x, s.chest.y, s.chest.id]), ...(z.underwater.kelpNodes || []).map(([x, y]) => [x, y, 'kelp'])]) {
    if (taken.has(`${x},${y}`)) bad.push(`${z.id}: ${what} shares the tile ${x},${y}`);
    taken.add(`${x},${y}`);
  }
  for (let y = 0; y < z.h; y++) for (let x = 0; x < z.w; x++) if (walk(x, y) && !seen[y * z.w + x]) bad.push(`${z.id}: ${x},${y} open but cut off`);
  for (let y = 0; y < z.h; y++) for (let x = 0; x < z.w; x++) if ((x === 0 || y === 0 || x === z.w - 1 || y === z.h - 1) && walk(x, y)) bad.push(`${z.id}: edge ${x},${y} open`);
  return bad;
}

function writeZone(z) {
  const header = `// GENERATED by tools/maps/zone_underwater.mjs. Do not hand-edit: change the generator and re-run.\n// Zone shape: docs/CONTRACTS.md section 6 (an underwater zone: kind 'field', no mounts, its own fog, \`underwater\` for the swim rules and the look).\n// Loaded only with ?underwater=1 (src/data/underwater_content.js), never on the first load.`;
  fs.writeFileSync(path.join(ROOT, 'src', 'data', 'maps', `${z.id}.js`), `${header}\nexport default ${JSON.stringify(z)};\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const zones = buildAll();
  const bad = zones.flatMap(checkZone);
  for (const z of zones) { console.log(`${z.id} ${z.w}x${z.h}`); for (const r of z.ground) console.log('  ' + r); }
  if (bad.length) { console.log('UNDERWATER_MAPS_FAIL'); for (const b of bad) console.log('  ' + b); process.exit(1); }
  if (!process.argv.includes('--check')) for (const z of zones) writeZone(z);
  console.log(`UNDERWATER_MAPS_OK zones=${zones.length}${process.argv.includes('--check') ? ' (check only)' : ''}`);
}
