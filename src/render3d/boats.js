// Boats and docks, built in code (propfix, 2026-12-17, backlog 175). Every boat used to be a half cylinder laid open side
// down (a barrel lid on the shore) with a plank under it. These are lofted clinker hulls: strakes that lap, a stem and
// stern post, a gunwale, floorboards and benches, so a hero sits IN the boat and not inside a log.
//
//   ferryBoat()              Maren's river ferry: 4.4 m, one mast with the sail furled on its yard, a steering oar
//   oreCart()                Emberpeak's ore cart: an open tub on wheels, the ferry's bench on its floor
//   skiff()                  a 2.8 m rowing boat, two oars shipped
//   sandShip()               Saffron Haven's sand-ship: 12.5 m on ash runners, two furled sails, a gangplank to the east
//   pierPosts(x0, z0, x1, z1, open)   piles and edge beams round a deck (metres; open: sides left clear, of 'nesw')
//
// Every boat: bow toward +z, centred, y = 0 is the ground a hero stands on (the water's face is WATER_Y above it and
// the floorboards clear it, so no water shows inside). ONE mesh, one shared material, coloured by vertex: one draw each.
import * as THREE from '../vendor/three/three.module.min.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';

export const WATER_Y = 0.035;      // zone3d.js: the water plane
export const DECK_Y = 0.13;        // zone3d.js: the top of a bridge or pier plank
const MAT = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.86, side: THREE.DoubleSide, name: 'lr_boat' });
const C = { plank: '#7d5836', plank2: '#6d4b2d', inside: '#5b3f27', floor: '#8c6a44', dark: '#3e2a1a', rail: '#94693c', teal: '#3f7a80', canvas: '#d9cfb6', rope: '#b8a070', red: '#a4472f', iron: '#4a4640' };

/** Collects coloured pieces and welds them into one mesh. */
function bench() {
  const geos = [], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), yAx = new THREE.Vector3(0, 1, 0);
  const add = (geo, color) => {
    const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, c = new THREE.Color(color), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(col, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
    geos.push(g);
  };
  const box = (color, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => add(new THREE.BoxGeometry(w, h, d).applyMatrix4(m4.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one)), color);
  /** a round bar from a to b */
  const bar = (color, a, b, r0, r1 = r0, seg = 6) => {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), l = d.length();
    add(new THREE.CylinderGeometry(r1, r0, l, seg).applyMatrix4(m4.compose(A.addScaledVector(d, 0.5), q.setFromUnitVectors(yAx, d.normalize()), one)), color);
  };
  /** a grid of points [row][col] as a sheet */
  const sheet = (rows, color) => {
    const p = [], ix = [], w = rows[0].length;
    for (const r of rows) for (const v of r) p.push(...v);
    for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i + 1 < w; i++) { const a = j * w + i; ix.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix);
    const f = g.toNonIndexed(); f.computeVertexNormals(); add(f, color);
  };
  const mesh = (name) => { const m = new THREE.Mesh(mergeGeometries(geos), MAT); m.name = name; m.castShadow = true; m.receiveShadow = true; return m; };
  return { add, box, bar, sheet, mesh };
}

/**
 * A lapstrake hull. H: half length; B: half beam at the rail; keel, rail: y at midships; rise: how much the rail lifts at
 * the ends; strakes; colors per strake (bottom to top). Returns { half(t, y): inner half width, railY(t) }, t from -1 (stern) to 1 (bow).
 */
