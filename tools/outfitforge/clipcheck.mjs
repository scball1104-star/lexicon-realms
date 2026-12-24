// Outfit clipping check: pose the base body through the game's animation clips and report every garment vertex that
// sinks inside the body. Node only (no browser): the repo's own three.js skins the body and each garment piece on the
// CPU exactly as the GPU does (bone world matrix x inverse bind, four weights).
//
//   node tools/outfitforge/clipcheck.mjs                 every class x tier, both bodies; report to D:/LQOnline/forge/outfit
//   node tools/outfitforge/clipcheck.mjs --quick         three tiers, male body, 4 clips (what the qa test runs)
//   node tools/outfitforge/clipcheck.mjs --out <dir>
//   node tools/outfitforge/clipcheck.mjs --hard          only the hard poses (crouch, sit, death, big swings), every outfit
//
// outfit2 (2026-11-29): the game's own clips (assets3d/anim/lr_clips.json: sitting, the big two-hand and shield swings,
// the staff and book big casts, the dagger finisher, the jump) are posed too, and every report splits the sinking by
// pose group (crouch, sit, death, swing, move) for the skirts and tassets and for everything.
//
// A garment vertex "sinks" when, in a pose, it is more than DEPTH inside the body (signed distance along the nearest
// posed body vertex's normal) while it sat outside the body at rest (lips that tuck under a hem by design are not
// counted). Prints CLIPCHECK_DONE: outfits=<n> worst=<mm> sunk=<pct> (machine-read sentinel).
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { loadGltf } from './node_gltf.mjs';
import { analyseBody } from '../../src/render3d/outfit/body.js';
import { buildPiece } from '../../src/render3d/outfit/shapes.js';
import { applyLap, lapRig } from '../../src/render3d/outfit/lap.js';
import { applyPush, applyDrape, pushRig, applyArmPush, armRig } from '../../src/render3d/outfit/push.js';
import { outfitFor } from '../../src/render3d/outfit/catalog.js';
import { clipFor } from '../../src/render3d/hero.js';
import { equipFor, TOOL_TIERS, CLASSES } from './looks.js';
import { buildContent } from '../../src/data/maps/index.js';
import { decodeClips } from '../../src/render3d/anim_clips.js';
import { ROOT } from './node_gltf.mjs';

export const DEPTH = 0.008;   // 8 mm inside counts as sinking (the cloth shells sit 6 to 30 mm out at rest)
export const CLIPS = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sword_Attack', 'Sword_Idle', 'Spell_Simple_Shoot', 'Spell_Simple_Idle_Loop', 'Idle_Torch_Loop',
  'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Jump_Loop', 'Jump_Start', 'Punch_Cross', 'Hit_Chest', 'Death01', 'Sitting_Idle_Loop', 'Dance_Loop', 'Pistol_Aim_Neutral',
  // the game's own (animforge): sitting and mounted, the big swings and casts
  'LR_Sit_Down', 'LR_Sit_Ground', 'LR_Mount_Sit', 'LR_Sword_Slash', 'LR_TwoHand_Overhead', 'LR_TwoHand_Sweep', 'LR_Shield_Overhead', 'LR_Shield_Sweep',
  'LR_Staff_Big', 'LR_Book_Big', 'LR_Dagger_Combo3', 'LR_Jump'];
export const HARD = CLIPS.filter((c) => /Crouch|Sit|Death|Sword_Attack|Slash|Overhead|Sweep|_Big|Combo3/.test(c));
export const groupOf = (c) => (/Crouch/.test(c) ? 'crouch' : /Sit/.test(c) ? 'sit' : /Death/.test(c) ? 'death' : /Sword_Attack|Slash|Overhead|Sweep|_Big|Combo|Punch/.test(c) ? 'swing' : 'move');
export const GROUPS = ['move', 'swing', 'crouch', 'sit', 'death'];
const LIB_FILE = 'assets3d/ual/UAL_clips.glb';

