// Under the Water, slice 1 (D:/LQOnline/underwater/BRIEF.md): the two small underwater zones, generated (dev tool,
// deterministic, never at runtime; it reads nothing outside this repo).
//
//   node tools/maps/zone_underwater.mjs          writes src/data/maps/larchwater_pool.js and src/data/maps/under_bridge.js
//   node tools/maps/zone_underwater.mjs --check  builds both and checks them, writes nothing (exit 1 on a failure)
//
// An underwater zone is a plain 2D zone (CONTRACTS 6) the sim walks like any other: the sea floor is the map, rock and kelp
// walls are its collision. Depth is a place on the map, never a height (the brief's one rule): `underwater.bands` paints
// every tile with a band (1 The Shallows .. 4 The Trench; slice 1 is band 1 only). `underwater.pockets` are air pockets
// (a breath refill inside their radius), `underwater.shafts` the rise shafts (a column of light; each is also a join back
// to the surface), `underwater.surface` where the Rise button and a fall put a hero (a dry bank beside the dive spot),
// `underwater.kelp` the kelp cells the look draws as stalks (they block like rock).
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
  return finish(G, {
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
  return finish(G, {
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
  for (let y = 0; y < z.h; y++) for (let x = 0; x < z.w; x++) if (walk(x, y) && !seen[y * z.w + x]) bad.push(`${z.id}: ${x},${y} open but cut off`);
  for (let y = 0; y < z.h; y++) for (let x = 0; x < z.w; x++) if ((x === 0 || y === 0 || x === z.w - 1 || y === z.h - 1) && walk(x, y)) bad.push(`${z.id}: edge ${x},${y} open`);
  return bad;
}

function writeZone(z) {
  const header = `// GENERATED by tools/maps/zone_underwater.mjs. Do not hand-edit: change the generator and re-run.\n// Zone shape: docs/CONTRACTS.md section 6 (an underwater zone: kind 'field', no mounts, its own fog, \`underwater\` for the swim rules and the look).\n// Loaded only with ?underwater=1 (src/data/underwater_content.js), never on the first load.`;
  fs.writeFileSync(path.join(ROOT, 'src', 'data', 'maps', `${z.id}.js`), `${header}\nexport default ${JSON.stringify(z)};\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const zones = [buildPool(), buildGrotto()];
  const bad = zones.flatMap(checkZone);
  for (const z of zones) { console.log(`${z.id} ${z.w}x${z.h}`); for (const r of z.ground) console.log('  ' + r); }
  if (bad.length) { console.log('UNDERWATER_MAPS_FAIL'); for (const b of bad) console.log('  ' + b); process.exit(1); }
  if (!process.argv.includes('--check')) for (const z of zones) writeZone(z);
  console.log(`UNDERWATER_MAPS_OK zones=${zones.length}${process.argv.includes('--check') ? ' (check only)' : ''}`);
}
