// Inkblade: a dagger in each hand (src/render3d/gear.js: the blade along the hand's local z). A low, wide stance with
// both blades forward; the stab drives the right blade along a straight thrust line; the 3-hit combo is a right
// backhand cut, a left stab (the right stab mirrored) and a two-blade cross cut. Every hit lands at 0.30 s (the
// game's swing timing: the attack hint comes 0.14 s before the sim's blow, the blow lands 0.17 s after it).
import { P, breathingKeys, flat } from './common.mjs';

const LEGS = flat({ root: [0, -0.13, 0], L_thigh: [-0.5, -0.12, 0.2], L_calf: [0.75, 0, 0], R_thigh: [0.12, 0.35, 0.18], R_calf: [0.7, 0, 0] });
const BODY = P(LEGS, { spine_01: [0.26, 0.12, 0], spine_02: [0.08, 0.05, 0], spine_03: [0.02, 0, 0], neck_01: [-0.16, -0.1, 0], Head: [-0.08, -0.05, 0], grip: 1 });
// guard: both blades out front, points forward and up a little; the left a touch higher (the off hand guards)
const RG = { p: [-0.24, 1.1, 0.38], z: [0.15, 0.55, 0.82], y: [1, 0, 0], pole: [-0.7, 0.8, -0.2] };
const LG = { p: [0.22, 1.18, 0.34], z: [-0.15, 0.6, 0.78], y: [-1, 0, 0], pole: [0.7, 0.8, -0.2] };
const ik = (L, R) => ({ L_hand: L, R_hand: R });
const at = (t, p) => ({ ...t, p });

// the stab: chamber at the hip, then straight down the thrust line (shoulder through the target)
const ST_CH = { p: [-0.24, 1.0, 0.05], z: [0.05, 0.1, 1], y: [1, 0, 0], pole: [-0.6, 0.9, -0.4] };
const ST_HIT = { p: [-0.06, 1.22, 0.78], z: [0.05, 0.05, 1], y: [1, 0, 0], pole: [-0.6, 0.9, 0.0] };
const LUNGE = P(BODY, { root: [0, -0.2, 0.12], spine_01: [0.38, 0.3, 0], spine_02: [0.12, 0.15, 0], neck_01: [-0.22, -0.25, 0], Head: [-0.1, -0.15, 0] });
const COIL = P(BODY, { root: [0, -0.15, -0.04], spine_01: [0.22, -0.3, 0], spine_02: [0.06, -0.2, 0], neck_01: [-0.1, 0.25, 0], Head: [-0.05, 0.2, 0] });
// backhand cut (right): from high left across to low right
// the wind's elbow pole sits near the cut's own (it was [-0.4, 1.4, -0.3]: the elbow plane swung through ~90 degrees in
// the last frames before contact, a 94 rad/s upper-arm snap)
const BH_WIND = { p: [0.22, 1.42, 0.24], z: [0.6, 0.6, 0.5], y: [0, 0, -1], pole: [-0.7, 1.1, 0.0] };
const BH_HIT = { p: [-0.25, 1.12, 0.62], z: [-0.7, -0.2, 0.7], y: [0, -1, 0], pole: [-0.7, 1.0, 0.2] };
const BH_OUT = { p: [-0.5, 0.98, 0.3], z: [-0.9, -0.3, -0.2], y: [0, -1, 0], pole: [-0.7, 0.9, 0.3] };
// the cross: both blades from high outside down to low inside, crossing in front of the chest
const X_UP_R = { p: [-0.38, 1.6, 0.12], z: [-0.4, 0.8, 0.4], y: [1, 0, 0], pole: [-0.7, 1.3, -0.3] };
const X_UP_L = { p: [0.38, 1.6, 0.12], z: [0.4, 0.8, 0.4], y: [-1, 0, 0], pole: [0.7, 1.3, -0.3] };
const X_HIT_R = { p: [0.06, 1.12, 0.62], z: [0.5, -0.4, 0.75], y: [1, 0, 0], pole: [-0.7, 1.0, 0.2] };
const X_HIT_L = { p: [-0.06, 1.16, 0.6], z: [-0.5, -0.4, 0.75], y: [-1, 0, 0], pole: [0.7, 1.0, 0.2] };
const X_OUT_R = { p: [0.2, 0.95, 0.45], z: [0.6, -0.7, 0.3], y: [1, 0, 0], pole: [-0.7, 0.9, 0.3] };
const X_OUT_L = { p: [-0.2, 0.98, 0.43], z: [-0.6, -0.7, 0.3], y: [-1, 0, 0], pole: [0.7, 0.9, 0.3] };
const RISE = P(BODY, { root: [0, -0.12, -0.03], spine_01: [0.05, 0, 0], spine_02: [-0.05, 0, 0], neck_01: [0.05, 0, 0] });
const CHOP = P(BODY, { root: [0, -0.2, 0.05], spine_01: [0.48, 0, 0], spine_02: [0.18, 0, 0], neck_01: [-0.3, 0, 0], Head: [-0.12, 0, 0] });

