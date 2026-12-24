// Outfit geometry core: a triangle soup over the base body (or over generated rings), cut by scalar fields.
//
// A corner is { id, p: [x,y,z], n: [x,y,z], j: [4 bone indices], w: [4 weights] } in bind space. Corners made from the
// body are one per welded body vertex (seam duplicates share one), so every shell is closed across the body's UV seams.
// A tri is { c: [c0, c1, c2], band, ch }. A seg is a cut line { a, b, A, B } between tri A (kept / one side) and tri B
// (the other side, or null for an open edge).
//
//   const S = bodySoup(A)                        every body triangle
//   clip(S, f, tag)                              keep where f(corner) >= 0; the cut line becomes open edge segs
//   slice(S, f, iso, tag)                        split along f = iso, keep both sides; the cut becomes step segs
//   exportPiece(S, { off, wear, lip, inset })    -> flat arrays (position, normal, skin, dye channel + wear), with a lip
//                                                down to the body along every open edge and a step face wherever two
//                                                bands of different offset meet (layered plates, lames)
let NEXT = 1 << 24;   // ids for corners that are not body vertices (cut points, generated rings)
export const newId = () => NEXT++;

export function corner(p, n, j, w, id = newId()) { return { id, p, n, j, w }; }

/** Every triangle of the body as a soup (corners shared per welded vertex). */
export function bodySoup(A, keep = null) {
  const byWeld = new Map();
  const cOf = (v) => {
    const id = A.weld[v];
    let c = byWeld.get(id);
    if (!c) {
      c = corner([A.pos[v * 3], A.pos[v * 3 + 1], A.pos[v * 3 + 2]], [A.nrm[v * 3], A.nrm[v * 3 + 1], A.nrm[v * 3 + 2]],
        [A.j[v * 4], A.j[v * 4 + 1], A.j[v * 4 + 2], A.j[v * 4 + 3]], [A.w[v * 4], A.w[v * 4 + 1], A.w[v * 4 + 2], A.w[v * 4 + 3]], id);
      c.v = v;
      byWeld.set(id, c);
    }
    return c;
  };
  const tris = [];
  for (let i = 0; i < A.tris.length; i += 3) {
    const a = A.tris[i], b = A.tris[i + 1], c = A.tris[i + 2];
    if (keep && !keep(a, b, c)) continue;
    tris.push({ c: [cOf(a), cOf(b), cOf(c)], band: 0, ch: 0 });
  }
  return { tris, segs: [] };
}

function mixSkin(a, b, t) {
  // the up-to-8 influences of the two ends, merged by bone, the top 4 kept and normalised
  const bj = [], bw = [];
  for (let k = 0; k < 8; k++) {
    const src = k < 4 ? a : b, q = k & 3, wt = src.w[q] * (k < 4 ? 1 - t : t);
    if (wt <= 0) continue;
    const at = bj.indexOf(src.j[q]);
    if (at >= 0) bw[at] += wt; else { bj.push(src.j[q]); bw.push(wt); }
  }
  const j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  let s = 0;
  for (let k = 0; k < 4 && bj.length; k++) {
    let best = 0;
    for (let i = 1; i < bj.length; i++) if (bw[i] > bw[best]) best = i;
    j[k] = bj[best]; w[k] = bw[best]; s += bw[best];
    bj.splice(best, 1); bw.splice(best, 1);
  }
  if (s > 0) for (let k = 0; k < 4; k++) w[k] /= s;
  return { j, w };
}
function cutPoint(cuts, a, b, fa, fb) {
  const k = a.id < b.id ? a.id * 67108864 + b.id : b.id * 67108864 + a.id;
  let c = cuts.get(k);
  if (c) return c;
  const t = fa / (fa - fb);
  const p = [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t, a.p[2] + (b.p[2] - a.p[2]) * t];
  const n = [a.n[0] + (b.n[0] - a.n[0]) * t, a.n[1] + (b.n[1] - a.n[1]) * t, a.n[2] + (b.n[2] - a.n[2]) * t];
  const l = Math.hypot(n[0], n[1], n[2]) || 1; n[0] /= l; n[1] /= l; n[2] /= l;
  const sk = mixSkin(a, b, t);
  c = corner(p, n, sk.j, sk.w);
  cuts.set(k, c);
  return c;
}
let STAMP = 1;
const has = (t, p, q) => (t.c[0] === p || t.c[1] === p || t.c[2] === p) && (t.c[0] === q || t.c[1] === q || t.c[2] === q);

