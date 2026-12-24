// Warden: sword (right hand, the blade along the hand's local z) and shield (strapped to the left forearm,
// src/render3d/gear.js). The shield clips drive the left wrist with IK so the forearm, and the shield on it, crosses
// the chest; the sword cuts are IK paths of the sword hand with the blade's direction written out.
// Two-hand overhead and sweep: the left hand joins the right on the hilt (rel IK), shield still on the forearm.
import { P, addP, breathingKeys, flat, COMBAT } from './common.mjs';

const LEGS = flat({ root: [0, -0.09, 0], L_thigh: [-0.32, -0.1, 0.13], L_calf: [0.4, 0, 0], R_thigh: [0.18, 0.3, 0.1], R_calf: [0.42, 0, 0] });
const READY = P(COMBAT.warden, LEGS, { spine_01: [0.1, 0.15, 0], spine_02: [0.04, 0.05, 0], neck_01: [-0.06, -0.15, 0], Head: [-0.04, -0.05, 0] });
const ik = (L, R) => { const o = {}; if (L) o.L_hand = L; if (R) o.R_hand = R; return o; };

// shield arm: the wrist in front of the body, the elbow out and down; the forearm (and shield) faces the foe
const SH_LOW = { p: [0.27, 1.06, 0.3], pole: [0.65, 0.9, -0.15], roll: { axis: [0, 0, 1], to: [0.7, 0, 0.7] } };
// raised: low enough that the eyes show over the rim (the top edge sits about at the chin), tipped back a little
const SH_UP = { p: [0.0, 1.12, 0.44], pole: [0.55, 0.95, 0.1], roll: { axis: [0, 0, 1], to: [0.15, 0.3, 1] } };
const SH_HIT = { p: [0.03, 1.22, 0.24], pole: [0.55, 1.05, 0.0], roll: { axis: [0, 0, 1], to: [0.1, 0.3, 1] } };
const SH_BASH = { p: [0.0, 1.3, 0.72], pole: [0.5, 1.1, 0.3], roll: { axis: [0, 0, 1], to: [0.1, 0, 1] } };
// sword hand (the blade = the hand's z axis)
const SW_READY = { p: [-0.36, 1.03, 0.28], z: [0.05, 0.75, 0.65], y: [1, 0, 0], pole: [-0.7, 0.9, -0.2] };
const SW_GUARD = { p: [-0.3, 1.12, 0.2], z: [0.15, 0.95, 0.25], y: [1, 0, 0], pole: [-0.7, 0.9, -0.3] };

const UPBODY = P(READY, { spine_01: [0.0, 0.1, 0], spine_02: [-0.02, 0.1, 0], neck_01: [0.0, -0.1, 0], Head: [0.04, -0.05, 0] });

// one-hand slash: wind up over the right shoulder, cut down across to the left hip (contact at 0.30 s, the kit's timing)
const SL_WIND = { p: [-0.32, 1.72, -0.05], z: [0.25, 0.55, -0.8], y: [1, 0, 0], pole: [-0.8, 1.4, -0.4] };
const SL_HIT = { p: [-0.02, 1.2, 0.62], z: [0.55, -0.25, 0.8], y: [0, -1, 0], pole: [-0.6, 0.9, 0.2] };
const SL_FOLLOW = { p: [0.28, 0.98, 0.42], z: [0.85, -0.45, -0.25], y: [0, -1, 0], pole: [-0.5, 0.8, 0.4] };
const WIND_BODY = P(READY, { root: [0, -0.1, -0.04], spine_01: [-0.04, -0.4, 0.04], spine_02: [-0.05, -0.3, 0], spine_03: [-0.03, -0.12, 0], neck_01: [0, 0.35, 0], Head: [0, 0.3, 0] });
const HIT_BODY = P(READY, { root: [0, -0.15, 0.1], spine_01: [0.3, 0.38, -0.04], spine_02: [0.14, 0.28, 0], spine_03: [0.05, 0.12, 0], neck_01: [-0.12, -0.32, 0], Head: [-0.08, -0.28, 0] });
// animpolish backhand: the sword hand crosses to the left shoulder (the blade back over it), then cuts flat across
const BH_WIND = { p: [0.26, 1.42, 0.16], z: [0.55, 0.5, -0.67], y: [0, 1, 0], pole: [-0.3, 0.8, 0.7] };
const BH_HIT = { p: [-0.08, 1.2, 0.6], z: [-0.55, 0.0, 0.83], y: [0, 1, 0], pole: [-0.7, 0.8, 0.3] };
const BH_FOLLOW = { p: [-0.52, 1.22, 0.3], z: [-0.92, 0.12, -0.3], y: [0, 1, 0], pole: [-0.8, 0.9, -0.2] };
const BH_WIND_BODY = P(READY, { root: [0, -0.1, -0.03], spine_01: [-0.02, 0.42, 0.02], spine_02: [-0.03, 0.3, 0], spine_03: [-0.02, 0.12, 0], neck_01: [0, -0.35, 0], Head: [0, -0.3, 0] });
const BH_HIT_BODY = P(READY, { root: [0, -0.15, 0.1], spine_01: [0.26, -0.3, 0.03], spine_02: [0.12, -0.24, 0], spine_03: [0.04, -0.1, 0], neck_01: [-0.1, 0.28, 0], Head: [-0.06, 0.24, 0] });
const BH_FOLLOW_BODY = P(BH_HIT_BODY, { spine_01: [0.28, -0.45, 0.04], spine_02: [0.13, -0.3, 0], neck_01: [-0.12, 0.38, 0] });
const FOLLOW_BODY = P(HIT_BODY, { spine_01: [0.34, 0.52, -0.06], spine_02: [0.15, 0.3, 0], neck_01: [-0.16, -0.42, 0] });

