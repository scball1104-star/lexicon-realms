// The photo slice's houses (lane photoreal, 2026-12-30): every house in the slice rebuilt in code as real geometry on the
// footprint zone3d.js buildHouse gives (one hook line there; outside the slice, or with ?pk=nohouse, the kit house is
// built as before). Render only: the footprint, the doors' bays and the collision map are the game's; the merged pieces
// carry the house's cutaway slot (lrBld) like the kit's, so the cutaway and the near camera treat it the same.
//
// An English village house: walls with real thickness (rubble stone below on the kit's brick houses, lime plaster on
// its plaster cottages), windows set back in deep reveals with a stone sill, an oak lintel and small leaded panes, a
// plank door in a recessed frame, a stone plinth under plaster, upper storeys timber framed (oak beams standing proud of
// the plaster, braces in some bays), a 42 degree clay tile roof of real courses (each course a lifted slab, so the
// gable edge is stepped and every lip casts a line) or a 50 degree thatch with a thick rolled eave and ridge, gables
// closed, bargeboards, a stone chimney with clay pots, and a little sag in every ridge.
//
//   house(api, { B, def, x0, z0, w, d, doorCol, seed, town, bld, FLOOR_H, TOWN_H }) -> Promise<{ id, x0, z0, w, d, top } | null>

const WALL_T = 0.32;       // m: wall thickness
const BAY = 2;             // m: the kit's bay
const PLINTH = 0.45;

const hash = (a, b, s = 0) => { const v = Math.sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };

