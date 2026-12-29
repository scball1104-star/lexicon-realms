// HD graphics tier (gfxgpu lane, 2026-12-24): src/render3d/gfx_tier.js. The flag is off unless ?gfx=hd or
// localStorage lr_gfx = 'hd'; the tier object's budgets; dynamic resolution stays between 0.7 and 1.0, jumps to the
// scale that fits on slow GPU windows, steps up only with room, and does not oscillate; the anisotropy accessor; the
// renderer and the Settings row are wired only behind the flag.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gfxHD } from '../../src/render3d/gfx_flag.js';
import { HD_TIER, gfxTier, createDrs, raiseAnisotropy, hdMenuShown, hdNoteSeen, setHd } from '../../src/render3d/gfx_tier.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ok = (c, m) => { if (!c) throw new Error(m); };
const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
function withGlobals(search, ls, fn) {
  const had = { location: Object.getOwnPropertyDescriptor(globalThis, 'location'), localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage') };
  Object.defineProperty(globalThis, 'location', { value: { search, href: 'http://127.0.0.1/index.html' + search, reload() { this.reloaded = true; }, replace(u) { this.replaced = u; } }, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });
  try { return fn(globalThis.location); } finally {
    for (const k of ['location', 'localStorage']) { if (had[k]) Object.defineProperty(globalThis, k, had[k]); else delete globalThis[k]; }
  }
}
// feed frames: dt each, gpu ms each (null: no timer); returns the clock
function feed(drs, t, secs, dt, gpu) { for (const end = t + secs * 1000; t < end;) { t += dt; drs.frame(dt, typeof gpu === 'function' ? gpu() : gpu, t); } return t; }

export const tests = [
  {
    name: 'gfxgpu: the HD flag is off by default and gfxTier() is null; ?gfx=hd or lr_gfx=hd turns it on',
    fn() {
      ok(gfxHD() === false && gfxTier() === null, 'off in Node with no location or storage');
      withGlobals('', store(), () => ok(gfxHD() === false && gfxTier() === null, 'off with an empty address and storage'));
      withGlobals('?gfx=hd', store(), () => ok(gfxHD() && gfxTier() === HD_TIER, 'on with ?gfx=hd'));
      const s = store(); s.setItem('lr_gfx', 'hd');
      withGlobals('?r=3d', s, () => ok(gfxHD() && gfxTier() === HD_TIER, 'on with lr_gfx = hd'));
    },
  },
  {
    name: 'gfxgpu: the tier object holds the budgets the other gfx lanes read, frozen',
    fn() {
      ok(Object.isFrozen(HD_TIER) && Object.isFrozen(HD_TIER.drs) && Object.isFrozen(HD_TIER.shadow) && Object.isFrozen(HD_TIER.lod), 'frozen');
      ok(HD_TIER.backend === 'webgl2' && HD_TIER.maxPixelRatio === 2, 'WebGL2, native up to 2 px per css px');
      ok(HD_TIER.drs.min === 0.7 && HD_TIER.drs.max === 1 && Math.abs(HD_TIER.drs.targetMs - 16.667) < 0.01, 'dynamic resolution 0.7 to 1.0 at 60 fps');
      ok(HD_TIER.anisotropy === 16 && HD_TIER.shadow.mapSize === 4096 && HD_TIER.shadow.extent === 18, 'anisotropy 16, shadow 4096 over the base 18 m');
      for (const k of ['reachScale', 'smallRScale', 'treeRScale', 'leafRScale', 'dress', 'farScale']) ok(HD_TIER.lod[k] >= 1, `lod.${k} is a budget at or above base`);
    },
  },
  {
    name: 'gfxgpu: dynamic resolution holds a fast GPU at 1.0 and jumps a slow one to the scale that fits',
    fn() {
      const d = createDrs(HD_TIER.drs);
      let t = feed(d, 0, 5, 16.7, 9);
      ok(d.scale === 1, `fast GPU stays at 1.0 (${d.scale})`);
      // 22 ms of GPU at 1.0 and frames to match: the 14.2 ms budget fits at about sqrt(13.5 / 22) = 0.78 -> 0.75
      t = feed(d, t, 1.5, 22, 22);
      ok(d.scale === 0.75, `one jump to 0.75 (${d.scale})`);
      // the cost scales with the pixels (pixel-bound GPU): holds there, never below 0.7
      t = feed(d, t, 3, 16.7, () => 22 * d.scale ** 2);
      ok(d.scale === 0.75, `holds 0.75 (${d.scale})`);
      t = feed(d, t, 3, 33, () => 100 * d.scale ** 2);
      ok(d.scale === 0.7, `floor 0.7 (${d.scale})`);
      t = feed(d, t, 3, 33, () => 100 * d.scale ** 2);
      ok(d.scale === 0.7 && d.dev.steps.every((s) => s.to >= 0.7 && s.to <= 1), 'never outside 0.7..1.0');
    },
  },
  {
    name: 'gfxgpu: dynamic resolution keeps 1.0 while frames hold 60 fps, even over the GPU budget (RTX 2060 HD field, 2026-12-24)',
    fn() {
      const d = createDrs(HD_TIER.drs);
      // measured: mean 16.67 ms, p90 21 ms (headless pacing), GPU p90 15.3 ms over the 14.2 ms budget
      let i = 0;
      feed(d, 0, 20, 16.67, () => (i++ % 10 === 0 ? 15.3 : 14.6));
      ok(d.scale === 1 && d.dev.steps.length === 0, `no step while frames are fine (${d.scale})`);
      // slow frames whose GPU time is inside the budget are the CPU's: no change either
      const c = createDrs(HD_TIER.drs);
      feed(c, 0, 10, 25, 8);
      ok(c.scale === 1, `CPU-bound frames keep the scale (${c.scale})`);
    },
  },
  {
    name: 'gfxgpu: a step down that saves no GPU time (geometry or shadow bound) is undone and not retried for a minute',
    fn() {
      const d = createDrs(HD_TIER.drs);
      let t = feed(d, 0, 1.5, 22, 20);                 // slow frames, 20 ms of GPU that does not scale with pixels
      const s1 = d.scale;
      ok(s1 < 1, `first it steps down (${s1})`);
      t = feed(d, t, 1.6, 22, 20);
      ok(d.scale === 1 && d.dev.steps.at(-1).why === 'nogain', `undone (${d.scale}, ${d.dev.steps.at(-1).why})`);
      t = feed(d, t, 30, 22, 20);
      ok(d.scale === 1, `not retried within the minute (${d.scale})`);
    },
  },
  {
    name: 'gfxgpu: dynamic resolution steps up only with room and after the hold, and a failed step up doubles the hold',
    fn() {
      const d = createDrs(HD_TIER.drs);
      const cost = (k) => () => k * d.scale ** 2;   // a pixel-bound GPU: k ms at 1.0
      let t = feed(d, 0, 1.5, 30, cost(20));
      const low = d.scale;
      ok(low === 0.8, `stepped down to 0.8 (${low})`);
      // light load right after: no step up inside the 6 s hold
      t = feed(d, t, 4, 16.7, cost(5));
      ok(d.scale === low, 'held after a step down');
      t = feed(d, t, 4, 16.7, cost(5));
      ok(d.scale > low, 'steps up once the hold is over and there is room');
      // 12 ms at 1.0: under the budget at 1.0, so it climbs to 1.0; 13.5 ms at 1.0: it stops where 15% spare runs out
      const d2 = createDrs(HD_TIER.drs);
      let t2 = feed(d2, 0, 1.5, 30, () => 20 * d2.scale ** 2);
      t2 = feed(d2, t2, 40, 16.7, () => 13.5 * d2.scale ** 2);
      ok(d2.scale < 1 && d2.scale >= 0.9, `no climb past the room (${d2.scale})`);
      // oscillation guard (frame mode, no timer): an up that fails soon after doubles the hold
      const d3 = createDrs(HD_TIER.drs);
      let t3 = feed(d3, 0, 1.5, 33.3, null);
      ok(d3.scale === 0.95, `frame mode steps one at a time (${d3.scale})`);
      t3 = feed(d3, t3, 7, 16.7, null);
      ok(d3.scale === 1, 'frame mode steps up after the hold');
      t3 = feed(d3, t3, 1.5, 33.3, null);
      ok(d3.scale === 0.95 && d3.dev.holdMs === 12000, `failed up doubles the hold (${d3.dev.holdMs})`);
    },
  },
  {
    name: 'gfxgpu: a one-off GPU spike (shader link, upload) after the grace does not drop the scale',
    fn() {
      const d = createDrs(HD_TIER.drs);
      d.reset(0);
      let i = 0;
      const t = feed(d, 0, 6, 16.7, () => (i++ % 4 === 0 ? 250 : 8));   // a quarter of the frames read 250 ms: dropped
      ok(d.scale === 1, `spikes ignored (${d.scale})`);
      ok(t > 3000, 'past the grace');
    },
  },
  {
    name: 'gfxgpu: pin holds a scale for stills; hitches and grace frames are not counted',
    fn() {
      const d = createDrs(HD_TIER.drs);
      d.pin(0.8);
      let t = feed(d, 0, 3, 40, 40);
      ok(d.scale === 0.8, 'pinned');
      d.pin(null);
      d.reset(t);
      t = feed(d, t, 2.9, 40, 40);
      ok(d.scale === 1, 'grace after a reset');
      t = feed(d, t, 3, 500, 40);
      ok(d.scale === 1, 'hitches over 400 ms are not counted');
    },
  },
  {
    name: 'gfxgpu: the anisotropy accessor raises every texture to the HD value, keeps higher ones, and clamps to the GPU',
    fn() {
      class Texture { constructor(a = 1) { this.anisotropy = a; } copy(s) { this.anisotropy = s.anisotropy; return this; } }
      const T = { Texture };
      const before = new Texture(4);
      ok(raiseAnisotropy(T, 1, 16) === 1 && !Object.getOwnPropertyDescriptor(Texture.prototype, 'anisotropy'), 'a GPU without the extension: nothing changes');
      ok(raiseAnisotropy(T, 8, 16) === 8, 'clamped to the GPU maximum');
      const a = new Texture(), b = new Texture(4), c = new Texture(32);
      ok(a.anisotropy === 8 && b.anisotropy === 8 && c.anisotropy === 32, `raised (${a.anisotropy} ${b.anisotropy} ${c.anisotropy})`);
      b.anisotropy = 2; ok(b.anisotropy === 8, 'a later lower assignment still reads the HD value');
      ok(new Texture().copy(c).anisotropy === 32, 'copy keeps the higher value');
      ok(before.anisotropy === 4, 'a texture made before the call keeps its own value');
      ok(raiseAnisotropy(T, 16, 16) === 16 && new Texture().anisotropy === 8, 'a second call does not stack');
    },
  },
  {
    name: 'gfxgpu: the Settings row shows only after a ?gfx=hd visit; On stores lr_gfx and reloads, Off clears it',
    fn() {
      const s = store();
      withGlobals('', s, () => { hdNoteSeen(); ok(!hdMenuShown(), 'hidden without a ?gfx=hd visit'); });
      withGlobals('?r=3d&gfx=hd', s, () => { hdNoteSeen(); ok(hdMenuShown(), 'shown after one'); });
      withGlobals('', s, (loc) => { ok(hdMenuShown(), 'still shown on a later visit'); setHd(true, loc); ok(s.getItem('lr_gfx') === 'hd' && loc.reloaded, 'On: stored and reloaded'); });
      withGlobals('?gfx=hd&r=3d', s, (loc) => { setHd(false, loc); ok(s.getItem('lr_gfx') === null && /r=3d/.test(loc.replaced) && !/gfx=/.test(loc.replaced), 'Off: cleared, ?gfx=hd taken off the address'); });
    },
  },
  {
    name: 'gfxgpu wiring: every HD change in the renderer and Settings sits behind the flag',
    fn() {
      const r = read('src/render3d/renderer3d.js');
      ok(/const hd = gfxTier\(\);/.test(r), 'the renderer asks gfxTier() once');
      ok(/if \(hd\) \{\s*drs = createDrs\(hd\.drs\);\s*if \(q\.has\('drs'\)\) drs\.pin\([^\n]*\n\s*gpuT = createGpuTimer/.test(r), 'dynamic resolution, its ?drs pin and the timer only with the flag');
      ok(/sun\.shadow\.mapSize\.set\(hd \? hd\.shadow\.mapSize : 2048, hd \? hd\.shadow\.mapSize : 2048\)/.test(r), 'base shadow map 2048 with the flag off');
      ok(/\(drs \? Math\.min\(aq\.knobs\.scale, drs\.scale\) : aq\.knobs\.scale\)/.test(r), 'render scale: base without drs');
      ok(/if \(gpuT\) gpuT\.begin\(\);/.test(r) && /if \(gpuT\) gpuT\.end\(\);/.test(r), 'the timer only with the flag');
      // gfxwebgpu (2026-12-26): the WebGPU path is the r188 one behind ?gfx=hd&gpu=webgpu (src/render3d/gpu/); the r170
      // build has none, so the renderer only asks whether the mapped three.js has it (qa/tests/gfxwebgpu.test.mjs)
      ok(!/new THREE\.WebGPURenderer/.test(r) && /const GPU = THREE\.WebGPURenderer \? await import\('\.\/gpu\/gpu_boot\.js'\)/.test(r), 'no WebGPU renderer made here: only behind the gfxwebgpu sub-flag');
      const m = read('src/ui/menus.js');
      ok(/if \(!touch && hdMenuShown\(\)\) choice\(/.test(m), 'the Settings row is hidden unless seen, and never on a phone');
      ok(read('src/render3d/gfx_flag.js').includes("localStorage.getItem('lr_gfx') === 'hd'"), 'the shared flag file');
    },
  },
];
