// Footsteps in time with the feet (BACKLOG 185, partyfix). The one place that knows how fast a hero's legs go.
//
//   gaitFor(speed, stealth, body) -> { clip, ts, fb }  the walk, run or sneak clip and its play rate (speed in m/s = tiles/s);
//                                                     body { base, scale }: a smaller body takes more steps (default the
//                                                     male rig at scale 1); fb { clip, ts }: the library's, if ours is missing
//   stepMs(speed, stealth)  -> ms between two steps    the same cadence without a body (the 2D view, a friend out of view)
//   reportFeet(id, clip, time, weight)                the 3D view, each frame it poses a hero: the clip it plays and where in it
//   takeFeet(id) -> steps landed since last asked, or null when nobody posed this hero lately (then use stepMs)
//
// Pure (no THREE, no audio, no clock): src/render3d/actors.js writes, src/audio/synth_game.js reads.

// dur: the clip's length in s; land: where in it (0..1) each foot comes down. Measured from the ball and foot bones of
// assets3d/ual/UAL_clips.glb (qa/tests/footsteps.test.mjs reads the file again and checks these).
// LR_ clips: ours (tools/animforge/clips/run.mjs, assets3d/anim/lr_clips.json), built from foot paths: each heel strikes
// at 0 and 0.5 (qa/tests/footsteps.test.mjs reads the file again and checks these).
export const GAITS = {
  Walk_Loop: { dur: 4 / 3, land: [0.475, 0.975] },
  Jog_Fwd_Loop: { dur: 14 / 15, land: [0.015, 0.515] },
  Crouch_Fwd_Loop: { dur: 2, land: [0.5, 0.975] },
  LR_Run_Loop: { dur: 0.7, land: [0, 0.5] },
  LR_Jog_Loop: { dur: 0.875, land: [0, 0.5] },
  LR_Sneak_Loop: { dur: 0.74, land: [0, 0.5] },
};
// animpolish (BACKLOG 231): the ground speed each clip's planted foot travels at, at play rate 1, on the male rig
// (tools/animpolish/gait_measure.mjs and run_check.mjs measure them; the female rig's legs are 3% shorter). Played at
// speed / natural speed, a planted foot stays where it landed. The library's jog strides for 6.2 m/s: at the heroes'
// 4.5 it skated 2.1 m/s at every step, so the run is ours now and the jog is only the fallback.
export const NATURAL = { Walk_Loop: 1.03, Jog_Fwd_Loop: 6.27, Crouch_Fwd_Loop: 0.75, LR_Run_Loop: 4.51, LR_Jog_Loop: 2.59, LR_Sneak_Loop: 2.99 };
export const BASE_K = { male: 1, female: 0.97 };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const WALK_MAX = 1.8;   // m/s: faster than this the body jogs (a walk past it is a frantic shuffle)
const JOG_MAX = 3.5;    // m/s: faster than this it runs (the jog's short steps would patter)
/** play rate for a clip at a ground speed: speed / (its natural speed x the body's size) (pure; tests) */
export function cycleRate(clip, speed, body = null) {
  const k = (body && body.scale ? body.scale : 1) * (BASE_K[body && body.base] || 1);
  return speed / ((NATURAL[clip] || 1) * k);
}
export function gaitFor(speed, stealth = false, body = null) {
  if (stealth) return { clip: 'LR_Sneak_Loop', ts: clamp(cycleRate('LR_Sneak_Loop', speed, body), 0.6, 1.6), fb: { clip: 'Crouch_Fwd_Loop', ts: Math.max(0.7, speed / 2.2) } };
  const fb = { clip: 'Jog_Fwd_Loop', ts: clamp(speed / 4.2, 0.7, 1.4) };
  if (speed > JOG_MAX) return { clip: 'LR_Run_Loop', ts: clamp(cycleRate('LR_Run_Loop', speed, body), 0.6, 1.6), fb };
  // slowed (0.7x, or the Scribe's Running Hand at 0.5x): the jog, the same quick feet on shorter steps
  if (speed > WALK_MAX) return { clip: 'LR_Jog_Loop', ts: clamp(cycleRate('LR_Jog_Loop', speed, body), 0.6, 1.6), fb };
  const w = { clip: 'Walk_Loop', ts: clamp(cycleRate('Walk_Loop', speed, body), 0.6, 1.9) };
  w.fb = w;
  return w;
}
export function stepMs(speed, stealth = false, body = null) {
  const g = gaitFor(speed, stealth, body);
  return (GAITS[g.clip].dur / g.ts / 2) * 1000;
}

/** Sneaking (stealth or Fade), by the same rule the 3D hero crouches by. */
export const isSneaking = (e) => (e.auras || []).some((x) => /stealth|fade/.test(String(x.id)));

const feet = new Map();          // hero id -> { clip, at: phase last seen, run: phase since a landing, n: steps not yet taken, idle: asks since a pose }
const IDLE_ASKS = 4;             // asks (frames) without a pose before the timer takes over

export function reportFeet(id, clip, time, weight = 1) {
  let f = feet.get(id);
  if (!f) { if (feet.size > 64) feet.clear(); feet.set(id, f = { clip: null, at: 0, run: 0, n: 0, idle: 0 }); }
  f.idle = 0;
  const g = GAITS[clip];
  if (!g) {                                             // standing, sitting, riding, jumping: no steps
    f.n = f.clip && f.run > 0.25 && /Idle/.test(clip || '') && !/Sit/.test(clip) ? 1 : f.n;   // stopping: the foot in the air comes down
    f.clip = null; f.run = 0; return;
  }
  const at = (((time / g.dur) % 1) + 1) % 1;
  // a clip still fading in has not put its foot down yet: the first step sounds when a foot really lands
  if (f.clip === clip) {
    f.run += (at - f.at + 1) % 1;
    for (const l of g.land) if (f.at <= at ? l > f.at && l <= at : l > f.at || l <= at) { f.run = 0; if (weight >= 0.5) f.n = 1; }
  } else f.run = 0;
  f.clip = clip; f.at = at;
}
export function takeFeet(id) {
  const f = feet.get(id);
  if (!f || f.idle >= IDLE_ASKS) return null;
  f.idle++;
  const n = f.n; f.n = 0;
  return n;
}
