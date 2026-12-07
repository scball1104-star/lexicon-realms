// The Barrow's floor (look5, 2026-12-02; the look rescore of 2026-12-01, Top 10 item 9): the first dungeon's floor was
// one even run of cobbles and its corridors empty dark. Called once per zone from dungeon3d.js dressPlace, for the
// Wethers' Barrow and the Barrow Deep only (isBarrowFloor); every other dungeon draws exactly as before.
//
//   dressBarrowFloor(zone, plan) -> { group, glows } | null
//        group   the floor sheet, the flagstones, the puddles and the small props (four draw calls, added to the zone group)
//        glows   additive quads for the votive candles (their flames and the warm pool under each): dungeon3d.js folds
//                them into its one floor-glow mesh, so they cost no draw call of their own
//
// What it adds, every piece placed by hashXY or value noise of its cell (the same barrow always looks the same):
//   packed earth   broad patches (cells about 4.5 tiles, more of it at the wall foot) of trodden earth over the cobbles,
//                  so the floor reads as old flagstones with earth between, not one texture
//   worn paths     a paler, dustier band along the ways people walk: from the arrival to the door out, the lantern, the
//                  chests and the word door's face (breadth-first paths over the floor)
//   wall grime     a dark band at the foot of every wall
//   damp           darker ground in the low, wet spots, with a glossy puddle here and there
//   cracks         thin dark cracks through the flagstones (never on the earth)
//   scatter        bones, mortar chips, broken flagstones, low rubble heaps at the wall foot (one vertex-coloured mesh)
//   votive candles little clusters of stubs at the wall foot, each with a flame and a dim warm pool (no real light: phones
//                  get 2 lights), spaced at least 4 tiles apart so the corridors are no longer one long dark
// Nothing lands on the doors, the lantern, the arrival, the chests, the word door or a cell the plan already dressed.
//
// barrowfloor (2026-12-07, lookscore50 item 9, backlog 46): the floor still read as one cobble at one scale. Added:
//   flagstones     big laid slabs (0.6 to 1.4 tiles, about 6x a cobble) with seams, in one opaque mesh under the sheet
//                  (its own draw call, a canvas-made 256 px slab atlas): a worn centre walk along every path (paler,
//                  smoother slabs) and broad flagged patches in the room middles (flagField), never at the wall foot;
//                  a slab here and there is missing, so the cobble shows through as a gap
//   rubble skirt   a line of fallen chips along the foot of the back and side walls (in the scatter mesh, no new call)
//   the earth thins on the walk and over the flagged patches (stone there, earth between)
import * as THREE from '../vendor/three/three.module.min.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { softDot, canvasTex, seeded } from './textures.js';
import { cells, hashXY } from '../render/dungeon_plan.js';
import { floorSheet, sheetMat, sheetMesh, fbm, smooth, wallDistance } from './cave3d.js';

export const BARROW_FLOOR = Object.freeze(new Set(['barrow', 'barrow_deep']));
export const isBarrowFloor = (zone) => !!zone && zone.kind === 'dungeon' && BARROW_FLOOR.has(String(zone.id || '').split('#')[0]);

let MATS = null;
function mats() {
  if (MATS) return MATS;
  MATS = {
    sheet: sheetMat('bw_floor'),
    // soft edged (the dot's alpha) and not quite black: a hard black oval read as a hole in the floor
    puddle: new THREE.MeshStandardMaterial({ color: '#262a28', map: softDot(), roughness: 0.06, metalness: 0.35, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6, name: 'bw_puddle' }),
    props: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, name: 'bw_scatter' }),
    // opaque, just over the cobble and under the sheet (y 0.012 against the sheet's 0.02), so the earth, grime and damp
    // still lie over the slabs
    flags: new THREE.MeshLambertMaterial({ map: slabAtlas(), vertexColors: true, polygonOffset: true, polygonOffsetFactor: -0.5, polygonOffsetUnits: -2, name: 'bw_flags' }),
  };
  return MATS;
}

