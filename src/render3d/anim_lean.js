// Lean (animpolish, BACKLOG 231): a running body leans into its turns, tips forward as it sets off and rocks back as
// it stops, then settles. Render only: it reads the drawn speed and facing (actors.js), never the sim.
//
//   const L = createLean()                       one per hero body (no allocation after this)
//   leanStep(L, dt, speed, yaw, moving)          speed m/s and yaw (radians) as drawn this frame
//   L.roll, L.pitch                              radians: roll + leans the body to its right, pitch + forward
//   L.on                                         false when both are too small to draw (skip the add)
//   leanPose(L) -> Float32Array                  the anim kit's pose (src/render3d/anim_kit.js pose()) to add over
//                                                the bones: the trunk takes the lean, the neck keeps the head level
//
// Pure apart from the pose array, so qa/tests/animpolish.test.mjs runs it without a body.
import { pose, BONES } from './anim_kit.js';

const BI = Object.fromEntries(BONES.map((b, i) => [b, i]));
export const LEAN = {
  rollK: 0.055,      // rad of roll per (rad/s of turn x m/s of speed): a full-speed hard turn leans about 0.2
  rollMax: 0.22,
  pitchK: 0.0075,    // rad of pitch per m/s^2 of change in speed (setting off at 4.5 m/s in a tenth of a second: ~0.2)
  pitchMax: 0.2,
  pitchMin: -0.16,
  stiff: 110, damp: 13,   // the pitch spring: a little overshoot, settled in about 0.4 s
  rollRate: 9,            // 1/s: how fast the roll follows the turn
};
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createLean() {
  return { roll: 0, pitch: 0, pv: 0, acc: 0, v: null, yaw: null, on: false, P: pose({}) };
}

export function leanStep(L, dt, speed, yaw, moving) {
  if (!(dt > 0)) return L;
  const d = Math.min(dt, 0.1);
  // the turn rate (only while moving: turning on the spot does not lean)
  const yr = L.yaw == null ? 0 : wrap(yaw - L.yaw) / d;
  L.yaw = yaw;
  const v = speed || 0;
  const dv = L.v == null ? 0 : (v - L.v) / d;
  L.v = v;
  L.acc += (dv - L.acc) * Math.min(1, d * 18);   // a short filter: the drawn speed steps with the sim's ticks
  // yaw grows turning to the body's left (+x); leaning into that turn is a roll to the left (negative)
  const rollT = moving ? clamp(-LEAN.rollK * yr * v, -LEAN.rollMax, LEAN.rollMax) : 0;
  L.roll += (rollT - L.roll) * Math.min(1, d * LEAN.rollRate);
  const pitchT = clamp(LEAN.pitchK * L.acc, LEAN.pitchMin, LEAN.pitchMax);
  L.pv += (LEAN.stiff * (pitchT - L.pitch) - LEAN.damp * L.pv) * d;
  L.pitch += L.pv * d;
  L.pitch = clamp(L.pitch, LEAN.pitchMin * 1.3, LEAN.pitchMax * 1.3);
  L.on = Math.abs(L.roll) > 0.004 || Math.abs(L.pitch) > 0.004 || Math.abs(L.pv) > 0.05;
  return L;
}

/** the lean as an added pose: the lower spine leans most, the neck takes most of it back so the eyes stay level */
export function leanPose(L) {
  const P = L.P, r = L.roll, p = L.pitch;
  P[BI.spine_01 * 3] = 0.45 * p; P[BI.spine_02 * 3] = 0.35 * p; P[BI.spine_03 * 3] = 0.2 * p; P[BI.neck_01 * 3] = -0.6 * p;
  P[BI.spine_01 * 3 + 2] = 0.45 * r; P[BI.spine_02 * 3 + 2] = 0.35 * r; P[BI.spine_03 * 3 + 2] = 0.2 * r; P[BI.neck_01 * 3 + 2] = -0.55 * r;
  return P;
}