let MATS = null;
function mats(THREE, pack) {
  if (MATS) return MATS;
  const std = (name, id, o = {}) => {
    const s = pack.set(id);
    const m = new THREE.MeshStandardMaterial({ name, map: s.c, normalMap: s.n, roughnessMap: s.m, aoMap: s.m, roughness: 1, metalness: 0, ...o });
    m.userData.hdSkip = true;
    return m;
  };
  const plain = (name, o) => { const m = new THREE.MeshStandardMaterial({ name, ...o }); m.userData.hdSkip = true; return m; };
  MATS = {
    stone: std('pk_stone', 'old_stone_wall'),
    plaster: std('pk_lime', 'worn_mossy_plasterwall', { color: new THREE.Color().setRGB(2.0, 1.95, 1.8) }),   // lime render, limewashed: warm and pale (the set's mean is 0.23)
    timber: std('pk_oak', 'weathered_brown_planks', { color: 0x8a7464 }),
    door: std('pk_door', 'weathered_brown_planks', { color: 0xa08a78 }),
    // painted joinery, as English cottages have it: casements in an old off-white, doors in a few heritage colours
    paint: std('pk_paint', 'weathered_brown_planks', { color: new THREE.Color().setRGB(5.2, 5.0, 4.6) }),
    doors: [[0.75, 1.1, 0.85], [1.4, 0.6, 0.5], [0.6, 0.85, 1.25], [2.6, 2.4, 2.0]].map((c, i) => std('pk_door' + i, 'weathered_brown_planks', { color: new THREE.Color().setRGB(c[0], c[1], c[2]) })),
    tile: std('pk_clay', 'clay_roof_tiles', { color: new THREE.Color().setRGB(1.75, 2.0, 2.2), normalScale: new THREE.Vector2(0.6, 0.6) }),   // the set is darker than English clay in daylight (mean 0.12 linear)
    thatch: std('pk_straw', 'thatch_roof_angled', { color: new THREE.Color().setRGB(2.5, 2.25, 1.75) }),   // weathered straw (the set's mean is 0.09: a grey wet thatch)
    sill: std('pk_sill', 'rustic_stone_wall_02', { color: 0xd8d2c4 }),
    glass: plain('pk_pane', { color: 0x3a3630, roughness: 0.05, metalness: 0.0, emissive: 0xffa95a, emissiveIntensity: 0 }),
    lead: plain('pk_lead', { color: 0x2a2a2a, roughness: 0.55, metalness: 0.6 }),
    pot: plain('pk_pot', { color: 0x8f4a30, roughness: 0.85 }),
  };
  // damp and green at the foot of a wall: darker, a touch greener and less rough over the first half metre or so,
  // its top edge broken by a slow noise (stone and plaster)
  // and on every surface a slow, large blotch of weathering (a photograph never has one flat colour across a roof or a
  // wall: rain runs, sun bleaches, lichen takes the north): brightness and a little hue, streaked down the fall line
  for (const m of [MATS.stone, MATS.plaster, MATS.tile, MATS.thatch, MATS.timber]) {
    const damp = m === MATS.stone || m === MATS.plaster, roof = m === MATS.tile || m === MATS.thatch, straw = m === MATS.thatch, clay = m === MATS.tile;
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPkW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvPkW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vPkW;
float pkH(vec2 p) { return fract(sin(dot(floor(p), vec2(127.1, 311.7))) * 43758.5453); }
float pkN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(pkH(i), pkH(i + vec2(1, 0)), f.x), mix(pkH(i + vec2(0, 1)), pkH(i + vec2(1, 1)), f.x), f.y); }
float pkDamp = 0.0;`)
        .replace('#include <map_fragment>', `#include <map_fragment>
  { float n = pkN(vec2(vPkW.x + vPkW.z, vPkW.y) * 2.3) * 0.6 + pkN(vec2(vPkW.x - vPkW.z, vPkW.y) * 7.0) * 0.4;
    pkDamp = ${damp ? '1.0 - smoothstep(0.05, 0.45 + 0.4 * n, vPkW.y)' : '0.0'};
    float wb = pkN(vec2(vPkW.x * 0.31 + vPkW.z * 0.07, vPkW.z * 0.31 - vPkW.x * 0.05)) * 0.6 + pkN(vec2(vPkW.x + vPkW.z * 0.6, vPkW.y * 0.25) * 1.7) * 0.4;
    float st = pkN(vec2((vPkW.x + vPkW.z) * 4.0, vPkW.y * 0.6));
    diffuseColor.rgb *= mix(${roof ? '0.72' : '0.82'}, ${roof ? '1.18' : '1.12'}, wb) * mix(0.9, 1.05, st);
    ${roof ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))) * vec3(0.92, 1.0, 0.78), smoothstep(0.55, 0.85, wb) * 0.35);' : ''}
    ${straw ? `{ // thatch seen from a street away: its straw is too fine to read, so what a photograph shows is the coat's large
      // pattern (the same straw at 6x: bundles and patches), the courses as faint bands, rain streaks down the fall line
      // and moss toward the eaves
      vec3 big = texture2D(map, vMapUv * 0.17 + 0.31).rgb;
      diffuseColor.rgb *= mix(1.0, clamp(dot(big, vec3(0.3, 0.59, 0.11)) / 0.088, 0.45, 1.7), 0.7);
      diffuseColor.rgb *= 0.9 + 0.1 * smoothstep(-0.4, 0.9, sin(vPkW.y * 17.0 + pkN(vPkW.xz * 3.0) * 2.0));
      float rs = pkN(vec2((vPkW.x + vPkW.z) * 2.6, vPkW.y * 0.35)), ms = pkN(vPkW.xz * 0.9 + 7.0);
      diffuseColor.rgb *= mix(0.62, 1.08, rs);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.085, 0.035), smoothstep(0.62, 0.9, ms) * 0.55);
    }` : ''}
    ${clay ? `{ // old English clay: no two tiles fired alike (each tile of the texture's grid its own shade, browner or redder),
      // the whole coat less saturated than new terracotta, and lichen in pale grey-yellow rosettes, gathered in patches
      vec2 tc = floor(vMapUv * vec2(9.0, 16.0) + vec2(0.0, 0.12));
      float h1 = fract(sin(dot(tc, vec2(12.99, 78.23))) * 43758.55), h2 = fract(sin(dot(tc, vec2(39.35, 11.13))) * 24634.63);
      diffuseColor.rgb *= mix(0.72, 1.14, h1);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))) * vec3(1.25, 0.92, 0.72), 0.25 + 0.3 * h2);
      float lp = smoothstep(0.5, 0.8, pkN(vPkW.xz * 0.45 + vPkW.y * 0.2 + 3.3));
      float ls = smoothstep(0.62, 0.78, pkN(vMapUv * 61.0) * 0.6 + pkN(vMapUv * 23.0) * 0.4);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.21, 0.2, 0.15), ls * (0.25 + 0.6 * lp));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.05, 0.025), smoothstep(0.7, 0.95, pkN(vPkW.xz * 1.3 + 11.0)) * lp * 0.5);
    }` : ''}
    float l = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb * 0.55, vec3(0.16, 0.19, 0.1) * l * 2.2, 0.35), pkDamp * 0.85); }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor *= mix(1.0, 0.75, pkDamp);');
    };
    m.customProgramCacheKey = () => 'pk_weather_' + m.name;
  }
  return MATS;
}

