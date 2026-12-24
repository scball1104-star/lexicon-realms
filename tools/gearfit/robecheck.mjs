// Robe check (fit4, 2026-12-23): does the trouser leg come out through a robe in the walk and the run? Node only, the
// clipping check's own CPU skinning (tools/outfitforge/clipcheck.mjs: skin weights, the lap fold, the knee drape and
// the leg push-out, as the vertex shader). A trouser vertex that sits under a robe's cloth at rest (a ray out from the
// leg's axis through it meets the robe) "shows" in a pose when it is more than 4 mm outside the robe's surface there
// (signed along the robe's own posed normal at the nearest robe vertex). Robes: skirt pieces that reach past mid thigh;
// open skirts (split, front, panels, tails) count only where they had cloth over the vertex at rest. `bare`: such a
// vertex with no robe cloth within 10 cm in a pose (a leg out through the robe's own opening, by design).
//
//   node tools/gearfit/robecheck.mjs [--cls mender,scribe] [--tiers band3,raid] [--clips Walk_Loop,Jog_Fwd_Loop] [--out f.json]
// Prints ROBECHECK_DONE: rows=<n> worst_pct=<x> worst_mm=<x>.
import fs from 'node:fs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { loadBody, setBuild } from '../outfitforge/clipcheck.mjs';
import { buildPiece } from '../../src/render3d/outfit/shapes.js';
import { applyLap, lapRig } from '../../src/render3d/outfit/lap.js';
import { applyPush, applyDrape, pushRig } from '../../src/render3d/outfit/push.js';
import { outfitFor } from '../../src/render3d/outfit/catalog.js';
import { clipFor } from '../../src/render3d/hero.js';
import { equipFor, CLASSES } from '../outfitforge/looks.js';
import { buildContent } from '../../src/data/maps/index.js';
import { BUILDS } from '../../src/data/appearance.js';
import { loadGltf } from '../outfitforge/node_gltf.mjs';
import { decodeClips } from '../../src/render3d/anim_clips.js';
import path from 'node:path';
import { ROOT } from '../outfitforge/node_gltf.mjs';

