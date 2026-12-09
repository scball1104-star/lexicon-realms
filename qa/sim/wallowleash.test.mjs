// wallowleash (2026-12-09, backlog 82): src/sim/ai.js cannotReach evades a chasing foe that has not moved for 3 s, and it
// counted ticks the foe never chased in: its own cast, a blow's wind-up, a stun. Mother Mudge (Rootcellar) held by a
// trap out of melee reach, then standing in her 3 s Wallow, evaded the tick the cast ended; the Long Watch Sentinel did
// the same after two casts and Odo's 2 s chime stun (Watchtower 19, Stormcaller seed 3). The stall clock now runs only
// on chasing ticks. A foe that truly cannot move still evades after 3 s of chasing.
import { assert, eq, duelWorld, addMob, stepN, ofType } from './_fixtures.mjs';

const at = (e, tx, ty) => { e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; };
// a boss call like boss_fights.js bf_wallow: a 3 s self cast, no ground warning
const WALLOW = { id: 'test_wallow', name: 'Wallow', school: 'physical', castTime: 3.0, interruptible: true, cooldown: 0, gcd: true, target: 'self', effects: [], bossCall: true };
const held = (id, flag, s) => ({ id, name: id, icon: flag, kind: 'debuff', duration: s, eliteDuration: s, flags: [flag], drFamily: null });

/** A brute chasing a Scribe `gapTiles` away; `stuck` makes it unable to move (speed ~0). */
function setup(gapTiles, stuck = false) {
  const { world: w, p, C } = duelWorld({ cls: 'scribe', level: 5, x: 5, y: 15 });
  at(p, 30, 15);
  const m = addMob(w, 'brute_5', 30 - gapTiles, 15);
  if (stuck) m.mob = { ...m.mob, speedMult: 1e-6 };
  C.combat.addThreat(m, p, 10);
  return { w, p, C, m };
}
const evadeTick = (w, m, ticks) => { let at0 = -1; stepN(w, ticks, (e, ww) => { if (at0 < 0 && ofType(e, 'evade', (x) => x.id === m.id).length) at0 = ww.tick; }); return at0; };

export const tests = [
  { name: 'wallowleash: a foe held out of reach, then standing in its own 3 s cast (Mudge\'s Wallow), does not evade when the cast ends', fn() {
    for (const rootS of [0.5, 2]) {
      const { w, p, C, m } = setup(8);
      stepN(w, 3);                                          // it starts the chase
      C.combat.applyAura(p, m, held('test_trap', 'root', rootS), {});
      stepN(w, 2);                                          // held a moment, out of reach (the trap)
      assert(C.combat.castAbility(m, WALLOW, { target: m.id }), 'the cast starts');
      const t0 = w.tick;
      const ev = evadeTick(w, m, 20 * 6);
      eq(ev, -1, `root ${rootS} s: no evade (HEAD evaded ${ev < 0 ? '-' : (ev - t0) / 20} s after the cast began)`);
      eq(m.ai.mode, 'combat', 'still fighting');
      assert(Math.hypot(m.x - p.x, m.y - p.y) / 16 <= 40, 'it walked on to the hero after the cast');
    }
  } },
  { name: 'wallowleash: a cast then a 2 s stun (Odo\'s chime) while held out of reach is not "stuck" either', fn() {
    const { w, p, C, m } = setup(8);
    stepN(w, 3);
    C.combat.applyAura(p, m, held('test_trap', 'root', 1), {});
    stepN(w, 2);
    assert(C.combat.castAbility(m, WALLOW, { target: m.id }), 'the cast starts');
    stepN(w, 20 * 3 + 1);
    C.combat.applyAura(m, m, held('test_chime', 'stun', 2), {});
    eq(evadeTick(w, m, 20 * 5), -1, 'no evade after the stun');
    eq(m.ai.mode, 'combat', 'still fighting');
  } },
  { name: 'wallowleash: a foe that truly cannot move still evades after 3 s of chasing; a 3 s cast in the middle only pauses that clock', fn() {
    {
      const { w, m } = setup(8, true);
      const t0 = w.tick;
      const ev = evadeTick(w, m, 20 * 6);
      assert(ev > 0, 'evaded');
      assert(ev - t0 <= 20 * 3 + 3, `within 3 s (took ${(ev - t0) / 20} s)`);
    }
    {
      const { w, C, m } = setup(8, true);
      const t0 = w.tick;
      stepN(w, 20);                                         // 1 s of stuck chasing
      assert(C.combat.castAbility(m, WALLOW, { target: m.id }), 'the cast starts');
      const ev = evadeTick(w, m, 20 * 8);
      assert(ev > 0, 'still evaded');
      const s = (ev - t0) / 20;
      assert(s >= 5.9 && s <= 6.3, `about 3 s chasing + 3 s cast (took ${s} s)`);
    }
  } },
];
