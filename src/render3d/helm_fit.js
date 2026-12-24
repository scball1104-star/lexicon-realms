// Helm fit (helmfit, 2026-12-20): a helm is shaped for the head it sits on.
//
// Playtest 12/20: "the armor and mainly helmets they don't fit well on the characters". Every helm sat on the Head bone
// at one fixed offset and size (gear.js: pos [0, 0.165, 0.01], scale 0.9), made by eye for no body in particular: its
// crown floated 5 to 6 cm over the head, its brim sat 6 cm above the eyes, the slit of a closed helm 3 to 5 cm above
// them (blind), and the face plate cut into the mail coif under it. The female head is smaller, so worse.
//
// Now the head is measured once per body and head piece (cached): every vertex on the head (skin, eyes, beard, and
// the outfit's head piece, the coif worn under a helm) in the Head bone's own space, at rest. From it:
//   y0       the helm's base (its brim line): just above the brows (eye line + 30 mm)
//   dome     a half ellipsoid over everything above the brim with CLEAR (5 mm) to spare: half width A, half depth
//            front / back (Bf, Bb) about the head's own middle (cz), height H
//   ring     the guards, visor and face plate below the brim: down to the chin (F), round the cheeks, nose, beard and
//            coif in that span with the same CLEAR (rx, rzf, rzb)
// shapeHelm() bends the authored helm (gear.js helm(), drawn at the old size) onto those numbers, vertex by vertex,
// once when the hero is dressed: no per-frame work, no extra draw call. Horns, crest, ridge and band keep their own
// shape and stand-off (they ride the fitted dome); a slit is moved to the eye line.
import * as THREE from '../vendor/three/three.module.min.js';

export const CLEAR = 0.005;            // steel to head, metres
export const CLEAR_NECK = 0.012;       // more for what rides the neck (a coif's throat): it moves as the head turns
export const BROW = 0.03;              // brim line above the eye line
// the authored helm (gear.js helm): dome radius and depth factor, dome height, face plate length
export const AUTH = { r: 0.129, deep: 1.14, h: 0.15, low: 0.19, rigid: 0.9 };

const HEADISH = new Set(['Head', 'neck_01']);

/** Every vertex on the head, in the Head bone's space (metres), by source. Read from the posed skin (at rest when
 *  dressing). Exported for the tests and the audit. */
export function headPoints(ch) {
  const H = ch.bones && ch.bones.Head;
  if (!H) return null;
  ch.o.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(H.matrixWorld).invert();
  const beard = new Set();
  for (const p of (ch.meshes && ch.meshes.beard) || []) p.traverse((m) => beard.add(m));
  const out = { skin: [], eyes: [], beard: [], coif: [], neck: [], chin: [] };
  const t = new THREE.Vector3();
  ch.o.traverse((m) => {
    if (!m.isSkinnedMesh || !m.visible || !m.skeleton) return;
    const nm = (m.material && m.material.name) || '';
    const src = /Eyes/.test(nm) ? 'eyes' : /Regular|Superhero|SuperHero/.test(nm) ? 'skin' : beard.has(m) || /Hair|Beard/.test(nm) ? 'beard' : 'coif';
    const G = m.geometry, P = G.attributes.position, SI = G.attributes.skinIndex, SW = G.attributes.skinWeight;
    if (!P || !SI || !SW) return;
    const bones = m.skeleton.bones;
    const M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    for (let i = 0; i < P.count; i++) {
      let bi = 0, bw = -1;
      for (let q = 0; q < 4; q++) { const w = SW.getComponent(i, q); if (w > bw) { bw = w; bi = SI.getComponent(i, q); } }
      const b = bones[bi];
      if (!b || !HEADISH.has(b.name)) continue;
      m.getVertexPosition(i, t); t.applyMatrix4(M);
      if (src !== 'eyes' && b.name === 'neck_01') out.neck.push(t.x, t.y, t.z); else out[src].push(t.x, t.y, t.z);
      if (src === 'skin' && b.name === 'Head') out.chin.push(t.x, t.y, t.z);
    }
  });
  return out;
}

