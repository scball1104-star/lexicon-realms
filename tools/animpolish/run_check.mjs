// Check the run cycles (tools/animforge/clips/run.mjs) on both bodies: the planted foot's ground speed against the
// clip's own v (the slide), how far the legs reach (IK past 92% of the leg cannot plant), the step rate.
//   node tools/animpolish/run_check.mjs     prints RUN_CHECK: lines
import fs from 'node:fs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { buildRig } from '../animforge/rig.mjs';
import { createForge, encode } from '../animforge/forge.mjs';
import { decodeClips } from '../../src/render3d/anim_clips.js';
import run from '../animforge/clips/run.mjs';
const male = buildRig(THREE, JSON.parse(fs.readFileSync('assets3d/ubc/Superhero_Male_FullBody.gltf', 'utf8')));
const F = createForge(THREE, male);
const baked = run.map((d) => F.bake(d));
const J = encode(THREE, baked, { pelvisLen: male.pelvisLen });
for (const base of ['Male', 'Female']) {
  const rig = buildRig(THREE, JSON.parse(fs.readFileSync(`assets3d/ubc/Superhero_${base}_FullBody.gltf`, 'utf8')));
  const clips = decodeClips(THREE, J, rig.pelvisLen);   // the body's own pelvis scale (the game: library then body, same product)
  for (const d of run) {
    const clip = clips.get(d.name);
    rig.reset();
    const mx = new THREE.AnimationMixer(rig.o); mx.clipAction(clip).play();
    const N = 280, dt = clip.duration / N, S = [];
    const legL = rig.world('thigh_l').distanceTo(rig.world('calf_l')) + rig.world('calf_l').distanceTo(rig.world('foot_l'));
    let reach = 0;
    for (let f = 0; f <= N; f++) {
      mx.setTime(f * dt); rig.update();
      const s = {}; for (const n of ['ball_l', 'ball_r', 'foot_l', 'foot_r']) s[n] = rig.world(n).clone();
      reach = Math.max(reach, rig.world('thigh_l').distanceTo(s.foot_l) / legL, rig.world('thigh_r').distanceTo(s.foot_r) / legL);
      S.push(s);
    }
    // planted: a ball within 1.5 cm of the ground; its speed back should be v
    const v = [], low = [];
    for (let f = 1; f < S.length; f++) for (const b of ['ball_l', 'ball_r']) {
      const p = S[f][b], q = S[f - 1][b];
      low.push(p.y);
      if (p.y < 0.03 && q.y < 0.03) v.push(Math.hypot(p.x - q.x, p.z - q.z) / dt);
    }
    v.sort((a, b) => a - b);
    const minY = Math.min(...low);
    console.log(`RUN_CHECK: ${base} ${d.name} dur=${clip.duration} v_built=${d.events.v} planted_med=${v[v.length >> 1].toFixed(2)} p10=${v[Math.floor(v.length * 0.1)].toFixed(2)} p90=${v[Math.floor(v.length * 0.9)].toFixed(2)} n=${v.length} reach_max=${reach.toFixed(3)} lowest_ball=${minY.toFixed(3)}`);
  }
}
for (const b of baked) console.log(`BAKE: ${b.name} pop=${b.checks.pop} (${b.checks.popAt}) seam=${b.checks.seam} speed=${b.checks.speed} lowestAnkle=${b.checks.lowestAnkle}`);
