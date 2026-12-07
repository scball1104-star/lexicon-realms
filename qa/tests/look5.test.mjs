// look5 (2026-12-02, the look rescore of 2026-12-01): the Barrow's floor, the Lampblack Mine's floor, the Millrace yard
// (the deck, the yard wheel and its flume) and the Flood Lanes (the catwalk planks, the thin shore foam). Render code is
// checked as data: no WebGL in node.
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert, eq } from './_helpers.mjs';
import { floorSheet, caveFloorColour, wallDistance, dressCave } from '../../src/render3d/cave3d.js';
import { dressBarrowFloor, isBarrowFloor, barrowPaths } from '../../src/render3d/barrow3d.js';
import { buildMill3d, deckPlan, millProp, MILL_IDS } from '../../src/render3d/mill3d.js';
import { patchSurface } from '../../src/render3d/water_kit.js';
import { cells, dungeonPlan } from '../../src/render/dungeon_plan.js';
import barrow from '../../src/data/maps/barrow.js';
import barrowDeep from '../../src/data/maps/barrow_deep.js';
import watchtower from '../../src/data/maps/watchtower.js';
import mine from '../../src/data/maps/lampblack_mine.js';
import millrace from '../../src/data/maps/millrace.js';

const floorCount = (z) => { const { W, H, floor } = cells(z); let n = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (floor(x, y)) n++; return n; };
// a builder stand-in for dressCave (it merges its rocks and pebbles through B)
const stubB = () => ({ n: 0, mergeGeo() { this.n++; }, mergeGroup() { this.n++; }, instance() { this.n++; } });
// a canvas stand-in for the glow and dot textures, only while a test runs (another test file may have its own)
function withDoc(fn) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document'), prev = globalThis.document;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  if (!prev) globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
  try { return fn(); } finally { if (!prev) { if (had) globalThis.document = prev; else delete globalThis.document; } }
}

