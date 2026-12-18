// fixups (BACKLOG 197): the verifier found Willowmere's well still walk-through after townsolid. Cause: the map build
// (tools/maps/prop_solid.mjs) kept a 1-tile ring round every person, node, lantern and spawn open, so a well with a
// villager or the lantern beside it kept its ring rows open, and the scribe Corwen stood ON the well's north row (22,16).
// Now a point keeps only its own tile plus one way up to it; a point on a solid tile keeps the ring it may be moved to;
// a sign's board may go solid. Corwen stands two tiles west of the well.
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { REGION_AT } from '../../src/data/maps/layout.js';

const C = buildContent();
const walk = (z, x, y) => !!(z.collision[y] && z.collision[y][x] === '.');
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export const tests = [
  {
    name: 'propsolid2: Willowmere`s well blocks its whole ring (2 x 3 tiles), Valewyn`s too; nobody stands on a well',
    fn() {
      const [ox, oy] = REGION_AT.willowmere;
      const W = C.zones.world;
      for (let y = 16; y <= 18; y++) for (let x = 22; x <= 23; x++) assert(!walk(W, ox + x, oy + y), `Willowmere well ${x},${y} solid`);
      const V = C.zones.valewyn, vw = V.decor.find((d) => d.t === 'well');
      for (let y = vw.y - 1; y <= vw.y + 1; y++) for (let x = vw.x; x <= vw.x + 1; x++) assert(!walk(V, x, y), `Valewyn well ${x},${y} solid`);
      const corwen = (C.spawns || []).find((s) => s.npc === 'corwen');
      assert(corwen && walk(W, corwen.x, corwen.y), `Corwen stands on a free tile (${corwen && [corwen.x, corwen.y]})`);
      assert(!(corwen.x >= ox + 22 && corwen.x <= ox + 23 && corwen.y >= oy + 16 && corwen.y <= oy + 18), 'not on the well');
    },
  },
  {
    name: 'propsolid2: every person and lantern outside dungeons stands on a free tile with a free tile beside it; every node has a free tile at hand',
    fn() {
      const bad = [];
      for (const z of Object.values(C.zones)) {
        if (z.dungeon) continue;
        const pts = [...(z.npcs || []), ...(z.lanterns || [])].map((p) => [p.npc || p.id, ...(p.at || [p.x, p.y])]);
        for (const s of C.spawns || []) if (s.npc && s.zone === z.id) pts.push([s.npc, s.x, s.y]);
        for (const [n, x, y] of pts) if (!walk(z, x, y) || !N4.some(([a, b]) => walk(z, x + a, y + b))) bad.push(`${z.id} ${n} ${x},${y}`);
        // a node may BE the thing (a standing stone you take a rubbing of): it needs a free tile beside it to be used from
        for (const p of z.nodes || []) { const [x, y] = p.at || [p.x, p.y]; let ok = walk(z, x, y); for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) ok = ok || walk(z, x + a, y + b); if (!ok) bad.push(`${z.id} ${p.id} ${x},${y}`); }
      }
      eq(bad.join('; '), '', 'boxed in or on a solid tile');
    },
  },
];