const argv = process.argv.slice(2), opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const classes = opt('--cls', CLASSES.join(',')).split(','), tiers = opt('--tiers', 'band3,band4,raid').split(',');
const clips = opt('--clips', 'Walk_Loop,Jog_Fwd_Loop').split(','), builds = opt('--builds', '1,3').split(',').map(Number);
const SHOW = 0.004, SAMPLES = 6;
const items = buildContent().items;
let LIB = null;
async function lib() {
  if (LIB) return LIB;
  const g = await loadGltf('assets3d/ual/UAL_clips.glb');
  let pel = null; g.scene.traverse((b) => { if (b.name === 'pelvis') pel = b; });
  LIB = new Map(g.animations.map((c) => [c.name, c]));
  LIB.pelvisLen = pel ? pel.position.length() : 1;   // (clipFor scales the root by it, as clipcheck's library)
  try { const J = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets3d/anim/lr_clips.json'), 'utf8')); for (const [n, c] of decodeClips(THREE, J, LIB.pelvisLen)) if (!c.userData.add) LIB.set(n, c); } catch (e) { /* library only */ }
  return LIB;
}
const boneMats = (sm) => { const bs = sm.skeleton.bones, out = new Float32Array(bs.length * 16), m = new THREE.Matrix4(); bs.forEach((b, i) => { m.multiplyMatrices(b.matrixWorld, sm.skeleton.boneInverses[i]); out.set(m.elements, i * 16); }); return out; };
function skin(P, J, W, M, i, out, normal = false) {
  const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; let ox = 0, oy = 0, oz = 0;
  for (let k = 0; k < 4; k++) { const w = W[i * 4 + k]; if (!w) continue; const e = J[i * 4 + k] * 16;
    ox += w * (M[e] * x + M[e + 4] * y + M[e + 8] * z + (normal ? 0 : M[e + 12])); oy += w * (M[e + 1] * x + M[e + 5] * y + M[e + 9] * z + (normal ? 0 : M[e + 13])); oz += w * (M[e + 2] * x + M[e + 6] * y + M[e + 10] * z + (normal ? 0 : M[e + 14])); }
  out[0] = ox; out[1] = oy; out[2] = oz; return out;
}
// (a robe is two-sided: the nearest vertex can be on its inside, normal in. Robe normals are turned to face out from the
// hips' vertical axis, so the inner face reads as just under the outer one)
const pelvisAt = (A, M) => { const e = A.bone('pelvis') * 16, h = A.bind.pelvis; return [M[e] * h[0] + M[e + 4] * h[1] + M[e + 8] * h[2] + M[e + 12], 0, M[e + 2] * h[0] + M[e + 6] * h[1] + M[e + 10] * h[2] + M[e + 14]]; };
const outward = (q, c) => { for (let i = 0; i < q.P.length / 3; i++) { const dx = q.P[i * 3] - c[0], dz = q.P[i * 3 + 2] - c[2]; if (dx * q.N[i * 3] + dz * q.N[i * 3 + 2] < 0) { q.N[i * 3] *= -1; q.N[i * 3 + 1] *= -1; q.N[i * 3 + 2] *= -1; } } return q; };
const posePiece = (A, D, M, rig, prig) => {
  const n = D.P.length / 3, P = new Float32Array(n * 3), N = new Float32Array(n * 3), t = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    skin(D.P, D.J, D.W, M, i, t);
    if (D.Q) applyLap(t, M, D.Q, i, rig, D.P, D.J, D.W);
    if (D.R) { applyDrape(t, M, i, D.P, D.J, D.W, prig, rig, D.K || null); applyPush(t, M, D.R, i, prig); }
    P.set(t, i * 3);
    skin(D.N, D.J, D.W, M, i, t, true); const l = Math.hypot(t[0], t[1], t[2]) || 1; N[i * 3] = t[0] / l; N[i * 3 + 1] = t[1] / l; N[i * 3 + 2] = t[2] / l;
  }
  return { P, N };
};
const grid = (P) => { const C = 0.1, g = new Map(); for (let i = 0; i < P.length / 3; i++) { const k = `${Math.floor(P[i * 3] / C)},${Math.floor(P[i * 3 + 1] / C)},${Math.floor(P[i * 3 + 2] / C)}`; const l = g.get(k); if (l) l.push(i); else g.set(k, [i]); } return { C, g }; };
const nearest = (G, P, x, y, z) => { const { C, g } = G, cx = Math.floor(x / C), cy = Math.floor(y / C), cz = Math.floor(z / C); let best = -1, bd = 0.01; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const l = g.get(`${cx + dx},${cy + dy},${cz + dz}`); if (!l) continue; for (const i of l) { const d = (P[i * 3] - x) ** 2 + (P[i * 3 + 1] - y) ** 2 + (P[i * 3 + 2] - z) ** 2; if (d < bd) { bd = d; best = i; } } } return best; };
const rows = []; let worstPct = 0, worstMm = 0;
for (const base of ['male', 'female']) {
  const B = await loadBody(base), A = B.A, L = await lib(), rig = lapRig(A), prig = pushRig(A);
  for (const cls of classes) for (const tier of tiers) {
    const o = outfitFor({ cls, base, equip: equipFor(cls, tier, items), items, lk: {} });
    const robes = o.pieces.filter((d) => d.shape === 'skirt' && (d.len || 0) >= 0.45 && d.open !== 'tassets');
    const tr = o.pieces.find((d) => d.shape === 'trousers');
    if (!robes.length || !tr) continue;
    const T = buildPiece(A, tr).data, R = robes.map((d) => ({ d, D: buildPiece(A, d).data }));
    for (const b of builds) {
      setBuild(B.sm, BUILDS[b]);
      // at rest: which trouser vertices a robe's cloth covers (the nearest robe vertex within 10 cm, the trouser inside it)
      const n = T.P.length / 3, I = new Float32Array(A.names.length * 16); for (let k = 0; k < A.names.length; k++) I.set(new THREE.Matrix4().elements, k * 16);
      const rest = R.map((r) => { const p = outward(posePiece(A, r.D, I, rig, prig), pelvisAt(A, I)); return { ...p, G: grid(p.P) }; });
      const under = new Uint8Array(n);
      // only well above the hem (12 cm): a shin swinging forward out from under a hem in a stride is not through the cloth
      let hemY = Infinity; for (const r of R) for (let i = 0; i < r.D.P.length / 3; i++) hemY = Math.min(hemY, r.D.P[i * 3 + 1]);
      for (let i = 0; i < n; i++) for (const q of rest) {
        if (T.P[i * 3 + 1] < hemY + 0.12) break; const j = nearest(q.G, q.P, T.P[i * 3], T.P[i * 3 + 1], T.P[i * 3 + 2]); if (j >= 0 && (T.P[i * 3] - q.P[j * 3]) * q.N[j * 3] + (T.P[i * 3 + 1] - q.P[j * 3 + 1]) * q.N[j * 3 + 1] + (T.P[i * 3 + 2] - q.P[j * 3 + 2]) * q.N[j * 3 + 2] < 0) { under[i] = 1; break; } }
      const nu = under.reduce((a, c) => a + c, 0), shown = new Uint8Array(n), bare = new Uint8Array(n); let worst = 0, wclip = '';
      for (const name of clips) {
        if (!L.get(name)) continue;
        const clip = clipFor(L, name, B.pelvisLen); B.mixer.stopAllAction(); const act = B.mixer.clipAction(clip); act.reset(); act.play();
        for (let s = 0; s < SAMPLES; s++) {
          B.mixer.setTime(clip.duration * (s + 0.5) / SAMPLES); B.g.scene.updateMatrixWorld(true);
          const M = boneMats(B.sm), tp = posePiece(A, T, M, rig, prig), pc = pelvisAt(A, M), rp = R.map((r) => { const p = outward(posePiece(A, r.D, M, rig, prig), pc); return { ...p, G: grid(p.P) }; });
          for (let i = 0; i < n; i++) {
            if (!under[i]) continue;
            const x = tp.P[i * 3], y = tp.P[i * 3 + 1], z = tp.P[i * 3 + 2];
            let inside = false, out = Infinity;
            for (const q of rp) { const j = nearest(q.G, q.P, x, y, z); if (j < 0) continue; const sd = (x - q.P[j * 3]) * q.N[j * 3] + (y - q.P[j * 3 + 1]) * q.N[j * 3 + 1] + (z - q.P[j * 3 + 2]) * q.N[j * 3 + 2]; if (sd <= SHOW) { inside = true; break; } out = Math.min(out, sd); }
            if (!inside && out === Infinity) bare[i] = 1;
            if (!inside && out < Infinity) { shown[i] = 1; if (out > worst) { worst = out; wclip = name; } }
          }
        }
        B.mixer.uncacheClip(clip);
      }
      setBuild(B.sm, null);
      const nb = bare.reduce((a, c) => a + c, 0), k = shown.reduce((a, c) => a + c, 0), pct = nu ? +(100 * k / nu).toFixed(2) : 0, mm = +(worst * 1000).toFixed(1);
      worstPct = Math.max(worstPct, pct); worstMm = Math.max(worstMm, mm);
      rows.push({ base, cls, tier, build: BUILDS[b].name, robes: robes.map((d) => d.open || 'closed').join('+'), under: nu, shown: k, pct, worstMm: mm, clip: wclip, bare: nb });
      console.log(`${base.padEnd(6)} ${cls.padEnd(9)} ${tier.padEnd(6)} ${BUILDS[b].name.padEnd(6)} ${robes.map((d) => d.open || 'closed').join('+').padEnd(18)} under ${String(nu).padStart(5)} shown ${String(k).padStart(4)} (${pct}%) worst ${mm} mm ${wclip}  bare ${nb}`);
    }
  }
}
if (argv.includes('--out')) fs.writeFileSync(opt('--out'), JSON.stringify(rows, null, 1));
console.log(`ROBECHECK_DONE: rows=${rows.length} worst_pct=${worstPct} worst_mm=${worstMm}`);
