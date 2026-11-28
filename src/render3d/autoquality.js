// Automatic 3D quality (speed lane, 2026-11-28). Pure logic: the renderer feeds it frame times and reads back a level.
//
//   const aq = createAutoQuality({ setting: 'auto', start: 0 })
//   aq.frame(dtMs, nowMs)      every drawn frame (the time since the last one); returns true when the level changed
//   aq.reset(nowMs)            a zone change or a fresh load: a short grace, then a fresh window (the level stays)
//   aq.set(setting)            'auto' | 'high' | 'medium' | 'low' (Settings, Quality)
//   aq.level   aq.knobs        the current step (0 best) and what it turns down (LEVELS[level])
//   aq.dev                     { setting, level, tier, p95, steps: [...] } for drivers and the fps readout
//
// Why (measured 2026-11-28 on c7953fa, headless Chrome on the PC's Intel UHD 630): the desktop title square at 1600x900
// drew at 15 fps with 250 ms worst frames while a phone at 844x390 drew at 57; nothing scaled the work to the GPU.
// The steps go down in a fixed order, cheapest look loss first (the lane brief): render scale 1.0, 0.85, 0.7, then
// the sun's shadows, then the ground dressing (grass, flowers, pebbles), then the far draw distance (the phone reach),
// then the post effects (bloom and the colour grade). Each step keeps everything above it. Measured on the Intel UHD 630
// the brief's ladder still left the title square and Lantern Square at about 35 fps (the sim, the HUD and the bodies
// are a fixed cost), so one more render scale step, 0.55, sits before the post effects.
//
// The loop: after a load or a zone change, GRACE_MS of frames are ignored (builds, shader links), then frame times
// gather in a window. A window of at least WIN_DOWN_MS that misses the target steps down one level. The target is 40 fps:
// the mean frame under TARGET_MS (25 ms) and the p95 frame under P95_MS (34 ms). Why not "p95 under 25 ms": the browser
// hands out frames on the display's refresh, so at 60 Hz every frame time is 16.7, 33.3, 50 ms...; a p95 under 25 ms
// is only met by a steady 60 fps, and a game holding 40 to 59 fps (frames of 16.7 and 33.3 ms mixed) would be pushed
// all the way down. P95_MS lets a frame take two refreshes but never three (no frame slower than 30 fps in 20). A
// window of WIN_UP_MS with clear headroom (mean under UP_MS and p95 under UP_P95_MS: a steady 60 fps) steps up one level, unless that
// level was left for being slow less than BLOCK_MS ago; a level left for being slow twice is never tried again until
// the next zone change. So it never oscillates: at most one try back up per level per block, and two strikes end it.
// Frames longer than GAP_MS (a hidden tab, a debugger, a load) are dropped, not counted.

export const TARGET_MS = 25;      // mean frame time to meet (40 fps)
export const P95_MS = 36;         // and the p95 frame: at most two 60 Hz refreshes (33.3 ms, plus the timer's jitter)
export const UP_MS = 17.5;        // mean and p95 under these over a long window: room to step up (60 Hz shows ~16.7)
export const UP_P95_MS = 18.5;
export const GRACE_MS = 2500;
export const WIN_DOWN_MS = 3000;  // first decision about 5.5 s after load; the whole ladder in well under 30 s
export const WIN_UP_MS = 10000;
export const BLOCK_MS = 120000;
export const GAP_MS = 400;
const MIN_FRAMES = 30;