/** Split every triangle crossing f = iso. Returns the soup; tris carry on their band/ch; new segs join the two sides.
 *  drop: keep only f >= iso (the cut line becomes open edge segs). */
export function slice(S, f, iso = 0, tag = null, { drop = false } = {}) {
  const stamp = STAMP++;
  const F = (c) => { if (c._s !== stamp) { let v = f(c) - iso; if (v === 0) v = 1e-7; c._v = v; c._s = stamp; } return c._v; };
  const cuts = new Map();
  const out = [], segs = [];
  const split = S.segs.length ? new Map() : null;   // old tri -> its pieces (to re-attach the earlier cut lines)
  for (const t of S.tris) {
    const a = t.c[0], b = t.c[1], c = t.c[2], fa = F(a), fb = F(b), fc = F(c);
    const pa = fa >= 0, pb = fb >= 0, pc = fc >= 0;
    if (pa === pb && pb === pc) { if (!(drop && !pa)) out.push(t); else if (split) split.set(t, []); continue; }
    let x, y, z, fx, fy, fz;
    if (pa !== pb && pa !== pc) { x = a; y = b; z = c; fx = fa; fy = fb; fz = fc; }
    else if (pb !== pa && pb !== pc) { x = b; y = c; z = a; fx = fb; fy = fc; fz = fa; }
    else { x = c; y = a; z = b; fx = fc; fy = fa; fz = fb; }
    const xy = cutPoint(cuts, x, y, fx, fy), xz = cutPoint(cuts, x, z, fx, fz);
    const t1 = { c: [x, xy, xz], band: t.band, ch: t.ch };
    const t2 = { c: [xy, y, z], band: t.band, ch: t.ch };
    const t3 = { c: [xy, z, xz], band: t.band, ch: t.ch };
    if (drop) {
      if (fx >= 0) { out.push(t1); segs.push({ a: xy, b: xz, A: t1, B: null }); if (split) split.set(t, [t1]); }
      else { out.push(t2, t3); segs.push({ a: xy, b: xz, A: t3, B: null }); if (split) split.set(t, [t2, t3]); }
    } else {
      out.push(t1, t2, t3);
      segs.push({ a: xy, b: xz, A: t1, B: t3 });
      if (split) split.set(t, [t1, t2, t3]);
    }
  }
  // earlier cut lines: split where they cross, drop what was cut away, re-attach to the pieces of split tris
  const kept = [];
  const reattach = (s) => {
    for (const side of ['A', 'B']) {
      const t = s[side];
      if (!t || !split.has(t)) continue;
      const sub = split.get(t).find((u) => has(u, s.a, s.b)) || null;
      s[side] = sub;
    }
    if (s.A || s.B) { if (!s.A) { s.A = s.B; s.B = null; } kept.push(s); }
  };
  for (const s of S.segs) {
    const fa = F(s.a), fb = F(s.b);
    if (drop && fa < 0 && fb < 0) continue;
    if ((fa >= 0) === (fb >= 0)) { reattach(s); continue; }
    const m = cutPoint(cuts, s.a, s.b, fa, fb);
    const s1 = { a: s.a, b: m, A: s.A, B: s.B }, s2 = { a: m, b: s.b, A: s.A, B: s.B };
    if (drop) reattach(fa >= 0 ? s1 : s2); else { reattach(s1); reattach(s2); }
  }
  S.tris = out;
  S.segs = kept.concat(segs);
  return S;
}
export const clip = (S, f, tag) => slice(S, f, 0, tag, { drop: true });

const centroid = (t) => [(t.c[0].p[0] + t.c[1].p[0] + t.c[2].p[0]) / 3, (t.c[0].p[1] + t.c[1].p[1] + t.c[2].p[1]) / 3, (t.c[0].p[2] + t.c[1].p[2] + t.c[2].p[2]) / 3];
const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
export { centroid };

