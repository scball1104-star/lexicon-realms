// Kite flights take off and land where a hero can walk (flightlanding, 2026-12-09, backlog 83 from verify_int55).
// The bot's wall check skips a player while e.flight is set (ride or kite), so a kite route that set a hero down inside
// a wall, on water, on a join, or on a patch cut off from the roads would no longer be flagged mid-flight. Rides are walked
// by ride_routes.test.mjs; this file covers the kites (content.travel.flight.points and content.travel.routes, built by
// src/data/travel.js flightRoute) plus where every ride sets its rider down.
//
// What src/sim/travel.js does, and so what is checked:
//   take-off  'fly' needs the hero within INTERACT_RANGE_PX + 8 of the master npc (the spawn at point x, y), and the
//             route's first leg starts in that zone within 1.5 tiles of the master (no place() when the zones match).
//   landing   land() calls place(to.zone, to.land), which runs standTile: a blocked land tile is MOVED silently to the
//             nearest free tile reachable from the arrival. So the authored land tile itself must be free, or the hero
//             lands somewhere nobody chose. The route's last point should sit beside it (no long hop at the landing).
//   on foot   both tiles reachable on foot from the zone's arrival (the main road in), with some road tile (dirt or
//             plaza) reachable on foot. The walk to the nearest road is measured, not bounded (see the comment below).
import { assert, content } from './_harness.mjs';
import { spotFree, standTile, inJoin } from '../../src/sim/collision.js';
import { TRAVEL_NPC_SPAWNS } from '../../src/data/travel.js';
import { reach } from '../../tools/maps/kit.mjs';
import { SUB, TILE, INTERACT_RANGE_PX } from '../../src/sim/constants.js';

const ROAD = new Set(['dirt', 'plaza']);
const WET = new Set(['water', 'shallow']);
// tiles between a route's end and the tile the hero stands on: each point lands one tile below its master, and the
// Ferrick's Mill routes start on that land tile, one below the master (millrace.js MR_ROUTES); both are fine
const HOP_MAX = 1.5;

const seenOf = new Map();
function onFoot(z) {
  if (!seenOf.has(z.id)) seenOf.set(z.id, reach(z, z.arrival[0], z.arrival[1]));
  return seenOf.get(z.id);
}
/** Tiles on foot from (x, y) to the nearest road tile, 4-way through walkable cells; Infinity if none. */
function roadWalk(z, x, y) {
  const seen = new Uint8Array(z.w * z.h), q = [[x, y, 0]];
  seen[y * z.w + x] = 1;
  for (let h = 0; h < q.length; h++) {
    const [cx, cy, d] = q[h];
    if (ROAD.has(z.legend[z.ground[cy][cx]])) return d;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= z.w || ny >= z.h || seen[ny * z.w + nx] || z.collision[ny][nx] !== '.') continue;
      seen[ny * z.w + nx] = 1;
      q.push([nx, ny, d + 1]);
    }
  }
  return Infinity;
}

/** Every reason a hero could not stand on (x, y) in zone zid after a flight or a ride, as strings. */
export function standIssues(C, zid, x, y) {
  const z = C.zones[zid];
  if (!z) return [`no zone ${zid}`];
  if (!(x >= 0 && y >= 0 && x < z.w && y < z.h)) return [`off the map (${z.w}x${z.h})`];
  const out = [];
  const g = z.legend[z.ground[y][x]];
  if (z.collision[y][x] !== '.') out.push(`collision '${z.collision[y][x]}' (ground ${g})`);
  if (WET.has(g)) out.push(`on ${g}`);
  if (!spotFree(z, x, y)) out.push('feet box blocked');
  const s = standTile(z, x, y);
  if (s[0] !== x || s[1] !== y) out.push(`standTile moves the hero to ${s}`);
  if (inJoin(z, x, y)) out.push('inside a zone join (carried straight on)');
  // the arrival is the main road in (every arrival is within 7 tiles of a dirt or plaza tile); the walk to the nearest
  // road is not bounded: the Far Margin kite posts at the pans and shingle marks stand on survey marks 39 and 67 tiles
  // from the nearest road, which reads as intended (kites placed out at the marks), not a bad landing
  if (onFoot(z)[y * z.w + x] !== 1) out.push(`not reachable on foot from the arrival ${z.arrival}`);
  else if (roadWalk(z, x, y) === Infinity) out.push('no road tile reachable on foot');
  return out;
}

