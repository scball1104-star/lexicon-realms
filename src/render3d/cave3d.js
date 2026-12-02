// Caves, second look (polish lane 2026-11-22): the floor and the small things of a cave, all built in code, cheap enough
// for a phone. Called once per cave from dungeon3d.js dressPlace; the walls' own colouring lives there (caveTint).
//
//   dressCave(B, zone, plan) -> a THREE.Group holding the additive glows (fungus light pools); counts on userData
//
// What it adds, every piece placed by hashXY of its cell (the same cave always looks the same, no rng):
//   floor sheet     (look5, 2026-12-02) one lit, transparent sheet over the open floor at half-tile vertices: slow,
//                   low-contrast light and dark ground (cells about 7 tiles, so no blotches) and a dark soot rim that
//                   deepens within about 2.4 tiles of the walls. It replaced the per-cell patches (olive moss and pale
//                   dust in 1 to 3 tile blobs), which read as camouflage under the ember light (rescore 2026-12-01).
//                   floorSheet / sheetMesh / wallDistance / fbm are shared with barrow3d.js (the Barrow's floor)
//   gravel          a few pebbles here and there (merged, one draw call)
//   stalagmites     short rock spikes in clusters of 1 to 3 against the back and side walls (never against a south wall,
//                   where they would stand between the camera and the hero)
//   glow fungus     small caps that glow teal at the foot of walls, with a soft pool of their light on the floor (an
//                   additive quad, no real light: phones get 2 lights)
//   puddles         dark, glossy pools in the middle of rooms
//                   (a zone's own `puddle: { color, opacity }` makes them a lit, matte pool of that colour instead:
//                   the Weir Works' silt water, cap 35; with no sky to mirror, the glossy black read as holes)
// Nothing lands on the doors, the lantern, the arrival, the chests or a cell the plan already dressed.
import * as THREE from '../vendor/three/three.module.min.js';
import { radial, softDot } from './textures.js';
import { cells, hashXY } from '../render/dungeon_plan.js';

const std = (o) => new THREE.MeshStandardMaterial(o);
let MATS = null;
function mats() {
  if (MATS) return MATS;
  MATS = {
    // lit (the sheet in the dark stays dark); its alpha is per vertex (sheetMesh)
    sheet: sheetMat('cv_floor'),
    rock: std({ color: '#6a5c4c', roughness: 1, flatShading: true, vertexColors: true, name: 'cv_rock' }),
    pebble: std({ color: '#5a5048', roughness: 1, flatShading: true, name: 'cv_pebble' }),
    stem: std({ color: '#b8c8b0', roughness: 0.8, name: 'cv_stem' }),
    cap: new THREE.MeshBasicMaterial({ color: '#5ff0d0', name: 'cv_glowcap' }),
    puddle: std({ color: '#0c1418', roughness: 0.04, metalness: 0.65, transparent: true, opacity: 0.88, depthWrite: false, name: 'cv_puddle' }),
    glow: new THREE.MeshBasicMaterial({ map: radial('rgba(120,255,220,1)', 'rgba(60,200,180,0.3)'), color: '#40e0c0', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, name: 'cv_glow' }),
  };
  return MATS;
}
// ---------------------------------------------------------------- the floor sheet (shared with barrow3d.js)
/** Smooth value noise in 0..1 at (x, z) (unit cells, seeded). */
export function vnoise(x, z, s = 0) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hashXY(xi, zi, s), b = hashXY(xi + 1, zi, s), c = hashXY(xi, zi + 1, s), d = hashXY(xi + 1, zi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Two octaves of vnoise, 0..1. */
export const fbm = (x, z, s = 0) => vnoise(x, z, s) * 0.65 + vnoise(x * 2.1 + 17.3, z * 2.1 + 5.1, s + 1) * 0.35;
export const smooth = (e0, e1, v) => { const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
/** (px, pz) -> distance in tiles to the nearest solid cell's edge, looked for within R cells (R + 0.5 when none). */
export function wallDistance(solid, R = 3) {
  return (px, pz) => {
    const cx = Math.floor(px), cz = Math.floor(pz);
    let best = R + 0.5;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      if (!solid(cx + i, cz + j)) continue;
      const dx = Math.max(0, Math.abs(px - (cx + i + 0.5)) - 0.5), dz = Math.max(0, Math.abs(pz - (cz + j + 0.5)) - 0.5);
      const d = Math.hypot(dx, dz);
      if (d < best) best = d;
    }
    return best;
  };
}
/** The sheet's arrays over every open floor cell ('.'): step x step quads with shared vertices at height y.
 *  colour(x, z, d) -> [r, g, b, a] (linear, 0..1) for a vertex d tiles from the nearest wall. Returns { pos, col, ind }
 *  (plain arrays: a caller may add its own quads, then sheetMesh builds the one mesh). */
export function floorSheet(zone, colour, { step = 0.5, y = 0.02 } = {}) {
  const { W, H, solid, floor } = cells(zone);
  const n = Math.max(1, Math.round(1 / step)), VW = W * n + 1;
  const dist = wallDistance(solid);
  const at = new Map(), pos = [], col = [], ind = [];
  const vert = (i, j) => {
    const k = j * VW + i;
    let v = at.get(k);
    if (v === undefined) { const x = i / n, z = j / n; v = pos.length / 3; pos.push(x, y, z); col.push(...colour(x, z, dist(x, z))); at.set(k, v); }
    return v;
  };
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    if (!floor(cx, cy)) continue;
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
      const i = cx * n + a, j = cy * n + b;
      const v00 = vert(i, j), v10 = vert(i + 1, j), v01 = vert(i, j + 1), v11 = vert(i + 1, j + 1);
      ind.push(v00, v01, v10, v10, v01, v11);
    }
  }
  return { pos, col, ind };
}
/** The sheet's material: lit, transparent, alpha per vertex, drawn just over the floor (polygon offset, no z-fight).
 *  Lambert, not standard: a matte layer needs no specular, and it is shaded over the whole floor under every torch. */