// scale: render scale (gl px per device px, on top of the device cap); trim: trees' bark casts only its trunk in the
// shadow pass (lod_kit.js SHADOW_TRIM; the branches' shadow mostly falls inside the leaves' own); prepass: the horizon camera's depth prepass
// (lod_kit.js: it trades draw calls for less overdraw, a loss once the picture is smaller); shadows; dress: the ground dressing's share
// (1 all, 0.5 the near half, 0 none: grass, flowers, pebbles, ferns); lite: the short far reach (the phone tier);
// post: bloom and the grade pass
export const LEVELS = [
  { name: 'High', scale: 1.0, trim: false, prepass: true, shadows: true, dress: 1, lite: false, post: true },
  { name: 'High 85%', scale: 0.85, trim: true, prepass: true, shadows: true, dress: 1, lite: false, post: true },
  { name: 'High 70%', scale: 0.7, trim: true, prepass: false, shadows: true, dress: 1, lite: false, post: true },
  { name: 'Medium', scale: 0.7, trim: true, prepass: false, shadows: false, dress: 1, lite: false, post: true },
  { name: 'Medium-', scale: 0.7, trim: true, prepass: false, shadows: false, dress: 0.5, lite: false, post: true },
  { name: 'Low+', scale: 0.7, trim: true, prepass: false, shadows: false, dress: 0.5, lite: true, post: true },
  { name: 'Low 55%', scale: 0.55, trim: true, prepass: false, shadows: false, dress: 0.5, lite: true, post: true },
  { name: 'Low', scale: 0.55, trim: true, prepass: false, shadows: false, dress: 0.5, lite: true, post: false },
];
// the fixed settings: High is today's desktop look, Medium the shadowless step, Low the whole ladder
export const FIXED = { high: 0, medium: 3, low: LEVELS.length - 1 };
export const SETTINGS = ['auto', 'high', 'medium', 'low'];

/** floor: the lowest step Auto may take (the renderer passes LEVELS.length - 2 when the canvas has MSAA: without the
 *  post passes the scene draws straight into the multisampled canvas, measured slower than with them) */
export function createAutoQuality({ setting = 'auto', start = 0, floor = LEVELS.length - 1 } = {}) {
  let level = setting === 'auto' ? start : Math.min(FIXED[setting] ?? 0, floor);
  let win = [], winT = 0, graceUntil = 0, p95 = null, mean = null, nextT = WIN_DOWN_MS;
  let blocked = new Map();   // level -> { until, strikes }
  const steps = [];
  const aq = {
    setting: SETTINGS.includes(setting) ? setting : 'auto',
    get level() { return level; },
    get knobs() { return LEVELS[level]; },
    get dev() { return { setting: aq.setting, level, tier: LEVELS[level].name, scale: LEVELS[level].scale, mean, p95, steps: steps.slice(-12) }; },
    set(s) {
      if (!SETTINGS.includes(s) || s === aq.setting) return false;
      aq.setting = s;
      const was = level;
      if (s !== 'auto') level = Math.min(FIXED[s], floor);
      blocked = new Map(); win = []; winT = 0; nextT = WIN_DOWN_MS;
      return level !== was;
    },
    /** drivers: hold one step (0..LEVELS.length - 1) whatever the setting; null lets go */
    pin(n) { aq.setting = n == null ? 'auto' : 'pinned'; if (n != null) level = Math.max(0, Math.min(LEVELS.length - 1, n | 0)); win = []; winT = 0; nextT = WIN_DOWN_MS; },
    reset(now) { win = []; winT = 0; nextT = WIN_DOWN_MS; graceUntil = now + GRACE_MS; blocked = new Map(); },
    frame(dt, now) {
      if (aq.setting !== 'auto') return false;
      if (now < graceUntil || !(dt > 0) || dt > GAP_MS) return false;
      win.push(dt); winT += dt;
      if (win.length < MIN_FRAMES || winT < nextT) return false;
      nextT = winT + 500;   // judge twice a second, not every frame
      const s = [...win].sort((a, b) => a - b);
      p95 = +s[Math.floor(s.length * 0.95)].toFixed(1);
      mean = +(winT / win.length).toFixed(1);
      if (mean > TARGET_MS || p95 > P95_MS) {
        if (level >= floor) { win = []; winT = 0; nextT = WIN_DOWN_MS; return false; }
        const b = blocked.get(level) || { until: 0, strikes: 0 };
        b.strikes++; b.until = now + BLOCK_MS; blocked.set(level, b);
        steps.push({ at: Math.round(now), from: level, to: level + 1, mean, p95 });
        level++; win = []; winT = 0; nextT = WIN_DOWN_MS; graceUntil = now + 600;   // a step can link shaders: skip its first frames
        return true;
      }
      if (winT >= WIN_UP_MS) {
        const up = level - 1, b = up >= 0 ? blocked.get(up) : null;
        const ok = up >= 0 && mean < UP_MS && p95 < UP_P95_MS && !(b && (b.strikes >= 2 || now < b.until));
        win = []; winT = 0; nextT = WIN_DOWN_MS;
        if (ok) { steps.push({ at: Math.round(now), from: level, to: up, mean, p95 }); level = up; graceUntil = now + 600; return true; }
      }
      return false;
    },
  };
  return aq;
}
