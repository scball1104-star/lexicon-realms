// huntpingpong (2026-12-13, backlog 130, covers 107 stickytarget): grind()/hunt() in qa/bot/lib/bot.mjs re-made their
// target choice every tick, so a foe right at the fight line flipped the bot between "fight it" and "walk to the camp spot"
// every tick for 45 s, then the pursuit guard logged unhittable_mob on a foe that was never out of reach (ktrespawn bug 4:
// kt_watch_lamp:681 at 390 to 397 px, d4c40a3 Inkblade fan_dancer 35-40 s3; fmbugs 106: fm_eraser:820). keptHuntTarget
// keeps the foe fight() is walking up to while the pursuit record is fresh, up to 440 px (start under 400, drop past 440).
import { assert } from './_helpers.mjs';
import { keptHuntTarget, HUNT_KEEP_PX, pursuitStep } from '../bot/lib/bot.mjs';

const S = 20;
const lamp = () => ({ id: 681, kind: 'mob', faction: 'hostile', zone: 'keepers_terrace', template: 'kt_watch_lamp', hp: 900, ai: { mode: 'idle' } });
const ctx = (over = {}) => ({ zone: 'keepers_terrace', templates: ['kt_watch_lamp'], blacklistUntil: 0, me: 1, distPx: 395, ...over });

export const tests = [
  { name: 'bot hunt commit: a foe walked up to at the 400 px line is kept, no every-tick flip (kt_watch_lamp:681)', fn() {
    assert(HUNT_KEEP_PX > 400, 'the drop line sits past the 400 px start line');
    const m = lamp();
    // the d4c40a3 repro: the distance crosses 400 px one way, then back, every tick (390 to 404 px)
    const dist = (k) => (k % 2 ? 404 : 391);
    let pursuit = null, flips = 0, last = null;
    for (let k = 0; k < 10 * S; k++) {
      // base rule: fight only under 400 px, else walk to the spot. New rule: a kept target wins first.
      const fightIt = keptHuntTarget(pursuit, m, k, ctx({ distPx: dist(k) })) || dist(k) < 400;
      if (last !== null && fightIt !== last) flips++;
      last = fightIt;
      if (fightIt) pursuit = pursuitStep(pursuit, m, false, k).pursuit;
    }
    assert(flips === 0, `no flips once the fight has started (got ${flips})`);
  } },
  { name: 'bot hunt commit: dropped past 440 px, on a stale record, or when the foe is not mine to take', fn() {
    const m = lamp();
    const p = { id: 681, since: 0, hp: 900, last: 100 };
    assert(keptHuntTarget(p, m, 101, ctx()), 'kept: fresh record, 395 px');
    assert(keptHuntTarget(p, m, 101, ctx({ distPx: 439 })), 'kept at 439 px');
    assert(!keptHuntTarget(p, m, 101, ctx({ distPx: 440 })), 'dropped at 440 px');
    assert(!keptHuntTarget(p, m, 100 + 2 * S + 1, ctx()), 'dropped: fight() not called on it for over 2 s');
    assert(!keptHuntTarget({ ...p, id: 7 }, m, 101, ctx()), 'dropped: the record is for another foe');
    assert(!keptHuntTarget(p, { ...m, dead: true }, 101, ctx()), 'dropped: dead');
    assert(!keptHuntTarget(p, { ...m, faction: 'friendly' }, 101, ctx()), 'dropped: not hostile');
    assert(!keptHuntTarget(p, { ...m, zone: 'world' }, 101, ctx()), 'dropped: other zone');
    assert(!keptHuntTarget(p, m, 101, ctx({ templates: ['kt_tender'] })), 'dropped: not one of the goal templates');
    assert(!keptHuntTarget(p, m, 101, ctx({ blacklistUntil: 200 })), 'dropped: set aside (unhittable or backed off)');
    assert(!keptHuntTarget(p, { ...m, tagger: 99 }, 101, ctx()), 'dropped: tagged by someone else');
    assert(keptHuntTarget(p, { ...m, tagger: 1 }, 101, ctx()), 'kept: tagged by me');
    assert(!keptHuntTarget(p, { ...m, ai: { mode: 'reset' } }, 101, ctx()), 'dropped: evading home');
    assert(!keptHuntTarget(null, m, 101, ctx()), 'nothing kept without a pursuit record');
  } },
  { name: 'bot hunt commit: a truly unreachable foe is still flagged after 45 s (the guard is not weakened)', fn() {
    const m = lamp();
    let pursuit = null, flagAt = null;
    for (let k = 0; k <= 60 * S && flagAt === null; k++) {
      if (pursuit && !keptHuntTarget(pursuit, m, k, ctx())) throw new Error(`kept target dropped at tick ${k}`);
      const r = pursuitStep(pursuit, m, false, k);
      pursuit = r.pursuit;
      if (r.flag) flagAt = k;
    }
    assert(flagAt !== null && flagAt <= 46 * S, `flagged by 46 s (tick ${flagAt})`);
    assert(!keptHuntTarget(pursuit, m, flagAt + 1, ctx()), 'not kept once flagged (record cleared)');
  } },
];