const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// the plan (seen from above) is a rounded square, not an ellipse: a head (and a coif over it) is boxy, and an ellipse
// round its corners stood 2 cm off the temples and brow
export const SQ = 2.6;
const sq = (u, v) => (Math.abs(u) ** SQ + Math.abs(v) ** SQ) ** (1 / SQ);   // 1 on the rim
/** how far down the guards reach, as a share of the brim-to-chin length (gear.js helm(): cheek guards 0.115 of 0.19,
 *  the sallet's tail about 0.125, a face plate all of it) */
export const FLARE = 1.2;
export const SPAN = { nasal: 0.6, sallet: 0.66, great: 1, crested: 1, horned: 1 };

/** The fit for a set of head points (headPoints) and a helm style, or null when there are no eyes to sit it by. */
export function fitFromPoints(hp, style = 'nasal') {
  const E = hp && hp.eyes;
  if (!E || !E.length) return null;
  let ey = 0, ez = 0; const ne = E.length / 3;
  for (let i = 0; i < E.length; i += 3) { ey += E[i + 1]; ez += E[i + 2]; }
  ey /= ne; ez /= ne;
  const y0 = ey + BROW;
  const all = [].concat(hp.skin, hp.eyes, hp.beard, hp.coif, hp.neck || []);
  const nHead = all.length - (hp.neck || []).length;   // points from here on ride the neck
  const clr = (i) => (i >= nHead ? CLEAR_NECK : CLEAR);
  // the head's middle front to back, and its outline, just above the brim
  let z0 = 9, z1 = -9, ax = 0;
  for (let i = 0; i < all.length; i += 3) { const y = all[i + 1]; if (y < y0 || y > y0 + 0.03) continue; z0 = Math.min(z0, all[i + 2]); z1 = Math.max(z1, all[i + 2]); ax = Math.max(ax, Math.abs(all[i])); }
  if (z1 < z0) return null;
  const cz = (z0 + z1) / 2;
  let A = ax, Bf = z1 - cz, Bb = cz - z0;
  // ---- the dome: every point above the brim inside it, CLEAR to spare (each point pushed out by CLEAR first)
  const up = [];
  for (let i = 0; i < all.length; i += 3) {
    const x = all[i], y = all[i + 1], z = all[i + 2] - cz;
    if (y < y0 - 0.005) continue;
    const dy = Math.max(0, y - y0), l = Math.hypot(x, dy, z) || 1;
    const c = clr(i);
    up.push(x + c * x / l, dy + c * dy / l, z + c * z / l);
  }
  // the dome's width and height trade off (wider, and a point high on the side needs less height): the smallest of
  // a few widths, by width plus height
  const plan = (x, z, k) => sq(x / (A * k), z / ((z >= 0 ? Bf : Bb) * k));
  let k0 = 1;
  for (let i = 0; i < up.length; i += 3) k0 = Math.max(k0, plan(up[i], up[i + 2], 1) / 0.97);
  let best = null;
  for (let k = k0; k <= k0 * 1.3; k *= 1.02) {
    let h = 0.06;
    for (let i = 0; i < up.length; i += 3) { const q = plan(up[i], up[i + 2], k); h = Math.max(h, up[i + 1] / Math.sqrt(Math.max(0.05, 1 - q * q))); }
    const cost = h + k * (A + (Bf + Bb) / 2) / 2;
    if (!best || cost < best.cost) best = { k, h, cost };
  }
  A *= best.k; Bf *= best.k; Bb *= best.k;
  let H = best.h;
  // ---- the ring below the brim: its top (t 0) and its foot (t = the style's span) each as wide and deep as needed
  let chin = Infinity;
  const C = hp.chin.length ? hp.chin : hp.skin;
  for (let i = 0; i < C.length; i += 3) if (Math.abs(C[i]) < 0.02 && C[i + 2] > ez - 0.02) chin = Math.min(chin, C[i + 1]);
  if (!Number.isFinite(chin)) chin = ey - 0.12;
  const F = Math.max(0.09, y0 - chin);
  const span = SPAN[style] || 1;
  // the ring is solved, then its foot is raised over anything it would have to flare past FLARE to clear (a robe's
  // high collar, the throat of a hood): the guards end where that starts, and it comes out under their edge
  let foot = y0 - span * F, top, bot;
  for (let round = 0; round < 3; round++) {
    top = { x: A, f: Bf, b: Bb }; bot = { x: A, f: Bf, b: Bb };
    const len = y0 - foot, low = [];
    for (let i = 0; i < all.length; i += 3) {
      const x = all[i], y = all[i + 1], z = all[i + 2] - cz;
      // only what the guards stand beside: what hangs below their foot (a mail bib, a beard) comes out under the edge
      if (y >= y0 - 0.005 || y < foot) continue;
      const l = Math.hypot(x, z) || 1, c = clr(i);
      low.push(x + c * x / l, (y0 - y) / len, z + c * z / l, y);
    }
    // the authored guards narrow 9% from top to foot; each point holds the end it is nearer to
    const fits = (i) => {
      const t = low[i + 1], x = low[i], z = low[i + 2], tp = 1 - 0.09 * t * span;
      const RX = (top.x + (bot.x - top.x) * t) * tp, RZ = (z >= 0 ? top.f + (bot.f - top.f) * t : top.b + (bot.b - top.b) * t) * tp;
      return { q: sq(x / RX, z / RZ), side: Math.abs(z) / RZ >= Math.abs(x) / RX ? (z >= 0 ? 'f' : 'b') : 'x', t };
    };
    for (let pass = 0; pass < 8; pass++) {
      let grew = false;
      for (let i = 0; i < low.length; i += 4) {
        const r = fits(i);
        if (r.q <= 1.0001) continue;
        grew = true;
        (r.t < 0.5 ? top : bot)[r.side] *= r.q * 1.0005;
      }
      for (const k3 of ['x', 'f', 'b']) bot[k3] = Math.max(bot[k3], top[k3] * 0.92);   // a foot never pinches in
      if (!grew) break;
    }
    let over = false;
    for (const k3 of ['x', 'f', 'b']) if (bot[k3] > top[k3] * FLARE) { bot[k3] = top[k3] * FLARE; over = true; }
    if (!over) break;
    // nor flares into a bell: the foot goes up to just over the highest point that even a full flare would not clear
    let hi = -Infinity;
    for (let i = 0; i < low.length; i += 4) {
      const t = low[i + 1], tp = 1 - 0.09 * t * span, z = low[i + 2];
      if (sq(low[i] / (top.x * FLARE * tp), z / ((z >= 0 ? top.f : top.b) * FLARE * tp)) > 1.0001) hi = Math.max(hi, low[i + 3]);
    }
    if (hi === -Infinity) break;
    foot = Math.min(y0 - 0.3 * span * F, hi + 0.006);
  }
  // guards wider than the dome at the brim (a bare head's ears) would pinch in under it: the dome's base widens to
  // them (the band covers 4%), and its height is found again for that width
  if (top.x > A * 1.04) {
    A = top.x; H = 0.06;
    for (let i = 0; i < up.length; i += 3) { const q = sq(up[i] / A, up[i + 2] / (up[i + 2] >= 0 ? Bf : Bb)); H = Math.max(H, up[i + 1] / Math.sqrt(Math.max(0.05, 1 - q * q))); }
  }
  // fit3: the dome follows the head's own outline: per height and direction (domeProfile) it is drawn in to what the
  // points there need (CLEAR kept), never out. The crown height and the brim line are the same as before.
  const prof = domeProfile(up, A, Bf, Bb, H);
  // the authored guards' length (SPAN of AUTH.low) is drawn down to the foot
  return { style, y0, cz, A, Bf, Bb, H, F, top, bot, span, ly: (y0 - foot) / (AUTH.low * span), foot: foot - y0, eye: ey - y0, chin: chin - y0, prof };
}

