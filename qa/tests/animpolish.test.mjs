// animpolish (BACKLOG 231, Peyton 12/23: "running animations", "combat animations"): our run and sneak cycles plant
// their feet at the rate the game plays them, the rate follows the ground speed and the body's size, the lean into
// turns, starts and stops is small, signed right and settles, and the swing timings still match the sim's windows.
import fs from 'node:fs';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { decodeClips, attackClipFor } from '../../src/render3d/anim_clips.js';
import { buildRig } from '../../tools/animforge/rig.mjs';
import { gaitFor, cycleRate, NATURAL, GAITS, stepMs } from '../../src/core/footfall.js';
import { createLean, leanStep, leanPose, LEAN } from '../../src/render3d/anim_lean.js';
import { RUN_V, JOG_V, SNEAK_V } from '../../tools/animforge/clips/run.mjs';

const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const J = JSON.parse(read('assets3d/anim/lr_clips.json'));

/** the planted ball's ground speed (m/s) of a clip played at rate 1 on a rig, the median over the cycle */
function planted(base, name) {
  const rig = buildRig(THREE, JSON.parse(read(`assets3d/ubc/Superhero_${base}_FullBody.gltf`)));
  const clip = decodeClips(THREE, J, rig.pelvisLen).get(name);
  rig.reset();
  const mx = new THREE.AnimationMixer(rig.o); mx.clipAction(clip).play();
  const N = 140, dt = clip.duration / N, v = [];
  let prev = null;
  for (let f = 0; f <= N; f++) {
    mx.setTime(f * dt); rig.update();
    const cur = { l: rig.world('ball_l'), r: rig.world('ball_r') };
    if (prev) for (const k of ['l', 'r']) if (cur[k].y < 0.03 && prev[k].y < 0.03) v.push(Math.hypot(cur[k].x - prev[k].x, cur[k].z - prev[k].z) / dt);
    prev = cur;
  }
  v.sort((a, b) => a - b);
  return v[v.length >> 1];
}

