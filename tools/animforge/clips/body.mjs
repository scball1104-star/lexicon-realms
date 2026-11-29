// Whole-body clips: hit reacts by direction (additive), the jump (visual only), emotes, the ground sit, the saddle.
import { P, addP, mixP, flat, RELAX } from './common.mjs';

// ---------- hit reacts: ADDED over whatever plays (deltas from the rest pose, like the anim kit's HURT) ----------
// a fast knock (60 ms), a small overshoot back, settled by 0.5 s. Front: knocked back. Back: shoved forward.
// Left / Right: the side the blow comes from; the body bends away from it.
const HIT = {
  Front: { root: [0, -0.05, -0.12], spine_01: [-0.22, 0, 0], spine_02: [-0.16, 0, 0], spine_03: [-0.08, 0, 0], neck_01: [-0.12, 0, 0], Head: [-0.18, 0, 0], clavicle: [0, 0, 0.14], upperarm: [0.28, 0, 0.28], lowerarm: [0, 0.22, 0], thigh: [-0.12, 0, 0], calf: [0.26, 0, 0] },
  Back: { root: [0, -0.05, 0.1], spine_01: [0.26, 0, 0], spine_02: [0.16, 0, 0], spine_03: [0.06, 0, 0], neck_01: [0.15, 0, 0], Head: [0.22, 0, 0], clavicle: [0, 0, 0.12], upperarm: [-0.3, 0, 0.2], lowerarm: [0, -0.2, 0], thigh: [-0.1, 0, 0], calf: [0.24, 0, 0] },
  Left: { root: [-0.08, -0.04, 0], pelvis: [0, 0, 0.06], spine_01: [0, -0.12, 0.2], spine_02: [0, -0.06, 0.14], spine_03: [0, 0, 0.06], neck_01: [0, 0.1, 0.12], Head: [0, 0.18, 0.16], L_upperarm: [0, 0, 0.3], R_upperarm: [0, 0, -0.18], L_thigh: [0, 0, -0.06], R_calf: [0.2, 0, 0], L_calf: [0.12, 0, 0] },
};
HIT.Right = Object.fromEntries(Object.entries(HIT.Left).map(([k, v]) => {
  const swap = k.startsWith('L_') ? 'R_' + k.slice(2) : k.startsWith('R_') ? 'L_' + k.slice(2) : k;
  return [swap, k === 'root' ? [-v[0], v[1], v[2]] : [v[0], -v[1], -v[2]]];
}));
const scale = (p, k) => Object.fromEntries(Object.entries(p).map(([n, v]) => [n, v.map((x) => x * k)]));
const hit = (dir) => ({ name: 'LR_Hit_' + dir, group: 'hits', additive: true, ref: {}, mask: 'full', events: { hit: 0.06 },
  keys: [
    { t: 0, pose: scale(HIT[dir], 0) },
    { t: 0.06, pose: HIT[dir], ease: 'outQuad' },
    { t: 0.16, pose: scale(HIT[dir], 0.75), ease: 'inOut' },
    { t: 0.32, pose: scale(HIT[dir], -0.14), ease: 'inOut' },
    { t: 0.5, pose: scale(HIT[dir], 0), ease: 'inOut' },
  ] });

// ---------- jump: crouch 0.12 s, air 0.5 s, land 0.28 s (src/render3d/emote_kit.js JUMP; it lifts the body) ----------
const STAND = P(RELAX);
const CROUCH = P(RELAX, flat({ root: [0, -0.2, -0.02], spine_01: [0.35, 0, 0], spine_02: [0.1, 0, 0], neck_01: [-0.2, 0, 0], thigh: [-0.75, 0, 0.05], calf: [1.2, 0, 0], upperarm: [0.5, 0, -1.2], lowerarm: [0, -0.3, 0] }));
const PUSH = P(RELAX, { root: [0, 0.02, 0], spine_01: [-0.05, 0, 0], neck_01: [0.05, 0, 0], thigh: [0.05, 0, 0.04], calf: [0.05, 0, 0], foot: [0.5, 0, 0], upperarm: [-1.2, 0, -0.5], lowerarm: [0, -0.4, 0] });
const TUCK = P(RELAX, { root: [0, 0.1, 0], spine_01: [0.32, 0, 0], spine_02: [0.12, 0, 0], neck_01: [-0.2, 0, 0], Head: [-0.08, 0, 0], L_thigh: [-1.55, 0, 0.1], L_calf: [2.05, 0, 0], R_thigh: [-1.3, 0, 0.1], R_calf: [1.9, 0, 0], foot: [0.35, 0, 0], upperarm: [-0.85, 0, -0.75], lowerarm: [0, -1.25, 0], grip: 0.9 });
const REACH = P(RELAX, { root: [0, 0.0, 0], spine_01: [0.05, 0, 0], thigh: [-0.3, 0, 0.06], calf: [0.35, 0, 0], foot: [0.2, 0, 0], upperarm: [-0.4, 0, -0.75], lowerarm: [0, -0.5, 0] });
const LAND = P(RELAX, flat({ root: [0, -0.22, 0.02], spine_01: [0.4, 0, 0], spine_02: [0.12, 0, 0], neck_01: [-0.25, 0, 0], thigh: [-0.8, 0, 0.06], calf: [1.3, 0, 0], upperarm: [-0.3, 0, -0.8], lowerarm: [0, -0.6, 0] }));