const stab = (name, mirror = false) => ({ name, group: 'dagger', plant: LEGS, mirror, events: { hit: 0.3 },
  keys: [
    { t: 0, pose: BODY, ik: ik(LG, RG) },
    { t: 0.2, pose: COIL, ease: 'inOut', ik: ik(at(LG, [0.16, 1.18, 0.28]), ST_CH) },
    { t: 0.3, pose: LUNGE, ease: 'inQuad', ik: ik(at(LG, [0.2, 1.15, 0.2]), ST_HIT) },
    { t: 0.42, pose: LUNGE, ease: 'linear', ik: ik(at(LG, [0.2, 1.15, 0.2]), at(ST_HIT, [-0.07, 1.2, 0.74])) },
    { t: 0.75, pose: BODY, ease: 'inOut', ik: ik(LG, RG) },
  ] });

export default [
  // dual-wield idle: weight low and forward, blades turning a little, the head watching; feet planted
  { name: 'LR_Dual_Idle', group: 'dagger', loop: true, plant: LEGS,
    keys: breathingKeys(BODY, 2.0, { chest: 0.03, sway: 0.016 }).map((k, i, a) => { const s = Math.sin(i / (a.length - 1) * 6.283);
      return { ...k, ik: ik(at(LG, [LG.p[0], LG.p[1] + 0.02 * s, LG.p[2]]), at(RG, [RG.p[0], RG.p[1] - 0.015 * s, RG.p[2] + 0.01 * s])) }; }) },
  stab('LR_Dagger_Stab'),
  // combo hit 1: the right backhand cut
  { name: 'LR_Dagger_Combo1', group: 'dagger', plant: LEGS, events: { hit: 0.3 },
    keys: [
      { t: 0, pose: BODY, ik: ik(LG, RG) },
      { t: 0.2, pose: P(BODY, { spine_01: [0.2, 0.45, 0], spine_02: [0.05, 0.25, 0], neck_01: [-0.1, -0.45, 0], Head: [0, -0.2, 0] }), ease: 'inOut', ik: ik(at(LG, [0.2, 1.05, 0.2]), BH_WIND) },
      { t: 0.3, pose: P(LUNGE, { spine_01: [0.34, -0.35, 0], spine_02: [0.1, -0.2, 0], neck_01: [-0.2, 0.3, 0] }), ease: 'inQuad', ik: ik(at(LG, [0.22, 1.12, 0.25]), BH_HIT) },
      { t: 0.42, pose: P(LUNGE, { spine_01: [0.32, -0.5, 0], spine_02: [0.1, -0.25, 0], neck_01: [-0.2, 0.4, 0] }), ease: 'outCubic', ik: ik(at(LG, [0.22, 1.12, 0.25]), BH_OUT) },
      { t: 0.75, pose: BODY, ease: 'inOut', ik: ik(LG, RG) },
    ] },
  // combo hit 2: the left stab (the stab, mirrored)
  stab('LR_Dagger_Combo2', true),
  // combo hit 3: both blades, a cross cut from high outside, a chop of the whole body
  { name: 'LR_Dagger_Combo3', group: 'dagger', plant: LEGS, events: { hit: 0.32 },
    keys: [
      { t: 0, pose: BODY, ik: ik(LG, RG) },
      { t: 0.22, pose: RISE, ease: 'inOut', ik: ik(X_UP_L, X_UP_R) },
      { t: 0.32, pose: CHOP, ease: 'inQuad', ik: ik(X_HIT_L, X_HIT_R) },
      { t: 0.44, pose: CHOP, ease: 'outCubic', ik: ik(X_OUT_L, X_OUT_R) },
      { t: 0.85, pose: BODY, ease: 'inOut', ik: ik(LG, RG) },
    ] },
];