/** Geometry collector: per material, world-space triangles with world-scaled UVs. */
function collector(THREE) {
  const by = new Map();
  const get = (m) => { if (!by.has(m)) by.set(m, { p: [], n: [], u: [] }); return by.get(m); };
  const C = {};
  /** a quad a b c d (counter-clockwise seen from outside), normal n, uvs for each corner */
  // ref (optional): a point the face must look away from (its winding is turned round if it looks toward it)
  C.quad = (m, a, b, c, d, ua, ub, uc, ud, ref = null) => {
    const g = get(m);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (ref && nx * ((a[0] + c[0]) / 2 - ref[0]) + ny * ((a[1] + c[1]) / 2 - ref[1]) + nz * ((a[2] + c[2]) / 2 - ref[2]) < 0) return C.quad(m, a, d, c, b, ua, ud, uc, ub);
    for (const [P, U] of [[a, ua], [b, ub], [c, uc], [a, ua], [c, uc], [d, ud]]) { g.p.push(P[0], P[1], P[2]); g.n.push(nx, ny, nz); g.u.push(U[0], U[1]); }
  };
  C.tri = (m, a, b, c, ua, ub, uc, ref = null) => {
    const g = get(m);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (ref && nx * (a[0] - ref[0]) + ny * (a[1] - ref[1]) + nz * (a[2] - ref[2]) < 0) return C.tri(m, b, a, c, ub, ua, uc);
    for (const [P, U] of [[a, ua], [b, ub], [c, uc]]) { g.p.push(P[0], P[1], P[2]); g.n.push(nx, ny, nz); g.u.push(U[0], U[1]); }
  };
  /** an oriented box: centre c, half-extent vectors ex (its length: u runs along it), ey, ez; s: metres per texture tile;
   *  uo: a uv offset (so neighbours do not repeat) */
  C.obox = (m, c, ex, ey, ez, s, uo = [0, 0], skip = '') => {
    const P = (i, j, k) => [c[0] + ex[0] * i + ey[0] * j + ez[0] * k, c[1] + ex[1] * i + ey[1] * j + ez[1] * k, c[2] + ex[2] * i + ey[2] * j + ez[2] * k];
    const L = (v) => Math.hypot(v[0], v[1], v[2]);
    const lx = L(ex) * 2 / s, ly = L(ey) * 2 / s, lz = L(ez) * 2 / s, [ou, ov] = uo;
    const face = (a, b, c2, d, w, h) => C.quad(m, a, b, c2, d, [ou, ov], [ou + w, ov], [ou + w, ov + h], [ou, ov + h]);
    if (!skip.includes('z+')) face(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), lx, ly);
    if (!skip.includes('z-')) face(P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), lx, ly);
    if (!skip.includes('x+')) face(P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), lz, ly);
    if (!skip.includes('x-')) face(P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), lz, ly);
    if (!skip.includes('y+')) face(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), lx, lz);
    if (!skip.includes('y-')) face(P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1), lx, lz);
  };
  /** an axis box from (x0, y0, z0) to (x1, y1, z1), uvs in world metres / s (no stretch, neighbours continue) */
  C.abox = (m, x0, y0, z0, x1, y1, z1, s, skip = '') => {
    const q = (a, b, c2, d, uv) => C.quad(m, a, b, c2, d, ...[a, b, c2, d].map(uv));
    if (!skip.includes('z+')) q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], (p) => [p[0] / s, p[1] / s]);
    if (!skip.includes('z-')) q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], (p) => [-p[0] / s, p[1] / s]);
    if (!skip.includes('x+')) q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], (p) => [-p[2] / s, p[1] / s]);
    if (!skip.includes('x-')) q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], (p) => [p[2] / s, p[1] / s]);
    if (!skip.includes('y+')) q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], (p) => [p[0] / s, -p[2] / s]);
    if (!skip.includes('y-')) q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], (p) => [p[0] / s, p[2] / s]);
  };
  C.geos = () => [...by.entries()].map(([m, g]) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.u, 2));
    return [geo, m];
  });
  return C;
}

