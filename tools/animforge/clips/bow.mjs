// Wayfinder bow clips. The bow rides in the LEFT hand (src/render3d/gear.js: wield 'L', limbs along the hand's local y,
// its belly toward the hand's local z), so the bow hand's y axis points up and its z axis at the target. The string
// hand comes back along the aim line to the jaw: arms in one straight line through the shoulders, side-on.
import { P, addP, breathingKeys, flat } from './common.mjs';

// side-on: hips a quarter turn, chest more (the left shoulder toward the target), head turned back to look down the arrow
const LEGS = flat({ root: [0.0, -0.06, 0], L_thigh: [-0.22, -0.12, 0.16], L_calf: [0.22, 0, 0], R_thigh: [0.16, 0.25, 0.12], R_calf: [0.3, 0, 0] });
const TORSO = { pelvis: [0, -0.3, 0], spine_01: [0.04, -0.3, 0], spine_02: [0.0, -0.28, 0], spine_03: [-0.02, -0.12, 0], neck_01: [0, 0.5, 0], Head: [0.02, 0.42, 0.05] };
const AIM_BODY = P(LEGS, TORSO, { L_clavicle: [0, 0, 0.0], R_clavicle: [0, 0, 0.12], grip: 0.9, R_grip: 0.55 });
const READY_BODY = P(LEGS, { pelvis: [0, -0.22, 0], spine_01: [0.08, -0.2, 0], spine_02: [0.04, -0.15, 0], spine_03: [0, -0.05, 0], neck_01: [0, 0.3, 0], Head: [0, 0.2, 0],
  L_upperarm: [-0.35, 0, -1.2], L_lowerarm: [0, -0.5, 0], R_upperarm: [-0.3, 0, -1.2], R_lowerarm: [0, -1.1, 0], grip: 0.9, R_grip: 0.6 });

// the hands (body space, metres): bow grip and string
const UP = [0, 1, 0], FWD = [0, 0, 1];
const BOW_FULL = { p: [0.03, 1.46, 0.6], y: UP, z: FWD, pole: [0.5, 1.0, 0.3] };
const BOW_RAISE = { p: [0.06, 1.38, 0.52], y: [0, 1, 0.15], z: FWD, pole: [0.5, 1.0, 0.3] };
// low, out to the left and pointing at the ground ahead, belly up: the string hangs below the bow, clear of the body
const BOW_LOW = { p: [0.3, 0.96, 0.3], y: [0.35, -0.3, 0.88], z: [-0.1, 0.95, 0.3], pole: [0.6, 0.9, -0.2] };
const STR_REST = { p: [0.12, 1.08, 0.36], y: [0.5, 0, 1], z: [0, 1, 0], pole: [-0.5, 0.8, -0.2] };
const STR_NOCK = { p: [0.03, 1.42, 0.42], y: [0, -0.2, 1], z: [0, 1, 0], pole: [-0.5, 1.2, -0.3] };
// visuals3: the anchor 2 cm nearer the face's middle and the loose flying back higher, past the ear (was x -0.01; loose
// [-0.1, 1.56, -0.1], pole y 1.5): the string forearm folded down across the right shoulder piece and the hood's side.
// Wayfinder band3, band4, raid on the bow clips (armourcheck): mantle 12.65 -> 7.99%, pauldron 12.00 -> 9.24%, hood
// 13.49 -> 12.65% of points sunk (with the hood's own change). Anchor x -0.04 with this loose flipped the hand at 0.17 s.
const STR_FULL = { p: [-0.03, 1.53, 0.04], y: [0.15, -0.2, 1], z: [0, 1, 0], pole: [-0.55, 1.55, -0.35] };
const STR_LOOSE = { p: [-0.1, 1.64, -0.08], y: [-0.2, 0.3, 1], z: [0, 1, 0.2], pole: [-0.55, 1.66, -0.45] };

const ik = (L, R) => ({ L_hand: L, R_hand: R });
const nudge = (t, d) => ({ ...t, p: t.p.map((x, i) => x + d[i]) });