export const tests = [
  { name: 'animpolish: the run and sneak plant their feet at the speed footfall.js plays them for (both bodies)', fn() {
    for (const [name, built] of [['LR_Run_Loop', RUN_V], ['LR_Jog_Loop', JOG_V], ['LR_Sneak_Loop', SNEAK_V]]) {
      const m = planted('Male', name), f = planted('Female', name);
      assert(Math.abs(m - built) / built < 0.03, `${name}: the male foot travels ${m.toFixed(2)} m/s, built for ${built}`);
      assert(Math.abs(m - NATURAL[name]) / NATURAL[name] < 0.02, `${name}: NATURAL ${NATURAL[name]} against the measured ${m.toFixed(2)}`);
      assert(Math.abs(f / m - 0.97) < 0.02, `${name}: the female legs are about 3% shorter (${(f / m).toFixed(3)})`);
    }
    // the library jog the heroes used to run with strides for far more than they run at (why the run is ours)
    assert(NATURAL.Jog_Fwd_Loop > 6, 'the library jog is a sprint stride');
  } },
  { name: 'animpolish: the cycle rate follows the ground speed and the body (no foot slide at the sim\'s speeds)', fn() {
    const g = gaitFor(4.5, false);
    eq(g.clip, 'LR_Run_Loop', 'a hero at full speed runs our run');
    assert(Math.abs(g.ts * NATURAL.LR_Run_Loop - 4.5) < 1e-9, 'played so the planted foot moves at the ground speed');
    assert(g.fb && g.fb.clip === 'Jog_Fwd_Loop', 'the library jog if our clips did not load');
    const small = gaitFor(4.5, false, { base: 'female', scale: 0.93 }), big = gaitFor(4.5, false, { base: 'male', scale: 1.06 });
    assert(small.ts > g.ts && big.ts < g.ts, 'a shorter body takes quicker steps, a taller one slower');
    assert(Math.abs(cycleRate('LR_Run_Loop', 4.5, { base: 'female', scale: 0.93 }) * NATURAL.LR_Run_Loop * 0.97 * 0.93 - 4.5) < 1e-9, 'the rate is speed / (natural x size)');
    eq(gaitFor(3.6, true).clip, 'LR_Sneak_Loop', 'stealth sneaks');
    assert(Math.abs(gaitFor(3.6, true).ts * NATURAL.LR_Sneak_Loop - 3.6) < 1e-9, 'stealth speed (0.8x) planted too');
    eq(gaitFor(1.4).clip, 'Walk_Loop', 'slow is a walk');
    assert(Math.abs(gaitFor(1.4).ts * NATURAL.Walk_Loop - 1.4) < 1e-9, 'the walk planted too');
    for (const v of [2.25, 3.15]) {
      eq(gaitFor(v).clip, 'LR_Jog_Loop', `a slowed hero (${v} m/s) jogs`);
      assert(Math.abs(gaitFor(v).ts * NATURAL.LR_Jog_Loop - v) < 1e-9, `planted at ${v}`);
    }
    for (const v of [2.25, 3.15, 4.5, 5.85]) assert(stepMs(v) > 120 && stepMs(v) < 520, `a sane step rate at ${v} m/s (${stepMs(v).toFixed(0)} ms)`);
    assert(stepMs(4.5) > 330 && stepMs(4.5) < 370, `about 2.9 steps a second at full speed (${stepMs(4.5).toFixed(0)} ms)`);
    for (const n of ['LR_Run_Loop', 'LR_Jog_Loop', 'LR_Sneak_Loop']) assert(GAITS[n], n + ' has landings for the step sounds');
  } },
  { name: 'animpolish: the lean goes into the turn, forward on a start, back on a stop, settles, and allocates nothing', fn() {
    const L = createLean(), P0 = L.P;
    let yaw = 0;
    for (let i = 0; i < 60; i++) { yaw += 3 * (1 / 60); leanStep(L, 1 / 60, 4.5, yaw, true); }
    assert(L.roll < -0.1 && L.roll >= -LEAN.rollMax, `a hard left turn at speed leans left (${L.roll.toFixed(3)})`);
    const S = createLean();
    for (let i = 0; i < 60; i++) { yaw += 3 * (1 / 60); leanStep(S, 1 / 60, 0, yaw, false); }
    eq(S.roll, 0, 'turning on the spot does not lean');
    const G = createLean();
    let peak = 0, v = 0;
    for (let i = 0; i < 30; i++) { v = Math.min(4.5, v + 0.6); leanStep(G, 1 / 60, v, 0, true); peak = Math.max(peak, G.pitch); }
    assert(peak > 0.06 && peak <= LEAN.pitchMax * 1.3, `setting off tips forward (${peak.toFixed(3)})`);
    for (let i = 0; i < 90; i++) leanStep(G, 1 / 60, 4.5, 0, true);
    assert(Math.abs(G.pitch) < 0.01, `and settles at a steady run (${G.pitch.toFixed(4)})`);
    let low = 0;
    for (let i = 0; i < 30; i++) { v = Math.max(0, v - 0.6); leanStep(G, 1 / 60, v, 0, v > 0); low = Math.min(low, G.pitch); }
    assert(low < -0.05, `a stop rocks back (${low.toFixed(3)})`);
    for (let i = 0; i < 90; i++) leanStep(G, 1 / 60, 0, 0, false);
    assert(Math.abs(G.pitch) < 0.01 && !G.on, 'then stands still, and the add is skipped');
    assert(leanPose(L) === P0 && P0.length > 60, 'one pose array per body, reused every frame');
    leanStep(L, 0, 4.5, yaw, true); leanStep(L, NaN, 4.5, yaw, true);
    assert(Number.isFinite(L.roll) && Number.isFinite(L.pitch), 'a zero or broken frame time changes nothing');
  } },
  { name: 'animpolish: the Warden\'s autos alternate the slash and the backhand; abilities keep their own cuts', fn() {
    const a = {};
    const seq = [0, 2.4, 4.8, 7.2].map((t) => attackClipFor('warden', 'auto', a, t));   // the sword's 2.4 s swing
    eq(seq.join(','), 'LR_Sword_Slash,LR_Sword_Backhand,LR_Sword_Slash,LR_Sword_Backhand', 'a chain of autos alternates');
    eq(attackClipFor('warden', 'auto', a, 12), 'LR_Sword_Slash', 'a fresh fight starts on the slash');
    eq(attackClipFor('warden', 'warden_strike', a, 12.5), 'LR_Shield_Overhead', 'Strike keeps its overhead');
    const names = new Set(J.clips.map((c) => c.n));
    assert(names.has('LR_Sword_Backhand'), 'the backhand is in the clip file');
    const bh = J.clips.find((c) => c.n === 'LR_Sword_Backhand'), sl = J.clips.find((c) => c.n === 'LR_Sword_Slash');
    eq(bh.ev.hit, sl.ev.hit, 'its contact is the slash\'s (0.30 s): the sim\'s swing window and MELEE_LEAD still meet the blade');
    eq(bh.d, sl.d, 'and it is as long');
  } },
];
