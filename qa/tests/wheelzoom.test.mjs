// BACKLOG 194: the wheel (and a pinch) zooms the default camera, smoothly, in the range the + and - keys reach
// (src/input/zoom_ctl.js, src/input/pinch_zoom.js, src/ui/help.js).
import { assert, eq } from './_helpers.mjs';
import { createZoomCtl, LEVELS, MIN, MAX, LEAD, nextLevel, wheelPx } from '../../src/input/zoom_ctl.js';
import { attachPinchZoom, PAIR_MS } from '../../src/input/pinch_zoom.js';
import { layoutFor } from '../../src/render/camera.js';
import fs from 'node:fs';

const settle = (z, s = 2, dt = 1 / 60) => { for (let t = 0; t < s; t += dt) z.frame(dt); return z.zoom; };
const notch = (dy) => ({ deltaY: dy, deltaMode: 0 });

/** A fake window and canvas for the pinch: dispatch(type, [[id, x, y, onCanvas]]). */
function pinchRig({ owns = () => false, active = () => true } = {}) {
  const L = {}, canvas = { id: 'canvas' }, other = { id: 'hud' };
  const win = { addEventListener: (t, f) => { (L[t] = L[t] || []).push(f); } };
  let t = 0, released = 0, stopped = 0;
  const ratios = [];
  const h = attachPinchZoom({ canvas, ui: { hudPoint: (x, y) => ({ x, y }), owns }, touchCtl: { release: () => released++ }, active,
    onPinch: (r) => ratios.push(r), win, now: () => t });
  const fire = (type, pts) => {
    const touches = pts.map(([id, x, y, on = true]) => ({ identifier: id, clientX: x, clientY: y, target: on ? canvas : other }));
    const ev = { type, touches, stopPropagation: () => stopped++, preventDefault: () => {} };
    for (const f of L[type] || []) f(ev);
  };
  return { h, fire, ratios, at: (ms) => { t = ms; }, get released() { return released; }, get stopped() { return stopped; } };
}