export default [
  // combat idle: bow low and across the body, an arrow ready on the string, breathing, feet planted
  { name: 'LR_Bow_Ready', group: 'bow', loop: true, plant: LEGS, mask: 'auto',
    keys: breathingKeys(READY_BODY, 2.6, { chest: 0.03 }).map((k, i, a) => ({ ...k, ik: ik(nudge(BOW_LOW, [0, 0.008 * Math.sin(i / (a.length - 1) * 6.283), 0]), STR_REST) })) },
  // the draw: up together, then the string comes back to the jaw (0.55 s), ending at full draw
  { name: 'LR_Bow_Draw', group: 'bow', plant: LEGS, mask: 'auto', events: { full: 0.5, str: [0.12, 9] },
    keys: [
      { t: 0, pose: READY_BODY, ik: ik(BOW_LOW, STR_REST) },
      { t: 0.2, pose: P(AIM_BODY, { neck_01: [0, 0.45, 0] }), ease: 'inOut', ik: ik(BOW_RAISE, STR_NOCK) },
      { t: 0.5, pose: AIM_BODY, ease: 'outCubic', ik: ik(BOW_FULL, STR_FULL) },
      { t: 0.56, pose: AIM_BODY, ease: 'inOut', ik: ik(BOW_FULL, nudge(STR_FULL, [0, 0, -0.008])) },
    ] },
  // hold at full draw: the strain shows (a small creep and a breath), loops
  { name: 'LR_Bow_Hold', group: 'bow', loop: true, plant: LEGS, mask: 'auto', events: { str: [0, 1e4] },
    keys: [0, 0.4, 0.8, 1.2, 1.6].map((t, i) => ({ t, pose: addP(AIM_BODY, { spine_02: [0.012 * [0, 1, 0, -1, 0][i], 0, 0] }), ease: 'inOut',
      ik: ik(nudge(BOW_FULL, [0, 0.004 * [0, 1, 0, -1, 0][i], 0]), nudge(STR_FULL, [0, 0, -0.008 * [1, 0, -1, 0, 1][i]])) })) },
  // the loose: the string hand flies back past the ear, the bow arm stays on line, then back to ready
  { name: 'LR_Bow_Release', group: 'bow', plant: LEGS, mask: 'auto', events: { loose: 0.0, str: [0, 0.02] },
    keys: [
      { t: 0, pose: AIM_BODY, ik: ik(BOW_FULL, STR_FULL) },
      { t: 0.06, pose: P(AIM_BODY, { R_grip: 0.1, spine_02: [-0.03, -0.3, 0] }), ease: 'outExpo', ik: ik(nudge(BOW_FULL, [0, -0.01, 0.03]), STR_LOOSE) },
      { t: 0.32, pose: P(AIM_BODY, { R_grip: 0.15, spine_02: [-0.02, -0.3, 0] }), ease: 'linear', ik: ik(nudge(BOW_FULL, [0, -0.02, 0.02]), nudge(STR_LOOSE, [0, -0.02, -0.02])) },
      { t: 0.7, pose: READY_BODY, ease: 'inOut', ik: ik(BOW_LOW, STR_REST) },
    ] },
  // a quick shot (autos, instant shots): snap draw and loose in one (the arrow is already flying at t 0)
  { name: 'LR_Bow_Shot', group: 'bow', plant: LEGS, mask: 'auto', events: { loose: 0.16, str: [0.07, 0.165] },
    keys: [
      { t: 0, pose: READY_BODY, ik: ik(BOW_LOW, STR_REST) },
      { t: 0.14, pose: AIM_BODY, ease: 'outQuad', ik: ik(BOW_FULL, nudge(STR_FULL, [0, -0.01, 0.1])) },
      { t: 0.2, pose: P(AIM_BODY, { R_grip: 0.1 }), ease: 'outExpo', ik: ik(nudge(BOW_FULL, [0, -0.01, 0.03]), STR_LOOSE) },
      { t: 0.4, pose: P(AIM_BODY, { R_grip: 0.15 }), ease: 'linear', ik: ik(nudge(BOW_FULL, [0, -0.02, 0.02]), nudge(STR_LOOSE, [0, -0.02, -0.02])) },
      { t: 0.8, pose: READY_BODY, ease: 'inOut', ik: ik(BOW_LOW, STR_REST) },
    ] },
];
