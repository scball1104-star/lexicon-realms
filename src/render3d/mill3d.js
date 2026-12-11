// The Millrace in 3D (cap 35, stage 1, 2026-11-27; docs/handoff/briefs/BRIEF_cap35_millrace.md section 11): its
// code-built props, the same way fair3d.js builds the Endmarket's and realm3d.js the start realms'. No models from
// disk and no new art: boxes, cylinders and tori with shared materials. The zone lists them as zone.millProps
// (tools/maps/zone_millrace.mjs), each { t, x, y } in tiles; a prop's origin is its tile's centre on the ground.
//
//   buildMill3d(zone, group)      once per zone build (zone3d.js); a handle kept on group.userData.mill (null: none);
//                                 its `lights` (props with a `lamp`) join the zone's lamps
//   tickMill3d(group, now, fast)  every frame for the shown zone (renderer3d.js): the wheels turn; `fast` (the Weir
//                                 Works: the Wheel-Keeper under half health) turns a `keeper` wheel about 2.5 times as fast
//   millProp(p)                   one prop's group (tests and the cave lane's second wheel use it)
//   millTrough(x, z)              the horse trough in style 'mill' (zone3d.js, decor x1_trough): plank staves, iron bands,
//                                 silt water
//
// Props: mr_wheel { r (degrees about the vertical), scale, keeper? } the undershot wheel, its axle east to west by default so
// it stands in a north to south race (r 90: the axle north to south, the face toward the north-up cave camera); mr_undercroft { h } a dark stone-framed door low in the mill's wall (the Weir Works
// door spot); mr_board the bounty board; mr_chain_down { w } Ferrick's chain lying slack across a road between two
// posts w tiles apart; mr_ledger a washed ledger and its loose pages.
// look5 (2026-12-02, the look rescore of 2026-12-01): mr_pitwheel { w, h } the yard wheel, an overshot wheel in a
// stone pit w x h tiles (axle north to south, its face to the camera), and mr_flume { pts, h } the timber flume on
// trestles that feeds it (pts: [x, y] tile points of the channel's centre line, h: its floor's height in m; trestles
// stand on `legs`, [x, y] points). And the deck (buildDeck, a Millrace style zone only): planks with dark gaps and wear
// laid over the plank plaza, and the Flood Lanes' catwalks planked across with a darker wet edge, stringers and posts.
// A wheel's parts are baked into one mesh per material (bake), so a wheel costs a few draw calls, not 40.
import * as THREE from '../vendor/three/three.module.min.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { woodTex, canvasTex, seeded } from './textures.js';
import { squareProp } from './ground_kit.js';   // millyard: the yard's clutter, from the start-realm square kit

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o });
const M = {
  wetWood: std('#3a2a1e'), wood: std('#5a4030'), plank: std('#6a5038'), iron: std('#2e2c2a', { roughness: 0.55, metalness: 0.55 }),
  stone: std('#7a766c', { flatShading: true }), wetStone: std('#55574e', { flatShading: true, roughness: 0.7 }), dark: std('#0c0a08', { roughness: 1 }),
  paper: std('#d8cca8', { side: THREE.DoubleSide }), wetPaper: std('#a89c7c', { side: THREE.DoubleSide }), ink: std('#2a2a30'),
  foam: std('#d8e4e0', { transparent: true, opacity: 0.55, roughness: 0.4 }),
};
// a lit wheel's wood (a prop with a `lamp`: the Weir Works' cave wheels): warmer, with a touch of emissive, so the wheel
// reads against the cave dark behind it under its one lamp (the plain wet wood read as a black silhouette)
const GLOW = {
  wetWood: std('#5a3e28', { emissive: '#3e2814', emissiveIntensity: 0.6 }),
  wood: std('#7a5838', { emissive: '#5a3a1c', emissiveIntensity: 0.6 }),
};
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o; };
const box = (w, h, d, mat, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
/** Bake a group's meshes into one mesh per material (geometry in the group's own frame; shadow flags kept from the
 *  first mesh of each material). Sub-groups listed in `keep` stay as they are (a wheel's spinning part). */
// colours mode (look5): every opaque part in one vertex-coloured material and every see-through part in another, so a
// prop costs two draw calls (the yard wheel and its flume had 16 materials between them)
const VC = { solid: std('#ffffff', { vertexColors: true, roughness: 0.85 }), clear: std('#ffffff', { vertexColors: true, roughness: 0.2, transparent: true, opacity: 0.6, depthWrite: false }) };
function bake(g, keep = [], colours = false) {
  g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), by = new Map(), out = new THREE.Group();
  out.position.copy(g.position); out.rotation.copy(g.rotation); out.scale.copy(g.scale);
  const skip = new Set(keep);
  const walk = (o) => {
    for (const c of o.children) {
      if (skip.has(c)) continue;
      if (c.isMesh) {
        const geo = (c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone());
        for (const n of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(n)) geo.deleteAttribute(n);
        if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
        geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld));
        let mat = c.material;
        if (colours) {
          const col = new THREE.Color().copy(mat.color || new THREE.Color(1, 1, 1)), n = geo.attributes.position.count, cv = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) { cv[i * 3] = col.r; cv[i * 3 + 1] = col.g; cv[i * 3 + 2] = col.b; }
          geo.setAttribute('color', new THREE.BufferAttribute(cv, 3));
          mat = mat.transparent ? VC.clear : VC.solid;
        }
        if (!by.has(mat)) by.set(mat, { geos: [], cast: c.castShadow && !mat.transparent });
        by.get(mat).geos.push(geo);
      }
      walk(c);
    }
  };
  walk(g);
  for (const [mat, v] of by) {
    const m = new THREE.Mesh(mergeGeometries(v.geos, false), mat); m.castShadow = v.cast; m.receiveShadow = true;
    // the merged geometry is in the group's own frame; `out` carries the group's transform
    out.add(m);
  }
  for (const k of keep) {
    // a kept sub-group: reattach it at the same place relative to the group
    const local = new THREE.Matrix4().multiplyMatrices(inv, k.matrixWorld);
    k.removeFromParent(); local.decompose(k.position, k.quaternion, k.scale); out.add(k);
  }
  return out;
}

/** The undershot wheel: two posts and a cross beam, an iron axle, two rims, 12 spokes and paddles, foam where it dips. */
function wheel(p) {
  const W = p.lamp ? GLOW : M;   // a lit (cave) wheel: the warmer wood
  const g = new THREE.Group();
  for (const px of [-1.05, 1.05]) { g.add(box(0.3, 3.4, 0.3, W.wetWood, px, 1.7, 0)); g.add(box(0.5, 0.25, 0.5, M.wetStone, px, 0.12, 0)); }
  g.add(box(2.4, 0.22, 0.22, W.wetWood, 0, 3.15, 0));
  const axle = mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.5, 8), M.iron, 0, 2.05, 0); axle.rotation.z = Math.PI / 2; g.add(axle);
  const spin = new THREE.Group(); spin.position.y = 2.05; spin.name = 'mr_wheel_spin'; g.add(spin);
  const hub = mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.55, 10), M.iron); hub.rotation.z = Math.PI / 2; spin.add(hub);
  const R = 2.15;
  for (const ox of [-0.22, 0.22]) { const rim = mesh(new THREE.TorusGeometry(R, 0.09, 6, 18), W.wetWood, ox, 0, 0); rim.rotation.y = Math.PI / 2; spin.add(rim); }
  const N = 12;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const sp = mesh(new THREE.BoxGeometry(0.08, R * 2 - 0.15, 0.08), W.wood); sp.rotation.x = a; spin.add(sp);
    const pad = mesh(new THREE.BoxGeometry(0.62, 0.48, 0.07), W.wetWood, 0, Math.cos(a) * R, Math.sin(a) * R); pad.rotation.x = a; spin.add(pad);
  }
  const foam = mesh(new THREE.CircleGeometry(0.9, 12), M.foam, 0, 0.05, 0); foam.rotation.x = -Math.PI / 2; foam.castShadow = false; g.add(foam);
  g.scale.setScalar(p.scale || 1);
  g.rotation.y = ((p.r || 0) * Math.PI) / 180;
  return baked(g, spin);
}
/** look5: a wheel's frame and its spinning part each baked to one mesh per material (about 40 meshes became 6). */
function baked(g, spin, colours = false) {
  const sb = bake(spin, [], colours); sb.name = spin.name;
  const parent = spin.parent;
  parent.remove(spin); parent.add(sb);
  // keep the spinning part whole (a pit wheel's sits in a frame turned a quarter: keep that frame, so the spin's
  // rotation.x stays a turn about its own axle)
  return { g: bake(g, [parent === g ? sb : parent], colours), spin: sb };
}

// ---------------------------------------------------------------- look5: the yard wheel and its flume
const WATER = std('#5e6a50', { roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.88 });
const FALL = std('#a8bcb6', { roughness: 0.2, transparent: true, opacity: 0.42 });
const PIT_R = 1.75;          // the yard wheel's radius (m)
const PIT_WATER = 0.32;      // the water in its pit, above the ground (the ground cannot be cut, so the pit is walled)
export const PIT_TOP = PIT_WATER - 0.12 + PIT_R * 2;   // the wheel's top: the flume's floor sits just over it

/** The spinning part of a wheel of radius R about its local x axis: hub, two rims, spokes and n buckets (an overshot
 *  wheel: boxes, not flat paddles). */
function wheelSpin(R, W, n = 12) {
  const spin = new THREE.Group(); spin.name = 'mr_wheel_spin';
  const hub = mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.5, 10), M.iron); hub.rotation.z = Math.PI / 2; spin.add(hub);
  for (const ox of [-0.24, 0.24]) { const rim = mesh(new THREE.TorusGeometry(R, 0.1, 6, 24), W.wood, ox, 0, 0); rim.rotation.y = Math.PI / 2; spin.add(rim); }
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    if (i % 2 === 0) for (const ox of [-0.2, 0.2]) { const sp = mesh(new THREE.BoxGeometry(0.08, R * 2 - 0.1, 0.08), W.wood, ox, 0, 0); sp.rotation.x = a; spin.add(sp); }
    const bk = mesh(new THREE.BoxGeometry(0.52, 0.3, 0.34), W.wetWood, 0, Math.cos(a) * (R - 0.12), Math.sin(a) * (R - 0.12)); bk.rotation.x = a + 0.35; spin.add(bk);
  }
  return spin;
}

