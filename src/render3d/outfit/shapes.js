// Outfit shapes: every garment piece, built from the body analysis (body.js) with the soup core (soup.js).
//
// Two families:
//   shell pieces   the body's own surface, cut by fields (keep where every field >= 0), pushed out along the welded
//                  normals by an offset (by band, for layered plates), trims and stitching along the cut edges, a lip
//                  down to the body on every open edge. Skin weights are the body's (interpolated on the cut lines).
//   ring pieces    generated round the trunk from the body's cross-sections: skirts, robes, coat tails, tabards,
//                  tassets (hips, analytic pelvis/thigh weights), belts and collars (nearest-body weights), buckles and
//                  emblems (rigid on the nearest body point).
//
//   buildPiece(A, def) -> { mat, data: { P, N, J, W, D, I }, cover: Set(body vertex) }
// def: one entry of an outfit (catalog.js): { shape, mat, ...params }. Params are fractions or metres relative to the
// body's landmarks (A.L), so the same def fits both bases.
import * as THREE from '../../vendor/three/three.module.min.js';
import { SECT } from './body.js';
import { bodySoup, clip, slice, paint, exportPiece, newId } from './soup.js';
import { channelOf } from './material.js';
import { lapOffsets } from './lap.js';
import { pushRadii, drapeShares, armRadii } from './push.js';

const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const hash3 = (p) => { const s = Math.sin(p[0] * 127.1 + p[1] * 311.7 + p[2] * 74.7) * 43758.5453; return s - Math.floor(s); };

// ---------------------------------------------------------------- fields (corner -> metres, keep >= 0)
const F = {
  below: (h) => (c) => h - c.p[1],
  above: (h) => (c) => c.p[1] - h,
  axBelow: (x) => (c) => x - Math.abs(c.p[0]),
  axAbove: (x) => (c) => Math.abs(c.p[0]) - x,
  front: (z) => (c) => c.p[2] - z,
  back: (z) => (c) => z - c.p[2],
  sphere: (cx, cy, cz, r) => (c) => r - Math.hypot(Math.abs(c.p[0]) - cx, c.p[1] - cy, c.p[2] - cz),
  union: (f, g) => (c) => Math.max(f(c), g(c)),
  inter: (f, g) => (c) => Math.min(f(c), g(c)),
  not: (f) => (c) => -f(c),
  band: (dir, d0, w, mirror = false) => (c) => { const x = mirror ? Math.abs(c.p[0]) : c.p[0]; return w / 2 - Math.abs(x * dir[0] + c.p[1] * dir[1] + c.p[2] * dir[2] - d0); },
};
export { F };

/** The torso clear of the head and the arms: keep a neckline (crew, v, high, bare) and sleeves to a fraction of the arm. */
function neckField(A, neck = 'crew') {
  const L = A.L;
  const y0 = neck === 'high' ? L.neck + 0.05 : neck === 'bare' ? L.armY - 0.01 : L.neck - 0.035;
  const vDepth = neck === 'v' ? 0.11 : neck === 'scoop' ? 0.06 : 0;
  return (c) => {
    const ax = Math.abs(c.p[0]);
    const cut = y0 - vDepth * sm(-0.02, 0.06, c.p[2]) * Math.max(0, 1 - ax / 0.09) - c.p[1];
    return Math.max(cut, ax - (neck === 'bare' ? L.shoulderX * 0.7 : 0.13));
  };
}
/** Clear of the arms: the shoulder-joint width only near arm height (wide hips below stay in). */
const noArms = (L, k = 0.8) => (c) => Math.max(L.shoulderX * k - Math.abs(c.p[0]), (L.armY - 0.1) - c.p[1]);
// fit4: clear of the armpit. A mantle or a hood's drape built on the T-pose body ran down the side of the chest under
// the arm, and when the arms come down (idle, the run) or forward (aim, cast) the arm closes over it: the armpit was
// where 85% of a mantle's sunk vertices were (male Mender Stout; a hood's drape the same). Keep where the piece is
// inside the shoulder's width or above the arm's underside, the corner between rounded (r).
export const ARMPIT = { on: true, x: 0.05, y: 0.035, r: 0.025 };
const noArmpit = (L) => (c) => {
  const a = L.shoulderX - ARMPIT.x - Math.abs(c.p[0]), b = c.p[1] - (L.armY - ARMPIT.y), r = ARMPIT.r;
  return Math.hypot(Math.max(0, a + r), Math.max(0, b + r)) - r;
};
// ---------------------------------------------------------------- cloth that hangs (bodyfit, 2026-12-21)
// A shell follows the skin at a fixed distance, so a robe showed the belly's muscles, the breasts and the seat, and a
// breastplate looked like silver paint ("clothing not where it's supposed to be", playtest 12/21). `loose` (0 to 1, the
// same for every piece of an outfit, so the layers keep their order) fills the hollows: the trunk out to its own
// outline (body.js section), and down from the chest as cloth falls, drawn in again at the belt; arms and legs to round
// tubes. The filled shell's normals are taken from its own faces, so the light shows cloth, not skin.
const LOOSE_SHAPES = new Set(['torso', 'cuirass', 'lames', 'trousers', 'bracers', 'pauldron', 'mantle', 'strap', 'panel']);
// visuals4 (playtest 12/24, the New Character Warden: "that looks like he has tits"): on the male body the cloth and
// plate over the chest still showed the pecs as two mounds, each with a crease under it: the fall below (looseFill)
// let the cloth draw in 5 mm for every cm it drops, steeper than the skin under a pec, so the crease stayed; and the
// cuirass stood 14 mm further out wherever the skin faced forward, which is the pecs' fronts and not their undersides,
// so a breastplate was moulded into two cups. On the male body, over the chest's front: the cloth falls from the chest
// at `slope` (m in per m down) for its first `reach` m down (the old fall after that, so the cloth over the belly does
// not stand further out: a seated or crouched hero's thighs reach it), through the `band` (m under spine_03, where it
// eases back to the old fall), and the cuirass stands out by how far round the front of the trunk it is (`plate`), not
// by the skin's normal. The female body is unchanged.
export const CHEST = { on: true, slope: 0.12, band: [0.2, 0.1], reach: 0.1, plate: true };
const FRONT = Float32Array.from({ length: SECT }, (_, k) => sm(0.15, 0.6, Math.cos((k / SECT) * Math.PI * 2)));
const maleChest = (A) => CHEST.on && A.key === 'male';
function limbTable(A, at, near, step = 0.02) {
  // the outermost skin (90th percentile) round a limb's middle, slice by slice: [middle b, middle c, radius]
  const S = new Map();
  for (let i = 0; i < A.count; i++) {
    const q = at(A.pos[i * 3], A.pos[i * 3 + 1], A.pos[i * 3 + 2]); if (!q || !near(q)) continue;
    const k = Math.round(q[0] / step); if (!S.has(k)) S.set(k, []); S.get(k).push(q);
  }
  const T = new Map();
  for (const [k, l] of S) {
    let b = 0, c = 0; for (const q of l) { b += q[1]; c += q[2]; } b /= l.length; c /= l.length;
    const r = l.map((q) => Math.hypot(q[1] - b, q[2] - c)).sort((x, y) => x - y);
    T.set(k, [b, c, r[Math.floor((r.length - 1) * 0.9)]]);
  }
  return (u) => {
    const f = u / step, k0 = Math.floor(f), a = T.get(k0), b = T.get(k0 + 1); if (!a || !b) return a || b || null;
    const t = f - k0; return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  };
}
function looseFill(A) {
  if (A._loose) return A._loose;
  const L = A.L, beltY = lerp(L.pelvis, L.waist, 0.55), pit = L.armY - 0.1, male = maleChest(A);
  const arm = limbTable(A, (x, y, z) => (Math.abs(x) > L.shoulderX ? [Math.abs(x), y, z] : null), (q) => q[0] < L.wristX + 0.02 && Math.abs(q[1] - L.armY) < 0.12);
  const leg = limbTable(A, (x, y, z) => (y < L.crotch + 0.02 ? [y, Math.abs(x), z] : null), (q) => q[0] > L.ankle - 0.02);
  // the trunk's outline and the fall from above it, once per 1 cm of height and 32 angles
  const memo = new Map();
  const ringAt = (iy) => {
    let r = memo.get(iy); if (r) return r;
    const y = iy / 100, hip = (h) => (h > L.armY - 0.16 ? L.shoulderX * 0.82 : 0.6), s = A.section(y, 0.02, hip(y));
    r = { r: Float32Array.from(s.r), cz: s.cz }; const blouse = sm(beltY + 0.04, beltY + 0.13, y);
    const ck = male ? sm(L.chest - CHEST.band[0], L.chest - CHEST.band[1], y) * (0.5 - CHEST.slope) : 0;   // visuals4: the fall off a man's chest
    if (blouse > 0) for (let h = 0.02; h <= 0.2 && y + h < pit; h += 0.02) { const q = A.section((iy + Math.round(h * 100)) / 100, 0.02, hip(y + h)); for (let k = 0; k < SECT; k++) r.r[k] = Math.max(r.r[k], s.r[k] + blouse * (q.r[k] + (q.cz - s.cz) * Math.cos(k / SECT * Math.PI * 2) - 0.5 * h + ck * FRONT[k] * Math.min(h, CHEST.reach) - s.r[k])); }
    memo.set(iy, r); return r;
  };
  const trunk = (c) => {
    const y = Math.min(c.p[1], pit), f = y * 100, i0 = Math.floor(f), t = f - i0, one = (R) => {
      const x = c.p[0], z = c.p[2] - R.cz, a = ((Math.atan2(x, z) / (Math.PI * 2)) % 1 + 1) % 1 * SECT, k = Math.floor(a) % SECT;
      return lerp(R.r[k], R.r[(k + 1) % SECT], a - Math.floor(a)) - Math.hypot(x, z);
    };
    return lerp(one(ringAt(i0)), one(ringAt(i0 + 1)), t) * sm(L.armY + 0.0, pit, c.p[1]) * sm(beltY - 0.07, beltY - 0.01, c.p[1]) *   // under the belt the skirts hang over it: close to the body there
      (1 - sm(L.shoulderX * 0.8, L.shoulderX, Math.abs(c.p[0])) * sm(pit - 0.04, pit, c.p[1]));
  };
  const tube = (T, u, b, c) => { const m = T(u); return m ? m[2] - Math.hypot(b - m[0], c - m[1]) : 0; };
  return (A._loose = (c) => {
    const x = Math.abs(c.p[0]), y = c.p[1];
    const ka = sm(L.shoulderX + 0.01, L.shoulderX + 0.06, x) * (y > L.armY - 0.13 ? 1 : 0), kl = sm(L.crotch, L.crotch - 0.06, y);
    let v = 0;
    if (ka > 0) v = ka * tube(arm, x, y, c.p[2]);
    else if (y > L.crotch - 0.06) v = (1 - kl) * Math.max(0, trunk(c));
    if (kl > 0) v += kl * Math.max(0, tube(leg, y, x, c.p[2]));
    return Math.max(0, Math.min(0.09, v));
  });
}
/** normals of the shell's own faces (its first `n` triangles), welded where corners meet */
function renorm(d, n) {
  const W = new Map(), key = (i) => `${Math.round(d.P[i * 3] * 5e3)},${Math.round(d.P[i * 3 + 1] * 5e3)},${Math.round(d.P[i * 3 + 2] * 5e3)}`, ids = new Map();
  const P = d.P;
  for (let t = 0; t < n * 3; t += 3) {
    const [a, b, c] = [d.I[t], d.I[t + 1], d.I[t + 2]];
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const f = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const i of [a, b, c]) { let k = ids.get(i); if (!k) { k = key(i); ids.set(i, k); } let w = W.get(k); if (!w) W.set(k, w = [0, 0, 0]); w[0] += f[0]; w[1] += f[1]; w[2] += f[2]; }
  }
  for (const [i, k] of ids) { const w = W.get(k), l = Math.hypot(w[0], w[1], w[2]); if (l > 1e-12 && w[0] * d.N[i * 3] + w[1] * d.N[i * 3 + 1] + w[2] * d.N[i * 3 + 2] > 0) for (let q = 0; q < 3; q++) d.N[i * 3 + q] = w[q] / l; }
}