// two hands on the hilt: the left hand just below the right on the grip (in the right hand's own space)
const HILT = { rel: 'R_hand', off: [0, -0.02, -0.1], pole: [0.6, 1.0, 0.0], roll: { axis: [0, 0, 1], to: [0.6, -0.2, 0.6] } };
// the Warden's own versions (src/render3d/anim_clips.js WARDEN_ATTACK): the shield is strapped to the left forearm, so
// that hand stays off the hilt and the shield is tucked low by the left hip, face out to the side, clear of the face
// and the blade; the sword arm makes the same cut alone. Foes (no shield) keep both hands on the hilt.
const SH_TUCK = { p: [0.36, 1.0, 0.1], pole: [0.75, 0.9, -0.45], roll: { axis: [0, 0, 1], to: [0.85, -0.25, 0.45] } };
const tucked = (def, name) => ({ ...def, name, keys: def.keys.map((k) => (k.ik && k.ik.L_hand === HILT ? { ...k, ik: { ...k.ik, L_hand: SH_TUCK } } : k)) });
const OH_WIND = { p: [-0.05, 2.0, -0.18], z: [0.05, 0.4, -0.92], y: [1, 0, 0], pole: [-0.7, 1.7, -0.2] };
const OH_TOP = { p: [-0.02, 2.02, 0.12], z: [0.0, 0.95, 0.3], y: [1, 0, 0], pole: [-0.7, 1.7, 0.1] };
const OH_HIT = { p: [-0.04, 1.08, 0.66], z: [0.0, -0.55, 0.84], y: [1, 0, 0], pole: [-0.6, 1.2, 0.3] };
const OH_DOWN = { p: [-0.06, 0.9, 0.58], z: [0.0, -0.85, 0.5], y: [1, 0, 0], pole: [-0.6, 1.1, 0.3] };
const SWP_WIND = { p: [-0.6, 1.2, -0.12], z: [-0.6, 0.25, -0.75], y: [0, 1, 0], pole: [-0.5, 0.7, -0.6] };
const SWP_HIT = { p: [-0.05, 1.12, 0.66], z: [0.1, 0.0, 1], y: [0, 1, 0], pole: [-0.6, 0.8, 0.0] };
const SWP_FOLLOW = { p: [0.52, 1.18, 0.22], z: [0.9, 0.1, -0.35], y: [0, 1, 0], pole: [-0.3, 0.8, 0.5] };
const TWIST = (y, x = 0.1, dip = -0.1) => P(READY, { root: [0, dip, 0.02], pelvis: [0, y * 0.35, 0], spine_01: [x, y * 0.4, 0], spine_02: [x * 0.4, y * 0.3, 0], spine_03: [0, y * 0.15, 0], neck_01: [0, -y * 0.5, 0], Head: [0, -y * 0.35, 0] });

