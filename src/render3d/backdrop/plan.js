// The backdrop plan (scanned lane, 2026-12-26, BACKLOG 248): what stands past each edge of each outdoor zone in the HD
// far view. Pure data and pure functions (node tests read them); backdrop.js builds from them.
//
// A zone is drawn on x 0..w (east) and z 0..h (south) in metres (zone3d.js: one tile, one metre). The look4 apron climbs
// into fogged hills just past every edge, and the camera's far plane ends at the fog's far end, so a far layer must stand
// past that (about 200 m out) and rise above the fogged apron (about 6 degrees at the horizon camera's lowest tilt) to
// show, and stay under about 12 degrees (run A: 500 m peaks at 1.3 km left the frame's top). Today's fixed camera looks north at 40 degrees and never sees the horizon; the horizon camera, the photo mode
// and the talk camera do, in any direction.
//
//   EDGE_KINDS                 per kind of edge, the layers from near to far: { k, dist (m past the edge), height (m) }
//   ZONE_EDGES                 per outdoor zone, the kind of each edge (n, s, e, w) and its test splat's edge
//   BACKDROP_ASSETS            per zone, the real layers once they exist (matte pictures and splat scenes). Empty until
//                              the assets in notes/scanned/ASSET_ASKS.md and RUNWAY_PROMPTS.md are fetched and approved;
//                              a zone with an entry here draws it in HD with no ?bd= at all
//   classifyEdge(zone, edge)   a zone with no row in ZONE_EDGES: the kind read off the tiles along that edge
//   backdropPlan(zone, mode)   -> null | { id, rect, layers: [...], splats: [...], test }   mode: 'auto' (real assets
//                              only), 'test' (code-built matte cards and a splat ridge), 'matte', 'splat', 'off'

export const EDGE_KINDS = {
  forest: [{ k: 'forest', dist: 240, height: 100 }, { k: 'hills', dist: 600, height: 210 }, { k: 'mountains', dist: 1200, height: 300 }],
  moor: [{ k: 'moor', dist: 260, height: 110 }, { k: 'hills', dist: 650, height: 220 }, { k: 'mountains', dist: 1300, height: 300 }],
  hills: [{ k: 'hills', dist: 250, height: 120 }, { k: 'hills', dist: 640, height: 200 }, { k: 'mountains', dist: 1300, height: 300 }],
  mountains: [{ k: 'forest', dist: 240, height: 100 }, { k: 'mountains', dist: 640, height: 230 }, { k: 'mountains', dist: 1250, height: 400 }],
  dunes: [{ k: 'dunes', dist: 240, height: 80 }, { k: 'dunes', dist: 600, height: 150 }, { k: 'mountains', dist: 1400, height: 220 }],
  sea: [{ k: 'sea', dist: 20 }, { k: 'headland', dist: 1600, height: 150 }],
  lake: [{ k: 'sea', dist: 20, far: 760 }, { k: 'forest', dist: 760, height: 120 }, { k: 'mountains', dist: 1400, height: 320 }],
  none: [],
};

// n: north (z = 0), s: south (z = h), w: west (x = 0), e: east (x = w). test: the edge the code-built splat ridge goes on.
export const ZONE_EDGES = {
  world: { n: 'moor', w: 'moor', s: 'forest', e: 'forest', test: 'n' },            // the High Moor's crags to the north west
  larchhill: { n: 'mountains', w: 'forest', s: 'forest', e: 'forest', test: 'n' },  // larch woods and silver hills
  drovers_reach: { n: 'moor', w: 'moor', s: 'moor', e: 'hills', test: 'n' },        // walled drove roads on open moor
  emberpeak: { n: 'mountains', e: 'mountains', w: 'hills', s: 'hills', test: 'n', tint: [0.62, 0.56, 0.54] },   // the black mountain
  valewyn: { n: 'lake', e: 'forest', w: 'forest', s: 'hills', test: 'n' },          // the lake town
  millrace: { n: 'forest', e: 'hills', w: 'forest', s: 'hills', test: 'n' },
  keepers_terrace: { n: 'hills', e: 'hills', w: 'forest', s: 'hills', test: 'n' },
  lampfall: { n: 'moor', e: 'moor', w: 'moor', s: 'hills', test: 'n' },             // heath, crofts and the Ridge
  far_margin: { n: 'none', e: 'sea', s: 'hills', w: 'moor', test: 'e' },            // north: the unfinished map (fm_edge) stays blank
  saffron: { n: 'dunes', e: 'dunes', w: 'dunes', s: 'dunes', test: 'n', tint: [1.04, 0.98, 0.9] },
};

// Real layers, once they exist. Shape (both optional per zone):
//   { mattes: [{ edge: 'n', url: 'assets3d/backdrop/<zone>_<edge>_<n>.webp', dist, height, horizon (0..1 of the picture
//                from its foot where the land meets the plain), cut: true (the sky is in the picture: skyCutAlpha), tile }],
//     splats: [{ edge: 'n', url: 'assets3d/backdrop/<name>.splat' | '.ply', dist, along (m from the edge's middle),
//                y, scale, rotY, flipY, budget }] }
export const BACKDROP_ASSETS = {};

