// Hem trim check (outfit5, 2026-11-29): does a pose smear a skirt's hem trim over the cloth? Node only, the same CPU
// skinning as clipcheck.mjs (skin weights, then the knee drape and the leg push-out of push.js, as the vertex shader).
//
//   node tools/outfitforge/hemcheck.mjs                    every class x tier, both bodies, the sitting, mounted and
//                                                          crouching clips; prints the worst growth per outfit
//   node tools/outfitforge/hemcheck.mjs --only wayfinder   one class
//
// The dye channel is per vertex and the fragment shader rounds the blend (material.js), so the trim shows wherever the
// rounded channel is the trim's. This measures that area (sampled inside every triangle) at rest and in each pose,
// for every skirt piece; "growth" is the posed area over the rest area. The Wayfinder raid sit had its hem trim
// grow several times over (a band of quads 6 cm tall half on the thigh and half on the shin: "teal patches").
// Works on a tree without outfit5's drape shares too (to measure a base copy). Prints HEMCHECK_DONE: outfits=<n>
// worst=<x> over2=<pieces> (machine-read sentinel).
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { loadGltf, ROOT } from './node_gltf.mjs';
import { analyseBody } from '../../src/render3d/outfit/body.js';
import { buildPiece } from '../../src/render3d/outfit/shapes.js';
import * as PUSH from '../../src/render3d/outfit/push.js';
import { lapRig } from '../../src/render3d/outfit/lap.js';
import { channelOf } from '../../src/render3d/outfit/material.js';
import { outfitFor } from '../../src/render3d/outfit/catalog.js';
import { clipFor } from '../../src/render3d/hero.js';
import { equipFor, TOOL_TIERS, CLASSES } from './looks.js';
import { buildContent } from '../../src/data/maps/index.js';
import { decodeClips } from '../../src/render3d/anim_clips.js';

export const HEM_CLIPS = ['Sitting_Idle_Loop', 'LR_Sit_Down', 'LR_Sit_Ground', 'LR_Mount_Sit', 'Crouch_Idle_Loop', 'Walk_Loop'];
const HAS_K = typeof PUSH.drapeShares === 'function';   // outfit5's per-vertex drape shares (a base copy has none)

