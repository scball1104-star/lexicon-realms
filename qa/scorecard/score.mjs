// The scorecard's 1.0 targets and its baseline compare, kept apart from run.mjs so qa/tests/scorecard_compare.test.mjs can
// check them without running a scorecard (pinnedfps lane, BACKLOG 113, 2026-12-12).
//
// Why steps matter (done/intelfps.md): the Auto views read fps at whatever step the game's automatic Quality settled on, so a
// cheaper frame can show as an fps DROP (Intel field 55.8 -> 45.2 was Auto stopping at Medium instead of Low 55%, on a build
// that is faster at every fixed step). So:
//   - every Auto view's fps and p95 target carries `step`, the Auto Quality step it was measured at (aqTier, or
//     "<settled>-><end>" when the step moved inside the measuring window);
//   - field_med and combat_med (perf_probe.py, ?aq=medium) are the same field and combat pinned at Medium, carrying `pinned`;
//     their fps is the clean build-to-build comparison;
//   - compare() flags an Auto-view fps or p95 change only when both runs landed on the same step; otherwise it reports the
//     change under stepChanged (not a regression). A baseline without `step` on its targets (before 2026-12-12) has its step
//     read from its own perf data (aqTier, aqEnd); when neither has one, the number compares as it always did.

export const DESK = ['title', 'town', 'field', 'dungeon', 'combat'];
// pinned views: view name -> { of: the Auto view it pins, aq: the ?aq= setting }; perf_probe.py VIEWS holds the same pair
export const PINNED = { field_med: { of: 'field', aq: 'medium' }, combat_med: { of: 'combat', aq: 'medium' } };

/** the Auto Quality step a perf view entry was measured at: aqTier, or "<aqTier>-><aqEnd>" when it moved while measuring */
export function stepOf(r) {
  if (!r || r.aqTier == null) return null;
  return r.aqEnd != null && r.aqEnd !== r.aqTier ? `${r.aqTier}->${r.aqEnd}` : r.aqTier;
}

const NAME = { rtx: 'RTX', intel: 'Intel' };

// ---- 1.0 targets (docs/roadmap/ROADMAP.md): { id, label, value, target, ok, better[, step | pinned] }
export function targets(sc) {
  const T = [];
  const add = (id, label, value, target, ok, better, extra) => T.push({ id, label, value, target, ok: value == null ? null : ok, better, ...(extra || {}) });
  if (sc.tests) add('tests.fail', `tests failed (${sc.tests.mode})`, sc.tests.fail, '0', sc.tests.fail === 0, 'lower');
  if (sc.builds2) add('builds2.gate', 'builds2 balance gate', sc.builds2.gate, 'pass', sc.builds2.gate === 'pass', 'pass');
  const P = (sc.perf && sc.perf.profiles) || {};
  for (const [prof, e] of Object.entries(P)) {
    for (const [v, r] of Object.entries(e.views || {})) {
      if (!r.ok) { add(`${prof}.${v}.ran`, `${prof} ${v}: view ran`, false, 'ran', false, 'pass'); continue; }
      const auto = { step: stepOf(r) };
      if (prof === 'rtx' && DESK.includes(v)) { add(`${prof}.${v}.fps`, `RTX ${v} fps (1080p)`, r.fps, '60+', r.fps >= 60, 'higher', auto); add(`${prof}.${v}.p95ms`, `RTX ${v} p95 frame ms`, r.p95ms, 'under 20', r.p95ms < 20, 'lower', auto); }
      if (prof === 'intel' && DESK.includes(v)) add(`${prof}.${v}.fps`, `Intel ${v} fps (1080p)`, r.fps, '40+', r.fps >= 40, 'higher', auto);
      if (v === 'phone' && prof !== 'swift') add(`${prof}.phone.fps`, `${NAME[prof]} phone 844x390 fps`, r.fps, '50+', r.fps >= 50, 'higher', auto);
      // pinned views are for comparing builds, not a 1.0 target: info only (ok null), still compared with the baseline
      if (PINNED[v] && NAME[prof]) {
        const pin = { pinned: PINNED[v].aq, step: stepOf(r) };
        add(`${prof}.${v}.fps`, `${NAME[prof]} ${PINNED[v].of} fps at ${PINNED[v].aq} (pinned, 1080p)`, r.fps, 'n/a', null, 'higher', pin);
        add(`${prof}.${v}.p95ms`, `${NAME[prof]} ${PINNED[v].of} p95 frame ms at ${PINNED[v].aq} (pinned)`, r.p95ms, 'n/a', null, 'lower', pin);
      }
      add(`${prof}.${v}.errors`, `${prof} ${v}: console errors`, r.consoleErrors, '0', r.consoleErrors === 0, 'lower');
    }
  }
  const first = Object.values(P).map((e) => e.views && e.views.title).find((r) => r && r.ok);
  if (first) {
    add('load.gzipMB', 'first load MB (title, gzip estimate)', first.gzipEstMB, 'under 8', first.gzipEstMB < 8, 'lower');
    add('load.rawMB', 'first load MB (title, raw local)', first.transferMB, 'n/a', null, 'lower');
    add('load.requests', 'first load requests (title)', first.requests, 'n/a', null, 'lower');
  }
  return T;
}