/** The flagstone atlas: four slab faces (2 x 2, 128 px each), grey around sRGB 165, tinted by the vertex colour.
 *  Each face: mottled stone, a dark bevel at its edge (the seam's shadow), pits, a scuffed lighter patch, and on two of
 *  them a crack. Drawn with fills and strokes only (no pixel reads), seeded, so every load paints the same. */
export function slabAtlas() {
  return canvasTex(256, 256, (g) => {
    const { R, r } = seeded(46046);
    for (let v = 0; v < 4; v++) {
      const ox = (v % 2) * 128, oy = (v >> 1) * 128;
      g.save(); g.beginPath(); g.rect(ox, oy, 128, 128); g.clip();
      const base = 150 + v * 9;
      g.fillStyle = `rgb(${base},${base - 4},${base - 10})`; g.fillRect(ox, oy, 128, 128);
      for (let i = 0; i < 70; i++) {   // broad mottling
        const x = ox + R(0, 128), y = oy + R(0, 128), rr = R(8, 26), k = R(-26, 22);
        g.fillStyle = `rgba(${k > 0 ? '255,248,232' : '30,24,18'},${Math.abs(k) / 255 * 1.4})`;
        g.beginPath(); g.ellipse(x, y, rr, rr * R(0.5, 1), R(0, 3.14), 0, 6.28); g.fill();
      }
      for (let i = 0; i < 900; i++) {  // grain
        const k = r() < 0.5; g.fillStyle = k ? 'rgba(255,250,236,0.16)' : 'rgba(20,16,12,0.2)';
        g.fillRect(ox + R(0, 128), oy + R(0, 128), R(1, 2.4), R(1, 2.4));
      }
      for (let i = 0; i < 9; i++) {    // pits: a dark hollow with a lit lower lip
        const x = ox + R(10, 118), y = oy + R(10, 118), rr = R(1.5, 4);
        g.fillStyle = 'rgba(28,22,16,0.55)'; g.beginPath(); g.ellipse(x, y, rr, rr * 0.8, 0, 0, 6.28); g.fill();
        g.fillStyle = 'rgba(255,245,225,0.25)'; g.beginPath(); g.ellipse(x + 0.6, y + rr * 0.7, rr * 0.8, rr * 0.35, 0, 0, 6.28); g.fill();
      }
      if (v === 1 || v === 2) {        // a crack across the slab
        let x = ox + R(4, 30), y = oy + R(20, 108);
        g.strokeStyle = 'rgba(22,17,12,0.8)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y);
        for (let i = 0; i < 7; i++) { x += R(10, 18); y += R(-12, 12); g.lineTo(x, y); }
        g.stroke();
      }
      // the bevel: four dark bands fading inward, darker on the top and left (the seam's own shadow)
      for (let i = 0; i < 9; i++) {
        const a = 0.42 * (1 - i / 9) ** 1.6;
        g.strokeStyle = `rgba(24,18,13,${a})`; g.lineWidth = 1.2;
        g.strokeRect(ox + i + 0.5, oy + i + 0.5, 127 - 2 * i, 127 - 2 * i);
      }
      g.fillStyle = 'rgba(255,246,228,0.14)'; g.fillRect(ox + 9, oy + 117, 110, 2); g.fillRect(ox + 117, oy + 9, 2, 110);   // lit lower and right lip
      g.restore();
    }
  });
}

// colours (linear, as vertex colours are)
const EARTH = [0.15, 0.105, 0.07], EARTH2 = [0.2, 0.15, 0.1], DUST = [0.34, 0.28, 0.21], GRIME = [0.02, 0.016, 0.013], DAMP = [0.035, 0.03, 0.026];
const BONE = [0.56, 0.51, 0.4], STONE = [0.16, 0.145, 0.13], SLAB = [0.15, 0.14, 0.125], WAX = [0.72, 0.64, 0.46], CRACK = [0.045, 0.034, 0.026];

/** a over b, colours straight (not premultiplied) */
function over(c, a, c2, a2) {
  const A = a2 + a * (1 - a2);
  if (A < 1e-4) return [c, 0];
  return [[0, 1, 2].map((i) => (c2[i] * a2 + c[i] * a * (1 - a2)) / A), A];
}
const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];

