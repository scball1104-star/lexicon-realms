// heroart2: measure clips of the Universal Animation Library 2 [Source] against the game's own clips, on the game's rig.
//   node tools/heroart_pack/measure.mjs <UAL2.glb> [names...]
// Prints MEASURE: lines: for a walk, the planted foot's ground speed and when each foot lands (share of the loop);
// for a blow, the moment the weapon hand moves fastest (its contact) and the clip's length. Used to fill the clip map
// in src/render3d/heroart/pack_rules.js (the retime keeps the game's contact times). Reads files only.
import fs from 'node:fs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { buildRig } from '../animforge/rig.mjs';
import { readGlbClips } from '../animpolish/glb_clips.mjs';
import { decodeClips } from '../../src/render3d/anim_clips.js';

const [ual2Path, ...want] = process.argv.slice(2);
const ual1 = readGlbClips(THREE, fs.readFileSync('assets3d/ual/UAL_clips.glb'));
const ual2 = readGlbClips(THREE, fs.readFileSync(ual2Path));
const lr = decodeClips(THREE, JSON.parse(fs.readFileSync('assets3d/anim/lr_clips.json', 'utf8')), ual1.pelvisLen);
const get = (n) => lr.get(n) || ual2.get(n) || ual1.get(n);
const rig = buildRig(THREE, JSON.parse(fs.readFileSync('assets3d/ubc/Superhero_Male_FullBody.gltf', 'utf8')));
const k = rig.pelvisLen / ual1.pelvisLen;
function sample(src, F = 240, fn) {
  const tr = src.tracks.filter((t) => !/\.scale$/.test(t.name) && (!/\.position$/.test(t.name) || /^(pelvis|root)\./.test(t.name))).map((t) => { const c = t.clone(); if (/position/.test(t.name) && !(src.userData && src.userData.lr)) for (let i = 0; i < c.values.length; i++) c.values[i] *= k; return c; });
  const clip = new THREE.AnimationClip(src.name, src.duration, tr);
  rig.reset();
  const mx = new THREE.AnimationMixer(rig.o); const a = mx.clipAction(clip); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play();
  const dt = clip.duration / F, out = [];
  // (time just inside the clip at its last frame: a looping action wraps to frame 0 there)
  for (let f = 0; f <= F; f++) { mx.setTime(Math.min(f * dt, clip.duration - 1e-4)); rig.update(); out.push(fn(f * dt)); }
  return { out, dt, dur: clip.duration };
}
function walk(n) {
  const src = get(n); if (!src) return console.log('MEASURE: missing', n);
  const { out: S, dt, dur } = sample(src, 240, () => ({ L: rig.world('ball_l').clone(), R: rig.world('ball_r').clone() }));
  const minY = Math.min(...S.map((s) => Math.min(s.L.y, s.R.y)));
  const v = [];
  for (let f = 1; f < S.length; f++) for (const s of ['L', 'R']) { const p = S[f][s], q = S[f - 1][s]; if (p.y < minY + 0.025 && q.y < minY + 0.025) v.push(-(p.z - q.z) / dt); }
  v.sort((x, y) => x - y);
  // a landing: the frame a foot comes down under the planted height after being up
  const land = { L: [], R: [] };
  for (const s of ['L', 'R']) for (let f = 1; f < S.length; f++) if (S[f][s].y < minY + 0.025 && S[f - 1][s].y >= minY + 0.025) land[s].push(+(f * dt / dur).toFixed(3));
  console.log(`MEASURE: walk ${n} dur=${dur.toFixed(3)} natural=${(v[v.length >> 1] || 0).toFixed(2)} landL=${land.L.join('/')} landR=${land.R.join('/')}`);
}
function blow(n, hand = 'hand_r') {
  const src = get(n); if (!src) return console.log('MEASURE: missing', n);
  const { out: P, dt, dur } = sample(src, 300, () => rig.world(hand).clone());
  let best = 0, bt = 0;
  for (let f = 1; f < P.length; f++) { const s = P[f].distanceTo(P[f - 1]) / dt; if (s > best) { best = s; bt = f * dt; } }
  const ev = src.userData && src.userData.ev ? JSON.stringify(src.userData.ev).slice(0, 40) : '';
  console.log(`MEASURE: blow ${n} dur=${dur.toFixed(3)} peak=${bt.toFixed(3)} speed=${best.toFixed(2)} ${ev}`);
}
const names = want.length ? want : [];
for (const n of names) (/Walk|Jog|Run/.test(n) ? walk : blow)(n);
if (!names.length) {
  for (const n of ['Walk_Loop', 'Walk_Fwd_Loop', 'Walk_Carry_Loop']) walk(n);
  for (const n of ['LR_Sword_Slash', 'LR_Sword_Backhand', 'LR_Shield_Overhead', 'Sword_Attack', 'Sword_Regular_A', 'Sword_Regular_B', 'Sword_Regular_C', 'Sword_Light_A', 'Sword_Light_B', 'Sword_Heavy_A', 'Sword_Heavy_B', 'Melee_Hook', 'Punch_Jab', 'Punch_Cross']) blow(n);
}