// two-hand overhead: up behind the head, a pause at the top, then all the way down (contact 0.34 s), knees give
const OVERHEAD = { name: 'LR_TwoHand_Overhead', group: 'twohand', plant: LEGS, events: { hit: 0.34 },
    keys: [
      { t: 0, pose: READY, ik: { L_hand: SH_LOW, R_hand: SW_READY } },
      { t: 0.2, pose: P(READY, { root: [0, -0.04, -0.06], spine_01: [-0.12, 0.05, 0], spine_02: [-0.12, 0, 0], spine_03: [-0.06, 0, 0], neck_01: [0.12, 0, 0], Head: [0.05, 0, 0] }), ease: 'outQuad', ik: { R_hand: OH_WIND, L_hand: HILT } },
      { t: 0.27, pose: P(READY, { root: [0, -0.06, -0.04], spine_01: [-0.1, 0.05, 0], spine_02: [-0.1, 0, 0], neck_01: [0.1, 0, 0] }), ease: 'inOut', ik: { R_hand: OH_TOP, L_hand: HILT } },
      { t: 0.34, pose: P(READY, { root: [0, -0.22, 0.1], spine_01: [0.45, 0.05, 0], spine_02: [0.2, 0, 0], spine_03: [0.08, 0, 0], neck_01: [-0.25, 0, 0], Head: [-0.12, 0, 0] }), ease: 'inQuad', ik: { R_hand: OH_HIT, L_hand: HILT } },
      { t: 0.5, pose: P(READY, { root: [0, -0.24, 0.12], spine_01: [0.5, 0.05, 0], spine_02: [0.22, 0, 0], neck_01: [-0.3, 0, 0] }), ease: 'outCubic', ik: { R_hand: OH_DOWN, L_hand: HILT } },
      { t: 0.95, pose: READY, ease: 'inOut', ik: { L_hand: SH_LOW, R_hand: SW_READY } },
    ] };
// two-hand sweep: a wide flat cut from the right round to the left, the hips leading (contact 0.32 s)
const SWEEP = { name: 'LR_TwoHand_Sweep', group: 'twohand', plant: LEGS, events: { hit: 0.32 },
    keys: [
      { t: 0, pose: READY, ik: { L_hand: SH_LOW, R_hand: SW_READY } },
      { t: 0.22, pose: TWIST(-0.75, 0.05, -0.12), ease: 'inOut', ik: { R_hand: SWP_WIND, L_hand: HILT } },
      { t: 0.32, pose: TWIST(0.15, 0.2, -0.18), ease: 'inQuad', ik: { R_hand: SWP_HIT, L_hand: HILT } },
      { t: 0.44, pose: TWIST(0.8, 0.22, -0.17), ease: 'outCubic', ik: { R_hand: SWP_FOLLOW, L_hand: HILT } },
      { t: 0.54, pose: TWIST(0.82, 0.2, -0.16), ease: 'linear', ik: { R_hand: SWP_FOLLOW, L_hand: HILT } },
      { t: 0.98, pose: READY, ease: 'inOut', ik: { L_hand: SH_LOW, R_hand: SW_READY } },
    ] };