/** The ways people walk: breadth-first paths (8 ways) over the floor from the arrival to each place worth going.
 *  Returns a Set of 'x,y' cells. */
export function barrowPaths(zone) {
  const { W, H, floor } = cells(zone);
  const start = zone.arrival || ((zone.joins || [])[0] && [zone.joins[0].x, zone.joins[0].y - 1]);
  const out = new Set();
  if (!start || !floor(start[0], start[1])) return out;
  const prev = new Int32Array(W * H).fill(-2);
  const q = [start[1] * W + start[0]]; prev[q[0]] = -1;
  const ok = (x, y) => floor(x, y);
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!ok(nx, ny) || prev[ny * W + nx] !== -2) continue;
      if (dx && dy && (!ok(x + dx, y) || !ok(x, y + dy))) continue;      // never cut a wall corner
      prev[ny * W + nx] = i; q.push(ny * W + nx);
    }
  }
  const goals = [];
  for (const j of zone.joins || []) goals.push([j.x + Math.floor((j.w || 1) / 2), j.y + Math.floor((j.h || 1) / 2)]);
  for (const l of zone.lanterns || []) goals.push([l.x, l.y]);
  const dg = zone.dungeon || {};
  for (const c of dg.chests || []) goals.push([c.x, c.y]);
  for (const w of dg.wordDoors || []) { if (w.face) goals.push([w.face.x, w.face.y]); if (w.chest) goals.push([w.chest.x, w.chest.y]); }
  for (const [gx, gy] of goals) {
    // the nearest reached floor cell to the goal (a door or chest cell may itself be solid)
    let best = -1, bd = 1e9;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const x = gx + i, y = gy + j;
      if (x < 0 || y < 0 || x >= W || y >= H || prev[y * W + x] === -2) continue;
      const d = i * i + j * j; if (d < bd) { bd = d; best = y * W + x; }
    }
    for (let i = best; i >= 0; i = prev[i]) out.add(`${i % W},${(i / W) | 0}`);
  }
  return out;
}

/** The Barrow floor's colour at a vertex: packed earth, worn paths, damp, wall grime (over the cobbles). */
export function barrowFloorColour(x, z, d, worn) {
  const e = smooth(0.5, 0.62, fbm(x / 4.5, z / 4.5, 211) + 0.14 * (1 - smooth(0, 1.6, d)));
  const w = worn(x, z);
  // barrowfloor: the earth thins on the walk (it is laid with flagstones there)
  let c = mix(EARTH, EARTH2, fbm(x * 0.9 + 7, z * 0.9, 213)), a = 0.74 * e * (1 - 0.75 * w) * (1 - 0.6 * flagField(x, z, d));
  if (w > 0) [c, a] = over(c, a, mix(DUST, EARTH2, e * 0.6), w * (0.26 + 0.18 * e));
  const damp = smooth(0.6, 0.74, fbm(x / 6 + 40, z / 6, 223));
  if (damp > 0) [c, a] = over(c, a, DAMP, damp * 0.5);
  const k = 1 - smooth(0, 1.25, d);
  if (k > 0) [c, a] = over(c, a, GRIME, k * 0.62);
  return [c[0], c[1], c[2], a];
}
/** Is (x, z) on packed earth (the cracks keep to the flagstones)? */
const earthAt = (x, z, d) => fbm(x / 4.5, z / 4.5, 211) + 0.14 * (1 - smooth(0, 1.6, d)) > 0.47;
const wetAt = (x, z) => fbm(x / 6 + 40, z / 6, 223) > 0.7;