const armX = (L, f) => L.shoulderX + (L.wristX - L.shoulderX) * f;
const legY = (L, f) => L.crotch - (L.crotch - (L.ankle + 0.04)) * f;   // 0 = crotch, 1 = ankle

// ---------------------------------------------------------------- shell pieces
/** The fields, trim edges and offsets of each shell shape. Returns { fields: [{ f, trim }], off(c, band), bands } */
const SHELL = {
  // shirt / tunic / jerkin / robe top / coat body: torso with sleeves; hem a fraction down the legs (0 crotch, 1 ankle)
  torso(A, d) {
    const L = A.L;
    const hemY = d.hem == null ? L.pelvis - 0.06 : d.hem < 0 ? lerp(L.pelvis, L.waist, -d.hem) : legY(L, d.hem);
    const sleeve = d.sleeve == null ? 1 : d.sleeve;
    const fields = [
      { f: F.above(hemY), trim: d.trimHem !== false },
      { f: neckField(A, d.neck), trim: d.trimNeck !== false },
      { f: sleeve <= 0 ? F.axBelow(L.shoulderX * 0.82) : F.axBelow(armX(L, Math.min(sleeve, 0.97))), trim: d.trimSleeve !== false },
    ];
    if (d.open) fields.push({ f: (c) => Math.max(Math.abs(c.p[0]) - d.open, -c.p[2] + 0.02, c.p[1] - (d.openTop || L.chest)), trim: true });
    return { fields, off: d.off || 0.008 };
  },
  // breastplate / cuirass: chest to waist, stops at the arm holes; the front bulges
  cuirass(A, d) {
    const L = A.L;
    const fields = [
      { f: F.above(lerp(L.pelvis, L.waist, d.low == null ? 0.6 : d.low)), trim: true },
      { f: neckField(A, d.neck || 'crew'), trim: true },
      { f: (c) => (L.shoulderX * 0.78 - Math.abs(c.p[0])) + Math.max(0, c.p[1] - L.armY) * 0.6, trim: true },
    ];
    const base = d.off || 0.026;
    // visuals4: on the male body the plate's front stands out by how far round the front of the trunk it is (smooth,
    // a barrel), not by the skin's normal (two cups over the pecs)
    const front = maleChest(A) && CHEST.plate ? (c) => Math.max(0, c.p[2] / (Math.hypot(c.p[0], c.p[2]) || 1)) : (c) => Math.max(0, c.n[2]);
    return { fields, off: (c) => base + 0.014 * front(c) * sm(L.waist, L.chest, c.p[1]) };
  },
  // lames / faulds: horizontal plate bands that overlap downward
  lames(A, d) {
    const L = A.L;
    const top = lerp(L.pelvis, L.waist, d.top == null ? 0.7 : d.top), bot = d.bot == null ? L.pelvis - 0.1 : legY(L, d.bot);
    const n = d.n || 3, h = (top - bot) / n;
    const fields = [{ f: F.above(bot), trim: true }, { f: F.below(top), trim: false }, { f: noArms(L, 0.8), trim: false }];
    const base = d.off || 0.03;
    return { fields, off: (c, band) => base + 0.012 * Math.max(0, Math.min(1, (top - band * h - c.p[1]) / h)),
      bands: { f: (c) => c.p[1], cuts: Array.from({ length: n - 1 }, (_, i) => top - (i + 1) * h), of: (y) => Math.max(0, Math.min(n - 1, Math.floor((top - y) / h))) } };
  },
  trousers(A, d) {
    const L = A.L;
    const bottom = legY(L, d.len == null ? 1 : d.len);
    const fields = [{ f: F.below(lerp(L.pelvis, L.waist, d.rise == null ? 0.7 : d.rise)), trim: !!d.front }, { f: F.above(bottom), trim: d.trimHem !== false }, { f: noArms(L, 0.9), trim: false }];
    if (d.front) fields.push({ f: F.front(L.calfZ + 0.01), trim: true });   // cuisses: the thigh's front only
    return { fields, off: d.off || 0.007 };
  },
  boots(A, d) {
    const L = A.L;
    const top = lerp(L.ankle + 0.06, L.knee - 0.02, d.top == null ? 0.6 : d.top);
    // bodyfit: the shaft only; the foot is a shoe of its own (shoePiece), so no boot shows heel, arch and toes
    const fields = [{ f: F.below(top), trim: true }, { f: noArms(L, 0.9), trim: false }, { f: F.above(L.ankle - 0.012), trim: false }];
    const base = d.off || 0.012, cuff = d.cuff || 0;
    // outfit2: a boot is not a smooth shell any more. A sole welt round the foot (stepped out, dark and scuffed), an
    // ankle strap (trim, stepped out), a second strap up the shin on tall boots, and the turned cuff at the top
    const sole = L.floor + (d.sole == null ? 0.026 : d.sole);
    const s1 = L.ankle + 0.03, s2 = s1 + 0.022, strap = d.strap !== false && top - s2 > 0.025;
    const s3 = lerp(s2, top, 0.55), s4 = s3 + 0.02, shin = strap && d.shin !== false && top - s4 > 0.04;
    const cuts = [sole, ...(strap ? [s1, s2] : []), ...(shin ? [s3, s4] : [])];
    const of = (y) => (y < sole ? 1 : strap && y >= s1 && y < s2 ? 2 : shin && y >= s3 && y < s4 ? 2 : 0);
    const step = [0, 0.005, 0.0045];
    // the foot: rounder and fuller towards the toe, so a boot never shows toes
    return { fields, off: (c, band = 0) => base + step[band] + (cuff ? cuff * sm(top - 0.05, top - 0.02, c.p[1]) : 0) + 0.008 * sm(L.ankle + 0.02, L.floor, c.p[1]) + 0.014 * sm(L.ankle + 0.03, L.ankle - 0.02, c.p[1]) * sm(0.0, 0.12, c.p[2]),
      bands: { f: (c) => c.p[1], cuts, of, ch: (b) => (b === 2 ? d.strapCh || 'trim' : null), dirt: (b) => (b === 1 ? 0.85 : 0) } };
  },
  gloves(A, d) {
    const L = A.L;
    const cuffX = L.wristX - (d.cuff == null ? 0.04 : d.cuff);
    const base = d.off || 0.004;
    const flare = d.flare || 0;
    // outfit2: the cuff steps out over the glove at the wrist, a strap (trim) closes the wrist; plate gauntlets add
    // two lames across the back of the hand, each stepped out from the one before
    const w = L.wristX, plate = d.mat === 'plate', long = (d.cuff == null ? 0.04 : d.cuff) > 0.02;
    // (plate: the lames instead of a strap; no strap under a bracer either; every cut costs a ring of step faces)
    const sA = long ? w + 0.012 : w + 0.006, sB = sA + 0.014, strap = d.strap !== false && !plate;
    const cuts = [...(long ? [w - 0.004] : []), ...(strap ? [sA, sB] : []), ...(plate ? [w + 0.03, w + 0.06] : [])];
    const of = (x) => (long && x < w - 0.004 ? 1 : strap && x >= sA && x < sB ? 2 : plate && x >= w + 0.03 && x < w + 0.06 ? 3 : plate && x >= w + 0.06 ? 4 : 0);
    const step = [0, 0.004, 0.003, 0.004, 0.0025];
    return { fields: [{ f: F.axAbove(cuffX), trim: true }], off: (c, band = 0) => base + step[band] + flare * sm(L.wristX - 0.005, cuffX, Math.abs(c.p[0])) * (Math.abs(c.p[0]) < L.wristX + 0.01 ? 1 : 0),
      bands: { f: (c) => Math.abs(c.p[0]), cuts, of, ch: (b) => (b === 2 ? d.strapCh || 'trim' : null) } };
  },
  bracers(A, d) {
    const L = A.L;
    const x0 = lerp(L.elbowX, L.wristX, d.from == null ? 0.18 : d.from), x1 = lerp(L.elbowX, L.wristX, d.to == null ? 0.98 : d.to);
    const base = d.off || 0.016;
    return { fields: [{ f: F.axAbove(x0), trim: true }, { f: F.axBelow(x1), trim: true }], off: (c) => base + 0.006 * sm(x0, x1, Math.abs(c.p[0])) };
  },
  greaves(A, d) {
    const L = A.L;
    const top = L.knee - 0.04, bot = L.ankle + 0.07;
    return { fields: [{ f: F.below(top), trim: true }, { f: F.above(bot), trim: true }, { f: F.front(L.calfZ - (d.wrap || 0.0)), trim: true }, { f: noArms(L, 0.9), trim: false }],
      off: d.off || 0.022 };
  },
  kneecop(A, d) {
    const L = A.L;
    return { fields: [{ f: F.sphere(L.legX, L.knee + 0.01, L.calfZ + 0.06, d.r || 0.075), trim: true }], off: d.off || 0.03 };
  },
  pauldron(A, d) {
    const L = A.L;
    const r = d.r || 0.13, n = d.lames || 1;
    const cx = L.shoulderX + 0.02, cy = L.armY + 0.02;
    const fields = [{ f: F.sphere(cx, cy, L.armZ, r), trim: true }, { f: F.above(L.armY - (d.drop || 0.03)), trim: true }, { f: F.axAbove(L.shoulderX - 0.05), trim: true }];
    const base = d.off || 0.04;
    if (n <= 1) return { fields, off: (c) => base + 0.02 * sm(cx + r, cx, Math.abs(c.p[0])) };
    // lames down the arm: each one steps out from the one above
    const h = r / n;
    return { fields, off: (c, band) => base + 0.012 * band + 0.01 * sm(cx + r, cx, Math.abs(c.p[0])),
      bands: { f: (c) => Math.abs(c.p[0]), cuts: Array.from({ length: n - 1 }, (_, i) => cx + (i + 1) * h * 0.7), of: (x) => Math.max(0, Math.min(n - 1, Math.floor((x - cx) / (h * 0.7)))) } };
  },
  hood(A, d) {
    const L = A.L;
    const eyeY = L.head + 0.075, faceZ = 0.02;
    const face = (c) => { const e = Math.hypot(c.p[0] / (d.faceW || 0.075), (c.p[1] - eyeY) / (d.faceH || 0.1)); return Math.max((e - 1) * 0.08, faceZ - c.p[2]); };
    const shoulders = (c) => Math.min(c.p[1] - (L.armY + (d.drape == null ? 0.0 : -d.drape)), L.shoulderX + HOOD.wide - Math.abs(c.p[0]));
    const head = (c) => Math.min(c.p[1] - (L.neck - 0.04), 0.16 - Math.abs(c.p[0]));
    const base = d.off || 0.026;
    // outfit2: the first pass followed the skull and read as a tight cap. Now the cloth falls from the widest part of
    // the head straight down to the shoulders (the neck is filled out to a hull of the head's own outline, widening a
    // little towards the shoulders), the back is baggy, the crown full, and the brim stands forward of the face so
    // the opening is a deep frame with the face in its shadow. A mail coif (d.coif) keeps closer to the head.
    const coif = !!d.coif, k = coif ? 0.5 : 1, vol = d.vol == null ? 1 : d.vol;
    // the head's outline: the widest of a few sections from the eyes up (the back of the skull bulges above them)
    const hsA = A.section(eyeY, 0.025, 0.16), hsB = A.section(eyeY + 0.04, 0.025, 0.16), cz = hsA.cz;
    const hr = hsA.r.map((r, i) => Math.max(r, hsB.r[i]));
    const rAt = (th) => { const f = ((th / (Math.PI * 2)) % 1 + 1) % 1 * SECT, k0 = Math.floor(f) % SECT; return lerp(hr[k0], hr[(k0 + 1) % SECT], f - Math.floor(f)); };
    const chinY = L.head - 0.005, fill0 = eyeY + 0.06, fill1 = eyeY - 0.04;   // the fill starts under the skull's bulge
    const hull = (c) => {
      if (c.p[1] >= fill0) return 0;
      const x = c.p[0], z = c.p[2] - cz, th = Math.atan2(x, z), rho = Math.hypot(x, z);
      const front = sm(0.9, 0.0, Math.abs(th));   // 1 straight ahead: the throat is filled less than the back of the neck
      // the hood's own outer surface over the skull (its baggy back and peak too), carried straight down
      const bag = vol * k * (0.036 + (d.peak ? 0.03 : 0)) * sm(0.0, -0.09, c.p[2]) + vol * k * 0.012;
      const R = (rAt(th) + bag) * (1 - 0.22 * front) * (1 + (coif ? 0.05 : 0.1) * sm(chinY, L.armY, c.p[1]));
      return Math.max(0, R - rho) * sm(fill0, fill1, c.p[1]);
    };
    return { fields: [{ f: F.union(head, shoulders), trim: true }, { f: face, trim: true }, ...(ARMPIT.on ? [{ f: noArmpit(L), trim: true }] : [])],
      // the volume over the skull, and under it the larger of that and the fall to the hull (never both)
      off: (c) => {
        const v = vol * k * (0.036 * sm(0.0, -0.09, c.p[2]) * sm(L.neck - 0.02, L.head + 0.1, c.p[1]) + 0.016 * sm(L.head + 0.04, L.top, c.p[1]) + 0.012 * sm(0.05, 0.13, Math.abs(c.p[0])) * (c.p[1] > L.head ? 1 : 0))
          + (d.peak ? 0.055 * k * sm(L.head + 0.08, L.top, c.p[1]) * sm(0.0, -0.1, c.p[2]) : 0)
          + 0.012 * sm(L.head, L.neck - 0.03, c.p[1]) * (c.p[1] > L.armY ? 1 : 0);
        return base + Math.max(v, hull(c)) + vol * k * 0.03 * sm(0.04, 0.0, face(c)) * sm(-0.02, 0.05, c.p[2]) * (c.p[1] > L.head - 0.03 ? 1 : 0);
      },
      lipCh: d.lipCh || 'secondary', nominal: 0.09 };
  },
  cap(A, d) {
    const L = A.L;
    return { fields: [{ f: (c) => c.p[1] - (L.head + (d.brow == null ? 0.135 : d.brow)) + Math.max(0, -c.p[2]) * 0.6, trim: true }], off: d.off || 0.012 };
  },
  mask(A, d) {
    const L = A.L;
    return { fields: [{ f: F.below(L.head + 0.055), trim: true }, { f: F.above(L.neck - 0.05), trim: true }, { f: F.front(-0.03), trim: false }, { f: F.axBelow(0.16), trim: false }], off: d.off || 0.01 };
  },
  // a mantle over the shoulders and upper chest (fur, cloth or mail)
  mantle(A, d) {
    const L = A.L;
    const low = L.armY - (d.drop == null ? 0.12 : d.drop);
    return { fields: [{ f: F.above(low), trim: true }, { f: F.axBelow(L.shoulderX + Math.min(0.03, d.wide == null ? 0.03 : d.wide)), trim: true }, { f: neckField(A, 'high'), trim: true },
      ...(ARMPIT.on ? [{ f: noArmpit(L), trim: true }] : [])],
      off: (c) => (d.off || 0.03) + 0.015 * sm(low, low + 0.08, c.p[1]) };
  },
  // a band across the torso: belt (level), sash and strap (diagonal), bandolier
  strap(A, d) {
    const L = A.L;
    const y = d.y == null ? lerp(L.pelvis, L.waist, 0.55) : d.y === 'chest' ? L.chest : d.y;
    const tilt = d.tilt || 0;
    const dir = [Math.sin(tilt), Math.cos(tilt), 0];
    const fields = [{ f: (c) => (d.w || 0.05) / 2 - Math.abs(c.p[0] * dir[0] + (c.p[1] - y) * dir[1]), trim: d.trimEdge !== false },
      { f: noArms(L, d.tilt ? 0.95 : 0.85), trim: false }];
    if (d.mirror) fields[0] = { f: (c) => (d.w || 0.05) / 2 - Math.abs(Math.abs(c.p[0]) * dir[0] + (c.p[1] - y) * dir[1]), trim: d.trimEdge !== false };
    if (d.y !== undefined && d.tilt) fields.push({ f: (c) => c.p[1] - L.crotch, trim: false });
    return { fields, off: d.off || 0.024 };
  },
  // a front (and back) panel of the torso: tabard top, scarf ends
  panel(A, d) {
    const L = A.L;
    const w = d.w || 0.1;
    return { fields: [{ f: F.axBelow(w), trim: true }, { f: neckField(A, d.neck || 'crew'), trim: true }, { f: F.above(d.low == null ? L.pelvis - 0.05 : d.low), trim: false },
      ...(d.back ? [] : [{ f: F.front(0.0), trim: false }])], off: d.off || 0.02 };
  },
};