/** Mark tris by their centroid corner-average: fn(tri, avgCorner) -> sets band / ch. */
export function paint(S, fn) {
  for (const t of S.tris) {
    const p = centroid(t);
    const n = [0, 1, 2].reduce((s, k) => [s[0] + t.c[k].n[0], s[1] + t.c[k].n[1], s[2] + t.c[k].n[2]], [0, 0, 0]);
    fn(t, { p, n });
  }
  return S;
}

// ---------------------------------------------------------------- export
/** Flat arrays for one piece. off(corner, band) -> metres along the corner's normal; wear(corner, ch) -> 0..1.
 *  lip: close every open edge down to inset under the body. Steps close every seg between bands of different offset. */
export function exportPiece(S, { off = () => 0.01, wear = () => 0, lip = true, inset = 0.004, lipCh = null } = {}) {
  const P = [], N = [], J = [], W = [], D = [], I = [], V = [];
  const index = new Map();   // corner id, band, channel -> output vertex
  // V: the body vertex each output vertex sits on (-1 for cut points and lips), for the hidden-layer cull
  const put = (p, n, c, ch, wr, onBody = false) => { P.push(p[0], p[1], p[2]); N.push(n[0], n[1], n[2]); J.push(...c.j); W.push(...c.w); D.push(ch, wr); V.push(onBody && c.v !== undefined ? c.v : -1); return P.length / 3 - 1; };
  const at = (c, band, ch) => {
    const k = (c.id * 32 + band) * 32 + ch;
    let i = index.get(k);
    if (i === undefined) {
      const o = off(c, band);
      i = put([c.p[0] + c.n[0] * o, c.p[1] + c.n[1] * o, c.p[2] + c.n[2] * o], c.n, c, ch, wear(c, ch, band), true);
      index.set(k, i);
    }
    return i;
  };
  for (const t of S.tris) I.push(at(t.c[0], t.band, t.ch), at(t.c[1], t.band, t.ch), at(t.c[2], t.band, t.ch));
  const pOf = (c, o) => [c.p[0] + c.n[0] * o, c.p[1] + c.n[1] * o, c.p[2] + c.n[2] * o];
  // outfit2: the step and lip faces share their corners with the next segment along the same edge (normals averaged
  // at the end), instead of four vertices of their own per segment: a strap or a sole cut round a dense foot used to
  // double the piece's vertex count
  const shared = new Map(), sharedIdx = [];
  const sput = (key, p, n, c, ch, wr) => {
    if (key == null) return put(p, n, c, ch, wr);
    let i = shared.get(key);
    if (i === undefined) { i = put(p, n, c, ch, wr); shared.set(key, i); sharedIdx.push(i); return i; }
    N[i * 3] += n[0]; N[i * 3 + 1] += n[1]; N[i * 3 + 2] += n[2];
    return i;
  };
  const quad = (a0, b0, b1, a1, ca, cb, ch, wr, toward, keys = null) => {
    // a0 b0: the outer edge, a1 b1: the inner one; face it towards `toward`
    const e1 = [b0[0] - a0[0], b0[1] - a0[1], b0[2] - a0[2]], e2 = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n) || 1; n = n.map((x) => x / l);
    const flip = n[0] * toward[0] + n[1] * toward[1] + n[2] * toward[2] < 0;
    if (flip) n = n.map((x) => -x);
    const k = keys || [null, null, null, null];
    const i0 = sput(k[0], a0, n, ca, ch, wr), i1 = sput(k[1], b0, n, cb, ch, wr), i2 = sput(k[2], b1, n, cb, ch, wr), i3 = sput(k[3], a1, n, ca, ch, wr);
    if (!flip) I.push(i0, i1, i2, i0, i2, i3); else I.push(i0, i2, i1, i0, i3, i2);
  };
  for (const s of S.segs) {
    if (!s.A) continue;
    const mid = [(s.a.p[0] + s.b.p[0]) / 2, (s.a.p[1] + s.b.p[1]) / 2, (s.a.p[2] + s.b.p[2]) / 2];
    if (!s.B) {
      if (!lip) continue;
      const o = (c) => off(c, s.A.band), cA = centroid(s.A);
      const toward = [mid[0] - cA[0], mid[1] - cA[1], mid[2] - cA[2]];
      const ch = lipCh == null ? s.A.ch : lipCh;
      const t = `L${s.A.band}|${ch}|`;
      quad(pOf(s.a, o(s.a)), pOf(s.b, o(s.b)), pOf(s.b, -inset), pOf(s.a, -inset), s.a, s.b, ch, wear(s.a, ch), toward,
        [t + s.a.id + 'o', t + s.b.id + 'o', t + s.b.id + 'i', t + s.a.id + 'i']);
    } else if (s.A.band !== s.B.band) {
      const oa = off(s.a, s.A.band), ob = off(s.a, s.B.band);
      const hi = oa >= ob ? s.A : s.B, lo = hi === s.A ? s.B : s.A;
      if (Math.abs(oa - ob) < 1e-4) continue;
      const cl = centroid(lo);
      const toward = [cl[0] - mid[0], cl[1] - mid[1], cl[2] - mid[2]];
      const t = `S${hi.band}|${lo.band}|${hi.ch}|`;
      quad(pOf(s.a, off(s.a, hi.band)), pOf(s.b, off(s.b, hi.band)), pOf(s.b, off(s.b, lo.band)), pOf(s.a, off(s.a, lo.band)), s.a, s.b, hi.ch, wear(s.a, hi.ch, hi.band), toward,
        [t + s.a.id + 'h', t + s.b.id + 'h', t + s.b.id + 'l', t + s.a.id + 'l']);
    }
  }
  for (const i of sharedIdx) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l; }
  return { P, N, J, W, D, I, V };
}

