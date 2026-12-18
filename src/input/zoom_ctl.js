// The default camera's zoom (BACKLOG 194): the wheel over the world, a two-finger pinch on a phone, and the + and - keys,
// all easing to one target inside the range the keys reach (1x far to 2x near). Pure: no DOM, no THREE (tests run it in Node).
//
//   const z = createZoomCtl({ zoom })   zoom: the starting level (1, 1.5 or 2)
//   z.step(dir)                         + (dir 1) or - (dir -1): the next level of LEVELS from the target, as the keys always did
//   z.wheel(ev, nowS, { steps })        a wheel event (deltaY, deltaMode). 3D: a smooth zoom (steps false). 2D (steps true):
//                                       a notch moves one level, and a trackpad's many small deltas add up to one level
//   z.pinch(ratio, { steps })           a pinch whose spread grew by `ratio` since the last call (2D: whole levels, as above)
//   z.set(v)                            jump straight to v (Options, drivers): no easing
//   z.snap()                            2D: send the target to the nearest level (a smooth 3D zoom can stop between levels)
//   z.jump() -> zoom                    2D: show the target at once (no easing), so the step guard reads the true zoom
//   z.frame(dtS) -> zoom                ease the shown zoom toward the target; returns it
//   z.zoom, z.target
//
// No racing: a single wheel event counts for at most MAX_EVENT px, and the target may lead the shown zoom by at most LEAD
// (in doublings), so a trackpad's burst of events or its long momentum tail cannot throw the camera to the far end ahead of
// what is on screen. Easing is in log space so in and out feel the same.

export const LEVELS = [1, 1.5, 2];
export const MIN = LEVELS[0], MAX = LEVELS[LEVELS.length - 1];
export const PER_PX = 0.0022;       // doublings per wheel px: a 100 px mouse notch is about a fifth of the whole range
export const MAX_EVENT = 120;       // px one wheel event can count for
export const LEAD = 0.3;            // doublings the target may run ahead of the shown zoom
export const EASE = 12;             // 1/s: about 0.25 s to settle
export const STEP_PX = 60;          // 2D: wheel px that make one level (the world map uses the same, src/ui/mapmove.js)
export const STEP_GAP = 0.4;        // s: a pause this long starts a fresh 2D sum

const clamp = (v) => Math.min(MAX, Math.max(MIN, v));
const lg = Math.log2;

/** Wheel deltaY in px, whatever unit the browser reported (0 px, 1 lines, 2 pages). */
export function wheelPx(ev) {
  const d = Number(ev && ev.deltaY) || 0;
  return ev && ev.deltaMode === 1 ? d * 33 : ev && ev.deltaMode === 2 ? d * 600 : d;
}

/** The next level from v in direction dir (1 nearer, -1 further); v itself if there is none. */
export function nextLevel(v, dir) {
  if (dir > 0) { const n = LEVELS.find((l) => l > v + 1e-6); return n == null ? MAX : n; }
  const n = [...LEVELS].reverse().find((l) => l < v - 1e-6);
  return n == null ? MIN : n;
}

export function nearestLevel(v) {
  return LEVELS.reduce((a, l) => (Math.abs(lg(l) - lg(v)) < Math.abs(lg(a) - lg(v)) ? l : a), LEVELS[0]);
}

export function createZoomCtl({ zoom = 1 } = {}) {
  let shown = clamp(zoom), target = shown, sum = 0, sumAt = -9, pinchSum = 0;
  // the target, held within LEAD doublings of what is on screen
  const aim = (v) => { const lo = shown * 2 ** -LEAD, hi = shown * 2 ** LEAD; target = clamp(Math.min(hi, Math.max(lo, v))); };
  return {
    get zoom() { return shown; },
    get target() { return target; },
    set(v) { shown = target = clamp(Number(v) || 1); sum = 0; pinchSum = 0; },
    step(dir) { target = nextLevel(target, dir); },
    snap() { if (!LEVELS.includes(target)) target = nearestLevel(target); },
    /** 2D (frozen, no easing): what is shown becomes the target at once, so the next notch steps from it. */
    jump() { shown = target; return shown; },
    wheel(ev, nowS, { steps = false } = {}) {
      const px = Math.max(-MAX_EVENT, Math.min(MAX_EVENT, wheelPx(ev)));
      if (!px) return;
      if (steps) {
        if (nowS - sumAt > STEP_GAP || px * sum < 0) sum = 0;
        sumAt = nowS; sum += px;
        if (Math.abs(sum) >= STEP_PX) {
          // one level per sum, and never more than one level ahead of the screen
          const dir = sum < 0 ? 1 : -1;
          sum = 0;
          if (Math.abs(lg(target) - lg(shown)) < 0.05 || Math.sign(lg(target) - lg(shown)) !== dir) target = nextLevel(target, dir);
        }
        return;
      }
      aim(target * 2 ** (-px * PER_PX));      // wheel up (negative deltaY) zooms in
    },
    pinch(ratio, { steps = false } = {}) {
      if (!(ratio > 0) || !isFinite(ratio)) return;
      if (steps) {
        pinchSum += lg(ratio);
        if (Math.abs(pinchSum) >= 0.35) { target = nextLevel(target, pinchSum > 0 ? 1 : -1); pinchSum = 0; }
        return;
      }
      aim(target * ratio);
    },
    endPinch() { pinchSum = 0; },
    frame(dt) {
      if (shown === target) return shown;
      const a = lg(shown), b = lg(target), k = 1 - Math.exp(-Math.max(0, Math.min(0.1, dt || 0)) * EASE);
      const n = a + (b - a) * k;
      shown = Math.abs(b - n) < 0.004 ? target : 2 ** n;
      return shown;
    },
  };
}
