// Lane partyfloorwt (backlog 90, q_watchtower_party_floor default "accept for now, no party health change"): the Watchtower
// Captain of the Stair calls 1 sentinel at 50% (lane captainadds), and the warden+mender+scribe+wayfinder party at 20 kills it
// in a 56 s median, under the 60 s group floor (BOSS_SEC) in 26 of 30 runs. That is accepted for now, so this test does not
// hold the Captain to 60 s; it pins the fight where it is today so it cannot slide further.
//
// Measured on main debe402 (party_bot partyRun at the Watchtower, first build of each class, seeds 1 to 30, Captain seconds):
//   @20 warden,mender,scribe,wayfinder  median 56.0 (47.0 to 64.0), 0 deaths, 0 wipes
//   @20 warden,mender,wayfinder,inkblade median 66.3 (60.0 to 75.0), 0 deaths, 0 wipes
//   @19 warden,mender,scribe,wayfinder  median 64.5 (61.0 to 87.2)
//   @19 warden,mender,wayfinder,inkblade median 81.6 (73.5 to 91.5)
// Per cell the test plays two fixed seeds: the fastest Captain of the 30 and one at the median, and needs each Captain fight
// to last at least 95% of its time today (the sim is deterministic, so only a code change moves these). A Captain made easier
// (less health, no add) fails; a run that wipes before the Captain dies fails. Runs stop once the Captain is dead (until).
import { partyRun, PARTY4, BOSS_SEC } from './party_bot.mjs';

const CAPTAIN = 'watch_stair_captain';
const SCRIBE4 = ['warden', 'mender', 'scribe', 'wayfinder'];
export const MARGIN = 0.95;
// summons (BACKLOG 240, 2026-12-25): with each summon at its own place by its owner, warden+mender+wayfinder+inkblade @20
// seed 1 fell to 60.0 s (floor 63 s) but the cell did not get faster: seeds 1 to 30 median 66.7 s on main 38319c1, 67.05 s
// with summons (notes/summons/cap.mjs). Its median pin moved to seed 10 (67.4 s on 38319c1, 67.2 s with summons).
// [party, level, seed, Captain seconds on debe402]
export const PINS = [
  [SCRIBE4, 20, 28, 47.0], [SCRIBE4, 20, 10, 55.5],
  [PARTY4, 20, 11, 60.0], [PARTY4, 20, 10, 67.2],
  [SCRIBE4, 19, 25, 61.0], [SCRIBE4, 19, 18, 64.5],
  [PARTY4, 19, 8, 73.5], [PARTY4, 19, 17, 81.7],
];

function check(cell, level) {
  const bad = [];
  for (const [party, lv, seed, was] of PINS) {
    if (lv !== level || party !== cell) continue;
    const r = partyRun('watchtower', { party, level, seed, until: CAPTAIN });
    const s = r.bosses[CAPTAIN], floor = +(was * MARGIN).toFixed(1);
    const tag = `${party.join('+')} @${level} seed ${seed}`;
    if (s == null) bad.push(`${tag}: the Captain did not die (wipes ${r.wipes}, deaths ${r.deaths})`);
    else if (s < floor) bad.push(`${tag}: Captain ${s} s, under the pinned floor ${floor} s (was ${was} s)`);
    else if (s > BOSS_SEC[1]) bad.push(`${tag}: Captain ${s} s, over the ${BOSS_SEC[1]} s ceiling`);
    if (level === 20 && r.wipes) bad.push(`${tag}: ${r.wipes} wipe(s) before the Captain died (none on debe402)`);
  }
  if (bad.length) throw new Error(bad.join('; '));
}

// one test per party and level, so each stays well under the runner's 20 s ceiling (about 5 to 8 s each on a quiet PC, 10 to 14 s under lane load);
// listed slow in qa/smoke_times.json, so --smoke skips them
export const tests = [[SCRIBE4, 20], [PARTY4, 20], [SCRIBE4, 19], [PARTY4, 19]].map(([party, level]) => ({
  name: `Watchtower party floor: ${party.join('+')} @${level}, the Captain of the Stair fight does not get shorter (pinned seeds)`,
  fn: () => check(party, level),
}));
