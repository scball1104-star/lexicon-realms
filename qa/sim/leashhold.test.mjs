// leashhold (2026-12-26, BACKLOG 251): src/sim/ai.js combat() returned early while a foe could not act (a Bracket hold, a
// stun, any incap), so its 10 s leash clock (reachTick: "10 s without reaching or being hurt by its target") kept running
// through the hold. When a 10 s Bracket ended, the foe evaded on its first tick, healed to full and dropped threat with
// the hero right beside it, then walked home and re-aggroed (Hollowfang's wolves at Tarn Hollow, verify_duelisttarn2
// Medium 1). The clock now pauses while the foe cannot act, as the stall clock in cannotReach already did (wallowleash).
// Paused, not refreshed: a foe kited before the hold has only what was left, and the distance leash is untouched.
import { assert, eq, duelWorld, addMob, stepN, ofType, castNow } from './_fixtures.mjs';

const at = (e, tx, ty) => { e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; };
const hold = (id, flag, s) => ({ id, name: id, icon: flag, kind: 'debuff', duration: s, eliteDuration: s, flags: [flag], drFamily: null });

/** A brute at tile (mx, 15) on a Scribe's threat list, the Scribe at tile (px, 15). */
function setup(mx, px) {
  const { world: w, p, pid, C } = duelWorld({ cls: 'scribe', level: 20, x: px, y: 15 });
  at(p, px, 15);
  const m = addMob(w, 'brute_5', mx, 15);
  C.combat.addThreat(m, p, 10);
  return { w, p, pid, C, m };
}
const evadeTick = (w, m, ticks) => { let t = -1; stepN(w, ticks, (e, ww) => { if (t < 0 && ofType(e, 'evade', (x) => x.id === m.id).length) t = ww.tick; }); return t; };
const heldBy = (C, m) => C.combat.cannotAct(m);

export const tests = [
  { name: 'leashhold: a foe held 12 s (incap or stun) beside the hero keeps fighting when the hold ends, no evade', fn() {
    for (const flag of ['incap', 'stun']) {
      const { w, p, C, m } = setup(20, 21);
      stepN(w, 5);                                          // it engages, the hero is in reach
      eq(m.ai.mode, 'combat', `${flag}: fighting`);
      C.combat.applyAura(p, m, hold('test_hold', flag, 12), {});
      const t0 = w.tick;
      const ev = evadeTick(w, m, 20 * 16);
      assert(!heldBy(C, m), `${flag}: the hold has ended`);
      eq(ev, -1, `${flag}: no evade (evaded ${ev < 0 ? '-' : (ev - t0) / 20} s after the hold began)`);
      eq(m.ai.mode, 'combat', `${flag}: still fighting`);
      assert(m.threat[p.id] != null, `${flag}: the hero is still on its threat list`);
    }
  } },
  { name: 'leashhold: a real Bracket (10 s) cast by a Scribe standing beside the foe; on release the foe keeps fighting', fn() {
    const { w, p, pid, C, m } = setup(20, 21);
    stepN(w, 5);
    castNow(w, pid, 'scribe_bracket', m.id);
    let held = -1, freed = -1, ev = -1;
    stepN(w, 20 * 16, (e, ww) => {
      if (held < 0 && heldBy(C, m)) held = ww.tick;
      if (held >= 0 && freed < 0 && !heldBy(C, m)) freed = ww.tick;
      if (ev < 0 && ofType(e, 'evade', (x) => x.id === m.id).length) ev = ww.tick;
    });
    assert(held > 0, 'Bracket took hold');
    assert(freed > held, 'and ended');
    assert((freed - held) / 20 >= 9.5, `held about 10 s (${(freed - held) / 20} s)`);
    eq(ev, -1, `no evade (evaded ${ev < 0 ? '-' : (ev - freed) / 20} s after release)`);
    eq(m.ai.mode, 'combat', 'still fighting');
    assert(m.threat[p.id] != null, 'the hero is still on its threat list');
  } },
  { name: 'leashhold: a foe held past its leash distance from home still evades as soon as the hold ends', fn() {
    const { w, p, C, m } = setup(3, 51);
    stepN(w, 2);
    at(m, 50, 15);                                          // 47 tiles (752 px) from its spawn, the leash is 640 px
    C.combat.applyAura(p, m, hold('test_hold', 'incap', 12), {});
    const t0 = w.tick;
    const ev = evadeTick(w, m, 20 * 14);
    assert(ev > 0, 'evaded');
    const s = (ev - t0) / 20;
    assert(s >= 11.9 && s <= 12.2, `on the first tick after the 12 s hold (${s} s)`);
  } },
  { name: 'leashhold: the clock pauses, it does not refill: a foe 9 s into its leash clock, held 12 s with the hero far away, evades about 1 s after release', fn() {
    const { w, p, C, m } = setup(20, 50);                   // 30 tiles (480 px) apart, inside the leash distance
    stepN(w, 2);
    eq(m.ai.mode, 'combat', 'fighting');
    m.ai.reachTick = w.tick - 20 * 9;                       // as if kited for 9 s without reaching or being hurt
    C.combat.applyAura(p, m, hold('test_hold', 'incap', 12), {});
    const t0 = w.tick;
    const ev = evadeTick(w, m, 20 * 16);
    assert(ev > 0, 'evaded');
    const s = (ev - t0) / 20;
    assert(s >= 12 && s <= 13.3, `about 1 s after the 12 s hold (${s} s)`);
  } },
];