// fit4: the shoulder pieces that take the upper arm push, with the offset each defaults to
// (not the hood: pushed off the arm, its drape sank up to 20 mm deeper at the chest in the bow's aiming pose on the male
// body, at either floor tried (its offset, or skin and a centimetre); it keeps the armpit cut only. fit4, 2026-12-23)
// visuals3: and the hood's drape over the shoulders. With the drape drawn in off the arm (HOOD.wide) fit4's chest sink
// in the aiming pose is gone, and the push takes the deltoid's front out of what is left (hoods on the classes' own
// clips, 5 cells, 12 clips: 21.8% of points sunk, 13.0% with both, 14.7% narrower alone, 20.0% push alone)
export const ARM_SHAPES = { pauldron: 0.04, mantle: 0.03, hood: 0.026 };
// visuals3: how far the hood's drape reaches past the shoulder joint (metres; was 0.05, out over the deltoid, where an
// arm brought forward (aim, cast, a dagger cut) came up through it: two thirds of a hood's sunk points)
export const HOOD = { wide: -0.04 };
function shellPiece(A, d) {
  const sh = SHELL[d.shape](A, d);
  // each field on every body vertex once: a triangle wholly outside any field never enters the soup
  const n = A.count, vals = sh.fields.map(() => new Float32Array(n));
  const tmp = { p: [0, 0, 0], n: [0, 0, 0] };
  for (let v = 0; v < n; v++) {
    tmp.p[0] = A.pos[v * 3]; tmp.p[1] = A.pos[v * 3 + 1]; tmp.p[2] = A.pos[v * 3 + 2];
    tmp.n[0] = A.nrm[v * 3]; tmp.n[1] = A.nrm[v * 3 + 1]; tmp.n[2] = A.nrm[v * 3 + 2];
    for (let i = 0; i < vals.length; i++) vals[i][v] = sh.fields[i].f(tmp);
  }
  const S = bodySoup(A, (a, b, c) => vals.every((x) => x[a] >= 0 || x[b] >= 0 || x[c] >= 0));
  sh.fields.forEach((fl, i) => clip(S, fl.f, `f${i}`));
  const off0 = typeof sh.off === 'function' ? sh.off : () => sh.off;
  const fill = d.loose && LOOSE_SHAPES.has(d.shape) ? looseFill(A) : null, bell = d.bell || 0;
  // out along the normal, less where the skin faces another way than the hollow it is filling
  const off = fill ? (c, band) => off0(c, band) + d.loose * fill(c) + (bell ? bell * sm(A.L.elbowX - 0.02, A.L.wristX, Math.abs(c.p[0])) ** 1.6 : 0) : off0;
  // trims along the cut edges (and stitching inside them), crisp because the soup is cut at the band's edge
  const edgeFs = sh.fields.filter((x) => x.trim).map((x) => x.f);
  const edge = edgeFs.length ? (c) => { let m = 9; for (let i = 0; i < edgeFs.length; i++) { const v = edgeFs[i](c); if (v < m) m = v; } return m; } : () => 9;
  const tw = d.trim == null ? 0.018 : d.trim;
  const C = (role) => channelOf(d.slot, role);
  const baseCh = C(d.ch || 'primary');
  if (tw > 0 && edgeFs.length) {
    slice(S, edge, tw, 'trim');
    if (d.stitch !== false) slice(S, edge, tw + 0.006, 'stitch');
  }
  if (sh.bands) for (let i = 0; i < sh.bands.cuts.length; i++) slice(S, sh.bands.f, sh.bands.cuts[i], 'band' + i);
  paint(S, (t, c) => {
    const e = edge({ p: c.p });
    t.ch = tw > 0 && e < tw ? C(d.trimCh || 'trim') : tw > 0 && d.stitch !== false && e < tw + 0.006 ? C('stitch') : baseCh;
    if (sh.bands) {
      t.band = sh.bands.of(sh.bands.f({ p: c.p }));
      const r = sh.bands.ch ? sh.bands.ch(t.band) : null;   // a band of its own colour (a strap), never over a trim edge
      if (r && t.ch === baseCh) t.ch = C(r);
    }
  });
  const L = A.L;
  const bandDirt = sh.bands && sh.bands.dirt ? sh.bands.dirt : () => 0;
  const wear = (c, ch, band = 0) => {
    const dirt = sm(L.floor + 0.5, L.floor, c.p[1]) * 0.8;
    const e = edge(c);
    const rub = (ch === C('trim') ? 0.15 : 0) + 0.25 * sm(0.03, 0, e);
    return Math.min(1, Math.max(bandDirt(band), (dirt + rub) * (0.6 + 0.8 * hash3(c.p)) * (d.wear == null ? 1 : d.wear)));
  };
  const data = exportPiece(S, { off, wear, inset: 0.004, lip: d.lip !== false, lipCh: sh.lipCh ? C(sh.lipCh) : null });
  if (fill) renorm(data, S.tris.length);
  // a pauldron is a rigid shell: it rides the upper arm and collarbone of its side, not the skin that folds under it
  // when the arm comes up (the clipping check's worst case was arms forward: aiming, punching)
  if (d.shape === 'pauldron') {
    const ids = { l: [A.bone('upperarm_l'), A.bone('clavicle_l')], r: [A.bone('upperarm_r'), A.bone('clavicle_r')] };
    for (let i = 0; i < data.P.length / 3; i++) {
      const x = data.P[i * 3], [ua, cl] = ids[x >= 0 ? 'l' : 'r'];
      // helmfit: a little more of the upper arm (its share now runs 0.2 to 0.7 from the collar out, was 0.15 to 0.65):
      // over nine clips on five outfits the shoulder sinks into the shell 22% less and no clip is worse; more than that
      // and the bow's aiming pose (Pistol_Aim_Neutral, the wayfinder's combat idle) sinks instead (done/helmfit.md)
      const k = 0.2 + 0.5 * sm(L.shoulderX - 0.02, L.shoulderX + 0.12, Math.abs(x));
      data.J.splice(i * 4, 4, ua, cl, 0, 0); data.W.splice(i * 4, 4, k, 1 - k, 0, 0);
    }
  }
  // fit4: the shoulder pieces are pushed out of the upper arms after skinning (push.js armRadii), so the deltoid never
  // comes up through them when the arm leaves the T-pose
  const AS = ARM_SHAPES[d.shape];
  if (AS) { const RA = armRadii(A, data, { off: AS.off || d.off || AS }); if (RA) data.RA = Array.from(RA); }
  // the body under this piece (all its fields well inside) is hidden: cut from the body mesh, less to draw and no skin
  // poking through
  const cover = new Set();
  if (d.cover !== false) {
    const m = d.coverMargin || 0.022;
    for (let v = 0; v < n; v++) if (vals.every((x) => x[v] >= m)) cover.add(v);
  }
  // nominal offset (the hidden-layer cull in index.js keeps a piece only where nothing sits further out)
  const first = S.tris[0];
  // (a hood is the outermost layer wherever it is: the first pass's nominal came from a corner on the crown, so a
  // mantle's high collar culled the hood off the neck and the hood read as a cap on a stalk)
  const nominal = sh.nominal != null ? sh.nominal : first ? off0(first.c[0], 0) : 0;
  return { data, cover, nominal };
}