export const EDGES = ['n', 's', 'e', 'w'];
const WATER = /water|sea|lake|river|tide|pond|deep|shallow/;
const MOOR = /moor|heath|peat|bracken|crag/;
const SAND = /sand|dune/;

/** The kind of edge read off the tiles in the 12 m along it (a zone with no row in ZONE_EDGES). */
export function classifyEdge(zone, edge, underAt = null) {
  const W = zone.w, H = zone.h, B = Math.min(12, Math.floor(Math.min(W, H) / 4));
  let n = 0, water = 0, moor = 0, sand = 0;
  for (let y = 0; y < H; y++) {
    const inY = edge === 'n' ? y < B : edge === 's' ? y >= H - B : true;
    if (!inY) continue;
    for (let x = 0; x < W; x++) {
      const inE = edge === 'w' ? x < B : edge === 'e' ? x >= W - B : true;
      if (!inE) continue;
      n++;
      const t = (zone.legend && zone.ground && zone.legend[zone.ground[y][x]]) || (underAt ? underAt(zone, x, y) : zone.under) || '';
      if (WATER.test(t)) water++; else if (MOOR.test(t)) moor++; else if (SAND.test(t)) sand++;
    }
  }
  if (!n) return 'hills';
  const trees = (zone.decor || []).filter((d) => /tree|pine|larch|oak|birch|willow/.test(d.t) && (edge === 'n' ? d.y < B : edge === 's' ? d.y >= H - B : edge === 'w' ? d.x < B : d.x >= W - B)).length;
  if (water / n > 0.4) return 'sea';
  if (sand / n > 0.5) return 'dunes';
  if (moor / n > 0.4) return 'moor';
  if (trees / Math.max(1, edge === 'n' || edge === 's' ? W : H) > 0.25) return 'forest';
  return 'hills';
}

/** Is this zone drawn under an open sky (no backdrop for dungeons, caves, the cavern, the Hollow's night, under water)? */
export function openSky(zone) {
  return !!(zone && zone.w && zone.h && zone.kind !== 'dungeon' && zone.kind !== 'cave' && !zone.cavern && !zone.atmos && !zone.underwater);
}

export const MODES = ['auto', 'test', 'matte', 'splat', 'off'];

export function backdropPlan(zone, mode = 'auto', { underAt = null, budget = 150000 } = {}) {
  if (!openSky(zone) || mode === 'off') return null;
  const id = zone.id || null, rect = { x0: 0, z0: 0, x1: zone.w, z1: zone.h };
  const row = (id && ZONE_EDGES[id]) || null;
  const kindOf = (e) => (row && row[e]) || classifyEdge(zone, e, underAt);
  const tint = (row && row.tint) || [1, 1, 1];
  const layers = [], splats = [];
  if (mode === 'test' || mode === 'matte') {
    let seed = 1;
    for (const edge of EDGES) for (const L of EDGE_KINDS[kindOf(edge)] || []) {
      seed++;
      if (L.k === 'sea') layers.push({ edge, type: 'sea', dist: L.dist, far: L.far || 4000, test: true });
      else layers.push({ edge, type: 'matte', kind: L.k, dist: L.dist, height: L.height, horizon: 0.05, seed: seed * 7 + EDGES.indexOf(edge), tint, test: true });
    }
  }
  if (mode === 'test' || mode === 'splat') {
    const edge = (row && row.test) || 'n';
    splats.push({ edge, procedural: true, dist: 340, along: 0, y: -4, budget, test: true });
  }
  if (mode === 'auto') {
    const A = (id && BACKDROP_ASSETS[id]) || {};
    for (const m of A.mattes || []) layers.push({ type: 'matte', horizon: 0.25, cut: true, tint: [1, 1, 1], ...m });
    for (const s of A.splats || []) splats.push({ budget, ...s });
  }
  if (!layers.length && !splats.length) return null;
  layers.sort((a, b) => b.dist - a.dist);   // far first: the draw order (renderOrder) of the see-through layers
  return { id, rect, layers, splats, mode, kinds: Object.fromEntries(EDGES.map((e) => [e, kindOf(e)])) };
}

/** Where a splat scene stands: its local frame (x along the edge, z away from the zone, y up) to the world. */
export function splatPlace(rect, s) {
  const { x0, z0, x1, z1 } = rect, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, d = s.dist, a = s.along || 0, y = s.y || 0;
  // rotY turns the local +z (away from the viewer) to face out of the zone
  if (s.edge === 'n') return { at: [mx + a, y, z0 - d], rotY: Math.PI + (s.rotY || 0) };
  if (s.edge === 's') return { at: [mx - a, y, z1 + d], rotY: 0 + (s.rotY || 0) };
  if (s.edge === 'w') return { at: [x0 - d, y, mz - a], rotY: -Math.PI / 2 + (s.rotY || 0) };
  return { at: [x1 + d, y, mz + a], rotY: Math.PI / 2 + (s.rotY || 0) };
}