/** The yard wheel: an overshot wheel in a walled stone pit w x h tiles (origin: the pit's north-west cell centre), its
 *  axle north to south so the wheel faces the camera; timber A-frames carry the axle on the pit's north and south walls. */
function pitWheel(p) {
  const w = p.w || 4, h = p.h || 2;
  const g = new THREE.Group();
  const cx = (w - 1) / 2, cz = (h - 1) / 2;            // the pit's centre (from the north-west cell's centre)
  const X0 = -0.5, X1 = w - 0.5, Z0 = -0.5, Z1 = h - 0.5, t = 0.32, ch = PIT_WATER + 0.26;
  // the walls (dressed stone, a wet coping), the water, foam where the wheel dips
  g.add(box(w, ch, t, M.stone, cx, ch / 2, Z0 + t / 2)); g.add(box(w, ch, t, M.stone, cx, ch / 2, Z1 - t / 2));
  g.add(box(t, ch, h - 2 * t, M.stone, X0 + t / 2, ch / 2, cz)); g.add(box(t, ch, h - 2 * t, M.stone, X1 - t / 2, ch / 2, cz));
  g.add(box(w + 0.08, 0.08, t + 0.08, M.wetStone, cx, ch + 0.04, Z0 + t / 2)); g.add(box(w + 0.08, 0.08, t + 0.08, M.wetStone, cx, ch + 0.04, Z1 - t / 2));
  const water = mesh(new THREE.PlaneGeometry(w - 2 * t, h - 2 * t), WATER, cx, PIT_WATER, cz); water.rotation.x = -Math.PI / 2; water.castShadow = false; g.add(water);
  const foam = mesh(new THREE.CircleGeometry(0.7, 12), M.foam, cx, PIT_WATER + 0.01, cz); foam.rotation.x = -Math.PI / 2; foam.scale.set(1.6, 0.6, 1); foam.castShadow = false; g.add(foam);
  // the axle and the A-frames on the north and south walls
  const hy = PIT_WATER - 0.12 + PIT_R;
  const axle = mesh(new THREE.CylinderGeometry(0.1, 0.1, h + 0.3, 8), M.iron, cx, hy, cz); axle.rotation.x = Math.PI / 2; g.add(axle);
  // north (behind the wheel from the camera): an A-frame; south (in front): one slim post, so nothing crosses its face
  for (const s of [-1, 1]) { const leg = box(0.18, hy + 0.2, 0.18, M.wetWood, cx + s * 0.42, ch + (hy - ch) / 2, Z0 + t / 2); leg.rotation.z = -s * 0.3; g.add(leg); }
  g.add(box(0.16, hy - ch + 0.1, 0.16, M.wetWood, cx, ch + (hy - ch) / 2, Z1 - t / 2));
  for (const z of [Z0 + t / 2, Z1 - t / 2]) g.add(box(0.44, 0.2, 0.26, M.wetWood, cx, hy, z));      // the bearing blocks
  // the wheel turns about the north to south axle: its spin group (local x axis) is set in a frame turned a quarter
  const turn = new THREE.Group(); turn.position.set(cx, hy, cz); turn.rotation.y = Math.PI / 2; g.add(turn);
  const spin = wheelSpin(PIT_R, M); turn.add(spin);
  return baked(g, spin, true);
}

/** The flume: a timber channel (floor, two sides, ribs over the top) along pts at height h with water running in it,
 *  trestles at legs, a stone pier at its first point (the lade comes in there), the water falling from its open end. */
function flume(p) {
  const g = new THREE.Group();
  const pts = p.pts || [], h = p.h || PIT_TOP + 0.1, ox = p.x + 0.5, oz = p.y + 0.5;   // pts are world tiles; g sits at the prop's tile
  const L = (q) => [q[0] - ox, q[1] - oz];
  const W = 0.62, side = 0.34;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = L(pts[i]), [bx, bz] = L(pts[i + 1]);
    const len = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2, mz = (az + bz) / 2, ry = Math.atan2(bx - ax, bz - az);
    const seg = new THREE.Group(); seg.position.set(mx, h, mz); seg.rotation.y = ry; g.add(seg);
    const ext = i + 2 < pts.length ? W / 2 : 0;            // a corner: run on past the turn so the boxes meet
    seg.add(box(W, 0.07, len + ext, M.plank, 0, 0, ext / 2));
    for (const sx of [-1, 1]) seg.add(box(0.06, side, len + ext, M.wetWood, sx * (W / 2 - 0.03), side / 2, ext / 2));
    const n = Math.max(1, Math.round(len / 1.1));
    for (let k = 0; k <= n; k++) seg.add(box(W + 0.14, 0.08, 0.1, M.wetWood, 0, side - 0.02, -len / 2 + (k / n) * len));   // the ribs over the top
    const wat = mesh(new THREE.PlaneGeometry(W - 0.12, len + ext), WATER, 0, 0.2, ext / 2); wat.rotation.x = -Math.PI / 2; wat.castShadow = false; seg.add(wat);
  }
  // trestles: two raked legs on stone pads, a cap beam under the channel, a brace
  for (const q of p.legs || []) {
    const [lx, lz] = L(q);
    let ry = 0;                                            // the channel's direction over this leg
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = L(pts[i]), [bx, bz] = L(pts[i + 1]);
      const t = ((lx - ax) * (bx - ax) + (lz - az) * (bz - az)) / Math.max(1e-6, (bx - ax) ** 2 + (bz - az) ** 2);
      if (t >= -0.05 && t <= 1.05) { ry = Math.atan2(bx - ax, bz - az); break; }
    }
    const tr = new THREE.Group(); tr.position.set(lx, 0, lz); tr.rotation.y = ry; g.add(tr);
    for (const sx of [-1, 1]) { const leg = box(0.15, h + 0.05, 0.15, M.wetWood, sx * 0.46, (h - 0.05) / 2, 0); leg.rotation.z = sx * 0.08; tr.add(leg); tr.add(box(0.3, 0.14, 0.3, M.wetStone, sx * 0.52, 0.07, 0)); }
    tr.add(box(1.25, 0.16, 0.18, M.wetWood, 0, h - 0.1, 0));
    const bl = Math.hypot(0.9, h * 0.55);
    const br = box(0.08, bl, 0.08, M.wood, 0, h * 0.42, 0.02); br.rotation.z = Math.atan2(0.9, h * 0.55); tr.add(br);
  }
  // the pier the lade comes in by, at the first point
  if (pts.length) { const [sx, sz] = L(pts[0]); g.add(box(1.1, h + 0.1, 1.1, M.wetStone, sx, (h + 0.1) / 2, sz)); g.add(box(1.25, 0.12, 1.25, M.stone, sx, h + 0.16, sz)); }
  // the water falling from the open end onto the wheel
  if (pts.length > 1) {
    const [ex, ez] = L(pts[pts.length - 1]), [px, pz] = L(pts[pts.length - 2]);
    const d = Math.hypot(ex - px, ez - pz) || 1, fx = ex + (ex - px) / d * 0.1, fz = ez + (ez - pz) / d * 0.1;
    const fall = mesh(new THREE.BoxGeometry(W - 0.2, 0.7, 0.12), FALL, fx, h - 0.3, fz); fall.rotation.y = Math.atan2(ex - px, ez - pz); fall.castShadow = false; g.add(fall);
  }
  return bake(g, [], true);
}

/** A low door in a wall facing west (the mill's race side): a stone frame and a dark opening, `h` tiles tall. */
function undercroft(p) {
  const g = new THREE.Group();
  const len = p.h || 2;
  // the wall face is the tile's west edge (x - 0.5); the opening runs north to south along it
  g.add(box(0.12, 1.9, len - 0.2, M.dark, -0.52, 0.95, (len - 1) / 2));
  for (const dz of [-0.45, len - 0.55]) g.add(box(0.3, 2.1, 0.3, M.wetStone, -0.55, 1.05, dz));
  g.add(box(0.34, 0.32, len + 0.1, M.wetStone, -0.55, 2.1, (len - 1) / 2));
  g.add(box(0.5, 0.12, len, M.wetStone, -0.7, 0.06, (len - 1) / 2));   // a worn step
  return g;
}

/** The bounty board: two posts, a pent roof, three pinned notices. */
function board() {
  const g = new THREE.Group();
  for (const px of [-0.6, 0.6]) g.add(box(0.12, 2.0, 0.12, M.wetWood, px, 1.0, 0));
  g.add(box(1.4, 0.9, 0.08, M.plank, 0, 1.3, 0.04));
  const roof = box(1.6, 0.08, 0.5, M.wetWood, 0, 2.02, 0.08); roof.rotation.x = 0.35; g.add(roof);
  for (const [x, y, w, h] of [[-0.38, 1.42, 0.34, 0.44], [0.05, 1.28, 0.3, 0.36], [0.4, 1.45, 0.28, 0.32]]) g.add(box(w, h, 0.01, M.paper, x, y, 0.09));
  return g;
}

/** Ferrick's chain, down: two posts either side of the road and the chain lying slack on the ground between them. */
function chainDown(p) {
  const g = new THREE.Group();
  const w = p.w || 7;
  for (const px of [0, w]) g.add(box(0.22, 1.2, 0.22, M.wetWood, px, 0.6, 0));
  // the chain: a sagging line of small links from the top of one post down to the ground and up the other
  const links = Math.round(w * 6);
  for (let i = 0; i <= links; i++) {
    const k = i / links, x = k * w;
    const y = Math.max(0.04, 0.85 * Math.pow(Math.abs(2 * k - 1), 6));
    const l = mesh(new THREE.TorusGeometry(0.06, 0.018, 4, 6), M.iron, x, y, 0.05 * Math.sin(i * 1.7));
    l.rotation.y = i % 2 ? Math.PI / 2 : 0;
    g.add(l);
  }
  return g;
}