/** All landing and take-off problems in the content, as strings prefixed 'flight point', 'route' or 'ride'; [] when clean. */
export function flightIssues(C) {
  const T = C.travel, out = [];
  const reachPx = INTERACT_RANGE_PX + 8;   // travel.js near(): talking range in px (SUB / 16)
  const at = (zid, x, y) => `${zid} ${x},${y}`;
  // a tile (not the npc's own) a hero can stand on, reached on foot, within talking range of an npc spawn
  const canTalk = (sp) => {
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++)
      if ((dx || dy) && Math.hypot(dx, dy) * TILE / SUB <= reachPx && !standIssues(C, sp.zone, sp.x + dx, sp.y + dy).length) return true;
    return false;
  };
  for (const p of Object.values(T.flight.points)) {
    for (const m of standIssues(C, p.zone, p.land[0], p.land[1])) out.push(`flight point ${p.id}: landing ${at(p.zone, ...p.land)}: ${m}`);
    const sp = TRAVEL_NPC_SPAWNS.find((n) => n.npc === p.npc);
    if (!sp) { out.push(`flight point ${p.id}: master ${p.npc} has no spawn`); continue; }
    if (sp.zone !== p.zone || sp.x !== p.x || sp.y !== p.y) out.push(`flight point ${p.id}: master stands at ${at(sp.zone, sp.x, sp.y)}, the point says ${at(p.zone, p.x, p.y)}`);
    if (!canTalk(sp)) out.push(`flight point ${p.id}: take-off: no free tile reachable on foot within talking range of the master at ${at(p.zone, sp.x, sp.y)}`);
  }
  for (const [k, r] of Object.entries(T.routes)) {
    const [a, b] = k.split('>').map((id) => T.flight.points[id]);
    const L0 = r.legs[0], Ln = r.legs[r.legs.length - 1];
    const s = L0.pts[0], e = Ln.pts[Ln.pts.length - 1];
    if (L0.zone !== a.zone) out.push(`route ${k}: takes off in ${L0.zone}, the master is in ${a.zone}`);
    else { const off = Math.hypot(s[0] - a.x, s[1] - a.y); if (off > HOP_MAX) out.push(`route ${k}: takes off at ${s}, ${off.toFixed(1)} tiles from the master at ${a.x},${a.y}`); }
    if (Ln.zone !== b.zone) out.push(`route ${k}: last leg in ${Ln.zone}, lands in ${b.zone}`);
    else { const hop = Math.hypot(e[0] - b.land[0], e[1] - b.land[1]); if (hop > HOP_MAX) out.push(`route ${k}: last point ${e} is ${hop.toFixed(1)} tiles from the landing ${b.land}`); }
    for (const L of r.legs) {
      const Z = C.zones[L.zone];
      if (!Z) { out.push(`route ${k}: no zone ${L.zone}`); continue; }
      for (const [x, y] of L.pts) if (!(x >= 0 && y >= 0 && x < Z.w && y < Z.h)) out.push(`route ${k}: point ${x},${y} off the ${L.zone} map`);
    }
  }
  // rides: the walk of each leg is ride_routes.test.mjs; here, where the rider is set down
  for (const r of Object.values(T.rides || {})) {
    for (const m of standIssues(C, r.zone, r.land[0], r.land[1])) out.push(`ride ${r.id}: landing ${at(r.zone, ...r.land)}: ${m}`);
    const Ln = r.legs[r.legs.length - 1];
    if (Ln.zone !== r.zone) out.push(`ride ${r.id}: last leg in ${Ln.zone}, lands in ${r.zone}`);
    const sp = C.spawns.find((n) => n.npc === r.npc);
    if (!sp) out.push(`ride ${r.id}: ${r.npc} has no spawn`);
    else if (!canTalk(sp)) out.push(`ride ${r.id}: no free tile reachable on foot within talking range of ${r.npc} at ${at(sp.zone, sp.x, sp.y)}`);
  }
  return out;
}

export const tests = [
  {
    name: 'kite flights: every flight point lands on a free, dry, joinless tile the hero can walk to the roads from (no silent standTile move)',
    fn() {
      const bad = flightIssues(content()).filter((m) => m.startsWith('flight point') && m.includes('landing'));
      assert(!bad.length, `${bad.length} bad landing(s):\n  ${bad.join('\n  ')}`);
    },
  },
  {
    name: 'kite flights: every master stands where its point says and a hero can walk up to it (take-off)',
    fn() {
      const bad = flightIssues(content()).filter((m) => m.startsWith('flight point') && !m.includes('landing'));
      assert(!bad.length, `${bad.length} bad take-off(s):\n  ${bad.join('\n  ')}`);
    },
  },
  {
    name: 'kite flights: every route takes off at its master and ends beside the landing, in the right zones, on the map',
    fn() {
      const C = content();
      assert(Object.keys(C.travel.routes).length >= 2, 'routes built');
      const bad = flightIssues(C).filter((m) => m.startsWith('route'));
      assert(!bad.length, `${bad.length} bad route(s):\n  ${bad.join('\n  ')}`);
    },
  },
  {
    name: 'rides: every ferry and ore cart sets its rider down on a free tile reachable on foot, and its npc can be walked up to',
    fn() {
      const bad = flightIssues(content()).filter((m) => m.startsWith('ride'));
      assert(!bad.length, `${bad.length} bad ride end(s):\n  ${bad.join('\n  ')}`);
    },
  },
];
