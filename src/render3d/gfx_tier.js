// The HD graphics tier (gfxgpu lane, 2026-12-24). Everything here is used only when gfxHD() is on (gfx_flag.js:
// ?gfx=hd or localStorage lr_gfx = 'hd'); with the flag off gfxTier() is null and renderer3d.js takes its old path.
// Pure apart from the browser objects handed in, so Node tests can drive it.
//
//   const hd = gfxTier()                  HD_TIER when the HD flag is on, else null. The one settings object every gfx
//                                         lane reads for its HD budgets (fields below; renderer3d.js also hangs it on
//                                         quality.hd, so code that is handed `quality` can read it there)
//   const drs = createDrs(hd.drs)         dynamic resolution: drs.frame(dtMs, gpuMs, nowMs) each frame, drs.scale
//   const t = createGpuTimer(gl2)         GPU time of the frame's 3D draw (EXT_disjoint_timer_query_webgl2), or null
//   raiseAnisotropy(THREE, cap, want)     every texture uploaded from now on filters at min(cap, want) (HD only)
//   hdNoteSeen(); hdMenuShown(); setHd(on)   the hidden Settings row "HD graphics" (src/ui/menus.js)
//
// Backend: WebGL2 only. The vendored three.js is the r170 WebGL build (src/vendor/three/three.module.min.js); it has no
// WebGPURenderer (that ships as a separate build, three.webgpu.js, not in the repo), and the game's ~36 custom shader
// sites (onBeforeCompile GLSL patches and ShaderMaterials) and the EffectComposer passes would not run under it anyway.
// D:/LQOnline/roadmap/done/gfxgpu.md has the porting list.
//
// Resolution: the canvas already renders at native device px up to 2 per css px on desktop (renderer3d.js sizeGl,
// quality.maxScale), so a 4K screen at 100% or 200% scaling gets 3840x2160. On top of that the HD tier scales the
// render between drs.min and drs.max to keep the frame's GPU time inside the 60 fps budget. The Quality setting's own
// steps (autoquality.js) still run below it (they target 40 fps; the render scale is the lower of the two).

import { gfxHD } from './gfx_flag.js';

export const HD_TIER = Object.freeze({
  name: 'hd',
  backend: 'webgl2',          // the only backend (see above)
  maxPixelRatio: 2,           // gl px per css px at most (today's desktop cap; phones keep 1.5)
  drs: Object.freeze({
    min: 0.7,                 // render scale floor (gl px per capped device px)
    max: 1.0,                 // and ceiling: never above native
    step: 0.05,               // one step; a slow window may jump several at once
    targetMs: 1000 / 60,      // the frame budget the scale holds (60 fps)
    gpuShare: 0.85,           // the share of the budget the 3D draw's GPU time may take (the rest: HUD, compositor)
    winMs: 1000,              // one decision a second at most
    upHoldMs: 6000,           // after a step down, wait this long before trying up (doubles when a step up fails)
  }),
  anisotropy: 16,             // wanted; clamped to the GPU's maximum (renderer.capabilities.getMaxAnisotropy())
  shadow: Object.freeze({
    mapSize: 4096,            // the sun's shadow map, px square (base 2048). Applied by renderer3d.js
    extent: 18,               // m, half the sun shadow camera's side (base 18). NOT applied: renderer3d.js snaps the
                              // shadow camera to 36/2048 m, which stays on the texel grid only while 2 * extent / 2048
                              // is a whole number of texels at mapSize; a lane that widens it must change that snap
    radius: 3,                // PCF soft radius (base 3), for the lights lane
  }),
  lod: Object.freeze({
    reachScale: 1.25,         // multiplier on the scenery cull reach (renderer3d.js reach0: 80 m)
    smallRScale: 1.5,         // multipliers on lod_kit.js LOD_TIER.high smallR / treeR / leafR (horizon camera)
    treeRScale: 1.5,
    leafRScale: 1.5,
    dress: 1,                 // ground dressing share kept (grass, flowers, pebbles): all of it
    farScale: 1.25,           // multiplier on the fog's far end and the camera far plane, for the sky and world lanes
  }),
});

/** The HD tier, or null with the HD flag off. */
export function gfxTier() { return gfxHD() ? HD_TIER : null; }

// ---- dynamic resolution
const GAP_MS = 400;       // a frame longer than this is a hitch (load, hidden tab), not counted
const MIN_FRAMES = 20;
const MAX_HOLD_MS = 60000;
const GRACE_MS = 3000;    // after a load or zone change (shader links and first uploads; measured 2026-12-24: the
                          // first second after Willowmere loaded on the RTX 2060 read 248 ms of GPU p90)