/** A washed ledger: a sodden book lying open and a few loose pages near it. */
function ledger(p) {
  const g = new THREE.Group();
  const s = ((p.x * 7 + p.y * 13) % 10) / 10;
  const book = new THREE.Group(); book.rotation.y = s * 6.28; g.add(book);
  for (const sx of [-1, 1]) { const leaf = box(0.28, 0.04, 0.38, M.wetPaper, sx * 0.15, 0.04, 0); leaf.rotation.z = sx * 0.12; book.add(leaf); }
  book.add(box(0.03, 0.06, 0.4, M.wetWood, 0, 0.03, 0));
  for (let i = 0; i < 3; i++) {
    const a = s * 6.28 + i * 2.1, r = 0.35 + i * 0.12;
    const page = box(0.2, 0.01, 0.26, i % 2 ? M.paper : M.wetPaper, Math.cos(a) * r, 0.02, Math.sin(a) * r); page.rotation.y = a; g.add(page);
    g.add(box(0.12, 0.005, 0.02, M.ink, Math.cos(a) * r, 0.03, Math.sin(a) * r));
  }
  return g;
}

const SILT = std('#5a6a52', { roughness: 0.15, metalness: 0, transparent: true, opacity: 0.85 });
/** The mill's horse trough (zone3d.js, decor x1_trough in style 'mill'): plank staves on two trestles, iron bands, silt
 *  water a hand below the rim; origin (x, z) on the ground. The plain dark box it replaces read as a black block. */
export function millTrough(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const L = 1.7, D = 0.6, H = 0.5, t = 0.07, sh = H - 0.12, sy = 0.12 + sh / 2;
  for (const sz of [-1, 1]) g.add(box(L, sh, t, M.plank, 0, sy, sz * (D / 2 - t / 2)));
  for (const sx of [-1, 1]) g.add(box(t, sh, D, M.plank, sx * (L / 2 - t / 2), sy, 0));
  g.add(box(L - 0.04, t, D - 0.04, M.wetWood, 0, 0.14, 0));
  for (const sx of [-0.55, 0.55]) g.add(box(0.12, 0.14, D + 0.1, M.wetWood, sx, 0.07, 0));   // the trestles
  for (const sx of [-0.45, 0.45]) g.add(box(0.04, sh + 0.02, D + 0.02, M.iron, sx, sy, 0));   // the bands
  const w = new THREE.Mesh(new THREE.PlaneGeometry(L - 2 * t, D - 2 * t), SILT); w.rotation.x = -Math.PI / 2; w.position.y = H - 0.08; g.add(w);
  return g;
}

// ---------------------------------------------------------------- look5: the deck
// The plank plaza and the catwalks are drawn by zone3d.js as one plank tile per cell (Floor_WoodDark, turned by cell),
// which read as a flat orange sheet in the yard and a smooth brown bar over the lanes (rescore 2026-12-01). The deck is
// laid over them: in the yard, boards half a tile wide running east to west in staggered lengths, dark gaps between
// them, each board its own tone (a few weathered grey, a few dark), paler wear along the ways people walk (lantern,
// doors, the road out) and damp darkening by the troughs and barrels; on the catwalks, planks across the walk with dark
// gaps, a darker wet edge, a stringer beam along each side and a post every other tile. One mesh, one material (a wood
// grain texture, colour per vertex): one draw call for the whole zone.
const DK = {
  gap: [0.018, 0.012, 0.008], board: [0.3, 0.135, 0.068], grey: [0.2, 0.15, 0.115], dark: [0.15, 0.07, 0.035], worn: [0.36, 0.24, 0.15],
  plank: [0.27, 0.12, 0.06], wet: [0.08, 0.042, 0.024], stringer: [0.11, 0.06, 0.032], post: [0.09, 0.055, 0.032],
};
let DECK_MAT = null;
function deckMat() {
  if (DECK_MAT) return DECK_MAT;
  let map = null;
  if (typeof document !== 'undefined') { map = woodTex('#e6dccd').clone(); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.needsUpdate = true; }
  DECK_MAT = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.88, name: 'mr_deck' });
  return DECK_MAT;
}
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sm = (e0, e1, v) => { const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
function h01(x, y, s) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1103515245)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The deck plan, pure data (tests read it): { yard, bridge } tile counts and the arrays of the one mesh. */
export function deckPlan(zone) {
  const W = zone.w, H = zone.h;
  const id = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? null : zone.legend[zone.ground[y][x]]);
  const bridge = new Set();
  for (const o of zone.overlays || []) if (/^bridge_wood/.test(o.t)) bridge.add(o.y * W + o.x);
  const isB = (x, y) => x >= 0 && y >= 0 && x < W && y < H && bridge.has(y * W + x);
  const isYard = (x, y) => id(x, y) === 'plaza' && !isB(x, y);
  const pos = [], nrm = [], uv = [], col = [], ind = [];
  const quad = (P, C, U, n = [0, 1, 0]) => {      // P: 4 corners [x, y, z] in order a b c d (a-b-d, b-c-d), C: 4 colours, U: 4 uvs
    const v = pos.length / 3;
    for (let i = 0; i < 4; i++) { pos.push(...P[i]); nrm.push(...n); uv.push(...U[i]); col.push(...C[i]); }
    ind.push(v, v + 3, v + 1, v + 1, v + 3, v + 2);
  };
  const flat = (x0, z0, x1, z1, y, C, U = [[0, 0], [1, 0], [1, 1], [0, 1]]) => quad([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], C, U);
  const cuboid = (cx, cy, cz, sx, sy, sz, c) => {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2, C = [c, c, c, c];
    const U = [[0, 0], [sx + sz, 0], [sx + sz, sy * 2], [0, sy * 2]];
    flat(x0, z0, x1, z1, y1, C, [[0, 0], [sx, 0], [sx, sz * 2], [0, sz * 2]]);
    quad([[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]], C, U, [0, 0, 1]);
    quad([[x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0]], C, U, [0, 0, -1]);
    quad([[x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1]], C, U, [1, 0, 0]);
    quad([[x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0]], C, U, [-1, 0, 0]);
  };

  // ---- the yard: the ways people walk (wear), the damp by troughs and barrels
  const spots = [];
  for (const l of zone.lanterns || []) if (isYard(l.x, l.y)) spots.push([l.x + 0.5, l.y + 0.5]);
  const hub = spots[0] || null;
  const ways = [];                                     // segments [x0, z0, x1, z1]
  if (hub) {
    for (const n of zone.npcs || []) if (isYard(n.x, n.y)) ways.push([hub[0], hub[1], n.x + 0.5, n.y + 0.5]);
    // the exits: yard cells beside a road, a bridge or a building door (a building's front row, the cell before it)
    const exits = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!isYard(x, y)) continue;
      const road = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => id(x + dx, y + dy) === 'dirt' || isB(x + dx, y + dy));
      if (road && !exits.some(([a, b]) => Math.hypot(a - x, b - y) < 4)) exits.push([x, y]);
    }
    for (const [x, y] of exits) ways.push([hub[0], hub[1], x + 0.5, y + 0.5]);
  }
  const damp = (zone.decor || []).filter((d) => /trough|barrel|sack/.test(d.t)).map((d) => [d.x + 0.5, d.y + 0.5]);
  const segD = (px, pz, [ax, az, bx, bz]) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)); return Math.hypot(px - ax - dx * t, pz - az - dz * t); };
  const wearAt = (x, z) => { let w = 0; for (const s of ways) w = Math.max(w, 1 - sm(0.3, 1.9, segD(x, z, s))); return w; };
  const edgeAt = (x, z) => {                           // 1 at a yard edge (grass beyond), 0 a tile in
    const cx = Math.floor(x), cz = Math.floor(z); let d = 2;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (!isYard(cx + i, cz + j) && !isB(cx + i, cz + j)) d = Math.min(d, Math.max(0, Math.abs(x - (cx + i + 0.5)) - 0.5) + Math.max(0, Math.abs(z - (cz + j + 0.5)) - 0.5));
    return 1 - sm(0, 0.9, d);
  };
  const dampAt = (x, z) => { let k = 0; for (const [a, b] of damp) k = Math.max(k, 1 - sm(0.4, 1.6, Math.hypot(x - a, z - b))); return k; };
  const yardCol = (base, x, z) => {
    let c = lerp3(base, DK.worn, wearAt(x, z) * 0.42);
    c = lerp3(c, DK.grey, edgeAt(x, z) * 0.35);
    return lerp3(c, DK.dark, dampAt(x, z) * 0.45);
  };
  let yard = 0, boards = 0, flagged = 0;
  const YG = 0.018, YB = 0.03, GAP = 0.022, END = 0.016;
  const flags = yardFlagCells(zone);                   // millyard fix1: cells the yard's flagstones take (mr_yard flags)
  const isBoard = (x, y) => isYard(x, y) && !flags.has(`${x},${y}`);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!isYard(x, y)) continue;
      yard++;
      if (!isBoard(x, y)) { flagged++; continue; }
      let xe = x; while (isBoard(xe + 1, y)) xe++;
      yard += xe - x;
      flat(x, y, xe + 1, y + 1, YG, [DK.gap, DK.gap, DK.gap, DK.gap]);
      for (let k = 0; k < 2; k++) {
        const z0 = y + k * 0.5 + GAP, z1 = y + k * 0.5 + 0.5 - GAP;
        let a = x, cut = x + 0.5 + h01(y, k, 401) * 1.8, bi = 0;
        while (a < xe + 1 - 1e-6) {
          const b = Math.min(xe + 1, cut);
          const t = h01(Math.floor(a * 8), y * 2 + k, 402);
          const base = t < 0.1 ? DK.dark : t < 0.22 ? DK.grey : lerp3(DK.board, [DK.board[0] * 1.18, DK.board[1] * 1.15, DK.board[2] * 1.1], h01(Math.floor(a * 8), y * 2 + k, 403));
          // a board in tile-long pieces, so the wear can change along it; the grain runs along it (v)
          const xs = [a + END]; for (let q = Math.floor(a) + 1; q < b - 0.05; q++) xs.push(q); xs.push(b - END);
          const v0 = h01(bi, y, 404) * 4;
          for (let i = 0; i + 1 < xs.length; i++) {
            const p = xs[i], q = xs[i + 1];
            flat(p, z0, q, z1, YB, [yardCol(base, p, z0), yardCol(base, q, z0), yardCol(base, q, z1), yardCol(base, p, z1)],
              [[0, v0 + p * 0.55], [0, v0 + q * 0.55], [1, v0 + q * 0.55], [1, v0 + p * 0.55]]);
          }
          boards++; bi++;
          a = b; cut = b + 1.4 + h01(Math.floor(b * 4), y * 2 + k, 405) * 2.2;
        }
      }
      x = xe;
    }
  }

  // ---- the catwalks: planks across the walk, a wet edge, stringers, posts
  let bridges = 0, posts = 0;
  const run = (x, y, dx, dy) => { let n = 0; for (let k = 1; k < 64 && isB(x + dx * k, y + dy * k); k++) n++; return n; };
  const BG = 0.14, BP = 0.152;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!isB(x, y)) continue;
    bridges++;
    const alongX = 1 + run(x, y, 1, 0) + run(x, y, -1, 0) >= 1 + run(x, y, 0, 1) + run(x, y, 0, -1);
    flat(x, y, x + 1, y + 1, BG, [DK.gap, DK.gap, DK.gap, DK.gap]);
    // across: 0 at one side of the tile, 1 at the other; an edge where the cell beyond is neither catwalk nor yard
    const open = (dx, dy) => !isB(x + dx, y + dy) && !isYard(x + dx, y + dy);
    const e0 = alongX ? open(0, -1) : open(-1, 0), e1 = alongX ? open(0, 1) : open(1, 0);
    const wetAt = (u) => 1 - sm(0.02, 0.3, Math.min(e0 ? u : 9, e1 ? 1 - u : 9));
    const U = [0, 0.14, 0.5, 0.86, 1];
    for (let i = 0; i < 4; i++) {
      const a = i * 0.25 + 0.014, b = (i + 1) * 0.25 - 0.014;      // the plank's span along the walk (in the tile)
      const pi = (alongX ? x : y) * 4 + i;
      const base = lerp3(DK.plank, [DK.plank[0] * 1.2, DK.plank[1] * 1.16, DK.plank[2] * 1.1], h01(pi, 0, 411));
      const tone = h01(pi, 1, 412) < 0.12 ? lerp3(base, DK.grey, 0.6) : base;
      for (let j = 0; j + 1 < U.length; j++) {
        const u0 = U[j], u1 = U[j + 1], c0 = lerp3(tone, DK.wet, wetAt(u0) * 0.85), c1 = lerp3(tone, DK.wet, wetAt(u1) * 0.85);
        if (alongX) flat(x + a, y + u0, x + b, y + u1, BP, [c0, c0, c1, c1], [[0, u0], [1, u0], [1, u1], [0, u1]]);
        else flat(x + u0, y + a, x + u1, y + b, BP, [c0, c1, c1, c0], [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]);
      }
    }
    // a stringer along each open side, a post every other tile along it
    for (const [side, on] of [[0, e0], [1, e1]]) {
      if (!on) continue;
      const off = side ? 1.05 : -0.05;
      if (alongX) cuboid(x + 0.5, 0.07, y + off, 1.0, 0.2, 0.1, DK.stringer);
      else cuboid(x + off, 0.07, y + 0.5, 0.1, 0.2, 1.0, DK.stringer);
      if ((alongX ? x : y) % 2 === 0) {
        const ph = 0.56 + h01(x, y, 413 + side) * 0.14, poff = side ? 1.09 : -0.09;
        if (alongX) cuboid(x + 0.2, ph / 2 - 0.16, y + poff, 0.15, ph, 0.15, DK.post);
        else cuboid(x + poff, ph / 2 - 0.16, y + 0.2, 0.15, ph, 0.15, DK.post);
        posts++;
      }
    }
  }
  return { yard, boards, flagged, bridges, posts, pos, nrm, uv, col, ind };
}

