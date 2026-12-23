// Helm fit measure (helmfit, 2026-12-20): how a helm sits on the head under it, in the posed hero, in mm. Used by
// gearfit.html (window.__helm) and driven by tools/gearfit/helmfit.py. Read only: it never moves anything.
//
// The frame is the Head bone's own (position and rotation, no scale), so a millimetre here is a millimetre on screen
// at that hero's height. Everything on the head is gathered from the posed, skinned meshes: the skin, the eyes, the
// beard and the outfit's head piece (the coif worn under a helm): every vertex whose main bone is Head or neck_01.
// From the skull's own centre (the middle of the head's outline, at the eye line, measured from the body, never from
// the helm), rays go out in every direction:
//   poke   a head vertex lies outside the helm's steel shell (the gold trim sits on it and is left out): the ray from
//          the centre to it meets the steel first, and below the eye line the steel is also beside it at its own height
//          (a level ray from the head's middle line meets it first; what hangs under a guard's edge is not through it).
//          Depth = how far past the steel it lies. Counted per source (skin, eyes, beard, coif) above 2 mm.
//   gap    per direction, the helm's nearest surface minus the head's outermost surface (coif included): + floats,
//          - pokes. Summed per region (crown, brow, temple, back, cheek, face, nape).
//   eyes   a ray straight ahead (within 8 degrees) from each eye: open, the slit in front of it, or only steel; the first steel above the
//          eye (the brim) as an angle and a height; the slit's height against the eye line.
import * as THREE from '../../src/vendor/three/three.module.min.js';

const NAZ = 72, NEL = 36;   // 5 degree bins round the skull centre
const binOf = (x, y, z) => {
  const r = Math.hypot(x, y, z) || 1;
  const el = Math.asin(Math.max(-1, Math.min(1, y / r)));
  const az = Math.atan2(x, z);
  return [Math.min(NAZ - 1, Math.floor((az + Math.PI) / (2 * Math.PI) * NAZ)), Math.min(NEL - 1, Math.floor((el + Math.PI / 2) / Math.PI * NEL))];
};
/** triangles (flat array of 9 per triangle, already relative to the centre) binned by direction from the centre */
function radialIndex(T) {
  const bins = Array.from({ length: NAZ * NEL }, () => []);
  const n = T.length / 9;
  for (let i = 0; i < n; i++) {
    const o = i * 9;
    const b = [binOf(T[o], T[o + 1], T[o + 2]), binOf(T[o + 3], T[o + 4], T[o + 5]), binOf(T[o + 6], T[o + 7], T[o + 8])];
    let e0 = Math.min(b[0][1], b[1][1], b[2][1]), e1 = Math.max(b[0][1], b[1][1], b[2][1]);
    e0 = Math.max(0, e0 - 1); e1 = Math.min(NEL - 1, e1 + 1);
    const azs = b.map((q) => q[0]).sort((p, q) => p - q);
    let a0 = azs[0], a1 = azs[2];
    if (a1 - a0 > NAZ / 2) { const w = azs.map((a) => (a < NAZ / 2 ? a + NAZ : a)); a0 = Math.min(...w); a1 = Math.max(...w); }
    const polar = e1 >= NEL - 3 || e0 <= 2;
    for (let e = e0; e <= e1; e++) {
      if (polar && (e >= NEL - 3 || e <= 2)) { for (let a = 0; a < NAZ; a++) bins[e * NAZ + a].push(i); continue; }
      for (let a = a0 - 1; a <= a1 + 1; a++) bins[e * NAZ + ((a % NAZ) + NAZ) % NAZ].push(i);
    }
  }
  return bins;
}
/** Moller-Trumbore from the origin along unit d; returns t or -1 */
function hitT(T, i, dx, dy, dz) {
  const o = i * 9;
  const ax = T[o], ay = T[o + 1], az = T[o + 2];
  const e1x = T[o + 3] - ax, e1y = T[o + 4] - ay, e1z = T[o + 5] - az, e2x = T[o + 6] - ax, e2y = T[o + 7] - ay, e2z = T[o + 8] - az;
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det, tx = -ax, ty = -ay, tz = -az;
  const u = (tx * px + ty * py + tz * pz) * inv; if (u < 0 || u > 1) return -1;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const w = (dx * qx + dy * qy + dz * qz) * inv; if (w < 0 || u + w > 1) return -1;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > 0 ? t : -1;
}
/** the same from an origin o: shift the triangle */
function hitFrom(T, i, ox, oy, oz, dx, dy, dz) {
  const o = i * 9, S = hitFrom.s || (hitFrom.s = new Float32Array(9));
  for (let k = 0; k < 9; k += 3) { S[k] = T[o + k] - ox; S[k + 1] = T[o + k + 1] - oy; S[k + 2] = T[o + k + 2] - oz; }
  return hitT(S, 0, dx, dy, dz);
}
/** nearest and farthest hit along d (unit) among the binned triangles */
function cast(T, bins, dx, dy, dz, filter = null) {
  const [a, e] = binOf(dx, dy, dz);
  let near = Infinity, far = -1, nearI = -1;
  for (const i of bins[e * NAZ + a]) {
    if (filter && !filter(i)) continue;
    const t = hitT(T, i, dx, dy, dz);
    if (t < 0) continue;
    if (t < near) { near = t; nearI = i; }
    if (t > far) far = t;
  }
  return { near, far, nearI };
}