/** fit3: the dome's plan, per height and direction, as a share (at most 1) of the rounded square the dome would be:
 *  PROFILE.n rings from the brim (t 0) to the crown (t 1), PROFILE.m directions round the head. Each ring and direction
 *  is drawn in to what the head's points there (and a little either side: reach, in rings and directions) need, CLEAR
 *  kept; then smoothed (slack: how far a cell may sit inside its neighbours' mean) so the dome stays a curve; never
 *  under the floor. A skull is narrow at the temples and wide behind them, so a single rounded square stood 25 to 39
 *  mm off the temples (verify_helmfit). */
export const PROFILE = { n: 10, m: 36, slack: 0.7, floor: 0.6, reach: 0.75, reachDir: 1 };
export const BRIM_RING = { on: true, front: 40, floor: 0.9 };   // fit4: degrees either side of straight ahead kept whole; least share
const authR = (t) => (0.128 * Math.sqrt(Math.max(0, 1 - t * t)) + 0.001) / AUTH.r;   // the authored dome's plan radius at t, as a share of its base
const dirOf = (u, v) => ((Math.atan2(u, v) / (Math.PI * 2)) % 1 + 1) % 1;   // 0..1 round the head, 0 straight ahead
export function domeProfile(up, A, Bf, Bb, H, P = PROFILE) {
  const n = P.n, m = P.m, need = new Float64Array((n + 1) * m);
  for (let i = 0; i < up.length; i += 3) {
    const u = up[i] / A, v = up[i + 2] / (up[i + 2] >= 0 ? Bf : Bb), t = Math.min(1, up[i + 1] / H), q = sq(u, v);
    const fr = t * n, fd = dirOf(u, v) * m;
    for (let k = Math.max(0, Math.floor(fr - P.reach)); k <= Math.min(n, Math.ceil(fr + P.reach)); k++) {
      const base = Math.max(0.05, authR(Math.min(0.995, Math.max(t, k / n))));
      for (let j = Math.floor(fd - P.reachDir); j <= Math.ceil(fd + P.reachDir); j++) {
        const c = k * m + ((j % m) + m) % m;
        need[c] = Math.max(need[c], q / base);
      }
    }
  }
  const S = Array.from(need, (x) => Math.min(1, Math.max(P.floor, x)));
  const at = (k, j) => S[k * m + ((j % m) + m) % m];
  for (let pass = 0; pass < 4; pass++) for (let k = 0; k <= n; k++) for (let j = 0; j < m; j++) {
    const nb = [at(k, j - 1), at(k, j + 1)]; if (k > 0) nb.push(at(k - 1, j)); if (k < n) nb.push(at(k + 1, j));
    const mean = nb.reduce((x, y) => x + y, 0) / nb.length, c = k * m + j;
    S[c] = Math.min(1, Math.max(S[c], P.slack * mean + (1 - P.slack) * S[c]));
  }
  for (let j = 0; j < m; j++) S[n * m + j] = Math.max(...Array.from({ length: m }, (_, q) => at(n, q)));   // the crown is one point
  // the brim ring stays as it was in front: the visor, nose bar and face plate's middle hang from it as single tall pieces
  // (a draw-in there pulled a face plate's whole upper half in onto the nose). fit4: at the temples and the back it is
  // drawn in like the rings over it, never under BRIM_RING.floor, and the steel just under the brim follows over 3 cm
  // (shapeHelm): it stood 33 to 38 mm off the temples at rest (helm_measure, the brim ring was the widest point, set by
  // the ears behind)
  for (let j = 0; j < m; j++) {
    const d = Math.min(j, m - j) / m * 360, lock = 1 - sm(BRIM_RING.front, BRIM_RING.front + 20, d);
    S[j] = BRIM_RING.on ? Math.max(lock, BRIM_RING.floor, S[j]) : 1;
  }
  return { n, m, s: S.map((x) => +x.toFixed(4)) };
}
/** the profile's share at height t (0..1 of H) and plan direction (u, v) */
function profAt(pf, t, u, v) {
  if (!pf) return 1;
  const { n, m, s } = pf, fr = Math.max(0, Math.min(1, t)) * n, k = Math.min(n - 1, Math.floor(fr)), a = fr - k;
  const fd = dirOf(u, v) * m, j = Math.floor(fd), b = fd - j, J = (q) => ((q % m) + m) % m;
  const row = (kk) => s[kk * m + J(j)] * (1 - b) + s[kk * m + J(j + 1)] * b;
  return row(k) * (1 - a) + row(k + 1) * a;
}

