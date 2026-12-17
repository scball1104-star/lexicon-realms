// Props pass (propfix, 2026-12-17, backlog 174 and 175). The Wayfinder's quiver was mounted by its bottom at the shoulder
// blade, so it stood up past the head, clear of the back, with no strap; it is now laid on the wearer's own measured back
// (src/render3d/quiver_fit.js). The ferry was half a barrel laid open side down; boats are hulls now (boats.js), a hero
// sits in one, its mooring is on water, and what stands on the ground by the docks is solid where it is drawn.
import fs from 'node:fs';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { buildContent } from '../../src/data/maps/index.js';

if (!globalThis.document) {
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : /Gradient/.test(String(k)) ? () => grad : /ImageData/.test(String(k)) ? (w, h) => ({ data: new Uint8ClampedArray((w * h * 4) || 4) }) : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
const { quiver, dress } = await import('../../src/render3d/gear.js');
const { fitQuiver, wearQuiver, TUBE } = await import('../../src/render3d/quiver_fit.js');
const { ferryBoat, skiff, sandShip, WATER_Y, SEAT_Y } = await import('../../src/render3d/boats.js');
const { propOf, rideAshore, tickMoored, buildRealm3d } = await import('../../src/render3d/realm3d.js');
const { marginDecor } = await import('../../src/render3d/margin3d.js');
const { deckGround, DECK_H } = await import('../../src/render3d/ground_plan.js');
const C = buildContent();

let serial = 0;
/** A stand-in hero: an upright elliptical trunk (half width rx, half depth rz) skinned to the chest bone at y 1.2. */
function trunk(rx, rz) {
  const o = new THREE.Group(), b = new THREE.Bone(); b.name = 'spine_03'; b.position.y = 1.2; o.add(b); o.updateMatrixWorld(true);
  const g = new THREE.CylinderGeometry(1, 1, 0.9, 40, 24).scale(rx, 1, rz).translate(0, 1.15, 0), n = g.attributes.position.count;
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
  const m = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial()); o.add(m); m.bind(new THREE.Skeleton([b]));
  const ch = { o, bones: { spine_03: b }, meshes: { base: [m] }, mats: [], fx: [], post: [], spec: { base: `t${serial++}` } };
  ch.socket = (name, { pos = [0, 0, 0], rot = [0, 0, 0] } = {}) => { const h = new THREE.Group(); h.position.set(...pos); h.rotation.set(...rot); (ch.bones[name] || o).add(h); return h; };
  return ch;
}
/** The tiles a thing stands on: enough of it between shin and head height inside the tile to be seen there. */
function stands(o, min) {
  o.updateMatrixWorld(true);
  const hits = new Map(), [a, b, c, p] = [0, 0, 0, 0].map(() => new THREE.Vector3());
  o.traverse((m) => {
    if (!m.isMesh) return;
    const P = m.geometry.attributes.position, I = m.geometry.index, n = I ? I.count : P.count, v = (q, i) => q.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(m.matrixWorld);
    for (let i = 0; i + 2 < n; i += 3) {
      v(a, i); v(b, i + 1); v(c, i + 2);
      const N = Math.min(60, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.12));
      for (let u = 0; u <= N; u++) for (let w = 0; u + w <= N; w++) {
        p.copy(a).multiplyScalar(u / N).addScaledVector(b, w / N).addScaledVector(c, 1 - (u + w) / N);
        if (p.y < 0.2 || p.y > 1.6) continue;
        const k = `${Math.floor(p.x)},${Math.floor(p.z)}`;
        if (!hits.has(k)) hits.set(k, new Set());
        hits.get(k).add(`${Math.floor(p.x * 4)},${Math.floor(p.z * 4)}`);
      }
    }
  });
  return [...hits].filter(([, s]) => s.size >= min).map(([k]) => k.split(',').map(Number));
}
const boats = [];
for (const z of Object.values(C.zones)) for (const p of z.realmProps || []) if (/^(vw_ferry|boat_skiff|sand_ship)$/.test(p.t)) boats.push([z, p]);