function hull(b, { H, B, keel, rail, rise, strakes = 4, colors, full = 0.5, thick = 0.035, posts = 0.22 }) {
  const N = 16, T = Array.from({ length: N + 1 }, (_, i) => -1 + (2 * i) / N);
  const beam = (t) => B * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 2.6)), full) + 0.03;
  const railY = (t) => rail + rise * Math.pow(Math.abs(t), 2.4), keelY = (t) => keel + (rail - keel) * 0.55 * Math.pow(Math.abs(t), 5);
  // the section: s 0 at the keel to 1 at the rail, round in the bilge and near upright above it
  const wide = (s) => Math.sin(Math.min(1, s * 1.08) * Math.PI / 2) ** 0.8;
  const at = (t, s, out) => [beam(t) * wide(s) + (s > 0 ? out : 0), keelY(t) + (railY(t) - keelY(t)) * s, t * H];
  for (const sx of [-1, 1]) {
    for (let k = 0; k < strakes; k++) {
      // each strake's lower edge stands proud of the one below: that lap is the line that draws the hull's shape
      const s0 = k / strakes, s1 = (k + 1) / strakes, lap = k ? 0.022 : 0;
      b.sheet([T.map((t) => { const p = at(t, s0, lap); return [p[0] * sx, p[1] - (k ? 0.012 : 0), p[2]]; }), T.map((t) => { const p = at(t, s1, 0); return [p[0] * sx, p[1], p[2]]; })], colors[k % colors.length]);
      if (k) b.sheet([T.map((t) => { const p = at(t, s0, lap); return [p[0] * sx, p[1] - 0.012, p[2]]; }), T.map((t) => { const p = at(t, s0, 0); return [p[0] * sx, p[1], p[2]]; })], C.dark);
    }
    b.sheet([0.1, 0.4, 0.7, 1].map((s) => T.map((t) => { const p = at(t, s, 0); return [Math.max(0.005, p[0] - thick) * sx, p[1], p[2]]; })), C.inside);
    // the gunwale: a capping rail, inside edge to outside edge
    const rim = (o, dy) => T.map((t) => { const p = at(t, 1, 0); return [(Math.max(0.01, p[0] + o)) * sx, p[1] + dy, p[2]]; });
    b.sheet([rim(-0.05, -0.02), rim(-0.05, 0.03), rim(0.035, 0.03), rim(0.035, -0.04)], C.rail);
  }
  for (const e of [-1, 1]) {   // stem and stern posts, following the hull's end up past the rail
    const z = e * H, y0 = keelY(e) - 0.02, y1 = railY(e) + posts;
    b.box(C.dark, 0.07, y1 - y0, 0.1, 0, (y0 + y1) / 2, z + e * 0.04, e * 0.1);
  }
  b.box(C.dark, 0.08, 0.08, H * 1.25, 0, keel, 0);
  const half = (t, y) => { const s = Math.max(0, Math.min(1, (y - keelY(t)) / (railY(t) - keelY(t)))); return Math.max(0, beam(t) * wide(s) - thick); };
  return { half, railY };
}

/** Floorboards at height y: planks along the boat, each cut to the hull. */
function floor(b, h, H, y, n, colors) {
  // the bottom under them, cut to the hull to its ends: no water or sand shows between the boards
  const T = Array.from({ length: 25 }, (_, i) => -0.97 + i * 1.94 / 24);
  b.sheet([-1, 1].map((sx) => T.map((t) => [sx * (h.half(t, y - 0.02) + 0.02), y - 0.02, t * H])), C.inside);
  const w = h.half(0, y) * 2 / n;
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * w - h.half(0, y), edge = Math.abs(x) + w / 2;
    let t = 0; while (t < 0.96 && h.half(t, y) > edge - 0.02) t += 0.02;
    if (t > 0.1) b.box(colors[i % colors.length], w * 0.94, 0.025, t * H * 2, x, y - 0.0125, 0);
  }
}
const thwart = (b, h, H, z, y, d = 0.24) => b.box(C.floor, h.half(z / H, y) * 2 + 0.02, 0.045, d, 0, y - 0.0225, z);

/** A furled sail on its yard: a lumpy roll of canvas with ties. */
function furled(b, a, c, r, color) {
  const A = new THREE.Vector3(...a), D = new THREE.Vector3(...c).sub(A), n = 7, at = (t) => A.clone().addScaledVector(D, t).toArray();
  b.bar(C.dark, at(-0.04), at(1.04), 0.032, 0.032);
  for (let i = 0; i < n; i++) {
    const t0 = 0.05 + (i / n) * 0.9, t1 = 0.05 + ((i + 1) / n) * 0.9, k = 1 - Math.abs((i + 0.5) / n - 0.5) * 0.7, p0 = at(t0), p1 = at(t1);
    p0[1] -= r * k * 0.9; p1[1] -= r * k * 0.9;
    b.bar(color, p0, p1, r * k * (i % 2 ? 1 : 0.92), r * k * (i % 2 ? 0.92 : 1), 8);
    if (i) { const q0 = at(t0 - 0.006), q1 = at(t0 + 0.006); q0[1] -= r * k * 0.9; q1[1] -= r * k * 0.9; b.bar(C.rope, q0, q1, r * k * 1.06, r * k * 1.06, 8); }
  }
}

