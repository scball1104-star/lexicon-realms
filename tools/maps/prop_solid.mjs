// Props solid where drawn (townsolid, BACKLOG 193 and 180, 2026-12-17). Dev only, never imported at runtime.
//
// A prop's collision used to be its Lexicon Quest footprint (one row of tiles, the 2D sprite's foot). The 3D props are
// bigger: a well's ring stands over the rows in front and behind, a standing stone is two metres of rock over a 3 x 3,
// Emberpeak's chimneys and furnaces lean a tile past their solid cells. A hero walked into all of them.
//
//   const S = await propSolid(root, db)          the measurer (prop_shapes.mjs) and the rules below
//   S.apply(z, { region, world, extraDecor, extraPoints, roomPoints })   region: a world area's id; world: the wilds; decor: the decor the game
//                                               draws when it differs from the map's (index.js); extraDecor: decor the game adds at load (index.js); extraPoints: people and nodes it adds.
//                                               Makes z.collision solid on every tile a standing prop draws over, and
//                                               returns { stamped, kept: [{ t, x, y, tile, why }] } (tiles left open)
//
// What is never made solid (the tile stays as it was, and `kept` says why):
//   - WALK_OVER kinds: things you step on or over (kerbs, steps, risers, rugs, pages, bones, coins, salt pans) and
//     foliage you brush past (bushes, gorse; tree crowns: a tree blocks at its trunk tile, as before)
//   - SET_PIECES: big raid and dungeon set pieces (a dais, the Tollhall block, the scales, an arch over a street):
//     a fight is played round them, so they wait for a bot run (listed in the lane's done file)
//   - a protected tile: within 1 of an NPC, node, lantern, hook, sign, camp, lamp ring post, spawn, door, door spot,
//     zone exit, secret, ride or kite landing or Lantern Stone home; the arrival tile; a building's door and doorstep
//   - a tile on a way under 2 tiles wide (it stood in no open 2 x 2), or whose loss would leave a 1-tile squeeze as
//     the only way through (a tile beside it drops out of every open 2 x 2 and is the one link between its neighbours)
//   - a tile whose loss would split its walkable neighbours (they stay joined round it within 2 tiles)
//   - dungeons, caves and raids (zone.dungeon): their props come from their own plans, tests pin them (a porter's lamp
//     walks the floor, a fight's squares stay open) and fights are played round them; they wait for a bot run
// Thin props (lampposts, signposts, chime posts) take only their own tile: they block without walling a path.
// After stamping, everything the zone's arrival reached before is still reached (4-way, as the sim walks); a piece that
// breaks that is put back as it was.
import { pathToFileURL } from 'node:url';
import { measurer } from './prop_shapes.mjs';
import { nearestWalk } from './kit.mjs';

export const WALK_OVER = /^(kt_kerb|kt_steps|lf_riser|sc_lines|sc_ruled_floor|ss_pages|sc_pages|lf_soot|fm_saltpan|dg_bones|dg_rubble|dg_coins|dg_chain|dg_mushrooms|dg_candles|dg_skulls|dg_fair_bunting|bush|x1_gorse_[ab]|lf_mine_door|kt_stacks_door|dg_fair_th_doors)$/;
export const SET_PIECES = /^(sc_dais|sc_great_desk|dg_fair_scales|dg_fair_benches|dg_fair_block|dg_fair_th_bar|dg_fair_th_pillar|dg_fair_th_pen|dg_fair_th_counting|dg_fair_arch|fm_scriptorium|lf_vat|kt_roots)$/;
export const THIN = /^(lamp_post|signboard|signpost|signpost_arrow|x1_chimepost_\d|x1_scarecrow|prop_milestone|lf_lamp|sc_candle_stand|sc_porter_lamp)$/;