export function sheetMat(name) {
  return new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4, name });
}
/** One mesh from floorSheet's arrays (null when empty); normals straight up, colour RGBA. */
export function sheetMesh(S, mat, name) {
  if (!S.ind.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(S.pos, 3));
  const nrm = new Float32Array(S.pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(S.col, 4));
  g.setIndex(S.ind);
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat); m.name = name; m.receiveShadow = true; m.renderOrder = 0;
  return m;
}
/** A cave floor vertex: broad light and dark ground (cells about 7 tiles), a soot rim near the walls. */
export function caveFloorColour(x, z, d) {
  const t = smooth(0.2, 0.8, fbm(x / 7, z / 7, 151));
  let r = 0.15 + 0.2 * t, g = 0.115 + 0.15 * t, b = 0.09 + 0.11 * t, a = 0.14 + 0.12 * Math.abs(2 * t - 1);
  const k = 1 - smooth(0, 2.4, d);                 // soot: full at the wall foot, gone 2.4 tiles out
  r += (0.04 - r) * k; g += (0.034 - g) * k; b += (0.03 - b) * k; a += (0.8 - a) * k;
  return [r, g, b, a];
}

const M4 = (x, y, z, ry = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(sx, sy, sz));

/** A short rock spike with its base a little darker (vertex colours: lit tips, dark roots). */
function spike(seed, h, r) {
  const g = new THREE.ConeGeometry(r, h, 6, 2);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y < h / 2 - 0.01) { const k = 0.85 + hashXY(i, seed, 3) * 0.3; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * (0.85 + hashXY(seed, i, 4) * 0.3)); }
    const v = 0.55 + 0.45 * ((y + h / 2) / h);
    col.set([v, v * 0.95, v * 0.88], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export function dressCave(B, zone, plan) {
  if (!zone || zone.kind !== 'cave') return null;
  const M = mats();
  const puddleMat = zone.puddle ? std({ color: zone.puddle.color || '#3e5450', roughness: 0.25, metalness: 0, transparent: true, opacity: zone.puddle.opacity || 0.6, depthWrite: false, map: softDot(), name: 'cv_puddle_silt' }) : M.puddle;
  const { W, H, solid, floor } = cells(zone);
  const key = (x, y) => `${x},${y}`;
  const keep = new Set();
  const near = (x, y, r) => { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) keep.add(key(x + i, y + j)); };
  for (const j of zone.joins || []) for (let i = 0; i < (j.w || 1); i++) for (let k = 0; k < (j.h || 1); k++) near(j.x + i, j.y + k, 2);
  for (const l of zone.lanterns || []) { near(l.x, l.y, 1); if (l.post) near(l.post[0], l.post[1], 1); }
  if (zone.arrival) near(zone.arrival[0], zone.arrival[1], 1);
  for (const c of (zone.dungeon && zone.dungeon.chests) || []) near(c.x, c.y, 1);
  for (const p of plan.props || []) keep.add(key(p.x, p.y + (p.face === 's' ? 1 : 0)));
  const free = (x, y) => floor(x, y) && !keep.has(key(x, y));
  const glowPos = [], glowUv = [];
  const quad = (pos, uv, x, z, rx, rz, y, rot) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = [[-rx, -rz], [rx, -rz], [rx, rz], [-rx, rz]].map(([a, b]) => [x + a * c - b * s, y, z + a * s + b * c]);
    for (const vi of [0, 3, 2, 0, 2, 1]) pos.push(...P[vi]);
    uv.push(0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0);
  };
  let spikes = 0, fungus = 0, puddles = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (!floor(x, y)) continue;
    const cx = x + 0.5, cz = y + 0.5;
    if (!free(x, y)) continue;
    // ---- gravel
    if (hashXY(x, y, 111) < 0.14) {
      const n = 2 + Math.floor(hashXY(x, y, 112) * 4);
      for (let i = 0; i < n; i++) {
        const g = new THREE.DodecahedronGeometry(0.05 + hashXY(i, x, y) * 0.07, 0);
        B.mergeGeo(g, M.pebble, M4(x + 0.15 + hashXY(i, y, 113) * 0.7, 0.03, y + 0.15 + hashXY(x, i, 114) * 0.7, hashXY(i, 1, x) * 6.28, 1, 0.6, 1), false);
      }
    }
    // walls round this cell: n (back), e, w; never place tall things against a south wall
    const wn = solid(x, y - 1), we = solid(x + 1, y), ww = solid(x - 1, y), ws = solid(x, y + 1);
    const byWall = wn || we || ww;
    // ---- stalagmites against a back or side wall
    if (byWall && !ws && hashXY(x, y, 121) < 0.2) {
      const n = 1 + Math.floor(hashXY(x, y, 122) * 3);
      const ox = we ? 0.3 : ww ? -0.3 : 0, oz = wn ? -0.32 : 0;
      for (let i = 0; i < n; i++) {
        const h = 0.45 + hashXY(i, x, 123 + y) * (i ? 0.5 : 0.75), r = 0.12 + h * 0.16;
        const g = spike(x * 7 + y * 13 + i, h, r);
        B.mergeGeo(g, M.rock, M4(cx + ox + (hashXY(i, x, 124) - 0.5) * 0.45, h / 2, cz + oz + (hashXY(y, i, 125) - 0.5) * 0.35, hashXY(i, y, 126) * 6.28), false);
      }
      spikes++;
      continue;
    }
    // ---- glow fungus at the foot of a wall (and its light pool)
    if ((byWall || ws) && hashXY(x, y, 131) < 0.11) {
      const n = 3 + Math.floor(hashXY(x, y, 132) * 4);
      const ox = we ? 0.32 : ww ? -0.32 : 0, oz = wn ? -0.34 : ws ? 0.34 : 0;
      for (let i = 0; i < n; i++) {
        const px = cx + ox + (hashXY(i, x, 133) - 0.5) * 0.4, pz = cz + oz + (hashXY(y, i, 134) - 0.5) * 0.4;
        const sh = 0.06 + hashXY(i, y, 135) * 0.14, cr = 0.05 + hashXY(x, i, 136) * 0.06;
        B.mergeGeo(new THREE.CylinderGeometry(0.012, 0.018, sh, 4), M.stem, M4(px, sh / 2, pz), false);
        B.mergeGeo(new THREE.SphereGeometry(cr, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), M.cap, M4(px, sh, pz, 0, 1, 0.6, 1), false);
      }
      quad(glowPos, glowUv, cx + ox * 0.6, cz + oz * 0.6, 1.25, 1.25, 0.02, 0);
      fungus++;
      continue;
    }
    // ---- a puddle in the middle of a room (every neighbour open)
    let open = true;
    for (let j = -1; j <= 1 && open; j++) for (let i = -1; i <= 1; i++) if (!floor(x + i, y + j) || keep.has(key(x + i, y + j))) { open = false; break; }
    if (open && hashXY(x, y, 141) < 0.025) {
      const g = new THREE.CircleGeometry(0.5, 14);
      const p = g.attributes.position;
      for (let i = 1; i < p.count; i++) { const k = 0.75 + hashXY(i, x, y) * 0.4; p.setX(i, p.getX(i) * k); p.setY(i, p.getY(i) * k); }
      g.rotateX(-Math.PI / 2);
      B.mergeGeo(g, puddleMat, M4(cx, 0.016, cz, hashXY(x, y, 142) * 6.28, 1 + hashXY(x, y, 143) * 0.8, 1, 0.7 + hashXY(x, y, 144) * 0.4), false);
      puddles++;
    }
  }
  const out = new THREE.Group(); out.name = 'cv_glows';
  // the floor sheet: one draw call for the whole cave (the patches it replaced were one per 48 m chunk)
  const sheet = sheetMesh(floorSheet(zone, caveFloorColour, { step: 0.5, y: 0.014 }), M.sheet, 'cv_floor');
  if (sheet) out.add(sheet);
  out.userData = { spikes, fungus, puddles, sheet: !!sheet };
  if (glowPos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(glowPos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(glowUv, 2));
    const m = new THREE.Mesh(g, M.glow); m.renderOrder = 1; m.name = 'cv_glow';
    out.add(m);
  }
  return out;
}