// ---------------------------------------------------------------- shoes (bodyfit, 2026-12-21)
// The boots were the foot's own skin pushed out by a centimetre: five toes, a heel and an arch in leather or steel, and
// from the game's camera every hero ran barefoot ("bare toes below the boot cuffs", playtest 12/21). The foot is now a
// shoe built on its measured outline: a round toe, a flat sole standing a little proud, the instep running up into
// the shaft; steel ones in overlapping plates with a pointed toe. It bends at the ball of the foot.
function footShape(A) {
  if (A._foot) return A._foot;
  const L = A.L, hi = L.ankle + 0.03, q = [];
  for (let i = 0; i < A.count; i++) if (A.pos[i * 3] > 0 && A.pos[i * 3 + 1] < hi) q.push(i);
  let z0 = 9, z1 = -9; for (const i of q) { z0 = Math.min(z0, A.pos[i * 3 + 2]); z1 = Math.max(z1, A.pos[i * 3 + 2]); }
  const sl = (z, w = 0.014) => { let a = 9, b = -9, t = -9; for (const i of q) if (Math.abs(A.pos[i * 3 + 2] - z) < w) { a = Math.min(a, A.pos[i * 3]); b = Math.max(b, A.pos[i * 3]); t = Math.max(t, A.pos[i * 3 + 1]); } return a > b ? null : { cx: (a + b) / 2, hw: (b - a) / 2, top: t }; };
  return (A._foot = { z0, z1, sl });
}
function shoePiece(A, d) {
  const L = A.L, ft = footShape(A), off = Math.max(0.008, d.off || 0.012), plate = d.mat === 'plate', K = 18, rows = plate ? 19 : 15;
  const ballZ = A.bind.ball_l ? A.bind.ball_l[2] : lerp(ft.z0, ft.z1, 0.7), zb = ft.z0 - off, ze = ft.z1 + (plate ? 0.03 : 0.014);
  const B = ft.sl(ballZ) || { cx: L.legX, hw: 0.045, top: 0.06 }, tip = ft.sl(ft.z1 - 0.02, 0.02) || B, ankZ = A.bind.foot_l ? A.bind.foot_l[2] : 0;
  const ch = channelOf(d.slot, d.ch || 'primary'), soleCh = channelOf(d.slot, plate ? d.ch || 'metal' : 'secondary');
  const out = { P: [], N: [], J: [], W: [], D: [], I: [] };
  const iC = A.bone('calf_l'), sole = 0.024, capTop = L.ankle + 0.035;
  for (const side of [1, -1]) {
    const s = side > 0 ? '_l' : '_r', iF = A.bone('foot' + s), iB = A.names.includes('ball' + s) ? A.bone('ball' + s) : iF, iK = side > 0 ? iC : A.bone('calf_r');
    const base = out.P.length / 3;
    for (let i = 0; i <= rows; i++) {
      const u = i / rows, z = lerp(zb, ze, 0.5 - 0.5 * Math.cos(Math.PI * (0.04 + 0.92 * u)) );
      const toe = Math.max(0, Math.min(1, (z - ballZ) / (ze - ballZ))), heel = Math.max(0, Math.min(1, (ft.z0 + 0.035 - z) / (ft.z0 + 0.035 - zb)));
      const S = z < ballZ ? ft.sl(Math.max(z, ft.z0 + 0.012), 0.018) || B : B;
      const pw = plate ? 1.7 : 2.7, end = Math.max(0, 1 - toe ** pw) ** (1 / pw) * Math.max(0, 1 - heel ** 2.6) ** (1 / 2.6);
      const cx = lerp(S.cx, lerp(B.cx, tip.cx, 0.6), toe), lame = plate ? 0.005 * ((i % 3) / 2) * (1 - heel) : 0;
      const hw = (S.hw + off + lame) * Math.max(0.03, end);
      // the top: the instep up into the shaft; over the toes it comes down to a hand's breadth of leather
      const inst = Math.min(capTop, S.top + off + 0.004), topY = L.floor + (lerp(inst, L.floor + 0.052 + off, sm(0, 0.8, toe)) + lame - L.floor) * lerp(1, 0.55, 1 - Math.max(0.0, end)) ;
      for (let k = 0; k < K; k++) {
        // round the section: 0..3 the sole (flat, its edge standing proud), then the upper over the top
        let x, y, dirt = 0, c = ch;
        const welt = 0.006;
        if (k === 0) { x = -(hw + welt) * 0.94; y = L.floor - 0.002; dirt = 0.85; c = soleCh; } else if (k === 1) { x = (hw + welt) * 0.94; y = L.floor - 0.002; dirt = 0.85; c = soleCh; }
        else if (k === 2 || k === K - 1) { x = (k === 2 ? 1 : -1) * (hw + welt); y = L.floor + sole; dirt = 0.8; c = soleCh; }
        else if (k === 3 || k === K - 2) { x = (k === 3 ? 1 : -1) * hw; y = L.floor + sole + 0.003; dirt = 0.5; }
        else { const a = (k - 3) / (K - 5) * Math.PI, e = 2 / 2.5, ca = Math.cos(a), sa = Math.sin(a); x = hw * Math.sign(ca) * Math.abs(ca) ** e; y = L.floor + sole + 0.003 + Math.max(0.004, topY - L.floor - sole) * sa ** e; dirt = 0.35 * (1 - sa); }
        out.P.push(side * (cx + x), y, z); out.N.push(0, 0, 0);
        const wb = sm(ballZ - 0.012, ballZ + 0.02, z), wk = 0.5 * sm(L.ankle - 0.01, capTop + 0.02, y) * sm(ankZ + 0.09, ankZ + 0.03, z);
        out.J.push(iF, iB, iK, 0); out.W.push((1 - wb) * (1 - wk), wb * (1 - wk), wk, 0);
        out.D.push(c, Math.min(1, dirt * (0.7 + 0.5 * hash3([x, y, z])) * (d.wear == null ? 1 : d.wear)));
      }
    }
    const at = (i, k) => base + i * K + (k % K);
    const tri = (a, b, c) => { if (side > 0) out.I.push(a, b, c); else out.I.push(a, c, b); };
    for (let i = 0; i < rows; i++) for (let k = 0; k < K; k++) { tri(at(i, k), at(i, k + 1), at(i + 1, k + 1)); tri(at(i, k), at(i + 1, k + 1), at(i + 1, k)); }
    for (const i of [0, rows]) for (let k = 1; k < K - 1; k++) { if (i) tri(at(i, 0), at(i, k), at(i, k + 1)); else tri(at(i, 0), at(i, k + 1), at(i, k)); }
  }
  const P = out.P, N = out.N;
  for (let t = 0; t < out.I.length; t += 3) {
    const [a, b, c] = [out.I[t], out.I[t + 1], out.I[t + 2]], u = [0, 1, 2].map((q) => P[b * 3 + q] - P[a * 3 + q]), v = [0, 1, 2].map((q) => P[c * 3 + q] - P[a * 3 + q]);
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const i of [a, b, c]) for (let q = 0; q < 3; q++) N[i * 3 + q] += f[q];
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  const cover = new Set(); for (let v = 0; v < A.count; v++) if (A.pos[v * 3 + 1] < L.ankle + 0.03) cover.add(v);
  return { data: out, cover };
}