/** The deck's one mesh (null when the zone has no plank plaza and no catwalks). */
export function buildDeck(zone) {
  if (!zone || zone.style !== 'mill' || zone.kind === 'cave' || zone.kind === 'dungeon') return null;
  const D = deckPlan(zone);
  if (!D.ind.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(D.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(D.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(D.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(D.col, 3));
  g.setIndex(D.ind);
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, deckMat()); m.name = 'mr_deck'; m.receiveShadow = true; m.castShadow = false;
  m.userData = { yard: D.yard, boards: D.boards, bridges: D.bridges, posts: D.posts };
  return m;
}

// ---------------------------------------------------------------- millyard: the yard's everyday clutter
// millyard (backlog 40, 2026-12-07): mr_yard { items: [[kind, x, y, ry], ...] } the mill yard's carts, stalls, sacks,
// crates, barrels, woodpiles, planters and flower boxes, from the start-realm square kit (ground_kit.js squareProp, the
// same pieces that dress Willowmere's square); x, y in world tiles (a piece's centre), ry in degrees. The whole yard is
// merged into one mesh per kit material (the kit colours per vertex), so it costs about three draw calls. The cells it
// stands on are made solid by the zone generator (tools/maps/zone_millrace.mjs YARD_DRESS).
export const YARD_KINDS = Object.freeze(['cart', 'stall', 'sack', 'crate', 'barrel', 'woodpile', 'planter', 'flowerbox', 'jars', 'hay', 'bench', 'banner', 'haystack', 'roundbale']);
const YARD_LOOK = { cloth: ['#8a3426', '#3e5a3a', '#7a3a2e', '#4a5a6a', '#6a3a4a'], planter: '#7a6a58', blooms: ['#e8c040', '#e86a3a', '#f0e0c0', '#c84a5a'] };

// millyard fix1 (2026-12-07, verify_int43: "the awning is a flat green slab, the sacks smooth ovals, the centre plank
// band one material"): the yard's own cloth, sacks, hay and flagstones, code-built here instead of the kit's plain
// shapes. They share ONE yard-only material whose map is a small canvas atlas (four 256 px cells: woven cloth, burlap,
// straw, stone), coloured per vertex, so they merge into one more mesh. The kit's shared materials are not touched.
const ATL = { cloth: [0, 0], burlap: [1, 0], hay: [0, 1], stone: [1, 1] };     // atlas cell (column, row)
const ATL_PAD = 10 / 512;
function atlRect(name) { const [c, r] = ATL[name]; return [c * 0.5 + ATL_PAD, r * 0.5 + ATL_PAD, c * 0.5 + 0.5 - ATL_PAD, r * 0.5 + 0.5 - ATL_PAD]; }
let YARD_MAT = null;
function yardAtlas() {
  const S = 512, H = 256;
  return canvasTex(S, S, (g) => {
    const { r, R } = seeded(4021);
    const cell = (cx, cy, fn) => { g.save(); g.beginPath(); g.rect(cx * H, cy * H, H, H); g.clip(); g.translate(cx * H, cy * H); fn(); g.restore(); };
    cell(0, 0, () => {           // woven cloth: near white, fine warp and weft
      g.fillStyle = '#f2efe8'; g.fillRect(0, 0, H, H);
      for (let i = 0; i < H; i += 2) { g.fillStyle = `rgba(60,40,30,${0.05 + r() * 0.05})`; g.fillRect(0, i, H, 1); g.fillRect(i, 0, 1, H); }
      for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '40,30,20'},${R(0.03, 0.08)})`; g.fillRect(R(0, H), R(0, H), R(1, 3), 1); }
    });
    cell(1, 0, () => {           // burlap: coarse basket weave, loose dark fibres
      g.fillStyle = '#e6dcc8'; g.fillRect(0, 0, H, H);
      for (let y = 0; y < H; y += 6) for (let x = 0; x < H; x += 6) {
        const o = ((x + y) / 6) % 2; g.fillStyle = `rgba(${o ? '255,250,235' : '70,50,30'},${0.12 + r() * 0.1})`;
        g.fillRect(x + (o ? 0 : 1), y + (o ? 1 : 0), o ? 6 : 4, o ? 4 : 6);
      }
      for (let i = 0; i < 70; i++) { g.strokeStyle = `rgba(60,42,24,${R(0.15, 0.35)})`; g.lineWidth = 1; g.beginPath(); const x = R(0, H), y = R(0, H); g.moveTo(x, y); g.quadraticCurveTo(x + R(-10, 10), y + R(-10, 10), x + R(-20, 20), y + R(-20, 20)); g.stroke(); }
    });
    cell(0, 1, () => {           // straw: a mass of short strands, mostly along v
      g.fillStyle = '#c9b27a'; g.fillRect(0, 0, H, H);
      for (let i = 0; i < 1400; i++) {
        const x = R(-10, H + 10), y = R(-20, H + 20), a = R(-0.45, 0.45), l = R(12, 46), t = r();
        g.strokeStyle = t < 0.25 ? `rgba(110,82,40,${R(0.4, 0.7)})` : t < 0.8 ? `rgba(236,214,150,${R(0.5, 0.9)})` : `rgba(255,244,200,${R(0.5, 0.9)})`;
        g.lineWidth = R(0.8, 2.2); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.sin(a) * l, y + Math.cos(a) * l); g.stroke();
      }
    });
    cell(1, 1, () => {           // stone: mottled, flecked, a few hairline cracks
      g.fillStyle = '#d6d0c4'; g.fillRect(0, 0, H, H);
      for (let i = 0; i < 160; i++) { const x = R(0, H), y = R(0, H), s = R(6, 34); const gr = g.createRadialGradient(x, y, 0, x, y, s); const d = r() < 0.5; gr.addColorStop(0, `rgba(${d ? '60,52,44' : '255,250,240'},${R(0.06, 0.16)})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - s, y - s, 2 * s, 2 * s); }
      for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${r() < 0.6 ? '40,36,30' : '255,255,250'},${R(0.08, 0.25)})`; g.fillRect(R(0, H), R(0, H), 1, 1); }
      for (let i = 0; i < 10; i++) { g.strokeStyle = `rgba(40,34,28,${R(0.2, 0.4)})`; g.lineWidth = 1; g.beginPath(); let x = R(0, H), y = R(0, H); g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += R(-14, 14); y += R(-14, 14); g.lineTo(x, y); } g.stroke(); }
    });
  });
}
function yardMat() {
  if (YARD_MAT) return YARD_MAT;
  const map = typeof document !== 'undefined' ? yardAtlas() : null;
  YARD_MAT = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.93, side: THREE.DoubleSide, name: 'mr_yard_cloth' });
  return YARD_MAT;
}
/** A geometry made non-indexed, its uvs squeezed into an atlas cell (scaled by su, sv and offset), every vertex coloured
 *  by col (a hex, or (x, y, z) => [r, g, b] in the geometry's own space). */
function atlasGeo(geo, cell, col, { su = 1, sv = 1, ou = 0, ov = 0 } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const [u0, v0, u1, v1] = atlRect(cell), uv = g.attributes.uv, P = g.attributes.position, n = P.count;
  for (let i = 0; i < n; i++) {
    const u = ((uv.getX(i) * su + ou) % 1 + 1) % 1, v = ((uv.getY(i) * sv + ov) % 1 + 1) % 1;
    uv.setXY(i, u0 + u * (u1 - u0), v0 + v * (v1 - v0));
  }
  const a = new Float32Array(n * 3), fixed = typeof col === 'string' ? new THREE.Color(col) : null;
  for (let i = 0; i < n; i++) {
    const c = fixed ? [fixed.r, fixed.g, fixed.b] : col(P.getX(i), P.getY(i), P.getZ(i));
    a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2];
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function ymesh(parent, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = [1, 1, 1]) {
  const m = new THREE.Mesh(geo, yardMat()); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(...s); parent.add(m); return m;
}
const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
/** Raw triangles (positions, colours, uvs already in atlas space) as one non-indexed geometry with flat normals. */
function triGeo(pos, col, uv, up = 0) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  if (up) {   // strands light like the ground under them (half way to straight up), never black on the back face
    const N = g.attributes.normal;
    for (let i = 0; i < N.count; i++) { const v = new THREE.Vector3(N.getX(i) * (1 - up), Math.abs(N.getY(i)) * (1 - up) + up, N.getZ(i) * (1 - up)).normalize(); N.setXYZ(i, v.x, v.y, v.z); }
  }
  return g;
}
/** n loose straw strands: each a thin tapering blade from a root point (fn(i) => { p, d, l, w }), on the straw cell. */
function strands(n, fn, seed) {
  const pos = [], col = [], uv = [], [u0, v0, u1, v1] = atlRect('hay');
  const light = rgb('#e8d090'), mid = rgb('#c8a860'), dark = rgb('#8a6a38');
  for (let i = 0; i < n; i++) {
    const { p, d, l, w = 0.018 } = fn(i);
    const t = h01(i, seed, 501), c = t < 0.2 ? dark : t < 0.65 ? mid : light;
    // a side vector across the blade (perpendicular to d, as flat to the eye from above as it can be)
    let sx = -d[2], sz = d[0]; const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
    const tip = [p[0] + d[0] * l, p[1] + d[1] * l, p[2] + d[2] * l];
    const A = [p[0] - sx * w, p[1], p[2] - sz * w], B = [p[0] + sx * w, p[1], p[2] + sz * w];
    // wound to face up (front face from above): the two-sided material would light a back face upside down
    const ny = (B[2] - A[2]) * (tip[0] - A[0]) - (B[0] - A[0]) * (tip[2] - A[2]);
    const [P1, P2] = ny >= 0 ? [A, B] : [B, A];
    pos.push(...P1, ...P2, ...tip);
    col.push(...mul(c, 0.9), ...mul(c, 0.9), ...c);
    const u = u0 + (u1 - u0) * h01(i, seed, 502), v = v0 + (v1 - v0) * h01(i, seed, 503) * 0.8;
    uv.push(u, v, u + 0.004, v, u + 0.002, v + (v1 - v0) * 0.15);
  }
  return triGeo(pos, col, uv, 0.55);
}
const unit = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };

/** A grain sack: burlap body slumped and creased, a tied neck, a crimped ruffle of cloth above the tie; some striped. */
function yardSack(parent, x, z, ry, k, R) {
  const g = new THREE.Group(); g.position.set(x, 0.03, z); g.rotation.y = ry; parent.add(g);
  const P = [[0, 0], [0.2, 0.005], [0.27, 0.05], [0.3, 0.14], [0.305, 0.24], [0.3, 0.27], [0.3, 0.28], [0.295, 0.34], [0.29, 0.35], [0.27, 0.43], [0.21, 0.52], [0.13, 0.6], [0.085, 0.64]]
    .map(([r, y]) => new THREE.Vector2(r * k, y * k));
  const body = new THREE.LatheGeometry(P, 14);
  const Pa = body.attributes.position;
  for (let i = 0; i < Pa.count; i++) {       // creases down the sides, a flatter front and back, a slump at the foot
    const px = Pa.getX(i), py = Pa.getY(i), pz = Pa.getZ(i), th = Math.atan2(pz, px);
    const f = 1 + 0.07 * Math.sin(5 * th + py * 11 + R(1) * 6) * Math.min(1, py / (0.12 * k)) + (py < 0.12 * k ? 0.04 : 0);
    Pa.setXYZ(i, px * f, py, pz * f * 0.86);
  }
  body.computeVertexNormals();
  const base = rgb(['#c8b088', '#bca47c', '#d2be96', '#b49a70'][Math.floor(R(2) * 4) % 4]), stripe = R(3) < 0.55 ? rgb(R(4) < 0.5 ? '#7a3426' : '#3a4a66') : null;
  ymesh(g, atlasGeo(body, 'burlap', (px, py) => {
    if (stripe && py > 0.27 * k && py < 0.35 * k) return stripe;
    return mul(base, 0.72 + 0.28 * Math.min(1, py / (0.3 * k)));
  }, { su: 2, sv: 1 }));
  // the tie: a twine ring round the neck
  ymesh(g, atlasGeo(new THREE.TorusGeometry(0.095 * k, 0.022 * k, 5, 12), 'burlap', '#4a3622'), 0, 0.635 * k, 0, Math.PI / 2, 0, 0, [1, 1, 0.9]);
  // the ruffle: cloth gathered above the tie, crimped into folds
  const T = [[0.08, 0.64], [0.1, 0.68], [0.15, 0.74], [0.17, 0.77], [0.12, 0.765], [0.0, 0.73]].map(([r, y]) => new THREE.Vector2(r * k, y * k));
  const top = new THREE.LatheGeometry(T, 16), Ta = top.attributes.position;
  for (let i = 0; i < Ta.count; i++) { const px = Ta.getX(i), py = Ta.getY(i), pz = Ta.getZ(i), th = Math.atan2(pz, px), f = 1 + 0.35 * Math.max(0, Math.sin(7 * th)) * Math.min(1, (py - 0.64 * k) / (0.08 * k)); Ta.setXYZ(i, px * f, py + 0.02 * k * Math.sin(7 * th), pz * f); }
  top.computeVertexNormals();
  const lite = mul(base, 1.05);
  ymesh(g, atlasGeo(top, 'burlap', () => lite));
  return g;
}
/** A grain sack lying on its side (half the sacks in a pile). */
function yardSackLying(parent, x, z, ry, k, R) {
  const s = yardSack(parent, x, z, ry, k, R);
  s.rotation.set(0, ry, Math.PI / 2 - 0.12); s.position.y = 0.03 + 0.25 * k; s.scale.set(1, 1, 1);
  return s;
}
/** Straw on a strand texture with loose ends: a rectangular bale tied with two twines. */
function yardBale(parent, x, z, ry, R) {
  const g = new THREE.Group(); g.position.set(x, 0.03, z); g.rotation.y = ry; parent.add(g);
  const L = 1.0, Hh = 0.46, D = 0.52;
  const bc = rgb('#d8c080');
  ymesh(g, atlasGeo(new THREE.BoxGeometry(L, Hh, D, 3, 2, 2), 'hay', (px, py) => mul(bc, 0.8 + 0.25 * (py + Hh / 2) / Hh), { su: 1.2, sv: 0.7 }), 0, Hh / 2, 0);
  for (const sx of [-0.27, 0.27]) ymesh(g, atlasGeo(new THREE.BoxGeometry(0.03, Hh + 0.02, D + 0.02), 'burlap', '#5a4426'), sx, Hh / 2, 0);
  ymesh(g, strands(70, (i) => {
    const t = h01(i, 7, 511), e = h01(i, 7, 512), side = i % 4;
    if (side < 2) return { p: [(t - 0.5) * L * 0.96, Hh - 0.01, (side ? 1 : -1) * D / 2 * 0.97], d: unit((e - 0.5) * 0.6, 0.6, side ? 1 : -1), l: 0.08 + e * 0.12 };   // ends sticking out of the top edges
    if (side === 2) return { p: [(side & 1 ? 1 : -1) * L / 2 * 0.98, 0.05 + t * (Hh - 0.08), (e - 0.5) * D], d: unit(-1, (t - 0.5) * 0.6, (e - 0.5)), l: 0.06 + e * 0.1 };
    const a = t * Math.PI * 2, rr = 0.45 + e * 0.35;          // loose on the ground round it
    return { p: [Math.cos(a) * rr, 0.012, Math.sin(a) * rr * 0.8], d: unit(Math.cos(a + e * 2), 0.04, Math.sin(a + e * 2)), l: 0.1 + e * 0.12, w: 0.012 };
  }, Math.floor(R(5) * 1000)));
  return g;
}
/** The cart's load: a low heap of straw bristling with strands (replaces the kit cart's smooth hay ico). */
function yardLoad(parent, R) {
  const g = new THREE.Group(); g.position.set(0, 0.76, 0); parent.add(g);
  const dome = new THREE.SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), Da = dome.attributes.position;
  for (let i = 0; i < Da.count; i++) { const px = Da.getX(i), py = Da.getY(i), pz = Da.getZ(i), f = 1 + 0.12 * Math.sin(Math.atan2(pz, px) * 4 + py * 5); Da.setXYZ(i, px * 0.72 * f, py * 0.34, pz * 0.44 * f); }
  dome.computeVertexNormals();
  ymesh(g, atlasGeo(dome, 'hay', (px, py) => mul(rgb('#d4bc7c'), 0.8 + 0.3 * py / 0.34), { su: 2, sv: 0.6 }));
  ymesh(g, strands(90, (i) => {
    const a = h01(i, 3, 521) * Math.PI * 2, e = h01(i, 3, 522), q = Math.sqrt(h01(i, 3, 523));
    const px = Math.cos(a) * 0.72 * q, pz = Math.sin(a) * 0.44 * q, py = 0.34 * Math.sqrt(Math.max(0, 1 - q * q)) - 0.01;
    return { p: [px, py, pz], d: unit(Math.cos(a) * q + (e - 0.5) * 0.6, 0.5 + (1 - q) * 0.6, Math.sin(a) * q + (e - 0.5) * 0.4), l: 0.1 + e * 0.16 };
  }, Math.floor(R(6) * 1000)));
}
/** A thatched hay rick round the map's own dome (x1_haystack_a, radius 1, 1.5 high): stacked straw courses each
 *  lipping over the one below, hanging strands, a stake out of the peak and loose straw at the foot. */
function yardRick(parent, x, z, R) {
  const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
  const P = [];
  for (let i = 0; i <= 22; i++) {
    const y = (i / 22) * 1.66, dome = Math.sqrt(Math.max(0, 1 - (y / 1.56) ** 2));
    const lip = 0.18 * (1 - ((y / 0.28) % 1)) ** 1.5;               // each course hangs over the next
    P.push(new THREE.Vector2(Math.max(0.02, 1.06 * dome + 0.06 + lip * dome), y));
  }
  P.push(new THREE.Vector2(0, 1.68));
  const rick = new THREE.LatheGeometry(P, 20), Ra = rick.attributes.position;
  for (let i = 0; i < Ra.count; i++) { const px = Ra.getX(i), py = Ra.getY(i), pz = Ra.getZ(i), th = Math.atan2(pz, px), f = 1 + 0.035 * Math.sin(th * 6 + py * 4) + 0.025 * Math.sin(th * 13); Ra.setXYZ(i, px * f, py, pz * f); }
  rick.computeVertexNormals();
  const c = rgb('#c4a058');
  ymesh(g, atlasGeo(rick, 'hay', (px, py) => mul(c, 0.5 + 0.28 * Math.min(1, py / 1.2) + 0.38 * (((py / 0.28) % 1)) ** 0.7), { su: 3, sv: 2.4 }));
  ymesh(g, strands(620, (i) => {
    const th = h01(i, 11, 531) * Math.PI * 2, e = h01(i, 11, 532);
    if (i < 560) {                                                 // strands hanging from each course's lip
      const course = Math.floor(h01(i, 11, 533) * 5.5), y = Math.min(1.5, course * 0.28 + 0.285);
      const dm = Math.sqrt(Math.max(0, 1 - (y / 1.56) ** 2)), r = 1.06 * dm + 0.06 + 0.17 * dm;
      return { p: [Math.cos(th) * r, y, Math.sin(th) * r], d: unit(Math.cos(th) * 0.45, -1, Math.sin(th) * 0.45), l: 0.16 + e * 0.22, w: 0.032 };
    }
    const rr = 1.12 + e * 0.4;                                    // loose at the foot
    return { p: [Math.cos(th) * rr, 0.035, Math.sin(th) * rr], d: unit(Math.cos(th + e * 2), 0.05, Math.sin(th + e * 2)), l: 0.12 + e * 0.14, w: 0.014 };
  }, 77));
  ymesh(g, atlasGeo(new THREE.CylinderGeometry(0.035, 0.045, 0.6, 6), 'cloth', '#4e3622'), 0.03, 1.86, 0, 0, 0, 0.08);   // the rick stake
  // millyard4: thatch combed down over the whole body (the dome read smooth from above at far and mid), and four ropes
  // over the top weighted with stones, as a rick is held down against the wind
  const rAt = (y) => { const dm = Math.sqrt(Math.max(0, 1 - (y / 1.56) ** 2)); return (1.06 * dm + 0.06 + 0.18 * (1 - ((y / 0.28) % 1)) ** 1.5 * dm) * 1.06; };   // the body's outer skin
  ymesh(g, strands(RICK_THATCH, (i) => {
    const th = h01(i, 17, 591) * Math.PI * 2, e = h01(i, 17, 592), y = 0.12 + Math.sqrt(h01(i, 17, 593)) * 1.48;
    const r0 = rAt(y), dy = 0.28, dr = rAt(y - dy) - rAt(y);
    const out = 0.25 + e * 0.35;                                       // the ends lift off the body a little
    return { p: [Math.cos(th) * r0, y, Math.sin(th) * r0], d: unit(Math.cos(th) * (dr / dy + out), -1, Math.sin(th) * (dr / dy + out)), l: 0.2 + e * 0.26, w: 0.03 };
  }, 91));
  const rope = rgb('#4e3a22'), stoneC = rgb('#8a8478');
  for (let k = 0; k < 4; k++) {
    const th = (k + 0.5) * Math.PI / 2 + 0.2, pts = [];
    for (let i = 0; i <= 9; i++) { const y = 1.62 - i * 0.13; pts.push(new THREE.Vector3(Math.cos(th) * (rAt(y) + 0.03), y, Math.sin(th) * (rAt(y) + 0.03))); }
    const end = pts[pts.length - 1];
    pts.push(new THREE.Vector3(end.x * 1.04, 0.32, end.z * 1.04));     // hanging free below the bulge
    ymesh(g, atlasGeo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.022, 4, false), 'burlap', () => rope));
    ymesh(g, atlasGeo(new THREE.IcosahedronGeometry(0.11, 0), 'stone', () => mul(stoneC, 0.85 + 0.3 * h01(k, 3, 595))), end.x * 1.04, 0.24, end.z * 1.04, h01(k, 1, 596), h01(k, 2, 596), 0, [1, 0.8, 1.1]);
  }
}
export const RICK_THATCH = 900;
/** A round bale round the map's own (x1_haybale: radius 0.45, 0.8 long, axis east-west): straw rolled on, twine, loose ends. */
function yardRoundBale(parent, x, z, R) {
  const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
  const c = rgb('#d2b878');
  ymesh(g, atlasGeo(new THREE.CylinderGeometry(0.5, 0.5, 0.9, 16, 1), 'hay', (px, py, pz) => mul(c, 0.75 + 0.3 * Math.max(0, (pz + 0.5))), { su: 3, sv: 0.8 }), 0, 0.5, 0, 0, 0, Math.PI / 2);
  for (const sx of [-0.2, 0.2]) ymesh(g, atlasGeo(new THREE.CylinderGeometry(0.508, 0.508, 0.025, 16, 1, true), 'burlap', '#5a4426'), sx, 0.5, 0, 0, 0, Math.PI / 2);
  ymesh(g, strands(60, (i) => {
    const a = h01(i, 13, 541) * Math.PI * 2, e = h01(i, 13, 542);
    if (i < 40) { const sx = (h01(i, 13, 543) - 0.5) * 0.86; return { p: [sx, 0.5 + Math.sin(a) * 0.5, Math.cos(a) * 0.5], d: unit((e - 0.5) * 0.4, Math.sin(a) + 0.3, Math.cos(a)), l: 0.07 + e * 0.1 }; }
    const rr = 0.55 + e * 0.3;
    return { p: [Math.cos(a) * rr, 0.035, Math.sin(a) * rr], d: unit(Math.cos(a + 1), 0.05, Math.sin(a + 1)), l: 0.1 + e * 0.12, w: 0.012 };
  }, 79));
}
/** The stall's awning: a canopy of alternate red and cream stripes sagging between the seams, a scalloped valance. */
function yardAwning(parent, R) {
  const pos = [], col = [], uv = [], [u0, v0, u1, v1] = atlRect('cloth');
  const A = rgb('#9a3626'), B = rgb('#e2d4b0');
  const X0 = -1.26, X1 = 1.26, NS = 8, SW = (X1 - X0) / NS, ZB = -0.62, ZF = 0.7, YB = 2.34, YF = 1.94;
  const pt = (x, t) => {                       // x along the stall, t 0 back to 1 front
    const s = ((x - X0) / SW) % 1;
    const sag = 0.06 * Math.sin(Math.PI * s) * Math.sin(Math.PI * Math.min(1, t * 1.1)) + 0.035 * Math.sin(Math.PI * t);
    return [x, YB + (YF - YB) * t - sag, ZB + (ZF - ZB) * t];
  };
  const quad = (a, b, c, d, ca, cb, cc, cd, ua, ub, uc, ud) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); col.push(...ca, ...cb, ...cc, ...ca, ...cc, ...cd); uv.push(...ua, ...ub, ...uc, ...ua, ...uc, ...ud); };
  const U = (x, y) => [u0 + (u1 - u0) * (((x - X0) / (X1 - X0) * 0.9) % 1), v0 + (v1 - v0) * Math.min(1, Math.max(0, y))];
  for (let i = 0; i < NS; i++) {
    const c = i % 2 ? B : A, xa = X0 + i * SW;
    for (let a = 0; a < 4; a++) for (let b = 0; b < 6; b++) {
      const x0 = xa + (a / 4) * SW, x1 = xa + ((a + 1) / 4) * SW, t0 = b / 6, t1 = (b + 1) / 6;
      const shade = (x, t) => mul(c, 0.86 + 0.14 * Math.cos(Math.PI * 2 * (((x - X0) / SW) % 1) - Math.PI) * -1 * 0.5 + 0.07 * t);
      quad(pt(x0, t0), pt(x1, t0), pt(x1, t1), pt(x0, t1), shade(x0, t0), shade(x1, t0), shade(x1, t1), shade(x0, t1), U(x0, t0), U(x1, t0), U(x1, t1), U(x0, t1));
    }
    // the valance tongue under this stripe: hangs from the front edge, rounded at the foot
    const N = 6;
    for (let a = 0; a < N; a++) {
      const x0 = xa + (a / N) * SW, x1 = xa + ((a + 1) / N) * SW;
      const top0 = pt(x0, 1), top1 = pt(x1, 1);
      const foot = (x) => { const s = ((x - xa) / SW); return YF - 0.17 - 0.09 * Math.sqrt(Math.max(0, Math.sin(Math.PI * s))); };
      const b0 = [x0, foot(x0), ZF + 0.03], b1 = [x1, foot(x1), ZF + 0.03];
      const cv = mul(c, 0.92);
      quad(top0, top1, b1, b0, cv, cv, mul(cv, 0.9), mul(cv, 0.9), U(x0, 0.1), U(x1, 0.1), U(x1, 0.3), U(x0, 0.3));
    }
  }
  ymesh(parent, triGeo(pos, col, uv));
  // a rolled hem along the back edge
  ymesh(parent, atlasGeo(new THREE.CylinderGeometry(0.045, 0.045, X1 - X0 + 0.04, 8), 'cloth', () => mul(A, 0.8)), 0, YB + 0.02, ZB - 0.02, 0, 0, Math.PI / 2);
}

/** The flagged cells of a zone's yard (render only): the rects of its mr_yard `flags`, plaza cells only, the corners
 *  of each patch ragged (a corner cell left to the boards on a hash). deckPlan leaves these cells to the stones. */
export function yardFlagCells(zone) {
  const out = new Set();
  const y = zone && Array.isArray(zone.millProps) ? zone.millProps.find((p) => p.t === 'mr_yard' && Array.isArray(p.flags)) : null;
  if (!y) return out;
  const W = zone.w, H = zone.h;
  const plaza = (x, yy) => x >= 0 && yy >= 0 && x < W && yy < H && zone.legend[zone.ground[yy][x]] === 'plaza';
  for (const [x0, y0, x1, y1] of y.flags) for (let yy = y0; yy <= y1; yy++) for (let x = x0; x <= x1; x++) if (plaza(x, yy)) out.add(`${x},${yy}`);
  for (const k of [...out]) {
    const [x, yy] = k.split(',').map(Number);
    const nx = !out.has(`${x - 1},${yy}`) || !out.has(`${x + 1},${yy}`), ny = !out.has(`${x},${yy - 1}`) || !out.has(`${x},${yy + 1}`);
    if (nx && ny && h01(x, yy, 551) < 0.5) out.delete(k);
  }
  return out;
}
/** The flagstones: courses a third of a tile deep, stones of mixed length running across cell edges, each bevelled,
 *  its own tone, dark joints between (one geometry, in world tiles minus (ox, oz)). */
function yardFlags(zone, ox, oz) {
  const F = yardFlagCells(zone);
  if (!F.size) return null;
  const pos = [], col = [], uv = [], [u0, v0, u1, v1] = atlRect('stone');
  const TONES = ['#c4b090', '#b2a080', '#ccb896', '#a49680', '#bea486', '#9c9284', '#c6aa82', '#aa9a80', '#8e877a', '#b8ac98'].map(rgb);
  const JOINT = rgb('#4a4034'), KERB = rgb('#9a8e7c');
  const tri = (a, b, c, ca, cb, cc, ua, ub, uc) => { pos.push(...a, ...b, ...c); col.push(...ca, ...cb, ...cc); uv.push(...ua, ...ub, ...uc); };
  // wound so every face is a front face from outside (the material is two-sided: a back face would light upside down)
  const quad = (a, b, c, d, C, U) => { tri(a, c, b, C[0], C[2], C[1], U[0], U[2], U[1]); tri(a, d, c, C[0], C[3], C[2], U[0], U[3], U[2]); };
  const Y0 = 0.032, GAP = 0.03, BEV = 0.035;
  let stones = 0;
  const cells = [...F].map((k) => k.split(',').map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const MOSS = rgb('#3c4a26');
  for (const [x, y] of cells) {      // joints under every flagged cell, mossy here and there
    const jc = lerp3(JOINT, MOSS, h01(x, y, 581) < 0.45 ? 0.7 : 0.1), C = [jc, jc, jc, jc], U = [[u0, v0], [u0 + 0.01, v0], [u0 + 0.01, v0 + 0.01], [u0, v0 + 0.01]];
    quad([x - ox, Y0, y - oz], [x + 1 - ox, Y0, y - oz], [x + 1 - ox, Y0, y + 1 - oz], [x - ox, Y0, y + 1 - oz], C, U);
  }
  // courses: per tile row, three courses; along each course, runs of flagged cells, stones cut across the run
  const H = zone.h, W = zone.w;
  for (let y = 0; y < H; y++) {
    const rows = [0.26 + h01(y, 0, 561) * 0.14, 0.26 + h01(y, 1, 561) * 0.14]; rows.push(1 - rows[0] - rows[1]);
    const cum = [0, rows[0], rows[0] + rows[1], 1];
    for (let k = 0; k < 3; k++) {
      for (let x = 0; x < W; x++) {
        if (!F.has(`${x},${y}`)) continue;
        let xe = x; while (F.has(`${xe + 1},${y}`)) xe++;
        let a = x + (h01(y * 3 + k, x, 562) - 0.5) * 0.3;
        if (a < x) a = x;
        let first = true;
        while (a < xe + 1 - 0.05) {
          let b = Math.min(xe + 1, a + 0.32 + h01(Math.floor(a * 16), y * 3 + k, 563) * 0.42);
          if (first && a > x + 0.02) { b = a; a = x; }                  // the course starts with a short stone at the run's edge
          first = false;
          if (xe + 1 - b < 0.18) b = xe + 1;
          const t = h01(Math.floor(a * 16), y * 3 + k, 564), base = TONES[Math.floor(t * TONES.length) % TONES.length];
          const lift = 0.018 + h01(Math.floor(a * 16), y * 3 + k, 565) * 0.022, top = Y0 + 0.01 + lift;
          // grime: darker by the kerb and round the edge of the square, now and then a stained stone
          const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !F.has(`${Math.floor((a + b) / 2) + dx},${y + dy}`)) ? 0.86 : 1;
          const hs = h01(Math.floor(a * 16), y * 3 + k, 566);
          const wear = (0.86 + hs * 0.24) * edge * (hs < 0.08 ? 0.78 : 1);
          const ct = mul(base, wear), cs = mul(base, wear * 0.84);
          // the course lines inside a tile row wave a little; the tile edges stay straight (where kerb and boards meet)
          const zl = (q, px) => y + cum[q] + (q === 1 || q === 2 ? 0.05 * Math.sin(px * 4.3 + y * 1.7 + q * 2.1) + 0.022 * Math.sin(px * 9.1 + q) : 0);
          const X0 = a + GAP / 2, X1 = b - GAP / 2;
          const A0 = zl(k, X0) + GAP / 2, B0 = zl(k, X1) + GAP / 2, A1 = zl(k + 1, X0) - GAP / 2, B1 = zl(k + 1, X1) - GAP / 2;
          const bev = Math.min(BEV, (X1 - X0) / 3, Math.min(A1 - A0, B1 - B0) / 3);
          const IX0 = X0 + bev, IX1 = X1 - bev, low = Y0 + 0.008;
          const iA0 = zl(k, IX0) + GAP / 2 + bev, iB0 = zl(k, IX1) + GAP / 2 + bev, iA1 = zl(k + 1, IX0) - GAP / 2 - bev, iB1 = zl(k + 1, IX1) - GAP / 2 - bev;
          const jA = (h01(Math.floor(a * 16), y * 3 + k, 569) - 0.5) * 1.4 * bev, jB = (h01(Math.floor(b * 16), y * 3 + k, 570) - 0.5) * 1.4 * bev;
          const su = u0 + (u1 - u0) * h01(Math.floor(a * 16), y * 3 + k, 567) * 0.6, sv = v0 + (v1 - v0) * h01(Math.floor(a * 16), y * 3 + k, 568) * 0.6;
          const sc = (u1 - u0) * 0.5;
          const UV = (px, pz) => [su + (px - X0) * sc, sv + (pz - y) * sc];
          const Pt = (px, py, pz) => [px - ox, py, pz - oz];
          const o00 = Pt(X0, low, A0), o10 = Pt(X1, low, B0), o11 = Pt(X1, low, B1), o01 = Pt(X0, low, A1);
          const i00 = Pt(IX0, top, iA0), i10 = Pt(IX1, top, iB0), i11 = Pt(IX1 + jB, top, iB1), i01 = Pt(IX0 + jA, top, iA1);
          const uo00 = UV(X0, A0), uo10 = UV(X1, B0), uo11 = UV(X1, B1), uo01 = UV(X0, A1), ui00 = UV(IX0, iA0), ui10 = UV(IX1, iB0), ui11 = UV(IX1, iB1), ui01 = UV(IX0, iA1);
          quad(i00, i10, i11, i01, [ct, ct, ct, ct], [ui00, ui10, ui11, ui01]);
          // the bevels: north, south, west, east
          quad(o00, o10, i10, i00, [cs, cs, ct, ct], [uo00, uo10, ui10, ui00]);
          quad(i01, i11, o11, o01, [ct, ct, cs, cs], [ui01, ui11, uo11, uo01]);
          quad(o01, o00, i00, i01, [cs, cs, ct, ct], [uo01, uo00, ui00, ui01]);
          quad(i11, i10, o10, o11, [ct, ct, cs, cs], [ui11, ui10, uo10, uo11]);
          stones++;
          a = b;
        }
        x = xe;
      }
    }
  }
  // a kerb of long dressed stones wherever the flags meet the boards: the square reads as laid, not cut out
  const plank = (x, y) => x >= 0 && y >= 0 && x < W && y < H && zone.legend[zone.ground[y][x]] === 'plaza' && !F.has(`${x},${y}`);
  const KW = 0.16, KT = Y0 + 0.05;
  for (const [x, y] of cells) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (!plank(x + dx, y + dy)) continue;
      let X0, X1, Z0, Z1;
      if (dx) { X0 = dx > 0 ? x + 1 - KW : x; X1 = X0 + KW; Z0 = y + 0.01; Z1 = y + 0.99; } else { Z0 = dy > 0 ? y + 1 - KW : y; Z1 = Z0 + KW; X0 = x + 0.01; X1 = x + 0.99; }
      X0 -= ox; X1 -= ox; Z0 -= oz; Z1 -= oz;
      const kc = mul(KERB, 0.9 + h01(x, y, 571 + dx * 3 + dy) * 0.2), ks = mul(kc, 0.8);
      const U = [[u0, v0], [u0 + 0.05, v0], [u0 + 0.05, v0 + 0.2], [u0, v0 + 0.2]];
      quad([X0, KT, Z0], [X1, KT, Z0], [X1, KT, Z1], [X0, KT, Z1], [kc, kc, kc, kc], U);
      quad([X0, Y0, Z0], [X1, Y0, Z0], [X1, KT, Z0], [X0, KT, Z0], [ks, ks, kc, kc], U);
      quad([X0, KT, Z1], [X1, KT, Z1], [X1, Y0, Z1], [X0, Y0, Z1], [kc, kc, ks, ks], U);
      quad([X0, Y0, Z1], [X0, Y0, Z0], [X0, KT, Z0], [X0, KT, Z1], [ks, ks, kc, kc], U);
      quad([X1, KT, Z1], [X1, KT, Z0], [X1, Y0, Z0], [X1, Y0, Z1], [kc, kc, ks, ks], U);
    }
  }
  const g = triGeo(pos, col, uv);
  g.userData.stones = stones;
  return g;
}

/** millyard4: straw trodden into the boards where the carts unload and round the rick (the far and foot views were bare
 *  planks): patches [x, y, r] in world tiles, each a loose scatter of flat strands, thick at the middle and thinning
 *  out, with a few short tufts lifted off the boards. One geometry (in world tiles minus (ox, oz)), drawn with the
 *  flagstones (receives shadows, never casts). */
export const STRAW_PER_TILE = 90;
function yardStraw(patches, ox, oz) {
  const geos = [];
  patches.forEach(([x, y, r], k) => {
    const n = Math.round(STRAW_PER_TILE * Math.PI * r * r);
    geos.push(strands(n, (i) => {
      const a = h01(i, k, 611) * Math.PI * 2, q = h01(i, k, 612) ** 0.8 * r, e = h01(i, k, 613);
      // the patch is ragged: its edge wobbles round the circle, so it never reads as a disc
      const rr = q * (0.75 + 0.25 * Math.sin(a * 3 + k) + 0.15 * Math.sin(a * 7 + k * 2));
      const lift = e < 0.12 ? 0.25 + e * 2 : 0.03, b = a * 1.7 + e * 5;
      return { p: [x - ox + Math.cos(a) * rr, 0.036 + e * 0.008, y - oz + Math.sin(a) * rr], d: unit(Math.cos(b), lift, Math.sin(b)), l: 0.08 + e * 0.16, w: 0.018 };
    }, 700 + k));
    // under the loose strands, a thin trodden mat of straw on the straw texture, its edge ragged like the scatter
    const pos = [], col = [], uv = [], [u0, v0, u1, v1] = atlRect('hay'), SEG = 18, mat = rgb('#a88a52');
    const edge = (a) => r * 0.62 * (0.75 + 0.25 * Math.sin(a * 3 + k) + 0.15 * Math.sin(a * 7 + k * 2)) * (0.85 + 0.3 * h01(Math.round(a * 10), k, 614));
    const at = (a, q) => [x - ox + Math.cos(a) * q, 0.034, y - oz + Math.sin(a) * q];
    const tu = (a, q) => [u0 + (u1 - u0) * (0.5 + 0.45 * Math.cos(a) * q / r), v0 + (v1 - v0) * (0.5 + 0.45 * Math.sin(a) * q / r)];
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2, b = ((i + 1) / SEG) * Math.PI * 2, qa = edge(a), qb = edge(b);
      // wound to face up from above (the two-sided material would light a back face upside down)
      pos.push(...at(0, 0), ...at(b, qb), ...at(a, qa));
      col.push(...mat, ...mul(mat, 0.9), ...mul(mat, 0.9));
      uv.push(...tu(0, 0), ...tu(b, qb), ...tu(a, qa));
    }
    geos.push(triGeo(pos, col, uv));
  });
  return geos.length ? mergeGeometries(geos, false) : null;
}

function yard(p, zone) {
  const g = new THREE.Group();
  const ox = p.x + 0.5, oz = p.y + 0.5;
  for (const [kind, x, y, ry = 0] of p.items || []) {
    if (!YARD_KINDS.includes(kind)) continue;
    const lx = x - ox, lz = y - oz, rr = (ry * Math.PI) / 180;
    const R = (s) => h01(Math.round(x * 8), Math.round(y * 8), 600 + s);
    if (kind === 'sack') {         // a pile: one standing, one leaning on it, sometimes one lying in front
      const s = new THREE.Group(); s.position.set(lx, 0, lz); s.rotation.y = rr; g.add(s);
      yardSack(s, 0, 0, R(10) * 6, 0.98 + R(11) * 0.12, (q) => R(20 + q));
      if (R(12) < 0.75) { const l = yardSack(s, 0.36, 0.08, R(13) * 6, 0.9 + R(14) * 0.1, (q) => R(30 + q)); l.rotation.z = -0.28; l.position.y = 0.06; }
      if (R(15) < 0.5) yardSackLying(s, 0.05, 0.42, 1.4 + R(16), 0.85, (q) => R(40 + q));
      continue;
    }
    if (kind === 'hay') { yardBale(g, lx, lz, rr, R); continue; }
    if (kind === 'haystack') { yardRick(g, lx, lz, R); continue; }
    if (kind === 'roundbale') { yardRoundBale(g, lx, lz, R); continue; }
    const sp = squareProp(kind, lx, lz, rr, 0.03, YARD_LOOK);
    if (kind === 'cart') { sp.children[sp.children.length - 1].removeFromParent(); yardLoad(sp, R); }     // the kit's hay ico out, a straw heap in
    if (kind === 'stall') { for (const c of [...sp.children]) if (c.material && c.material.side === THREE.DoubleSide) c.removeFromParent(); yardAwning(sp, R); }   // the flat cloth out
    g.add(sp);
  }
  // merge per material, keeping the kit's vertex colours (bake keeps only position, normal and uv)
  g.updateMatrixWorld(true);
  const by = new Map();
  g.traverse((c) => {
    if (!c.isMesh) return;
    const geo = (c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone());
    const keep = c.material.vertexColors ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv'];
    for (const n of Object.keys(geo.attributes)) if (!keep.includes(n)) geo.deleteAttribute(n);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    geo.applyMatrix4(c.matrixWorld);
    if (!by.has(c.material)) by.set(c.material, []);
    by.get(c.material).push(geo);
  });
  const out = new THREE.Group(); out.name = 'mr_yard';
  for (const [mat, geos] of by) {
    const m = new THREE.Mesh(mergeGeometries(geos, false), mat);
    m.castShadow = !!mat.vertexColors; m.receiveShadow = true;   // the kit's wood and cloth cast; a lamp glass does not
    out.add(m);
  }
  // the flagstones: their own mesh on the same material, receiving shadows but never casting (a floor 3 cm proud
  // would only shadow itself)
  const fl0 = yardFlags(zone, ox, oz), st = Array.isArray(p.straw) && p.straw.length ? yardStraw(p.straw, ox, oz) : null;
  const fl = fl0 && st ? mergeGeometries([fl0, st], false) : fl0 || st;
  if (fl) fl.userData.stones = fl0 ? fl0.userData.stones : 0;
  if (fl) { const m = new THREE.Mesh(fl, yardMat()); m.name = 'mr_yard_flags'; m.castShadow = false; m.receiveShadow = true; m.userData.stones = fl.userData.stones; out.add(m); }
  out.userData.items = (p.items || []).length;
  return out;
}

/** One code-built prop's group, placed at its tile's centre (null for an id this kit does not know). */
export function millProp(p, zone = null) {
  let g = null, spin = null;
  switch (p.t) {
    case 'mr_wheel': ({ g, spin } = wheel(p)); break;
    // look5: each baked to one mesh per material (the slack chain was 43 meshes, a ledger 10)
    case 'mr_undercroft': g = bake(undercroft(p)); break;
    case 'mr_board': g = bake(board(p)); break;
    case 'mr_chain_down': g = bake(chainDown(p)); break;
    case 'mr_ledger': g = bake(ledger(p)); break;
    case 'mr_pitwheel': ({ g, spin } = pitWheel(p)); break;
    case 'mr_flume': g = flume(p); break;
    case 'mr_yard': g = yard(p, zone); break;
    default: return null;
  }
  const root = new THREE.Group();
  root.position.set(p.x + 0.5, 0, p.y + 0.5);
  root.add(g);
  root.userData.spin = spin;
  if (spin) spin.userData.keeper = !!p.keeper;
  return root;
}
export const MILL_IDS = Object.freeze(['mr_wheel', 'mr_undercroft', 'mr_board', 'mr_chain_down', 'mr_ledger', 'mr_pitwheel', 'mr_flume', 'mr_yard']);

export function buildMill3d(zone, group) {
  if (!zone || !Array.isArray(zone.millProps) || !zone.millProps.length) return null;
  const root = new THREE.Group(); root.name = 'mill';
  const spins = [], lights = [];
  for (const p of zone.millProps) {
    const o = millProp(p, zone); if (!o) continue; root.add(o); if (o.userData.spin) spins.push(o.userData.spin);
    // a prop's own light (the Weir Works: a dark cave, so its wheels are lit from the floor in front): { k, color?, h?, dz? }; a lit wheel also gets the warmer wood (GLOW)
    if (p.lamp) lights.push({ pos: new THREE.Vector3(p.x + 0.5, p.lamp.h || 3.0, p.y + 0.5 + (p.lamp.dz ?? 3)), color: p.lamp.color || '#ffb35c', k: p.lamp.k || 1 });
  }
  const deck = buildDeck(zone);       // look5: the plaza's boards and the catwalks' planks (one draw call)
  if (deck) root.add(deck);
  group.add(root);
  const h = { root, spins, lights, deck, at: null, a: 0, ak: 0 };
  group.userData.mill = h;
  return h;
}

/** The wheels turn slowly with the race (about one turn in 14 s); `now` is the frame clock in ms. A `keeper` wheel turns
 *  2.5 times as fast while `fast` is on (the angle is kept, so the change of speed never jumps). */
export const KEEPER_FAST = 2.5;
export function tickMill3d(group, now, fast = false) {
  const h = group && group.userData && group.userData.mill;
  if (!h) return;
  const t = (now || 0) / 1000;
  const dt = h.at == null ? t : Math.max(0, Math.min(0.25, t - h.at));
  h.at = t;
  h.a += dt * 0.45;
  h.ak += dt * 0.45 * (fast ? KEEPER_FAST : 1);
  for (const s of h.spins) s.rotation.x = -(s.userData.keeper ? h.ak : h.a);
}