let ferryGeo = null, skiffGeo = null;
export const SEAT_Y = 0.43;        // the rider's bench (actors.js seats a rider with the chair sit, feet at 0)
export function ferryBoat() {
  if (!ferryGeo) {
    const b = bench(), H = 2.1;
    const h = hull(b, { H, B: 0.84, keel: -0.3, rail: 0.5, rise: 0.34, strakes: 4, colors: [C.plank2, C.plank, C.plank2, C.teal], posts: 0.2 });
    floor(b, h, H, 0.075, 7, [C.floor, C.plank]);
    thwart(b, h, H, -0.12, SEAT_Y, 0.34); thwart(b, h, H, -1.2, 0.42); thwart(b, h, H, 1.0, 0.42, 0.3);
    // the mast steps through the bow bench, its sail furled on the yard
    const top = 2.55; b.bar(C.dark, [0, 0.07, 1.0], [0, top, 1.0], 0.05, 0.035, 7);
    furled(b, [-0.95, 1.98, 1.06], [0.95, 2.12, 1.06], 0.085, C.canvas);
    b.sheet([[[0, top - 0.03, 0.98], [0, top - 0.1, 0.62]], [[0, top - 0.2, 0.98], [0, top - 0.13, 0.62]]], C.red);
    for (const sx of [-1, 1]) b.bar(C.rope, [sx * h.half(0.2, 0.5), 0.53, 0.42], [0, 2.3, 1.0], 0.01, 0.01, 4);
    b.bar(C.rope, [0, h.railY(1) + 0.12, H], [0, 2.35, 1.0], 0.01, 0.01, 4);
    // the steering oar over the stern quarter, a coil of rope and a crate forward
    b.bar(C.rail, [0.5, 0.95, -1.35], [0.82, -0.12, -2.45], 0.028, 0.028); b.box(C.plank, 0.04, 0.5, 0.2, 0.8, -0.05, -2.4, 0.75, 0, 0.25);
    b.add(new THREE.TorusGeometry(0.13, 0.04, 5, 12).rotateX(Math.PI / 2).translate(0.2, 0.12, -0.75), C.rope);
    b.add(new THREE.TorusGeometry(0.1, 0.035, 5, 12).rotateX(Math.PI / 2).translate(0.2, 0.17, -0.75), C.rope);
    ferryGeo = b.mesh('ferry').geometry;
  }
  return named(ferryGeo, 'ferry');
}
/** The ore cart: an open tub of planks and iron on four wheels, 1.9 m long, CART_FLOOR over the rails; the bench is the ferry's. */
export const CART_FLOOR = 0.3;
let cartGeo = null;
export function oreCart() {
  if (!cartGeo) {
    const b = bench(), F = CART_FLOOR, W = 0.56, L = 0.86, top = F + 0.6, flare = 0.09, iron = '#4b4a4e', dark = '#2f2d30';
    b.box(C.dark, W * 2 + 0.06, 0.06, L * 2 + 0.06, 0, F - 0.035, 0);
    for (let i = 0; i < 5; i++) b.box(i % 2 ? C.floor : C.plank, W * 0.38, 0.02, L * 2, (i - 2) * W * 0.4, F - 0.004, 0);
    // the walls: three planks a side, leaning out a little, with a gap of shadow between them
    const h = (top - F) / 3;
    for (let k = 0; k < 3; k++) {
      const y = F + h * (k + 0.5), o = flare * (k + 0.5) / 3, c = [C.plank2, C.plank, C.plank2][k];
      for (const s of [-1, 1]) {
        b.box(c, 0.05, h * 0.95, (L + o) * 2 + 0.04, s * (W + o + 0.02), y, 0, 0, 0, -s * 0.15);
        b.box(c, (W + o) * 2 + 0.04, h * 0.95, 0.05, 0, y, s * (L + o + 0.02), s * 0.15);
      }
    }
    const RW = W + flare + 0.03, RL = L + flare + 0.03;
    for (const s of [-1, 1]) {       // the rim: four bars, open in the middle
      b.box(iron, 0.09, 0.05, RL * 2 + 0.09, s * RW, top, 0); b.box(iron, RW * 2 + 0.09, 0.05, 0.09, 0, top, s * RL);
      for (const z of [-0.55, 0.55]) b.box(iron, 0.03, top - F + 0.08, 0.09, s * (W + flare / 2 + 0.055), (top + F) / 2 - 0.02, z, 0, 0, -s * 0.15);
      for (const x of [-0.42, 0.42]) b.box(iron, 0.09, top - F + 0.08, 0.03, x, (top + F) / 2 - 0.02, s * (L + flare / 2 + 0.055), s * 0.15);
      b.bar(dark, [-W - 0.12, 0.23, s * 0.52], [W + 0.12, 0.23, s * 0.52], 0.035, 0.035);
      b.box(dark, 0.1, 0.1, L * 2 + 0.3, s * 0.3, F - 0.11, 0);
      for (const z of [-0.52, 0.52]) {   // a spoked wheel: tyre, hub, spokes
        const x = s * (W + 0.1);
        b.add(new THREE.TorusGeometry(0.2, 0.035, 6, 16).rotateY(Math.PI / 2).translate(x, 0.235, z), dark);
        b.bar(iron, [x - 0.05, 0.235, z], [x + 0.05, 0.235, z], 0.06, 0.06, 8);
        for (let i = 0; i < 4; i++) b.box(iron, 0.03, 0.4, 0.03, x, 0.235, z, i * Math.PI / 4);
      }
      b.bar(iron, [0, F - 0.1, s * L], [0, F - 0.1, s * (L + 0.3)], 0.035, 0.035);     // couplings
    }
    b.box(C.floor, W * 2 + 0.05, 0.045, 0.34, 0, F + SEAT_Y - 0.0225, -0.12);
    b.bar(iron, [RW, top, RL], [RW, top + 0.34, RL], 0.018, 0.018); b.box('#ffd890', 0.09, 0.12, 0.09, RW, top + 0.36, RL); b.box(iron, 0.12, 0.03, 0.12, RW, top + 0.435, RL);   // a lamp on the front corner
    cartGeo = b.mesh('ore_cart').geometry;
  }
  return named(cartGeo, 'ore_cart');
}
export function skiff() {
  if (!skiffGeo) {
    const b = bench(), H = 1.4;
    const h = hull(b, { H, B: 0.56, keel: -0.2, rail: 0.36, rise: 0.2, strakes: 3, colors: [C.plank2, C.plank, C.red], posts: 0.1, thick: 0.03 });
    floor(b, h, H, 0.07, 5, [C.plank, C.floor]);
    thwart(b, h, H, 0.05, 0.3); thwart(b, h, H, -0.85, 0.3); thwart(b, h, H, 0.85, 0.32, 0.2);
    for (const sx of [-1, 1]) { b.bar(C.rail, [sx * 0.16, 0.335, -1.0], [sx * 0.22, 0.36, 0.95], 0.02, 0.02); b.box(C.plank, 0.11, 0.02, 0.4, sx * 0.235, 0.37, 1.1); }
    skiffGeo = b.mesh('skiff').geometry;
  }
  return named(skiffGeo, 'skiff');
}
const named = (geo, name) => { const m = new THREE.Mesh(geo, MAT); m.name = name; m.castShadow = true; m.receiveShadow = true; return m; };

