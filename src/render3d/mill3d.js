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
import { woodTex } from './textures.js';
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
  let yard = 0, boards = 0;
  const YG = 0.018, YB = 0.03, GAP = 0.022, END = 0.016;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!isYard(x, y)) continue;
      let xe = x; while (isYard(xe + 1, y)) xe++;
      yard += xe - x + 1;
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
  return { yard, boards, bridges, posts, pos, nrm, uv, col, ind };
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
export const YARD_KINDS = Object.freeze(['cart', 'stall', 'sack', 'crate', 'barrel', 'woodpile', 'planter', 'flowerbox', 'jars', 'hay', 'bench', 'banner']);
const YARD_LOOK = { cloth: ['#8a3426', '#3e5a3a', '#7a3a2e', '#4a5a6a', '#6a3a4a'], planter: '#7a6a58', blooms: ['#e8c040', '#e86a3a', '#f0e0c0', '#c84a5a'] };
function yard(p) {
  const g = new THREE.Group();
  const ox = p.x + 0.5, oz = p.y + 0.5;
  for (const [kind, x, y, ry = 0] of p.items || []) {
    if (!YARD_KINDS.includes(kind)) continue;
    g.add(squareProp(kind, x - ox, y - oz, (ry * Math.PI) / 180, 0.03, YARD_LOOK));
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
  out.userData.items = (p.items || []).length;
  return out;
}

/** One code-built prop's group, placed at its tile's centre (null for an id this kit does not know). */
export function millProp(p) {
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
    case 'mr_yard': g = yard(p); break;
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
    const o = millProp(p); if (!o) continue; root.add(o); if (o.userData.spin) spins.push(o.userData.spin);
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