const STEP_GRACE_MS = 500;  // after a resize (a new drawing buffer and post targets)

const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };

/**
 * Dynamic resolution between min and max. It only ever steps down when frames really miss the budget (mean over 105% of
 * it, or the slowest 10% over 150%: two refreshes at 60 Hz). With GPU times (gpuMs per frame, from createGpuTimer) it
 * then reads the 3D draw's own cost: pixels cost about scale^2, so a slow window jumps straight to the scale that fits,
 * a slow frame whose GPU time is inside the budget is the CPU's (no change), and a step down that does not save GPU time
 * (the cost is not in the pixels: geometry, the shadow pass) is undone and not tried again for a minute. A step up is
 * taken after a hold, when frames are fine and the predicted GPU cost still fits. Measured 2026-12-24 on the RTX 2060:
 * the HD field drew at 60 fps at 1.0 with 15 ms of GPU p90 that hardly moved from 1.0 to 0.7, which the first version
 * (GPU budget alone) answered by dropping to 0.7 for nothing. Without a timer it reads the frame interval only.
 */
export function createDrs({ min = 0.7, max = 1, step = 0.05, targetMs = 1000 / 60, gpuShare = 0.85, winMs = 1000, upHoldMs = 6000 } = {}) {
  let scale = max, pinned = null;
  let dts = [], gpus = [], winT = 0, graceUntil = 0, holdUntil = 0, hold = upHoldMs, lastUpAt = -Infinity;
  let last = { mode: null, mean: null, p90: null, gpu90: null };
  let probe = null, noGainUntil = 0;   // the last GPU step down, to check it saved GPU time
  const steps = [];
  const budget = targetMs * gpuShare;
  const SPIKE_K = 5;
  const snap = (s) => Math.max(min, Math.min(max, Math.round(s / step) * step));
  const clear = () => { dts = []; gpus = []; winT = 0; };
  function change(to, now, why) {
    to = +snap(to).toFixed(3);
    if (to === scale) return false;
    if (to < scale) {
      // a step down soon after a step up: that level was too much, try it again only after a longer hold
      if (now - lastUpAt < hold) hold = Math.min(MAX_HOLD_MS, hold * 2);
      holdUntil = now + hold;
    } else lastUpAt = now;
    probe = why === 'gpu' && to < scale ? { from: scale, to, g90: last.gpu90 } : null;
    steps.push({ at: Math.round(now), from: scale, to, why, ...last });
    if (steps.length > 24) steps.shift();
    scale = to; clear(); graceUntil = now + STEP_GRACE_MS;
    return true;
  }
  const drs = {
    get scale() { return pinned != null ? pinned : scale; },
    get dev() { return { scale: drs.scale, pinned, min, max, ...last, holdMs: hold, steps: steps.slice() }; },
    /** a load or a zone change: a short grace, then a fresh window (the scale stays) */
    reset(now) { clear(); graceUntil = now + GRACE_MS; probe = null; noGainUntil = 0; },
    /** drivers and stills: hold one scale (null lets go) */
    pin(s) { pinned = s == null ? null : +Math.max(min, Math.min(max, s)).toFixed(3); clear(); },
    /** one drawn frame: dt the time since the last one, gpu this frame's 3D GPU time (ms) or null. True on a change. */
    frame(dt, gpu, now) {
      if (now < graceUntil || !(dt > 0) || dt > GAP_MS) return false;
      dts.push(dt); winT += dt;
      // a GPU time over SPIKE_K budgets is a one-off (a shader link, a texture upload, a new shadow map), not load
      if (gpu != null && gpu > 0 && gpu < budget * SPIKE_K) gpus.push(gpu);
      if (dts.length < MIN_FRAMES || winT < winMs) return false;
      if (pinned != null) { clear(); return false; }
      const mean = dts.reduce((a, b) => a + b, 0) / dts.length, p90 = q(dts, 0.9);
      const gpuMode = gpus.length >= MIN_FRAMES / 2;
      const g90 = gpuMode ? q(gpus, 0.9) : null;
      last = { mode: gpuMode ? 'gpu' : 'frame', mean: +mean.toFixed(2), p90: +p90.toFixed(2), gpu90: g90 == null ? null : +g90.toFixed(2) };
      clear();
      const miss = mean > targetMs * 1.05 || p90 > targetMs * 1.5;
      const fine = mean < targetMs * 1.04 && p90 < targetMs * 1.35;
      if (gpuMode) {
        if (probe && probe.g90 != null && probe.to === scale) {
          // did the last step down save about what the pixels predict? Less than a third of it: undo it
          const want = probe.g90 * (1 - (probe.to / probe.from) ** 2), got = probe.g90 - g90;
          const p = probe; probe = null;
          if (got < want / 3) { noGainUntil = now + MAX_HOLD_MS; return change(p.from, now, 'nogain'); }
        }
        if (miss && g90 > budget && scale > min && now >= noGainUntil) {
          // cost ~ scale^2: the scale that fits with 5% to spare, at least one step down
          const fit = scale * Math.sqrt((budget * 0.95) / g90);
          return change(Math.min(scale - step, Math.floor(fit / step) * step), now, 'gpu');
        }
        if (scale < max && now >= holdUntil && !miss) {
          const up = scale + step;
          if (g90 * (up / scale) ** 2 < budget * 0.85) return change(up, now, 'gpu');
        }
        return false;
      }
      if (miss && scale > min) return change(scale - step, now, 'frame');
      if (scale < max && now >= holdUntil && fine) return change(scale + step, now, 'frame');
      return false;
    },
  };
  return drs;
}

