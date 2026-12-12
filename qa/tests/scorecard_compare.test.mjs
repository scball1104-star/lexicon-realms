// Scorecard baseline compare (qa/scorecard/score.mjs, pinnedfps lane, BACKLOG 113): an Auto view's fps or p95 change is a
// regression only when both runs settled on the same Auto Quality step; otherwise it is "step changed". Pinned views
// (field_med, combat_med at ?aq=medium) always compare. Baselines written before the step field still compare.
import { assert, eq } from './_helpers.mjs';
import { targets, compare, stepOf, PINNED } from '../scorecard/score.mjs';

const view = (fps, tier, extra) => ({ ok: true, fps, p95ms: 20, consoleErrors: 0, aqTier: tier, aqEnd: tier, aqSetting: 'auto', ...(extra || {}) });
const sc = (intel, rtx) => { const s = { perf: { profiles: { intel: { views: intel }, ...(rtx ? { rtx: { views: rtx } } : {}) } } }; s.targets = targets(s); return s; };
const ids = (xs) => xs.map((x) => x.id).sort();

export const tests = [
  { name: 'scorecard: Auto views carry their step, pinned views are info targets with pinned + step', fn() {
    const s = sc({ field: view(45.2, 'Medium-'), field_med: view(46, 'Medium', { aqSetting: 'medium' }) }, { combat_med: view(60, 'Medium', { aqSetting: 'medium' }) });
    const T = Object.fromEntries(s.targets.map((t) => [t.id, t]));
    eq(T['intel.field.fps'].step, 'Medium-', 'auto step recorded');
    eq(T['intel.field_med.fps'].pinned, 'medium', 'pinned setting recorded');
    eq(T['intel.field_med.fps'].ok, null, 'pinned fps is info, not a 1.0 target');
    eq(T['rtx.combat_med.fps'].label, 'RTX combat fps at medium (pinned, 1080p)', 'label');
    assert(T['rtx.combat_med.p95ms'] && T['intel.field_med.errors'], 'pinned p95 and errors targets exist');
    eq(stepOf({ aqTier: 'Medium', aqEnd: 'Low+' }), 'Medium->Low+', 'a step that moved while measuring is its own step');
    eq(Object.keys(PINNED).sort().join(), 'combat_med,field_med', 'the two pinned views');
  } },
  { name: 'scorecard: same step, fps drop past 2 is a regression; small drop is not', fn() {
    const a = sc({ field: view(50, 'Medium') }), b = sc({ field: view(45, 'Medium') }), c = sc({ field: view(48.5, 'Medium') });
    const r = compare(a, b);
    eq(ids(r.worse).join(), 'intel.field.fps', 'flagged');
    assert(/same step, Medium/.test(r.worse[0].why), r.worse[0].why);
    eq(r.stepChanged.length, 0, 'no step change');
    eq(compare(a, c).worse.length, 0, 'within the 2 fps allowance');
  } },
  { name: 'scorecard: different step is "step changed", never a regression (the intelfps case)', fn() {
    const a = sc({ field: view(55.8, 'Low 55%') }), b = sc({ field: view(45.2, 'Medium') });
    const r = compare(a, b);
    eq(r.worse.length, 0, 'not a regression');
    eq(ids(r.stepChanged).join(), 'intel.field.fps', 'reported as step changed');
    eq(r.stepChanged[0].baseStep, 'Low 55%', 'base step'); eq(r.stepChanged[0].nowStep, 'Medium', 'now step');
    assert(/^step changed: 55.8 at Low 55% -> 45.2 at Medium$/.test(r.stepChanged[0].why), r.stepChanged[0].why);
    const moved = compare(sc({ field: view(50, 'Medium') }), sc({ field: view(40, 'Medium', { aqEnd: 'Low+' }) }));
    eq(moved.worse.length, 0, 'a step that moved inside the window is a different step');
    eq(moved.stepChanged.length, 1, 'and is reported');
  } },
  { name: 'scorecard: pinned views compare whatever Auto did; console errors still compare', fn() {
    const a = sc({ field: view(55.8, 'Low 55%'), field_med: view(46, 'Medium', { aqSetting: 'medium' }) });
    const b = sc({ field: view(45.2, 'Medium', { consoleErrors: 2 }), field_med: view(41, 'Medium', { aqSetting: 'medium' }) });
    const r = compare(a, b);
    eq(ids(r.worse).join(), 'intel.field.errors,intel.field_med.fps', 'pinned fps drop and new errors flagged');
    eq(ids(r.stepChanged).join(), 'intel.field.fps', 'auto fps only step changed');
  } },
  { name: 'scorecard: an old baseline without step fields compares without crashing', fn() {
    // before 2026-12-12: targets had no step; perf entries had aqTier/aqEnd from 2026-11-30, none before that
    const old = { targets: [{ id: 'intel.field.fps', value: 55.8, better: 'higher' }, { id: 'rtx.field.p95ms', value: 16.8, better: 'lower' }, { id: 'intel.combat.fps', value: 50, better: 'higher' }],
      perf: { profiles: { intel: { views: { field: { ok: true, fps: 55.8, aqTier: 'Low 55%', aqEnd: 'Low 55%' }, combat: { ok: true, fps: 50 } } } } } };
    const cur = sc({ field: view(45.2, 'Medium'), combat: view(44, 'Medium'), field_med: view(46, 'Medium', { aqSetting: 'medium' }) }, { field: view(60, 'High', { p95ms: 30 }) });
    const r = compare(old, cur);
    eq(ids(r.stepChanged).join(), 'intel.field.fps', 'step read from the old perf data');
    eq(ids(r.worse).join(), 'intel.combat.fps,rtx.field.p95ms', 'no step on either side: compared as before');
    assert(r.worse.every((x) => /step unknown/.test(x.why)), 'and says the step was unknown');
    eq(compare({}, cur).worse.length, 0, 'an empty baseline is no regressions');
    eq(compare({ targets: [] }, { targets: [] }).stepChanged.length, 0, 'empty both');
  } },
];