export async function propSolid(root, db) {
  const M = await measurer(root);
  const travel = (await import(pathToFileURL(`${root}/src/data/travel.js`).href)).travelContent();
  const T = await import(pathToFileURL(`${root}/src/data/travel.js`).href);
  const L = await import(pathToFileURL(`${root}/src/data/maps/layout.js`).href);
  const { DUNGEONS } = await import(pathToFileURL(`${root}/src/data/dungeons.js`).href);
  const objects = db.tiles.objects;
  // points on other zones' maps that land a hero here (world points arrive in world tiles)
  function landings(zid) {
    const out = [];
    for (const r of Object.values(travel.rides || {})) if (r.zone === zid && r.land) out.push(r.land);
    for (const p of Object.values((travel.flight && travel.flight.points) || {})) if (p.zone === zid && p.land) out.push(p.land);
    for (const n of T.TRAVEL_NPC_SPAWNS || []) if (n.zone === zid) out.push([n.x, n.y]);
    for (const h of Object.values(travel.inns || T.INNS || {})) if (h && h.zone === zid && h.x != null) out.push([h.x, h.y]);
    return out;
  }
  function apply(z, { region = null, world = false, decor = null, extraDecor = [], extraPoints = [], roomPoints = [] } = {}) {
    if (z.dungeon) return { stamped: 0, pieces: 0, kept: [], lost: [], skipped: 'dungeon, cave or raid' };
    const W = z.w, H = z.h, rows = z.collision.map((r) => r.split(''));
    const K = (x, y) => y * W + x, inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    const walk = (x, y) => inb(x, y) && rows[y][x] === '.';
    const prot = new Set(), pois = [];
    const ring = (x, y, r = 1, poi = true) => { if (x == null || y == null) return; if (poi) pois.push([x, y]); if (!walk(x, y)) { const n = nearestWalk({ w: W, h: H, collision: rows }, x, y, 4); if (n) ring(n[0], n[1], r, false); r = Math.max(r, 1); } for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (inb(x + dx, y + dy)) prot.add(K(x + dx, y + dy)); };
    // fixups (BACKLOG 197): a person, foe, node, lantern, sign or other thing you walk up to keeps its OWN tile and one way
    // up to it (`approach` below), not the whole ring round it: the 1-tile ring kept a well's ring rows and a stall's end
    // open wherever a villager, a lantern or a spawn stood beside them (Willowmere's well, its fruit stall). Doors, joins,
    // spots, landings and secret passages keep their ring: a hero arrives or walks through there.
    const POINT_R = 0;
    for (const k of ['npcs', 'nodes', 'lanterns', 'hooks', 'camps', 'lamps', 'marks']) for (const p of z[k] || []) { const [x, y] = p.at || [p.x, p.y]; ring(x, y, POINT_R); if (p.post) ring(p.post[0], p.post[1], POINT_R); }
    // a sign is read from beside its board: the board's own tile may go solid, the sign keeps a way up to it (approach)
    for (const p of z.signs || []) { const [x, y] = p.at || [p.x, p.y]; if (x != null && y != null) pois.push([x, y]); }
    for (const s of z.spawns || []) ring(s.x, s.y, POINT_R);
    for (const j of [...(z.joins || []), ...(z.doors || [])]) for (let y = j.y; y < j.y + (j.h || 1); y++) for (let x = j.x; x < j.x + (j.w || 1); x++) ring(x, y);
    for (const d of Object.values(z.spots || {})) if (d) { if (d.x != null) for (let y = d.y; y < d.y + (d.h || 1); y++) for (let x = d.x; x < d.x + (d.w || 1); x++) ring(x, y); if (Array.isArray(d.out)) ring(d.out[0], d.out[1]); }
    for (const s of z.secrets || []) { for (const [x, y] of s.passage || []) ring(x, y, 1, false); if (s.chest) ring(s.chest.x, s.chest.y); }
    for (const [x, y] of extraPoints) ring(x, y, POINT_R);
    for (const [x, y] of roomPoints) ring(x, y, 1);   // gathering points: room on every side (qa/sim/prof_nodes.test.mjs)
    if (z.arrival) ring(z.arrival[0], z.arrival[1], 0);   // the arrival tile itself (a start realm lands its heroes beside the town well)
    const off = region && L.REGION_AT[region] ? L.REGION_AT[region] : null;
    for (const [x, y] of [...landings(z.id), ...(world ? landings(L.WORLD_ID) : []), ...(off ? landings(L.WORLD_ID).map(([x, y]) => [x - off[0], y - off[1]]) : [])]) ring(x, y);
    // dungeon and cave doors on this map (doors.js adds them to the world later: area tiles, world tiles, or zone tiles)
    for (const d of Object.values(DUNGEONS)) { const dr = d.door; if (!dr) continue; const here = dr.area ? dr.area === region : (dr.zone || 'world') === (world ? L.WORLD_ID : z.id);
      if (!here) continue; for (let y = dr.y; y < dr.y + (dr.h || 1); y++) for (let x = dr.x; x < dr.x + (dr.w || 1); x++) ring(x, y); if (dr.out) ring(dr.out[0], dr.out[1]); }
    for (const d of z.decor || []) { const o = objects[d.t]; if (o && o.doorAt) { ring(d.x + o.doorAt[0], d.y + o.doorAt[1], 1, false); ring(d.x + o.doorAt[0], d.y + o.doorAt[1] + 1, 1, false); } }
    // (a point on a solid tile, which the game moves to a free tile beside it at load, keeps the ring round it: any of
    // those tiles may be where it ends up)
    // a point's last open 4-neighbour stays open, so it can always be walked up to (POINT_R 0 keeps only its own tile)
    const poiAt = new Set(pois.filter(([x, y]) => inb(x, y)).map(([x, y]) => K(x, y)));
    const lastWay = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
      const px = x + dx, py = y + dy;
      if (!inb(px, py) || !poiAt.has(K(px, py))) return false;
      return ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([ex, ey]) => { const qx = px + ex, qy = py + ey; return !(qx === x && qy === y) && walk(qx, qy); });
    });
    const quad = (x, y) => { for (const [ox, oy] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) if (walk(x + ox, y + oy) && walk(x + ox + 1, y + oy) && walk(x + ox, y + oy + 1) && walk(x + ox + 1, y + oy + 1)) return true; return false; };
    // walkable 4-neighbours of (x, y) stay joined round it inside a 5 x 5 window (x, y itself taken out)
    const joined = (x, y) => {
      const n = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [x + a, y + b]).filter(([a, b]) => walk(a, b));
      if (n.length < 2) return true;
      const seen = new Set([K(...n[0])]), q = [n[0]];
      while (q.length) { const [a, b] = q.pop(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = a + dx, Y = b + dy; if (Math.abs(X - x) > 2 || Math.abs(Y - y) > 2 || (X === x && Y === y) || !walk(X, Y) || seen.has(K(X, Y))) continue; seen.add(K(X, Y)); q.push([X, Y]); } }
      return n.every(([a, b]) => seen.has(K(a, b)));
    };
    const reachAll = () => { const seen = new Uint8Array(W * H); if (!z.arrival) return seen; const [ax, ay] = z.arrival; if (!walk(ax, ay)) return seen; const q = [[ax, ay]]; seen[K(ax, ay)] = 1; while (q.length) { const [x, y] = q.pop(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (!inb(X, Y) || seen[K(X, Y)]) continue; const c = rows[Y][X]; if (c !== '.' && !((c === 'v' && dy === 1) || (c === '>' && dx === 1) || (c === '<' && dx === -1) || (c === '^' && dy === -1))) continue; seen[K(X, Y)] = 1; q.push([X, Y]); } } return seen; };
    const before = reachAll();
    const kept = [], done = [];
    for (const p of M.pieces({ ...z, decor: [...(decor || z.decor || []), ...extraDecor] }, objects)) {
      if (!p.tiles || p.tree || p.t === 'bookcase') continue;
      const t = p.t;
      const tiles = THIN.test(t) ? [[p.x, p.y]] : p.tiles;
      const open = tiles.filter(([x, y]) => walk(x, y));
      if (!open.length) continue;
      if (WALK_OVER.test(t)) { for (const [x, y] of open) kept.push({ t, x: p.x, y: p.y, tile: [x, y], why: 'walk over' }); continue; }
      if (SET_PIECES.test(t)) { for (const [x, y] of open) kept.push({ t, x: p.x, y: p.y, tile: [x, y], why: 'set piece' }); continue; }
      const mine = [];
      // the piece's own tiles first, then outward, so a prop keeps its middle when an edge has to stay open
      open.sort((a, b) => Math.hypot(a[0] - p.x, a[1] - p.y) - Math.hypot(b[0] - p.x, b[1] - p.y));
      for (const [x, y] of open) {
        let why = null;
        if (prot.has(K(x, y))) why = 'protected';
        else if (lastWay(x, y)) why = 'approach';
        else if (!quad(x, y)) why = 'narrow';
        else if (!joined(x, y)) why = 'splits';
        else {
          const near = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && walk(x + dx, y + dy) && quad(x + dx, y + dy)) near.push([x + dx, y + dy]);
          rows[y][x] = '#';
          // a neighbour left out of every open 2 x 2 is fine in a dead strip behind a prop, not as the one way through
          if (near.some(([a, b]) => !quad(a, b) && !joined(a, b))) { rows[y][x] = '.'; why = 'narrow'; }
        }
        if (why) kept.push({ t, x: p.x, y: p.y, tile: [x, y], why }); else mine.push([x, y]);
      }
      if (mine.length) done.push({ t, x: p.x, y: p.y, tiles: mine });
    }
    // reach: put back any piece that cut off something the arrival reached
    let after = reachAll();
    const lost = () => pois.filter(([x, y]) => inb(x, y) && before[K(x, y)] && !after[K(x, y)]);
    for (let guard = 0; guard < 50 && z.arrival; guard++) {
      const L2 = lost(); if (!L2.length) break;
      const [lx, ly] = L2[0];
      done.sort((a, b) => Math.hypot(a.x - lx, a.y - ly) - Math.hypot(b.x - lx, b.y - ly));
      const back = done.shift(); if (!back) break;
      for (const [x, y] of back.tiles) { rows[y][x] = '.'; kept.push({ t: back.t, x: back.x, y: back.y, tile: [x, y], why: 'reach' }); }
      after = reachAll();
    }
    z.collision = rows.map((r) => r.join(''));
    return { stamped: done.reduce((s, d) => s + d.tiles.length, 0), pieces: done.length, kept, lost: lost() };
  }
  return { apply, M };
}