const bodies = new Map();
export async function loadBody(base) { return body(base); }
async function body(base) {
  if (bodies.has(base)) return bodies.get(base);
  const g = await loadGltf(`assets3d/ubc/Superhero_${base === 'female' ? 'Female' : 'Male'}_FullBody.gltf`);
  let sm = null;
  g.scene.traverse((m) => { if (m.isSkinnedMesh && m.geometry.attributes.position.count > 5000) sm = m; });
  const A = analyseBody(sm, base);
  const mixer = new THREE.AnimationMixer(g.scene);
  const pel = sm.skeleton.bones.find((b) => b.name === 'pelvis');
  const out = { g, sm, A, mixer, pelvisLen: pel.position.length() };
  bodies.set(base, out);
  return out;
}
let LIB = null;
async function lib() {
  if (LIB) return LIB;
  const g = await loadGltf(LIB_FILE);
  let pel = null;
  g.scene.traverse((b) => { if (b.name === 'pelvis') pel = b; });
  LIB = new Map(g.animations.map((c) => [c.name, c]));
  LIB.pelvisLen = pel ? pel.position.length() : 1;
  // the game's own clips, joined as the loader joins them (additive hit reacts left out: they ride on a pose)
  try {
    const J = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets3d/anim/lr_clips.json'), 'utf8'));
    for (const [n, c] of decodeClips(THREE, J, LIB.pelvisLen)) if (!c.userData.add) LIB.set(n, c);
  } catch (e) { /* no file: the library's clips only */ }
  return LIB;
}

/** The game's build on a body's bones (custom_kit.js applyBuild, the same ratios); null puts every scale back to 1. */
export function setBuild(sm, b) {
  const B = Object.fromEntries(sm.skeleton.bones.map((x) => [x.name, x]));
  for (const x of sm.skeleton.bones) x.scale.set(1, 1, 1);
  if (!b) return;
  const sc = (n, x, z = x) => { if (B[n]) B[n].scale.set(x, 1, z); };
  const inv = (n, x, z = x) => { if (B[n]) B[n].scale.set(1 / x, 1, 1 / z); };
  const mid = (b.trunk + b.chest) / 2;
  sc('spine_01', b.trunk); sc('spine_02', mid / b.trunk); sc('spine_03', b.chest / mid);
  inv('neck_01', b.chest);
  for (const side of ['l', 'r']) {
    inv(`clavicle_${side}`, b.chest);
    sc(`upperarm_${side}`, b.arm); sc(`lowerarm_${side}`, (1 + b.arm) / 2 / b.arm); inv(`hand_${side}`, (1 + b.arm) / 2);
    sc(`thigh_${side}`, b.leg); sc(`calf_${side}`, (1 + b.leg) / 2 / b.leg); inv(`foot_${side}`, (1 + b.leg) / 2);
  }
}
/** Skin matrices for the current pose (bone world x inverse bind), flattened. */
function boneMats(sm) {
  const bs = sm.skeleton.bones, out = new Float32Array(bs.length * 16), m = new THREE.Matrix4();
  bs.forEach((b, i) => { m.multiplyMatrices(b.matrixWorld, sm.skeleton.boneInverses[i]); out.set(m.elements, i * 16); });
  return out;
}
function skin(P, J, W, M, i, out, normal = false) {
  const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
  let ox = 0, oy = 0, oz = 0;
  for (let k = 0; k < 4; k++) {
    const w = W[i * 4 + k]; if (!w) continue;
    const e = J[i * 4 + k] * 16;
    if (normal) { ox += w * (M[e] * x + M[e + 4] * y + M[e + 8] * z); oy += w * (M[e + 1] * x + M[e + 5] * y + M[e + 9] * z); oz += w * (M[e + 2] * x + M[e + 6] * y + M[e + 10] * z); }
    else { ox += w * (M[e] * x + M[e + 4] * y + M[e + 8] * z + M[e + 12]); oy += w * (M[e + 1] * x + M[e + 5] * y + M[e + 9] * z + M[e + 13]); oz += w * (M[e + 2] * x + M[e + 6] * y + M[e + 10] * z + M[e + 14]); }
  }
  out[0] = ox; out[1] = oy; out[2] = oz;
  return out;
}
/** The posed body: positions, normals and a hash grid for nearest-vertex queries. */
function posedBody(A, M) {
  const n = A.count, P = new Float32Array(n * 3), N = new Float32Array(n * 3), t = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    skin(A.pos, A.j, A.w, M, i, t); P.set(t, i * 3);
    skin(A.nrm, A.j, A.w, M, i, t, true); const l = Math.hypot(t[0], t[1], t[2]) || 1; N[i * 3] = t[0] / l; N[i * 3 + 1] = t[1] / l; N[i * 3 + 2] = t[2] / l;
  }
  const last = { v: -1 };
  const C = 0.05, grid = new Map(), key = (x, y, z) => `${Math.floor(x / C)},${Math.floor(y / C)},${Math.floor(z / C)}`;
  for (let i = 0; i < n; i++) { const k = key(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); }
  const signed = (x, y, z) => {
    const cx = Math.floor(x / C), cy = Math.floor(y / C), cz = Math.floor(z / C);
    let best = -1, bd = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const l = grid.get(`${cx + dx},${cy + dy},${cz + dz}`); if (!l) continue;
      for (const i of l) { const d = (P[i * 3] - x) ** 2 + (P[i * 3 + 1] - y) ** 2 + (P[i * 3 + 2] - z) ** 2; if (d < bd) { bd = d; best = i; } }
    }
    last.v = best;
    if (best < 0) return 1;   // far from the body: outside
    return (x - P[best * 3]) * N[best * 3] + (y - P[best * 3 + 1]) * N[best * 3 + 1] + (z - P[best * 3 + 2]) * N[best * 3 + 2];
  };
  return { signed, last };
}