export const tests = [
  {
    name: 'look5 mine floor: one smooth sheet over every floor cell, a dark soot rim at the walls, no blotches in the open',
    fn() {
      const S = floorSheet(mine, caveFloorColour, { step: 0.5 });
      eq(S.ind.length / 3, floorCount(mine) * 8, 'two triangles for each of the four quarter-tiles of every floor cell');
      const { solid } = cells(mine);
      const dist = wallDistance(solid);
      let rim = 0, rimN = 0, open = 0, openN = 0, jump = 0;
      const nv = S.pos.length / 3, at = new Map();
      for (let i = 0; i < nv; i++) {
        const x = S.pos[i * 3], z = S.pos[i * 3 + 2], d = dist(x, z), a = S.col[i * 4 + 3];
        at.set(`${x},${z}`, i);
        if (d < 0.2) { rim += a; rimN++; } else if (d > 3) { open += a; openN++; }
      }
      rim /= rimN; open /= openN;
      assert(rim > 0.6, `the soot rim is dark at the wall foot (mean alpha ${rim.toFixed(2)})`);
      assert(open < 0.32, `the open floor is a light touch (mean alpha ${open.toFixed(2)})`);
      // smooth: away from the walls, neighbouring vertices (half a tile apart) never jump in tone
      for (let i = 0; i < nv; i++) {
        const x = S.pos[i * 3], z = S.pos[i * 3 + 2];
        if (dist(x, z) < 3) continue;
        const j = at.get(`${x + 0.5},${z}`); if (j === undefined || dist(x + 0.5, z) < 3) continue;
        for (let c = 0; c < 4; c++) jump = Math.max(jump, Math.abs(S.col[i * 4 + c] - S.col[j * 4 + c]));
      }
      assert(jump < 0.06, `no blotch edges in the open (largest step ${jump.toFixed(3)})`);
      // no green: the moss patches read as camouflage under the ember light
      for (let i = 0; i < nv; i++) assert(S.col[i * 4 + 1] <= S.col[i * 4] + 1e-6, 'never greener than red');
    },
  },
  {
    name: 'look5 cave dressing: the floor sheet replaces the patches (one mesh in the returned group); the same cave twice is the same',
    fn: () => withDoc(() => {
      const plan = dungeonPlan(mine);
      const a = dressCave(stubB(), mine, plan), b = dressCave(stubB(), mine, plan);
      assert(a.userData.sheet, 'the sheet is there');
      const sheet = a.children.find((m) => m.name === 'cv_floor');
      assert(sheet && sheet.material.vertexColors && sheet.material.transparent && sheet.geometry.attributes.color.itemSize === 4, 'one lit sheet, alpha per vertex');
      eq(JSON.stringify(a.userData), JSON.stringify(b.userData), 'deterministic');
      eq(sheet.geometry.index.count, b.children.find((m) => m.name === 'cv_floor').geometry.index.count, 'same sheet');
    }),
  },
  {
    name: 'look5 Barrow floor: only the Barrow and the Barrow Deep; earth, paths, flagstones, cracks, scatter, rubble, puddles and votive candles, the same every time',
    fn: () => withDoc(() => {
      assert(isBarrowFloor(barrow) && isBarrowFloor(barrowDeep) && isBarrowFloor({ ...barrow, id: 'barrow#12' }), 'the Barrow and its copies');
      assert(!isBarrowFloor(watchtower) && dressBarrowFloor(watchtower, dungeonPlan(watchtower)) === null, 'other dungeons draw as before');
      assert(!isBarrowFloor(mine), 'never a cave');
      const plan = dungeonPlan(barrow);
      const r = dressBarrowFloor(barrow, plan), r2 = dressBarrowFloor(barrow, plan);
      eq(JSON.stringify(r.group.userData), JSON.stringify(r2.group.userData), 'deterministic');
      const u = r.group.userData;
      for (const k of ['cracks', 'bones', 'heaps', 'chips', 'candles', 'puddles']) assert(u[k] > 5, `${k}: ${u[k]}`);
      eq(r.group.children.length, 4, 'four draw calls: the sheet, the flagstones, the puddles, the scatter');
      const flames = r.glows.filter((g) => g.kind === 'flame'), pools = r.glows.filter((g) => g.kind === 'pool');
      eq(pools.length, u.candles, 'a warm pool under every candle cluster');
      assert(flames.length >= 2 * u.candles, 'every cluster has 2 or more flames');
      // candles keep 4 tiles apart and off the door, the lantern, the arrival, the chest and the word door
      const cs = pools.map((p) => [Math.floor(p.x), Math.floor(p.z)]);
      for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) assert(Math.hypot(cs[i][0] - cs[j][0], cs[i][1] - cs[j][1]) >= 3, 'candles spread out');
      const keepOff = [...barrow.joins.map((j) => [j.x, j.y]), ...barrow.lanterns.map((l) => [l.x, l.y]), barrow.arrival, ...barrow.dungeon.chests.map((c) => [c.x, c.y])];
      for (const [x, y] of cs) for (const [kx, ky] of keepOff) assert(Math.max(Math.abs(x - kx), Math.abs(y - ky)) > 1, `a candle at ${x},${y} is clear of ${kx},${ky}`);
      // the worn path runs from the arrival to the door out
      const P = barrowPaths(barrow);
      assert(P.has(`${barrow.arrival[0]},${barrow.arrival[1]}`), 'the path starts at the arrival');
      const j = barrow.joins[0];
      assert([...P].some((k) => { const [x, y] = k.split(',').map(Number); return Math.abs(x - j.x) <= 2 && Math.abs(y - j.y) <= 2; }), 'and reaches the door out');
      const ch = barrow.dungeon.chests[0];
      assert([...P].some((k) => { const [x, y] = k.split(',').map(Number); return Math.abs(x - ch.x) <= 2 && Math.abs(y - ch.y) <= 2; }), 'and the strongbox');
      // the sheet stays a light touch on the paths and dark at the wall foot
      const sheet = r.group.children.find((m) => m.name === 'bw_floor_sheet');
      assert(sheet.geometry.attributes.color.itemSize === 4 && sheet.material.depthWrite === false, 'a transparent sheet');
      const scatter = r.group.children.find((m) => m.name === 'bw_scatter');
      assert(scatter.geometry.attributes.position.count < 80000, `the scatter stays light (${scatter.geometry.attributes.position.count} vertices)`);
      // barrowfloor (backlog 46): flagstones on the worn walk and in the room middles, never on a wall, the lantern or
      // a planned prop; a rubble skirt at the wall foot
      const { floor } = cells(barrow), flags = r.group.children.find((m) => m.name === 'bw_flags');
      assert(u.flags > 300 && u.walk > 100 && u.flags - u.walk > 100, `slabs on the walk and in the rooms: ${u.walk} of ${u.flags}`);
      assert(u.rubble > 40, `rubble along the walls: ${u.rubble}`);
      assert(flags && !flags.material.transparent && flags.material.map, 'one opaque, textured slab mesh');
      const fp = flags.geometry.attributes.position.array, lant = new Set(barrow.lanterns.map((l) => `${l.x},${l.y}`));
      for (let i = 0; i < fp.length; i += 3) {
        const x = Math.floor(fp[i]), y = Math.floor(fp[i + 2]);
        assert(floor(x, y) && !lant.has(`${x},${y}`), `a slab corner at ${fp[i].toFixed(2)},${fp[i + 2].toFixed(2)} is on open floor`);
        assert(fp[i + 1] > 0.005 && fp[i + 1] < 0.02, 'slabs lie under the sheet');
      }
    }),
  },
  {
    name: 'look5 Millrace deck: boards with gaps over the plaza, planks across every catwalk tile with a wet edge, stringers and posts; one mesh',
    fn() {
      const D = deckPlan(millrace);
      let plaza = 0, bridge = 0;
      const B = new Set(millrace.overlays.filter((o) => /^bridge_wood/.test(o.t)).map((o) => `${o.x},${o.y}`));
      for (let y = 0; y < millrace.h; y++) for (let x = 0; x < millrace.w; x++) if (millrace.legend[millrace.ground[y][x]] === 'plaza') { if (B.has(`${x},${y}`)) bridge++; else plaza++; }
      eq(D.yard, plaza, 'every yard tile is boarded');
      eq(D.bridges, bridge, 'every catwalk tile is planked');
      assert(D.boards > plaza * 0.5, `boards in staggered lengths (${D.boards} over ${plaza} tiles)`);
      assert(D.posts > 40, `posts along the catwalks (${D.posts})`);
      // dark gaps under the boards: some vertices near black, the boards themselves never
      let dark = 0; for (let i = 0; i < D.col.length; i += 3) if (D.col[i] < 0.03) dark++;
      assert(dark > 0, 'the gaps are dark');
      const g = new THREE.Group(); const h = buildMill3d(millrace, g);
      assert(h.deck && h.deck.name === 'mr_deck' && h.deck.geometry.index.count === D.ind.length, 'the deck is one mesh');
      assert(h.deck.material.vertexColors, 'colour per vertex');
    },
  },
  {
    name: 'look5 Millrace yard wheel: an overshot wheel in a pit and its flume, in the hub, on solid cells off every route; wheels baked to few meshes',
    fn() {
      assert(MILL_IDS.includes('mr_pitwheel') && MILL_IDS.includes('mr_flume'), 'the kit knows them');
      const pit = millrace.millProps.find((p) => p.t === 'mr_pitwheel'), fl = millrace.millProps.find((p) => p.t === 'mr_flume');
      assert(pit && fl, 'both in the zone');
      const hub = millrace.spots.plaza;
      assert(pit.x >= hub.x0 && pit.x + pit.w - 1 <= hub.x1 && pit.y >= hub.y0 && pit.y + pit.h - 1 <= hub.y1, 'the wheel is in the plaza');
      for (let y = pit.y; y < pit.y + pit.h; y++) for (let x = pit.x; x < pit.x + pit.w; x++) eq(millrace.collision[y][x], '#', `pit cell ${x},${y} is solid`);
      for (const [lx, lz] of [...fl.legs, fl.pts[0]]) for (const y of [Math.floor(lz - 0.46), Math.floor(lz + 0.46)]) eq(millrace.collision[y][Math.floor(lx)], '#', `a trestle foot at ${Math.floor(lx)},${y} is solid`);
      // every place a hero must reach is still reached from the arrival
      const W = millrace.w, seen = new Uint8Array(W * millrace.h), q = [millrace.arrival[1] * W + millrace.arrival[0]]; seen[q[0]] = 1;
      const ok = (x, y) => x >= 0 && y >= 0 && x < W && y < millrace.h && millrace.collision[y][x] === '.';
      for (let k = 0; k < q.length; k++) { const i = q[k], x = i % W, y = (i / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (ok(x + dx, y + dy) && !seen[(y + dy) * W + x + dx]) { seen[(y + dy) * W + x + dx] = 1; q.push((y + dy) * W + x + dx); } }
      const near = (x, y) => { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (seen[(y + j) * W + x + i]) return true; return false; };
      const places = [...millrace.lanterns.map((l) => [l.id, l.x, l.y]), ...millrace.npcs.map((n) => [n.npc, n.x, n.y]), ...millrace.nodes.map((n) => [n.id, n.x, n.y]),
        ...millrace.joins.map((j) => [j.to, j.x, j.y]), ['kite land', 106, 48], ['weir works door', ...millrace.spots.weirWorksDoor.out]];
      for (const [n, x, y] of places) assert(near(x, y), `${n} at ${x},${y} is reached`);
      // built: the yard wheel spins too, and a wheel is a handful of meshes (it was about 40)
      const g = new THREE.Group(); const h = buildMill3d(millrace, g);
      eq(h.spins.length, 2, 'the race wheel and the yard wheel turn');
      const count = (o) => { let n = 0; o.traverse((m) => { if (m.isMesh) n++; }); return n; };
      assert(count(millProp({ t: 'mr_wheel', x: 0, y: 0 })) <= 8, 'a race wheel is baked');
      assert(count(millProp({ t: 'mr_chain_down', x: 0, y: 0, w: 7 })) <= 2, 'the slack chain is baked');
      const pw = millProp(pit); assert(pw.userData.spin && count(pw) <= 12, 'the yard wheel is baked and spins');
      assert(count(h.root) < 80, `the Millrace's props are few meshes (${count(h.root)})`);
    },
  },
  {
    name: 'look5 water kit: the shore foam is a thin rim on the mask edge (no cloud from the shallows\' scaled depth)',
    fn() {
      const sh = { fragmentShader: '#include <common>\nvoid main(){ lrInk = m.b * edge;\n#include <normal_fragment_maps>\n#include <opaque_fragment>\n}' };
      patchSurface(sh, 'full');
      assert(/lrWet = clamp\(m\.r \+ m\.g \+ m\.b/.test(sh.fragmentShader), 'the rim follows the mask\'s wet weight');
      assert(!/smoothstep\(0\.01, 0\.07 \+ 0\.05 \* lap, d\)/.test(sh.fragmentShader), 'not the old depth band');
      assert(/float shore = smoothstep\(0\.3, 0\.4, lrWet\) \* \(1\.0 - smoothstep\(0\.5/.test(sh.fragmentShader), 'a narrow band');
    },
  },
];