// ---------- emotes ----------
const WAVE_ARM = { R_clavicle: [0, 0, 0.32], R_upperarm: [-0.3, 0.25, 0.9], R_lowerarm: [0, -0.3, 0.6], R_grip: 0, spine_02: [0, -0.08, 0.04], neck_01: [0, -0.1, 0], Head: [0.05, -0.15, -0.05] };
// the open hand sweeps a wide arc over the right shoulder (IK), the chest and hips rock with it, the head tilts
const wave = (s) => P(RELAX, WAVE_ARM, { root: [0.025 * s, 0, 0], pelvis: [0, 0, 0.04 * s], spine_01: [0, 0, -0.08 * s], spine_02: [0, -0.08, 0.04 - 0.08 * s], Head: [0.05, -0.15, -0.05 + 0.12 * s] });
const waveIk = (s) => ({ R_hand: { p: [-0.44 - 0.3 * s, 1.92 - 0.08 * Math.abs(s), 0.16], z: [-0.45 * s, 1, 0.25], y: [0, -0.25, 1], pole: [-0.9, 0.9, -0.3] } });
const CHEER_UP = P(RELAX, { spine_01: [-0.1, 0, 0], spine_02: [-0.08, 0, 0], neck_01: [-0.12, 0, 0], Head: [-0.2, 0, 0], clavicle: [0, 0, 0.3], upperarm: [-0.2, 0.1, 0.95], lowerarm: [0, -0.25, 0.25], grip: 1 });
const CHEER_DIP = P(CHEER_UP, flat({ root: [0, -0.1, 0], thigh: [-0.38, 0, 0.03], calf: [0.65, 0, 0], upperarm: [-0.2, 0.1, 0.6], lowerarm: [0, -0.9, 0.1], spine_01: [0.12, 0, 0] }));
const BOW_HAND = P(RELAX, { R_upperarm: [-0.75, 0.3, -1.1], R_lowerarm: [0, -1.85, 0], R_hand: [0, 0, 0.2], R_grip: 0.3, L_upperarm: [0.25, -0.2, -1.25], L_lowerarm: [0, -0.6, 0] });
const BOW_DOWN = P(BOW_HAND, flat({ root: [0, -0.03, -0.05], spine_01: [0.5, 0, 0], spine_02: [0.18, 0, 0], spine_03: [0.08, 0, 0], neck_01: [0.15, 0, 0], Head: [0.1, 0, 0], thigh: [-0.08, 0, 0.03] }));
const LAUGH = P(RELAX, { spine_01: [-0.14, 0, 0], spine_02: [-0.2, 0, 0], neck_01: [-0.25, 0, 0], Head: [-0.4, 0.1, 0], R_upperarm: [-0.35, 0, -1.15], R_lowerarm: [0, -1.6, 0], R_hand: [0.3, 0, 0], L_upperarm: [-0.1, 0, -1.2], L_lowerarm: [0, -0.9, 0], R_grip: 0.4 });
const LAUGH_FWD = P(LAUGH, flat({ spine_01: [0.5, 0, 0], spine_02: [0.2, 0, 0], neck_01: [0.05, 0, 0], Head: [-0.15, 0.1, 0], root: [0, -0.06, -0.04], thigh: [-0.18, 0, 0.03], calf: [0.3, 0, 0], L_upperarm: [-0.3, 0, -1.0], L_lowerarm: [0, -1.4, 0] }));
const shake = (p, s) => addP(p, flat({ root: [0, -0.025 * Math.abs(s), 0], spine_01: [0.06 * s, 0, 0], spine_02: [0.1 * s, 0, 0], spine_03: [0.06 * s, 0, 0], clavicle: [0, 0, 0.16 * s], Head: [0.1 * s, 0, 0], thigh: [-0.08 * Math.abs(s), 0, 0], calf: [0.15 * Math.abs(s), 0, 0] }));
// the laugh: head thrown back, then doubled over (a smooth blend, one lean per loop), shaking at 4 Hz all the while
const laugh = (u) => shake(mixP(LAUGH, LAUGH_FWD, 0.5 - 0.5 * Math.cos(u * Math.PI * 2)), Math.sin(u * Math.PI * 12));
// dance: a 3.2 s loop, 8 beats of 0.4 s, two phrases crossfading: A) a side-step groove, hips swinging, a knee lift on
// every step and the arms pumping in turn; B) both arms up pushing at the roof on the beat, the torso twisting
function dance(u) {
  const T = Math.PI * 2, s = Math.sin(T * 4 * u), c = Math.cos(T * 4 * u), b = 0.5 - 0.5 * Math.cos(T * 8 * u), tw = Math.sin(T * 2 * u);
  const wB = Math.min(1, Math.max(0, 0.5 - 0.9 * Math.cos(T * u)));   // 0 around u=0 (phrase A), 1 around u=0.5 (phrase B)
  const sm = wB * wB * (3 - 2 * wB);
  const base = { root: [0.06 * s, -0.035 * b, 0], pelvis: [0, 0.16 * s, 0.1 * s], spine_01: [0.06, -0.12 * s, -0.12 * s], spine_02: [0, -0.1 * s, -0.06 * s], neck_01: [0, 0.12 * s, 0.1 * s], Head: [0.12 * b, 0, 0],
    L_thigh: [-0.4 * b - 0.45 * Math.max(0, s), 0, 0.06], R_thigh: [-0.4 * b - 0.45 * Math.max(0, -s), 0, 0.06], L_calf: [0.8 * b + 0.85 * Math.max(0, s), 0, 0], R_calf: [0.8 * b + 0.85 * Math.max(0, -s), 0, 0], grip: 0.9 };
  const A = P(RELAX, base, {
    L_upperarm: [-0.35 - 0.65 * Math.max(0, c), 0, -0.55 + 1.1 * Math.max(0, c)], R_upperarm: [-0.35 - 0.65 * Math.max(0, -c), 0, -0.55 + 1.1 * Math.max(0, -c)], lowerarm: [0, -1.5, 0] });
  const B = P(RELAX, base, { pelvis: [0, 0.22 * tw, 0.06 * s], spine_01: [0.02, 0.28 * tw, -0.08 * s], spine_02: [-0.06, 0.18 * tw, 0], neck_01: [-0.06, -0.2 * tw, 0], Head: [-0.1 + 0.12 * b, 0, 0],
    clavicle: [0, 0, 0.25 + 0.1 * b], upperarm: [-0.25, 0.1, 0.75 + 0.3 * b], lowerarm: [0, -0.35 - 0.9 * (1 - b), 0.2], grip: 1 });
  return mixP(A, B, sm);
}
// ground sit: knees up, forearms resting on them, a slow breath (the pelvis sits 0.17 m off the ground)
const SIT = P(RELAX, { root: [0, -0.8, -0.1], spine_01: [0.32, 0, 0], spine_02: [0.12, 0, 0], neck_01: [-0.05, 0, 0], Head: [0.02, 0.08, 0],
  thigh: [-1.25, 0, 0.18], calf: [2.05, 0, 0], foot: [-0.55, 0, 0], upperarm: [-0.75, 0.1, -1.15], lowerarm: [0, -0.55, -0.2], hand: [0, 0, -0.3], grip: 0.4 });
