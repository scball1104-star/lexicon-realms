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
  // the authored guards' length (SPAN of AUTH.low) is drawn down to the foot
  return { style, y0, cz, A, Bf, Bb, H, F, top, bot, span, ly: (y0 - foot) / (AUTH.low * span), foot: foot - y0, eye: ey - y0, chin: chin - y0 };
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
  const smooth = (x, y, z, o) => {
    const s = fac(y), u = x / R, v = z / RZ, r = Math.hypot(u, v), g = r > 1e-6 ? r / sq(u, v) : 1;
    o[0] = x * s.x * g; o[1] = y * s.y; o[2] = z * (z >= 0 ? s.zf : s.zb) * g;
    return s;
  };
  return { fac, smooth };
}

/** Bend a helm (gear.js helm(), authored size, compacted) onto a fit. In place; returns the group. */
export function shapeHelm(g, f) {
  const { smooth } = mapper(f);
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
      if (N) {
        const nx = N.getX(i) / s.x, ny = N.getY(i) / s.y, nz = N.getZ(i) / (z >= 0 ? s.zf : s.zb), l = Math.hypot(nx, ny, nz) || 1;
        N.setXYZ(i, nx / l, ny / l, nz / l);
      }
    }
    P.needsUpdate = true; if (N) N.needsUpdate = true;
    m.geometry.computeBoundingBox(); m.geometry.computeBoundingSphere();
  });
  g.userData.fit = f;
  return g;
}
