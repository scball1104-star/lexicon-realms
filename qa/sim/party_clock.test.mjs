// The party bot's boss clock (lane bossclock, backlog 49): a boss is timed from its first pull to its death. A boss the
// game resets mid-fight (it leashes home at full health) while the party is still up keeps that first-pull clock, so the
// recorded time is the time the party really spent on it; R.lastPull keeps the time from the last pull beside it.
// Drove Gate seed 12 is such a run on 44ddb6f: Old Shep leashes three times with nobody dead, the kill comes 452 s after
// the first pull and 108.5 s after the last one. If a game change stops those resets, pick another seed that has one
// (qa/sim/party_bot.mjs prints R.resets per run), do not drop the check.
// Lane leashreset (backlog 54) found why Old Shep leashed: the bot party let his Drive charges carry the fight out of
// the Drove Fold. The bot now holds a boss in its room, so this test turns that step off (holdBoss: false) to keep
// playing the same leashing fight; qa/sim/party_leash.test.mjs checks the fix.
// hurdlereach (backlog 142, 2026-12-14): with the Pen Hurdle no longer evading at range, seed 12 no longer leashes with the
// hold step off; re-pinned to seed 6 (one reset, 215 s from the first pull, 103 s from the last). Checked: with line 179 of
// party_bot.mjs mutated to restart the clock on every reset, this test fails on seed 6 as it did on seed 12.
// stayall (2026-12-17 night): with Kindred Light and the Ink Hounds staying, seed 6 no longer leashes with the hold step off;
// re-pinned to seed 11 (hold off: 1 reset, 221.6 s from the first pull, 106.5 s from the last; hold on: none, 100 s, nobody dead).
// knock3 (BACKLOG 234, 2026-12-25): a foe's Ram Charge no longer throws a hero, so Old Shep's charges no longer carry the
// fight out of the Fold on most seeds: with the hold step off, no seed from 1 to 137 leashes. Re-pinned to seed 138, the
// first that does (hold off: 1 reset, 224.7 s from the first pull, 99.8 s from the last; hold on: none, 103.6 s, nobody dead).
import { partyRun } from './party_bot.mjs';
// summons merge 2 (2026-12-25): summons standing apart and knock3's no-knockback rule stopped the default party's fight carrying out of the Drove Fold (no seed 1 to 400 leashes with the hold step off), so the Drove Gate runs play a party that calls no summons, seed 67.
const NO_SUMMONS = { party: ['warden', 'mender', 'scribe'], builds: { mender: 'battle_mender' } };

const assert = (c, m) => { if (!c) throw new Error(m); };

export const tests = [
  {
    name: 'party bot clock: a boss the game resets mid-fight with the party alive is timed from its first pull, not its last',
    fn() {
      const r = partyRun('endmarket_gate', { ...NO_SUMMONS, seed: 67, holdBoss: false });
      const s = r.bosses.em_old_shep, last = r.lastPull.em_old_shep, n = r.resets.em_old_shep || 0;
      const info = JSON.stringify({ cleared: r.cleared, wipes: r.wipes, bosses: r.bosses, lastPull: r.lastPull, resets: r.resets });
      assert(r.cleared && r.wipes === 0, `the run clears with no wipe: ${info}`);
      assert(n >= 1, `this seed needs a mid-fight reset of Old Shep to test the clock (pick another seed if the game changed): ${info}`);
      assert(s > last + 30, `the recorded time counts from the first pull, well past the last pull: ${info}`);
      for (const [k, v] of Object.entries(r.bosses)) assert(v >= r.lastPull[k], `${k}: first-pull time ${v} >= last-pull time ${r.lastPull[k]}`);
      for (const k of Object.keys(r.bosses)) if (!r.resets[k]) assert(r.bosses[k] === r.lastPull[k], `${k}: no reset, one number: ${info}`);
    },
  },
];