// ---------------------------------------------------------------- ring pieces
// body vertices sorted by height (outfit2: nearestSkin looked at every vertex for every query; the skirts now ask
// once per grid point, so it searches a height window first and the whole body only if that comes up short)
function byHeight(A) {
  if (A._byY) return A._byY;
  const ix = Array.from({ length: A.count }, (_, i) => i).sort((a, b) => A.pos[a * 3 + 1] - A.pos[b * 3 + 1]);
  A._byY = { ix: Int32Array.from(ix), y: Float32Array.from(ix.map((i) => A.pos[i * 3 + 1])) };
  return A._byY;
}
function nearestSkin(A, p, k = 3, win = 0.08) {
  const H = byHeight(A);
  let lo = 0, hi = H.y.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (H.y[m] < p[1] - win) lo = m + 1; else hi = m; }
  const best = [];
  for (let q = lo; q < H.y.length && H.y[q] <= p[1] + win; q++) {
    const v = H.ix[q];
    const d = (A.pos[v * 3] - p[0]) ** 2 + (A.pos[v * 3 + 1] - p[1]) ** 2 + (A.pos[v * 3 + 2] - p[2]) ** 2;
    if (best.length < k || d < best[best.length - 1][0]) { best.push([d, v]); best.sort((a, b) => a[0] - b[0]); if (best.length > k) best.pop(); }
  }
  // the window is enough when it found k points nearer than its own half-height
  if (best.length === k && best[k - 1][0] <= win * win) return skinOfBest(A, best);
  best.length = 0;
  for (let v = 0; v < A.count; v++) {
    const d = (A.pos[v * 3] - p[0]) ** 2 + (A.pos[v * 3 + 1] - p[1]) ** 2 + (A.pos[v * 3 + 2] - p[2]) ** 2;
    if (best.length < k || d < best[best.length - 1][0]) { best.push([d, v]); best.sort((a, b) => a[0] - b[0]); if (best.length > k) best.pop(); }
  }
  return skinOfBest(A, best);
}
function skinOfBest(A, best) {
  const m = new Map();
  for (const [d, v] of best) { const wt = 1 / (Math.sqrt(d) + 0.01); for (let q = 0; q < 4; q++) { const w = A.w[v * 4 + q]; if (w > 0) m.set(A.j[v * 4 + q], (m.get(A.j[v * 4 + q]) || 0) + w * wt); } }
  const top = [...m].sort((a, b) => b[1] - a[1]).slice(0, 4), s = top.reduce((q, e) => q + e[1], 0) || 1;
  const j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  top.forEach((e, i) => { j[i] = e[0]; w[i] = e[1] / s; });
  return { j, w };
}
function sectAt(A, y, theta, xMax) {
  const s = A.section(y, 0.02, xMax);
  const f = ((theta / (Math.PI * 2)) % 1 + 1) % 1 * SECT, k0 = Math.floor(f) % SECT, k1 = (k0 + 1) % SECT, t = f - Math.floor(f);
  return { r: lerp(s.r[k0], s.r[k1], t), cz: s.cz };
}
/** angle ranges a skirt covers: closed, open at the front, tails (back), panels (front + back), split (side slits) */
function ranges(open, gap = 0.5) {
  const P = Math.PI;
  if (open === 'front') return [[gap, 2 * P - gap]];
  if (open === 'tails') return [[P - 1.25, P + 1.25]];
  if (open === 'panels') return [[-gap, gap], [P - gap, P + gap]];
  if (open === 'split') return [[0.18, P * 0.5 - 0.06], [P * 0.5 + 0.06, P * 1.5 - 0.06], [P * 1.5 + 0.06, 2 * P - 0.18]];
  if (open === 'sides') return [[-P * 0.5 + 0.05, P * 0.5 - 0.05], [P * 0.5 + 0.05, P * 1.5 - 0.05]];
  if (open === 'tassets') return [[0.12, 1.05], [-1.05, -0.12]];   // two plates over the front of the thighs
  return null;   // closed
}
// ---------------------------------------------------------------- skirt skinning (outfit2)
// The first pass weighted a skirt column to the pelvis at the waist and more and more to the thigh on its side lower
// down (the same smooth blend for every column). In a crouch, a sit, a fall or a big swing the thighs turn 60 to 100
// degrees, and a vertex half on the pelvis and half on the thigh lands on the chord between the two, well inside the
// thigh: 30 to 50% of a skirt sank in those poses (clipcheck). Now each column blends quickly from the hips to its own
// leg (a short blend band just under the hips, so few vertices sit on the chord), below that band it rides its own
// thigh (outfit2: a calf share and an earlier blend at the front were tried and did not help then: clipcheck), the
// middle front and back columns share both legs, and the hips' part is the body's own skin under the column (it bends
// with the belly and the seat). Tassets keep the first pass's blend: rigid plates over the thigh fronts sank more
// with these weights (clipcheck), and they still sink in a sit (a plate cannot bend over a raised thigh).
// outfit3 (2026-11-29): the lap fold (lap.js) now presses the cloth onto a raised thigh in the shader, and with it
// two weight changes that did not help on their own do help: below the middle of the thigh a share of the calf (more
// at the front: the cloth over the knee follows the shin down instead of standing out as a board), and the tassets'
// hips share is the body's own skin under the plate (tasset 'hip'), not the bare pelvis. clipcheck --hard numbers are
// in D:/LQOnline/roadmap/done/outfit3.md.
// outfit3 fix pass (2026-11-29): OFF by default. Pressing skirts onto the thigh let the layers under them show through
// in a sit (the Mender raid robe): the trousers and a tunic's hem follow the body's own skinning and stand further
// out on a bent hip than the pressed cloth. Pressing those shells too, and fading the fold at the hip crease, kept the
// layers in order (a poke-through count no worse than outfit2's), but then the fold no longer sank fewer vertices
// (33.7% vs 33.5% in the hard poses), and the calf share and the tassets' hip skin each made poke-through worse. So
// the defaults are outfit2's weights exactly, with no fold: lap, calf and tasset 'hip' stay here as switches for a
// later pass (a real fix needs the shells and the body pressed consistently, or cloth simulation).
// outfit4 (2026-11-29): push (push.js) moves a skirt or tasset vertex that a raised thigh or a bent shin would swallow
// straight out of that leg bone after skinning. It only ever moves cloth outwards, each layer to its own floor, so the robe's layers keep
// their order (the lap fold's flaw) and nothing at rest or in a walk moves.
// outfit5: split the band where a skirt's hem trim starts (skirtPiece), so a stretched band does not smear the trim
// outfit7 (2026-11-30): tassets followed their thigh 85% at the hem (the catalog's legFollow), so a raised thigh carried
// the plates into the belly and the hip crease (Warden tassets sank in 33% of their vertices in a crouch, 26% in a sit).
// They now hang more from the hips: 60% thigh at the hem (tassetFollow), blended down the whole plate (tassetBlend 1,
// was 0.6 of it), and outfit4's leg push lifts them over a raised thigh like a hinged plate. Crouch 33.1 -> 10.5%, sit
// 25.5 -> 9.9% (clipcheck, both bodies, every Warden tier with tassets); none in a walk or a jog. In the chair sit with
// the knees together a plate pushed off one thigh can end in the other (Sitting_Idle_Loop 3.9 -> 7.3%). null = the
// catalog's legFollow and the 0.6 blend (before outfit7).
// outfit9 (2026-11-30): the blend now runs past the hem (tassetBlend 1.4: every row of a plate takes less of the thigh,
// the hem 48% instead of 60%), so a thigh raised high in the crouch walk carries the lower plate less far into the
// other thigh and the belly. Warden tassets, band3 + raid, 2 samples (clipcheck, the tests' method): crouch walk male
// 13.2 -> 5.3%, female 7.9 -> 2.1%; chair sit male 9.7 -> 5.5%; crouch female 6.7 -> 1.4%. Every Warden tier, all 30
// clips, 8 samples: tasset vertex-clip sinks male 508 -> 138, female 445 -> 70, worst 75 -> 17 mm. Two things got a
// little worse: in the female Sword_Attack 6 raid tasset vertices now meet the right shin (none before), and the leg
// push leaves the male raid tassets at most 32.7 mm (was 32.5) deeper in the other leg in the chair sit (in 12 of 304
// vertices, was 54). Report: D:/LQOnline/roadmap/done/outfit9.md.
// outfit10 (2026-11-30): that Sword_Attack corner was the back of the calf, not the shin under the plate: tassets now
// keep clear of the shin's widest radius all round when the knee folds (tassetShin, push.js pushRadii shinAround).
// Female Sword_Attack raid 6 -> 0 sunk; every other clip and capped pose measures the same (qa/tests/outfit10.test.mjs,
// D:/LQOnline/roadmap/done/outfit10.md).
export const HEM_SPLIT = true;
export const SKIRT_SKIN = { mode: 'leg', band: 0.22, hipSkin: true, tasset: 'old', calf: 0, calfFront: 0, calfLen: 0.65, lap: false, lapShells: ['trousers', 'torso'], push: true, tassetFollow: 0.6, tassetBlend: 1.4, tassetShin: true };
function skirtSkin(A, v, side, d, { iP }) {
  const L = A.L;
  const follow = d.legFollow == null ? 1 : d.legFollow;
  const hipY = L.crotch + 0.05;
  // 0 at the hips, 1 a short way under them: the hips' part (pelvis) gives way to the leg quickly
  const a = sm(hipY, hipY - SKIRT_SKIN.band * (L.crotch - L.ankle) * 0.5, v.y) * follow;
  const m = new Map();
  const add = (j, w) => { if (w > 1e-4) m.set(j, (m.get(j) || 0) + w); };
  // the hips' part: the body's own skin under the column (pelvis, lower spine, the top of the thigh), so the waist of
  // the skirt moves as the belly and the seat under it do when the body bends
  if (a < 1 && SKIRT_SKIN.hipSkin) {
    const s = sectAt(A, v.y, v.a, 0.6);
    const sk = nearestSkin(A, [Math.sin(v.a) * s.r, v.y, s.cz + Math.cos(v.a) * s.r], 3);
    for (let q = 0; q < 4; q++) add(sk.j[q], sk.w[q] * (1 - a));
  } else add(iP, 1 - a);
  // below the thigh's middle a share of the calf (front columns more), outfit3
  const front = Math.max(0, Math.cos(v.a));
  // (only on short split, panelled or tailed skirts: on a long robe, or a closed layer over one, a hem that follows
  // the shins turns the robe into trousers in a walk and crosses the layer under it; outfit3 stills)
  const short = (d.len == null ? 0.5 : d.len) <= SKIRT_SKIN.calfLen && ['split', 'panels', 'tails', 'sides'].includes(d.open) ? 1 : 0;
  const c = short * (SKIRT_SKIN.calf + SKIRT_SKIN.calfFront * front) * sm(lerp(L.crotch, L.knee, 0.35), L.knee, v.y);
  for (const [sd, k] of [[true, side], [false, 1 - side]]) {
    if (k <= 0) continue;
    add(A.bone(sd ? 'thigh_l' : 'thigh_r'), a * k * (1 - c));
    if (c > 0) add(A.bone(sd ? 'calf_l' : 'calf_r'), a * k * c);
  }
  const top = [...m].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((q, e) => q + e[1], 0) || 1;
  const j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  top.forEach((e, i) => { j[i] = e[0]; w[i] = e[1] / sum; });
  return { j, w };
}
// tassets (outfit3): the first pass's blend down the plate, with the hips' share taken from the body's own skin under
// it (so the top of a plate rides the crease of the hip as the thigh rises, not the bare pelvis)
function tassetSkin(A, v, side, d, { iL, iR }) {
  const a = sm(0.0, 0.6, v.t) * (d.legFollow == null ? 0.95 : d.legFollow);
  const m = new Map();
  const add = (j, w) => { if (w > 1e-4) m.set(j, (m.get(j) || 0) + w); };
  const s = sectAt(A, v.y, v.a, 0.6);
  const sk = nearestSkin(A, [Math.sin(v.a) * s.r, v.y, s.cz + Math.cos(v.a) * s.r], 3);
  for (let q = 0; q < 4; q++) add(sk.j[q], sk.w[q] * (1 - a));
  add(iL, a * side); add(iR, a * (1 - side));
  const top = [...m].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((q, e) => q + e[1], 0) || 1;
  const j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  top.forEach((e, i) => { j[i] = e[0]; w[i] = e[1] / sum; });
  return { j, w };
}
/** A skirt-like loft round the hips: robe, tunic skirt, coat tails, tabard flaps, tassets. */
function skirtPiece(A, d) {
  const L = A.L;
  const top = d.top == null ? lerp(L.pelvis, L.waist, 0.5) : d.top;
  const bottom = legY(L, d.len == null ? 0.5 : d.len);
  const rows = Math.max(4, Math.round((top - bottom) / 0.06));
  const rg = ranges(d.open, d.gap);
  const cols = [];
  if (!rg) for (let k = 0; k <= 36; k++) cols.push((k / 36) * Math.PI * 2);
  const segs = rg ? rg.map(([a0, a1]) => { const n = Math.max(3, Math.round((a1 - a0) / (Math.PI * 2 / 36))); return Array.from({ length: n + 1 }, (_, i) => a0 + (a1 - a0) * i / n); }) : [cols];
  const xMax = 0.6;   // the skirt's rows are all below the arms: the whole width (hips, both legs)
  const iP = A.bone('pelvis'), iL = A.bone('thigh_l'), iR = A.bone('thigh_r');
  const flare = d.flare == null ? 0.08 : d.flare, margin = d.off || 0.014, th = d.thick || 0.006;
  const out = { P: [], N: [], J: [], W: [], D: [], I: [] };
  const topS = A.section(top, 0.02, xMax);
  const cz0 = topS.cz;
  const bandH = d.bands ? (top - bottom) / d.bands : 0;
  const profRows = [];
  let yTrim = -Infinity;   // outfit5: where the hem's trim colour starts (bind height; the knee drape keeps the trim in one piece)
  for (const angs of segs) {
    const W = angs.length;
    const grid = [];
    let prev = null;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows, y = lerp(top, bottom, t);
      const row = [];
      for (let k = 0; k < W; k++) {
        const th0 = angs[k];
        const s = sectAt(A, Math.max(y, L.floor + 0.02), th0, xMax);
        let r = s.r + margin + 0.035 * sm(0.15, 1, t) + flare * Math.pow(t, 1.4);
        if (prev) r = Math.max(r, prev[k].r);   // never narrower below (the hem hangs clear of the knee gap)
        const step = bandH ? 0.012 * (((top - y) / bandH) % 1) : 0;
        const cz = lerp(cz0, s.cz, 0.3);
        row.push({ r: r + step, y, x: Math.sin(th0) * (r + step), z: cz + Math.cos(th0) * (r + step), a: th0, t });
      }
      grid.push(row); prev = row;
    }
    profRows.push([grid[0], grid[Math.round(rows / 2)], grid[rows]]);
    // outfit5: the dye channel is per vertex and the shader rounds the blend, so the hem's trim showed from part way down
    // the last band of quads (rows 6 cm apart). When a pose stretches that band (the knee drape and the leg push move
    // the rows above and below the knee apart), the trim smeared over a hand's width of the lap (Wayfinder raid sit:
    // "teal patches"). Two rows 4 mm apart now sit on the old quads where the trim used to start, so at rest the skirt
    // has the same shape and its trim starts in the same place, and the colour changes between them only.
    const trimW = d.trim == null ? 0.03 : d.trim, isHem = (v) => (top - v.y) > (top - bottom) - trimW;
    const chOf = (hem) => (hem ? channelOf(d.slot, d.trimCh || 'trim') : channelOf(d.slot, d.ch || 'primary'));
    if (HEM_SPLIT) for (let i = grid.length - 2; i >= 0; i--) {
      const a = grid[i], b = grid[i + 1], ca = chOf(isHem(a[0])), cb = chOf(isHem(b[0]));
      if (ca === cb) continue;
      const e = Math.min(0.1, 0.002 / Math.max(1e-4, a[0].y - b[0].y)), dir = Math.sign(cb - ca), ins = [];
      // only a step of one channel (a secondary skirt to its trim: the step was half way). A primary skirt blends
      // through the secondary on the way to its trim, which reads as a stripe above the hem (the Mender's green band),
      // and a stretched lap showed that stripe as a wide band; it is left as it was, and so are the plate tassets
      // (metal to trim crosses every channel in between)
      if (Math.abs(cb - ca) !== 1) continue;
      const f = (cb - 0.5 * dir - ca) / (cb - ca);
      ins.push([f - e, ca], [f + e, cb]);
      ins.sort((p, q) => p[0] - q[0]);
      const mid = (f, ch) => a.map((p, k) => { const q = b[k]; return { r: lerp(p.r, q.r, f), y: lerp(p.y, q.y, f), x: lerp(p.x, q.x, f), z: lerp(p.z, q.z, f), a: p.a, t: lerp(p.t, q.t, f), ch }; });
      grid.splice(i + 1, 0, ...ins.map(([f, ch]) => mid(f, ch)));
      if (isHem(b[0]) && !isHem(a[0])) yTrim = Math.max(yTrim, lerp(a[0].y, b[0].y, ins[0][0]));
      a.forEach((p) => { p.ch = ca; }); b.forEach((p) => { p.ch = cb; });
    }
    const gr = grid.length - 1;
    // weights: the hips at the waist, more and more the thigh on that side further down (a skirt column over the
    // left thigh swings with it; the middle front and back share both), so a stride does not run through the cloth
    const mode = SKIRT_SKIN.mode, skinMemo = new Map();   // one skin per grid point (both walls share it)
    const skinOf = (v) => {
      let r = skinMemo.get(v);
      if (!r) { r = skinAt(v); skinMemo.set(v, r); }
      return r;
    };
    const skinAt = (v) => {
      const side = sm(-0.45, 0.45, Math.sin(v.a));   // 1 = left (+x)
      if (mode === 'old' || (d.open === 'tassets' && SKIRT_SKIN.tasset === 'old')) {   // tassets: the first pass's blend sank least (clipcheck, 59% vs 67%)
        const fol = d.open === 'tassets' && SKIRT_SKIN.tassetFollow != null ? SKIRT_SKIN.tassetFollow : d.legFollow;
        const a = sm(0.0, SKIRT_SKIN.tassetBlend != null && d.open === 'tassets' ? SKIRT_SKIN.tassetBlend : 0.6, v.t) * (fol == null ? 0.95 : fol);
        return { j: [iP, iL, iR, 0], w: [1 - a, a * side, a * (1 - side), 0] };
      }
      if (d.open === 'tassets') return tassetSkin(A, v, side, d, { iP, iL, iR });
      return skirtSkin(A, v, side, d, { iP, iL, iR });
    };
    const base = out.P.length / 3;
    // outer, then inner (reversed), then the hem lip
    for (const wall of [0, 1]) {
      for (let i = 0; i <= gr; i++) for (let k = 0; k < W; k++) {
        const v = grid[i][k];
        const nx = Math.sin(v.a), nz = Math.cos(v.a);
        const slope = i > 0 ? (grid[i][k].r - grid[i - 1][k].r) / (grid[i - 1][k].y - grid[i][k].y + 1e-6) : 0;
        const n = new THREE.Vector3(nx, slope * 0.6, nz).normalize();
        const o = wall ? -th : 0;
        out.P.push(v.x + nx * o, v.y, v.z + nz * o);
        out.N.push(wall ? -n.x : n.x, wall ? -n.y : n.y, wall ? -n.z : n.z);
        const sk = skinOf(v); out.J.push(...sk.j); out.W.push(...sk.w);
        const ch = v.ch != null ? v.ch : chOf(isHem(v));
        out.D.push(ch, Math.min(1, sm(0.6, 1, v.t) * 0.7 * (0.6 + 0.8 * hash3([v.x, v.y, v.z]))));
      }
    }
    const idx = (wall, i, k) => base + wall * (gr + 1) * W + i * W + k;
    for (let i = 0; i < gr; i++) for (let k = 0; k < W - 1; k++) {
      // outer faces out: (i,k) (i+1,k) (i+1,k+1) winding checked against +radial
      out.I.push(idx(0, i, k), idx(0, i + 1, k), idx(0, i + 1, k + 1), idx(0, i, k), idx(0, i + 1, k + 1), idx(0, i, k + 1));
      out.I.push(idx(1, i, k), idx(1, i + 1, k + 1), idx(1, i + 1, k), idx(1, i, k), idx(1, i, k + 1), idx(1, i + 1, k + 1));
    }
    // hem and open side edges: quads between the walls
    const lip = (a0, a1, b0, b1, n) => {
      const q = out.P.length / 3;
      for (const id of [a0, a1, b1, b0]) { out.P.push(out.P[id * 3], out.P[id * 3 + 1], out.P[id * 3 + 2]); out.N.push(...n); out.J.push(...out.J.slice(id * 4, id * 4 + 4)); out.W.push(...out.W.slice(id * 4, id * 4 + 4)); out.D.push(out.D[id * 2], out.D[id * 2 + 1]); }
      out.I.push(q, q + 1, q + 2, q, q + 2, q + 3, q, q + 2, q + 1, q, q + 3, q + 2);   // both faces (tiny)
    };
    for (let k = 0; k < W - 1; k++) lip(idx(0, gr, k), idx(0, gr, k + 1), idx(1, gr, k), idx(1, gr, k + 1), [0, -1, 0]);
    if (rg) for (let i = 0; i < gr; i++) for (const k of [0, W - 1]) lip(idx(0, i, k), idx(0, i + 1, k), idx(1, i, k), idx(1, i + 1, k), [Math.cos(angs[k]), 0, -Math.sin(angs[k])]);
  }
  fixWinding(out, (i) => [out.N[i * 3], out.N[i * 3 + 1], out.N[i * 3 + 2]]);
  // the skirt's outline for the cape (hero.js addCape hangs it just clear of this, outfit2): the outer radius in 16
  // angle bins at the top, middle and hem rows, round the skirt's own centre (bind space)
  const prof = { y: [top, lerp(top, bottom, 0.5), bottom], cz: cz0, r: [new Float32Array(16), new Float32Array(16), new Float32Array(16)] };
  for (const g of profRows) for (let q = 0; q < 3; q++) for (const v of g[q]) { const b = Math.floor((((v.a / (Math.PI * 2)) % 1 + 1) % 1) * 16) % 16; prof.r[q][b] = Math.max(prof.r[q][b], v.r); }
  // the lap fold (lap.js, outfit3): offsets that press the cloth onto a raised thigh
  if (SKIRT_SKIN.lap) { const Q = lapOffsets(A, out, { off: d.open === 'tassets' ? 0.04 : margin }); if (Q) out.Q = Array.from(Q); }   // tassets: just clear of the cuisses (0.022)
  // the leg push-out (push.js, outfit4): each piece's floor over the thigh grows with its own rest offset
  if (SKIRT_SKIN.push) { const R = pushRadii(A, out, { off: margin, shinAround: d.open === 'tassets' && SKIRT_SKIN.tassetShin }); if (R) out.R = Array.from(R); }   // tassets: clear of the whole shin (outfit10)
  // the knee drape's share per vertex (push.js, outfit5): precomputed, the trim rows taking the share of the row where the
  // trim starts, so a hem that ends at the knee turns down in one piece instead of smearing its trim over the knee
  if (SKIRT_SKIN.push && out.R) { const K = drapeShares(A, out, { yTrim: yTrim > -Infinity ? yTrim : null }); if (K) out.K = Array.from(K); }
  return { data: out, cover: new Set(), prof };
}
/** Make every triangle face the way its first corner's normal says (generated pieces only). */
function fixWinding(o, nOf) {
  for (let t = 0; t < o.I.length; t += 3) {
    const a = o.I[t], b = o.I[t + 1], c = o.I[t + 2];
    const ax = o.P[a * 3], ay = o.P[a * 3 + 1], az = o.P[a * 3 + 2];
    const e1 = [o.P[b * 3] - ax, o.P[b * 3 + 1] - ay, o.P[b * 3 + 2] - az], e2 = [o.P[c * 3] - ax, o.P[c * 3 + 1] - ay, o.P[c * 3 + 2] - az];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const m = nOf(a);
    if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0) { o.I[t + 1] = c; o.I[t + 2] = b; }
  }
}
/** A closed ring with a profile, fitted to the trunk at height y: belts, collars, cuffs on the neck. */
function ringPiece(A, d) {
  const L = A.L;
  const y0 = d.y === 'neck' ? L.neck - 0.05 : d.y == null ? lerp(L.pelvis, L.waist, 0.55) : d.y;
  const xMax = d.y === 'neck' ? 0.12 : y0 < L.armY - 0.1 ? 0.6 : L.shoulderX * 0.85;
  const prof = d.profile || [[0, -0.025], [0.012, -0.025], [0.012, 0.025], [0, 0.025]];
  const out = { P: [], N: [], J: [], W: [], D: [], I: [] };
  const K = 40;
  const base0 = (d.off || 0.024) - 0.012;
  const skinCache = [];
  for (let s = 0; s < prof.length - 1; s++) {
    const [r0, h0] = prof[s], [r1, h1] = prof[s + 1];
    const base = out.P.length / 3;
    for (let k = 0; k <= K; k++) {
      const a = (k / K) * Math.PI * 2;
      for (const [dr, dh] of [[r0, h0], [r1, h1]]) {
        const y = y0 + dh;
        const sc = sectAt(A, y, a, xMax);
        const r = sc.r + base0 + dr;
        const p = [Math.sin(a) * r, y, sc.cz + Math.cos(a) * r];
        // face: perpendicular to the profile segment, outward
        const tn = [r1 - r0, h1 - h0], nl = Math.hypot(tn[0], tn[1]) || 1;
        const nr = tn[1] / nl, ny = -tn[0] / nl;
        out.P.push(...p); out.N.push(Math.sin(a) * nr, ny, Math.cos(a) * nr);
        if (!skinCache[k]) skinCache[k] = nearestSkin(A, [Math.sin(a) * sc.r, y0, sc.cz + Math.cos(a) * sc.r], 4);
        out.J.push(...skinCache[k].j); out.W.push(...skinCache[k].w);
        out.D.push(channelOf(d.slot, (d.chs && d.chs[s]) || d.ch || 'secondary'), 0.2 * hash3(p));
      }
    }
    for (let k = 0; k < K; k++) { const a = base + k * 2; out.I.push(a, a + 2, a + 3, a, a + 3, a + 1); }
  }
  fixWinding(out, (i) => [out.N[i * 3], out.N[i * 3 + 1], out.N[i * 3 + 2]]);
  return { data: out, cover: new Set() };
}
/** A rigid fitting on the body surface: buckle (box), emblem (an extruded sigil), stud. */
const SIGILS = {
  shield: [[0, 0.04], [0.032, 0.03], [0.03, -0.01], [0, -0.045], [-0.03, -0.01], [-0.032, 0.03]],
  bell: [[0, 0.042], [0.014, 0.032], [0.02, 0.0], [0.034, -0.03], [-0.034, -0.03], [-0.02, 0.0], [-0.014, 0.032]],
  nib: [[0, 0.045], [0.018, 0.012], [0.008, -0.04], [0, -0.03], [-0.008, -0.04], [-0.018, 0.012]],
  star: Array.from({ length: 10 }, (_, i) => { const a = i / 10 * Math.PI * 2, r = i % 2 ? 0.016 : 0.042; return [Math.sin(a) * r, Math.cos(a) * r]; }),
  crescent: [[0.0, 0.042], [0.026, 0.02], [0.03, -0.01], [0.012, -0.04], [0.016, -0.008], [0.01, 0.02]],
  lamp: [[0, 0.044], [0.012, 0.03], [0.026, 0.0], [0.016, -0.034], [-0.016, -0.034], [-0.026, 0.0], [-0.012, 0.03]],
};
function fittingPiece(A, d) {
  const L = A.L;
  let geo;
  if (d.shape === 'emblem') {
    const pts = SIGILS[d.sigil || 'shield'];
    const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x * (d.size || 1), y * (d.size || 1)) : s.moveTo(x * (d.size || 1), y * (d.size || 1))));
    geo = new THREE.ExtrudeGeometry(s, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 });
  } else geo = new THREE.BoxGeometry(d.w || 0.06, d.h || 0.05, d.dz || 0.012);
  geo = geo.index ? geo.toNonIndexed() : geo;
  geo.computeVertexNormals();
  const y = d.y === 'chest' ? L.chest + 0.03 : d.y === 'belt' ? lerp(L.pelvis, L.waist, 0.55) : d.y == null ? L.chest : d.y;
  const ang = d.a || 0;
  const sc = sectAt(A, y, ang, ang ? 0.6 : 0.1);
  const rr = sc.r + (d.off || 0.03);
  const p0 = [Math.sin(ang) * rr, y, sc.cz + Math.cos(ang) * rr];
  const sk = nearestSkin(A, [Math.sin(ang) * sc.r, y, sc.cz + Math.cos(ang) * sc.r], 3);
  if (ang) { const q = new THREE.Matrix4().makeRotationY(ang); geo.applyMatrix4(q); }
  const out = { P: [], N: [], J: [], W: [], D: [], I: [] };
  geo.computeVertexNormals();
  const P = geo.attributes.position, N = geo.attributes.normal;
  for (let i = 0; i < P.count; i++) {
    out.P.push(P.getX(i) + p0[0], P.getY(i) + p0[1], P.getZ(i) + p0[2]); out.N.push(N.getX(i), N.getY(i), N.getZ(i));
    out.J.push(...sk.j); out.W.push(...sk.w); out.D.push(channelOf(d.slot, d.ch || 'metal'), 0.1); out.I.push(i);
  }
  return { data: out, cover: new Set() };
}