const pointCache = new Map(), fitCache = new Map();
/** The fit for this hero's head and a helm style. The head is measured once per key (body, head piece, beard). */
export function helmFit(ch, key, style = 'nasal') {
  const fk = key + '|' + style;
  if (key && fitCache.has(fk)) return fitCache.get(fk);
  let hp = key ? pointCache.get(key) : null;
  if (!hp) { hp = headPoints(ch); if (key) pointCache.set(key, hp); }
  const f = fitFromPoints(hp, style);
  if (key) fitCache.set(fk, f);
  return f;
}
export const helmFitKey = (spec) => JSON.stringify([spec.base, spec.beard || null, spec.outfit ? spec.outfit.shapeKey : null, spec.parts ? spec.parts.head || null : null]);

/** Authored helm point -> fitted point (Head bone space, relative to [0, y0, cz]). */
function mapper(f) {
  const R = AUTH.r, RZ = AUTH.r * AUTH.deep;
  const up = { x: f.A / R, y: f.H / AUTH.h, zf: f.Bf / RZ, zb: f.Bb / RZ };
  const ly = f.ly;
  const fac = (y) => {
    if (y >= 0) return up;
    // below the brim: from the top of the ring to its foot (authored), blended into the dome over the first 3 cm
    const t = Math.min(1, -y / (AUTH.low * f.span)), w = sm(0, -0.03, y);
    const lo = { x: (f.top.x + (f.bot.x - f.top.x) * t) / R, zf: (f.top.f + (f.bot.f - f.top.f) * t) / RZ, zb: (f.top.b + (f.bot.b - f.top.b) * t) / RZ };
    return { x: up.x + (lo.x - up.x) * w, zf: up.zf + (lo.zf - up.zf) * w, zb: up.zb + (lo.zb - up.zb) * w, y: ly };
  };
  // the plan's rounded square: a point on the authored circle is pushed out to it (1 on the axes, ~8% at 45 degrees)
  // fit3: above the brim the plan is drawn in by the dome's profile at that height and direction (f.prof)
  const smooth = (x, y, z, o) => {
    const s = fac(y), u = x / R, v = z / RZ, r = Math.hypot(u, v), g = r > 1e-6 ? r / sq(u, v) : 1;
    const p = !f.prof ? 1 : y > 0 ? profAt(f.prof, y / AUTH.h, u, v) : 1 + (profAt(f.prof, 0, u, v) - 1) * (1 - sm(0, -0.03, y));
    o[0] = x * s.x * g * p; o[1] = y * s.y; o[2] = z * (z >= 0 ? s.zf : s.zb) * g * p;
    return s;
  };
  return { fac, smooth };
}