const bodies = new Map();
export async function body(base) {
  if (bodies.has(base)) return bodies.get(base);
  const g = await loadGltf(`assets3d/ubc/Superhero_${base === 'female' ? 'Female' : 'Male'}_FullBody.gltf`);
  let sm = null;
  g.scene.traverse((m) => { if (m.isSkinnedMesh && m.geometry.attributes.position.count > 5000) sm = m; });
  const pel = sm.skeleton.bones.find((b) => b.name === 'pelvis');
  const out = { g, sm, A: analyseBody(sm, base), mixer: new THREE.AnimationMixer(g.scene), pelvisLen: pel.position.length() };
  bodies.set(base, out);
  return out;
}
let LIB = null;
export async function lib() {
  if (LIB) return LIB;
  const g = await loadGltf('assets3d/ual/UAL_clips.glb');
  let pel = null;
  g.scene.traverse((b) => { if (b.name === 'pelvis') pel = b; });
  LIB = new Map(g.animations.map((c) => [c.name, c]));
  LIB.pelvisLen = pel ? pel.position.length() : 1;
  try {
    const J = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets3d/anim/lr_clips.json'), 'utf8'));
    for (const [n, c] of decodeClips(THREE, J, LIB.pelvisLen)) if (!c.userData.add) LIB.set(n, c);
  } catch (e) { /* the library's clips only */ }
  return LIB;
}
export function boneMats(sm) {
  const bs = sm.skeleton.bones, out = new Float32Array(bs.length * 16), m = new THREE.Matrix4();
  bs.forEach((b, i) => { m.multiplyMatrices(b.matrixWorld, sm.skeleton.boneInverses[i]); out.set(m.elements, i * 16); });
  return out;
}
export function posed(D, M, rig, lrig) {
  const n = D.P.length / 3, X = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = D.P[i * 3], y = D.P[i * 3 + 1], z = D.P[i * 3 + 2], o = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const w = D.W[i * 4 + k]; if (!w) continue;
      const e = D.J[i * 4 + k] * 16;
      o[0] += w * (M[e] * x + M[e + 4] * y + M[e + 8] * z + M[e + 12]); o[1] += w * (M[e + 1] * x + M[e + 5] * y + M[e + 9] * z + M[e + 13]); o[2] += w * (M[e + 2] * x + M[e + 6] * y + M[e + 10] * z + M[e + 14]);
    }
    if (D.R) {
      if (HAS_K) PUSH.applyDrape(o, M, i, D.P, D.J, D.W, rig, lrig, D.K || null); else PUSH.applyDrape(o, M, i, D.P, D.J, D.W, rig, lrig);
      PUSH.applyPush(o, M, D.R, i, rig);
    }
    X.set(o, i * 3);
  }
  return X;
}
// the area (m2) where the rounded blended channel is the trim's, sampled inside each triangle
const SUB = 6;
export function trimArea(D, X, trimCh) {
  let area = 0;
  for (let t = 0; t < D.I.length; t += 3) {
    const a = D.I[t], b = D.I[t + 1], c = D.I[t + 2];
    const ca = D.D[a * 2], cb = D.D[b * 2], cc = D.D[c * 2];
    let frac;
    if (ca === cb && cb === cc) frac = Math.round(ca) === trimCh ? 1 : 0;
    else {
      let hit = 0, tot = 0;
      for (let i = 0; i <= SUB; i++) for (let j = 0; j <= SUB - i; j++) { const u = i / SUB, v = j / SUB, w = 1 - u - v; tot++; if (Math.round(u * ca + v * cb + w * cc) === trimCh) hit++; }
      frac = hit / tot;
    }
    if (!frac) continue;
    const ux = X[b * 3] - X[a * 3], uy = X[b * 3 + 1] - X[a * 3 + 1], uz = X[b * 3 + 2] - X[a * 3 + 2];
    const vx = X[c * 3] - X[a * 3], vy = X[c * 3 + 1] - X[a * 3 + 1], vz = X[c * 3 + 2] - X[a * 3 + 2];
    area += frac * 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return area;
}

/** Hem trim growth of one outfit's skirts. Returns { pieces: [{ piece, rest, worst, clip }], worst }. */
export async function checkHems(base, outfit, { clips = HEM_CLIPS, samples = 4 } = {}) {
  const B = await body(base), L = await lib();
  const A = B.A, rig = PUSH.pushRig(A), lrig = lapRig(A);
  const I = new Float32Array(A.names.length * 16);
  for (let i = 0; i < A.names.length; i++) I.set(new THREE.Matrix4().elements, i * 16);
  const sk = outfit.pieces.filter((d) => d.shape === 'skirt').map((d) => {
    const D = buildPiece(A, d).data, trimCh = channelOf(d.slot, d.trimCh || 'trim');
    return { d, D, trimCh, rest: trimArea(D, posed(D, I, rig, lrig), trimCh), worst: 1, clip: null };
  }).filter((p) => p.rest > 1e-6);
  for (const name of clips) {
    if (!L.get(name) || !sk.length) continue;
    const clip = clipFor(L, name, B.pelvisLen);
    B.mixer.stopAllAction();
    const act = B.mixer.clipAction(clip); act.reset(); act.play();
    for (let s = 0; s < samples; s++) {
      B.mixer.setTime((clip.duration * (s + 0.5)) / samples);
      B.g.scene.updateMatrixWorld(true);
      const M = boneMats(B.sm);
      for (const p of sk) { const g = trimArea(p.D, posed(p.D, M, rig, lrig), p.trimCh) / p.rest; if (g > p.worst) { p.worst = g; p.clip = name; } }
    }
    B.mixer.uncacheClip(clip);
  }
  const pieces = sk.map((p) => ({ piece: `${p.d.mat}/${p.d.open || 'closed'}/len ${p.d.len}`, rest: +(p.rest * 1e4).toFixed(1), worst: +p.worst.toFixed(2), clip: p.clip }));
  return { pieces, worst: pieces.reduce((m, p) => Math.max(m, p.worst), 1) };
}

async function main() {
  const argv = process.argv.slice(2);
  const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : '';
  const tiers = argv.includes('--tiers') ? argv[argv.indexOf('--tiers') + 1].split(',') : TOOL_TIERS;
  const items = buildContent().items;
  let n = 0, worst = 1, over2 = 0, all = 0;
  const rows = [];
  for (const base of ['male', 'female']) for (const cls of CLASSES) for (const tier of tiers) {
    if (only && cls !== only) continue;
    const r = await checkHems(base, outfitFor({ cls, base, equip: equipFor(cls, tier, items), items, lk: {} }));
    if (!r.pieces.length) continue;
    n++; worst = Math.max(worst, r.worst);
    for (const p of r.pieces) { all++; if (p.worst > 2) over2++; }
    rows.push({ base, cls, tier, ...r });
    console.log(`  ${base.padEnd(6)} ${cls.padEnd(9)} ${tier.padEnd(8)} ` + r.pieces.map((p) => `${p.piece} rest ${p.rest} cm2 x${p.worst}${p.clip ? ' (' + p.clip + ')' : ''}`).join(' | '));
  }
  if (argv.includes('--json')) fs.writeFileSync(argv[argv.indexOf('--json') + 1], JSON.stringify(rows, null, 1));
  console.log(`HEMCHECK_DONE: outfits=${n} worst=${worst.toFixed(2)} over2=${over2} of ${all}`);
}
if (process.argv[1] && process.argv[1].endsWith('hemcheck.mjs')) main().catch((e) => { console.log('HEMCHECK_DONE: outfits=0 worst=-1 over2=-1 error', e && e.stack); process.exit(1); });