export const tests = [
  {
    name: 'wheelzoom keys: + and - move in the same three steps as before, now eased, never past either end',
    fn() {
      const z = createZoomCtl({ zoom: 1 });
      z.step(1); eq(z.target, 1.5, 'one step in'); z.step(1); eq(z.target, 2, 'two'); z.step(1); eq(z.target, 2, 'stops at the near end');
      z.step(-1); z.step(-1); z.step(-1); eq(z.target, 1, 'back out, stops at the far end');
      const z2 = createZoomCtl({ zoom: 1 }); z2.step(1);
      let last = z2.zoom, steps = 0;
      for (let i = 0; i < 120; i++) { const v = z2.frame(1 / 60); assert(v >= last - 1e-9 && v <= 1.5, `eases in one direction, never overshoots (${v})`); if (v !== last) steps++; last = v; }
      eq(z2.zoom, 1.5, 'lands exactly on the step'); assert(steps > 5, `eased over several frames, not a jump (${steps})`);
      eq(nextLevel(1.2, 1), 1.5, 'from between steps, + goes to the next step'); eq(nextLevel(1.2, -1), 1, '- to the one below');
      eq(JSON.stringify(LEVELS), '[1,1.5,2]', 'the same three steps as the old ZOOMS');
    },
  },
  {
    name: 'wheelzoom 3D wheel: smooth, inside 1x to 2x, wheel up zooms in; deltaMode lines and pages are scaled',
    fn() {
      const z = createZoomCtl({ zoom: 1 });
      z.wheel(notch(-100), 0); settle(z);
      assert(z.zoom > 1 && z.zoom < 1.5, `one notch in is a part step (${z.zoom})`);
      for (let i = 0; i < 200; i++) { z.wheel(notch(-100), i); z.frame(1 / 60); }
      settle(z); eq(z.zoom, MAX, 'many notches in: stops at 2x, the + key\'s nearest');
      for (let i = 0; i < 200; i++) { z.wheel(notch(100), i); z.frame(1 / 60); }
      settle(z); eq(z.zoom, MIN, 'many notches out: stops at 1x, the - key\'s farthest');
      eq(wheelPx({ deltaY: 3, deltaMode: 1 }), 99, 'lines'); eq(wheelPx({ deltaY: 1, deltaMode: 2 }), 600, 'pages');
    },
  },
  {
    name: 'wheelzoom trackpad: a burst of small deltas or one huge one cannot race ahead of the screen',
    fn() {
      const z = createZoomCtl({ zoom: 1 });
      for (let i = 0; i < 500; i++) z.wheel(notch(-4), i / 1000);          // 500 tiny events inside one frame
      assert(Math.log2(z.target / z.zoom) <= LEAD + 1e-9, `target leads by at most LEAD (${z.target})`);
      const z2 = createZoomCtl({ zoom: 1 });
      z2.wheel(notch(-100000), 0);
      assert(z2.target < 1.25, `one wild event counts as a capped one (${z2.target})`);
      const z3 = createZoomCtl({ zoom: 1.5 });
      z3.wheel({ deltaY: NaN }, 0); z3.wheel({}, 0); eq(z3.target, 1.5, 'empty or broken events change nothing');
    },
  },
  {
    name: 'wheelzoom 2D wheel: a notch moves one step, a trackpad\'s small deltas add up to one, never two steps ahead',
    fn() {
      const z = createZoomCtl({ zoom: 1 });
      z.wheel(notch(-100), 0, { steps: true }); eq(z.target, 1.5, 'a notch: one step');
      z.wheel(notch(-100), 0.05, { steps: true }); eq(z.target, 1.5, 'a second notch before the first lands waits');
      settle(z); z.wheel(notch(-100), 1, { steps: true }); eq(z.target, 2, 'once landed, the next notch steps on');
      const t = createZoomCtl({ zoom: 2 });
      for (let i = 0; i < 10; i++) t.wheel(notch(5), 0.01 * i, { steps: true });
      eq(t.target, 2, '50 px of trackpad: not yet');
      t.wheel(notch(15), 0.11, { steps: true }); eq(t.target, 1.5, 'the sum reaches a step');
      const s = createZoomCtl({ zoom: 1 }); s.wheel(notch(-100), 0); s.snap(); assert(LEVELS.includes(s.target), '2D snaps a smooth target to a step');
    },
  },
  {
    name: 'wheelzoom 2D picture: the 2D view is frozen, so it lands on its three steps at once with the old whole-number scale',
    fn() {
      for (const l of LEVELS) { const L = layoutFor(1920, 1080, l); assert(Number.isInteger(L.ws), `whole scale at ${l} (${L.ws})`); }
      eq(layoutFor(1920, 1080, 1.5).ws, 5, '1080p at 1.5x is still 5x, as the client test pins');
      const src = fs.readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
      assert(/renderer\.is3d \? zoomCtl\.frame\([^)]*\)[^:]*: zoomCtl\.jump\(\)/.test(src), '2D shows the target step at once, no easing');
      const z = createZoomCtl({ zoom: 1 }); const seen = [];
      for (let i = 0; i < 4; i++) { z.wheel(notch(-100), i, { steps: true }); z.snap(); seen.push(z.jump()); }
      eq(seen.join(','), '1.5,2,2,2', 'in 2D the wheel steps 1 to 1.5 to 2 and stops at 2 (verify_int94 bug)');
      for (let i = 0; i < 3; i++) { z.wheel(notch(100), 10 + i, { steps: true }); z.snap(); z.jump(); }
      eq(z.zoom, 1, 'and the wheel steps back down to 1');
    },
  },
  {
    name: 'wheelzoom pinch: two fingers on the world that land together and spread zoom; thumb play is left alone',
    fn() {
      const r = pinchRig();
      r.at(0); r.fire('touchstart', [[1, 100, 200]]);
      r.at(80); r.fire('touchstart', [[1, 100, 200], [2, 300, 200]]);
      r.fire('touchmove', [[1, 100, 200], [2, 305, 200]]);
      eq(r.ratios.length, 0, 'a small wobble is not a pinch'); eq(r.released, 0, 'the joystick and tap are untouched');
      r.fire('touchmove', [[1, 90, 200], [2, 340, 200]]);
      assert(r.ratios.length === 1 && r.ratios[0] > 1.2, `spread: zoom in (${r.ratios})`); eq(r.released, 1, 'touch.js let go of both fingers');
      r.fire('touchmove', [[1, 120, 200], [2, 300, 200]]); assert(r.ratios[1] < 1, 'pinch in: zoom out');
      r.fire('touchend', [[1, 120, 200]]); assert(r.h.pinching, 'one finger still down: still the pinch');
      r.fire('touchend', []); assert(!r.h.pinching, 'both up: done');
      // joystick held, then a tap far away: never a pinch
      const j = pinchRig();
      j.at(0); j.fire('touchstart', [[1, 100, 300]]);
      j.at(PAIR_MS + 200); j.fire('touchstart', [[1, 100, 300], [2, 500, 150]]);
      j.fire('touchmove', [[1, 60, 330], [2, 500, 150]]);
      eq(j.ratios.length + j.released + j.stopped, 0, 'a held thumb plus a later tap stays thumb play');
      // a finger on the HUD, or the Horizon camera on (active false): nothing
      const hud = pinchRig({ owns: (x) => x > 250 });
      hud.at(0); hud.fire('touchstart', [[1, 100, 200]]); hud.at(50); hud.fire('touchstart', [[1, 100, 200], [2, 300, 200]]);
      hud.fire('touchmove', [[1, 50, 200], [2, 400, 200]]); eq(hud.ratios.length, 0, 'one finger on the HUD');
      const off = pinchRig({ active: () => false });
      off.at(0); off.fire('touchstart', [[1, 100, 200]]); off.at(50); off.fire('touchstart', [[1, 100, 200], [2, 300, 200]]);
      off.fire('touchmove', [[1, 50, 200], [2, 400, 200]]); eq(off.ratios.length, 0, 'inactive');
    },
  },
  {
    name: 'wheelzoom wiring: the wheel goes to the map, chat and scroll lists first; Horizon, talk, boss and photo keep their camera; Help says it',
    fn() {
      const ui = fs.readFileSync(new URL('../../src/ui/ui.js', import.meta.url), 'utf8');
      const w = ui.slice(ui.indexOf('const onWheel'), ui.indexOf("window.addEventListener('wheel', onWheel"));
      const at = (s) => { const i = w.indexOf(s); assert(i >= 0, `onWheel has ${s}`); return i; };
      assert(at('overlayEv(ev)') < at('mapMove.wheel') && at('mapMove.wheel') < at("'chat'") && at("'chat'") < at('o.scroll') && at('o.scroll') < at('hooks.wheelZoom'), 'order: overlays, map, chat, scroll lists, then the world');
      assert(/st\.mode === 'game' && !r && ev\.target === canvas && hooks\.wheelZoom/.test(w), 'zooms only in play, over the world');
      const main = fs.readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
      assert(/const zoomFree = \(\) => !view\.cam && !view\.talk && !\(view\.bossCam && view\.bossCam\.k > 0\) && !view\.photo;/.test(main), 'special cameras untouched');
      assert(!/saveOptions|setOption\('zoom'/.test(main.slice(main.indexOf('function wheelZoom'), main.indexOf('function wheelZoom') + 300)), 'the wheel saves nothing (the keys never did)');
      const help = fs.readFileSync(new URL('../../src/ui/help.js', import.meta.url), 'utf8');
      assert(help.includes("['Smooth zoom', 'Wheel over the world', 'Pinch the world']"), 'Help row');
    },
  },
];