export function findHelm(ch) {
  const H = ch.bones.Head;
  for (const k of H.children) {
    if (k.isBone || k === ch.codeHair || k.name === 'kit_hair') continue;
    let has = false; k.traverse((m) => { if (m.isMesh) has = true; });
    if (has) return k;
  }
  return null;
}

const v3 = () => new THREE.Vector3();
/** Head region of the posed hero in the Head frame, and the helm's triangles in the same frame */
export function gather(ch) {
  ch.o.updateMatrixWorld(true);
  const H = ch.bones.Head;
  const hp = v3(), hq = new THREE.Quaternion(), hs = v3();
  H.matrixWorld.decompose(hp, hq, hs);
  const frameInv = new THREE.Matrix4().compose(hp, hq, new THREE.Vector3(1, 1, 1)).invert();
  const beardSet = new Set(); for (const p of (ch.meshes.beard || [])) p.traverse((m) => beardSet.add(m));
  const pts = { skin: [], eyes: [], beard: [], coif: [] };
  const tris = { skin: [], eyes: [], beard: [], coif: [] };
  const t = v3();
  ch.o.traverse((m) => {
    if (!m.isSkinnedMesh || !m.visible) return;
    const nm = (m.material && m.material.name) || '';
    const src = /Eyes/.test(nm) ? 'eyes' : /Regular|Superhero|SuperHero/.test(nm) ? 'skin' : beardSet.has(m) || /Hair|Beard/.test(nm) ? 'beard' : 'coif';
    const G = m.geometry, P = G.attributes.position, SI = G.attributes.skinIndex, SW = G.attributes.skinWeight;
    const names = m.skeleton.bones.map((b) => b && b.name);
    const keep = new Int32Array(P.count).fill(-1);
    const list = pts[src];
    // only vertices that are on the head: main bone Head or neck_01
    for (let i = 0; i < P.count; i++) {
      let bi = 0, bw = -1; for (let q = 0; q < 4; q++) { const w = SW.getComponent(i, q); if (w > bw) { bw = w; bi = SI.getComponent(i, q); } }
      const bn = names[bi];
      if (bn !== 'Head' && bn !== 'neck_01') continue;
      m.getVertexPosition(i, t); t.applyMatrix4(m.matrixWorld).applyMatrix4(frameInv);
      keep[i] = list.length / 3; list.push(t.x, t.y, t.z);
    }
    const I = G.index; if (!I) return;
    const tl = tris[src];
    for (let i = 0; i < I.count; i += 3) {
      const a = keep[I.getX(i)], b = keep[I.getX(i + 1)], c = keep[I.getX(i + 2)];
      if (a < 0 || b < 0 || c < 0) continue;
      for (const k of [a, b, c]) tl.push(list[k * 3], list[k * 3 + 1], list[k * 3 + 2]);
    }
  });
  const helm = findHelm(ch);
  const helmT = [], helmSlit = [];
  if (helm) {
    helm.updateWorldMatrix(true, true);
    const a = v3();
    helm.traverse((m) => {
      if (!m.isMesh || !m.visible) return;
      const P = m.geometry.attributes.position, I = m.geometry.index, n = I ? I.count : P.count;
      // 0 steel (the shell), 1 slit, 2 trim (band, ridge, crest, horns: gold, metalness 0.9 against the steel's 0.85)
      const kind = m.material && m.material.type === 'MeshBasicMaterial' ? 1 : m.material && m.material.metalness >= 0.88 ? 2 : 0;
      const M = new THREE.Matrix4().multiplyMatrices(frameInv, m.matrixWorld);
      for (let i = 0; i < n; i++) { a.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(M); helmT.push(a.x, a.y, a.z); if (i % 3 === 0) helmSlit.push(kind); }
    });
  }
  return { pts, tris, helmT, helmSlit, helm, scale: hs.y };
}

