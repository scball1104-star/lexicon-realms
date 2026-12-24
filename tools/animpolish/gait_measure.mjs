// Measure the library gait clips on the game's two bodies: how fast the planted foot travels back (the clip's own
// ground speed at play rate 1), the stride and the cadence. Prints GAIT_MEASURE: lines.  node tools/animpolish/gait_measure.mjs
import fs from 'node:fs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { buildRig } from '../animforge/rig.mjs';
import { readGlbClips } from './glb_clips.mjs';
const lib = readGlbClips(THREE, fs.readFileSync('assets3d/ual/UAL_clips.glb'));
const names = process.argv.slice(2).length ? process.argv.slice(2) : ['Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Fwd_Loop', 'Walk_Formal_Loop'];
for (const base of ['Male', 'Female']) {
  const rig = buildRig(THREE, JSON.parse(fs.readFileSync(`assets3d/ubc/Superhero_${base}_FullBody.gltf`, 'utf8')));
  const k = rig.pelvisLen / lib.pelvisLen;
  for (const n of names) {
    const src = lib.get(n); if (!src) { console.log('missing', n); continue; }
    const tr = src.tracks.filter((t) => !/\.scale$/.test(t.name) && (!/\.position$/.test(t.name) || /^(pelvis|root)\./.test(t.name))).map((t) => { const c = t.clone(); if (/position/.test(t.name)) for (let i = 0; i < c.values.length; i++) c.values[i] *= k; return c; });
    const clip = new THREE.AnimationClip(n, src.duration, tr);
    rig.reset();
    const mx = new THREE.AnimationMixer(rig.o); const a = mx.clipAction(clip); a.play();
    const F = 240, dt = clip.duration / F, S = [];
    for (let f = 0; f <= F; f++) { mx.setTime(f * dt); rig.update(); const L = rig.world('ball_l'), R = rig.world('ball_r'); S.push({ L: L.clone(), R: R.clone() }); }
    const minY = Math.min(...S.map((s) => Math.min(s.L.y, s.R.y)));
    const v = [];
    for (let f = 1; f < S.length; f++) for (const s of ['L', 'R']) { const p = S[f][s], q = S[f - 1][s]; if (p.y < minY + 0.025 && q.y < minY + 0.025) v.push(-(p.z - q.z) / dt); }
    v.sort((x, y) => x - y);
    const med = v[v.length >> 1] || 0;
    console.log(`GAIT_MEASURE: ${base} ${n} dur=${clip.duration.toFixed(3)} planted_speed_med=${med.toFixed(2)} m/s p25=${(v[v.length >> 2] || 0).toFixed(2)} p75=${(v[(v.length * 3) >> 2] || 0).toFixed(2)} hipY=${rig.world('pelvis').y.toFixed(3)} samples=${v.length}`);
  }
}