// ---- GPU timer: the 3D draw's GPU time, read a few frames late (queries are asynchronous)
/** gl: the WebGL2 context. Null when the timer extension is missing (then createDrs reads frame intervals). */
export function createGpuTimer(gl) {
  let ext = null;
  try { ext = gl && gl.getExtension && gl.getExtension('EXT_disjoint_timer_query_webgl2'); } catch { ext = null; }
  if (!ext || typeof gl.createQuery !== 'function') return null;
  const free = [], pending = [];
  let open = null, last = null;
  return {
    begin() {
      if (open || pending.length >= 4) return;
      open = free.pop() || gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, open);
    },
    end() {
      if (!open) return;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      pending.push(open); open = null;
    },
    /** the newest finished time in ms (null if none finished since the last call); a disjoint frame is dropped */
    poll() {
      let got = null;
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
      while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const qy = pending.shift();
        const ns = gl.getQueryParameter(qy, gl.QUERY_RESULT);
        free.push(qy);
        if (!disjoint) got = ns / 1e6;
      }
      if (got != null) last = got;
      return got;
    },
    get last() { return last; },
  };
}

// ---- anisotropic filtering
/**
 * From now on every texture filters at the GPU's maximum anisotropy (want, clamped to cap) when it is uploaded: an
 * accessor on Texture.prototype reads back the higher of its own value and the HD one. Texture's constructor and copy()
 * assign anisotropy with plain `this.anisotropy =`, which goes through the accessor; three.js skips the extension for
 * nearest-filtered and unmipmapped textures itself, so the pixel-art and canvas text textures are unchanged.
 * Called once, at renderer creation (before any texture is uploaded), and only with the HD flag on.
 */
export function raiseAnisotropy(THREE, cap, want) {
  const a = Math.max(1, Math.min(cap || 1, want || 1));
  const P = THREE.Texture.prototype;
  if (a <= 1 || Object.getOwnPropertyDescriptor(P, 'anisotropy')) return a;
  const own = new WeakMap();
  Object.defineProperty(P, 'anisotropy', {
    configurable: true,
    get() { return Math.max(own.has(this) ? own.get(this) : 1, a); },
    set(v) { own.set(this, v); },
  });
  return a;
}

// ---- the hidden Settings row (src/ui/menus.js). Words are drafts for Scott.
const SEEN_KEY = 'lr_gfx_seen';
const ls = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };
/** A visit with ?gfx=hd marks this device, so the Settings row shows from then on (players never see it otherwise). */
export function hdNoteSeen() {
  try { if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('gfx') === 'hd') { const s = ls(); if (s) s.setItem(SEEN_KEY, '1'); } } catch { /* no storage */ }
}
export function hdMenuShown() {
  try { const s = ls(); return !!(s && s.getItem(SEEN_KEY) === '1'); } catch { return false; }
}
/** Settings: On stores lr_gfx = 'hd' and reloads; Off removes it (and ?gfx=hd from the address) and reloads. */
export function setHd(on, loc = typeof location !== 'undefined' ? location : null) {
  const s = ls();
  try { if (s) { if (on) s.setItem('lr_gfx', 'hd'); else s.removeItem('lr_gfx'); } } catch { /* no storage */ }
  if (!loc) return;
  const u = new URL(loc.href);
  if (!on && u.searchParams.get('gfx') === 'hd') { u.searchParams.delete('gfx'); loc.replace(u.toString()); } else loc.reload();
}