export async function house(api, { B, def, x0, z0, w, d, doorCol, seed, town, bld, FLOOR_H, TOWN_H }) {
  const { THREE, pack, slice } = api;
  const cx = x0 + w / 2, cz = z0 + d / 2;
  if (cx < slice.x0 || cx > slice.x1 || cz < slice.z0 || cz > slice.z1 || def.solidTower) return null;
  await pack.manP;
  if (!pack.man) return null;
  const M = mats(THREE, pack), S = (id) => pack.man.tex[id].size;
  const C = collector(THREE);
  const chapel = !!def.tower;   // the chapel: a stone nave under clay tiles with a bell-cote on its west gable
  const stoneHouse = def.style === 'brick' || chapel;
  const thatch = !stoneHouse && !chapel;
  const low = def.low ? 0.8 : 1;
  const fy = []; let top = 0;
  for (let f = 0; f < def.floors; f++) { const k = low * (town ? (f === 0 ? TOWN_H.ground : TOWN_H.upper) : 1); fy.push({ y: top, h: FLOOR_H * k }); top += FLOOR_H * k; }
  const nx = Math.max(1, Math.round(w / BAY)), nz = Math.max(1, Math.round(d / BAY));
  const door = Math.max(0, Math.min(nx - 1, Math.floor(doorCol / 2)));
  const X0 = x0, X1 = x0 + w, Z0 = z0, Z1 = z0 + d, T = WALL_T;
  const wallMat = (f) => (stoneHouse && f === 0 ? M.stone : M.plaster);
  const sW = (m) => (m === M.stone ? S('old_stone_wall') : S('worn_mossy_plasterwall'));

  // ---- one wall run with openings: along axis 'x' (south or north face) or 'z' (east or west), outer face at `at`,
  // the wall body inward by T; openings [{ a, b, y0, y1, kind }] in m along the run from its start
  function wallRun(axis, sgn, at, a0, a1, y0, y1, m, opens) {
    const s = sW(m);
    const box = (u0, u1, v0, v1) => {
      if (u1 - u0 < 0.01 || v1 - v0 < 0.01) return;
      if (axis === 'x') { const zA = sgn > 0 ? at - T : at, zB = sgn > 0 ? at : at + T; C.abox(m, u0, v0, zA, u1, v1, zB, s); }
      else { const xA = sgn > 0 ? at - T : at, xB = sgn > 0 ? at : at + T; C.abox(m, xA, v0, u0, xB, v1, u1, s); }
    };
    const os = opens.slice().sort((p, q) => p.a - q.a);
    let u = a0;
    for (const o of os) { box(u, o.a, y0, y1); box(o.a, o.b, y0, o.y0); box(o.a, o.b, o.y1, y1); u = o.b; }
    box(u, a1, y0, y1);
    // the openings' fills: a window (frame, panes, bars, a sill, a lintel) or a door
    for (const o of os) {
      const mid = (o.a + o.b) / 2, half = (o.b - o.a) / 2, inset = o.kind === 'door' ? 0.12 : 0.14;
      const along = axis === 'x' ? [1, 0, 0] : [0, 0, 1], out = axis === 'x' ? [0, 0, sgn] : [sgn, 0, 0];
      const pt = (u2, y, o2) => (axis === 'x' ? [u2, y, at + sgn * o2] : [at + sgn * o2, y, u2]);
      const sc = (v, k) => [v[0] * k, v[1] * k, v[2] * k];
      if (o.kind === 'door') {
        C.obox(M.doors[Math.floor(hash(seed, 21) * M.doors.length)], pt(mid, (o.y0 + o.y1) / 2, -inset - 0.03), sc(along, half), [0, (o.y1 - o.y0) / 2, 0], sc(out, 0.03), S('weathered_brown_planks'), [hash(mid, at) * 3, 0]);
        // the frame: two posts and a head, oak, flush with the wall face
        for (const e of [o.a + 0.06, o.b - 0.06]) C.obox(M.timber, pt(e, (o.y0 + o.y1) / 2, -0.06), sc(along, 0.06), [0, (o.y1 - o.y0) / 2, 0], sc(out, 0.065), 1.8, [0, 0], 'y');
        C.obox(M.timber, pt(mid, o.y1 + 0.09, -0.06), sc(along, half + 0.12), [0, 0.09, 0], sc(out, 0.075), 1.8);
        C.obox(M.sill, pt(mid, o.y0 + 0.04, 0.0), sc(along, half + 0.04), [0, 0.04, 0], sc(out, 0.16), 1.5);   // the step
      } else {
        const g0 = o.y0 + 0.06, g1 = o.y1 - 0.06;
        C.obox(M.glass, pt(mid, (o.y0 + o.y1) / 2, -inset - 0.04), sc(along, half), [0, (o.y1 - o.y0) / 2, 0], sc(out, 0.01), 1, [0, 0], 'z-');
        // casement frame (oak) and leaded bars: a mullion in a wide window, three transoms of small panes
        const fr = (cu, cy, hu, hy) => C.obox(M.paint, pt(cu, cy, -inset - 0.02), sc(along, hu), [0, hy, 0], sc(out, 0.035), 1.8);
        fr(o.a + 0.035, (o.y0 + o.y1) / 2, 0.035, (o.y1 - o.y0) / 2); fr(o.b - 0.035, (o.y0 + o.y1) / 2, 0.035, (o.y1 - o.y0) / 2);
        fr(mid, o.y0 + 0.035, half, 0.035); fr(mid, o.y1 - 0.035, half, 0.035);
        if (half > 0.35) fr(mid, (o.y0 + o.y1) / 2, 0.03, (o.y1 - o.y0) / 2);
        const nb = Math.max(2, Math.round((g1 - g0) / 0.2)), nv = Math.max(2, Math.round((2 * half) / 0.16));
        for (let i = 1; i < nb; i++) C.obox(M.lead, pt(mid, g0 + (g1 - g0) * i / nb, -inset - 0.03), sc(along, half), [0, 0.006, 0], sc(out, 0.006), 1);
        for (let i = 1; i < nv; i++) C.obox(M.lead, pt(o.a + (2 * half) * i / nv, (o.y0 + o.y1) / 2, -inset - 0.03), sc(along, 0.006), [0, (g1 - g0) / 2, 0], sc(out, 0.006), 1);
        C.obox(M.sill, pt(mid, o.y0 - 0.035, 0.03), sc(along, half + 0.07), [0, 0.035, 0], sc(out, 0.11), 1.5);   // the sill stands out
        C.obox(M.timber, pt(mid, o.y1 + 0.08, -0.04), sc(along, half + 0.15), [0, 0.08, 0], sc(out, 0.07), 1.8);  // the lintel
      }
    }
  }

  // ---- storeys: openings as the kit has them (south face: a door in the door bay on the ground floor, windows in most
  // bays; one window in each side wall of 4 m and more; the back plain)
  for (let f = 0; f < def.floors; f++) {
    const y0 = fy[f].y, y1 = y0 + fy[f].h, m = wallMat(f);
    const south = [], side = [];
    for (let i = 0; i < nx; i++) {
      const a = X0 + i * (w / nx), b = a + w / nx, mid = (a + b) / 2;
      if (f === 0 && i === door) south.push({ a: mid - 0.52, b: mid + 0.52, y0: y0 + 0.08, y1: y0 + Math.min(2.05, fy[f].h - 0.35), kind: 'door' });
      else if (f > 0 || hash(i, seed) < 0.75) {
        const hw = Math.min(0.5, (b - a) / 2 - 0.35), wy0 = y0 + (f === 0 ? 0.85 : 0.55), wy1 = Math.min(y1 - 0.3, wy0 + (f === 0 ? 1.1 : 1.0));
        if (hw > 0.2 && wy1 - wy0 > 0.5) south.push({ a: mid - hw, b: mid + hw, y0: wy0, y1: wy1, kind: 'win' });
      }
    }
    if (d >= 4) { const mid = (Z0 + Z1) / 2, wy0 = y0 + (f === 0 ? 0.9 : 0.6); side.push({ a: mid - 0.38, b: mid + 0.38, y0: wy0, y1: Math.min(y1 - 0.35, wy0 + 0.95), kind: 'win' }); }
    wallRun('x', 1, Z1, X0, X1, y0, y1, m, south);
    wallRun('x', -1, Z0, X0, X1, y0, y1, m, []);
    wallRun('z', 1, X1, Z0 + T, Z1 - T, y0, y1, m, side);
    wallRun('z', -1, X0, Z0 + T, Z1 - T, y0, y1, m, f === 0 ? side : []);
    // timber frame on plaster storeys: sole and head plates, corner and bay posts, a brace in alternate bays (south face)
    if (m === M.plaster) {
      const tw = 0.09, pr = 0.035;   // half width, how far it stands proud
      const beamX = (zf, sgn) => {
        C.obox(M.timber, [cx, y0 + tw, zf + sgn * pr], [w / 2 + 0.02, 0, 0], [0, tw, 0], [0, 0, pr + 0.01], 1.8, [hash(zf, y0), 0]);
        C.obox(M.timber, [cx, y1 - tw, zf + sgn * pr], [w / 2 + 0.02, 0, 0], [0, tw, 0], [0, 0, pr + 0.01], 1.8, [hash(zf, y1), 0.3]);
      };
      beamX(Z1, 1); beamX(Z0, -1);
      for (let i = 0; i <= nx; i++) {
        const px = Math.min(X1 - tw, Math.max(X0 + tw, X0 + i * (w / nx)));
        const busy = south.some((o) => px > o.a - tw - 0.02 && px < o.b + tw + 0.02);
        if (!busy) C.obox(M.timber, [px, (y0 + y1) / 2, Z1 + pr], [0, (y1 - y0) / 2 - tw, 0], [tw, 0, 0], [0, 0, pr + 0.01], 1.8, [hash(px, 3), 0]);
        if (i < nx && f > 0 && (i + f + seed) % 2 === 0) {
          const a = X0 + i * (w / nx) + 0.15, b = a + (w / nx) - 0.3;
          const sth = south.find((o) => o.a < b && o.b > a);
          if (!sth) { const dx = b - a, dy = (y1 - y0) - 4 * tw, L = Math.hypot(dx, dy); C.obox(M.timber, [(a + b) / 2, (y0 + y1) / 2, Z1 + pr], [dx / 2, dy / 2, 0], [-tw * dy / L, tw * dx / L, 0], [0, 0, pr + 0.005], 1.8); }
        }
      }
      for (const [px, pz] of [[X0, Z1], [X1, Z1], [X0, Z0], [X1, Z0]]) C.obox(M.timber, [px, (y0 + y1) / 2, pz], [tw + 0.03, 0, 0], [0, (y1 - y0) / 2, 0], [0, 0, tw + 0.03], 1.8);
      if (f === 0) C.abox(M.stone, X0 - 0.04, 0, Z0 - 0.04, X1 + 0.04, PLINTH, Z1 + 0.04, S('old_stone_wall'), 'y-');   // the plinth
    } else if (f === 0) {
      // quoins: dressed corner stones, alternating long and short, standing a little proud
      for (const [px, pz, sx, sz] of [[X0, Z1, 1, -1], [X1, Z1, -1, -1], [X0, Z0, 1, 1], [X1, Z0, -1, 1]]) {
        for (let k = 0, y = 0.0; y < y1 - 0.2; k++, y += 0.3) {
          const lx = k % 2 ? 0.45 : 0.28, lz = k % 2 ? 0.28 : 0.45;
          C.abox(M.sill, Math.min(px, px + sx * lx) - 0.02, y + 0.01, Math.min(pz, pz + sz * lz) - 0.02, Math.max(px, px + sx * lx) + 0.02, y + 0.29, Math.max(pz, pz + sz * lz) + 0.02, 1.5, 'y-');
        }
      }
    }
  }

  // ---- the roof: a gable along the longer side
  const alongX = w >= d;
  const span = alongX ? d : w, len = alongX ? w : d;
  const pitch = (thatch ? 50 : 42) * Math.PI / 180;
  const eave = thatch ? 0.45 : 0.3, gableOver = thatch ? 0.35 : 0.22;
  const rise = (span / 2) * Math.tan(pitch) * (town ? 0.9 : 1);
  const ridgeY = top + rise;
  const sag = 0.03 + hash(seed, 7) * 0.06;
  const L0 = (alongX ? X0 : Z0) - gableOver, L1 = (alongX ? X1 : Z1) + gableOver;
  // a point on the roof: along (the ridge axis), across (0 at the ridge, + toward the +side eave), up
  const RP = (a, c, y) => {
    const t = (a - L0) / (L1 - L0), yy = y - sag * Math.sin(Math.PI * Math.min(1, Math.max(0, t))) * Math.min(1, Math.max(0, (y - top) / rise + 0.3));
    return alongX ? [a, yy, (alongX ? cz : cx) + c] : [(alongX ? cz : cx) + c, yy, a];
  };
  // winding references (C.quad's ref): slopes and ridge look away from a point on the ridge's axis far below; the eave's
  // roll from one at the wall top; the undersides down (away from a point high above)
  const AX = alongX ? [cx, top - 30, cz] : [cx, top - 30, cz], AXT = [cx, top, cz], SKY = [cx, top + 60, cz];
  const tanP = rise / (span / 2);   // the slope as built (a town roof is a little flatter than its nominal pitch)
  const roofMat = thatch ? M.thatch : M.tile;
  for (const side of [1, -1]) {
    // across from the ridge (0) out to the eave (span/2 + eave); y falls with it
    const yAt = (c) => ridgeY - c * tanP;
    if (thatch) {
      const th = 0.38, s = S('thatch_roof_angled');
      const cE = span / 2 + eave, n = 10;
      for (let k = 0; k < n; k++) {
        const c0 = cE * k / n, c1 = cE * (k + 1) / n;
        const v0 = c0 * Math.hypot(1, tanP) / s, v1 = c1 * Math.hypot(1, tanP) / s;
        const q = (a0, a1, cc0, cc1, y0o, y1o, m = roofMat) => {
          const A = RP(a0, side * cc0, y0o), Bq = RP(a1, side * cc0, y0o), Cq = RP(a1, side * cc1, y1o), D = RP(a0, side * cc1, y1o);
          C.quad(m, A, Bq, Cq, D, [a0 / s, -v0], [a1 / s, -v0], [a1 / s, -v1], [a0 / s, -v1], AX);
        };
        q(L0, L1, c0, c1, yAt(c0) + th, yAt(c1) + th);
      }
      // the thick rolled eave: three faces turning under
      const cE2 = span / 2 + eave, yE = yAt(cE2) + th;
      const rim = [[0, th], [0.12, th * 0.55], [0.1, 0.05], [-0.05, -0.04]];
      for (let r = 0; r < rim.length - 1; r++) {
        const [o0, h0] = rim[r], [o1, h1] = rim[r + 1];
        const A = RP(L0, side * (cE2 + o0), yE - th + h0), Bq = RP(L1, side * (cE2 + o0), yE - th + h0), Cq = RP(L1, side * (cE2 + o1), yE - th + h1), D = RP(L0, side * (cE2 + o1), yE - th + h1);
        C.quad(roofMat, A, Bq, Cq, D, [L0 / s, r * 0.3], [L1 / s, r * 0.3], [L1 / s, r * 0.3 + 0.3], [L0 / s, r * 0.3 + 0.3], AXT);
      }
      // the underside (soffit) from the eave back to the wall
      { const A = RP(L0, side * cE2, yE - th - 0.04), Bq = RP(L1, side * cE2, yE - th - 0.04), Cq = RP(L1, side * (span / 2), top + 0.02), D = RP(L0, side * (span / 2), top + 0.02);
        C.quad(roofMat, A, Bq, Cq, D, [0, 0], [1, 0], [1, 1], [0, 1], SKY); }
    } else {
      // clay tiles: courses of 0.25 m along the slope, each a slab lifted 3 cm at its lower edge; the texture's own courses
      // laid on them (its lip, row 113 of every 128 in the 2k map, at each slab's lower edge)
      const s = S('clay_roof_tiles'), course = 0.25, lift = 0.035, th = 0.05;
      const cosP = 1 / Math.hypot(1, tanP), cE = span / 2 + eave, total = cE / cosP, n = Math.ceil(total / course);
      const vLip = 1 - 113 / 2048, vC = course / s;
      for (let k = 0; k < n; k++) {
        const s0 = total - (k + 1) * course, s1 = total - k * course;   // distances along the slope from the ridge, k = 0 at the eave
        const c0 = Math.max(0, s0) * cosP, c1 = s1 * cosP;
        const yHi = yAt(c0) + th, yLo = yAt(c1) + th + lift;
        const off = hash(seed, 3) * 4;   // each roof starts at its own place in the texture; the columns run straight up the slope, as laid
        const vb = vLip + k * vC, vt = vb + vC * (s1 - Math.max(0, s0)) / course;
        const A = RP(L0, side * c1, yLo), Bq = RP(L1, side * c1, yLo), Cq = RP(L1, side * c0, yHi), D = RP(L0, side * c0, yHi);
        C.quad(roofMat, A, Bq, Cq, D, [L0 / s + off, vb], [L1 / s + off, vb], [L1 / s + off, vt], [L0 / s + off, vt], AX);
        // the lip: the course's lower edge face (its thickness, in shade)
        const A2 = RP(L0, side * c1, yLo - lift - th * 0.6), B2 = RP(L1, side * c1, yLo - lift - th * 0.6);
        C.quad(roofMat, A2, B2, Bq, A, [L0 / s + off, vb - 0.004], [L1 / s + off, vb - 0.004], [L1 / s + off, vb], [L0 / s + off, vb], AXT);
      }
      // the underside: rafters' boarding from the eave to the wall
      const yE = yAt(cE);
      const A = RP(L0, side * cE, yE), Bq = RP(L1, side * cE, yE), Cq = RP(L1, side * (span / 2), top), D = RP(L0, side * (span / 2), top);
      C.quad(M.timber, A, Bq, Cq, D, [0, 0], [len / 1.8, 0], [len / 1.8, 0.3], [0, 0.3], SKY);
    }
  }
  // the ridge: half-round clay ridge tiles, or a thick straw roll
  {
    const r = thatch ? 0.26 : 0.13, segs = 6, s = thatch ? S('thatch_roof_angled') : 0.6;
    for (let i = 0; i < segs; i++) {
      const a0 = Math.PI * i / segs, a1 = Math.PI * (i + 1) / segs;
      const p = (a, ang) => RP(a, -Math.cos(ang) * r, ridgeY + (thatch ? 0.3 : 0.05) + Math.sin(ang) * r * 0.8);
      C.quad(thatch ? M.thatch : M.tile, p(L0 - 0.02, a1), p(L1 + 0.02, a1), p(L1 + 0.02, a0), p(L0 - 0.02, a0), [L0 / s, i / segs], [L1 / s, i / segs], [L1 / s, (i + 1) / segs], [L0 / s, (i + 1) / segs], AX);
    }
  }
  // gables: the wall's triangle up to the roof, and bargeboards under the tile edge
  for (const g of [0, 1]) {
    const at = g ? (alongX ? X1 : Z1) : (alongX ? X0 : Z0), sgn = g ? 1 : -1;
    const m = def.floors > 1 || !stoneHouse ? M.plaster : M.stone, s = sW(m);
    const half = span / 2;
    const pIn = (c, y, o) => (alongX ? [at - sgn * o, y, (alongX ? cz : cx) + c] : [(alongX ? cz : cx) + c, y, at - sgn * o]);
    { const a = pIn(-half, top, 0), b = pIn(half, top, 0), c = pIn(0, ridgeY - 0.05, 0);
      const uv = (p) => [(alongX ? p[2] : p[0]) / s, p[1] / s];
      C.tri(m, a, b, c, uv(a), uv(b), uv(c), [cx, top, cz]); }
    if (!thatch) for (const side of [1, -1]) {
      const cE = half + eave, yE = ridgeY - cE * tanP;
      const p0 = pIn(side * cE, yE + 0.02, -gableOver + 0.03), p1 = pIn(0, ridgeY + 0.02, -gableOver + 0.03);
      const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
      const ex = [(p1[0] - p0[0]) / 2, (p1[1] - p0[1]) / 2, (p1[2] - p0[2]) / 2];
      const L = Math.hypot(...ex), ey = [-ex[1] / L * 0.0, 0.11, 0];
      const ez = alongX ? [0.025, 0, 0] : [0, 0, 0.025];
      C.obox(M.timber, [mid[0], mid[1] - 0.06, mid[2]], ex, ey, ez, 1.8);
    }
  }
  // the chimney: a stone stack at one gable end, a cap course and two clay pots
  if (def.chimney) {
    const g = hash(seed, 11) < 0.5 ? 0 : 1, at = g ? (alongX ? X1 : Z1) - 0.6 : (alongX ? X0 : Z0) + 0.6;
    const c = alongX ? cz : cx, yTop = ridgeY + 0.9;
    const [x, z] = alongX ? [at, c + 0.2] : [c + 0.2, at];
    C.abox(M.stone, x - 0.38, top - 0.2, z - 0.3, x + 0.38, yTop, z + 0.3, S('old_stone_wall'));
    C.abox(M.sill, x - 0.44, yTop, z - 0.36, x + 0.44, yTop + 0.1, z + 0.36, 1.5);
    for (const dx of [-0.17, 0.17]) {
      const segs = 8, r0 = 0.1, r1 = 0.085, h = 0.38;
      for (let i = 0; i < segs; i++) {
        const a0 = 2 * Math.PI * i / segs, a1 = 2 * Math.PI * (i + 1) / segs;
        const P0 = [x + dx + Math.cos(a0) * r0, yTop + 0.1, z + Math.sin(a0) * r0], P1 = [x + dx + Math.cos(a1) * r0, yTop + 0.1, z + Math.sin(a1) * r0];
        const P2 = [x + dx + Math.cos(a1) * r1, yTop + 0.1 + h, z + Math.sin(a1) * r1], P3 = [x + dx + Math.cos(a0) * r1, yTop + 0.1 + h, z + Math.sin(a0) * r1];
        C.quad(M.pot, P1, P0, P3, P2, [0, 0], [1, 0], [1, 1], [0, 1]);
      }
    }
  }
  if (chapel) {
    // the bell-cote: two stone piers on the gable's apex, an arch head of tiles, a bell hung between them
    const at = alongX ? X0 + 0.3 : Z0 + 0.3, c = alongX ? cz : cx, y0 = ridgeY - 0.1, hh = 1.3;
    const P2 = (u, v) => (alongX ? [at, v, c + u] : [c + u, v, at]);
    for (const u of [-0.42, 0.42]) { const [px, , pz] = P2(u, 0); C.abox(M.stone, px - 0.14, y0, pz - 0.14, px + 0.14, y0 + hh, pz + 0.14, S('old_stone_wall')); }
    { const [px, , pz] = P2(0, 0); C.abox(M.sill, px - (alongX ? 0.2 : 0.62), y0 + hh, pz - (alongX ? 0.62 : 0.2), px + (alongX ? 0.2 : 0.62), y0 + hh + 0.14, pz + (alongX ? 0.62 : 0.2), 1.5);
      C.obox(M.lead, [px, y0 + hh - 0.32, pz], [0.16, 0, 0], [0, 0.2, 0], [0, 0, 0.16], 1); }
  }
  const I = new THREE.Matrix4();
  for (const [geo, m] of C.geos()) B.mergeGeo(geo, m, I, true, bld);
  api.dev.houses++;
  return { id: bld, x0, z0, w, d, top: ridgeY + (thatch ? 0.5 : 0.15) };
}

/** Each frame: the panes glow warm from inside as the light falls (the kit's windows did; here a lamp-lit room). */
export function houseFrame(sunY) {
  if (!MATS) return;
  const k = Math.max(0, Math.min(1, (0.3 - sunY) / 0.3));
  MATS.glass.emissiveIntensity = 0.9 * k * k;
}