/** Concatenate exported pieces. */
export function joinPieces(list, hidden = []) {
  // hidden[i]: a Set of body vertices covered by a piece further out than piece i (its triangles there are culled)
  const out = { P: [], N: [], J: [], W: [], D: [], I: [] };
  const lap = list.some((q) => q.Q);   // outfit3: the lap fold (lap.js), 7 per vertex, zeros for pieces without it
  if (lap) out.Q = [];
  const push = list.some((q) => q.R);   // outfit4: the leg push-out floors (push.js), 4 per vertex, zeros elsewhere
  if (push) out.R = [];
  const drape = list.some((q) => q.K);   // outfit5: the knee drape's shares (push.js drapeShares), 2 per vertex, zeros elsewhere
  if (drape) out.K = [];
  const arm = list.some((q) => q.RA);   // fit4: the upper arm push floors (push.js armRadii), 2 per vertex, zeros elsewhere
  if (arm) out.RA = [];
  list.forEach((q, qi) => {
    const hid = hidden[qi];
    const remap = new Int32Array(q.P.length / 3).fill(-1);   // only the vertices the kept triangles use are copied
    for (let t = 0; t < q.I.length; t += 3) {
      const a = q.I[t], b = q.I[t + 1], c = q.I[t + 2];
      if (hid && q.V && q.V[a] >= 0 && q.V[b] >= 0 && q.V[c] >= 0 && hid.has(q.V[a]) && hid.has(q.V[b]) && hid.has(q.V[c])) continue;
      for (const i of [a, b, c]) {
        if (remap[i] < 0) {
          remap[i] = out.P.length / 3;
          out.P.push(q.P[i * 3], q.P[i * 3 + 1], q.P[i * 3 + 2]); out.N.push(q.N[i * 3], q.N[i * 3 + 1], q.N[i * 3 + 2]);
          out.J.push(q.J[i * 4], q.J[i * 4 + 1], q.J[i * 4 + 2], q.J[i * 4 + 3]); out.W.push(q.W[i * 4], q.W[i * 4 + 1], q.W[i * 4 + 2], q.W[i * 4 + 3]);
          out.D.push(q.D[i * 2], q.D[i * 2 + 1]);
          if (lap) { if (q.Q) for (let k = 0; k < 7; k++) out.Q.push(q.Q[i * 7 + k]); else out.Q.push(0, 0, 0, 0, 0, 0, 0); }
          if (push) { if (q.R) out.R.push(q.R[i * 4], q.R[i * 4 + 1], q.R[i * 4 + 2], q.R[i * 4 + 3]); else out.R.push(0, 0, 0, 0); }
          if (drape) { if (q.K) out.K.push(q.K[i * 2], q.K[i * 2 + 1]); else out.K.push(0, 0); }
          if (arm) { if (q.RA) out.RA.push(q.RA[i * 2], q.RA[i * 2 + 1]); else out.RA.push(0, 0); }
        }
        out.I.push(remap[i]);
      }
    }
  });
  return out;
}
