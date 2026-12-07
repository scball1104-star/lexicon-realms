// millyard (backlog 40, 2026-12-07): the Millrace mill yard's light and density pass. The yard's clutter (mr_yard, the
// start-realm square kit) stands on solid cells off every route and every person's spot, costs a few draw calls, and the
// yard's own low warm sun is data on the hub's region only. Render code is checked as data: no WebGL in node.
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert, eq } from './_helpers.mjs';
import { buildMill3d, millProp, MILL_IDS, YARD_KINDS } from '../../src/render3d/mill3d.js';
import millrace from '../../src/data/maps/millrace.js';
import { MR_TRAVEL_NPC_SPAWNS } from '../../src/data/millrace.js';
import { MOUNT_NPC_SPAWNS, MILL_HOOK } from '../../src/data/mounts.js';
import { WW_STORY_NPCS } from '../../src/data/weir_works.js';

const MILL_PEOPLE = [...MR_TRAVEL_NPC_SPAWNS, ...MOUNT_NPC_SPAWNS, ...WW_STORY_NPCS].filter((n) => n.zone === 'millrace');
import { YARD_DRESS, YARD_SUN } from '../../tools/maps/zone_millrace.mjs';

export const tests = [
  {
    name: 'millyard: the yard clutter is drawn, on solid cells in or by the plaza, never on a person, a door way or a route',
    fn() {
      assert(MILL_IDS.includes('mr_yard'), 'the kit knows mr_yard');
      const y = millrace.millProps.find((p) => p.t === 'mr_yard');
      assert(y && y.items.length === YARD_DRESS.length && y.items.length >= 24, `the zone lists the clutter (${y && y.items.length})`);
      for (const [k] of y.items) assert(YARD_KINDS.includes(k), `${k} is a kit piece`);
      const keep = new Set();
      for (const n of [...millrace.npcs, ...MILL_PEOPLE]) keep.add(`${n.x},${n.y}`);
      for (const l of millrace.lanterns) keep.add(`${l.x},${l.y}`);
      for (const [, x, yy] of MILL_HOOK.decor) { keep.add(`${x},${yy}`); keep.add(`${x + 1},${yy}`); }   // Dace's trough
      for (let x = Math.floor(MILL_HOOK.rail.x0); x <= Math.floor(MILL_HOOK.rail.x1); x++) for (const yy of [41, 42, 43, 44]) keep.add(`${x},${yy}`);   // the rail and the tied Courser
      for (const [x, yy] of [[81, 40], [92, 40], [102, 40], [106, 40], [106, 48], [100, 46], [87, 43], [81, 44], [80, 44]]) keep.add(`${x},${yy}`);   // door steps, kite land, the lookdev spot, Dace, Ferrick, the escort start
      for (const [t, , , , cells] of YARD_DRESS) for (const [cx, cy] of cells) {
        eq(millrace.collision[cy][cx], '#', `${t} cell ${cx},${cy} is solid`);
        assert(!keep.has(`${cx},${cy}`), `${t} cell ${cx},${cy} is not a person's or a door's spot`);
        assert(cx >= 76 && cx <= 113 && cy >= 40 && cy <= 56, `${t} cell ${cx},${cy} is in the yard`);
      }
      // every place a hero must reach is still reached from the arrival
      const W = millrace.w, seen = new Uint8Array(W * millrace.h), q = [millrace.arrival[1] * W + millrace.arrival[0]]; seen[q[0]] = 1;
      const ok = (x, yy) => x >= 0 && yy >= 0 && x < W && yy < millrace.h && millrace.collision[yy][x] === '.';
      for (let k = 0; k < q.length; k++) { const i = q[k], x = i % W, yy = (i / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (ok(x + dx, yy + dy) && !seen[(yy + dy) * W + x + dx]) { seen[(yy + dy) * W + x + dx] = 1; q.push((yy + dy) * W + x + dx); } }
      for (const [n, x, yy] of [...millrace.npcs.map((n) => [n.npc, n.x, n.y]), ...MILL_PEOPLE.map((n) => [n.npc, n.x, n.y]), ...millrace.lanterns.map((l) => [l.id, l.x, l.y]), ['kite land', 106, 48], ['inn door', 92, 40], ['shop door', 102, 40], ['mill door', 81, 40]]) {
        assert(seen[yy * W + x], `${n} at ${x},${yy} is reached on foot`);
      }
    },
  },
  {
    name: 'millyard: the yard clutter is one mesh per kit material (a few draw calls) and casts shadows',
    fn() {
      const p = millrace.millProps.find((q) => q.t === 'mr_yard');
      const o = millProp(p);
      let meshes = 0, cast = 0, tris = 0;
      o.traverse((m) => { if (m.isMesh) { meshes++; if (m.castShadow) cast++; tris += m.geometry.attributes.position.count / 3; } });
      assert(meshes >= 1 && meshes <= 4, `merged to ${meshes} meshes`);
      assert(cast >= 1, 'the wood and cloth cast shadows');
      assert(tris < 40000, `${tris} triangles`);
      const g = new THREE.Group(); const h = buildMill3d(millrace, g);
      assert(h.root.children.some((c) => c.children.some((k) => k.name === 'mr_yard')), 'built with the zone');
    },
  },
  {
    name: 'millyard: the low warm sun is the hub region\'s own lighting, nowhere else',
    fn() {
      const r = millrace.regions.find((q) => q.id === 'mr_mill');
      assert(r && r.lighting && r.lighting.sun, 'the hub region has a sun');
      eq(JSON.stringify(r.lighting.sun), JSON.stringify(YARD_SUN));
      assert(YARD_SUN.elev < 0.25 && YARD_SUN.az < -0.5, 'low, in the west');
      const c = new THREE.Color(YARD_SUN.color);
      assert(c.r > c.g && c.g > c.b, 'warm');
      assert(!millrace.lighting.sun, 'the zone itself keeps the day sun');
      eq(millrace.regions.filter((q) => q.lighting && q.lighting.sun).length, 1, 'one region only');
    },
  },
];