export default [
  { name: 'LR_Sword_Ready', group: 'shield', loop: true, plant: LEGS,
    keys: breathingKeys(READY, 2.4).map((k) => ({ ...k, ik: ik(SH_LOW, SW_READY) })) },
  { name: 'LR_Shield_Raise', group: 'shield', plant: LEGS, events: { up: 0.16 },
    keys: [
      { t: 0, pose: READY, ik: ik(SH_LOW, SW_READY) },
      { t: 0.16, pose: P(UPBODY, { root: [0, -0.1, 0], spine_01: [0.16, 0.12, 0] }), ease: 'outCubic', ik: ik(SH_UP, SW_GUARD) },
      { t: 0.28, pose: UPBODY, ease: 'inOut', ik: ik(SH_UP, SW_GUARD) },
    ] },
  { name: 'LR_Shield_Hold', group: 'shield', loop: true, plant: LEGS,
    keys: breathingKeys(P(UPBODY, { root: [0, -0.1, 0], spine_01: [0.14, 0.12, 0] }), 1.8, { chest: 0.025 }).map((k, i, a) => ({ ...k, ik: ik({ ...SH_UP, p: [SH_UP.p[0], SH_UP.p[1] + 0.012 * Math.sin(i / (a.length - 1) * 6.283), SH_UP.p[2]] }, SW_GUARD) })) },
  // a blow lands on the raised shield: the arm is driven back into the chest, the body rocks back, then braces again
  { name: 'LR_Shield_Impact', group: 'shield', plant: LEGS, events: { hit: 0.05 },
    keys: [
      { t: 0, pose: P(UPBODY, { root: [0, -0.1, 0], spine_01: [0.14, 0.12, 0] }), ik: ik(SH_UP, SW_GUARD) },
      { t: 0.07, pose: P(UPBODY, { root: [0, -0.17, -0.13], spine_01: [-0.28, 0.26, 0.05], spine_02: [-0.16, 0.08, 0], spine_03: [-0.08, 0, 0], neck_01: [-0.14, -0.1, 0], Head: [-0.16, 0, 0] }), ease: 'inQuad', ik: ik(SH_HIT, { ...SW_GUARD, p: [-0.34, 1.08, 0.12] }) },
      { t: 0.22, pose: P(UPBODY, { root: [0, -0.12, -0.02], spine_01: [0.2, 0.12, 0], spine_02: [0.06, 0.05, 0] }), ease: 'inOut', ik: ik({ ...SH_UP, p: [0.0, 1.12, 0.48] }, SW_GUARD) },
      { t: 0.45, pose: P(UPBODY, { root: [0, -0.1, 0], spine_01: [0.14, 0.12, 0] }), ease: 'inOut', ik: ik(SH_UP, SW_GUARD) },
    ] },
  // shield bash: the shield punches out with a lunge of the shoulders, then back to ready
  { name: 'LR_Shield_Bash', group: 'shield', plant: LEGS, events: { hit: 0.3 },
    keys: [
      { t: 0, pose: READY, ik: ik(SH_LOW, SW_READY) },
      { t: 0.2, pose: P(READY, { root: [0, -0.12, -0.06], spine_01: [0.0, -0.35, 0], spine_02: [0, -0.2, 0], neck_01: [0, 0.3, 0], Head: [0, 0.2, 0] }), ease: 'inOut', ik: ik({ ...SH_UP, p: [0.08, 1.3, 0.25] }, SW_GUARD) },
      { t: 0.3, pose: P(READY, { root: [0, -0.16, 0.14], spine_01: [0.3, 0.3, 0], spine_02: [0.12, 0.2, 0], neck_01: [-0.1, -0.3, 0], Head: [-0.1, -0.2, 0] }), ease: 'inQuad', ik: ik(SH_BASH, { ...SW_READY, p: [-0.38, 1.0, 0.0] }) },
      { t: 0.45, pose: P(READY, { root: [0, -0.15, 0.12], spine_01: [0.28, 0.28, 0], spine_02: [0.1, 0.18, 0] }), ease: 'linear', ik: ik({ ...SH_BASH, p: [0.0, 1.28, 0.66] }, { ...SW_READY, p: [-0.38, 1.0, 0.04] }) },
      { t: 0.85, pose: READY, ease: 'inOut', ik: ik(SH_LOW, SW_READY) },
    ] },
  { name: 'LR_Sword_Slash', group: 'shield', plant: LEGS, events: { hit: 0.3 },
    keys: [
      { t: 0, pose: READY, ik: ik(SH_LOW, SW_READY) },
      { t: 0.22, pose: WIND_BODY, ease: 'inOut', ik: ik({ ...SH_LOW, p: [0.12, 1.2, 0.4] }, SL_WIND) },
      { t: 0.3, pose: HIT_BODY, ease: 'inQuad', ik: ik({ ...SH_LOW, p: [0.25, 1.1, 0.2] }, SL_HIT) },
      { t: 0.42, pose: FOLLOW_BODY, ease: 'outCubic', ik: ik({ ...SH_LOW, p: [0.28, 1.05, 0.15] }, SL_FOLLOW) },
      { t: 0.52, pose: FOLLOW_BODY, ease: 'linear', ik: ik({ ...SH_LOW, p: [0.28, 1.05, 0.15] }, SL_FOLLOW) },
      { t: 0.9, pose: READY, ease: 'inOut', ik: ik(SH_LOW, SW_READY) },
    ] },
  // animpolish: the backhand, the auto attack's second blow (autos alternate the slash and this, so a long fight is not
  // one cut over and over): the blade drawn across to the left shoulder, cut flat out to the right (contact at 0.30 s)
  { name: 'LR_Sword_Backhand', group: 'shield', plant: LEGS, events: { hit: 0.3 },
    keys: [
      { t: 0, pose: READY, ik: ik(SH_LOW, SW_READY) },
      { t: 0.22, pose: BH_WIND_BODY, ease: 'inOut', ik: ik({ ...SH_LOW, p: [0.3, 1.04, 0.18] }, BH_WIND) },
      { t: 0.3, pose: BH_HIT_BODY, ease: 'inQuad', ik: ik({ ...SH_LOW, p: [0.32, 1.06, 0.1] }, BH_HIT) },
      { t: 0.42, pose: BH_FOLLOW_BODY, ease: 'outCubic', ik: ik({ ...SH_LOW, p: [0.3, 1.06, 0.1] }, BH_FOLLOW) },
      { t: 0.52, pose: BH_FOLLOW_BODY, ease: 'linear', ik: ik({ ...SH_LOW, p: [0.3, 1.06, 0.1] }, BH_FOLLOW) },
      { t: 0.9, pose: READY, ease: 'inOut', ik: ik(SH_LOW, SW_READY) },
    ] },
  ...[OVERHEAD, SWEEP, tucked(OVERHEAD, 'LR_Shield_Overhead'), tucked(SWEEP, 'LR_Shield_Sweep')],
];