/** Bend a helm (gear.js helm(), authored size, compacted) onto a fit. In place; returns the group. */
export function shapeHelm(g, f) {
  const { smooth } = mapper(f);
  // fit3: normals through the map's own slope (numerically: the rounded square, the profile and the scales all bend
  // the surface), so the steel shades as the shape it now has
  const e = 2e-4, J = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], t1 = [0, 0, 0], t2 = [0, 0, 0];
  const normalAt = (x, y, z, nx, ny, nz, out) => {
    for (let c = 0; c < 3; c++) {
      smooth(x + (c === 0 ? e : 0), y + (c === 1 ? e : 0), z + (c === 2 ? e : 0), t1); smooth(x - (c === 0 ? e : 0), y - (c === 1 ? e : 0), z - (c === 2 ? e : 0), t2);
      for (let r = 0; r < 3; r++) J[r][c] = (t1[r] - t2[r]) / (2 * e);
    }
    // the normal goes through the inverse transpose: cofactors of J
    const C = (r, c) => { const a = [0, 1, 2].filter((q) => q !== r), b = [0, 1, 2].filter((q) => q !== c); return J[a[0]][b[0]] * J[a[1]][b[1]] - J[a[0]][b[1]] * J[a[1]][b[0]]; };
    let X = C(0, 0) * nx - C(0, 1) * ny + C(0, 2) * nz, Y = -C(1, 0) * nx + C(1, 1) * ny - C(1, 2) * nz, Z = C(2, 0) * nx - C(2, 1) * ny + C(2, 2) * nz;
    const det = J[0][0] * C(0, 0) - J[0][1] * C(0, 1) + J[0][2] * C(0, 2); if (det < 0) { X = -X; Y = -Y; Z = -Z; }
    const l = Math.hypot(X, Y, Z) || 1; out[0] = X / l; out[1] = Y / l; out[2] = Z / l;
  };
  const nn = [0, 0, 0];
  const R = AUTH.r, RZ = AUTH.r * AUTH.deep, o = [0, 0, 0], a = [0, 0, 0];
  g.traverse((m) => {
    if (!m.isMesh) return;
    const P = m.geometry.attributes.position, N = m.geometry.attributes.normal;
    const slit = m.material && m.material.type === 'MeshBasicMaterial';
    // a slit is moved to the eye line (its own height kept)
    let sy = 0;
    if (slit) {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < P.count; i++) if (Math.abs(P.getX(i)) > 0.02) { lo = Math.min(lo, P.getY(i)); hi = Math.max(hi, P.getY(i)); }
      if (Number.isFinite(lo)) { smooth(0, (lo + hi) / 2, 0.14, o); sy = f.eye - o[1]; }
    }
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const q = y > 0.004 ? Math.sqrt((x / R) ** 2 + (z / RZ) ** 2 + (y / AUTH.h) ** 2) : 0;
      let s;
      if (q > 1.02 && !slit && y > 0.03) {
        // outside the dome and above the band (ridge, crest, horns): ride the fitted dome, keep the old shape and
        // stand-off. The band, visor and face plate tops below stay on the smooth fit together, so they keep their
        // order (a rigid band sat inside a scaled visor and showed through it in teeth)
        s = smooth(x / q, y / q, z / q, a);
        P.setXYZ(i, a[0] + (x - x / q) * AUTH.rigid, a[1] + (y - y / q) * AUTH.rigid, a[2] + (z - z / q) * AUTH.rigid);
        continue;
      }
      s = smooth(x, y, z, o);
      P.setXYZ(i, o[0], o[1] + sy, o[2]);
      if (N) { normalAt(x, y, z, N.getX(i), N.getY(i), N.getZ(i), nn); N.setXYZ(i, nn[0], nn[1], nn[2]); }
    }
    P.needsUpdate = true; if (N) N.needsUpdate = true;
    m.geometry.computeBoundingBox(); m.geometry.computeBoundingSphere();
  });
  g.userData.fit = f;
  return g;
}

