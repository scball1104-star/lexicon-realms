// The Far Margin in 3D (cap 50, stage 4, 2026-12-01; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md sections 1.1, 1.3 and
// risk 9): margin3d.js builds each mark area's paper, each mark's shaft (bare or inked) and the sketched props (outlines
// or finished), and the tick shows the followed hero's own map, flooding colour into a newly inked area over 2 s. The
// live parts stay cheap (a handful of merged meshes per area, so the drafted overlays are not a draw-call or triangle
// sink on Intel and phones). Node only, with a stand-in canvas (the lazy3d test's way).
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { buildContent } from '../../src/data/maps/index.js';

function stubDocument() {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document'), prev = globalThis.document;
  const fn = () => ctx;
  const ctx = new Proxy(fn, {
    get: (t, k) => (k === 'data' ? new Uint8ClampedArray(4 * 512 * 512) : k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : ctx),
    set: () => true,
    apply: () => ctx,
  });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => ctx, toDataURL: () => '' }) };
  return () => { if (had) globalThis.document = prev; else delete globalThis.document; };
}
async function withMargin(fn) {
  const undo = stubDocument();
  try { return await fn(await import('../../src/render3d/margin3d.js')); } finally { undo(); }
}
let C = null;
const zone = () => (C || (C = buildContent())).zones.far_margin;
const snapOf = (margin) => ({ entities: [{ id: 1, kind: 'player', zone: 'far_margin', margin }] });
function counts(root) {
  let meshes = 0, tris = 0;
  root.traverseVisible((m) => { if (m.isMesh) { meshes++; const g = m.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
  return { meshes, tris };
}

export const tests = [
  {
    name: 'margin3d: static props merge (the scriptorium, the blank edge, the map table, salt pans, stakes, wrecks, kite posts); the sketched props are live (null here)',
    fn: () => withMargin((M) => {
      const Z = zone();
      for (const t of ['fm_mark', 'fm_scriptorium', 'fm_edge', 'fm_far_sea', 'fm_map_table', 'fm_board', 'fm_bare_post', 'fm_salt_boil', 'fm_saltpan', 'fm_stakes', 'fm_wreck', 'fm_kite_post']) {
        const d = Z.decor.find((x) => x.t === t);
        assert(d, `${t} placed`);
        const r = M.marginDecor(t, d);
        assert(r && r.g && r.g.isObject3D, `${t} builds`);
      }
      for (const t of ['fm_sketch_hill', 'fm_sketch_tree', 'fm_sketch_house', 'fm_sketch_well']) eq(M.marginDecor(t, Z.decor.find((x) => x.t === t)), null, `${t} is live`);
      eq(M.marginDecor('lf_lamp', { x: 1, y: 1 }), null, 'not ours');
      const sc = M.marginDecor('fm_scriptorium', Z.decor.find((x) => x.t === 'fm_scriptorium'));
      assert(sc.lights.some((l) => l.color === '#9ab8ff'), 'the tower`s one cold light');
    }),
  },
  {
    name: 'margin3d: the live parts: a paper sheet per mark area, both shafts per mark, outlines and finished props for the sketched areas; a new hero sees every area drafted',
    fn: () => withMargin((M) => {
      const Z = zone(), g = new THREE.Group();
      const r = M.buildMargin3d(Z, g, null);
      eq(r.lights.length, 10, 'a light per mark (lit only when inked)');
      const h = g.userData.margin;
      eq(h.areas.size, 10, 'a sheet per mark area');
      eq(h.marks.length, 10);
      const sketched = [...h.areas.values()].filter((a) => a.outline);
      eq(sketched.map((a) => a.id).sort().join(), 'fm_hamlet,fm_reach_m,fm_reach_n,fm_reach_s', 'the Reach and the hamlet are sketched');
      M.tickMargin3d(g, snapOf(undefined), 1, 'far_margin', 1);
      for (const a of h.areas.values()) { assert(a.paper.visible && a.paper.material.opacity > 0.5, `${a.id}: paper`); if (a.outline) assert(a.outline.visible && !a.finished.visible, `${a.id}: outlines`); }
      for (const m of h.marks) assert(m.bare.visible && !m.inked.visible && m.light.k === 0, `${m.id}: bare`);
      // the paper faces up (seen from above, not culled as a back face), and never covers the sea
      for (const a of h.areas.values()) { const n = a.paper.geometry.attributes.normal; assert(n.getY(0) > 0.9 && n.getY(n.count - 1) > 0.9, `${a.id}: the paper faces up`); }
      const S = h.areas.get('fm_shingle_n').paper.geometry.attributes.position;
      for (let i = 0; i < S.count; i += 6) { const x = Math.floor(S.getX(i)), z = Math.floor(S.getZ(i)); assert(Z.collision[z][x] !== '~', `paper over the sea at ${x},${z}`); }
    }),
  },
  {
    name: 'margin3d: inking floods colour in over 2 s (the paper fades, the outlines become the finished props half way, the shaft takes its ink bands and light); other areas stay drafted; a hero who already inked sees it at once',
    fn: () => withMargin((M) => {
      const Z = zone(), g = new THREE.Group();
      M.buildMargin3d(Z, g, null);
      const h = g.userData.margin;
      M.tickMargin3d(g, snapOf([]), 10, 'far_margin', 1);
      const A = h.areas.get('fm_reach_s'), B = h.areas.get('fm_reach_m');
      M.tickMargin3d(g, snapOf(['fm_mark_reach_s']), 10.05, 'far_margin', 1);
      const mk = h.marks.find((m) => m.id === 'fm_mark_reach_s');
      assert(mk.inked.visible && !mk.bare.visible && mk.light.k > 0, 'the shaft is inked at once');
      let t = 10.05;
      for (let i = 0; i < 10; i++) M.tickMargin3d(g, snapOf(['fm_mark_reach_s']), (t += 0.05), 'far_margin', 1);
      assert(A.paper.visible && A.paper.material.opacity < A.base && A.paper.material.opacity > 0, 'half a second in: fading');
      assert(A.outline.visible, 'still outlines before half way');
      for (let i = 0; i < 40; i++) M.tickMargin3d(g, snapOf(['fm_mark_reach_s']), (t += 0.05), 'far_margin', 1);
      assert(!A.paper.visible && A.finished.visible && !A.outline.visible, 'two seconds on: finished');
      assert(B.paper.visible && B.outline.visible, 'the next area is still pencil');
      // a fresh build for a hero who inked it long ago: no fade on arrival
      const g2 = new THREE.Group(); M.buildMargin3d(Z, g2, null);
      M.tickMargin3d(g2, snapOf(['fm_mark_reach_s']), 0, 'far_margin', 1);
      const A2 = g2.userData.margin.areas.get('fm_reach_s');
      assert(!A2.paper.visible && A2.finished.visible, 'already inked: finished from the first frame');
    }),
  },
  {
    name: 'margin3d: the live layer stays cheap: at most 60 meshes and 150k triangles drafted, fewer inked (risk 9: transparent planes on Intel and phones)',
    fn: () => withMargin((M) => {
      const Z = zone(), g = new THREE.Group();
      M.buildMargin3d(Z, g, null);
      M.tickMargin3d(g, snapOf([]), 1, 'far_margin', 1);
      const root = g.children.find((c) => c.name === 'margin_live');
      const d = counts(root);
      assert(d.meshes <= 60 && d.tris <= 150000, `drafted: ${d.meshes} meshes, ${Math.round(d.tris)} triangles`);
      const all = Z.marks.map((m) => m.id);
      const g2 = new THREE.Group(); M.buildMargin3d(Z, g2, null); M.tickMargin3d(g2, snapOf(all), 1, 'far_margin', 1);
      const i = counts(g2.children.find((c) => c.name === 'margin_live'));
      assert(i.meshes <= 70 && i.tris < d.tris, `inked: ${i.meshes} meshes, ${Math.round(i.tris)} triangles (drafted ${Math.round(d.tris)})`);
    }),
  },
  {
    name: 'margin3d (fmhamlet, lookscore50 #1 and #14): the inked hamlet cottages have lit windows on every wall, a framed door and blue-grey slate; pines stand on trunks; Unmarked`s tinted clay-tile roofs turn to slate, the shared kit material never',
    fn: () => withMargin((M) => {
      const Z = zone(), g = new THREE.Group();
      M.buildMargin3d(Z, g, null);
      M.tickMargin3d(g, snapOf(['fm_mark_hamlet']), 1, 'far_margin', 1);
      const fin = g.userData.margin.areas.get('fm_hamlet').finished;
      const by = (name) => fin.children.find((m) => m.material.name === name);
      for (const n of ['fm_whitewash', 'fm_slate', 'fm_glass', 'fm_dark_wood', 'fm_pine', 'fm_bark']) assert(by(n), `hamlet inked: a ${n} mesh`);
      const slate = by('fm_slate').material;
      const c = slate.color, hex = slate.color.getHexString();
      assert(slate.map, 'slate has its course texture');
      assert(c.r >= 0.99 && c.b >= 0.99, `slate colour is carried by the texture, not a dark multiply (#${hex})`);
      // every cottage wall has a window: the glass faces point out along all four sides
      const n = by('fm_glass').geometry.attributes.normal, dirs = new Set();
      for (let i = 0; i < n.count; i++) dirs.add(`${Math.round(n.getX(i))},${Math.round(n.getZ(i))}`);
      for (const k of ['0,1', '0,-1', '1,0', '-1,0']) assert(dirs.has(k), `a window facing ${k}`);
      const houses = Z.decor.filter((d) => d.t === 'fm_sketch_house' && d.area === 'fm_hamlet').length;
      eq(by('fm_glass').geometry.attributes.position.count, houses * 8 * 6, '8 windows a cottage');
      // trunks show under the lowest bough: the bark reaches the ground
      const bb = new THREE.Box3().setFromBufferAttribute(by('fm_bark').geometry.attributes.position);
      assert(bb.min.y < 0.05, 'trunks stand on the ground');
      // Unmarked's roofs: a tinted clone of the kit's clay tiles becomes slate; the untinted shared one is left alone
      const img = { width: 4, height: 4 };
      const kitTex = new THREE.Texture(img); kitTex.flipY = false;
      const shared = new THREE.MeshStandardMaterial({ name: 'MI_RoundTiles', map: kitTex });
      const tinted = shared.clone(); tinted.color.set('#4a5462');
      const hub = new THREE.Group(); hub.add(new THREE.Mesh(new THREE.BoxGeometry(), shared), new THREE.Mesh(new THREE.BoxGeometry(), tinted));
      eq(M.slateRoofs(hub), 1, 'one tinted roof material re-roofed');
      assert(tinted.map !== kitTex && tinted.map.flipY === false && tinted.color.getHex() === 0xffffff, 'slate texture, white colour, glTF orientation kept');
      assert(shared.map === kitTex && shared.color.getHex() === 0xffffff, 'shared kit material untouched');
      eq(M.slateRoofs(hub), 0, 'done once');
    }),
  },
];
