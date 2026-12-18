// Two-finger pinch zoom for the default camera on a phone (BACKLOG 194; the range and easing: zoom_ctl.js). The Horizon
// camera keeps its own pinch (horizon_input.js): this steps aside whenever active() is false.
//
//   attachPinchZoom({ canvas, ui, touchCtl, active, onPinch, onEnd, win, now })
//
// Safe with today's two-thumb play (joystick on the left, a tap on a foe on the right): two fingers on the world are only
// a CANDIDATE. touch.js keeps both (the joystick, the tap) until the spread really changes (ENGAGE); only then does the
// pinch take over: touch.js lets go of both fingers (touchCtl.release, nothing is tapped on lift) and later moves and
// lifts of that gesture go to the zoom alone. The second finger must land within PAIR_MS of the first, so a held
// joystick plus a tap never becomes a pinch however far apart the thumbs are.

export const PAIR_MS = 250;
export const ENGAGE = 0.1;          // the spread must change by 10% before the pinch takes over
const MIN_D = 20;                   // css px: two fingers closer than this give no zoom

export function attachPinchZoom({ canvas, ui, touchCtl = null, active = () => true, onPinch, onEnd = () => {}, win = window, now = () => performance.now() }) {
  let first = null;                 // { id, t }: the last lone finger that landed on the world
  let cand = null;                  // { d0, d }: two fingers on the world, not yet a pinch
  let on = null;                    // { d }: the pinch, engaged
  const spread = (ts) => Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY);
  // a finger on the game view, not on a HUD element, a window or the map (ui.owns is true for all of those, and off play)
  const onWorld = (t) => {
    if (t.target && t.target !== canvas) return false;
    if (!ui || !ui.hudPoint || !ui.owns) return true;
    const p = ui.hudPoint(t.clientX, t.clientY);
    return !ui.owns(p.x, p.y);
  };
  win.addEventListener('touchstart', (ev) => {
    if (on) { ev.stopPropagation(); ev.preventDefault(); return; }
    const ts = ev.touches;
    if (!active() || !ts) { first = cand = null; return; }
    if (ts.length === 1) { first = onWorld(ts[0]) ? { id: ts[0].identifier, t: now() } : null; cand = null; return; }
    if (ts.length === 2 && first && now() - first.t <= PAIR_MS && [...ts].every(onWorld)) { const d = spread(ts); cand = { d0: d, d }; return; }
    cand = null;
  }, { capture: true, passive: false });
  win.addEventListener('touchmove', (ev) => {
    const ts = ev.touches;
    if (on) {
      ev.stopPropagation(); ev.preventDefault();
      if (!ts || ts.length < 2) return;
      const d = spread(ts);
      if (on.d > MIN_D && d > MIN_D) onPinch(d / on.d);
      on.d = d;
      return;
    }
    if (!cand || !ts || ts.length !== 2 || !active()) return;
    const d = spread(ts);
    if (cand.d0 > MIN_D && d > MIN_D && Math.abs(Math.log(d / cand.d0)) >= Math.log(1 + ENGAGE)) {
      if (touchCtl) touchCtl.release();       // the joystick and the would-be tap stand down
      on = { d: cand.d0 }; cand = null;
      onPinch(d / on.d); on.d = d;
      ev.stopPropagation(); ev.preventDefault();
    }
  }, { capture: true, passive: false });
  const end = (ev) => {
    if (on) { ev.stopPropagation(); ev.preventDefault(); if (!ev.touches || ev.touches.length === 0) { on = null; first = null; onEnd(); } return; }
    if (!ev.touches || ev.touches.length < 2) cand = null;
    if (!ev.touches || ev.touches.length === 0) first = null;
  };
  win.addEventListener('touchend', end, { capture: true, passive: false });
  win.addEventListener('touchcancel', end, { capture: true, passive: false });
  return { get pinching() { return !!on; }, cancel() { on = cand = first = null; } };
}