export function buildPiece(A, d) {
  if (SHELL[d.shape]) {
    const r = shellPiece(A, d);
    if (d.shape === 'boots') {   // bodyfit: the shoe under the shaft, one piece
      const q = shoePiece(A, d), n = r.data.P.length / 3;
      for (const k of ['P', 'N', 'J', 'W', 'D']) for (const v of q.data[k]) r.data[k].push(v);
      for (const i of q.data.I) r.data.I.push(i + n);
      for (let i = 0; i < q.data.P.length / 3; i++) r.data.V.push(-1);
      for (const v of q.cover) r.cover.add(v);
    }
    // outfit3 fix pass: the shells a skirt covers on the thigh (trousers, cuisses, a tunic's hem) are pressed by the
    // same lap fold, each to its own offset, so the layers keep their rest order on a raised thigh (pressed skirts
    // over unpressed trousers let the trousers and the hem show through in a sit)
    if (SKIRT_SKIN.lap && SKIRT_SKIN.lapShells.includes(d.shape)) { const Q = lapOffsets(A, r.data, { off: d.off || 0.006 }); if (Q) r.data.Q = Array.from(Q); }
    return r;
  }
  if (d.shape === 'skirt') return skirtPiece(A, d);
  if (d.shape === 'ring') return ringPiece(A, d);
  if (d.shape === 'emblem' || d.shape === 'buckle') return fittingPiece(A, d);
  throw new Error('outfit: unknown shape ' + d.shape);
}
export const SHAPES = [...Object.keys(SHELL), 'skirt', 'ring', 'emblem', 'buckle'];
export { newId };