/** Check one outfit on one body. Returns { pieces: [{ shape, slot, verts, sunk, worst, clip }], verts, sunk, worst }. */
export async function checkOutfit(base, outfit, { clips = CLIPS, samples = 4, onSunk = null, build = null } = {}) {
  const B = await body(base), L = await lib();
  // gearfit: a build (appearance.js BUILDS: Slim, Fit, Strong, Stout) thickens the bones as the game does
  // (custom_kit.js applyBuild); the clips never key scale, so the bones keep it while posed. Undone at the end.
  setBuild(B.sm, build);
  const A = B.A, rig = lapRig(A);
  const pieces = outfit.pieces.map((d) => ({ d, data: buildPiece(A, d).data }));
  // which vertices sat outside the body at rest (bind pose)
  const restM = new Float32Array(A.names.length * 16);
  for (let i = 0; i < A.names.length; i++) restM.set(new THREE.Matrix4().elements, i * 16);
  const rest = posedBody(A, restM);
  for (const p of pieces) {
    const n = p.data.P.length / 3;
    p.out = new Uint8Array(n);
    for (let i = 0; i < n; i++) p.out[i] = rest.signed(p.data.P[i * 3], p.data.P[i * 3 + 1], p.data.P[i * 3 + 2]) > -0.002 ? 1 : 0;
    p.sunk = new Uint8Array(n); p.worst = 0; p.worstClip = null;
    p.byGroup = Object.fromEntries(GROUPS.map((gname) => [gname, new Uint8Array(n)]));
  }
  const t = [0, 0, 0];
  for (const name of clips) {
    const src = L.get(name);
    if (!src) continue;
    const clip = clipFor(L, name, B.pelvisLen);
    B.mixer.stopAllAction();
    const act = B.mixer.clipAction(clip); act.reset(); act.play();
    for (let s = 0; s < samples; s++) {
      B.mixer.setTime((clip.duration * (s + 0.5)) / samples);
      B.g.scene.updateMatrixWorld(true);
      const M = boneMats(B.sm);
      const pb = posedBody(A, M);
      for (const p of pieces) {
        const D = p.data, n = D.P.length / 3;
        for (let i = 0; i < n; i++) {
          if (!p.out[i]) continue;
          skin(D.P, D.J, D.W, M, i, t);
          if (D.Q) applyLap(t, M, D.Q, i, rig, D.P, D.J, D.W);   // the lap fold, as the vertex shader does it (lap.js)
          if (D.R) { applyDrape(t, M, i, D.P, D.J, D.W, pushRig(A), rig, D.K || null); applyPush(t, M, D.R, i, pushRig(A)); }   // the leg push-out, as the vertex shader does it (push.js, outfit4)
          if (D.RA) applyArmPush(t, M, D.RA, i, armRig(A), D.P);   // the upper arm push (push.js, fit4)
          const sd = pb.signed(t[0], t[1], t[2]);
          if (sd < -DEPTH) { if (onSunk) onSunk(p.d, p.data, i, name, -sd, { bodyVertex: pb.last.v, bodyBone: pb.last.v >= 0 ? A.names[A.j[pb.last.v * 4]] : null, at: t.slice() }); p.sunk[i] = 1; p.byGroup[groupOf(name)][i] = 1; if (-sd > p.worst) { p.worst = -sd; p.worstClip = name; } }
        }
      }
    }
    B.mixer.uncacheClip(clip);
  }
  setBuild(B.sm, null);
  let verts = 0, sunk = 0, worst = 0;
  const groups = Object.fromEntries(GROUPS.map((gname) => [gname, { all: 0, skirt: 0 }]));
  let skirtVerts = 0;
  const rows = pieces.map((p) => {
    const n = p.out.reduce((a, b) => a + b, 0), k = p.sunk.reduce((a, b) => a + b, 0);
    verts += n; sunk += k; worst = Math.max(worst, p.worst);
    const isSkirt = p.d.shape === 'skirt';
    if (isSkirt) skirtVerts += n;
    const byGroup = {};
    for (const gname of GROUPS) { const c = p.byGroup[gname].reduce((a, b) => a + b, 0); byGroup[gname] = c; groups[gname].all += c; if (isSkirt) groups[gname].skirt += c; }
    return { shape: p.d.shape, slot: p.d.slot, mat: p.d.mat, open: p.d.open || null, verts: n, sunk: k, pct: n ? +(100 * k / n).toFixed(2) : 0, worstMm: +(p.worst * 1000).toFixed(1), clip: p.worstClip, byGroup };
  });
  return { pieces: rows, verts, sunk, pct: verts ? +(100 * sunk / verts).toFixed(2) : 0, worstMm: +(worst * 1000).toFixed(1), groups, skirtVerts };
}