const REGIONS = ['crown', 'brow', 'temple', 'back', 'cheek', 'face', 'nape'];
function regionOf(azDeg, elDeg) {
  const a = Math.abs(azDeg);
  if (elDeg >= 55) return 'crown';
  if (elDeg >= 10) return a <= 35 ? 'brow' : a <= 125 ? 'temple' : 'back';
  return a <= 35 ? 'face' : a <= 125 ? 'cheek' : 'nape';
}

/** One frame: pokes, gaps per region, eyes. All mm. */
export function measureHelm(ch) {
  const g = gather(ch);
  if (!g.helm) return { helm: false };
  const skin = g.pts.skin;
  // the skull centre from the body: the middle of the head's outline (skin above the eyes), at the eye line
  const eyes = g.pts.eyes;
  let ey = 0, ez = 0, ne = 0, exL = [0, 0, 0, 0], exR = [0, 0, 0, 0];
  for (let i = 0; i < eyes.length; i += 3) { ey += eyes[i + 1]; ez += eyes[i + 2]; ne++; const s = eyes[i] >= 0 ? exL : exR; s[0] += eyes[i]; s[1] += eyes[i + 1]; s[2] += eyes[i + 2]; s[3]++; }
  ey /= ne || 1; ez /= ne || 1;
  let x0 = 9, x1 = -9, z0 = 9, z1 = -9, top = -9;
  for (let i = 0; i < skin.length; i += 3) {
    if (skin[i + 1] < ey) continue;
    x0 = Math.min(x0, skin[i]); x1 = Math.max(x1, skin[i]); z0 = Math.min(z0, skin[i + 2]); z1 = Math.max(z1, skin[i + 2]); top = Math.max(top, skin[i + 1]);
  }
  const C = [(x0 + x1) / 2, ey, (z0 + z1) / 2];
  const rel = (A) => { const o = new Float32Array(A.length); for (let i = 0; i < A.length; i += 3) { o[i] = A[i] - C[0]; o[i + 1] = A[i + 1] - C[1]; o[i + 2] = A[i + 2] - C[2]; } return o; };
  const HT = rel(g.helmT), hb = radialIndex(HT);
  const steel = (i) => g.helmSlit[i] === 0;   // pokes and gaps against the steel shell (trim sits on it)
  // ---- pokes
  const poke = {}, at = [];
  let worst = 0;
  // steel triangles by height, for the level test below the eye line
  const nT = HT.length / 9, tY0 = new Float32Array(nT), tY1 = new Float32Array(nT);
  for (let i = 0; i < nT; i++) { const o = i * 9; tY0[i] = Math.min(HT[o + 1], HT[o + 4], HT[o + 7]); tY1[i] = Math.max(HT[o + 1], HT[o + 4], HT[o + 7]); }
  for (const src of ['skin', 'eyes', 'beard', 'coif']) {
    const P = g.pts[src]; let n = 0, mx = 0, tot = 0;
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i] - C[0], y = P[i + 1] - C[1], z = P[i + 2] - C[2], r = Math.hypot(x, y, z);
      if (r < 1e-4) continue;
      const h = cast(HT, hb, x / r, y / r, z / r, steel);
      if (h.near === Infinity) continue;
      let d = r - h.near;
      if (y < 0 && d > 0) {
        // below the eye line a point is through the steel only if the steel is beside it at its own height (the
        // level ray from the head's middle line meets it first): what hangs below a guard's edge comes out under it
        const rh = Math.hypot(x, z); let lv = Infinity;
        if (rh > 1e-4) for (let t = 0; t < nT; t++) {
          if (!steel(t) || tY0[t] > y || tY1[t] < y) continue;
          const q = hitFrom(HT, t, 0, y, 0, x / rh, 0, z / rh); if (q > 0 && q < lv) lv = q;
        }
        d = lv === Infinity ? 0 : Math.min(d, rh - lv);
      }
      tot++;
      if (d > 0.002) { n++; if (d > mx) mx = d; if (d > 0.004) at.push([+(d * 1000).toFixed(1), src, ...[P[i], P[i + 1], P[i + 2]].map((q) => Math.round(q * 1000))]); }
    }
    poke[src] = { n, of: tot, mm: +(mx * 1000).toFixed(1) };
    worst = Math.max(worst, mx);
  }
  // ---- fit3: the band's stand-off. Every trim vertex in the band's height (15 to 75 mm over the eye line: the brim is
  // at +30) against the steel straight in from it (the ray from the centre): how far it stands out from the steel it
  // rides. A band that hugs the dome reads 1 to 4 mm; the helmfit band stood 12 to 15 mm off the dome's back, an open
  // gold flap in the big swings' side views.
  let bandMm = 0, bandN = 0, bandAt = null;
  for (let i = 0; i < HT.length; i += 3) {
    if (g.helmSlit[Math.floor(i / 9)] !== 2) continue;
    const x = HT[i], y = HT[i + 1], z = HT[i + 2];
    if (y < 0.015 || y > 0.075) continue;
    const r = Math.hypot(x, y, z); if (r < 1e-4) continue;
    const h = cast(HT, hb, x / r, y / r, z / r, steel);
    if (h.near === Infinity) continue;
    const lift = (r - h.near) * 1000;
    if (lift > 40) continue;   // a horn or a crest standing off the dome by design, not the band
    bandN++; if (lift > bandMm) { bandMm = lift; bandAt = [Math.round(x * 1000), Math.round(y * 1000), Math.round(z * 1000)]; }
  }
  // ---- gaps: the helm's nearest surface minus the head's outermost (coif and beard included)
  const all = [].concat(g.tris.skin, g.tris.eyes, g.tris.beard, g.tris.coif);
  const ST = rel(all), sb = radialIndex(ST);
  const skinOnly = rel(g.tris.skin), kb = radialIndex(skinOnly);
  const reg = Object.fromEntries(REGIONS.map((k) => [k, { n: 0, sum: 0, min: Infinity, max: -Infinity, skinSum: 0, skinN: 0 }]));
  for (let el = -45; el <= 88; el += 4) for (let az = -180; az < 180; az += 6) {
    const e = el * Math.PI / 180, a = az * Math.PI / 180;
    const dx = Math.cos(e) * Math.sin(a), dy = Math.sin(e), dz = Math.cos(e) * Math.cos(a);
    const h = cast(HT, hb, dx, dy, dz, steel);
    if (h.near === Infinity) continue;
    const s = cast(ST, sb, dx, dy, dz);
    if (s.far < 0) continue;
    const gap = (h.near - s.far) * 1000;
    const R = reg[regionOf(az, el)];
    R.n++; R.sum += gap; R.min = Math.min(R.min, gap); R.max = Math.max(R.max, gap);
    const k = cast(skinOnly, kb, dx, dy, dz);
    if (k.far > 0) { R.skinSum += (h.near - k.far) * 1000; R.skinN++; }
  }
  const gaps = {};
  for (const k of REGIONS) { const R = reg[k]; if (R.n) gaps[k] = { n: R.n, mean: +(R.sum / R.n).toFixed(1), min: +R.min.toFixed(1), max: +R.max.toFixed(1), skin: R.skinN ? +(R.skinSum / R.skinN).toFixed(1) : null }; }
  // ---- eyes: straight ahead, and the first steel above
  const eyeOut = [];
  for (const s of [exL, exR]) {
    if (!s[3]) continue;
    const E = [s[0] / s[3] - C[0], s[1] / s[3] - C[1], s[2] / s[3] - C[2]];
    // rays from the eye: shift the helm into the eye's frame
    const ET = new Float32Array(HT.length); for (let i = 0; i < HT.length; i += 3) { ET[i] = HT[i] - E[0]; ET[i + 1] = HT[i + 1] - E[1]; ET[i + 2] = HT[i + 2] - E[2]; }
    const n = ET.length / 9;
    // the nearest hit; but a slit anywhere along the ray counts (the slit is a dark bar laid on the plate, not a hole:
    // what matters is that it is in front of the eye)
    const ray = (dx, dy, dz) => {
      let best = Infinity, bi = -1, sb = Infinity, si = -1;
      for (let i = 0; i < n; i++) { const t = hitT(ET, i, dx, dy, dz); if (t <= 0) continue; if (t < best) { best = t; bi = i; } if (g.helmSlit[i] === 1 && t < sb) { sb = t; si = i; } }
      return si >= 0 ? { t: sb, i: si } : { t: best, i: bi };
    };
    let f = ray(0, 0, 1);
    let ahead = f.i < 0 ? 'open' : g.helmSlit[f.i] === 1 ? 'slit' : 'steel';
    // a slit within 8 degrees of straight ahead still lets the eye out (the head bone is not quite level with the gaze)
    for (let d = -8; ahead === 'steel' && d <= 8; d += 2) {
      const r = d * Math.PI / 180, q = ray(0, Math.sin(r), Math.cos(r));
      if (q.i >= 0 && g.helmSlit[q.i] === 1) { ahead = 'slit'; f = q; }
    }
    let brimDeg = null, brimMm = null, brimFwdMm = null;
    for (let d = 0; d <= 90; d += 2) {
      const r = d * Math.PI / 180, q = ray(0, Math.sin(r), Math.cos(r));
      if (q.i >= 0 && g.helmSlit[q.i] !== 1) { brimDeg = d; brimMm = +(q.t * Math.sin(r) * 1000).toFixed(1); brimFwdMm = +(q.t * Math.cos(r) * 1000).toFixed(1); break; }
    }
    eyeOut.push({ ahead, aheadMm: f.i < 0 ? null : +(f.t * 1000).toFixed(1), brimDeg, brimMm, brimFwdMm });
  }
  // the slit's height against the eye line (horizontal slit: slit triangles away from the middle)
  let sy = 0, sn = 0;
  for (let i = 0; i < g.helmSlit.length; i++) if (g.helmSlit[i] === 1) { const o = i * 9; if (Math.abs(HT[o]) > 0.02 || Math.abs(HT[o + 3]) > 0.02) { sy += HT[o + 1] + HT[o + 4] + HT[o + 7]; sn += 3; } }
  const slitDy = sn ? +((sy / sn) * 1000).toFixed(1) : null;   // relative to C, which is at the eye line
  at.sort((p, q) => q[0] - p[0]);
  // the worst pokes: [mm, source, x, y, z] in the Head bone's frame (mm), a few per height band
  const pokeAt = []; const seen = new Set();
  for (const p of at) { const k = p[1] + Math.round(p[3] / 20); if (seen.has(k)) continue; seen.add(k); pokeAt.push(p); if (pokeAt.length >= 6) break; }
  return { helm: true, worstPokeMm: +(worst * 1000).toFixed(1), poke, pokeAt, gaps, eyes: eyeOut, slitDy, band: bandN ? +bandMm.toFixed(1) : null, bandAt,
    head: { topMm: +((top - C[1]) * 1000).toFixed(1), widthMm: +((x1 - x0) * 1000).toFixed(1), depthMm: +((z1 - z0) * 1000).toFixed(1) }, scale: +g.scale.toFixed(3) };
}