const M4 = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));
// unit shapes, made once (non-indexed, position and normal only); each piece is a clone scaled by its matrix
const PROTO = new Map();
const MAKE = {
  oct: () => new THREE.OctahedronGeometry(1, 0), dod: () => new THREE.DodecahedronGeometry(1, 0), box: () => new THREE.BoxGeometry(1, 1, 1),
  shaft: () => new THREE.CylinderGeometry(1, 0.88, 1, 4, 1, true), cyl6: () => new THREE.CylinderGeometry(1, 1.1, 1, 6), cyl8: () => new THREE.CylinderGeometry(1, 1.19, 1, 8),
};
function proto(k) {
  if (!PROTO.has(k)) { const g0 = MAKE[k](), g = g0.index ? g0.toNonIndexed() : g0; for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal') g.deleteAttribute(n); PROTO.set(k, g); }
  return PROTO.get(k);
}
/** a unit shape, placed (and sized) by m4 and painted one colour: its triangles go straight into the scatter's arrays
 *  (no geometry per piece: the Barrow has about 1,500 pieces, and their garbage cost a hitch after the load) */
const _v = new THREE.Vector3(), _n = new THREE.Matrix3();
function painted(k, m4, col, A) {
  const g = proto(k), P = g.attributes.position.array, N = g.attributes.normal.array;
  _n.getNormalMatrix(m4);
  for (let i = 0; i < P.length; i += 3) {
    _v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(m4); A.pos.push(_v.x, _v.y, _v.z);
    _v.set(N[i], N[i + 1], N[i + 2]).applyMatrix3(_n).normalize(); A.nrm.push(_v.x, _v.y, _v.z);
    A.col.push(col[0], col[1], col[2]);
  }
}
const shade = (col, k) => [col[0] * k, col[1] * k, col[2] * k];

/** How much the room middles are flagged at (x, z), d tiles from a wall: 0 at the wall foot and in the cobble gaps
 *  between patches (cells about 3.4 tiles), 1 in a patch. The sheet thins its earth by it; the slabs are laid by it. */
export const flagField = (x, z, d) => smooth(0.3, 0.42, fbm(x / 3.4 + 9, z / 3.4, 411)) * smooth(0.9, 1.5, d);
const FLAG = [0.37, 0.32, 0.26], FLAG_WORN = [0.5, 0.44, 0.36];
/** The flagstones: slabs laid in courses across the whole map (rows 0.62 to 1.02 tiles deep, slabs 0.7 to 1.45 wide,
 *  each course offset), kept where the floor wants stone: the worn walk (worn > 0.42) and broad patches in the room
 *  middles (flagField: at least 0.9 tiles from a wall, ragged at its edge). A slab is laid only when its corners and
 *  centre are open floor; about 1 in 12 is missing. Returns the mesh arrays { pos, uv, col, ind, n, walk }.
 *  ctx: { floor(x, y), dist(px, pz), worn(px, pz), skip(x, y) } */
export function barrowFlagstones(zone, { floor, dist, worn, skip = () => false }) {
  const { W, H } = cells(zone);
  const out = { pos: [], uv: [], col: [], ind: [], n: 0, walk: 0 };
  const open = (px, pz) => { const x = Math.floor(px), y = Math.floor(pz); return floor(x, y) && !skip(x, y); };
  let z = 0;
  for (let row = 0; z < H; row++) {
    const h = 0.62 + hashXY(row, 0, 401) * 0.4;
    let x = -hashXY(row, 1, 402) * 0.9;
    for (let k = 0; x < W; k++) {
      const w = 0.7 + hashXY(row, k, 403) * 0.75;
      const x0 = x, x1 = x + w, z0 = z, z1 = z + h;
      x = x1;
      const s = 0.012 + hashXY(k, row, 404) * 0.014;                     // half the seam
      const ax = x0 + s, bx = x1 - s, az = z0 + s, bz = z1 - s, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const e = 0.05;                                                     // the corners' jitter reaches this far out
      if (!open(ax - e, az - e) || !open(bx + e, az - e) || !open(ax - e, bz + e) || !open(bx + e, bz + e) || !open(cx, cz)) continue;
      const d = dist(cx, cz);
      if (d < 0.5) continue;
      const wn = Math.max(worn(cx, cz), worn(ax, az) * 0.9, worn(bx, bz) * 0.9);
      const walk = wn > 0.42;
      // the room patches: a ragged edge (slabs thin out over the last stretch of the field); the earth thins over them
      const patch = hashXY(k, row, 412) < flagField(cx, cz, d);
      if (!walk && !patch) continue;
      if (hashXY(row, k, 405) < (walk ? 0.05 + 0.25 * (1 - smooth(0.42, 0.7, wn)) : 0.1)) continue;   // a missing slab: the cobble shows
      // the corners, a little out of true
      const j = (i) => (hashXY(row * 7 + i, k, 406) - 0.5) * 0.1;
      const P = [[ax + j(0), az + j(1)], [bx + j(2), az + j(3)], [bx + j(4), bz + j(5)], [ax + j(6), bz + j(7)]];
      const y = 0.012 + hashXY(k, row, 407) * 0.003;
      // the face: one of four atlas faces, in one of four turns
      const f = Math.floor(hashXY(row, k, 408) * 4) % 4, u0 = (f % 2) * 0.5, v0 = (f >> 1) * 0.5;
      const UV = [[u0, v0], [u0 + 0.5, v0], [u0 + 0.5, v0 + 0.5], [u0, v0 + 0.5]];
      const turn = Math.floor(hashXY(k, row, 409) * 4) % 4;
      const tone = 0.8 + hashXY(row, k, 410) * 0.34 - (hashXY(k, row, 411) < 0.08 ? 0.22 : 0);
      const c = walk ? mix(FLAG, FLAG_WORN, smooth(0.42, 0.9, wn)) : FLAG;
      const v = out.pos.length / 3;
      for (let i = 0; i < 4; i++) {
        out.pos.push(P[i][0], y, P[i][1]);
        out.uv.push(...UV[(i + turn) % 4]);
        out.col.push(c[0] * tone, c[1] * tone, c[2] * tone);
      }
      out.ind.push(v, v + 3, v + 1, v + 1, v + 3, v + 2);
      out.n++; if (walk) out.walk++;
    }
    z += h;
  }
  return out;
}

export function dressBarrowFloor(zone, plan) {
  if (!isBarrowFloor(zone)) return null;
  const M = mats();
  const { W, H, solid, floor } = cells(zone);
  const key = (x, y) => `${x},${y}`;
  const keep = new Set();
  const near = (x, y, r) => { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) keep.add(key(x + i, y + j)); };
  for (const j of zone.joins || []) for (let i = 0; i < (j.w || 1); i++) for (let k = 0; k < (j.h || 1); k++) near(j.x + i, j.y + k, 2);
  for (const l of zone.lanterns || []) { near(l.x, l.y, 1); if (l.post) near(l.post[0], l.post[1], 1); }
  if (zone.arrival) near(zone.arrival[0], zone.arrival[1], 1);
  const dg = zone.dungeon || {};
  for (const c of dg.chests || []) near(c.x, c.y, 1);
  for (const w of dg.wordDoors || []) { for (const [x, y] of w.cells || []) near(x, y, 1); for (const [x, y] of w.stones || []) near(x, y, 1); if (w.chest) near(w.chest.x, w.chest.y, 1); }
  for (const p of (plan && plan.props) || []) keep.add(key(p.x, p.y + (p.face === 's' ? 1 : 0)));
  const free = (x, y) => floor(x, y) && !keep.has(key(x, y));
  // no slab under the lantern post, the word door's stones or a prop the plan placed (they stand on the cobble)
  const flagSkip = new Set();
  for (const l of zone.lanterns || []) { flagSkip.add(key(l.x, l.y)); if (l.post) flagSkip.add(key(l.post[0], l.post[1])); }
  for (const w of dg.wordDoors || []) { for (const [x, y] of w.cells || []) flagSkip.add(key(x, y)); for (const [x, y] of w.stones || []) flagSkip.add(key(x, y)); }
  for (const p of (plan && plan.props) || []) flagSkip.add(key(p.x, p.y + (p.face === 's' ? 1 : 0)));
  const dist = wallDistance(solid);

  // ---- the sheet: earth, worn paths, damp, grime; the cracks ride in the same mesh
  const paths = barrowPaths(zone);
  // the path cells as a grid (the sheet asks about 25 cells for each of its ~9,000 vertices: no string keys there)
  const onPath = new Uint8Array(W * H);
  for (const k of paths) { const [px, py] = k.split(',').map(Number); onPath[py * W + px] = 1; }
  const pathAt = (x, y) => x >= 0 && y >= 0 && x < W && y < H && onPath[y * W + x] === 1;
  const worn = (px, pz) => {
    let w = 0;
    const cx = Math.floor(px), cz = Math.floor(pz);
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      if (!pathAt(cx + i, cz + j)) continue;
      const d = Math.hypot(px - (cx + i + 0.5), pz - (cz + j + 0.5));
      w = Math.max(w, 1 - smooth(0.35, 1.9, d));
    }
    return w;
  };
  const S = floorSheet(zone, (x, z, d) => barrowFloorColour(x, z, d, worn), { step: 0.5, y: 0.02 });
  const F = barrowFlagstones(zone, { floor, dist, worn, skip: (x, y) => flagSkip.has(key(x, y)) });
  let cracks = 0;
  const crackQuad = (x0, z0, x1, z1, w) => {
    const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, nx = -dz / l * w / 2, nz = dx / l * w / 2;
    const v = S.pos.length / 3, y = 0.023;
    S.pos.push(x0 + nx, y, z0 + nz, x0 - nx, y, z0 - nz, x1 + nx, y, z1 + nz, x1 - nx, y, z1 - nz);
    for (let i = 0; i < 4; i++) S.col.push(CRACK[0], CRACK[1], CRACK[2], 0.6);
    S.ind.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
  };

  // ---- the scatter (one mesh), the puddles (one mesh), the candles' glows (handed back to dungeon3d.js)
  const A = { pos: [], nrm: [], col: [] }, puddles = [], glows = [];
  const candles = [];
  let bones = 0, heaps = 0, slabs = 0, chips = 0, pools = 0, rubble = 0;
  const bone = (x, z, ry, len, tilt = 0) => {
    painted('shaft', M4(x, 0.035, z, 0, ry, Math.PI / 2 + tilt, 0.017, len, 0.017), BONE, A);
    for (const s of [-1, 1]) {
      const kx = x + Math.cos(ry) * s * len / 2, kz = z - Math.sin(ry) * s * len / 2;
      painted('oct', M4(kx, 0.035, kz, 0, ry, 0, 0.034, 0.026, 0.034), shade(BONE, 0.92), A);
    }
  };
  const chip = (x, z, r, seed, col = STONE) => painted(r < 0.07 ? 'oct' : 'dod', M4(x, r * 0.45, z, hashXY(seed, 1, 7) * 3, hashXY(seed, 2, 7) * 6.28, 0, r, r * 0.6, r), shade(col, 0.8 + hashXY(seed, 3, 7) * 0.4), A);

  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (!floor(x, y)) continue;
    const cx = x + 0.5, cz = y + 0.5, d = dist(cx, cz);
    // cracks through the flagstones (the sheet's own mesh)
    if (!earthAt(cx, cz, d) && !pathAt(x, y) && hashXY(x, y, 301) < 0.1) {
      let px = x + 0.2 + hashXY(x, y, 302) * 0.6, pz = y + 0.2 + hashXY(x, y, 303) * 0.6, a = hashXY(x, y, 304) * 6.28;
      const n = 4 + Math.floor(hashXY(x, y, 305) * 4);
      for (let i = 0; i < n; i++) {
        const l = 0.07 + hashXY(i, x, 306 + y) * 0.09;
        const qx = px + Math.cos(a) * l, qz = pz + Math.sin(a) * l;
        crackQuad(px, pz, qx, qz, Math.max(0.008, 0.018 - i * 0.0015));
        if (i === 2 && hashXY(x, y, 307) < 0.5) { const b = a + 1.1; crackQuad(qx, qz, qx + Math.cos(b) * 0.1, qz + Math.sin(b) * 0.1, 0.009); }
        px = qx; pz = qz; a += (hashXY(i, y, 308 + x) - 0.5) * 1.6;
      }
      cracks++;
    }
    if (!free(x, y)) continue;
    const wn = solid(x, y - 1), we = solid(x + 1, y), ww = solid(x - 1, y), ws = solid(x, y + 1);
    const byWall = wn || we || ww;
    const ox = we ? 0.34 : ww ? -0.34 : 0, oz = wn ? -0.36 : ws ? 0.36 : 0;
    // barrowfloor: a rubble skirt along the foot of a back or side wall (small, flat 8-faced chips)
    if (byWall && hashXY(x, y, 371) < 0.4) {
      const n = 2 + Math.floor(hashXY(x, y, 372) * 3), along = wn ? [1, 0] : [0, 1];
      for (let i = 0; i < n; i++) {
        const t = (hashXY(i, x, 373 + y) - 0.5) * 0.9, r = 0.05 + hashXY(i, y, 374 + x) ** 2 * 0.12;
        const sd = x * 17 + y * 41 + i * 3;   // 8-faced only (24 vertices a chip): the scatter stays under 80,000 vertices
        painted('oct', M4(cx + ox * 1.2 + along[0] * t + (hashXY(i, 3, sd) - 0.5) * 0.12, r * 0.4, cz + oz * 1.2 + along[1] * t + (hashXY(i, 4, sd) - 0.5) * 0.12, hashXY(sd, 1, 7) * 3, hashXY(sd, 2, 7) * 6.28, 0, r, r * 0.6, r * (0.7 + hashXY(sd, 5, 7) * 0.5)), shade(i % 2 ? STONE : SLAB, 0.8 + hashXY(sd, 3, 7) * 0.4), A);
      }
      rubble++;
    }
    // votive candles at the foot of a back or side wall, at least 5 tiles from the last
    if (byWall && hashXY(x, y, 311) < 0.22 && !candles.some(([a, b]) => Math.hypot(a - x, b - y) < 4)) {
      candles.push([x, y]);
      const n = 2 + Math.floor(hashXY(x, y, 312) * 3);
      const bx = cx + ox * 0.9, bz = cz + oz * 0.9;
      painted('cyl8', M4(bx, 0.015, bz, 0, 0, 0, 0.16, 0.03, 0.16), shade(WAX, 0.7), A);   // the drip at their foot
      for (let i = 0; i < n; i++) {
        const px = bx + (hashXY(i, x, 313) - 0.5) * 0.24, pz = bz + (hashXY(y, i, 314) - 0.5) * 0.2;
        const h = 0.07 + hashXY(i, y, 315) * 0.16, r = 0.028 + hashXY(x, i, 316) * 0.02;
        painted('cyl6', M4(px, h / 2, pz, 0, 0, 0, r, h, r), shade(WAX, 0.85 + hashXY(i, x, 317) * 0.25), A);
        glows.push({ kind: 'flame', x: px, y: h + 0.05, z: pz, w: 0.07, h: 0.13 });
      }
      glows.push({ kind: 'pool', x: bx, z: bz, r: 1.15 + hashXY(x, y, 318) * 0.35 });
      pools++;
      continue;
    }
    // a low heap of fallen stones against the wall
    if (byWall && hashXY(x, y, 321) < 0.13) {
      const n = 4 + Math.floor(hashXY(x, y, 322) * 4);
      for (let i = 0; i < n; i++) chip(cx + ox + (hashXY(i, x, 323) - 0.5) * 0.6, cz + oz + (hashXY(y, i, 324) - 0.5) * 0.45, 0.09 + hashXY(i, y, 325) * 0.13, x * 31 + y * 7 + i);
      heaps++;
      continue;
    }
    // bones, more of them near the walls
    if (hashXY(x, y, 331) < (d < 1.3 ? 0.08 : 0.035)) {
      const n = 1 + Math.floor(hashXY(x, y, 332) * 3);
      for (let i = 0; i < n; i++) bone(cx + (hashXY(i, x, 333) - 0.5) * 0.6, cz + (hashXY(y, i, 334) - 0.5) * 0.6, hashXY(i, y, 335) * 6.28, 0.2 + hashXY(x, i, 336) * 0.16, (hashXY(i, 9, x) - 0.5) * 0.2);
      bones++;
      continue;
    }
    // a broken flagstone: two or three thick, flat fragments heaved up out of the floor (thin boxes read as paper)
    if (hashXY(x, y, 341) < 0.02) {
      const n = 2 + Math.floor(hashXY(x, y, 342) * 2);
      for (let i = 0; i < n; i++) {
        const r = 0.13 + hashXY(i, x, 343) * 0.07;
        painted('dod', M4(cx + (hashXY(i, y, 344) - 0.5) * 0.45, r * 0.2, cz + (hashXY(y, i, 345) - 0.5) * 0.4, (hashXY(i, x, 346) - 0.5) * 0.3, hashXY(x, i, 347) * 6.28, (hashXY(y, i, 348) - 0.5) * 0.3, r, r * 0.38, r * 0.85), shade(SLAB, 0.8 + 0.3 * hashXY(i, y, 349)), A);
      }
      slabs++;
      continue;
    }
    // mortar chips and grit
    if (hashXY(x, y, 351) < (d < 1.3 ? 0.16 : 0.07)) {
      const n = 2 + Math.floor(hashXY(x, y, 352) * 4);
      for (let i = 0; i < n; i++) chip(cx + (hashXY(i, x, 353) - 0.5) * 0.8, cz + (hashXY(y, i, 354) - 0.5) * 0.8, 0.03 + hashXY(i, y, 355) * 0.05, x * 13 + y * 29 + i, i % 3 ? STONE : SLAB);
      chips++;
    }
    // a puddle in a wet spot in the open (every neighbour open)
    if (wetAt(cx, cz) && hashXY(x, y, 361) < 0.35) {
      let open = true;
      for (let j = -1; j <= 1 && open; j++) for (let i = -1; i <= 1; i++) if (!floor(x + i, y + j) || keep.has(key(x + i, y + j))) { open = false; break; }
      if (open) {
        const g = new THREE.CircleGeometry(0.45, 14);
        const p = g.attributes.position;
        for (let i = 1; i < p.count; i++) { const k = 0.7 + hashXY(i, x, y) * 0.45; p.setX(i, p.getX(i) * k); p.setY(i, p.getY(i) * k); }
        g.rotateX(-Math.PI / 2);
        const pg = g.toNonIndexed();
        pg.applyMatrix4(M4(cx + (hashXY(x, y, 362) - 0.5) * 0.3, 0.026, cz + (hashXY(x, y, 363) - 0.5) * 0.3, 0, hashXY(x, y, 364) * 6.28, 0, 1 + hashXY(x, y, 365) * 0.7, 1, 0.7 + hashXY(x, y, 366) * 0.4));
        puddles.push(pg);
      }
    }
  }

  const group = new THREE.Group(); group.name = 'bw_floor';
  const sheet = sheetMesh(S, M.sheet, 'bw_floor_sheet');
  if (sheet) group.add(sheet);
  if (F.n) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(F.pos, 3));
    const nrm = new Float32Array(F.pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(F.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(F.col, 3));
    g.setIndex(F.ind); g.computeBoundingSphere();
    // drawn first of the opaque meshes (renderOrder -1), so the cobble under a slab fails the depth test and is never
    // shaded: the slabs replace floor work instead of adding a layer of it (Intel fps, barrowfloor)
    const m = new THREE.Mesh(g, M.flags); m.name = 'bw_flags'; m.receiveShadow = true; m.renderOrder = -1; group.add(m);
  }
  if (puddles.length) { const m = new THREE.Mesh(mergeGeometries(puddles, false), M.puddle); m.name = 'bw_puddles'; m.receiveShadow = true; m.renderOrder = 0.5; group.add(m); }
  if (A.pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(A.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(A.nrm, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(A.col, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, M.props); m.name = 'bw_scatter'; m.receiveShadow = true; m.castShadow = false; group.add(m);
  }
  group.userData = { cracks, bones, heaps, slabs, chips, candles: candles.length, pools, puddles: puddles.length, paths: paths.size, flags: F.n, walk: F.walk, rubble };
  return { group, glows };
}