async function main() {
  const argv = process.argv.slice(2);
  const quick = argv.includes('--quick'), hard = argv.includes('--hard');
  const outDir = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : 'D:/LQOnline/forge/outfit';
  const items = buildContent().items;
  const tiers = quick ? ['starter', 'band3', 'raid'] : TOOL_TIERS;
  const bases = quick ? ['male'] : ['male', 'female'];
  const clips = quick ? ['Walk_Loop', 'Jog_Fwd_Loop', 'Sword_Attack', 'Crouch_Idle_Loop'] : hard ? HARD : CLIPS;
  const tag = quick ? '_quick' : hard ? '_hard' : '';
  const report = [];
  const t0 = Date.now();
  for (const base of bases) for (const cls of CLASSES) for (const tier of tiers) {
    const o = outfitFor({ cls, base, equip: equipFor(cls, tier, items), items, lk: {} });
    const r = await checkOutfit(base, o, { clips });
    report.push({ base, cls, tier, ...r });
    const sk = r.skirtVerts ? GROUPS.map((gname) => `${gname} ${(100 * r.groups[gname].skirt / r.skirtVerts).toFixed(0)}`).join(' ') : '-';
    console.log(`  ${base.padEnd(6)} ${cls.padEnd(9)} ${tier.padEnd(8)} verts ${String(r.verts).padStart(6)} sunk ${String(r.sunk).padStart(5)} (${r.pct}%) worst ${r.worstMm} mm | skirts % ${sk}`);
  }
  const worst = report.reduce((m, r) => Math.max(m, r.worstMm), 0);
  const tv = report.reduce((s, r) => s + r.verts, 0), ts = report.reduce((s, r) => s + r.sunk, 0);
  // the worst pieces across every outfit
  const byPiece = new Map();
  for (const r of report) for (const p of r.pieces) {
    const k = `${p.slot}/${p.shape}/${p.mat}`;
    const e = byPiece.get(k) || { piece: k, verts: 0, sunk: 0, worstMm: 0, clip: null, where: null };
    e.verts += p.verts; e.sunk += p.sunk; if (p.worstMm > e.worstMm) { e.worstMm = p.worstMm; e.clip = p.clip; e.where = `${r.base} ${r.cls} ${r.tier}`; }
    byPiece.set(k, e);
  }
  // by pose group: every garment vertex, and the skirts and tassets alone
  const gsum = Object.fromEntries(GROUPS.map((gname) => [gname, { all: 0, skirt: 0 }]));
  let sv = 0;
  for (const r of report) { sv += r.skirtVerts; for (const gname of GROUPS) { gsum[gname].all += r.groups[gname].all; gsum[gname].skirt += r.groups[gname].skirt; } }
  const groupPct = Object.fromEntries(GROUPS.map((gname) => [gname, { all: +(100 * gsum[gname].all / tv).toFixed(2), skirt: sv ? +(100 * gsum[gname].skirt / sv).toFixed(2) : 0 }]));
  const pieces = [...byPiece.values()].map((e) => ({ ...e, pct: e.verts ? +(100 * e.sunk / e.verts).toFixed(2) : 0 })).sort((a, b) => b.pct - a.pct);
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString();
  fs.writeFileSync(path.join(outDir, `clip_report${tag}.json`), JSON.stringify({ stamp, depthMm: DEPTH * 1000, clips, samples: 4, worstMm: worst, sunkPct: +(100 * ts / tv).toFixed(2), groupPct, pieces, outfits: report }, null, 1));
  const md = [`# Outfit clipping report`, '', `Run ${stamp} (UTC). ${report.length} outfits (${bases.join(', ')} body; ${CLASSES.length} classes x ${tiers.length} tiers), ${clips.length} clips x 4 poses each.`,
    `A vertex counts as sunk when it is more than ${DEPTH * 1000} mm inside the posed body and was outside it at rest.`, '',
    `Overall: ${ts} of ${tv} garment vertex checks sunk at least once (${(100 * ts / tv).toFixed(2)}%), worst depth ${worst} mm.`, '',
    '## By pose group (share of vertices that sink in some pose of the group)', '', '| group | all garments % | skirts and tassets % |', '|---|---|---|',
    ...GROUPS.map((gname) => `| ${gname} | ${groupPct[gname].all} | ${groupPct[gname].skirt} |`), '',
    '## Worst pieces (share of their vertices that sink in some pose)', '', '| piece | sunk % | worst mm | clip | outfit |', '|---|---|---|---|---|',
    ...pieces.slice(0, 20).map((p) => `| ${p.piece} | ${p.pct} | ${p.worstMm} | ${p.clip || ''} | ${p.where || ''} |`), '',
    '## Outfits', '', '| body | class | tier | verts | sunk % | worst mm |', '|---|---|---|---|---|---|',
    ...report.map((r) => `| ${r.base} | ${r.cls} | ${r.tier} | ${r.verts} | ${r.pct} | ${r.worstMm} |`)].join('\n');
  fs.writeFileSync(path.join(outDir, `clip_report${tag}.md`), md + '\n');
  console.log('  by group (all / skirts %): ' + GROUPS.map((gname) => `${gname} ${groupPct[gname].all}/${groupPct[gname].skirt}`).join('  '));
  console.log(`CLIPCHECK_DONE: outfits=${report.length} worst=${worst} sunk=${(100 * ts / tv).toFixed(2)} secs=${((Date.now() - t0) / 1000).toFixed(0)}`);
}
if (process.argv[1] && process.argv[1].endsWith('clipcheck.mjs')) main().catch((e) => { console.log('CLIPCHECK_DONE: outfits=0 worst=-1 sunk=-1 error', e && e.stack); process.exit(1); });
