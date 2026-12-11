// millyard (backlog 40, 2026-12-07): the Millrace mill yard's light and density pass. The yard's clutter (mr_yard, the
// start-realm square kit) stands on solid cells off every route and every person's spot, costs a few draw calls, and the
// yard's own low warm sun is data on the hub's region only. Render code is checked as data: no WebGL in node.
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert, eq } from './_helpers.mjs';
import { buildMill3d, millProp, deckPlan, yardFlagCells, MILL_IDS, YARD_KINDS, RICK_THATCH, STRAW_PER_TILE } from '../../src/render3d/mill3d.js';
import millrace from '../../src/data/maps/millrace.js';
import { MR_TRAVEL_NPC_SPAWNS } from '../../src/data/millrace.js';
import { MOUNT_NPC_SPAWNS, MILL_HOOK } from '../../src/data/mounts.js';
import { WW_STORY_NPCS } from '../../src/data/weir_works.js';

const MILL_PEOPLE = [...MR_TRAVEL_NPC_SPAWNS, ...MOUNT_NPC_SPAWNS, ...WW_STORY_NPCS].filter((n) => n.zone === 'millrace');
import { YARD_DRESS, YARD_SUN, YARD_FLAGS, YARD_STRAW } from '../../tools/maps/zone_millrace.mjs';
import { planTown, lifeTowns } from '../../src/render3d/townlife_plan.js';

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
    name: 'millyard fix1: flagstones take the yard centre from the deck; the awning, sacks and straw are the yard\'s own textured kit on one yard-only material',
    fn() {
      const p = millrace.millProps.find((q) => q.t === 'mr_yard');
      eq(JSON.stringify(p.flags), JSON.stringify(YARD_FLAGS), 'the zone carries the flag rects');
      const F = yardFlagCells(millrace), D = deckPlan(millrace);
      assert(F.size >= 90, `the centre is flagged (${F.size} cells)`);
      for (const k of F) { const [x, y] = k.split(',').map(Number); eq(millrace.legend[millrace.ground[y][x]], 'plaza', `flag ${k} is a plaza cell`); }
      eq(D.flagged, F.size, 'the deck leaves every flagged cell to the stones');
      assert(D.yard - D.flagged > 200, `boards still floor the rest of the yard (${D.yard - D.flagged} tiles)`);
      assert(F.has('92,47') && F.has('100,46'), 'the lantern square and the lookdev spot are flagged');
      // the centre band: every row 44..49 between x 86 and 101 is mostly stone
      for (let y = 44; y <= 49; y++) { let n = 0; for (let x = 86; x <= 101; x++) if (F.has(`${x},${y}`)) n++; assert(n >= 13, `row ${y} is stone across the centre (${n})`); }
      const o = millProp(p, millrace);
      const mats = new Map();
      let fl = null;
      o.traverse((m) => { if (m.isMesh) { if (m.name === 'mr_yard_flags') fl = m; else mats.set(m.material.name, m); } });
      assert(fl && !fl.castShadow && fl.receiveShadow && fl.material === mats.get('mr_yard_cloth').material, 'the flagstones: their own mesh on the yard material, receiving shadows, not casting');
      assert(fl.userData.stones > 500, `${fl.userData.stones} stones`);
      assert(mats.has('mr_yard_cloth') && mats.has('lr_kit_prop'), `the yard kit and the square kit (${[...mats.keys()]})`);
      assert(!mats.has('lr_kit_cloth'), 'the kit\'s flat awning cloth is gone from the yard');
      const y = mats.get('mr_yard_cloth');
      assert(y.material !== mats.get('lr_kit_prop').material && y.material.side === THREE.DoubleSide && y.material.vertexColors, 'a yard-only two-sided material, coloured per vertex');
      // the awning's stripes: red and cream both present high over the stall (y about 1.6 to 2.4)
      const P = y.geometry.attributes.position, C = y.geometry.attributes.color;
      let red = 0, cream = 0, straw = 0, stone = 0;
      const FP = fl.geometry.attributes.position, FC = fl.geometry.attributes.color;
      for (let i = 0; i < FP.count; i++) { const r = FC.getX(i), g = FC.getY(i); if (FP.getY(i) < 0.1 && Math.abs(r - g) < 0.15 && r > 0.15) stone++; }
      for (let i = 0; i < P.count; i++) {
        const r = C.getX(i), g = C.getY(i), b = C.getZ(i), h = P.getY(i);
        if (h > 1.6 && h < 2.45 && r > 0.25 && g < r * 0.45) red++;
        if (h > 1.6 && h < 2.45 && r > 0.55 && g > 0.5 && b > 0.35) cream++;
        if (h > 0.05 && r > 0.4 && g > 0.3 && b < g * 0.75) straw++;
      }
      assert(red > 100 && cream > 100, `a striped awning (${red} red, ${cream} cream vertices)`);
      assert(straw > 3000, `straw (${straw} vertices)`);
      assert(stone > 10000, `flagstones (${stone} vertices)`);
      assert(P.count / 3 < 40000, `${P.count / 3} triangles in the yard kit`);
      // the map's own rick and bale keep their cells; the straw covers stand on them
      for (const [t, x, yy] of [['x1_haystack_a', 99, 51], ['x1_haybale', 102, 52]]) {
        assert(millrace.decor.some((d) => d.t === t && d.x === x && d.y === yy), `${t} still in the map at ${x},${yy}`);
        eq(millrace.collision[yy][x], '#', `${t} cell solid`);
      }
      assert(p.items.some(([k, x, yy]) => k === 'haystack' && x === 100 && yy === 51.5) && p.items.some(([k, x, yy]) => k === 'roundbale' && x === 102.5 && yy === 52.5), 'the covers sit on the rick and the bale');
    },
  },
  {
    name: 'millyard4: straw on the boards (never on the flagstones), a roofed well in the square, jars for the planter, a combed rick, and no townsfolk standing in the lantern\'s walk',
    fn() {
      const p = millrace.millProps.find((q) => q.t === 'mr_yard');
      eq(JSON.stringify(p.straw), JSON.stringify(YARD_STRAW), 'the zone carries the straw patches');
      assert(YARD_STRAW.length >= 10, `${YARD_STRAW.length} straw patches`);
      const F = yardFlagCells(millrace);
      for (const [x, yy, r] of YARD_STRAW) {
        const cx = Math.floor(x), cy = Math.floor(yy);
        assert(r > 0 && r <= 1.2, `patch ${x},${yy} radius ${r}`);
        assert(cx >= 78 && cx <= 108 && cy >= 40 && cy <= 55 && !F.has(`${cx},${cy}`), `patch ${x},${yy} centre on the yard's boards or earth, not the stones`);
      }
      // the floor mesh (flagstones + straw) never casts and holds the straw
      const g = millProp(p, millrace), fl = g.getObjectByName('mr_yard_flags');
      assert(fl && fl.castShadow === false && fl.receiveShadow, 'one non-casting floor mesh');
      const area = YARD_STRAW.reduce((a, [, , r]) => a + Math.PI * r * r, 0);
      assert(fl.geometry.attributes.position.count / 3 >= Math.floor(area * STRAW_PER_TILE * 0.9), 'the straw is in the floor mesh');
      // the well: decor in the flagstone square, on solid cells, the lantern and its post clear
      const w = millrace.decor.find((d) => d.t === 'well');
      assert(w && F.has(`${w.x},${w.y}`), `a well in the flagstone square (${w && w.x},${w && w.y})`);
      eq(millrace.collision[w.y][w.x], '#', 'the well is solid');
      const lan = millrace.lanterns.find((l) => l.id === 'mr_mill');
      assert(Math.hypot(w.x - lan.x, w.y - lan.y) >= 2, 'the well is off the lantern');
      // the plain planter box by the stall is now jars
      assert(!YARD_DRESS.some(([k, x, yy]) => k === 'planter' && x === 97.5 && yy === 44.5) && YARD_DRESS.some(([k, x, yy]) => k === 'jars' && x === 97.5 && yy === 44.5), 'jars, not the planter, by the stall');
      assert(RICK_THATCH >= 600, 'the rick is thatched all over');
      // townsfolk (cosmetic, townlife_plan.js): no standing chat group within 3 tiles of the lantern's walk south of the stall
      const plan = planTown(millrace, lifeTowns(millrace).find((r) => r.id === 'mr_mill'), null, {});
      for (const f of plan.folk) if (f.kind === 'chat') for (const l of f.legs) assert(!(Math.abs(l.x - 100.5) < 2 && l.z > 46.6 && l.z < 51), `chat ${f.id} stands at ${l.x.toFixed(1)},${l.z.toFixed(1)}, in the walk south of the lookdev spot`);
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
