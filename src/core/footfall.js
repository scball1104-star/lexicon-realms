// Footsteps in time with the feet (BACKLOG 185, partyfix). The one place that knows how fast a hero's legs go.
//
//   gaitFor(speed, stealth) -> { clip, ts }           the walk, run or sneak clip and its play rate (speed in m/s = tiles/s)
//   stepMs(speed, stealth)  -> ms between two steps    the same cadence without a body (the 2D view, a friend out of view)
//   reportFeet(id, clip, time, weight)                the 3D view, each frame it poses a hero: the clip it plays and where in it
//   takeFeet(id) -> steps landed since last asked, or null when nobody posed this hero lately (then use stepMs)
//
// Pure (no THREE, no audio, no clock): src/render3d/actors.js writes, src/audio/synth_game.js reads.

// dur: the clip's length in s; land: where in it (0..1) each foot comes down. Measured from the ball and foot bones of
// assets3d/ual/UAL_clips.glb (qa/tests/footsteps.test.mjs reads the file again and checks these).
export const GAITS = {
  Walk_Loop: { dur: 4 / 3, land: [0.475, 0.975] },
  Jog_Fwd_Loop: { dur: 14 / 15, land: [0.015, 0.515] },
  Crouch_Fwd_Loop: { dur: 2, land: [0.5, 0.975] },
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function gaitFor(speed, stealth = false) {
  if (stealth) return { clip: 'Crouch_Fwd_Loop', ts: Math.max(0.7, speed / 2.2) };
  if (speed > 2.4) return { clip: 'Jog_Fwd_Loop', ts: clamp(speed / 4.2, 0.7, 1.4) };
  return { clip: 'Walk_Loop', ts: clamp(speed / 1.5, 0.6, 1.5) };
}
export function stepMs(speed, stealth = false) {
  const g = gaitFor(speed, stealth);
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