const SITFEET = { L_foot: { p: [0.17, 0.09, 0.42], y: [0, -0.45, 0.89], z: [0, -0.89, -0.45], pole: [0.4, 0.9, 0.8] }, R_foot: { p: [-0.17, 0.09, 0.42], y: [0, -0.45, 0.89], z: [0, -0.89, -0.45], pole: [-0.4, 0.9, 0.8] } };
const SIT_B = addP(SIT, { spine_02: [0.03, 0, 0], neck_01: [-0.03, 0, 0], Head: [0, 0.25, 0] });
// the saddle: hips at the library chair sit's height (mount3d.js RIDE_SIT 0.47 m), thighs forward and open, upright
const RIDE = P(RELAX, { root: [0, -0.48, -0.08], spine_01: [0.12, 0, 0], spine_02: [0.02, 0, 0], neck_01: [-0.05, 0, 0],
  thigh: [-1.4, 0.15, 0.35], calf: [1.3, 0, 0], foot: [-0.2, 0, 0], upperarm: [-0.65, 0, -1.25], lowerarm: [0, -1.1, 0], grip: 0.9 });

const loopKeys = (n, dur, f, ease = 'linear') => Array.from({ length: n + 1 }, (_, i) => ({ t: (i / n) * dur, pose: i === n ? f(0) : f(i / n), ease }));