// ---------------------------------------------------------------- fit3: the two legendary head pieces
// The Cowl of the Unwritten Step and the Surveyor's Brim sat on the Head bone at fixed offsets made for no head: the
// cowl's crown stood 13 to 15 cm over the head and its sides 12 to 14 cm off the temples (a bubble), the brim's hat sat
// with its brim 9 cm over the eyes and its closed brim and band discs cut through the skull (43 to 56 mm). Both are now
// seated from the same head measure as a helm (helmFit, the nasal fit: y0 the brim line, eye the eye line under it,
// A / Bf / Bb the head's half width and depths with CLEAR, H the crown over y0, cz the head's middle front to back).
export const COWL = { room: 0.022, plug: 0.012, min: 0.55 };
const COWL_R = [0.19 * 1.02, 0.19 * 1.12, 0.19 * 1.24], COWL_C = [0, -0.01, 0.025], COWL_PLUG = 0.172;
/** The cowl (legend_kit.js unwrittenCowl: a shell 0.19 x [1.02, 1.12, 1.24] round [0, -0.01, 0.025], its face plug at
 *  z 0.172) shrunk as far as the head lets it: the smallest scale (one for all three axes, so the hood keeps its shape)
 *  whose shell holds every head point with COWL.room to spare, its plug just in front of the nose and centred a little
 *  under the eye line. hp: the head points the fit came from. Returns the Head socket's pos (the old seat with no fit). */
