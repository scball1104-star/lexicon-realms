// pursuitreset (2026-12-08, backlog 62): the qa bot's 45 s "walked up to it, never hurt it" clock (pursuitStep in
// qa/bot/lib/bot.mjs) must not survive a kill and respawn. greycourier reproduced it: the bot kills lh_courier 366 at
// minute 98.78, the courier respawns with the SAME entity id and full hp, and the first fight() call of the next walk-up
// (minute 101.62) found a record that still said "since 98.77", so it flagged unhittable_mob at once. The clock now
// restarts when fight() was not called on that foe for over 2 s. A real walk-up calls fight() every tick, so a foe that
// cannot be reached is still flagged after 45 s (the botstuck case).
import { assert } from './_helpers.mjs';
import { pursuitStep } from '../bot/lib/bot.mjs';

const S = 20;   // ticks per sim second

/** call pursuitStep once a tick from `from` to `to` (inclusive) on foe t; returns { pursuit, flagAt } */
function walk(pursuit, t, from, to, inCombat = false) {
  for (let k = from; k <= to; k++) {
    const r = pursuitStep(pursuit, t, inCombat, k);
    pursuit = r.pursuit;
    if (r.flag) return { pursuit, flagAt: k };
  }
  return { pursuit, flagAt: null };
}

export const tests = [
  { name: 'bot pursuit: a foe killed and respawned with the same id is not flagged on the first walk-up (lh_courier:366)', fn() {
    const courier = { id: 366, hp: 1022 };
    // the old walk-up: in combat with it, the bot cuts it down (the clock restarts every tick it is in combat)
    let { pursuit } = walk(null, courier, 0, 10 * S, true);
    courier.hp = 491;
    ({ pursuit } = walk(pursuit, courier, 10 * S + 1, 12 * S, true));
    assert(pursuit && pursuit.id === 366, 'a pursuit record is kept for 366');
    // killed at tick 12 s; the bot walks elsewhere and never calls fight() on 366. It respawns 2 s later at full hp.
    courier.hp = 1022;
    const back = 12 * S + Math.round(2.85 * 60 * S);   // the bot comes back 2.85 minutes later
    const r = pursuitStep(pursuit, courier, false, back);
    assert(!r.flag, 'first fight() call after the respawn does not flag unhittable_mob');
    assert(r.pursuit && r.pursuit.since === back, `the 45 s clock restarts at the new walk-up (since ${r.pursuit && r.pursuit.since}, want ${back})`);
    // and the new walk-up itself, if it reaches the foe in 10 s, never flags
    const w = walk(r.pursuit, courier, back + 1, back + 10 * S);
    assert(w.flagAt === null, 'a 10 s walk-up after the respawn is not flagged');
  } },
  { name: 'bot pursuit: a foe walked up to for 45 s out of combat with no damage is still flagged (botstuck case)', fn() {
    const lamp = { id: 681, hp: 900 };
    const w = walk(null, lamp, 0, 60 * S);
    assert(w.flagAt !== null, 'flagged inside 60 s');
    assert(w.flagAt > 45 * S && w.flagAt <= 46 * S, `flagged just after 45 s (tick ${w.flagAt}, want ${45 * S + 1})`);
    assert(w.pursuit === null, 'record cleared once flagged');
  } },
  { name: 'bot pursuit: a pause of up to 2 s in the walk-up keeps the clock; a longer gap restarts it', fn() {
    const foe = { id: 12, hp: 500 };
    // walk 30 s, pause 2 s (no fight() call, e.g. a potion or a cast), walk on: flagged at 45 s from the start
    let a = walk(null, foe, 0, 30 * S);
    a = walk(a.pursuit, foe, 32 * S, 60 * S);
    assert(a.flagAt !== null && a.flagAt <= 46 * S, `a 2 s pause does not restart the clock (flag at ${a.flagAt})`);
    // walk 30 s, gap 3 s, walk on: the clock restarted at 33 s, so it flags near 78 s, not 45 s
    let b = walk(null, foe, 0, 30 * S);
    b = walk(b.pursuit, foe, 33 * S, 90 * S);
    assert(b.flagAt !== null && b.flagAt > 78 * S && b.flagAt <= 79 * S, `a 3 s gap restarts the clock (flag at ${b.flagAt}, want ${78 * S + 1})`);
  } },
  { name: 'bot pursuit: damage on the foe, combat, or a new foe restarts the clock', fn() {
    const foe = { id: 7, hp: 500 };
    let a = walk(null, foe, 0, 40 * S);
    foe.hp = 480;
    a = walk(a.pursuit, foe, 40 * S + 1, 100 * S);
    assert(a.flagAt !== null && a.flagAt > 85 * S - S, `damage at 40 s restarts it (flag at ${a.flagAt})`);
    const foe2 = { id: 8, hp: 500 };
    let b = walk(null, foe2, 0, 40 * S);
    b = walk(b.pursuit, foe2, 40 * S + 1, 41 * S, true);
    b = walk(b.pursuit, foe2, 41 * S + 1, 80 * S);
    assert(b.flagAt === null, 'combat at 40 to 41 s restarts it (no flag by 80 s)');
    let c = walk(null, foe2, 0, 40 * S);
    const r = pursuitStep(c.pursuit, { id: 9, hp: 500 }, false, 40 * S + 1);
    assert(!r.flag && r.pursuit.id === 9 && r.pursuit.since === 40 * S + 1, 'a new foe starts a new clock');
  } },
];