/** Piles and edge beams round a deck whose planks are already drawn (zone overlays). */
export function pierPosts(x0, z0, x1, z1, open = '') {
  const b = bench(), top = DECK_Y, up = 0.62;
  const side = { n: [[x0, z0], [x1, z0]], s: [[x0, z1], [x1, z1]], w: [[x0, z0], [x0, z1]], e: [[x1, z0], [x1, z1]] }, done = new Set();
  for (const [k, [a, c]] of Object.entries(side)) {
    if (open.includes(k)) continue;
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]), n = Math.max(1, Math.round(len / 2)), along = a[1] === c[1];
    b.box(C.dark, along ? len : 0.12, 0.16, along ? 0.12 : len, (a[0] + c[0]) / 2, top - 0.085, (a[1] + c[1]) / 2);
    for (let i = 0; i <= n; i++) {
      const x = a[0] + (c[0] - a[0]) * i / n, z = a[1] + (c[1] - a[1]) * i / n, id = `${x.toFixed(2)},${z.toFixed(2)}`;
      if (done.has(id)) continue;
      done.add(id);
      // the piles stand at the deck's edge; every other one is a mooring post, tall enough to see, with a turn of rope
      const tall = i % 2 === 0, y1 = tall ? up : top + 0.05;
      b.bar(i % 2 ? C.plank2 : C.dark, [x, -0.5, z], [x, y1, z], 0.085, 0.075, 7);
      if (tall) { b.bar(C.rope, [x, up - 0.2, z], [x, up - 0.11, z], 0.1, 0.1, 8); b.bar(C.rail, [x, up, z], [x, up + 0.03, z], 0.09, 0.07, 7); }
    }
  }
  return b.mesh('pier_posts');
}