export function seatCowl(g, f, hp) {
  if (!f || !hp) return [0, 0.165, 0.01];
  const pts = [hp.skin, hp.coif, hp.beard, hp.neck];
  let nose = -Infinity;
  for (let i = 0; i < hp.skin.length; i += 3) nose = Math.max(nose, hp.skin[i + 2]);
  const eyeY = f.y0 + f.eye, py = eyeY - 0.02;
  for (let k = COWL.min; k <= 1.0001; k += 0.01) {
    const pz = nose + COWL.plug - COWL_PLUG * k, c = [0, py + COWL_C[1] * k, pz + COWL_C[2] * k], r = COWL_R.map((x) => x * k - COWL.room);
    const r0 = COWL_R.map((x) => x * k - 0.005), rim = c[1] - COWL_R[1] * k * 0.81 + 0.01;   // the shell's foot (it runs to 0.8 pi)
    let ok = true;
    for (const a of pts) {
      for (let i = 0; i < a.length && ok; i += 3) {
        if (a[i + 1] < rim) continue;   // under the hood's rim
        // below the jaw the hood falls close round the neck (room 5 mm there)
        const q = a[i + 1] > eyeY - 0.05 ? r : r0;
        if (((a[i] - c[0]) / q[0]) ** 2 + ((a[i + 1] - c[1]) / q[1]) ** 2 + ((a[i + 2] - c[2]) / q[2]) ** 2 > 1) ok = false;
      }
      if (!ok) break;
    }
    if (ok) { g.scale.setScalar(k); return [0, py, pz]; }
  }
  return [0, 0.165, 0.01];
}
/** The brim (margin_legends.js surveyorsBrim: brim at y 0.02, crown 0.105 to 0.125 round from y 0.025): its brim 4 cm
 *  over the eye line, the crown as wide as the head needs, the lens on its arm in front of the right eye. */
export const BRIM = { overEye: 0.04, lensUnder: 0.007 };
export function seatBrim(h, f) {
  if (!f) return [0, 0.172, 0.01];
  const eyeY = f.y0 + f.eye, y = eyeY + BRIM.overEye - 0.02;
  const s = Math.max(1, (Math.max(f.A, f.Bf, f.Bb) + 0.005) / 0.125);
  h.scale.set(s, 1, s);
  const { lens, glass, arm } = h.userData;
  if (lens && glass && arm) {
    const ly = eyeY - BRIM.lensUnder - y, top = 0.02 - 0.009, bot = ly + 0.025;
    lens.position.y = glass.position.y = ly;
    arm.position.y = (top + bot) / 2; arm.scale.y = Math.max(0.1, (top - bot) / 0.09);
  }
  return [0, y, 0.01];
}

// ---------------------------------------------------------------- fit3: the chin under a face plate
// A closed helm's plate comes down to the chin and the mail bib under it lies on the chest. The Warden's overhead cut
// (LR_Shield_Overhead, LR_TwoHand_Overhead) tucks the chin 19 to 22 degrees in its wind-up (every other clip at most
// 14), and the bib came 17 to 18 mm out through the plate's edge (male Strong and Stout, verify_helmfit). Under a face
// plate the chin tucks at most CHIN.max (radians) against the upper back (spine_03); the rest of the clip is untouched.
export const CHIN = { max: 15 * Math.PI / 180 };
const cq = new THREE.Quaternion(), cs = new THREE.Quaternion(), cz = new THREE.Vector3(), cx = new THREE.Vector3(), cy = new THREE.Vector3(), cw = new THREE.Vector3(), ct = new THREE.Vector3();
/** ch.post hook: the Head's tuck held to CHIN.max. keep: grip_fit.js keepWrist for the Head (restored before the clip). */
export function chinUnderPlate(ch, keep) {
  const H = ch.bones && ch.bones.Head, S = ch.bones && ch.bones.spine_03;
  if (!H || !S || !ch.post) return null;
  const K = keep(ch, H), rec = { tuck: 0, held: 0 };
  ch.post.push(() => {
    S.getWorldQuaternion(cs); cx.set(1, 0, 0).applyQuaternion(cs); cy.set(0, 1, 0).applyQuaternion(cs); cz.set(0, 0, 1).applyQuaternion(cs);
    H.getWorldQuaternion(cq); cw.set(0, 0, 1).applyQuaternion(cq);
    const a = cw.dot(cx), b = cw.dot(cy), c = cw.dot(cz), pitch = Math.atan2(-b, c);
    rec.tuck = pitch; rec.held = 0;
    if (pitch <= CHIN.max) return;
    const m = Math.hypot(b, c);
    ct.copy(cx).multiplyScalar(a).addScaledVector(cy, -m * Math.sin(CHIN.max)).addScaledVector(cz, m * Math.cos(CHIN.max)).normalize();
    rec.held = pitch - CHIN.max;
    K.begin();
    cs.setFromUnitVectors(cw, ct); cq.premultiply(cs); H.parent.getWorldQuaternion(cs);
    H.quaternion.copy(cs.invert().multiply(cq));
    K.end();
    H.updateMatrixWorld(true);
  });
  return (ch.chin = rec);
}
