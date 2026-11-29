// The Sealed Stacks' boss fight times on a cap 40 copy of the content (s2polish 2026-11-29): the party bot (a party of
// four, seeds 1 to 3, and a lone Warden) and the dungeon bot (every class alone), the same runs qa/world/sealed_stacks.test
// .mjs gates. A report, not a test: prints one line per run and STACKS_TIMES: ok=<bool> (party bosses inside
// BOSS_SEC, 0 deaths, every solo boss 10 to 120 s, solo runs under 12 minutes).
//
//   node qa/sim/stacks_times.mjs [--seeds 1,2,3] [--solo warden,mender,...]
import { content40 } from '../world/_cap40.mjs';
import { clearRun } from './dungeon_bot.mjs';
import { partyRun, partyOk, PARTY4, BOSS_SEC } from './party_bot.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const seeds = arg('--seeds', '1,2,3').split(',').map(Number);
const solo = arg('--solo', 'warden,mender,scribe,wayfinder,inkblade').split(',').filter(Boolean);
const C = { ...content40(), spawns: [], nightSpawns: [] };
let ok = true;
for (const seed of seeds) {
  const r = partyRun('sealed_stacks', { party: PARTY4, level: 40, seed, withContent: C });
  const good = partyOk(r) && r.deaths === 0;
  ok = ok && good;
  console.log(`party4 seed ${seed}: cleared=${r.cleared} deaths=${r.deaths} wipes=${r.wipes} bosses=${JSON.stringify(r.bosses)} ${good ? 'ok' : 'FAIL'}`);
}
{
  const s = partyRun('sealed_stacks', { party: ['warden'], level: 40, seed: 1, withContent: C });
  const good = s.cleared && s.deaths === 0;
  ok = ok && good;
  console.log(`party bot, lone warden: cleared=${s.cleared} deaths=${s.deaths} bosses=${JSON.stringify(s.bosses)} ${good ? 'ok' : 'FAIL'}`);
}
for (const cls of solo) {
  const r = clearRun('sealed_stacks', cls, 40, { seed: 1, withContent: C });
  const good = r.cleared && r.deaths === 0 && r.minutes <= 12 && Object.values(r.bosses).every((s) => s >= 10 && s <= 120);
  ok = ok && good;
  console.log(`solo ${cls}: cleared=${r.cleared} deaths=${r.deaths} minutes=${r.minutes} bosses=${JSON.stringify(r.bosses)} ${good ? 'ok' : 'FAIL'}`);
}
console.log(`party band ${BOSS_SEC.join(' to ')} s`);
console.log(`STACKS_TIMES: ok=${ok}`);
