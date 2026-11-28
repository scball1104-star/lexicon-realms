// Automatic 3D quality (speed lane, 2026-11-28): src/render3d/autoquality.js steps down on slow frames, up only on clear
// headroom, and never oscillates; the fixed settings pin a step; the options carry the setting.
import { createAutoQuality, LEVELS, FIXED, TARGET_MS, GRACE_MS } from '../../src/render3d/autoquality.js';
import { DEFAULT_OPTIONS } from '../../src/ui/save.js';

const ok = (c, m) => { if (!c) throw new Error(m); };
// feed `secs` of frames of `ms` each (optionally every `every`th frame `slow` ms instead); returns the clock
function feed(aq, t, secs, ms, { every = 0, slow = 0 } = {}) {
  let i = 0;
  for (const end = t + secs * 1000; t < end; i++) { const d = every && i % every === 0 ? slow : ms; t += d; aq.frame(d, t); }
  return t;
}

export const tests = [
  {
    name: 'the ladder runs in the brief order: scale 1, 0.85, 0.7, then shadows, dressing, reach (then 0.55), post',
    fn() {
      ok(LEVELS[0].scale === 1 && LEVELS[1].scale === 0.85 && LEVELS[2].scale === 0.7, 'render scale first');
      const firstOff = (k) => LEVELS.findIndex((l) => !l[k] || l[k] < 1);
      ok(firstOff('shadows') === 3 && firstOff('dress') === 4 && LEVELS.findIndex((l) => l.lite) === 5 && LEVELS[6].scale === 0.55 && firstOff('post') === 7, 'then shadows, dressing, far reach, 0.55, post');
      ok(LEVELS[0].shadows && LEVELS[0].post && !LEVELS[0].lite && LEVELS[0].dress === 1 && !LEVELS[0].trim && LEVELS[0].prepass, 'High is today\'s look');
      ok(DEFAULT_OPTIONS.quality3d === 'auto' && DEFAULT_OPTIONS.fps === false, 'options default: Quality Auto, no fps readout');
    },
  },
  {
    name: 'a slow GPU steps down to meet 40 fps and stops; a steady 60 never steps',
    fn() {
      const fast = createAutoQuality();
      feed(fast, 0, 60, 16.7);
      ok(fast.level === 0 && fast.dev.steps.length === 0, `60 fps stays High: ${JSON.stringify(fast.dev)}`);
      // frame time falls with the level: 50 ms at High, 40, 33, then 22 ms from Medium on
      const aq = createAutoQuality();
      const cost = [50, 40, 33.3, 22, 22, 22, 22, 22];
      let t = 0;
      for (let i = 0; i < 4000; i++) { const d = cost[aq.level]; t += d; aq.frame(d, t); }
      ok(aq.level === 3, `stops at the first step that meets ${TARGET_MS} ms: level ${aq.level} ${JSON.stringify(aq.dev.steps)}`);
      ok(aq.dev.steps[0].at > GRACE_MS, 'nothing is judged in the grace after load');
    },
  },
  {
    name: 'hysteresis: a step back up that proves slow is not retried in a loop',
    fn() {
      const aq = createAutoQuality();
      // 16.7 ms at level 1 and below (60 fps), 40 ms at High: up from 1 is tempting
      let t = 0, ups = 0, last = aq.level;
      for (let i = 0; i < 60 * 600; i++) {   // ten minutes
        const d = aq.level === 0 ? 40 : 16.7; t += d; aq.frame(d, t);
        if (aq.level < last) ups++;
        last = aq.level;
      }
      ok(aq.level === 1, `settles one step down: ${aq.level}`);
      ok(ups <= 2, `at most two tries back up in ten minutes, then never: ${ups} ${JSON.stringify(aq.dev.steps)}`);
    },
  },
  {
    name: 'a hidden tab or a long load frame is not counted; a zone change opens a fresh window',
    fn() {
      const aq = createAutoQuality();
      let t = feed(aq, 0, 3, 16.7);
      for (let i = 0; i < 20; i++) { t += 2000; aq.frame(2000, t); }
      t = feed(aq, t, 20, 16.7);
      ok(aq.level === 0, 'gaps over 400 ms are dropped');
      aq.reset(t);
      t = feed(aq, t, 2, 60);   // inside the grace: the new zone's first frames
      ok(aq.level === 0, 'the grace after a zone change');
    },
  },
  {
    name: 'fixed settings pin a step and Auto picks up again from there',
    fn() {
      const aq = createAutoQuality({ setting: 'medium' });
      ok(aq.level === FIXED.medium, 'Medium');
      feed(aq, 0, 30, 60);
      ok(aq.level === FIXED.medium, 'a fixed setting never steps');
      aq.set('high'); ok(aq.level === 0, 'High');
      aq.set('low'); ok(aq.level === LEVELS.length - 1, 'Low');
      const msaa = createAutoQuality({ setting: 'low', floor: LEVELS.length - 2 });
      ok(msaa.level === LEVELS.length - 2, 'Low on a canvas with MSAA keeps the post passes (the floor)');
      aq.set('auto');
      feed(aq, 0, 40, 16.7);
      ok(aq.level < LEVELS.length - 1, `Auto climbs from Low on headroom: ${aq.level}`);
    },
  },
];