export const tests = [
  {
    name: 'propfix quiver: it lies on the back of the body that wears it, slim or stout, and its tube never stands over the shoulder',
    fn() {
      for (const [rx, rz] of [[0.15, 0.09], [0.19, 0.12], [0.25, 0.19]]) {
        const ch = trunk(rx, rz), s = wearQuiver(ch, quiver());
        ch.o.updateMatrixWorld(true);
        // the gap between the tube's skin and the trunk's, over the tube's whole length
        let gap = Infinity, deep = Infinity;
        for (let i = 0; i <= 20; i++) for (let k = 0; k < 24; k++) {
          const t = i / 20, r = TUBE.r1 + (TUBE.r0 - TUBE.r1) * t, a = (k / 24) * Math.PI * 2;
          const p = s.localToWorld(new THREE.Vector3(Math.cos(a) * r, -TUBE.len * t, Math.sin(a) * r));
          const e = Math.hypot(p.x / rx, p.z / rz), d = (e - 1) * Math.min(rx, rz);
          gap = Math.min(gap, d); deep = Math.min(deep, d);
          assert(p.y < 1.2 + 0.26, `the tube stays at or under the shoulder (${p.y.toFixed(2)})`);
          assert(p.z < 0, 'all of it is behind her');
        }
        assert(gap < 0.015, `trunk ${rx} x ${rz}: touches the back (gap ${gap.toFixed(3)} m)`);
        assert(deep > -0.012, `trunk ${rx} x ${rz}: not sunk in it (${deep.toFixed(3)} m)`);
      }
    },
  },
  {
    name: 'propfix quiver: a strap runs all the way round the trunk, on the cloth, with skin weights that sum to one',
    fn() {
      const ch = trunk(0.19, 0.12), s = wearQuiver(ch, quiver()), st = s.userData.strap;
      assert(st && st.isSkinnedMesh, 'a skinned strap');
      const P = st.geometry.attributes.position, W = st.geometry.attributes.skinWeight, v = new THREE.Vector3(), side = new Set();
      const m4 = new THREE.Matrix4().makeTranslation(0, 1.2, 0);
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(m4);
        const e = Math.hypot(v.x / 0.19, v.z / 0.12);
        assert(e > 0.97 || Math.abs(v.y - 1.15) > 0.4, `on or over the cloth (${e.toFixed(3)})`);
        assert(e < 1.16, `not floating (${e.toFixed(3)})`);
        assert(Math.abs(W.getX(i) + W.getY(i) + W.getZ(i) + W.getW(i) - 1) < 1e-3, 'weights');
        side.add(v.z > 0.05 ? 'front' : v.z < -0.05 ? 'back' : 'side');
      }
      eq(side.size, 3, 'front, back and side');
    },
  },
  {
    name: 'propfix quiver: every bow hangs it through the one mount, a cape pushes it out, and a body with no mesh still gets one',
    async fn() {
      const src = fs.readFileSync(new URL('../../src/render3d/gear.js', import.meta.url), 'utf8');
      eq((src.match(/wearQuiver\(ch/g) || []).length, 1, 'one mount in gear.js'); assert(!/quiver\(\); const qs/.test(src), 'no second copy');
      for (const spec of [{ main: { kind: 'bow', rank: 0, rarity: 'common' } }, { legend: ['far_tether_bow'], main: { kind: 'bow', rank: 3, rarity: 'legendary' } }]) {
        const ch = trunk(0.19, 0.12); for (const n of ['hand_l', 'hand_r', 'Head']) { ch.bones[n] = new THREE.Bone(); ch.o.add(ch.bones[n]); }
        Object.assign(ch.spec, spec);
        await dress({}, ch, ch.spec, new THREE.Group(), { low: true });
        eq(ch.bones.spine_03.children.filter((c) => c.name === 'quiver').length, 1, 'one quiver');
      }
      const bare = fitQuiver(trunk(0.19, 0.12)), caped = trunk(0.19, 0.12);
      const back = new THREE.PlaneGeometry(0.5, 1, 8, 12).translate(0, 1.0, -0.2);
      caped.cape = { mesh: { geometry: back }, reshape() {} };
      assert(fitQuiver(caped).pos[2] < bare.pos[2] - 0.04, 'outside the cape');
      const none = { bones: { spine_03: new THREE.Bone() }, spec: { base: 'none' }, meshes: {} };
      const f = fitQuiver(none); assert(f.pos.every(Number.isFinite) && !f.strap, 'the fallback');
    },
  },
  {
    name: 'propfix boats: a hull is open at the top, its floor clears the water, the ferry has a bench at the rider, one draw each',
    fn() {
      const ray = new THREE.Raycaster();
      for (const [make, floorY, beam] of [[ferryBoat, WATER_Y, 0.7], [skiff, WATER_Y, 0.4], [sandShip, 1, 1.6]]) {
        const m = make(); m.updateMatrixWorld(true);
        assert(m.isMesh && !m.children.length, 'one mesh');
        const down = (x, z) => { ray.set(new THREE.Vector3(x, 20, z), new THREE.Vector3(0, -1, 0)); const h = ray.intersectObject(m); return h.length ? h[0].point.y : null; };
        m.geometry.computeBoundingBox();
        const low = []; for (const z of [-0.6, -0.5, 0.35, 0.5]) for (const x of [-0.3, -0.2, 0.25, 0.3]) low.push(down(x * beam / 0.7, z));
        assert(Math.min(...low) > floorY, `the floor is over ${floorY} (${Math.min(...low).toFixed(2)})`);
        const rail = Math.max(...[0, 0.05, 0.1, 0.15, 0.2].map((d) => down(beam + d, 0.6) ?? -9));
        assert(rail > Math.min(...low) + 0.2, `the side stands over the floor (${rail.toFixed(2)})`);
      }
      const f = ferryBoat(); f.updateMatrixWorld(true);
      ray.set(new THREE.Vector3(0.1, 3, -0.12), new THREE.Vector3(0, -1, 0));
      assert(Math.abs(ray.intersectObject(f)[0].point.y - SEAT_Y) < 0.02, 'the bench is where the rider sits');
    },
  },
  {
    name: 'propfix boats: no moored boat stands on a tile a hero can walk, and the two ferries float on water',
    fn() {
      eq(boats.map(([z, p]) => `${z.id}:${p.t}`).sort().join(' '), 'saffron:sand_ship valewyn:boat_skiff valewyn:vw_ferry world:vw_ferry', 'the boats there are');
      for (const [z, p] of boats) for (const [x, y] of stands(propOf(p), 2)) {
        assert(z.collision[y][x] !== '.', `${z.id} ${p.t}: a hero walks through it at ${x},${y}`);
        if (p.t !== 'sand_ship') assert(z.collision[y][x] === '~', `${z.id} ${p.t}: over ${z.legend[z.ground[y][x]]} at ${x},${y}`);
      }
    },
  },
  {
    name: 'propfix collision: the nets, the bell frames and the wrecks are solid where they stand, and only there',
    fn() {
      const z = C.zones.valewyn;
      for (const p of z.realmProps.filter((q) => /^vw_(nets|bell)$/.test(q.t))) for (const [x, y] of stands(propOf(p), 2)) eq(z.collision[y][x], '#', `${p.t} at ${x},${y}`);
      const F = C.zones.far_margin;
      for (const d of F.decor.filter((q) => q.t === 'fm_wreck')) {
        const on = stands(marginDecor(d.t, d).g, 1), set = new Set(on.map(String));
        // a rib's tip may lean over the next tile; anything with a third of a tile of boat in it is solid
        for (const [x, y] of stands(marginDecor(d.t, d).g, 6)) eq(F.collision[y][x], '#', `the wreck at ${x},${y}`);
        for (let y = d.y - 3; y <= d.y + 3; y++) for (let x = d.x - 3; x <= d.x + 3; x++) if (F.collision[y][x] === '#') assert(set.has(`${x},${y}`), `empty air blocks at ${x},${y}`);
      }
    },
  },
  {
    name: 'propfix keep: the sunken tower is solid all through, and the hero can still walk round it to its door',
    fn() {
      const z = C.zones.valewyn;
      for (let y = 240; y <= 248; y++) for (let x = 296; x <= 304; x++) if (Math.hypot(x - 300, y - 244) < 3.3) eq(z.collision[y][x], '#', `${x},${y}`);
      for (const [x, y] of [[300, 249], [294, 245], [306, 245]]) eq(z.collision[y][x], '.', `${x},${y}`);
    },
  },
  {
    name: 'propfix routes: a ferry under way never runs through a pier, and a hero boards and lands on foot with no boat on the grass',
    fn() {
      
      for (const r of Object.values(C.travel.rides)) if (r.vehicle === 'ferry') for (const L of r.legs) {
        const z = C.zones[L.zone], piers = (z.realmProps || []).filter((p) => p.t === 'pier_posts');
        for (let i = 0; i + 1 < L.pts.length; i++) for (let k = 0; k <= 20; k++) {
          const [a, b] = [L.pts[i], L.pts[i + 1]], x = a[0] + 0.5 + (b[0] - a[0]) * k / 20, y = a[1] + 0.95 + (b[1] - a[1]) * k / 20;
          const u = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / u, dy = (b[1] - a[1]) / u;
          if (rideAshore(z, x * 16, y * 16, 'ferry')) continue;
          for (const e of [-2.1, 0, 2.1]) for (const p of piers) { const X = x + dx * e, Y = y + dy * e; assert(!(X > p.x && X < p.x + p.w && Y > p.y && Y < p.y + p.h), `${r.id}: through the pier at ${X.toFixed(1)},${Y.toFixed(1)}`); }
        }
      }
      const V = C.zones.valewyn;
      eq(rideAshore(V, 341.5 * 16, 102.9 * 16, 'ferry'), true, 'on the bank'); eq(rideAshore(V, 350.5 * 16, 80.9 * 16, 'ferry'), false, 'on the channel');
      eq(rideAshore(V, 350.5 * 16, 96.9 * 16, 'ferry'), false, 'passing the rope bridge'); eq(rideAshore(V, 341.5 * 16, 102.9 * 16, 'cart'), false, 'a cart is for land');
    },
  },
  {
    name: 'propfix mooring: the moored ferry is gone while a ride is beside it, and back after',
    fn() {
      const g = new THREE.Group(), h = buildRealm3d({ realmProps: C.zones.valewyn.realmProps }, g);
      eq(h.moored.length, 1, 'one ferry at the dock');
      const [o] = h.moored;
      tickMoored(g, [[350, 100]]); eq(o.visible, false, 'she is out'); tickMoored(g, [[350, 60]]); eq(o.visible, true, 'up the river'); tickMoored(g, []); eq(o.visible, true, 'no ride');
      tickMoored(null, []);
    },
  },
  {
    name: 'propfix docks: every dock plank is reached on foot and a body stands on top of the planks',
    fn() {
      for (const id of ['valewyn', 'world']) {
        const z = C.zones[id], seen = new Uint8Array(z.w * z.h), q = [z.arrival]; seen[z.arrival[1] * z.w + z.arrival[0]] = 1;
        for (let i = 0; i < q.length; i++) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = q[i][0] + a, y = q[i][1] + b; if (z.collision[y] && z.collision[y][x] === '.' && !seen[y * z.w + x]) { seen[y * z.w + x] = 1; q.push([x, y]); } }
        const G = deckGround(z, null), p = z.realmProps.find((d) => d.t === 'pier_posts');
        assert(p, `${id}: a pier`);
        for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) {
          assert(seen[y * z.w + x], `${id}: plank ${x},${y}`);
          assert(z.overlays.some((o) => /^bridge_/.test(o.t) && o.x === x && o.y === y), `${id}: planks drawn at ${x},${y}`);
          eq(G(x + 0.5, y + 0.5), DECK_H, `${id}: on top of them at ${x},${y}`);
        }
        eq(G(z.arrival[0] + 0.5, z.arrival[1] + 0.5), 0, 'the ground is the ground');
      }
      const hills = (x) => x * 0.001; eq(deckGround({ w: 2, h: 1, overlays: [], collision: ['..'] }, hills), hills, 'no planks: the hills as they were');
    },
  },
  {
    name: 'propfix Saffron: no wide dune rolls over ground a hero walks',
    fn() {
      const z = C.zones.saffron;
      for (const d of z.decor) if (d.deep > 1) for (let y = d.y - 9; y <= d.y + 9; y++) for (let x = d.x - 9; x <= d.x + 9; x++) if (z.collision[y] && z.collision[y][x] === '.') assert(Math.hypot(x - d.x, y - d.y) >= d.deep * 2.1 - 0.01, `dune ${d.x},${d.y} over ${x},${y}`);
    },
  },
];