// the step a target was measured at: its own `step`, else (an older scorecard) the step its perf entry recorded
function stepFor(sc, t) {
  if (t.step !== undefined) return t.step;
  const m = /^(\w+)\.(\w+)\.(fps|p95ms)$/.exec(t.id);
  const r = m && sc.perf && sc.perf.profiles && sc.perf.profiles[m[1]] && sc.perf.profiles[m[1]].views && sc.perf.profiles[m[1]].views[m[2]];
  return r ? stepOf(r) : null;
}

/** compare: every target with a number that moved the wrong way past its noise allowance.
 *  Returns { worse: [{ id, label, base, now, why }], stepChanged: [{ id, label, base, now, baseStep, nowStep, why }] }.
 *  An fps or p95 target of an Auto view whose step differs between the two runs goes to stepChanged, never to worse,
 *  whichever way it moved (a step change explains the number; the pinned views carry the build comparison). */
export function compare(base, cur) {
  const B = Object.fromEntries((base.targets || []).map((t) => [t.id, t])), worse = [], stepChanged = [];
  for (const t of cur.targets || []) {
    const b = B[t.id];
    if (!b || b.value == null) continue;
    let bad = false, why = '';
    if (t.better === 'pass') { bad = b.value === 'pass' || b.value === true ? !(t.value === 'pass' || t.value === true) : false; why = `${b.value} -> ${t.value}`; }
    else if (t.value == null) { bad = true; why = `${b.value} -> no value`; }
    else if (t.better === 'higher') {
      const allow = /fps/.test(t.id) ? 2 : 0;          // plan: no view drops more than 2 fps
      bad = t.value < b.value - allow; why = `${b.value} -> ${t.value}`;
    } else if (t.better === 'lower') {
      const allow = /p95ms/.test(t.id) ? Math.max(2, b.value * 0.1) : /MB/.test(t.id) ? 0.1 : 0;
      bad = t.value > b.value + allow; why = `${b.value} -> ${t.value}`;
    }
    if (/\.(fps|p95ms)$/.test(t.id) && t.value != null && !t.pinned) {
      const bs = stepFor(base, b), cs = stepFor(cur, t);
      if (bs != null && cs != null && bs !== cs) {
        if (b.value !== t.value) stepChanged.push({ id: t.id, label: t.label, base: b.value, now: t.value, baseStep: bs, nowStep: cs, why: `step changed: ${b.value} at ${bs} -> ${t.value} at ${cs}` });
        continue;
      }
      if (bad) why += bs != null && cs != null ? ` (same step, ${cs})` : ' (step unknown)';
    }
    if (bad) worse.push({ id: t.id, label: t.label, base: b.value, now: t.value, why });
  }
  return { worse, stepChanged };
}
