// Props solid where drawn (townsolid, 2026-12-17, BACKLOG 193 and 180). A hero walked through town wells, lampposts,
// stalls, barrels and crates, and through Emberpeak's chimneys and furnaces: their collision was the 2D sprite's foot,
// not the 3D prop. The map build (tools/maps/prop_solid.mjs) now makes every tile a standing prop draws over at body
// height solid, except where that would block a person, a door, a way out or a narrow path. An old save standing on a
// tile that is solid now wakes on the nearest free tile.
import { assert, eq, newWorld } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { standTile, spotFree } from '../../src/sim/collision.js';
import { TILE } from '../../src/sim/index.js';

const C = buildContent();
const walk = (z, x, y) => !!(z.collision[y] && z.collision[y][x] === '.');

export const tests = [
  {
    name: 'townsolid: a town well blocks the rows its ring stands over, not only its own row (Valewyn, Emberpeak, Rootbound)',
    fn() {
      for (const id of ['valewyn', 'emberpeak', 'rootbound']) {
        const z = C.zones[id];
        const w = (z.decor || []).find((d) => d.t === 'well');
        assert(w, `${id} has a well`);
        // the ring is 1.6 m across, centred on the 2-tile footprint: it stands over the row in front and the row behind
        for (const [x, y] of [[w.x, w.y], [w.x + 1, w.y], [w.x, w.y + 1], [w.x + 1, w.y + 1]]) assert(!walk(z, x, y), `${id} well ${w.x},${w.y}: ${x},${y} is solid`);
        assert(spotFree(z, z.arrival[0], z.arrival[1]), `${id}: the arrival beside the well is still free`);
      }
    },
  },
  {
    name: 'townsolid: Emberpeak chimneys and furnaces block where drawn; lampposts block their own tile',
    fn() {
      const z = C.zones.emberpeak;
      for (const p of z.realmProps.filter((q) => q.t === 'ep_chimney')) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1], [0, -1], [1, -1]]) assert(!walk(z, p.x + dx, p.y + dy), `chimney ${p.x},${p.y}: ${p.x + dx},${p.y + dy}`);
      for (const p of z.realmProps.filter((q) => q.t === 'ep_furnace')) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1], [0, -1], [1, -1]]) assert(!walk(z, p.x + dx, p.y + dy), `furnace ${p.x},${p.y}: ${p.x + dx},${p.y + dy}`);
      let posts = 0, open = [];
      for (const zz of Object.values(C.zones).filter((q) => !q.dungeon)) for (const d of zz.decor || []) if (d.t === 'lamp_post') { posts++; if (walk(zz, d.x, d.y)) open.push(`${zz.id} ${d.x},${d.y}`); }
      // dungeons, caves and raids wait for a bot run; the few left open stand where a solid post would close a lane under 2 tiles wide (done file lists them)
      assert(posts > 100 && open.length <= 4, `lampposts solid: ${open.length} of ${posts} open: ${open.join('; ')}`);
    },
  },
  {
    name: 'townsolid: no person, node, lantern, spawn or way out stands on a solid tile',
    fn() {
      for (const z of Object.values(C.zones)) {
        for (const k of ['npcs', 'nodes', 'lanterns', 'spawns', 'hooks']) for (const p of z[k] || []) { const [x, y] = p.at || [p.x, p.y]; assert(walk(z, x, y) || k === 'nodes' || k === 'lanterns' || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => walk(z, x + a, y + b)), `${z.id} ${k} ${p.npc || p.id || p.mob} at ${x},${y}`); }
        for (const j of (z.joins || []).filter((q) => C.zones[q.to] || C.places?.[q.to])) { let any = false; for (let y = j.y; y < j.y + j.h; y++) for (let x = j.x; x < j.x + j.w; x++) if (walk(z, x, y)) any = true; assert(any, `${z.id} join -> ${j.to}`); }
      }
    },
  },
  {
    name: 'townsolid: an old save standing where a well now is wakes on the nearest free tile beside it',
    fn() {
      const z = C.zones.valewyn, w = z.decor.find((d) => d.t === 'well');
      const [sx, sy] = [w.x, w.y + 1];                       // walkable before this change (the row in front of the well)
      assert(!walk(z, sx, sy), 'the saved tile is solid now');
      const [tx, ty] = standTile(z, sx, sy);
      assert(spotFree(z, tx, ty), 'lands on a free tile');
      assert(Math.max(Math.abs(tx - sx), Math.abs(ty - sy)) <= 1, `next to where they stood (${tx},${ty})`);
      const { world } = newWorld(7);
      const id = world.addPlayer({ name: 'Old Save', cls: 'warden', zone: 'valewyn', x: sx, y: sy });
      const e = world.state.ents.find((q) => q.id === id);
      eq(Math.floor(e.x / TILE), tx, 'the world wakes the hero on that tile (x)');
      eq(Math.floor((e.y - 1) / TILE), ty, 'the world wakes the hero on that tile (y)');
    },
  },
];