export function sandShip() {
  const b = bench(), H = 6.0;
  // she stands on two runners, her keel a hand clear of the sand
  const h = hull(b, { H, B: 1.95, keel: 0.35, rail: 1.95, rise: 0.95, strakes: 6, colors: [C.plank2, C.plank, C.plank2, C.plank, C.plank2, '#c08a3a'], full: 0.45, thick: 0.08, posts: 0.7 });
  floor(b, h, H, 1.25, 11, [C.floor, C.plank]);
  for (const sx of [-1, 1]) {
    b.box(C.dark, 0.2, 0.16, 8.4, sx * 1.15, 0.1, 0); b.box(C.dark, 0.2, 0.16, 1.5, sx * 1.15, 0.36, 4.85, -0.38);
    for (const z of [-3, -1, 1, 3]) b.bar(C.dark, [sx * 1.15, 0.1, z], [sx * 0.95, 0.85, z], 0.08, 0.08);
  }
  for (const [z, top, w] of [[1.7, 7.2, 2.3], [-2.4, 5.8, 1.8]]) {
    b.bar(C.dark, [0, 1.2, z], [0, top, z], 0.13, 0.08, 8);
    furled(b, [-w, top - 1.35, z + 0.12], [w, top - 0.75, z + 0.12], 0.2, '#e6b45a');
    b.sheet([[[0, top - 0.05, z], [0, top - 0.25, z - 1.1]], [[0, top - 0.5, z], [0, top - 0.32, z - 1.1]]], C.red);
    for (const sx of [-1, 1]) for (const dz of [-0.7, 0.7]) b.bar(C.rope, [sx * (h.half((z + dz) / H, 1.95) + 0.06), 2.0, z + dz], [0, top - 0.5, z], 0.018, 0.018, 4);
  }
  b.bar(C.rope, [0, h.railY(1) + 0.5, H], [0, 6.7, 1.7], 0.018, 0.018, 4);
  // cargo amidships and the tiller aft
  b.box(C.plank, 0.8, 0.6, 0.8, -0.7, 1.55, -0.4, 0, 0.2); b.box(C.plank2, 0.6, 0.5, 0.7, -0.6, 1.5, 0.5, 0, -0.15); b.box(C.canvas, 0.7, 0.35, 0.5, 0.1, 1.42, -0.9, 0, 0.5);
  b.bar(C.rail, [0, 2.1, -4.4], [0, 2.5, -6.1], 0.05, 0.06); b.box(C.dark, 0.1, 2.0, 0.6, 0, 1.2, -6.3);
  // the gangplank: from the pier's end (east, +x when her bow points south) up over the rail, with cleats
  const A = [3.7, 0.04], B = [1.9, 2.0], len = Math.hypot(A[0] - B[0], B[1] - A[1]), slope = Math.atan2(B[1] - A[1], B[0] - A[0]);
  b.box(C.floor, len, 0.06, 1.0, (A[0] + B[0]) / 2, (A[1] + B[1]) / 2, 0, 0, 0, slope - Math.PI);
  for (let i = 1; i < 7; i++) b.box(C.dark, 0.05, 0.05, 0.96, A[0] + (B[0] - A[0]) * i / 7, A[1] + (B[1] - A[1]) * i / 7 + 0.05, 0, 0, 0, slope - Math.PI);
  return b.mesh('sand_ship');
}