export default [
  hit('Front'), hit('Back'), hit('Left'), hit('Right'),
  { name: 'LR_Jump', group: 'jump', mask: 'full',
    keys: [
      { t: 0, pose: STAND }, { t: 0.11, pose: CROUCH, ease: 'outQuad' }, { t: 0.17, pose: PUSH, ease: 'inQuad' },
      { t: 0.36, pose: TUCK, ease: 'outCubic' }, { t: 0.56, pose: REACH, ease: 'inOut' }, { t: 0.67, pose: LAND, ease: 'outQuad' }, { t: 0.9, pose: STAND, ease: 'inOut' },
    ] },
  { name: 'LR_Wave', group: 'emotes', loop: true, mask: 'auto', keys: loopKeys(12, 1.2, (u) => wave(Math.sin(u * Math.PI * 4)), 'linear').map((k, i, a) => ({ ...k, ik: waveIk(Math.sin((i === a.length - 1 ? 0 : i / (a.length - 1)) * Math.PI * 4)) })) },
  { name: 'LR_Cheer', group: 'emotes', loop: true, plant: RELAX, keys: loopKeys(4, 0.84, (u) => (u === 0.25 || u === 0.75 ? CHEER_DIP : CHEER_UP), 'inOut') },
  { name: 'LR_Emote_Bow', group: 'emotes', plant: RELAX, keys: [
    { t: 0, pose: RELAX }, { t: 0.4, pose: BOW_HAND, ease: 'inOut' }, { t: 0.9, pose: BOW_DOWN, ease: 'inOut' }, { t: 1.4, pose: BOW_DOWN, ease: 'linear' }, { t: 1.9, pose: BOW_HAND, ease: 'inOut' }, { t: 2.3, pose: RELAX, ease: 'inOut' },
  ] },
  { name: 'LR_Laugh', group: 'emotes', loop: true, plant: RELAX, keys: loopKeys(36, 1.5, laugh) },
  { name: 'LR_Dance', group: 'emotes', loop: true, keys: loopKeys(48, 3.2, dance) },
  { name: 'LR_Sit_Down', group: 'sit', plant: RELAX, events: { down: 0.8 }, keys: [
    { t: 0, pose: RELAX }, { t: 0.3, pose: P(RELAX, flat({ root: [0, -0.35, -0.05], spine_01: [0.45, 0, 0], thigh: [-0.95, 0, 0.12], calf: [1.5, 0, 0], upperarm: [-0.5, 0, -1.1] })), ease: 'inOut' },
    { t: 0.8, pose: SIT, ease: 'outQuad', ik: SITFEET }, { t: 1.0, pose: SIT, ease: 'linear', ik: SITFEET },
  ] },
  { name: 'LR_Sit_Ground', group: 'sit', loop: true, keys: [{ t: 0, pose: SIT, ik: SITFEET }, { t: 2.2, pose: SIT_B, ease: 'inOut', ik: SITFEET }, { t: 4.4, pose: SIT, ease: 'inOut', ik: SITFEET }] },
  { name: 'LR_Mount_Sit', group: 'sit', loop: true, keys: [{ t: 0, pose: RIDE }, { t: 1.6, pose: addP(RIDE, { spine_02: [0.03, 0, 0], neck_01: [-0.03, 0, 0] }), ease: 'inOut' }, { t: 3.2, pose: RIDE, ease: 'inOut' }] },
];
